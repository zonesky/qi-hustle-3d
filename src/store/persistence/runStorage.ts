import type {
  ActiveRunSnapshot,
  LicenseId,
  PrngState,
  UiFeatureFlag,
} from '../../types/board';
import { isLicenseId } from '../../data';
import { currentSeasonId, migrateRunSnapshot } from '../../engine';
import type { GameStoreState, SettlementSummary } from '../types';
import {
  DEFAULT_DISCOVERED_ITEMS,
  PARKED_MAIN_RUN_KEY,
  RESTORED_MAIN_PHASE_KEY,
  SCHEMA_VERSION,
  STORAGE_KEY,
  generateRunId,
} from './metaStorage';
import { buildClearedBoardPatch } from '../helpers/boardHelpers';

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

