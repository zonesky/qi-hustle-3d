import type { StateCreator } from 'zustand';
import type {
  BoardCell,
  CellObstacle,
  CellTerrain,
  CoachEventType,
  CustomerOrder,
  ErrandKind,
  GamePhase,
  GridCoord,
  LicenseId,
  LicenseMeta,
  PrngState,
  QueuedEvent,
  ScoreBreakdown,
  ShopBoosterId,
  StarterId,
  UiFeatureFlag,
} from '../types/board';
import type { DifficultyBand, SeasonState } from '../types/season';
import type { NarrativeProgress, StoryEpisode } from '../types/narrative';
import type {
  CharacterLoadout,
  CosmeticSlot,
  GachaPullRecord,
  GachaSaveState,
} from '../types/cosmetics';
import type { DebugJumpTargetId } from '../types/debug';
import type {
  RaceConfig,
  RacePhase,
  RaceResult,
  RaceSaveState,
  RaceSessionState,
} from '../types/race';
import type {
  LeaderboardRunSettlementSummary,
  LeaderboardSaveState,
  SeasonId,
  SeasonRewardClaim,
} from '../types/leaderboard';
import type {
  ActiveCupSession,
  ActiveRunMode,
  CupRecord,
  CupRewardClaim,
  WeekendId,
  WeekendProgress,
} from '../types/weekend';
import type { ExecuteGachaPullResult } from '../engine';

export interface MetaRetentionState {
  metaSchemaVersion?: number;
  unlockedDifficultyTier: number;
  selectedDifficultyTier: number;
  highestClearDay: number;
  season: SeasonState;
  gacha: GachaSaveState;
  gachaTickets: number;
  ownedCosmeticIds: string[];
  characterLoadouts: Record<string, CharacterLoadout>;
  shopRenovations: Record<string, number>;
  lastSelectedLicenseId?: LicenseId | null;
  hasCompletedFirstLicensePick?: boolean;
  licenseMeta: LicenseMeta;
  race: RaceSaveState;
  leaderboard: LeaderboardSaveState;
  weekend: WeekendProgress;
  narrativeProgress: NarrativeProgress;
}


export type GachaTheaterPreviewPreset =
  | 'single_ssr_fakeout'
  | 'ten_ssr_double'
  | 'ten_sr'
  | 'ten_common';

export interface GachaTheaterSession {
  records: GachaPullRecord[];
  poolId: string;
  poolName: string;
  isPreview: boolean;
  previewPreset?: GachaTheaterPreviewPreset;
  forceFakeout?: boolean | 'auto';
  previewLabel?: string;
  startSettled?: boolean;
}

export interface InspectTarget {
  row: number;
  col: number;
  itemId: string | null;
  terrain?: CellTerrain;
  obstacle?: CellObstacle;
}

export interface SettlementSummary {
  won: boolean;
  day: number;
  stageScore: number;
  targetScore: number;
  baseSalary: number;
  stepBonus: number;
  interestBonus: number;
  overTargetBonus: number;
  overdraftStepsUsed: number;
  overdraftPenalty: number;
  overdraftInterest: number;
  totalGoldEarned: number;
  unlockedLicenseNotices?: LicenseId[];
  leaderboardSummary?: LeaderboardRunSettlementSummary;
  isWeekendPractice?: boolean;
  practiceCapReached?: boolean;
  isWeekendAdvance?: boolean;
  weekendAdvanceQuotaConsumed?: boolean;
}

export type ScoreAnimStage = 'IDLE' | 'BASE' | 'JOKER' | 'POST_MULT' | 'FINAL';

export interface GameStoreState {
  // Core Snapshot Fields
  phase: GamePhase;
  prngState: PrngState;
  day: number;
  starterId: StarterId;
  licenseId: LicenseId | null;
  offeredLicenseIds: LicenseId[];
  licenseRerollUsed: boolean;
  orderRefreshesLeft: number;
  board: BoardCell[][];
  rows: number;
  cols: number;
  jokers: string[];
  stepsLeft: number;
  stageScore: number;
  targetScore: number;
  shopGold: number;
  orders: CustomerOrder[];
  bountyRefreshCount: number;
  usedErrandKindsToday: ErrandKind[];
  recipeLevels: Record<string, number>;
  feverCharge: number;
  flipTableUsed: boolean;
  prdByproductMisses: number;
  prdShopRerollMisses: number;
  unlockedUiFeatures: UiFeatureFlag[];
  discoveredItemIds: string[];
  seenGuideDays: number[];
  maxJokerSlots: number;
  pendingBoosters: ShopBoosterId[];
  activeInsuranceSteps: number;
  teaBrickCharges: number;
  streetEventsTriggeredToday: number;
  overdraftStepsUsed: number;
  comboCount: number;
  stepRefundsThisStage: number;
  darkDeliveryStepBonusesThisRun: number;
  cheerCupTriggeredForStreak: boolean;
  freeMovesLeft: number;

  // Phase 2 Long-Term Retention Meta State
  unlockedDifficultyTier: number;
  selectedDifficultyTier: number;
  highestClearDay: number;
  season: SeasonState;
  tierAtDayStart: number;
  bandAtDayStart: DifficultyBand | null;
  seasonIdAtDayStart: string;
  gacha: GachaSaveState;
  gachaTickets: number;
  ownedCosmeticIds: string[];
  characterLoadouts: Record<string, CharacterLoadout>;
  shopRenovations: Record<string, number>;
  lastSelectedLicenseId: LicenseId | null;
  hasCompletedFirstLicensePick: boolean;
  licenseMeta: LicenseMeta;

  // Runtime & UI Transient State
  pendingQueue: QueuedEvent[];
  pendingStreetRewards: Array<'thief' | 'flyer'>;
  activeEpisode: StoryEpisode | null;
  activeEpisodeFromArchive: boolean;
  dialogueLineIndex: number;
  activeDayGuideDay: number | null;
  inspectedTarget: InspectTarget | null;
  highlightedSpawnerId: 'spawner_tea' | 'spawner_alchemy' | null;
  softlockWarning: boolean;
  hintPair: Array<{ row: number; col: number }> | null;
  draggingFrom: { row: number; col: number } | null;
  dragHoveredOrderId: string | null;
  selectedOrderId: string | null;
  resolvingBreakdown: ScoreBreakdown | null;
  lastScoreBreakdown: ScoreBreakdown | null;
  activeJokerHighlightIndex: number | null;
  scoreAnimStage: ScoreAnimStage;
  activeJokerStepIndex: number | null;
  pendingStageScoreDelta: number;
  shopOfferings: string[];
  shopGuaranteedJokerId: string | null;
  shopRerollCount: number;
  settlement: SettlementSummary | null;
  showSeasonSelect: boolean;
  showSeasonSummary: boolean;
  showStarterSelect: boolean;
  showRecipeBook: boolean;
  showGachaDressing: boolean;
  showWardrobeDebug: boolean;
  wardrobeDebugFocus: { charId: string; slot?: CosmeticSlot; itemId?: string } | null;
  debugPreviewSavedLoadouts: Record<string, CharacterLoadout> | null;
  gachaDefaultTab: 'gacha' | 'wardrobe' | 'codex' | 'reno' | 'tier';
  lastGachaPullBatch: GachaPullRecord[] | null;
  activeGachaTheater: GachaTheaterSession | null;
  gachaWardrobeFocus: { charId: string; slot: CosmeticSlot } | null;
  feverRemainingMs: number;
  feverFreeSpawnsLeft: number;
  stepTickCount: number;
  currentRunId: string;
  ordersDeliveredThisStage: number;
  lastActionToast: string | null;
  lastMergeFx: {
    id: number;
    row: number;
    col: number;
    score: number;
    comboCount: number;
    comboMult: number;
    badgeText?: string;
  } | null;
  iceSpreadAnim: {
    id: number;
    events: Array<{ from: GridCoord; to: GridCoord; frozeItemId: string | null }>;
  } | null;
  audioUnlocked: boolean;
  hapticsEnabled: boolean;
  coachCompletedDays: number[];
  coachCurrentStep: number;
  coachDismissedForRun: boolean;
  is3dMode: boolean;

  // Lifecycle & FSM Actions
  hydrateFromStorage: () => void;
  unlockShutter: () => void;
  startNewRun: (starterId: StarterId, startDay?: number, licenseId?: LicenseId | null) => void;
  selectStarterAndStart: (starterId: StarterId) => void;
  selectLicenseAndStart: (licenseId: LicenseId) => void;
  rerollOfferedLicenses: () => void;
  advanceDialogue: () => void;
  skipDialogue: () => void;
  watchStoryEpisode: (episodeId: string, options?: { fromArchive?: boolean }) => boolean;
  triggerWeekendStoryLogin: (options?: { now?: Date | number; hasPlayedAdvanceToday?: boolean }) => StoryEpisode | null;

  // Board Interaction Actions
  startDragging: (row: number, col: number) => void;
  endDragging: () => void;
  tapCell: (row: number, col: number) => void;
  clearInspection: () => void;
  dropItem: (fromRow: number, fromCol: number, toRow: number, toCol: number) => void;
  triggerGroupMerge: (
    row: number,
    col: number,
    mode?: '3_TO_1' | '5_TO_2',
    selectedCoords?: readonly GridCoord[]
  ) => void;
  recycleItem: (row: number, col: number) => void;
  drinkSpecialBrew: (row: number, col: number) => boolean;
  completeIceSpreadAnim: (animId: number) => void;

  // Order & Joker Actions
  submitOrder: (orderId: string, preferredCell?: GridCoord | null) => void;
  refreshOrderSlot: (orderId: string) => void;
  skipScoreAnimation: () => void;
  reorderJokers: (fromIndex: number, toIndex: number) => void;

  // Fever Actions
  activateFever: () => void;
  tickFever: (deltaMs: number) => void;
  endFever: () => void;

  // Shop & Settlement Actions
  proceedToShop: () => void;
  buyShopJoker: (jokerId: string) => void;
  sellJoker: (slotIndex: number) => void;
  upgradeRecipe: (line: 'tea' | 'alchemy') => void;
  buyShopBooster: (boosterId: ShopBoosterId) => void;
  unlockFifthJokerSlot: () => void;
  rerollShop: () => void;
  proceedToNextDay: () => void;
  restartRun: () => void;

  // Queue & Event Handling
  enqueueEvent: (event: QueuedEvent) => void;
  flushPendingQueue: () => void;
  setHintPair: (pair: Array<{ row: number; col: number }> | null) => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setHighlightedSpawnerId: (id: 'spawner_tea' | 'spawner_alchemy' | null) => void;
  setDragHoveredOrderId: (orderId: string | null) => void;
  setSelectedOrderId: (orderId: string | null) => void;
  setActionToast: (msg: string | null) => void;
  setShowRecipeBook: (open: boolean) => void;
  setShowGachaDressing: (
    open: boolean,
    defaultTab?: 'gacha' | 'wardrobe' | 'codex' | 'reno' | 'tier'
  ) => void;
  openGachaTheater: (session: GachaTheaterSession) => void;
  startGachaTheaterPreview: (preset: GachaTheaterPreviewPreset) => void;
  closeGachaTheater: (options?: {
    goToWardrobe?: { charId: string; slot: CosmeticSlot };
  }) => void;
  clearGachaWardrobeFocus: () => void;
  dismissDayGuide: () => void;
  advanceCoachEvent: (eventType: CoachEventType) => void;
  dismissCoach: () => void;

  // Phase 2 Retention & Monthly Season Actions
  ensureSeasonRollover: (now?: Date | number, options?: { isDayInProgress?: boolean }) => boolean;
  selectSeasonBand: (band: DifficultyBand, now?: Date | number) => boolean;
  dismissSeasonSummary: () => void;
  selectDifficultyTier: (tier: number) => boolean;
  pullGacha: (options?: {
    poolId?: string;
    count?: 1 | 10;
    pullId?: string;
  }) => ExecuteGachaPullResult;
  grantTokens: (band: DifficultyBand, amount: number, source: string) => boolean;
  exchangeCosmeticWithShards: (itemId: string) => boolean;
  equipCosmetic: (charId: string, slot: CosmeticSlot, cosmeticId: string | null) => boolean;
  upgradeRenovation: (id: string) => void;
  triggerStreetEventReward: (type: 'thief' | 'flyer') => void;

  // Debug Actions (used by DebugDrawer)
  setShowWardrobeDebug: (
    open: boolean,
    focus?: { charId: string; slot?: CosmeticSlot; itemId?: string } | null
  ) => void;
  debugUnlockAllCosmetics: () => number;
  debugPreviewLoadoutsOnStage: (loadouts: Record<string, CharacterLoadout>) => void;
  debugRestoreStageLoadouts: () => void;
  debugEquipStressTestOnStage: () => void;
  debugJumpDay: (day: number) => void;
  debugJumpSection: (targetId: DebugJumpTargetId) => boolean;
  debugSpawnItem: (itemId: string) => void;
  debugSetObstacle: (row: number, col: number, obstacle: CellObstacle, iceCountdown?: number) => void;
  debugAddJoker: (jokerId: string) => void;
  debugAddResources: (stepsDelta: number, goldDelta: number, feverDelta: number) => void;
  debugTriggerDialogue: (episodeId: string) => void;
  debugTriggerSoftlock: () => void;
  debugClearSave: () => void;
  setIs3dMode: (enabled: boolean) => void;

  // Race Versus State & Actions (Isolated from main game board/currency)
  race: RaceSaveState;
  racePhase: RacePhase;
  raceMatchPreview: RaceConfig | null;
  raceLastSettledSession: RaceSessionState | null;
  raceLastResult: RaceResult | null;
  raceSelectedOrderId: string | null;
  showRaceModal: boolean;
  showRaceShop: boolean;
  openRaceLobby: (options?: {
    isWeekendCup?: boolean;
    forcedMilestoneId?: string;
    forcedOpponentProfileId?: string;
  }) => boolean;
  closeRaceLobby: () => void;
  startRaceMatchPreview: (options?: {
    isWeekendCup?: boolean;
    forcedMilestoneId?: string;
    forcedOpponentProfileId?: string;
  }) => boolean;
  cancelRaceMatchPreview: () => void;
  confirmRaceMatchAndPickLicense: () => boolean;
  selectRaceLicense: (licenseId: LicenseId) => boolean;
  raceTapCell: (row: number, col: number) => void;
  raceDropItem: (fromRow: number, fromCol: number, toRow: number, toCol: number) => void;
  raceTriggerGroupMerge: (row: number, col: number) => void;
  raceRecycleItem: (row: number, col: number) => void;
  raceSubmitOrder: (orderId: string, preferredCell?: GridCoord | null) => void;
  raceBuyShopJoker: (jokerId: string) => boolean;
  raceRerollShop: () => boolean;
  setShowRaceShop: (open: boolean) => void;
  tickRaceTimer: (deltaMs: number) => void;
  settleActiveRaceNow: () => RaceResult | null;
  abandonActiveRace: () => RaceResult | null;
  dismissRaceResult: () => void;

  // Leaderboard State & Actions (Monthly Partitioned Local-First Service)
  leaderboard: LeaderboardSaveState;
  showLeaderboardModal: boolean;
  leaderboardDefaultTab: 'season' | 'bestrun' | 'cup' | 'honor';
  showLeaderboardSettleModal: boolean;
  pendingLeaderboardClaimSeasonId: SeasonId | null;
  openLeaderboardModal: (defaultTab?: 'season' | 'bestrun' | 'cup' | 'honor') => void;
  closeLeaderboardModal: () => void;
  setLeaderboardDisplayName: (displayName: string) => boolean;
  equipLeaderboardTitle: (titleId: string | null) => boolean;
  equipLeaderboardFrame: (frameId: string | null) => boolean;
  settleLeaderboardIfNeeded: (now?: Date | number) => SeasonRewardClaim[];
  claimLeaderboardReward: (seasonId: SeasonId) => SeasonRewardClaim | null;
  dismissLeaderboardSettleModal: () => void;
  flushLeaderboardOutbox: () => Promise<{ flushed: number; remaining: number }>;
  debugInjectPreviousSeasonLeaderboard: () => SeasonRewardClaim | null;

  // Weekend Special Gameplay & Event Rerun State & Actions (Task Pack 6)
  weekend: WeekendProgress;
  narrativeProgress: NarrativeProgress;
  /** Optional weekday count override for testing <22 business-day schedule compression (null = derive from seasonId calendar month). */
  seasonBusinessDaysOverride: number | null;
  activeRunMode: ActiveRunMode;
  activeWeekendId: WeekendId | null;
  activeWeekendEventId: string | null;
  practiceStartDateTaipei: string | null;
  advanceStartDateTaipei: string | null;
  weekendRepeatableGoldThisRun: number;
  weekendMilestoneGoldThisRun: number;
  pendingPostWeekendRestore: {
    phase: GamePhase;
    settlement: SettlementSummary | null;
    showStarterSelect: boolean;
  } | null;
  activeCupSession: ActiveCupSession | null;
  pendingWeekendGossipReward: {
    weekendId: WeekendId;
    eventId: string;
    episodeId: string;
    characterId: string;
  } | null;
  showWeekendMarket: boolean;
  showEventCodex: boolean;
  gachaInitialPoolId: string | null;
  clockRevision: number;
  lastCupSettlement: {
    record: CupRecord;
    improvedBest: boolean;
    isPracticeAttempt: boolean;
    rank: number | null;
    totalPlayers: number;
  } | null;
  openWeekendMarket: () => void;
  closeWeekendMarket: () => void;
  openEventCodex: () => void;
  closeEventCodex: () => void;
  startWeekendCupRun: (now?: Date | number) => boolean;
  settleWeekendCupRun: (options?: { abandoned?: boolean; now?: Date | number }) => CupRecord | null;
  dismissCupSettlement: () => void;
  dismissPracticeSettlement: () => void;
  startWeekendPracticeRun: (practiceDay?: number, now?: Date | number) => boolean;
  startWeekendAdvanceRun: (now?: Date | number) => boolean;
  tickCupPlayTime: () => void;
  watchWeekendGossip: (
    episodeId: string,
    options?: { fromArchive?: boolean; now?: Date | number }
  ) => boolean;
  openWeekendGacha: (poolId?: string) => void;
  claimWeekendCupReward: (weekendId: WeekendId, band: DifficultyBand) => CupRewardClaim | null;
  setMockClockIso: (iso: string | null) => void;
}

export type GameSliceCreator<T> = StateCreator<GameStoreState, [], [], T>;

