import { audioManager } from '../../audio/audioManager';
import { SPAWNERS_BY_ID } from '../../data';
import {
  applyRaceAction,
  createInitialRaceSession,
  createRaceMatchConfig,
  grantGachaTokens,
  settleRaceState,
} from '../../engine';
import type { GridCoord, LicenseId } from '../../types/board';
import type { RaceAction, RaceResult, RaceSessionState } from '../../types/race';
import {
  type GameSliceCreator,
  type GameStoreState,
  buildMetaRetentionFromState,
  saveMetaRetention,
} from '../storeHelpers';

export type RaceSlice = Pick<
  GameStoreState,
  | 'openRaceLobby'
  | 'closeRaceLobby'
  | 'startRaceMatchPreview'
  | 'cancelRaceMatchPreview'
  | 'confirmRaceMatchAndPickLicense'
  | 'selectRaceLicense'
  | 'raceTapCell'
  | 'raceDropItem'
  | 'raceTriggerGroupMerge'
  | 'raceRecycleItem'
  | 'raceSubmitOrder'
  | 'raceBuyShopJoker'
  | 'raceRerollShop'
  | 'setShowRaceShop'
  | 'tickRaceTimer'
  | 'settleActiveRaceNow'
  | 'abandonActiveRace'
  | 'dismissRaceResult'
>;

function persistRace(get: () => GameStoreState): void {
  const s = get();
  saveMetaRetention(
    buildMetaRetentionFromState(s, {
      race: s.race,
    })
  );
}

function finalizeSessionIfSettled(
  set: Parameters<GameSliceCreator<RaceSlice>>[0],
  get: () => GameStoreState,
  session: RaceSessionState,
  abandoned = false
): RaceResult | null {
  const state = get();
  let nextGacha = state.gacha;
  let nextGachaTickets = state.gachaTickets;

  // Compute token grant purely so race settlement + gacha tokens persist in ONE atomic write (P1-6)
  const settleRes = settleRaceState({
    saveState: state.race,
    session,
    abandoned,
    activeSeasonBand: state.season.band,
    grantTokensFn: (band, amount, source) => {
      const grantRes = grantGachaTokens(nextGacha, {
        activeBand: state.season.band,
        targetBand: band,
        amount,
        source,
      });
      if (!grantRes.ok) return false;
      nextGacha = grantRes.nextSaveState;
      nextGachaTickets = state.season.band
        ? nextGacha.tokensByBand[state.season.band] ?? 0
        : 0;
      return true;
    },
  });
  const settledSession: RaceSessionState = {
    ...session,
    phase: 'settled',
    result: settleRes.result,
  };
  if (settleRes.result.rewardError) {
    console.warn('[Race] grantTokens rejected:', settleRes.result.rewardError);
  }
  set({
    race: settleRes.nextSaveState,
    gacha: nextGacha,
    gachaTickets: nextGachaTickets,
    racePhase: 'settled',
    raceMatchPreview: null,
    raceLastSettledSession: settledSession,
    raceLastResult: settleRes.result,
    showRaceModal: true,
    showRaceShop: false,
    raceSelectedOrderId: null,
  });
  // Single atomic localStorage write for BOTH race.recentResults and gacha.tokensByBand
  saveMetaRetention(
    buildMetaRetentionFromState(get(), {
      race: settleRes.nextSaveState,
      gacha: nextGacha,
      gachaTickets: nextGachaTickets,
    })
  );
  return settleRes.result;
}

function dispatchRaceAction(
  set: Parameters<GameSliceCreator<RaceSlice>>[0],
  get: () => GameStoreState,
  action: RaceAction
): boolean {
  const state = get();
  const session = state.race.activeSession;
  if (!session || session.phase === 'settled') return false;

  const res = applyRaceAction(session, action);
  if (!res.applied) {
    if (res.reason === 'TIME_LIMIT_REACHED') {
      const limitMs = (session.config.timeLimitSec ?? 180) * 1000;
      finalizeSessionIfSettled(set, get, { ...session, elapsedMs: limitMs }, false);
    } else if (res.reason === 'STEP_LIMIT_REACHED') {
      // P0-3: Step limit reached is a no-op with toast; never forfeit remaining free merges/orders
      set({ lastActionToast: '步數已用盡！仍可免費合併或交單，或點「結算」結束。' });
    } else if (res.reason === 'NO_FREE_MOVES') {
      set({ lastActionToast: '免費整理次數已用完，步數不足無法再移動！' });
    } else if (res.reason === 'BOARD_FULL') {
      set({ lastActionToast: '對戰盤面已滿！請先合併或交付（不扣步）' });
    }
    return false;
  }

  let updated = res.session;
  // P0-2: Unified wall-clock starts strictly when transitioning from licensePick -> racing
  if (action.type === 'select_license' && updated.phase === 'racing') {
    updated = {
      ...updated,
      startedAtMs: Date.now(),
      elapsedMs: 0,
    };
  }

  if (updated.phase === 'settled') {
    finalizeSessionIfSettled(set, get, updated, false);
    return true;
  }

  const nextRaceSave = {
    ...state.race,
    activeSession: updated,
  };
  set({
    race: nextRaceSave,
    racePhase: updated.phase,
    raceSelectedOrderId: null,
  });
  persistRace(get);
  return true;
}

export const createRaceSlice: GameSliceCreator<RaceSlice> = (set, get) => ({
  openRaceLobby: (options) => {
    const state = get();
    if (!state.season.band) {
      set({
        lastActionToast: '請先選定本賽季難度分檔，才能參加打工檢定！',
        showSeasonSelect: true,
      });
      return false;
    }

    // Resume existing in-progress race directly if one exists
    if (state.race.activeSession && state.race.activeSession.phase !== 'settled') {
      const activePhase = state.race.activeSession.phase;
      set({
        racePhase: activePhase,
        showRaceModal: activePhase !== 'racing',
      });
      return true;
    }

    const isWeekendCup = Boolean(options?.isWeekendCup);
    const preview = createRaceMatchConfig({
      seasonId: state.season.seasonId,
      band: state.season.band,
      tier: state.selectedDifficultyTier,
      raceCounter: state.race.raceCounter,
      isWeekendCup,
      forcedMilestoneId: options?.forcedMilestoneId,
      forcedOpponentProfileId: options?.forcedOpponentProfileId,
      unlockedLicenseIds: state.licenseMeta.unlockedLicenseIds,
    });

    if (!preview) {
      set({
        lastActionToast: isWeekendCup
          ? '週末盃賽僅於週六、週日對普通／高端檔開放！'
          : '目前無法開啟檢定配對。',
      });
      return false;
    }

    audioManager.playSfx('sfx_ui_click');
    set({
      raceMatchPreview: preview,
      racePhase: 'matched',
      showRaceModal: true,
      raceLastResult: null,
      raceLastSettledSession: null,
    });
    return true;
  },

  closeRaceLobby: () => {
    const state = get();
    if (state.racePhase === 'matched') {
      set({
        raceMatchPreview: null,
        racePhase: 'idle',
        showRaceModal: false,
      });
      return;
    }
    if (state.racePhase === 'settled') {
      set({
        racePhase: 'idle',
        showRaceModal: false,
      });
      return;
    }
    set({ showRaceModal: false });
  },

  startRaceMatchPreview: (options) => {
    return get().openRaceLobby(options);
  },

  cancelRaceMatchPreview: () => {
    // Cancelling in `matched` does NOT consume raceCounter (§4.5)
    set({
      raceMatchPreview: null,
      racePhase: 'idle',
      showRaceModal: false,
    });
  },

  confirmRaceMatchAndPickLicense: () => {
    const state = get();
    const preview = state.raceMatchPreview;
    if (!preview || state.racePhase !== 'matched') return false;

    const nowMs = Date.now();
    const session = createInitialRaceSession(preview, nowMs);
    const nextRace = {
      ...state.race,
      raceCounter: state.race.raceCounter + 1,
      activeRace: preview,
      activeSession: session,
    };

    audioManager.playSfx('sfx_ui_click');
    set({
      race: nextRace,
      raceMatchPreview: null,
      racePhase: 'licensePick',
      showRaceModal: true,
      showRaceShop: false,
      raceSelectedOrderId: null,
    });
    persistRace(get);
    return true;
  },

  selectRaceLicense: (licenseId: LicenseId) => {
    const state = get();
    const session = state.race.activeSession;
    if (!session || session.phase !== 'licensePick') return false;
    // License pick time never counts against racing clock (P0-2)
    const ok = dispatchRaceAction(set, get, {
      type: 'select_license',
      licenseId,
      atMs: 0,
    });
    if (ok) {
      audioManager.playSfx('sfx_coin_cascade');
      set({ showRaceModal: false });
    }
    return ok;
  },

  raceTapCell: (row, col) => {
    const state = get();
    const session = state.race.activeSession;
    if (!session || session.phase !== 'racing') return;
    const cell = session.board[row]?.[col];
    // P0-3: Only spawners respond to tap_spawner; non-spawner taps are safe no-ops
    if (!cell || !cell.itemId || !SPAWNERS_BY_ID[cell.itemId]) return;
    const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
    const ok = dispatchRaceAction(set, get, {
      type: 'tap_spawner',
      row,
      col,
      atMs: elapsedMs,
    });
    if (ok) {
      audioManager.playSfx('sfx_item_pickup');
    }
  },

  raceDropItem: (fromRow, fromCol, toRow, toCol) => {
    const state = get();
    const session = state.race.activeSession;
    if (!session || session.phase !== 'racing') return;
    const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
    const ok = dispatchRaceAction(set, get, {
      type: 'merge_or_swap',
      fromRow,
      fromCol,
      toRow,
      toCol,
      atMs: elapsedMs,
    });
    if (ok) {
      audioManager.playSfx('sfx_merge_pop');
    }
  },

  raceTriggerGroupMerge: (row, col) => {
    const state = get();
    const session = state.race.activeSession;
    if (!session || session.phase !== 'racing') return;
    const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
    const ok = dispatchRaceAction(set, get, {
      type: 'merge_group',
      row,
      col,
      atMs: elapsedMs,
    });
    if (ok) {
      audioManager.playSfx('sfx_merge_pop');
    }
  },

  raceRecycleItem: (row, col) => {
    const state = get();
    const session = state.race.activeSession;
    if (!session || session.phase !== 'racing') return;
    const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
    const ok = dispatchRaceAction(set, get, {
      type: 'recycle',
      row,
      col,
      atMs: elapsedMs,
    });
    if (ok) {
      audioManager.playSfx('sfx_ui_click');
    }
  },

  raceSubmitOrder: (orderId: string, preferredCell?: GridCoord | null) => {
    const state = get();
    const session = state.race.activeSession;
    if (!session || session.phase !== 'racing') return;
    const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
    const ok = dispatchRaceAction(set, get, {
      type: 'deliver_order',
      orderId,
      preferredCell: preferredCell ?? undefined,
      atMs: elapsedMs,
    });
    if (ok) {
      audioManager.playSfx('sfx_coin_cascade');
    }
  },

  raceBuyShopJoker: (jokerId: string) => {
    const state = get();
    const session = state.race.activeSession;
    if (!session || session.phase !== 'racing') return false;
    const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
    const ok = dispatchRaceAction(set, get, {
      type: 'buy_shop_joker',
      jokerId,
      atMs: elapsedMs,
    });
    if (ok) {
      audioManager.playSfx('sfx_coin_cascade');
    }
    return ok;
  },

  raceRerollShop: () => {
    const state = get();
    const session = state.race.activeSession;
    if (!session || session.phase !== 'racing') return false;
    const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
    const ok = dispatchRaceAction(set, get, {
      type: 'reroll_shop',
      atMs: elapsedMs,
    });
    if (ok) {
      audioManager.playSfx('sfx_ui_click');
    }
    return ok;
  },

  setShowRaceShop: (open: boolean) => set({ showRaceShop: open }),

  tickRaceTimer: (deltaMs: number) => {
    const state = get();
    const session = state.race.activeSession;
    if (!session || session.phase !== 'racing') return;
    const safeDelta = Math.max(0, deltaMs);

    // P1-4: Tick race Fever countdown in ALL match modes (steps & timed)
    let nextFeverRemainingMs = session.feverRemainingMs;
    let nextFeverFreeSpawnsLeft = session.feverFreeSpawnsLeft;
    if (nextFeverRemainingMs > 0) {
      nextFeverRemainingMs = Math.max(0, nextFeverRemainingMs - safeDelta);
      if (nextFeverRemainingMs === 0) {
        nextFeverFreeSpawnsLeft = 0;
      }
    }

    const isTimed = session.config.matchMode === 'timed' && Boolean(session.config.timeLimitSec);
    if (!isTimed) {
      if (nextFeverRemainingMs === session.feverRemainingMs) return;
      set({
        race: {
          ...state.race,
          activeSession: {
            ...session,
            feverRemainingMs: nextFeverRemainingMs,
            feverFreeSpawnsLeft: nextFeverFreeSpawnsLeft,
          },
        },
      });
      return;
    }

    // P0-2: Single unified wall-clock for timed mode (matches dispatchRaceAction)
    const nextElapsed =
      session.startedAtMs > 0
        ? Math.max(session.elapsedMs, Date.now() - session.startedAtMs)
        : session.elapsedMs + safeDelta;
    const updated: RaceSessionState = {
      ...session,
      elapsedMs: nextElapsed,
      feverRemainingMs: nextFeverRemainingMs,
      feverFreeSpawnsLeft: nextFeverFreeSpawnsLeft,
    };
    if (nextElapsed >= (session.config.timeLimitSec as number) * 1000) {
      finalizeSessionIfSettled(set, get, updated, false);
      return;
    }
    set({
      race: {
        ...state.race,
        activeSession: updated,
      },
    });
  },

  settleActiveRaceNow: () => {
    const state = get();
    const session = state.race.activeSession;
    if (!session) return null;
    return finalizeSessionIfSettled(set, get, session, false);
  },

  abandonActiveRace: () => {
    const state = get();
    const session = state.race.activeSession;
    if (!session) {
      set({
        racePhase: 'idle',
        raceMatchPreview: null,
        showRaceModal: false,
        showRaceShop: false,
      });
      return null;
    }
    return finalizeSessionIfSettled(set, get, session, true);
  },

  dismissRaceResult: () => {
    set({
      racePhase: 'idle',
      raceLastResult: null,
      raceLastSettledSession: null,
      showRaceModal: false,
      showRaceShop: false,
    });
  },
});
