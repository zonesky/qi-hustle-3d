import {
  WEEKEND_EVENTS_BY_ID,
  WEEKEND_LIMITED_ORDER_TEMPLATES_BY_ID,
  WEEKEND_TUNING,
  type WeekendTuningConfig,
} from '../data';
import type { LicenseId } from '../types/board';
import type { DifficultyBand } from '../types/season';
import type {
  CupBestRecord,
  CupMilestoneKind,
  CupRecord,
  EventStampRecord,
  PracticeDailyLedger,
  ResolvedWeekendSchedule,
  UpcomingWeekendItem,
  WeekendEventDef,
  WeekendId,
  WeekendLimitedOrderTemplate,
  WeekendMainlineAdvanceRecord,
  WeekendParticipationRecord,
  WeekendProgress,
} from '../types/weekend';
import {
  addWeeksToWeekendId,
  getCalendarState,
  getWeekendWeekOffset,
  isValidYmdDate,
} from './calendar';
import { createPrng, pickOne } from './prng';

export const WEEKEND_PROGRESS_SCHEMA = 1 as const;

const WEEKEND_ID_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function createDefaultWeekendProgress(): WeekendProgress {
  return {
    schema: WEEKEND_PROGRESS_SCHEMA,
    participated: {},
    eventStamps: {},
    gossipArchive: [],
    affinity: {},
    limitedOrdersCompletedByEvent: {},
    limitedOrderMilestonesClaimed: [],
    practiceDaily: null,
    practiceDailyByDate: {},
    weekendMainlineAdvance: {},
    ownedRewardIds: [],
  };
}

function pruneParticipated(
  participated: Record<WeekendId, WeekendParticipationRecord>,
  keepWeekends = WEEKEND_TUNING.keepWeekends
): Record<WeekendId, WeekendParticipationRecord> {
  const keys = Object.keys(participated)
    .filter((k) => WEEKEND_ID_REGEX.test(k))
    .sort((a, b) => b.localeCompare(a));
  if (keys.length <= keepWeekends) return participated;
  const kept: Record<WeekendId, WeekendParticipationRecord> = {};
  for (const key of keys.slice(0, keepWeekends)) {
    kept[key] = participated[key];
  }
  return kept;
}

/**
 * Migrate & sanitize persisted WeekendProgress.
 * - Missing/null/corrupted block cleanly rebuilds empty progress without affecting main save (§4.2).
 * - Preserves records pointing to removed eventIds safely (UI skips missing defs, §5.9).
 * - Prunes `participated` to the most recent `keepWeekends` (default 12), while keeping
 *   `eventStamps`, `gossipArchive`, `affinity`, and cross-edition order totals permanently.
 */
export function migrateWeekendProgress(
  raw: unknown,
  keepWeekends = WEEKEND_TUNING.keepWeekends
): WeekendProgress {
  const fallback = createDefaultWeekendProgress();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<WeekendProgress>;

  const participated: Record<WeekendId, WeekendParticipationRecord> = {};
  if (obj.participated && typeof obj.participated === 'object') {
    for (const [wkId, rec] of Object.entries(obj.participated)) {
      if (!WEEKEND_ID_REGEX.test(wkId) || !rec || typeof rec !== 'object') continue;
      const r = rec as Partial<WeekendParticipationRecord>;
      let cupBest: CupBestRecord | null = null;
      if (r.cupBest && typeof r.cupBest === 'object') {
        const cb = r.cupBest as Partial<CupBestRecord>;
        if (typeof cb.points === 'number' && Number.isFinite(cb.points)) {
          cupBest = {
            points: Math.max(0, Math.floor(cb.points)),
            milestoneValue:
              typeof cb.milestoneValue === 'number' && Number.isFinite(cb.milestoneValue)
                ? Math.max(0, Math.floor(cb.milestoneValue))
                : 0,
            stepsUsed:
              typeof cb.stepsUsed === 'number' && Number.isFinite(cb.stepsUsed)
                ? Math.max(0, Math.floor(cb.stepsUsed))
                : 0,
            elapsedSec:
              typeof cb.elapsedSec === 'number' && Number.isFinite(cb.elapsedSec)
                ? Math.max(0, Math.floor(cb.elapsedSec))
                : 0,
            finishedAt: typeof cb.finishedAt === 'string' ? cb.finishedAt : '',
          };
        }
      }
      participated[wkId] = {
        eventId: typeof r.eventId === 'string' ? r.eventId : '',
        cupBest,
        cupAttempts:
          typeof r.cupAttempts === 'number' && Number.isFinite(r.cupAttempts) && r.cupAttempts >= 0
            ? Math.floor(r.cupAttempts)
            : 0,
        ordersClaimed: Array.isArray(r.ordersClaimed)
          ? r.ordersClaimed.filter((s): s is string => typeof s === 'string')
          : [],
        gossipSeen: Array.isArray(r.gossipSeen)
          ? r.gossipSeen.filter((s): s is string => typeof s === 'string')
          : [],
        rewardsClaimed: Array.isArray(r.rewardsClaimed)
          ? r.rewardsClaimed.filter((s): s is string => typeof s === 'string')
          : [],
      };
    }
  }

  const eventStamps: Record<string, EventStampRecord> = {};
  if (obj.eventStamps && typeof obj.eventStamps === 'object') {
    for (const [evId, st] of Object.entries(obj.eventStamps)) {
      if (!evId || !st || typeof st !== 'object') continue;
      const s = st as Partial<EventStampRecord>;
      if (typeof s.firstSeenWeekendId !== 'string' || !WEEKEND_ID_REGEX.test(s.firstSeenWeekendId)) {
        continue;
      }
      eventStamps[evId] = {
        firstSeenWeekendId: s.firstSeenWeekendId,
        isFirstRun: Boolean(s.isFirstRun),
        editionsPlayed:
          typeof s.editionsPlayed === 'number' && Number.isFinite(s.editionsPlayed) && s.editionsPlayed >= 1
            ? Math.floor(s.editionsPlayed)
            : 1,
        completed: Boolean(s.completed),
        ...(typeof s.lastPlayedWeekendId === 'string' && WEEKEND_ID_REGEX.test(s.lastPlayedWeekendId)
          ? { lastPlayedWeekendId: s.lastPlayedWeekendId }
          : {}),
      };
    }
  }

  const gossipArchive = Array.isArray(obj.gossipArchive)
    ? Array.from(new Set(obj.gossipArchive.filter((s): s is string => typeof s === 'string' && s.length > 0)))
    : [];

  const affinity: Record<string, number> = {};
  if (obj.affinity && typeof obj.affinity === 'object') {
    for (const [charId, val] of Object.entries(obj.affinity)) {
      if (charId && typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        affinity[charId] = Math.floor(val);
      }
    }
  }

  const limitedOrdersCompletedByEvent: Record<string, number> = {};
  if (obj.limitedOrdersCompletedByEvent && typeof obj.limitedOrdersCompletedByEvent === 'object') {
    for (const [evId, cnt] of Object.entries(obj.limitedOrdersCompletedByEvent)) {
      if (evId && typeof cnt === 'number' && Number.isFinite(cnt) && cnt >= 0) {
        limitedOrdersCompletedByEvent[evId] = Math.floor(cnt);
      }
    }
  }

  const limitedOrderMilestonesClaimed = Array.isArray(obj.limitedOrderMilestonesClaimed)
    ? Array.from(
        new Set(
          obj.limitedOrderMilestonesClaimed.filter((s): s is string => typeof s === 'string' && s.length > 0)
        )
      )
    : [];

  const practiceDailyByDate: Record<string, PracticeDailyLedger> = {};
  if (obj.practiceDailyByDate && typeof obj.practiceDailyByDate === 'object') {
    const rawEntries = Object.entries(obj.practiceDailyByDate)
      .filter(([k]) => isValidYmdDate(k))
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, Math.max(2, keepWeekends * 2));
    for (const [dateKey, rec] of rawEntries) {
      if (!rec || typeof rec !== 'object') continue;
      const pd = rec as Partial<PracticeDailyLedger>;
      practiceDailyByDate[dateKey] = {
        dateTaipei: dateKey,
        goldEarned:
          typeof pd.goldEarned === 'number' && Number.isFinite(pd.goldEarned) && pd.goldEarned >= 0
            ? Math.floor(pd.goldEarned)
            : 0,
        scoreEarned:
          typeof pd.scoreEarned === 'number' && Number.isFinite(pd.scoreEarned) && pd.scoreEarned >= 0
            ? Math.floor(pd.scoreEarned)
            : 0,
        runsRewarded:
          typeof pd.runsRewarded === 'number' && Number.isFinite(pd.runsRewarded) && pd.runsRewarded >= 0
            ? Math.floor(pd.runsRewarded)
            : 0,
      };
    }
  }

  let practiceDaily: PracticeDailyLedger | null = null;
  if (obj.practiceDaily && typeof obj.practiceDaily === 'object') {
    const pd = obj.practiceDaily as Partial<PracticeDailyLedger>;
    if (isValidYmdDate(pd.dateTaipei)) {
      practiceDaily = {
        dateTaipei: pd.dateTaipei,
        goldEarned:
          typeof pd.goldEarned === 'number' && Number.isFinite(pd.goldEarned) && pd.goldEarned >= 0
            ? Math.floor(pd.goldEarned)
            : 0,
        scoreEarned:
          typeof pd.scoreEarned === 'number' && Number.isFinite(pd.scoreEarned) && pd.scoreEarned >= 0
            ? Math.floor(pd.scoreEarned)
            : 0,
        runsRewarded:
          typeof pd.runsRewarded === 'number' && Number.isFinite(pd.runsRewarded) && pd.runsRewarded >= 0
            ? Math.floor(pd.runsRewarded)
            : 0,
      };
      if (!practiceDailyByDate[practiceDaily.dateTaipei]) {
        practiceDailyByDate[practiceDaily.dateTaipei] = practiceDaily;
      }
    }
  }

  const weekendMainlineAdvance: Record<string, WeekendMainlineAdvanceRecord> = {};
  if (obj.weekendMainlineAdvance && typeof obj.weekendMainlineAdvance === 'object') {
    for (const [dateKey, rec] of Object.entries(obj.weekendMainlineAdvance)) {
      if (!isValidYmdDate(dateKey) || !rec || typeof rec !== 'object') continue;
      const r = rec as Partial<WeekendMainlineAdvanceRecord>;
      if (
        typeof r.day === 'number' &&
        Number.isFinite(r.day) &&
        r.day >= 1 &&
        typeof r.runId === 'string' &&
        r.runId.length > 0 &&
        typeof r.completedAt === 'number' &&
        Number.isFinite(r.completedAt)
      ) {
        weekendMainlineAdvance[dateKey] = {
          day: Math.floor(r.day),
          runId: r.runId,
          completedAt: Math.floor(r.completedAt),
        };
      }
    }
  }

  const ownedRewardIds = Array.isArray(obj.ownedRewardIds)
    ? Array.from(new Set(obj.ownedRewardIds.filter((s): s is string => typeof s === 'string' && s.length > 0)))
    : [];

  return {
    schema: WEEKEND_PROGRESS_SCHEMA,
    participated: pruneParticipated(participated, keepWeekends),
    eventStamps,
    gossipArchive,
    affinity,
    limitedOrdersCompletedByEvent,
    limitedOrderMilestonesClaimed,
    practiceDaily,
    practiceDailyByDate,
    weekendMainlineAdvance,
    ownedRewardIds,
  };
}

/**
 * Deterministic fixed-rotation schedule resolution (§4.1, §5.9).
 * - Guarantees rerun gap <= `eventRotation.length` (<= `maxRerunGapWeeks` = 6).
 * - If rotation points to a missing eventId, logs a warning and degrades cleanly to Free Market.
 */
export function resolveWeekendSchedule(
  weekendId: WeekendId,
  options?: {
    rotation?: readonly string[];
    eventsById?: Record<string, WeekendEventDef>;
  }
): ResolvedWeekendSchedule {
  const rotation = options?.rotation ?? WEEKEND_TUNING.eventRotation;
  const eventsById = options?.eventsById ?? WEEKEND_EVENTS_BY_ID;

  if (!rotation.length) {
    console.warn(`[weekend] Empty eventRotation for ${weekendId}; degrading to free market.`);
    return {
      weekendId,
      event: null,
      requestedEventId: null,
      isFreeMarketFallback: true,
      isFirstRun: false,
      editionNumber: 1,
    };
  }

  const weekOffset = getWeekendWeekOffset(weekendId);
  const idx = ((weekOffset % rotation.length) + rotation.length) % rotation.length;
  const requestedEventId = rotation[idx] ?? null;
  const event = requestedEventId ? eventsById[requestedEventId] ?? null : null;

  if (!event) {
    console.warn(
      `[weekend] Scheduled event "${String(requestedEventId)}" not found for ${weekendId}; degrading to free market.`
    );
    return {
      weekendId,
      event: null,
      requestedEventId,
      isFreeMarketFallback: true,
      isFirstRun: false,
      editionNumber: 1,
    };
  }

  // B7: Never schedule an event before its official firstRunWeekendId (degrade to Free Market)
  if (weekendId < event.firstRunWeekendId) {
    return {
      weekendId,
      event: null,
      requestedEventId,
      isFreeMarketFallback: true,
      isFirstRun: false,
      editionNumber: 1,
    };
  }

  const isFirstRun = weekendId === event.firstRunWeekendId;
  const weeksSinceFirst = Math.max(
    0,
    getWeekendWeekOffset(weekendId) - getWeekendWeekOffset(event.firstRunWeekendId)
  );
  const editionNumber = Math.floor(weeksSinceFirst / rotation.length) + 1;

  return {
    weekendId,
    event,
    requestedEventId,
    isFreeMarketFallback: false,
    isFirstRun,
    editionNumber,
  };
}

/**
 * Return the next `count` upcoming weekend schedules (default 2, §5.7) for transparent no-FOMO preview.
 */
export function getUpcomingWeekendSchedule(
  now?: Date | number,
  count = 2,
  options?: {
    rotation?: readonly string[];
    eventsById?: Record<string, WeekendEventDef>;
  }
): UpcomingWeekendItem[] {
  const cal = getCalendarState(now);
  // If currently on a weekend, upcoming previews start from NEXT week's Saturday;
  // if on a weekday, index 0 is this coming Saturday.
  const firstPreviewWeekendId = cal.isWeekend
    ? addWeeksToWeekendId(cal.weekendId, 1)
    : cal.nextWeekendId;
  const baseDays = cal.isWeekend ? 7 - (cal.weekday === 0 ? 1 : 0) : cal.daysUntilWeekend;

  const items: UpcomingWeekendItem[] = [];
  for (let i = 0; i < count; i++) {
    const wkId = addWeeksToWeekendId(firstPreviewWeekendId, i);
    const resolved = resolveWeekendSchedule(wkId, options);
    items.push({
      weekendId: wkId,
      daysUntil: baseDays + i * 7,
      event: resolved.event,
      isFreeMarketFallback: resolved.isFreeMarketFallback,
      isFirstRun: resolved.isFirstRun,
    });
  }
  return items;
}

/**
 * Find the next scheduled weekendId when `eventId` will run (including current weekend if active).
 */
export function getNextRerunWeekendId(
  eventId: string,
  now?: Date | number,
  rotation: readonly string[] = WEEKEND_TUNING.eventRotation
): WeekendId | null {
  if (!rotation.includes(eventId)) return null;
  const cal = getCalendarState(now);
  const startWk = cal.isWeekend ? cal.weekendId : cal.nextWeekendId;
  for (let i = 0; i <= rotation.length; i++) {
    const candidate = addWeeksToWeekendId(startWk, i);
    const resolved = resolveWeekendSchedule(candidate, { rotation });
    if (resolved.event?.eventId === eventId) {
      return candidate;
    }
  }
  return null;
}

export function getLimitedOrderTemplatesForEvent(eventId: string): WeekendLimitedOrderTemplate[] {
  const ev = WEEKEND_EVENTS_BY_ID[eventId];
  if (!ev) return [];
  return ev.limitedOrders
    .map((id) => WEEKEND_LIMITED_ORDER_TEMPLATES_BY_ID[id])
    .filter((t): t is WeekendLimitedOrderTemplate => Boolean(t));
}

/**
 * Deterministic cup board seed for (weekendId, band, seedSalt) (§5.3).
 */
export function computeCupSeed(
  weekendId: WeekendId,
  band: DifficultyBand,
  seedSalt: string
): string {
  return `wkcup:${weekendId}:${band}:${seedSalt}`;
}

/**
 * Deterministic fixed license for (weekendId, band) from the open license pool (§5.3).
 * Usable in Cup even if the player has not unlocked it in main story.
 */
export function resolveCupLicenseId(
  weekendId: WeekendId,
  band: DifficultyBand,
  eventDef: WeekendEventDef,
  pool: readonly LicenseId[] = WEEKEND_TUNING.cupLicensePool
): LicenseId {
  const safePool = pool.length > 0 ? pool : (['license_shaker'] as const);
  const prng = createPrng(`wkcup-lic:${weekendId}:${band}:${eventDef.cup.seedSalt}`);
  return pickOne(prng, safePool).item;
}

/**
 * Cup points formula (§5.3):
 * - score: floor(baseScale * min(score / target, ratioCap)) + remainingSteps * stepBonusEach
 * - orders: ordersDelivered * orderPointEach + remainingSteps * stepBonusEach
 * - clearObstacles: obstaclesCleared * obstaclePointEach + remainingSteps * stepBonusEach
 * - tier: tierPointMap[maxTierReached] + remainingSteps * stepBonusEach
 */
export function computeCupPoints(params: {
  milestoneKind: CupMilestoneKind;
  milestoneValue: number;
  milestoneTarget: number;
  stepsUsed: number;
  stepLimit: number;
  tuning?: WeekendTuningConfig;
}): number {
  const tuning = params.tuning ?? WEEKEND_TUNING;
  const val = Number.isFinite(params.milestoneValue) ? Math.max(0, params.milestoneValue) : 0;
  const target =
    Number.isFinite(params.milestoneTarget) && params.milestoneTarget > 0
      ? params.milestoneTarget
      : 1;
  const stepsUsed = Number.isFinite(params.stepsUsed) ? Math.max(0, Math.floor(params.stepsUsed)) : 0;
  const stepLimit = Number.isFinite(params.stepLimit) ? Math.max(1, Math.floor(params.stepLimit)) : 24;
  const remainingSteps = Math.max(0, stepLimit - stepsUsed);
  const stepBonus = remainingSteps * tuning.cupPoints.stepBonusEach;

  let basePoints = 0;
  switch (params.milestoneKind) {
    case 'score': {
      const ratio = Math.min(val / target, tuning.cupPoints.ratioCap);
      basePoints = Math.floor(tuning.cupPoints.baseScale * ratio);
      break;
    }
    case 'orders': {
      basePoints = Math.floor(val) * tuning.cupPoints.orderPointEach;
      break;
    }
    case 'clearObstacles': {
      basePoints = Math.floor(val) * tuning.cupPoints.obstaclePointEach;
      break;
    }
    case 'tier': {
      const clampedTier = Math.max(0, Math.min(6, Math.floor(val)));
      basePoints = tuning.cupPoints.tierPointMap[clampedTier] ?? 0;
      break;
    }
  }

  return Math.max(0, basePoints + stepBonus);
}

/**
 * Deterministic cup tie-breaker (§5.3):
 * 1. points DESC
 * 2. stepsUsed ASC (fewer steps wins)
 * 3. elapsedSec ASC (faster time wins)
 */
export function compareCupPerformance(
  a: Pick<CupRecord, 'points' | 'stepsUsed' | 'elapsedSec'>,
  b: Pick<CupRecord, 'points' | 'stepsUsed' | 'elapsedSec'>
): number {
  if (b.points !== a.points) return b.points - a.points;
  if (a.stepsUsed !== b.stepsUsed) return a.stepsUsed - b.stepsUsed;
  return a.elapsedSec - b.elapsedSec;
}

export function isBetterCupBest(
  candidate: CupBestRecord,
  existing: CupBestRecord | null
): boolean {
  if (!existing) return true;
  return compareCupPerformance(candidate, existing) < 0;
}

function ensureParticipationEntry(
  progress: WeekendProgress,
  weekendId: WeekendId,
  eventId: string
): WeekendParticipationRecord {
  return (
    progress.participated[weekendId] ?? {
      eventId,
      cupBest: null,
      cupAttempts: 0,
      ordersClaimed: [],
      gossipSeen: [],
      rewardsClaimed: [],
    }
  );
}

/**
 * Record participation in a weekend event and stamp `eventStamps[eventId]` (§4.2, §5.7).
 * - First participation on `firstRunWeekendId` sets `isFirstRun = true` (首發紀念).
 * - First participation on a later weekend sets `isFirstRun = false` (復刻參與).
 * - Re-participating within the same weekendId is idempotent (does not double-count `editionsPlayed`).
 */
export function recordEventParticipation(
  progress: WeekendProgress,
  weekendId: WeekendId,
  eventDef: WeekendEventDef,
  options?: { markCompleted?: boolean }
): WeekendProgress {
  const existingPart = progress.participated[weekendId];
  const nextPart: WeekendParticipationRecord = existingPart
    ? { ...existingPart, eventId: existingPart.eventId || eventDef.eventId }
    : {
        eventId: eventDef.eventId,
        cupBest: null,
        cupAttempts: 0,
        ordersClaimed: [],
        gossipSeen: [],
        rewardsClaimed: [],
      };

  const prevStamp = progress.eventStamps[eventDef.eventId];
  let nextStamp: EventStampRecord;
  if (!prevStamp) {
    nextStamp = {
      firstSeenWeekendId: weekendId,
      isFirstRun: weekendId === eventDef.firstRunWeekendId,
      editionsPlayed: 1,
      completed: Boolean(options?.markCompleted),
      lastPlayedWeekendId: weekendId,
    };
  } else {
    const isNewEdition = prevStamp.lastPlayedWeekendId !== weekendId && !existingPart;
    nextStamp = {
      ...prevStamp,
      editionsPlayed: prevStamp.editionsPlayed + (isNewEdition ? 1 : 0),
      completed: prevStamp.completed || Boolean(options?.markCompleted),
      lastPlayedWeekendId: weekendId,
    };
  }

  return {
    ...progress,
    participated: pruneParticipated({
      ...progress.participated,
      [weekendId]: nextPart,
    }),
    eventStamps: {
      ...progress.eventStamps,
      [eventDef.eventId]: nextStamp,
    },
  };
}

/**
 * Record the start of a Cup attempt (attempt counted immediately on start to prevent reroll scumming, §5.3).
 */
export function recordCupAttemptStart(
  progress: WeekendProgress,
  weekendId: WeekendId,
  eventDef: WeekendEventDef,
  isPracticeAttempt: boolean
): WeekendProgress {
  const stamped = recordEventParticipation(progress, weekendId, eventDef);
  if (isPracticeAttempt) return stamped;
  const part = ensureParticipationEntry(stamped, weekendId, eventDef.eventId);
  return {
    ...stamped,
    participated: pruneParticipated({
      ...stamped.participated,
      [weekendId]: {
        ...part,
        cupAttempts: part.cupAttempts + 1,
      },
    }),
  };
}

/**
 * Record Cup completion & update `cupBest` if improved (§5.3).
 */
export function recordCupAttemptResult(
  progress: WeekendProgress,
  weekendId: WeekendId,
  eventDef: WeekendEventDef,
  result: CupBestRecord,
  isPracticeAttempt: boolean
): { progress: WeekendProgress; improvedBest: boolean } {
  const stamped = recordEventParticipation(progress, weekendId, eventDef, {
    markCompleted: result.points > 0,
  });
  if (isPracticeAttempt) {
    return { progress: stamped, improvedBest: false };
  }
  const part = ensureParticipationEntry(stamped, weekendId, eventDef.eventId);
  const improved = isBetterCupBest(result, part.cupBest);
  if (!improved) {
    return { progress: stamped, improvedBest: false };
  }
  return {
    improvedBest: true,
    progress: {
      ...stamped,
      participated: pruneParticipated({
        ...stamped.participated,
        [weekendId]: {
          ...part,
          cupBest: result,
        },
      }),
    },
  };
}

export interface LimitedOrderCompletionResult {
  progress: WeekendProgress;
  totalForEvent: number;
  newlyClaimedMilestones: Array<{ count: number; rewardId: string }>;
  affinityGained: number;
}

/**
 * Record completion of a weekend limited order (§5.4):
 * - Cross-edition cumulative count per eventId (zero FOMO).
 * - Milestone rewards [3, 6, 10] are strictly idempotent across reruns.
 * - Grants `+affinityPerOrder` to the featured character.
 */
export function recordLimitedOrderCompletion(
  progress: WeekendProgress,
  weekendId: WeekendId,
  eventDef: WeekendEventDef,
  characterId: string,
  tuning: WeekendTuningConfig = WEEKEND_TUNING
): LimitedOrderCompletionResult {
  let next = recordEventParticipation(progress, weekendId, eventDef);
  const prevTotal = next.limitedOrdersCompletedByEvent[eventDef.eventId] ?? 0;
  const nextTotal = prevTotal + 1;

  const claimedSet = new Set(next.limitedOrderMilestonesClaimed);
  const ownedSet = new Set(next.ownedRewardIds);
  const part = ensureParticipationEntry(next, weekendId, eventDef.eventId);
  const partOrdersClaimed = new Set(part.ordersClaimed);
  const newlyClaimedMilestones: Array<{ count: number; rewardId: string }> = [];

  for (let i = 0; i < tuning.limitedOrderMilestones.length; i++) {
    const threshold = tuning.limitedOrderMilestones[i];
    const rewardId = tuning.limitedOrderMilestoneRewardIds[i];
    const key = `${eventDef.eventId}:${threshold}`;
    if (nextTotal >= threshold && !claimedSet.has(key)) {
      claimedSet.add(key);
      partOrdersClaimed.add(key);
      if (rewardId) {
        ownedSet.add(rewardId);
        newlyClaimedMilestones.push({ count: threshold, rewardId });
      }
    }
  }

  const prevAffinity = next.affinity[characterId] ?? 0;
  const affinityGained = tuning.affinityPerOrder;

  // Mark event completed once first milestone (3 orders) is reached
  const currentStamp = next.eventStamps[eventDef.eventId];
  const updatedStamps =
    currentStamp && nextTotal >= tuning.limitedOrderMilestones[0]
      ? {
          ...next.eventStamps,
          [eventDef.eventId]: { ...currentStamp, completed: true },
        }
      : next.eventStamps;

  next = {
    ...next,
    participated: pruneParticipated({
      ...next.participated,
      [weekendId]: {
        ...part,
        ordersClaimed: Array.from(partOrdersClaimed),
      },
    }),
    eventStamps: updatedStamps,
    limitedOrdersCompletedByEvent: {
      ...next.limitedOrdersCompletedByEvent,
      [eventDef.eventId]: nextTotal,
    },
    limitedOrderMilestonesClaimed: Array.from(claimedSet),
    ownedRewardIds: Array.from(ownedSet),
    affinity: {
      ...next.affinity,
      [characterId]: prevAffinity + affinityGained,
    },
  };

  return {
    progress: next,
    totalForEvent: nextTotal,
    newlyClaimedMilestones,
    affinityGained,
  };
}

export interface GossipSeenResult {
  progress: WeekendProgress;
  firstTimeSeen: boolean;
  affinityGained: number;
}

/**
 * Record viewing a weekend gossip/date episode (§5.6).
 * - Adds to `gossipArchive` for permanent Codex replay.
 * - Grants `+affinityPerEpisode` only on first view (idempotent across reruns).
 */
export function recordGossipEpisodeSeen(
  progress: WeekendProgress,
  weekendId: WeekendId,
  eventDef: WeekendEventDef,
  episodeId: string,
  characterId: string,
  tuning: WeekendTuningConfig = WEEKEND_TUNING
): GossipSeenResult {
  const stamped = recordEventParticipation(progress, weekendId, eventDef);
  const alreadyArchived = stamped.gossipArchive.includes(episodeId);
  const part = ensureParticipationEntry(stamped, weekendId, eventDef.eventId);
  const gossipSeen = part.gossipSeen.includes(episodeId)
    ? part.gossipSeen
    : [...part.gossipSeen, episodeId];

  const affinityGained = alreadyArchived ? 0 : tuning.affinityPerEpisode;
  const nextAffinity = affinityGained > 0
    ? {
        ...stamped.affinity,
        [characterId]: (stamped.affinity[characterId] ?? 0) + affinityGained,
      }
    : stamped.affinity;

  return {
    firstTimeSeen: !alreadyArchived,
    affinityGained,
    progress: {
      ...stamped,
      participated: pruneParticipated({
        ...stamped.participated,
        [weekendId]: {
          ...part,
          gossipSeen,
        },
      }),
      gossipArchive: alreadyArchived
        ? stamped.gossipArchive
        : [...stamped.gossipArchive, episodeId],
      affinity: nextAffinity,
    },
  };
}

/**
 * Compute capped daily rewards for weekend practice runs (§5.1).
 */
export function computeCappedPracticeReward(
  progress: WeekendProgress,
  dateTaipei: string,
  rawGold: number,
  rawScore: number,
  tuning: WeekendTuningConfig = WEEKEND_TUNING
): {
  goldAwarded: number;
  scoreAwarded: number;
  capReached: boolean;
  nextProgress: WeekendProgress;
} {
  const existingByDate = progress.practiceDailyByDate ?? {};
  const fromMap = existingByDate[dateTaipei];
  const fromLegacy =
    progress.practiceDaily && progress.practiceDaily.dateTaipei === dateTaipei
      ? progress.practiceDaily
      : null;
  const curLedger: PracticeDailyLedger =
    fromMap && fromLegacy
      ? {
          dateTaipei,
          goldEarned: Math.max(fromMap.goldEarned, fromLegacy.goldEarned),
          scoreEarned: Math.max(fromMap.scoreEarned, fromLegacy.scoreEarned),
          runsRewarded: Math.max(fromMap.runsRewarded, fromLegacy.runsRewarded),
        }
      : (fromMap ??
        fromLegacy ?? { dateTaipei, goldEarned: 0, scoreEarned: 0, runsRewarded: 0 });

  const buildNextProgress = (ledger: PracticeDailyLedger): WeekendProgress => {
    const mergedMap: Record<string, PracticeDailyLedger> = {
      ...existingByDate,
      [dateTaipei]: ledger,
    };
    const keys = Object.keys(mergedMap).sort((a, b) => b.localeCompare(a));
    const maxEntries = Math.max(2, tuning.keepWeekends * 2);
    const prunedMap: Record<string, PracticeDailyLedger> = {};
    for (const k of keys.slice(0, maxEntries)) {
      prunedMap[k] = mergedMap[k];
    }
    return {
      ...progress,
      practiceDaily: ledger,
      practiceDailyByDate: prunedMap,
    };
  };

  const cap = tuning.practiceDailyRewardCap;
  if (curLedger.runsRewarded >= cap.runs) {
    return {
      goldAwarded: 0,
      scoreAwarded: 0,
      capReached: true,
      nextProgress: buildNextProgress(curLedger),
    };
  }

  const remainingGold = Math.max(0, cap.gold - curLedger.goldEarned);
  const remainingScore = Math.max(0, cap.score - curLedger.scoreEarned);
  const goldAwarded = Math.min(Math.max(0, Math.floor(rawGold)), remainingGold);
  const scoreAwarded = Math.min(Math.max(0, Math.floor(rawScore)), remainingScore);

  // B6: If nothing is awarded (e.g. lost run with 0 gold and 0 score), do not burn a rewarded run slot
  if (goldAwarded === 0 && scoreAwarded === 0) {
    const requestedCapExhausted =
      (rawGold > 0 && remainingGold === 0) || (rawScore > 0 && remainingScore === 0);
    return {
      goldAwarded: 0,
      scoreAwarded: 0,
      capReached: requestedCapExhausted || (remainingGold === 0 && remainingScore === 0),
      nextProgress: buildNextProgress(curLedger),
    };
  }

  const nextLedger: PracticeDailyLedger = {
    dateTaipei,
    goldEarned: curLedger.goldEarned + goldAwarded,
    scoreEarned: curLedger.scoreEarned + scoreAwarded,
    runsRewarded: curLedger.runsRewarded + 1,
  };

  return {
    goldAwarded,
    scoreAwarded,
    capReached: nextLedger.runsRewarded >= cap.runs || (remainingGold === 0 && remainingScore === 0),
    nextProgress: buildNextProgress(nextLedger),
  };
}

export function getAffinityTierLabel(points: number): { level: number; title: string } {
  const [t1, t2, t3] = WEEKEND_TUNING.affinityTitleThresholds;
  if (points >= t3) return { level: 3, title: '巷口死黨' };
  if (points >= t2) return { level: 2, title: '常客摯友' };
  if (points >= t1) return { level: 1, title: '點頭熟客' };
  return { level: 0, title: '街坊新識' };
}

export interface WeekendMainlineAdvanceStatus {
  canAdvance: boolean;
  /** Gameplay difficulty stage day (1..7, capped at 7 while advancing B8..B22). */
  nextDay: number;
  /** Narrative business day (1..22) to advance on win. */
  nextBusinessDay: number;
  alreadyUsedToday: boolean;
  allMainlineCleared: boolean;
  record: WeekendMainlineAdvanceRecord | null;
}

/**
 * Evaluate whether the player can advance 1 mainline business day on the given Asia/Taipei weekend date
 * (Issue #18 comment 7724257881 & 2026-12-15 Issue #19 alignment: 1 mainline advance per weekend date).
 * When `options.lastBusinessDayCompleted` is provided, availability is gated by B progress (`< maxBusinessDays`, default 22)
 * while `nextDay` stays clamped to `1..maxMainlineDay` (1..7) as the gameplay difficulty source.
 */
export function getWeekendMainlineAdvanceStatus(
  progress: WeekendProgress,
  dateTaipei: string,
  highestClearDay: number,
  maxMainlineDay = 7,
  options?: {
    lastBusinessDayCompleted?: number;
    maxBusinessDays?: number;
    nextBusinessDay?: number;
  }
): WeekendMainlineAdvanceStatus {
  const record = progress.weekendMainlineAdvance[dateTaipei] ?? null;
  const alreadyUsedToday = Boolean(record);
  const safeHighest = Math.max(0, Math.floor(highestClearDay));
  const hasNarrativeGate = typeof options?.lastBusinessDayCompleted === 'number';
  const maxB = options?.maxBusinessDays ?? 22;
  const completedB = hasNarrativeGate
    ? Math.max(0, Math.floor(options!.lastBusinessDayCompleted!))
    : safeHighest;
  const allMainlineCleared = hasNarrativeGate
    ? completedB >= maxB
    : safeHighest >= maxMainlineDay;
  const nextDay = Math.min(maxMainlineDay, safeHighest + 1);
  const nextBusinessDay = hasNarrativeGate
    ? Math.min(maxB, options?.nextBusinessDay ?? completedB + 1)
    : nextDay;
  return {
    canAdvance: !alreadyUsedToday && !allMainlineCleared,
    nextDay,
    nextBusinessDay,
    alreadyUsedToday,
    allMainlineCleared,
    record,
  };
}

/**
 * Idempotently record a weekend mainline Day advance for `dateTaipei` (YYYY-MM-DD).
 * Once recorded for a date, re-entering or turning clock back to that date can never advance a second time.
 */
export function recordWeekendMainlineAdvance(
  progress: WeekendProgress,
  dateTaipei: string,
  entry: WeekendMainlineAdvanceRecord
): { progress: WeekendProgress; recorded: boolean } {
  if (!WEEKEND_ID_REGEX.test(dateTaipei)) {
    return { progress, recorded: false };
  }
  if (progress.weekendMainlineAdvance[dateTaipei]) {
    return { progress, recorded: false };
  }
  return {
    recorded: true,
    progress: {
      ...progress,
      weekendMainlineAdvance: {
        ...progress.weekendMainlineAdvance,
        [dateTaipei]: {
          day: Math.max(1, Math.floor(entry.day)),
          runId: entry.runId,
          completedAt: Math.floor(entry.completedAt),
        },
      },
    },
  };
}
