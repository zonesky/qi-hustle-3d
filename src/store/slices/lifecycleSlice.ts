import {
  DAY_COACH_MISSIONS,
  DEFAULT_MAX_JOKER_SLOTS,
  EPISODES_BY_ID,
  LAYOUTS_BY_ID,
  LICENSES_BY_ID,
  SHOP_BOOSTERS_BY_ID,
  getDifficultyTier,
  getStageForDay,
  getUnlockedFeaturesForDay,
  hasGuidesForDay,
  mapLegacyStarterToLicenseId,
  resolveLicenseModifiers,
} from '../../data';
import {
  applyThunderStrike,
  cloneBoard,
  createPrng,
  drawLicenseOffers,
  generateOrdersForStage,
  getPlayableCells,
  initializeStageBoard,
  migrateRunSnapshot,
  normalizeBoardIceCountdowns,
} from '../../engine';
import { audioManager } from '../../audio/audioManager';
import {
  DEFAULT_DISCOVERED_ITEMS,
  MAX_DAILY_STREET_EVENTS,
  STORAGE_KEY,
  type GameSliceCreator,
  type GameStoreState,
  checkImmediateSettlement,
  extractBoardItemIds,
  getEffectiveSpawners,
  loadMetaRetention,
  loadMetaUnlocked,
  mergeDiscoveredItems,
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
    set({
      unlockedDifficultyTier: meta.unlockedDifficultyTier,
      selectedDifficultyTier: meta.selectedDifficultyTier,
      gachaTickets: meta.gachaTickets,
      ownedCosmeticIds: meta.ownedCosmeticIds,
      characterLoadouts: meta.characterLoadouts,
      shopRenovations: meta.shopRenovations,
      lastSelectedLicenseId: meta.lastSelectedLicenseId ?? null,
      hasCompletedFirstLicensePick: Boolean(meta.hasCompletedFirstLicensePick),
    });
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const snap = migrateRunSnapshot(JSON.parse(raw));
      if (!snap) return;
      const resolvedLicenseId = snap.licenseId ?? mapLegacyStarterToLicenseId(snap.starterId);
      const mods = resolveLicenseModifiers(resolvedLicenseId, snap.starterId);
      set({
        prngState: snap.prngState,
        day: snap.day,
        starterId: snap.starterId,
        licenseId: resolvedLicenseId,
        offeredLicenseIds: snap.offeredLicenseIds ?? [resolvedLicenseId],
        licenseRerollUsed: false,
        orderRefreshesLeft: snap.orderRefreshesLeft ?? mods.freeOrderRefreshesPerStage ?? 0,
        board: normalizeBoardIceCountdowns(snap.board),
        rows: snap.rows,
        cols: snap.cols,
        jokers: snap.jokers,
        stepsLeft: snap.stepsLeft,
        stageScore: snap.stageScore,
        targetScore: snap.targetScore,
        shopGold: snap.shopGold,
        orders: snap.orders,
        bountyRefreshCount: snap.bountyRefreshCount ?? 0,
        usedErrandKindsToday: Array.isArray(snap.usedErrandKindsToday)
          ? snap.usedErrandKindsToday
          : [],
        recipeLevels: snap.recipeLevels,
        feverCharge: snap.feverCharge,
        flipTableUsed: snap.flipTableUsed,
        prdByproductMisses: snap.prdByproductMisses,
        prdShopRerollMisses: snap.prdShopRerollMisses,
        unlockedUiFeatures: snap.unlockedUiFeatures,
        discoveredItemIds: mergeDiscoveredItems(
          Array.isArray(snap.discoveredItemIds)
            ? snap.discoveredItemIds
            : DEFAULT_DISCOVERED_ITEMS,
          extractBoardItemIds(snap.board)
        ),
        seenGuideDays: Array.isArray(snap.seenGuideDays) ? snap.seenGuideDays : [],
        maxJokerSlots: snap.maxJokerSlots ?? DEFAULT_MAX_JOKER_SLOTS,
        pendingBoosters: Array.isArray(snap.pendingBoosters)
          ? snap.pendingBoosters.filter((id) => Boolean(SHOP_BOOSTERS_BY_ID[id]))
          : [],
        activeInsuranceSteps: snap.activeInsuranceSteps ?? 0,
        teaBrickCharges: snap.teaBrickCharges ?? 0,
        streetEventsTriggeredToday: snap.streetEventsTriggeredToday ?? 0,
        overdraftStepsUsed: snap.overdraftStepsUsed ?? 0,
        comboCount: snap.comboCount ?? 0,
        stepRefundsThisStage: snap.stepRefundsThisStage ?? 0,
        feverRemainingMs: 0,
        feverFreeSpawnsLeft: 0,
        freeMovesLeft: snap.freeMovesLeft ?? 3,
        lastMergeFx: null,
        iceSpreadAnim: null,
      });
    } catch {
      // Corrupted save fallback
    }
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

    // No save: draw 3 licenses first before Day 1 dialogue; do NOT write snapshot until picked
    const isFirstRun = !state.hasCompletedFirstLicensePick;
    const drawSeedPrng = createPrng(`qi-hustle-license-${Date.now()}`);
    const drawRes = drawLicenseOffers({
      prng: drawSeedPrng,
      isFirstRun,
      excludeLicenseId: state.lastSelectedLicenseId,
    });
    set({
      phase: 'IDLE',
      audioUnlocked: true,
      licenseId: null,
      offeredLicenseIds: drawRes.offeredLicenseIds,
      licenseRerollUsed: false,
      prngState: drawRes.prng,
      showStarterSelect: true,
      activeEpisode: null,
      activeDayGuideDay: null,
    });
  },

  startNewRun: (starterId, startDay = 1, licenseId = null) => {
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
    const ord = generateOrdersForStage({
      day: startDay,
      activeSpawners: effectiveSpawners,
      prng: built.prng,
      licenseId: effectiveLicenseId,
      licenseModifiers: mods,
    });
    const metaUnlocked = loadMetaUnlocked();
    const features = metaUnlocked
      ? getUnlockedFeaturesForDay(7)
      : getUnlockedFeaturesForDay(startDay);

    const introEp = stage.introEpisodeId ? EPISODES_BY_ID[stage.introEpisodeId] : null;
    const tierCfg = getDifficultyTier(get().selectedDifficultyTier);
    const baseSteps = Math.max(1, stage.maxSteps + tierCfg.stepModifier);
    const adjustedSteps = Math.max(1, Math.round(baseSteps * (mods.stageStepsMultiplier ?? 1)));
    const adjustedTarget = Math.round(
      stage.targetScore * tierCfg.targetScoreMult * (mods.stageTargetScoreMultiplier ?? 1)
    );

    set({
      day: startDay,
      starterId: resolvedStarterId,
      licenseId: effectiveLicenseId,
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
      lastMergeFx: null,
      pendingQueue: [],
      pendingStreetRewards: [],
      inspectedTarget: null,
      highlightedSpawnerId: null,
      lastScoreBreakdown: null,
      softlockWarning: false,
      hintPair: null,
      settlement: null,
      showStarterSelect: false,
      activeEpisode: introEp ?? null,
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
    saveMetaRetention({
      unlockedDifficultyTier: state.unlockedDifficultyTier,
      selectedDifficultyTier: state.selectedDifficultyTier,
      gachaTickets: state.gachaTickets,
      ownedCosmeticIds: state.ownedCosmeticIds,
      characterLoadouts: state.characterLoadouts,
      shopRenovations: state.shopRenovations,
      lastSelectedLicenseId: licenseId,
      hasCompletedFirstLicensePick: true,
    });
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
        set({ phase: 'STAGE_SETTLE', dialogueLineIndex: 0 });
        return;
      }
      const openGuide =
        hasGuidesForDay(state.day) && !state.seenGuideDays.includes(state.day)
          ? state.day
          : null;
      set({ phase: 'IDLE', dialogueLineIndex: 0, activeDayGuideDay: openGuide });
      writeAtomicSnapshot(get());
      return;
    }
    const nextIdx = state.dialogueLineIndex + 1;
    if (nextIdx < state.activeEpisode.lines.length) {
      set({ dialogueLineIndex: nextIdx });
    } else if (state.settlement) {
      set({
        activeEpisode: null,
        dialogueLineIndex: 0,
        phase: 'STAGE_SETTLE',
      });
    } else {
      const openGuide =
        hasGuidesForDay(state.day) && !state.seenGuideDays.includes(state.day)
          ? state.day
          : null;
      set({
        activeEpisode: null,
        dialogueLineIndex: 0,
        phase: 'IDLE',
        activeDayGuideDay: openGuide,
      });
      writeAtomicSnapshot(get());
      get().flushPendingQueue();
    }
  },

  skipDialogue: () => {
    const state = get();
    if (state.settlement) {
      set({
        activeEpisode: null,
        dialogueLineIndex: 0,
        phase: 'STAGE_SETTLE',
      });
      return;
    }
    const openGuide =
      hasGuidesForDay(state.day) && !state.seenGuideDays.includes(state.day)
        ? state.day
        : null;
    set({
      activeEpisode: null,
      dialogueLineIndex: 0,
      phase: 'IDLE',
      activeDayGuideDay: openGuide,
    });
    writeAtomicSnapshot(get());
    get().flushPendingQueue();
  },

  restartRun: () => {
    const state = get();
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    const drawRes = drawLicenseOffers({
      prng: createPrng(`qi-hustle-restart-${Date.now()}`),
      isFirstRun: false,
      excludeLicenseId: state.lastSelectedLicenseId,
    });
    set({
      phase: 'IDLE',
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
      let nextGold = state.shopGold;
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
          nextGold += 2;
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
      set({
        pendingStreetRewards: [],
        shopGold: nextGold,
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
  setShowGachaDressing: (open) =>
    set((state) => ({
      showGachaDressing: open,
      lastGachaPull: open ? state.lastGachaPull : null,
    })),
  selectDifficultyTier: (tier) => {
    const state = get();
    const clamped = Math.min(state.unlockedDifficultyTier, Math.max(1, Math.floor(tier)));
    set({ selectedDifficultyTier: clamped });
    saveMetaRetention({
      unlockedDifficultyTier: state.unlockedDifficultyTier,
      selectedDifficultyTier: clamped,
      gachaTickets: state.gachaTickets,
      ownedCosmeticIds: state.ownedCosmeticIds,
      characterLoadouts: state.characterLoadouts,
      shopRenovations: state.shopRenovations,
      lastSelectedLicenseId: state.lastSelectedLicenseId,
      hasCompletedFirstLicensePick: state.hasCompletedFirstLicensePick,
    });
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
      set({
        shopGold: state.shopGold + 2,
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
