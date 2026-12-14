import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioManager } from './audio';
import { resolveStageBgm } from './audio/audioManager';
import { canFulfillOrder } from './engine';
import {
  DioramaGameController,
  type SceneAnchorsSnapshot,
} from './scene/DioramaGameController';
import { useGameStore } from './store/useGameStore';
import { CornerHud } from './ui/CornerHud';
import { DebugOverlay } from './ui/DebugOverlay';
import { WorldAnchorsOverlay } from './ui/WorldAnchorsOverlay';
import { DayGuideModal } from './ui/modals/DayGuideModal';
import { DialogueModal } from './ui/modals/DialogueModal';
import { GachaDressingModal } from './ui/modals/GachaDressingModal';
import { RecipeBookModal } from './ui/modals/RecipeBookModal';
import { SeasonSelectModal } from './ui/modals/SeasonSelectModal';
import { SeasonSummaryModal } from './ui/modals/SeasonSummaryModal';
import { ShopModal } from './ui/modals/ShopModal';
import { StageSettleModal } from './ui/modals/StageSettleModal';
import { StarterSelectModal } from './ui/modals/StarterSelectModal';
import { TitleShutterModal } from './ui/modals/TitleShutterModal';

export function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<DioramaGameController | null>(null);

  const [anchors, setAnchors] = useState<SceneAnchorsSnapshot | null>(null);
  const [hoveredJokerIndex, setHoveredJokerIndex] = useState<number | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [debugDrawerOpen, setDebugDrawerOpen] = useState(false);

  const isDebugEnabled = useMemo(() => {
    if (import.meta.env.DEV) return true;
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('debug') === '1';
    }
    return false;
  }, []);

  const phase = useGameStore((s) => s.phase);
  const day = useGameStore((s) => s.day);
  const board = useGameStore((s) => s.board);
  const rows = useGameStore((s) => s.rows);
  const cols = useGameStore((s) => s.cols);
  const starterId = useGameStore((s) => s.starterId);
  const orders = useGameStore((s) => s.orders);
  const jokers = useGameStore((s) => s.jokers);
  const maxJokerSlots = useGameStore((s) => s.maxJokerSlots);
  const lastMergeFx = useGameStore((s) => s.lastMergeFx);
  const iceSpreadAnim = useGameStore((s) => s.iceSpreadAnim);
  const inspectedTarget = useGameStore((s) => s.inspectedTarget);
  const hintPair = useGameStore((s) => s.hintPair);
  const selectedOrderId = useGameStore((s) => s.selectedOrderId);
  const showGachaDressing = useGameStore((s) => s.showGachaDressing);
  const characterLoadouts = useGameStore((s) => s.characterLoadouts);

  const previewCells = useMemo(() => {
    if (!selectedOrderId) return null;
    const ord = orders.find((o) => o.id === selectedOrderId);
    if (!ord || ord.errand) return null;
    const check = canFulfillOrder(board, ord);
    if (!check.canFulfill) return null;
    return check.matchedCells.map((c) => ({ row: c.row, col: c.col }));
  }, [selectedOrderId, orders, board]);

  const handleAnchorsUpdate = useCallback((next: SceneAnchorsSnapshot) => {
    setAnchors(next);
    if (isDebugEnabled && typeof window !== 'undefined') {
      (window as unknown as { __qiAnchors?: SceneAnchorsSnapshot }).__qiAnchors = next;
    }
  }, [isDebugEnabled]);

  // Hydrate persisted save & meta retention on mount
  useEffect(() => {
    useGameStore.getState().hydrateFromStorage();
  }, []);

  // Responsive UI scale factor (~1.0 on 390x844 mobile, ~1.15 on 1280x800, ~1.35-1.52 on 1080p-1440p)
  useEffect(() => {
    const updateUiScale = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const scale =
        w < 640
          ? 1
          : Math.min(1.55, Math.max(1.0, 0.85 + Math.min(w / 1920, h / 1080) * 0.5));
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
      onTapCell: (row, col) => useGameStore.getState().tapCell(row, col),
      onDropCell: (fr, fc, tr, tc) => useGameStore.getState().dropItem(fr, fc, tr, tc),
      onRecycleCell: (row, col) => useGameStore.getState().recycleItem(row, col),
      onSubmitOrder: (orderId, preferredCell) =>
        useGameStore.getState().submitOrder(orderId, preferredCell),
      onSelectOrder: (orderId) => {
        const s = useGameStore.getState();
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
            s.submitOrder(orderId);
            controllerRef.current?.triggerOrderDeliveryFx(orderId);
          } else {
            s.setSelectedOrderId(orderId);
          }
        } else {
          s.setSelectedOrderId(null);
        }
      },
      onStartDragging: (row, col) => useGameStore.getState().startDragging(row, col),
      onEndDragging: () => useGameStore.getState().endDragging(),
      onHoverOrder: (orderId) => useGameStore.getState().setDragHoveredOrderId(orderId),
      onReorderJokers: (fromIdx, toIdx) =>
        useGameStore.getState().reorderJokers(fromIdx, toIdx),
      onHoverJoker: (idx) => setHoveredJokerIndex(idx),
      onOpenGacha: () => useGameStore.getState().setShowGachaDressing(true, 'gacha'),
      onAnchorsUpdate: handleAnchorsUpdate,
      onWebGLFailed: () => setWebglFailed(true),
    });

    controllerRef.current = controller;

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, [handleAnchorsUpdate]);

  // Sync game state to 3D diorama scene
  useEffect(() => {
    controllerRef.current?.syncState({
      board,
      rows,
      cols,
      starterId,
      orders,
      jokers,
      maxJokerSlots,
      isFeverActive: phase === 'FEVER_ACTIVE',
      lastMergeFxId: lastMergeFx?.id ?? 0,
      lastMergeCoord: lastMergeFx ? { row: lastMergeFx.row, col: lastMergeFx.col } : null,
      inspectedCoord: inspectedTarget
        ? { row: inspectedTarget.row, col: inspectedTarget.col }
        : null,
      hintPair,
      previewCells,
      iceSpreadAnim,
      characterLoadouts,
      isInputLocked: Boolean(iceSpreadAnim),
    });
  }, [
    board,
    rows,
    cols,
    starterId,
    orders,
    jokers,
    maxJokerSlots,
    phase,
    lastMergeFx,
    iceSpreadAnim,
    inspectedTarget,
    hintPair,
    previewCells,
    characterLoadouts,
  ]);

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

  useEffect(() => {
    if (showGachaDressing) {
      audioManager.playBgm('bgm_gacha', 400);
      return;
    }
    if (phase === 'TITLE_LOCKED') {
      audioManager.duckBgm(false);
      audioManager.playBgm('bgm_title', 600);
    } else if (phase === 'STAGE_SETTLE') {
      audioManager.duckBgm(true);
    } else if (phase === 'FEVER_ACTIVE') {
      audioManager.duckBgm(false);
      audioManager.playBgm('bgm_fever_shaker', 300);
    } else {
      audioManager.duckBgm(false);
      audioManager.playBgm(resolveStageBgm(day), 500);
    }
  }, [phase, day, showGachaDressing]);

  return (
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
      <WorldAnchorsOverlay
        anchors={anchors}
        hoveredJokerIndex={hoveredJokerIndex}
        onOrderDelivered={(orderId) => controllerRef.current?.triggerOrderDeliveryFx(orderId)}
      />

      {/* Ultra-Minimal Floating Corner HUD */}
      <CornerHud
        isDebugEnabled={isDebugEnabled}
        onToggleDebug={() => setDebugDrawerOpen((v) => !v)}
      />

      {/* Handcrafted Papercraft Modals */}
      <TitleShutterModal />
      <SeasonSummaryModal />
      <SeasonSelectModal />
      <StarterSelectModal />
      <DialogueModal />
      <StageSettleModal />
      <ShopModal />
      <GachaDressingModal />
      <RecipeBookModal />
      <DayGuideModal />

      {/* DEV / ?debug=1 Debug Drawer & window.__qiGame bridge */}
      {isDebugEnabled && (
        <DebugOverlay open={debugDrawerOpen} onClose={() => setDebugDrawerOpen(false)} />
      )}
    </main>
  );
}
