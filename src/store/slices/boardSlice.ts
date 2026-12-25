import {
  ICE_TUNING,
  ITEMS_BY_ID,
  JOKERS_BY_ID,
  SPAWNERS_BY_ID,
  getStageForDay,
  getTuning,
  getUnlockedFeaturesForDay,
  resolveLicenseModifiers,
} from '../../data';
import {
  FEVER_CONFIG,
  applyAutoMerge,
  applyThunderStrike,
  consumeSpecialBrewSkill,
  evaluateErrandEvent,
  featureGate,
  getOverdraftConfig,
  mergeOrSwapCells,
  moveGoblin,
  recordLicenseMilestone,
  recycleCell,
  resolveSpawnerTapCombo,
  spreadToxicMist,
  tapSpawner,
  tickBoardIceCountdownAndSpread,
  tickBoardTerrainCooldowns,
  tickOrderRushTimers,
  triggerMergeGroupCluster,
  type IceSpreadEvent,
} from '../../engine';
import type {
  BoardCell,
  LicenseId,
  PrngState,
  StarterId,
} from '../../types/board';
import type { DifficultyBand } from '../../types/season';
import { audioManager, resolveStageBgm } from '../../audio/audioManager';
import {
  type GameSliceCreator,
  type GameStoreState,
  applyInRunRepeatableGold,
  applySoftlockCheck,
  buildMetaRetentionFromState,
  checkImmediateSettlement,
  extractBoardItemIds,
  formatErrandCompleteToast,
  getEffectiveSpawners,
  mergeDiscoveredItems,
  saveMetaRetention,
  touchCupSessionActivity,
  writeAtomicSnapshot,
} from '../storeHelpers';

interface StepTickResult {
  board: BoardCell[][];
  prng: PrngState;
  bonusScore: number;
  discoveredIds: Array<string | null | undefined>;
  toast: string | null;
  iceSpreadEvents: IceSpreadEvent[];
  hasUrgentOneStepIce: boolean;
}

function runStepTickMechanics(
  board: BoardCell[][],
  prng: PrngState,
  nextTick: number,
  day: number,
  starterId: StarterId,
  licenseId: LicenseId | null,
  band: DifficultyBand | null = 'normal'
): StepTickResult {
  let currentBoard = tickBoardTerrainCooldowns(board);
  let currentPrng = prng;
  let bonusScore = 0;
  const discoveredIds: Array<string | null | undefined> = [];
  const toasts: string[] = [];

  const mods = resolveLicenseModifiers(licenseId, starterId);
  if (mods.autoMergeIntervalSteps && nextTick % mods.autoMergeIntervalSteps === 0) {
    const autoRes = applyAutoMerge(currentBoard, 3);
    if (autoRes.merged) {
      currentBoard = autoRes.board;
      bonusScore += autoRes.bonusScore;
      discoveredIds.push(autoRes.resultItemId);
      audioManager.playSfx('sfx_merge_pop', { comboStep: 1 });
      toasts.push(`🐾 小靈獸自動吸合！+${autoRes.bonusScore} 靈石`);
    }
  }

  if (mods.thunderIntervalSteps && nextTick % mods.thunderIntervalSteps === 0) {
    const strike = applyThunderStrike(currentBoard, currentPrng);
    currentPrng = strike.prng;
    if (strike.triggered) {
      currentBoard = strike.board;
      audioManager.playSfx('sfx_thunder_zap');
      discoveredIds.push(...extractBoardItemIds(strike.board));
      toasts.push(
        strike.outcome === 'UPGRADED'
          ? '⚡ 雷劫劈升！道具進階 Lv.4！'
          : '⚡ 雷劫降臨！格子被劈焦了'
      );
    }
  }

  const stage = getStageForDay(day);
  if (stage.mechanics.hasThunderStrikes && nextTick % 6 === 0) {
    const strike = applyThunderStrike(currentBoard, currentPrng);
    currentPrng = strike.prng;
    if (strike.triggered) {
      currentBoard = strike.board;
      audioManager.playSfx('sfx_thunder_zap');
      discoveredIds.push(...extractBoardItemIds(strike.board));
      toasts.push(
        strike.outcome === 'UPGRADED'
          ? '⚡ 天劫劈升！道具進階 Lv.4！'
          : '⚡ 天劫降臨！格子被劈焦了'
      );
    }
  }

  const mistInterval = mods.toxicMistSpreadIntervalTicks ?? (stage.mechanics.hasToxicMist ? 5 : null);
  if (mistInterval && nextTick % mistInterval === 0) {
    const mist = spreadToxicMist(currentBoard, currentPrng);
    currentPrng = mist.prng;
    if (mist.spread) {
      currentBoard = mist.board;
      toasts.push('☣️ 毒霧蔓延了！拖曳道具經過可淨化');
    }
  }

  if (stage.mechanics.hasMovingGoblin && nextTick % 4 === 0) {
    const goblin = moveGoblin(currentBoard, currentPrng);
    currentPrng = goblin.prng;
    if (goblin.moved) {
      currentBoard = goblin.board;
      toasts.push('👹 奧客小妖精換位置搗亂了！');
    }
  }

  let iceSpreadEvents: IceSpreadEvent[] = [];
  let hasUrgentOneStepIce = false;
  if (featureGate(band, 'iceSpread')) {
    const iceTick = tickBoardIceCountdownAndSpread(currentBoard);
    currentBoard = iceTick.board;
    iceSpreadEvents = iceTick.spreadEvents;
    hasUrgentOneStepIce = iceTick.hasUrgentOneStepIce;
    if (iceTick.spreadEvents.length > 0) {
      audioManager.playSfx('sfx_ice_crack');
      toasts.push('❄️ 冰塊擴散了！相鄰合併可敲裂解凍');
    } else if (iceTick.hasUrgentOneStepIce) {
      audioManager.playSfx('sfx_ice_crack', { comboStep: 1 });
    }
  }

  return {
    board: currentBoard,
    prng: currentPrng,
    bonusScore,
    discoveredIds,
    toast: toasts[0] ?? null,
    iceSpreadEvents,
    hasUrgentOneStepIce,
  };
}

let mergeFxSeq = 1;
let iceSpreadAnimSeq = 1;
let iceSpreadUnlockTimer: number | null = null;

export type BoardSlice = Pick<
  GameStoreState,
  | 'startDragging'
  | 'endDragging'
  | 'tapCell'
  | 'clearInspection'
  | 'dropItem'
  | 'triggerGroupMerge'
  | 'recycleItem'
  | 'drinkSpecialBrew'
  | 'completeIceSpreadAnim'
  | 'activateFever'
  | 'tickFever'
  | 'endFever'
>;

export const createBoardSlice: GameSliceCreator<BoardSlice> = (set, get) => ({
  startDragging: (row, col) => {
    const state = get();
    if (
      state.phase !== 'IDLE' ||
      state.showSeasonSelect ||
      state.showSeasonSummary ||
      state.showStarterSelect ||
      state.showWeekendMarket ||
      state.lastCupSettlement !== null ||
      state.board.length === 0 ||
      state.iceSpreadAnim
    ) {
      return;
    }
    set({
      phase: 'DRAGGING',
      draggingFrom: { row, col },
      inspectedTarget: null,
      selectedOrderId: null,
      highlightedSpawnerId: null,
      hintPair: null,
    });
  },

  endDragging: () => {
    const state = get();
    if (state.phase !== 'DRAGGING') return;
    set({ draggingFrom: null, dragHoveredOrderId: null, phase: 'IDLE' });
    writeAtomicSnapshot(get());
    get().flushPendingQueue();
  },

  tapCell: (row, col) => {
    const state = get();
    if (
      state.phase !== 'IDLE' ||
      state.showSeasonSelect ||
      state.showSeasonSummary ||
      state.showStarterSelect ||
      state.showWeekendMarket ||
      state.lastCupSettlement !== null ||
      state.board.length === 0 ||
      state.iceSpreadAnim
    ) {
      return;
    }
    const cell = state.board[row]?.[col];
    if (!cell || cell.terrain === 'VOID') {
      set({ inspectedTarget: null, selectedOrderId: null });
      return;
    }

    if (!cell.itemId) {
      const hasSpecialTerrain =
        cell.terrain === 'SPIRIT_VEIN' ||
        cell.terrain === 'SCORCHED' ||
        cell.terrain === 'TOXIC_MIST';
      const hasObstacle = cell.obstacle !== 'NONE';
      if (hasSpecialTerrain || hasObstacle) {
        audioManager.playSfx('sfx_ui_click');
        set({
          inspectedTarget: {
            row,
            col,
            itemId: null,
            terrain: cell.terrain,
            obstacle: cell.obstacle,
          },
          selectedOrderId: null,
          hintPair: null,
        });
      } else {
        set({ inspectedTarget: null, selectedOrderId: null });
      }
      return;
    }

    const spawner = SPAWNERS_BY_ID[cell.itemId];
    if (spawner) {
      const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
      const { maxOverdraftSteps } = getOverdraftConfig(state.jokers);
      const isFreeFeverSpawn = state.feverRemainingMs > 0 && state.feverFreeSpawnsLeft > 0;
      const res = tapSpawner({
        board: state.board,
        row,
        col,
        stepsLeft: state.stepsLeft,
        prng: state.prngState,
        prdByproductMisses: state.prdByproductMisses,
        starterId: state.starterId,
        licenseId: state.licenseId,
        licenseModifiers: mods,
        maxOverdraftSteps,
        freeSpawn: isFreeFeverSpawn,
      });

      if (!res.success) {
        const msg =
          res.reason === 'NO_STEPS'
            ? '步數已歸零！請收割場上合併或交付訂單'
            : res.reason === 'BOARD_FULL'
              ? '盤面已滿！無法產出（不扣步）'
              : '無法點擊此工作台';
        set({
          lastActionToast: msg,
          softlockWarning: res.reason === 'BOARD_FULL' ? true : state.softlockWarning,
        });
        return;
      }

      if (isFreeFeverSpawn) {
        audioManager.playSfx('sfx_shaker_shake', { comboStep: 2 });
        if (state.hapticsEnabled) {
          audioManager.triggerHaptic(getTuning().hapticPulseMs);
        }
      } else {
        audioManager.playSfx('sfx_item_pickup');
      }
      const nextTick = state.stepTickCount + 1;
      const tickRes = runStepTickMechanics(
        res.board,
        res.prng,
        nextTick,
        state.day,
        state.starterId,
        state.licenseId,
        state.bandAtDayStart
      );
      const comboTapRes =
        isFreeFeverSpawn && !mods.forceBreakComboOnSpawnerTap
          ? { nextComboCount: state.comboCount, preserved: state.comboCount > 0, prng: tickRes.prng }
          : resolveSpawnerTapCombo({
              currentCombo: state.comboCount,
              jokers: state.jokers,
              prng: tickRes.prng,
              licenseId: state.licenseId,
              licenseModifiers: mods,
            });
      const comboToast = isFreeFeverSpawn
        ? `狂熱免步保連！剩 ${state.feverFreeSpawnsLeft - 1} 次`
        : state.comboCount > 0 && comboTapRes.preserved
          ? `保連成功！維持 ${comboTapRes.nextComboCount} 連擊`
          : null;
      const rushTickedOrders = tickOrderRushTimers(state.orders);
      const errandRes = evaluateErrandEvent({
        orders: rushTickedOrders,
        event: { type: 'no_recycle_tick' },
        day: state.day,
        activeSpawners: getEffectiveSpawners(state.day, state.starterId, state.licenseId),
        prng: comboTapRes.prng,
        bountyRefreshCount: state.bountyRefreshCount,
        usedErrandKindsToday: state.usedErrandKindsToday,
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
      const nextOrders = errandRes.orders;
      let nextStepsLeft = res.stepsLeft;
      let nextInsuranceSteps = state.activeInsuranceSteps;
      let insuranceToast: string | null = null;
      const nextStageScore = state.stageScore + tickRes.bonusScore + errandRes.rewardScore;

      if (
        nextStepsLeft === 0 &&
        nextStageScore < state.targetScore &&
        nextInsuranceSteps > 0
      ) {
        nextStepsLeft = nextInsuranceSteps;
        nextInsuranceSteps = 0;
        insuranceToast = `🛡️ 步數保險觸發！緊急補發 +${nextStepsLeft} 步數！`;
        audioManager.playSfx('sfx_joker_trigger');
      }

      const sl = applySoftlockCheck(
        tickRes.board,
        nextOrders,
        nextStepsLeft,
        state.flipTableUsed,
        maxOverdraftSteps
      );

      let nextIceSpreadAnim: GameStoreState['iceSpreadAnim'] = null;
      if (tickRes.iceSpreadEvents.length > 0) {
        const animId = iceSpreadAnimSeq++;
        nextIceSpreadAnim = {
          id: animId,
          events: tickRes.iceSpreadEvents,
        };
        if (typeof window !== 'undefined') {
          if (iceSpreadUnlockTimer !== null) {
            window.clearTimeout(iceSpreadUnlockTimer);
          }
          iceSpreadUnlockTimer = window.setTimeout(() => {
            iceSpreadUnlockTimer = null;
            get().completeIceSpreadAnim(animId);
          }, ICE_TUNING.spreadAnimDurationMs);
        }
      }

      set({
        board: sl.board,
        orders: nextOrders,
        bountyRefreshCount: errandRes.bountyRefreshCount,
        usedErrandKindsToday: errandRes.usedErrandKindsToday,
        stepsLeft: nextStepsLeft,
        activeInsuranceSteps: nextInsuranceSteps,
        stepTickCount: nextTick,
        stageScore: nextStageScore,
        ...applyInRunRepeatableGold(state, errandRes.rewardGold),
        comboCount: comboTapRes.nextComboCount,
        cheerCupTriggeredForStreak:
          comboTapRes.nextComboCount === 0 ? false : state.cheerCupTriggeredForStreak,
        feverFreeSpawnsLeft: isFreeFeverSpawn
          ? Math.max(0, state.feverFreeSpawnsLeft - 1)
          : state.feverFreeSpawnsLeft,
        freeMovesLeft: 3,
        overdraftStepsUsed: res.usedOverdraft
          ? state.overdraftStepsUsed + 1
          : state.overdraftStepsUsed,
        prngState: errandRes.prng,
        prdByproductMisses: res.prdByproductMisses,
        discoveredItemIds: mergeDiscoveredItems(state.discoveredItemIds, [
          res.spawnedItemId,
          ...tickRes.discoveredIds,
        ]),
        flipTableUsed: sl.flipTableUsed,
        softlockWarning: sl.softlockWarning,
        iceSpreadAnim: nextIceSpreadAnim,
        inspectedTarget: null,
        selectedOrderId: null,
        highlightedSpawnerId: null,
        hintPair: null,
        lastActionToast:
          errandToast ??
          insuranceToast ??
          sl.toast ??
          tickRes.toast ??
          comboToast ??
          (res.usedOverdraft
            ? '⚠️ 透支步數！結算將扣除違約金與利息'
            : res.isByproduct && res.spawnedItemId
              ? `暴擊產出 ${ITEMS_BY_ID[res.spawnedItemId]?.name ?? res.spawnedItemId}！`
              : null),
      });

      writeAtomicSnapshot(get());
      get().advanceCoachEvent(isFreeFeverSpawn ? 'fever_free_spawn' : 'spawn');
      const settlePatch = checkImmediateSettlement(get());
      if (settlePatch) {
        set(settlePatch);
        writeAtomicSnapshot(get());
      }
      return;
    }

    audioManager.playSfx('sfx_ui_click');
    set({
      inspectedTarget: {
        row,
        col,
        itemId: cell.itemId,
        terrain: cell.terrain,
        obstacle: cell.obstacle,
      },
      selectedOrderId: null,
      hintPair: null,
    });
  },

  clearInspection: () => set({ inspectedTarget: null }),

  dropItem: (fromRow, fromCol, toRow, toCol) => {
    const state = get();
    if (
      (state.phase !== 'DRAGGING' && state.phase !== 'IDLE') ||
      state.showSeasonSelect ||
      state.showSeasonSummary ||
      state.showStarterSelect ||
      state.showWeekendMarket ||
      state.lastCupSettlement !== null ||
      state.board.length === 0 ||
      state.iceSpreadAnim
    ) {
      return;
    }

    const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
    const { maxOverdraftSteps } = getOverdraftConfig(state.jokers);
    const allowToppings = getUnlockedFeaturesForDay(state.day).includes('toppings_system');
    const res = mergeOrSwapCells({
      board: state.board,
      fromRow,
      fromCol,
      toRow,
      toCol,
      prng: state.prngState,
      starterId: state.starterId,
      licenseId: state.licenseId,
      licenseModifiers: mods,
      comboCount: state.comboCount,
      jokers: state.jokers,
      stepRefundsThisStage: state.stepRefundsThisStage,
      feverActive: state.feverRemainingMs > 0,
      freeMovesLeft: state.freeMovesLeft,
      stepsLeft: state.stepsLeft,
      maxOverdraftSteps,
      allowToppings,
    });

    if (!res.success) {
      set({
        draggingFrom: null,
        dragHoveredOrderId: null,
        phase: 'IDLE',
        lastActionToast:
          res.reason === 'PATH_BLOCKED'
            ? '通道受阻！請經由空格移動或先移開阻擋道具'
            : res.reason === 'NO_FREE_MOVES'
              ? '免費整理與步數已用盡！請合成或交付訂單'
              : state.lastActionToast,
      });
      writeAtomicSnapshot(get());
      get().flushPendingQueue();
      return;
    }

    const isMergeAction = res.action === 'MERGE' || res.action === 'DARK_MERGE';
    if (isMergeAction) {
      audioManager.playSfx(
        res.action === 'DARK_MERGE' ? 'sfx_dark_recipe' : 'sfx_merge_pop',
        { comboStep: res.nextComboCount }
      );
      if (res.action === 'DARK_MERGE') {
        audioManager.playVoice('voice_bobo_panic', {
          cooldownMs: 4800,
          cooldownKey: 'gameplay_panic',
        });
      } else if (res.nextComboCount >= 4) {
        audioManager.playVoice('voice_bobo_cheer', {
          cooldownMs: 5500,
          cooldownKey: 'gameplay_cheer',
        });
      }
      if (state.hapticsEnabled) {
        audioManager.triggerHaptic(
          res.nextComboCount >= 4 || res.action === 'DARK_MERGE'
            ? Math.round(getTuning().hapticPulseMs * 1.45)
            : getTuning().hapticPulseMs
        );
      }
    } else {
      audioManager.playSfx('sfx_item_drop');
    }

    if (res.clearedObstacles.some((o) => o.obstacle === 'ICE')) {
      audioManager.playSfx('sfx_ice_crack');
    }
    if (res.clearedObstacles.some((o) => o.obstacle === 'WEB')) {
      audioManager.playSfx('sfx_web_break');
    }

    const moveStepCost = res.stepCost ?? 0;
    const nextStepsLeft = state.stepsLeft + res.stepRefunded - moveStepCost;
    const nextFreeMovesLeft =
      res.usedFreeMove && !mods.freeOrganizeUnlimited
        ? Math.max(0, state.freeMovesLeft - 1)
        : state.freeMovesLeft;
    const nextOverdraftUsed =
      moveStepCost > 0 && nextStepsLeft < 0
        ? state.overdraftStepsUsed + 1
        : state.overdraftStepsUsed;

    const activeSpawners = getEffectiveSpawners(state.day, state.starterId, state.licenseId);
    let errandOrders = state.orders;
    let errandBountyRefreshCount = state.bountyRefreshCount;
    let errandUsedKinds = state.usedErrandKindsToday;
    let errandPrng = res.prng;
    let errandRewardGold = 0;
    let errandRewardScore = 0;
    let errandToast: string | null = null;

    if (res.skippedLevel) {
      const skipEval = evaluateErrandEvent({
        orders: errandOrders,
        event: { type: 'skip_merge' },
        day: state.day,
        activeSpawners,
        prng: errandPrng,
        bountyRefreshCount: errandBountyRefreshCount,
        usedErrandKindsToday: errandUsedKinds,
        licenseId: state.licenseId,
        licenseModifiers: mods,
        band: state.bandAtDayStart,
      });
      errandOrders = skipEval.orders;
      errandBountyRefreshCount = skipEval.bountyRefreshCount;
      errandUsedKinds = skipEval.usedErrandKindsToday;
      errandPrng = skipEval.prng;
      errandRewardGold += skipEval.rewardGold;
      errandRewardScore += skipEval.rewardScore;
      if (skipEval.completedErrand) {
        audioManager.playSfx('sfx_coin_cascade');
        errandToast = formatErrandCompleteToast(skipEval.completedErrand);
      }
    }

    if (res.clearedObstacles.length > 0) {
      const obsEval = evaluateErrandEvent({
        orders: errandOrders,
        event: { type: 'clear_obstacle', count: res.clearedObstacles.length },
        day: state.day,
        activeSpawners,
        prng: errandPrng,
        bountyRefreshCount: errandBountyRefreshCount,
        usedErrandKindsToday: errandUsedKinds,
        licenseId: state.licenseId,
        licenseModifiers: mods,
        band: state.bandAtDayStart,
      });
      errandOrders = obsEval.orders;
      errandBountyRefreshCount = obsEval.bountyRefreshCount;
      errandUsedKinds = obsEval.usedErrandKindsToday;
      errandPrng = obsEval.prng;
      errandRewardGold += obsEval.rewardGold;
      errandRewardScore += obsEval.rewardScore;
      if (obsEval.completedErrand) {
        audioManager.playSfx('sfx_coin_cascade');
        errandToast = formatErrandCompleteToast(obsEval.completedErrand);
      }
    }

    const sl = applySoftlockCheck(
      res.board,
      errandOrders,
      nextStepsLeft,
      state.flipTableUsed,
      maxOverdraftSteps
    );

    const mergeBadge =
      res.stepRefunded > 0
        ? `退 +${res.stepRefunded} 步!`
        : (res.mergeGroupSize ?? 2) >= 5
          ? '5合2!'
          : (res.mergeGroupSize ?? 2) >= 3
            ? '3合1!'
            : res.skippedLevel
              ? '跳兩階!'
              : res.spawnedByproducts.length > 0
                ? '送靈材!'
                : undefined;

    const toast =
      errandToast ??
      sl.toast ??
      (res.stepRefunded > 0
        ? `🔥 ${res.nextComboCount} 連擊！阿宏便當退還 +${res.stepRefunded} 步`
        : (res.mergeGroupSize ?? 2) >= 5
          ? '✨ 5合2 群組暴擊！產出 2 件並各獲詞條！'
          : (res.mergeGroupSize ?? 2) >= 3
            ? '🫧 3合1 群組強化！獲得新詞條！'
            : res.darkRecipe
              ? `黑暗料理誕生：${res.darkRecipe.name}！`
              : res.spiritInfused && isMergeAction
                ? '✨ 聚靈充能！成品獲得 ×1.5 靈氣'
                : res.skippedLevel
                  ? '手搖霸主發威！跳升兩階！'
                  : res.clearedObstacles.length > 0
                    ? '碰撞破除障礙！'
                    : moveStepCost > 0
                      ? '整理次數用盡，移動消耗 1 步'
                      : null);

    let cheerCupFeverBonus = 0;
    let nextCheerCupTriggered = state.cheerCupTriggeredForStreak;
    if (isMergeAction && !nextCheerCupTriggered) {
      for (const jId of state.jokers) {
        const rule = JOKERS_BY_ID[jId]?.specialRule;
        if (rule?.kind === 'combo_fever_burst' && res.nextComboCount >= rule.minCombo) {
          if (state.feverRemainingMs <= 0) {
            cheerCupFeverBonus += rule.feverBonus;
          }
          nextCheerCupTriggered = true;
          break;
        }
      }
    }

    let nextLicenseMeta = state.licenseMeta;
    if (isMergeAction && res.nextComboCount > 0) {
      const mRes = recordLicenseMilestone(nextLicenseMeta, {
        type: 'combo_reached',
        combo: res.nextComboCount,
      });
      if (mRes.changed) {
        nextLicenseMeta = mRes.meta;
        saveMetaRetention(buildMetaRetentionFromState(state, { licenseMeta: nextLicenseMeta }));
      }
    }

    set({
      board: sl.board,
      orders: errandOrders,
      bountyRefreshCount: errandBountyRefreshCount,
      usedErrandKindsToday: errandUsedKinds,
      prngState: errandPrng,
      stageScore: state.stageScore + res.mergeScoreDelta + errandRewardScore,
      ...applyInRunRepeatableGold(state, errandRewardGold),
      stepsLeft: nextStepsLeft,
      freeMovesLeft: nextFreeMovesLeft,
      overdraftStepsUsed: nextOverdraftUsed,
      comboCount: res.nextComboCount,
      cheerCupTriggeredForStreak: nextCheerCupTriggered,
      licenseMeta: nextLicenseMeta,
      stepRefundsThisStage: state.stepRefundsThisStage + res.stepRefunded,
      feverCharge: Math.min(100, state.feverCharge + res.feverDelta + cheerCupFeverBonus),
      discoveredItemIds: isMergeAction
        ? mergeDiscoveredItems(state.discoveredItemIds, [
            res.resultItemId,
            ...res.spawnedByproducts.map((b) => b.itemId),
          ])
        : state.discoveredItemIds,
      lastMergeFx: isMergeAction
        ? {
            id: mergeFxSeq++,
            row: toRow,
            col: toCol,
            score: res.mergeScoreDelta,
            comboCount: res.nextComboCount,
            comboMult: res.comboMult,
            ...(mergeBadge ? { badgeText: mergeBadge } : {}),
          }
        : state.lastMergeFx,
      flipTableUsed: sl.flipTableUsed,
      softlockWarning: sl.softlockWarning,
      draggingFrom: null,
      dragHoveredOrderId: null,
      highlightedSpawnerId: null,
      hintPair: null,
      lastActionToast: toast,
      phase: 'IDLE',
      ...(state.activeRunMode === 'weekend_cup' && state.activeCupSession
        ? {
            activeCupSession: {
              ...touchCupSessionActivity(state.activeCupSession)!,
              obstaclesCleared:
                state.activeCupSession.obstaclesCleared + res.clearedObstacles.length,
              maxTierReached: Math.max(
                state.activeCupSession.maxTierReached,
                res.resultItemId ? ITEMS_BY_ID[res.resultItemId]?.level ?? 0 : 0
              ),
            },
          }
        : {}),
    });

    if (isMergeAction) {
      get().advanceCoachEvent(res.action === 'DARK_MERGE' ? 'special_brew' : 'merge_2');
    }

    const settlePatch = checkImmediateSettlement(get());
    if (settlePatch) {
      set(settlePatch);
      writeAtomicSnapshot(get());
      return;
    }

    writeAtomicSnapshot(get());
    get().flushPendingQueue();
  },

  triggerGroupMerge: (row, col, mode, selectedCoords) => {
    const state = get();
    if (
      state.phase !== 'IDLE' ||
      state.showSeasonSelect ||
      state.showSeasonSummary ||
      state.showStarterSelect ||
      state.showWeekendMarket ||
      state.lastCupSettlement !== null ||
      state.board.length === 0 ||
      state.iceSpreadAnim
    ) {
      return;
    }
    const dayFeatures = getUnlockedFeaturesForDay(state.day);
    if (!dayFeatures.includes('group_merge_3_5')) return;

    const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
    const effectiveAnchor = selectedCoords?.[0] ?? { row, col };
    const allowToppings = dayFeatures.includes('toppings_system');
    const res = triggerMergeGroupCluster({
      board: state.board,
      anchorRow: effectiveAnchor.row,
      anchorCol: effectiveAnchor.col,
      prng: state.prngState,
      comboCount: state.comboCount,
      jokers: state.jokers,
      feverActive: state.feverRemainingMs > 0,
      allowToppings,
      stepRefundsThisStage: state.stepRefundsThisStage,
      requestedMode: mode,
      selectedCoords,
      licenseId: state.licenseId,
      licenseModifiers: mods,
    });
    if (!res.success) return;

    audioManager.playSfx('sfx_merge_pop', { comboStep: res.nextComboCount });
    if (state.hapticsEnabled) {
      audioManager.triggerHaptic(getTuning().hapticPulseMs);
    }
    if (res.clearedObstacles.some((o) => o.obstacle === 'ICE')) {
      audioManager.playSfx('sfx_ice_crack');
    }
    if (res.clearedObstacles.some((o) => o.obstacle === 'WEB')) {
      audioManager.playSfx('sfx_web_break');
    }

    const { maxOverdraftSteps } = getOverdraftConfig(state.jokers);
    const nextStepsLeft = state.stepsLeft + res.stepRefunded;
    const gmActiveSpawners = getEffectiveSpawners(state.day, state.starterId, state.licenseId);
    let gmOrders = state.orders;
    let gmBountyRefreshCount = state.bountyRefreshCount;
    let gmUsedKinds = state.usedErrandKindsToday;
    let gmPrng = res.prng;
    let gmRewardGold = 0;
    let gmRewardScore = 0;
    let gmErrandToast: string | null = null;

    if (res.skippedLevel) {
      const skipEval = evaluateErrandEvent({
        orders: gmOrders,
        event: { type: 'skip_merge' },
        day: state.day,
        activeSpawners: gmActiveSpawners,
        prng: gmPrng,
        bountyRefreshCount: gmBountyRefreshCount,
        usedErrandKindsToday: gmUsedKinds,
        licenseId: state.licenseId,
        licenseModifiers: mods,
        band: state.bandAtDayStart,
      });
      gmOrders = skipEval.orders;
      gmBountyRefreshCount = skipEval.bountyRefreshCount;
      gmUsedKinds = skipEval.usedErrandKindsToday;
      gmPrng = skipEval.prng;
      gmRewardGold += skipEval.rewardGold;
      gmRewardScore += skipEval.rewardScore;
      if (skipEval.completedErrand) {
        audioManager.playSfx('sfx_coin_cascade');
        gmErrandToast = formatErrandCompleteToast(skipEval.completedErrand);
      }
    }

    if (res.clearedObstacles.length > 0) {
      const obsEval = evaluateErrandEvent({
        orders: gmOrders,
        event: { type: 'clear_obstacle', count: res.clearedObstacles.length },
        day: state.day,
        activeSpawners: gmActiveSpawners,
        prng: gmPrng,
        bountyRefreshCount: gmBountyRefreshCount,
        usedErrandKindsToday: gmUsedKinds,
        licenseId: state.licenseId,
        licenseModifiers: mods,
        band: state.bandAtDayStart,
      });
      gmOrders = obsEval.orders;
      gmBountyRefreshCount = obsEval.bountyRefreshCount;
      gmUsedKinds = obsEval.usedErrandKindsToday;
      gmPrng = obsEval.prng;
      gmRewardGold += obsEval.rewardGold;
      gmRewardScore += obsEval.rewardScore;
      if (obsEval.completedErrand) {
        audioManager.playSfx('sfx_coin_cascade');
        gmErrandToast = formatErrandCompleteToast(obsEval.completedErrand);
      }
    }

    const nextOrders = gmOrders;
    const sl = applySoftlockCheck(
      res.board,
      nextOrders,
      nextStepsLeft,
      state.flipTableUsed,
      maxOverdraftSteps
    );

    const mergeBadge =
      res.stepRefunded > 0
        ? `退 +${res.stepRefunded} 步!`
        : res.skippedLevel
          ? '跳兩階!'
          : res.mergeGroupSize >= 5
            ? '5合2!'
            : '3合1!';

    const toast =
      gmErrandToast ??
      sl.toast ??
      (res.mergeGroupSize >= 5
        ? '✨ 5合2 群組暴擊！產出 2 件並各獲詞條！'
        : '🫧 3合1 群組強化！獲得新詞條！');

    let gmCheerFever = 0;
    let nextGmCheerTriggered = state.cheerCupTriggeredForStreak;
    if (!nextGmCheerTriggered) {
      for (const jId of state.jokers) {
        const rule = JOKERS_BY_ID[jId]?.specialRule;
        if (rule?.kind === 'combo_fever_burst' && res.nextComboCount >= rule.minCombo) {
          if (state.feverRemainingMs <= 0) {
            gmCheerFever += rule.feverBonus;
          }
          nextGmCheerTriggered = true;
          break;
        }
      }
    }

    let nextGmLicenseMeta = state.licenseMeta;
    if (res.nextComboCount > 0) {
      const mRes = recordLicenseMilestone(nextGmLicenseMeta, {
        type: 'combo_reached',
        combo: res.nextComboCount,
      });
      if (mRes.changed) {
        nextGmLicenseMeta = mRes.meta;
        saveMetaRetention(buildMetaRetentionFromState(state, { licenseMeta: nextGmLicenseMeta }));
      }
    }

    set({
      board: sl.board,
      orders: nextOrders,
      bountyRefreshCount: gmBountyRefreshCount,
      usedErrandKindsToday: gmUsedKinds,
      prngState: gmPrng,
      stageScore: state.stageScore + res.mergeScoreDelta + gmRewardScore,
      ...applyInRunRepeatableGold(state, gmRewardGold),
      stepsLeft: nextStepsLeft,
      comboCount: res.nextComboCount,
      cheerCupTriggeredForStreak: nextGmCheerTriggered,
      licenseMeta: nextGmLicenseMeta,
      stepRefundsThisStage: state.stepRefundsThisStage + res.stepRefunded,
      feverCharge: Math.min(100, state.feverCharge + res.feverDelta + gmCheerFever),
      discoveredItemIds: mergeDiscoveredItems(state.discoveredItemIds, [res.resultItemId]),
      lastMergeFx: {
        id: mergeFxSeq++,
        row: res.anchor.row,
        col: res.anchor.col,
        score: res.mergeScoreDelta,
        comboCount: res.nextComboCount,
        comboMult: res.comboMult,
        badgeText: mergeBadge,
      },
      flipTableUsed: sl.flipTableUsed,
      softlockWarning: sl.softlockWarning,
      inspectedTarget: null,
      selectedOrderId: null,
      highlightedSpawnerId: null,
      hintPair: null,
      lastActionToast: toast,
      phase: 'IDLE',
      ...(state.activeRunMode === 'weekend_cup' && state.activeCupSession
        ? {
            activeCupSession: {
              ...touchCupSessionActivity(state.activeCupSession)!,
              obstaclesCleared:
                state.activeCupSession.obstaclesCleared + res.clearedObstacles.length,
              maxTierReached: Math.max(
                state.activeCupSession.maxTierReached,
                res.resultItemId ? ITEMS_BY_ID[res.resultItemId]?.level ?? 0 : 0
              ),
            },
          }
        : {}),
    });

    get().advanceCoachEvent('group_merge');

    const settlePatch = checkImmediateSettlement(get());
    if (settlePatch) {
      set(settlePatch);
      writeAtomicSnapshot(get());
      return;
    }

    writeAtomicSnapshot(get());
    get().flushPendingQueue();
  },

  recycleItem: (row, col) => {
    const state = get();
    if (state.showSeasonSelect || state.showSeasonSummary || state.showStarterSelect || state.iceSpreadAnim) return;
    const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
    const res = recycleCell(state.board, row, col, {
      licenseId: state.licenseId,
      licenseModifiers: mods,
      jokers: state.jokers,
    });
    if (!res.success) {
      set({
        draggingFrom: null,
        dragHoveredOrderId: null,
        phase: 'IDLE',
        lastActionToast:
          res.reason === 'CANNOT_RECYCLE_SPAWNER' ? '工作台不可回收！' : null,
      });
      return;
    }

    audioManager.playSfx('sfx_coin_cascade');
    const recycleErrand = evaluateErrandEvent({
      orders: state.orders,
      event: { type: 'recycle_reset' },
      day: state.day,
      activeSpawners: getEffectiveSpawners(state.day, state.starterId, state.licenseId),
      prng: state.prngState,
      bountyRefreshCount: state.bountyRefreshCount,
      usedErrandKindsToday: state.usedErrandKindsToday,
      licenseId: state.licenseId,
      licenseModifiers: mods,
      band: state.bandAtDayStart,
    });
    const { maxOverdraftSteps } = getOverdraftConfig(state.jokers);
    const sl = applySoftlockCheck(
      res.board,
      recycleErrand.orders,
      state.stepsLeft,
      state.flipTableUsed,
      maxOverdraftSteps
    );

    set({
      board: sl.board,
      orders: recycleErrand.orders,
      ...applyInRunRepeatableGold(state, res.goldEarned),
      flipTableUsed: sl.flipTableUsed,
      softlockWarning: sl.softlockWarning,
      draggingFrom: null,
      dragHoveredOrderId: null,
      inspectedTarget: null,
      selectedOrderId: null,
      highlightedSpawnerId: null,
      lastActionToast: sl.toast ?? `回收換取 +${res.goldEarned} 零用錢`,
      phase: 'IDLE',
    });

    const settlePatch = checkImmediateSettlement(get());
    if (settlePatch) {
      set(settlePatch);
      writeAtomicSnapshot(get());
      return;
    }

    writeAtomicSnapshot(get());
    get().flushPendingQueue();
  },

  drinkSpecialBrew: (row, col) => {
    const state = get();
    if (
      state.phase !== 'IDLE' ||
      state.showSeasonSelect ||
      state.showSeasonSummary ||
      state.showStarterSelect ||
      state.iceSpreadAnim
    ) {
      return false;
    }
    if (!getUnlockedFeaturesForDay(state.day).includes('special_brew_skills')) {
      return false;
    }
    const brewMods = resolveLicenseModifiers(state.licenseId, state.starterId);
    const res = consumeSpecialBrewSkill({
      board: state.board,
      row,
      col,
      prng: state.prngState,
      licenseId: state.licenseId,
      licenseModifiers: brewMods,
      source: 'dark_cuisine_skill',
    });
    if (!res.success || !res.recipe) return false;

    if (res.skillId === 'thunder_enchant') {
      audioManager.playSfx('sfx_thunder_zap');
    } else {
      audioManager.playSfx('sfx_joker_trigger');
    }

    const nextStepsLeft = state.stepsLeft + res.bonusSteps;
    const nextFreeMovesLeft = res.refillFreeMoves ? 3 : state.freeMovesLeft;
    const nextFeverCharge =
      state.feverRemainingMs > 0
        ? state.feverCharge
        : Math.min(100, state.feverCharge + res.bonusFever);

    const { maxOverdraftSteps } = getOverdraftConfig(state.jokers);
    const brewErrand =
      res.clearedObstacles.length > 0
        ? evaluateErrandEvent({
            orders: state.orders,
            event: { type: 'clear_obstacle', count: res.clearedObstacles.length },
            day: state.day,
            activeSpawners: getEffectiveSpawners(state.day, state.starterId, state.licenseId),
            prng: res.prng,
            bountyRefreshCount: state.bountyRefreshCount,
            usedErrandKindsToday: state.usedErrandKindsToday,
            licenseId: state.licenseId,
            licenseModifiers: brewMods,
            band: state.bandAtDayStart,
          })
        : null;
    if (brewErrand?.completedErrand) {
      audioManager.playSfx('sfx_coin_cascade');
    }
    const brewErrandToast = brewErrand?.completedErrand
      ? formatErrandCompleteToast(brewErrand.completedErrand)
      : null;
    const nextOrders = brewErrand ? brewErrand.orders : state.orders;
    const sl = applySoftlockCheck(
      res.board,
      nextOrders,
      nextStepsLeft,
      state.flipTableUsed,
      maxOverdraftSteps
    );

    const skillToast =
      res.skillId === 'clear_obstacles'
        ? `🍵 ${res.recipe.skillLabel}！破除 ${res.clearedObstacles.length} 障礙、重置 ${res.resetTerrains.length} 地形`
        : res.skillId === 'restore_steps'
          ? `🍵 ${res.recipe.skillLabel}！+${res.bonusSteps} 步並補滿 3 次整理`
          : `🍵 ${res.recipe.skillLabel}！為 ${res.enchantedCells.length} 件道具附魔 ⚡ 並 +25% 狂熱`;

    set({
      board: sl.board,
      orders: nextOrders,
      bountyRefreshCount: brewErrand ? brewErrand.bountyRefreshCount : state.bountyRefreshCount,
      usedErrandKindsToday: brewErrand ? brewErrand.usedErrandKindsToday : state.usedErrandKindsToday,
      prngState: brewErrand ? brewErrand.prng : res.prng,
      stageScore: state.stageScore + (brewErrand?.rewardScore ?? 0),
      ...applyInRunRepeatableGold(state, brewErrand?.rewardGold ?? 0),
      stepsLeft: nextStepsLeft,
      freeMovesLeft: nextFreeMovesLeft,
      feverCharge: nextFeverCharge,
      flipTableUsed: sl.flipTableUsed,
      softlockWarning: sl.softlockWarning,
      inspectedTarget: null,
      selectedOrderId: null,
      draggingFrom: null,
      dragHoveredOrderId: null,
      highlightedSpawnerId: null,
      lastActionToast: brewErrandToast ?? sl.toast ?? skillToast,
      phase: 'IDLE',
      ...(state.activeRunMode === 'weekend_cup' && state.activeCupSession
        ? {
            activeCupSession: {
              ...touchCupSessionActivity(state.activeCupSession)!,
              obstaclesCleared:
                state.activeCupSession.obstaclesCleared + res.clearedObstacles.length,
            },
          }
        : {}),
    });

    get().advanceCoachEvent('special_brew');

    const settlePatch = checkImmediateSettlement(get());
    if (settlePatch) {
      set(settlePatch);
      writeAtomicSnapshot(get());
      return true;
    }

    writeAtomicSnapshot(get());
    get().flushPendingQueue();
    return true;
  },

  completeIceSpreadAnim: (animId) => {
    const state = get();
    if (state.iceSpreadAnim?.id === animId) {
      set({ iceSpreadAnim: null });
    }
  },

  activateFever: () => {
    const state = get();
    if (
      state.phase !== 'IDLE' ||
      state.showSeasonSelect ||
      state.showSeasonSummary ||
      state.showStarterSelect ||
      state.feverCharge < 100 ||
      state.feverRemainingMs > 0
    ) {
      return;
    }
    const mods = resolveLicenseModifiers(state.licenseId, state.starterId);
    audioManager.playSfx('sfx_shaker_shake', { comboStep: 3 });
    audioManager.playVoice('voice_ahong_fever', {
      cooldownMs: 3000,
      cooldownKey: 'gameplay_fever',
    });
    if (state.hapticsEnabled) {
      audioManager.triggerHaptic(36);
    }
    audioManager.playBgm('bgm_fever_shaker', 300);
    set({
      feverCharge: 0,
      feverRemainingMs: mods.feverDurationMs ?? FEVER_CONFIG.durationMs,
      feverFreeSpawnsLeft: FEVER_CONFIG.maxFreeSpawns,
    });
  },

  tickFever: (deltaMs) => {
    const state = get();
    if (state.feverRemainingMs <= 0) return;
    const nextMs = Math.max(0, state.feverRemainingMs - deltaMs);
    if (nextMs <= 0) {
      get().endFever();
      return;
    }
    set({ feverRemainingMs: nextMs });
  },

  endFever: () => {
    const state = get();
    if (state.feverRemainingMs <= 0) return;
    audioManager.playBgm(resolveStageBgm(state.day), 400);
    set({ feverRemainingMs: 0, feverFreeSpawnsLeft: 0 });
    if (get().phase === 'IDLE') {
      const settlePatch = checkImmediateSettlement(get());
      if (settlePatch) {
        set(settlePatch);
        writeAtomicSnapshot(get());
        return;
      }
      writeAtomicSnapshot(get());
      get().flushPendingQueue();
    }
  },
});
