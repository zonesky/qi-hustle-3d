export type CellTerrain =
  | 'VOID'         // 虛空格：不可放置/拖曳，透明顯示底桌或純裝飾
  | 'NORMAL'       // 標準木格
  | 'SPIRIT_VEIN'  // 聚靈脈格（收益 ×1.5）
  | 'SCORCHED'     // 雷擊焦土格（需茶飲澆熄換 Fever）
  | 'TOXIC_MIST';  // 毒霧蔓延格（黑暗料理 ×3）

export type CellObstacle = 'NONE' | 'WEB' | 'ICE' | 'RUBBLE';

export type ItemTopping = 'boba' | 'iced' | 'thunder' | 'herbal';

export interface ToppingDefinition {
  id: ItemTopping;
  name: string;
  emoji: string;
  shortLabel: string;
  description: string;
  colorHex: string;
}

export type SpecialBrewSkillId = 'clear_obstacles' | 'restore_steps' | 'thunder_enchant';

export interface GridCoord {
  row: number;
  col: number;
}

export interface BoardCell {
  row: number;
  col: number;
  terrain: CellTerrain;
  obstacle: CellObstacle;
  itemId: string | null;
  isLocked: boolean;
  spiritInfused?: boolean;
  toppings?: ItemTopping[];
  terrainCooldown?: number;
  iceCountdown?: number;
  iceMaxCountdown?: number;
}

export interface VoidDecoration {
  row: number;
  col: number;
  propAssetId: string;
}

export interface BoardLayoutConfig {
  id: string;
  name: string;
  // 圖例：'_' = VOID, '.' = NORMAL, 'V' = SPIRIT_VEIN, 'W' = WEB, 'I' = ICE, 'R' = RUBBLE, 'S' = SCORCHED, 'T' = TOXIC_MIST
  asciiMap: string[];
  voidDecorations?: VoidDecoration[];
}

export type GamePhase =
  | 'TITLE_LOCKED'     // 登入鐵捲門待機
  | 'DIALOGUE_LOCK'    // 劇情氣泡演出
  | 'IDLE'             // 唯一允許發起拖曳與點擊工作台
  | 'DRAGGING'         // 手指按住拖曳中（暫停所有外部事件）
  | 'RESOLVING_MERGE'  // 合併動畫與 Joker 逐格跳分中
  | 'ENV_TICK'         // 依序消費 pendingQueue（每筆 ~300ms）
  | 'FEVER_ACTIVE'     // 瘋狂搖搖杯 8 秒高潮
  | 'SHOP_PHASE'       // 批發市場選購
  | 'STAGE_SETTLE';    // 便當過關結算 / 失敗重開

export type QueuedEvent =
  | { type: 'THUNDER_STRIKE'; targetCell: number }
  | { type: 'GOBLIN_MOVE'; fromCell: number; toCell: number }
  | { type: 'FRIEND_DELIVERY'; itemId: string; fromNickname: string }
  | { type: 'STREET_THIEF_SPAWN' }
  | { type: 'TRIGGER_DIALOGUE'; episodeId: string };

export type UiFeatureFlag =
  | 'board_grid'
  | 'orders_3slot'
  | 'recycle_bin'
  | 'shop_diorama'
  | 'group_merge_3_5'
  | 'toppings_system'
  | 'joker_bar_5slot'
  | 'starter_select'
  | 'wholesale_shop'
  | 'fever_shaker_bar'
  | 'street_events'
  | 'dark_recipe_book'
  | 'prank_delivery_btn'
  | 'special_brew_skills'
  | 'coop_sword_slot'
  | 'endless_mode'
  | 'difficulty_tiers'
  | 'gacha_machine';

export type CoachEventType =
  | 'spawn'
  | 'merge_2'
  | 'submit_order'
  | 'group_merge'
  | 'fever_free_spawn'
  | 'special_brew';

export interface CoachMissionStep {
  event: CoachEventType;
  prompt: string;
}

export interface DayCoachConfig {
  day: number;
  steps: CoachMissionStep[];
  completionToast: string;
}

export interface PrngState {
  seed: string;
  state: number;
  calls: number;
}

export type ItemLine = 'tea' | 'alchemy' | 'dark_cuisine' | 'spawner';

export interface ItemDefinition {
  id: string;
  name: string;
  shortLabel: string;
  line: ItemLine;
  level: number;
  baseScore: number;
  baseMult: number;
  sellGold: number;
  emoji: string;
  colorHex: string;
  assetKey: string;
  nextLevelId: string | null;
  description: string;
}

export interface SpawnerDefinition {
  id: string;
  name: string;
  shortLabel?: string;
  line: 'tea' | 'alchemy';
  primaryItemId: string;
  byproductItemId: string;
  byproductBaseChance: number;
  emoji: string;
  colorHex: string;
  assetKey: string;
}

export interface DarkRecipeDefinition {
  id: string;
  name: string;
  ingredientA: string;
  ingredientB: string;
  resultItemId: string;
  bonusAchievementPoints: number;
  flavorText: string;
  skillId: SpecialBrewSkillId;
  skillLabel: string;
  skillDescription: string;
}

export type OrderSlotType = 'quick' | 'main' | 'bounty';

export type ErrandKind = 'skip_merge' | 'clear_obstacle' | 'keep_empty' | 'no_recycle';

export interface NeighborhoodErrand {
  kind: ErrandKind;
  title: string;
  prompt: string;
  icon: string;
  progress: number;
  target: number;
  rewardGold: number;
  rewardScore: number;
  completed: boolean;
  rewarded: boolean;
}

export interface OrderRequirement {
  itemId: string;
  count: number;
}

export interface CustomerOrder {
  id: string;
  slotType: OrderSlotType;
  customerId: string;
  customerName: string;
  requirements: OrderRequirement[];
  bonusChips: number;
  fulfilled: boolean;
  rushStepsLeft?: number;
  rushMult?: number;
  preferredTopping?: ItemTopping;
  errand?: NeighborhoodErrand;
  limitedOrder?: WeekendLimitedOrderMeta;
}

export type StarterId =
  | 'starter_boba_king'
  | 'starter_dark_alchemy'
  | 'starter_thunder_gambler'
  | 'starter_chill_mart';

export type BoardSkinId =
  | 'skin_boba_king'
  | 'skin_dark_alchemy'
  | 'skin_thunder_gambler'
  | 'skin_chill_mart';

export type LicenseAxis = 'chain' | 'cross' | 'board' | 'tempo';

export type LicenseId =
  | 'license_shaker'
  | 'license_frenzy'
  | 'license_skip'
  | 'license_blackmarket'
  | 'license_toxic'
  | 'license_special'
  | 'license_emptytable'
  | 'license_terrain'
  | 'license_tidy'
  | 'license_operator'
  | 'license_capital'
  | 'license_bounty';

export type LicenseUnlockId = 'skip' | 'special' | 'tidy' | 'bounty';

export interface LicenseMilestoneCounters {
  bestComboEver: number;
  darkDeliveriesEver: number;
  highestDayCleared: number;
  endlessEnteredEver: boolean;
  bountyDeliveriesEver: number;
}

export interface LicenseMeta {
  unlockedLicenseIds: string[];
  milestoneCounters: LicenseMilestoneCounters;
  pendingUnlockNotices: string[];
}

export interface LicenseModifiers {
  // 連鎖軸
  forceBreakComboOnSpawnerTap?: boolean;
  orderComboScale?: number;
  feverDurationMs?: number;
  feverScoreMult?: number;
  feverOnlyFromComboMilestone?: boolean;
  skipMergeMinCombo?: number;
  skipMergeExtraLevels?: number;
  // 跨界軸
  bountyDarkFromDay1?: boolean;
  darkCuisineOrderMult?: number;
  mainOrderLevelBonus?: number;
  initialToxicMistCells?: number;
  toxicMistSpreadIntervalTicks?: number;
  toxicMistPurifyFeverBonus?: number;
  toxicMistNormalItemDeliverMult?: number;
  darkSkillMult?: number;
  // 盤面軸
  emptyCellGroupSize?: number;
  emptyCellMultPerStep?: number;
  emptyCellMultCap?: number;
  stageStepsMultiplier?: number;
  terrainCooldownDelta?: number;
  guaranteeTerrainTopping?: boolean;
  byproductChanceMultiplier?: number;
  freeOrganizeUnlimited?: boolean;
  recycleCoinBonus?: number;
  crowdedEmptyThreshold?: number;
  crowdedDeliveryMult?: number;
  // 操盤軸
  freeOrderRefreshesPerStage?: number;
  rushOrderMultOverride?: number;
  mergeScoreMultiplier?: number;
  shopJokerPriceMultiplier?: number;
  shopRerollFree?: boolean;
  settleGoldInterestRateBonus?: number;
  stageTargetScoreMultiplier?: number;
  bountyBonusChipsMult?: number;
  bountyAlwaysRush?: boolean;
  quickScoreMult?: number;
  suppressSmallErrand?: boolean;
  // 共用相容欄位
  activeSpawners?: Array<'spawner_tea' | 'spawner_alchemy'>;
  preferredLine?: 'tea' | 'alchemy' | 'dark_cuisine' | 'any';
  teaSkipLevelChance?: number;
  thunderIntervalSteps?: number | null;
  autoMergeIntervalSteps?: number | null;
}

export interface LicenseDefinition {
  id: LicenseId;
  axis: LicenseAxis;
  axisLabel: string;
  name: string;
  subtitle: string;
  description: string;
  costDescription: string;
  boardSkinId: BoardSkinId;
  legacyStarterId: StarterId;
  unlockRequired?: boolean;
  unlockHint?: string;
  modifiers: LicenseModifiers;
}

export interface StarterLicense {
  id: StarterId;
  name: string;
  subtitle: string;
  description: string;
  boardSkinId: BoardSkinId;
  activeSpawners: Array<'spawner_tea' | 'spawner_alchemy'>;
  teaSkipLevelChance: number;
  darkCuisineMult: number;
  initialToxicMistCells: number;
  thunderIntervalSteps: number | null;
  autoMergeIntervalSteps: number | null;
  preferredLine: 'tea' | 'alchemy' | 'dark_cuisine' | 'any';
}

export type JokerRarity = 'common' | 'rare';
export type JokerEffectType = 'add_chips' | 'add_mult' | 'mul_mult';

export type JokerComboRule =
  | { kind: 'combo_spawn_item'; line: 'tea' | 'alchemy'; minCombo: number; spawnItemId: string }
  | { kind: 'combo_step_refund'; everyCombo: number; maxRefundPerStage: number }
  | { kind: 'combo_preserve_on_tap'; chance: number }
  | { kind: 'combo_mult_step_bonus'; extraStepMult: number }
  | { kind: 'combo_skip_level'; minCombo: number; chance: number; maxResultLevel: number }
  | { kind: 'combo_start_bonus'; startCombo: number }
  | { kind: 'combo_score_boost'; multFactor: number }
  | { kind: 'combo_order_bonus'; extraCombo: number };

export type JokerCondition =
  | { kind: 'always' }
  | { kind: 'item_line'; line: ItemLine }
  | { kind: 'min_level'; minLevel: number }
  | { kind: 'empty_cells_each' }
  | { kind: 'dark_cuisine' }
  | { kind: 'fever_active' }
  | { kind: 'probability_min_level'; minLevel: number; chance: number }
  | { kind: 'remaining_steps_each' }
  | { kind: 'bounty_order' }
  | { kind: 'passive_only' };

export type JokerSpecialRule =
  | { kind: 'combo_fever_burst'; minCombo: number; feverBonus: number }
  | { kind: 'dark_delivery_step'; bonusSteps: number; maxPerRun: number }
  | { kind: 'recycle_empty_gold'; minEmptyCells: number; bonusGold: number }
  | { kind: 'bounty_chips_pct'; bonusPct: number };

export type ShopBoosterId = 'booster_step_insurance' | 'booster_tea_brick';

export interface ShopBoosterDefinition {
  id: ShopBoosterId;
  name: string;
  shortEffect: string;
  description: string;
  costGold: number;
  emoji: string;
}

export interface JokerDefinition {
  id: string;
  name: string;
  rarity: JokerRarity;
  costGold: number;
  effectType: JokerEffectType;
  value: number;
  condition: JokerCondition;
  /** @deprecated 商店保底改讀 axes，僅保留相容舊存檔與舊呼叫端 */
  preferredLine: 'tea' | 'alchemy' | 'dark_cuisine' | 'any';
  /** 法寶軸標籤（可多標籤；空陣列＝通用件） */
  axes: LicenseAxis[];
  /** 世界觀角色關聯說明（圖鑑顯示用） */
  loreRelation?: string;
  characterId?: string;
  categoryTag?: string;
  overdraftLimit?: number;
  overdraftPenaltyPerStep?: number;
  overdraftInterestFlat?: number;
  comboRule?: JokerComboRule;
  specialRule?: JokerSpecialRule;
  description: string;
  assetKey: string;
}

export interface MergeOrSwapResult {
  success: boolean;
  action: 'NONE' | 'MOVE' | 'MERGE' | 'DARK_MERGE' | 'SWAP';
  reason?:
    | 'INVALID_CELL'
    | 'LOCKED_CELL'
    | 'EMPTY_SOURCE'
    | 'SAME_CELL'
    | 'PATH_BLOCKED'
    | 'NO_FREE_MOVES';
  board: BoardCell[][];
  resultItemId: string | null;
  clearedObstacles: Array<{ row: number; col: number; obstacle: CellObstacle }>;
  quenchedScorched: boolean;
  feverDelta: number;
  skippedLevel: boolean;
  darkRecipe: DarkRecipeDefinition | null;
  path?: GridCoord[];
  spiritInfused?: boolean;
  mergeGroupSize?: number;
  grantedToppings?: ItemTopping[];
  usedFreeMove?: boolean;
  stepCost?: number;
  extraResultCoord?: GridCoord | null;
  nextComboCount: number;
  comboMult: number;
  mergeScoreDelta: number;
  spawnedByproducts: Array<{ row: number; col: number; itemId: string }>;
  stepRefunded: number;
  prng: PrngState;
}

export interface JokerTriggerStep {
  slotIndex: number;
  jokerId: string;
  jokerName: string;
  triggered: boolean;
  effectType: JokerEffectType;
  deltaValue: number;
  chipsAfter: number;
  multAfter: number;
}

export interface ScoreBreakdown {
  baseChips: number;
  addedChips: number;
  baseMult: number;
  addedMult: number;
  terrainMult: number;
  feverMult: number;
  rushMult?: number;
  toppingMult?: number;
  preferredToppingMatched?: boolean;
  preferredToppingMult?: number;
  toppingBonusSteps?: number;
  toppingBonusGold?: number;
  toppingBonusFever?: number;
  crowdedMult?: number;
  quickMult?: number;
  darkDeliveryMult?: number;
  productMult: number;
  finalMult?: number;
  finalScore: number;
  jokerSteps: JokerTriggerStep[];
}

export interface StageConfig {
  day: number;
  title: string;
  targetScore: number;
  maxSteps: number;
  layoutId: string;
  activeSpawners: Array<'spawner_tea' | 'spawner_alchemy'>;
  unlockedFeatures: UiFeatureFlag[];
  introEpisodeId?: string;
  clearEpisodeId?: string;
  isEndless?: boolean;
  mechanics: {
    hasThunderStrikes?: boolean;
    hasToxicMist?: boolean;
    hasMovingGoblin?: boolean;
    hasFeverMode?: boolean;
  };
}

export interface EndlessScalingConfig {
  baseDay: number;
  baseTargetScore: number;
  scoreGrowthPerDay: number;
  maxTargetScoreCap: number;
  baseMaxSteps: number;
  stepBonusIntervalDays: number;
  maxStepsCap: number;
  layoutRotationIds: string[];
}

import type { DifficultyBand } from './season';
import type {
  ActiveCupSession,
  ActiveRunMode,
  WeekendId,
  WeekendLimitedOrderMeta,
} from './weekend';

export interface ActiveRunSnapshot {
  schemaVersion: number;
  prngState: PrngState;
  day: number;
  starterId: StarterId;
  licenseId?: LicenseId | null;
  offeredLicenseIds?: LicenseId[];
  tierAtDayStart?: number;
  bandAtDayStart?: DifficultyBand | null;
  seasonIdAtDayStart?: string;
  orderRefreshesLeft?: number;
  board: BoardCell[][];
  rows: number;
  cols: number;
  jokers: string[];
  stepsLeft: number;
  stageScore: number;
  targetScore: number;
  shopGold: number;
  orders: CustomerOrder[];
  bountyRefreshCount?: number;
  usedErrandKindsToday?: ErrandKind[];
  recipeLevels: Record<string, number>;
  feverCharge: number;
  flipTableUsed: boolean;
  prdByproductMisses: number;
  prdShopRerollMisses: number;
  unlockedUiFeatures: UiFeatureFlag[];
  discoveredItemIds?: string[];
  seenGuideDays?: number[];
  maxJokerSlots?: number;
  pendingBoosters?: ShopBoosterId[];
  activeInsuranceSteps?: number;
  teaBrickCharges?: number;
  streetEventsTriggeredToday?: number;
  overdraftStepsUsed?: number;
  comboCount?: number;
  stepRefundsThisStage?: number;
  darkDeliveryStepBonusesThisRun?: number;
  cheerCupTriggeredForStreak?: boolean;
  feverFreeSpawnsLeft?: number;
  freeMovesLeft?: number;
  currentRunId?: string;
  ordersDeliveredThisStage?: number;
  stepTickCount?: number;
  runMode?: ActiveRunMode;
  weekendId?: WeekendId | null;
  weekendEventId?: string | null;
  practiceStartDateTaipei?: string | null;
  advanceStartDateTaipei?: string | null;
  weekendRepeatableGoldThisRun?: number;
  weekendMilestoneGoldThisRun?: number;
  activeCupSession?: ActiveCupSession | null;
  phase: GamePhase;
  updatedAt: number;
}
