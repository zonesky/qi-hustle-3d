import {
  ALL_TOPPING_IDS,
  ERRAND_TUNING,
  ITEMS,
  ITEMS_BY_ID,
  JOKERS,
  LICENSE_TUNING,
  SPAWNERS_BY_ID,
  resolveLicenseModifiers,
} from '../data';
import type {
  BoardCell,
  CustomerOrder,
  ErrandKind,
  GridCoord,
  ItemLine,
  ItemTopping,
  JokerDefinition,
  LicenseAxis,
  LicenseId,
  LicenseModifiers,
  NeighborhoodErrand,
  OrderRequirement,
  OrderSlotType,
  PrngState,
  ScoreBreakdown,
  StarterId,
} from '../types/board';
import type { DifficultyBand } from '../types/season';
import type { WeekendLimitedOrderTemplate } from '../types/weekend';
import { cloneBoard, getPlayableCells } from './board';
import {
  getEffectiveTerrainCooldown,
  shouldForceDarkBounty,
  shouldSuppressSmallErrand,
} from './licenses';
import { nextFloat, pickOne, shuffleArray } from './prng';
import { featureGate } from './season';
import { calculateOrderScore } from './scoring';

export const REGULAR_CUSTOMERS = [
  { id: 'cust_errand_disciple', name: '外門打工道童' },
  { id: 'cust_talisman_worker', name: '符篆加班社畜' },
  { id: 'cust_rain_courier', name: '避雷雨衣外送員' },
  { id: 'cust_alchemy_student', name: '爆肝煉丹研究生' },
  { id: 'cust_nightmarket_goblin', name: '夜市團購小妖' },
  { id: 'cust_exam_inspector', name: '宗門檢定考官叔' },
] as const;

const REGULAR_CUSTOMER_BY_ID = Object.fromEntries(
  REGULAR_CUSTOMERS.map((c) => [c.id, c])
) as Record<(typeof REGULAR_CUSTOMERS)[number]['id'], (typeof REGULAR_CUSTOMERS)[number]>;

function getStageCustomerPool(day: number) {
  if (day <= 2) {
    return [
      REGULAR_CUSTOMER_BY_ID.cust_errand_disciple,
      REGULAR_CUSTOMER_BY_ID.cust_talisman_worker,
      REGULAR_CUSTOMER_BY_ID.cust_nightmarket_goblin,
      REGULAR_CUSTOMER_BY_ID.cust_rain_courier,
    ];
  }
  if (day === 3) {
    return [
      REGULAR_CUSTOMER_BY_ID.cust_rain_courier,
      REGULAR_CUSTOMER_BY_ID.cust_rain_courier,
      REGULAR_CUSTOMER_BY_ID.cust_talisman_worker,
      REGULAR_CUSTOMER_BY_ID.cust_errand_disciple,
      REGULAR_CUSTOMER_BY_ID.cust_nightmarket_goblin,
    ];
  }
  if (day === 4) {
    return [
      REGULAR_CUSTOMER_BY_ID.cust_alchemy_student,
      REGULAR_CUSTOMER_BY_ID.cust_alchemy_student,
      REGULAR_CUSTOMER_BY_ID.cust_talisman_worker,
      REGULAR_CUSTOMER_BY_ID.cust_errand_disciple,
      REGULAR_CUSTOMER_BY_ID.cust_rain_courier,
    ];
  }
  if (day === 5) {
    return [
      REGULAR_CUSTOMER_BY_ID.cust_exam_inspector,
      REGULAR_CUSTOMER_BY_ID.cust_exam_inspector,
      REGULAR_CUSTOMER_BY_ID.cust_talisman_worker,
      REGULAR_CUSTOMER_BY_ID.cust_alchemy_student,
      REGULAR_CUSTOMER_BY_ID.cust_errand_disciple,
    ];
  }
  if (day === 6) {
    return [
      REGULAR_CUSTOMER_BY_ID.cust_nightmarket_goblin,
      REGULAR_CUSTOMER_BY_ID.cust_nightmarket_goblin,
      REGULAR_CUSTOMER_BY_ID.cust_rain_courier,
      REGULAR_CUSTOMER_BY_ID.cust_errand_disciple,
      REGULAR_CUSTOMER_BY_ID.cust_alchemy_student,
    ];
  }
  return [
    REGULAR_CUSTOMER_BY_ID.cust_exam_inspector,
    REGULAR_CUSTOMER_BY_ID.cust_exam_inspector,
    REGULAR_CUSTOMER_BY_ID.cust_alchemy_student,
    REGULAR_CUSTOMER_BY_ID.cust_alchemy_student,
    REGULAR_CUSTOMER_BY_ID.cust_talisman_worker,
    REGULAR_CUSTOMER_BY_ID.cust_rain_courier,
    REGULAR_CUSTOMER_BY_ID.cust_nightmarket_goblin,
    REGULAR_CUSTOMER_BY_ID.cust_errand_disciple,
  ];
}

export function getAllowedItemLines(
  activeSpawners: Array<'spawner_tea' | 'spawner_alchemy'>
): ItemLine[] {
  const lines: ItemLine[] = [];
  if (activeSpawners.includes('spawner_tea')) lines.push('tea');
  if (activeSpawners.includes('spawner_alchemy')) lines.push('alchemy');
  if (
    activeSpawners.includes('spawner_tea') &&
    activeSpawners.includes('spawner_alchemy')
  ) {
    lines.push('dark_cuisine');
  }
  return lines;
}

function getItemsByLineAndLevel(line: ItemLine, minLevel: number, maxLevel: number) {
  return ITEMS.filter(
    (it) => it.line === line && it.level >= minLevel && it.level <= maxLevel
  );
}

export const ALL_ERRAND_KINDS: readonly ErrandKind[] = [
  'skip_merge',
  'clear_obstacle',
  'keep_empty',
  'no_recycle',
] as const;

export function createNeighborhoodErrand(kind: ErrandKind): NeighborhoodErrand {
  const rewards = ERRAND_TUNING.rewards[kind];
  switch (kind) {
    case 'skip_merge':
      return {
        kind,
        title: '跳階手藝',
        prompt: '單次跳 2 階合併',
        icon: '⚡',
        progress: 0,
        target: 1,
        rewardGold: rewards.gold,
        rewardScore: rewards.score,
        completed: false,
        rewarded: false,
      };
    case 'clear_obstacle':
      return {
        kind,
        title: '幫忙清障',
        prompt: '清掉 1 格網／冰／瓦礫',
        icon: '🧹',
        progress: 0,
        target: 1,
        rewardGold: rewards.gold,
        rewardScore: rewards.score,
        completed: false,
        rewarded: false,
      };
    case 'keep_empty':
      return {
        kind,
        title: '留空檯面',
        prompt: `交單時保留 ${ERRAND_TUNING.keepEmptyMinCells} 格空位`,
        icon: '🧺',
        progress: 0,
        target: 1,
        rewardGold: rewards.gold,
        rewardScore: rewards.score,
        completed: false,
        rewarded: false,
      };
    case 'no_recycle':
      return {
        kind,
        title: '惜物不丟',
        prompt: `連點工作台 ${ERRAND_TUNING.noRecycleTargetTicks} 次不回收`,
        icon: '🪵',
        progress: 0,
        target: ERRAND_TUNING.noRecycleTargetTicks,
        rewardGold: rewards.gold,
        rewardScore: rewards.score,
        completed: false,
        rewarded: false,
      };
  }
}

/**
 * Determine whether the bounty slot should spawn a neighborhood errand instead of a delivery order.
 * - Day 1 stays coach-only (no errands).
 * - Black Market (or any license forcing dark bounty via `shouldForceDarkBounty`) NEVER rotates to errands.
 * - Day 2+ alternates every other bounty refresh (odd refresh counts become errands).
 */
export function shouldGenerateBountyErrand(params: {
  day: number;
  bountyRefreshCount: number;
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
  band?: DifficultyBand | null;
}): boolean {
  if (!featureGate(params.band ?? 'normal', 'smallErrand')) return false;
  if (params.day < ERRAND_TUNING.startDay) return false;
  if (shouldSuppressSmallErrand(params.licenseId, params.licenseModifiers)) return false;
  return params.bountyRefreshCount % 2 === 1;
}

export function generateOrderForSlot(params: {
  slotType: OrderSlotType;
  day: number;
  activeSpawners: Array<'spawner_tea' | 'spawner_alchemy'>;
  prng: PrngState;
  orderIndex?: number;
  excludeCustomerIds?: string[];
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
  bountyRefreshCount?: number;
  usedErrandKindsToday?: readonly ErrandKind[];
  lastErrandKind?: ErrandKind | null;
  band?: DifficultyBand | null;
  weekendLimitedOrder?: {
    eventId: string;
    templates: readonly WeekendLimitedOrderTemplate[];
  } | null;
}): { order: CustomerOrder; nextPrng: PrngState; pickedErrandKind?: ErrandKind } {
  const {
    slotType,
    day,
    activeSpawners,
    prng,
    orderIndex = 0,
    excludeCustomerIds,
    licenseId,
    licenseModifiers,
    bountyRefreshCount = 0,
    usedErrandKindsToday = [],
    lastErrandKind = null,
    band = 'normal',
    weekendLimitedOrder = null,
  } = params;
  const mods = licenseModifiers ?? (licenseId ? resolveLicenseModifiers(licenseId) : undefined);
  const allowedLines = getAllowedItemLines(activeSpawners);
  const baseLines = allowedLines.filter((l) => l === 'tea' || l === 'alchemy');
  const safeBaseLines: ItemLine[] = baseLines.length > 0 ? baseLines : ['tea'];

  let currentPrng = prng;
  const themedPool = getStageCustomerPool(day);
  const availableCustomers = excludeCustomerIds?.length
    ? themedPool.filter((c) => !excludeCustomerIds.includes(c.id))
    : themedPool;
  const customerPool = availableCustomers.length > 0 ? availableCustomers : REGULAR_CUSTOMERS;
  const { item: customer, nextPrng: p1 } = pickOne(currentPrng, customerPool);
  currentPrng = p1;

  if (
    slotType === 'bounty' &&
    weekendLimitedOrder &&
    weekendLimitedOrder.templates.length > 0
  ) {
    // Weekend limited orders take priority over neighborhood errands AND dark bounty override (§5.4).
    // When holding Black Market (`shouldForceDarkBounty`), retain the limited order and flag `blackMarketBoosted`
    // so `scoring.ts` applies `darkCuisineOrderMult` exactly once (no double multiplication).
    const { item: tpl, nextPrng: pTpl } = pickOne(currentPrng, weekendLimitedOrder.templates);
    currentPrng = pTpl;
    const isBlackMarket = shouldForceDarkBounty(licenseId, mods);
    let limitedBonusChips = tpl.bonusChips;
    if (mods?.bountyBonusChipsMult) {
      limitedBonusChips = Math.round(limitedBonusChips * mods.bountyBonusChipsMult);
    }
    let rushStepsLeft: number | undefined;
    let rushMult: number | undefined;
    if (mods?.bountyAlwaysRush) {
      rushStepsLeft = LICENSE_TUNING.bounty.rushSteps;
      rushMult = mods.rushOrderMultOverride ?? LICENSE_TUNING.bounty.rushMult;
    }
    return {
      order: {
        id: `wk_order_${tpl.id}_${currentPrng.calls}_${orderIndex}`,
        slotType: 'bounty',
        customerId: tpl.customerId,
        customerName: tpl.customerName,
        requirements: tpl.requirements.map((r) => ({ ...r })),
        bonusChips: limitedBonusChips,
        fulfilled: false,
        ...(rushStepsLeft !== undefined ? { rushStepsLeft, rushMult } : {}),
        ...(tpl.preferredTopping ? { preferredTopping: tpl.preferredTopping } : {}),
        limitedOrder: {
          templateId: tpl.id,
          eventId: weekendLimitedOrder.eventId,
          characterId: tpl.characterId,
          title: tpl.title,
          ...(isBlackMarket ? { blackMarketBoosted: true } : {}),
        },
      },
      nextPrng: currentPrng,
    };
  }

  if (
    slotType === 'bounty' &&
    shouldGenerateBountyErrand({
      day,
      bountyRefreshCount,
      licenseId,
      licenseModifiers: mods,
      band,
    })
  ) {
    const unused = ALL_ERRAND_KINDS.filter((k) => !usedErrandKindsToday.includes(k));
    const rotatedFallback = lastErrandKind
      ? ALL_ERRAND_KINDS.filter((k) => k !== lastErrandKind)
      : ALL_ERRAND_KINDS;
    const pool = unused.length > 0 ? unused : rotatedFallback;
    const { item: chosenKind, nextPrng: pErrand } = pickOne(currentPrng, pool);
    currentPrng = pErrand;
    const errand = createNeighborhoodErrand(chosenKind);
    return {
      order: {
        id: `errand_d${day}_${chosenKind}_${currentPrng.calls}_${orderIndex}`,
        slotType: 'bounty',
        customerId: customer.id,
        customerName: customer.name,
        requirements: [],
        bonusChips: 0,
        fulfilled: false,
        errand,
      },
      nextPrng: currentPrng,
      pickedErrandKind: chosenKind,
    };
  }

  const requirements: OrderRequirement[] = [];
  let bonusChips = 0;

  if (slotType === 'quick') {
    const { item: line, nextPrng: p2 } = pickOne(currentPrng, safeBaseLines);
    currentPrng = p2;
    const pool = getItemsByLineAndLevel(line, 2, 3);
    const { item: chosen, nextPrng: p3 } = pickOne(currentPrng, pool);
    currentPrng = p3;
    requirements.push({ itemId: chosen.id, count: 1 });
    bonusChips = 0;
  } else if (slotType === 'main') {
    const { item: line, nextPrng: p2 } = pickOne(currentPrng, safeBaseLines);
    currentPrng = p2;
    const baseTargetLevel = day <= 2 ? 3 : day <= 5 ? 4 : 5;
    const targetLevel = Math.min(
      LICENSE_TUNING.maxOrderItemLevel,
      baseTargetLevel + (mods?.mainOrderLevelBonus ?? 0)
    );
    const pool = getItemsByLineAndLevel(line, targetLevel, targetLevel);
    const { item: chosen, nextPrng: p3 } = pickOne(currentPrng, pool);
    currentPrng = p3;
    requirements.push({ itemId: chosen.id, count: 1 });
    bonusChips = 0;
  } else {
    // bounty slot
    // Interface hook for future mini-quest rotation: Black Market forces dark bounty from Day 1
    const forceDarkBounty = shouldForceDarkBounty(licenseId, mods);
    const canDark = allowedLines.includes('dark_cuisine');
    if ((forceDarkBounty || day >= 4) && canDark) {
      const darkPool = ITEMS.filter((it) => it.line === 'dark_cuisine');
      const { item: chosen, nextPrng: p2 } = pickOne(currentPrng, darkPool);
      currentPrng = p2;
      requirements.push({ itemId: chosen.id, count: 1 });
      bonusChips = 80 + day * 15;
    } else {
      const { item: lineA, nextPrng: p2 } = pickOne(currentPrng, safeBaseLines);
      currentPrng = p2;
      const { item: lineB, nextPrng: p3 } = pickOne(currentPrng, safeBaseLines);
      currentPrng = p3;
      const maxLv = day <= 2 ? 2 : 3;
      const poolA = getItemsByLineAndLevel(lineA, 2, maxLv);
      const poolB = getItemsByLineAndLevel(lineB, 2, maxLv);
      const { item: itemA, nextPrng: p4 } = pickOne(currentPrng, poolA);
      currentPrng = p4;
      const { item: itemB, nextPrng: p5 } = pickOne(currentPrng, poolB);
      currentPrng = p5;

      if (itemA.id === itemB.id) {
        requirements.push({ itemId: itemA.id, count: 2 });
      } else {
        requirements.push({ itemId: itemA.id, count: 1 });
        requirements.push({ itemId: itemB.id, count: 1 });
      }
      bonusChips = 50 + day * 10;
    }
    if (mods?.bountyBonusChipsMult) {
      bonusChips = Math.round(bonusChips * mods.bountyBonusChipsMult);
    }
  }

  let rushStepsLeft: number | undefined;
  let rushMult: number | undefined;
  const effectiveRushMult = mods?.rushOrderMultOverride ?? LICENSE_TUNING.defaultRushMult;
  if (day >= 2 && slotType === 'quick') {
    const { value, nextPrng: pRush } = nextFloat(currentPrng);
    currentPrng = pRush;
    if (value < 0.55) {
      rushStepsLeft = 5;
      rushMult = effectiveRushMult;
    }
  } else if (day >= 3 && slotType === 'main') {
    const { value, nextPrng: pRush } = nextFloat(currentPrng);
    currentPrng = pRush;
    if (value < 0.35) {
      rushStepsLeft = 6;
      rushMult = effectiveRushMult;
    }
  } else if (slotType === 'bounty' && mods?.bountyAlwaysRush) {
    rushStepsLeft = LICENSE_TUNING.bounty.rushSteps;
    rushMult = mods.rushOrderMultOverride ?? LICENSE_TUNING.bounty.rushMult;
  }

  let preferredTopping: ItemTopping | undefined;
  if (day >= 2) {
    const { value: wishRoll, nextPrng: pWish } = nextFloat(currentPrng);
    currentPrng = pWish;
    if (wishRoll < 0.45) {
      const pickedWish = pickOne(currentPrng, ALL_TOPPING_IDS);
      currentPrng = pickedWish.nextPrng;
      preferredTopping = pickedWish.item;
    }
  }

  return {
    order: {
      id: `order_d${day}_${slotType}_${currentPrng.calls}_${orderIndex}`,
      slotType,
      customerId: customer.id,
      customerName: customer.name,
      requirements,
      bonusChips,
      fulfilled: false,
      ...(rushStepsLeft !== undefined ? { rushStepsLeft, rushMult } : {}),
      ...(preferredTopping !== undefined ? { preferredTopping } : {}),
    },
    nextPrng: currentPrng,
  };
}

/**
 * Decrement active rush order step timers by 1; gracefully downgrade to normal order at 0.
 */
export function tickOrderRushTimers(orders: CustomerOrder[]): CustomerOrder[] {
  return orders.map((order) => {
    if (order.rushStepsLeft === undefined || order.rushStepsLeft <= 0) {
      return order;
    }
    const nextSteps = order.rushStepsLeft - 1;
    if (nextSteps <= 0) {
      const { rushStepsLeft: _rsl, rushMult: _rm, ...rest } = order;
      return rest;
    }
    return {
      ...order,
      rushStepsLeft: nextSteps,
    };
  });
}

/**
 * Generate the 3-slot order board for a stage.
 */
export function generateOrdersForStage(params: {
  day: number;
  activeSpawners: Array<'spawner_tea' | 'spawner_alchemy'>;
  prng: PrngState;
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
  band?: DifficultyBand | null;
  weekendLimitedOrder?: {
    eventId: string;
    templates: readonly WeekendLimitedOrderTemplate[];
  } | null;
}): { orders: CustomerOrder[]; nextPrng: PrngState } {
  const slots: OrderSlotType[] = ['quick', 'main', 'bounty'];
  const orders: CustomerOrder[] = [];
  let currentPrng = params.prng;

  for (let i = 0; i < slots.length; i++) {
    const res = generateOrderForSlot({
      slotType: slots[i],
      day: params.day,
      activeSpawners: params.activeSpawners,
      prng: currentPrng,
      orderIndex: i,
      excludeCustomerIds: orders.map((o) => o.customerId),
      licenseId: params.licenseId,
      licenseModifiers: params.licenseModifiers,
      band: params.band,
      weekendLimitedOrder: params.weekendLimitedOrder,
    });
    orders.push(res.order);
    currentPrng = res.nextPrng;
  }

  return { orders, nextPrng: currentPrng };
}

/**
 * Compute the terrain/infusion multiplier of a single board cell for value-based auto-pick.
 */
export function getCellValueMultiplier(
  cell: BoardCell,
  preferredTopping?: ItemTopping,
  licenseModifiers?: LicenseModifiers
): number {
  let mult = 1.0;
  const terrainReady = (cell.terrainCooldown ?? 0) === 0;
  if (cell.spiritInfused && terrainReady) {
    mult *= 1.5;
  }
  if (cell.terrain === 'TOXIC_MIST' && cell.itemId) {
    const line = ITEMS_BY_ID[cell.itemId]?.line;
    if (terrainReady && line === 'dark_cuisine') {
      mult *= 3.0;
    } else if (line && line !== 'dark_cuisine' && licenseModifiers?.toxicMistNormalItemDeliverMult) {
      mult *= licenseModifiers.toxicMistNormalItemDeliverMult;
    }
  }
  const toppings = cell.toppings ?? [];
  if (toppings.includes('boba')) {
    mult *= 1.35;
  }
  if (preferredTopping && toppings.includes(preferredTopping)) {
    mult *= 1.4;
  }
  return mult;
}

/**
 * Check if an order can be fulfilled using unlocked items on playable cells.
 * When preferredCell is provided, that cell must be a valid non-spawner item needed by the order
 * and is consumed first; remaining requirements pick the highest-value cells deterministically.
 */
export function canFulfillOrder(
  board: BoardCell[][],
  order: CustomerOrder,
  preferredCell?: GridCoord | null
): {
  canFulfill: boolean;
  matchedCells: BoardCell[];
} {
  if (order.fulfilled || order.errand) {
    return { canFulfill: false, matchedCells: [] };
  }

  const available = getPlayableCells(board).filter(
    (c) =>
      c.obstacle === 'NONE' &&
      !c.isLocked &&
      c.itemId !== null &&
      !SPAWNERS_BY_ID[c.itemId]
  );

  const usedCoords = new Set<string>();
  const matchedCells: BoardCell[] = [];
  const remainingByReq = order.requirements.map((req) => ({
    itemId: req.itemId,
    needed: req.count,
  }));

  if (preferredCell) {
    const pref = available.find(
      (c) => c.row === preferredCell.row && c.col === preferredCell.col
    );
    if (!pref || !pref.itemId) {
      return { canFulfill: false, matchedCells: [] };
    }
    const matchingReq = remainingByReq.find(
      (r) => r.itemId === pref.itemId && r.needed > 0
    );
    if (!matchingReq) {
      return { canFulfill: false, matchedCells: [] };
    }
    usedCoords.add(`${pref.row},${pref.col}`);
    matchedCells.push(pref);
    matchingReq.needed -= 1;
  }

  for (const req of remainingByReq) {
    if (req.needed <= 0) continue;
    const candidates = available
      .filter((cell) => {
        const key = `${cell.row},${cell.col}`;
        return !usedCoords.has(key) && cell.itemId === req.itemId;
      })
      .sort((a, b) => {
        const diff =
          getCellValueMultiplier(b, order.preferredTopping) -
          getCellValueMultiplier(a, order.preferredTopping);
        if (diff !== 0) return diff;
        if (a.row !== b.row) return a.row - b.row;
        return a.col - b.col;
      });

    if (candidates.length < req.needed) {
      return { canFulfill: false, matchedCells: [] };
    }

    for (let i = 0; i < req.needed; i++) {
      const cell = candidates[i];
      usedCoords.add(`${cell.row},${cell.col}`);
      matchedCells.push(cell);
    }
  }

  return { canFulfill: true, matchedCells };
}

export interface FulfillOrderResult {
  success: boolean;
  board: BoardCell[][];
  orders: CustomerOrder[];
  breakdown: ScoreBreakdown | null;
  prng: PrngState;
  bountyRefreshCount: number;
  usedErrandKindsToday: ErrandKind[];
}

/**
 * Fulfill a customer order (0 steps), score via Joker pipeline, and refresh the slot.
 */
export function fulfillOrder(params: {
  board: BoardCell[][];
  orders: CustomerOrder[];
  orderId: string;
  day: number;
  activeSpawners: Array<'spawner_tea' | 'spawner_alchemy'>;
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
  preferredCell?: GridCoord | null;
  bountyRefreshCount?: number;
  usedErrandKindsToday?: readonly ErrandKind[];
  band?: DifficultyBand | null;
  weekendLimitedOrder?: {
    eventId: string;
    templates: readonly WeekendLimitedOrderTemplate[];
  } | null;
  prng: PrngState;
}): FulfillOrderResult {
  const bountyRefreshCount = params.bountyRefreshCount ?? 0;
  const usedErrandKindsToday = [...(params.usedErrandKindsToday ?? [])];
  const band = params.band ?? 'normal';
  const mods =
    params.licenseModifiers ?? resolveLicenseModifiers(params.licenseId, params.starterId);
  const targetOrder = params.orders.find((o) => o.id === params.orderId);
  if (!targetOrder) {
    return {
      success: false,
      board: params.board,
      orders: params.orders,
      breakdown: null,
      prng: params.prng,
      bountyRefreshCount,
      usedErrandKindsToday,
    };
  }

  const check = canFulfillOrder(params.board, targetOrder, params.preferredCell);
  if (!check.canFulfill) {
    return {
      success: false,
      board: params.board,
      orders: params.orders,
      breakdown: null,
      prng: params.prng,
      bountyRefreshCount,
      usedErrandKindsToday,
    };
  }

  const scoreRes = calculateOrderScore({
    order: targetOrder,
    matchedCells: check.matchedCells,
    board: params.board,
    jokers: params.jokers,
    recipeLevels: params.recipeLevels,
    starterId: params.starterId,
    licenseId: params.licenseId,
    licenseModifiers: mods,
    stepsLeft: params.stepsLeft,
    isFeverActive: params.isFeverActive,
    teaBrickActive: params.teaBrickActive,
    coopResonanceMult: params.coopResonanceMult,
    comboMult: params.comboMult,
    prng: params.prng,
  });

  const nextBoard = cloneBoard(params.board);
  const terrainCooldownVal = getEffectiveTerrainCooldown(mods);
  for (const cell of check.matchedCells) {
    const target = nextBoard[cell.row][cell.col];
    const terrainTriggered =
      (target.terrainCooldown ?? 0) === 0 &&
      ((target.terrain === 'SPIRIT_VEIN' && Boolean(target.spiritInfused)) ||
        (target.terrain === 'TOXIC_MIST' &&
          Boolean(target.itemId && ITEMS_BY_ID[target.itemId]?.line === 'dark_cuisine')));
    if (terrainTriggered) {
      target.terrainCooldown = terrainCooldownVal;
    }
    target.itemId = null;
    target.spiritInfused = false;
    target.toppings = undefined;
  }

  const nextBountyRefreshCount =
    targetOrder.slotType === 'bounty' ? bountyRefreshCount + 1 : bountyRefreshCount;

  const replacement = generateOrderForSlot({
    slotType: targetOrder.slotType,
    day: params.day,
    activeSpawners: params.activeSpawners,
    prng: scoreRes.nextPrng,
    excludeCustomerIds: params.orders
      .filter((o) => o.id !== params.orderId)
      .map((o) => o.customerId),
    licenseId: params.licenseId,
    licenseModifiers: mods,
    bountyRefreshCount: nextBountyRefreshCount,
    usedErrandKindsToday,
    lastErrandKind: usedErrandKindsToday[usedErrandKindsToday.length - 1] ?? null,
    band,
    weekendLimitedOrder: params.weekendLimitedOrder,
  });

  const nextUsedErrandKinds = replacement.pickedErrandKind
    ? [...usedErrandKindsToday, replacement.pickedErrandKind]
    : usedErrandKindsToday;

  const nextOrders = params.orders.map((o) =>
    o.id === params.orderId ? replacement.order : o
  );

  return {
    success: true,
    board: nextBoard,
    orders: nextOrders,
    breakdown: scoreRes.breakdown,
    prng: replacement.nextPrng,
    bountyRefreshCount: nextBountyRefreshCount,
    usedErrandKindsToday: nextUsedErrandKinds,
  };
}

export type ErrandEvent =
  | { type: 'skip_merge' }
  | { type: 'clear_obstacle'; count: number }
  | { type: 'keep_empty'; emptyCells: number }
  | { type: 'no_recycle_tick' }
  | { type: 'recycle_reset' };

export interface EvaluateErrandResult {
  orders: CustomerOrder[];
  bountyRefreshCount: number;
  usedErrandKindsToday: ErrandKind[];
  prng: PrngState;
  changed: boolean;
  completedErrand: NeighborhoodErrand | null;
  rewardGold: number;
  rewardScore: number;
}

/**
 * Evaluate a gameplay event against any active neighborhood errand in the bounty slot.
 * - Auto-settles conservative reward exactly once when progress reaches target.
 * - Immediately replaces the completed errand slot with the next bounty refresh (alternating back to an order).
 */
export function evaluateErrandEvent(params: {
  orders: CustomerOrder[];
  event: ErrandEvent;
  day: number;
  activeSpawners: Array<'spawner_tea' | 'spawner_alchemy'>;
  prng: PrngState;
  bountyRefreshCount: number;
  usedErrandKindsToday: readonly ErrandKind[];
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
  band?: DifficultyBand | null;
}): EvaluateErrandResult {
  const {
    orders,
    event,
    day,
    activeSpawners,
    prng,
    bountyRefreshCount,
    usedErrandKindsToday,
    licenseId,
    licenseModifiers,
    band = 'normal',
  } = params;

  const errandOrderIdx = orders.findIndex(
    (o) => o.slotType === 'bounty' && o.errand && !o.errand.completed && !o.errand.rewarded
  );
  if (errandOrderIdx < 0) {
    return {
      orders,
      bountyRefreshCount,
      usedErrandKindsToday: [...usedErrandKindsToday],
      prng,
      changed: false,
      completedErrand: null,
      rewardGold: 0,
      rewardScore: 0,
    };
  }

  const targetOrder = orders[errandOrderIdx];
  const errand = targetOrder.errand!;
  let nextProgress = errand.progress;

  switch (errand.kind) {
    case 'skip_merge':
      if (event.type === 'skip_merge') {
        nextProgress = Math.min(errand.target, errand.progress + 1);
      }
      break;
    case 'clear_obstacle':
      if (event.type === 'clear_obstacle' && event.count > 0) {
        nextProgress = Math.min(errand.target, errand.progress + event.count);
      }
      break;
    case 'keep_empty':
      if (event.type === 'keep_empty' && event.emptyCells >= ERRAND_TUNING.keepEmptyMinCells) {
        nextProgress = errand.target;
      }
      break;
    case 'no_recycle':
      if (event.type === 'no_recycle_tick') {
        nextProgress = Math.min(errand.target, errand.progress + 1);
      } else if (event.type === 'recycle_reset') {
        nextProgress = 0;
      }
      break;
  }

  if (nextProgress === errand.progress) {
    return {
      orders,
      bountyRefreshCount,
      usedErrandKindsToday: [...usedErrandKindsToday],
      prng,
      changed: false,
      completedErrand: null,
      rewardGold: 0,
      rewardScore: 0,
    };
  }

  if (nextProgress >= errand.target) {
    const completedErrand: NeighborhoodErrand = {
      ...errand,
      progress: errand.target,
      completed: true,
      rewarded: true,
    };
    const nextBountyRefreshCount = bountyRefreshCount + 1;
    const replacement = generateOrderForSlot({
      slotType: 'bounty',
      day,
      activeSpawners,
      prng,
      excludeCustomerIds: orders
        .filter((o) => o.id !== targetOrder.id)
        .map((o) => o.customerId),
      licenseId,
      licenseModifiers,
      bountyRefreshCount: nextBountyRefreshCount,
      usedErrandKindsToday,
      lastErrandKind: errand.kind,
      band,
    });
    const nextUsed = replacement.pickedErrandKind
      ? [...usedErrandKindsToday, replacement.pickedErrandKind]
      : [...usedErrandKindsToday];
    const nextOrders = orders.map((o, idx) =>
      idx === errandOrderIdx ? replacement.order : o
    );
    return {
      orders: nextOrders,
      bountyRefreshCount: nextBountyRefreshCount,
      usedErrandKindsToday: nextUsed,
      prng: replacement.nextPrng,
      changed: true,
      completedErrand,
      rewardGold: completedErrand.rewardGold,
      rewardScore: completedErrand.rewardScore,
    };
  }

  const nextOrders = orders.map((o, idx) =>
    idx === errandOrderIdx
      ? {
          ...o,
          errand: {
            ...errand,
            progress: nextProgress,
          },
        }
      : o
  );

  return {
    orders: nextOrders,
    bountyRefreshCount,
    usedErrandKindsToday: [...usedErrandKindsToday],
    prng,
    changed: true,
    completedErrand: null,
    rewardGold: 0,
    rewardScore: 0,
  };
}

/**
 * Roll shop Jokers with rarity weighting by day and axis-based PRD guarantee (§4.8):
 * - Day 1–2: 25% rare, Day 3–4: 40% rare, Day 5+: 55% rare.
 * - After (shopAxisGuaranteeEvery - 1) consecutive misses without a Joker matching the player's
 *   license axis (or universal `axes: []`), the next roll guarantees at least 1 matching Joker.
 * - `preferredLine` is deprecated and NEVER participates in pity matching.
 * - When `licenseAxis` is null/undefined (tutorial/abnormal), falls back to universal Jokers (`axes: []`).
 */
export function rollShopJokers(params: {
  prng: PrngState;
  licenseAxis?: LicenseAxis | null;
  /** @deprecated Kept for call-site compatibility only; no longer used for pity matching. */
  preferredLine?: 'tea' | 'alchemy' | 'dark_cuisine' | 'any';
  ownedJokers: string[];
  prdShopRerollMisses: number;
  day?: number;
  count?: number;
  jokerPoolOverride?: readonly JokerDefinition[];
}): {
  offers: JokerDefinition[];
  prdShopRerollMisses: number;
  guaranteedJokerId: string | null;
  prng: PrngState;
} {
  const count = params.count ?? 3;
  const day = params.day ?? 1;
  const rareChance = day <= 2 ? 0.25 : day <= 4 ? 0.4 : 0.55;
  const sourceJokers = params.jokerPoolOverride ?? JOKERS;

  const available = sourceJokers.filter((j) => !params.ownedJokers.includes(j.id));
  const pool = available.length >= count ? available : [...sourceJokers];

  let currentPrng = params.prng;
  let remaining = [...pool];
  const offers: JokerDefinition[] = [];

  for (let i = 0; i < count && remaining.length > 0; i++) {
    const { value: roll, nextPrng } = nextFloat(currentPrng);
    currentPrng = nextPrng;
    const wantRare = roll < rareChance;
    const rarePool = remaining.filter((j) => j.rarity === 'rare');
    const commonPool = remaining.filter((j) => j.rarity === 'common');
    const bucket =
      wantRare && rarePool.length > 0
        ? rarePool
        : !wantRare && commonPool.length > 0
          ? commonPool
          : remaining;

    const { items: shuffledBucket, nextPrng: afterShuffle } = shuffleArray(currentPrng, bucket);
    currentPrng = afterShuffle;
    const picked = shuffledBucket[0];
    offers.push(picked);
    remaining = remaining.filter((j) => j.id !== picked.id);
  }

  const isAxisMatch = (j: JokerDefinition) =>
    params.licenseAxis
      ? j.axes.includes(params.licenseAxis) || j.axes.length === 0
      : j.axes.length === 0;

  let hasAxisMatch = offers.some(isAxisMatch);
  let guaranteedJokerId: string | null = null;
  const missThreshold = Math.max(1, LICENSE_TUNING.shopAxisGuaranteeEvery - 1);

  if (!hasAxisMatch && params.prdShopRerollMisses >= missThreshold) {
    const matchPool = pool.filter(
      (j) => isAxisMatch(j) && !offers.some((o) => o.id === j.id)
    );
    const fallbackMatch = matchPool.length > 0 ? matchPool : pool.filter(isAxisMatch);
    if (fallbackMatch.length > 0) {
      const { items: shuffledPref, nextPrng: afterPref } = shuffleArray(currentPrng, fallbackMatch);
      currentPrng = afterPref;
      offers[0] = shuffledPref[0];
      guaranteedJokerId = shuffledPref[0].id;
      hasAxisMatch = true;
    }
  }

  return {
    offers,
    prdShopRerollMisses: hasAxisMatch ? 0 : params.prdShopRerollMisses + 1,
    guaranteedJokerId,
    prng: currentPrng,
  };
}

export function getItemNameForDisplay(itemId: string): string {
  return ITEMS_BY_ID[itemId]?.name ?? itemId;
}
