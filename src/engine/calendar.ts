import { SEASON_TUNING } from '../data';
import type { CalendarState, WeekendId } from '../types/weekend';
import { getNow } from './season';

const WEEKDAY_SHORT_TO_INDEX: Record<string, 0 | 1 | 2 | 3 | 4 | 5 | 6> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/** Reference epoch Saturday ('2026-12-19', first run of evt_dandan_market). */
export const WEEKEND_EPOCH_SATURDAY: WeekendId = '2026-12-19';

interface TaipeiParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

function toDate(now?: Date | number): Date {
  if (now instanceof Date) return new Date(now.getTime());
  if (typeof now === 'number' && Number.isFinite(now)) return new Date(now);
  return getNow();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getTaipeiParts(date: Date): TaipeiParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: SEASON_TUNING.seasonTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const parts = formatter.formatToParts(date);
  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  let hour = date.getUTCHours();
  let minute = date.getUTCMinutes();
  let second = date.getUTCSeconds();
  let weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6 = date.getUTCDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;

  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'second') second = Number(p.value);
    else if (p.type === 'weekday' && p.value in WEEKDAY_SHORT_TO_INDEX) {
      weekday = WEEKDAY_SHORT_TO_INDEX[p.value];
    }
  }
  return { year, month, day, hour, minute, second, weekday };
}

function formatUtcYmd(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function parseYmdToUtcMs(ymd: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return Date.UTC(2026, 11, 19);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/**
 * Strictly validate a real calendar YYYY-MM-DD date (rejects impossible dates like '2026-99-99' or '2026-02-30').
 */
export function isValidYmdDate(ymd: unknown): ymd is string {
  if (typeof ymd !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Strictly validate that a WeekendId is a real calendar Saturday (YYYY-MM-DD).
 */
export function isWeekendSaturdayId(ymd: unknown): ymd is WeekendId {
  if (!isValidYmdDate(ymd)) return false;
  return new Date(parseYmdToUtcMs(ymd)).getUTCDay() === 6;
}

/**
 * Strictly validate that `dateTaipei` is a real Sat/Sun calendar date belonging to `weekendId`
 * (either the Saturday `weekendId` itself or its immediately following Sunday).
 */
export function isDateInWeekend(dateTaipei: unknown, weekendId: unknown): boolean {
  if (!isValidYmdDate(dateTaipei) || !isWeekendSaturdayId(weekendId)) return false;
  return dateTaipei === weekendId || dateTaipei === addDaysToYmd(weekendId, 1);
}

export function addDaysToYmd(ymd: string, deltaDays: number): string {
  return formatUtcYmd(parseYmdToUtcMs(ymd) + deltaDays * 86_400_000);
}

export function addWeeksToWeekendId(weekendId: WeekendId, deltaWeeks: number): WeekendId {
  return addDaysToYmd(weekendId, deltaWeeks * 7);
}

/**
 * Deterministic integer week offset from WEEKEND_EPOCH_SATURDAY (0 = 2026-12-19).
 */
export function getWeekendWeekOffset(weekendId: WeekendId): number {
  const diffDays = Math.round(
    (parseYmdToUtcMs(weekendId) - parseYmdToUtcMs(WEEKEND_EPOCH_SATURDAY)) / 86_400_000
  );
  return Math.floor(diffDays / 7);
}

/**
 * Format Saturday..Sunday range for UI display (e.g. '12/19（六）–12/20（日）').
 */
export function formatWeekendRangeLabel(weekendId: WeekendId): string {
  const satMs = parseYmdToUtcMs(weekendId);
  const sunMs = satMs + 86_400_000;
  const sat = new Date(satMs);
  const sun = new Date(sunMs);
  return `${sat.getUTCMonth() + 1}/${sat.getUTCDate()}（六）–${sun.getUTCMonth() + 1}/${sun.getUTCDate()}（日）`;
}

/**
 * Pure calendar state in Asia/Taipei, independent of device timezone (§3).
 * - Weekend window: Saturday 00:00:00 <= t < Monday 00:00:00 (Asia/Taipei).
 * - `weekendId`: the Saturday ('YYYY-MM-DD') of the current (if Sat/Sun) or most recent weekend.
 * - `nextWeekendId`: the Saturday of the current weekend (if Sat/Sun) or the upcoming Saturday (Mon..Fri).
 */
export function getCalendarState(now?: Date | number): CalendarState {
  const date = toDate(now);
  const p = getTaipeiParts(date);
  const dateTaipei = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
  const nowTaipei = `${dateTaipei}T${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}+08:00`;
  const seasonId = `${p.year}-${pad2(p.month)}`;
  const isWeekend = p.weekday === 6 || p.weekday === 0;

  // Days since most recent Saturday: Sat=0, Sun=1, Mon=2, Tue=3, Wed=4, Thu=5, Fri=6
  const daysSinceSat = (p.weekday + 1) % 7;
  const weekendId = addDaysToYmd(dateTaipei, -daysSinceSat);

  // Days until next Saturday (0 on Sat/Sun, 1 on Fri, ..., 5 on Mon)
  const daysUntilWeekend = isWeekend ? 0 : 6 - p.weekday;
  const nextWeekendId = isWeekend ? weekendId : addDaysToYmd(dateTaipei, daysUntilWeekend);

  return {
    nowTaipei,
    dateTaipei,
    weekday: p.weekday,
    isWeekend,
    weekendId,
    nextWeekendId,
    daysUntilWeekend,
    seasonId,
  };
}

/**
 * Whether a given weekendId has already ended (Monday 00:00+ Taipei time after its Sunday).
 */
export function isWeekendFinished(weekendId: WeekendId, now?: Date | number): boolean {
  const cal = getCalendarState(now);
  // Monday after weekendId is weekendId + 2 days
  const mondayAfter = addDaysToYmd(weekendId, 2);
  return cal.dateTaipei >= mondayAfter;
}

/**
 * Count Monday–Friday weekdays in the Taipei calendar month of `seasonId` ('YYYY-MM').
 * Used to drive <22 business-day narrative schedule compression (§4.1 & §4.3).
 */
export function getWeekdaysInSeasonMonth(seasonId: string): number {
  const m = /^(\d{4})-(\d{2})$/.exec(seasonId.trim());
  if (!m) return 22;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return 22;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let weekdays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const wd = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    if (wd >= 1 && wd <= 5) weekdays++;
  }
  return weekdays;
}
