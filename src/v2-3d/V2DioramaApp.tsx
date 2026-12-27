import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CAPTAIN_PROFILES,
  CUP_KIND_META,
  STAGE_CONFIGS,
  createStageRun,
  debugForceLv1SoftlockBoard,
  dispatchV2Action,
  hasAnyBombCup,
  type BoardCell,
  type CaptainId,
  type Coord,
  type CupEntity,
  type CupKind,
  type CupTier,
  type StageId,
  type StageRunState,
} from '../engine-v2';
import { audioManager } from '../audio';
import { PaperButton, StampBadge } from '../ui/kit/CraftPrimitives';
import { V2DioramaController, type V2SceneLayoutInfo } from './V2DioramaController';
import type { V2PlaybackProgress } from './v2PlaybackRunner';
import './v2Hud.css';

interface V2DebugBridge {
  getSnapshot: () => {
    state: StageRunState;
    layoutInfo: V2SceneLayoutInfo | null;
    isAnimating: boolean;
    lastPlaybackMs: number | null;
    activeCupCount: number;
    rendererStats: ReturnType<V2DioramaController['getRendererStats']> | null;
  };
  getCellScreenCenter: (row: number, col: number) => { x: number; y: number } | null;
  restart: (seed?: string) => void;
  switchCaptain: (captainId: CaptainId) => void;
  switchStage: (stageId: StageId, seed?: string) => void;
  forceSoftlock: () => void;
  loadChainStressScenario: () => void;
}

declare global {
  interface Window {
    __V2_3D_DEBUG__?: V2DebugBridge;
  }
}

function readInitialQueryOptions(): {
  stageId: StageId;
  captainId: CaptainId;
  seed: string;
} {
  const params =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const stageParam = params.get('stage');
  const captainParam = params.get('captain');
  const seedParam = params.get('seed');

  const stageId: StageId =
    stageParam === 'stage_2_boss_corruption' ? 'stage_2_boss_corruption' : 'stage_1_order';
  const captainId: CaptainId = captainParam === 'danny' ? 'danny' : 'bobo';
  const seed =
    seedParam && seedParam.trim().length > 0 ? seedParam.trim() : `v2-3d-${stageId}-r1`;

  return { stageId, captainId, seed };
}

/**
 * 確定性 6×6 多核連環＋高機率多波天降＋汙染反殺壓測盤面（供 Gate 1B Playwright 驗證 <= 3.5s）。
 */
function buildDeterministicChainStressState(): StageRunState {
  const base = createStageRun({
    stageId: 'stage_2_boss_corruption',
    captainId: 'danny',
    seed: 'v2-stress-chain-6x6',
  });
  let seq = base.nextCupSeq + 100;
  const makeCup = (
    kind: CupKind,
    tier: CupTier,
    corruptionCountdown: number | null = null,
  ): CupEntity => {
    seq += 1;
    return { id: `stress_${seq}`, kind, tier, corruptionCountdown };
  };

  // 佈置 4 顆可串聯的丹尼 Lv.3/Lv.4 炸彈杯（(2,2)->(2,4)->(4,4)->(4,1)）＋ 2 顆汙染杯 ＋ 同口味成排 Lv.1 誘導多波天降
  const patternKinds: CupKind[] = ['qingcha', 'boba', 'mint', 'oolong'];
  const grid: BoardCell[][] = Array.from({ length: 6 }, (_, r) =>
    Array.from({ length: 6 }, (_, c) => {
      const kind = patternKinds[(r < 2 ? 0 : (r + c) % 4) as 0 | 1 | 2 | 3];
      return makeCup(kind, 1, null);
    }),
  );

  // 頂部兩列刻意鋪滿同色青靈茶，引爆後下落極易觸發多波 Lv.1 連消
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 6; c++) {
      grid[r][c] = makeCup(c % 2 === 0 ? 'qingcha' : 'oolong', 1, null);
    }
  }
  grid[2][2] = makeCup('boba', 4, null); // 起爆核心（丹尼 Lv.4 13格）
  grid[2][4] = makeCup('oolong', 3, null); // 連環炸彈 1（九宮格）
  grid[4][4] = makeCup('mint', 3, null); // 連環炸彈 2（九宮格）
  grid[4][2] = makeCup('qingcha', 3, null); // 連環炸彈 3（九宮格）
  grid[2][3] = makeCup('oolong', 1, 1); // 臨界汙染（汙1）觸發 3× 反殺
  grid[3][2] = makeCup('mint', 1, 2); // 倒數汙染（汙2）觸發 3× 反殺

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

  const [state, setState] = useState<StageRunState>(() =>
    createStageRun(readInitialQueryOptions()),
  );
  const stateRef = useRef(state);
  stateRef.current = state;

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

  // 當 state 非演出更新時，同步顯示分數與錯誤提示
  useEffect(() => {
    if (!isAnimating) {
      setDisplayedScore(state.stats.totalScore);
      if (state.lastError) {
        setHintText(state.lastError);
      }
    }
  }, [state, isAnimating]);

  // 清理錯誤提示（3 秒自動淡出）
  useEffect(() => {
    if (!hintText) return;
    const id = window.setTimeout(() => setHintText(null), 2800);
    return () => window.clearTimeout(id);
  }, [hintText]);

  const applyImmediateStateChange = useCallback((nextState: StageRunState) => {
    setIsAnimating(false);
    isAnimatingRef.current = false;
    setWaveBanner(null);
    setHintText(null);
    setState(nextState);
    stateRef.current = nextState;
    setDisplayedScore(nextState.stats.totalScore);
    // 立刻中止任何進行中的分波演出並強制對齊新盤面，杜絕幽靈杯與殘留特效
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
    },
    [applyImmediateStateChange],
  );

  const handleSwitchStage = useCallback(
    (stageId: StageId, customSeed?: string) => {
      const cur = stateRef.current;
      const seed = customSeed ?? nextFreshSeed(stageId);
      const next = dispatchV2Action(cur, { type: 'SWITCH_STAGE', stageId, seed });
      applyImmediateStateChange(next);
    },
    [applyImmediateStateChange, nextFreshSeed],
  );

  const handleDetonate = useCallback(() => {
    if (isAnimatingRef.current) return;
    const cur = stateRef.current;
    if (cur.outcome !== 'PLAYING' || !cur.selectedCoord || !cur.preview) return;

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

    // 先不覆寫 state 造成 React 提早揭露勝負或新盤面，待播放完成於 onPlaybackComplete 統一提交
    controllerRef.current?.playTurnResolution({
      prevScore,
      finalState: next,
      resolution,
    });
  }, []);

  // 掛載 3D 控制器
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
      onPlaybackProgress: (progress: V2PlaybackProgress) => {
        setDisplayedScore(progress.displayedScore);
        setWaveBanner(progress.label);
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
        if (finalState.outcome === 'VICTORY') {
          audioManager.playSfx('sfx_coin_cascade');
        }
      },
      onLayoutChange: (info) => {
        setLayoutInfo(info);
      },
      onWebGLFailed: () => setWebglFailed(true),
    });

    controllerRef.current = ctrl;
    ctrl.syncState(stateRef.current);

    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
  }, [showTransientHint]);

  // 非演出狀態下將最新狀態同步進 3D 棋盤
  useEffect(() => {
    if (!isAnimating) {
      controllerRef.current?.syncState(state);
    }
  }, [state, isAnimating]);

  // 註冊 Gate 1B 確定性除錯／驗收介面
  useEffect(() => {
    window.__V2_3D_DEBUG__ = {
      getSnapshot: () => ({
        state: stateRef.current,
        layoutInfo: layoutInfoRef.current,
        isAnimating: isAnimatingRef.current,
        lastPlaybackMs: lastPlaybackMsRef.current,
        activeCupCount: controllerRef.current?.getActiveCupVisualCount() ?? 0,
        rendererStats: controllerRef.current?.getRendererStats() ?? null,
      }),
      getCellScreenCenter: (row: number, col: number) =>
        controllerRef.current?.getCellScreenCenter(row, col) ?? null,
      restart: (seed?: string) => handleRestart(seed),
      switchCaptain: (captainId: CaptainId) => handleSwitchCaptain(captainId),
      switchStage: (stageId: StageId, seed?: string) => handleSwitchStage(stageId, seed),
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
  }, [applyImmediateStateChange, handleRestart, handleSwitchCaptain, handleSwitchStage]);

  const layoutMode = layoutInfo?.layoutMode ?? 'desktop';
  const stageCfg = STAGE_CONFIGS[state.stageId];
  const captainCfg = CAPTAIN_PROFILES[state.captainId];
  const scorePct = Math.min(100, Math.round((displayedScore / Math.max(1, state.targetScore)) * 100));
  const preview = state.preview;
  const canDetonate =
    !isAnimating && state.outcome === 'PLAYING' && Boolean(state.selectedCoord && preview);

  const previewSummary = useMemo(() => {
    if (!preview) return null;
    const bd = preview.breakdown;
    const totalCells = bd.solidCount + bd.emptyCount;
    return {
      score: bd.totalBlastScore,
      solidText: `實心 ${bd.solidCount}/${totalCells}`,
      coveragePct: Math.round(bd.coverageRatio * 100),
      emptyCount: bd.emptyCount,
      fullSolid: bd.fullSolidBonusApplied,
      chainCount: bd.chainCount,
      corruptionHits: bd.corruptionCounterCells,
      isFallback: preview.isFallbackSingleClear,
    };
  }, [preview]);

  const msWithinBudget = lastPlaybackMs === null || lastPlaybackMs <= 3500;
  const msText = lastPlaybackMs === null ? '-- ms' : `${lastPlaybackMs}ms`;

  const hasBombOnBoard = useMemo(() => hasAnyBombCup(state.board), [state.board]);

  const renderDetonateButton = (fullWidth: boolean, compact = false) => (
    <PaperButton
      variant="vermilion"
      size={compact ? 'md' : 'lg'}
      disabled={!canDetonate}
      onClick={handleDetonate}
      data-v2-action="detonate"
      className={`${fullWidth ? 'w-full' : ''} ${
        canDetonate ? 'v2-detonate-ready' : 'opacity-65'
      } !min-h-[48px] !text-[15px] !font-black tracking-wide`}
    >
      {isAnimating
        ? waveBanner ?? '出餐結算中...'
        : previewSummary
        ? `出餐引爆 ＋${previewSummary.score}`
        : state.isSoftlockFallbackActive
        ? '點選任一 Lv.1 保底清除'
        : hasBombOnBoard
        ? '點選 Lv.2+ 杯鎖定預覽'
        : '先合併造出 Lv.2+ 炸彈杯'}
    </PaperButton>
  );

  const renderOrderOrBossLines = (compact = false) => {
    if (state.orders.length > 0) {
      return (
        <div className={`flex ${compact ? 'flex-wrap gap-1.5' : 'flex-col gap-1'}`}>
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
    }

    return (
      <div className="rounded-lg border border-[#4A3525]/40 bg-[#f3e6fa] px-2 py-1 text-[12px] font-bold text-[#4a2666]">
        <span>【汙】每 2 回汙染（汙2→0鎖盤）· Lv.2+捲入 3× 反殺</span>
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
        <div className={`flex ${compact ? 'flex-wrap items-center gap-1.5' : 'flex-col gap-1'} text-[12px] font-bold`}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-black text-[#b83a2a]">
              {previewSummary.isFallback ? 'Lv.1 保底單格' : '鎖定預覽'}
            </span>
            <span className="v2-num text-[14px] font-black text-[#b83a2a]">
              ＋{previewSummary.score} 分
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="rounded bg-[#f0dec2] px-1.5 py-0.5 text-[12px] v2-num">
              {previewSummary.solidText}
            </span>
            {previewSummary.fullSolid && (
              <StampBadge tone="jade" className="!px-1.5 !py-0.5 !text-[12px]">
                滿格+25%
              </StampBadge>
            )}
            {previewSummary.emptyCount > 0 && (
              <StampBadge tone="vermilion" className="!px-1.5 !py-0.5 !text-[12px]">
                空格×{previewSummary.emptyCount} 降倍
              </StampBadge>
            )}
            {previewSummary.chainCount > 0 && (
              <StampBadge tone="gold" className="!px-1.5 !py-0.5 !text-[12px]">
                ⚡連環×{previewSummary.chainCount}
              </StampBadge>
            )}
            {previewSummary.corruptionHits > 0 && (
              <StampBadge tone="wood" className="!px-1.5 !py-0.5 !text-[12px]">
                汙反殺3×({previewSummary.corruptionHits})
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
          HUD 疊層（依直屏 / 短高橫屏 / 桌機精準避開 3D 棋盤安全盒）
         ================================================================ */}
      <div className="v2-hud-layer">
        {layoutMode === 'portrait' && (
          <>
            <header className="v2-portrait-top v2-hud-panel" data-v2-hud-region="top">
              {/* Row 1：分數 / 回合 / 演出毫秒 / 1 秒重開 */}
              <div className="v2-wood-box flex items-center justify-between gap-2 px-2.5 py-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="v2-num text-[14px] font-black text-[#3b2314]">
                    {displayedScore}/{state.targetScore}
                  </span>
                  <span className="rounded-md bg-[#fff6e6] px-1.5 py-0.5 text-[12px] font-black v2-num">
                    剩{state.turnsLeft}回
                  </span>
                  <span
                    className={`v2-ms-chip ${msWithinBudget ? 'v2-ms-ok' : 'v2-ms-warn'}`}
                    data-v2-metric="playback-ms"
                  >
                    {msText}
                  </span>
                </div>
                <button
                  type="button"
                  className="v2-pill-btn"
                  data-v2-action="restart"
                  onClick={() => handleRestart()}
                >
                  重開
                </button>
              </div>

              {/* Row 2：隊長切換 + 關卡切換 + 精準訂單/汙染條 */}
              <div className="v2-washi-box flex items-center justify-between gap-1.5 px-2 py-1">
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.captainId === 'bobo' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="captain-bobo"
                    onClick={() => handleSwitchCaptain('bobo')}
                  >
                    波波
                  </button>
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.captainId === 'danny' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="captain-danny"
                    onClick={() => handleSwitchCaptain('danny')}
                  >
                    丹尼
                  </button>
                  <button
                    type="button"
                    className="v2-pill-btn"
                    data-v2-action="toggle-stage"
                    onClick={() =>
                      handleSwitchStage(
                        state.stageId === 'stage_1_order'
                          ? 'stage_2_boss_corruption'
                          : 'stage_1_order',
                      )
                    }
                  >
                    {state.stageId === 'stage_1_order' ? '關1·5×5' : '關2·6×6'}
                  </button>
                </div>
                <div className="min-w-0 flex-1 overflow-hidden">
                  {state.orders.length > 0 ? (
                    <div className="flex flex-col gap-0.5 text-[12px] font-extrabold leading-tight">
                      {state.orders.map((ord) => (
                        <div key={ord.id} className="flex items-center justify-between gap-1 truncate">
                          <span className="truncate">
                            ◎{CUP_KIND_META[ord.kind].shortLabel}2
                          </span>
                          <span className="v2-num shrink-0">
                            {ord.completedCount}/{ord.requiredCount}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="truncate text-right text-[12px] font-extrabold text-[#5a2875]">
                      【汙】3×反殺
                    </div>
                  )}
                </div>
              </div>
            </header>

            <footer className="v2-portrait-bottom v2-hud-panel" data-v2-hud-region="bottom">
              <div className="v2-washi-box px-2.5 py-1.5">{renderPreviewDetails(true)}</div>
              {renderDetonateButton(true)}
            </footer>
          </>
        )}

        {layoutMode === 'landscape-compact' && (
          <>
            {/* 短高橫屏（844×390）左欄：目標分數 + 訂單/汙染 + 測試切換鈕（總高 <= 378px 零捲軸） */}
            <aside className="v2-landscape-left v2-hud-panel" data-v2-hud-region="left">
              <div className="v2-wood-box flex flex-col gap-1 px-2.5 py-1.5">
                <div className="flex items-center justify-between text-[12px] font-black">
                  <span>{state.stageId === 'stage_1_order' ? '關1・5×5' : '關2・6×6'}</span>
                  <span className="v2-num rounded bg-[#fff6e6] px-1.5 py-0.5">
                    剩 {state.turnsLeft} 回
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="v2-num text-[16px] font-black text-[#3b2314]">
                    {displayedScore}
                  </span>
                  <span className="v2-num text-[12px] font-bold">
                    / {state.targetScore}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#4a3525]/25">
                  <div
                    className="h-full bg-[#e85d4a] transition-all duration-150"
                    style={{ width: `${scorePct}%` }}
                  />
                </div>
              </div>

              <div className="v2-washi-box px-2 py-1.5">
                {renderOrderOrBossLines(false)}
              </div>

              <div className="v2-washi-box flex flex-col gap-1.5 px-2 py-1.5">
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.captainId === 'bobo' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="captain-bobo"
                    onClick={() => handleSwitchCaptain('bobo')}
                  >
                    波波
                  </button>
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.captainId === 'danny' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="captain-danny"
                    onClick={() => handleSwitchCaptain('danny')}
                  >
                    丹尼
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.stageId === 'stage_1_order' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="stage-1"
                    onClick={() => handleSwitchStage('stage_1_order')}
                  >
                    關1
                  </button>
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.stageId === 'stage_2_boss_corruption' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="stage-2"
                    onClick={() => handleSwitchStage('stage_2_boss_corruption')}
                  >
                    關2
                  </button>
                </div>
                <div className="flex items-center justify-between text-[12px] font-bold">
                  <span>演出耗時</span>
                  <span
                    className={`v2-ms-chip ${msWithinBudget ? 'v2-ms-ok' : 'v2-ms-warn'}`}
                    data-v2-metric="playback-ms"
                  >
                    {msText}
                  </span>
                </div>
              </div>
            </aside>

            {/* 短高橫屏（844×390）右欄：爆炸預覽明細 + 實體「出餐引爆」鍵 + 1 秒重開 */}
            <aside className="v2-landscape-right v2-hud-panel" data-v2-hud-region="right">
              <div className="v2-washi-box flex flex-1 flex-col justify-between gap-1.5 px-2.5 py-2 overflow-hidden">
                <div className="text-[12px] font-black text-[#4A3525]">
                  {captainCfg.name}
                </div>
                <div className="flex-1 overflow-hidden">{renderPreviewDetails(false)}</div>
              </div>

              <div className="flex flex-col gap-1.5">
                {renderDetonateButton(true, true)}
                <PaperButton
                  variant="washi"
                  size="sm"
                  onClick={() => handleRestart()}
                  data-v2-action="restart"
                  className="w-full !text-[13px] !font-extrabold"
                >
                  1 秒重開
                </PaperButton>
              </div>
            </aside>
          </>
        )}

        {layoutMode === 'desktop' && (
          <>
            <aside className="v2-desktop-left v2-hud-panel" data-v2-hud-region="left">
              <div className="v2-wood-box flex flex-col gap-1.5 px-3 py-2.5">
                <div className="flex items-center justify-between text-[12px] font-black">
                  <span>{stageCfg.name}</span>
                  <span className="v2-num rounded bg-[#fff6e6] px-2 py-0.5">
                    剩 {state.turnsLeft}/{state.maxTurns} 回
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="v2-num text-[22px] font-black text-[#3b2314]">
                    {displayedScore}
                  </span>
                  <span className="v2-num text-[13px] font-bold">
                    目標 {state.targetScore}
                  </span>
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
              </div>

              <div className="v2-washi-box flex flex-col gap-2 px-3 py-2.5">
                <div className="flex items-center justify-between text-[12px] font-black">
                  <span>Gate 1B 測試切換</span>
                  <span
                    className={`v2-ms-chip ${msWithinBudget ? 'v2-ms-ok' : 'v2-ms-warn'}`}
                    data-v2-metric="playback-ms"
                  >
                    {msText} / 3.5s
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.captainId === 'bobo' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="captain-bobo"
                    onClick={() => handleSwitchCaptain('bobo')}
                  >
                    波波（橫排）
                  </button>
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.captainId === 'danny' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="captain-danny"
                    onClick={() => handleSwitchCaptain('danny')}
                  >
                    丹尼（九宮）
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.stageId === 'stage_1_order' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="stage-1"
                    onClick={() => handleSwitchStage('stage_1_order')}
                  >
                    關 1・5×5
                  </button>
                  <button
                    type="button"
                    className={`v2-pill-btn ${state.stageId === 'stage_2_boss_corruption' ? 'v2-pill-btn-active' : ''}`}
                    data-v2-action="stage-2"
                    onClick={() => handleSwitchStage('stage_2_boss_corruption')}
                  >
                    關 2・6×6
                  </button>
                </div>
              </div>
            </aside>

            <aside className="v2-desktop-right v2-hud-panel" data-v2-hud-region="right">
              <div className="v2-washi-box flex flex-col gap-2 px-3 py-2.5">
                <div className="text-[13px] font-black text-[#4A3525]">{captainCfg.name}</div>
                {renderPreviewDetails(false)}
              </div>
              {renderDetonateButton(true)}
              <PaperButton
                variant="washi"
                size="md"
                onClick={() => handleRestart()}
                data-v2-action="restart"
                className="w-full !font-extrabold"
              >
                1 秒直接重開
              </PaperButton>
            </aside>
          </>
        )}
      </div>

      {/* 勝負結算橫幅（免教學、直指具體差額、1 秒直接重開） */}
      {!isAnimating && state.outcome !== 'PLAYING' && (
        <div
          className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#2c1e15]/55 p-4"
          data-v2-modal="settlement"
        >
          <div className="v2-washi-box flex w-full max-w-[340px] flex-col gap-3 p-4 text-center">
            <div className="text-[20px] font-black text-[#4A3525]">
              {state.outcome === 'VICTORY' ? '出餐過關！' : '差一點點！'}
            </div>
            <div className="v2-num text-[15px] font-extrabold text-[#b83a2a]">
              總分 {state.stats.totalScore} / 目標 {state.targetScore}
            </div>
            {state.deficit && (
              <div className="rounded-lg border border-[#4A3525]/30 bg-[#fdece4] px-3 py-2 text-[13px] font-bold text-[#9c2f22]">
                {state.deficit.headline}
              </div>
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
              <PaperButton
                variant="gold"
                size="md"
                onClick={() =>
                  handleSwitchStage(
                    state.stageId === 'stage_1_order'
                      ? 'stage_2_boss_corruption'
                      : 'stage_1_order',
                  )
                }
                className="flex-1 !font-black"
              >
                切換另一關
              </PaperButton>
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
