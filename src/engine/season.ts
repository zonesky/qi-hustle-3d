import { SEASON_TUNING } from '../data';
import type {
  DifficultyBand,
  FeatureId,
  SeasonState,
  SeasonStats,
  SeasonSummary,
  WeekendStatus,
} from '../types/season';

const WEEKDAY_LABELS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'] as const;

let clockOverride: (() => Date) | null = null;

/**
 * Single clock entry point so season/weekend logic never scatters raw `new Date()`.
 */
export function getNow(): Date {
  return clockOverride ? clockOverride() : new Date();
}

export function setClockForTest(fn: (() => Date) | null): void {
  clockOverride = fn;
}

function toDate(now?: Date | number): Date {
  if (now instanceof Date) return new Date(now.getTime());
  if (typeof now === 'number' && Number.isFinite(now)) return new Date(now);
  return getNow();
}

interface TimezoneDateParts {
  year: number;
  month: number; // 1 ~ 12
  day: number; // 1 ~ 31
  dayOfWeek: number; // 0 = Sun, 6 = Sat
}

const WEEKDAY_SHORT_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getTimezoneDateParts(date: Date, timeZone = SEASON_TUNING.seasonTimezone): TimezoneDateParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });
  const parts = formatter.formatToParts(date);
  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  let dayOfWeek = date.getUTCDay();
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'weekday' && p.value in WEEKDAY_SHORT_TO_INDEX) {
      dayOfWeek = WEEKDAY_SHORT_TO_INDEX[p.value];
    }
  }
  return { year, month, day, dayOfWeek };
}

export function isDifficultyBand(value: unknown): value is DifficultyBand {
  return value === 'novice' || value === 'normal' || value === 'expert';
}

/**
 * Pure mapping from 1..8 tier to DifficultyBand.
 * Returns null for out-of-range or non-integer tiers (e.g. 0, 9).
 */
export function bandForTier(tier: number): DifficultyBand | null {
  if (!Number.isInteger(tier)) return null;
  for (const band of ['novice', 'normal', 'expert'] as const) {
    const range = SEASON_TUNING.bandTierRange[band];
    if (tier >= range.min && tier <= range.max) {
      return band;
    }
  }
  return null;
}

/**
 * Return the list of playable tier numbers for a given band (e.g. expert -> [6, 7, 8]).
 */
export function tiersForBand(band: DifficultyBand): number[] {
  const range = SEASON_TUNING.bandTierRange[band];
  const result: number[] = [];
  for (let t = range.min; t <= range.max; t++) {
    result.push(t);
  }
  return result;
}

/**
 * Whether `tier` is allowed under `band`.
 */
export function isTierAllowed(band: DifficultyBand | null, tier: number): boolean {
  if (!band || !Number.isInteger(tier)) return false;
  const range = SEASON_TUNING.bandTierRange[band];
  return tier >= range.min && tier <= range.max;
}

/**
 * Clamp/snap an out-of-range tier back to the band's lower bound (`defaultTierByBand`),
 * per §4.6 corrupted/out-of-range save handling.
 */
export function clampTierToBand(tier: number, band: DifficultyBand): number {
  if (isTierAllowed(band, tier)) return tier;
  return SEASON_TUNING.defaultTierByBand[band];
}

/**
 * Compute 'YYYY-MM' season ID in `SEASON_TUNING.seasonTimezone` (Asia/Taipei).
 */
export function currentSeasonId(now?: Date | number): string {
  const { year, month } = getTimezoneDateParts(toDate(now));
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Remaining calendar days in the current season month (inclusive of today) in seasonTimezone.
 */
export function daysRemainingInSeason(now?: Date | number): number {
  const { year, month, day } = getTimezoneDateParts(toDate(now));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Math.max(1, daysInMonth - day + 1);
}

/**
 * Format a human-readable season label from 'YYYY-MM' (e.g. '2026 年 12 月賽季').
 */
export function formatSeasonLabel(seasonId: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(seasonId);
  if (!match) return `${seasonId} 賽季`;
  return `${Number(match[1])} 年 ${Number(match[2])} 月賽季`;
}

/**
 * Count weekdays (Mon–Fri) in a given 'YYYY-MM' season (typically 20–23 days).
 */
export function businessDaysInSeason(seasonId: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(seasonId);
  if (!match) return 22;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let count = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    if (dow >= 1 && dow <= 5) count += 1;
  }
  return count;
}

/**
 * Real-calendar weekend check (Saturday = 6, Sunday = 0) in `seasonTimezone` (Asia/Taipei).
 */
export function isWeekend(now?: Date | number): boolean {
  const { dayOfWeek } = getTimezoneDateParts(toDate(now));
  return dayOfWeek === 0 || dayOfWeek === 6;
}

export function getWeekendStatus(now?: Date | number): WeekendStatus {
  const { dayOfWeek } = getTimezoneDateParts(toDate(now));
  const weekend = dayOfWeek === 0 || dayOfWeek === 6;
  const dayLabel = WEEKDAY_LABELS[dayOfWeek] ?? '週一';
  return {
    isWeekend: weekend,
    dayOfWeek,
    dayLabel,
    modeLabel: weekend ? '週末特別日' : '平日營業中',
    notice: weekend
      ? '週末茶舖特別活動入口已就緒，平日主線照常營業！'
      : '平日正常營業中，週六、日將開啟週末特別活動。',
  };
}

/**
 * Sole entry point for feature gating across all downstream task packs (§4.3).
 * When `band === null` (legacy in-progress day before band selection), falls back to 'normal'.
 */
export function featureGate(band: DifficultyBand | null, feature: FeatureId): boolean {
  const effectiveBand: DifficultyBand = band ?? 'normal';
  return Boolean(SEASON_TUNING.featureGateMatrix[effectiveBand]?.[feature]);
}

/**
 * Shared ledger key for gacha currency/pity and leaderboard partitioning (§3.4).
 */
export function ledgerKey(seasonId: string, band: DifficultyBand): string {
  return `${seasonId}:${band}`;
}

export function createEmptySeasonStats(): SeasonStats {
  return {
    daysCleared: 0,
    clearedDays: [],
    bestScoreByTier: {},
    runsPlayed: 0,
  };
}

export function cloneSeasonStats(stats: SeasonStats): SeasonStats {
  return {
    daysCleared: Math.max(0, Math.floor(stats.daysCleared || 0)),
    clearedDays: Array.isArray(stats.clearedDays)
      ? stats.clearedDays.filter((d) => typeof d === 'number' && Number.isFinite(d))
      : [],
    bestScoreByTier: { ...(stats.bestScoreByTier ?? {}) },
    runsPlayed: Math.max(0, Math.floor(stats.runsPlayed || 0)),
  };
}

export function createInitialSeasonState(
  now?: Date | number,
  suggestedTier: number = SEASON_TUNING.defaultTierByBand.normal
): SeasonState {
  const date = toDate(now);
  return {
    seasonId: currentSeasonId(date),
    band: null,
    bandLockedAt: null,
    selectedTier: suggestedTier,
    seasonStats: createEmptySeasonStats(),
    lastSeasonSummary: null,
    lastSeenAt: date.toISOString(),
  };
}

/**
 * Recommend a starting band for highlight stamp (never auto-selected, §3.3 & U8).
 */
export function recommendBandForPlayer(params: {
  savedTier?: number | null;
  highestClearDay?: number;
}): DifficultyBand {
  if (typeof params.savedTier === 'number') {
    const byTier = bandForTier(params.savedTier);
    if (byTier) return byTier;
  }
  const clearDay = params.highestClearDay ?? 0;
  if (clearDay >= SEASON_TUNING.recommendedBandThresholds.expertAtOrAboveClearDay) {
    return 'expert';
  }
  if (clearDay < SEASON_TUNING.recommendedBandThresholds.noviceBelowClearDay) {
    return 'novice';
  }
  return 'normal';
}

/**
 * Normalize & validate a persisted SeasonState without crashing or wiping saves.
 * Out-of-range selectedTier is snapped back to the band's lower bound (§4.6).
 */
export function normalizeSeasonState(raw: unknown, now?: Date | number): SeasonState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SeasonState>;
  if (typeof r.seasonId !== 'string' || !/^\d{4}-\d{2}$/.test(r.seasonId)) return null;

  const date = toDate(now);
  const band: DifficultyBand | null = isDifficultyBand(r.band) ? r.band : null;
  const bandLockedAt =
    band && typeof r.bandLockedAt === 'string' && r.bandLockedAt.length > 0
      ? r.bandLockedAt
      : band
        ? date.toISOString()
        : null;

  const rawTier =
    typeof r.selectedTier === 'number' && Number.isFinite(r.selectedTier)
      ? Math.floor(r.selectedTier)
      : SEASON_TUNING.defaultTierByBand.normal;
  const selectedTier = band
    ? clampTierToBand(rawTier, band)
    : Math.min(8, Math.max(1, rawTier));

  const rawStats = r.seasonStats;
  const bestScoreByTier: Record<number, number> = {};
  if (rawStats?.bestScoreByTier && typeof rawStats.bestScoreByTier === 'object') {
    for (const [k, v] of Object.entries(rawStats.bestScoreByTier)) {
      const tierNum = Number(k);
      if (Number.isInteger(tierNum) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        bestScoreByTier[tierNum] = Math.floor(v);
      }
    }
  }
  const clearedDays = Array.isArray(rawStats?.clearedDays)
    ? Array.from(
        new Set(
          rawStats.clearedDays.filter((d): d is number => typeof d === 'number' && Number.isFinite(d))
        )
      )
    : [];
  const daysCleared = Math.max(
    clearedDays.length,
    typeof rawStats?.daysCleared === 'number' && Number.isFinite(rawStats.daysCleared)
      ? Math.max(0, Math.floor(rawStats.daysCleared))
      : 0
  );
  const runsPlayed =
    typeof rawStats?.runsPlayed === 'number' && Number.isFinite(rawStats.runsPlayed)
      ? Math.max(0, Math.floor(rawStats.runsPlayed))
      : 0;

  let lastSeasonSummary: SeasonSummary | null = null;
  if (r.lastSeasonSummary && typeof r.lastSeasonSummary === 'object') {
    const ls = r.lastSeasonSummary as Partial<SeasonSummary>;
    if (
      typeof ls.seasonId === 'string' &&
      /^\d{4}-\d{2}$/.test(ls.seasonId) &&
      isDifficultyBand(ls.band) &&
      ls.stats &&
      typeof ls.stats === 'object'
    ) {
      lastSeasonSummary = {
        seasonId: ls.seasonId,
        band: ls.band,
        stats: cloneSeasonStats(ls.stats as SeasonStats),
        settledAt: typeof ls.settledAt === 'string' ? ls.settledAt : date.toISOString(),
      };
    }
  }

  const lastSeenAt =
    typeof r.lastSeenAt === 'string' && !Number.isNaN(Date.parse(r.lastSeenAt))
      ? r.lastSeenAt
      : date.toISOString();

  return {
    seasonId: r.seasonId,
    band,
    bandLockedAt,
    selectedTier,
    seasonStats: {
      daysCleared,
      clearedDays,
      bestScoreByTier,
      runsPlayed,
    },
    lastSeasonSummary,
    lastSeenAt,
  };
}

/**
 * Lock a band for the current season. Rejects if already locked in the current season (§4.2).
 */
export function lockSeasonBand(
  season: SeasonState,
  band: DifficultyBand,
  now?: Date | number
): { season: SeasonState; locked: boolean } {
  if (season.band !== null) {
    return { season, locked: false };
  }
  const date = toDate(now);
  const iso = date.toISOString();
  const nextTier = isTierAllowed(band, season.selectedTier)
    ? season.selectedTier
    : SEASON_TUNING.defaultTierByBand[band];
  const nextLastSeen = iso > season.lastSeenAt ? iso : season.lastSeenAt;
  return {
    locked: true,
    season: {
      ...season,
      band,
      bandLockedAt: iso,
      selectedTier: nextTier,
      lastSeenAt: nextLastSeen,
    },
  };
}

export interface EnsureSeasonResult {
  season: SeasonState;
  settledSummary: SeasonSummary | null;
  changed: boolean;
}

/**
 * Idempotent season rollover & clock-rollback guard (§4.1, §4.4, §4.6).
 * Shared across App boot, before starting a day, and after closing settlement.
 */
export function ensureSeasonCurrent(
  season: SeasonState,
  now?: Date | number,
  options?: { isDayInProgress?: boolean }
): EnsureSeasonResult {
  const date = toDate(now);
  const iso = date.toISOString();
  const nowSeasonId = currentSeasonId(date);
  const monotonicLastSeen = iso > season.lastSeenAt ? iso : season.lastSeenAt;

  // Clock rollback guard (§4.6): never settle or unlock when clock moves backward
  if (nowSeasonId < season.seasonId) {
    if (monotonicLastSeen === season.lastSeenAt) {
      return { season, settledSummary: null, changed: false };
    }
    return {
      season: { ...season, lastSeenAt: monotonicLastSeen },
      settledSummary: null,
      changed: true,
    };
  }

  // Same season month: idempotent, only advance lastSeenAt monotonically
  if (nowSeasonId === season.seasonId) {
    if (monotonicLastSeen === season.lastSeenAt) {
      return { season, settledSummary: null, changed: false };
    }
    return {
      season: { ...season, lastSeenAt: monotonicLastSeen },
      settledSummary: null,
      changed: true,
    };
  }

  // Month rolled over (nowSeasonId > season.seasonId)
  // If a day is actively in progress, defer settlement until day ends (§4.6)
  if (options?.isDayInProgress) {
    return {
      season: { ...season, lastSeenAt: monotonicLastSeen },
      settledSummary: null,
      changed: monotonicLastSeen !== season.lastSeenAt,
    };
  }

  // Archive ONLY the stored season if band was locked; never generate empty summaries for skipped months (§4.4)
  const settledSummary: SeasonSummary | null =
    season.band !== null
      ? {
          seasonId: season.seasonId,
          band: season.band,
          stats: cloneSeasonStats(season.seasonStats),
          settledAt: iso,
        }
      : null;

  return {
    changed: true,
    settledSummary,
    season: {
      seasonId: nowSeasonId,
      band: null,
      bandLockedAt: null,
      selectedTier: season.selectedTier, // retained only as recommendation hint
      seasonStats: createEmptySeasonStats(),
      lastSeasonSummary: settledSummary ?? season.lastSeasonSummary,
      lastSeenAt: monotonicLastSeen,
    },
  };
}

/**
 * Increment runsPlayed when starting a day (§4.4).
 */
export function recordSeasonRunStart(season: SeasonState): SeasonState {
  return {
    ...season,
    seasonStats: {
      ...cloneSeasonStats(season.seasonStats),
      runsPlayed: season.seasonStats.runsPlayed + 1,
    },
  };
}

/**
 * Record day settlement stats into seasonStats (§4.4):
 * - bestScoreByTier[tierAtDayStart] takes max
 * - daysCleared increments ONLY on first clear of a given Day within this season
 */
export function recordSeasonDaySettle(
  season: SeasonState,
  params: { day: number; won: boolean; stageScore: number; tierAtDayStart: number }
): SeasonState {
  const stats = cloneSeasonStats(season.seasonStats);
  const prevBest = stats.bestScoreByTier[params.tierAtDayStart] ?? 0;
  stats.bestScoreByTier[params.tierAtDayStart] = Math.max(
    prevBest,
    Math.max(0, Math.floor(params.stageScore))
  );

  const clearedSet = new Set(stats.clearedDays ?? []);
  if (params.won && !clearedSet.has(params.day)) {
    clearedSet.add(params.day);
    stats.clearedDays = Array.from(clearedSet).sort((a, b) => a - b);
    stats.daysCleared = Math.max(stats.daysCleared + 1, stats.clearedDays.length);
  }

  return {
    ...season,
    seasonStats: stats,
  };
}

/**
 * Migrate legacy meta (no `season` field) to SeasonState with `band: null` (§3.3).
 * Never auto-locks legacy players into a band; preserves legacy selectedTier as recommendation hint.
 */
export function migrateLegacySeason(params: {
  rawSeason?: unknown;
  legacySelectedTier?: number;
  highestClearDay?: number;
  now?: Date | number;
}): SeasonState {
  const normalized = normalizeSeasonState(params.rawSeason, params.now);
  if (normalized) return normalized;

  const suggestedTier =
    typeof params.legacySelectedTier === 'number' &&
    Number.isInteger(params.legacySelectedTier) &&
    params.legacySelectedTier >= 1 &&
    params.legacySelectedTier <= 8
      ? params.legacySelectedTier
      : SEASON_TUNING.defaultTierByBand[
          recommendBandForPlayer({
            savedTier: null,
            highestClearDay: params.highestClearDay,
          })
        ];

  return createInitialSeasonState(params.now, suggestedTier);
}
