import type {
  LicenseAxis,
  LicenseDefinition,
  LicenseId,
  LicenseModifiers,
  StarterId,
} from '../types/board';
import { STARTERS_BY_ID } from './starters';
import { LICENSE_TUNING } from './tuning';

export const LICENSE_AXIS_LABELS: Record<LicenseAxis, string> = {
  chain: '連鎖軸',
  cross: '跨界軸',
  board: '盤面軸',
  tempo: '操盤軸',
};

export const ALL_LICENSE_AXES: readonly LicenseAxis[] = ['chain', 'cross', 'board', 'tempo'];

export const PHASE1_LICENSE_IDS: readonly LicenseId[] = [
  'license_shaker',
  'license_frenzy',
  'license_blackmarket',
  'license_toxic',
  'license_emptytable',
  'license_terrain',
  'license_operator',
  'license_capital',
];

export const PHASE2_LICENSE_IDS: readonly LicenseId[] = [
  'license_skip',
  'license_special',
  'license_tidy',
  'license_bounty',
];

/**
 * 首次開局固定展示三張教學執照（雪克／黑市／空桌），不隨機。
 */
export const FIRST_RUN_TUTORIAL_LICENSE_IDS: readonly LicenseId[] = [
  'license_shaker',
  'license_blackmarket',
  'license_emptytable',
];

/**
 * 舊存檔 starterId 對映至 Phase 1 執照 ID：
 * boba_king -> 雪克、dark_alchemy -> 黑市、thunder_gambler -> 狂熱、chill_mart -> 空桌
 */
export const LEGACY_STARTER_TO_LICENSE_MAP: Record<StarterId, LicenseId> = {
  starter_boba_king: 'license_shaker',
  starter_dark_alchemy: 'license_blackmarket',
  starter_thunder_gambler: 'license_frenzy',
  starter_chill_mart: 'license_emptytable',
};

export const LICENSES: LicenseDefinition[] = [
  {
    id: 'license_shaker',
    axis: 'chain',
    axisLabel: LICENSE_AXIS_LABELS.chain,
    name: '雪克執照',
    subtitle: '高壓斷連連擊',
    description: '連擊對訂單倍率折算提升為 0.5，疊高連擊交單爆分。',
    costDescription: '點工作台產出必定斷連，無法靠法寶或狂熱保連。',
    boardSkinId: 'skin_boba_king',
    legacyStarterId: 'starter_boba_king',
    modifiers: {
      forceBreakComboOnSpawnerTap: true,
      orderComboScale: LICENSE_TUNING.shaker.orderComboScale,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'tea',
    },
  },
  {
    id: 'license_frenzy',
    axis: 'chain',
    axisLabel: LICENSE_AXIS_LABELS.chain,
    name: '狂熱執照',
    subtitle: '長效爆氣搖杯',
    description: '狂熱延至 12 秒、倍率升為 1.8，每 3 連擊充能 25%。',
    costDescription: '一般合併不充能，狂熱能量只能靠連擊里程碑累積。',
    boardSkinId: 'skin_thunder_gambler',
    legacyStarterId: 'starter_thunder_gambler',
    modifiers: {
      feverDurationMs: LICENSE_TUNING.frenzy.feverDurationMs,
      feverScoreMult: LICENSE_TUNING.frenzy.feverScoreMult,
      feverOnlyFromComboMilestone: true,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'any',
    },
  },
  {
    id: 'license_blackmarket',
    axis: 'cross',
    axisLabel: LICENSE_AXIS_LABELS.cross,
    name: '黑市執照',
    subtitle: '地下黑暗懸賞',
    description: '第 1 天起懸賞槽固定為黑暗料理，黑暗交付倍率 ×2。',
    costDescription: '主訂單需求階級固定 +1，準備時間更緊湊。',
    boardSkinId: 'skin_dark_alchemy',
    legacyStarterId: 'starter_dark_alchemy',
    modifiers: {
      bountyDarkFromDay1: true,
      darkCuisineOrderMult: LICENSE_TUNING.blackmarket.darkCuisineOrderMult,
      mainOrderLevelBonus: LICENSE_TUNING.blackmarket.mainOrderLevelBonus,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'dark_cuisine',
    },
  },
  {
    id: 'license_toxic',
    axis: 'cross',
    axisLabel: LICENSE_AXIS_LABELS.cross,
    name: '毒霧執照',
    subtitle: '毒霧淨化爆氣',
    description: '每關帶 2 格毒霧每 5 步擴散，拖曳經過淨化 +10% 狂熱。',
    costDescription: '留在毒霧格上的一般飲品與丹藥，交付倍率 ×0.8。',
    boardSkinId: 'skin_dark_alchemy',
    legacyStarterId: 'starter_dark_alchemy',
    modifiers: {
      initialToxicMistCells: LICENSE_TUNING.toxic.initialToxicMistCells,
      toxicMistSpreadIntervalTicks: LICENSE_TUNING.toxic.spreadIntervalTicks,
      toxicMistPurifyFeverBonus: LICENSE_TUNING.toxic.purifyFeverBonus,
      toxicMistNormalItemDeliverMult: LICENSE_TUNING.toxic.normalItemDeliverMult,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'dark_cuisine',
    },
  },
  {
    id: 'license_emptytable',
    axis: 'board',
    axisLabel: LICENSE_AXIS_LABELS.board,
    name: '空桌執照',
    subtitle: '極簡留白加乘',
    description: '交付時盤面每 4 個空格 +0.2 倍率，最高疊加 +1.0。',
    costDescription: '每關可用步數減少 20%，需要精打細算。',
    boardSkinId: 'skin_chill_mart',
    legacyStarterId: 'starter_chill_mart',
    modifiers: {
      emptyCellGroupSize: LICENSE_TUNING.emptytable.emptyCellGroupSize,
      emptyCellMultPerStep: LICENSE_TUNING.emptytable.emptyCellMultPerStep,
      emptyCellMultCap: LICENSE_TUNING.emptytable.emptyCellMultCap,
      stageStepsMultiplier: LICENSE_TUNING.emptytable.stageStepsMultiplier,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'any',
    },
  },
  {
    id: 'license_terrain',
    axis: 'board',
    axisLabel: LICENSE_AXIS_LABELS.board,
    name: '地形執照',
    subtitle: '靈脈高頻賦魔',
    description: '地形冷卻減 1 步，在特殊地形合成必定賦予地形配料。',
    costDescription: '點擊工作台出副產物的機率減半。',
    boardSkinId: 'skin_chill_mart',
    legacyStarterId: 'starter_chill_mart',
    modifiers: {
      terrainCooldownDelta: LICENSE_TUNING.terrain.terrainCooldownDelta,
      guaranteeTerrainTopping: true,
      byproductChanceMultiplier: LICENSE_TUNING.terrain.byproductChanceMultiplier,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'any',
    },
  },
  {
    id: 'license_operator',
    axis: 'tempo',
    axisLabel: LICENSE_AXIS_LABELS.tempo,
    name: '操盤執照',
    subtitle: '急單高倍翻牌',
    description: '每關免費刷新任一訂單 2 次，急單交付倍率升至 2.0。',
    costDescription: '每次合併的即時得分減少 30%。',
    boardSkinId: 'skin_boba_king',
    legacyStarterId: 'starter_boba_king',
    modifiers: {
      freeOrderRefreshesPerStage: LICENSE_TUNING.operator.freeOrderRefreshesPerStage,
      rushOrderMultOverride: LICENSE_TUNING.operator.rushOrderMultOverride,
      mergeScoreMultiplier: LICENSE_TUNING.operator.mergeScoreMultiplier,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'any',
    },
  },
  {
    id: 'license_capital',
    axis: 'tempo',
    axisLabel: LICENSE_AXIS_LABELS.tempo,
    name: '資本執照',
    subtitle: '批發利滾利流',
    description: '商店法寶打 8 折、換貨免費，結算金幣額外 +10% 利息。',
    costDescription: '每關過關目標分數提高 10%。',
    boardSkinId: 'skin_thunder_gambler',
    legacyStarterId: 'starter_thunder_gambler',
    modifiers: {
      shopJokerPriceMultiplier: LICENSE_TUNING.capital.shopJokerPriceMultiplier,
      shopRerollFree: true,
      settleGoldInterestRateBonus: LICENSE_TUNING.capital.settleGoldInterestRateBonus,
      stageTargetScoreMultiplier: LICENSE_TUNING.capital.stageTargetScoreMultiplier,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'any',
    },
  },
  // Phase 2 新增 4 張執照（里程碑解鎖，每軸補第 3 張）
  {
    id: 'license_skip',
    axis: 'chain',
    axisLabel: LICENSE_AXIS_LABELS.chain,
    name: '跳階執照',
    subtitle: '連擊熱賣跳級出餐',
    description: '連擊夠熱，合併直接跳兩階。',
    costDescription: '合併分數少一半。',
    boardSkinId: 'skin_boba_king',
    legacyStarterId: 'starter_boba_king',
    unlockRequired: true,
    unlockHint: '4 連擊起手動合併直接跳兩階，適合快速衝高階飲品！',
    modifiers: {
      skipMergeMinCombo: LICENSE_TUNING.skip.minCombo,
      skipMergeExtraLevels: LICENSE_TUNING.skip.extraLevels,
      mergeScoreMultiplier: LICENSE_TUNING.skip.mergeScoreMult,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'tea',
    },
  },
  {
    id: 'license_special',
    axis: 'cross',
    axisLabel: LICENSE_AXIS_LABELS.cross,
    name: '特調執照',
    subtitle: '黑暗特調技能翻倍',
    description: '黑暗料理的本事，全部翻倍。',
    costDescription: '黑暗交付分數打六折。',
    boardSkinId: 'skin_dark_alchemy',
    legacyStarterId: 'starter_dark_alchemy',
    unlockRequired: true,
    unlockHint: '黑暗料理清障、回步、雷弧技能全翻倍，靠技能控場！',
    modifiers: {
      darkSkillMult: LICENSE_TUNING.special.darkSkillMult,
      darkCuisineOrderMult: LICENSE_TUNING.special.darkDeliveryScoreMult,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'dark_cuisine',
    },
  },
  {
    id: 'license_tidy',
    axis: 'board',
    axisLabel: LICENSE_AXIS_LABELS.board,
    name: '整理執照',
    subtitle: '整潔評鑑免費整理',
    description: '整理免費，回收還多給一塊。',
    costDescription: '桌面太擠，交付打七折。',
    boardSkinId: 'skin_chill_mart',
    legacyStarterId: 'starter_chill_mart',
    unlockRequired: true,
    unlockHint: '無限免費移動整理＋回收多拿 1 金，維持至少 4 空格！',
    modifiers: {
      freeOrganizeUnlimited: true,
      recycleCoinBonus: LICENSE_TUNING.tidy.recycleCoinBonus,
      crowdedEmptyThreshold: LICENSE_TUNING.tidy.crowdedEmptyThreshold,
      crowdedDeliveryMult: LICENSE_TUNING.tidy.crowdedDeliveryMult,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'any',
    },
  },
  {
    id: 'license_bounty',
    axis: 'tempo',
    axisLabel: LICENSE_AXIS_LABELS.tempo,
    name: '懸賞執照',
    subtitle: '商圈懸賞急單承包',
    description: '懸賞獎金三倍，還附急單加成。',
    costDescription: '快單分數打七折。',
    boardSkinId: 'skin_thunder_gambler',
    legacyStarterId: 'starter_thunder_gambler',
    unlockRequired: true,
    unlockHint: '懸賞槽獎勵 ×3 且必帶急單加成，全力搶高賞大單！',
    modifiers: {
      bountyBonusChipsMult: LICENSE_TUNING.bounty.bonusChipsMult,
      bountyAlwaysRush: true,
      quickScoreMult: LICENSE_TUNING.bounty.quickScoreMult,
      suppressSmallErrand: true,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      preferredLine: 'any',
    },
  },
];

export const LICENSES_BY_ID: Record<LicenseId, LicenseDefinition> = Object.fromEntries(
  LICENSES.map((l) => [l.id, l])
) as Record<LicenseId, LicenseDefinition>;

export function isLicenseId(value: unknown): value is LicenseId {
  return typeof value === 'string' && value in LICENSES_BY_ID;
}

export function mapLegacyStarterToLicenseId(starterId: StarterId | undefined | null): LicenseId {
  if (starterId && starterId in LEGACY_STARTER_TO_LICENSE_MAP) {
    return LEGACY_STARTER_TO_LICENSE_MAP[starterId];
  }
  return 'license_shaker';
}

/**
 * Resolve active modifiers: if a LicenseId is provided, read its modifiers;
 * otherwise fall back to legacy StarterLicense fields for backward compatibility.
 */
export function resolveLicenseModifiers(
  licenseId?: LicenseId | null,
  legacyStarterId?: StarterId
): LicenseModifiers {
  if (licenseId && LICENSES_BY_ID[licenseId]) {
    return LICENSES_BY_ID[licenseId].modifiers;
  }
  if (legacyStarterId && STARTERS_BY_ID[legacyStarterId]) {
    const s = STARTERS_BY_ID[legacyStarterId];
    return {
      activeSpawners: s.activeSpawners,
      preferredLine: s.preferredLine,
      teaSkipLevelChance: s.teaSkipLevelChance,
      darkCuisineOrderMult: s.darkCuisineMult,
      initialToxicMistCells: s.initialToxicMistCells,
      thunderIntervalSteps: s.thunderIntervalSteps,
      autoMergeIntervalSteps: s.autoMergeIntervalSteps,
    };
  }
  return {};
}
