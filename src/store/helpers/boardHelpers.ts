import type {
  BoardCell,
  CustomerOrder,
  LicenseId,
  NeighborhoodErrand,
  StarterId,
} from '../../types/board';
import type { NarrativeProgress, StoryEpisode } from '../../types/narrative';
import type { ActiveCupSession } from '../../types/weekend';
import {
  SPAWNERS_BY_ID,
  getStageForDay,
  resolveLicenseModifiers,
} from '../../data';
import {
  currentSeasonId,
  detectSoftlock,
  findValidMerges,
  getCalendarState,
  getNextBusinessDayToPlay,
  getNow,
  getWeekIndexOfMonth,
  getWeekdaysInSeasonMonth,
  resolveEpisodesToPlay,
  triggerAhongFlipTable,
} from '../../engine';
import type { GameStoreState } from '../types';
import { generateRunId } from '../persistence/metaStorage';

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


export function isWeekendGoldTrackedMode(mode: GameStoreState['activeRunMode']): boolean {
  return mode === 'weekend_practice' || mode === 'weekend_advance';
}

/**
 * S4/T1: Route in-run repeatable gold gains (street events, errands, recycle, etc.)
 * into weekendRepeatableGoldThisRun during weekend_practice & weekend_advance so daily cap,
 * advance win-only rules, and parked-run restore behave consistently.
 */
export function applyInRunRepeatableGold(
  state: Pick<GameStoreState, 'activeRunMode' | 'shopGold' | 'weekendRepeatableGoldThisRun'>,
  goldGain: number
): { shopGold: number; weekendRepeatableGoldThisRun: number } {
  const safeGain = Math.max(0, Math.floor(goldGain));
  if (isWeekendGoldTrackedMode(state.activeRunMode)) {
    return {
      shopGold: state.shopGold,
      weekendRepeatableGoldThisRun: (state.weekendRepeatableGoldThisRun ?? 0) + safeGain,
    };
  }
  return {
    shopGold: state.shopGold + safeGain,
    weekendRepeatableGoldThisRun: state.weekendRepeatableGoldThisRun ?? 0,
  };
}

/**
 * B1: Clean empty-board patch used after a weekend run settles when no parked main run exists,
 * guaranteeing the settled weekend board cannot be continued or settled into main leaderboard.
 */
export function buildClearedBoardPatch(): Partial<GameStoreState> {
  return {
    activeRunMode: 'main',
    activeWeekendId: null,
    activeWeekendEventId: null,
    practiceStartDateTaipei: null,
    advanceStartDateTaipei: null,
    weekendRepeatableGoldThisRun: 0,
    weekendMilestoneGoldThisRun: 0,
    pendingStreetRewards: [],
    pendingPostWeekendRestore: null,
    activeCupSession: null,
    board: [],
    orders: [],
    stepsLeft: 0,
    stageScore: 0,
    targetScore: 100,
    shopGold: 0,
    jokers: [],
    currentRunId: generateRunId(),
    ordersDeliveredThisStage: 0,
    stepTickCount: 0,
  };
}

/**
 * N4: Accumulate active play seconds for a Cup session (caps each idle/crash gap at 30s).
 */
export function touchCupSessionActivity(
  cup: ActiveCupSession | null,
  nowMs = getNow().getTime()
): ActiveCupSession | null {
  if (!cup) return null;
  const prevMs = cup.lastActivityAtMs ?? cup.startedAtMs;
  const deltaSec = Math.min(30, Math.max(0, (nowMs - prevMs) / 1000));
  return {
    ...cup,
    accumulatedPlaySec: (cup.accumulatedPlaySec ?? 0) + deltaSec,
    lastActivityAtMs: nowMs,
  };
}


export function getEffectiveSpawners(
  day: number,
  starterId: StarterId,
  licenseId?: LicenseId | null
): Array<'spawner_tea' | 'spawner_alchemy'> {
  const stage = getStageForDay(day);
  const mods = resolveLicenseModifiers(licenseId, starterId);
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

export function resolveMainlineIntroEpisode(
  state: {
    season: { seasonId: string };
    narrativeProgress: NarrativeProgress;
    seasonBusinessDaysOverride?: number | null;
  },
  now?: Date | number
): StoryEpisode | null {
  const cal = getCalendarState(now);
  const weekIdx = getWeekIndexOfMonth(cal.dateTaipei);
  const availableBusinessDays =
    state.seasonBusinessDaysOverride ?? getWeekdaysInSeasonMonth(state.season.seasonId);
  const nextB = getNextBusinessDayToPlay(state.narrativeProgress, availableBusinessDays);
  return (
    resolveEpisodesToPlay({
      seasonId: state.season.seasonId,
      businessDay: nextB,
      phase: 'dayStart',
      weekday: cal.weekday,
      weekIndex: weekIdx,
      progress: state.narrativeProgress,
      dateTaipei: cal.dateTaipei,
      availableBusinessDays,
    })[0] ?? null
  );
}

export function resolveMainlineClearEpisode(
  state: {
    season: { seasonId: string };
    narrativeProgress: NarrativeProgress;
    seasonBusinessDaysOverride?: number | null;
  },
  now?: Date | number
): StoryEpisode | null {
  const cal = getCalendarState(now);
  const weekIdx = getWeekIndexOfMonth(cal.dateTaipei);
  const availableBusinessDays =
    state.seasonBusinessDaysOverride ?? getWeekdaysInSeasonMonth(state.season.seasonId);
  const nextB = getNextBusinessDayToPlay(state.narrativeProgress, availableBusinessDays);
  return (
    resolveEpisodesToPlay({
      seasonId: state.season.seasonId,
      businessDay: nextB,
      phase: 'dayCleared',
      weekday: cal.weekday,
      weekIndex: weekIdx,
      progress: state.narrativeProgress,
      dateTaipei: cal.dateTaipei,
      availableBusinessDays,
    })[0] ?? null
  );
}

export function computeBoardHint(
  board: BoardCell[][]
): Array<{ row: number; col: number }> | null {
  const pairs = findValidMerges(board);
  if (pairs.length === 0) return null;
  return [pairs[0].from, pairs[0].to];
}


export function isMidDayInProgress(state: GameStoreState): boolean {
  if (
    state.phase === 'TITLE_LOCKED' ||
    state.phase === 'SHOP_PHASE' ||
    state.phase === 'STAGE_SETTLE' ||
    state.showSeasonSelect ||
    state.showSeasonSummary ||
    state.showStarterSelect
  ) {
    return false;
  }
  return state.stepTickCount > 0 || state.stageScore > 0;
}

export function getActiveDaySeasonId(state: GameStoreState): string {
  return state.seasonIdAtDayStart || state.season.seasonId || currentSeasonId();
}

/**
 * Strict mode settlement check:
 * Settles immediately if target score is reached (won) or if effective steps <= 0
 * with no valid merges and no fulfillable orders (ignoring feverCharge).
 */

export function formatErrandCompleteToast(errand: NeighborhoodErrand): string {
  const parts: string[] = [];
  if (errand.rewardGold > 0) parts.push(`+${errand.rewardGold} 金`);
  if (errand.rewardScore > 0) parts.push(`+${errand.rewardScore} 靈石`);
  return `🏷️ 小託付「${errand.title}」完成！${parts.join(' ')}`;
}
