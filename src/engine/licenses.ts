import {
  ALL_LICENSE_AXES,
  FIRST_RUN_TUTORIAL_LICENSE_IDS,
  LICENSES,
  LICENSES_BY_ID,
  LICENSE_TUNING,
  PHASE1_LICENSE_IDS,
  PHASE2_LICENSE_IDS,
  SEASON_TUNING,
  isLicenseId,
  mapLegacyStarterToLicenseId,
  resolveLicenseModifiers,
} from '../data';
import type {
  ActiveRunSnapshot,
  LicenseAxis,
  LicenseDefinition,
  LicenseId,
  LicenseMeta,
  LicenseModifiers,
  PrngState,
} from '../types/board';
import type { DifficultyBand } from '../types/season';
import { isDateInWeekend, isValidYmdDate, isWeekendSaturdayId } from './calendar';
import { shuffleArray } from './prng';
import { clampTierToBand, currentSeasonId, featureGate, isDifficultyBand } from './season';

export const CURRENT_RUN_SCHEMA_VERSION = 8;

const PHASE1_SET = new Set<string>(PHASE1_LICENSE_IDS);
const PHASE2_SET = new Set<string>(PHASE2_LICENSE_IDS);

export interface DrawLicenseOffersResult {
  offeredLicenseIds: LicenseId[];
  prng: PrngState;
  relaxedConstraint?: 'none' | 'exclude_last_run' | 'distinct_axis';
}

export function createDefaultLicenseMeta(): LicenseMeta {
  return {
    unlockedLicenseIds: [],
    milestoneCounters: {
      bestComboEver: 0,
      darkDeliveriesEver: 0,
      highestDayCleared: 0,
      endlessEnteredEver: false,
      bountyDeliveriesEver: 0,
    },
    pendingUnlockNotices: [],
  };
}

/**
 * Normalize & retroactively migrate LicenseMeta from older saves (§3.2, §4.6 + 2026-12-14 Spec rev):
 * - Unknown license IDs (e.g. downgraded save from future version) are safely ignored without wiping.
 * - Retroactive unlocks from verifiable legacy fields ONLY:
 *   - highestClearDay >= milestoneTidyDayCleared (3) -> unlock license_tidy
 *   - verifiable bounty delivery record (bountyDeliveriesEver >= 1 or hasBountyRecord) -> unlock license_bounty
 * - Unverifiable counters (bestComboEver, darkDeliveriesEver, bountyDeliveriesEver if absent) start at 0 (no free grant).
 * - Idempotent: running twice produces identical output.
 */
export function migrateLicenseMeta(params: {
  rawLicenseMeta?: unknown;
  highestClearDay?: number;
  hasEndlessRecord?: boolean;
  hasBountyRecord?: boolean;
}): LicenseMeta {
  const base = createDefaultLicenseMeta();
  const highestClearDayInput =
    typeof params.highestClearDay === 'number' && Number.isFinite(params.highestClearDay)
      ? Math.max(0, Math.floor(params.highestClearDay))
      : 0;
  const hasEndlessInput = Boolean(params.hasEndlessRecord) || highestClearDayInput >= 8;
  const minBountyFromLegacy = params.hasBountyRecord ? 1 : 0;

  if (params.rawLicenseMeta && typeof params.rawLicenseMeta === 'object') {
    const raw = params.rawLicenseMeta as Partial<LicenseMeta>;
    const rawUnlocked = Array.isArray(raw.unlockedLicenseIds)
      ? raw.unlockedLicenseIds.filter((id): id is string => typeof id === 'string' && PHASE2_SET.has(id))
      : [];
    const rawNotices = Array.isArray(raw.pendingUnlockNotices)
      ? raw.pendingUnlockNotices.filter((id): id is string => typeof id === 'string' && PHASE2_SET.has(id))
      : [];
    const c = raw.milestoneCounters;
    const bestComboEver =
      typeof c?.bestComboEver === 'number' && Number.isFinite(c.bestComboEver)
        ? Math.max(0, Math.floor(c.bestComboEver))
        : 0;
    const darkDeliveriesEver =
      typeof c?.darkDeliveriesEver === 'number' && Number.isFinite(c.darkDeliveriesEver)
        ? Math.max(0, Math.floor(c.darkDeliveriesEver))
        : 0;
    const highestDayCleared = Math.max(
      highestClearDayInput,
      typeof c?.highestDayCleared === 'number' && Number.isFinite(c.highestDayCleared)
        ? Math.max(0, Math.floor(c.highestDayCleared))
        : 0
    );
    const endlessEnteredEver = Boolean(c?.endlessEnteredEver) || hasEndlessInput;
    const bountyDeliveriesEver = Math.max(
      minBountyFromLegacy,
      typeof c?.bountyDeliveriesEver === 'number' && Number.isFinite(c.bountyDeliveriesEver)
        ? Math.max(0, Math.floor(c.bountyDeliveriesEver))
        : 0
    );

    const unlockedSet = new Set<string>(rawUnlocked);
    if (highestDayCleared >= LICENSE_TUNING.milestones.tidyDayCleared) {
      unlockedSet.add('license_tidy');
    }
    if (bountyDeliveriesEver >= 1) {
      unlockedSet.add('license_bounty');
    }

    return {
      unlockedLicenseIds: PHASE2_LICENSE_IDS.filter((id) => unlockedSet.has(id)),
      milestoneCounters: {
        bestComboEver,
        darkDeliveriesEver,
        highestDayCleared,
        endlessEnteredEver,
        bountyDeliveriesEver,
      },
      pendingUnlockNotices: Array.from(new Set(rawNotices)),
    };
  }

  // Fresh migration from pre-Phase-2 save (no licenseMeta field)
  const unlockedSet = new Set<string>();
  if (highestClearDayInput >= LICENSE_TUNING.milestones.tidyDayCleared) {
    unlockedSet.add('license_tidy');
  }
  if (minBountyFromLegacy >= 1) {
    unlockedSet.add('license_bounty');
  }

  return {
    unlockedLicenseIds: PHASE2_LICENSE_IDS.filter((id) => unlockedSet.has(id)),
    milestoneCounters: {
      ...base.milestoneCounters,
      highestDayCleared: highestClearDayInput,
      endlessEnteredEver: hasEndlessInput,
      bountyDeliveriesEver: minBountyFromLegacy,
    },
    pendingUnlockNotices: [],
  };
}

export type LicenseMilestoneEvent =
  | { type: 'combo_reached'; combo: number }
  | { type: 'dark_delivery' }
  | { type: 'day_cleared'; day: number }
  | { type: 'endless_entered' }
  | { type: 'bounty_delivery' };

export interface RecordMilestoneResult {
  meta: LicenseMeta;
  newlyUnlockedIds: LicenseId[];
  changed: boolean;
}

/**
 * Evaluate and persist milestone progress into LicenseMeta (§4.6).
 * Duplicate milestone completions never re-unlock or re-enqueue notices.
 */
export function recordLicenseMilestone(
  meta: LicenseMeta,
  event: LicenseMilestoneEvent
): RecordMilestoneResult {
  const counters = { ...meta.milestoneCounters };
  const unlockedSet = new Set<string>(meta.unlockedLicenseIds.filter((id) => PHASE2_SET.has(id)));
  const pendingSet = new Set<string>(meta.pendingUnlockNotices.filter((id) => PHASE2_SET.has(id)));
  const newlyUnlockedIds: LicenseId[] = [];
  let counterChanged = false;

  const tryUnlock = (id: LicenseId) => {
    if (!unlockedSet.has(id)) {
      unlockedSet.add(id);
      pendingSet.add(id);
      newlyUnlockedIds.push(id);
    }
  };

  switch (event.type) {
    case 'combo_reached': {
      const nextBest = Math.max(counters.bestComboEver, Math.max(0, Math.floor(event.combo)));
      if (nextBest !== counters.bestComboEver) {
        counters.bestComboEver = nextBest;
        counterChanged = true;
      }
      if (counters.bestComboEver >= LICENSE_TUNING.milestones.comboTarget) {
        tryUnlock('license_skip');
      }
      break;
    }
    case 'dark_delivery': {
      counters.darkDeliveriesEver += 1;
      counterChanged = true;
      if (counters.darkDeliveriesEver >= 1) {
        tryUnlock('license_special');
      }
      break;
    }
    case 'day_cleared': {
      const nextDay = Math.max(counters.highestDayCleared, Math.max(0, Math.floor(event.day)));
      if (nextDay !== counters.highestDayCleared) {
        counters.highestDayCleared = nextDay;
        counterChanged = true;
      }
      if (counters.highestDayCleared >= LICENSE_TUNING.milestones.tidyDayCleared) {
        tryUnlock('license_tidy');
      }
      break;
    }
    case 'endless_entered': {
      if (!counters.endlessEnteredEver) {
        counters.endlessEnteredEver = true;
        counterChanged = true;
      }
      break;
    }
    case 'bounty_delivery': {
      counters.bountyDeliveriesEver += 1;
      counterChanged = true;
      // 2026-12-14 Spec revision: bounty delivery (>= 1) unlocks license_bounty
      if (counters.bountyDeliveriesEver >= 1) {
        tryUnlock('license_bounty');
      }
      break;
    }
  }

  const changed = counterChanged || newlyUnlockedIds.length > 0;
  if (!changed) {
    return { meta, newlyUnlockedIds: [], changed: false };
  }

  return {
    meta: {
      unlockedLicenseIds: PHASE2_LICENSE_IDS.filter((id) => unlockedSet.has(id)),
      milestoneCounters: counters,
      pendingUnlockNotices: Array.from(pendingSet),
    },
    newlyUnlockedIds,
    changed: true,
  };
}

export function consumePendingUnlockNotices(meta: LicenseMeta): {
  meta: LicenseMeta;
  notices: LicenseId[];
} {
  const notices = meta.pendingUnlockNotices.filter((id): id is LicenseId =>
    PHASE2_SET.has(id)
  );
  if (notices.length === 0) {
    return { meta, notices: [] };
  }
  return {
    meta: {
      ...meta,
      pendingUnlockNotices: [],
    },
    notices,
  };
}

/**
 * Return all licenses eligible for drafting:
 * always includes the 8 Phase 1 licenses + any valid unlocked Phase 2 licenses.
 * Unknown IDs in `unlockedLicenseIds` are safely ignored (§4.7).
 */
export function getEligibleLicensePool(
  unlockedLicenseIds?: readonly string[]
): LicenseDefinition[] {
  const unlockedSet = new Set<string>(
    (unlockedLicenseIds ?? []).filter((id) => PHASE2_SET.has(id))
  );
  return LICENSES.filter((l) => PHASE1_SET.has(l.id) || unlockedSet.has(l.id));
}

function findStratifiedHand(params: {
  prng: PrngState;
  pool: readonly LicenseDefinition[];
  excludedIds: ReadonlySet<string>;
}): { picked: LicenseId[] | null; prng: PrngState } {
  const { prng, pool, excludedIds } = params;
  const byAxis = new Map<LicenseAxis, LicenseDefinition[]>();
  for (const axis of ALL_LICENSE_AXES) {
    const candidates = pool.filter((l) => l.axis === axis && !excludedIds.has(l.id));
    if (candidates.length > 0) {
      byAxis.set(axis, candidates);
    }
  }

  const eligibleAxes = ALL_LICENSE_AXES.filter((a) => byAxis.has(a));
  if (eligibleAxes.length < 3) {
    return { picked: null, prng };
  }

  const shuffledAxes = shuffleArray(prng, eligibleAxes);
  let currentPrng = shuffledAxes.nextPrng;
  const orderedAxes = shuffledAxes.items;

  // Deterministic backtracking over shuffled axes & shuffled per-axis candidates
  const shuffledByAxis = new Map<LicenseAxis, LicenseDefinition[]>();
  for (const axis of orderedAxes) {
    const shuf = shuffleArray(currentPrng, byAxis.get(axis)!);
    currentPrng = shuf.nextPrng;
    shuffledByAxis.set(axis, shuf.items);
  }

  const picked: LicenseId[] = [];
  const dfs = (axisIdx: number): boolean => {
    if (picked.length === 3) return true;
    if (orderedAxes.length - axisIdx < 3 - picked.length) return false;

    for (let i = axisIdx; i < orderedAxes.length; i++) {
      const axis = orderedAxes[i];
      const candidates = shuffledByAxis.get(axis)!;
      for (const cand of candidates) {
        picked.push(cand.id);
        if (dfs(i + 1)) return true;
        picked.pop();
      }
    }
    return false;
  };

  if (dfs(0)) {
    return { picked, prng: currentPrng };
  }
  return { picked: null, prng: currentPrng };
}

/**
 * Stratified PRNG draw of 3 licenses from 3 distinct axes (Phase 2: 8..12 pool).
 * - Checks `featureGate(band, 'licenseDraft')` when band is supplied.
 * - First run (non-reroll): fixed tutorial trio (雪克／黑市／空桌), deterministic, no PRNG draw.
 * - Constraints (hard priority order):
 *   1. Three distinct axes
 *   2. Zero overlap with `previousOfferIds` on reroll
 *   3. Exclude `excludeLicenseId` (previous run's picked license, including on reroll)
 * - Deterministic backtracking guarantees termination and exact reproducibility for same seed.
 * - Abnormal pool relaxation order: relax ③ first -> NEVER relax ② -> relax ① last (with warning).
 */
export function drawLicenseOffers(params: {
  prng: PrngState;
  isFirstRun?: boolean;
  excludeLicenseId?: LicenseId | null;
  isReroll?: boolean;
  previousOfferIds?: readonly LicenseId[];
  unlockedLicenseIds?: readonly string[];
  band?: DifficultyBand | null;
  customPoolOverride?: readonly LicenseDefinition[];
}): DrawLicenseOffersResult {
  const {
    prng,
    isFirstRun = false,
    excludeLicenseId = null,
    isReroll = false,
    previousOfferIds = [],
    unlockedLicenseIds,
    band,
    customPoolOverride,
  } = params;

  if (band !== undefined && !featureGate(band, 'licenseDraft')) {
    return {
      offeredLicenseIds: [...FIRST_RUN_TUTORIAL_LICENSE_IDS],
      prng,
      relaxedConstraint: 'none',
    };
  }

  if (isFirstRun && !isReroll) {
    return {
      offeredLicenseIds: [...FIRST_RUN_TUTORIAL_LICENSE_IDS],
      prng,
      relaxedConstraint: 'none',
    };
  }

  const pool = customPoolOverride
    ? [...customPoolOverride]
    : getEligibleLicensePool(unlockedLicenseIds);

  const prevSet = new Set<string>(isReroll ? previousOfferIds : []);
  const strictExcluded = new Set<string>(prevSet);
  if (excludeLicenseId) {
    strictExcluded.add(excludeLicenseId);
  }

  // Pass 0: satisfy all 3 constraints (① distinct axes, ② zero reroll overlap, ③ exclude last run)
  const strictRes = findStratifiedHand({ prng, pool, excludedIds: strictExcluded });
  if (strictRes.picked) {
    return {
      offeredLicenseIds: strictRes.picked,
      prng: strictRes.prng,
      relaxedConstraint: 'none',
    };
  }

  // Pass 1 (abnormal pool only): relax ③ (excludeLicenseId), keep ① and ②
  const relaxLastRunRes = findStratifiedHand({ prng: strictRes.prng, pool, excludedIds: prevSet });
  if (relaxLastRunRes.picked) {
    console.warn('[licenses] drawLicenseOffers relaxed constraint ③ (excludeLicenseId) due to constrained pool');
    return {
      offeredLicenseIds: relaxLastRunRes.picked,
      prng: relaxLastRunRes.prng,
      relaxedConstraint: 'exclude_last_run',
    };
  }

  // Pass 2 (abnormal pool only): NEVER relax ② (zero reroll overlap); relax ① (distinct axis)
  const nonOverlapping = pool.filter((l) => !prevSet.has(l.id));
  const shufFallback = shuffleArray(relaxLastRunRes.prng, nonOverlapping);
  console.warn('[licenses] drawLicenseOffers relaxed constraint ① (distinct axis) while preserving zero reroll overlap');
  return {
    offeredLicenseIds: shufFallback.items.slice(0, 3).map((l) => l.id),
    prng: shufFallback.nextPrng,
    relaxedConstraint: 'distinct_axis',
  };
}

/**
 * Migrate v1/v2/v3 snapshots to v4 (adding Phase 2 run counters while preserving
 * v3 season/tier/license fields).
 * - Legacy v1/v2 runs receive `bandAtDayStart: null` so the in-progress day finishes
 *   under legacy rules without mid-day disruption.
 * - Legacy `starter_chill_mart` continues mapping to `license_emptytable` (no retroactive change to `license_tidy`).
 * - Idempotent: migrating the same snapshot twice yields identical output.
 */
export function migrateRunSnapshot(raw: unknown, now?: Date | number): ActiveRunSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const snap = raw as Partial<ActiveRunSnapshot>;
  if (!Array.isArray(snap.board)) return null;

  const fallbackSeasonId = currentSeasonId(now);

  if (
    snap.schemaVersion === CURRENT_RUN_SCHEMA_VERSION ||
    snap.schemaVersion === 7 ||
    snap.schemaVersion === 6 ||
    snap.schemaVersion === 5 ||
    snap.schemaVersion === 4 ||
    snap.schemaVersion === 3
  ) {
    const licenseId = isLicenseId(snap.licenseId)
      ? snap.licenseId
      : mapLegacyStarterToLicenseId(snap.starterId);
    const offeredLicenseIds =
      Array.isArray(snap.offeredLicenseIds) && snap.offeredLicenseIds.every(isLicenseId)
        ? snap.offeredLicenseIds
        : [licenseId];
    const bandAtDayStart = isDifficultyBand(snap.bandAtDayStart) ? snap.bandAtDayStart : null;
    const rawTier =
      typeof snap.tierAtDayStart === 'number' && Number.isFinite(snap.tierAtDayStart)
        ? Math.floor(snap.tierAtDayStart)
        : SEASON_TUNING.defaultTierByBand.normal;
    const tierAtDayStart = bandAtDayStart
      ? clampTierToBand(rawTier, bandAtDayStart)
      : Math.min(8, Math.max(1, rawTier));
    const seasonIdAtDayStart =
      typeof snap.seasonIdAtDayStart === 'string' && /^\d{4}-\d{2}$/.test(snap.seasonIdAtDayStart)
        ? snap.seasonIdAtDayStart
        : fallbackSeasonId;
    const runMode =
      snap.runMode === 'weekend_practice' ||
      snap.runMode === 'weekend_advance' ||
      snap.runMode === 'weekend_cup'
        ? snap.runMode
        : 'main';
    const weekendId = isWeekendSaturdayId(snap.weekendId) ? snap.weekendId : null;
    const weekendEventId =
      typeof snap.weekendEventId === 'string' && snap.weekendEventId.length > 0
        ? snap.weekendEventId
        : null;
    const practiceStartDateTaipei = isValidYmdDate(snap.practiceStartDateTaipei)
      ? snap.practiceStartDateTaipei
      : null;
    const advanceStartDateTaipei = isValidYmdDate(snap.advanceStartDateTaipei)
      ? snap.advanceStartDateTaipei
      : null;

    // B9 / R4 / S6: Strictly validate weekend_cup, weekend_practice, and weekend_advance snapshots so
    // corrupted or inconsistent sessions NEVER fall through into main-mode settlement or bypass daily caps.
    let validatedCupSession = null;
    if (runMode === 'weekend_cup') {
      const s = snap.activeCupSession as Record<string, unknown> | null | undefined;
      const validMilestone =
        s?.milestoneKind === 'score' ||
        s?.milestoneKind === 'tier' ||
        s?.milestoneKind === 'orders' ||
        s?.milestoneKind === 'clearObstacles';
      if (
        !s ||
        typeof s !== 'object' ||
        typeof s.runId !== 'string' ||
        !s.runId ||
        !isWeekendSaturdayId(s.weekendId) ||
        typeof s.eventId !== 'string' ||
        !s.eventId ||
        !isDifficultyBand(s.band) ||
        typeof s.tierLevel !== 'number' ||
        !Number.isFinite(s.tierLevel) ||
        !isLicenseId(s.licenseId) ||
        typeof s.seed !== 'string' ||
        !s.seed ||
        !validMilestone ||
        typeof s.milestoneTarget !== 'number' ||
        !Number.isFinite(s.milestoneTarget) ||
        s.milestoneTarget <= 0 ||
        typeof s.stepLimit !== 'number' ||
        !Number.isFinite(s.stepLimit) ||
        s.stepLimit <= 0 ||
        typeof s.startedAtMs !== 'number' ||
        !Number.isFinite(s.startedAtMs) ||
        // S6: Require non-null snapshot body fields matching cup session strictly (weekendId, eventId, licenseId, band)
        !weekendId ||
        weekendId !== s.weekendId ||
        !weekendEventId ||
        weekendEventId !== s.eventId ||
        licenseId !== s.licenseId ||
        !bandAtDayStart ||
        bandAtDayStart !== s.band
      ) {
        return null;
      }
      validatedCupSession = {
        runId: s.runId,
        weekendId: s.weekendId,
        eventId: s.eventId,
        band: s.band,
        tierLevel: Math.max(1, Math.floor(s.tierLevel)),
        licenseId: s.licenseId,
        seed: s.seed,
        milestoneKind: s.milestoneKind as 'score' | 'tier' | 'orders' | 'clearObstacles',
        milestoneTarget: Math.floor(s.milestoneTarget),
        stepLimit: Math.floor(s.stepLimit),
        startedAtMs: s.startedAtMs,
        accumulatedPlaySec:
          typeof s.accumulatedPlaySec === 'number' && Number.isFinite(s.accumulatedPlaySec) && s.accumulatedPlaySec >= 0
            ? s.accumulatedPlaySec
            : 0,
        lastActivityAtMs:
          typeof s.lastActivityAtMs === 'number' && Number.isFinite(s.lastActivityAtMs)
            ? s.lastActivityAtMs
            : s.startedAtMs,
        obstaclesCleared:
          typeof s.obstaclesCleared === 'number' && Number.isFinite(s.obstaclesCleared) && s.obstaclesCleared >= 0
            ? Math.floor(s.obstaclesCleared)
            : 0,
        maxTierReached:
          typeof s.maxTierReached === 'number' && Number.isFinite(s.maxTierReached) && s.maxTierReached >= 1
            ? Math.floor(s.maxTierReached)
            : 1,
        ordersDelivered:
          typeof s.ordersDelivered === 'number' && Number.isFinite(s.ordersDelivered) && s.ordersDelivered >= 0
            ? Math.floor(s.ordersDelivered)
            : 0,
        isPracticeAttempt: Boolean(s.isPracticeAttempt),
      };
    } else if (
      runMode === 'weekend_practice' &&
      !isDateInWeekend(practiceStartDateTaipei, weekendId)
    ) {
      // R4(c) / S6: Missing, non-calendar, or non-weekend practiceStartDateTaipei voids the snapshot
      return null;
    } else if (
      runMode === 'weekend_advance' &&
      !isDateInWeekend(advanceStartDateTaipei, weekendId)
    ) {
      // S6: Advance start date must be a real Sat/Sun date belonging to weekendId
      return null;
    }

    return {
      ...(snap as ActiveRunSnapshot),
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      licenseId,
      offeredLicenseIds,
      bandAtDayStart,
      tierAtDayStart,
      seasonIdAtDayStart,
      darkDeliveryStepBonusesThisRun:
        typeof snap.darkDeliveryStepBonusesThisRun === 'number' &&
        Number.isFinite(snap.darkDeliveryStepBonusesThisRun)
          ? Math.max(0, Math.floor(snap.darkDeliveryStepBonusesThisRun))
          : 0,
      cheerCupTriggeredForStreak: Boolean(snap.cheerCupTriggeredForStreak),
      currentRunId:
        typeof snap.currentRunId === 'string' && snap.currentRunId.length > 0
          ? snap.currentRunId
          : `migrated-run-${snap.updatedAt ?? Date.now()}`,
      ordersDeliveredThisStage:
        typeof snap.ordersDeliveredThisStage === 'number' &&
        Number.isFinite(snap.ordersDeliveredThisStage)
          ? Math.max(0, Math.floor(snap.ordersDeliveredThisStage))
          : 0,
      stepTickCount:
        typeof snap.stepTickCount === 'number' && Number.isFinite(snap.stepTickCount)
          ? Math.max(0, Math.floor(snap.stepTickCount))
          : 0,
      runMode,
      weekendId,
      weekendEventId,
      practiceStartDateTaipei,
      advanceStartDateTaipei,
      weekendRepeatableGoldThisRun:
        typeof snap.weekendRepeatableGoldThisRun === 'number' &&
        Number.isFinite(snap.weekendRepeatableGoldThisRun)
          ? Math.max(0, Math.floor(snap.weekendRepeatableGoldThisRun))
          : 0,
      weekendMilestoneGoldThisRun:
        typeof snap.weekendMilestoneGoldThisRun === 'number' &&
        Number.isFinite(snap.weekendMilestoneGoldThisRun)
          ? Math.max(0, Math.floor(snap.weekendMilestoneGoldThisRun))
          : 0,
      activeCupSession: validatedCupSession,
    };
  }

  if (snap.schemaVersion === 2) {
    const licenseId = isLicenseId(snap.licenseId)
      ? snap.licenseId
      : mapLegacyStarterToLicenseId(snap.starterId);
    const offeredLicenseIds =
      Array.isArray(snap.offeredLicenseIds) && snap.offeredLicenseIds.every(isLicenseId)
        ? snap.offeredLicenseIds
        : [licenseId];
    const rawTier =
      typeof snap.tierAtDayStart === 'number' && Number.isFinite(snap.tierAtDayStart)
        ? Math.min(8, Math.max(1, Math.floor(snap.tierAtDayStart)))
        : SEASON_TUNING.defaultTierByBand.normal;
    return {
      ...(snap as ActiveRunSnapshot),
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      licenseId,
      offeredLicenseIds,
      bandAtDayStart: null,
      tierAtDayStart: rawTier,
      seasonIdAtDayStart: fallbackSeasonId,
      darkDeliveryStepBonusesThisRun: 0,
      cheerCupTriggeredForStreak: false,
      currentRunId: `migrated-run-${snap.updatedAt ?? 0}`,
      ordersDeliveredThisStage: 0,
      stepTickCount: 0,
      runMode: 'main',
      weekendId: null,
      weekendEventId: null,
      practiceStartDateTaipei: null,
      advanceStartDateTaipei: null,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      activeCupSession: null,
    };
  }

  if (snap.schemaVersion === 1) {
    const mappedLicenseId = mapLegacyStarterToLicenseId(snap.starterId);
    const mods = resolveLicenseModifiers(mappedLicenseId);
    return {
      ...(snap as ActiveRunSnapshot),
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      licenseId: mappedLicenseId,
      offeredLicenseIds: [mappedLicenseId],
      bandAtDayStart: null,
      tierAtDayStart: SEASON_TUNING.defaultTierByBand.normal,
      seasonIdAtDayStart: fallbackSeasonId,
      orderRefreshesLeft: snap.orderRefreshesLeft ?? mods.freeOrderRefreshesPerStage ?? 0,
      darkDeliveryStepBonusesThisRun: 0,
      cheerCupTriggeredForStreak: false,
      currentRunId: `migrated-run-${snap.updatedAt ?? 0}`,
      ordersDeliveredThisStage: 0,
      stepTickCount: 0,
      runMode: 'main',
      weekendId: null,
      weekendEventId: null,
      practiceStartDateTaipei: null,
      advanceStartDateTaipei: null,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      activeCupSession: null,
    };
  }

  return null;
}

/**
 * Black Market license check: when holding Black Market (`bountyDarkFromDay1`),
 * bounty slot is ALWAYS a dark cuisine bounty from Day 1.
 * Semantics preserved unchanged for backward compatibility (§4.5).
 */
export function shouldForceDarkBounty(
  licenseId?: LicenseId | null,
  modifiers?: LicenseModifiers
): boolean {
  const mods = modifiers ?? (licenseId ? LICENSES_BY_ID[licenseId]?.modifiers : undefined);
  return Boolean(mods?.bountyDarkFromDay1);
}

/**
 * Small errand suppression check (§4.5):
 * True when holding a license with `suppressSmallErrand` (懸賞) or `bountyDarkFromDay1` (黑市).
 * Never hardcodes license IDs; always reads modifiers flags.
 */
export function shouldSuppressSmallErrand(
  licenseId?: LicenseId | null,
  modifiers?: LicenseModifiers
): boolean {
  const mods = modifiers ?? (licenseId ? LICENSES_BY_ID[licenseId]?.modifiers : undefined);
  return Boolean(mods?.suppressSmallErrand || mods?.bountyDarkFromDay1);
}

export function getEffectiveJokerPrice(baseCost: number, modifiers?: LicenseModifiers): number {
  const mult = modifiers?.shopJokerPriceMultiplier ?? 1;
  return Math.max(1, Math.round(baseCost * mult));
}

export function getEffectiveShopRerollCost(
  rerollCount: number,
  modifiers?: LicenseModifiers
): number {
  if (modifiers?.shopRerollFree) return 0;
  return (
    LICENSE_TUNING.defaultShopRerollBaseCost +
    rerollCount * LICENSE_TUNING.defaultShopRerollStepCost
  );
}

export function getEffectiveTerrainCooldown(modifiers?: LicenseModifiers): number {
  const delta = modifiers?.terrainCooldownDelta ?? 0;
  return Math.max(1, LICENSE_TUNING.defaultTerrainCooldown + delta);
}
