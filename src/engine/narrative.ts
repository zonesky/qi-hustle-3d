import {
  BUSINESS_DAY_EPISODES,
  CHAPTERS,
  EPISODES_BY_ID,
  WEEKEND_CHAPTER_EPISODES,
} from '../data';
import type {
  DialogueLine,
  NarrativePlaceholderValues,
  NarrativeProgress,
  StoryChapter,
  StoryEpisode,
} from '../types/narrative';
import { getWeekdaysInSeasonMonth, isValidYmdDate } from './calendar';
import { currentSeasonId } from './season';

export const NARRATIVE_PROGRESS_VERSION = 1 as const;
export const MAX_BUSINESS_DAYS = 22;

/**
 * Compression order when a calendar month has fewer than 22 business days (§4.3).
 * Never compresses plant/payoff anchors (B1, B9, B14, B18, B20, B22).
 */
export const COMPRESSION_ORDER: ReadonlyArray<{ from: number; mergeInto: number }> = [
  { from: 3, mergeInto: 4 },
  { from: 8, mergeInto: 9 },
  { from: 12, mergeInto: 13 },
  { from: 17, mergeInto: 18 },
];

export const NON_COMPRESSIBLE_BUSINESS_DAYS: ReadonlySet<number> = new Set([
  1, 9, 14, 18, 20, 22,
]);

export function createDefaultNarrativeProgress(seasonId?: string): NarrativeProgress {
  return {
    version: NARRATIVE_PROGRESS_VERSION,
    seasonId: seasonId ?? currentSeasonId(),
    lastBusinessDayCompleted: 0,
    seenEpisodeIds: [],
    skippedEpisodeIds: [],
    unlockedClueIds: [],
    weekendSeen: {},
    claimedRewardEpisodeIds: [],
    deferredWeekendEpisodeIds: [],
    achievementPoints: 0,
    weekendAdvanceStartedDates: [],
    weekendStoryTriggeredDates: [],
    lastWeekendStoryTriggeredDate: null,
  };
}

function uniqueStrings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

/**
 * Migrate legacy or partial NarrativeProgress safely (§5.3 & U2).
 * - Never drops already unlocked clues (`unlockedClueIds` is append-only).
 * - Conservative default `lastBusinessDayCompleted = 0` when missing (never skips episodes).
 */
export function migrateNarrativeProgress(
  raw: unknown,
  options?: { seasonId?: string; legacyUnlockedClueIds?: string[] }
): NarrativeProgress {
  const fallbackSeasonId = options?.seasonId ?? currentSeasonId();
  const base = createDefaultNarrativeProgress(fallbackSeasonId);
  const legacyClues = uniqueStrings(options?.legacyUnlockedClueIds);

  if (!raw || typeof raw !== 'object') {
    return {
      ...base,
      unlockedClueIds: legacyClues,
    };
  }

  const obj = raw as Partial<NarrativeProgress>;
  const lastBusinessDayCompleted =
    typeof obj.lastBusinessDayCompleted === 'number' && Number.isFinite(obj.lastBusinessDayCompleted)
      ? Math.min(MAX_BUSINESS_DAYS, Math.max(0, Math.floor(obj.lastBusinessDayCompleted)))
      : 0;

  const weekendSeen: Record<string, string> = {};
  if (obj.weekendSeen && typeof obj.weekendSeen === 'object') {
    for (const [epId, sId] of Object.entries(obj.weekendSeen)) {
      if (typeof epId === 'string' && epId.length > 0 && typeof sId === 'string' && sId.length > 0) {
        weekendSeen[epId] = sId;
      }
    }
  }

  const unlockedClueIds = uniqueStrings([
    ...uniqueStrings(obj.unlockedClueIds),
    ...legacyClues,
  ]);

  const weekendAdvanceStartedDates = uniqueStrings(obj.weekendAdvanceStartedDates)
    .filter((d) => isValidYmdDate(d))
    .slice(-14);
  const rawLastTriggered = isValidYmdDate(obj.lastWeekendStoryTriggeredDate)
    ? obj.lastWeekendStoryTriggeredDate
    : null;
  const triggeredDatesPool = uniqueStrings([
    ...uniqueStrings(obj.weekendStoryTriggeredDates).filter((d) => isValidYmdDate(d)),
    ...(rawLastTriggered ? [rawLastTriggered] : []),
  ]);
  triggeredDatesPool.sort();
  const weekendStoryTriggeredDates = triggeredDatesPool.slice(-14);
  const lastWeekendStoryTriggeredDate =
    weekendStoryTriggeredDates.length > 0
      ? weekendStoryTriggeredDates[weekendStoryTriggeredDates.length - 1]
      : rawLastTriggered;

  return {
    version: NARRATIVE_PROGRESS_VERSION,
    seasonId: typeof obj.seasonId === 'string' && obj.seasonId.length > 0 ? obj.seasonId : fallbackSeasonId,
    lastBusinessDayCompleted,
    seenEpisodeIds: uniqueStrings(obj.seenEpisodeIds),
    skippedEpisodeIds: uniqueStrings(obj.skippedEpisodeIds),
    unlockedClueIds,
    weekendSeen,
    claimedRewardEpisodeIds: uniqueStrings(obj.claimedRewardEpisodeIds),
    deferredWeekendEpisodeIds: uniqueStrings(obj.deferredWeekendEpisodeIds),
    achievementPoints:
      typeof obj.achievementPoints === 'number' && Number.isFinite(obj.achievementPoints) && obj.achievementPoints >= 0
        ? Math.floor(obj.achievementPoints)
        : 0,
    weekendAdvanceStartedDates,
    weekendStoryTriggeredDates,
    lastWeekendStoryTriggeredDate,
  };
}

/**
 * Resolve effective business day for a StoryEpisode, supporting legacy `triggerCondition.day`.
 */
export function resolveEpisodeBusinessDay(episode: StoryEpisode): number | undefined {
  if (typeof episode.businessDay === 'number' && Number.isFinite(episode.businessDay)) {
    return episode.businessDay;
  }
  if (typeof episode.triggerCondition.day === 'number' && Number.isFinite(episode.triggerCondition.day)) {
    return episode.triggerCondition.day;
  }
  return undefined;
}

export function resolveEpisodeSlot(episode: StoryEpisode): 'intro' | 'clear' | 'weekend' {
  if (episode.slot) return episode.slot;
  if (episode.category === 'stage_clear') return 'clear';
  if (episode.category === 'weekend_gossip' || episode.category === 'weekend_date') return 'weekend';
  return 'intro';
}

export function getChapterForBusinessDay(businessDay: number): StoryChapter {
  const clamped = Math.min(MAX_BUSINESS_DAYS, Math.max(1, Math.floor(businessDay)));
  return (
    CHAPTERS.find((c) => clamped >= c.startBusinessDay && clamped <= c.endBusinessDay) ??
    CHAPTERS[CHAPTERS.length - 1]
  );
}

export interface EffectiveScheduleResult {
  totalSlots: number;
  businessDays: number[];
  compressedDays: Array<{ from: number; mergeInto: number }>;
}

/**
 * Compute active business days when a month has fewer than 22 weekdays (§4.1 & §4.3).
 * Always preserves non-compressible anchors and guarantees B22 lands on the final slot.
 */
export function getEffectiveBusinessDaySchedule(
  availableBusinessDays: number
): EffectiveScheduleResult {
  const count = Math.max(1, Math.floor(availableBusinessDays));
  const full = Array.from({ length: MAX_BUSINESS_DAYS }, (_, i) => i + 1);
  if (count >= MAX_BUSINESS_DAYS) {
    return {
      totalSlots: MAX_BUSINESS_DAYS,
      businessDays: full,
      compressedDays: [],
    };
  }

  const removeCount = MAX_BUSINESS_DAYS - count;
  const removed = new Set<number>();
  const compressedDays: Array<{ from: number; mergeInto: number }> = [];

  for (const step of COMPRESSION_ORDER) {
    if (compressedDays.length >= removeCount) break;
    if (NON_COMPRESSIBLE_BUSINESS_DAYS.has(step.from)) continue;
    removed.add(step.from);
    compressedDays.push(step);
  }

  // If still more days need compressing (e.g. unusually short month), compress remaining non-anchor days from middle out
  if (removed.size < removeCount) {
    for (let b = 2; b < MAX_BUSINESS_DAYS && removed.size < removeCount; b++) {
      if (removed.has(b) || NON_COMPRESSIBLE_BUSINESS_DAYS.has(b)) continue;
      removed.add(b);
      compressedDays.push({ from: b, mergeInto: Math.min(MAX_BUSINESS_DAYS, b + 1) });
    }
  }

  const businessDays = full.filter((b) => !removed.has(b));
  return {
    totalSlots: businessDays.length,
    businessDays,
    compressedDays,
  };
}

export function getEpisodeForBusinessDay(
  businessDay: number,
  slot: 'intro' | 'clear'
): StoryEpisode | undefined {
  return BUSINESS_DAY_EPISODES.find(
    (ep) => resolveEpisodeBusinessDay(ep) === businessDay && resolveEpisodeSlot(ep) === slot
  );
}

export function getWeekendChapterSlotEpisode(
  weekIndex: number,
  weekday: 6 | 0
): StoryEpisode | undefined {
  const clampedWeek = Math.min(5, Math.max(1, Math.floor(weekIndex)));
  return WEEKEND_CHAPTER_EPISODES.find(
    (ep) => ep.weekIndex === clampedWeek && ep.weekday === weekday
  );
}

/**
 * Derive weekIndex (1..5) from a Taipei YYYY-MM-DD date string.
 */
export function getWeekIndexOfMonth(dateTaipei: string): number {
  const m = /^\d{4}-\d{2}-(\d{2})$/.exec(dateTaipei);
  if (!m) return 1;
  const dayOfMonth = Number(m[1]);
  if (!Number.isFinite(dayOfMonth) || dayOfMonth < 1) return 1;
  return Math.min(5, Math.floor((dayOfMonth - 1) / 7) + 1);
}

export function formatTargetStones(value: number | string | undefined): string {
  if (value === undefined || value === null || value === '') return '十二萬';
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value)) return '十二萬';
  if (Math.round(value) === 120000) return '十二萬';
  return Math.round(value).toLocaleString('en-US');
}

export function interpolateDialogueText(
  text: string,
  values?: NarrativePlaceholderValues
): string {
  if (!values) return text;
  let result = text;
  if (result.includes('{targetStones}')) {
    result = result.replaceAll('{targetStones}', formatTargetStones(values.targetStones));
  }
  if (result.includes('{seasonLabel}')) {
    result = result.replaceAll('{seasonLabel}', values.seasonLabel ?? '');
  }
  return result;
}

export function arePrerequisitesMet(
  episode: StoryEpisode,
  progress: NarrativeProgress
): boolean {
  const prereq = episode.prerequisites;
  if (!prereq) return true;
  if (
    typeof prereq.businessDayCompleted === 'number' &&
    progress.lastBusinessDayCompleted < prereq.businessDayCompleted
  ) {
    return false;
  }
  if (
    prereq.clueUnlocked &&
    !progress.unlockedClueIds.includes(prereq.clueUnlocked)
  ) {
    return false;
  }
  if (
    prereq.episodeSeen &&
    !progress.seenEpisodeIds.includes(prereq.episodeSeen)
  ) {
    return false;
  }
  return true;
}

export interface ResolveEpisodesContext {
  seasonId: string;
  businessDay: number;
  phase: 'dayStart' | 'dayCleared' | 'weekendLogin';
  weekday: number;
  weekIndex: number;
  progress: NarrativeProgress;
  /** Taipei calendar date ('YYYY-MM-DD') for same-day advance deferral & max-1/day gating. */
  dateTaipei?: string;
  /** Optional weekday count override for <22 day compression schedule (defaults to calendar weekdays of `seasonId`). */
  availableBusinessDays?: number;
  /** Per 2026-12-15 revised Spec: if player started a weekend advance run today, defer today's gossip/date episode to rerun pool. */
  hasPlayedAdvanceToday?: boolean;
  onPrerequisiteSkip?: (episode: StoryEpisode) => void;
}

export interface ResolveEpisodesDetailedResult {
  episodes: StoryEpisode[];
  deferredEpisodeIds: string[];
}

/**
 * Curated player-visible <= 35-char recap lines for standard compressible business days (§4.3).
 * Strictly obeys worldview_rules.json (<= 35 chars, zero classical Chinese, locked gender pronouns).
 */
const COMPRESSED_RECAP_LINES: Record<number, DialogueLine> = {
  3: {
    speakerId: 'bobo',
    expression: 'sparkle',
    bubble: 'heart',
    text: '【前情濃縮】昨天旦旦拿黑卡來喝茶，還把小店列進貴婦名單第一名！',
    cameraFocus: 'counter',
  },
  8: {
    speakerId: 'bobo',
    expression: 'crying',
    bubble: 'sweat',
    text: '【前情濃縮】昨天劍仙壓低帽子來買茶，還塞靈石求我們別講他假髮！',
    cameraFocus: 'counter',
  },
  12: {
    speakerId: 'ahong',
    expression: 'sparkle',
    bubble: 'heart',
    text: '【前情濃縮】昨天丹尼串聯街坊小託付，靠人情味讓小店巷口又熱鬧了！',
    cameraFocus: 'counter',
  },
  17: {
    speakerId: 'ahong',
    expression: 'sparkle',
    bubble: 'heart',
    text: '【前情濃縮】昨天連鎖店想挖角波波，她直接退名片說要跟小店拚到底！',
    cameraFocus: 'counter',
  },
};

function buildCompressedRecapLine(fromBusinessDay: number): DialogueLine {
  const curated = COMPRESSED_RECAP_LINES[fromBusinessDay];
  if (curated) return { ...curated };
  const fromIntro = getEpisodeForBusinessDay(fromBusinessDay, 'intro');
  const rawTitle = fromIntro?.title ?? `第${fromBusinessDay}日`;
  const prefix = '【前情濃縮】昨天剛忙完「';
  const suffix = '」，今天繼續拚！';
  const maxTitleLen = Math.max(1, 35 - prefix.length - suffix.length);
  const clippedTitle =
    rawTitle.length > maxTitleLen ? `${rawTitle.slice(0, maxTitleLen - 1)}…` : rawTitle;
  return {
    speakerId: 'bobo',
    expression: 'sparkle',
    bubble: 'exclamation',
    text: `${prefix}${clippedTitle}${suffix}`,
    cameraFocus: 'counter',
  };
}

/**
 * Prepend player-visible <= 35-char compressed recap lines onto the target intro episode
 * without mutating static episode data (§4.3).
 */
function withCompressedRecapLines(
  episode: StoryEpisode,
  businessDay: number,
  availableBusinessDays: number
): StoryEpisode {
  const sched = getEffectiveBusinessDaySchedule(availableBusinessDays);
  const mergedFrom = sched.compressedDays.filter((c) => c.mergeInto === businessDay);
  if (mergedFrom.length === 0) return episode;

  const recapLines = mergedFrom.map((item) => buildCompressedRecapLine(item.from));
  return {
    ...episode,
    lines: [...recapLines, ...episode.lines],
  };
}

/**
 * Resolve which episodes to play for a given phase (2026-12-15 revised Spec):
 * - Always returns at most 1 episode to prevent back-to-back dialogue spam.
 * - `dayStart` / `dayCleared`: shared mainline path for BOTH weekdays and weekend mainline advance runs.
 *   Applies <22 business-day schedule compression summary merging on `dayStart`.
 * - `weekendLogin`:
 *   - Requires B1 completed (`lastBusinessDayCompleted >= 1`).
 *   - Enforces at most 1 auto-triggered weekend story per Taipei calendar day (`lastWeekendStoryTriggeredDate`).
 *   - If `hasPlayedAdvanceToday` is true (or `dateTaipei` is in `weekendAdvanceStartedDates`), returns [] and
 *     puts today's weekend episode into `deferredEpisodeIds` (win, lose, or abandon all defer).
 *   - Otherwise returns this week's Sat (`weekend_gossip`) / Sun (`weekend_date`) episode if unseen;
 *     if already seen, falls back to oldest unseen episode from the rerun pool (`deferredWeekendEpisodeIds` first,
 *     then remaining unseen weekend chapter episodes); if all seen, returns [].
 */
export function resolveEpisodesDetailed(
  ctx: ResolveEpisodesContext
): ResolveEpisodesDetailedResult {
  const {
    seasonId,
    businessDay,
    phase,
    weekday,
    weekIndex,
    progress,
    dateTaipei,
    availableBusinessDays,
    hasPlayedAdvanceToday,
    onPrerequisiteSkip,
  } = ctx;

  if (phase === 'dayStart' || phase === 'dayCleared') {
    const slot = phase === 'dayStart' ? 'intro' : 'clear';
    const rawEp = getEpisodeForBusinessDay(businessDay, slot);
    if (!rawEp) return { episodes: [], deferredEpisodeIds: [] };
    if (progress.seenEpisodeIds.includes(rawEp.id)) {
      return { episodes: [], deferredEpisodeIds: [] };
    }
    if (!arePrerequisitesMet(rawEp, progress)) {
      onPrerequisiteSkip?.(rawEp);
      return { episodes: [], deferredEpisodeIds: [] };
    }
    const effectiveAvailable = availableBusinessDays ?? getWeekdaysInSeasonMonth(seasonId);
    const ep =
      slot === 'intro'
        ? withCompressedRecapLines(rawEp, businessDay, effectiveAvailable)
        : rawEp;
    return { episodes: [ep], deferredEpisodeIds: [] };
  }

  // phase === 'weekendLogin'
  const isSatOrSun = weekday === 6 || weekday === 0;
  if (!isSatOrSun) return { episodes: [], deferredEpisodeIds: [] };

  // Spec gate: must have completed B1 before triggering weekend chapters
  if (progress.lastBusinessDayCompleted < 1) {
    return { episodes: [], deferredEpisodeIds: [] };
  }

  const scheduled = getWeekendChapterSlotEpisode(weekIndex, weekday as 6 | 0);
  const startedAdvanceToday = Boolean(
    hasPlayedAdvanceToday ||
      (dateTaipei && progress.weekendAdvanceStartedDates?.includes(dateTaipei))
  );

  if (startedAdvanceToday) {
    const deferred: string[] = [];
    if (scheduled && !progress.seenEpisodeIds.includes(scheduled.id)) {
      deferred.push(scheduled.id);
    }
    return { episodes: [], deferredEpisodeIds: deferred };
  }

  // Spec gate: at most 1 auto-triggered weekend story per Taipei calendar day (clock-rollback idempotent)
  if (
    dateTaipei &&
    (progress.weekendStoryTriggeredDates?.includes(dateTaipei) ||
      progress.lastWeekendStoryTriggeredDate === dateTaipei ||
      (progress.lastWeekendStoryTriggeredDate != null &&
        progress.lastWeekendStoryTriggeredDate >= dateTaipei))
  ) {
    return { episodes: [], deferredEpisodeIds: [] };
  }

  // 1) Try today's scheduled episode first if unseen and prereqs met
  if (scheduled && !progress.seenEpisodeIds.includes(scheduled.id)) {
    if (arePrerequisitesMet(scheduled, progress)) {
      return { episodes: [scheduled], deferredEpisodeIds: [] };
    }
    onPrerequisiteSkip?.(scheduled);
  }

  // 2) Rerun pool: deferred episodes first (oldest first)
  for (const deferredId of progress.deferredWeekendEpisodeIds) {
    if (progress.seenEpisodeIds.includes(deferredId)) continue;
    const ep = EPISODES_BY_ID[deferredId];
    if (!ep) continue;
    if (!arePrerequisitesMet(ep, progress)) {
      onPrerequisiteSkip?.(ep);
      continue;
    }
    return { episodes: [ep], deferredEpisodeIds: [] };
  }

  // 3) Remaining unseen weekend chapter episodes (oldest weekIndex first, Sat before Sun)
  const orderedPool = [...WEEKEND_CHAPTER_EPISODES].sort((a, b) => {
    const weekDiff = (a.weekIndex ?? 0) - (b.weekIndex ?? 0);
    if (weekDiff !== 0) return weekDiff;
    const dayRank = (w?: number) => (w === 6 ? 0 : 1);
    return dayRank(a.weekday) - dayRank(b.weekday);
  });

  for (const ep of orderedPool) {
    if (progress.seenEpisodeIds.includes(ep.id)) continue;
    if (!arePrerequisitesMet(ep, progress)) {
      onPrerequisiteSkip?.(ep);
      continue;
    }
    return { episodes: [ep], deferredEpisodeIds: [] };
  }

  return { episodes: [], deferredEpisodeIds: [] };
}

/**
 * Spec §5.5 signature helper returning at most 1 StoryEpisode.
 */
export function resolveEpisodesToPlay(ctx: ResolveEpisodesContext): StoryEpisode[] {
  return resolveEpisodesDetailed(ctx).episodes;
}

/**
 * Defer a weekend gossip/date episode into the rerun pool (idempotent).
 */
export function deferWeekendEpisode(
  progress: NarrativeProgress,
  episodeId: string
): NarrativeProgress {
  if (!episodeId || progress.seenEpisodeIds.includes(episodeId)) return progress;
  if (progress.deferredWeekendEpisodeIds.includes(episodeId)) return progress;
  return {
    ...progress,
    deferredWeekendEpisodeIds: [...progress.deferredWeekendEpisodeIds, episodeId],
  };
}

/**
 * Record that a weekend mainline advance run was started on `dateTaipei` (YYYY-MM-DD).
 * Starting an advance run defers that day's gossip/date episode regardless of win/lose/abandon.
 */
export function markWeekendAdvanceStarted(
  progress: NarrativeProgress,
  dateTaipei: string
): NarrativeProgress {
  if (!isValidYmdDate(dateTaipei)) return progress;
  const existing = progress.weekendAdvanceStartedDates ?? [];
  if (existing.includes(dateTaipei)) return progress;
  return {
    ...progress,
    weekendAdvanceStartedDates: [...existing, dateTaipei].slice(-14),
  };
}

/**
 * Record that a weekend chapter story was auto-triggered on `dateTaipei` (enforces max 1/day).
 */
export function markWeekendStoryTriggeredToday(
  progress: NarrativeProgress,
  dateTaipei: string
): NarrativeProgress {
  if (!isValidYmdDate(dateTaipei)) return progress;
  const existing = uniqueStrings([
    ...(progress.weekendStoryTriggeredDates ?? []),
    ...(isValidYmdDate(progress.lastWeekendStoryTriggeredDate)
      ? [progress.lastWeekendStoryTriggeredDate]
      : []),
  ]);
  const alreadyRecorded = existing.includes(dateTaipei);
  const nextDates = alreadyRecorded ? existing : [...existing, dateTaipei].sort().slice(-14);
  const nextLast =
    progress.lastWeekendStoryTriggeredDate && progress.lastWeekendStoryTriggeredDate > dateTaipei
      ? progress.lastWeekendStoryTriggeredDate
      : dateTaipei;
  if (
    alreadyRecorded &&
    progress.lastWeekendStoryTriggeredDate === nextLast &&
    (progress.weekendStoryTriggeredDates?.length ?? 0) === nextDates.length
  ) {
    return progress;
  }
  return {
    ...progress,
    weekendStoryTriggeredDates: nextDates,
    lastWeekendStoryTriggeredDate: nextLast,
  };
}

export interface ApplyEpisodeCompletionResult {
  progress: NarrativeProgress;
  achievementPointsGained: number;
  unlockedClueId: string | null;
  unlockedRecipeId: string | null;
  newlyMarkedFirstViewWeekend: boolean;
}

/**
 * Apply episode completion or skip idempotently (§5.3 & §7).
 * - Replay (`fromArchive: true`): clears `skippedEpisodeIds` if previously skipped, never grants rewards or mutates businessDay progress.
 * - Skip (`skipped: true`): marks progress & grants rewards just like normal completion, and records id in `skippedEpisodeIds` so Codex shows 「未讀」.
 */
export function applyEpisodeCompletion(
  progress: NarrativeProgress,
  episode: StoryEpisode,
  options?: { seasonId?: string; skipped?: boolean; fromArchive?: boolean }
): ApplyEpisodeCompletionResult {
  const seasonId = options?.seasonId ?? progress.seasonId ?? currentSeasonId();
  const skipped = Boolean(options?.skipped);
  const fromArchive = Boolean(options?.fromArchive);

  if (fromArchive) {
    // Reading from Codex clears the "未讀" badge if it was previously skipped
    const nextSkipped = skipped
      ? progress.skippedEpisodeIds
      : progress.skippedEpisodeIds.filter((id) => id !== episode.id);
    return {
      progress:
        nextSkipped.length === progress.skippedEpisodeIds.length
          ? progress
          : { ...progress, skippedEpisodeIds: nextSkipped },
      achievementPointsGained: 0,
      unlockedClueId: null,
      unlockedRecipeId: null,
      newlyMarkedFirstViewWeekend: false,
    };
  }

  const seenEpisodeIds = progress.seenEpisodeIds.includes(episode.id)
    ? progress.seenEpisodeIds
    : [...progress.seenEpisodeIds, episode.id];

  const skippedEpisodeIds = skipped
    ? progress.skippedEpisodeIds.includes(episode.id)
      ? progress.skippedEpisodeIds
      : [...progress.skippedEpisodeIds, episode.id]
    : progress.skippedEpisodeIds.filter((id) => id !== episode.id);

  const alreadyClaimed = progress.claimedRewardEpisodeIds.includes(episode.id);
  const claimedRewardEpisodeIds = alreadyClaimed
    ? progress.claimedRewardEpisodeIds
    : [...progress.claimedRewardEpisodeIds, episode.id];

  let achievementPointsGained = 0;
  let unlockedClueId: string | null = null;
  let unlockedRecipeId: string | null = null;
  let unlockedClueIds = progress.unlockedClueIds;

  if (!alreadyClaimed && episode.rewards) {
    if (
      typeof episode.rewards.achievementPoints === 'number' &&
      Number.isFinite(episode.rewards.achievementPoints) &&
      episode.rewards.achievementPoints > 0
    ) {
      achievementPointsGained = Math.floor(episode.rewards.achievementPoints);
    }
    if (episode.rewards.unlockClueId) {
      unlockedClueId = episode.rewards.unlockClueId;
      if (!unlockedClueIds.includes(unlockedClueId)) {
        unlockedClueIds = [...unlockedClueIds, unlockedClueId];
      }
    }
    if (episode.rewards.unlockRecipeId) {
      unlockedRecipeId = episode.rewards.unlockRecipeId;
    }
  }

  const slot = resolveEpisodeSlot(episode);
  const epBDay = resolveEpisodeBusinessDay(episode);
  const lastBusinessDayCompleted =
    slot === 'clear' && typeof epBDay === 'number'
      ? Math.max(progress.lastBusinessDayCompleted, Math.min(MAX_BUSINESS_DAYS, epBDay))
      : progress.lastBusinessDayCompleted;

  const isWeekendEp = episode.category === 'weekend_gossip' || episode.category === 'weekend_date';
  let weekendSeen = progress.weekendSeen;
  let newlyMarkedFirstViewWeekend = false;
  if (isWeekendEp && !progress.weekendSeen[episode.id]) {
    weekendSeen = { ...progress.weekendSeen, [episode.id]: seasonId };
    newlyMarkedFirstViewWeekend = true;
  }

  const deferredWeekendEpisodeIds = isWeekendEp
    ? progress.deferredWeekendEpisodeIds.filter((id) => id !== episode.id)
    : progress.deferredWeekendEpisodeIds;

  return {
    progress: {
      ...progress,
      seasonId,
      lastBusinessDayCompleted,
      seenEpisodeIds,
      skippedEpisodeIds,
      unlockedClueIds,
      weekendSeen,
      claimedRewardEpisodeIds,
      deferredWeekendEpisodeIds,
      achievementPoints: progress.achievementPoints + achievementPointsGained,
    },
    achievementPointsGained,
    unlockedClueId,
    unlockedRecipeId,
    newlyMarkedFirstViewWeekend,
  };
}

/**
 * Determine the next active business day (1..22) to play for narrative purposes,
 * respecting <22 weekday schedule compression when applicable (§4.1 & §4.3).
 * Never exceeds MAX_BUSINESS_DAYS (22).
 */
export function getNextBusinessDayToPlay(
  progress: NarrativeProgress,
  availableBusinessDays?: number
): number {
  const effectiveAvailable =
    availableBusinessDays ?? getWeekdaysInSeasonMonth(progress.seasonId);
  const sched = getEffectiveBusinessDaySchedule(effectiveAvailable);
  const next = sched.businessDays.find((b) => b > progress.lastBusinessDayCompleted);
  return next ?? MAX_BUSINESS_DAYS;
}
