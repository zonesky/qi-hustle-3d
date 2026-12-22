import {
  DAY_COACH_MISSIONS,
  DEFAULT_MAX_JOKER_SLOTS,
  EPISODES_BY_ID,
  LAYOUTS_BY_ID,
  LICENSES_BY_ID,
  SHOP_BOOSTERS_BY_ID,
  WEEKEND_EVENTS_BY_ID,
  getDifficultyTier,
  getStageForDay,
  getUnlockedFeaturesForDay,
  hasGuidesForDay,
  mapLegacyStarterToLicenseId,
  resolveLicenseModifiers,
} from '../../data';
import {
  applyEpisodeCompletion,
  applyThunderStrike,
  clampTierToBand,
  cloneBoard,
  createPrng,
  deferWeekendEpisode,
  drawLicenseOffers,
  ensureSeasonCurrent,
  generateOrdersForStage,
  getCalendarState,
  getLimitedOrderTemplatesForEvent,
  getNextBusinessDayToPlay,
  getNow,
  getPlayableCells,
  getWeekIndexOfMonth,
  getWeekdaysInSeasonMonth,
  getWeekendChapterSlotEpisode,
  initializeStageBoard,
  isTierAllowed,
  lockSeasonBand,
  markWeekendAdvanceStarted,
  markWeekendStoryTriggeredToday,
  migrateRunSnapshot,
  normalizeBoardIceCountdowns,
  recordEventParticipation,
  recordGossipEpisodeSeen,
  recordSeasonRunStart,
  resolveEpisodesDetailed,
  resolveWeekendSchedule,
  settleCupRewardsIfNeeded,
  settleLeaderboardSeasonsIfNeeded,
  settleRaceState,
  softResetRaceSeason,
} from '../../engine';
import { audioManager } from '../../audio/audioManager';
import {
  DEFAULT_DISCOVERED_ITEMS,
  MAX_DAILY_STREET_EVENTS,
  STORAGE_KEY,
  type GameSliceCreator,
  type GameStoreState,
  applyInRunRepeatableGold,
  buildClearedBoardPatch,
  buildMetaRetentionFromState,
  checkImmediateSettlement,
  clearRestoredMainPhaseStorage,
  extractBoardItemIds,
  generateRunId,
  getEffectiveSpawners,
  isMidDayInProgress,
  loadMetaRetention,
  loadMetaUnlocked,
  loadRestoredMainPhasePatch,
  mergeDiscoveredItems,
  resolveMainlineIntroEpisode,
  restoreParkedMainRunPatch,
  saveCoachCompletedDays,
  saveMetaRetention,
  writeAtomicSnapshot,
} from '../storeHelpers';

export type LifecycleSlice = Pick<
  GameStoreState,
  | 'hydrateFromStorage'
  | 'unlockShutter'
  | 'startNewRun'
  | 'selectStarterAndStart'
  | 'selectLicenseAndStart'
  | 'rerollOfferedLicenses'
  | 'advanceDialogue'
  | 'skipDialogue'
  | 'watchStoryEpisode'
  | 'triggerWeekendStoryLogin'
  | 'restartRun'
  | 'enqueueEvent'
  | 'flushPendingQueue'
  | 'setHintPair'
  | 'setHapticsEnabled'
  | 'setHighlightedSpawnerId'
  | 'setDragHoveredOrderId'
  | 'setSelectedOrderId'
  | 'setActionToast'
  | 'setShowRecipeBook'
  | 'setShowGachaDressing'
  | 'ensureSeasonRollover'
  | 'selectSeasonBand'
  | 'dismissSeasonSummary'
  | 'selectDifficultyTier'
  | 'triggerStreetEventReward'
  | 'dismissDayGuide'
  | 'advanceCoachEvent'
  | 'dismissCoach'
>;

export const createLifecycleSlice: GameSliceCreator<LifecycleSlice> = (set, get) => ({
  hydrateFromStorage: () => {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const meta = loadMetaRetention();
    let hasValidActiveRun = false;
    let parsedSnap: ReturnType<typeof migrateRunSnapshot> = null;
    let restoredPhasePatch: Partial<GameStoreState> | null = null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        parsedSnap = migrateRunSnapshot(JSON.parse(raw));
        if (!parsedSnap) {
          // B9 / R2 / S3: Discard corrupted snapshot so it can NEVER fall through into main settlement,
          // and recover ANY parked main state (board, shop_or_settle, or starter_select) safely.
          window.localStorage.removeItem(STORAGE_KEY);
          const recovered = restoreParkedMainRunPatch(0);
          if (recovered) {
            if (recovered.board && recovered.board.length > 0) {
              const recoveredRaw = window.localStorage.getItem(STORAGE_KEY);
              parsedSnap = recoveredRaw ? migrateRunSnapshot(JSON.parse(recoveredRaw)) : null;
            } else {
              restoredPhasePatch = recovered;
            }
          }
        }
        hasValidActiveRun = Boolean(parsedSnap);
      }
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
      parsedSnap = null;
      hasValidActiveRun = false;
    }

    // S3: If no active board snapshot exists, check for a persisted restored non-board main phase
    // (`shop_or_settle` or `starter_select`) or a leftover parked main run.
    if (!parsedSnap && !restoredPhasePatch) {
      restoredPhasePatch = loadRestoredMainPhasePatch();
      if (!restoredPhasePatch) {
        const recovered = restoreParkedMainRunPatch(0);
        if (recovered) {
          if (recovered.board && recovered.board.length > 0) {
            try {
              const recoveredRaw = window.localStorage.getItem(STORAGE_KEY);
              parsedSnap = recoveredRaw ? migrateRunSnapshot(JSON.parse(recoveredRaw)) : null;
              hasValidActiveRun = Boolean(parsedSnap);
            } catch {
              parsedSnap = null;
            }
          } else {
            restoredPhasePatch = recovered;
          }
        }
      }
    }

    // Checkpoint 1 (App boot): ensureSeasonCurrent (defer settlement if an active day is in progress)
    const rollover = ensureSeasonCurrent(meta.season, undefined, {
      isDayInProgress: hasValidActiveRun,
    });
    const activeSeason = rollover.season;
    const effectiveSelectedTier = activeSeason.band
      ? clampTierToBand(activeSeason.selectedTier, activeSeason.band)
      : activeSeason.selectedTier;

    // Race state hydration:
    // 1. Season rollover soft-resets ratings (U5) and voids any unfinished previous-season race (P1-7)
    //    WITHOUT deducting new-season Elo or consuming new-season daily count.
    // 2. Same-season timed-mode disconnect is auto-abandoned (§4.5).
    let hydratedRace = rollover.settledSummary ? softResetRaceSeason(meta.race) : meta.race;
    let raceHydrateChanged = Boolean(rollover.settledSummary);
    let crossSeasonRaceVoided = false;
    if (
      hydratedRace.activeSession &&
      hydratedRace.activeSession.config.seasonId !== activeSeason.seasonId
    ) {
      hydratedRace = {
        ...hydratedRace,
        activeRace: null,
        activeSession: null,
      };
      crossSeasonRaceVoided = true;
      raceHydrateChanged = true;
    }
    let timedAbandonedResult = null;
    if (
      hydratedRace.activeSession &&
      hydratedRace.activeSession.config.matchMode === 'timed' &&
      hydratedRace.activeSession.phase !== 'settled'
    ) {
      const abandonRes = settleRaceState({
        saveState: hydratedRace,
        session: hydratedRace.activeSession,
        abandoned: true,
        activeSeasonBand: activeSeason.band,
        grantTokensFn: () => false,
      });
      hydratedRace = abandonRes.nextSaveState;
      timedAbandonedResult = abandonRes.result;
      raceHydrateChanged = true;
    }

    const hydratedRacePhase = hydratedRace.activeSession
      ? hydratedRace.activeSession.phase
      : 'idle';
    // P1-9: If reloading during licensePick, reopen RaceModal immediately so resume/abandon is never stranded
    const shouldReopenRaceModal = hydratedRacePhase === 'licensePick';

    // Leaderboard monthly settlement check on boot (§5.5, idempotent) + Weekend Cup settlement on Monday+ (§5.3)
    const lbSettle = settleLeaderboardSeasonsIfNeeded({
      state: meta.leaderboard,
    });
    const cupSettle = settleCupRewardsIfNeeded({
      state: lbSettle.nextState,
    });
    const hydratedLeaderboard = cupSettle.nextState;
    const newlySettledLbClaim =
      lbSettle.newlySettledClaims.length > 0
        ? lbSettle.newlySettledClaims[lbSettle.newlySettledClaims.length - 1]
        : null;
    const lbHydrateChanged = hydratedLeaderboard !== meta.leaderboard;

    set({
      unlockedDifficultyTier: meta.unlockedDifficultyTier,
      selectedDifficultyTier: effectiveSelectedTier,
      highestClearDay: meta.highestClearDay,
      season: activeSeason,
      tierAtDayStart: effectiveSelectedTier,
      bandAtDayStart: activeSeason.band,
      seasonIdAtDayStart: activeSeason.seasonId,
      gacha: meta.gacha,
      gachaTickets: meta.gachaTickets,
      ownedCosmeticIds: meta.ownedCosmeticIds,
      characterLoadouts: meta.characterLoadouts,
      shopRenovations: meta.shopRenovations,
      lastSelectedLicenseId: meta.lastSelectedLicenseId ?? null,
      hasCompletedFirstLicensePick: Boolean(meta.hasCompletedFirstLicensePick),
      licenseMeta: meta.licenseMeta,
      race: hydratedRace,
      racePhase: hydratedRacePhase,
      showRaceModal: shouldReopenRaceModal,
      leaderboard: hydratedLeaderboard,
      weekend: meta.weekend,
      narrativeProgress: meta.narrativeProgress,
      ...(newlySettledLbClaim
        ? {
            pendingLeaderboardClaimSeasonId: newlySettledLbClaim.seasonId,
            showLeaderboardSettleModal: !rollover.settledSummary,
          }
        : {}),
      ...(timedAbandonedResult
        ? {
            raceLastResult: timedAbandonedResult,
            lastActionToast: '週末計時賽中斷視為棄賽，已自動結算。',
          }
        : crossSeasonRaceVoided
          ? {
              lastActionToast: '已換季，上一季未完成之檢定已自動作廢。',
            }
          : {}),
      showSeasonSummary: Boolean(rollover.settledSummary),
    });

    if (rollover.changed || raceHydrateChanged || lbHydrateChanged) {
      saveMetaRetention(
        buildMetaRetentionFromState(get(), {
          season: activeSeason,
          race: hydratedRace,
          leaderboard: hydratedLeaderboard,
          selectedDifficultyTier: effectiveSelectedTier,
        })
      );
    }

    if (!parsedSnap) {
      if (restoredPhasePatch) {
        set(restoredPhasePatch);
      }
      return;
    }
    const resolvedLicenseId = parsedSnap.licenseId ?? mapLegacyStarterToLicenseId(parsedSnap.starterId);
    const mods = resolveLicenseModifiers(resolvedLicenseId, parsedSnap.starterId);
    set({
      prngState: parsedSnap.prngState,
      day: parsedSnap.day,
      starterId: parsedSnap.starterId,
      licenseId: resolvedLicenseId,
      offeredLicenseIds: parsedSnap.offeredLicenseIds ?? [resolvedLicenseId],
      tierAtDayStart: parsedSnap.tierAtDayStart ?? effectiveSelectedTier,
      bandAtDayStart: parsedSnap.bandAtDayStart ?? null,
      seasonIdAtDayStart: parsedSnap.seasonIdAtDayStart ?? activeSeason.seasonId,
      licenseRerollUsed: false,
      orderRefreshesLeft: parsedSnap.orderRefreshesLeft ?? mods.freeOrderRefreshesPerStage ?? 0,
      board: normalizeBoardIceCountdowns(parsedSnap.board),
      rows: parsedSnap.rows,
      cols: parsedSnap.cols,
      jokers: parsedSnap.jokers,
      stepsLeft: parsedSnap.stepsLeft,
      stageScore: parsedSnap.stageScore,
      targetScore: parsedSnap.targetScore,
      shopGold: parsedSnap.shopGold,
      orders: parsedSnap.orders,
      bountyRefreshCount: parsedSnap.bountyRefreshCount ?? 0,
      usedErrandKindsToday: Array.isArray(parsedSnap.usedErrandKindsToday)
        ? parsedSnap.usedErrandKindsToday
        : [],
      recipeLevels: parsedSnap.recipeLevels,
      feverCharge: parsedSnap.feverCharge,
      flipTableUsed: parsedSnap.flipTableUsed,
      prdByproductMisses: parsedSnap.prdByproductMisses,
      prdShopRerollMisses: parsedSnap.prdShopRerollMisses,
      unlockedUiFeatures: parsedSnap.unlockedUiFeatures,
      discoveredItemIds: mergeDiscoveredItems(
        Array.isArray(parsedSnap.discoveredItemIds)
          ? parsedSnap.discoveredItemIds
          : DEFAULT_DISCOVERED_ITEMS,
        extractBoardItemIds(parsedSnap.board)
      ),
      seenGuideDays: Array.isArray(parsedSnap.seenGuideDays) ? parsedSnap.seenGuideDays : [],
      maxJokerSlots: parsedSnap.maxJokerSlots ?? DEFAULT_MAX_JOKER_SLOTS,
      pendingBoosters: Array.isArray(parsedSnap.pendingBoosters)
        ? parsedSnap.pendingBoosters.filter((id) => Boolean(SHOP_BOOSTERS_BY_ID[id]))
        : [],
      activeInsuranceSteps: parsedSnap.activeInsuranceSteps ?? 0,
      teaBrickCharges: parsedSnap.teaBrickCharges ?? 0,
      streetEventsTriggeredToday: parsedSnap.streetEventsTriggeredToday ?? 0,
      overdraftStepsUsed: parsedSnap.overdraftStepsUsed ?? 0,
      comboCount: parsedSnap.comboCount ?? 0,
      stepRefundsThisStage: parsedSnap.stepRefundsThisStage ?? 0,
      darkDeliveryStepBonusesThisRun: parsedSnap.darkDeliveryStepBonusesThisRun ?? 0,
      cheerCupTriggeredForStreak: Boolean(parsedSnap.cheerCupTriggeredForStreak),
      feverRemainingMs: 0,
      feverFreeSpawnsLeft: 0,
      freeMovesLeft: parsedSnap.freeMovesLeft ?? 3,
      currentRunId: parsedSnap.currentRunId ?? generateRunId(),
      ordersDeliveredThisStage: parsedSnap.ordersDeliveredThisStage ?? 0,
      stepTickCount: parsedSnap.stepTickCount ?? 0,
      activeRunMode: parsedSnap.runMode ?? 'main',
      activeWeekendId: parsedSnap.weekendId ?? null,
      activeWeekendEventId: parsedSnap.weekendEventId ?? null,
      practiceStartDateTaipei: parsedSnap.practiceStartDateTaipei ?? null,
      advanceStartDateTaipei: parsedSnap.advanceStartDateTaipei ?? null,
      weekendRepeatableGoldThisRun: parsedSnap.weekendRepeatableGoldThisRun ?? 0,
      weekendMilestoneGoldThisRun: parsedSnap.weekendMilestoneGoldThisRun ?? 0,
      pendingPostWeekendRestore: null,
      activeCupSession: parsedSnap.activeCupSession
        ? {
            ...parsedSnap.activeCupSession,
            // N4: Reset lastActivityAtMs on crash/reload resume so offline gap is not counted
            lastActivityAtMs: getNow().getTime(),
          }
        : null,
      lastMergeFx: null,
      iceSpreadAnim: null,
    });
  },

  unlockShutter: () => {
    const state = get();
    let hasValidSavedRun = false;
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        try {
          hasValidSavedRun = Boolean(migrateRunSnapshot(JSON.parse(raw)));
        } catch {
          hasValidSavedRun = false;
        }
      }
    }
    if (hasValidSavedRun) {
      const openGuide =
        hasGuidesForDay(state.day) && !state.seenGuideDays.includes(state.day)
          ? state.day
          : null;
      set({
        phase: 'IDLE',
        audioUnlocked: true,
        showSeasonSelect: false,
        showSeasonSummary: false,
        showStarterSelect: false,
        activeDayGuideDay: openGuide,
      });
      const settlePatch = checkImmediateSettlement(get());
      if (settlePatch) {
        set(settlePatch);
        writeAtomicSnapshot(get());
      }
      return;
    }

    // Checkpoint 2 (Before starting a day): ensureSeasonCurrent
    const settled = get().ensureSeasonRollover();
    const latest = get();
    if (settled || latest.showSeasonSummary) {
      set({
        phase: 'IDLE',
        audioUnlocked: true,
        showSeasonSummary: true,
        showSeasonSelect: false,
        showStarterSelect: false,
        activeEpisode: null,
        activeDayGuideDay: null,
      });
      return;
    }

    // No active run & band not locked -> open Season Band Selection first (no snapshot written yet)
    if (latest.season.band === null) {
      set({
        phase: 'IDLE',
        audioUnlocked: true,
        showSeasonSelect: true,
        showStarterSelect: false,
        activeEpisode: null,
        activeDayGuideDay: null,
      });
      return;
    }

    // S3: Preserve hydrated non-board restored main phase (`SHOP_PHASE` / `STAGE_SETTLE` / `starter_select`)
    const hasRestoredMainPhase =
      Boolean(loadRestoredMainPhasePatch()) ||
      latest.phase === 'SHOP_PHASE' ||
      (latest.phase === 'STAGE_SETTLE' &&
        latest.settlement !== null &&
        !latest.settlement.isWeekendPractice &&
        !latest.settlement.isWeekendAdvance) ||
      (latest.showStarterSelect && latest.offeredLicenseIds.length > 0);

    const hasBlockingRestoredState =
      hasRestoredMainPhase ||
      latest.phase === 'SHOP_PHASE' ||
      latest.phase === 'STAGE_SETTLE' ||
      latest.phase === 'DIALOGUE_LOCK' ||
      latest.settlement !== null ||
      latest.showStarterSelect ||
      latest.showSeasonSummary ||
      latest.showSeasonSelect ||
      latest.showLeaderboardModal ||
      latest.activeEpisode !== null;

    // Weekend branching (§5.1):
    // - New players (no cleared day & never picked a license) still run D1 tutorial first.
    // - Returning players on Sat/Sun (Asia/Taipei) enter the Weekend Market (巷口市集) without advancing main Day.
    const isNewPlayer = !latest.hasCompletedFirstLicensePick && latest.highestClearDay === 0;
    const cal = getCalendarState();
    if (cal.isWeekend && !isNewPlayer) {
      const sched = resolveWeekendSchedule(cal.weekendId);
      let nextWeekend = latest.weekend;
      if (sched.event && !sched.isFreeMarketFallback) {
        nextWeekend = recordEventParticipation(latest.weekend, cal.weekendId, sched.event);
        saveMetaRetention(buildMetaRetentionFromState(latest, { weekend: nextWeekend }));
      }
      // S1: Preserve restored mid-flow state (shop/settle/starter draft/settlement/dialogue) without
      // auto-triggering weekend gossip or consuming the daily 1-episode trigger marker prematurely.
      if (hasBlockingRestoredState) {
        set({
          phase: latest.phase === 'TITLE_LOCKED' ? 'IDLE' : latest.phase,
          audioUnlocked: true,
          weekend: nextWeekend,
          showSeasonSelect: latest.showSeasonSelect,
          showSeasonSummary: latest.showSeasonSummary,
          showStarterSelect: latest.showStarterSelect,
          showWeekendMarket: false,
        });
        return;
      }
      // B1 / S3: Clear phantom board when entering fresh weekend market
      const clearedPatch = !hasValidSavedRun ? buildClearedBoardPatch() : {};
      set({
        ...clearedPatch,
        phase: 'IDLE',
        audioUnlocked: true,
        weekend: nextWeekend,
        showSeasonSelect: false,
        showSeasonSummary: false,
        showStarterSelect: false,
        showWeekendMarket: true,
        activeEpisode: null,
        activeDayGuideDay: null,
      });
      // R3: Auto-trigger weekend chapter gossip/date on weekend login (gated by B1, start-of-run advance deferral, max 1/day)
      get().triggerWeekendStoryLogin();
      return;
    }

    if (hasRestoredMainPhase) {
      set({
        audioUnlocked: true,
        showSeasonSelect: false,
        showSeasonSummary: false,
      });
      return;
    }

    // All bands (novice/normal/expert) proceed to License Draft before Day 1 dialogue (§3.3)
    const isFirstRun = !latest.hasCompletedFirstLicensePick;
    const drawSeedPrng = createPrng(`qi-hustle-license-${Date.now()}`);
    const drawRes = drawLicenseOffers({
      prng: drawSeedPrng,
      isFirstRun,
      excludeLicenseId: latest.lastSelectedLicenseId,
      unlockedLicenseIds: latest.licenseMeta.unlockedLicenseIds,
      band: latest.season.band,
    });
    set({
      phase: 'IDLE',
      audioUnlocked: true,
      licenseId: null,
      offeredLicenseIds: drawRes.offeredLicenseIds,
      licenseRerollUsed: false,
      prngState: drawRes.prng,
      showSeasonSelect: false,
      showStarterSelect: true,
      activeEpisode: null,
      activeDayGuideDay: null,
    });
  },

  startNewRun: (starterId, startDay = 1, licenseId = null) => {
    // Checkpoint 2 (Before starting a day): ensure season current & band locked (§4.1, §4.2)
    const rolled = get().ensureSeasonRollover();
    const curState = get();
    if (rolled || curState.showSeasonSummary) {
      set({ showSeasonSummary: true, showSeasonSelect: false, showStarterSelect: false });
      return;
    }
    if (curState.season.band === null) {
      set({ showSeasonSelect: true, showStarterSelect: false });
      return;
    }

    const activeBand = curState.season.band;
    const effectiveLicenseId = licenseId ?? mapLegacyStarterToLicenseId(starterId);
    const licenseDef = LICENSES_BY_ID[effectiveLicenseId];
    const resolvedStarterId = licenseDef?.legacyStarterId ?? starterId;
    const mods = resolveLicenseModifiers(effectiveLicenseId, resolvedStarterId);

    const stage = getStageForDay(startDay);
    const layout = LAYOUTS_BY_ID[stage.layoutId];
    const prng0 = createPrng(`qi-hustle-${Date.now()}`);
    const effectiveSpawners = getEffectiveSpawners(startDay, resolvedStarterId, effectiveLicenseId);
    const built = initializeStageBoard({
      layout,
      activeSpawners: stage.activeSpawners,
      starterId: resolvedStarterId,
      licenseId: effectiveLicenseId,
      licenseModifiers: mods,
      prng: prng0,
    });
    // Rule 4 (Issue #18 comment 7724257881): New player weekend D1 tutorial counts as today's 1 weekend mainline advance
    const cal = getCalendarState();
    const isWeekendNewPlayerD1 =
      cal.isWeekend && startDay === 1 && curState.highestClearDay === 0;
    const wkSched = isWeekendNewPlayerD1 ? resolveWeekendSchedule(cal.weekendId) : null;
    const wkLimitedTemplates =
      wkSched?.event ? getLimitedOrderTemplatesForEvent(wkSched.event.eventId) : [];
    const weekendLimitedOrder =
      isWeekendNewPlayerD1 && wkSched?.event && wkLimitedTemplates.length > 0
        ? { eventId: wkSched.event.eventId, templates: wkLimitedTemplates }
        : null;

    const ord = generateOrdersForStage({
      day: startDay,
      activeSpawners: effectiveSpawners,
      prng: built.prng,
      licenseId: effectiveLicenseId,
      licenseModifiers: mods,
      band: activeBand,
      weekendLimitedOrder,
    });
    const metaUnlocked = loadMetaUnlocked();
    const features = metaUnlocked
      ? getUnlockedFeaturesForDay(7)
      : getUnlockedFeaturesForDay(startDay);

    const weekIdx = getWeekIndexOfMonth(cal.dateTaipei);
    let nextNarrativeProgress = curState.narrativeProgress;
    if (isWeekendNewPlayerD1 && (cal.weekday === 6 || cal.weekday === 0)) {
      nextNarrativeProgress = markWeekendAdvanceStarted(nextNarrativeProgress, cal.dateTaipei);
      const scheduledWkEp = getWeekendChapterSlotEpisode(weekIdx, cal.weekday as 6 | 0);
      if (scheduledWkEp) {
        nextNarrativeProgress = deferWeekendEpisode(nextNarrativeProgress, scheduledWkEp.id);
      }
    }
    const introEp = resolveMainlineIntroEpisode({
      season: curState.season,
      narrativeProgress: nextNarrativeProgress,
      seasonBusinessDaysOverride: curState.seasonBusinessDaysOverride,
    });
    const clampedTier = clampTierToBand(curState.selectedDifficultyTier, activeBand);
    const tierCfg = getDifficultyTier(clampedTier);
    const baseSteps = Math.max(1, stage.maxSteps + tierCfg.stepModifier);
    const adjustedSteps = Math.max(1, Math.round(baseSteps * (mods.stageStepsMultiplier ?? 1)));
    const adjustedTarget = Math.round(
      stage.targetScore * tierCfg.targetScoreMult * (mods.stageTargetScoreMultiplier ?? 1)
    );

    const nextSeason = recordSeasonRunStart({
      ...curState.season,
      selectedTier: clampedTier,
    });
    saveMetaRetention(
      buildMetaRetentionFromState(curState, {
        season: nextSeason,
        selectedDifficultyTier: clampedTier,
        narrativeProgress: nextNarrativeProgress,
      })
    );

    clearRestoredMainPhaseStorage();
    set({
      activeRunMode: isWeekendNewPlayerD1 ? 'weekend_advance' : 'main',
      activeWeekendId: isWeekendNewPlayerD1 ? cal.weekendId : null,
      activeWeekendEventId: isWeekendNewPlayerD1 ? (wkSched?.event?.eventId ?? null) : null,
      practiceStartDateTaipei: null,
      advanceStartDateTaipei: isWeekendNewPlayerD1 ? cal.dateTaipei : null,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      pendingPostWeekendRestore: null,
      activeCupSession: null,
      showWeekendMarket: false,
      day: startDay,
      starterId: resolvedStarterId,
      licenseId: effectiveLicenseId,
      selectedDifficultyTier: clampedTier,
      season: nextSeason,
      tierAtDayStart: clampedTier,
      bandAtDayStart: activeBand,
      seasonIdAtDayStart: nextSeason.seasonId,
      orderRefreshesLeft: mods.freeOrderRefreshesPerStage ?? 0,
      prngState: ord.nextPrng,
      board: built.board,
      rows: built.rows,
      cols: built.cols,
      jokers: [],
      stepsLeft: adjustedSteps,
      stageScore: 0,
      targetScore: adjustedTarget,
      shopGold: 0,
      orders: ord.orders,
      bountyRefreshCount: 0,
      usedErrandKindsToday: [],
      selectedOrderId: null,
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      feverRemainingMs: 0,
      feverFreeSpawnsLeft: 0,
      freeMovesLeft: 3,
      coachCurrentStep: 0,
      coachDismissedForRun: false,
      stepTickCount: 0,
      currentRunId: generateRunId(),
      ordersDeliveredThisStage: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: features,
      discoveredItemIds: mergeDiscoveredItems(
        DEFAULT_DISCOVERED_ITEMS,
        extractBoardItemIds(built.board)
      ),
      seenGuideDays: [],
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
      lastMergeFx: null,
      pendingQueue: [],
      pendingStreetRewards: [],
      inspectedTarget: null,
      highlightedSpawnerId: null,
      lastScoreBreakdown: null,
      softlockWarning: false,
      hintPair: null,
      settlement: null,
      showSeasonSelect: false,
      showStarterSelect: false,
      narrativeProgress: nextNarrativeProgress,
      activeEpisode: introEp ?? null,
      activeEpisodeFromArchive: false,
      dialogueLineIndex: 0,
      activeDayGuideDay: !introEp && hasGuidesForDay(startDay) ? startDay : null,
      phase: introEp ? 'DIALOGUE_LOCK' : 'IDLE',
    });

    if (!introEp) {
      writeAtomicSnapshot(get());
    }
  },

  selectStarterAndStart: (starterId) => {
    const mapped = mapLegacyStarterToLicenseId(starterId);
    get().selectLicenseAndStart(mapped);
  },

  selectLicenseAndStart: (licenseId) => {
    const state = get();
    const def = LICENSES_BY_ID[licenseId];
    if (!def) return;
    set({
      lastSelectedLicenseId: licenseId,
      hasCompletedFirstLicensePick: true,
    });
    saveMetaRetention(
      buildMetaRetentionFromState(state, {
        lastSelectedLicenseId: licenseId,
        hasCompletedFirstLicensePick: true,
      })
    );
    get().startNewRun(def.legacyStarterId, 1, licenseId);
  },

  rerollOfferedLicenses: () => {
    const state = get();
    if (!state.showStarterSelect || state.licenseRerollUsed) return;
    const drawRes = drawLicenseOffers({
      prng: state.prngState,
      isFirstRun: false,
      excludeLicenseId: state.lastSelectedLicenseId,
      isReroll: true,
      previousOfferIds: state.offeredLicenseIds,
      unlockedLicenseIds: state.licenseMeta.unlockedLicenseIds,
      band: state.season.band,
    });
    set({
      offeredLicenseIds: drawRes.offeredLicenseIds,
      licenseRerollUsed: true,
      prngState: drawRes.prng,
    });
  },

  advanceDialogue: () => {
    const state = get();
    if (!state.activeEpisode) {
      if (state.settlement) {
        set({ phase: 'STAGE_SETTLE', dialogueLineIndex: 0, activeEpisodeFromArchive: false });
        return;
      }
      const openGuide =
        hasGuidesForDay(state.day) && !state.seenGuideDays.includes(state.day)
          ? state.day
          : null;
      set({
        phase: 'IDLE',
        dialogueLineIndex: 0,
        activeEpisodeFromArchive: false,
        activeDayGuideDay: openGuide,
      });
      writeAtomicSnapshot(get());
      return;
    }
    const ep = state.activeEpisode;
    const fromArchive = state.activeEpisodeFromArchive;
    const nextIdx = state.dialogueLineIndex + 1;
    if (nextIdx < ep.lines.length) {
      set({ dialogueLineIndex: nextIdx });
      return;
    }

    const comp = applyEpisodeCompletion(state.narrativeProgress, ep, {
      seasonId: state.season.seasonId,
      skipped: false,
      fromArchive,
    });
    const nextNarrative = comp.progress;

    if (ep.category === 'weekend_gossip' || ep.category === 'weekend_date') {
      let nextWeekend = state.weekend;
      let toastMsg: string | null = null;
      const pending = state.pendingWeekendGossipReward;
      if (!fromArchive && pending && WEEKEND_EVENTS_BY_ID[pending.eventId]) {
        const res = recordGossipEpisodeSeen(
          state.weekend,
          pending.weekendId,
          WEEKEND_EVENTS_BY_ID[pending.eventId],
          pending.episodeId,
          pending.characterId
        );
        nextWeekend = res.progress;
        if (res.affinityGained > 0) {
          toastMsg = `已收錄八卦「${ep.title}」進集章冊，好感度 +${res.affinityGained}！`;
        }
      } else if (!fromArchive && comp.achievementPointsGained > 0) {
        toastMsg = `完成「${ep.title}」，成就點 +${comp.achievementPointsGained}！`;
      }
      saveMetaRetention(
        buildMetaRetentionFromState(state, {
          weekend: nextWeekend,
          narrativeProgress: nextNarrative,
        })
      );
      set({
        activeEpisode: null,
        activeEpisodeFromArchive: false,
        dialogueLineIndex: 0,
        pendingWeekendGossipReward: null,
        weekend: nextWeekend,
        narrativeProgress: nextNarrative,
        phase: 'IDLE',
        showWeekendMarket: fromArchive ? false : getCalendarState().isWeekend,
        ...(toastMsg ? { lastActionToast: toastMsg } : {}),
      });
    } else if (state.settlement) {
      let toastMsg: string | null = null;
      if (!fromArchive && comp.unlockedClueId) {
        toastMsg = `解鎖主線線索！可至圖鑑查看。`;
      } else if (!fromArchive && comp.achievementPointsGained > 0) {
        toastMsg = `完成「${ep.title}」，成就點 +${comp.achievementPointsGained}！`;
      }
      saveMetaRetention(
        buildMetaRetentionFromState(state, {
          narrativeProgress: nextNarrative,
        })
      );
      set({
        activeEpisode: null,
        activeEpisodeFromArchive: false,
        dialogueLineIndex: 0,
        narrativeProgress: nextNarrative,
        phase: 'STAGE_SETTLE',
        ...(toastMsg ? { lastActionToast: toastMsg } : {}),
      });
    } else {
      saveMetaRetention(
        buildMetaRetentionFromState(state, {
          narrativeProgress: nextNarrative,
        })
      );
      const openGuide =
        !fromArchive && hasGuidesForDay(state.day) && !state.seenGuideDays.includes(state.day)
          ? state.day
          : null;
      set({
        activeEpisode: null,
        activeEpisodeFromArchive: false,
        dialogueLineIndex: 0,
        narrativeProgress: nextNarrative,
        phase: 'IDLE',
        activeDayGuideDay: openGuide,
      });
      if (!fromArchive) {
        writeAtomicSnapshot(get());
        get().flushPendingQueue();
      }
    }
  },

  skipDialogue: () => {
    const state = get();
    const ep = state.activeEpisode;
    const fromArchive = state.activeEpisodeFromArchive;
    if (!ep) {
      if (state.settlement) {
        set({ phase: 'STAGE_SETTLE', dialogueLineIndex: 0, activeEpisodeFromArchive: false });
        return;
      }
      set({ phase: 'IDLE', dialogueLineIndex: 0, activeEpisodeFromArchive: false });
      return;
    }

    const comp = applyEpisodeCompletion(state.narrativeProgress, ep, {
      seasonId: state.season.seasonId,
      skipped: !fromArchive,
      fromArchive,
    });
    const nextNarrative = comp.progress;

    if (ep.category === 'weekend_gossip' || ep.category === 'weekend_date') {
      let nextWeekend = state.weekend;
      let toastMsg: string | null = null;
      const pending = state.pendingWeekendGossipReward;
      if (!fromArchive && pending && WEEKEND_EVENTS_BY_ID[pending.eventId]) {
        const res = recordGossipEpisodeSeen(
          state.weekend,
          pending.weekendId,
          WEEKEND_EVENTS_BY_ID[pending.eventId],
          pending.episodeId,
          pending.characterId
        );
        nextWeekend = res.progress;
        if (res.affinityGained > 0) {
          toastMsg = `已收錄八卦「${ep.title}」進集章冊，好感度 +${res.affinityGained}！`;
        }
      }
      saveMetaRetention(
        buildMetaRetentionFromState(state, {
          weekend: nextWeekend,
          narrativeProgress: nextNarrative,
        })
      );
      set({
        activeEpisode: null,
        activeEpisodeFromArchive: false,
        dialogueLineIndex: 0,
        pendingWeekendGossipReward: null,
        weekend: nextWeekend,
        narrativeProgress: nextNarrative,
        phase: 'IDLE',
        showWeekendMarket: fromArchive ? false : getCalendarState().isWeekend,
        ...(toastMsg ? { lastActionToast: toastMsg } : {}),
      });
      return;
    }

    saveMetaRetention(
      buildMetaRetentionFromState(state, {
        narrativeProgress: nextNarrative,
      })
    );

    if (state.settlement) {
      set({
        activeEpisode: null,
        activeEpisodeFromArchive: false,
        dialogueLineIndex: 0,
        narrativeProgress: nextNarrative,
        phase: 'STAGE_SETTLE',
        ...(!fromArchive ? { lastActionToast: '已跳過劇情（圖鑑標記「未讀」，隨時可回看補讀）' } : {}),
      });
      return;
    }
    const openGuide =
      !fromArchive && hasGuidesForDay(state.day) && !state.seenGuideDays.includes(state.day)
        ? state.day
        : null;
    set({
      activeEpisode: null,
      activeEpisodeFromArchive: false,
      dialogueLineIndex: 0,
      narrativeProgress: nextNarrative,
      phase: 'IDLE',
      activeDayGuideDay: openGuide,
      ...(!fromArchive ? { lastActionToast: '已跳過劇情（圖鑑標記「未讀」，隨時可回看補讀）' } : {}),
    });
    if (!fromArchive) {
      writeAtomicSnapshot(get());
      get().flushPendingQueue();
    }
  },

  watchStoryEpisode: (episodeId, options) => {
    const state = get();
    const ep = EPISODES_BY_ID[episodeId];
    if (!ep) return false;
    const fromArchive = options?.fromArchive ?? state.narrativeProgress.seenEpisodeIds.includes(episodeId);
    set({
      phase: 'DIALOGUE_LOCK',
      activeEpisode: ep,
      activeEpisodeFromArchive: fromArchive,
      dialogueLineIndex: 0,
      pendingWeekendGossipReward: null,
      showRecipeBook: false,
      showEventCodex: false,
    });
    return true;
  },

  triggerWeekendStoryLogin: (options) => {
    const state = get();
    const cal = getCalendarState(options?.now);
    const weekIndex = getWeekIndexOfMonth(cal.dateTaipei);
    const availableBusinessDays =
      state.seasonBusinessDaysOverride ?? getWeekdaysInSeasonMonth(state.season.seasonId);
    const startedAdvanceToday = Boolean(
      options?.hasPlayedAdvanceToday ||
        state.narrativeProgress.weekendAdvanceStartedDates?.includes(cal.dateTaipei) ||
        state.weekend.weekendMainlineAdvance?.[cal.dateTaipei]
    );
    const res = resolveEpisodesDetailed({
      seasonId: state.season.seasonId,
      businessDay: getNextBusinessDayToPlay(state.narrativeProgress, availableBusinessDays),
      phase: 'weekendLogin',
      weekday: cal.weekday,
      weekIndex,
      progress: state.narrativeProgress,
      dateTaipei: cal.dateTaipei,
      availableBusinessDays,
      hasPlayedAdvanceToday: startedAdvanceToday,
    });

    if (startedAdvanceToday) {
      let nextNarrative = markWeekendAdvanceStarted(state.narrativeProgress, cal.dateTaipei);
      for (const id of res.deferredEpisodeIds) {
        nextNarrative = deferWeekendEpisode(nextNarrative, id);
      }
      if (nextNarrative !== state.narrativeProgress) {
        saveMetaRetention(buildMetaRetentionFromState(state, { narrativeProgress: nextNarrative }));
        set({ narrativeProgress: nextNarrative });
      }
      return null;
    }

    const ep = res.episodes[0] ?? null;
    if (!ep) return null;
    const nextNarrative = markWeekendStoryTriggeredToday(state.narrativeProgress, cal.dateTaipei);
    saveMetaRetention(buildMetaRetentionFromState(state, { narrativeProgress: nextNarrative }));
    set({
      phase: 'DIALOGUE_LOCK',
      activeEpisode: ep,
      activeEpisodeFromArchive: false,
      dialogueLineIndex: 0,
      pendingWeekendGossipReward: null,
      narrativeProgress: nextNarrative,
      showWeekendMarket: false,
    });
    return ep;
  },

  restartRun: () => {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    // Checkpoint 3 (After closing settlement / restarting): check season rollover
    // NEVER resets season band or seasonStats (§3.3, Test 10)
    const settled = get().ensureSeasonRollover();
    const state = get();
    if (settled || state.showSeasonSummary) {
      set({
        phase: 'IDLE',
        showSeasonSummary: true,
        showSeasonSelect: false,
        showStarterSelect: false,
        licenseId: null,
        settlement: null,
        activeEpisode: null,
        activeDayGuideDay: null,
      });
      return;
    }
    if (state.season.band === null) {
      set({
        phase: 'IDLE',
        showSeasonSelect: true,
        showStarterSelect: false,
        licenseId: null,
        settlement: null,
        activeEpisode: null,
        activeDayGuideDay: null,
      });
      return;
    }
    const drawRes = drawLicenseOffers({
      prng: createPrng(`qi-hustle-restart-${Date.now()}`),
      isFirstRun: false,
      excludeLicenseId: state.lastSelectedLicenseId,
      unlockedLicenseIds: state.licenseMeta.unlockedLicenseIds,
      band: state.season.band,
    });
    set({
      phase: 'IDLE',
      showSeasonSelect: false,
      showStarterSelect: true,
      licenseId: null,
      offeredLicenseIds: drawRes.offeredLicenseIds,
      licenseRerollUsed: false,
      prngState: drawRes.prng,
      settlement: null,
      activeEpisode: null,
      activeDayGuideDay: null,
    });
  },

  enqueueEvent: (event) => {
    const state = get();
    if (state.phase === 'DRAGGING' || state.phase === 'RESOLVING_MERGE') {
      set({ pendingQueue: [...state.pendingQueue, event] });
      return;
    }
    set({ pendingQueue: [...state.pendingQueue, event] });
    if (state.phase === 'IDLE') {
      get().flushPendingQueue();
    }
  },

  flushPendingQueue: () => {
    const state = get();
    if (state.phase !== 'IDLE') return;

    if (state.pendingStreetRewards.length > 0) {
      let streetGoldGain = 0;
      let nextFever = state.feverCharge;
      let nextScore = state.stageScore;
      let nextCount = state.streetEventsTriggeredToday;
      let lastToast = state.lastActionToast;
      let applied = false;
      for (const rewardType of state.pendingStreetRewards) {
        if (nextCount >= MAX_DAILY_STREET_EVENTS) break;
        applied = true;
        nextCount += 1;
        if (rewardType === 'thief') {
          streetGoldGain += 2;
          lastToast = '趕走夜市小偷！獲得 +2 零用錢';
        } else {
          nextFever = Math.min(100, nextFever + 20);
          nextScore += 15;
          lastToast = '巷口發傳單成功！狂熱 +20%、+15 靈石';
        }
      }
      if (applied) {
        audioManager.playSfx(
          state.pendingStreetRewards[state.pendingStreetRewards.length - 1] === 'thief'
            ? 'sfx_coin_cascade'
            : 'sfx_store_chime'
        );
      }
      const goldPatch = applyInRunRepeatableGold(state, streetGoldGain);
      set({
        pendingStreetRewards: [],
        ...goldPatch,
        feverCharge: nextFever,
        stageScore: nextScore,
        streetEventsTriggeredToday: nextCount,
        lastActionToast: lastToast,
      });
      writeAtomicSnapshot(get());
    }

    const latest = get();
    if (latest.phase !== 'IDLE' || latest.pendingQueue.length === 0) return;
    const [nextEvent, ...rest] = latest.pendingQueue;
    set({ phase: 'ENV_TICK', pendingQueue: rest });

    window.setTimeout(() => {
      const cur = get();
      if (nextEvent.type === 'TRIGGER_DIALOGUE') {
        const ep = EPISODES_BY_ID[nextEvent.episodeId];
        if (ep) {
          set({ phase: 'DIALOGUE_LOCK', activeEpisode: ep, dialogueLineIndex: 0 });
          return;
        }
      }
      if (nextEvent.type === 'THUNDER_STRIKE') {
        const strike = applyThunderStrike(cur.board, cur.prngState);
        if (strike.triggered) {
          audioManager.playSfx('sfx_thunder_zap');
          set({
            board: strike.board,
            prngState: strike.prng,
            discoveredItemIds: mergeDiscoveredItems(
              cur.discoveredItemIds,
              extractBoardItemIds(strike.board)
            ),
            lastActionToast:
              strike.outcome === 'UPGRADED' ? '雷劫神助！道具劈升一階！' : '雷劫劈焦了格子！',
          });
        }
      }
      if (nextEvent.type === 'FRIEND_DELIVERY') {
        const empty = getPlayableCells(cur.board).find(
          (c) => c.itemId === null && c.obstacle === 'NONE'
        );
        if (empty) {
          const nextBoard = cloneBoard(cur.board);
          nextBoard[empty.row][empty.col].itemId = nextEvent.itemId;
          audioManager.playSfx('sfx_sword_whoosh');
          set({
            board: nextBoard,
            discoveredItemIds: mergeDiscoveredItems(cur.discoveredItemIds, [
              nextEvent.itemId,
            ]),
            lastActionToast: `收到 ${nextEvent.fromNickname} 飛劍外送！`,
          });
        }
      }
      set({ phase: 'IDLE' });
      writeAtomicSnapshot(get());
      if (get().pendingQueue.length > 0) {
        get().flushPendingQueue();
      }
    }, 300);
  },

  setHintPair: (pair) => set({ hintPair: pair }),
  setHapticsEnabled: (enabled) => {
    audioManager.setSettings({ hapticsEnabled: enabled });
    set({ hapticsEnabled: enabled });
  },
  setHighlightedSpawnerId: (id) => set({ highlightedSpawnerId: id }),
  setDragHoveredOrderId: (orderId) => set({ dragHoveredOrderId: orderId }),
  setSelectedOrderId: (orderId) => set({ selectedOrderId: orderId }),
  setActionToast: (msg) => set({ lastActionToast: msg }),
  setShowRecipeBook: (open) => set({ showRecipeBook: open }),
  setShowGachaDressing: (open, defaultTab) =>
    set((state) => ({
      showGachaDressing: open,
      gachaDefaultTab: open && defaultTab ? defaultTab : state.gachaDefaultTab,
      lastGachaPullBatch: open ? state.lastGachaPullBatch : null,
    })),

  ensureSeasonRollover: (now, options) => {
    const state = get();
    const res = ensureSeasonCurrent(state.season, now, options);
    if (!res.changed) return false;
    const nextSelectedTier = res.season.band
      ? clampTierToBand(res.season.selectedTier, res.season.band)
      : res.season.selectedTier;
    const nextRace = res.settledSummary ? softResetRaceSeason(state.race) : state.race;
    const voidedRaceUi = Boolean(res.settledSummary);
    set({
      season: res.season,
      selectedDifficultyTier: nextSelectedTier,
      race: nextRace,
      ...(voidedRaceUi
        ? {
            showSeasonSummary: true,
            racePhase: 'idle',
            raceMatchPreview: null,
            showRaceModal: false,
            showRaceShop: false,
          }
        : {}),
    });
    saveMetaRetention(
      buildMetaRetentionFromState(get(), {
        season: res.season,
        selectedDifficultyTier: nextSelectedTier,
        race: nextRace,
      })
    );
    if (res.settledSummary) {
      get().settleLeaderboardIfNeeded(now);
    }
    return Boolean(res.settledSummary);
  },

  selectSeasonBand: (band, now) => {
    const state = get();
    const res = lockSeasonBand(state.season, band, now);
    if (!res.locked) {
      set({ lastActionToast: '本月只能打這一檔喔，下個月才能換檔！' });
      return false;
    }
    const nextSeason = res.season;
    const nextUnlocked = Math.max(state.unlockedDifficultyTier, nextSeason.selectedTier);
    set({
      season: nextSeason,
      selectedDifficultyTier: nextSeason.selectedTier,
      tierAtDayStart: nextSeason.selectedTier,
      bandAtDayStart: nextSeason.band,
      seasonIdAtDayStart: nextSeason.seasonId,
      unlockedDifficultyTier: nextUnlocked,
      showSeasonSelect: false,
    });
    saveMetaRetention(
      buildMetaRetentionFromState(get(), {
        season: nextSeason,
        selectedDifficultyTier: nextSeason.selectedTier,
        unlockedDifficultyTier: nextUnlocked,
      })
    );

    // After band lock, proceed to License Draft (for all bands, §3.3 & Test 14)
    const isFirstRun = !state.hasCompletedFirstLicensePick;
    const drawSeedPrng = createPrng(`qi-hustle-license-${Date.now()}`);
    const drawRes = drawLicenseOffers({
      prng: drawSeedPrng,
      isFirstRun,
      excludeLicenseId: state.lastSelectedLicenseId,
      unlockedLicenseIds: state.licenseMeta.unlockedLicenseIds,
      band: nextSeason.band,
    });
    set({
      phase: 'IDLE',
      licenseId: null,
      offeredLicenseIds: drawRes.offeredLicenseIds,
      licenseRerollUsed: false,
      prngState: drawRes.prng,
      showStarterSelect: true,
      activeEpisode: null,
      activeDayGuideDay: null,
      gachaTickets: nextSeason.band ? state.gacha.tokensByBand[nextSeason.band] ?? 0 : 0,
    });
    return true;
  },

  dismissSeasonSummary: () => {
    const state = get();
    const hasPendingLbSettle = Boolean(state.pendingLeaderboardClaimSeasonId);
    set({
      showSeasonSummary: false,
      showLeaderboardSettleModal: hasPendingLbSettle,
      showSeasonSelect: !hasPendingLbSettle && state.season.band === null,
    });
  },

  selectDifficultyTier: (tier) => {
    const state = get();
    const band = state.season.band;
    if (!band) return false;
    if (isMidDayInProgress(state)) {
      set({ lastActionToast: '今日營業中不可切換階級，下一天開局前可調整！' });
      return false;
    }
    const nextTier = isTierAllowed(band, tier) ? tier : clampTierToBand(tier, band);
    const accepted = isTierAllowed(band, tier);
    const nextSeason = { ...state.season, selectedTier: nextTier };
    set({
      selectedDifficultyTier: nextTier,
      season: nextSeason,
      ...(!accepted ? { lastActionToast: `所選階級超出本檔區間，已夾回第 ${nextTier} 階` } : {}),
    });
    saveMetaRetention(
      buildMetaRetentionFromState(state, {
        selectedDifficultyTier: nextTier,
        season: nextSeason,
      })
    );
    return accepted;
  },
  triggerStreetEventReward: (type) => {
    const state = get();
    if (state.streetEventsTriggeredToday >= MAX_DAILY_STREET_EVENTS) {
      return;
    }
    if (state.phase !== 'IDLE') {
      set({ pendingStreetRewards: [...state.pendingStreetRewards, type] });
      return;
    }
    const nextCount = state.streetEventsTriggeredToday + 1;
    if (type === 'thief') {
      audioManager.playSfx('sfx_coin_cascade');
      const goldPatch = applyInRunRepeatableGold(state, 2);
      set({
        ...goldPatch,
        streetEventsTriggeredToday: nextCount,
        lastActionToast: '趕走夜市小偷！獲得 +2 零用錢',
      });
    } else {
      audioManager.playSfx('sfx_store_chime');
      set({
        feverCharge: Math.min(100, state.feverCharge + 20),
        stageScore: state.stageScore + 15,
        streetEventsTriggeredToday: nextCount,
        lastActionToast: '巷口發傳單成功！狂熱 +20%、+15 靈石',
      });
    }
    writeAtomicSnapshot(get());
  },
  dismissDayGuide: () => {
    const state = get();
    const guideDay = state.activeDayGuideDay;
    if (guideDay === null) return;
    const nextSeen = state.seenGuideDays.includes(guideDay)
      ? state.seenGuideDays
      : [...state.seenGuideDays, guideDay];
    set({ activeDayGuideDay: null, seenGuideDays: nextSeen });
    writeAtomicSnapshot(get());
  },
  advanceCoachEvent: (eventType) => {
    const state = get();
    const mission = DAY_COACH_MISSIONS[state.day];
    if (!mission || state.coachDismissedForRun || state.coachCompletedDays.includes(state.day)) {
      return;
    }
    const currentStep = mission.steps[state.coachCurrentStep];
    if (!currentStep || currentStep.event !== eventType) {
      return;
    }
    const nextStep = state.coachCurrentStep + 1;
    if (nextStep >= mission.steps.length) {
      const nextCompleted = [...state.coachCompletedDays, state.day];
      saveCoachCompletedDays(nextCompleted);
      set({
        coachCompletedDays: nextCompleted,
        coachCurrentStep: nextStep,
        lastActionToast: mission.completionToast,
      });
    } else {
      set({ coachCurrentStep: nextStep });
    }
  },
  dismissCoach: () => {
    set({ coachDismissedForRun: true });
  },
});
