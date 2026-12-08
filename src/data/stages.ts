import type { BoardLayoutConfig, EndlessScalingConfig, StageConfig, UiFeatureFlag } from '../types/board';

// Day 1：缺角破茶桌（5×6）
export const LAYOUT_BROKEN_TABLE: BoardLayoutConfig = {
  id: 'layout_broken_table',
  name: '缺角破茶桌',
  asciiMap: [
    '_...._',
    'W....W',
    '......',
    'W....W',
    '_...._',
  ],
  voidDecorations: [
    { row: 0, col: 0, propAssetId: 'void_crack_tl' },
    { row: 0, col: 5, propAssetId: 'void_crack_tr' },
    { row: 4, col: 0, propAssetId: 'void_stool_bl' },
    { row: 4, col: 5, propAssetId: 'void_abacus_br' },
  ],
};

// Day 2：標準木桌 ＋ 破瓦礫 ＋ 聚靈脈格（6×6）
export const LAYOUT_STANDARD_WOOD: BoardLayoutConfig = {
  id: 'layout_standard_wood',
  name: '巷口標準木桌',
  asciiMap: [
    'V....V',
    '.R..R.',
    '......',
    '......',
    '.R..R.',
    'V....V',
  ],
};

// Day 3：雷劫梅雨焦土桌（6×6）
export const LAYOUT_SCORCHED_RAIN: BoardLayoutConfig = {
  id: 'layout_scorched_rain',
  name: '雷劫梅雨茶桌',
  asciiMap: [
    '_.VV._',
    'S....S',
    '..II..',
    '......',
    'S....S',
    '_.VV._',
  ],
};

// Day 4：毒霧煉丹桌（6×6）
export const LAYOUT_TOXIC_LAB: BoardLayoutConfig = {
  id: 'layout_toxic_lab',
  name: '煉丹爆炸毒霧桌',
  asciiMap: [
    'T....T',
    '.W..W.',
    '..VV..',
    '......',
    '.R..R.',
    'T....T',
  ],
};

// Day 5：中空八卦陣（7×7，中央鏤空放八卦爐裝飾）
export const LAYOUT_BAGUA_RING: BoardLayoutConfig = {
  id: 'layout_bagua_ring',
  name: '中空八卦陣',
  asciiMap: [
    '_.I.I._',
    '.......',
    'I_..._I',
    'V_..._V',
    'I_..._I',
    '.......',
    '_.V.V._',
  ],
};

// Day 6：雙島木橋桌（6×7）
export const LAYOUT_TWIN_ISLAND: BoardLayoutConfig = {
  id: 'layout_twin_island',
  name: '雙島木橋桌',
  asciiMap: [
    '..._...',
    '..._...',
    '...V...',
    '..._...',
    '..._...',
    '..._...',
  ],
};

// Day 7：複合終極地形（7×7）
export const LAYOUT_FINAL_TRIBULATION: BoardLayoutConfig = {
  id: 'layout_final_tribulation',
  name: '月終大劫檢定桌',
  asciiMap: [
    '_V...V_',
    'S.I.I.S',
    '.......',
    '.V.R.V.',
    '.......',
    'S.W.W.S',
    '_V...V_',
  ],
};

export const LAYOUTS: BoardLayoutConfig[] = [
  LAYOUT_BROKEN_TABLE,
  LAYOUT_STANDARD_WOOD,
  LAYOUT_SCORCHED_RAIN,
  LAYOUT_TOXIC_LAB,
  LAYOUT_BAGUA_RING,
  LAYOUT_TWIN_ISLAND,
  LAYOUT_FINAL_TRIBULATION,
];

export const LAYOUTS_BY_ID: Record<string, BoardLayoutConfig> = Object.fromEntries(
  LAYOUTS.map((l) => [l.id, l])
);

const DAY_1_FEATURES: UiFeatureFlag[] = [
  'board_grid',
  'orders_3slot',
  'recycle_bin',
  'shop_diorama',
];

const DAY_2_FEATURES: UiFeatureFlag[] = [
  ...DAY_1_FEATURES,
  'group_merge_3_5',
  'toppings_system',
  'joker_bar_5slot',
  'starter_select',
  'wholesale_shop',
];

const DAY_3_FEATURES: UiFeatureFlag[] = [
  ...DAY_2_FEATURES,
  'fever_shaker_bar',
  'street_events',
];

const DAY_4_FEATURES: UiFeatureFlag[] = [
  ...DAY_3_FEATURES,
  'dark_recipe_book',
  'prank_delivery_btn',
  'special_brew_skills',
];

const DAY_6_FEATURES: UiFeatureFlag[] = [
  ...DAY_4_FEATURES,
  'coop_sword_slot',
];

const DAY_7_CLEAR_FEATURES: UiFeatureFlag[] = [
  ...DAY_6_FEATURES,
  'endless_mode',
  'difficulty_tiers',
  'gacha_machine',
];

export const STAGES: StageConfig[] = [
  {
    day: 1,
    title: '破店開張：師父跑路與算盤烏龜',
    targetScore: 300,
    maxSteps: 18,
    layoutId: 'layout_broken_table',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    unlockedFeatures: DAY_1_FEATURES,
    introEpisodeId: 'ep_day_01_intro',
    clearEpisodeId: 'ep_day_01_clear',
    mechanics: {},
  },
  {
    day: 2,
    title: '午夜秘密客：鑲鑽飛劍與假髮危機',
    targetScore: 850,
    maxSteps: 22,
    layoutId: 'layout_standard_wood',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    unlockedFeatures: DAY_2_FEATURES,
    introEpisodeId: 'ep_day_02_intro',
    clearEpisodeId: 'ep_day_02_clear',
    mechanics: {},
  },
  {
    day: 3,
    title: '梅雨雷劫季：違停飛劍與瘋狂雪克',
    targetScore: 2200,
    maxSteps: 25,
    layoutId: 'layout_scorched_rain',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    unlockedFeatures: DAY_3_FEATURES,
    introEpisodeId: 'ep_day_03_intro',
    clearEpisodeId: 'ep_day_03_clear',
    mechanics: {
      hasThunderStrikes: true,
      hasFeverMode: true,
    },
  },
  {
    day: 4,
    title: '煉丹房大爆炸：微醺酒仙與臭豆腐丹',
    targetScore: 5500,
    maxSteps: 30,
    layoutId: 'layout_toxic_lab',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    unlockedFeatures: DAY_4_FEATURES,
    introEpisodeId: 'ep_day_04_intro',
    clearEpisodeId: 'ep_day_04_clear',
    mechanics: {
      hasToxicMist: true,
      hasFeverMode: true,
    },
  },
  {
    day: 5,
    title: '寒冰停電夜：靈力費催繳與飛升黑幕',
    targetScore: 15000,
    maxSteps: 32,
    layoutId: 'layout_bagua_ring',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    unlockedFeatures: DAY_4_FEATURES,
    introEpisodeId: 'ep_day_05_intro',
    clearEpisodeId: 'ep_day_05_clear',
    mechanics: {
      hasFeverMode: true,
    },
  },
  {
    day: 6,
    title: '妖獸團購襲擊：外門夜市大混戰',
    targetScore: 40000,
    maxSteps: 35,
    layoutId: 'layout_twin_island',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    unlockedFeatures: DAY_6_FEATURES,
    introEpisodeId: 'ep_day_06_intro',
    clearEpisodeId: 'ep_day_06_clear',
    mechanics: {
      hasMovingGoblin: true,
      hasFeverMode: true,
    },
  },
  {
    day: 7,
    title: '月終大劫：煉氣三層檢定考',
    targetScore: 120000,
    maxSteps: 35,
    layoutId: 'layout_final_tribulation',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    unlockedFeatures: DAY_7_CLEAR_FEATURES,
    introEpisodeId: 'ep_day_07_intro',
    clearEpisodeId: 'ep_day_07_clear',
    mechanics: {
      hasThunderStrikes: true,
      hasToxicMist: true,
      hasMovingGoblin: true,
      hasFeverMode: true,
    },
  },
];

export const STAGES_BY_DAY: Record<number, StageConfig> = Object.fromEntries(
  STAGES.map((s) => [s.day, s])
);

export const ENDLESS_SCALING_CONFIG: EndlessScalingConfig = {
  baseDay: 7,
  baseTargetScore: 120000,
  scoreGrowthPerDay: 1.45,
  maxTargetScoreCap: 1_000_000_000_000, // 1T safety cap
  baseMaxSteps: 35,
  stepBonusIntervalDays: 3,
  maxStepsCap: 45,
  layoutRotationIds: [
    'layout_final_tribulation',
    'layout_bagua_ring',
    'layout_twin_island',
    'layout_toxic_lab',
    'layout_scorched_rain',
  ],
};

export function getEndlessTargetScore(day: number): number {
  const endlessShift = Math.max(1, day - ENDLESS_SCALING_CONFIG.baseDay);
  const raw = Math.round(
    ENDLESS_SCALING_CONFIG.baseTargetScore *
      Math.pow(ENDLESS_SCALING_CONFIG.scoreGrowthPerDay, endlessShift)
  );
  if (!Number.isFinite(raw)) return ENDLESS_SCALING_CONFIG.maxTargetScoreCap;
  return Math.min(ENDLESS_SCALING_CONFIG.maxTargetScoreCap, Math.max(120000, raw));
}

export function getStageForDay(day: number): StageConfig {
  if (day <= 7) {
    return STAGES_BY_DAY[day] ?? STAGES_BY_DAY[1];
  }
  const endlessShift = day - ENDLESS_SCALING_CONFIG.baseDay;
  const layoutIndex = (endlessShift - 1) % ENDLESS_SCALING_CONFIG.layoutRotationIds.length;
  const layoutId = ENDLESS_SCALING_CONFIG.layoutRotationIds[layoutIndex] ?? 'layout_final_tribulation';
  const bonusSteps = Math.floor((endlessShift - 1) / ENDLESS_SCALING_CONFIG.stepBonusIntervalDays);
  const maxSteps = Math.min(
    ENDLESS_SCALING_CONFIG.maxStepsCap,
    ENDLESS_SCALING_CONFIG.baseMaxSteps + bonusSteps
  );

  return {
    day,
    title: `24H 無盡大夜班：第 ${endlessShift} 夜`,
    targetScore: getEndlessTargetScore(day),
    maxSteps,
    layoutId,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    unlockedFeatures: DAY_7_CLEAR_FEATURES,
    isEndless: true,
    mechanics: {
      hasThunderStrikes: true,
      hasToxicMist: endlessShift % 2 === 1 || endlessShift >= 4,
      hasMovingGoblin: endlessShift % 2 === 0 || endlessShift >= 3,
      hasFeverMode: true,
    },
  };
}

export function getUnlockedFeaturesForDay(day: number): UiFeatureFlag[] {
  if (day >= 7) return DAY_7_CLEAR_FEATURES;
  return STAGES_BY_DAY[day]?.unlockedFeatures ?? DAY_1_FEATURES;
}
