/**
 * src/engine-v2/stageConfig.ts
 * 單一可熱調設定檔：5 位隊長、首章 5 關（含碎冰／浮空炮台／Boss 雙核破盾）、三池軟硬上限與播速預算。
 * 平衡微調只需改動本檔與 jokers.ts 即可即時跑 sim_engine_v2.ts 驗證。
 */

import type {
  CaptainId,
  CaptainProfile,
  CupKind,
  FlavorCountPreset,
  ScoringFormulaConfig,
  StageConfig,
  StageId,
} from './types';

export const CUP_KINDS: readonly CupKind[] = ['qingcha', 'boba', 'mint', 'oolong'];

export const CAPTAIN_IDS: readonly CaptainId[] = ['bobo', 'danny', 'ahong', 'dandan', 'mimi'];

export const STAGE_IDS: readonly StageId[] = [
  'stage_1_order',
  'stage_2_ice',
  'stage_3_grand_order',
  'stage_4_floating_turret',
  'stage_5_boss_landlady',
];

export const STARTER_CAPTAIN_IDS: readonly CaptainId[] = ['bobo', 'danny'];

export function getActiveCupKinds(flavorCount: FlavorCountPreset): readonly CupKind[] {
  return CUP_KINDS.slice(0, flavorCount);
}

/** 盤面與訂單統一使用完全一致的口味名稱與純色標示 */
export const CUP_KIND_META: Readonly<
  Record<CupKind, { readonly label: string; readonly shortLabel: string; readonly bgHex: string }>
> = {
  qingcha: { label: '青靈茶', shortLabel: '青靈茶', bgHex: '#9FD48B' },
  boba: { label: '靈珠奶', shortLabel: '靈珠奶', bgHex: '#F0C070' },
  mint: { label: '薄荷露', shortLabel: '薄荷露', bgHex: '#84CBE8' },
  oolong: { label: '烏龍茶', shortLabel: '烏龍茶', bgHex: '#D6A4E8' },
};

export const CAPTAIN_PROFILES: Readonly<Record<CaptainId, CaptainProfile>> = {
  bobo: {
    id: 'bobo',
    name: '波波（橫排貫穿）',
    shortName: '波波',
    pronoun: '她',
    standeeAssetKey: 'standee_bobo',
    portraitAssetKey: 'char_bobo_base',
    shapeLabel: '橫 3 ／ 整橫排',
    roleSummary: 'Lv.2 橫3格 ／ Lv.3 整橫排 ／ Lv.4 整橫排＋上下中心各1格',
    passiveLabel: '精準橫掃基準',
    starterUnlocked: true,
    unlockStageId: null,
    captainCellEfficiency: 1.9,
    corruptionBonusMult: 2.0,
  },
  danny: {
    id: 'danny',
    name: '丹尼（九宮毒爆）',
    shortName: '丹尼',
    pronoun: '他',
    standeeAssetKey: 'standee_danny',
    portraitAssetKey: 'char_danny_base',
    shapeLabel: '十字 ／ 九宮格',
    roleSummary: 'Lv.2 十字5格 ／ Lv.3 九宮格9格 ／ Lv.4 擴散菱形13格',
    passiveLabel: '廣域連環反殺',
    starterUnlocked: true,
    unlockStageId: null,
    captainCellEfficiency: 0.54,
    corruptionBonusMult: 1.0,
  },
  ahong: {
    id: 'ahong',
    name: '阿宏（直欄準時）',
    shortName: '阿宏',
    pronoun: '他',
    standeeAssetKey: 'char_ahong_base',
    portraitAssetKey: 'char_ahong_base',
    shapeLabel: '直 3 ／ 整直欄',
    roleSummary: 'Lv.2 直3格 ／ Lv.3 整直欄 ／ Lv.4 整直欄＋左右中心各1格',
    passiveLabel: '準時收工：滿格加權 +35%',
    starterUnlocked: false,
    unlockStageId: 'stage_1_order',
    captainCellEfficiency: 1.54,
    corruptionBonusMult: 2.0,
    fullSolidBonusRateOverride: 0.35,
  },
  dandan: {
    id: 'dandan',
    name: '旦旦（斜向串場）',
    shortName: '旦旦',
    pronoun: '她',
    standeeAssetKey: 'standee_dandan',
    portraitAssetKey: 'char_dandan_base',
    shapeLabel: '小 X ／ 雙對角',
    roleSummary: 'Lv.2 小X 5格 ／ Lv.3 雙對角線 X ／ Lv.4 雙對角 X＋4正交護劍',
    passiveLabel: '豪氣串場：連環每副彈 BaseAdd +15',
    starterUnlocked: false,
    unlockStageId: 'stage_2_ice',
    captainCellEfficiency: 0.35,
    corruptionBonusMult: 1.0,
    chainBaseAddPerBomb: 15,
  },
  mimi: {
    id: 'mimi',
    name: '米米（星芒留底）',
    shortName: '米米',
    pronoun: '她',
    standeeAssetKey: 'standee_mimi',
    portraitAssetKey: 'char_mimi_base',
    shapeLabel: '2×2 ／ 長十字',
    roleSummary: 'Lv.2 緊湊2×2 ／ Lv.3 長十字9格 ／ Lv.4 星芒13格',
    passiveLabel: '保溫留底：Lv.3+ 主杯清場後原格留降 1 階餘溫杯',
    starterUnlocked: false,
    unlockStageId: 'stage_3_grand_order',
    captainCellEfficiency: 0.54,
    corruptionBonusMult: 1.0,
    retainResidualOnLv3Plus: true,
  },
};

export const SCORING_CONFIG: ScoringFormulaConfig = {
  tierBaseCellScore: {
    1: 15,
    2: 38,
    3: 82,
    4: 160,
  },
  /** solidCoverageMult = 0.5 + 0.5 * (solidCount / totalFootprintCount) */
  coverageMultFloor: 0.5,
  /** 滿格加權：範圍內全為實心杯（0 空格）觸發 +25%（阿宏為 +35%） */
  fullSolidBonusRate: 0.25,
  /** 前 2 連每連 +0.35x（1 連 1.35x、2 連 1.70x），第 3 連起 +0.15x，硬封頂 2.20x */
  chainMultStep: 0.35,
  chainMultInitialSteps: 2,
  chainMultLateStep: 0.15,
  chainMultHardCap: 2.2,
  /** BuildMult 軟上限 >2.50 溢出折半，硬封頂 3.50x */
  buildMultSoftCapThreshold: 2.5,
  buildMultSoftCapSlope: 0.5,
  buildMultHardCap: 3.5,
  /** 第 2 關碎冰僅裂冰未破（2->1）給予原格底分 50% 回饋 */
  iceCrackScoreRatio: 0.5,
  /** Boss 汙染格被 Lv.2+ 炸彈捲入觸發 3 倍黑暗反殺分 */
  corruptionCounterMult: 3.0,
  /** 預設 false；第 5 關以 stage.modifiers.ripeOnlyForCounterBonus 覆蓋為 true */
  ripeOnlyForCounterBonus: false,
  /** Lv.1 單格保底清除固定得分（不吃滿格加權） */
  lv1FallbackScore: 20,
  /** 觸發 Lv.1 軟鎖保底該回合的後續天降得分封頂（預設 0） */
  fallbackCascadeScoreCap: 0,
  /** 每完成一條精準訂單的額外主動得分獎勵 */
  orderLineClearBonus: 120,
  /** Lv.1 天降 3+ 連消設定 */
  cascadeBaseCellScore: 10,
  cascadeFlavorMult: {
    3: 1.0,
    4: 1.5,
  },
  cascadeWaveMultTable: [1.0, 0.9, 0.45, 0.35],
  cascadeExtraCellBonus: 0.15,
  maxCascadeWaves: 4,
  lv1FallbackMode: 'softlock_only',
};

/** 3D 播速估算常數（單回合總演出含 3 法寶並行快閃壓在 <= 3500ms） */
export const PLAYBACK_BUDGET_MS = {
  maxTotalMs: 3500,
  blastBaseMs: 360,
  blastPerSubWaveMs: 180,
  dropBaseMs: 260,
  cascadeBaseWaveMs: 380,
  cascadeSpeedStep: 0.45,
  cascadeMaxSpeed: 2.5,
} as const;

export const STAGE_CONFIGS: Readonly<Record<StageId, StageConfig>> = {
  stage_1_order: {
    id: 'stage_1_order',
    stageNumber: 1,
    name: '第 1 關｜常規訂單入門',
    shortName: '關1・訂單',
    description:
      '5 回合達標目標分並精準炸出指定階級杯（合過頭升階不算進度），開局直達核心合併與滿格爆發。',
    defaultBoardSize: 5,
    defaultFlavorCount: 3,
    maxTurns: 5,
    targetScore: 1850,
    flavorWeights: { qingcha: 1, boba: 1, mint: 1, oolong: 1 },
    orders: [
      {
        id: 'ord_s1_qingcha_lv2',
        label: 'Lv.2 青靈茶',
        kind: 'qingcha',
        exactTier: 2,
        requiredCount: 3,
      },
      {
        id: 'ord_s1_boba_lv2',
        label: 'Lv.2 靈珠奶',
        kind: 'boba',
        exactTier: 2,
        requiredCount: 2,
      },
    ],
    corruption: {
      enabled: false,
      spawnIntervalTurns: 0,
      spawnCount: 0,
      initialCountdown: 0,
      spreadCountOnZero: 0,
      lockFailRatio: 1,
    },
    modifiers: {
      initialIceCount: 0,
      floatingBombs: false,
      ripeOnlyForCounterBonus: false,
      enableMidStageDraft: false,
      bossShieldMax: 0,
      modifierBadge: null,
      modifierSummary: null,
    },
    unlockRewards: {
      captainId: 'ahong',
      jokerIds: ['joker_dandan_cheercup'],
    },
  },

  stage_2_ice: {
    id: 'stage_2_ice',
    stageNumber: 2,
    name: '第 2 關｜冷飲碎冰考驗',
    shortName: '關2・碎冰',
    description:
      '開局出現 4 格 2 層厚冰（不可拖曳、算實心格）；單炸削 1 層給 50% 分，同回合雙連環重疊直接瞬破 2 層！',
    defaultBoardSize: 5,
    defaultFlavorCount: 3,
    maxTurns: 5,
    targetScore: 1950,
    flavorWeights: { qingcha: 1, boba: 1, mint: 1, oolong: 1 },
    orders: [
      {
        id: 'ord_s2_mint_lv2',
        label: 'Lv.2 薄荷露',
        kind: 'mint',
        exactTier: 2,
        requiredCount: 3,
      },
    ],
    corruption: {
      enabled: false,
      spawnIntervalTurns: 0,
      spawnCount: 0,
      initialCountdown: 0,
      spreadCountOnZero: 0,
      lockFailRatio: 1,
    },
    modifiers: {
      initialIceCount: 4,
      floatingBombs: false,
      ripeOnlyForCounterBonus: false,
      enableMidStageDraft: true,
      bossShieldMax: 0,
      modifierBadge: '碎冰×4',
      modifierSummary: '2 層冰殼單炸削 1 層，2 連重疊直接瞬破',
    },
    unlockRewards: {
      captainId: 'dandan',
      jokerIds: ['joker_ahong_old_broom', 'joker_mimi_thermos'],
    },
  },

  stage_3_grand_order: {
    id: 'stage_3_grand_order',
    stageNumber: 3,
    name: '第 3 關｜尖峰大盤雙單',
    shortName: '關3・大盤',
    description:
      '6×6 四口味大盤面雙訂單衝分，考驗囤彈連環與精準控階（Lv.3 靈珠奶切勿合過頭）。',
    defaultBoardSize: 6,
    defaultFlavorCount: 4,
    maxTurns: 5,
    targetScore: 2500,
    flavorWeights: { qingcha: 1, boba: 1, mint: 1, oolong: 1 },
    orders: [
      {
        id: 'ord_s3_oolong_lv2',
        label: 'Lv.2 烏龍茶',
        kind: 'oolong',
        exactTier: 2,
        requiredCount: 3,
      },
      {
        id: 'ord_s3_boba_lv3',
        label: 'Lv.3 靈珠奶',
        kind: 'boba',
        exactTier: 3,
        requiredCount: 1,
      },
    ],
    corruption: {
      enabled: false,
      spawnIntervalTurns: 0,
      spawnCount: 0,
      initialCountdown: 0,
      spreadCountOnZero: 0,
      lockFailRatio: 1,
    },
    modifiers: {
      initialIceCount: 0,
      floatingBombs: false,
      ripeOnlyForCounterBonus: false,
      enableMidStageDraft: true,
      bossShieldMax: 0,
      modifierBadge: '6×6 雙單',
      modifierSummary: '4 口味大盤面，第 2 回合末開放三軸 3 選 1',
    },
    unlockRewards: {
      captainId: 'mimi',
      jokerIds: ['joker_mimi_silver_needle', 'joker_dandan_blackcard'],
    },
  },

  stage_4_floating_turret: {
    id: 'stage_4_floating_turret',
    stageNumber: 4,
    name: '第 4 關｜浮空炮台詞條',
    shortName: '關4・浮空',
    description:
      '規則反轉「浮空炮台」：所有 Lv.2+ 高階炸彈杯懸浮定格原位不下落，下方 Lv.1 繞過浮空杯自動填補！',
    defaultBoardSize: 6,
    defaultFlavorCount: 4,
    maxTurns: 5,
    targetScore: 2650,
    flavorWeights: { qingcha: 1, boba: 1, mint: 1, oolong: 1 },
    orders: [
      {
        id: 'ord_s4_qingcha_lv2',
        label: 'Lv.2 青靈茶',
        kind: 'qingcha',
        exactTier: 2,
        requiredCount: 3,
      },
      {
        id: 'ord_s4_mint_lv2',
        label: 'Lv.2 薄荷露',
        kind: 'mint',
        exactTier: 2,
        requiredCount: 2,
      },
    ],
    corruption: {
      enabled: false,
      spawnIntervalTurns: 0,
      spawnCount: 0,
      initialCountdown: 0,
      spreadCountOnZero: 0,
      lockFailRatio: 1,
    },
    modifiers: {
      initialIceCount: 0,
      floatingBombs: true,
      ripeOnlyForCounterBonus: false,
      enableMidStageDraft: true,
      bossShieldMax: 0,
      modifierBadge: '反轉：浮空炮台',
      modifierSummary: 'Lv.2+ 高階杯懸浮定格原位，Lv.1 繞行補料',
    },
    unlockRewards: {
      jokerIds: ['joker_abacus_turtle'],
    },
  },

  stage_5_boss_landlady: {
    id: 'stage_5_boss_landlady',
    stageNumber: 5,
    name: '第 5 關｜包租婆臨界催租',
    shortName: '關5・Boss',
    description:
      'Boss 尾關（6 回合）：須分數達標並打破 2 層催租護盾（連環或 Lv.3+ 主杯各削 1 盾）；僅硬扛至「汙1」才享 3× 反殺！',
    defaultBoardSize: 6,
    defaultFlavorCount: 4,
    maxTurns: 6,
    targetScore: 3200,
    flavorWeights: { qingcha: 1, boba: 1, mint: 1, oolong: 1 },
    orders: [],
    corruption: {
      enabled: true,
      spawnIntervalTurns: 2,
      spawnCount: 2,
      initialCountdown: 2,
      spreadCountOnZero: 1,
      lockFailRatio: 0.6,
    },
    modifiers: {
      initialIceCount: 0,
      floatingBombs: false,
      ripeOnlyForCounterBonus: true,
      enableMidStageDraft: true,
      bossShieldMax: 2,
      modifierBadge: 'Boss：臨界汙1＋雙核盾',
      modifierSummary: '僅汙1享3×反殺；連環或Lv.3+各削1盾（同時破2盾）',
    },
    unlockRewards: {
      jokerIds: [],
    },
  },
};
