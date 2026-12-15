import {
  ITEMS_BY_ID,
  JOKERS_BY_ID,
  RECIPE_CURVES,
  resolveLicenseModifiers,
} from '../data';
import type {
  BoardCell,
  CustomerOrder,
  ItemDefinition,
  ItemTopping,
  JokerCondition,
  JokerTriggerStep,
  LicenseId,
  LicenseModifiers,
  PrngState,
  ScoreBreakdown,
  StarterId,
} from '../types/board';
import { countEmptyPlayableCells } from './board';
import { nextFloat } from './prng';

export const FEVER_CONFIG = {
  durationMs: 8000,
  maxFreeSpawns: 8,
  scoreMult: 1.5,
} as const;

export const COMBO_SCORING_CONFIG = {
  /** Tier 1 combo step multiplier for combos 1..tier1MaxCombo */
  tier1StepMult: 0.35,
  /** Maximum combo count in tier 1 */
  tier1MaxCombo: 5,
  /** Tier 2 combo step multiplier for combos > tier1MaxCombo */
  tier2StepMult: 0.15,
  /** Maximum combo multiplier cap to prevent runaway exponential chains */
  maxComboMult: 6.0,
  /** Fraction of result item's baseScore awarded directly on merge */
  mergeBaseScoreFactor: 0.12,
  /** Multiplier applied when merged item is spirit-infused */
  spiritInfusedMult: 1.5,
  /** Multiplier applied when Fever mode is active during merge */
  feverMergeMult: FEVER_CONFIG.scoreMult,
  /** Scaling factor for how much comboMult boosts order delivery postMult */
  orderComboScale: 0.25,
} as const;

export function getNextComboCount(
  currentCombo: number,
  jokers: readonly string[] = []
): number {
  if (currentCombo <= 0) {
    let startBonus = 1;
    for (const jId of jokers) {
      const rule = JOKERS_BY_ID[jId]?.comboRule;
      if (rule?.kind === 'combo_start_bonus') {
        startBonus = Math.max(startBonus, rule.startCombo);
      }
    }
    return startBonus;
  }
  return currentCombo + 1;
}

export function getComboMultiplier(
  comboCount: number,
  jokers: readonly string[] = []
): number {
  if (comboCount <= 0) return 1.0;
  let extraStepMult = 0;
  for (const jId of jokers) {
    const rule = JOKERS_BY_ID[jId]?.comboRule;
    if (rule?.kind === 'combo_mult_step_bonus') {
      extraStepMult += rule.extraStepMult;
    }
  }
  const tier1Steps = Math.min(Math.max(0, comboCount - 1), COMBO_SCORING_CONFIG.tier1MaxCombo - 1);
  const tier2Steps = Math.max(0, comboCount - COMBO_SCORING_CONFIG.tier1MaxCombo);
  const raw =
    1 +
    tier1Steps * (COMBO_SCORING_CONFIG.tier1StepMult + extraStepMult) +
    tier2Steps * (COMBO_SCORING_CONFIG.tier2StepMult + extraStepMult);
  return Number(Math.min(COMBO_SCORING_CONFIG.maxComboMult, raw).toFixed(2));
}

export function calculateMergeComboScore(params: {
  resultItemId: string;
  comboCount: number;
  spiritInfused?: boolean;
  feverActive?: boolean;
  jokers?: readonly string[];
  toppings?: readonly ItemTopping[];
  groupMergeMult?: number;
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
}): { score: number; comboMult: number } {
  const {
    resultItemId,
    comboCount,
    spiritInfused = false,
    feverActive = false,
    jokers = [],
    toppings = [],
    groupMergeMult = 1.0,
    licenseId,
    licenseModifiers,
  } = params;
  const mods = licenseModifiers ?? (licenseId ? resolveLicenseModifiers(licenseId) : {});
  const comboMult = getComboMultiplier(comboCount, jokers);
  const item = ITEMS_BY_ID[resultItemId];
  if (!item) return { score: 0, comboMult };

  let boostFactor = 1.0;
  for (const jId of jokers) {
    const rule = JOKERS_BY_ID[jId]?.comboRule;
    if (rule?.kind === 'combo_score_boost') {
      boostFactor *= rule.multFactor;
    }
  }

  const infusedMult = spiritInfused ? COMBO_SCORING_CONFIG.spiritInfusedMult : 1.0;
  const feverMult = feverActive
    ? (mods.feverScoreMult ?? COMBO_SCORING_CONFIG.feverMergeMult)
    : 1.0;
  const bobaMult = toppings.includes('boba') ? 1.35 : 1.0;
  const licenseMergeMult = mods.mergeScoreMultiplier ?? 1.0;
  const raw =
    item.baseScore *
    COMBO_SCORING_CONFIG.mergeBaseScoreFactor *
    comboMult *
    infusedMult *
    feverMult *
    boostFactor *
    bobaMult *
    groupMergeMult *
    licenseMergeMult;
  const score = Number.isFinite(raw) ? Math.max(1, Math.round(raw)) : 0;
  return { score, comboMult };
}

export function resolveSpawnerTapCombo(params: {
  currentCombo: number;
  jokers: readonly string[];
  prng: PrngState;
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
}): { nextComboCount: number; preserved: boolean; prng: PrngState } {
  const { currentCombo, jokers, prng, licenseId, licenseModifiers } = params;
  if (currentCombo <= 0) {
    return { nextComboCount: 0, preserved: false, prng };
  }

  const mods = licenseModifiers ?? (licenseId ? resolveLicenseModifiers(licenseId) : {});
  if (mods.forceBreakComboOnSpawnerTap) {
    return { nextComboCount: 0, preserved: false, prng };
  }

  let missProb = 1.0;
  let hasPreserveRule = false;
  for (const jId of jokers) {
    const rule = JOKERS_BY_ID[jId]?.comboRule;
    if (rule?.kind === 'combo_preserve_on_tap') {
      hasPreserveRule = true;
      missProb *= 1 - Math.max(0, Math.min(1, rule.chance));
    }
  }

  if (!hasPreserveRule) {
    return { nextComboCount: 0, preserved: false, prng };
  }

  const preserveChance = 1 - missProb;
  const { value, nextPrng } = nextFloat(prng);
  if (value < preserveChance) {
    return { nextComboCount: currentCombo, preserved: true, prng: nextPrng };
  }
  return { nextComboCount: 0, preserved: false, prng: nextPrng };
}

export function getOrderComboIncrement(jokers: readonly string[] = []): number {
  let inc = 1;
  for (const jId of jokers) {
    const rule = JOKERS_BY_ID[jId]?.comboRule;
    if (rule?.kind === 'combo_order_bonus') {
      inc += rule.extraCombo;
    }
  }
  return inc;
}

export interface CalculateScoreParams {
  order: CustomerOrder;
  matchedCells: BoardCell[];
  board: BoardCell[][];
  jokers: string[];
  recipeLevels: Record<string, number>;
  starterId: StarterId;
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
  stepsLeft: number;
  isFeverActive: boolean;
  teaBrickActive?: boolean;
  coopResonanceMult?: number;
  comboMult?: number;
  prng: PrngState;
}

export interface CalculateScoreResult {
  breakdown: ScoreBreakdown;
  nextPrng: PrngState;
}

export function getItemRecipeStats(
  item: ItemDefinition,
  recipeLevels: Record<string, number>
): { score: number; mult: number } {
  const level = Math.max(1, recipeLevels[item.id] ?? recipeLevels[item.line] ?? 1);
  const bonusLevels = level - 1;
  const curve =
    item.line === 'tea'
      ? RECIPE_CURVES.tea
      : item.line === 'alchemy'
        ? RECIPE_CURVES.alchemy
        : null;
  const scorePct = curve ? curve.scorePctPerLevel : 0.4;
  const multStep = curve ? curve.multPerLevel : 0.5;
  return {
    score: Math.round(item.baseScore * (1 + scorePct * bonusLevels)),
    mult: Number((item.baseMult + multStep * bonusLevels).toFixed(2)),
  };
}

function evaluateJokerCondition(params: {
  condition: JokerCondition;
  orderItems: ItemDefinition[];
  orderSlotType: CustomerOrder['slotType'];
  emptyCells: number;
  stepsLeft: number;
  isFeverActive: boolean;
  prng: PrngState;
}): { triggered: boolean; multiplierCount: number; nextPrng: PrngState } {
  const { condition, orderItems, orderSlotType, emptyCells, stepsLeft, isFeverActive, prng } = params;
  const maxLevel = orderItems.reduce((m, it) => Math.max(m, it.level), 0);

  switch (condition.kind) {
    case 'always':
      return { triggered: true, multiplierCount: 1, nextPrng: prng };
    case 'item_line': {
      const hasLine = orderItems.some((it) => it.line === condition.line);
      return { triggered: hasLine, multiplierCount: 1, nextPrng: prng };
    }
    case 'min_level':
      return {
        triggered: maxLevel >= condition.minLevel,
        multiplierCount: 1,
        nextPrng: prng,
      };
    case 'empty_cells_each':
      return {
        triggered: emptyCells > 0,
        multiplierCount: emptyCells,
        nextPrng: prng,
      };
    case 'dark_cuisine': {
      const hasDark = orderItems.some((it) => it.line === 'dark_cuisine');
      return { triggered: hasDark, multiplierCount: 1, nextPrng: prng };
    }
    case 'fever_active':
      return { triggered: isFeverActive, multiplierCount: 1, nextPrng: prng };
    case 'probability_min_level': {
      if (maxLevel < condition.minLevel) {
        return { triggered: false, multiplierCount: 1, nextPrng: prng };
      }
      const { value, nextPrng } = nextFloat(prng);
      return {
        triggered: value < condition.chance,
        multiplierCount: 1,
        nextPrng,
      };
    }
    case 'remaining_steps_each':
      return {
        triggered: stepsLeft > 0,
        multiplierCount: stepsLeft,
        nextPrng: prng,
      };
    case 'bounty_order':
      return {
        triggered: orderSlotType === 'bounty',
        multiplierCount: 1,
        nextPrng: prng,
      };
    case 'passive_only':
      return {
        triggered: false,
        multiplierCount: 1,
        nextPrng: prng,
      };
  }
}

/**
 * Balatro-style dual-track scoring:
 * (baseChips + ΣaddChips) × (baseMult + ΣaddMult) × ΠmulMult
 * Order: Item/Recipe Base -> Terrain/Starter -> Jokers (0 -> 4 left-to-right) -> Fever/Co-op.
 */
export function calculateOrderScore(params: CalculateScoreParams): CalculateScoreResult {
  const {
    order,
    matchedCells,
    board,
    jokers,
    recipeLevels,
    starterId,
    licenseId,
    licenseModifiers,
    stepsLeft,
    isFeverActive,
    teaBrickActive = false,
    coopResonanceMult = 1.0,
    comboMult = 1.0,
    prng,
  } = params;

  const mods = licenseModifiers ?? resolveLicenseModifiers(licenseId, starterId);

  const orderItems: ItemDefinition[] = [];
  let itemsBaseChips = 0;
  let recipeBonusMult = 0;

  for (const req of order.requirements) {
    const def = ITEMS_BY_ID[req.itemId];
    if (!def) continue;
    const stats = getItemRecipeStats(def, recipeLevels);
    for (let i = 0; i < req.count; i++) {
      orderItems.push(def);
      itemsBaseChips += stats.score;
      recipeBonusMult += stats.mult - 1;
    }
  }
  const rawBaseChips = itemsBaseChips + order.bonusChips;
  const baseChips = teaBrickActive ? Math.round(rawBaseChips * 1.5) : rawBaseChips;
  const baseMult = Math.max(1, 1 + recipeBonusMult);

  // Terrain & Starter multipliers & Toppings
  let terrainMult = 1.0;
  let toppingMult = 1.0;
  let toppingBonusSteps = 0;
  let toppingBonusGold = 0;
  let toppingBonusFever = 0;

  for (const cell of matchedCells) {
    const terrainReady = (cell.terrainCooldown ?? 0) === 0;
    if (cell.spiritInfused && terrainReady) {
      terrainMult *= 1.5;
    }
    if (cell.terrain === 'TOXIC_MIST' && cell.itemId) {
      const def = ITEMS_BY_ID[cell.itemId];
      if (terrainReady && def?.line === 'dark_cuisine') {
        terrainMult *= 3.0;
      } else if (def && def.line !== 'dark_cuisine' && mods.toxicMistNormalItemDeliverMult) {
        terrainMult *= mods.toxicMistNormalItemDeliverMult;
      }
    }
    const cellToppings = cell.toppings ?? [];
    if (cellToppings.includes('boba')) {
      toppingMult *= 1.35;
    }
    if (cellToppings.includes('iced')) {
      toppingBonusSteps += 1;
    }
    if (cellToppings.includes('thunder')) {
      toppingBonusFever += 15;
    }
    if (cellToppings.includes('herbal')) {
      toppingBonusGold += 1;
    }
  }

  const preferredToppingMatched = Boolean(
    order.preferredTopping &&
      matchedCells.some((c) => (c.toppings ?? []).includes(order.preferredTopping!))
  );
  const preferredToppingMult = preferredToppingMatched ? 1.4 : 1.0;
  if (preferredToppingMatched) {
    toppingBonusGold += 1;
  }

  const hasDarkCuisine = orderItems.some((it) => it.line === 'dark_cuisine');
  const isBlackMarketLimited = Boolean(order.limitedOrder?.blackMarketBoosted);
  const darkOrderMult = mods.darkCuisineOrderMult ?? 1.0;
  const darkDeliveryMult =
    (hasDarkCuisine || isBlackMarketLimited) && darkOrderMult !== 1 ? darkOrderMult : 1.0;
  if (darkDeliveryMult !== 1) {
    terrainMult *= darkDeliveryMult;
  }

  // Left-to-right Joker pipeline (Slot 0 -> 4)
  const emptyCells = countEmptyPlayableCells(board);
  const crowdedMult =
    mods.crowdedEmptyThreshold &&
    mods.crowdedDeliveryMult &&
    emptyCells < mods.crowdedEmptyThreshold
      ? mods.crowdedDeliveryMult
      : 1.0;
  const quickMult =
    order.slotType === 'quick' && mods.quickScoreMult ? mods.quickScoreMult : 1.0;
  let addedChips = 0;
  let addedMult = 0;
  let jokerMulMult = 1.0;
  let currentMult = baseMult;

  if (mods.emptyCellMultPerStep && mods.emptyCellGroupSize) {
    const emptyBonus = Math.min(
      mods.emptyCellMultCap ?? 1.0,
      Math.floor(emptyCells / mods.emptyCellGroupSize) * mods.emptyCellMultPerStep
    );
    if (emptyBonus > 0) {
      addedMult += emptyBonus;
      currentMult += emptyBonus;
    }
  }
  let currentPrng = prng;
  const jokerSteps: JokerTriggerStep[] = [];

  for (let slotIndex = 0; slotIndex < jokers.length; slotIndex++) {
    const jokerId = jokers[slotIndex];
    const joker = JOKERS_BY_ID[jokerId];
    if (!joker) continue;

    const evalRes = evaluateJokerCondition({
      condition: joker.condition,
      orderItems,
      orderSlotType: order.slotType,
      emptyCells,
      stepsLeft,
      isFeverActive,
      prng: currentPrng,
    });
    currentPrng = evalRes.nextPrng;

    let deltaValue = 0;
    if (evalRes.triggered) {
      if (joker.specialRule?.kind === 'bounty_chips_pct') {
        deltaValue = Math.round(order.bonusChips * joker.specialRule.bonusPct);
        addedChips += deltaValue;
      } else if (joker.effectType === 'add_chips') {
        deltaValue = joker.value * evalRes.multiplierCount;
        addedChips += deltaValue;
      } else if (joker.effectType === 'add_mult') {
        deltaValue = joker.value * evalRes.multiplierCount;
        addedMult += deltaValue;
        currentMult += deltaValue;
      } else if (joker.effectType === 'mul_mult') {
        deltaValue = joker.value;
        jokerMulMult *= deltaValue;
        currentMult *= deltaValue;
      }
    }

    jokerSteps.push({
      slotIndex,
      jokerId: joker.id,
      jokerName: joker.name,
      triggered: evalRes.triggered,
      effectType: joker.effectType,
      deltaValue,
      chipsAfter: Math.round(baseChips + addedChips),
      multAfter: Number((currentMult * terrainMult).toFixed(2)),
    });
  }

  const feverMult = isFeverActive ? (mods.feverScoreMult ?? FEVER_CONFIG.scoreMult) : 1.0;
  const rushMult =
    order.rushMult && order.rushMult > 1 && (order.rushStepsLeft ?? 0) > 0
      ? (mods.rushOrderMultOverride ?? order.rushMult)
      : 1.0;
  const orderComboScale = mods.orderComboScale ?? COMBO_SCORING_CONFIG.orderComboScale;
  const effectiveComboMult = Math.max(
    1,
    1 + Math.max(0, comboMult - 1) * orderComboScale
  );
  const postMult =
    terrainMult *
    feverMult *
    rushMult *
    coopResonanceMult *
    effectiveComboMult *
    toppingMult *
    preferredToppingMult *
    crowdedMult *
    quickMult;
  const productMult = postMult * jokerMulMult;
  const finalMult = Number((currentMult * postMult).toFixed(2));
  const rawFinal = (baseChips + addedChips) * currentMult * postMult;
  const finalScore = Number.isFinite(rawFinal) ? Math.max(0, Math.round(rawFinal)) : 0;

  return {
    breakdown: {
      baseChips,
      addedChips,
      baseMult: Number(baseMult.toFixed(2)),
      addedMult: Number(addedMult.toFixed(2)),
      terrainMult: Number(terrainMult.toFixed(2)),
      feverMult,
      ...(rushMult > 1 ? { rushMult } : {}),
      ...(toppingMult > 1 ? { toppingMult: Number(toppingMult.toFixed(2)) } : {}),
      ...(preferredToppingMatched ? { preferredToppingMatched, preferredToppingMult } : {}),
      ...(toppingBonusSteps > 0 ? { toppingBonusSteps } : {}),
      ...(toppingBonusGold > 0 ? { toppingBonusGold } : {}),
      ...(toppingBonusFever > 0 ? { toppingBonusFever } : {}),
      ...(crowdedMult !== 1 ? { crowdedMult } : {}),
      ...(quickMult !== 1 ? { quickMult } : {}),
      ...(darkDeliveryMult !== 1 ? { darkDeliveryMult } : {}),
      productMult: Number(productMult.toFixed(2)),
      finalMult,
      finalScore,
      jokerSteps,
    },
    nextPrng: currentPrng,
  };
}

export interface EstimateMultStep {
  kind: 'add' | 'mul';
  minVal: number;
  maxVal: number;
}

export interface OrderScoreEstimate {
  minScore: number;
  maxScore: number;
  hasRandomness: boolean;
  itemsBaseChips: number;
  orderBonusChips: number;
  recipeBonusMult: number;
  minAddedChips: number;
  maxAddedChips: number;
  minAddedMult: number;
  maxAddedMult: number;
  minJokerMulMult: number;
  maxJokerMulMult: number;
  multSteps: EstimateMultStep[];
  starterMult: number;
  minChips: number;
  maxChips: number;
  minMult: number;
  maxMult: number;
  rushMult: number;
  effectiveComboMult: number;
  terrainMult: number;
  feverMult: number;
  toppingMult: number;
  preferredToppingMatched: boolean;
  preferredToppingMult: number;
  toppingBonusSteps: number;
  toppingBonusGold: number;
  toppingBonusFever: number;
  crowdedMult: number;
  quickMult: number;
  darkDeliveryMult: number;
}

/**
 * Pure deterministic score estimator (does not consume PRNG).
 * Probability-based Jokers produce a min..max range while preserving exact rounding.
 */
export function estimateOrderScore(
  params: Omit<CalculateScoreParams, 'prng'>
): OrderScoreEstimate {
  const {
    order,
    matchedCells,
    board,
    jokers,
    recipeLevels,
    starterId,
    licenseId,
    licenseModifiers,
    stepsLeft,
    isFeverActive,
    teaBrickActive = false,
    coopResonanceMult = 1.0,
    comboMult = 1.0,
  } = params;

  const mods = licenseModifiers ?? resolveLicenseModifiers(licenseId, starterId);

  const orderItems: ItemDefinition[] = [];
  let itemsBaseChips = 0;
  let recipeBonusMult = 0;

  for (const req of order.requirements) {
    const def = ITEMS_BY_ID[req.itemId];
    if (!def) continue;
    const stats = getItemRecipeStats(def, recipeLevels);
    for (let i = 0; i < req.count; i++) {
      orderItems.push(def);
      itemsBaseChips += stats.score;
      recipeBonusMult += stats.mult - 1;
    }
  }
  const rawBaseChips = itemsBaseChips + order.bonusChips;
  const baseChips = teaBrickActive ? Math.round(rawBaseChips * 1.5) : rawBaseChips;
  const baseMult = Math.max(1, 1 + recipeBonusMult);

  let cellTerrainMult = 1.0;
  let toppingMult = 1.0;
  let toppingBonusSteps = 0;
  let toppingBonusGold = 0;
  let toppingBonusFever = 0;

  for (const cell of matchedCells) {
    const terrainReady = (cell.terrainCooldown ?? 0) === 0;
    if (cell.spiritInfused && terrainReady) {
      cellTerrainMult *= 1.5;
    }
    if (cell.terrain === 'TOXIC_MIST' && cell.itemId) {
      const def = ITEMS_BY_ID[cell.itemId];
      if (terrainReady && def?.line === 'dark_cuisine') {
        cellTerrainMult *= 3.0;
      } else if (def && def.line !== 'dark_cuisine' && mods.toxicMistNormalItemDeliverMult) {
        cellTerrainMult *= mods.toxicMistNormalItemDeliverMult;
      }
    }
    const cellToppings = cell.toppings ?? [];
    if (cellToppings.includes('boba')) {
      toppingMult *= 1.35;
    }
    if (cellToppings.includes('iced')) {
      toppingBonusSteps += 1;
    }
    if (cellToppings.includes('thunder')) {
      toppingBonusFever += 15;
    }
    if (cellToppings.includes('herbal')) {
      toppingBonusGold += 1;
    }
  }

  const preferredToppingMatched = Boolean(
    order.preferredTopping &&
      matchedCells.some((c) => (c.toppings ?? []).includes(order.preferredTopping!))
  );
  const preferredToppingMult = preferredToppingMatched ? 1.4 : 1.0;
  if (preferredToppingMatched) {
    toppingBonusGold += 1;
  }

  const hasDarkCuisine = orderItems.some((it) => it.line === 'dark_cuisine');
  const isBlackMarketLimited = Boolean(order.limitedOrder?.blackMarketBoosted);
  const darkOrderMult = mods.darkCuisineOrderMult ?? 1.0;
  const darkDeliveryMult =
    (hasDarkCuisine || isBlackMarketLimited) && darkOrderMult !== 1 ? darkOrderMult : 1.0;
  const starterMult = darkDeliveryMult;
  const terrainMult = cellTerrainMult * starterMult;

  const emptyCells = countEmptyPlayableCells(board);
  const crowdedMult =
    mods.crowdedEmptyThreshold &&
    mods.crowdedDeliveryMult &&
    emptyCells < mods.crowdedEmptyThreshold
      ? mods.crowdedDeliveryMult
      : 1.0;
  const quickMult =
    order.slotType === 'quick' && mods.quickScoreMult ? mods.quickScoreMult : 1.0;
  const maxLevel = orderItems.reduce((m, it) => Math.max(m, it.level), 0);

  let minAddedChips = 0;
  let minAddedMult = 0;
  let minJokerMulMult = 1.0;
  let minCurrentMult = baseMult;

  let maxAddedChips = 0;
  let maxAddedMult = 0;
  let maxJokerMulMult = 1.0;
  let maxCurrentMult = baseMult;

  const multSteps: EstimateMultStep[] = [];
  if (mods.emptyCellMultPerStep && mods.emptyCellGroupSize) {
    const emptyBonus = Math.min(
      mods.emptyCellMultCap ?? 1.0,
      Math.floor(emptyCells / mods.emptyCellGroupSize) * mods.emptyCellMultPerStep
    );
    if (emptyBonus > 0) {
      minAddedMult += emptyBonus;
      maxAddedMult += emptyBonus;
      minCurrentMult += emptyBonus;
      maxCurrentMult += emptyBonus;
      multSteps.push({ kind: 'add', minVal: emptyBonus, maxVal: emptyBonus });
    }
  }
  let hasRandomness = false;
  const dummyPrng: PrngState = { seed: 'estimate', state: 0, calls: 0 };

  for (const jokerId of jokers) {
    const joker = JOKERS_BY_ID[jokerId];
    if (!joker) continue;

    if (joker.condition.kind === 'probability_min_level') {
      if (maxLevel >= joker.condition.minLevel) {
        hasRandomness = true;
        if (joker.effectType === 'add_chips') {
          maxAddedChips += joker.value;
        } else if (joker.effectType === 'add_mult') {
          maxAddedMult += joker.value;
          maxCurrentMult += joker.value;
          multSteps.push({ kind: 'add', minVal: 0, maxVal: joker.value });
        } else if (joker.effectType === 'mul_mult') {
          maxJokerMulMult *= joker.value;
          maxCurrentMult *= joker.value;
          multSteps.push({ kind: 'mul', minVal: 1, maxVal: joker.value });
        }
      }
      continue;
    }

    const evalRes = evaluateJokerCondition({
      condition: joker.condition,
      orderItems,
      orderSlotType: order.slotType,
      emptyCells,
      stepsLeft,
      isFeverActive,
      prng: dummyPrng,
    });

    if (evalRes.triggered) {
      if (joker.specialRule?.kind === 'bounty_chips_pct') {
        const d = Math.round(order.bonusChips * joker.specialRule.bonusPct);
        minAddedChips += d;
        maxAddedChips += d;
      } else if (joker.effectType === 'add_chips') {
        const d = joker.value * evalRes.multiplierCount;
        minAddedChips += d;
        maxAddedChips += d;
      } else if (joker.effectType === 'add_mult') {
        const d = Number((joker.value * evalRes.multiplierCount).toFixed(2));
        minAddedMult += d;
        maxAddedMult += d;
        minCurrentMult += d;
        maxCurrentMult += d;
        multSteps.push({ kind: 'add', minVal: d, maxVal: d });
      } else if (joker.effectType === 'mul_mult') {
        minJokerMulMult *= joker.value;
        maxJokerMulMult *= joker.value;
        minCurrentMult *= joker.value;
        maxCurrentMult *= joker.value;
        multSteps.push({ kind: 'mul', minVal: joker.value, maxVal: joker.value });
      }
    }
  }

  const feverMult = isFeverActive ? (mods.feverScoreMult ?? FEVER_CONFIG.scoreMult) : 1.0;
  const rushMult =
    order.rushMult && order.rushMult > 1 && (order.rushStepsLeft ?? 0) > 0
      ? (mods.rushOrderMultOverride ?? order.rushMult)
      : 1.0;

  const orderComboScale = mods.orderComboScale ?? COMBO_SCORING_CONFIG.orderComboScale;
  const effectiveComboMult = Math.max(
    1,
    1 + Math.max(0, comboMult - 1) * orderComboScale
  );
  const postMult =
    terrainMult *
    feverMult *
    rushMult *
    coopResonanceMult *
    effectiveComboMult *
    toppingMult *
    preferredToppingMult *
    crowdedMult *
    quickMult;

  const minChips = Math.round(baseChips + minAddedChips);
  const maxChips = Math.round(baseChips + maxAddedChips);
  const minMult = Number((minCurrentMult * postMult).toFixed(2));
  const maxMult = Number((maxCurrentMult * postMult).toFixed(2));

  const rawMin = (baseChips + minAddedChips) * minCurrentMult * postMult;
  const rawMax = (baseChips + maxAddedChips) * maxCurrentMult * postMult;

  const minScore = Number.isFinite(rawMin) ? Math.max(0, Math.round(rawMin)) : 0;
  const maxScore = Number.isFinite(rawMax) ? Math.max(0, Math.round(rawMax)) : 0;

  return {
    minScore,
    maxScore,
    hasRandomness,
    itemsBaseChips,
    orderBonusChips: order.bonusChips,
    recipeBonusMult: Number(recipeBonusMult.toFixed(2)),
    minAddedChips,
    maxAddedChips,
    minAddedMult: Number(minAddedMult.toFixed(2)),
    maxAddedMult: Number(maxAddedMult.toFixed(2)),
    minJokerMulMult: Number(minJokerMulMult.toFixed(2)),
    maxJokerMulMult: Number(maxJokerMulMult.toFixed(2)),
    multSteps,
    starterMult: Number(starterMult.toFixed(2)),
    minChips,
    maxChips,
    minMult,
    maxMult,
    rushMult,
    effectiveComboMult: Number(effectiveComboMult.toFixed(2)),
    terrainMult: Number(terrainMult.toFixed(2)),
    feverMult,
    toppingMult: Number(toppingMult.toFixed(2)),
    preferredToppingMatched,
    preferredToppingMult,
    toppingBonusSteps,
    toppingBonusGold,
    toppingBonusFever,
    crowdedMult,
    quickMult,
    darkDeliveryMult: Number(darkDeliveryMult.toFixed(2)),
  };
}

/**
 * Reorder Jokers left-to-right (drag-and-drop support).
 */
export function reorderJokers(
  jokers: readonly string[],
  fromIndex: number,
  toIndex: number
): string[] {
  if (
    fromIndex < 0 ||
    fromIndex >= jokers.length ||
    toIndex < 0 ||
    toIndex >= jokers.length ||
    fromIndex === toIndex
  ) {
    return [...jokers];
  }
  const copy = [...jokers];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

/**
 * Aggregate overdraft allowance and penalty/interest rules across equipped Jokers.
 */
export function getOverdraftConfig(jokers: readonly string[]): {
  maxOverdraftSteps: number;
  penaltyPerStep: number;
  interestFlat: number;
} {
  let maxOverdraftSteps = 0;
  let penaltyPerStep = 0;
  let interestFlat = 0;
  for (const jokerId of jokers) {
    const def = JOKERS_BY_ID[jokerId];
    if (!def) continue;
    maxOverdraftSteps += def.overdraftLimit ?? 0;
    penaltyPerStep += def.overdraftPenaltyPerStep ?? 0;
    interestFlat += def.overdraftInterestFlat ?? 0;
  }
  return { maxOverdraftSteps, penaltyPerStep, interestFlat };
}

/**
 * Compute end-of-stage shopGold payout (strictly separated from stageScore).
 */
export function calculateStageSettleGold(params: {
  currentGold: number;
  stepsLeft: number;
  basePay?: number;
  overdraftStepsUsed?: number;
  overdraftPenaltyPerStep?: number;
  overdraftInterestFlat?: number;
  stageScore?: number;
  targetScore?: number;
  interestRateBonus?: number;
}): {
  basePay: number;
  stepsBonus: number;
  interest: number;
  overTargetBonus: number;
  overdraftPenalty: number;
  overdraftInterest: number;
  totalEarned: number;
  nextShopGold: number;
} {
  const basePay = params.basePay ?? 5;
  const stepsBonus = Math.max(0, Math.floor(params.stepsLeft / 3));
  const baseInterest = Math.min(5, Math.max(0, Math.floor(params.currentGold / 5)));
  const bonusInterest =
    params.interestRateBonus && params.interestRateBonus > 0
      ? Math.max(0, Math.floor(params.currentGold * params.interestRateBonus))
      : 0;
  const interest = baseInterest + bonusInterest;
  const stageScore = params.stageScore ?? 0;
  const targetScore = params.targetScore ?? 0;
  const overTargetBonus =
    targetScore > 0 && stageScore > targetScore
      ? Math.min(5, Math.floor(((stageScore - targetScore) / targetScore) / 0.25))
      : 0;
  const used = Math.max(0, params.overdraftStepsUsed ?? 0);
  const overdraftPenalty = used > 0 ? used * (params.overdraftPenaltyPerStep ?? 0) : 0;
  const overdraftInterest = used > 0 ? (params.overdraftInterestFlat ?? 0) : 0;
  const totalEarned =
    basePay + stepsBonus + interest + overTargetBonus - overdraftPenalty - overdraftInterest;
  return {
    basePay,
    stepsBonus,
    interest,
    overTargetBonus,
    overdraftPenalty,
    overdraftInterest,
    totalEarned,
    nextShopGold: Math.max(0, params.currentGold + totalEarned),
  };
}

/**
 * Format large scores safely for Endless mode (K / M / B / T).
 */
export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value) || Number.isNaN(value)) return '0';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${Math.round(value)}`;
}
