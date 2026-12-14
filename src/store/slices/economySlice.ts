import {
  COSMETIC_ITEMS,
  DEFAULT_LOADOUTS,
  EPISODES_BY_ID,
  ITEMS_BY_ID,
  JOKERS_BY_ID,
  LAYOUTS_BY_ID,
  LICENSES_BY_ID,
  LICENSE_TUNING,
  MAX_JOKER_SLOTS_CAP,
  SHOP_BOOSTERS_BY_ID,
  SHOP_RENOVATIONS,
  SLOT_UNLOCK_COST,
  getDifficultyTier,
  getRecipeUpgradeCost,
  getRenovationCost,
  getStageForDay,
  getTuning,
  getUnlockedFeaturesForDay,
  hasGuidesForDay,
  pickGachaCosmetic,
  resolveLicenseModifiers,
} from '../../data';
import {
  calculateOrderScore as _unusedCalcOrderScore,
  clampTierToBand,
  countEmptyPlayableCells,
  detectSoftlock,
  evaluateErrandEvent,
  fulfillOrder,
  generateOrderForSlot,
  generateOrdersForStage,
  getComboMultiplier,
  getEffectiveJokerPrice,
  getEffectiveShopRerollCost,
  getOrderComboIncrement,
  getOverdraftConfig,
  initializeStageBoard,
  nextFloat,
  recordLicenseMilestone,
  recordSeasonRunStart,
  reorderJokers as engineReorderJokers,
  rollShopJokers,
} from '../../engine';
import { audioManager } from '../../audio/audioManager';
import {
  type GameSliceCreator,
  type GameStoreState,
  buildMetaRetentionFromState,
  checkImmediateSettlement,
  clearScoreAnimTimers,
  extractBoardItemIds,
  formatErrandCompleteToast,
  getEffectiveSpawners,
  loadMetaUnlocked,
  mergeDiscoveredItems,
  pushScoreAnimTimer,
  saveMetaRetention,
  writeAtomicSnapshot,
} from '../storeHelpers';

let lastScoreBreakdownTimer: number | null = null;
function scheduleClearLastScoreBreakdown(clearFn: () => void): void {
  if (lastScoreBreakdownTimer !== null) {
    window.clearTimeout(lastScoreBreakdownTimer);
  }
  lastScoreBreakdownTimer = window.setTimeout(() => {
    lastScoreBreakdownTimer = null;
    clearFn();
  }, 2200);
}

export type EconomySlice = Pick<
  GameStoreState,
  | 'submitOrder'
  | 'refreshOrderSlot'
  | 'skipScoreAnimation'
  | 'reorderJokers'
  | 'proceedToShop'
  | 'buyShopJoker'
  | 'sellJoker'
  | 'upgradeRecipe'
  | 'buyShopBooster'
  | 'unlockFifthJokerSlot'
  | 'rerollShop'
  | 'proceedToNextDay'
  | 'pullGacha'
  | 'equipCosmetic'
  | 'upgradeRenovation'
>;

export const createEconomySlice: GameSliceCreator<EconomySlice> = (set, get) => ({
  submitOrder: (orderId, preferredCell = null) => {
    const state = get();
    if (
      (state.phase !== 'IDLE' && state.phase !== 'DRAGGING') ||
      state.showSeasonSelect ||
      state.showSeasonSummary ||
      state.showStarterSelect
    ) {
      return;
    }

    const targetOrderBefore = state.orders.find((o) => o.id === orderId) ?? null;
    const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
    const currentComboMult = getComboMultiplier(state.comboCount, state.jokers);
    const activeSpawners = getEffectiveSpawners(state.day, state.starterId, state.licenseId);
    const emptyCellsAtDeliver = countEmptyPlayableCells(state.board);
    const res = fulfillOrder({
      board: state.board,
      orders: state.orders,
      orderId,
      day: state.day,
      activeSpawners,
      jokers: state.jokers,
      recipeLevels: state.recipeLevels,
      starterId: state.starterId,
      licenseId: state.licenseId,
      licenseModifiers: mods,
      stepsLeft: state.stepsLeft,
      isFeverActive: state.feverRemainingMs > 0,
      teaBrickActive: state.teaBrickCharges > 0,
      comboMult: currentComboMult,
      preferredCell,
      bountyRefreshCount: state.bountyRefreshCount,
      usedErrandKindsToday: state.usedErrandKindsToday,
      band: state.bandAtDayStart,
      prng: state.prngState,
    });

    if (!res.success || !res.breakdown) {
      if (state.phase === 'DRAGGING') {
        set({ phase: 'IDLE', draggingFrom: null, dragHoveredOrderId: null });
      }
      return;
    }

    const errandRes = evaluateErrandEvent({
      orders: res.orders,
      event: { type: 'keep_empty', emptyCells: emptyCellsAtDeliver },
      day: state.day,
      activeSpawners,
      prng: res.prng,
      bountyRefreshCount: res.bountyRefreshCount,
      usedErrandKindsToday: res.usedErrandKindsToday,
      licenseId: state.licenseId,
      licenseModifiers: mods,
      band: state.bandAtDayStart,
    });
    if (errandRes.completedErrand) {
      audioManager.playSfx('sfx_coin_cascade');
    }
    const errandToast = errandRes.completedErrand
      ? formatErrandCompleteToast(errandRes.completedErrand)
      : null;

    const breakdown = res.breakdown;
    const nextTeaBrickCharges = state.teaBrickCharges > 0 ? state.teaBrickCharges - 1 : 0;
    const nextComboCount = state.comboCount + getOrderComboIncrement(state.jokers);

    const finishResolution = () => {
      clearScoreAnimTimers();
      const latest = get();
      if (latest.pendingStageScoreDelta !== 0) {
        set({
          stageScore: latest.stageScore + latest.pendingStageScoreDelta,
          pendingStageScoreDelta: 0,
        });
      }
      const cur = get();
      const settlePatch = checkImmediateSettlement(cur);
      if (settlePatch) {
        set(settlePatch);
        writeAtomicSnapshot(get());
        return;
      }

      const overdraftCfg = getOverdraftConfig(cur.jokers);
      const report = detectSoftlock({
        board: cur.board,
        orders: cur.orders,
        stepsLeft: cur.stepsLeft,
        flipTableUsed: cur.flipTableUsed,
        maxOverdraftSteps: overdraftCfg.maxOverdraftSteps,
      });

      set({
        phase: 'IDLE',
        scoreAnimStage: 'IDLE',
        activeJokerHighlightIndex: null,
        activeJokerStepIndex: null,
        resolvingBreakdown: null,
        pendingStageScoreDelta: 0,
        softlockWarning: report.highlightRecycleBin,
      });
      writeAtomicSnapshot(get());
      get().flushPendingQueue();
    };

    const deliveredHasDark = Boolean(
      targetOrderBefore?.requirements.some(
        (req) => ITEMS_BY_ID[req.itemId]?.line === 'dark_cuisine'
      )
    );
    const deliveredIsBounty = targetOrderBefore?.slotType === 'bounty';

    let silverNeedleSteps = 0;
    let nextDarkDeliveryStepBonuses = state.darkDeliveryStepBonusesThisRun;
    if (deliveredHasDark) {
      for (const jId of state.jokers) {
        const rule = JOKERS_BY_ID[jId]?.specialRule;
        if (
          rule?.kind === 'dark_delivery_step' &&
          nextDarkDeliveryStepBonuses < rule.maxPerRun
        ) {
          silverNeedleSteps += rule.bonusSteps;
          nextDarkDeliveryStepBonuses += 1;
        }
      }
    }

    let orderCheerFever = 0;
    let nextCheerCupTriggered = state.cheerCupTriggeredForStreak;
    if (!nextCheerCupTriggered) {
      for (const jId of state.jokers) {
        const rule = JOKERS_BY_ID[jId]?.specialRule;
        if (rule?.kind === 'combo_fever_burst' && nextComboCount >= rule.minCombo) {
          if (state.feverRemainingMs <= 0) {
            orderCheerFever += rule.feverBonus;
          }
          nextCheerCupTriggered = true;
          break;
        }
      }
    }

    let nextLicenseMeta = state.licenseMeta;
    let metaChanged = false;
    if (nextComboCount > 0) {
      const mCombo = recordLicenseMilestone(nextLicenseMeta, {
        type: 'combo_reached',
        combo: nextComboCount,
      });
      if (mCombo.changed) {
        nextLicenseMeta = mCombo.meta;
        metaChanged = true;
      }
    }
    if (deliveredHasDark) {
      const mDark = recordLicenseMilestone(nextLicenseMeta, { type: 'dark_delivery' });
      if (mDark.changed) {
        nextLicenseMeta = mDark.meta;
        metaChanged = true;
      }
    }
    if (deliveredIsBounty) {
      const mBounty = recordLicenseMilestone(nextLicenseMeta, { type: 'bounty_delivery' });
      if (mBounty.changed) {
        nextLicenseMeta = mBounty.meta;
        metaChanged = true;
      }
    }
    if (metaChanged) {
      saveMetaRetention(buildMetaRetentionFromState(state, { licenseMeta: nextLicenseMeta }));
    }

    const bonusSteps = (breakdown.toppingBonusSteps ?? 0) + silverNeedleSteps;
    const bonusGold = breakdown.toppingBonusGold ?? 0;
    const bonusFever = breakdown.toppingBonusFever ?? 0;
    const milestoneStep = LICENSE_TUNING.frenzy.comboMilestoneInterval;
    const crossedComboMilestone =
      Math.floor(nextComboCount / milestoneStep) > Math.floor(state.comboCount / milestoneStep);
    const orderFeverGain = mods.feverOnlyFromComboMilestone
      ? crossedComboMilestone
        ? LICENSE_TUNING.frenzy.comboMilestoneFeverCharge
        : 0
      : 20 + bonusFever;
    const nextFeverCharge =
      state.feverRemainingMs > 0
        ? state.feverCharge
        : Math.min(100, state.feverCharge + orderFeverGain + orderCheerFever);

    if (breakdown.jokerSteps.length === 0) {
      set({
        board: res.board,
        orders: errandRes.orders,
        bountyRefreshCount: errandRes.bountyRefreshCount,
        usedErrandKindsToday: errandRes.usedErrandKindsToday,
        prngState: errandRes.prng,
        teaBrickCharges: nextTeaBrickCharges,
        comboCount: nextComboCount,
        darkDeliveryStepBonusesThisRun: nextDarkDeliveryStepBonuses,
        cheerCupTriggeredForStreak: nextCheerCupTriggered,
        licenseMeta: nextLicenseMeta,
        stepsLeft: state.stepsLeft + bonusSteps,
        shopGold: state.shopGold + bonusGold + errandRes.rewardGold,
        stageScore: state.stageScore + breakdown.finalScore + errandRes.rewardScore,
        feverCharge: nextFeverCharge,
        resolvingBreakdown: null,
        lastScoreBreakdown: breakdown,
        lastMergeFx: null,
        pendingStageScoreDelta: 0,
        scoreAnimStage: 'IDLE',
        activeJokerHighlightIndex: null,
        activeJokerStepIndex: null,
        highlightedSpawnerId: null,
        draggingFrom: null,
        dragHoveredOrderId: null,
        selectedOrderId: null,
        ...(errandToast ? { lastActionToast: errandToast } : {}),
      });
      scheduleClearLastScoreBreakdown(() => {
        set({ lastScoreBreakdown: null });
      });
      finishResolution();
      get().advanceCoachEvent('submit_order');
      return;
    }

    set({
      board: res.board,
      orders: errandRes.orders,
      bountyRefreshCount: errandRes.bountyRefreshCount,
      usedErrandKindsToday: errandRes.usedErrandKindsToday,
      prngState: errandRes.prng,
      teaBrickCharges: nextTeaBrickCharges,
      comboCount: nextComboCount,
      darkDeliveryStepBonusesThisRun: nextDarkDeliveryStepBonuses,
      cheerCupTriggeredForStreak: nextCheerCupTriggered,
      licenseMeta: nextLicenseMeta,
      stepsLeft: state.stepsLeft + bonusSteps,
      shopGold: state.shopGold + bonusGold + errandRes.rewardGold,
      stageScore: state.stageScore + errandRes.rewardScore,
      feverCharge: nextFeverCharge,
      resolvingBreakdown: breakdown,
      lastScoreBreakdown: null,
      lastMergeFx: null,
      pendingStageScoreDelta: breakdown.finalScore,
      highlightedSpawnerId: null,
      draggingFrom: null,
      dragHoveredOrderId: null,
      selectedOrderId: null,
      ...(errandToast ? { lastActionToast: errandToast } : {}),
      phase: 'RESOLVING_MERGE',
      scoreAnimStage: 'BASE',
      activeJokerHighlightIndex: null,
      activeJokerStepIndex: null,
    });

    get().advanceCoachEvent('submit_order');

    const { jokerHighlightStepMs, jokerSettleDelayMs } = getTuning();
    const baseDurationMs = 350;
    const skipStepMs = Math.max(180, Math.round(jokerHighlightStepMs * 0.38));
    clearScoreAnimTimers();

    let t = baseDurationMs;
    let triggeredCount = 0;

    breakdown.jokerSteps.forEach((step, i) => {
      const triggerAt = t;
      if (step.triggered) {
        triggeredCount += 1;
      }
      const comboStep = triggeredCount;
      const timerId = window.setTimeout(() => {
        if (step.triggered) {
          audioManager.playSfx('sfx_joker_trigger', { comboStep });
        }
        set({
          scoreAnimStage: 'JOKER',
          activeJokerHighlightIndex: step.slotIndex,
          activeJokerStepIndex: i,
        });
      }, triggerAt);
      pushScoreAnimTimer(timerId);
      t += step.triggered ? jokerHighlightStepMs : skipStepMs;
    });

    if ((breakdown.rushMult ?? 1) > 1 || breakdown.feverMult > 1) {
      const postAt = t;
      const postCombo = triggeredCount + 1;
      const postTimer = window.setTimeout(() => {
        audioManager.playSfx('sfx_joker_trigger', { comboStep: postCombo });
        set({
          scoreAnimStage: 'POST_MULT',
          activeJokerHighlightIndex: null,
          activeJokerStepIndex: null,
        });
      }, postAt);
      pushScoreAnimTimer(postTimer);
      t += 380;
    }

    const finalSlamTimer = window.setTimeout(() => {
      const cur = get();
      audioManager.playSfx('sfx_coin_cascade');
      set({
        stageScore: cur.stageScore + cur.pendingStageScoreDelta,
        pendingStageScoreDelta: 0,
        scoreAnimStage: 'FINAL',
        activeJokerHighlightIndex: null,
        activeJokerStepIndex: null,
        lastScoreBreakdown: breakdown,
      });
      scheduleClearLastScoreBreakdown(() => {
        set({ lastScoreBreakdown: null });
      });
    }, t);
    pushScoreAnimTimer(finalSlamTimer);

    const endTimer = window.setTimeout(finishResolution, t + jokerSettleDelayMs);
    pushScoreAnimTimer(endTimer);
  },

  refreshOrderSlot: (orderId) => {
    const state = get();
    if (
      state.phase !== 'IDLE' ||
      state.showSeasonSelect ||
      state.showSeasonSummary ||
      state.showStarterSelect ||
      state.orderRefreshesLeft <= 0
    ) {
      return;
    }
    const targetOrder = state.orders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
    const isBounty = targetOrder.slotType === 'bounty';
    const nextBountyRefreshCount = isBounty
      ? state.bountyRefreshCount + 1
      : state.bountyRefreshCount;
    const replacement = generateOrderForSlot({
      slotType: targetOrder.slotType,
      day: state.day,
      activeSpawners: getEffectiveSpawners(state.day, state.starterId, state.licenseId),
      prng: state.prngState,
      excludeCustomerIds: state.orders
        .filter((o) => o.id !== orderId)
        .map((o) => o.customerId),
      licenseId: state.licenseId,
      licenseModifiers: mods,
      bountyRefreshCount: nextBountyRefreshCount,
      usedErrandKindsToday: state.usedErrandKindsToday,
      lastErrandKind:
        targetOrder.errand?.kind ??
        state.usedErrandKindsToday[state.usedErrandKindsToday.length - 1] ??
        null,
      band: state.bandAtDayStart,
    });

    audioManager.playSfx('sfx_ui_click');
    const nextOrders = state.orders.map((o) => (o.id === orderId ? replacement.order : o));
    const nextUsedErrands = replacement.pickedErrandKind
      ? [...state.usedErrandKindsToday, replacement.pickedErrandKind]
      : state.usedErrandKindsToday;
    const nextRefreshes = Math.max(0, state.orderRefreshesLeft - 1);
    set({
      orders: nextOrders,
      bountyRefreshCount: nextBountyRefreshCount,
      usedErrandKindsToday: nextUsedErrands,
      orderRefreshesLeft: nextRefreshes,
      prngState: replacement.nextPrng,
      selectedOrderId: state.selectedOrderId === orderId ? null : state.selectedOrderId,
      lastActionToast: `🔄 已免費刷新訂單（剩餘 ${nextRefreshes} 次）`,
    });
    writeAtomicSnapshot(get());
  },

  skipScoreAnimation: () => {
    const state = get();
    if (state.phase !== 'RESOLVING_MERGE') return;
    clearScoreAnimTimers();
    const committedScore = state.stageScore + state.pendingStageScoreDelta;
    const finalBreakdown = state.resolvingBreakdown ?? state.lastScoreBreakdown;
    set({
      stageScore: committedScore,
      pendingStageScoreDelta: 0,
      lastScoreBreakdown: finalBreakdown,
      scoreAnimStage: 'IDLE',
      activeJokerHighlightIndex: null,
      activeJokerStepIndex: null,
      resolvingBreakdown: null,
    });
    if (finalBreakdown) {
      scheduleClearLastScoreBreakdown(() => {
        set({ lastScoreBreakdown: null });
      });
    }
    const settlePatch = checkImmediateSettlement(get());
    if (settlePatch) {
      set(settlePatch);
      writeAtomicSnapshot(get());
      return;
    }
    set({ phase: 'IDLE' });
    writeAtomicSnapshot(get());
    get().flushPendingQueue();
  },

  reorderJokers: (fromIndex, toIndex) => {
    const state = get();
    const next = engineReorderJokers(state.jokers, fromIndex, toIndex);
    set({ jokers: next });
    if (state.phase === 'IDLE') {
      writeAtomicSnapshot(get());
    }
  },

  proceedToShop: () => {
    // Checkpoint 3 (After closing day settlement): check season rollover
    const settled = get().ensureSeasonRollover();
    const state = get();
    const licenseAxis = state.licenseId ? (LICENSES_BY_ID[state.licenseId]?.axis ?? null) : null;
    const rolled = rollShopJokers({
      prng: state.prngState,
      licenseAxis,
      ownedJokers: state.jokers,
      prdShopRerollMisses: state.prdShopRerollMisses,
      day: state.day,
    });
    set({
      phase: 'SHOP_PHASE',
      settlement: null,
      lastScoreBreakdown: null,
      shopOfferings: rolled.offers.map((o) => o.id),
      shopGuaranteedJokerId: rolled.guaranteedJokerId,
      shopRerollCount: 0,
      prdShopRerollMisses: rolled.prdShopRerollMisses,
      prngState: rolled.prng,
      ...(settled ? { showSeasonSummary: true } : {}),
    });
  },

  buyShopJoker: (jokerId) => {
    const state = get();
    const def = JOKERS_BY_ID[jokerId];
    if (!def) return;
    const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
    const effectiveCost = getEffectiveJokerPrice(def.costGold, mods);
    if (state.jokers.length >= state.maxJokerSlots || state.shopGold < effectiveCost) return;
    set({
      jokers: [...state.jokers, jokerId],
      shopGold: state.shopGold - effectiveCost,
      shopOfferings: state.shopOfferings.filter((id) => id !== jokerId),
    });
  },

  sellJoker: (slotIndex) => {
    const state = get();
    const jId = state.jokers[slotIndex];
    const def = JOKERS_BY_ID[jId];
    if (!def) return;
    const refund = Math.floor(def.costGold * 0.5);
    const next = [...state.jokers];
    next.splice(slotIndex, 1);
    set({ jokers: next, shopGold: state.shopGold + refund });
  },

  upgradeRecipe: (line) => {
    const state = get();
    const currentLv = state.recipeLevels[line] ?? 1;
    const cost = getRecipeUpgradeCost(line, currentLv);
    if (state.shopGold < cost) return;
    const nextLevels = { ...state.recipeLevels };
    const prefix = line === 'tea' ? 'tea_' : 'alchemy_';
    for (let lv = 1; lv <= 6; lv++) {
      const id = `${prefix}${lv}`;
      nextLevels[id] = (nextLevels[id] ?? 1) + 1;
    }
    nextLevels[line] = currentLv + 1;
    set({
      shopGold: state.shopGold - cost,
      recipeLevels: nextLevels,
    });
  },

  buyShopBooster: (boosterId) => {
    const state = get();
    const def = SHOP_BOOSTERS_BY_ID[boosterId];
    if (!def || state.pendingBoosters.includes(boosterId) || state.shopGold < def.costGold) return;
    set({
      shopGold: state.shopGold - def.costGold,
      pendingBoosters: [...state.pendingBoosters, boosterId],
    });
  },

  unlockFifthJokerSlot: () => {
    const state = get();
    if (state.maxJokerSlots >= MAX_JOKER_SLOTS_CAP || state.shopGold < SLOT_UNLOCK_COST) return;
    set({
      shopGold: state.shopGold - SLOT_UNLOCK_COST,
      maxJokerSlots: MAX_JOKER_SLOTS_CAP,
    });
  },

  rerollShop: () => {
    const state = get();
    const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
    const cost = getEffectiveShopRerollCost(state.shopRerollCount, mods);
    if (state.shopGold < cost) return;
    const licenseAxis = state.licenseId ? (LICENSES_BY_ID[state.licenseId]?.axis ?? null) : null;
    const rolled = rollShopJokers({
      prng: state.prngState,
      licenseAxis,
      ownedJokers: state.jokers,
      prdShopRerollMisses: state.prdShopRerollMisses,
      day: state.day,
    });
    set({
      shopGold: state.shopGold - cost,
      shopOfferings: rolled.offers.map((o) => o.id),
      shopGuaranteedJokerId: rolled.guaranteedJokerId,
      shopRerollCount: state.shopRerollCount + 1,
      prdShopRerollMisses: rolled.prdShopRerollMisses,
      prngState: rolled.prng,
    });
  },

  proceedToNextDay: () => {
    // Checkpoint 2 (Before starting next day): ensure season current & band locked
    const rolled = get().ensureSeasonRollover();
    const state = get();
    if (rolled || state.showSeasonSummary) {
      set({ showSeasonSummary: true, showSeasonSelect: false });
      return;
    }
    if (state.season.band === null) {
      set({ showSeasonSelect: true });
      return;
    }

    const activeBand = state.season.band;
    const nextDay = state.day + 1;
    const stage = getStageForDay(nextDay);
    const layout = LAYOUTS_BY_ID[stage.layoutId];
    const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
    const built = initializeStageBoard({
      layout,
      activeSpawners: stage.activeSpawners,
      starterId: state.starterId,
      licenseId: state.licenseId,
      licenseModifiers: mods,
      prng: state.prngState,
      pendingBoosters: state.pendingBoosters,
    });
    const boosterToast =
      state.pendingBoosters.length > 0
        ? state.pendingBoosters
            .map((id) => `${SHOP_BOOSTERS_BY_ID[id]?.emoji ?? '✨'} ${SHOP_BOOSTERS_BY_ID[id]?.name ?? id}生效！`)
            .join(' ')
        : null;
    const ord = generateOrdersForStage({
      day: nextDay,
      activeSpawners: getEffectiveSpawners(nextDay, state.starterId, state.licenseId),
      prng: built.prng,
      licenseId: state.licenseId,
      licenseModifiers: mods,
      band: activeBand,
    });
    const metaUnlocked = loadMetaUnlocked();
    const features = metaUnlocked
      ? getUnlockedFeaturesForDay(7)
      : getUnlockedFeaturesForDay(nextDay);
    const introEp = stage.introEpisodeId ? EPISODES_BY_ID[stage.introEpisodeId] : null;
    const clampedTier = clampTierToBand(state.selectedDifficultyTier, activeBand);
    const tierCfg = getDifficultyTier(clampedTier);
    const nextSeason = recordSeasonRunStart({
      ...state.season,
      selectedTier: clampedTier,
    });
    let nextLicenseMeta = state.licenseMeta;
    if (stage.isEndless || nextDay >= 8) {
      nextLicenseMeta = recordLicenseMilestone(nextLicenseMeta, { type: 'endless_entered' }).meta;
    }
    saveMetaRetention(
      buildMetaRetentionFromState(state, {
        season: nextSeason,
        selectedDifficultyTier: clampedTier,
        licenseMeta: nextLicenseMeta,
      })
    );
    const baseSteps = Math.max(1, stage.maxSteps + tierCfg.stepModifier);
    const adjustedSteps = Math.max(1, Math.round(baseSteps * (mods.stageStepsMultiplier ?? 1)));
    const adjustedTarget = Math.round(
      stage.targetScore * tierCfg.targetScoreMult * (mods.stageTargetScoreMultiplier ?? 1)
    );

    const hasInsurance = state.pendingBoosters.includes('booster_step_insurance');
    const hasTeaBrick = state.pendingBoosters.includes('booster_tea_brick');

    set({
      day: nextDay,
      selectedDifficultyTier: clampedTier,
      season: nextSeason,
      licenseMeta: nextLicenseMeta,
      tierAtDayStart: clampedTier,
      bandAtDayStart: activeBand,
      seasonIdAtDayStart: nextSeason.seasonId,
      prngState: ord.nextPrng,
      board: built.board,
      rows: built.rows,
      cols: built.cols,
      stepsLeft: adjustedSteps,
      stageScore: 0,
      targetScore: adjustedTarget,
      orderRefreshesLeft: mods.freeOrderRefreshesPerStage ?? 0,
      orders: ord.orders,
      bountyRefreshCount: 0,
      usedErrandKindsToday: [],
      selectedOrderId: null,
      stepTickCount: 0,
      flipTableUsed: false,
      pendingBoosters: [],
      activeInsuranceSteps: hasInsurance ? 2 : 0,
      teaBrickCharges: hasTeaBrick ? 3 : 0,
      streetEventsTriggeredToday: 0,
      overdraftStepsUsed: 0,
      comboCount: 0,
      stepRefundsThisStage: 0,
      cheerCupTriggeredForStreak: false,
      feverRemainingMs: 0,
      feverFreeSpawnsLeft: 0,
      freeMovesLeft: 3,
      coachCurrentStep: 0,
      coachDismissedForRun: false,
      lastMergeFx: null,
      lastActionToast: boosterToast,
      unlockedUiFeatures: features,
      discoveredItemIds: mergeDiscoveredItems(
        state.discoveredItemIds,
        extractBoardItemIds(built.board)
      ),
      lastScoreBreakdown: null,
      highlightedSpawnerId: null,
      activeEpisode: introEp ?? null,
      dialogueLineIndex: 0,
      activeDayGuideDay:
        !introEp && hasGuidesForDay(nextDay) && !state.seenGuideDays.includes(nextDay)
          ? nextDay
          : null,
      phase: introEp ? 'DIALOGUE_LOCK' : 'IDLE',
    });

    if (!introEp) {
      writeAtomicSnapshot(get());
    }
  },

  pullGacha: () => {
    const state = get();
    if (state.gachaTickets < 1) return;

    const { value: roll, nextPrng } = nextFloat(state.prngState);
    const result = pickGachaCosmetic(roll, state.ownedCosmeticIds);
    const nextOwned = result.isDuplicate
      ? state.ownedCosmeticIds
      : [...state.ownedCosmeticIds, result.item.id];
    const nextGold = state.shopGold + result.refundCoins;
    const nextTickets = state.gachaTickets - 1;

    audioManager.duckBgm(true);
    audioManager.playSfx('sfx_gacha_crank');
    if (result.item.rarity === 'SSR') {
      window.setTimeout(() => {
        audioManager.playSfx('sfx_gacha_ssr');
      }, 250);
    }
    window.setTimeout(() => {
      audioManager.duckBgm(false);
    }, 1200);

    set({
      prngState: nextPrng,
      gachaTickets: nextTickets,
      ownedCosmeticIds: nextOwned,
      shopGold: nextGold,
      lastGachaPull: result,
    });

    saveMetaRetention(
      buildMetaRetentionFromState(state, {
        gachaTickets: nextTickets,
        ownedCosmeticIds: nextOwned,
      })
    );

    if (state.phase === 'IDLE') {
      writeAtomicSnapshot(get());
    }
  },

  equipCosmetic: (charId, slot, cosmeticId) => {
    const state = get();
    if (cosmeticId !== null) {
      const def = COSMETIC_ITEMS.find((c) => c.id === cosmeticId);
      if (!def || def.slot !== slot) return;
      const isDefault = DEFAULT_LOADOUTS[charId]?.equipped[slot] === cosmeticId;
      if (!state.ownedCosmeticIds.includes(cosmeticId) && !isDefault) return;
      if (
        def.compatibility !== 'universal' &&
        !def.compatibility.exclusiveCharacterIds.includes(charId)
      ) {
        return;
      }
    }

    const prevLoadout = state.characterLoadouts[charId] ?? {
      characterId: charId,
      equipped: {},
    };
    const nextEquipped = { ...prevLoadout.equipped };
    if (cosmeticId === null) {
      delete nextEquipped[slot];
    } else {
      nextEquipped[slot] = cosmeticId;
    }

    const nextLoadouts = {
      ...state.characterLoadouts,
      [charId]: {
        characterId: charId,
        equipped: nextEquipped,
      },
    };

    audioManager.playSfx('sfx_ui_click');
    set({ characterLoadouts: nextLoadouts });
    saveMetaRetention(
      buildMetaRetentionFromState(state, {
        characterLoadouts: nextLoadouts,
      })
    );
  },

  upgradeRenovation: (id) => {
    const state = get();
    const reno = SHOP_RENOVATIONS.find((r) => r.id === id);
    if (!reno) return;
    const currentLevel = state.shopRenovations[id] ?? 0;
    if (currentLevel >= reno.maxLevel) return;
    const cost = getRenovationCost(id, currentLevel);
    if (cost <= 0 || state.shopGold < cost) return;

    const nextRenovations = {
      ...state.shopRenovations,
      [id]: currentLevel + 1,
    };
    const nextGold = state.shopGold - cost;

    audioManager.playSfx('sfx_coin_cascade');
    set({
      shopGold: nextGold,
      shopRenovations: nextRenovations,
      lastActionToast: `${reno.iconEmoji} ${reno.name} 升至 Lv.${currentLevel + 1}！`,
    });

    saveMetaRetention(
      buildMetaRetentionFromState(state, {
        shopRenovations: nextRenovations,
      })
    );

    if (state.phase === 'IDLE') {
      writeAtomicSnapshot(get());
    }
  },
});
