import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioManager } from './audio';
import { resolveStageBgm } from './audio/audioManager';
import { canFulfillOrder } from './engine';
import {
  DioramaGameController,
  type CameraFocusMode,
  type ComboHeatState,
  type DragRecycleUiState,
  type JuiceFlyEvent,
  type LayoutDebugSnapshot,
  type SceneAnchorsSnapshot,
} from './scene/DioramaGameController';
import { useGameStore } from './store/useGameStore';
import { CornerHud } from './ui/CornerHud';
import type { GachaTheaterUiState } from './ui/GachaTheaterOverlay';
import { MobileBottomDock } from './ui/mobile/MobileBottomDock';
import { useIsMobileLayout } from './ui/mobile/useIsMobileLayout';
import { RaceWorldOverlay } from './ui/RaceWorldOverlay';
import { WeekendCupHud } from './ui/WeekendCupHud';
import { WeekendMarketOverlay } from './ui/WeekendMarketOverlay';
import { WorldAnchorsOverlay } from './ui/WorldAnchorsOverlay';
import { JuiceFlyOverlay } from './ui/world/JuiceFlyOverlay';
import { GameModalRoot } from './ui/GameModalRoot';
import { ModalStackProvider } from './ui/kit';

const GachaTheaterOverlay = lazy(() =>
  import('./ui/GachaTheaterOverlay').then((m) => ({ default: m.GachaTheaterOverlay })),
);
const DebugOverlay = lazy(() =>
  import('./ui/DebugOverlay').then((m) => ({ default: m.DebugOverlay })),
);

export function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<DioramaGameController | null>(null);

  const [anchors, setAnchors] = useState<SceneAnchorsSnapshot | null>(null);
  const [hoveredJokerIndex, setHoveredJokerIndex] = useState<number | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [debugDrawerOpen, setDebugDrawerOpen] = useState(false);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [mobileJokerDrawerOpen, setMobileJokerDrawerOpen] = useState(false);
  const [dragRecycleState, setDragRecycleState] = useState<DragRecycleUiState>({
    isDragging: false,
    isOverRecycle: false,
    itemId: null,
  });
  const isMobileLayout = useIsMobileLayout(anchors?.isPortrait);
  const [juiceEvents, setJuiceEvents] = useState<JuiceFlyEvent[]>([]);
  const [comboHeat, setComboHeat] = useState<ComboHeatState | null>(null);
  const [coinBounceSeq, setCoinBounceSeq] = useState(0);
  const [spiritStoneBounceSeq, setSpiritStoneBounceSeq] = useState(0);
  const [theaterUiState, setTheaterUiState] = useState<GachaTheaterUiState>({
    phase: 'idle',
    subtitle: null,
    smash: null,
    flashOpacity: 0,
    charge: 0,
    isPulling: false,
    chargeHint: null,
    cameoCutIn: null,
    showcaseAnchors: [],
    skipped: false,
  });
  const [showLayoutOverlay, setShowLayoutOverlay] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('layoutOverlay') === '1';
  });

  const isDebugEnabled = useMemo(() => {
    if (import.meta.env.DEV) return true;
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('debug') === '1';
    }
    return false;
  }, []);

  const phase = useGameStore((s) => s.phase);
  const activeRunMode = useGameStore((s) => s.activeRunMode);
  const day = useGameStore((s) => s.day);
  const board = useGameStore((s) => s.board);
  const rows = useGameStore((s) => s.rows);
  const cols = useGameStore((s) => s.cols);
  const starterId = useGameStore((s) => s.starterId);
  const orders = useGameStore((s) => s.orders);
  const jokers = useGameStore((s) => s.jokers);
  const maxJokerSlots = useGameStore((s) => s.maxJokerSlots);
  const comboCount = useGameStore((s) => s.comboCount);
  const lastMergeFx = useGameStore((s) => s.lastMergeFx);
  const iceSpreadAnim = useGameStore((s) => s.iceSpreadAnim);
  const inspectedTarget = useGameStore((s) => s.inspectedTarget);
  const hintPair = useGameStore((s) => s.hintPair);
  const selectedOrderId = useGameStore((s) => s.selectedOrderId);
  const showGachaDressing = useGameStore((s) => s.showGachaDressing);
  const hasBlockingModalOpen = useGameStore(
    (s) =>
      !s.activeGachaTheater &&
      (s.showRecipeBook ||
        s.showGachaDressing ||
        s.showWardrobeDebug ||
        s.showEventCodex ||
        s.showLeaderboardModal ||
        s.showRaceShop ||
        (s.showRaceModal && s.racePhase !== 'racing') ||
        s.phase === 'SHOP_PHASE' ||
        s.phase === 'STAGE_SETTLE')
  );
  const activeGachaTheater = useGameStore((s) => s.activeGachaTheater);
  const characterLoadouts = useGameStore((s) => s.characterLoadouts);
  const activeEpisode = useGameStore((s) => s.activeEpisode);
  const dialogueLineIndex = useGameStore((s) => s.dialogueLineIndex);
  const racePhase = useGameStore((s) => s.racePhase);
  const raceActiveSession = useGameStore((s) => s.race.activeSession);
  const isRacing = racePhase === 'racing' && Boolean(raceActiveSession);
  const displayBoard = isRacing && raceActiveSession ? raceActiveSession.board : board;
  const displayRows = isRacing && raceActiveSession ? raceActiveSession.rows : rows;
  const displayCols = isRacing && raceActiveSession ? raceActiveSession.cols : cols;
  const displayOrders = isRacing && raceActiveSession ? raceActiveSession.orders : orders;
  const displayJokers = isRacing && raceActiveSession ? raceActiveSession.jokers : jokers;

  const previewCells = useMemo(() => {
    if (!selectedOrderId) return null;
    const ord = orders.find((o) => o.id === selectedOrderId);
    if (!ord || ord.errand) return null;
    const check = canFulfillOrder(board, ord);
    if (!check.canFulfill) return null;
    return check.matchedCells.map((c) => ({ row: c.row, col: c.col }));
  }, [selectedOrderId, orders, board]);

  const activeCameraFocus: CameraFocusMode = useMemo(() => {
    if (phase === 'DIALOGUE_LOCK' && activeEpisode) {
      return activeEpisode.lines[dialogueLineIndex]?.cameraFocus ?? 'default';
    }
    return 'default';
  }, [phase, activeEpisode, dialogueLineIndex]);

  const handleJuiceFlyEvent = useCallback((ev: JuiceFlyEvent) => {
    setJuiceEvents((prev) => [...prev.slice(-23), ev]);
  }, []);

  const handleJuiceParticleArrive = useCallback((ev: JuiceFlyEvent) => {
    if (ev.kind === 'coin') {
      setCoinBounceSeq((v) => v + 1);
    } else if (ev.kind === 'spirit_stone') {
      setSpiritStoneBounceSeq((v) => v + 1);
    }
  }, []);

  const handleJuiceEventComplete = useCallback((eventId: string) => {
    setJuiceEvents((prev) => prev.filter((e) => e.id !== eventId));
  }, []);

  const handleAnchorsUpdate = useCallback((next: SceneAnchorsSnapshot) => {
    setAnchors(next);
    if (isDebugEnabled && typeof window !== 'undefined') {
      const w = window as unknown as {
        __qiAnchors?: SceneAnchorsSnapshot;
        __QI_LAYOUT_DEBUG__?: LayoutDebugSnapshot;
        __qiSceneStats?: () => ReturnType<DioramaGameController['getRendererStats']>;
      };
      w.__qiAnchors = next;
      w.__QI_LAYOUT_DEBUG__ = next.layoutDebug;
      w.__qiSceneStats = () =>
        controllerRef.current?.getRendererStats() ?? {
          geometries: 0,
          textures: 0,
          programs: 0,
          drawCalls: 0,
          triangles: 0,
        };
    }
  }, [isDebugEnabled]);

  // Hydrate persisted save & meta retention on mount
  useEffect(() => {
    useGameStore.getState().hydrateFromStorage();
  }, []);

  // Responsive UI scale factor: crisp legibility on FHD/QHD/ultrawide while keeping <=22vw plaque and compact 360px mobile HUD
  useEffect(() => {
    const updateUiScale = () => {
      const w = window.innerWidth;
      const scale = w >= 2200 ? 1.18 : w >= 1760 ? 1.08 : 1.0;
      document.documentElement.style.setProperty('--ui-scale', scale.toFixed(3));
    };
    updateUiScale();
    window.addEventListener('resize', updateUiScale);
    return () => window.removeEventListener('resize', updateUiScale);
  }, []);

  // Initialize Three.js Diorama Controller
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const controller = new DioramaGameController(host, {
      onTapCell: (row, col) => {
        const s = useGameStore.getState();
        if (s.racePhase === 'racing' && s.race.activeSession) {
          s.raceTapCell(row, col);
        } else {
          s.tapCell(row, col);
        }
      },
      onDropCell: (fr, fc, tr, tc) => {
        const s = useGameStore.getState();
        if (s.racePhase === 'racing' && s.race.activeSession) {
          s.raceDropItem(fr, fc, tr, tc);
        } else {
          s.dropItem(fr, fc, tr, tc);
        }
      },
      onRecycleCell: (row, col) => {
        const s = useGameStore.getState();
        if (s.racePhase === 'racing' && s.race.activeSession) {
          s.raceRecycleItem(row, col);
        } else {
          s.recycleItem(row, col);
        }
      },
      onSubmitOrder: (orderId, preferredCell) => {
        const s = useGameStore.getState();
        if (s.racePhase === 'racing' && s.race.activeSession) {
          const prevScore = s.race.activeSession.stageScore;
          const prevGold = s.race.activeSession.raceGold;
          s.raceSubmitOrder(orderId, preferredCell);
          const afterSession = useGameStore.getState().race.activeSession;
          controllerRef.current?.recordLastOrderReward(
            orderId,
            Math.max(0, (afterSession?.stageScore ?? prevScore) - prevScore),
            Math.max(0, (afterSession?.raceGold ?? prevGold) - prevGold)
          );
        } else {
          const prevScore = s.stageScore;
          const prevGold = s.shopGold;
          s.submitOrder(orderId, preferredCell);
          const after = useGameStore.getState();
          controllerRef.current?.recordLastOrderReward(
            orderId,
            Math.max(0, after.stageScore - prevScore),
            Math.max(0, after.shopGold - prevGold)
          );
        }
      },
      onSelectOrder: (orderId) => {
        const s = useGameStore.getState();
        if (s.racePhase === 'racing' && s.race.activeSession) {
          if (!orderId) return;
          const ord = s.race.activeSession.orders.find((o) => o.id === orderId);
          if (ord && !ord.errand && canFulfillOrder(s.race.activeSession.board, ord).canFulfill) {
            const prevScore = s.race.activeSession.stageScore;
            const prevGold = s.race.activeSession.raceGold;
            s.raceSubmitOrder(orderId);
            const afterSession = useGameStore.getState().race.activeSession;
            controllerRef.current?.triggerOrderDeliveryFx(orderId, {
              rewardAmount: Math.max(0, (afterSession?.stageScore ?? prevScore) - prevScore) || undefined,
              bonusGold: Math.max(0, (afterSession?.raceGold ?? prevGold) - prevGold) || undefined,
            });
          }
          return;
        }
        if (!orderId) {
          s.setSelectedOrderId(null);
          return;
        }
        const ord = s.orders.find((o) => o.id === orderId);
        if (!ord || ord.errand || s.iceSpreadAnim) {
          s.setSelectedOrderId(null);
          return;
        }
        if (canFulfillOrder(s.board, ord).canFulfill) {
          if (s.selectedOrderId === orderId) {
            const prevScore = s.stageScore;
            const prevGold = s.shopGold;
            s.submitOrder(orderId);
            const after = useGameStore.getState();
            controllerRef.current?.triggerOrderDeliveryFx(orderId, {
              rewardAmount: Math.max(0, after.stageScore - prevScore) || undefined,
              bonusGold: Math.max(0, after.shopGold - prevGold) || undefined,
            });
          } else {
            s.setSelectedOrderId(orderId);
          }
        } else {
          s.setSelectedOrderId(null);
        }
      },
      onStartDragging: (row, col) => useGameStore.getState().startDragging(row, col),
      onEndDragging: () => useGameStore.getState().endDragging(),
      onDragRecycleStateChange: setDragRecycleState,
      onHoverOrder: (orderId) => useGameStore.getState().setDragHoveredOrderId(orderId),
      onReorderJokers: (fromIdx, toIdx) =>
        useGameStore.getState().reorderJokers(fromIdx, toIdx),
      onHoverJoker: (idx) => setHoveredJokerIndex(idx),
      onOpenGacha: () => useGameStore.getState().setShowGachaDressing(true, 'gacha'),
      onOpenRace: () => useGameStore.getState().openRaceLobby(),
      onAnchorsUpdate: handleAnchorsUpdate,
      onWebGLFailed: () => setWebglFailed(true),
      onJuiceFlyEvent: handleJuiceFlyEvent,
      onComboHeatChange: setComboHeat,
    });

    controllerRef.current = controller;
    const initState = useGameStore.getState();
    controller.setBackgroundThrottled(
      !initState.activeGachaTheater &&
        (initState.showRecipeBook ||
          initState.showGachaDressing ||
          initState.showEventCodex ||
          initState.showLeaderboardModal ||
          initState.showRaceShop ||
          (initState.showRaceModal && initState.racePhase !== 'racing') ||
          initState.phase === 'SHOP_PHASE' ||
          initState.phase === 'STAGE_SETTLE')
    );

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, [handleAnchorsUpdate, handleJuiceFlyEvent]);

  useEffect(() => {
    controllerRef.current?.setBackgroundThrottled(hasBlockingModalOpen);
  }, [hasBlockingModalOpen]);

  // Sync game state to 3D diorama scene (automatically switches to isolated Race board when racing)
  useEffect(() => {
    controllerRef.current?.syncState({
      board: displayBoard,
      rows: displayRows,
      cols: displayCols,
      starterId,
      orders: displayOrders,
      jokers: displayJokers,
      maxJokerSlots,
      isFeverActive: isRacing
        ? (raceActiveSession?.feverRemainingMs ?? 0) > 0
        : phase === 'FEVER_ACTIVE',
      comboCount: isRacing ? 0 : comboCount,
      lastMergeFxId: lastMergeFx?.id ?? 0,
      lastMergeCoord: lastMergeFx ? { row: lastMergeFx.row, col: lastMergeFx.col } : null,
      inspectedCoord:
        !isRacing && inspectedTarget
          ? { row: inspectedTarget.row, col: inspectedTarget.col }
          : null,
      hintPair: isRacing ? null : hintPair,
      previewCells: isRacing ? null : previewCells,
      iceSpreadAnim: isRacing ? null : iceSpreadAnim,
      characterLoadouts,
      raceOpponentCharId:
        isRacing && raceActiveSession?.config.opponent.kind === 'cpu'
          ? raceActiveSession.config.opponent.characterId
          : null,
      isInputLocked: !isRacing && Boolean(iceSpreadAnim),
      cameraFocus: isRacing ? 'default' : activeCameraFocus,
    });
  }, [
    displayBoard,
    displayRows,
    displayCols,
    starterId,
    displayOrders,
    displayJokers,
    maxJokerSlots,
    isRacing,
    raceActiveSession,
    phase,
    comboCount,
    lastMergeFx,
    iceSpreadAnim,
    inspectedTarget,
    hintPair,
    previewCells,
    characterLoadouts,
    activeCameraFocus,
  ]);

  // Race timer & race Fever countdown loop (P0-2 & P1-4)
  const raceFeverActive = (raceActiveSession?.feverRemainingMs ?? 0) > 0;
  const raceNeedsTick =
    isRacing && (raceActiveSession?.config.matchMode === 'timed' || raceFeverActive);
  useEffect(() => {
    if (!raceNeedsTick) return;
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = now - last;
      last = now;
      useGameStore.getState().tickRaceTimer(dt);
      const cur = useGameStore.getState();
      const s = cur.race.activeSession;
      if (
        cur.racePhase === 'racing' &&
        s &&
        (s.config.matchMode === 'timed' || s.feverRemainingMs > 0)
      ) {
        raf = requestAnimationFrame(step);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [raceNeedsTick]);

  // Fever timer loop
  useEffect(() => {
    if (phase !== 'FEVER_ACTIVE') return;
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = now - last;
      last = now;
      useGameStore.getState().tickFever(dt);
      if (useGameStore.getState().phase === 'FEVER_ACTIVE') {
        raf = requestAnimationFrame(step);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  // N4: Periodic 5s heartbeat for Weekend Cup active play time (tracks thinking time while excluding crash/offline gaps)
  useEffect(() => {
    if (activeRunMode !== 'weekend_cup' || phase !== 'IDLE') return;
    const interval = window.setInterval(() => {
      useGameStore.getState().tickCupPlayTime();
    }, 5000);
    return () => window.clearInterval(interval);
  }, [activeRunMode, phase]);

  // ENV_TICK pendingQueue flush
  useEffect(() => {
    if (phase !== 'ENV_TICK') return;
    const timer = window.setTimeout(() => {
      useGameStore.getState().flushPendingQueue();
    }, 280);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Audio BGM & lifecycle wiring
  useEffect(() => {
    audioManager.init();
    return () => {
      audioManager.destroy();
    };
  }, []);

  // Sync 3D Gacha Theater lifecycle with shared DioramaGameController
  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!activeGachaTheater) {
      ctrl?.endGachaTheater();
      setTheaterUiState({
        phase: 'idle',
        subtitle: null,
        smash: null,
        flashOpacity: 0,
        charge: 0,
        isPulling: false,
        chargeHint: null,
        cameoCutIn: null,
        showcaseAnchors: [],
        skipped: false,
      });
      return;
    }

    let cancelled = false;
    setTheaterUiState({
      phase: activeGachaTheater.startSettled ? 'settled' : 'idle',
      subtitle: null,
      smash: null,
      flashOpacity: 0,
      charge: 0,
      isPulling: false,
      chargeHint: null,
      cameoCutIn: null,
      showcaseAnchors: [],
      skipped: Boolean(activeGachaTheater.startSettled),
    });

    void import('./scene/gachaTheater/director').then(({ buildGachaTheaterPlan }) => {
      if (cancelled) return;
      const plan = buildGachaTheaterPlan(activeGachaTheater.records, {
        forceFakeout: activeGachaTheater.forceFakeout ?? 'auto',
      });
      ctrl?.startGachaTheater(
        plan,
        {
          onPhaseChange: (nextPhase) =>
            setTheaterUiState((prev) => ({ ...prev, phase: nextPhase })),
          onSubtitleChange: (subtitle) =>
            setTheaterUiState((prev) => ({ ...prev, subtitle })),
          onSmashChange: (smash) =>
            setTheaterUiState((prev) => ({ ...prev, smash })),
          onFlashChange: (flashOpacity) =>
            setTheaterUiState((prev) => ({ ...prev, flashOpacity })),
          onChargeChange: ({ charge, isPulling, hint }) =>
            setTheaterUiState((prev) => ({ ...prev, charge, isPulling, chargeHint: hint })),
          onCameoCutIn: (cameoCutIn) =>
            setTheaterUiState((prev) => ({ ...prev, cameoCutIn })),
          onShowcaseAnchorsChange: (showcaseAnchors) =>
            setTheaterUiState((prev) => ({ ...prev, showcaseAnchors })),
          onSettled: ({ skipped }) =>
            setTheaterUiState((prev) => ({ ...prev, phase: 'settled', skipped })),
        },
        { startSettled: activeGachaTheater.startSettled },
      );
    });

    return () => {
      cancelled = true;
      ctrl?.endGachaTheater();
    };
  }, [activeGachaTheater]);

  useEffect(() => {
    if (showGachaDressing || activeGachaTheater) {
      const isPullClimax =
        Boolean(activeGachaTheater) &&
        theaterUiState.phase !== 'idle' &&
        theaterUiState.phase !== 'settled';
      audioManager.setBgmDuck('settle', false);
      audioManager.setBgmDuck('gacha', isPullClimax);
      audioManager.playBgm('bgm_gacha', 400);
      return;
    }
    audioManager.setBgmDuck('gacha', false);
    if (phase === 'TITLE_LOCKED') {
      audioManager.setBgmDuck('settle', false);
      audioManager.playBgm('bgm_title', 600);
    } else if (phase === 'STAGE_SETTLE') {
      audioManager.setBgmDuck('settle', true);
    } else if (phase === 'FEVER_ACTIVE') {
      audioManager.setBgmDuck('settle', false);
      audioManager.playBgm('bgm_fever_shaker', 300);
    } else {
      audioManager.setBgmDuck('settle', false);
      audioManager.playBgm(resolveStageBgm(day), 500);
    }
  }, [phase, day, showGachaDressing, activeGachaTheater, theaterUiState.phase]);

  return (
    <ModalStackProvider>
    <main className="relative h-dvh w-screen overflow-hidden bg-[#523724] select-none">
      {/* 100% Fullscreen Edge-to-Edge Three.js WebGL Canvas */}
      <div ref={canvasHostRef} className="absolute inset-0 h-full w-full" />

      {/* Graceful WebGL Fallback */}
      {webglFailed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#362519]/90 p-6 text-center text-[#FFF8EE]">
          <div className="max-w-sm rounded-3xl border-2 border-[#FFF8EE]/40 bg-[#4A3525] p-6">
            <div className="text-3xl">🫖</div>
            <h2 className="mt-2 text-lg font-black">無法啟動 3D 紙雕畫布</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#FFF8EE]/80">
              請確認您的瀏覽器已開啟硬體加速或 WebGL 支援後重新整理頁面。
            </p>
          </div>
        </div>
      )}

      {/* 3D-Projected Diegetic World Anchors (Order Bubbles, 3-to-1/5-to-2, Tooltips) */}
      {!activeGachaTheater && (
        <WorldAnchorsOverlay
          anchors={anchors}
          hoveredJokerIndex={hoveredJokerIndex}
          isDraggingTile={dragRecycleState.isDragging}
          onOrderDelivered={(orderId) => controllerRef.current?.triggerOrderDeliveryFx(orderId)}
        />
      )}

      {/* Diegetic In-Race World HUD (3D-Anchored Milestone Wooden Tag & Dual Progress Strips) */}
      <RaceWorldOverlay anchors={anchors} />

      {/* Diegetic Weekend Market Stalls & In-Cup Paper Slip */}
      {!activeGachaTheater && <WeekendMarketOverlay anchors={anchors} />}
      <WeekendCupHud />

      {/* Ultra-Minimal Floating Corner HUD (Desktop) / Full-Width Status Plaque (Portrait Mobile) */}
      {!isRacing && !activeGachaTheater && (
        <CornerHud
          isDebugEnabled={isDebugEnabled}
          onToggleDebug={() => setDebugDrawerOpen((v) => !v)}
          coinBounceSeq={coinBounceSeq}
          spiritStoneBounceSeq={spiritStoneBounceSeq}
          sceneIsPortrait={Boolean(anchors?.isPortrait)}
          mobileSettingsOpen={mobileSettingsOpen}
          onMobileSettingsOpenChange={setMobileSettingsOpen}
          onOpenMobileJokers={() => setMobileJokerDrawerOpen(true)}
        />
      )}

      {/* Dedicated Portrait Mobile Hinoki Bottom Thumb Dock + Magnetic Drag-to-Recycle Tray */}
      {isMobileLayout && !activeGachaTheater && (
        <MobileBottomDock
          dragRecycleState={dragRecycleState}
          jokerDrawerOpen={mobileJokerDrawerOpen}
          onCloseJokerDrawer={() => setMobileJokerDrawerOpen(false)}
          onOpenSettings={() => setMobileSettingsOpen(true)}
          hidden={
            phase === 'TITLE_LOCKED' ||
            phase === 'DIALOGUE_LOCK' ||
            phase === 'SHOP_PHASE' ||
            phase === 'STAGE_SETTLE' ||
            Boolean(previewCells)
          }
        />
      )}

      {/* World-Space Floating Popups & Parabolic Coin/Spirit-Stone HUD Flight */}
      {!activeGachaTheater && (
        <JuiceFlyOverlay
          events={juiceEvents}
          comboHeat={comboHeat}
          onParticleArrive={handleJuiceParticleArrive}
          onEventComplete={handleJuiceEventComplete}
        />
      )}

      {/* Fullscreen 3D Gacha Theater Overlay (lazy-loaded only when theater opens) */}
      {activeGachaTheater && (
        <Suspense fallback={null}>
          <GachaTheaterOverlay
            uiState={theaterUiState}
            onBeginPull={(clientY) => controllerRef.current?.beginGachaPull(clientY)}
            onUpdatePull={(clientY) => controllerRef.current?.updateGachaPull(clientY)}
            onReleasePull={() => controllerRef.current?.releaseGachaPull()}
            onTriggerCrank={() => controllerRef.current?.triggerGachaCrank()}
            onFocusSlot={(idx) => controllerRef.current?.focusGachaShowcaseSlot(idx)}
            onSkip={() => controllerRef.current?.skipGachaTheater()}
          />
        </Suspense>
      )}

      {/* Handcrafted Modals managed inside ModalStackProvider */}
      <GameModalRoot />

      {/* DEV / ?debug=1 Debug Drawer, Layout Measurement Overlay & window.__qiGame bridge */}
      {isDebugEnabled && (
        <Suspense fallback={null}>
          <DebugOverlay
            open={debugDrawerOpen}
            onClose={() => setDebugDrawerOpen(false)}
            layoutDebug={anchors?.layoutDebug ?? null}
            showLayoutOverlay={showLayoutOverlay}
            onToggleLayoutOverlay={() => setShowLayoutOverlay((v) => !v)}
          />
        </Suspense>
      )}
    </main>
    </ModalStackProvider>
  );
}
