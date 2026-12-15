import {
  LEADERBOARD_NPC_ROSTER,
  LEADERBOARD_TUNING,
  LEADERBOARD_WORLDVIEW_COPY,
  SEASON_TUNING,
  WEEKEND_CUP_REWARD_TABLES,
  WEEKEND_EVENTS_BY_ID,
  WEEKEND_TUNING,
  type LeaderboardTuningConfig,
} from '../data';
import type {
  BoardRow,
  BoardSnapshot,
  CupRecord,
  CupRewardClaim,
  DifficultyBand,
  LeaderboardBoardKind,
  LeaderboardRewardTierId,
  LeaderboardSaveState,
  LeaderboardService,
  RunRecord,
  SeasonEntry,
  SeasonId,
  SeasonRewardClaim,
  SubmitCupResult,
  SubmitRunResult,
  WeekendId,
} from '../types/leaderboard';
import { createPrng, nextFloat } from './prng';
import { currentSeasonId, getNow, isDifficultyBand, isTierAllowed } from './season';
import { isWeekendFinished } from './calendar';
import { compareCupPerformance, computeCupPoints, resolveWeekendSchedule } from './weekend';

export const LEADERBOARD_SCHEMA_VERSION = 1;

const SEASON_ID_REGEX = /^\d{4}-\d{2}$/;

function toDate(now?: Date | number | string): Date {
  if (now instanceof Date) return new Date(now.getTime());
  if (typeof now === 'number' && Number.isFinite(now)) return new Date(now);
  if (typeof now === 'string') {
    const parsed = Date.parse(now);
    if (!Number.isNaN(parsed)) return new Date(parsed);
  }
  return getNow();
}

function getTaipeiDayParts(date: Date): { year: number; month: number; day: number; daysInMonth: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: SEASON_TUNING.seasonTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
  }
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { year, month, day, daysInMonth };
}

/**
 * Resolve seasonId ('YYYY-MM') in Asia/Taipei strictly from a timestamp,
 * independent of the host device's local timezone (§5.1).
 */
export function resolveSeasonIdForTimestamp(timestamp: Date | number | string): SeasonId {
  return currentSeasonId(toDate(timestamp));
}

/**
 * Pure normalized run points calculation (§5.2).
 * Handles invalid/zero targetScore gracefully without crashing.
 */
export function computeRunPoints(
  record: Pick<
    RunRecord,
    'rawScore' | 'targetScore' | 'cleared' | 'ordersDelivered' | 'band'
  >,
  tuning: LeaderboardTuningConfig = LEADERBOARD_TUNING
): number {
  if (!Number.isFinite(record.targetScore) || record.targetScore <= 0) {
    console.warn('[leaderboard] Invalid targetScore in RunRecord, returning 0 points:', record.targetScore);
    return 0;
  }
  const rawScore = Number.isFinite(record.rawScore) ? Math.max(0, record.rawScore) : 0;
  const ratio = rawScore / record.targetScore;
  const basePoints = Math.floor(tuning.baseScale * Math.min(ratio, tuning.ratioCap));
  const clearBonus = record.cleared ? tuning.clearBonus : 0;
  const orders = Number.isFinite(record.ordersDelivered)
    ? Math.max(0, Math.floor(record.ordersDelivered))
    : 0;
  const orderBonus = Math.min(orders, tuning.orderCap) * tuning.orderPointEach;
  const bandMult = tuning.bandMultiplier[record.band] ?? 1.0;
  return Math.max(0, Math.floor((basePoints + clearBonus + orderBonus) * bandMult));
}

/**
 * Validate whether a RunRecord matches its locked band & has a valid targetScore (§5.7).
 */
export function isRunEligibleForBoard(record: RunRecord): boolean {
  if (record.suspicious) return false;
  if (record.cupId) return false;
  if (!isDifficultyBand(record.band)) return false;
  if (!isTierAllowed(record.band, record.tierLevel)) return false;
  if (!Number.isFinite(record.targetScore) || record.targetScore <= 0) return false;
  return true;
}

/**
 * Sanitize & flag suspicious records (band/tier mismatch or zero targetScore) on ingest (§5.7).
 */
export function sanitizeRunRecord(record: RunRecord): RunRecord {
  const validBandTier = isDifficultyBand(record.band) && isTierAllowed(record.band, record.tierLevel);
  const validTarget = Number.isFinite(record.targetScore) && record.targetScore > 0;
  const suspicious = Boolean(record.suspicious || !validBandTier || !validTarget);
  return {
    ...record,
    rawScore: Number.isFinite(record.rawScore) ? Math.max(0, Math.floor(record.rawScore)) : 0,
    targetScore: validTarget ? Math.floor(record.targetScore) : 0,
    ordersDelivered: Number.isFinite(record.ordersDelivered)
      ? Math.max(0, Math.floor(record.ordersDelivered))
      : 0,
    stepsUsed: Number.isFinite(record.stepsUsed) ? Math.max(0, Math.floor(record.stepsUsed)) : 0,
    ...(suspicious ? { suspicious: true } : {}),
  };
}

/**
 * Aggregate a player's runs for a single (seasonId, band) using best-N runs (§5.2).
 * Deterministic tie-breaking: runPoints desc -> finishedAt asc -> runId asc.
 */
export function aggregateSeasonEntry(
  runs: readonly RunRecord[],
  seasonId: SeasonId,
  band: DifficultyBand,
  tuning: LeaderboardTuningConfig = LEADERBOARD_TUNING
): SeasonEntry {
  const eligible = runs.filter(
    (r) => r.seasonId === seasonId && r.band === band && isRunEligibleForBoard(r)
  );

  if (eligible.length === 0) {
    return {
      seasonId,
      band,
      totalPoints: 0,
      bestRunPoints: 0,
      countedRunIds: [],
      runsPlayed: 0,
      clearCount: 0,
      lastImprovedAt: null,
    };
  }

  const scored = eligible.map((run) => ({
    run,
    points: computeRunPoints(run, tuning),
  }));

  // Compute lastImprovedAt chronologically: the last run that strictly raised the top-N sum
  const chrono = [...scored].sort((a, b) => {
    const tCmp = a.run.finishedAt.localeCompare(b.run.finishedAt);
    if (tCmp !== 0) return tCmp;
    return a.run.runId.localeCompare(b.run.runId);
  });

  const runningTop: number[] = [];
  let runningTotal = 0;
  let lastImprovedAt: string | null = null;
  for (const item of chrono) {
    if (item.points <= 0) continue;
    runningTop.push(item.points);
    runningTop.sort((a, b) => b - a);
    if (runningTop.length > tuning.bestRunsCount) {
      runningTop.length = tuning.bestRunsCount;
    }
    const nextTotal = runningTop.reduce((sum, p) => sum + p, 0);
    if (nextTotal > runningTotal) {
      runningTotal = nextTotal;
      lastImprovedAt = item.run.finishedAt;
    }
  }

  // Deterministic top-N selection: points desc -> finishedAt asc -> runId asc
  const rankedRuns = [...scored].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const tCmp = a.run.finishedAt.localeCompare(b.run.finishedAt);
    if (tCmp !== 0) return tCmp;
    return a.run.runId.localeCompare(b.run.runId);
  });

  const counted = rankedRuns.filter((x) => x.points > 0).slice(0, tuning.bestRunsCount);
  const totalPoints = counted.reduce((sum, x) => sum + x.points, 0);
  const bestRunPoints = rankedRuns.length > 0 ? rankedRuns[0].points : 0;
  const clearCount = eligible.filter((r) => r.cleared).length;

  return {
    seasonId,
    band,
    totalPoints,
    bestRunPoints,
    countedRunIds: counted.map((x) => x.run.runId),
    runsPlayed: eligible.length,
    clearCount,
    lastImprovedAt,
  };
}

export interface RankCandidate {
  playerId: string;
  displayName: string;
  isNpc: boolean;
  titleId: string | null;
  frameId: string | null;
  totalPoints: number;
  bestRunPoints: number;
  runsPlayed: number;
  lastImprovedAt: string | null;
  npcSubtitle?: string;
}

/**
 * Generate deterministic neighborhood NPC candidates for (seasonId, band) (§4.3).
 * - Fixed monthly end-of-month targets seeded by `seasonId + band`.
 * - Monotonic non-decreasing daily reveal curve in Asia/Taipei (past seasons use 100%).
 */
export function generateNpcCandidates(
  seasonId: SeasonId,
  band: DifficultyBand,
  now?: Date | number,
  tuning: LeaderboardTuningConfig = LEADERBOARD_TUNING
): RankCandidate[] {
  const date = toDate(now);
  const curSeason = currentSeasonId(date);
  const bounds = tuning.npcScoreBoundsByBand[band];

  let dayIndex = 31;
  let daysInMonth = 31;
  let isPastSeason = false;
  let isFutureSeason = false;

  if (seasonId < curSeason) {
    isPastSeason = true;
  } else if (seasonId > curSeason) {
    isFutureSeason = true;
    dayIndex = 1;
  } else {
    const parts = getTaipeiDayParts(date);
    dayIndex = parts.day;
    daysInMonth = parts.daysInMonth;
  }

  let prng = createPrng(`lb:${seasonId}:${band}`);
  const count = Math.max(0, tuning.npcCountPerBand);
  const candidates: RankCandidate[] = [];

  for (let i = 0; i < count; i++) {
    const template = LEADERBOARD_NPC_ROSTER[i % LEADERBOARD_NPC_ROSTER.length];
    const npcId = i < LEADERBOARD_NPC_ROSTER.length ? template.id : `${template.id}_${i + 1}`;
    const displayName =
      i < LEADERBOARD_NPC_ROSTER.length ? template.displayName : `${template.displayName}${i + 1}`;

    const r1 = nextFloat(prng);
    prng = r1.nextPrng;
    const r2 = nextFloat(prng);
    prng = r2.nextPrng;
    const r3 = nextFloat(prng);
    prng = r3.nextPrng;
    const r4 = nextFloat(prng);
    prng = r4.nextPrng;

    // Stratified target score so leaderboard has a smooth ladder from bottom to top
    const slotFrac = count > 1 ? i / (count - 1) : 0.5;
    const jitteredFrac = Math.min(1, Math.max(0, slotFrac * 0.86 + r1.value * 0.14));
    // Gentle power curve keeps top-3 exciting yet beatable with ~10-12 good runs
    const curvedFrac = Math.pow(jitteredFrac, 1.08);
    const finalTotal = Math.round(bounds.minTotal + (bounds.maxTotal - bounds.minTotal) * curvedFrac);

    const bestRatio =
      bounds.bestRunMinRatio + (bounds.bestRunMaxRatio - bounds.bestRunMinRatio) * r2.value;
    const finalBestRun = Math.min(finalTotal, Math.max(300, Math.round(finalTotal * bestRatio)));

    // Build deterministic monotonic daily weights (31 slots) so reveal NEVER regresses day-to-day
    const dailyWeights: number[] = [];
    let weightSum = 0;
    const curveExp = 0.78 + r3.value * 0.52;
    for (let d = 1; d <= 31; d++) {
      const rw = nextFloat(prng);
      prng = rw.nextPrng;
      const w = 0.4 + rw.value * 0.9;
      dailyWeights.push(w);
      weightSum += w;
    }

    let revealRatio: number;
    if (isPastSeason) {
      revealRatio = tuning.npcRevealEndRatio;
    } else if (isFutureSeason) {
      revealRatio = tuning.npcRevealStartRatio;
    } else {
      const clampedDay = Math.min(daysInMonth, Math.max(1, dayIndex));
      let cumWeight = 0;
      let monthWeightTotal = 0;
      for (let d = 1; d <= daysInMonth; d++) {
        const w = dailyWeights[d - 1] ?? 1;
        monthWeightTotal += w;
        if (d <= clampedDay) {
          cumWeight += w;
        }
      }
      const normProgress =
        daysInMonth <= 1 || clampedDay >= daysInMonth
          ? 1
          : Math.min(1, Math.max(0, (cumWeight - dailyWeights[0]) / Math.max(0.001, monthWeightTotal - dailyWeights[0])));
      const shaped = Math.pow(normProgress, curveExp);
      revealRatio =
        tuning.npcRevealStartRatio +
        (tuning.npcRevealEndRatio - tuning.npcRevealStartRatio) * shaped;
    }

    const totalPoints = Math.max(100, Math.round(finalTotal * revealRatio));
    // Best run also grows monotonically with revealRatio (capped at totalPoints)
    const bestReveal = Math.min(1, 0.52 + 0.48 * revealRatio);
    const bestRunPoints = Math.min(totalPoints, Math.max(100, Math.round(finalBestRun * bestReveal)));
    const runsPlayed = Math.max(1, Math.min(20, Math.round(2 + 12 * revealRatio)));

    // Deterministic synthetic timestamp within the season for tie-breaking
    const syntheticDay = String(Math.min(28, Math.max(1, Math.floor(1 + r4.value * 27)))).padStart(2, '0');
    const syntheticHour = String(Math.floor(r1.value * 23)).padStart(2, '0');
    const syntheticMin = String(Math.floor(r2.value * 59)).padStart(2, '0');
    const lastImprovedAt = `${seasonId}-${syntheticDay}T${syntheticHour}:${syntheticMin}:00+08:00`;

    candidates.push({
      playerId: `npc:${npcId}`,
      displayName,
      isNpc: true,
      titleId: template.titleId,
      frameId: null,
      totalPoints,
      bestRunPoints,
      runsPlayed,
      lastImprovedAt,
      npcSubtitle: template.subtitle,
    });
  }

  return candidates;
}

/**
 * Pure ranking function with standard competition ties (1, 2, 2, 4) (§5.4).
 * Sort key:
 * - season: totalPoints desc -> bestRunPoints desc -> lastImprovedAt asc -> playerId asc
 * - bestrun: bestRunPoints desc -> totalPoints desc -> lastImprovedAt asc -> playerId asc
 */
export function buildRankedBoardSnapshot(params: {
  seasonId: SeasonId;
  band: DifficultyBand;
  boardKind: LeaderboardBoardKind;
  candidates: readonly RankCandidate[];
  selfPlayerId?: string;
  source?: 'local' | 'remote';
  generatedAt?: string;
  tuning?: LeaderboardTuningConfig;
}): BoardSnapshot {
  const tuning = params.tuning ?? LEADERBOARD_TUNING;
  const selfId = params.selfPlayerId ?? 'self';

  const sorted = [...params.candidates].sort((a, b) => {
    if (params.boardKind === 'bestrun') {
      if (b.bestRunPoints !== a.bestRunPoints) return b.bestRunPoints - a.bestRunPoints;
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    } else {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.bestRunPoints !== a.bestRunPoints) return b.bestRunPoints - a.bestRunPoints;
    }
    const ta = a.lastImprovedAt ?? '9999-12-31T23:59:59Z';
    const tb = b.lastImprovedAt ?? '9999-12-31T23:59:59Z';
    const tCmp = ta.localeCompare(tb);
    if (tCmp !== 0) return tCmp;
    return a.playerId.localeCompare(b.playerId);
  });

  const allRows: BoardRow[] = [];
  let prevPrimary: number | null = null;
  let currentRank = 0;

  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    const primary = params.boardKind === 'bestrun' ? c.bestRunPoints : c.totalPoints;
    if (prevPrimary === null || primary !== prevPrimary) {
      currentRank = i + 1;
      prevPrimary = primary;
    }
    allRows.push({
      rank: currentRank,
      playerId: c.playerId,
      displayName: c.displayName,
      isNpc: c.isNpc,
      titleId: c.titleId,
      frameId: c.frameId,
      totalPoints: c.totalPoints,
      bestRunPoints: c.bestRunPoints,
      runsPlayed: c.runsPlayed,
      isSelf: c.playerId === selfId,
      npcSubtitle: c.npcSubtitle,
    });
  }

  const totalPlayers = allRows.length;
  const selfRow = allRows.find((r) => r.isSelf) ?? null;

  let selfPercentile: number | null = null;
  if (selfRow && totalPlayers >= tuning.minPlayersForPercentile) {
    const rawPct = 100 * (1 - (selfRow.rank - 1) / totalPlayers);
    selfPercentile = Math.max(0, Math.min(100, Math.round(rawPct * 10) / 10));
  }

  return {
    seasonId: params.seasonId,
    band: params.band,
    boardKind: params.boardKind,
    rows: allRows.slice(0, tuning.boardTopK),
    selfRow,
    selfPercentile,
    totalPlayers,
    generatedAt: params.generatedAt ?? getNow().toISOString(),
    source: params.source ?? 'local',
  };
}

export interface DisplayRankStats {
  /** Rank share percentage (smaller is better, e.g. rank 1/31 -> 4%, rank 31/31 -> 100%). */
  topPercent: number;
  /** Percentage of opponents beaten (rank 1/31 -> 100%, rank 31/31 -> 0%). */
  beatenPercent: number;
  /** Number of opponents beaten. */
  beatenCount: number;
  /** Total number of opponents (totalPlayers - 1). */
  opponentsCount: number;
}

/**
 * Pure display helper for "前 X%" (rank share) and "勝過 Y% 街坊" (opponents beaten ratio).
 * Kept strictly separate from `selfPercentile` so reward-tier evaluation (§5.4) is untouched.
 * Returns null when totalPlayers < minPlayersForPercentile (20) or rank is invalid.
 */
export function computeDisplayRankStats(
  rank: number | null,
  totalPlayers: number,
  tuning: LeaderboardTuningConfig = LEADERBOARD_TUNING
): DisplayRankStats | null {
  if (
    rank === null ||
    !Number.isFinite(rank) ||
    rank < 1 ||
    !Number.isFinite(totalPlayers) ||
    totalPlayers < tuning.minPlayersForPercentile ||
    totalPlayers <= 1
  ) {
    return null;
  }
  const clampedRank = Math.min(totalPlayers, Math.max(1, Math.floor(rank)));
  const opponentsCount = totalPlayers - 1;
  const beatenCount = Math.max(0, Math.min(opponentsCount, totalPlayers - clampedRank));
  const beatenPercent = Math.round((beatenCount / opponentsCount) * 100);
  const topPercent = Math.max(1, Math.min(100, Math.ceil((clampedRank / totalPlayers) * 100)));
  return {
    topPercent,
    beatenPercent,
    beatenCount,
    opponentsCount,
  };
}

/**
 * Evaluate monthly settlement reward tier taking the BETTER of rank or percentile (§5.4 & §5.5).
 */
export function evaluateMonthlyRewards(params: {
  band: DifficultyBand;
  finalRank: number | null;
  percentile: number | null;
  runsPlayed: number;
  tuning?: LeaderboardTuningConfig;
}): {
  tierId: LeaderboardRewardTierId | null;
  rewardIds: string[];
} {
  const tuning = params.tuning ?? LEADERBOARD_TUNING;
  const { band, finalRank, percentile, runsPlayed } = params;

  if (runsPlayed <= 0) {
    return { tierId: null, rewardIds: [] };
  }

  let matchedTierId: LeaderboardRewardTierId | null = null;
  const rewardSet = new Set<string>();

  for (const tier of tuning.rewardTiers) {
    let qualified = false;
    if (tier.maxRank !== undefined && finalRank !== null && finalRank <= tier.maxRank) {
      qualified = true;
    }
    if (tier.minPercentile !== undefined && percentile !== null && percentile >= tier.minPercentile) {
      qualified = true;
    }
    if (tier.minRuns !== undefined && runsPlayed >= tier.minRuns) {
      qualified = true;
    }

    if (qualified) {
      if (matchedTierId === null) {
        matchedTierId = tier.id;
        for (const id of tier.rewardIdsByBand[band] ?? []) {
          rewardSet.add(id);
        }
      } else if (tier.id === 'participation') {
        // Also grant seasonal memorial slip to top players who completed >= minRuns
        for (const id of tier.rewardIdsByBand[band] ?? []) {
          rewardSet.add(id);
        }
      }
    }
  }

  return {
    tierId: matchedTierId,
    rewardIds: Array.from(rewardSet),
  };
}

/**
 * Keep only runs from the most recent `keepSeasons` seasons; never touch `claims` (§5.7).
 */
export function pruneOldLeaderboardRuns(
  runs: readonly RunRecord[],
  referenceSeasonId: SeasonId,
  keepSeasons: number = LEADERBOARD_TUNING.keepSeasons
): RunRecord[] {
  const cap = Math.max(1, Math.floor(keepSeasons));
  const uniqueSeasons = Array.from(
    new Set([referenceSeasonId, ...runs.map((r) => r.seasonId).filter((s) => SEASON_ID_REGEX.test(s))])
  ).sort((a, b) => b.localeCompare(a));

  const keptSeasons = new Set(uniqueSeasons.slice(0, cap));
  return runs.filter((r) => keptSeasons.has(r.seasonId));
}

/**
 * Detect whether the device clock jumped backward by more than `warnDays` days (§5.1).
 */
export function detectClockRollback(
  lastSeenAt: string | null | undefined,
  now?: Date | number,
  warnDays: number = LEADERBOARD_TUNING.clockRollbackWarnDays
): boolean {
  if (!lastSeenAt) return false;
  const prevMs = Date.parse(lastSeenAt);
  if (Number.isNaN(prevMs)) return false;
  const nowMs = toDate(now).getTime();
  const thresholdMs = warnDays * 24 * 60 * 60 * 1000;
  return prevMs - nowMs > thresholdMs;
}

export function createDefaultLeaderboardSaveState(): LeaderboardSaveState {
  return {
    schema: LEADERBOARD_SCHEMA_VERSION,
    profile: {
      displayName: null,
      titleId: null,
      frameId: null,
    },
    runs: [],
    outbox: [],
    claims: [],
    settledSeasons: [],
    cupRecords: [],
    cupOutbox: [],
    cupClaims: [],
  };
}

/**
 * Normalize & migrate persisted `meta.leaderboard` (§4.2).
 * - Missing block -> empty defaults (no retroactive run backfill).
 * - Corrupted block -> discard & rebuild with console.warn, never breaking main save.
 */
export function migrateLeaderboardSaveState(raw: unknown): LeaderboardSaveState {
  const fallback = createDefaultLeaderboardSaveState();
  if (raw === undefined || raw === null) {
    return fallback;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    console.warn('[leaderboard] Corrupted leaderboard meta block (non-object); rebuilding cleanly.');
    return fallback;
  }

  try {
    const r = raw as Partial<LeaderboardSaveState>;
    // Validate critical array fields if present; throw to rebuild if fundamentally corrupted
    if (r.runs !== undefined && !Array.isArray(r.runs)) {
      throw new Error('runs is not an array');
    }
    if (r.claims !== undefined && !Array.isArray(r.claims)) {
      throw new Error('claims is not an array');
    }
    if (r.outbox !== undefined && !Array.isArray(r.outbox)) {
      throw new Error('outbox is not an array');
    }
    if (r.settledSeasons !== undefined && !Array.isArray(r.settledSeasons)) {
      throw new Error('settledSeasons is not an array');
    }

    const rawProfile =
      r.profile && typeof r.profile === 'object' && !Array.isArray(r.profile)
        ? r.profile
        : fallback.profile;
    const displayName =
      typeof rawProfile.displayName === 'string' && rawProfile.displayName.trim().length > 0
        ? rawProfile.displayName.trim().slice(0, 12)
        : null;
    const titleId =
      typeof rawProfile.titleId === 'string' && rawProfile.titleId.length > 0
        ? rawProfile.titleId
        : null;
    const frameId =
      typeof rawProfile.frameId === 'string' && rawProfile.frameId.length > 0
        ? rawProfile.frameId
        : null;

    const seenRunIds = new Set<string>();
    const runs: RunRecord[] = [];
    for (const item of r.runs ?? []) {
      if (!item || typeof item !== 'object') continue;
      const rr = item as Partial<RunRecord>;
      if (
        typeof rr.runId !== 'string' ||
        rr.runId.length === 0 ||
        seenRunIds.has(rr.runId) ||
        typeof rr.seasonId !== 'string' ||
        !SEASON_ID_REGEX.test(rr.seasonId) ||
        !isDifficultyBand(rr.band)
      ) {
        continue;
      }
      seenRunIds.add(rr.runId);
      runs.push(
        sanitizeRunRecord({
          runId: rr.runId,
          seasonId: rr.seasonId,
          band: rr.band,
          tierLevel: typeof rr.tierLevel === 'number' && Number.isFinite(rr.tierLevel) ? Math.floor(rr.tierLevel) : 1,
          dayIndex: typeof rr.dayIndex === 'number' && Number.isFinite(rr.dayIndex) ? Math.max(1, Math.floor(rr.dayIndex)) : 1,
          licenseId: typeof rr.licenseId === 'string' ? rr.licenseId : null,
          rawScore: typeof rr.rawScore === 'number' ? rr.rawScore : 0,
          targetScore: typeof rr.targetScore === 'number' ? rr.targetScore : 0,
          cleared: Boolean(rr.cleared),
          ordersDelivered: typeof rr.ordersDelivered === 'number' ? rr.ordersDelivered : 0,
          stepsUsed: typeof rr.stepsUsed === 'number' ? rr.stepsUsed : 0,
          seed: typeof rr.seed === 'string' ? rr.seed : '',
          finishedAt: typeof rr.finishedAt === 'string' ? rr.finishedAt : new Date(0).toISOString(),
          appVersion: typeof rr.appVersion === 'string' ? rr.appVersion : LEADERBOARD_TUNING.appVersion,
          pointsVersion:
            typeof rr.pointsVersion === 'number' && Number.isFinite(rr.pointsVersion)
              ? rr.pointsVersion
              : LEADERBOARD_TUNING.pointsVersion,
          ...(rr.suspicious ? { suspicious: true } : {}),
          ...(typeof rr.cupId === 'string' && rr.cupId.length > 0 ? { cupId: rr.cupId } : {}),
        })
      );
    }

    const outbox = Array.from(
      new Set((r.outbox ?? []).filter((id): id is string => typeof id === 'string' && seenRunIds.has(id)))
    );

    const seenClaimSeasons = new Set<string>();
    const claims: SeasonRewardClaim[] = [];
    for (const c of r.claims ?? []) {
      if (!c || typeof c !== 'object') continue;
      const cc = c as Partial<SeasonRewardClaim>;
      if (
        typeof cc.seasonId !== 'string' ||
        !SEASON_ID_REGEX.test(cc.seasonId) ||
        seenClaimSeasons.has(cc.seasonId) ||
        !isDifficultyBand(cc.band)
      ) {
        continue;
      }
      seenClaimSeasons.add(cc.seasonId);
      claims.push({
        seasonId: cc.seasonId,
        band: cc.band,
        finalRank: typeof cc.finalRank === 'number' && Number.isFinite(cc.finalRank) ? Math.floor(cc.finalRank) : null,
        percentile: typeof cc.percentile === 'number' && Number.isFinite(cc.percentile) ? cc.percentile : null,
        totalPlayers: typeof cc.totalPlayers === 'number' && Number.isFinite(cc.totalPlayers) ? Math.max(0, Math.floor(cc.totalPlayers)) : 0,
        totalPoints: typeof cc.totalPoints === 'number' && Number.isFinite(cc.totalPoints) ? Math.max(0, Math.floor(cc.totalPoints)) : 0,
        runsPlayed: typeof cc.runsPlayed === 'number' && Number.isFinite(cc.runsPlayed) ? Math.max(0, Math.floor(cc.runsPlayed)) : 0,
        tierId: cc.tierId ?? null,
        rewardIds: Array.isArray(cc.rewardIds)
          ? cc.rewardIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
          : [],
        claimedAt: typeof cc.claimedAt === 'string' ? cc.claimedAt : null,
      });
    }

    const settledSeasons = Array.from(
      new Set(
        (r.settledSeasons ?? []).filter(
          (s): s is string => typeof s === 'string' && SEASON_ID_REGEX.test(s)
        )
      )
    );

    const cupRecords: CupRecord[] = [];
    const seenCupRunIds = new Set<string>();
    if (Array.isArray(r.cupRecords)) {
      for (const item of r.cupRecords) {
        if (!item || typeof item !== 'object') continue;
        const cr = item as Partial<CupRecord>;
        if (
          typeof cr.runId !== 'string' ||
          !cr.runId ||
          seenCupRunIds.has(cr.runId) ||
          typeof cr.weekendId !== 'string' ||
          !isDifficultyBand(cr.band)
        ) {
          continue;
        }
        seenCupRunIds.add(cr.runId);
        cupRecords.push({
          runId: cr.runId,
          weekendId: cr.weekendId,
          eventId: typeof cr.eventId === 'string' ? cr.eventId : '',
          band: cr.band,
          tierLevel: typeof cr.tierLevel === 'number' && Number.isFinite(cr.tierLevel) ? Math.floor(cr.tierLevel) : 2,
          licenseId: (typeof cr.licenseId === 'string' ? cr.licenseId : null) as CupRecord['licenseId'],
          seed: typeof cr.seed === 'string' ? cr.seed : '',
          milestoneKind:
            cr.milestoneKind === 'orders' ||
            cr.milestoneKind === 'clearObstacles' ||
            cr.milestoneKind === 'tier'
              ? cr.milestoneKind
              : 'score',
          milestoneValue: typeof cr.milestoneValue === 'number' && Number.isFinite(cr.milestoneValue) ? Math.max(0, Math.floor(cr.milestoneValue)) : 0,
          milestoneTarget: typeof cr.milestoneTarget === 'number' && Number.isFinite(cr.milestoneTarget) ? Math.max(1, Math.floor(cr.milestoneTarget)) : 1,
          stepsUsed: typeof cr.stepsUsed === 'number' && Number.isFinite(cr.stepsUsed) ? Math.max(0, Math.floor(cr.stepsUsed)) : 0,
          elapsedSec: typeof cr.elapsedSec === 'number' && Number.isFinite(cr.elapsedSec) ? Math.max(0, Math.floor(cr.elapsedSec)) : 0,
          points: typeof cr.points === 'number' && Number.isFinite(cr.points) ? Math.max(0, Math.floor(cr.points)) : 0,
          finishedAt: typeof cr.finishedAt === 'string' ? cr.finishedAt : new Date(0).toISOString(),
        });
      }
    }

    const cupOutbox = Array.isArray(r.cupOutbox)
      ? Array.from(new Set(r.cupOutbox.filter((id): id is string => typeof id === 'string' && seenCupRunIds.has(id))))
      : [];

    const cupClaims: CupRewardClaim[] = [];
    const seenCupClaimKeys = new Set<string>();
    if (Array.isArray(r.cupClaims)) {
      for (const c of r.cupClaims) {
        if (!c || typeof c !== 'object') continue;
        const cc = c as Partial<CupRewardClaim>;
        if (typeof cc.weekendId !== 'string' || !isDifficultyBand(cc.band)) continue;
        const key = `${cc.weekendId}:${cc.band}`;
        if (seenCupClaimKeys.has(key)) continue;
        seenCupClaimKeys.add(key);
        cupClaims.push({
          weekendId: cc.weekendId,
          eventId: typeof cc.eventId === 'string' ? cc.eventId : '',
          band: cc.band,
          finalRank: typeof cc.finalRank === 'number' && Number.isFinite(cc.finalRank) ? Math.floor(cc.finalRank) : null,
          totalPlayers: typeof cc.totalPlayers === 'number' && Number.isFinite(cc.totalPlayers) ? Math.max(0, Math.floor(cc.totalPlayers)) : 0,
          bestPoints: typeof cc.bestPoints === 'number' && Number.isFinite(cc.bestPoints) ? Math.max(0, Math.floor(cc.bestPoints)) : 0,
          rewardIds: Array.isArray(cc.rewardIds)
            ? cc.rewardIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
            : [],
          claimedAt: typeof cc.claimedAt === 'string' ? cc.claimedAt : null,
        });
      }
    }

    return {
      schema: LEADERBOARD_SCHEMA_VERSION,
      profile: { displayName, titleId, frameId },
      runs,
      outbox,
      claims,
      settledSeasons,
      cupRecords,
      cupOutbox,
      cupClaims,
    };
  } catch (err) {
    console.warn('[leaderboard] Failed to migrate leaderboard save; rebuilding cleanly:', err);
    return fallback;
  }
}

/**
 * Pure synchronous state helper for ingesting a RunRecord into LeaderboardSaveState
 * (used by store settlement so persistence happens atomically BEFORE UI shows, §5.7).
 */
export function recordRunInLeaderboardState(params: {
  state: LeaderboardSaveState;
  record: RunRecord;
  tuning?: LeaderboardTuningConfig;
  keepInOutbox?: boolean;
}): {
  nextState: LeaderboardSaveState;
  accepted: boolean;
  duplicate: boolean;
  entry: SeasonEntry;
  runPoints: number;
  enteredBest12: boolean;
} {
  const tuning = params.tuning ?? LEADERBOARD_TUNING;
  const sanitized = sanitizeRunRecord(params.record);

  const existing = params.state.runs.find((r) => r.runId === sanitized.runId);
  if (existing) {
    const entry = aggregateSeasonEntry(params.state.runs, existing.seasonId, existing.band, tuning);
    return {
      nextState: params.state,
      accepted: !existing.suspicious,
      duplicate: true,
      entry,
      runPoints: existing.suspicious ? 0 : computeRunPoints(existing, tuning),
      enteredBest12: entry.countedRunIds.includes(existing.runId),
    };
  }

  const nextRunsAll = [...params.state.runs, sanitized];
  const prunedRuns = pruneOldLeaderboardRuns(nextRunsAll, sanitized.seasonId, tuning.keepSeasons);
  const prunedRunIdSet = new Set(prunedRuns.map((r) => r.runId));

  let nextOutbox = params.state.outbox.filter((id) => prunedRunIdSet.has(id));
  if (params.keepInOutbox && !nextOutbox.includes(sanitized.runId)) {
    nextOutbox = [...nextOutbox, sanitized.runId];
  } else if (!params.keepInOutbox) {
    nextOutbox = nextOutbox.filter((id) => id !== sanitized.runId);
  }

  const nextState: LeaderboardSaveState = {
    ...params.state,
    runs: prunedRuns,
    outbox: nextOutbox,
  };

  const entry = aggregateSeasonEntry(prunedRuns, sanitized.seasonId, sanitized.band, tuning);
  const runPoints = sanitized.suspicious ? 0 : computeRunPoints(sanitized, tuning);

  return {
    nextState,
    accepted: !sanitized.suspicious,
    duplicate: false,
    entry,
    runPoints,
    enteredBest12: entry.countedRunIds.includes(sanitized.runId),
  };
}

/**
 * Pure synchronous monthly settlement check (§5.5).
 * Settles any past season (< currentSeasonId(now)) that has at least 1 valid run and is not yet in settledSeasons.
 * Strictly idempotent.
 */
export function settleLeaderboardSeasonsIfNeeded(params: {
  state: LeaderboardSaveState;
  now?: Date | number;
  tuning?: LeaderboardTuningConfig;
}): {
  nextState: LeaderboardSaveState;
  newlySettledClaims: SeasonRewardClaim[];
} {
  const tuning = params.tuning ?? LEADERBOARD_TUNING;
  const date = toDate(params.now);
  const curSeason = currentSeasonId(date);

  const settledSet = new Set(params.state.settledSeasons);
  const existingClaimSeasons = new Set(params.state.claims.map((c) => c.seasonId));

  // Find all past seasons with at least one valid main run
  const pastSeasonBands = new Map<SeasonId, DifficultyBand>();
  for (const r of params.state.runs) {
    if (r.seasonId < curSeason && isRunEligibleForBoard(r)) {
      if (!pastSeasonBands.has(r.seasonId)) {
        pastSeasonBands.set(r.seasonId, r.band);
      }
    }
  }

  const pastSeasonsSorted = Array.from(pastSeasonBands.keys()).sort((a, b) => a.localeCompare(b));
  const newlySettledClaims: SeasonRewardClaim[] = [];
  const nextClaims = [...params.state.claims];
  const nextSettled = [...params.state.settledSeasons];

  for (const seasonId of pastSeasonsSorted) {
    if (settledSet.has(seasonId)) continue;
    const band = pastSeasonBands.get(seasonId)!;
    const entry = aggregateSeasonEntry(params.state.runs, seasonId, band, tuning);
    const snapshot = buildBoardSnapshotFromState({
      state: params.state,
      seasonId,
      band,
      boardKind: 'season',
      now: date,
      tuning,
    });

    const finalRank = snapshot.selfRow?.rank ?? null;
    const percentile = snapshot.selfPercentile;
    const rewards = evaluateMonthlyRewards({
      band,
      finalRank,
      percentile,
      runsPlayed: entry.runsPlayed,
      tuning,
    });

    settledSet.add(seasonId);
    nextSettled.push(seasonId);

    if (!existingClaimSeasons.has(seasonId) && entry.runsPlayed > 0) {
      const claim: SeasonRewardClaim = {
        seasonId,
        band,
        finalRank,
        percentile,
        totalPlayers: snapshot.totalPlayers,
        totalPoints: entry.totalPoints,
        runsPlayed: entry.runsPlayed,
        tierId: rewards.tierId,
        rewardIds: rewards.rewardIds,
        claimedAt: null,
      };
      nextClaims.push(claim);
      existingClaimSeasons.add(seasonId);
      newlySettledClaims.push(claim);
    }
  }

  if (newlySettledClaims.length === 0 && nextSettled.length === params.state.settledSeasons.length) {
    return { nextState: params.state, newlySettledClaims: [] };
  }

  const prunedRuns = pruneOldLeaderboardRuns(params.state.runs, curSeason, tuning.keepSeasons);
  return {
    nextState: {
      ...params.state,
      runs: prunedRuns,
      claims: nextClaims,
      settledSeasons: nextSettled,
    },
    newlySettledClaims,
  };
}

/**
 * Pure helper to build a BoardSnapshot directly from LeaderboardSaveState.
 */
export function buildBoardSnapshotFromState(params: {
  state: LeaderboardSaveState;
  seasonId: SeasonId;
  band: DifficultyBand;
  boardKind?: LeaderboardBoardKind;
  now?: Date | number;
  tuning?: LeaderboardTuningConfig;
  /** Whether to include the player's own row on this band (defaults to true for settlement paths). */
  includeSelf?: boolean;
}): BoardSnapshot {
  const tuning = params.tuning ?? LEADERBOARD_TUNING;
  const boardKind = params.boardKind ?? 'season';
  const date = toDate(params.now);
  const includeSelf = params.includeSelf ?? true;

  const npcCandidates = generateNpcCandidates(params.seasonId, params.band, date, tuning);
  if (!includeSelf) {
    return buildRankedBoardSnapshot({
      seasonId: params.seasonId,
      band: params.band,
      boardKind,
      candidates: npcCandidates,
      selfPlayerId: 'self',
      source: 'local',
      generatedAt: date.toISOString(),
      tuning,
    });
  }

  const selfEntry = aggregateSeasonEntry(params.state.runs, params.seasonId, params.band, tuning);
  const selfDisplayName =
    params.state.profile.displayName?.trim() || LEADERBOARD_WORLDVIEW_COPY.defaultDisplayName;

  const selfCandidate: RankCandidate = {
    playerId: 'self',
    displayName: selfDisplayName,
    isNpc: false,
    titleId: params.state.profile.titleId,
    frameId: params.state.profile.frameId,
    totalPoints: selfEntry.totalPoints,
    bestRunPoints: selfEntry.bestRunPoints,
    runsPlayed: selfEntry.runsPlayed,
    lastImprovedAt: selfEntry.lastImprovedAt,
  };

  return buildRankedBoardSnapshot({
    seasonId: params.seasonId,
    band: params.band,
    boardKind,
    candidates: [...npcCandidates, selfCandidate],
    selfPlayerId: 'self',
    source: 'local',
    generatedAt: date.toISOString(),
    tuning,
  });
}

/**
 * Idempotent reward claim helper (§5.5).
 */
export function markClaimRewarded(
  state: LeaderboardSaveState,
  seasonId: SeasonId,
  now?: Date | number
): {
  nextState: LeaderboardSaveState;
  claim: SeasonRewardClaim | null;
  newlyClaimed: boolean;
} {
  const idx = state.claims.findIndex((c) => c.seasonId === seasonId);
  if (idx < 0) {
    return { nextState: state, claim: null, newlyClaimed: false };
  }
  const existing = state.claims[idx];
  if (existing.claimedAt !== null) {
    return { nextState: state, claim: existing, newlyClaimed: false };
  }
  const claimed: SeasonRewardClaim = {
    ...existing,
    claimedAt: toDate(now).toISOString(),
  };
  const nextClaims = [...state.claims];
  nextClaims[idx] = claimed;
  return {
    nextState: {
      ...state,
      claims: nextClaims,
    },
    claim: claimed,
    newlyClaimed: true,
  };
}

export interface LocalLeaderboardServiceOptions {
  getState: () => LeaderboardSaveState;
  setState: (next: LeaderboardSaveState) => void;
  now?: () => Date;
  tuning?: LeaderboardTuningConfig;
  /** Optional getter for the player's current-season locked band (non-locked bands omit self unless runs exist). */
  getLockedBand?: () => DifficultyBand | null;
  /** Optional transport hook for testing outbox retry/failure paths (§6.3). */
  transportSubmit?: (record: RunRecord) => Promise<boolean>;
  /** Optional transport hook for testing cupOutbox retry/failure paths (B10/R3). */
  transportSubmitCup?: (record: CupRecord) => Promise<boolean>;
}

/**
 * Local-first async implementation of LeaderboardService (§3 & §6.1).
 * Swappable with RemoteLeaderboardService without changing UI or scoring formulas.
 */
export class LocalLeaderboardService implements LeaderboardService {
  private readonly getState: () => LeaderboardSaveState;
  private readonly setState: (next: LeaderboardSaveState) => void;
  private readonly nowFn: () => Date;
  private readonly tuning: LeaderboardTuningConfig;
  private readonly getLockedBand?: () => DifficultyBand | null;
  private readonly transportSubmit?: (record: RunRecord) => Promise<boolean>;
  private readonly transportSubmitCup?: (record: CupRecord) => Promise<boolean>;

  constructor(options: LocalLeaderboardServiceOptions) {
    this.getState = options.getState;
    this.setState = options.setState;
    this.nowFn = options.now ?? (() => getNow());
    this.tuning = options.tuning ?? LEADERBOARD_TUNING;
    this.getLockedBand = options.getLockedBand;
    this.transportSubmit = options.transportSubmit;
    this.transportSubmitCup = options.transportSubmitCup;
  }

  async submitRun(record: RunRecord): Promise<SubmitRunResult> {
    // 1. Write RunRecord locally and enqueue into outbox first (§3, §6.3)
    const cur = this.getState();
    const res = recordRunInLeaderboardState({
      state: cur,
      record,
      tuning: this.tuning,
      keepInOutbox: true,
    });
    this.setState(res.nextState);

    // 2. Attempt sync; local default always succeeds and removes from outbox
    let delivered = true;
    if (this.transportSubmit) {
      try {
        delivered = await this.transportSubmit(record);
      } catch {
        delivered = false;
      }
    }

    if (delivered) {
      const latest = this.getState();
      if (latest.outbox.includes(record.runId)) {
        this.setState({
          ...latest,
          outbox: latest.outbox.filter((id) => id !== record.runId),
        });
      }
    }

    return {
      accepted: res.accepted,
      duplicate: res.duplicate,
      entry: res.entry,
    };
  }

  async flushOutbox(): Promise<{ flushed: number; remaining: number }> {
    const cur = this.getState();
    const cupOutbox = cur.cupOutbox ?? [];
    if (cur.outbox.length === 0 && cupOutbox.length === 0) {
      return { flushed: 0, remaining: 0 };
    }
    const flushedIds = new Set<string>();
    const flushedCupIds = new Set<string>();
    let flushed = 0;

    for (const runId of cur.outbox) {
      const record = cur.runs.find((r) => r.runId === runId);
      if (!record) {
        flushedIds.add(runId);
        continue;
      }
      let ok = true;
      if (this.transportSubmit) {
        try {
          ok = await this.transportSubmit(record);
        } catch {
          ok = false;
        }
      }
      if (ok) {
        flushed += 1;
        flushedIds.add(runId);
      }
    }

    const cupRecords = cur.cupRecords ?? [];
    for (const runId of cupOutbox) {
      const record = cupRecords.find((r) => r.runId === runId);
      if (!record) {
        flushedCupIds.add(runId);
        continue;
      }
      let ok = true;
      if (this.transportSubmitCup) {
        try {
          ok = await this.transportSubmitCup(record);
        } catch {
          ok = false;
        }
      }
      if (ok) {
        flushed += 1;
        flushedCupIds.add(runId);
      }
    }

    // Merge against latest state so IDs enqueued concurrently during async flush are never dropped
    const latest = this.getState();
    const nextOutbox = latest.outbox.filter((id) => !flushedIds.has(id));
    const nextCupOutbox = (latest.cupOutbox ?? []).filter((id) => !flushedCupIds.has(id));
    this.setState({
      ...latest,
      outbox: nextOutbox,
      cupOutbox: nextCupOutbox,
    });
    return { flushed, remaining: nextOutbox.length + nextCupOutbox.length };
  }

  async fetchBoard(
    seasonId: SeasonId,
    band: DifficultyBand,
    boardKind: LeaderboardBoardKind = 'season'
  ): Promise<BoardSnapshot> {
    const state = this.getState();
    const lockedBand = this.getLockedBand ? this.getLockedBand() : undefined;
    const selfEntry = aggregateSeasonEntry(state.runs, seasonId, band, this.tuning);
    const includeSelf =
      lockedBand === undefined ? true : band === lockedBand || selfEntry.runsPlayed > 0;
    return buildBoardSnapshotFromState({
      state,
      seasonId,
      band,
      boardKind,
      now: this.nowFn(),
      tuning: this.tuning,
      includeSelf,
    });
  }

  submitCupRecordSync(record: CupRecord): SubmitCupResult {
    const res = recordCupInLeaderboardState({
      state: this.getState(),
      record,
      keepInOutbox: true,
    });
    if (!res.duplicate) {
      this.setState(res.nextState);
    }
    return {
      accepted: res.accepted,
      duplicate: res.duplicate,
      bestPoints: res.bestPoints,
    };
  }

  async submitCupRecord(record: CupRecord): Promise<SubmitCupResult> {
    return this.submitCupRecordSync(record);
  }

  async fetchCupBoard(weekendId: WeekendId, band: DifficultyBand): Promise<BoardSnapshot> {
    return buildCupBoardSnapshot({
      state: this.getState(),
      weekendId,
      band,
      now: this.nowFn(),
    });
  }

  async fetchSelfEntry(seasonId: SeasonId, band: DifficultyBand): Promise<SeasonEntry | null> {
    const entry = aggregateSeasonEntry(this.getState().runs, seasonId, band, this.tuning);
    return entry.runsPlayed > 0 ? entry : null;
  }

  async settleIfNeeded(now?: Date | number): Promise<SeasonRewardClaim[]> {
    const res = settleLeaderboardSeasonsIfNeeded({
      state: this.getState(),
      now: now ?? this.nowFn(),
      tuning: this.tuning,
    });
    if (res.nextState !== this.getState()) {
      this.setState(res.nextState);
    }
    return res.newlySettledClaims;
  }

  async fetchClaim(seasonId: SeasonId): Promise<SeasonRewardClaim | null> {
    return this.getState().claims.find((c) => c.seasonId === seasonId) ?? null;
  }

  async claimReward(seasonId: SeasonId): Promise<SeasonRewardClaim> {
    const res = markClaimRewarded(this.getState(), seasonId, this.nowFn());
    if (!res.claim) {
      throw new Error(`No claim found for season ${seasonId}`);
    }
    if (res.newlyClaimed) {
      this.setState(res.nextState);
    }
    return res.claim;
  }
}

/**
 * Record a Weekend Cup run idempotently by `runId` (§4.3, §6).
 * Strictly isolated from main season `runs` (never affects monthly season ranking).
 */
export function recordCupInLeaderboardState(params: {
  state: LeaderboardSaveState;
  record: CupRecord;
  keepInOutbox?: boolean;
}): {
  nextState: LeaderboardSaveState;
  accepted: boolean;
  duplicate: boolean;
  bestPoints: number;
} {
  const existingRecords = params.state.cupRecords ?? [];
  const dup = existingRecords.find((r) => r.runId === params.record.runId);
  if (dup) {
    const sameBucket = existingRecords.filter(
      (r) => r.weekendId === params.record.weekendId && r.band === params.record.band
    );
    const best = [...sameBucket].sort(compareCupPerformance)[0];
    return {
      nextState: params.state,
      accepted: true,
      duplicate: true,
      bestPoints: best?.points ?? 0,
    };
  }

  const nextRecords = [...existingRecords, params.record];
  const nextOutbox = params.keepInOutbox
    ? Array.from(new Set([...(params.state.cupOutbox ?? []), params.record.runId]))
    : params.state.cupOutbox ?? [];

  const sameBucket = nextRecords.filter(
    (r) => r.weekendId === params.record.weekendId && r.band === params.record.band
  );
  const best = [...sameBucket].sort(compareCupPerformance)[0];

  return {
    nextState: {
      ...params.state,
      cupRecords: nextRecords,
      cupOutbox: nextOutbox,
    },
    accepted: true,
    duplicate: false,
    bestPoints: best?.points ?? params.record.points,
  };
}

interface CupRankEntry {
  playerId: string;
  displayName: string;
  isNpc: boolean;
  titleId: string | null;
  frameId: string | null;
  points: number;
  stepsUsed: number;
  elapsedSec: number;
  attempts: number;
  npcSubtitle?: string;
}

/**
 * Build deterministic Weekend Cup BoardSnapshot for `cup:{weekendId}:{band}` (§4.3, §5.3).
 * Ties broken by `points DESC -> stepsUsed ASC -> elapsedSec ASC`.
 */
export function buildCupBoardSnapshot(params: {
  state: LeaderboardSaveState;
  weekendId: WeekendId;
  band: DifficultyBand;
  now?: Date | number;
}): BoardSnapshot {
  const { state, weekendId, band } = params;
  const date = toDate(params.now);
  const npcCount = Math.min(WEEKEND_TUNING.cupNpcCountPerBand, LEADERBOARD_NPC_ROSTER.length);
  let prng = createPrng(`cup:${weekendId}:${band}`);

  const selfRuns = (state.cupRecords ?? []).filter(
    (r) => r.weekendId === weekendId && r.band === band
  );
  const selfBest = [...selfRuns].sort(compareCupPerformance)[0] ?? null;

  // N3: Derive NPC cup score range from the event's actual milestoneKind so top-3 is realistically reachable
  const sched = resolveWeekendSchedule(weekendId);
  const milestoneKind =
    selfBest?.milestoneKind ?? sched.event?.cup.milestone ?? 'score';
  const stepLimit = sched.event?.cup.stepLimit ?? 24;
  const milestoneTarget =
    WEEKEND_TUNING.cupMilestoneTargetByBand[milestoneKind][band];

  const entries: CupRankEntry[] = [];
  for (let i = 0; i < npcCount; i++) {
    const npc = LEADERBOARD_NPC_ROSTER[i];
    const rPerf = nextFloat(prng);
    prng = rPerf.nextPrng;
    const rSteps = nextFloat(prng);
    prng = rSteps.nextPrng;
    const rSec = nextFloat(prng);
    prng = rSec.nextPrng;

    // Performance curve skewed realistically (0.45..1.45x target)
    const perf = rPerf.value;
    const stepsUsed = Math.min(stepLimit, 12 + Math.floor(rSteps.value * Math.max(1, stepLimit - 11)));
    const elapsedSec = 45 + Math.floor(rSec.value * 140);

    let milestoneValue = 0;
    switch (milestoneKind) {
      case 'score': {
        const ratio = 0.5 + perf * 1.35; // 50%..185% of target
        milestoneValue = Math.round(milestoneTarget * ratio);
        break;
      }
      case 'orders': {
        // N3: Concave distribution so most NPCs sit around 0.5x..0.95x and top-3 out of 15 is realistically reachable
        const skewed = Math.pow(perf, 1.35);
        const minOrd = Math.max(1, Math.floor(milestoneTarget * 0.45));
        const maxOrd = Math.max(minOrd + 1, Math.round(milestoneTarget * 1.15));
        milestoneValue = Math.round(minOrd + skewed * (maxOrd - minOrd));
        break;
      }
      case 'clearObstacles': {
        const skewed = Math.pow(perf, 1.35);
        const minObs = Math.max(1, Math.floor(milestoneTarget * 0.45));
        const maxObs = Math.max(minObs + 1, Math.round(milestoneTarget * 1.15));
        milestoneValue = Math.round(minObs + skewed * (maxObs - minObs));
        break;
      }
      case 'tier': {
        const minTier = Math.max(2, milestoneTarget - 2);
        const maxTier = Math.min(6, milestoneTarget);
        milestoneValue = Math.min(
          maxTier,
          minTier + Math.floor(perf * (maxTier - minTier + 1))
        );
        break;
      }
    }

    const points = computeCupPoints({
      milestoneKind,
      milestoneValue,
      milestoneTarget,
      stepsUsed,
      stepLimit,
    });

    entries.push({
      playerId: `npc:${npc.id}`,
      displayName: npc.displayName,
      isNpc: true,
      titleId: null,
      frameId: null,
      points,
      stepsUsed,
      elapsedSec,
      attempts: 1 + (i % 3),
      npcSubtitle: `街坊 · ${stepsUsed}步 ${elapsedSec}秒`,
    });
  }

  if (selfBest) {
    entries.push({
      playerId: 'self',
      displayName: state.profile.displayName || LEADERBOARD_WORLDVIEW_COPY.defaultDisplayName,
      isNpc: false,
      titleId: state.profile.titleId,
      frameId: state.profile.frameId,
      points: selfBest.points,
      stepsUsed: selfBest.stepsUsed,
      elapsedSec: selfBest.elapsedSec,
      attempts: selfRuns.length,
      npcSubtitle: `${selfBest.stepsUsed}步 · ${selfBest.elapsedSec}秒`,
    });
  }

  entries.sort((a, b) => {
    const cmp = compareCupPerformance(a, b);
    if (cmp !== 0) return cmp;
    return a.playerId.localeCompare(b.playerId);
  });

  const rows: BoardRow[] = [];
  let currentRank = 1;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (i > 0) {
      const prev = entries[i - 1];
      if (compareCupPerformance(prev, e) !== 0) {
        currentRank = i + 1;
      }
    }
    rows.push({
      rank: currentRank,
      playerId: e.playerId,
      displayName: e.displayName,
      isNpc: e.isNpc,
      titleId: e.titleId,
      frameId: e.frameId,
      totalPoints: e.points,
      bestRunPoints: e.points,
      runsPlayed: e.attempts,
      isSelf: e.playerId === 'self',
      npcSubtitle: e.npcSubtitle,
    });
  }

  const selfRow = rows.find((r) => r.isSelf) ?? null;
  const totalPlayers = rows.length;
  const selfPercentile =
    selfRow && totalPlayers >= LEADERBOARD_TUNING.minPlayersForPercentile
      ? Math.max(0, Math.min(100, Math.round(((totalPlayers - selfRow.rank) / totalPlayers) * 100)))
      : null;

  return {
    seasonId: `cup:${weekendId}:${band}`,
    band,
    boardKind: 'cup',
    rows,
    selfRow,
    selfPercentile,
    totalPlayers,
    generatedAt: date.toISOString(),
    source: 'local',
  };
}

/**
 * Settle finished Weekend Cup rewards on Monday+ (idempotent, never expires, §5.3).
 */
export function settleCupRewardsIfNeeded(params: {
  state: LeaderboardSaveState;
  now?: Date | number;
}): {
  nextState: LeaderboardSaveState;
  newlySettledClaims: CupRewardClaim[];
} {
  const { state } = params;
  const now = toDate(params.now);
  const cupRecords = state.cupRecords ?? [];
  if (cupRecords.length === 0) {
    return { nextState: state, newlySettledClaims: [] };
  }

  const existingClaims = state.cupClaims ?? [];
  const nextClaims = [...existingClaims];
  const claimIdxByKey = new Map<string, number>();
  existingClaims.forEach((c, idx) => {
    claimIdxByKey.set(`${c.weekendId}:${c.band}`, idx);
  });
  const newlySettled: CupRewardClaim[] = [];
  let changed = false;

  // Group records by weekendId:band
  const buckets = new Map<string, CupRecord[]>();
  for (const rec of cupRecords) {
    const key = `${rec.weekendId}:${rec.band}`;
    const list = buckets.get(key) ?? [];
    list.push(rec);
    buckets.set(key, list);
  }

  for (const [key, records] of buckets.entries()) {
    const sample = records[0];
    if (!isWeekendFinished(sample.weekendId, now)) continue;

    const snap = buildCupBoardSnapshot({
      state,
      weekendId: sample.weekendId,
      band: sample.band,
      now,
    });
    const finalRank = snap.selfRow?.rank ?? null;
    const bestPoints = snap.selfRow?.totalPoints ?? 0;
    const eventDef = WEEKEND_EVENTS_BY_ID[sample.eventId];
    const rewardTable = eventDef
      ? WEEKEND_CUP_REWARD_TABLES[eventDef.rewardTableId]
      : undefined;
    const isTop3 = finalRank !== null && finalRank <= 3;
    const earnedRewardIds = rewardTable
      ? [...(isTop3 ? rewardTable.top3 : rewardTable.participant)]
      : isTop3
        ? ['wk_cup_top3', 'wk_cup_participant']
        : ['wk_cup_participant'];

    const existingIdx = claimIdxByKey.get(key);
    if (existingIdx === undefined) {
      const claim: CupRewardClaim = {
        weekendId: sample.weekendId,
        eventId: sample.eventId,
        band: sample.band,
        finalRank,
        totalPlayers: snap.totalPlayers,
        bestPoints,
        rewardIds: earnedRewardIds,
        claimedAt: null,
      };
      nextClaims.push(claim);
      claimIdxByKey.set(key, nextClaims.length - 1);
      newlySettled.push(claim);
      changed = true;
    } else {
      // B4: Re-evaluate if a Sunday->Monday cross-boundary run improved score/rank after initial settlement.
      // Never claw back already-granted rewards; if upgraded (e.g. entered Top 3), unlock newly earned rewards.
      const prev = nextClaims[existingIdx];
      const rankImproved =
        finalRank !== null && (prev.finalRank === null || finalRank < prev.finalRank);
      const scoreImproved = bestPoints > prev.bestPoints;
      const mergedRewardIds = Array.from(new Set([...earnedRewardIds, ...prev.rewardIds]));
      const hasNewRewards = mergedRewardIds.length > prev.rewardIds.length;
      if (scoreImproved || rankImproved || hasNewRewards) {
        const updated: CupRewardClaim = {
          ...prev,
          finalRank: rankImproved ? finalRank : prev.finalRank,
          totalPlayers: snap.totalPlayers,
          bestPoints: Math.max(prev.bestPoints, bestPoints),
          rewardIds: mergedRewardIds,
          claimedAt: hasNewRewards ? null : prev.claimedAt,
        };
        nextClaims[existingIdx] = updated;
        if (hasNewRewards) {
          newlySettled.push(updated);
        }
        changed = true;
      }
    }
  }

  if (!changed) {
    return { nextState: state, newlySettledClaims: [] };
  }

  return {
    nextState: {
      ...state,
      cupClaims: nextClaims,
    },
    newlySettledClaims: newlySettled,
  };
}

/**
 * Mark a CupRewardClaim as claimed (strictly idempotent, §5.3).
 */
export function markCupClaimRewarded(
  state: LeaderboardSaveState,
  weekendId: WeekendId,
  band: DifficultyBand,
  now?: Date | number
): {
  nextState: LeaderboardSaveState;
  claim: CupRewardClaim | null;
  newlyClaimed: boolean;
} {
  const claims = state.cupClaims ?? [];
  const idx = claims.findIndex((c) => c.weekendId === weekendId && c.band === band);
  if (idx < 0) {
    return { nextState: state, claim: null, newlyClaimed: false };
  }
  const existing = claims[idx];
  if (existing.claimedAt !== null) {
    return { nextState: state, claim: existing, newlyClaimed: false };
  }
  const updated: CupRewardClaim = {
    ...existing,
    claimedAt: toDate(now).toISOString(),
  };
  const nextClaims = claims.map((c, i) => (i === idx ? updated : c));
  return {
    nextState: {
      ...state,
      cupClaims: nextClaims,
    },
    claim: updated,
    newlyClaimed: true,
  };
}
