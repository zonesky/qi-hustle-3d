import { create } from 'zustand';
import {
  DEFAULT_MAX_JOKER_SLOTS,
  FIRST_RUN_TUTORIAL_LICENSE_IDS,
  LAYOUTS_BY_ID,
  STAGES_BY_DAY,
  getDifficultyTier,
  getUnlockedFeaturesForDay,
} from '../data';
import {
  createPrng,
  generateOrdersForStage,
  initializeStageBoard,
} from '../engine';
import {
  DEFAULT_DISCOVERED_ITEMS,
  type GameStoreState,
  type InspectTarget,
  type SettlementSummary,
  computeBoardHint,
  extractBoardItemIds,
  generateRunId,
  getEffectiveSpawners,
  loadCoachCompletedDays,
  loadMetaRetention,
  mergeDiscoveredItems,
} from './storeHelpers';
import { createLifecycleSlice } from './slices/lifecycleSlice';
import { createBoardSlice } from './slices/boardSlice';
import { createEconomySlice } from './slices/economySlice';
import { createDebugSlice } from './slices/debugSlice';
import { createRaceSlice } from './slices/raceSlice';
import { createLeaderboardSlice } from './slices/leaderboardSlice';
import { createWeekendSlice } from './slices/weekendSlice';
import { audioManager } from '../audio/audioManager';

export type { GameStoreState, InspectTarget, SettlementSummary };
export { computeBoardHint };

const initStage = STAGES_BY_DAY[1];
const initLayout = LAYOUTS_BY_ID[initStage.layoutId];
const initMeta = loadMetaRetention();
const initTier = getDifficultyTier(initMeta.selectedDifficultyTier);
const initPrng = createPrng('qi-hustle-day1');
const initBoardRes = initializeStageBoard({
  layout: initLayout,
  activeSpawners: initStage.activeSpawners,
  starterId: 'starter_boba_king',
  prng: initPrng,
});
const initOrdersRes = generateOrdersForStage({
  day: 1,
  activeSpawners: getEffectiveSpawners(1, 'starter_boba_king'),
  prng: initBoardRes.prng,
});

export const useGameStore = create<GameStoreState>((...args) => ({
  phase: 'TITLE_LOCKED',
  prngState: initOrdersRes.nextPrng,
  day: 1,
  starterId: 'starter_boba_king',
  licenseId: null,
  offeredLicenseIds: [...FIRST_RUN_TUTORIAL_LICENSE_IDS],
  licenseRerollUsed: false,
  orderRefreshesLeft: 0,
  board: initBoardRes.board,
  rows: initBoardRes.rows,
  cols: initBoardRes.cols,
  jokers: [],
  stepsLeft: Math.max(1, initStage.maxSteps + initTier.stepModifier),
  stageScore: 0,
  targetScore: Math.round(initStage.targetScore * initTier.targetScoreMult),
  shopGold: 0,
  orders: initOrdersRes.orders,
  bountyRefreshCount: 0,
  usedErrandKindsToday: [],
  recipeLevels: { tea: 1, alchemy: 1 },
  feverCharge: 0,
  flipTableUsed: false,
  prdByproductMisses: 0,
  prdShopRerollMisses: 0,
  unlockedUiFeatures: getUnlockedFeaturesForDay(1),
  discoveredItemIds: mergeDiscoveredItems(
    DEFAULT_DISCOVERED_ITEMS,
    extractBoardItemIds(initBoardRes.board)
  ),
  seenGuideDays: [],
  maxJokerSlots: DEFAULT_MAX_JOKER_SLOTS,
  pendingBoosters: [],
  activeInsuranceSteps: 0,
  teaBrickCharges: 0,
  streetEventsTriggeredToday: 0,
  overdraftStepsUsed: 0,
  comboCount: 0,
  stepRefundsThisStage: 0,
  darkDeliveryStepBonusesThisRun: 0,
  cheerCupTriggeredForStreak: false,
  freeMovesLeft: 3,

  unlockedDifficultyTier: initMeta.unlockedDifficultyTier,
  selectedDifficultyTier: initMeta.selectedDifficultyTier,
  highestClearDay: initMeta.highestClearDay,
  season: initMeta.season,
  tierAtDayStart: initMeta.selectedDifficultyTier,
  bandAtDayStart: initMeta.season.band,
  seasonIdAtDayStart: initMeta.season.seasonId,
  gacha: initMeta.gacha,
  gachaTickets: initMeta.gachaTickets,
  ownedCosmeticIds: initMeta.ownedCosmeticIds,
  characterLoadouts: initMeta.characterLoadouts,
  shopRenovations: initMeta.shopRenovations,
  lastSelectedLicenseId: initMeta.lastSelectedLicenseId ?? null,
  hasCompletedFirstLicensePick: Boolean(initMeta.hasCompletedFirstLicensePick),
  licenseMeta: initMeta.licenseMeta,
  race: initMeta.race,
  racePhase: initMeta.race.activeSession ? initMeta.race.activeSession.phase : 'idle',
  raceMatchPreview: null,
  raceLastSettledSession: null,
  raceLastResult: null,
  raceSelectedOrderId: null,
  showRaceModal: false,
  showRaceShop: false,
  leaderboard: initMeta.leaderboard,
  showLeaderboardModal: false,
  leaderboardDefaultTab: 'season',
  showLeaderboardSettleModal: false,
  pendingLeaderboardClaimSeasonId: null,
  weekend: initMeta.weekend,
  activeRunMode: 'main',
  activeWeekendId: null,
  activeWeekendEventId: null,
  practiceStartDateTaipei: null,
  activeCupSession: null,
  pendingWeekendGossipReward: null,
  showWeekendMarket: false,
  showEventCodex: false,
  gachaInitialPoolId: null,
  clockRevision: 0,
  lastCupSettlement: null,

  pendingQueue: [],
  pendingStreetRewards: [],
  activeEpisode: null,
  dialogueLineIndex: 0,
  activeDayGuideDay: null,
  inspectedTarget: null,
  highlightedSpawnerId: null,
  softlockWarning: false,
  hintPair: null,
  draggingFrom: null,
  dragHoveredOrderId: null,
  selectedOrderId: null,
  resolvingBreakdown: null,
  lastScoreBreakdown: null,
  activeJokerHighlightIndex: null,
  scoreAnimStage: 'IDLE',
  activeJokerStepIndex: null,
  pendingStageScoreDelta: 0,
  shopOfferings: [],
  shopGuaranteedJokerId: null,
  shopRerollCount: 0,
  settlement: null,
  showSeasonSelect: false,
  showSeasonSummary: false,
  showStarterSelect: false,
  showRecipeBook: false,
  showGachaDressing: false,
  gachaDefaultTab: 'gacha',
  lastGachaPullBatch: null,
  feverRemainingMs: 0,
  feverFreeSpawnsLeft: 0,
  stepTickCount: 0,
  currentRunId: generateRunId(),
  ordersDeliveredThisStage: 0,
  lastActionToast: null,
  lastMergeFx: null,
  iceSpreadAnim: null,
  audioUnlocked: false,
  hapticsEnabled: audioManager.getSettings().hapticsEnabled,
  coachCompletedDays: loadCoachCompletedDays(),
  coachCurrentStep: 0,
  coachDismissedForRun: false,
  is3dMode:
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mode') === '3d',

  ...createLifecycleSlice(...args),
  ...createBoardSlice(...args),
  ...createEconomySlice(...args),
  ...createDebugSlice(...args),
  ...createRaceSlice(...args),
  ...createLeaderboardSlice(...args),
  ...createWeekendSlice(...args),
}));
