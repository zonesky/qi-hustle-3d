import {
  CHARACTER_RIGS,
  COSMETIC_ITEMS,
  EPISODES_BY_ID,
  FIRST_RUN_TUTORIAL_LICENSE_IDS,
  ICE_TUNING,
  LEADERBOARD_TUNING,
  getUnlockedFeaturesForDay,
  hasGuidesForDay,
} from '../../data';
import type { CharacterLoadout } from '../../types/cosmetics';
import { buildStressTestLoadout } from '../../ui/debug/paperDollDiagnostics';
import {
  buildBoardSnapshotFromState,
  cloneBoard,
  createDefaultLeaderboardSaveState,
  createInitialSeasonState,
  getNow,
  getPlayableCells,
  lockSeasonBand,
  recordRunInLeaderboardState,
  resolveSeasonIdForTimestamp,
} from '../../engine';
import {
  META_RETENTION_KEY,
  META_UNLOCKED_KEY,
  STORAGE_KEY,
  type GameSliceCreator,
  type GameStoreState,
  buildMetaRetentionFromState,
  saveMetaRetention,
  writeAtomicSnapshot,
} from '../storeHelpers';

const CLEAR_TRANSIENT_OVERLAYS = {
  showSeasonSelect: false,
  showSeasonSummary: false,
  showStarterSelect: false,
  showRecipeBook: false,
  showGachaDressing: false,
  showWardrobeDebug: false,
  showLeaderboardModal: false,
  showLeaderboardSettleModal: false,
  activeEpisode: null,
  activeDayGuideDay: null,
  settlement: null,
  inspectedTarget: null,
  selectedOrderId: null,
  softlockWarning: false,
  iceSpreadAnim: null,
} as const;

export type DebugSlice = Pick<
  GameStoreState,
  | 'setShowWardrobeDebug'
  | 'debugUnlockAllCosmetics'
  | 'debugPreviewLoadoutsOnStage'
  | 'debugRestoreStageLoadouts'
  | 'debugEquipStressTestOnStage'
  | 'debugJumpDay'
  | 'debugJumpSection'
  | 'debugSpawnItem'
  | 'debugSetObstacle'
  | 'debugAddJoker'
  | 'debugAddResources'
  | 'debugTriggerDialogue'
  | 'debugTriggerSoftlock'
  | 'debugClearSave'
  | 'setIs3dMode'
>;

function cloneLoadoutsMap(
  source: Record<string, CharacterLoadout>
): Record<string, CharacterLoadout> {
  const out: Record<string, CharacterLoadout> = {};
  for (const [charId, loadout] of Object.entries(source)) {
    out[charId] = {
      characterId: loadout.characterId ?? charId,
      equipped: { ...loadout.equipped },
    };
  }
  return out;
}

export const createDebugSlice: GameSliceCreator<DebugSlice> = (set, get) => ({
  setShowWardrobeDebug: (open, focus) => {
    set((state) => ({
      showWardrobeDebug: open,
      ...(open ? { showGachaDressing: false } : {}),
      wardrobeDebugFocus: focus !== undefined ? focus : open ? state.wardrobeDebugFocus : null,
    }));
  },

  debugUnlockAllCosmetics: () => {
    const s = get();
    const allIds = Array.from(
      new Set([...s.gacha.ownedCosmeticIds, ...COSMETIC_ITEMS.map((i) => i.id)])
    );
    const nextFirstObtained = { ...s.gacha.firstObtainedSeason };
    for (const item of COSMETIC_ITEMS) {
      if (!nextFirstObtained[item.id]) {
        nextFirstObtained[item.id] = s.season.seasonId;
      }
    }
    const nextGacha = {
      ...s.gacha,
      ownedCosmeticIds: allIds,
      firstObtainedSeason: nextFirstObtained,
    };
    set({
      gacha: nextGacha,
      ownedCosmeticIds: allIds,
      lastActionToast: `Debug：已解鎖全部 ${COSMETIC_ITEMS.length} 件衣櫃造型`,
    });
    saveMetaRetention(
      buildMetaRetentionFromState(get(), {
        gacha: nextGacha,
        ownedCosmeticIds: allIds,
      })
    );
    return allIds.length;
  },

  debugPreviewLoadoutsOnStage: (loadouts) => {
    const s = get();
    const backup = s.debugPreviewSavedLoadouts ?? cloneLoadoutsMap(s.characterLoadouts);
    const merged = cloneLoadoutsMap(s.characterLoadouts);
    for (const [charId, loadout] of Object.entries(loadouts)) {
      merged[charId] = {
        characterId: charId,
        equipped: { ...loadout.equipped },
      };
    }
    set({
      debugPreviewSavedLoadouts: backup,
      characterLoadouts: merged,
      gacha: {
        ...s.gacha,
        loadouts: merged,
      },
      lastActionToast: 'Debug：已套用試穿造型至 3D 茶舖舞台（不寫入存檔）',
    });
  },

  debugRestoreStageLoadouts: () => {
    const s = get();
    if (!s.debugPreviewSavedLoadouts) {
      set({ lastActionToast: 'Debug：目前舞台已是原始存檔穿搭' });
      return;
    }
    const restored = cloneLoadoutsMap(s.debugPreviewSavedLoadouts);
    set({
      debugPreviewSavedLoadouts: null,
      characterLoadouts: restored,
      gacha: {
        ...s.gacha,
        loadouts: restored,
      },
      lastActionToast: 'Debug：已還原原始衣櫃穿搭',
    });
  },

  debugEquipStressTestOnStage: () => {
    const stressLoadouts: Record<string, CharacterLoadout> = {};
    for (const charId of Object.keys(CHARACTER_RIGS)) {
      stressLoadouts[charId] = buildStressTestLoadout(charId);
    }
    get().debugPreviewLoadoutsOnStage(stressLoadouts);
    set({ lastActionToast: 'Debug：全 5 角色已套用 8 槽滿裝預覽（不寫入存檔）' });
  },

  debugJumpDay: (day) => {
    const targetDay = Math.max(1, Math.floor(day));
    const cur = get();
    if (cur.season.band === null) {
      const locked = lockSeasonBand(cur.season, 'normal').season;
      set({
        season: locked,
        selectedDifficultyTier: locked.selectedTier,
        tierAtDayStart: locked.selectedTier,
        bandAtDayStart: locked.band,
      });
    }
    get().startNewRun(get().starterId, targetDay);
    set({
      ...CLEAR_TRANSIENT_OVERLAYS,
      phase: 'IDLE',
      activeDayGuideDay: hasGuidesForDay(targetDay) ? targetDay : null,
      unlockedUiFeatures: getUnlockedFeaturesForDay(Math.max(7, targetDay)),
    });
    writeAtomicSnapshot(get());
  },

  debugJumpSection: (targetId) => {
    const ensureRunBoard = (preferredDay?: number) => {
      const cur = get();
      if (cur.board.length === 0) {
        cur.startNewRun(cur.starterId, preferredDay ?? Math.max(1, cur.day));
      }
      return get();
    };

    switch (targetId) {
      case 'title': {
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'TITLE_LOCKED',
          lastActionToast: 'Debug 跳轉：標題鐵捲門',
        });
        return true;
      }

      case 'season_select': {
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'IDLE',
          showSeasonSelect: true,
          lastActionToast: 'Debug 跳轉：月制賽季選檔',
        });
        return true;
      }

      case 'season_summary': {
        const cur = get();
        const nowIso = getNow().toISOString();
        const previewSummary = cur.season.lastSeasonSummary ?? {
          seasonId: '2026-11',
          band: cur.season.band ?? 'normal',
          stats: {
            daysCleared: 6,
            clearedDays: [1, 2, 3, 4, 5, 6],
            bestScoreByTier: { 3: 4280, 4: 9650, 5: 18400 },
            runsPlayed: 9,
          },
          settledAt: nowIso,
        };
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'IDLE',
          season: {
            ...cur.season,
            lastSeasonSummary: previewSummary,
          },
          showSeasonSummary: true,
          lastActionToast: 'Debug 跳轉：賽季結算紙籤',
        });
        return true;
      }

      case 'starter_select': {
        const cur = get();
        const offers =
          cur.offeredLicenseIds.length === 3
            ? cur.offeredLicenseIds
            : [...FIRST_RUN_TUTORIAL_LICENSE_IDS];
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'IDLE',
          offeredLicenseIds: offers,
          licenseRerollUsed: false,
          showStarterSelect: true,
          lastActionToast: 'Debug 跳轉：營業執照抽牌',
        });
        return true;
      }

      case 'stage_settle_win':
      case 'stage_settle_lose': {
        const s = ensureRunBoard();
        const won = targetId === 'stage_settle_win';
        const stageScore = won
          ? Math.max(s.stageScore, s.targetScore + 150)
          : Math.floor(s.targetScore * 0.6);
        const baseSalary = won ? 30 + s.day * 5 : 10;
        const stepBonus = won ? Math.max(0, s.stepsLeft) * 2 : 0;
        const interestBonus = won ? Math.min(25, Math.floor(s.shopGold / 10)) : 0;
        const overTargetBonus =
          won && s.targetScore > 0 && stageScore > s.targetScore
            ? Math.min(5, Math.floor(((stageScore - s.targetScore) / s.targetScore) / 0.25))
            : 0;
        const activeBand = s.bandAtDayStart ?? s.season.band ?? 'normal';
        const now = getNow();
        const settleSeasonId = resolveSeasonIdForTimestamp(now);
        const beforeSnap = buildBoardSnapshotFromState({
          state: s.leaderboard,
          seasonId: settleSeasonId,
          band: activeBand,
          boardKind: 'season',
          now,
        });
        const debugRunId = `debug-settle-${s.day}-${won ? 'win' : 'lose'}-${Date.now()}`;
        const recRes = recordRunInLeaderboardState({
          state: s.leaderboard,
          record: {
            runId: debugRunId,
            seasonId: settleSeasonId,
            band: activeBand,
            tierLevel: s.tierAtDayStart,
            dayIndex: s.day,
            licenseId: s.licenseId,
            rawScore: stageScore,
            targetScore: s.targetScore,
            cleared: won,
            ordersDelivered: Math.max(s.ordersDeliveredThisStage, won ? 6 : 2),
            stepsUsed: Math.max(s.stepTickCount, 12),
            seed: s.prngState.seed,
            finishedAt: now.toISOString(),
            appVersion: LEADERBOARD_TUNING.appVersion,
            pointsVersion: LEADERBOARD_TUNING.pointsVersion,
          },
          keepInOutbox: false,
        });
        const afterSnap = buildBoardSnapshotFromState({
          state: recRes.nextState,
          seasonId: settleSeasonId,
          band: activeBand,
          boardKind: 'season',
          now,
        });
        const rankBefore = beforeSnap.selfRow?.rank ?? null;
        const rankAfter = afterSnap.selfRow?.rank ?? null;
        const rankDelta = rankBefore !== null && rankAfter !== null ? rankBefore - rankAfter : 0;
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'STAGE_SETTLE',
          stageScore,
          leaderboard: recRes.nextState,
          unlockedUiFeatures: getUnlockedFeaturesForDay(Math.max(7, s.day)),
          settlement: {
            won,
            day: s.day,
            stageScore,
            targetScore: s.targetScore,
            baseSalary,
            stepBonus,
            interestBonus,
            overTargetBonus,
            overdraftStepsUsed: 0,
            overdraftPenalty: 0,
            overdraftInterest: 0,
            totalGoldEarned: baseSalary + stepBonus + interestBonus + overTargetBonus,
            leaderboardSummary: {
              runId: debugRunId,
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
            },
          },
          lastActionToast: won ? 'Debug 跳轉：日結算通關' : 'Debug 跳轉：日結算失敗',
        });
        return true;
      }

      case 'shop': {
        const s = ensureRunBoard();
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          shopGold: Math.max(s.shopGold, 500),
          unlockedUiFeatures: getUnlockedFeaturesForDay(Math.max(8, s.day)),
        });
        get().proceedToShop();
        set({ lastActionToast: 'Debug 跳轉：購買商店（已補 500 金）' });
        return true;
      }

      case 'day_1':
      case 'day_7_boss':
      case 'endless': {
        const targetDay = targetId === 'day_1' ? 1 : targetId === 'day_7_boss' ? 7 : 8;
        const cur = get();
        if (cur.season.band === null) {
          const locked = lockSeasonBand(cur.season, 'normal').season;
          set({
            season: locked,
            selectedDifficultyTier: locked.selectedTier,
            tierAtDayStart: locked.selectedTier,
            bandAtDayStart: locked.band,
          });
        }
        get().startNewRun(get().starterId, targetDay, get().licenseId);
        const next = get();
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'IDLE',
          stepsLeft: targetId === 'endless' ? Math.max(next.stepsLeft, 25) : next.stepsLeft,
          unlockedUiFeatures: getUnlockedFeaturesForDay(Math.max(7, targetDay)),
          lastActionToast:
            targetId === 'endless'
              ? 'Debug 跳轉：無盡模式 Day 8'
              : `Debug 跳轉：Day ${targetDay}`,
        });
        writeAtomicSnapshot(get());
        return true;
      }

      case 'fever': {
        ensureRunBoard();
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'IDLE',
          feverRemainingMs: 0,
          feverFreeSpawnsLeft: 0,
          feverCharge: 100,
        });
        get().activateFever();
        set({ lastActionToast: 'Debug 跳轉：Fever 爆氣（8秒 / 8次免步保連）' });
        return true;
      }

      case 'gacha': {
        const s = get();
        const activeBand = s.season.band ?? 'normal';
        const nextSeason =
          s.season.band === null
            ? { ...s.season, band: activeBand, bandLockedAt: new Date().toISOString() }
            : s.season;
        const nextTokensForBand = Math.max(s.gacha.tokensByBand[activeBand] ?? 0, 12);
        const nextGacha = {
          ...s.gacha,
          tokensByBand: {
            ...s.gacha.tokensByBand,
            [activeBand]: nextTokensForBand,
          },
        };
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: s.phase === 'TITLE_LOCKED' ? 'IDLE' : s.phase,
          season: nextSeason,
          bandAtDayStart: nextSeason.band,
          gacha: nextGacha,
          gachaTickets: nextTokensForBand,
          unlockedUiFeatures: getUnlockedFeaturesForDay(Math.max(8, s.day)),
        });
        const updated = get();
        saveMetaRetention(buildMetaRetentionFromState(updated));
        get().setShowGachaDressing(true, 'gacha');
        set({ lastActionToast: 'Debug 跳轉：機緣販賣機（已補本檔 12 券）' });
        return true;
      }

      case 'wardrobe_debug': {
        const s = get();
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: s.phase === 'TITLE_LOCKED' ? 'IDLE' : s.phase,
          showWardrobeDebug: true,
          unlockedUiFeatures: getUnlockedFeaturesForDay(Math.max(8, s.day)),
          lastActionToast: 'Debug 跳轉：紙娃娃＆全衣櫃除錯台',
        });
        return true;
      }

      case 'recipe_book': {
        const s = get();
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: s.phase === 'TITLE_LOCKED' ? 'IDLE' : s.phase,
        });
        get().setShowRecipeBook(true);
        set({ lastActionToast: 'Debug 跳轉：食譜圖鑑' });
        return true;
      }

      case 'day_guide': {
        const s = ensureRunBoard();
        const guideDay = hasGuidesForDay(s.day) ? s.day : 2;
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'IDLE',
          activeDayGuideDay: guideDay,
          lastActionToast: `Debug 跳轉：Day ${guideDay} 新手引導`,
        });
        return true;
      }

      case 'weekend_market': {
        ensureRunBoard();
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'IDLE',
          showWeekendMarket: true,
          showEventCodex: false,
          lastActionToast: 'Debug 跳轉：週末巷口市集',
        });
        return true;
      }

      case 'event_codex': {
        ensureRunBoard();
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'IDLE',
          showWeekendMarket: false,
          showEventCodex: true,
          lastActionToast: 'Debug 跳轉：活動集章冊',
        });
        return true;
      }

      case 'art_sandbox': {
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          lastActionToast: 'Debug 跳轉：美術沙盒',
        });
        if (typeof window !== 'undefined') {
          window.history.pushState({}, '', '/art-sandbox');
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
        return true;
      }

      case 'diorama_3d': {
        const cur = get();
        const prevGold = cur.shopGold;
        const prevTickets = cur.gachaTickets;
        if (cur.board.length === 0 || cur.phase === 'TITLE_LOCKED' || cur.day !== 1) {
          cur.startNewRun(cur.starterId, 1);
        }
        const next = get();
        set({
          ...CLEAR_TRANSIENT_OVERLAYS,
          phase: 'IDLE',
          is3dMode: true,
          stepsLeft: Math.max(next.stepsLeft, 20),
          shopGold: Math.max(next.shopGold, prevGold),
          gachaTickets: Math.max(next.gachaTickets, prevTickets),
          unlockedUiFeatures: getUnlockedFeaturesForDay(Math.max(7, next.day)),
          lastActionToast: 'Debug 跳轉：3D 微縮紙雕模式',
        });
        writeAtomicSnapshot(get());
        return true;
      }

      default:
        return false;
    }
  },

  debugSpawnItem: (itemId) => {
    const state = get();
    const empty = getPlayableCells(state.board).find(
      (c) => c.itemId === null && c.obstacle === 'NONE'
    );
    if (!empty) return;
    const nextBoard = cloneBoard(state.board);
    nextBoard[empty.row][empty.col].itemId = itemId;
    set({ board: nextBoard, lastActionToast: `Debug 生成 ${itemId}` });
    writeAtomicSnapshot(get());
  },

  debugSetObstacle: (row, col, obstacle, iceCountdown) => {
    const state = get();
    const cell = state.board[row]?.[col];
    if (!cell || cell.terrain === 'VOID') return;
    const nextBoard = cloneBoard(state.board);
    nextBoard[row][col].obstacle = obstacle;
    nextBoard[row][col].isLocked = obstacle !== 'NONE';
    if (obstacle === 'ICE') {
      const cd =
        typeof iceCountdown === 'number' && Number.isFinite(iceCountdown) && iceCountdown > 0
          ? Math.floor(iceCountdown)
          : ICE_TUNING.iceSpreadSteps;
      nextBoard[row][col].iceCountdown = cd;
      nextBoard[row][col].iceMaxCountdown = cd;
    } else {
      nextBoard[row][col].iceCountdown = undefined;
      nextBoard[row][col].iceMaxCountdown = undefined;
    }
    set({ board: nextBoard });
    writeAtomicSnapshot(get());
  },

  debugAddJoker: (jokerId) => {
    const state = get();
    if (state.jokers.length >= 5) return;
    const nextJokers = [...state.jokers, jokerId];
    set({
      jokers: nextJokers,
      maxJokerSlots: Math.max(state.maxJokerSlots, nextJokers.length),
    });
    writeAtomicSnapshot(get());
  },

  debugAddResources: (stepsDelta, goldDelta, feverDelta) => {
    const state = get();
    set({
      stepsLeft: Math.max(0, state.stepsLeft + stepsDelta),
      shopGold: Math.max(0, state.shopGold + goldDelta),
      feverCharge: Math.min(100, Math.max(0, state.feverCharge + feverDelta)),
    });
    writeAtomicSnapshot(get());
  },

  debugTriggerDialogue: (episodeId) => {
    const ep = EPISODES_BY_ID[episodeId];
    if (!ep) return;
    set({ phase: 'DIALOGUE_LOCK', activeEpisode: ep, dialogueLineIndex: 0 });
  },

  debugTriggerSoftlock: () => {
    const state = get();
    const nextBoard = state.board.map((r) =>
      r.map((c) =>
        c.terrain === 'VOID' || c.itemId
          ? { ...c }
          : { ...c, itemId: 'tea_1' }
      )
    );
    set({ board: nextBoard, softlockWarning: true, lastActionToast: 'Debug 模擬滿格死局' });
    writeAtomicSnapshot(get());
  },

  debugClearSave: () => {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(META_UNLOCKED_KEY);
      window.localStorage.removeItem(META_RETENTION_KEY);
    }
    const freshSeason = createInitialSeasonState();
    set({
      phase: 'TITLE_LOCKED',
      licenseId: null,
      offeredLicenseIds: [...FIRST_RUN_TUTORIAL_LICENSE_IDS],
      licenseRerollUsed: false,
      lastSelectedLicenseId: null,
      hasCompletedFirstLicensePick: false,
      highestClearDay: 0,
      season: freshSeason,
      selectedDifficultyTier: freshSeason.selectedTier,
      tierAtDayStart: freshSeason.selectedTier,
      bandAtDayStart: null,
      seasonIdAtDayStart: freshSeason.seasonId,
      showSeasonSelect: false,
      showSeasonSummary: false,
      showStarterSelect: false,
      leaderboard: createDefaultLeaderboardSaveState(),
      showLeaderboardModal: false,
      showLeaderboardSettleModal: false,
      pendingLeaderboardClaimSeasonId: null,
    });
  },

  setIs3dMode: (enabled) => {
    set({
      is3dMode: enabled,
      lastActionToast: enabled ? '已切換至 3D 微縮紙雕模式' : '已切回 2D 經典模式',
    });
  },
});
