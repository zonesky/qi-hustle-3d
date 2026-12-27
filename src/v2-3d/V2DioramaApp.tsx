import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ASSISTANT_SKILLS,
  CAPTAIN_IDS,
  CAPTAIN_PROFILES,
  CUP_KIND_META,
  DRAFT_OPTION_BY_ID,
  JOKER_SPECS,
  STAGE_CONFIGS,
  STAGE_IDS,
  V2_SHARDS_PER_TICKET,
  createStageRun,
  debugForceLv1SoftlockBoard,
  dispatchV2Action,
  hasAnyBombCup,
  resolveValidAssistantId,
  type AssistantId,
  type BoardCell,
  type CaptainId,
  type Coord,
  type CupEntity,
  type CupKind,
  type CupTier,
  type DraftOptionId,
  type LoadoutSelection,
  type StageId,
  type StageRunState,
} from '../engine-v2';
import { getAssetEntry } from '../data';
import { COSMETIC_SLOT_ORDER } from '../data/gacha';
import type { CosmeticSlot } from '../types/cosmetics';
import { audioManager } from '../audio';
import { PaperDollPreview } from '../ui/cosmetics/PaperDollPreview';
import { PaperButton, StampBadge } from '../ui/kit/CraftPrimitives';
import { V2DioramaController, type V2SceneLayoutInfo } from './V2DioramaController';
import { V2GachaTheaterOverlay } from './V2GachaTheaterOverlay';
import { V2LoadoutDrawer } from './V2LoadoutDrawer';
import { V2MidStageDraftBar } from './V2MidStageDraftBar';
import { V2WardrobeModal } from './V2WardrobeModal';
import type { V2PlaybackProgress } from './v2PlaybackRunner';
import {
  commitV2GachaPull,
  grantDevTestTickets,
  loadV2Progress,
  recordStageDefeatReward,
  recordStageVictory,
  saveV2Progress,
  updateCharacterCosmeticEquip,
  type CommittedGachaPullResult,
  type StageDefeatRewardResult,
  type StageVictoryUnlockResult,
  type V2ProgressState,
} from './v2ProgressStore';
import './v2Hud.css';

interface V2DebugBridge {
  getSnapshot: () => {
    state: StageRunState;
    layoutInfo: V2SceneLayoutInfo | null;
    isAnimating: boolean;
    lastPlaybackMs: number | null;
    activeCupCount: number;
    rendererStats: ReturnType<V2DioramaController['getRendererStats']> | null;
    progress: V2ProgressState;
    gachaTheaterOpen: boolean;
    appliedCaptainCosmeticSig: string;
  };
  getCellScreenCenter: (row: number, col: number) => { x: number; y: number } | null;
  getGachaMachineScreenRect: () => ReturnType<V2DioramaController['getGachaMachineScreenRect']>;
  restart: (seed?: string) => void;
  switchCaptain: (captainId: CaptainId) => void;
  switchStage: (stageId: StageId, seed?: string) => void;
  configureLoadout: (loadout: LoadoutSelection, seed?: string) => void;
  useAssistant: () => void;
  pickDraft: (optionId: DraftOptionId) => void;
  openLoadoutDrawer: (open: boolean) => void;
  openGachaOverlay: (open: boolean) => void;
  openWardrobeModal: (open: boolean) => void;
  forceSoftlock: () => void;
  loadChainStressScenario: () => void;
}

declare global {
  interface Window {
    __V2_3D_DEBUG__?: V2DebugBridge;
  }
}

function readInitialBootOptions(progress: V2ProgressState): {
  stageId: StageId;
  captainId: CaptainId;
  assistantId: AssistantId;
  equippedJokers: LoadoutSelection['equippedJokers'];
  seed: string;
} {
  const params =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const stageParam = params.get('stage');
  const captainParam = params.get('captain');
  const assistantParam = params.get('assistant');
  const seedParam = params.get('seed');

  const stageId: StageId =
    stageParam && (STAGE_IDS as readonly string[]).includes(stageParam)
      ? (stageParam as StageId)
      : progress.lastLoadout.stageId;
  const captainId: CaptainId =
    captainParam && (CAPTAIN_IDS as readonly string[]).includes(captainParam)
      ? (captainParam as CaptainId)
      : progress.lastLoadout.captainId;
  const assistantCandidate: AssistantId | undefined =
    assistantParam && (CAPTAIN_IDS as readonly string[]).includes(assistantParam)
      ? (assistantParam as AssistantId)
      : progress.lastLoadout.assistantId;
  const assistantId = resolveValidAssistantId(captainId, assistantCandidate);
  const seed =
    seedParam && seedParam.trim().length > 0 ? seedParam.trim() : `v2-3d-${stageId}-r1`;

  return {
    stageId,
    captainId,
    assistantId,
    equippedJokers: progress.lastLoadout.equippedJokers,
    seed,
  };
}

/**
 * 確定性 6×6 多核連環＋3 法寶並行快閃＋高機率多波天降＋第 5 關臨界汙 1 破盾壓測盤面（驗證 <= 3.5s）。
 */
function buildDeterministicChainStressState(): StageRunState {
  const base = createStageRun({
    stageId: 'stage_5_boss_landlady',
    captainId: 'danny',
    assistantId: 'dandan',
    equippedJokers: ['joker_bobo_smile', 'joker_shaker_soul', 'joker_dandan_blackcard'],
    seed: 'v2-stress-chain-6x6',
  });
  let seq = base.nextCupSeq + 100;
  const makeCup = (
    kind: CupKind,
    tier: CupTier,
    corruptionCountdown: number | null = null,
  ): CupEntity => {
    seq += 1;
    return { id: `stress_${seq}`, kind, tier, corruptionCountdown, iceLayers: 0 };
  };

  const patternKinds: CupKind[] = ['qingcha', 'boba', 'mint', 'oolong'];
  const grid: BoardCell[][] = Array.from({ length: 6 }, (_, r) =>
    Array.from({ length: 6 }, (_, c) => {
      const kind = patternKinds[(r < 2 ? 0 : (r + c) % 4) as 0 | 1 | 2 | 3];
      return makeCup(kind, 1, null);
    }),
  );

  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 6; c++) {
      grid[r][c] = makeCup(c % 2 === 0 ? 'qingcha' : 'oolong', 1, null);
    }
  }
  grid[2][2] = makeCup('boba', 4, null);
  grid[2][4] = makeCup('oolong', 3, null);
  grid[4][4] = makeCup('mint', 3, null);
  grid[4][2] = makeCup('qingcha', 3, null);
  grid[2][3] = makeCup('oolong', 1, 1); // 臨界汙1 -> 3x 反殺
  grid[3][2] = makeCup('mint', 1, 2); // 汙2

  const next: StageRunState = {
    ...base,
    board: { rows: 6, cols: 6, grid },
    nextCupSeq: seq,
    selectedCoord: null,
    preview: null,
    isSoftlockFallbackActive: false,
    lastError: null,
  };
  return dispatchV2Action(next, { type: 'SELECT_TARGET', target: { row: 2, col: 2 } });
}

export function V2DioramaApp() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<V2DioramaController | null>(null);
  const seedCounterRef = useRef(1);
  const runIdRef = useRef(1);
  const settledRunIdRef = useRef(0);
  const pullSeedCounterRef = useRef(1);

  const [progress, setProgress] = useState<V2ProgressState>(() => loadV2Progress());
  const progressRef = useRef(progress);
  progressRef.current = progress;

  const [state, setState] = useState<StageRunState>(() =>
    createStageRun(readInitialBootOptions(progress)),
  );
  const stateRef = useRef(state);
  stateRef.current = state;

  const [loadoutDrawerOpen, setLoadoutDrawerOpen] = useState(false);
  const [gachaOverlayOpen, setGachaOverlayOpen] = useState(false);
  const [wardrobeModalOpen, setWardrobeModalOpen] = useState(false);
  const [wardrobeFocusItemId, setWardrobeFocusItemId] = useState<string | null>(null);
  const [victoryUnlockInfo, setVictoryUnlockInfo] = useState<StageVictoryUnlockResult | null>(
    null,
  );
  const [defeatRewardInfo, setDefeatRewardInfo] = useState<StageDefeatRewardResult | null>(null);

  const [layoutInfo, setLayoutInfo] = useState<V2SceneLayoutInfo | null>(null);
  const layoutInfoRef = useRef<V2SceneLayoutInfo | null>(null);
  layoutInfoRef.current = layoutInfo;

  const [webglFailed, setWebglFailed] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const isAnimatingRef = useRef(false);
  isAnimatingRef.current = isAnimating;

  const [displayedScore, setDisplayedScore] = useState<number>(state.stats.totalScore);
  const [waveBanner, setWaveBanner] = useState<string | null>(null);
  const [hintText, setHintText] = useState<string | null>(null);
  const [lastPlaybackMs, setLastPlaybackMs] = useState<number | null>(null);
  const lastPlaybackMsRef = useRef<number | null>(null);
  lastPlaybackMsRef.current = lastPlaybackMs;

  const nextFreshSeed = useCallback((stageId: StageId): string => {
    seedCounterRef.current += 1;
    return `v2-3d-${stageId}-r${seedCounterRef.current}`;
  }, []);

  const showTransientHint = useCallback((msg: string) => {
    setHintText(msg);
  }, []);

  const persistLastLoadout = useCallback((nextLoadout: LoadoutSelection) => {
    setProgress((prev) => {
      const updated: V2ProgressState = { ...prev, lastLoadout: nextLoadout };
      saveV2Progress(updated);
      progressRef.current = updated;
      return updated;
    });
  }, []);

  useEffect(() => {
    if (!isAnimating) {
      setDisplayedScore(state.stats.totalScore);
      if (state.lastError) {
        setHintText(state.lastError);
      }
    }
  }, [state, isAnimating]);

  useEffect(() => {
    if (!hintText) return;
    const id = window.setTimeout(() => setHintText(null), 2800);
    return () => window.clearTimeout(id);
  }, [hintText]);

  const applyImmediateStateChange = useCallback((nextState: StageRunState) => {
    runIdRef.current += 1;
    setIsAnimating(false);
    isAnimatingRef.current = false;
    setWaveBanner(null);
    setHintText(null);
    setVictoryUnlockInfo(null);
    setDefeatRewardInfo(null);
    setState(nextState);
    stateRef.current = nextState;
    setDisplayedScore(nextState.stats.totalScore);
    controllerRef.current?.cancelPlaybackAndSync(nextState);
  }, []);

  const handleRestart = useCallback(
    (customSeed?: string) => {
      const cur = stateRef.current;
      const seed = customSeed ?? nextFreshSeed(cur.stageId);
      const next = dispatchV2Action(cur, { type: 'RESTART_STAGE', seed });
      applyImmediateStateChange(next);
    },
    [applyImmediateStateChange, nextFreshSeed],
  );

  const handleSwitchCaptain = useCallback(
    (captainId: CaptainId) => {
      const cur = stateRef.current;
      if (cur.captainId === captainId && !isAnimatingRef.current) return;
      const next = dispatchV2Action(cur, { type: 'SWITCH_CAPTAIN', captainId });
      applyImmediateStateChange(next);
      persistLastLoadout({
        stageId: next.stageId,
        captainId: next.captainId,
        assistantId: next.assistantId,
        equippedJokers: next.equippedJokers,
      });
    },
    [applyImmediateStateChange, persistLastLoadout],
  );

  const handleSwitchStage = useCallback(
    (stageId: StageId, customSeed?: string) => {
      const cur = stateRef.current;
      const seed = customSeed ?? nextFreshSeed(stageId);
      const next = dispatchV2Action(cur, { type: 'SWITCH_STAGE', stageId, seed });
      applyImmediateStateChange(next);
      persistLastLoadout({
        stageId: next.stageId,
        captainId: next.captainId,
        assistantId: next.assistantId,
        equippedJokers: next.equippedJokers,
      });
    },
    [applyImmediateStateChange, nextFreshSeed, persistLastLoadout],
  );

  const handleConfigureLoadout = useCallback(
    (loadout: LoadoutSelection, customSeed?: string) => {
      const cur = stateRef.current;
      const seed = customSeed ?? nextFreshSeed(loadout.stageId);
      const next = dispatchV2Action(cur, {
        type: 'CONFIGURE_LOADOUT',
        loadout,
        seed,
      });
      setLoadoutDrawerOpen(false);
      applyImmediateStateChange(next);
      persistLastLoadout({
        stageId: next.stageId,
        captainId: next.captainId,
        assistantId: next.assistantId,
        equippedJokers: next.equippedJokers,
      });
    },
    [applyImmediateStateChange, nextFreshSeed, persistLastLoadout],
  );

  const handleToggleDevUnlockAll = useCallback((enabled: boolean) => {
    setProgress((prev) => {
      const updated: V2ProgressState = { ...prev, devUnlockAll: enabled };
      saveV2Progress(updated);
      progressRef.current = updated;
      return updated;
    });
  }, []);

  const handleCommitGachaPull = useCallback((count: 1 | 10): CommittedGachaPullResult => {
    pullSeedCounterRef.current += 1;
    const seed = `v2-gacha-${progressRef.current.gacha.pullCounter}-${pullSeedCounterRef.current}-${Date.now()}`;
    const committed = commitV2GachaPull(
      progressRef.current,
      count,
      seed,
      undefined,
      new Date().toISOString(),
    );
    if (committed.pullResult.ok) {
      progressRef.current = committed.progress;
      setProgress(committed.progress);
    }
    return committed;
  }, []);

  const handleGrantDevTickets = useCallback(() => {
    const next = grantDevTestTickets(progressRef.current, 10);
    if (next !== progressRef.current) {
      progressRef.current = next;
      setProgress(next);
      showTransientHint('測評模式：已補發 +10 張機緣券');
    }
  }, [showTransientHint]);

  const handleOpenGachaFromAnywhere = useCallback(() => {
    setLoadoutDrawerOpen(false);
    setWardrobeModalOpen(false);
    setGachaOverlayOpen(true);
  }, []);

  const handleOpenWardrobeFromAnywhere = useCallback((focusItemId?: string) => {
    setLoadoutDrawerOpen(false);
    setGachaOverlayOpen(false);
    setWardrobeFocusItemId(focusItemId ?? null);
    setWardrobeModalOpen(true);
  }, []);

  const handleConfirmWardrobeEquip = useCallback(
    (characterId: CaptainId, nextEquipped: Partial<Record<CosmeticSlot, string>>) => {
      let updated = progressRef.current;
      for (const slot of COSMETIC_SLOT_ORDER) {
        const targetItemId = nextEquipped[slot] ?? null;
        const currentItemId = updated.wardrobe.loadouts[characterId]?.equipped[slot] ?? null;
        if (targetItemId !== currentItemId) {
          updated = updateCharacterCosmeticEquip(updated, characterId, slot, targetItemId);
        }
      }
      if (updated !== progressRef.current) {
        progressRef.current = updated;
        setProgress(updated);
        controllerRef.current?.syncCosmeticLoadouts(
          updated.wardrobe.loadouts,
          stateRef.current.captainId,
        );
        showTransientHint(`已同步 ${CAPTAIN_PROFILES[characterId].shortName} 的最新時裝穿搭！`);
      }
    },
    [showTransientHint],
  );

  const handleUseAssistant = useCallback(() => {
    if (isAnimatingRef.current) return;
    const cur = stateRef.current;
    const next = dispatchV2Action(cur, { type: 'USE_ASSISTANT_SKILL' });
    if (next.lastError) {
      setHintText(next.lastError);
      return;
    }
    audioManager.playSfx('sfx_merge_pop', { comboStep: 3 });
    setState(next);
    stateRef.current = next;
    if (next.lastAssistantEvent) {
      setHintText(`【${next.lastAssistantEvent.skillName}】${next.lastAssistantEvent.summary}`);
    }
  }, []);

  const handlePickDraft = useCallback((optionId: DraftOptionId) => {
    if (isAnimatingRef.current) return;
    const cur = stateRef.current;
    const next = dispatchV2Action(cur, { type: 'PICK_DRAFT_OPTION', optionId });
    if (next.lastError) {
      setHintText(next.lastError);
      return;
    }
    audioManager.playSfx('sfx_merge_pop', { comboStep: 2 });
    setState(next);
    stateRef.current = next;
    const chosen = DRAFT_OPTION_BY_ID[optionId];
    if (chosen) {
      setHintText(`已選中段增益：${chosen.name}`);
    }
  }, []);

  const handleDetonate = useCallback(() => {
    if (isAnimatingRef.current) return;
    const cur = stateRef.current;
    if (
      cur.outcome !== 'PLAYING' ||
      cur.pendingDraftChoices !== null ||
      !cur.selectedCoord ||
      !cur.preview
    ) {
      return;
    }

    const prevScore = cur.stats.totalScore;
    const next = dispatchV2Action(cur, { type: 'DETONATE_SELECTED' });
    const resolution = next.lastResolution;

    if (!resolution) {
      setState(next);
      return;
    }

    setHintText(null);
    setIsAnimating(true);
    isAnimatingRef.current = true;
    setWaveBanner('出餐引爆！');

    controllerRef.current?.playTurnResolution({
      prevScore,
      finalState: next,
      resolution,
    });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const ctrl = new V2DioramaController(el, {
      onMerge: (from: Coord, to: Coord) => {
        if (isAnimatingRef.current) return;
        setHintText(null);
        setState((prev) => dispatchV2Action(prev, { type: 'MERGE', from, to }));
      },
      onSelectTarget: (target: Coord) => {
        if (isAnimatingRef.current) return;
        setHintText(null);
        setState((prev) => dispatchV2Action(prev, { type: 'SELECT_TARGET', target }));
      },
      onClearSelection: () => {
        if (isAnimatingRef.current) return;
        setState((prev) =>
          prev.selectedCoord ? dispatchV2Action(prev, { type: 'CLEAR_SELECTION' }) : prev,
        );
      },
      onFeedbackHint: showTransientHint,
      onPlaybackProgress: (progressEvt: V2PlaybackProgress) => {
        setDisplayedScore(progressEvt.displayedScore);
        setWaveBanner(progressEvt.label);
      },
      onPlaybackComplete: (finalState: StageRunState, actualMs: number) => {
        setLastPlaybackMs(actualMs);
        lastPlaybackMsRef.current = actualMs;
        setWaveBanner(null);
        setIsAnimating(false);
        isAnimatingRef.current = false;
        setState(finalState);
        stateRef.current = finalState;
        setDisplayedScore(finalState.stats.totalScore);
        // 工程防呆 #1：單局發碎冪等鎖，防止 React StrictMode 或重覆事件導致重複發碎
        if (
          finalState.outcome !== 'PLAYING' &&
          settledRunIdRef.current !== runIdRef.current
        ) {
          settledRunIdRef.current = runIdRef.current;
          if (finalState.outcome === 'VICTORY') {
            audioManager.playSfx('sfx_coin_cascade');
            const unlockRes = recordStageVictory(
              progressRef.current,
              finalState.stageId,
              finalState.stats.totalScore,
              finalState.turnsLeft,
            );
            progressRef.current = unlockRes.progress;
            setProgress(unlockRes.progress);
            setVictoryUnlockInfo(unlockRes);
            setDefeatRewardInfo(null);
          } else if (finalState.outcome === 'DEFEAT') {
            const turnsSpent = Math.max(0, finalState.maxTurns - finalState.turnsLeft);
            const defeatRes = recordStageDefeatReward(
              progressRef.current,
              finalState.stageId,
              finalState.stats.totalScore,
              turnsSpent,
            );
            progressRef.current = defeatRes.progress;
            setProgress(defeatRes.progress);
            setDefeatRewardInfo(defeatRes);
            setVictoryUnlockInfo(null);
          }
        }
      },
      onLayoutChange: (info) => {
        setLayoutInfo(info);
      },
      onGachaMachineClick: () => {
        setLoadoutDrawerOpen(false);
        setWardrobeModalOpen(false);
        setGachaOverlayOpen(true);
      },
      onWebGLFailed: () => setWebglFailed(true),
    });

    controllerRef.current = ctrl;
    ctrl.syncCosmeticLoadouts(progressRef.current.wardrobe.loadouts, stateRef.current.captainId);
    ctrl.syncState(stateRef.current);

    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
  }, [showTransientHint]);

  useEffect(() => {
    if (!isAnimating) {
      controllerRef.current?.syncState(state);
    }
  }, [state, isAnimating]);

  // 工程防呆 #2：動畫中、中段 3 選 1 待選中、結算中或任意彈窗開啟時，停用 3D 扭蛋機懸停與點擊
  useEffect(() => {
    controllerRef.current?.setGachaInteractionLocked(
      isAnimating ||
        loadoutDrawerOpen ||
        gachaOverlayOpen ||
        wardrobeModalOpen ||
        state.outcome !== 'PLAYING' ||
        state.pendingDraftChoices !== null,
    );
  }, [
    isAnimating,
    loadoutDrawerOpen,
    gachaOverlayOpen,
    wardrobeModalOpen,
    state.outcome,
    state.pendingDraftChoices,
  ]);

  useEffect(() => {
    controllerRef.current?.syncCosmeticLoadouts(progress.wardrobe.loadouts, state.captainId);
  }, [progress.wardrobe.loadouts, state.captainId]);

  useEffect(() => {
    window.__V2_3D_DEBUG__ = {
      getSnapshot: () => ({
        state: stateRef.current,
        layoutInfo: layoutInfoRef.current,
        isAnimating: isAnimatingRef.current,
        lastPlaybackMs: lastPlaybackMsRef.current,
        activeCupCount: controllerRef.current?.getActiveCupVisualCount() ?? 0,
        rendererStats: controllerRef.current?.getRendererStats() ?? null,
        progress: progressRef.current,
        gachaTheaterOpen: controllerRef.current?.isGachaTheaterOpen() ?? false,
        appliedCaptainCosmeticSig:
          controllerRef.current?.getAppliedCaptainCosmeticSignature() ?? '',
      }),
      getCellScreenCenter: (row: number, col: number) =>
        controllerRef.current?.getCellScreenCenter(row, col) ?? null,
      getGachaMachineScreenRect: () =>
        controllerRef.current?.getGachaMachineScreenRect() ?? null,
      restart: (seed?: string) => handleRestart(seed),
      switchCaptain: (captainId: CaptainId) => handleSwitchCaptain(captainId),
      switchStage: (stageId: StageId, seed?: string) => handleSwitchStage(stageId, seed),
      configureLoadout: (loadout: LoadoutSelection, seed?: string) =>
        handleConfigureLoadout(loadout, seed),
      useAssistant: () => handleUseAssistant(),
      pickDraft: (optionId: DraftOptionId) => handlePickDraft(optionId),
      openLoadoutDrawer: (open: boolean) => setLoadoutDrawerOpen(open),
      openGachaOverlay: (open: boolean) => setGachaOverlayOpen(open),
      openWardrobeModal: (open: boolean) => setWardrobeModalOpen(open),
      forceSoftlock: () => {
        const forced = debugForceLv1SoftlockBoard(stateRef.current);
        applyImmediateStateChange(forced);
      },
      loadChainStressScenario: () => {
        const stressState = buildDeterministicChainStressState();
        applyImmediateStateChange(stressState);
      },
    };
    return () => {
      delete window.__V2_3D_DEBUG__;
    };
  }, [
    applyImmediateStateChange,
    handleConfigureLoadout,
    handlePickDraft,
    handleRestart,
    handleSwitchCaptain,
    handleSwitchStage,
    handleUseAssistant,
  ]);

  const layoutMode = layoutInfo?.layoutMode ?? 'desktop';
  const stageCfg = STAGE_CONFIGS[state.stageId];
  const captainCfg = CAPTAIN_PROFILES[state.captainId];
  const assistantCfg = ASSISTANT_SKILLS[state.assistantId];
  const scorePct = Math.min(
    100,
    Math.round((displayedScore / Math.max(1, state.targetScore)) * 100),
  );
  const preview = state.preview;
  const draftPending = state.pendingDraftChoices !== null;
  const canDetonate =
    !isAnimating &&
    !draftPending &&
    state.outcome === 'PLAYING' &&
    Boolean(state.selectedCoord && preview);
  const canUseAssistant =
    !isAnimating &&
    !draftPending &&
    state.outcome === 'PLAYING' &&
    state.assistantChargesLeft > 0;

  const previewSummary = useMemo(() => {
    if (!preview) return null;
    const bd = preview.breakdown;
    const totalCells = bd.solidCount + bd.emptyCount;
    return {
      score: bd.totalBlastScore,
      baseAdd: bd.baseAddScore,
      effectiveBuildMult: bd.effectiveBuildMult,
      softCapApplied: bd.softCapApplied,
      solidText: `實心 ${bd.solidCount}/${totalCells}`,
      emptyCount: bd.emptyCount,
      fullSolid: bd.fullSolidBonusApplied,
      chainCount: bd.chainCount,
      corruptionHits: bd.corruptionCounterCells,
      iceCracked: bd.iceCrackedCells,
      iceBroken: bd.iceBrokenCells,
      bossShieldDamage: bd.bossShieldDamage,
      triggeredJokersCount: bd.jokerTriggers.filter((j) => j.triggered).length,
      isFallback: preview.isFallbackSingleClear,
    };
  }, [preview]);

  const msWithinBudget = lastPlaybackMs === null || lastPlaybackMs <= 3500;
  const msText = lastPlaybackMs === null ? '-- ms' : `${lastPlaybackMs}ms`;
  const hasBombOnBoard = useMemo(() => hasAnyBombCup(state.board), [state.board]);

  const nextStageId = useMemo<StageId | null>(() => {
    const idx = STAGE_IDS.indexOf(state.stageId);
    if (idx >= 0 && idx + 1 < STAGE_IDS.length) {
      return STAGE_IDS[idx + 1];
    }
    return null;
  }, [state.stageId]);

  const currentLoadout = useMemo<LoadoutSelection>(
    () => ({
      stageId: state.stageId,
      captainId: state.captainId,
      assistantId: state.assistantId,
      equippedJokers: state.equippedJokers,
    }),
    [state.stageId, state.captainId, state.assistantId, state.equippedJokers],
  );

  const renderAssistantButton = (compact = false) => {
    const portrait = getAssetEntry(assistantCfg.portraitAssetKey);
    return (
      <PaperButton
        variant="gold"
        size={compact ? 'sm' : 'md'}
        disabled={!canUseAssistant}
        onClick={handleUseAssistant}
        data-v2-action="use-assistant"
        className={`${compact ? 'min-h-[44px] px-2 text-[12px]' : 'w-full min-h-[44px] text-[13px]'} !font-black ${
          !canUseAssistant ? 'opacity-55' : ''
        }`}
      >
        <span className="flex items-center justify-center gap-1.5 truncate">
          <img
            src={portrait.path}
            alt={assistantCfg.name}
            className="h-5 w-5 shrink-0 rounded object-contain"
          />
          <span className="truncate">{assistantCfg.skillName}</span>
          <span className="v2-num shrink-0 rounded bg-[#fff7e2] px-1 text-[12px] text-[#4A3525]">
            {state.assistantChargesLeft}
          </span>
        </span>
      </PaperButton>
    );
  };

  const renderDetonateButton = (fullWidth: boolean, compact = false) => (
    <PaperButton
      variant="vermilion"
      size={compact ? 'md' : 'lg'}
      disabled={!canDetonate}
      onClick={handleDetonate}
      data-v2-action="detonate"
      className={`${fullWidth ? 'w-full' : 'flex-1'} ${
        canDetonate ? 'v2-detonate-ready' : 'opacity-65'
      } !min-h-[48px] !text-[14px] !font-black tracking-wide`}
    >
      {isAnimating
        ? waveBanner ?? '出餐結算中...'
        : draftPending
        ? '請先完成 3 選 1'
        : previewSummary
        ? `出餐引爆 ＋${previewSummary.score}`
        : state.isSoftlockFallbackActive
        ? '點選 Lv.1 保底'
        : hasBombOnBoard
        ? '點選 Lv.2+ 預覽'
        : '合併造 Lv.2+ 炸彈'}
    </PaperButton>
  );

  const renderOrderOrBossLines = (compact = false) => {
    const landladyIcon = getAssetEntry('standee_landlady');
    return (
      <div className={`flex ${compact ? 'flex-wrap items-center gap-1.5' : 'flex-col gap-1'}`}>
        {stageCfg.modifiers.modifierBadge && (
          <div className="flex items-center justify-between gap-1 rounded-md border border-[#4A3525]/35 bg-[#fff3dc] px-1.5 py-0.5 text-[12px] font-black text-[#8f2e1f]">
            <span className="truncate">{stageCfg.modifiers.modifierBadge}</span>
          </div>
        )}
        {state.bossShield && (
          <div
            data-v2-metric="boss-shield"
            className="flex items-center justify-between gap-1.5 rounded-lg border border-[#4A3525]/45 bg-[#f4e4fa] px-2 py-0.5 text-[12px] font-black text-[#4d2268]"
          >
            <span className="flex items-center gap-1 truncate">
              <img
                src={landladyIcon.path}
                alt="包租婆靈龜"
                className="h-4 w-4 shrink-0 rounded object-contain"
              />
              <span className="truncate">催租護盾</span>
            </span>
            <span className="v2-num shrink-0">
              {state.bossShield.remainingShield}/{state.bossShield.maxShield}
              {(previewSummary?.bossShieldDamage ?? 0) > 0 && (
                <span className="ml-1 text-[#b83a2a]">-{previewSummary!.bossShieldDamage}</span>
              )}
            </span>
          </div>
        )}
        {state.orders.map((ord) => {
          const done = ord.completedCount >= ord.requiredCount;
          const estAdd = preview?.estimatedOrderDeltas[ord.id] ?? 0;
          const kindMeta = CUP_KIND_META[ord.kind];
          return (
            <div
              key={ord.id}
              className={`flex items-center justify-between gap-1.5 rounded-lg border border-[#4A3525]/40 px-2 py-0.5 text-[12px] font-bold ${
                done ? 'bg-[#dff3e3] text-[#1f6b3d]' : 'bg-[#fff9ef]'
              }`}
            >
              <span className="flex items-center gap-1 truncate">
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-[#4A3525]"
                  style={{ backgroundColor: kindMeta.bgHex }}
                />
                <span className="truncate">
                  Lv.{ord.exactTier} {kindMeta.shortLabel}
                </span>
              </span>
              <span className="v2-num shrink-0">
                {ord.completedCount}/{ord.requiredCount}
                {estAdd > 0 && !done && (
                  <span className="ml-0.5 text-[#1f8a4c]">+{estAdd}</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    );
  };

  const renderPreviewDetails = (compact = false) => {
    if (isAnimating && waveBanner) {
      return (
        <div className="flex items-center justify-between gap-2 text-[12px] font-extrabold text-[#b83a2a]">
          <span className="truncate">{waveBanner}</span>
          <span className="v2-num shrink-0">總分 {displayedScore}</span>
        </div>
      );
    }

    if (previewSummary) {
      return (
        <div
          className={`flex ${
            compact ? 'flex-wrap items-center gap-1.5' : 'flex-col gap-1'
          } text-[12px] font-bold`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-black text-[#b83a2a]">
              {previewSummary.isFallback ? 'Lv.1 保底單格' : '鎖定預覽'}
            </span>
            <span className="v2-num text-[14px] font-black text-[#b83a2a]">
              ＋{previewSummary.score} 分
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="v2-num rounded bg-[#f0dec2] px-1.5 py-0.5 text-[12px]">
              {previewSummary.solidText}
            </span>
            {previewSummary.baseAdd > 0 && (
              <StampBadge tone="jade" className="!px-1.5 !py-0 !text-[12px]">
                +{previewSummary.baseAdd}基
              </StampBadge>
            )}
            {previewSummary.effectiveBuildMult !== 1 && (
              <StampBadge
                tone={previewSummary.softCapApplied ? 'vermilion' : 'gold'}
                className="!px-1.5 !py-0 !text-[12px]"
              >
                構築×{previewSummary.effectiveBuildMult.toFixed(2)}
              </StampBadge>
            )}
            {previewSummary.fullSolid && (
              <StampBadge tone="jade" className="!px-1.5 !py-0 !text-[12px]">
                滿格+{state.captainId === 'ahong' ? '35' : '25'}%
              </StampBadge>
            )}
            {previewSummary.chainCount > 0 && (
              <StampBadge tone="gold" className="!px-1.5 !py-0 !text-[12px]">
                ⚡連×{previewSummary.chainCount}
              </StampBadge>
            )}
            {previewSummary.bossShieldDamage > 0 && (
              <StampBadge tone="vermilion" className="!px-1.5 !py-0 !text-[12px]">
                破盾-{previewSummary.bossShieldDamage}
              </StampBadge>
            )}
            {previewSummary.iceBroken > 0 && (
              <StampBadge tone="jade" className="!px-1.5 !py-0 !text-[12px]">
                破冰×{previewSummary.iceBroken}
              </StampBadge>
            )}
            {previewSummary.iceCracked > 0 && (
              <StampBadge tone="wood" className="!px-1.5 !py-0 !text-[12px]">
                裂冰×{previewSummary.iceCracked}
              </StampBadge>
            )}
            {previewSummary.corruptionHits > 0 && (
              <StampBadge tone="wood" className="!px-1.5 !py-0 !text-[12px]">
                汙3×({previewSummary.corruptionHits})
              </StampBadge>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="text-[12px] font-bold leading-snug text-[#5c422f]">
        {hintText ? (
          <span className="text-[#b83a2a]">{hintText}</span>
        ) : state.armedAssistantBuff ? (
          <span className="text-[#1f6b3d]">副手增益已就緒！點擊炸彈杯預覽本次加成</span>
        ) : state.isSoftlockFallbackActive ? (
          <span className="text-[#b83a2a]">軟鎖保底開啟：點擊任一 Lv.1 杯再按「出餐引爆」</span>
        ) : !hasBombOnBoard ? (
          <span>拖曳同口味同階杯合併，造出 Lv.2+ 炸彈杯後點擊鎖定預覽</span>
        ) : (
          <span>拖曳同類同階合併・點擊 Lv.2+ 杯鎖定預覽</span>
        )}
      </div>
    );
  };

  return (
    <div className="v2-root" data-v2-layout={layoutMode}>
      <div ref={containerRef} className="v2-canvas-host" />

      {/* ================================================================
          HUD 疊層（依直屏 / 短高橫屏 / 桌機精準避開 3D 棋盤＋法寶木架安全盒）
          進入扭蛋大廳／3D 劇場演出與結算期間完整隱藏，關閉後無縫恢復
         ================================================================ */}
      {!gachaOverlayOpen && (
      <div className="v2-hud-layer">
        {layoutMode === 'portrait' && (
          <>
            <header className="v2-portrait-top v2-hud-panel" data-v2-hud-region="top">
              {/* Row 1：分數 / 回合 / 演出毫秒 / 備戰 / 重開 */}
              <div className="v2-wood-box flex items-center justify-between gap-1.5 px-2 py-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="v2-num text-[14px] font-black text-[#3b2314]">
                    {displayedScore}/{state.targetScore}
                  </span>
                  <span className="v2-num rounded-md bg-[#fff6e6] px-1.5 py-0.5 text-[12px] font-black">
                    剩{state.turnsLeft}回
                  </span>
                  <span
                    className={`v2-ms-chip ${msWithinBudget ? 'v2-ms-ok' : 'v2-ms-warn'}`}
                    data-v2-metric="playback-ms"
                  >
                    {msText}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className="v2-pill-btn v2-pill-btn-active !px-2"
                    data-v2-action="open-loadout"
                    onClick={() => setLoadoutDrawerOpen(true)}
                  >
                    備戰
                  </button>
                  <button
                    type="button"
                    className={`v2-pill-btn !px-2 ${
                      progress.gacha.tickets > 0 ? 'v2-pill-btn-active' : ''
                    }`}
                    data-v2-action="open-gacha"
                    onClick={handleOpenGachaFromAnywhere}
                  >
                    <span className="v2-num">扭蛋{progress.gacha.tickets > 0 ? `·${progress.gacha.tickets}` : ''}</span>
                  </button>
                  <button
                    type="button"
                    className="v2-pill-btn !px-2"
                    data-v2-action="restart"
                    onClick={() => handleRestart()}
                  >
                    重開
                  </button>
                </div>
              </div>

              {/* Row 2：關卡與隊長標示 + 精準訂單/Boss 盾條 */}
              <div className="v2-washi-box flex items-center justify-between gap-2 px-2 py-1">
                <div className="flex shrink-0 items-center gap-1.5 text-[12px] font-black">
                  <span>{stageCfg.shortName}</span>
                  <span className="rounded bg-[#f0dec2] px-1.5 py-0.5 text-[12px]">
                    {captainCfg.shortName}
                  </span>
                </div>
                <div className="min-w-0 flex-1 overflow-hidden">
                  {state.bossShield ? (
                    <div className="v2-num truncate text-right text-[12px] font-black text-[#5a2875]">
                      盾 {state.bossShield.remainingShield}/{state.bossShield.maxShield}・汙1享3×
                    </div>
                  ) : state.orders.length > 0 ? (
                    <div className="flex items-center justify-end gap-2 text-[12px] font-extrabold leading-tight">
                      {state.orders.map((ord) => (
                        <span key={ord.id} className="v2-num truncate">
                          ◎{CUP_KIND_META[ord.kind].shortLabel}
                          {ord.exactTier} {ord.completedCount}/{ord.requiredCount}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="truncate text-right text-[12px] font-extrabold text-[#5a2875]">
                      {stageCfg.modifiers.modifierBadge ?? '衝分出餐'}
                    </div>
                  )}
                </div>
              </div>
            </header>

            <footer className="v2-portrait-bottom v2-hud-panel" data-v2-hud-region="bottom">
              <div className="v2-washi-box px-2.5 py-1.5">{renderPreviewDetails(true)}</div>
              <div className="flex items-stretch gap-2">
                <div className="w-[126px] shrink-0">{renderAssistantButton(true)}</div>
                {renderDetonateButton(false)}
              </div>
            </footer>
          </>
        )}

        {layoutMode === 'landscape-compact' && (
          <>
            {/* 短高橫屏（844×390）左欄：目標分數 + 訂單/Boss 盾 + 備戰／重開／ms（總高 <= 378px 零捲軸） */}
            <aside className="v2-landscape-left v2-hud-panel" data-v2-hud-region="left">
              <div className="v2-wood-box flex flex-col gap-1 px-2.5 py-1.5">
                <div className="flex items-center justify-between text-[12px] font-black">
                  <span className="truncate">{stageCfg.shortName}</span>
                  <span className="v2-num shrink-0 rounded bg-[#fff6e6] px-1.5 py-0.5">
                    剩 {state.turnsLeft} 回
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="v2-num text-[16px] font-black text-[#3b2314]">
                    {displayedScore}
                  </span>
                  <span className="v2-num text-[12px] font-bold">/ {state.targetScore}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#4a3525]/25">
                  <div
                    className="h-full bg-[#e85d4a] transition-all duration-150"
                    style={{ width: `${scorePct}%` }}
                  />
                </div>
              </div>

              <div className="v2-washi-box px-2 py-1.5">{renderOrderOrBossLines(false)}</div>

              <div className="v2-washi-box flex flex-col gap-1.5 px-2 py-1.5">
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    className="v2-pill-btn v2-pill-btn-active !min-w-0 !px-1"
                    data-v2-action="open-loadout"
                    onClick={() => setLoadoutDrawerOpen(true)}
                  >
                    備戰
                  </button>
                  <button
                    type="button"
                    className={`v2-pill-btn !min-w-0 !px-1 ${
                      progress.gacha.tickets > 0 ? 'v2-pill-btn-active' : ''
                    }`}
                    data-v2-action="open-gacha"
                    onClick={handleOpenGachaFromAnywhere}
                  >
                    <span className="v2-num">扭蛋{progress.gacha.tickets > 0 ? progress.gacha.tickets : ''}</span>
                  </button>
                  <button
                    type="button"
                    className="v2-pill-btn !min-w-0 !px-1"
                    data-v2-action="restart"
                    onClick={() => handleRestart()}
                  >
                    重開
                  </button>
                </div>
                <div className="flex items-center justify-between text-[12px] font-bold">
                  <span className="truncate">法寶 {state.equippedJokers.length}/3</span>
                  <span
                    className={`v2-ms-chip ${msWithinBudget ? 'v2-ms-ok' : 'v2-ms-warn'}`}
                    data-v2-metric="playback-ms"
                  >
                    {msText}
                  </span>
                </div>
              </div>
            </aside>

            {/* 短高橫屏（844×390）右欄：隊長預覽明細 + 副手主動技鍵 + 出餐引爆鍵（零捲軸） */}
            <aside className="v2-landscape-right v2-hud-panel" data-v2-hud-region="right">
              <div className="v2-washi-box flex flex-1 flex-col justify-between gap-1 overflow-hidden px-2.5 py-1.5">
                <div className="truncate text-[12px] font-black text-[#4A3525]">
                  {captainCfg.name}
                </div>
                <div className="flex-1 overflow-hidden">{renderPreviewDetails(false)}</div>
              </div>

              <div className="flex flex-col gap-1.5">
                {renderAssistantButton(false)}
                {renderDetonateButton(true, true)}
              </div>
            </aside>
          </>
        )}

        {layoutMode === 'desktop' && (
          <>
            <aside className="v2-desktop-left v2-hud-panel" data-v2-hud-region="left">
              <div className="v2-wood-box flex flex-col gap-1.5 px-3 py-2.5">
                <div className="flex items-center justify-between gap-1 text-[12px] font-black">
                  <span className="truncate">{stageCfg.name}</span>
                  <span className="v2-num shrink-0 rounded bg-[#fff6e6] px-2 py-0.5">
                    剩 {state.turnsLeft}/{state.maxTurns} 回
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="v2-num text-[22px] font-black text-[#3b2314]">
                    {displayedScore}
                  </span>
                  <span className="v2-num text-[13px] font-bold">目標 {state.targetScore}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#4a3525]/25">
                  <div
                    className="h-full bg-[#e85d4a] transition-all duration-150"
                    style={{ width: `${scorePct}%` }}
                  />
                </div>
              </div>

              <div className="v2-washi-box flex flex-col gap-2 px-3 py-2.5">
                <div className="text-[12px] font-black">關卡目標</div>
                {renderOrderOrBossLines(false)}
                {state.activeDraftOptionId && (
                  <div className="rounded-md border border-[#4A3525]/30 bg-[#fff2cc] px-2 py-1 text-[12px] font-extrabold text-[#5c3d19]">
                    中段增益：{DRAFT_OPTION_BY_ID[state.activeDraftOptionId]?.name}
                  </div>
                )}
              </div>

              <div className="v2-washi-box flex flex-col gap-2 px-3 py-2.5">
                <div className="flex items-center justify-between text-[12px] font-black">
                  <span>備戰與配裝（法寶 {state.equippedJokers.length}/3）</span>
                  <span
                    className={`v2-ms-chip ${msWithinBudget ? 'v2-ms-ok' : 'v2-ms-warn'}`}
                    data-v2-metric="playback-ms"
                  >
                    {msText}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    className="v2-pill-btn v2-pill-btn-active"
                    data-v2-action="open-loadout"
                    onClick={() => setLoadoutDrawerOpen(true)}
                  >
                    開戰備戰
                  </button>
                  <button
                    type="button"
                    className="v2-pill-btn"
                    data-v2-action="restart"
                    onClick={() => handleRestart()}
                  >
                    1 秒重開
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    className={`v2-pill-btn gap-1 !px-2 ${
                      progress.gacha.tickets > 0 ? 'v2-pill-btn-active' : ''
                    }`}
                    data-v2-action="open-gacha"
                    onClick={handleOpenGachaFromAnywhere}
                  >
                    <img
                      src={getAssetEntry('prop_gacha_machine').path}
                      alt=""
                      className="h-4 w-4 object-contain"
                    />
                    <span className="v2-num">扭蛋({progress.gacha.tickets})</span>
                  </button>
                  <button
                    type="button"
                    className="v2-pill-btn gap-1 !px-2"
                    data-v2-action="open-wardrobe"
                    onClick={() => handleOpenWardrobeFromAnywhere()}
                  >
                    <img
                      src={getAssetEntry('ui_btn_wardrobe').path}
                      alt=""
                      className="h-4 w-4 object-contain"
                    />
                    <span>時裝衣櫃</span>
                  </button>
                </div>
              </div>
            </aside>

            <aside className="v2-desktop-right v2-hud-panel" data-v2-hud-region="right">
              <div className="v2-washi-box flex flex-col gap-2 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <PaperDollPreview
                      charId={state.captainId}
                      equipped={progress.wardrobe.loadouts[state.captainId]?.equipped ?? {}}
                      sizeClassName="h-10 w-10 !border !border-[#4A3525]/50 !shadow-none !rounded-lg"
                      hideNameTag
                      compact
                      testId="v2-hud-captain-avatar"
                    />
                    <span className="truncate text-[13px] font-black text-[#4A3525]">
                      {captainCfg.name}
                    </span>
                  </div>
                  <span className="shrink-0 text-[12px] font-bold text-[#7a5a3f]">
                    {captainCfg.shapeLabel}
                  </span>
                </div>
                {renderPreviewDetails(false)}
              </div>
              {renderAssistantButton(false)}
              {renderDetonateButton(true)}
            </aside>
          </>
        )}
      </div>
      )}

      {/* 單層手作和紙備戰抽屜（零多層彈窗牆，含全解鎖測評開關與扭蛋／衣櫃快捷入口） */}
      <V2LoadoutDrawer
        open={loadoutDrawerOpen}
        onClose={() => setLoadoutDrawerOpen(false)}
        layoutMode={layoutMode}
        progress={progress}
        currentLoadout={currentLoadout}
        onToggleDevUnlockAll={handleToggleDevUnlockAll}
        onConfirmStart={(lo) => handleConfigureLoadout(lo)}
        onOpenGacha={handleOpenGachaFromAnywhere}
        onOpenWardrobe={handleOpenWardrobeFromAnywhere}
      />

      {/* Phase 2B-2：3D 扭蛋劇場與開抽大廳（複用單一 WebGLRenderer） */}
      <V2GachaTheaterOverlay
        open={gachaOverlayOpen}
        onClose={() => setGachaOverlayOpen(false)}
        layoutMode={layoutMode}
        progress={progress}
        controller={controllerRef.current}
        onCommitPull={handleCommitGachaPull}
        onGrantDevTickets={handleGrantDevTickets}
        onOpenWardrobe={handleOpenWardrobeFromAnywhere}
      />

      {/* Phase 2B-2：紙娃娃時裝衣櫃（純外觀零戰力，確認即同步 3D 櫃台立牌與頭像） */}
      <V2WardrobeModal
        open={wardrobeModalOpen}
        onClose={() => {
          setWardrobeModalOpen(false);
          setWardrobeFocusItemId(null);
        }}
        layoutMode={layoutMode}
        progress={progress}
        initialCharacterId={state.captainId}
        focusItemId={wardrobeFocusItemId}
        onConfirmEquip={handleConfirmWardrobeEquip}
        onOpenGacha={handleOpenGachaFromAnywhere}
      />

      {/* 第 2～5 關第 2 回合末中段三軸 3 選 1 可收合浮動紙條 */}
      {!isAnimating && state.outcome === 'PLAYING' && state.pendingDraftChoices && (
        <V2MidStageDraftBar
          choices={state.pendingDraftChoices}
          layoutMode={layoutMode}
          onPick={handlePickDraft}
        />
      )}

      {/* 勝負結算橫幅（免教學、直指具體差額／碎片合券回饋與直達去轉扭蛋按鈕） */}
      {!isAnimating &&
        state.outcome !== 'PLAYING' &&
        !gachaOverlayOpen &&
        !wardrobeModalOpen &&
        !loadoutDrawerOpen && (
          <div
            className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#2c1e15]/55 p-4"
            data-v2-modal="settlement"
          >
            <div className="v2-washi-box flex w-full max-w-[380px] flex-col gap-2.5 p-4 text-center">
              <div className="text-[20px] font-black text-[#4A3525]">
                {state.outcome === 'VICTORY'
                  ? `出餐過關！${victoryUnlockInfo ? ' ' + '★'.repeat(victoryUnlockInfo.starsEarned) : ''}`
                  : '差一點點！'}
              </div>
              <div className="v2-num text-[15px] font-extrabold text-[#b83a2a]">
                總分 {state.stats.totalScore} / 目標 {state.targetScore}
              </div>

              {/* Phase 2B-2：本局抽獎券碎片與自動合券回饋 */}
              {(() => {
                const shardReward =
                  victoryUnlockInfo?.shardReward ?? defeatRewardInfo?.shardReward ?? null;
                const convertedTickets =
                  victoryUnlockInfo?.ticketsConverted ?? defeatRewardInfo?.ticketsConverted ?? 0;
                const rewardLabel =
                  shardReward?.reason === 'first_clear'
                    ? '首通獎勵'
                    : shardReward?.reason === 'repeat_clear'
                    ? '過關星等獎勵'
                    : shardReward?.reason === 'defeat_consolation'
                    ? '惜敗進度保底'
                    : null;
                return (
                  <div
                    className="rounded-lg border-2 border-[#d67d19]/65 bg-[#fff5d8] px-3 py-2 text-[12px] font-extrabold text-[#5c3610]"
                    data-v2-settlement-gacha="summary"
                  >
                    {shardReward && shardReward.shardsAwarded > 0 && rewardLabel ? (
                      <div className="v2-num">
                        {rewardLabel}：獲得 +{shardReward.shardsAwarded} 枚碎片
                        {convertedTickets > 0 ? `（自動合成 +${convertedTickets} 張機緣券！）` : ''}
                      </div>
                    ) : (
                      <div className="text-[#7a5a3f]">
                        過關或達 50% 進度且出餐 2 回合以上即掉落抽獎券碎片
                      </div>
                    )}
                    <div className="v2-num mt-1 text-[12px] font-black text-[#b83a2a]">
                      目前持有：機緣券 {progress.gacha.tickets} 張・碎片 {progress.gacha.shards}/
                      {V2_SHARDS_PER_TICKET}
                    </div>
                  </div>
                );
              })()}

              {victoryUnlockInfo &&
                (victoryUnlockInfo.newlyUnlockedCaptain ||
                  victoryUnlockInfo.newlyUnlockedJokers.length > 0) && (
                  <div className="rounded-lg border border-[#2f8c55]/45 bg-[#e3f5e8] px-3 py-2 text-[12px] font-extrabold text-[#1e5c35]">
                    <div>首通解鎖新戰力！</div>
                    {victoryUnlockInfo.newlyUnlockedCaptain && (
                      <div>
                        新角色：{CAPTAIN_PROFILES[victoryUnlockInfo.newlyUnlockedCaptain].name}
                      </div>
                    )}
                    {victoryUnlockInfo.newlyUnlockedJokers.length > 0 && (
                      <div>
                        新法寶：
                        {victoryUnlockInfo.newlyUnlockedJokers
                          .map((id) => JOKER_SPECS[id].name)
                          .join('、')}
                      </div>
                    )}
                  </div>
                )}
              {state.deficit && (
                <div className="rounded-lg border border-[#4A3525]/30 bg-[#fdece4] px-3 py-2 text-[13px] font-bold text-[#9c2f22]">
                  {state.deficit.headline}
                </div>
              )}

              {/* 有券時優先呈現直達 3D 扭蛋按鈕 */}
              {progress.gacha.tickets >= 1 && (
                <PaperButton
                  variant="gold"
                  size="md"
                  onClick={handleOpenGachaFromAnywhere}
                  data-v2-action="settlement-open-gacha"
                  className="w-full !min-h-[44px] !font-black"
                >
                  去轉 3D 扭蛋（{progress.gacha.tickets} 抽就緒！）
                </PaperButton>
              )}

              <div className="flex gap-2">
                <PaperButton
                  variant="vermilion"
                  size="md"
                  onClick={() => handleRestart()}
                  data-v2-action="settlement-restart"
                  className="flex-1 !font-black"
                >
                  1 秒再拚一把
                </PaperButton>
                {state.outcome === 'VICTORY' && nextStageId ? (
                  <PaperButton
                    variant="jade"
                    size="md"
                    onClick={() => handleSwitchStage(nextStageId)}
                    data-v2-action="settlement-next-stage"
                    className="flex-1 !font-black"
                  >
                    挑戰下一關
                  </PaperButton>
                ) : (
                  <PaperButton
                    variant="washi"
                    size="md"
                    onClick={() => setLoadoutDrawerOpen(true)}
                    data-v2-action="settlement-loadout"
                    className="flex-1 !font-black"
                  >
                    調整備戰
                  </PaperButton>
                )}
              </div>
            </div>
          </div>
        )}

      {webglFailed && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#f7efe2]/95 p-6 text-center text-[#4A3525]">
          <p className="text-base font-bold">WebGL 初始化失敗，請重新整理頁面。</p>
        </div>
      )}
    </div>
  );
}
