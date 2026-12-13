import type { StateCreator } from 'zustand';
import type {
  ActiveRunSnapshot,
  BoardCell,
  CellObstacle,
  CellTerrain,
  CoachEventType,
  CustomerOrder,
  DifficultyBracketId,
  ErrandKind,
  GamePhase,
  GridCoord,
  LicenseId,
  NeighborhoodErrand,
  PrngState,
  QueuedEvent,
  ScoreBreakdown,
  SeasonRecord,
  ShopBoosterId,
  StarterId,
  UiFeatureFlag,
} from '../types/board';
import type { StoryEpisode } from '../types/narrative';
import type { CharacterLoadout, CosmeticItem, CosmeticSlot } from '../types/cosmetics';
import type { DebugJumpTargetId } from '../types/debug';
import {
  DEFAULT_LOADOUTS,
  EPISODES_BY_ID,
  SPAWNERS_BY_ID,
  getDifficultyTier,
  getStageForDay,
  isLicenseId,
  resolveLicenseModifiers,
} from '../data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  calculateStageSettleGold,
  clampTierToBracket,
  countEmptyPlayableCells,
  detectSoftlock,
  findValidMerges,
  getOverdraftConfig,
  getSeasonWindow,
  migrateLegacySeason,
  triggerAhongFlipTable,
} from '../engine';

export const STORAGE_KEY = 'qi_hustle_active_run_v1';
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

export interface MetaRetentionState {
  unlockedDifficultyTier: number;
  selectedDifficultyTier: number;
  season: SeasonRecord | null;
  gachaTickets: number;
  ownedCosmeticIds: string[];
  characterLoadouts: Record<string, CharacterLoadout>;
  shopRenovations: Record<string, number>;
  lastSelectedLicenseId?: LicenseId | null;
  hasCompletedFirstLicensePick?: boolean;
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

export function getDefaultMetaRetention(): MetaRetentionState {
  return {
    unlockedDifficultyTier: 1,
    selectedDifficultyTier: 1,
    season: null,
    gachaTickets: 3,
    ownedCosmeticIds: [],
    characterLoadouts: cloneDefaultLoadouts(),
    shopRenovations: {},
    lastSelectedLicenseId: null,
    hasCompletedFirstLicensePick: false,
  };
}

export function loadMetaRetention(now?: Date | number): MetaRetentionState {
  const fallback = getDefaultMetaRetention();
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(META_RETENTION_KEY);
    const hasActiveRunSave = Boolean(window.localStorage.getItem(STORAGE_KEY));
    if (!raw) {
      if (hasActiveRunSave) {
        const migratedSeason = migrateLegacySeason({
          rawSeason: null,
          hasLegacyData: true,
          legacySelectedTier: 3,
          now,
        });
        return {
          ...fallback,
          season: migratedSeason,
          selectedDifficultyTier: migratedSeason?.selectedTier ?? 3,
        };
      }
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<MetaRetentionState>;
    const unlockedDifficultyTier =
      typeof parsed.unlockedDifficultyTier === 'number' && Number.isFinite(parsed.unlockedDifficultyTier)
        ? Math.min(8, Math.max(1, Math.floor(parsed.unlockedDifficultyTier)))
        : 1;
    const selectedRaw =
      typeof parsed.selectedDifficultyTier === 'number' && Number.isFinite(parsed.selectedDifficultyTier)
        ? Math.floor(parsed.selectedDifficultyTier)
        : 1;
    const season = migrateLegacySeason({
      rawSeason: parsed.season,
      hasLegacyData: true,
      legacySelectedTier: selectedRaw,
      now,
    });
    const selectedDifficultyTier = season
      ? clampTierToBracket(
          typeof parsed.selectedDifficultyTier === 'number'
            ? selectedRaw
            : season.selectedTier,
          season.bracketId
        )
      : Math.min(unlockedDifficultyTier, Math.max(1, selectedRaw));
    const normalizedSeason = season ? { ...season, selectedTier: selectedDifficultyTier } : null;
    const gachaTickets =
      typeof parsed.gachaTickets === 'number' && Number.isFinite(parsed.gachaTickets)
        ? Math.max(0, Math.floor(parsed.gachaTickets))
        : 3;
    const ownedCosmeticIds = Array.isArray(parsed.ownedCosmeticIds)
      ? parsed.ownedCosmeticIds.filter((id): id is string => typeof id === 'string')
      : [];
    const characterLoadouts = cloneDefaultLoadouts();
    if (parsed.characterLoadouts && typeof parsed.characterLoadouts === 'object') {
      for (const [charId, loadout] of Object.entries(parsed.characterLoadouts)) {
        if (loadout && typeof loadout === 'object' && loadout.equipped && typeof loadout.equipped === 'object') {
          characterLoadouts[charId] = {
            characterId: charId,
            equipped: { ...loadout.equipped },
          };
        }
      }
    }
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
    return {
      unlockedDifficultyTier,
      selectedDifficultyTier,
      season: normalizedSeason,
      gachaTickets,
      ownedCosmeticIds,
      characterLoadouts,
      shopRenovations,
      lastSelectedLicenseId,
      hasCompletedFirstLicensePick,
    };
  } catch {
    return fallback;
  }
}

export function buildMetaRetentionFromState(
  state: GameStoreState,
  overrides?: Partial<MetaRetentionState>
): MetaRetentionState {
  return {
    unlockedDifficultyTier: state.unlockedDifficultyTier,
    selectedDifficultyTier: state.selectedDifficultyTier,
    season: state.season,
    gachaTickets: state.gachaTickets,
    ownedCosmeticIds: state.ownedCosmeticIds,
    characterLoadouts: state.characterLoadouts,
    shopRenovations: state.shopRenovations,
    lastSelectedLicenseId: state.lastSelectedLicenseId,
    hasCompletedFirstLicensePick: state.hasCompletedFirstLicensePick,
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
  freeMovesLeft: number;

  // Phase 2 Long-Term Retention Meta State
  unlockedDifficultyTier: number;
  selectedDifficultyTier: number;
  season: SeasonRecord | null;
  difficultyBracket: DifficultyBracketId;
  gachaTickets: number;
  ownedCosmeticIds: string[];
  characterLoadouts: Record<string, CharacterLoadout>;
  shopRenovations: Record<string, number>;
  lastSelectedLicenseId: LicenseId | null;
  hasCompletedFirstLicensePick: boolean;

  // Runtime & UI Transient State
  pendingQueue: QueuedEvent[];
  pendingStreetRewards: Array<'thief' | 'flyer'>;
  activeEpisode: StoryEpisode | null;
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
  shopRerollCount: number;
  settlement: SettlementSummary | null;
  showSeasonSelect: boolean;
  showStarterSelect: boolean;
  showRecipeBook: boolean;
  showGachaDressing: boolean;
  gachaDefaultTab: 'gacha' | 'reno' | 'tier';
  lastGachaPull: { item: CosmeticItem; isDuplicate: boolean; refundCoins: number } | null;
  feverRemainingMs: number;
  feverFreeSpawnsLeft: number;
  stepTickCount: number;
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
  setShowGachaDressing: (open: boolean, defaultTab?: 'gacha' | 'reno' | 'tier') => void;
  dismissDayGuide: () => void;
  advanceCoachEvent: (eventType: CoachEventType) => void;
  dismissCoach: () => void;

  // Phase 2 Retention & Monthly Season Actions
  selectSeasonBracket: (bracketId: DifficultyBracketId, now?: Date | number) => boolean;
  openSeasonSelectIfExpired: (now?: Date | number) => boolean;
  selectDifficultyTier: (tier: number) => void;
  pullGacha: () => void;
  equipCosmetic: (charId: string, slot: CosmeticSlot, cosmeticId: string | null) => void;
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
}

export type GameSliceCreator<T> = StateCreator<GameStoreState, [], [], T>;

export function writeAtomicSnapshot(state: GameStoreState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (state.showSeasonSelect || state.showStarterSelect || !state.licenseId) return;
  try {
    const snapshot: ActiveRunSnapshot = {
      schemaVersion: SCHEMA_VERSION,
      prngState: state.prngState,
      day: state.day,
      starterId: state.starterId,
      licenseId: state.licenseId,
      offeredLicenseIds: state.offeredLicenseIds,
      difficultyBracket: state.difficultyBracket,
      difficultyTier: state.selectedDifficultyTier,
      seasonId: state.season?.seasonId ?? getSeasonWindow().seasonId,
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
      feverFreeSpawnsLeft: state.feverFreeSpawnsLeft,
      freeMovesLeft: state.freeMovesLeft,
      phase: 'IDLE',
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors in greybox mode
  }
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
  licenseId?: LicenseId | null,
  bracketId?: DifficultyBracketId | null
): Array<'spawner_tea' | 'spawner_alchemy'> {
  const stage = getStageForDay(day);
  const mods = resolveLicenseModifiers(licenseId, starterId, bracketId);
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

export function computeBoardHint(
  board: BoardCell[][]
): Array<{ row: number; col: number }> | null {
  const pairs = findValidMerges(board);
  if (pairs.length === 0) return null;
  return [pairs[0].from, pairs[0].to];
}

export function buildSettlementPatch(cur: GameStoreState, won: boolean): Partial<GameStoreState> {
  const overdraftCfg = getOverdraftConfig(cur.jokers);
  const mods = resolveLicenseModifiers(cur.licenseId, cur.starterId, cur.difficultyBracket);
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
  const earned = won ? settle.totalEarned : 0;

  let nextUnlockedTier = cur.unlockedDifficultyTier;
  let nextGachaTickets = cur.gachaTickets;

  if (won && cur.day >= 7) {
    saveMetaUnlocked();
    if (cur.day === 7) {
      const tierCfg = getDifficultyTier(cur.selectedDifficultyTier);
      nextUnlockedTier = Math.min(8, Math.max(cur.unlockedDifficultyTier, cur.selectedDifficultyTier + 1));
      nextGachaTickets = cur.gachaTickets + tierCfg.ticketReward;
    } else {
      nextGachaTickets = cur.gachaTickets + 1;
    }
    saveMetaRetention(
      buildMetaRetentionFromState(cur, {
        unlockedDifficultyTier: nextUnlockedTier,
        gachaTickets: nextGachaTickets,
      })
    );
  }

  const curStage = getStageForDay(cur.day);
  const clearEp = won && curStage.clearEpisodeId ? EPISODES_BY_ID[curStage.clearEpisodeId] : null;

  return {
    phase: clearEp ? 'DIALOGUE_LOCK' : 'STAGE_SETTLE',
    activeEpisode: clearEp ?? null,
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
    gachaTickets: nextGachaTickets,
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
    },
  };
}

/**
 * Strict mode settlement check:
 * Settles immediately if target score is reached (won) or if effective steps <= 0
 * with no valid merges and no fulfillable orders (ignoring feverCharge).
 */
export function checkImmediateSettlement(cur: GameStoreState): Partial<GameStoreState> | null {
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
