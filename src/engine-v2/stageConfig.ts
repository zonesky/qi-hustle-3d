/**
 * src/engine-v2/stageConfig.ts
 * 單一可熱調設定檔：2 位隊長、2 測試關、盤面尺寸（5×5 / 6×6）、3/4 口味切換、目標分與全套倍率公式。
 * 裸測時只需改動本檔即可即時微調數值手感。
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
    roleSummary: 'Lv.2 橫3格 ／ Lv.3 整橫排 ／ Lv.4 整橫排＋上下中心各1格（效率 ×1.50）',
    captainCellEfficiency: 1.5,
    corruptionBonusMult: 1.0,
  },
  danny: {
    id: 'danny',
    name: '丹尼（九宮格毒爆）',
    roleSummary: 'Lv.2 十字5格 ／ Lv.3 九宮格9格 ／ Lv.4 擴散毒爆13格（效率 ×0.72，擅連環與汙染反殺）',
    captainCellEfficiency: 0.72,
    corruptionBonusMult: 1.0,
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
  /** 滿格加權：範圍內全為實心杯（0 空格）觸發 +25% */
  fullSolidBonusRate: 0.25,
  /** 每多連環引爆 1 顆 Lv.2+ 炸彈杯疊加 +0.35x */
  chainMultStep: 0.35,
  /** Boss 汙染格被 Lv.2+ 炸彈捲入觸發 3 倍黑暗反殺分 */
  corruptionCounterMult: 3.0,
  /** false = 任意倒數汙染捲入即享 3x；改 true 則僅「汙1」臨界汙染享 3x */
  ripeOnlyForCounterBonus: false,
  /** Lv.1 單格保底清除固定得分（不吃滿格加權） */
  lv1FallbackScore: 20,
  /** 觸發 Lv.1 軟鎖保底該回合的後續天降得分封頂（預設 0，杜絕故意洗盤白嫖天降） */
  fallbackCascadeScoreCap: 0,
  /** 每完成一條精準訂單的額外主動得分獎勵 */
  orderLineClearBonus: 120,
  /** Lv.1 天降 3+ 連消：單格分 11、4口味稀有度補償 1.50x、波次遞減 [1.0, 0.9, 0.45, 0.35]、最多 4 波 */
  cascadeBaseCellScore: 11,
  cascadeFlavorMult: {
    3: 1.0,
    4: 1.5,
  },
  cascadeWaveMultTable: [1.0, 0.9, 0.45, 0.35],
  cascadeExtraCellBonus: 0.15,
  maxCascadeWaves: 4,
  /** softlock_only = 盤面無任何 Lv.2+ 炸彈杯時才開放 Lv.1 單格保底；可熱切為 always */
  lv1FallbackMode: 'softlock_only',
};

/** Gate 1B 3D 播速估算常數（確保單回合總演出壓在 <= 3500ms） */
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
    name: '測試關 1｜常規精準訂單關',
    description: '5 回合達標目標分並精準炸出指定階級杯（合過頭升階不算進度），善用滿格 +25% 避開空格覆蓋率懲罰。',
    defaultBoardSize: 5,
    defaultFlavorCount: 3,
    maxTurns: 5,
    targetScore: 1850,
    flavorWeights: {
      qingcha: 1,
      boba: 1,
      mint: 1,
      oolong: 1,
    },
    orders: [
      {
        id: 'ord_qingcha_lv2',
        label: 'Lv.2 青靈茶',
        kind: 'qingcha',
        exactTier: 2,
        requiredCount: 3,
      },
      {
        id: 'ord_boba_lv2',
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
  },
  stage_2_boss_corruption: {
    id: 'stage_2_boss_corruption',
    name: '測試關 2｜Boss 汙染反殺關',
    description: '5 回合在 6×6（4 口味）盤面抗壓衝分：每 2 回合投放黑暗汙染（汙2），捲入 Lv.2+ 炸彈享 3 倍黑暗反殺分，拖到倒數歸 0 則擴散鎖盤。',
    defaultBoardSize: 6,
    defaultFlavorCount: 4,
    maxTurns: 5,
    targetScore: 2100,
    flavorWeights: {
      qingcha: 1,
      boba: 1,
      mint: 1,
      oolong: 1,
    },
    orders: [],
    corruption: {
      enabled: true,
      spawnIntervalTurns: 2,
      spawnCount: 2,
      initialCountdown: 2,
      spreadCountOnZero: 1,
      lockFailRatio: 0.6,
    },
  },
};
