import type { Rarity } from '../types/cosmetics';
import type { LicenseId } from '../types/board';
import type { DifficultyBand, FeatureId } from '../types/season';
import type { CupMilestoneKind } from '../types/weekend';
import tuningRaw from './tuning.json';

export interface TuningConfig {
  dragThresholdPx: number;
  tapMaxDurationMs: number;
  idleHintDelayMs: number;
  jokerHighlightStepMs: number;
  jokerSettleDelayMs: number;
  hapticPulseMs: number;
  sfxMaxPlaybackRate: number;
}

export type TuningPresetName = 'default' | 'snappy';

interface TuningBounds {
  min: number;
  max: number;
}

const TUNING_BOUNDS: Record<keyof TuningConfig, TuningBounds> = {
  dragThresholdPx: { min: 2, max: 32 },
  tapMaxDurationMs: { min: 60, max: 500 },
  idleHintDelayMs: { min: 1000, max: 20000 },
  jokerHighlightStepMs: { min: 40, max: 1200 },
  jokerSettleDelayMs: { min: 40, max: 1200 },
  hapticPulseMs: { min: 5, max: 60 },
  sfxMaxPlaybackRate: { min: 1.0, max: 2.0 },
};

function clampConfig(base: TuningConfig, patch?: Partial<TuningConfig>): TuningConfig {
  const merged: TuningConfig = {
    dragThresholdPx: patch?.dragThresholdPx ?? base.dragThresholdPx,
    tapMaxDurationMs: patch?.tapMaxDurationMs ?? base.tapMaxDurationMs,
    idleHintDelayMs: patch?.idleHintDelayMs ?? base.idleHintDelayMs,
    jokerHighlightStepMs: patch?.jokerHighlightStepMs ?? base.jokerHighlightStepMs,
    jokerSettleDelayMs: patch?.jokerSettleDelayMs ?? base.jokerSettleDelayMs,
    hapticPulseMs: patch?.hapticPulseMs ?? base.hapticPulseMs,
    sfxMaxPlaybackRate: patch?.sfxMaxPlaybackRate ?? base.sfxMaxPlaybackRate,
  };

  const result = { ...base };
  (Object.keys(TUNING_BOUNDS) as Array<keyof TuningConfig>).forEach((key) => {
    const val = merged[key];
    const bounds = TUNING_BOUNDS[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      result[key] = Math.max(bounds.min, Math.min(bounds.max, val));
    }
  });
  return result;
}

export const DEFAULT_TUNING: TuningConfig = clampConfig(tuningRaw.defaults);

export const TUNING_PRESETS: Record<TuningPresetName, TuningConfig> = {
  default: clampConfig(DEFAULT_TUNING, tuningRaw.presets.default),
  snappy: clampConfig(DEFAULT_TUNING, tuningRaw.presets.snappy),
};

let currentTuning: TuningConfig = { ...DEFAULT_TUNING };
const listeners = new Set<(config: TuningConfig) => void>();

function notifyListeners(): void {
  const snapshot = { ...currentTuning };
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getTuning(): TuningConfig {
  return { ...currentTuning };
}

export function setTuning(patch: Partial<TuningConfig>): TuningConfig {
  currentTuning = clampConfig(currentTuning, patch);
  notifyListeners();
  return getTuning();
}

export function resetTuning(): TuningConfig {
  currentTuning = { ...DEFAULT_TUNING };
  notifyListeners();
  return getTuning();
}

export function applyTuningPreset(name: TuningPresetName): TuningConfig {
  const preset = TUNING_PRESETS[name] ?? DEFAULT_TUNING;
  currentTuning = { ...preset };
  notifyListeners();
  return getTuning();
}

export function subscribeTuning(listener: (config: TuningConfig) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const LICENSE_TUNING = {
  defaultTerrainCooldown: 3,
  defaultByproductPityMisses: 5,
  defaultOrderComboScale: 0.25,
  defaultRushMult: 1.5,
  defaultShopRerollBaseCost: 2,
  defaultShopRerollStepCost: 1,
  maxOrderItemLevel: 6,
  shaker: {
    orderComboScale: 0.5,
  },
  frenzy: {
    feverDurationMs: 12000,
    feverScoreMult: 1.8,
    comboMilestoneInterval: 3,
    comboMilestoneFeverCharge: 25,
  },
  blackmarket: {
    darkCuisineOrderMult: 2.0,
    mainOrderLevelBonus: 1,
  },
  toxic: {
    initialToxicMistCells: 2,
    spreadIntervalTicks: 5,
    purifyFeverBonus: 10,
    normalItemDeliverMult: 0.8,
  },
  emptytable: {
    emptyCellGroupSize: 4,
    emptyCellMultPerStep: 0.2,
    emptyCellMultCap: 1.0,
    stageStepsMultiplier: 0.8,
  },
  terrain: {
    terrainCooldownDelta: -1,
    byproductChanceMultiplier: 0.5,
  },
  operator: {
    freeOrderRefreshesPerStage: 2,
    rushOrderMultOverride: 2.0,
    mergeScoreMultiplier: 0.7,
  },
  capital: {
    shopJokerPriceMultiplier: 0.8,
    settleGoldInterestRateBonus: 0.1,
    stageTargetScoreMultiplier: 1.1,
  },
  // Phase 2 new licenses
  skip: {
    minCombo: 4,
    extraLevels: 1,
    mergeScoreMult: 0.5,
  },
  special: {
    darkSkillMult: 2,
    darkDeliveryScoreMult: 0.6,
  },
  tidy: {
    recycleCoinBonus: 1,
    crowdedEmptyThreshold: 4,
    crowdedDeliveryMult: 0.7,
  },
  bounty: {
    bonusChipsMult: 3,
    rushSteps: 6,
    rushMult: 1.5,
    quickScoreMult: 0.7,
  },
  milestones: {
    comboTarget: 10,
    tidyDayCleared: 3,
  },
  shopAxisGuaranteeEvery: 3,
  jokersPhase2: {
    cheerCupMinCombo: 6,
    cheerCupFeverBonus: 10,
    cheerCupCostGold: 5,
    silverNeedleBonusSteps: 1,
    silverNeedleMaxPerRun: 3,
    silverNeedleCostGold: 6,
    oldBroomMinEmptyCells: 6,
    oldBroomBonusGold: 1,
    oldBroomCostGold: 5,
    blackcardSubBountyChipsPct: 0.2,
    blackcardSubCostGold: 7,
  },
} as const;

export const ICE_TUNING = {
  iceSpreadSteps: 10,
  iceMaxRatio: 0.25,
  iceWarningSteps: 3,
  iceAdjacentMergeBonusSteps: 2,
  initialCountdownCycle: [8, 10, 12] as const,
  spreadAnimDurationMs: 420,
} as const;

export const ERRAND_TUNING = {
  /** Minimum day when bounty slot begins alternating with neighborhood errands (Day 1 stays coach-only). */
  startDay: 2,
  /** Minimum empty playable cells required upon order delivery to complete keep_empty errand. */
  keepEmptyMinCells: 6,
  /** Consecutive spawner output ticks (stepTickCount) without recycling to complete no_recycle errand. */
  noRecycleTargetTicks: 8,
  /** Conservative bonus rewards (never mandatory to reach stage targetScore). */
  rewards: {
    skip_merge: { gold: 2, score: 0 },
    clear_obstacle: { gold: 0, score: 60 },
    keep_empty: { gold: 2, score: 0 },
    no_recycle: { gold: 0, score: 80 },
  },
} as const;

export const SEASON_TUNING: {
  readonly bandTierRange: Record<DifficultyBand, { readonly min: number; readonly max: number }>;
  readonly defaultTierByBand: Record<DifficultyBand, number>;
  readonly seasonTimezone: string;
  readonly featureGateMatrix: Record<DifficultyBand, Record<FeatureId, boolean>>;
  readonly recommendedBandThresholds: {
    readonly noviceBelowClearDay: number;
    readonly expertAtOrAboveClearDay: number;
  };
} = {
  bandTierRange: {
    novice: { min: 1, max: 2 },
    normal: { min: 3, max: 5 },
    expert: { min: 6, max: 8 },
  },
  defaultTierByBand: {
    novice: 1,
    normal: 3,
    expert: 6,
  },
  seasonTimezone: 'Asia/Taipei',
  featureGateMatrix: {
    novice: {
      licenseDraft: true,
      iceSpread: true,
      smallErrand: true,
      darkBounty: true,
      shopJokers: true,
      gacha: true,
      rankedBattle: true,
      leaderboard: true,
      weekendRanked: false,
    },
    normal: {
      licenseDraft: true,
      iceSpread: true,
      smallErrand: true,
      darkBounty: true,
      shopJokers: true,
      gacha: true,
      rankedBattle: true,
      leaderboard: true,
      weekendRanked: true,
    },
    expert: {
      licenseDraft: true,
      iceSpread: true,
      smallErrand: true,
      darkBounty: true,
      shopJokers: true,
      gacha: true,
      rankedBattle: true,
      leaderboard: true,
      weekendRanked: true,
    },
  },
  recommendedBandThresholds: {
    noviceBelowClearDay: 3,
    expertAtOrAboveClearDay: 7,
  },
};

export interface GachaTuningConfig {
  readonly ratesByBand: Record<DifficultyBand, Record<Rarity, number>>;
  readonly featuredRate: number;
  readonly srPityByBand: Record<DifficultyBand, number>;
  readonly ssrPityByBand: Record<DifficultyBand, number>;
  readonly pullCostTokens: number;
  readonly tenPullCostTokens: number;
  readonly duplicateShards: Record<Rarity, number>;
  readonly shardExchangePrice: Record<Exclude<Rarity, 'N'>, number>;
  readonly dailyClearTokens: number;
  readonly pullHistoryCap: number;
}

export const GACHA_TUNING: GachaTuningConfig = {
  ratesByBand: {
    novice: { N: 44, R: 35, SR: 17, SSR: 4 },
    normal: { N: 40, R: 35, SR: 20, SSR: 5 },
    expert: { N: 37, R: 34, SR: 23, SSR: 6 },
  },
  featuredRate: 0.5,
  srPityByBand: { novice: 10, normal: 10, expert: 10 },
  ssrPityByBand: { novice: 40, normal: 50, expert: 60 },
  pullCostTokens: 1,
  tenPullCostTokens: 10,
  duplicateShards: { N: 1, R: 3, SR: 10, SSR: 30 },
  shardExchangePrice: { R: 30, SR: 100, SSR: 300 },
  dailyClearTokens: 1,
  pullHistoryCap: 200,
};

// Runtime assertion: every band's disclosed rarity rates must sum to exactly 100% (§4.2)
for (const band of ['novice', 'normal', 'expert'] as const) {
  const rates = GACHA_TUNING.ratesByBand[band];
  const total = rates.N + rates.R + rates.SR + rates.SSR;
  if (Math.abs(total - 100) > 1e-6) {
    throw new Error(`GACHA_TUNING.ratesByBand.${band} must sum to 100, got ${total}`);
  }
}

export const RACE_TUNING = {
  engineVersion: 'race-v1.0',
  milestones: {
    score_rush: {
      targetByBand: { novice: 800, normal: 2000, expert: 4500 },
      stepLimitByBand: { novice: 25, normal: 30, expert: 35 },
    },
    delivery_rush: {
      targetByBand: { novice: 5, normal: 8, expert: 12 },
      stepLimitByBand: { novice: 25, normal: 30, expert: 35 },
    },
    tier_rush: {
      targetByBand: { novice: 4, normal: 5, expert: 6 },
      stepLimitByBand: { novice: 25, normal: 30, expert: 35 },
    },
    thaw_rush: {
      targetByBand: { novice: 3, normal: 4, expert: 7 },
      stepLimitByBand: { novice: 25, normal: 30, expert: 35 },
    },
    combo_rush: {
      targetByBand: { novice: 4, normal: 6, expert: 9 },
      stepLimitByBand: { novice: 25, normal: 30, expert: 35 },
    },
  },
  cpuProfiles: {
    bobo_novice: {
      finishStepMedianRatio: 1.18,
      finishStepSigma: 0.14,
      curveExponent: 1.0,
      mistakeRate: 0.22,
    },
    ahong_novice: {
      finishStepMedianRatio: 1.24,
      finishStepSigma: 0.14,
      curveExponent: 1.05,
      mistakeRate: 0.25,
    },
    mimi_novice: {
      finishStepMedianRatio: 0.94,
      finishStepSigma: 0.18,
      curveExponent: 0.72,
      mistakeRate: 0.2,
    },
    danny_novice: {
      finishStepMedianRatio: 0.98,
      finishStepSigma: 0.13,
      curveExponent: 1.0,
      mistakeRate: 0.1,
    },
    dandan_novice: {
      finishStepMedianRatio: 0.96,
      finishStepSigma: 0.17,
      curveExponent: 1.38,
      mistakeRate: 0.16,
    },
    mimi_normal: {
      finishStepMedianRatio: 0.84,
      finishStepSigma: 0.18,
      curveExponent: 0.7,
      mistakeRate: 0.18,
    },
    danny_normal: {
      finishStepMedianRatio: 0.86,
      finishStepSigma: 0.13,
      curveExponent: 1.0,
      mistakeRate: 0.08,
    },
    dandan_normal: {
      finishStepMedianRatio: 0.82,
      finishStepSigma: 0.18,
      curveExponent: 1.42,
      mistakeRate: 0.14,
    },
    mimi_expert: {
      finishStepMedianRatio: 0.74,
      finishStepSigma: 0.17,
      curveExponent: 0.68,
      mistakeRate: 0.15,
    },
    danny_expert: {
      finishStepMedianRatio: 0.76,
      finishStepSigma: 0.12,
      curveExponent: 1.0,
      mistakeRate: 0.06,
    },
    dandan_expert: {
      finishStepMedianRatio: 0.72,
      finishStepSigma: 0.18,
      curveExponent: 1.45,
      mistakeRate: 0.12,
    },
  },
  tierSpeedStepPerTier: 0.03,
  cpuRatingByBand: {
    novice: 900,
    normal: 1100,
    expert: 1300,
  },
  cpuRatingTierStep: 25,
  ratingStart: 1000,
  ratingK: 24,
  abandonRatingFactor: 0.5,
  abandonRatingCap: 10,
  seasonSoftResetRatio: 0.5,
  rewards: {
    win: 2,
    draw: 1,
    lose: 0,
    dailyRewardCap: 3,
    noviceRewardFactor: 0.5,
  },
  startingCoins: 100,
  historyCap: 50,
  weekendTimeLimitSec: 180,
  weekendFixedMilestoneId: 'score_rush',
  cpuActionPerStepRatio: 2.6,
  ratingTitles: [
    { minRating: 0, title: '煉氣一層試用生', badge: '試用' },
    { minRating: 950, title: '煉氣三層打工仔', badge: '打工' },
    { minRating: 1080, title: '築基雪克手', badge: '雪克' },
    { minRating: 1200, title: '金丹外送王', badge: '外送' },
    { minRating: 1350, title: '巷口翻桌王', badge: '茶王' },
  ],
} as const;

export interface LeaderboardRewardTierTuning {
  readonly id: 'top1' | 'top3' | 'top10pct' | 'top30pct' | 'participation';
  readonly label: string;
  readonly conditionText: string;
  readonly maxRank?: number;
  readonly minPercentile?: number;
  readonly minRuns?: number;
  readonly rewardIdsByBand: Record<DifficultyBand, readonly string[]>;
}

export interface LeaderboardTuningConfig {
  readonly appVersion: string;
  readonly pointsVersion: number;
  readonly baseScale: number;
  readonly ratioCap: number;
  readonly clearBonus: number;
  readonly orderPointEach: number;
  readonly orderCap: number;
  readonly bestRunsCount: number;
  readonly boardTopK: number;
  readonly npcCountPerBand: number;
  readonly minPlayersForPercentile: number;
  readonly participationMinRuns: number;
  readonly keepSeasons: number;
  readonly clockRollbackWarnDays: number;
  readonly outboxRetryBackoffMs: number;
  readonly bandMultiplier: Record<DifficultyBand, number>;
  readonly npcRevealStartRatio: number;
  readonly npcRevealEndRatio: number;
  readonly npcScoreBoundsByBand: Record<
    DifficultyBand,
    {
      readonly minTotal: number;
      readonly maxTotal: number;
      readonly bestRunMinRatio: number;
      readonly bestRunMaxRatio: number;
    }
  >;
  readonly rewardTiers: readonly LeaderboardRewardTierTuning[];
}

export const LEADERBOARD_TUNING: LeaderboardTuningConfig = {
  appVersion: '2.0.0',
  pointsVersion: 1,
  baseScale: 1000,
  ratioCap: 2.5,
  clearBonus: 200,
  orderPointEach: 10,
  orderCap: 15,
  bestRunsCount: 12,
  boardTopK: 50,
  npcCountPerBand: 30,
  minPlayersForPercentile: 20,
  participationMinRuns: 3,
  keepSeasons: 2,
  clockRollbackWarnDays: 1,
  outboxRetryBackoffMs: 15000,
  bandMultiplier: {
    novice: 1.0,
    normal: 1.0,
    expert: 1.0,
  },
  npcRevealStartRatio: 0.16,
  npcRevealEndRatio: 1.0,
  npcScoreBoundsByBand: {
    novice: { minTotal: 3200, maxTotal: 25500, bestRunMinRatio: 0.11, bestRunMaxRatio: 0.17 },
    normal: { minTotal: 4200, maxTotal: 28200, bestRunMinRatio: 0.11, bestRunMaxRatio: 0.16 },
    expert: { minTotal: 5200, maxTotal: 30600, bestRunMinRatio: 0.1, bestRunMaxRatio: 0.15 },
  },
  rewardTiers: [
    {
      id: 'top1',
      label: '魁首',
      conditionText: '本檔第 1 名',
      maxRank: 1,
      rewardIdsByBand: {
        novice: ['lb_title_novice_top1', 'lb_frame_novice_gold', 'lb_headgear_novice_crown'],
        normal: ['lb_title_normal_top1', 'lb_frame_normal_gold', 'lb_headgear_normal_crown'],
        expert: ['lb_title_expert_top1', 'lb_frame_expert_gold', 'lb_headgear_expert_crown'],
      },
    },
    {
      id: 'top3',
      label: '前三',
      conditionText: '名次 ≤ 3',
      maxRank: 3,
      rewardIdsByBand: {
        novice: ['lb_title_novice_top3', 'lb_frame_novice_silver'],
        normal: ['lb_title_normal_top3', 'lb_frame_normal_silver'],
        expert: ['lb_title_expert_top3', 'lb_frame_expert_silver'],
      },
    },
    {
      id: 'top10pct',
      label: '前 10%',
      conditionText: '百分位 ≥ 90%',
      minPercentile: 90,
      rewardIdsByBand: {
        novice: ['lb_title_novice_top10', 'lb_frame_novice_bronze'],
        normal: ['lb_title_normal_top10', 'lb_frame_normal_bronze'],
        expert: ['lb_title_expert_top10', 'lb_frame_expert_bronze'],
      },
    },
    {
      id: 'top30pct',
      label: '前 30%',
      conditionText: '百分位 ≥ 70%',
      minPercentile: 70,
      rewardIdsByBand: {
        novice: ['lb_prop_novice_shaker'],
        normal: ['lb_prop_normal_shaker'],
        expert: ['lb_prop_expert_shaker'],
      },
    },
    {
      id: 'participation',
      label: '參與紀念',
      conditionText: '本季至少完成 3 局',
      minRuns: 3,
      rewardIdsByBand: {
        novice: ['lb_slip_novice_memorial'],
        normal: ['lb_slip_normal_memorial'],
        expert: ['lb_slip_expert_memorial'],
      },
    },
  ],
};

export interface WeekendTuningConfig {
  readonly practiceEnabled: boolean;
  readonly practiceDailyRewardCap: {
    readonly gold: number;
    readonly score: number;
    readonly runs: number;
  };
  readonly cupAttemptsMax: number;
  readonly cupTierByBand: Record<DifficultyBand, number>;
  readonly cupMilestoneTargetByBand: Record<
    CupMilestoneKind,
    Record<DifficultyBand, number>
  >;
  readonly cupPoints: {
    readonly baseScale: number;
    readonly ratioCap: number;
    readonly stepBonusEach: number;
    readonly orderPointEach: number;
    readonly obstaclePointEach: number;
    readonly tierPointMap: Record<number, number>;
  };
  readonly cupLicensePool: readonly LicenseId[];
  readonly limitedOrderMilestones: readonly [number, number, number];
  readonly limitedOrderMilestoneRewardIds: readonly [string, string, string];
  readonly affinityPerEpisode: number;
  readonly affinityPerOrder: number;
  readonly affinityTitleThresholds: readonly [number, number, number];
  readonly maxRerunGapWeeks: number;
  readonly eventRotation: readonly string[];
  readonly keepWeekends: number;
  readonly cupNpcCountPerBand: number;
}

export const WEEKEND_TUNING: WeekendTuningConfig = {
  practiceEnabled: true,
  practiceDailyRewardCap: {
    gold: 30,
    score: 1500,
    runs: 3,
  },
  cupAttemptsMax: 3,
  cupTierByBand: {
    novice: 2,
    normal: 4,
    expert: 7,
  },
  cupMilestoneTargetByBand: {
    score: { novice: 800, normal: 1800, expert: 3600 },
    orders: { novice: 5, normal: 8, expert: 11 },
    clearObstacles: { novice: 4, normal: 6, expert: 9 },
    tier: { novice: 4, normal: 5, expert: 6 },
  },
  cupPoints: {
    baseScale: 1000,
    ratioCap: 2.5,
    stepBonusEach: 5,
    orderPointEach: 120,
    obstaclePointEach: 160,
    tierPointMap: {
      1: 100,
      2: 250,
      3: 480,
      4: 800,
      5: 1200,
      6: 1650,
    },
  },
  cupLicensePool: [
    'license_shaker',
    'license_frenzy',
    'license_blackmarket',
    'license_toxic',
    'license_emptytable',
    'license_terrain',
    'license_operator',
    'license_capital',
  ],
  limitedOrderMilestones: [3, 6, 10],
  limitedOrderMilestoneRewardIds: ['wk_order_m3', 'wk_order_m6', 'wk_order_m10'],
  affinityPerEpisode: 10,
  affinityPerOrder: 2,
  affinityTitleThresholds: [10, 25, 45],
  maxRerunGapWeeks: 6,
  eventRotation: [
    'evt_dandan_market',
    'evt_mimi_tipsy_date',
    'evt_danny_cat_patrol',
    'evt_ahong_bento_rush',
  ],
  keepWeekends: 12,
  cupNpcCountPerBand: 15,
};
