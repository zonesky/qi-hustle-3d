import type { ShopBoosterDefinition, ShopBoosterId } from '../types/board';

export const DEFAULT_MAX_JOKER_SLOTS = 4;
export const MAX_JOKER_SLOTS_CAP = 5;
export const SLOT_UNLOCK_COST = 10;
export const RECIPE_UPGRADE_COST = 3;

export interface RecipeCurveConfig {
  scorePctPerLevel: number;
  multPerLevel: number;
  costs: readonly number[];
  extraCostStep: number;
}

export const RECIPE_CURVES: Record<'tea' | 'alchemy', RecipeCurveConfig> = {
  tea: {
    scorePctPerLevel: 0.35,
    multPerLevel: 0.3,
    costs: [3, 5, 7, 10],
    extraCostStep: 3,
  },
  alchemy: {
    scorePctPerLevel: 0.25,
    multPerLevel: 0.6,
    costs: [4, 6, 9, 13],
    extraCostStep: 4,
  },
};

export function getRecipeUpgradeCost(line: 'tea' | 'alchemy', currentLevel: number): number {
  const curve = RECIPE_CURVES[line];
  const idx = Math.max(0, Math.floor(currentLevel) - 1);
  if (idx < curve.costs.length) {
    return curve.costs[idx];
  }
  const lastCost = curve.costs[curve.costs.length - 1];
  return lastCost + (idx - curve.costs.length + 1) * curve.extraCostStep;
}

export function getRecipeCumulativeBonus(
  line: 'tea' | 'alchemy',
  currentLevel: number
): {
  scorePct: number;
  multBonus: number;
  nextScorePctDelta: number;
  nextMultDelta: number;
} {
  const curve = RECIPE_CURVES[line];
  const bonusLevels = Math.max(0, Math.floor(currentLevel) - 1);
  return {
    scorePct: Math.round(curve.scorePctPerLevel * bonusLevels * 100),
    multBonus: Number((curve.multPerLevel * bonusLevels).toFixed(1)),
    nextScorePctDelta: Math.round(curve.scorePctPerLevel * 100),
    nextMultDelta: curve.multPerLevel,
  };
}

export const SHOP_BOOSTERS: ShopBoosterDefinition[] = [
  {
    id: 'booster_step_insurance',
    name: '步數保險',
    shortEffect: '歸零未達標 +2 步',
    description: '明日戰術保險：當步數歸零且業績尚未達標時，自動觸發補發 +2 步數（每日限一次）。',
    costGold: 2,
    emoji: '🛡️',
  },
  {
    id: 'booster_tea_brick',
    name: '濃縮茶磚',
    shortEffect: '明日首3單靈石×1.5',
    description: '明日戰術補給：明日開門後首 3 次交單，基礎靈石額外 ×1.5。',
    costGold: 3,
    emoji: '🧱',
  },
];

export const SHOP_BOOSTERS_BY_ID: Record<ShopBoosterId, ShopBoosterDefinition> =
  Object.fromEntries(SHOP_BOOSTERS.map((b) => [b.id, b])) as Record<
    ShopBoosterId,
    ShopBoosterDefinition
  >;
