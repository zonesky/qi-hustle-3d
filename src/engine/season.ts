import {
  DEFAULT_LEGACY_BRACKET_ID,
  DIFFICULTY_BRACKETS_BY_ID,
  DIFFICULTY_TIERS,
  getDifficultyBracket,
  type DifficultyTierConfig,
} from '../data';
import type {
  DifficultyBracketId,
  SeasonRecord,
  WeekendStatus,
} from '../types/board';

export interface SeasonWindow {
  seasonId: string;
  year: number;
  month: number; // 1 ~ 12
  label: string;
  startedAt: number;
  endsAt: number;
  daysRemaining: number;
}

const WEEKDAY_LABELS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'] as const;

function toDate(now?: Date | number): Date {
  if (now instanceof Date) return new Date(now.getTime());
  if (typeof now === 'number' && Number.isFinite(now)) return new Date(now);
  return new Date();
}

export function isDifficultyBracketId(value: unknown): value is DifficultyBracketId {
  return value === 'novice' || value === 'normal' || value === 'elite';
}

/**
 * Compute the current monthly season window in local calendar time.
 * One calendar month = one season (1st 00:00:00.000 ~ last day 23:59:59.999).
 */
export function getSeasonWindow(now?: Date | number): SeasonWindow {
  const date = toDate(now);
  const year = date.getFullYear();
  const monthIndex = date.getMonth(); // 0-based
  const month = monthIndex + 1;
  const seasonId = `${year}-${String(month).padStart(2, '0')}`;
  const startedAt = new Date(year, monthIndex, 1, 0, 0, 0, 0).getTime();
  const lastDayDate = new Date(year, monthIndex + 1, 0, 23, 59, 59, 999);
  const endsAt = lastDayDate.getTime();
  const daysRemaining = Math.max(1, lastDayDate.getDate() - date.getDate() + 1);
  return {
    seasonId,
    year,
    month,
    label: `${year} 年 ${month} 月賽季`,
    startedAt,
    endsAt,
    daysRemaining,
  };
}

/**
 * Clamp a difficulty tier (1~8) strictly into the given bracket's allowed range.
 */
export function clampTierToBracket(tier: number, bracketId: DifficultyBracketId): number {
  const bracket = getDifficultyBracket(bracketId);
  const normalized = Number.isFinite(tier) ? Math.floor(tier) : bracket.defaultTier;
  return Math.min(bracket.maxTier, Math.max(bracket.minTier, normalized));
}

/**
 * Return the subset of DIFFICULTY_TIERS playable inside the given bracket.
 */
export function getAllowedTiersForBracket(bracketId: DifficultyBracketId): DifficultyTierConfig[] {
  const bracket = getDifficultyBracket(bracketId);
  return DIFFICULTY_TIERS.filter((t) => t.tier >= bracket.minTier && t.tier <= bracket.maxTier);
}

/**
 * Create a locked monthly SeasonRecord for the chosen bracket.
 */
export function createSeasonRecord(
  bracketId: DifficultyBracketId,
  now?: Date | number,
  preferredTier?: number
): SeasonRecord {
  const date = toDate(now);
  const windowInfo = getSeasonWindow(date);
  const bracket = DIFFICULTY_BRACKETS_BY_ID[bracketId] ?? DIFFICULTY_BRACKETS_BY_ID.normal;
  const selectedTier = clampTierToBracket(preferredTier ?? bracket.defaultTier, bracket.id);
  return {
    seasonId: windowInfo.seasonId,
    bracketId: bracket.id,
    tierRange: [bracket.minTier, bracket.maxTier],
    selectedTier,
    startedAt: windowInfo.startedAt,
    endsAt: windowInfo.endsAt,
    lockedAt: date.getTime(),
  };
}

/**
 * Check whether a persisted SeasonRecord is still active for the current month.
 */
export function isSeasonActive(
  season: SeasonRecord | null | undefined,
  now?: Date | number
): boolean {
  if (!season || !isDifficultyBracketId(season.bracketId)) return false;
  const current = getSeasonWindow(now);
  return season.seasonId === current.seasonId;
}

/**
 * Players can only pick or switch their bracket when no active season is locked
 * (first-time start or after the previous monthly season has settled).
 */
export function canSwitchBracket(
  season: SeasonRecord | null | undefined,
  now?: Date | number
): boolean {
  return !isSeasonActive(season, now);
}

/**
 * Validate and normalize a raw SeasonRecord loaded from storage.
 */
export function normalizeSeasonRecord(raw: unknown): SeasonRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SeasonRecord>;
  if (typeof r.seasonId !== 'string' || !/^\d{4}-\d{2}$/.test(r.seasonId)) return null;
  if (!isDifficultyBracketId(r.bracketId)) return null;
  const bracket = getDifficultyBracket(r.bracketId);
  const selectedTier = clampTierToBracket(r.selectedTier ?? bracket.defaultTier, bracket.id);
  const [yStr, mStr] = r.seasonId.split('-');
  const year = Number(yStr);
  const monthIndex = Number(mStr) - 1;
  const fallbackStart = new Date(year, monthIndex, 1, 0, 0, 0, 0).getTime();
  const fallbackEnd = new Date(year, monthIndex + 1, 0, 23, 59, 59, 999).getTime();
  return {
    seasonId: r.seasonId,
    bracketId: bracket.id,
    tierRange: [bracket.minTier, bracket.maxTier],
    selectedTier,
    startedAt:
      typeof r.startedAt === 'number' && Number.isFinite(r.startedAt)
        ? r.startedAt
        : fallbackStart,
    endsAt:
      typeof r.endsAt === 'number' && Number.isFinite(r.endsAt)
        ? r.endsAt
        : fallbackEnd,
    lockedAt:
      typeof r.lockedAt === 'number' && Number.isFinite(r.lockedAt)
        ? r.lockedAt
        : fallbackStart,
  };
}

/**
 * Migrate legacy saves (which lack a season record) to the default 'normal' bracket
 * for the current month so ongoing runs remain intact.
 */
export function migrateLegacySeason(params: {
  rawSeason?: unknown;
  hasLegacyData: boolean;
  legacySelectedTier?: number;
  now?: Date | number;
}): SeasonRecord | null {
  const normalized = normalizeSeasonRecord(params.rawSeason);
  if (normalized) return normalized;
  if (!params.hasLegacyData) return null;
  return createSeasonRecord(
    DEFAULT_LEGACY_BRACKET_ID,
    params.now,
    params.legacySelectedTier
  );
}

/**
 * Real-calendar weekend detection (Saturday = 6, Sunday = 0).
 * Weekdays run normal tea shop business; weekends open the holiday special entry shell.
 */
export function getWeekendStatus(now?: Date | number): WeekendStatus {
  const date = toDate(now);
  const dayOfWeek = date.getDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const dayLabel = WEEKDAY_LABELS[dayOfWeek] ?? '週一';
  return {
    isWeekend,
    dayOfWeek,
    dayLabel,
    modeLabel: isWeekend ? '週末公休特別日' : '平日營業中',
    notice: isWeekend
      ? '週末茶舖公休！特別玩法入口已開放，敬請期待任務包 6。'
      : '平日正常營業！週末（六、日）將開啟公休特別活動。',
  };
}
