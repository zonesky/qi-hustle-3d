import type { StateCreator } from 'zustand';
import type {
  ActiveRunSnapshot,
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
  NeighborhoodErrand,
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
  RunRecord,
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
import {
  DEFAULT_LOADOUTS,
  GACHA_TUNING,
  LEADERBOARD_TUNING,
  SPAWNERS_BY_ID,
  getStageForDay,
  getUnlockedFeaturesForDay,
  isLicenseId,
  resolveLicenseModifiers,
} from '../data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  LocalLeaderboardService,
  buildBoardSnapshotFromState,
  buildCupBoardSnapshot,
  calculateStageSettleGold,
  clampTierToBand,
  computeCappedPracticeReward,
  computeCupPoints,
  consumePendingUnlockNotices,
  countEmptyPlayableCells,
  createDefaultGachaSaveState,
  createDefaultLeaderboardSaveState,
  createDefaultLicenseMeta,
  createDefaultNarrativeProgress,
  createDefaultRaceSaveState,
  createDefaultWeekendProgress,
  createInitialSeasonState,
  currentSeasonId,
  detectSoftlock,
  findValidMerges,
  getCalendarState,
  getNextBusinessDayToPlay,
  getNow,
  getOverdraftConfig,
  getWeekIndexOfMonth,
  getWeekdaysInSeasonMonth,
  grantGachaTokens,
  isDateInWeekend,
  isWeekendSaturdayId,
  migrateGachaSaveState,
  migrateLeaderboardSaveState,
  migrateLegacySeason,
  migrateLicenseMeta,
  migrateNarrativeProgress,
  migrateRaceSaveState,
  migrateRunSnapshot,
  migrateWeekendProgress,
  recordCupAttemptResult,
  recordLicenseMilestone,
  recordRunInLeaderboardState,
  recordSeasonDaySettle,
  recordWeekendMainlineAdvance,
  resolveEpisodesToPlay,
  resolveSeasonIdForTimestamp,
  settleCupRewardsIfNeeded,
  triggerAhongFlipTable,
  type ExecuteGachaPullResult,
} from '../engine';
import { WEEKEND_EVENTS_BY_ID } from '../data';

export const STORAGE_KEY = 'qi_hustle_active_run_v1';
export const PARKED_MAIN_RUN_KEY = 'qi_hustle_parked_main_run_v1';
export const RESTORED_MAIN_PHASE_KEY = 'qi_hustle_restored_main_phase_v1';
export const META_UNLOCKED_KEY = 'qi_hustle_meta_unlocked_v1';
export const META_RETENTION_KEY = 'qi_hustle_meta_retention_v1';
export const COACH_STORAGE_KEY = 'qi_hustle_coach_v1';
export const SCHEMA_VERSION = CURRENT_RUN_SCHEMA_VERSION;

export function loadCoachCompletedDays(): number[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(COACH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((d): d is number => typeof d === 'number' && Number.isFinite(d));
  } catch {
    return [];
  }
}

export function saveCoachCompletedDays(days: number[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(COACH_STORAGE_KEY, JSON.stringify(days));
  } catch {
    // Ignore storage quota errors
  }
}
export const DEFAULT_DISCOVERED_ITEMS: string[] = ['tea_1', 'alchemy_1'];
export const MAX_DAILY_STREET_EVENTS = 2;

export const META_SCHEMA_VERSION = 6;

export function generateRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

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

export function cloneDefaultLoadouts(): Record<string, CharacterLoadout> {
  const result: Record<string, CharacterLoadout> = {};
  for (const [charId, loadout] of Object.entries(DEFAULT_LOADOUTS)) {
    result[charId] = {
      characterId: loadout.characterId,
      equipped: { ...loadout.equipped },
    };
  }
  return result;
}

export function getDefaultMetaRetention(now?: Date | number): MetaRetentionState {
  const initialSeason = createInitialSeasonState(now);
  const gacha = createDefaultGachaSaveState();
  return {
    metaSchemaVersion: META_SCHEMA_VERSION,
    unlockedDifficultyTier: 1,
    selectedDifficultyTier: initialSeason.selectedTier,
    highestClearDay: 0,
    season: initialSeason,
    gacha,
    gachaTickets: 0,
    ownedCosmeticIds: [...gacha.ownedCosmeticIds],
    characterLoadouts: gacha.loadouts,
    shopRenovations: {},
    lastSelectedLicenseId: null,
    hasCompletedFirstLicensePick: false,
    licenseMeta: createDefaultLicenseMeta(),
    race: createDefaultRaceSaveState(now),
    leaderboard: createDefaultLeaderboardSaveState(),
    weekend: createDefaultWeekendProgress(),
    narrativeProgress: createDefaultNarrativeProgress(initialSeason.seasonId),
  };
}

export function loadMetaRetention(now?: Date | number): MetaRetentionState {
  const fallback = getDefaultMetaRetention(now);
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(META_RETENTION_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MetaRetentionState>;
    const unlockedDifficultyTier =
      typeof parsed.unlockedDifficultyTier === 'number' && Number.isFinite(parsed.unlockedDifficultyTier)
        ? Math.min(8, Math.max(1, Math.floor(parsed.unlockedDifficultyTier)))
        : 1;
    const highestClearDay =
      typeof parsed.highestClearDay === 'number' && Number.isFinite(parsed.highestClearDay)
        ? Math.max(0, Math.floor(parsed.highestClearDay))
        : 0;
    const selectedRaw =
      typeof parsed.selectedDifficultyTier === 'number' && Number.isFinite(parsed.selectedDifficultyTier)
        ? Math.floor(parsed.selectedDifficultyTier)
        : undefined;
    const season = migrateLegacySeason({
      rawSeason: parsed.season,
      legacySelectedTier: selectedRaw,
      highestClearDay,
      now,
    });
    const selectedDifficultyTier = season.band
      ? clampTierToBand(season.selectedTier, season.band)
      : season.selectedTier;
    const normalizedSeason: SeasonState = { ...season, selectedTier: selectedDifficultyTier };
    const gacha = migrateGachaSaveState({
      gacha: parsed.gacha,
      ownedCosmeticIds: parsed.ownedCosmeticIds,
      characterLoadouts: parsed.characterLoadouts,
    });
    const gachaTickets = normalizedSeason.band
      ? gacha.tokensByBand[normalizedSeason.band] ?? 0
      : 0;
    const shopRenovations: Record<string, number> = {};
    if (parsed.shopRenovations && typeof parsed.shopRenovations === 'object') {
      for (const [id, lv] of Object.entries(parsed.shopRenovations)) {
        if (typeof lv === 'number' && Number.isFinite(lv) && lv >= 0) {
          shopRenovations[id] = Math.floor(lv);
        }
      }
    }
    const lastSelectedLicenseId = isLicenseId(parsed.lastSelectedLicenseId)
      ? parsed.lastSelectedLicenseId
      : null;
    const hasCompletedFirstLicensePick = Boolean(parsed.hasCompletedFirstLicensePick);
    const licenseMeta = migrateLicenseMeta({
      rawLicenseMeta: parsed.licenseMeta,
      highestClearDay,
      hasEndlessRecord: highestClearDay >= 8,
    });
    const race = migrateRaceSaveState(parsed.race, now);
    const leaderboard = migrateLeaderboardSaveState(parsed.leaderboard);
    const weekend = migrateWeekendProgress(parsed.weekend);
    const narrativeProgress = migrateNarrativeProgress(parsed.narrativeProgress, {
      seasonId: normalizedSeason.seasonId,
    });
    return {
      metaSchemaVersion: META_SCHEMA_VERSION,
      unlockedDifficultyTier,
      selectedDifficultyTier,
      highestClearDay,
      season: normalizedSeason,
      gacha,
      gachaTickets,
      ownedCosmeticIds: gacha.ownedCosmeticIds,
      characterLoadouts: gacha.loadouts,
      shopRenovations,
      lastSelectedLicenseId,
      hasCompletedFirstLicensePick,
      licenseMeta,
      race,
      leaderboard,
      weekend,
      narrativeProgress,
    };
  } catch {
    return fallback;
  }
}

export function buildMetaRetentionFromState(
  state: GameStoreState,
  overrides?: Partial<MetaRetentionState>
): MetaRetentionState {
  const nextGacha = overrides?.gacha ?? state.gacha;
  const nextSeason = overrides?.season ?? state.season;
  const activeTokens = nextSeason.band ? nextGacha.tokensByBand[nextSeason.band] ?? 0 : 0;
  return {
    metaSchemaVersion: META_SCHEMA_VERSION,
    unlockedDifficultyTier: state.unlockedDifficultyTier,
    selectedDifficultyTier: state.selectedDifficultyTier,
    highestClearDay: state.highestClearDay,
    season: nextSeason,
    gacha: nextGacha,
    gachaTickets: activeTokens,
    ownedCosmeticIds: nextGacha.ownedCosmeticIds,
    characterLoadouts: nextGacha.loadouts,
    shopRenovations: state.shopRenovations,
    lastSelectedLicenseId: state.lastSelectedLicenseId,
    hasCompletedFirstLicensePick: state.hasCompletedFirstLicensePick,
    licenseMeta: state.licenseMeta,
    race: state.race,
    leaderboard: state.leaderboard,
    weekend: state.weekend,
    narrativeProgress: state.narrativeProgress,
    ...overrides,
  };
}

export function saveMetaRetention(meta: MetaRetentionState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(META_RETENTION_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeDiscoveredItems(
  existing: readonly string[],
  candidates: ReadonlyArray<string | null | undefined>
): string[] {
  const set = new Set(existing);
  let changed = false;
  for (const id of candidates) {
    if (id && !SPAWNERS_BY_ID[id] && !set.has(id)) {
      set.add(id);
      changed = true;
    }
  }
  return changed ? Array.from(set) : (existing as string[]);
}

export function extractBoardItemIds(board: BoardCell[][]): string[] {
  const ids: string[] = [];
  for (const row of board) {
    for (const cell of row) {
      if (cell.terrain !== 'VOID' && cell.itemId && !SPAWNERS_BY_ID[cell.itemId]) {
        ids.push(cell.itemId);
      }
    }
  }
  return ids;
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

export function buildRunSnapshotFromState(state: GameStoreState): ActiveRunSnapshot {
  return {
    schemaVersion: SCHEMA_VERSION,
    prngState: state.prngState,
    day: state.day,
    starterId: state.starterId,
    licenseId: state.licenseId,
    offeredLicenseIds: state.offeredLicenseIds,
    tierAtDayStart: state.tierAtDayStart,
    bandAtDayStart: state.bandAtDayStart,
    seasonIdAtDayStart: state.seasonIdAtDayStart,
    orderRefreshesLeft: state.orderRefreshesLeft,
    board: state.board,
    rows: state.rows,
    cols: state.cols,
    jokers: state.jokers,
    stepsLeft: state.stepsLeft,
    stageScore: state.stageScore,
    targetScore: state.targetScore,
    shopGold: state.shopGold,
    orders: state.orders,
    bountyRefreshCount: state.bountyRefreshCount,
    usedErrandKindsToday: state.usedErrandKindsToday,
    recipeLevels: state.recipeLevels,
    feverCharge: state.feverCharge,
    flipTableUsed: state.flipTableUsed,
    prdByproductMisses: state.prdByproductMisses,
    prdShopRerollMisses: state.prdShopRerollMisses,
    unlockedUiFeatures: state.unlockedUiFeatures,
    discoveredItemIds: state.discoveredItemIds,
    seenGuideDays: state.seenGuideDays,
    maxJokerSlots: state.maxJokerSlots,
    pendingBoosters: state.pendingBoosters,
    activeInsuranceSteps: state.activeInsuranceSteps,
    teaBrickCharges: state.teaBrickCharges,
    streetEventsTriggeredToday: state.streetEventsTriggeredToday,
    overdraftStepsUsed: state.overdraftStepsUsed,
    comboCount: state.comboCount,
    stepRefundsThisStage: state.stepRefundsThisStage,
    darkDeliveryStepBonusesThisRun: state.darkDeliveryStepBonusesThisRun,
    cheerCupTriggeredForStreak: state.cheerCupTriggeredForStreak,
    feverFreeSpawnsLeft: state.feverFreeSpawnsLeft,
    freeMovesLeft: state.freeMovesLeft,
    currentRunId: state.currentRunId,
    ordersDeliveredThisStage: state.ordersDeliveredThisStage,
    stepTickCount: state.stepTickCount,
    runMode: state.activeRunMode,
    weekendId: state.activeWeekendId,
    weekendEventId: state.activeWeekendEventId,
    practiceStartDateTaipei: state.practiceStartDateTaipei,
    advanceStartDateTaipei: state.advanceStartDateTaipei,
    weekendRepeatableGoldThisRun: state.weekendRepeatableGoldThisRun,
    weekendMilestoneGoldThisRun: state.weekendMilestoneGoldThisRun,
    activeCupSession: state.activeCupSession,
    phase: 'IDLE',
    updatedAt: Date.now(),
  };
}

export function clearRestoredMainPhaseStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(RESTORED_MAIN_PHASE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function writeAtomicSnapshot(state: GameStoreState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (state.showSeasonSelect || state.showSeasonSummary || state.showStarterSelect || !state.licenseId) return;
  if (state.board.length === 0) return;
  try {
    const snapshot = buildRunSnapshotFromState(state);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    if (state.activeRunMode === 'main') {
      window.localStorage.removeItem(RESTORED_MAIN_PHASE_KEY);
    }
  } catch {
    // Ignore storage quota errors in greybox mode
  }
}

type ParkedMainPayload =
  | {
      kind: 'starter_select';
      day: number;
      shopGold?: number;
      offeredLicenseIds: LicenseId[];
      licenseRerollUsed: boolean;
      prngState: PrngState;
    }
  | {
      kind: 'shop_or_settle';
      phase: 'SHOP_PHASE' | 'STAGE_SETTLE';
      snapshot: ActiveRunSnapshot;
      settlement: SettlementSummary | null;
      shopOfferings: string[];
      shopGuaranteedJokerId: string | null;
      shopRerollCount: number;
    }
  | {
      kind: 'board';
      snapshot: ActiveRunSnapshot;
    };

/**
 * B2 / R2: Park an in-progress main run (including license draft & post-settle shop phase)
 * into a separate storage slot before entering a weekend mode so Friday/main state is never lost.
 * Returns true if a main state was parked.
 */
export function parkMainRunIfActive(state: GameStoreState): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  if (state.activeRunMode !== 'main') return false;
  if (state.phase === 'TITLE_LOCKED') return false;

  try {
    // Case 1: License draft in progress (showStarterSelect)
    if (state.showStarterSelect && state.offeredLicenseIds.length > 0) {
      const payload: ParkedMainPayload = {
        kind: 'starter_select',
        day: state.day,
        shopGold: Math.max(0, Math.floor(state.shopGold)),
        offeredLicenseIds: [...state.offeredLicenseIds],
        licenseRerollUsed: state.licenseRerollUsed,
        prngState: state.prngState,
      };
      window.localStorage.setItem(PARKED_MAIN_RUN_KEY, JSON.stringify(payload));
      return true;
    }

    // Case 2: Main stage settlement or post-settle shop phase
    const isMainSettleOrShop =
      (state.phase === 'SHOP_PHASE' ||
        (state.phase === 'STAGE_SETTLE' &&
          state.settlement !== null &&
          !state.settlement.isWeekendPractice &&
          !state.settlement.isWeekendAdvance)) &&
      Boolean(state.licenseId);
    if (isMainSettleOrShop) {
      const snapshot = buildRunSnapshotFromState(state);
      snapshot.runMode = 'main';
      snapshot.weekendId = null;
      snapshot.weekendEventId = null;
      snapshot.practiceStartDateTaipei = null;
      snapshot.advanceStartDateTaipei = null;
      snapshot.activeCupSession = null;
      const payload: ParkedMainPayload = {
        kind: 'shop_or_settle',
        phase: state.phase === 'SHOP_PHASE' ? 'SHOP_PHASE' : 'STAGE_SETTLE',
        snapshot,
        settlement: state.phase === 'STAGE_SETTLE' ? state.settlement : null,
        shopOfferings: [...state.shopOfferings],
        shopGuaranteedJokerId: state.shopGuaranteedJokerId,
        shopRerollCount: state.shopRerollCount,
      };
      window.localStorage.setItem(PARKED_MAIN_RUN_KEY, JSON.stringify(payload));
      return true;
    }

    // Case 3: Active main board
    if (state.board.length > 0 && state.licenseId && state.settlement === null) {
      const snapshot = buildRunSnapshotFromState(state);
      snapshot.runMode = 'main';
      snapshot.weekendId = null;
      snapshot.weekendEventId = null;
      snapshot.practiceStartDateTaipei = null;
      snapshot.advanceStartDateTaipei = null;
      snapshot.activeCupSession = null;
      const payload: ParkedMainPayload = {
        kind: 'board',
        snapshot,
      };
      window.localStorage.setItem(PARKED_MAIN_RUN_KEY, JSON.stringify(payload));
      return true;
    }
  } catch {
    // Ignore storage quota errors
  }
  return false;
}

function buildRestoredSnapshotFields(parsed: ActiveRunSnapshot): Partial<GameStoreState> {
  return {
    activeRunMode: 'main',
    activeWeekendId: null,
    activeWeekendEventId: null,
    practiceStartDateTaipei: null,
    advanceStartDateTaipei: null,
    weekendRepeatableGoldThisRun: 0,
    weekendMilestoneGoldThisRun: 0,
    pendingPostWeekendRestore: null,
    activeCupSession: null,
    prngState: parsed.prngState,
    day: parsed.day,
    starterId: parsed.starterId,
    licenseId: parsed.licenseId ?? null,
    offeredLicenseIds: parsed.offeredLicenseIds ?? [],
    tierAtDayStart: parsed.tierAtDayStart ?? 2,
    bandAtDayStart: parsed.bandAtDayStart ?? null,
    seasonIdAtDayStart: parsed.seasonIdAtDayStart ?? currentSeasonId(),
    orderRefreshesLeft: parsed.orderRefreshesLeft ?? 0,
    board: parsed.board,
    rows: parsed.rows,
    cols: parsed.cols,
    jokers: parsed.jokers,
    stepsLeft: parsed.stepsLeft,
    stageScore: parsed.stageScore,
    targetScore: parsed.targetScore,
    shopGold: parsed.shopGold,
    orders: parsed.orders,
    bountyRefreshCount: parsed.bountyRefreshCount ?? 0,
    usedErrandKindsToday: parsed.usedErrandKindsToday ?? [],
    recipeLevels: parsed.recipeLevels,
    feverCharge: parsed.feverCharge,
    flipTableUsed: parsed.flipTableUsed,
    prdByproductMisses: parsed.prdByproductMisses,
    prdShopRerollMisses: parsed.prdShopRerollMisses,
    unlockedUiFeatures: parsed.unlockedUiFeatures,
    discoveredItemIds: Array.isArray(parsed.discoveredItemIds)
      ? parsed.discoveredItemIds
      : DEFAULT_DISCOVERED_ITEMS,
    seenGuideDays: Array.isArray(parsed.seenGuideDays) ? parsed.seenGuideDays : [],
    feverFreeSpawnsLeft: parsed.feverFreeSpawnsLeft ?? 0,
    maxJokerSlots: parsed.maxJokerSlots ?? 4,
    pendingBoosters: parsed.pendingBoosters ?? [],
    activeInsuranceSteps: parsed.activeInsuranceSteps ?? 0,
    teaBrickCharges: parsed.teaBrickCharges ?? 0,
    streetEventsTriggeredToday: parsed.streetEventsTriggeredToday ?? 0,
    overdraftStepsUsed: parsed.overdraftStepsUsed ?? 0,
    comboCount: parsed.comboCount ?? 0,
    stepRefundsThisStage: parsed.stepRefundsThisStage ?? 0,
    darkDeliveryStepBonusesThisRun: parsed.darkDeliveryStepBonusesThisRun ?? 0,
    cheerCupTriggeredForStreak: parsed.cheerCupTriggeredForStreak ?? false,
    freeMovesLeft: parsed.freeMovesLeft ?? 3,
    currentRunId: parsed.currentRunId ?? generateRunId(),
    ordersDeliveredThisStage: parsed.ordersDeliveredThisStage ?? 0,
    stepTickCount: parsed.stepTickCount ?? 0,
  };
}

/**
 * B1/B2/R2/S1/S3/S7: Validate parked main state FIRST, then delete PARKED_MAIN_RUN_KEY only after
 * validation succeeds, persist non-board states (starter_select / shop_or_settle) into
 * RESTORED_MAIN_PHASE_KEY for reload safety, and optionally invalidate parked runs superseded by
 * a cleared weekend_advance Day (S1).
 */
export function restoreParkedMainRunPatch(
  bonusGold = 0,
  options?: {
    invalidateIfDayAtMost?: number;
    extraUnlockedFeatures?: UiFeatureFlag[];
  }
): Partial<GameStoreState> | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const raw = window.localStorage.getItem(PARKED_MAIN_RUN_KEY);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<ParkedMainPayload> & Partial<ActiveRunSnapshot>;
    const safeBonus = Math.max(0, Math.floor(bonusGold));

    if (data && data.kind === 'starter_select') {
      const validOffers =
        Array.isArray(data.offeredLicenseIds) &&
        data.offeredLicenseIds.length > 0 &&
        data.offeredLicenseIds.every(isLicenseId);
      if (!validOffers || !data.prngState || typeof data.prngState.state !== 'number') {
        return null;
      }
      const parkedDay =
        typeof data.day === 'number' && Number.isFinite(data.day)
          ? Math.max(1, Math.floor(data.day))
          : 1;
      const baseGold =
        typeof data.shopGold === 'number' && Number.isFinite(data.shopGold)
          ? Math.max(0, Math.floor(data.shopGold))
          : 0;
      const nextShopGold = baseGold + safeBonus;

      // S1: If weekend_advance just cleared this Day (or later), invalidate the parked starter_select
      if (
        options?.invalidateIfDayAtMost !== undefined &&
        parkedDay <= options.invalidateIfDayAtMost
      ) {
        window.localStorage.removeItem(PARKED_MAIN_RUN_KEY);
        window.localStorage.removeItem(RESTORED_MAIN_PHASE_KEY);
        return {
          ...buildClearedBoardPatch(),
          day: Math.min(8, options.invalidateIfDayAtMost + 1),
          phase: 'IDLE',
          settlement: null,
          showStarterSelect: false,
          shopGold: nextShopGold,
        };
      }

      const offers = data.offeredLicenseIds as LicenseId[];
      const persistedPayload: ParkedMainPayload = {
        kind: 'starter_select',
        day: parkedDay,
        shopGold: nextShopGold,
        offeredLicenseIds: [...offers],
        licenseRerollUsed: Boolean(data.licenseRerollUsed),
        prngState: data.prngState,
      };
      // S3: Persist restored starter_select across reloads before deleting PARKED_MAIN_RUN_KEY
      window.localStorage.setItem(RESTORED_MAIN_PHASE_KEY, JSON.stringify(persistedPayload));
      window.localStorage.removeItem(PARKED_MAIN_RUN_KEY);
      return {
        ...buildClearedBoardPatch(),
        day: parkedDay,
        phase: 'IDLE',
        settlement: null,
        licenseId: null,
        offeredLicenseIds: offers,
        licenseRerollUsed: Boolean(data.licenseRerollUsed),
        prngState: data.prngState,
        showStarterSelect: true,
        shopGold: nextShopGold,
      };
    }

    if (data && data.kind === 'shop_or_settle') {
      const parsed = migrateRunSnapshot(data.snapshot);
      if (!parsed || (parsed.runMode ?? 'main') !== 'main') {
        return null;
      }
      const nextShopGold = parsed.shopGold + safeBonus;

      // S1: If weekend_advance just cleared this Day (or the day following SHOP_PHASE), invalidate parked shop/settle
      if (
        options?.invalidateIfDayAtMost !== undefined &&
        parsed.day <= options.invalidateIfDayAtMost
      ) {
        window.localStorage.removeItem(PARKED_MAIN_RUN_KEY);
        window.localStorage.removeItem(RESTORED_MAIN_PHASE_KEY);
        return {
          ...buildClearedBoardPatch(),
          day: Math.min(8, options.invalidateIfDayAtMost + 1),
          phase: 'IDLE',
          settlement: null,
          showStarterSelect: false,
          shopGold: nextShopGold,
        };
      }

      const mergedFeatures = options?.extraUnlockedFeatures
        ? Array.from(new Set([...parsed.unlockedUiFeatures, ...options.extraUnlockedFeatures]))
        : parsed.unlockedUiFeatures;
      const updatedSnap: ActiveRunSnapshot = {
        ...parsed,
        shopGold: nextShopGold,
        unlockedUiFeatures: mergedFeatures,
      };
      const restoredPhase: 'SHOP_PHASE' | 'STAGE_SETTLE' =
        data.phase === 'SHOP_PHASE' ? 'SHOP_PHASE' : 'STAGE_SETTLE';
      const restoredSettlement = restoredPhase === 'STAGE_SETTLE' ? (data.settlement ?? null) : null;
      const restoredOfferings = Array.isArray(data.shopOfferings) ? data.shopOfferings : [];
      const restoredGuaranteed =
        typeof data.shopGuaranteedJokerId === 'string' ? data.shopGuaranteedJokerId : null;
      const restoredRerollCount =
        typeof data.shopRerollCount === 'number' && Number.isFinite(data.shopRerollCount)
          ? Math.max(0, Math.floor(data.shopRerollCount))
          : 0;

      const persistedPayload: ParkedMainPayload = {
        kind: 'shop_or_settle',
        phase: restoredPhase,
        snapshot: updatedSnap,
        settlement: restoredSettlement,
        shopOfferings: restoredOfferings,
        shopGuaranteedJokerId: restoredGuaranteed,
        shopRerollCount: restoredRerollCount,
      };
      // S3: Persist restored shop_or_settle across reloads before deleting PARKED_MAIN_RUN_KEY
      window.localStorage.setItem(RESTORED_MAIN_PHASE_KEY, JSON.stringify(persistedPayload));
      window.localStorage.removeItem(PARKED_MAIN_RUN_KEY);
      return {
        ...buildRestoredSnapshotFields(updatedSnap),
        phase: restoredPhase,
        showStarterSelect: false,
        shopGold: nextShopGold,
        settlement: restoredSettlement,
        shopOfferings: restoredOfferings,
        shopGuaranteedJokerId: restoredGuaranteed,
        shopRerollCount: restoredRerollCount,
      };
    }

    // Board kind (envelope or legacy raw ActiveRunSnapshot)
    const rawSnap = data && data.kind === 'board' ? data.snapshot : data;
    const parsed = migrateRunSnapshot(rawSnap);
    if (!parsed || (parsed.runMode ?? 'main') !== 'main' || parsed.board.length === 0) {
      return null;
    }
    const nextShopGold = parsed.shopGold + safeBonus;

    // S1: If weekend_advance just cleared this Day (or later), invalidate parked same-day main board
    if (
      options?.invalidateIfDayAtMost !== undefined &&
      parsed.day <= options.invalidateIfDayAtMost
    ) {
      window.localStorage.removeItem(PARKED_MAIN_RUN_KEY);
      window.localStorage.removeItem(RESTORED_MAIN_PHASE_KEY);
      return {
        ...buildClearedBoardPatch(),
        day: Math.min(8, options.invalidateIfDayAtMost + 1),
        phase: 'IDLE',
        settlement: null,
        showStarterSelect: false,
        shopGold: nextShopGold,
      };
    }

    const mergedFeatures = options?.extraUnlockedFeatures
      ? Array.from(new Set([...parsed.unlockedUiFeatures, ...options.extraUnlockedFeatures]))
      : parsed.unlockedUiFeatures;
    const updatedSnap: ActiveRunSnapshot = {
      ...parsed,
      shopGold: nextShopGold,
      unlockedUiFeatures: mergedFeatures,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedSnap));
    window.localStorage.removeItem(RESTORED_MAIN_PHASE_KEY);
    window.localStorage.removeItem(PARKED_MAIN_RUN_KEY);
    return {
      ...buildRestoredSnapshotFields(updatedSnap),
      phase: 'IDLE',
      settlement: null,
      showStarterSelect: false,
    };
  } catch {
    return null;
  }
}

/**
 * S3: Hydrate a persisted non-board restored main phase (`starter_select` or `shop_or_settle`)
 * after page reload without deleting the key until the player advances into a new board/run.
 */
export function loadRestoredMainPhasePatch(): Partial<GameStoreState> | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const raw = window.localStorage.getItem(RESTORED_MAIN_PHASE_KEY);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<ParkedMainPayload>;
    if (data && data.kind === 'starter_select') {
      const validOffers =
        Array.isArray(data.offeredLicenseIds) &&
        data.offeredLicenseIds.length > 0 &&
        data.offeredLicenseIds.every(isLicenseId);
      if (!validOffers || !data.prngState || typeof data.prngState.state !== 'number') {
        return null;
      }
      const parkedDay =
        typeof data.day === 'number' && Number.isFinite(data.day)
          ? Math.max(1, Math.floor(data.day))
          : 1;
      const baseGold =
        typeof data.shopGold === 'number' && Number.isFinite(data.shopGold)
          ? Math.max(0, Math.floor(data.shopGold))
          : 0;
      return {
        ...buildClearedBoardPatch(),
        day: parkedDay,
        phase: 'IDLE',
        settlement: null,
        licenseId: null,
        offeredLicenseIds: data.offeredLicenseIds,
        licenseRerollUsed: Boolean(data.licenseRerollUsed),
        prngState: data.prngState,
        showStarterSelect: true,
        shopGold: baseGold,
      };
    }

    if (data && data.kind === 'shop_or_settle') {
      const parsed = migrateRunSnapshot(data.snapshot);
      if (!parsed || (parsed.runMode ?? 'main') !== 'main') {
        return null;
      }
      const restoredPhase: 'SHOP_PHASE' | 'STAGE_SETTLE' =
        data.phase === 'SHOP_PHASE' ? 'SHOP_PHASE' : 'STAGE_SETTLE';
      return {
        ...buildRestoredSnapshotFields(parsed),
        phase: restoredPhase,
        showStarterSelect: false,
        shopGold: parsed.shopGold,
        settlement: restoredPhase === 'STAGE_SETTLE' ? (data.settlement ?? null) : null,
        shopOfferings: Array.isArray(data.shopOfferings) ? data.shopOfferings : [],
        shopGuaranteedJokerId:
          typeof data.shopGuaranteedJokerId === 'string' ? data.shopGuaranteedJokerId : null,
        shopRerollCount:
          typeof data.shopRerollCount === 'number' && Number.isFinite(data.shopRerollCount)
            ? Math.max(0, Math.floor(data.shopRerollCount))
            : 0,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function isWeekendGoldTrackedMode(mode: GameStoreState['activeRunMode']): boolean {
  return mode === 'weekend_practice' || mode === 'weekend_advance';
}

/**
 * S4/T1: Route in-run repeatable gold gains (street events, errands, recycle, etc.)
 * into weekendRepeatableGoldThisRun during weekend_practice & weekend_advance so daily cap,
 * advance win-only rules, and parked-run restore behave consistently.
 */
export function applyInRunRepeatableGold(
  state: Pick<GameStoreState, 'activeRunMode' | 'shopGold' | 'weekendRepeatableGoldThisRun'>,
  goldGain: number
): { shopGold: number; weekendRepeatableGoldThisRun: number } {
  const safeGain = Math.max(0, Math.floor(goldGain));
  if (isWeekendGoldTrackedMode(state.activeRunMode)) {
    return {
      shopGold: state.shopGold,
      weekendRepeatableGoldThisRun: (state.weekendRepeatableGoldThisRun ?? 0) + safeGain,
    };
  }
  return {
    shopGold: state.shopGold + safeGain,
    weekendRepeatableGoldThisRun: state.weekendRepeatableGoldThisRun ?? 0,
  };
}

/**
 * B1: Clean empty-board patch used after a weekend run settles when no parked main run exists,
 * guaranteeing the settled weekend board cannot be continued or settled into main leaderboard.
 */
export function buildClearedBoardPatch(): Partial<GameStoreState> {
  return {
    activeRunMode: 'main',
    activeWeekendId: null,
    activeWeekendEventId: null,
    practiceStartDateTaipei: null,
    advanceStartDateTaipei: null,
    weekendRepeatableGoldThisRun: 0,
    weekendMilestoneGoldThisRun: 0,
    pendingStreetRewards: [],
    pendingPostWeekendRestore: null,
    activeCupSession: null,
    board: [],
    orders: [],
    stepsLeft: 0,
    stageScore: 0,
    targetScore: 100,
    shopGold: 0,
    jokers: [],
    currentRunId: generateRunId(),
    ordersDeliveredThisStage: 0,
    stepTickCount: 0,
  };
}

/**
 * N4: Accumulate active play seconds for a Cup session (caps each idle/crash gap at 30s).
 */
export function touchCupSessionActivity(
  cup: ActiveCupSession | null,
  nowMs = getNow().getTime()
): ActiveCupSession | null {
  if (!cup) return null;
  const prevMs = cup.lastActivityAtMs ?? cup.startedAtMs;
  const deltaSec = Math.min(30, Math.max(0, (nowMs - prevMs) / 1000));
  return {
    ...cup,
    accumulatedPlaySec: (cup.accumulatedPlaySec ?? 0) + deltaSec,
    lastActivityAtMs: nowMs,
  };
}

export function loadMetaUnlocked(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  return window.localStorage.getItem(META_UNLOCKED_KEY) === '1';
}

export function saveMetaUnlocked(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(META_UNLOCKED_KEY, '1');
}

export function getEffectiveSpawners(
  day: number,
  starterId: StarterId,
  licenseId?: LicenseId | null
): Array<'spawner_tea' | 'spawner_alchemy'> {
  const stage = getStageForDay(day);
  const mods = resolveLicenseModifiers(licenseId, starterId);
  const allowed = mods.activeSpawners ?? stage.activeSpawners;
  return stage.activeSpawners.filter((s) => allowed.includes(s));
}

export function applySoftlockCheck(
  board: BoardCell[][],
  orders: CustomerOrder[],
  stepsLeft: number,
  flipTableUsed: boolean,
  maxOverdraftSteps = 0
): {
  board: BoardCell[][];
  flipTableUsed: boolean;
  softlockWarning: boolean;
  shouldSettleStage: boolean;
  toast: string | null;
} {
  const report = detectSoftlock({
    board,
    orders,
    stepsLeft,
    flipTableUsed,
    maxOverdraftSteps,
  });
  if (report.shouldFlipTable && !flipTableUsed) {
    const rescue = triggerAhongFlipTable(board);
    return {
      board: rescue.board,
      flipTableUsed: true,
      softlockWarning: false,
      shouldSettleStage: report.shouldSettleStage,
      toast: `阿宏翻桌重排！震碎 ${rescue.shatteredCount} 障礙、清出 ${rescue.clearedItemCount} 格`,
    };
  }
  return {
    board,
    flipTableUsed,
    softlockWarning: report.highlightRecycleBin,
    shouldSettleStage: report.shouldSettleStage,
    toast: null,
  };
}

const scoreAnimTimers: number[] = [];

export function pushScoreAnimTimer(id: number): void {
  scoreAnimTimers.push(id);
}

export function clearScoreAnimTimers(): void {
  while (scoreAnimTimers.length > 0) {
    const id = scoreAnimTimers.pop();
    if (id !== undefined) {
      window.clearTimeout(id);
    }
  }
}

export function resolveMainlineIntroEpisode(
  state: {
    season: { seasonId: string };
    narrativeProgress: NarrativeProgress;
    seasonBusinessDaysOverride?: number | null;
  },
  now?: Date | number
): StoryEpisode | null {
  const cal = getCalendarState(now);
  const weekIdx = getWeekIndexOfMonth(cal.dateTaipei);
  const availableBusinessDays =
    state.seasonBusinessDaysOverride ?? getWeekdaysInSeasonMonth(state.season.seasonId);
  const nextB = getNextBusinessDayToPlay(state.narrativeProgress, availableBusinessDays);
  return (
    resolveEpisodesToPlay({
      seasonId: state.season.seasonId,
      businessDay: nextB,
      phase: 'dayStart',
      weekday: cal.weekday,
      weekIndex: weekIdx,
      progress: state.narrativeProgress,
      dateTaipei: cal.dateTaipei,
      availableBusinessDays,
    })[0] ?? null
  );
}

export function resolveMainlineClearEpisode(
  state: {
    season: { seasonId: string };
    narrativeProgress: NarrativeProgress;
    seasonBusinessDaysOverride?: number | null;
  },
  now?: Date | number
): StoryEpisode | null {
  const cal = getCalendarState(now);
  const weekIdx = getWeekIndexOfMonth(cal.dateTaipei);
  const availableBusinessDays =
    state.seasonBusinessDaysOverride ?? getWeekdaysInSeasonMonth(state.season.seasonId);
  const nextB = getNextBusinessDayToPlay(state.narrativeProgress, availableBusinessDays);
  return (
    resolveEpisodesToPlay({
      seasonId: state.season.seasonId,
      businessDay: nextB,
      phase: 'dayCleared',
      weekday: cal.weekday,
      weekIndex: weekIdx,
      progress: state.narrativeProgress,
      dateTaipei: cal.dateTaipei,
      availableBusinessDays,
    })[0] ?? null
  );
}

export function computeBoardHint(
  board: BoardCell[][]
): Array<{ row: number; col: number }> | null {
  const pairs = findValidMerges(board);
  if (pairs.length === 0) return null;
  return [pairs[0].from, pairs[0].to];
}

export function buildSettlementPatch(
  cur: GameStoreState,
  won: boolean,
  options?: { abandoned?: boolean }
): Partial<GameStoreState> {
  // B9 / R4(d) / S6 defensive guard: if mode is weekend_cup without a valid consistent activeCupSession,
  // NEVER fall through into main settlement!
  const cupSessionInconsistent =
    cur.activeRunMode === 'weekend_cup' &&
    (!cur.activeCupSession ||
      !isWeekendSaturdayId(cur.activeWeekendId) ||
      cur.activeCupSession.weekendId !== cur.activeWeekendId ||
      !cur.activeWeekendEventId ||
      cur.activeCupSession.eventId !== cur.activeWeekendEventId ||
      cur.licenseId !== cur.activeCupSession.licenseId ||
      !cur.bandAtDayStart ||
      cur.activeCupSession.band !== cur.bandAtDayStart);
  if (cupSessionInconsistent) {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();
    return {
      ...postPatch,
      phase: postPatch.phase ?? 'IDLE',
      showWeekendMarket: getCalendarState().isWeekend,
      lastCupSettlement: null,
      lastActionToast: '盃賽存檔異常，已安全返回市集。',
    };
  }

  // Weekend Cup settlement: pure cup scoring, never advances Day or writes main RunRecord (§5.3)
  if (cur.activeRunMode === 'weekend_cup' && cur.activeCupSession) {
    const now = getNow();
    // B5: Active abandon consumes the attempt (already counted at start) and NEVER records a score
    if (options?.abandoned) {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();
      return {
        ...postPatch,
        phase: postPatch.phase ?? 'IDLE',
        showWeekendMarket: getCalendarState(now).isWeekend,
        lastCupSettlement: null,
        activeJokerHighlightIndex: null,
        activeJokerStepIndex: null,
        scoreAnimStage: 'IDLE',
        pendingStageScoreDelta: 0,
        resolvingBreakdown: null,
        draggingFrom: null,
        dragHoveredOrderId: null,
        selectedOrderId: null,
        feverRemainingMs: 0,
        feverFreeSpawnsLeft: postPatch.feverFreeSpawnsLeft ?? 0,
        iceSpreadAnim: null,
        lastActionToast: '已放棄本次競速盃（本次挑戰次數已計，不計入排行榜）',
      };
    }

    const cup = touchCupSessionActivity(cur.activeCupSession, now.getTime())!;
    const elapsedSec = Math.max(1, Math.round(cup.accumulatedPlaySec ?? 1));
    const milestoneValue =
      cup.milestoneKind === 'score'
        ? cur.stageScore
        : cup.milestoneKind === 'orders'
          ? cup.ordersDelivered
          : cup.milestoneKind === 'clearObstacles'
            ? cup.obstaclesCleared
            : cup.maxTierReached;
    const points = computeCupPoints({
      milestoneKind: cup.milestoneKind,
      milestoneValue,
      milestoneTarget: cup.milestoneTarget,
      stepsUsed: cur.stepTickCount,
      stepLimit: cup.stepLimit,
    });
    const record: CupRecord = {
      runId: cup.runId,
      weekendId: cup.weekendId,
      eventId: cup.eventId,
      band: cup.band,
      tierLevel: cup.tierLevel,
      licenseId: cup.licenseId,
      seed: cup.seed,
      milestoneKind: cup.milestoneKind,
      milestoneValue,
      milestoneTarget: cup.milestoneTarget,
      stepsUsed: cur.stepTickCount,
      elapsedSec,
      points,
      finishedAt: now.toISOString(),
    };

    const eventDef = WEEKEND_EVENTS_BY_ID[cup.eventId];
    let nextWeekend = cur.weekend;
    let improvedBest = false;
    if (eventDef) {
      const res = recordCupAttemptResult(
        cur.weekend,
        cup.weekendId,
        eventDef,
        {
          points,
          milestoneValue,
          stepsUsed: cur.stepTickCount,
          elapsedSec,
          finishedAt: record.finishedAt,
        },
        cup.isPracticeAttempt
      );
      nextWeekend = res.progress;
      improvedBest = res.improvedBest;
    }

    let nextLeaderboard = cur.leaderboard;
    let rank: number | null = null;
    let totalPlayers = 0;
    if (!cup.isPracticeAttempt) {
      // B10 / R3: Route official cup submission through LocalLeaderboardService (enqueues cupOutbox for flush)
      let serviceState = cur.leaderboard;
      const lbService = new LocalLeaderboardService({
        getState: () => serviceState,
        setState: (next) => {
          serviceState = next;
        },
        now: () => now,
      });
      lbService.submitCupRecordSync(record);
      // B4: Immediately re-check Monday+ cup settlement in case this Sunday run finished on Monday
      const cupSettle = settleCupRewardsIfNeeded({
        state: serviceState,
        now,
      });
      nextLeaderboard = cupSettle.nextState;
      const snap = buildCupBoardSnapshot({
        state: nextLeaderboard,
        weekendId: cup.weekendId,
        band: cup.band,
        now,
      });
      rank = snap.selfRow?.rank ?? null;
      totalPlayers = snap.totalPlayers;
    }

    saveMetaRetention(
      buildMetaRetentionFromState(cur, {
        weekend: nextWeekend,
        leaderboard: nextLeaderboard,
      })
    );
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }

    // B1 & B2: Restore parked main run (if Friday cross-boundary run existed) or clear board so
    // settled cup board can NEVER be continued/settled as a main run.
    const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();

    return {
      ...postPatch,
      phase: postPatch.phase ?? 'IDLE',
      weekend: nextWeekend,
      leaderboard: nextLeaderboard,
      showWeekendMarket: getCalendarState(now).isWeekend,
      lastCupSettlement: {
        record,
        improvedBest,
        isPracticeAttempt: cup.isPracticeAttempt,
        rank,
        totalPlayers,
      },
      activeJokerHighlightIndex: null,
      activeJokerStepIndex: null,
      scoreAnimStage: 'IDLE',
      pendingStageScoreDelta: 0,
      resolvingBreakdown: null,
      draggingFrom: null,
      dragHoveredOrderId: null,
      selectedOrderId: null,
      feverRemainingMs: 0,
      feverFreeSpawnsLeft: postPatch.feverFreeSpawnsLeft ?? 0,
      iceSpreadAnim: null,
    };
  }

  const overdraftCfg = getOverdraftConfig(cur.jokers);
  const mods = resolveLicenseModifiers(cur.licenseId, cur.starterId);
  const settle = calculateStageSettleGold({
    currentGold: cur.shopGold,
    stepsLeft: cur.stepsLeft,
    overdraftStepsUsed: cur.overdraftStepsUsed,
    overdraftPenaltyPerStep: overdraftCfg.penaltyPerStep,
    overdraftInterestFlat: overdraftCfg.interestFlat,
    stageScore: cur.stageScore,
    targetScore: cur.targetScore,
    interestRateBonus: mods.settleGoldInterestRateBonus,
  });

  // Weekend Practice settlement: capped daily reward keyed by start date, never advances Day,
  // never unlocks story, never writes main RunRecord (§5.1, B1, B2, B6, R1, R4c, S2, S4, S6)
  if (cur.activeRunMode === 'weekend_practice') {
    const now = getNow();
    // R4(c) / S6: Missing, invalid calendar, or non-weekend practiceStartDateTaipei voids run cleanly
    if (!isDateInWeekend(cur.practiceStartDateTaipei, cur.activeWeekendId)) {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();
      return {
        ...postPatch,
        phase: postPatch.phase ?? 'IDLE',
        showWeekendMarket: getCalendarState(now).isWeekend,
        settlement: postPatch.settlement ?? null,
        pendingPostWeekendRestore: null,
        lastActionToast: '補班練習存檔異常，已安全返回市集。',
      };
    }

    const capDateKey = cur.practiceStartDateTaipei!;
    // S4: Repeatable in-run gold (e.g. topping bonus) is pooled with stage settle gold under the daily cap;
    // one-time limited-order milestone gold is tracked separately and credited once outside the daily cap.
    const repeatableInRunGold = Math.max(0, Math.floor(cur.weekendRepeatableGoldThisRun ?? 0));
    const milestoneGold = Math.max(0, Math.floor(cur.weekendMilestoneGoldThisRun ?? 0));
    const rawRepeatableGold = (won ? settle.totalEarned : 0) + repeatableInRunGold;
    // R1: Score is not a persistent meta currency, so pass 0 to avoid burning daily score quota without awarding it
    const capRes = computeCappedPracticeReward(
      cur.weekend,
      capDateKey,
      rawRepeatableGold,
      0
    );
    saveMetaRetention(
      buildMetaRetentionFromState(cur, {
        weekend: capRes.nextProgress,
      })
    );
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    const practiceGoldDelta = capRes.goldAwarded + milestoneGold;
    const restoredParked = restoreParkedMainRunPatch(practiceGoldDelta);
    const postPatch = restoredParked ?? buildClearedBoardPatch();
    const finalShopGold = restoredParked
      ? (restoredParked.shopGold ?? practiceGoldDelta)
      : cur.shopGold + practiceGoldDelta;
    // S2: Preserve restored phase / main settlement / starter_select to restore on dismissPracticeSettlement
    const pendingPostWeekendRestore = {
      phase: (postPatch.phase ?? 'IDLE') as GamePhase,
      settlement: postPatch.settlement ?? null,
      showStarterSelect: Boolean(postPatch.showStarterSelect),
    };
    return {
      ...postPatch,
      shopGold: finalShopGold,
      phase: 'STAGE_SETTLE',
      showStarterSelect: false,
      pendingPostWeekendRestore,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      pendingStreetRewards: [],
      activeEpisode: null,
      dialogueLineIndex: 0,
      activeJokerHighlightIndex: null,
      activeJokerStepIndex: null,
      scoreAnimStage: 'IDLE',
      pendingStageScoreDelta: 0,
      resolvingBreakdown: null,
      draggingFrom: null,
      dragHoveredOrderId: null,
      selectedOrderId: null,
      weekend: capRes.nextProgress,
      feverRemainingMs: 0,
      feverFreeSpawnsLeft: postPatch.feverFreeSpawnsLeft ?? 0,
      iceSpreadAnim: null,
      settlement: {
        won,
        day: cur.day,
        stageScore: cur.stageScore,
        targetScore: cur.targetScore,
        baseSalary: capRes.goldAwarded,
        stepBonus: milestoneGold,
        interestBonus: 0,
        overTargetBonus: 0,
        overdraftStepsUsed: cur.overdraftStepsUsed,
        overdraftPenalty: settle.overdraftPenalty,
        overdraftInterest: settle.overdraftInterest,
        totalGoldEarned: practiceGoldDelta,
        isWeekendPractice: true,
        practiceCapReached: capRes.capReached,
      },
    };
  }

  // Weekend Mainline Advance settlement (Issue #18 comment 7724257881):
  // - 1 mainline Day advance per weekend date (Asia/Taipei), attributed to start date.
  // - Quota consumed ONLY on win (idempotent per date).
  // - Grants story, feature flags, Day 7 meta/tier unlock, daily clear tokens, license milestones & gold.
  // - NEVER writes main leaderboard RunRecord / season best-12 / percentile.
  if (cur.activeRunMode === 'weekend_advance') {
    const now = getNow();
    // S6: Validate advanceStartDateTaipei is a real Sat/Sun date belonging to activeWeekendId
    if (!isDateInWeekend(cur.advanceStartDateTaipei, cur.activeWeekendId)) {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();
      return {
        ...postPatch,
        phase: postPatch.phase ?? 'IDLE',
        showWeekendMarket: getCalendarState(now).isWeekend,
        settlement: postPatch.settlement ?? null,
        pendingPostWeekendRestore: null,
        lastActionToast: '週末主線推進存檔異常，已安全返回市集。',
      };
    }

    const quotaDateKey = cur.advanceStartDateTaipei!;
    let nextWeekend = cur.weekend;
    let quotaConsumed = false;
    let nextUnlockedTier = cur.unlockedDifficultyTier;
    let nextGacha = cur.gacha;
    let nextHighestClearDay = cur.highestClearDay;
    let nextLicenseMeta = cur.licenseMeta;
    let unlockNotices: LicenseId[] = [];
    // S4: Repeatable in-run gold is only awarded on win (prevents infinite loss-farming);
    // one-time limited-order milestone gold/tokens remain idempotent cross-edition progress.
    const repeatableInRunGold = Math.max(0, Math.floor(cur.weekendRepeatableGoldThisRun ?? 0));
    const milestoneGold = Math.max(0, Math.floor(cur.weekendMilestoneGoldThisRun ?? 0));
    let earned = 0;

    if (won) {
      const advRes = recordWeekendMainlineAdvance(cur.weekend, quotaDateKey, {
        day: cur.day,
        runId: cur.currentRunId || generateRunId(),
        completedAt: now.getTime(),
      });
      nextWeekend = advRes.progress;
      quotaConsumed = advRes.recorded;

      if (advRes.recorded) {
        earned = settle.totalEarned + repeatableInRunGold;
        nextHighestClearDay = Math.max(cur.highestClearDay, cur.day);
        const activeBand = cur.bandAtDayStart ?? cur.season.band;
        if (activeBand) {
          const grantRes = grantGachaTokens(nextGacha, {
            activeBand,
            targetBand: activeBand,
            amount: GACHA_TUNING.dailyClearTokens,
            source: 'weekend_advance_clear',
          });
          if (grantRes.ok) {
            nextGacha = grantRes.nextSaveState;
          }
        }
        if (cur.day >= 7) {
          saveMetaUnlocked();
          if (cur.day === 7) {
            nextUnlockedTier = Math.min(8, Math.max(cur.unlockedDifficultyTier, cur.tierAtDayStart + 1));
          }
        }
        nextLicenseMeta = recordLicenseMilestone(nextLicenseMeta, {
          type: 'day_cleared',
          day: cur.day,
        }).meta;
        const noticeFlush = consumePendingUnlockNotices(nextLicenseMeta);
        nextLicenseMeta = noticeFlush.meta;
        unlockNotices = noticeFlush.notices;
      }
    }

    const nextGachaTickets = cur.season.band
      ? nextGacha.tokensByBand[cur.season.band] ?? 0
      : 0;

    saveMetaRetention(
      buildMetaRetentionFromState(cur, {
        unlockedDifficultyTier: nextUnlockedTier,
        highestClearDay: nextHighestClearDay,
        gacha: nextGacha,
        gachaTickets: nextGachaTickets,
        licenseMeta: nextLicenseMeta,
        weekend: nextWeekend,
      })
    );
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }

    const advanceGoldDelta = earned + milestoneGold;
    // S7: Preserve target Day unlockedUiFeatures on win even when a parked run existed
    const targetDayFeatures =
      won && quotaConsumed
        ? getUnlockedFeaturesForDay(loadMetaUnlocked() ? 7 : Math.min(7, nextHighestClearDay))
        : undefined;
    // S1: If advance cleared cur.day, invalidate any parked main run on day <= cur.day so it cannot be re-settled into main leaderboard
    const restoredParked = restoreParkedMainRunPatch(advanceGoldDelta, {
      invalidateIfDayAtMost: won && quotaConsumed ? cur.day : undefined,
      extraUnlockedFeatures: targetDayFeatures,
    });
    const postPatch = restoredParked ?? buildClearedBoardPatch();
    const finalShopGold = restoredParked
      ? (restoredParked.shopGold ?? advanceGoldDelta)
      : cur.shopGold + advanceGoldDelta;
    const finalUnlockedUiFeatures: UiFeatureFlag[] =
      won && quotaConsumed
        ? Array.from(
            new Set([
              ...(postPatch.unlockedUiFeatures ?? []),
              ...cur.unlockedUiFeatures,
              ...(targetDayFeatures ?? []),
            ])
          )
        : (postPatch.unlockedUiFeatures ?? cur.unlockedUiFeatures);
    // S2: Preserve restored phase / main settlement / starter_select to restore on dismissPracticeSettlement
    const pendingPostWeekendRestore = {
      phase: (postPatch.phase ?? 'IDLE') as GamePhase,
      settlement: postPatch.settlement ?? null,
      showStarterSelect: Boolean(postPatch.showStarterSelect),
    };

    // R2: Weekend advance clear routes through the same B progression path as weekday mainline;
    // failed or unconsumed runs NEVER play a clear episode or advance B.
    const clearEp = won && quotaConsumed ? resolveMainlineClearEpisode(cur, now) : null;

    return {
      ...postPatch,
      shopGold: finalShopGold,
      unlockedUiFeatures: finalUnlockedUiFeatures,
      phase: clearEp ? 'DIALOGUE_LOCK' : 'STAGE_SETTLE',
      showStarterSelect: false,
      pendingPostWeekendRestore,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      pendingStreetRewards: [],
      activeEpisode: clearEp ?? null,
      activeEpisodeFromArchive: false,
      dialogueLineIndex: 0,
      activeJokerHighlightIndex: null,
      activeJokerStepIndex: null,
      scoreAnimStage: 'IDLE',
      pendingStageScoreDelta: 0,
      resolvingBreakdown: null,
      draggingFrom: null,
      dragHoveredOrderId: null,
      selectedOrderId: null,
      unlockedDifficultyTier: nextUnlockedTier,
      highestClearDay: nextHighestClearDay,
      gacha: nextGacha,
      gachaTickets: nextGachaTickets,
      ownedCosmeticIds: nextGacha.ownedCosmeticIds,
      characterLoadouts: nextGacha.loadouts,
      licenseMeta: nextLicenseMeta,
      weekend: nextWeekend,
      feverRemainingMs: 0,
      feverFreeSpawnsLeft: postPatch.feverFreeSpawnsLeft ?? 0,
      iceSpreadAnim: null,
      settlement: {
        won,
        day: cur.day,
        stageScore: cur.stageScore,
        targetScore: cur.targetScore,
        baseSalary: won && quotaConsumed ? settle.basePay : 0,
        stepBonus: won && quotaConsumed ? settle.stepsBonus : 0,
        interestBonus: won && quotaConsumed ? settle.interest : 0,
        overTargetBonus: won && quotaConsumed ? settle.overTargetBonus : 0,
        overdraftStepsUsed: cur.overdraftStepsUsed,
        overdraftPenalty: settle.overdraftPenalty,
        overdraftInterest: settle.overdraftInterest,
        totalGoldEarned: advanceGoldDelta,
        ...(unlockNotices.length > 0 ? { unlockedLicenseNotices: unlockNotices } : {}),
        isWeekendAdvance: true,
        weekendAdvanceQuotaConsumed: quotaConsumed,
      },
    };
  }

  const earned = won ? settle.totalEarned : 0;

  let nextUnlockedTier = cur.unlockedDifficultyTier;
  let nextGacha = cur.gacha;
  const nextHighestClearDay = won ? Math.max(cur.highestClearDay, cur.day) : cur.highestClearDay;

  // Record day stats into the active season (crediting tierAtDayStart, even if month crossed mid-day)
  const nextSeason = recordSeasonDaySettle(cur.season, {
    day: cur.day,
    won,
    stageScore: cur.stageScore,
    tierAtDayStart: cur.tierAtDayStart,
  });

  // Daily clear awards GACHA_TUNING.dailyClearTokens strictly into the active band (§4.5)
  const activeBand = cur.bandAtDayStart ?? cur.season.band;
  if (won && activeBand) {
    const grantRes = grantGachaTokens(nextGacha, {
      activeBand,
      targetBand: activeBand,
      amount: GACHA_TUNING.dailyClearTokens,
      source: 'daily_clear',
    });
    if (grantRes.ok) {
      nextGacha = grantRes.nextSaveState;
    }
  }

  if (won && cur.day >= 7) {
    saveMetaUnlocked();
    if (cur.day === 7) {
      nextUnlockedTier = Math.min(8, Math.max(cur.unlockedDifficultyTier, cur.tierAtDayStart + 1));
    }
  }

  const nextGachaTickets = nextSeason.band
    ? nextGacha.tokensByBand[nextSeason.band] ?? 0
    : 0;

  // Record day clear milestone (Day 3+ unlocks 整理執照) and flush any pending unlock notices to this settlement screen
  let nextLicenseMeta = cur.licenseMeta;
  if (won) {
    nextLicenseMeta = recordLicenseMilestone(nextLicenseMeta, {
      type: 'day_cleared',
      day: cur.day,
    }).meta;
  }
  const noticeFlush = consumePendingUnlockNotices(nextLicenseMeta);
  nextLicenseMeta = noticeFlush.meta;

  // Leaderboard: record RunRecord atomically BEFORE displaying settlement UI (§5.7 crash-safe + idempotent)
  let nextLeaderboard = cur.leaderboard;
  let leaderboardSummary: LeaderboardRunSettlementSummary | undefined;
  if (activeBand) {
    const settleNow = getNow();
    const settleSeasonId = resolveSeasonIdForTimestamp(settleNow);
    const beforeSnap = buildBoardSnapshotFromState({
      state: cur.leaderboard,
      seasonId: settleSeasonId,
      band: activeBand,
      boardKind: 'season',
      now: settleNow,
    });
    const runRecord: RunRecord = {
      runId: cur.currentRunId || generateRunId(),
      seasonId: settleSeasonId,
      band: activeBand,
      tierLevel: cur.tierAtDayStart,
      dayIndex: cur.day,
      licenseId: cur.licenseId,
      rawScore: cur.stageScore,
      targetScore: cur.targetScore,
      cleared: won,
      ordersDelivered: cur.ordersDeliveredThisStage,
      stepsUsed: cur.stepTickCount,
      seed: cur.prngState.seed,
      finishedAt: settleNow.toISOString(),
      appVersion: LEADERBOARD_TUNING.appVersion,
      pointsVersion: LEADERBOARD_TUNING.pointsVersion,
    };
    const recRes = recordRunInLeaderboardState({
      state: cur.leaderboard,
      record: runRecord,
      keepInOutbox: false,
    });
    nextLeaderboard = recRes.nextState;
    const afterSnap = buildBoardSnapshotFromState({
      state: nextLeaderboard,
      seasonId: settleSeasonId,
      band: activeBand,
      boardKind: 'season',
      now: settleNow,
    });
    const rankBefore = beforeSnap.selfRow?.rank ?? null;
    const rankAfter = afterSnap.selfRow?.rank ?? null;
    const rankDelta =
      rankBefore !== null && rankAfter !== null ? rankBefore - rankAfter : 0;

    leaderboardSummary = {
      runId: runRecord.runId,
      seasonId: settleSeasonId,
      band: activeBand,
      runPoints: recRes.runPoints,
      enteredBest12: recRes.enteredBest12,
      countedRuns: recRes.entry.countedRunIds.length,
      bestRunsCap: LEADERBOARD_TUNING.bestRunsCount,
      totalPointsAfter: recRes.entry.totalPoints,
      rankBefore,
      rankAfter,
      rankDelta,
      ...(recRes.accepted ? {} : { suspicious: true }),
    };
  }

  saveMetaRetention(
    buildMetaRetentionFromState(cur, {
      unlockedDifficultyTier: nextUnlockedTier,
      highestClearDay: nextHighestClearDay,
      season: nextSeason,
      gacha: nextGacha,
      gachaTickets: nextGachaTickets,
      licenseMeta: nextLicenseMeta,
      leaderboard: nextLeaderboard,
    })
  );

  // Narrative chapter clear episode (shared B path for weekday main & weekend_advance, never practice/cup, no stage fallback)
  const clearEp = won ? resolveMainlineClearEpisode(cur) : null;

  return {
    phase: clearEp ? 'DIALOGUE_LOCK' : 'STAGE_SETTLE',
    activeEpisode: clearEp ?? null,
    activeEpisodeFromArchive: false,
    dialogueLineIndex: 0,
    activeJokerHighlightIndex: null,
    activeJokerStepIndex: null,
    scoreAnimStage: 'IDLE',
    pendingStageScoreDelta: 0,
    resolvingBreakdown: null,
    draggingFrom: null,
    dragHoveredOrderId: null,
    selectedOrderId: null,
    shopGold: won ? settle.nextShopGold : cur.shopGold,
    unlockedDifficultyTier: nextUnlockedTier,
    highestClearDay: nextHighestClearDay,
    season: nextSeason,
    gacha: nextGacha,
    gachaTickets: nextGachaTickets,
    ownedCosmeticIds: nextGacha.ownedCosmeticIds,
    characterLoadouts: nextGacha.loadouts,
    licenseMeta: nextLicenseMeta,
    leaderboard: nextLeaderboard,
    feverRemainingMs: 0,
    feverFreeSpawnsLeft: 0,
    iceSpreadAnim: null,
    settlement: {
      won,
      day: cur.day,
      stageScore: cur.stageScore,
      targetScore: cur.targetScore,
      baseSalary: won ? settle.basePay : 0,
      stepBonus: won ? settle.stepsBonus : 0,
      interestBonus: won ? settle.interest : 0,
      overTargetBonus: won ? settle.overTargetBonus : 0,
      overdraftStepsUsed: cur.overdraftStepsUsed,
      overdraftPenalty: settle.overdraftPenalty,
      overdraftInterest: settle.overdraftInterest,
      totalGoldEarned: earned,
      ...(noticeFlush.notices.length > 0 ? { unlockedLicenseNotices: noticeFlush.notices } : {}),
      ...(leaderboardSummary ? { leaderboardSummary } : {}),
    },
  };
}

export function isMidDayInProgress(state: GameStoreState): boolean {
  if (
    state.phase === 'TITLE_LOCKED' ||
    state.phase === 'SHOP_PHASE' ||
    state.phase === 'STAGE_SETTLE' ||
    state.showSeasonSelect ||
    state.showSeasonSummary ||
    state.showStarterSelect
  ) {
    return false;
  }
  return state.stepTickCount > 0 || state.stageScore > 0;
}

export function getActiveDaySeasonId(state: GameStoreState): string {
  return state.seasonIdAtDayStart || state.season.seasonId || currentSeasonId();
}

/**
 * Strict mode settlement check:
 * Settles immediately if target score is reached (won) or if effective steps <= 0
 * with no valid merges and no fulfillable orders (ignoring feverCharge).
 */
export function checkImmediateSettlement(cur: GameStoreState): Partial<GameStoreState> | null {
  if (cur.board.length === 0) {
    return null;
  }
  if (cur.activeRunMode === 'weekend_cup' && cur.activeCupSession) {
    const reachedLimit = cur.stepTickCount >= cur.activeCupSession.stepLimit;
    if (reachedLimit) {
      return buildSettlementPatch(cur, true);
    }
    const report = detectSoftlock({
      board: cur.board,
      orders: cur.orders,
      stepsLeft: Math.max(0, cur.activeCupSession.stepLimit - cur.stepTickCount),
      flipTableUsed: cur.flipTableUsed,
      maxOverdraftSteps: 0,
    });
    if (report.shouldSettleStage) {
      return buildSettlementPatch(cur, false);
    }
    return null;
  }

  const won = cur.stageScore >= cur.targetScore;
  if (!won && cur.stepsLeft <= 0 && cur.activeInsuranceSteps > 0) {
    return null;
  }
  if (
    !won &&
    cur.feverRemainingMs > 0 &&
    cur.feverFreeSpawnsLeft > 0 &&
    countEmptyPlayableCells(cur.board) > 0
  ) {
    return null;
  }
  const overdraftCfg = getOverdraftConfig(cur.jokers);
  const report = detectSoftlock({
    board: cur.board,
    orders: cur.orders,
    stepsLeft: cur.stepsLeft,
    flipTableUsed: cur.flipTableUsed,
    maxOverdraftSteps: overdraftCfg.maxOverdraftSteps,
  });
  if (won || report.shouldSettleStage) {
    return buildSettlementPatch(cur, won);
  }
  return null;
}

export function formatErrandCompleteToast(errand: NeighborhoodErrand): string {
  const parts: string[] = [];
  if (errand.rewardGold > 0) parts.push(`+${errand.rewardGold} 金`);
  if (errand.rewardScore > 0) parts.push(`+${errand.rewardScore} 靈石`);
  return `🏷️ 小託付「${errand.title}」完成！${parts.join(' ')}`;
}
