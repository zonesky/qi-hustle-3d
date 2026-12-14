import { audioManager } from '../../audio/audioManager';
import {
  applyRaceAction,
  createInitialRaceSession,
  createRaceMatchConfig,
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
  const settleRes = settleRaceState({
    saveState: state.race,
    session,
    abandoned,
    grantTokensFn: (band, amount, source) => get().grantTokens(band, amount, source),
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
    racePhase: 'settled',
    raceMatchPreview: null,
    raceLastSettledSession: settledSession,
    raceLastResult: settleRes.result,
    showRaceModal: true,
    showRaceShop: false,
    raceSelectedOrderId: null,
  });
  persistRace(get);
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
    if (res.reason === 'STEP_LIMIT_REACHED') {
      finalizeSessionIfSettled(set, get, session, false);
    } else if (res.reason === 'BOARD_FULL') {
      set({ lastActionToast: '對戰盤面已滿！請先合併或交付（不扣步）' });
    }
    return false;
  }

  const updated = res.session;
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
    const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
    const ok = dispatchRaceAction(set, get, {
      type: 'select_license',
      licenseId,
      atMs: elapsedMs,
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
    if (!cell || !cell.itemId) return;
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
    if (session.config.matchMode !== 'timed' || !session.config.timeLimitSec) return;
    const nextElapsed = session.elapsedMs + Math.max(0, deltaMs);
    const updated: RaceSessionState = {
      ...session,
      elapsedMs: nextElapsed,
    };
    if (nextElapsed >= session.config.timeLimitSec * 1000) {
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
