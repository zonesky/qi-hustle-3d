import type { GamePhase, LicenseId, UiFeatureFlag } from '../../types/board';
import type { LeaderboardRunSettlementSummary, RunRecord } from '../../types/leaderboard';
import type { CupRecord } from '../../types/weekend';
import {
  GACHA_TUNING,
  LEADERBOARD_TUNING,
  WEEKEND_EVENTS_BY_ID,
  getUnlockedFeaturesForDay,
  resolveLicenseModifiers,
} from '../../data';
import {
  LocalLeaderboardService,
  buildBoardSnapshotFromState,
  buildCupBoardSnapshot,
  calculateStageSettleGold,
  computeCappedPracticeReward,
  computeCupPoints,
  consumePendingUnlockNotices,
  countEmptyPlayableCells,
  detectSoftlock,
  getCalendarState,
  getNow,
  getOverdraftConfig,
  grantGachaTokens,
  isDateInWeekend,
  isWeekendSaturdayId,
  recordCupAttemptResult,
  recordLicenseMilestone,
  recordRunInLeaderboardState,
  recordSeasonDaySettle,
  recordWeekendMainlineAdvance,
  resolveSeasonIdForTimestamp,
  settleCupRewardsIfNeeded,
} from '../../engine';
import type { GameStoreState } from '../types';
import {
  STORAGE_KEY,
  buildMetaRetentionFromState,
  generateRunId,
  loadMetaUnlocked,
  saveMetaRetention,
  saveMetaUnlocked,
} from '../persistence/metaStorage';
import { restoreParkedMainRunPatch } from '../persistence/runStorage';
import {
  buildClearedBoardPatch,
  resolveMainlineClearEpisode,
  touchCupSessionActivity,
} from './boardHelpers';

export function buildSettlementPatch(
  cur: GameStoreState,
  won: boolean,
  options?: { abandoned?: boolean }
): Partial<GameStoreState> {
  // B9 / R4(d) / S6 defensive guard: if mode is weekend_cup without a valid consistent activeCupSession,
  // NEVER fall through into main settlement!
  const cupSessionInconsistent =
    cur.activeRunMode === 'weekend_cup' &&
    (!cur.activeCupSession ||
      !isWeekendSaturdayId(cur.activeWeekendId) ||
      cur.activeCupSession.weekendId !== cur.activeWeekendId ||
      !cur.activeWeekendEventId ||
      cur.activeCupSession.eventId !== cur.activeWeekendEventId ||
      cur.licenseId !== cur.activeCupSession.licenseId ||
      !cur.bandAtDayStart ||
      cur.activeCupSession.band !== cur.bandAtDayStart);
  if (cupSessionInconsistent) {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();
    return {
      ...postPatch,
      phase: postPatch.phase ?? 'IDLE',
      showWeekendMarket: getCalendarState().isWeekend,
      lastCupSettlement: null,
      lastActionToast: '盃賽存檔異常，已安全返回市集。',
    };
  }

  // Weekend Cup settlement: pure cup scoring, never advances Day or writes main RunRecord (§5.3)
  if (cur.activeRunMode === 'weekend_cup' && cur.activeCupSession) {
    const now = getNow();
    // B5: Active abandon consumes the attempt (already counted at start) and NEVER records a score
    if (options?.abandoned) {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();
      return {
        ...postPatch,
        phase: postPatch.phase ?? 'IDLE',
        showWeekendMarket: getCalendarState(now).isWeekend,
        lastCupSettlement: null,
        activeJokerHighlightIndex: null,
        activeJokerStepIndex: null,
        scoreAnimStage: 'IDLE',
        pendingStageScoreDelta: 0,
        resolvingBreakdown: null,
        draggingFrom: null,
        dragHoveredOrderId: null,
        selectedOrderId: null,
        feverRemainingMs: 0,
        feverFreeSpawnsLeft: postPatch.feverFreeSpawnsLeft ?? 0,
        iceSpreadAnim: null,
        lastActionToast: '已放棄本次競速盃（本次挑戰次數已計，不計入排行榜）',
      };
    }

    const cup = touchCupSessionActivity(cur.activeCupSession, now.getTime())!;
    const elapsedSec = Math.max(1, Math.round(cup.accumulatedPlaySec ?? 1));
    const milestoneValue =
      cup.milestoneKind === 'score'
        ? cur.stageScore
        : cup.milestoneKind === 'orders'
          ? cup.ordersDelivered
          : cup.milestoneKind === 'clearObstacles'
            ? cup.obstaclesCleared
            : cup.maxTierReached;
    const points = computeCupPoints({
      milestoneKind: cup.milestoneKind,
      milestoneValue,
      milestoneTarget: cup.milestoneTarget,
      stepsUsed: cur.stepTickCount,
      stepLimit: cup.stepLimit,
    });
    const record: CupRecord = {
      runId: cup.runId,
      weekendId: cup.weekendId,
      eventId: cup.eventId,
      band: cup.band,
      tierLevel: cup.tierLevel,
      licenseId: cup.licenseId,
      seed: cup.seed,
      milestoneKind: cup.milestoneKind,
      milestoneValue,
      milestoneTarget: cup.milestoneTarget,
      stepsUsed: cur.stepTickCount,
      elapsedSec,
      points,
      finishedAt: now.toISOString(),
    };

    const eventDef = WEEKEND_EVENTS_BY_ID[cup.eventId];
    let nextWeekend = cur.weekend;
    let improvedBest = false;
    if (eventDef) {
      const res = recordCupAttemptResult(
        cur.weekend,
        cup.weekendId,
        eventDef,
        {
          points,
          milestoneValue,
          stepsUsed: cur.stepTickCount,
          elapsedSec,
          finishedAt: record.finishedAt,
        },
        cup.isPracticeAttempt
      );
      nextWeekend = res.progress;
      improvedBest = res.improvedBest;
    }

    let nextLeaderboard = cur.leaderboard;
    let rank: number | null = null;
    let totalPlayers = 0;
    if (!cup.isPracticeAttempt) {
      // B10 / R3: Route official cup submission through LocalLeaderboardService (enqueues cupOutbox for flush)
      let serviceState = cur.leaderboard;
      const lbService = new LocalLeaderboardService({
        getState: () => serviceState,
        setState: (next) => {
          serviceState = next;
        },
        now: () => now,
      });
      lbService.submitCupRecordSync(record);
      // B4: Immediately re-check Monday+ cup settlement in case this Sunday run finished on Monday
      const cupSettle = settleCupRewardsIfNeeded({
        state: serviceState,
        now,
      });
      nextLeaderboard = cupSettle.nextState;
      const snap = buildCupBoardSnapshot({
        state: nextLeaderboard,
        weekendId: cup.weekendId,
        band: cup.band,
        now,
      });
      rank = snap.selfRow?.rank ?? null;
      totalPlayers = snap.totalPlayers;
    }

    saveMetaRetention(
      buildMetaRetentionFromState(cur, {
        weekend: nextWeekend,
        leaderboard: nextLeaderboard,
      })
    );
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }

    // B1 & B2: Restore parked main run (if Friday cross-boundary run existed) or clear board so
    // settled cup board can NEVER be continued/settled as a main run.
    const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();

    return {
      ...postPatch,
      phase: postPatch.phase ?? 'IDLE',
      weekend: nextWeekend,
      leaderboard: nextLeaderboard,
      showWeekendMarket: getCalendarState(now).isWeekend,
      lastCupSettlement: {
        record,
        improvedBest,
        isPracticeAttempt: cup.isPracticeAttempt,
        rank,
        totalPlayers,
      },
      activeJokerHighlightIndex: null,
      activeJokerStepIndex: null,
      scoreAnimStage: 'IDLE',
      pendingStageScoreDelta: 0,
      resolvingBreakdown: null,
      draggingFrom: null,
      dragHoveredOrderId: null,
      selectedOrderId: null,
      feverRemainingMs: 0,
      feverFreeSpawnsLeft: postPatch.feverFreeSpawnsLeft ?? 0,
      iceSpreadAnim: null,
    };
  }

  const overdraftCfg = getOverdraftConfig(cur.jokers);
  const mods = resolveLicenseModifiers(cur.licenseId, cur.starterId);
  const settle = calculateStageSettleGold({
    currentGold: cur.shopGold,
    stepsLeft: cur.stepsLeft,
    overdraftStepsUsed: cur.overdraftStepsUsed,
    overdraftPenaltyPerStep: overdraftCfg.penaltyPerStep,
    overdraftInterestFlat: overdraftCfg.interestFlat,
    stageScore: cur.stageScore,
    targetScore: cur.targetScore,
    interestRateBonus: mods.settleGoldInterestRateBonus,
  });

  // Weekend Practice settlement: capped daily reward keyed by start date, never advances Day,
  // never unlocks story, never writes main RunRecord (§5.1, B1, B2, B6, R1, R4c, S2, S4, S6)
  if (cur.activeRunMode === 'weekend_practice') {
    const now = getNow();
    // R4(c) / S6: Missing, invalid calendar, or non-weekend practiceStartDateTaipei voids run cleanly
    if (!isDateInWeekend(cur.practiceStartDateTaipei, cur.activeWeekendId)) {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();
      return {
        ...postPatch,
        phase: postPatch.phase ?? 'IDLE',
        showWeekendMarket: getCalendarState(now).isWeekend,
        settlement: postPatch.settlement ?? null,
        pendingPostWeekendRestore: null,
        lastActionToast: '補班練習存檔異常，已安全返回市集。',
      };
    }

    const capDateKey = cur.practiceStartDateTaipei!;
    // S4: Repeatable in-run gold (e.g. topping bonus) is pooled with stage settle gold under the daily cap;
    // one-time limited-order milestone gold is tracked separately and credited once outside the daily cap.
    const repeatableInRunGold = Math.max(0, Math.floor(cur.weekendRepeatableGoldThisRun ?? 0));
    const milestoneGold = Math.max(0, Math.floor(cur.weekendMilestoneGoldThisRun ?? 0));
    const rawRepeatableGold = (won ? settle.totalEarned : 0) + repeatableInRunGold;
    // R1: Score is not a persistent meta currency, so pass 0 to avoid burning daily score quota without awarding it
    const capRes = computeCappedPracticeReward(
      cur.weekend,
      capDateKey,
      rawRepeatableGold,
      0
    );
    saveMetaRetention(
      buildMetaRetentionFromState(cur, {
        weekend: capRes.nextProgress,
      })
    );
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    const practiceGoldDelta = capRes.goldAwarded + milestoneGold;
    const restoredParked = restoreParkedMainRunPatch(practiceGoldDelta);
    const postPatch = restoredParked ?? buildClearedBoardPatch();
    const finalShopGold = restoredParked
      ? (restoredParked.shopGold ?? practiceGoldDelta)
      : cur.shopGold + practiceGoldDelta;
    // S2: Preserve restored phase / main settlement / starter_select to restore on dismissPracticeSettlement
    const pendingPostWeekendRestore = {
      phase: (postPatch.phase ?? 'IDLE') as GamePhase,
      settlement: postPatch.settlement ?? null,
      showStarterSelect: Boolean(postPatch.showStarterSelect),
    };
    return {
      ...postPatch,
      shopGold: finalShopGold,
      phase: 'STAGE_SETTLE',
      showStarterSelect: false,
      pendingPostWeekendRestore,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      pendingStreetRewards: [],
      activeEpisode: null,
      dialogueLineIndex: 0,
      activeJokerHighlightIndex: null,
      activeJokerStepIndex: null,
      scoreAnimStage: 'IDLE',
      pendingStageScoreDelta: 0,
      resolvingBreakdown: null,
      draggingFrom: null,
      dragHoveredOrderId: null,
      selectedOrderId: null,
      weekend: capRes.nextProgress,
      feverRemainingMs: 0,
      feverFreeSpawnsLeft: postPatch.feverFreeSpawnsLeft ?? 0,
      iceSpreadAnim: null,
      settlement: {
        won,
        day: cur.day,
        stageScore: cur.stageScore,
        targetScore: cur.targetScore,
        baseSalary: capRes.goldAwarded,
        stepBonus: milestoneGold,
        interestBonus: 0,
        overTargetBonus: 0,
        overdraftStepsUsed: cur.overdraftStepsUsed,
        overdraftPenalty: settle.overdraftPenalty,
        overdraftInterest: settle.overdraftInterest,
        totalGoldEarned: practiceGoldDelta,
        isWeekendPractice: true,
        practiceCapReached: capRes.capReached,
      },
    };
  }

  // Weekend Mainline Advance settlement (Issue #18 comment 7724257881):
  // - 1 mainline Day advance per weekend date (Asia/Taipei), attributed to start date.
  // - Quota consumed ONLY on win (idempotent per date).
  // - Grants story, feature flags, Day 7 meta/tier unlock, daily clear tokens, license milestones & gold.
  // - NEVER writes main leaderboard RunRecord / season best-12 / percentile.
  if (cur.activeRunMode === 'weekend_advance') {
    const now = getNow();
    // S6: Validate advanceStartDateTaipei is a real Sat/Sun date belonging to activeWeekendId
    if (!isDateInWeekend(cur.advanceStartDateTaipei, cur.activeWeekendId)) {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      const postPatch = restoreParkedMainRunPatch() ?? buildClearedBoardPatch();
      return {
        ...postPatch,
        phase: postPatch.phase ?? 'IDLE',
        showWeekendMarket: getCalendarState(now).isWeekend,
        settlement: postPatch.settlement ?? null,
        pendingPostWeekendRestore: null,
        lastActionToast: '週末主線推進存檔異常，已安全返回市集。',
      };
    }

    const quotaDateKey = cur.advanceStartDateTaipei!;
    let nextWeekend = cur.weekend;
    let quotaConsumed = false;
    let nextUnlockedTier = cur.unlockedDifficultyTier;
    let nextGacha = cur.gacha;
    let nextHighestClearDay = cur.highestClearDay;
    let nextLicenseMeta = cur.licenseMeta;
    let unlockNotices: LicenseId[] = [];
    // S4: Repeatable in-run gold is only awarded on win (prevents infinite loss-farming);
    // one-time limited-order milestone gold/tokens remain idempotent cross-edition progress.
    const repeatableInRunGold = Math.max(0, Math.floor(cur.weekendRepeatableGoldThisRun ?? 0));
    const milestoneGold = Math.max(0, Math.floor(cur.weekendMilestoneGoldThisRun ?? 0));
    let earned = 0;

    if (won) {
      const advRes = recordWeekendMainlineAdvance(cur.weekend, quotaDateKey, {
        day: cur.day,
        runId: cur.currentRunId || generateRunId(),
        completedAt: now.getTime(),
      });
      nextWeekend = advRes.progress;
      quotaConsumed = advRes.recorded;

      if (advRes.recorded) {
        earned = settle.totalEarned + repeatableInRunGold;
        nextHighestClearDay = Math.max(cur.highestClearDay, cur.day);
        const activeBand = cur.bandAtDayStart ?? cur.season.band;
        if (activeBand) {
          const grantRes = grantGachaTokens(nextGacha, {
            activeBand,
            targetBand: activeBand,
            amount: GACHA_TUNING.dailyClearTokens,
            source: 'weekend_advance_clear',
          });
          if (grantRes.ok) {
            nextGacha = grantRes.nextSaveState;
          }
        }
        if (cur.day >= 7) {
          saveMetaUnlocked();
          if (cur.day === 7) {
            nextUnlockedTier = Math.min(8, Math.max(cur.unlockedDifficultyTier, cur.tierAtDayStart + 1));
          }
        }
        nextLicenseMeta = recordLicenseMilestone(nextLicenseMeta, {
          type: 'day_cleared',
          day: cur.day,
        }).meta;
        const noticeFlush = consumePendingUnlockNotices(nextLicenseMeta);
        nextLicenseMeta = noticeFlush.meta;
        unlockNotices = noticeFlush.notices;
      }
    }

    const nextGachaTickets = cur.season.band
      ? nextGacha.tokensByBand[cur.season.band] ?? 0
      : 0;

    saveMetaRetention(
      buildMetaRetentionFromState(cur, {
        unlockedDifficultyTier: nextUnlockedTier,
        highestClearDay: nextHighestClearDay,
        gacha: nextGacha,
        gachaTickets: nextGachaTickets,
        licenseMeta: nextLicenseMeta,
        weekend: nextWeekend,
      })
    );
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }

    const advanceGoldDelta = earned + milestoneGold;
    // S7: Preserve target Day unlockedUiFeatures on win even when a parked run existed
    const targetDayFeatures =
      won && quotaConsumed
        ? getUnlockedFeaturesForDay(loadMetaUnlocked() ? 7 : Math.min(7, nextHighestClearDay))
        : undefined;
    // S1: If advance cleared cur.day, invalidate any parked main run on day <= cur.day so it cannot be re-settled into main leaderboard
    const restoredParked = restoreParkedMainRunPatch(advanceGoldDelta, {
      invalidateIfDayAtMost: won && quotaConsumed ? cur.day : undefined,
      extraUnlockedFeatures: targetDayFeatures,
    });
    const postPatch = restoredParked ?? buildClearedBoardPatch();
    const finalShopGold = restoredParked
      ? (restoredParked.shopGold ?? advanceGoldDelta)
      : cur.shopGold + advanceGoldDelta;
    const finalUnlockedUiFeatures: UiFeatureFlag[] =
      won && quotaConsumed
        ? Array.from(
            new Set([
              ...(postPatch.unlockedUiFeatures ?? []),
              ...cur.unlockedUiFeatures,
              ...(targetDayFeatures ?? []),
            ])
          )
        : (postPatch.unlockedUiFeatures ?? cur.unlockedUiFeatures);
    // S2: Preserve restored phase / main settlement / starter_select to restore on dismissPracticeSettlement
    const pendingPostWeekendRestore = {
      phase: (postPatch.phase ?? 'IDLE') as GamePhase,
      settlement: postPatch.settlement ?? null,
      showStarterSelect: Boolean(postPatch.showStarterSelect),
    };

    // R2: Weekend advance clear routes through the same B progression path as weekday mainline;
    // failed or unconsumed runs NEVER play a clear episode or advance B.
    const clearEp = won && quotaConsumed ? resolveMainlineClearEpisode(cur, now) : null;

    return {
      ...postPatch,
      shopGold: finalShopGold,
      unlockedUiFeatures: finalUnlockedUiFeatures,
      phase: clearEp ? 'DIALOGUE_LOCK' : 'STAGE_SETTLE',
      showStarterSelect: false,
      pendingPostWeekendRestore,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      pendingStreetRewards: [],
      activeEpisode: clearEp ?? null,
      activeEpisodeFromArchive: false,
      dialogueLineIndex: 0,
      activeJokerHighlightIndex: null,
      activeJokerStepIndex: null,
      scoreAnimStage: 'IDLE',
      pendingStageScoreDelta: 0,
      resolvingBreakdown: null,
      draggingFrom: null,
      dragHoveredOrderId: null,
      selectedOrderId: null,
      unlockedDifficultyTier: nextUnlockedTier,
      highestClearDay: nextHighestClearDay,
      gacha: nextGacha,
      gachaTickets: nextGachaTickets,
      ownedCosmeticIds: nextGacha.ownedCosmeticIds,
      characterLoadouts: nextGacha.loadouts,
      licenseMeta: nextLicenseMeta,
      weekend: nextWeekend,
      feverRemainingMs: 0,
      feverFreeSpawnsLeft: postPatch.feverFreeSpawnsLeft ?? 0,
      iceSpreadAnim: null,
      settlement: {
        won,
        day: cur.day,
        stageScore: cur.stageScore,
        targetScore: cur.targetScore,
        baseSalary: won && quotaConsumed ? settle.basePay : 0,
        stepBonus: won && quotaConsumed ? settle.stepsBonus : 0,
        interestBonus: won && quotaConsumed ? settle.interest : 0,
        overTargetBonus: won && quotaConsumed ? settle.overTargetBonus : 0,
        overdraftStepsUsed: cur.overdraftStepsUsed,
        overdraftPenalty: settle.overdraftPenalty,
        overdraftInterest: settle.overdraftInterest,
        totalGoldEarned: advanceGoldDelta,
        ...(unlockNotices.length > 0 ? { unlockedLicenseNotices: unlockNotices } : {}),
        isWeekendAdvance: true,
        weekendAdvanceQuotaConsumed: quotaConsumed,
      },
    };
  }

  const earned = won ? settle.totalEarned : 0;

  let nextUnlockedTier = cur.unlockedDifficultyTier;
  let nextGacha = cur.gacha;
  const nextHighestClearDay = won ? Math.max(cur.highestClearDay, cur.day) : cur.highestClearDay;

  // Record day stats into the active season (crediting tierAtDayStart, even if month crossed mid-day)
  const nextSeason = recordSeasonDaySettle(cur.season, {
    day: cur.day,
    won,
    stageScore: cur.stageScore,
    tierAtDayStart: cur.tierAtDayStart,
  });

  // Daily clear awards GACHA_TUNING.dailyClearTokens strictly into the active band (§4.5)
  const activeBand = cur.bandAtDayStart ?? cur.season.band;
  if (won && activeBand) {
    const grantRes = grantGachaTokens(nextGacha, {
      activeBand,
      targetBand: activeBand,
      amount: GACHA_TUNING.dailyClearTokens,
      source: 'daily_clear',
    });
    if (grantRes.ok) {
      nextGacha = grantRes.nextSaveState;
    }
  }

  if (won && cur.day >= 7) {
    saveMetaUnlocked();
    if (cur.day === 7) {
      nextUnlockedTier = Math.min(8, Math.max(cur.unlockedDifficultyTier, cur.tierAtDayStart + 1));
    }
  }

  const nextGachaTickets = nextSeason.band
    ? nextGacha.tokensByBand[nextSeason.band] ?? 0
    : 0;

  // Record day clear milestone (Day 3+ unlocks 整理執照) and flush any pending unlock notices to this settlement screen
  let nextLicenseMeta = cur.licenseMeta;
  if (won) {
    nextLicenseMeta = recordLicenseMilestone(nextLicenseMeta, {
      type: 'day_cleared',
      day: cur.day,
    }).meta;
  }
  const noticeFlush = consumePendingUnlockNotices(nextLicenseMeta);
  nextLicenseMeta = noticeFlush.meta;

  // Leaderboard: record RunRecord atomically BEFORE displaying settlement UI (§5.7 crash-safe + idempotent)
  let nextLeaderboard = cur.leaderboard;
  let leaderboardSummary: LeaderboardRunSettlementSummary | undefined;
  if (activeBand) {
    const settleNow = getNow();
    const settleSeasonId = resolveSeasonIdForTimestamp(settleNow);
    const beforeSnap = buildBoardSnapshotFromState({
      state: cur.leaderboard,
      seasonId: settleSeasonId,
      band: activeBand,
      boardKind: 'season',
      now: settleNow,
    });
    const runRecord: RunRecord = {
      runId: cur.currentRunId || generateRunId(),
      seasonId: settleSeasonId,
      band: activeBand,
      tierLevel: cur.tierAtDayStart,
      dayIndex: cur.day,
      licenseId: cur.licenseId,
      rawScore: cur.stageScore,
      targetScore: cur.targetScore,
      cleared: won,
      ordersDelivered: cur.ordersDeliveredThisStage,
      stepsUsed: cur.stepTickCount,
      seed: cur.prngState.seed,
      finishedAt: settleNow.toISOString(),
      appVersion: LEADERBOARD_TUNING.appVersion,
      pointsVersion: LEADERBOARD_TUNING.pointsVersion,
    };
    const recRes = recordRunInLeaderboardState({
      state: cur.leaderboard,
      record: runRecord,
      keepInOutbox: false,
    });
    nextLeaderboard = recRes.nextState;
    const afterSnap = buildBoardSnapshotFromState({
      state: nextLeaderboard,
      seasonId: settleSeasonId,
      band: activeBand,
      boardKind: 'season',
      now: settleNow,
    });
    const rankBefore = beforeSnap.selfRow?.rank ?? null;
    const rankAfter = afterSnap.selfRow?.rank ?? null;
    const rankDelta =
      rankBefore !== null && rankAfter !== null ? rankBefore - rankAfter : 0;

    leaderboardSummary = {
      runId: runRecord.runId,
      seasonId: settleSeasonId,
      band: activeBand,
      runPoints: recRes.runPoints,
      enteredBest12: recRes.enteredBest12,
      countedRuns: recRes.entry.countedRunIds.length,
      bestRunsCap: LEADERBOARD_TUNING.bestRunsCount,
      totalPointsAfter: recRes.entry.totalPoints,
      rankBefore,
      rankAfter,
      rankDelta,
      ...(recRes.accepted ? {} : { suspicious: true }),
    };
  }

  saveMetaRetention(
    buildMetaRetentionFromState(cur, {
      unlockedDifficultyTier: nextUnlockedTier,
      highestClearDay: nextHighestClearDay,
      season: nextSeason,
      gacha: nextGacha,
      gachaTickets: nextGachaTickets,
      licenseMeta: nextLicenseMeta,
      leaderboard: nextLeaderboard,
    })
  );

  // Narrative chapter clear episode (shared B path for weekday main & weekend_advance, never practice/cup, no stage fallback)
  const clearEp = won ? resolveMainlineClearEpisode(cur) : null;

  return {
    phase: clearEp ? 'DIALOGUE_LOCK' : 'STAGE_SETTLE',
    activeEpisode: clearEp ?? null,
    activeEpisodeFromArchive: false,
    dialogueLineIndex: 0,
    activeJokerHighlightIndex: null,
    activeJokerStepIndex: null,
    scoreAnimStage: 'IDLE',
    pendingStageScoreDelta: 0,
    resolvingBreakdown: null,
    draggingFrom: null,
    dragHoveredOrderId: null,
    selectedOrderId: null,
    shopGold: won ? settle.nextShopGold : cur.shopGold,
    unlockedDifficultyTier: nextUnlockedTier,
    highestClearDay: nextHighestClearDay,
    season: nextSeason,
    gacha: nextGacha,
    gachaTickets: nextGachaTickets,
    ownedCosmeticIds: nextGacha.ownedCosmeticIds,
    characterLoadouts: nextGacha.loadouts,
    licenseMeta: nextLicenseMeta,
    leaderboard: nextLeaderboard,
    feverRemainingMs: 0,
    feverFreeSpawnsLeft: 0,
    iceSpreadAnim: null,
    settlement: {
      won,
      day: cur.day,
      stageScore: cur.stageScore,
      targetScore: cur.targetScore,
      baseSalary: won ? settle.basePay : 0,
      stepBonus: won ? settle.stepsBonus : 0,
      interestBonus: won ? settle.interest : 0,
      overTargetBonus: won ? settle.overTargetBonus : 0,
      overdraftStepsUsed: cur.overdraftStepsUsed,
      overdraftPenalty: settle.overdraftPenalty,
      overdraftInterest: settle.overdraftInterest,
      totalGoldEarned: earned,
      ...(noticeFlush.notices.length > 0 ? { unlockedLicenseNotices: noticeFlush.notices } : {}),
      ...(leaderboardSummary ? { leaderboardSummary } : {}),
    },
  };
}


export function checkImmediateSettlement(cur: GameStoreState): Partial<GameStoreState> | null {
  if (cur.board.length === 0) {
    return null;
  }
  if (cur.activeRunMode === 'weekend_cup' && cur.activeCupSession) {
    const reachedLimit = cur.stepTickCount >= cur.activeCupSession.stepLimit;
    if (reachedLimit) {
      return buildSettlementPatch(cur, true);
    }
    const report = detectSoftlock({
      board: cur.board,
      orders: cur.orders,
      stepsLeft: Math.max(0, cur.activeCupSession.stepLimit - cur.stepTickCount),
      flipTableUsed: cur.flipTableUsed,
      maxOverdraftSteps: 0,
    });
    if (report.shouldSettleStage) {
      return buildSettlementPatch(cur, false);
    }
    return null;
  }

  const won = cur.stageScore >= cur.targetScore;
  if (!won && cur.stepsLeft <= 0 && cur.activeInsuranceSteps > 0) {
    return null;
  }
  if (
    !won &&
    cur.feverRemainingMs > 0 &&
    cur.feverFreeSpawnsLeft > 0 &&
    countEmptyPlayableCells(cur.board) > 0
  ) {
    return null;
  }
  const overdraftCfg = getOverdraftConfig(cur.jokers);
  const report = detectSoftlock({
    board: cur.board,
    orders: cur.orders,
    stepsLeft: cur.stepsLeft,
    flipTableUsed: cur.flipTableUsed,
    maxOverdraftSteps: overdraftCfg.maxOverdraftSteps,
  });
  if (won || report.shouldSettleStage) {
    return buildSettlementPatch(cur, won);
  }
  return null;
}

