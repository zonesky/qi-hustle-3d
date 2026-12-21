import {
  DEFAULT_MAX_JOKER_SLOTS,
  EPISODES_BY_ID,
  LAYOUTS_BY_ID,
  LICENSES_BY_ID,
  WEEKEND_EVENTS_BY_ID,
  WEEKEND_TUNING,
  getDifficultyTier,
  getStageForDay,
  getUnlockedFeaturesForDay,
  resolveLicenseModifiers,
} from '../../data';
import {
  MAX_BUSINESS_DAYS,
  clampTierToBand,
  computeCupSeed,
  createPrng,
  deferWeekendEpisode,
  generateOrdersForStage,
  getCalendarState,
  getLimitedOrderTemplatesForEvent,
  getNextBusinessDayToPlay,
  getNow,
  getWeekIndexOfMonth,
  getWeekdaysInSeasonMonth,
  getWeekendChapterSlotEpisode,
  getWeekendMainlineAdvanceStatus,
  initializeStageBoard,
  markCupClaimRewarded,
  markWeekendAdvanceStarted,
  recordCupAttemptStart,
  recordEventParticipation,
  resolveCupLicenseId,
  resolveWeekendSchedule,
  setClockForTest,
  settleCupRewardsIfNeeded,
} from '../../engine';
import type { DifficultyBand } from '../../types/season';
import type { ActiveCupSession, CupRecord } from '../../types/weekend';
import {
  DEFAULT_DISCOVERED_ITEMS,
  STORAGE_KEY,
  type GameSliceCreator,
  type GameStoreState,
  buildMetaRetentionFromState,
  buildSettlementPatch,
  extractBoardItemIds,
  generateRunId,
  getEffectiveSpawners,
  loadMetaUnlocked,
  mergeDiscoveredItems,
  parkMainRunIfActive,
  resolveMainlineIntroEpisode,
  saveMetaRetention,
  touchCupSessionActivity,
  writeAtomicSnapshot,
} from '../storeHelpers';

export type WeekendSlice = Pick<
  GameStoreState,
  | 'openWeekendMarket'
  | 'closeWeekendMarket'
  | 'openEventCodex'
  | 'closeEventCodex'
  | 'startWeekendCupRun'
  | 'settleWeekendCupRun'
  | 'dismissCupSettlement'
  | 'dismissPracticeSettlement'
  | 'startWeekendPracticeRun'
  | 'startWeekendAdvanceRun'
  | 'tickCupPlayTime'
  | 'watchWeekendGossip'
  | 'openWeekendGacha'
  | 'claimWeekendCupReward'
  | 'setMockClockIso'
>;

function hasActiveWeekendRun(state: GameStoreState): boolean {
  return (
    state.activeRunMode !== 'main' &&
    state.board.length > 0 &&
    state.settlement === null &&
    state.lastCupSettlement === null
  );
}

function hasPendingWeekendSettlement(state: GameStoreState): boolean {
  return (
    state.lastCupSettlement !== null ||
    state.pendingPostWeekendRestore !== null ||
    (state.settlement !== null &&
      (Boolean(state.settlement.isWeekendPractice) || Boolean(state.settlement.isWeekendAdvance)))
  );
}

export const createWeekendSlice: GameSliceCreator<WeekendSlice> = (set, get) => ({
  openWeekendMarket: () => {
    const cur = get();
    // S5: Block opening market during ANY active weekend run (cup, practice, or advance)
    if (hasActiveWeekendRun(cur)) {
      set({
        lastActionToast:
          cur.activeRunMode === 'weekend_cup'
            ? '競速盃進行中，請先完成或結算本局再回到市集！'
            : '週末練習／推進進行中，請先完成或結算本局再回到市集！',
      });
      return;
    }
    const cal = getCalendarState();
    // B4: Check pending Monday+ cup settlements whenever entering market/codex
    const cupSettle = settleCupRewardsIfNeeded({ state: cur.leaderboard, now: getNow() });
    let nextLeaderboard = cur.leaderboard;
    if (cupSettle.nextState !== cur.leaderboard) {
      nextLeaderboard = cupSettle.nextState;
    }

    if (!cal.isWeekend) {
      if (nextLeaderboard !== cur.leaderboard) {
        saveMetaRetention(buildMetaRetentionFromState(cur, { leaderboard: nextLeaderboard }));
      }
      set({
        leaderboard: nextLeaderboard,
        showWeekendMarket: false,
        showEventCodex: true,
        lastActionToast: '平日正常營業中，週末市集將於週六 00:00（台北時間）開張！',
      });
      return;
    }

    // B7: Entering the weekend market records participation & stamps first-run/rerun immediately
    const sched = resolveWeekendSchedule(cal.weekendId);
    let nextWeekend = cur.weekend;
    if (sched.event && !sched.isFreeMarketFallback) {
      nextWeekend = recordEventParticipation(cur.weekend, cal.weekendId, sched.event);
    }
    if (nextWeekend !== cur.weekend || nextLeaderboard !== cur.leaderboard) {
      saveMetaRetention(
        buildMetaRetentionFromState(cur, {
          weekend: nextWeekend,
          leaderboard: nextLeaderboard,
        })
      );
    }

    set({
      weekend: nextWeekend,
      leaderboard: nextLeaderboard,
      showWeekendMarket: true,
      showEventCodex: false,
      showRecipeBook: false,
      showGachaDressing: false,
      showLeaderboardModal: false,
    });
    // R3: Auto-trigger weekend chapter gossip/date on entering Weekend Market (gated by B1, start-of-run deferral, max 1/day)
    if (!cur.activeEpisode) {
      get().triggerWeekendStoryLogin();
    }
  },

  closeWeekendMarket: () => {
    set({ showWeekendMarket: false });
  },

  openEventCodex: () => {
    set({
      showEventCodex: true,
      showRecipeBook: false,
      showGachaDressing: false,
      showLeaderboardModal: false,
    });
  },

  closeEventCodex: () => {
    set({ showEventCodex: false });
  },

  startWeekendCupRun: (now) => {
    const cur = get();
    if (hasActiveWeekendRun(cur) || hasPendingWeekendSettlement(cur)) {
      set({
        lastActionToast: hasPendingWeekendSettlement(cur)
          ? '請先關閉目前週末結算視窗，再開始下一局！'
          : '目前已有進行中的週末局，請先完成或結算本局！',
      });
      return false;
    }
    const cal = getCalendarState(now);
    if (!cal.isWeekend) {
      set({ lastActionToast: '週末競速盃只在週六日（台北時間）開放喔！' });
      return false;
    }
    const sched = resolveWeekendSchedule(cal.weekendId);
    if (!sched.event || sched.isFreeMarketFallback) {
      set({ lastActionToast: '本週末為自由市集，暫無競速盃賽程。' });
      return false;
    }

    // B8 / R4(b): Must have a locked season band matching current seasonId before entering Weekend Cup
    if (!cur.season.band || cur.season.seasonId !== cal.seasonId) {
      set({
        showWeekendMarket: false,
        showSeasonSelect: true,
        lastActionToast: '請先選定本季難度檔位，再報名參加週末競速盃！',
      });
      return false;
    }

    // B2 / R2: Park any active Friday/main run (including draft/shop) before switching into Weekend Cup
    parkMainRunIfActive(cur);

    const band: DifficultyBand = cur.season.band;
    const cupTier = WEEKEND_TUNING.cupTierByBand[band];
    const eventDef = sched.event;
    const part = cur.weekend.participated[cal.weekendId];
    const attemptsUsed = part?.cupAttempts ?? 0;
    const isPracticeAttempt = attemptsUsed >= WEEKEND_TUNING.cupAttemptsMax;

    const licenseId = resolveCupLicenseId(cal.weekendId, band, eventDef);
    const licenseDef = LICENSES_BY_ID[licenseId];
    const starterId = licenseDef?.legacyStarterId ?? 'starter_boba_king';
    const mods = resolveLicenseModifiers(licenseId, starterId);

    const seed = computeCupSeed(cal.weekendId, band, eventDef.cup.seedSalt);
    const prng0 = createPrng(seed);
    // Use Day 4 layout (balanced obstacles & both spawners) for fair Cup boards
    const cupTemplateDay = 4;
    const stage = getStageForDay(cupTemplateDay);
    const layout = LAYOUTS_BY_ID[stage.layoutId];
    const effectiveSpawners = getEffectiveSpawners(cupTemplateDay, starterId, licenseId);
    const built = initializeStageBoard({
      layout,
      activeSpawners: stage.activeSpawners,
      starterId,
      licenseId,
      licenseModifiers: mods,
      prng: prng0,
    });
    // Cup board stays pure (no weekend limited orders inside Cup, §5.4)
    const ord = generateOrdersForStage({
      day: cupTemplateDay,
      activeSpawners: effectiveSpawners,
      prng: built.prng,
      licenseId,
      licenseModifiers: mods,
      band,
      weekendLimitedOrder: null,
    });

    const milestoneTarget = WEEKEND_TUNING.cupMilestoneTargetByBand[eventDef.cup.milestone][band];
    const runId = generateRunId();
    const nowDate = now instanceof Date ? now : typeof now === 'number' ? new Date(now) : getNow();
    const cupSession: ActiveCupSession = {
      runId,
      weekendId: cal.weekendId,
      eventId: eventDef.eventId,
      band,
      tierLevel: cupTier,
      licenseId,
      seed,
      milestoneKind: eventDef.cup.milestone,
      milestoneTarget,
      stepLimit: eventDef.cup.stepLimit,
      startedAtMs: nowDate.getTime(),
      accumulatedPlaySec: 0,
      lastActivityAtMs: nowDate.getTime(),
      obstaclesCleared: 0,
      maxTierReached: 1,
      ordersDelivered: 0,
      isPracticeAttempt,
    };

    // Count attempt immediately on start (prevents reroll scumming; crash-safe via atomic snapshot, §5.3)
    const nextWeekend = recordCupAttemptStart(
      cur.weekend,
      cal.weekendId,
      eventDef,
      isPracticeAttempt
    );
    saveMetaRetention(buildMetaRetentionFromState(cur, { weekend: nextWeekend }));

    set({
      phase: 'IDLE',
      activeRunMode: 'weekend_cup',
      activeWeekendId: cal.weekendId,
      activeWeekendEventId: eventDef.eventId,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      pendingStreetRewards: [],
      pendingPostWeekendRestore: null,
      activeCupSession: cupSession,
      weekend: nextWeekend,
      showWeekendMarket: false,
      showEventCodex: false,
      showSeasonSelect: false,
      showSeasonSummary: false,
      showStarterSelect: false,
      lastCupSettlement: null,
      settlement: null,
      day: cupTemplateDay,
      starterId,
      licenseId,
      offeredLicenseIds: [licenseId],
      tierAtDayStart: cupTier,
      bandAtDayStart: band,
      seasonIdAtDayStart: cal.seasonId,
      orderRefreshesLeft: mods.freeOrderRefreshesPerStage ?? 0,
      prngState: ord.nextPrng,
      board: built.board,
      rows: built.rows,
      cols: built.cols,
      jokers: [],
      stepsLeft: eventDef.cup.stepLimit,
      stageScore: 0,
      targetScore:
        eventDef.cup.milestone === 'score'
          ? milestoneTarget
          : Math.round(stage.targetScore * getDifficultyTier(cupTier).targetScoreMult),
      shopGold: 0,
      orders: ord.orders,
      bountyRefreshCount: 0,
      usedErrandKindsToday: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: getUnlockedFeaturesForDay(7),
      discoveredItemIds: mergeDiscoveredItems(
        cur.discoveredItemIds.length > 0 ? cur.discoveredItemIds : DEFAULT_DISCOVERED_ITEMS,
        extractBoardItemIds(built.board)
      ),
      maxJokerSlots: DEFAULT_MAX_JOKER_SLOTS,
      pendingBoosters: [],
      activeInsuranceSteps: 0,
      teaBrickCharges: 0,
      streetEventsTriggeredToday: 0,
      overdraftStepsUsed: 0,
      comboCount: 0,
      stepRefundsThisStage: 0,
      darkDeliveryStepBonusesThisRun: 0,
      cheerCupTriggeredForStreak: false,
      freeMovesLeft: 3,
      currentRunId: runId,
      ordersDeliveredThisStage: 0,
      stepTickCount: 0,
      activeEpisode: null,
      activeDayGuideDay: null,
      lastActionToast: isPracticeAttempt
        ? `已進入「${eventDef.cup.title}」練習局（不入榜）`
        : `開打「${eventDef.cup.title}」！指定執照：${licenseDef?.name ?? licenseId}`,
    });

    writeAtomicSnapshot(get());
    return true;
  },

  settleWeekendCupRun: (options) => {
    const cur = get();
    if (cur.activeRunMode !== 'weekend_cup' || !cur.activeCupSession) {
      return null;
    }
    const patch = buildSettlementPatch(cur, !options?.abandoned, {
      abandoned: options?.abandoned,
    });
    set(patch);
    const record = (patch.lastCupSettlement?.record as CupRecord | undefined) ?? null;
    if (record && !options?.abandoned && !patch.lastCupSettlement?.isPracticeAttempt) {
      // Auto-flush cupOutbox asynchronously on the next microtask (preserving immediate enqueue semantics)
      Promise.resolve().then(() => {
        void get().flushLeaderboardOutbox();
      });
    }
    return record;
  },

  dismissCupSettlement: () => {
    set({
      lastCupSettlement: null,
      showWeekendMarket: getCalendarState().isWeekend,
    });
  },

  dismissPracticeSettlement: () => {
    const cur = get();
    // S5: Never clear a main-mode settlement
    if (
      !cur.settlement ||
      (!cur.settlement.isWeekendPractice && !cur.settlement.isWeekendAdvance)
    ) {
      return;
    }
    // S2: Restore the parked main phase / main settlement / starter_select cleanly
    const restore = cur.pendingPostWeekendRestore;
    set({
      settlement: restore?.settlement ?? null,
      phase: restore?.phase ?? 'IDLE',
      showStarterSelect: restore?.showStarterSelect ?? false,
      pendingPostWeekendRestore: null,
      showWeekendMarket: getCalendarState().isWeekend,
    });
  },

  startWeekendPracticeRun: (practiceDay, now) => {
    const cur = get();
    if (hasActiveWeekendRun(cur) || hasPendingWeekendSettlement(cur)) {
      set({
        lastActionToast: hasPendingWeekendSettlement(cur)
          ? '請先關閉目前週末結算視窗，再開始下一局！'
          : '目前已有進行中的週末局，請先完成或結算本局！',
      });
      return false;
    }
    if (!WEEKEND_TUNING.practiceEnabled) {
      set({ lastActionToast: '本週末嚴格公休，補班練習暫未開放。' });
      return false;
    }
    const cal = getCalendarState(now);
    if (!cal.isWeekend) {
      set({ lastActionToast: '平日請直接正常營業推進主線！' });
      return false;
    }

    // R4(a): Require locked current-season band before entering practice (prevent novice token farming)
    if (!cur.season.band || cur.season.seasonId !== cal.seasonId) {
      set({
        showWeekendMarket: false,
        showSeasonSelect: true,
        lastActionToast: '請先選定本季難度檔位，再開始週末補班練習！',
      });
      return false;
    }

    // B2 / R2: Park any active Friday/main run before switching into Weekend Practice
    const parkedMain = parkMainRunIfActive(cur);

    const sched = resolveWeekendSchedule(cal.weekendId);
    const maxCleared = Math.max(1, cur.highestClearDay);
    const targetDay = Math.min(maxCleared, Math.max(1, Math.floor(practiceDay ?? maxCleared)));
    const band: DifficultyBand = cur.season.band;
    // B8: Clamp practice difficulty tier strictly to band bounds
    const clampedTier = clampTierToBand(cur.selectedDifficultyTier, band);
    const licenseId = cur.lastSelectedLicenseId ?? cur.licenseId ?? 'license_shaker';
    const licenseDef = LICENSES_BY_ID[licenseId];
    const starterId = licenseDef?.legacyStarterId ?? 'starter_boba_king';
    const mods = resolveLicenseModifiers(licenseId, starterId);

    // B7: Starting weekend practice records participation & stamps first-run/rerun
    let nextWeekend = cur.weekend;
    if (sched.event && !sched.isFreeMarketFallback) {
      nextWeekend = recordEventParticipation(cur.weekend, cal.weekendId, sched.event);
      saveMetaRetention(buildMetaRetentionFromState(cur, { weekend: nextWeekend }));
    }

    const stage = getStageForDay(targetDay);
    const layout = LAYOUTS_BY_ID[stage.layoutId];
    const prng0 = createPrng(`wk-practice-${cal.weekendId}-${Date.now()}`);
    const effectiveSpawners = getEffectiveSpawners(targetDay, starterId, licenseId);
    const built = initializeStageBoard({
      layout,
      activeSpawners: stage.activeSpawners,
      starterId,
      licenseId,
      licenseModifiers: mods,
      prng: prng0,
    });

    const limitedTemplates = sched.event
      ? getLimitedOrderTemplatesForEvent(sched.event.eventId)
      : [];
    const weekendLimitedOrder =
      sched.event && limitedTemplates.length > 0
        ? { eventId: sched.event.eventId, templates: limitedTemplates }
        : null;

    const ord = generateOrdersForStage({
      day: targetDay,
      activeSpawners: effectiveSpawners,
      prng: built.prng,
      licenseId,
      licenseModifiers: mods,
      band,
      weekendLimitedOrder,
    });

    const tierCfg = getDifficultyTier(clampedTier);
    const baseSteps = Math.max(1, stage.maxSteps + tierCfg.stepModifier);
    const adjustedSteps = Math.max(1, Math.round(baseSteps * (mods.stageStepsMultiplier ?? 1)));
    const adjustedTarget = Math.round(
      stage.targetScore * tierCfg.targetScoreMult * (mods.stageTargetScoreMultiplier ?? 1)
    );

    set({
      phase: 'IDLE',
      activeRunMode: 'weekend_practice',
      activeWeekendId: cal.weekendId,
      activeWeekendEventId: sched.event?.eventId ?? null,
      practiceStartDateTaipei: cal.dateTaipei,
      advanceStartDateTaipei: null,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      pendingStreetRewards: [],
      pendingPostWeekendRestore: null,
      activeCupSession: null,
      weekend: nextWeekend,
      showWeekendMarket: false,
      showEventCodex: false,
      showSeasonSelect: false,
      showSeasonSummary: false,
      showStarterSelect: false,
      settlement: null,
      lastCupSettlement: null,
      day: targetDay,
      starterId,
      licenseId,
      offeredLicenseIds: [licenseId],
      tierAtDayStart: clampedTier,
      bandAtDayStart: band,
      seasonIdAtDayStart: cal.seasonId,
      orderRefreshesLeft: mods.freeOrderRefreshesPerStage ?? 0,
      prngState: ord.nextPrng,
      board: built.board,
      rows: built.rows,
      cols: built.cols,
      jokers: [],
      stepsLeft: adjustedSteps,
      stageScore: 0,
      targetScore: adjustedTarget,
      shopGold: parkedMain ? 0 : cur.shopGold,
      orders: ord.orders,
      bountyRefreshCount: 0,
      usedErrandKindsToday: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: getUnlockedFeaturesForDay(7),
      discoveredItemIds: mergeDiscoveredItems(
        cur.discoveredItemIds.length > 0 ? cur.discoveredItemIds : DEFAULT_DISCOVERED_ITEMS,
        extractBoardItemIds(built.board)
      ),
      maxJokerSlots: DEFAULT_MAX_JOKER_SLOTS,
      pendingBoosters: [],
      activeInsuranceSteps: 0,
      teaBrickCharges: 0,
      streetEventsTriggeredToday: 0,
      overdraftStepsUsed: 0,
      comboCount: 0,
      stepRefundsThisStage: 0,
      darkDeliveryStepBonusesThisRun: 0,
      cheerCupTriggeredForStreak: false,
      freeMovesLeft: 3,
      currentRunId: generateRunId(),
      ordersDeliveredThisStage: 0,
      stepTickCount: 0,
      activeEpisode: null,
      activeDayGuideDay: null,
      lastActionToast: sched.event
        ? `已進入補班練習（Day ${targetDay}）！懸賞槽已換上「${sched.event.title}」限定訂單。`
        : `已進入自由市集補班練習（Day ${targetDay}，不推進主線天數）。`,
    });

    writeAtomicSnapshot(get());
    return true;
  },

  startWeekendAdvanceRun: (now) => {
    const cur = get();
    if (hasActiveWeekendRun(cur) || hasPendingWeekendSettlement(cur)) {
      set({
        lastActionToast: hasPendingWeekendSettlement(cur)
          ? '請先關閉目前週末結算視窗，再開始下一局！'
          : '已有進行中的週末局，請繼續完成或結算本局！',
      });
      return false;
    }
    const cal = getCalendarState(now);
    if (!cal.isWeekend) {
      set({ lastActionToast: '平日請直接正常營業推進主線！' });
      return false;
    }
    if (!cur.season.band || cur.season.seasonId !== cal.seasonId) {
      set({
        showWeekendMarket: false,
        showSeasonSelect: true,
        lastActionToast: '請先選定本季難度檔位，再推進週末主線！',
      });
      return false;
    }

    const availableBusinessDays =
      cur.seasonBusinessDaysOverride ?? getWeekdaysInSeasonMonth(cur.season.seasonId);
    const nextBusinessDay = getNextBusinessDayToPlay(cur.narrativeProgress, availableBusinessDays);
    const advStatus = getWeekendMainlineAdvanceStatus(
      cur.weekend,
      cal.dateTaipei,
      cur.highestClearDay,
      7,
      {
        lastBusinessDayCompleted: cur.narrativeProgress.lastBusinessDayCompleted,
        maxBusinessDays: MAX_BUSINESS_DAYS,
        nextBusinessDay,
      }
    );
    if (advStatus.allMainlineCleared) {
      set({ lastActionToast: '本月主線（B1–B22）已全通關，請改用補班練習複習！' });
      return false;
    }
    if (advStatus.alreadyUsedToday) {
      set({ lastActionToast: '今日主線額度已用完，請改用補班練習或明天再推進！' });
      return false;
    }

    const parkedMain = parkMainRunIfActive(cur);
    const sched = resolveWeekendSchedule(cal.weekendId);
    const targetDay = advStatus.nextDay;
    const band: DifficultyBand = cur.season.band;
    const clampedTier = clampTierToBand(cur.selectedDifficultyTier, band);
    const licenseId = cur.lastSelectedLicenseId ?? cur.licenseId ?? 'license_shaker';
    const licenseDef = LICENSES_BY_ID[licenseId];
    const starterId = licenseDef?.legacyStarterId ?? 'starter_boba_king';
    const mods = resolveLicenseModifiers(licenseId, starterId);

    // 2026-12-15 revised Spec (R3): starting a weekend advance run immediately records start-of-run deferral
    // so today's gossip/date episode enters the rerun pool regardless of win/lose/abandon.
    let nextNarrativeProgress = markWeekendAdvanceStarted(cur.narrativeProgress, cal.dateTaipei);
    const weekIdx = getWeekIndexOfMonth(cal.dateTaipei);
    if (cal.weekday === 6 || cal.weekday === 0) {
      const scheduledWkEp = getWeekendChapterSlotEpisode(weekIdx, cal.weekday as 6 | 0);
      if (scheduledWkEp) {
        nextNarrativeProgress = deferWeekendEpisode(nextNarrativeProgress, scheduledWkEp.id);
      }
    }
    let nextWeekend = cur.weekend;
    if (sched.event && !sched.isFreeMarketFallback) {
      nextWeekend = recordEventParticipation(cur.weekend, cal.weekendId, sched.event);
    }
    saveMetaRetention(
      buildMetaRetentionFromState(cur, {
        weekend: nextWeekend,
        narrativeProgress: nextNarrativeProgress,
      })
    );

    const stage = getStageForDay(targetDay);
    const layout = LAYOUTS_BY_ID[stage.layoutId];
    const prng0 = createPrng(`wk-advance-${cal.dateTaipei}-d${targetDay}-${Date.now()}`);
    const effectiveSpawners = getEffectiveSpawners(targetDay, starterId, licenseId);
    const built = initializeStageBoard({
      layout,
      activeSpawners: stage.activeSpawners,
      starterId,
      licenseId,
      licenseModifiers: mods,
      prng: prng0,
    });

    // Rule 7: Weekend mainline advance bounty slot uses weekend limited orders (§5.4), NOT small errands
    const limitedTemplates = sched.event
      ? getLimitedOrderTemplatesForEvent(sched.event.eventId)
      : [];
    const weekendLimitedOrder =
      sched.event && limitedTemplates.length > 0
        ? { eventId: sched.event.eventId, templates: limitedTemplates }
        : null;

    const ord = generateOrdersForStage({
      day: targetDay,
      activeSpawners: effectiveSpawners,
      prng: built.prng,
      licenseId,
      licenseModifiers: mods,
      band,
      weekendLimitedOrder,
    });

    const tierCfg = getDifficultyTier(clampedTier);
    const baseSteps = Math.max(1, stage.maxSteps + tierCfg.stepModifier);
    const adjustedSteps = Math.max(1, Math.round(baseSteps * (mods.stageStepsMultiplier ?? 1)));
    const adjustedTarget = Math.round(
      stage.targetScore * tierCfg.targetScoreMult * (mods.stageTargetScoreMultiplier ?? 1)
    );
    const metaUnlocked = loadMetaUnlocked();
    const features = metaUnlocked
      ? getUnlockedFeaturesForDay(7)
      : getUnlockedFeaturesForDay(targetDay);
    const introEp = resolveMainlineIntroEpisode(
      {
        season: cur.season,
        narrativeProgress: nextNarrativeProgress,
        seasonBusinessDaysOverride: cur.seasonBusinessDaysOverride,
      },
      now
    );

    set({
      phase: introEp ? 'DIALOGUE_LOCK' : 'IDLE',
      narrativeProgress: nextNarrativeProgress,
      activeRunMode: 'weekend_advance',
      activeWeekendId: cal.weekendId,
      activeWeekendEventId: sched.event?.eventId ?? null,
      practiceStartDateTaipei: null,
      advanceStartDateTaipei: cal.dateTaipei,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      pendingStreetRewards: [],
      pendingPostWeekendRestore: null,
      activeCupSession: null,
      weekend: nextWeekend,
      showWeekendMarket: false,
      showEventCodex: false,
      showSeasonSelect: false,
      showSeasonSummary: false,
      showStarterSelect: false,
      settlement: null,
      lastCupSettlement: null,
      day: targetDay,
      starterId,
      licenseId,
      offeredLicenseIds: [licenseId],
      tierAtDayStart: clampedTier,
      bandAtDayStart: band,
      seasonIdAtDayStart: cal.seasonId,
      orderRefreshesLeft: mods.freeOrderRefreshesPerStage ?? 0,
      prngState: ord.nextPrng,
      board: built.board,
      rows: built.rows,
      cols: built.cols,
      jokers: [],
      stepsLeft: adjustedSteps,
      stageScore: 0,
      targetScore: adjustedTarget,
      shopGold: parkedMain ? 0 : cur.shopGold,
      orders: ord.orders,
      bountyRefreshCount: 0,
      usedErrandKindsToday: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: features,
      discoveredItemIds: mergeDiscoveredItems(
        cur.discoveredItemIds.length > 0 ? cur.discoveredItemIds : DEFAULT_DISCOVERED_ITEMS,
        extractBoardItemIds(built.board)
      ),
      maxJokerSlots: DEFAULT_MAX_JOKER_SLOTS,
      pendingBoosters: [],
      activeInsuranceSteps: 0,
      teaBrickCharges: 0,
      streetEventsTriggeredToday: 0,
      overdraftStepsUsed: 0,
      comboCount: 0,
      stepRefundsThisStage: 0,
      darkDeliveryStepBonusesThisRun: 0,
      cheerCupTriggeredForStreak: false,
      freeMovesLeft: 3,
      currentRunId: generateRunId(),
      ordersDeliveredThisStage: 0,
      stepTickCount: 0,
      activeEpisode: introEp ?? null,
      activeEpisodeFromArchive: false,
      dialogueLineIndex: 0,
      activeDayGuideDay: null,
      lastActionToast: `週末主線推進（B${advStatus.nextBusinessDay} · Day ${targetDay}）開張！通關推進進度，本局不計入賽季主榜。`,
    });

    writeAtomicSnapshot(get());
    return true;
  },

  tickCupPlayTime: () => {
    const cur = get();
    if (cur.activeRunMode !== 'weekend_cup' || !cur.activeCupSession || cur.phase !== 'IDLE') {
      return;
    }
    const updated = touchCupSessionActivity(cur.activeCupSession);
    if (updated) {
      set({ activeCupSession: updated });
    }
  },

  watchWeekendGossip: (episodeId, options) => {
    const cur = get();
    const ep = EPISODES_BY_ID[episodeId];
    if (!ep) return false;
    const cal = getCalendarState(options?.now);
    const eventId = ep.triggerCondition.eventId;
    const characterId = ep.triggerCondition.characterId ?? 'bobo';

    // N1: Enforce archive & active-weekend gating inside the store slice
    if (options?.fromArchive) {
      if (!cur.weekend.gossipArchive.includes(episodeId)) {
        set({ lastActionToast: '這則八卦尚未在週末市集解鎖喔！' });
        return false;
      }
      set({
        phase: 'DIALOGUE_LOCK',
        activeEpisode: ep,
        activeEpisodeFromArchive: true,
        dialogueLineIndex: 0,
        pendingWeekendGossipReward: null,
        showEventCodex: false,
      });
      return true;
    }

    if (!cal.isWeekend) {
      set({ lastActionToast: '八卦攤只在週末市集開張，已看過的可在活動集章冊回看！' });
      return false;
    }

    const sched = resolveWeekendSchedule(cal.weekendId);
    if (
      !sched.event ||
      sched.isFreeMarketFallback ||
      !eventId ||
      sched.event.eventId !== eventId ||
      !sched.event.gossipEpisodeIds.includes(episodeId)
    ) {
      set({ lastActionToast: '這則八卦非本週末活動內容，請等待對應活動復刻！' });
      return false;
    }

    // N6: Second gossip episode unlocks once character affinity >= 1 (e.g. after 1st gossip or 1 limited order)
    const epIndex = sched.event.gossipEpisodeIds.indexOf(episodeId);
    const charAffinity = cur.weekend.affinity[characterId] ?? 0;
    const alreadySeen = cur.weekend.gossipArchive.includes(episodeId);
    if (epIndex >= 1 && !alreadySeen && charAffinity < 1) {
      set({ lastActionToast: '先看第一則八卦或完成一筆限定單累積好感，即可解鎖進階八卦！' });
      return false;
    }

    // N1: Grant archive & affinity upon dialogue completion/skip rather than immediately on open
    set({
      phase: 'DIALOGUE_LOCK',
      activeEpisode: ep,
      activeEpisodeFromArchive: false,
      dialogueLineIndex: 0,
      pendingWeekendGossipReward: WEEKEND_EVENTS_BY_ID[eventId]
        ? {
            weekendId: cal.weekendId,
            eventId,
            episodeId,
            characterId,
          }
        : null,
      showEventCodex: false,
    });
    return true;
  },

  openWeekendGacha: (poolId) => {
    const cal = getCalendarState();
    const sched = resolveWeekendSchedule(cal.weekendId);
    const resolvedPoolId = poolId ?? sched.event?.gachaPoolId ?? 'weekend';
    set({
      showGachaDressing: true,
      gachaDefaultTab: 'gacha',
      gachaInitialPoolId: resolvedPoolId,
      showWeekendMarket: false,
    });
  },

  claimWeekendCupReward: (weekendId, band) => {
    const cur = get();
    const res = markCupClaimRewarded(cur.leaderboard, weekendId, band, getNow());
    if (!res.claim) return null;
    if (!res.newlyClaimed) return res.claim;

    const ownedSet = new Set(cur.weekend.ownedRewardIds);
    for (const rid of res.claim.rewardIds) {
      ownedSet.add(rid);
    }
    const nextWeekend = {
      ...cur.weekend,
      ownedRewardIds: Array.from(ownedSet),
    };
    set({
      leaderboard: res.nextState,
      weekend: nextWeekend,
      lastActionToast: `已領取 ${weekendId} 週末競速盃紀念獎勵！`,
    });
    saveMetaRetention(
      buildMetaRetentionFromState(get(), {
        leaderboard: res.nextState,
        weekend: nextWeekend,
      })
    );
    return res.claim;
  },

  setMockClockIso: (iso) => {
    if (!iso) {
      setClockForTest(null);
      const cal = getCalendarState();
      set((s) => ({
        clockRevision: s.clockRevision + 1,
        ...(cal.isWeekend ? {} : { showWeekendMarket: false }),
        lastActionToast: '已恢復系統時間（台北時間）',
      }));
      return;
    }
    const fixed = new Date(iso);
    if (Number.isNaN(fixed.getTime())) return;
    setClockForTest(() => new Date(fixed.getTime()));
    const cal = getCalendarState(fixed);
    set((s) => ({
      clockRevision: s.clockRevision + 1,
      ...(cal.isWeekend ? {} : { showWeekendMarket: false }),
      lastActionToast: `模擬日期：${cal.dateTaipei}（${cal.isWeekend ? '週末公休' : '平日營業'}）`,
    }));
  },
});

/** Clear active snapshot helper if needed when returning to market. */
export function clearActiveRunStorage(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}
