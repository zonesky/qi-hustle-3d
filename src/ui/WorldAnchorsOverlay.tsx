import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DARK_RECIPES_BY_RESULT_ID,
  ICE_TUNING,
  ITEMS_BY_ID,
  JOKERS_BY_ID,
  LICENSE_AXIS_LABELS,
  OBSTACLE_GUIDE_BY_ID,
  SPAWNERS_BY_ID,
  TERRAIN_GUIDE_BY_ID,
  TOPPINGS_BY_ID,
  resolveLicenseModifiers,
} from '../data';
import {
  canFulfillOrder,
  countEmptyPlayableCells,
  estimateOrderScore,
  featureGate,
  findMergeGroupClusters,
  findValidMerges,
  formatCompactNumber,
  getComboMultiplier,
  getPlayableCells,
} from '../engine';
import type { SceneAnchorsSnapshot } from '../scene/DioramaGameController';
import { useGameStore } from '../store/useGameStore';
import type { GridCoord, NeighborhoodErrand } from '../types/board';
import { CraftIcon, PaperButton } from './kit';
import { OrderDeliveryPreviewOverlay } from './world/OrderDeliveryPreviewOverlay';
import { ShopPropSignposts } from './world/ShopPropSignposts';

const DAY1_ONBOARDING_STORAGE_KEY = 'qi_hustle_day1_onboarding_done_v1';

function readDay1OnboardingDone(): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(DAY1_ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDay1OnboardingDone(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(DAY1_ONBOARDING_STORAGE_KEY, '1');
    }
  } catch {
    // ignore restricted storage contexts
  }
}

/** Handcrafted faceted jade spirit-stone emblem matching CornerHud (ink #4A3525, zero pure black). */
function SpiritStoneGlyph({ className = 'h-3.5 w-3.5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className={className}>
      <polygon
        points="14,2 24,11 19,25 9,25 4,11"
        fill="#2E7D5B"
        stroke="#4A3525"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <polygon points="14,4 21,11 14,13 7,11" fill="#82D4B0" />
      <polygon points="14,13 21,11 18,23 14,23" fill="#25674B" />
    </svg>
  );
}

function RefreshInkGlyph({ className = 'h-3.5 w-3.5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M19.2 11.2A7.2 7.2 0 1 1 17 6.3M19.5 4.2V8.4H15.3"
        stroke="#4A3525"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function WarningInkGlyph({ className = 'h-3.5 w-3.5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M12 3.2L21.2 19.6H2.8L12 3.2Z"
        fill="#FFF3C4"
        stroke="#4A3525"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M12 9.2V13.8" stroke="#4A3525" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="12" cy="17" r="1.35" fill="#4A3525" />
    </svg>
  );
}

function ErrandKindGlyph({ kind }: { kind: NeighborhoodErrand['kind'] }) {
  if (kind === 'skip_merge') {
    return <CraftIcon assetKey="ui_rush_bolt" alt="" className="h-3.5 w-3.5 shrink-0" />;
  }
  if (kind === 'clear_obstacle') {
    return <CraftIcon assetKey="ui_fever_flame" alt="" className="h-3.5 w-3.5 shrink-0" />;
  }
  if (kind === 'keep_empty') {
    return <CraftIcon assetKey="ui_order_clip" alt="" className="h-3.5 w-3.5 shrink-0" />;
  }
  return <CraftIcon assetKey="ui_clipboard" alt="" className="h-3.5 w-3.5 shrink-0" />;
}

interface WorldAnchorsOverlayProps {
  anchors: SceneAnchorsSnapshot | null;
  hoveredJokerIndex: number | null;
  isDraggingTile?: boolean;
  onOrderDelivered?: (orderId: string) => void;
}

function AssetIcon({ assetKey, alt, className }: { assetKey: string; alt: string; className?: string }) {
  return <CraftIcon assetKey={assetKey} alt={alt} className={className ?? 'h-7 w-7 object-contain'} />;
}

export function WorldAnchorsOverlay({
  anchors,
  hoveredJokerIndex,
  isDraggingTile = false,
  onOrderDelivered,
}: WorldAnchorsOverlayProps) {
  const phase = useGameStore((s) => s.phase);
  const day = useGameStore((s) => s.day);
  const mainBoard = useGameStore((s) => s.board);
  const mainOrders = useGameStore((s) => s.orders);
  const mainJokers = useGameStore((s) => s.jokers);
  const racePhase = useGameStore((s) => s.racePhase);
  const race = useGameStore((s) => s.race);
  const showRaceModal = useGameStore((s) => s.showRaceModal);
  const seasonBand = useGameStore((s) => s.season.band);

  const isRacing = racePhase === 'racing' && Boolean(race.activeSession);
  const board = isRacing && race.activeSession ? race.activeSession.board : mainBoard;
  const orders = isRacing && race.activeSession ? race.activeSession.orders : mainOrders;
  const jokers = isRacing && race.activeSession ? race.activeSession.jokers : mainJokers;
  const recipeLevels = useGameStore((s) => s.recipeLevels);
  const starterId = useGameStore((s) => s.starterId);
  const licenseId = useGameStore((s) => s.licenseId);
  const bandAtDayStart = useGameStore((s) => s.bandAtDayStart);
  const showSeasonSelect = useGameStore((s) => s.showSeasonSelect);
  const showSeasonSummary = useGameStore((s) => s.showSeasonSummary);
  const showStarterSelect = useGameStore((s) => s.showStarterSelect);
  const orderRefreshesLeft = useGameStore((s) => s.orderRefreshesLeft);
  const stepsLeft = useGameStore((s) => s.stepsLeft);
  const teaBrickCharges = useGameStore((s) => s.teaBrickCharges);
  const comboCount = useGameStore((s) => s.comboCount);
  const unlockedUiFeatures = useGameStore((s) => s.unlockedUiFeatures);
  const inspectedTarget = useGameStore((s) => s.inspectedTarget);
  const lastMergeFx = useGameStore((s) => s.lastMergeFx);
  const iceSpreadAnim = useGameStore((s) => s.iceSpreadAnim);
  const lastActionToast = useGameStore((s) => s.lastActionToast);
  const softlockWarning = useGameStore((s) => s.softlockWarning);
  const dragHoveredOrderId = useGameStore((s) => s.dragHoveredOrderId);
  const selectedOrderId = useGameStore((s) => s.selectedOrderId);
  const gachaTickets = useGameStore((s) => s.gachaTickets);
  const leaderboardClaims = useGameStore((s) => s.leaderboard.claims);
  const activeRunMode = useGameStore((s) => s.activeRunMode);
  const showWeekendMarket = useGameStore((s) => s.showWeekendMarket);
  const clockRevision = useGameStore((s) => s.clockRevision);
  const ordersDeliveredThisStage = useGameStore((s) => s.ordersDeliveredThisStage);

  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      : false
  );
  const [onboardingDone, setOnboardingDone] = useState<boolean>(() => readDay1OnboardingDone());
  const [hasMergedDay1, setHasMergedDay1] = useState(false);
  const [hasDeliveredDay1, setHasDeliveredDay1] = useState(false);
  const [isIdleHintVisible, setIsIdleHintVisible] = useState(false);
  const [inspectedMobileOrderId, setInspectedMobileOrderId] = useState<string | null>(null);
  const onboardingIdleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (selectedOrderId || inspectedTarget) {
      setInspectedMobileOrderId(null);
    }
  }, [selectedOrderId, inspectedTarget]);

  useEffect(() => {
    if (inspectedMobileOrderId && !orders.some((o) => o.id === inspectedMobileOrderId)) {
      setInspectedMobileOrderId(null);
    }
  }, [inspectedMobileOrderId, orders]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const submitOrder = useGameStore((s) => s.submitOrder);
  const raceSubmitOrder = useGameStore((s) => s.raceSubmitOrder);
  const openRaceLobby = useGameStore((s) => s.openRaceLobby);
  const openLeaderboardModal = useGameStore((s) => s.openLeaderboardModal);
  const openWeekendMarket = useGameStore((s) => s.openWeekendMarket);
  const openEventCodex = useGameStore((s) => s.openEventCodex);
  const setShowGachaDressing = useGameStore((s) => s.setShowGachaDressing);
  void clockRevision;
  const refreshOrderSlot = useGameStore((s) => s.refreshOrderSlot);
  const triggerGroupMerge = useGameStore((s) => s.triggerGroupMerge);
  const drinkSpecialBrew = useGameStore((s) => s.drinkSpecialBrew);
  const clearInspection = useGameStore((s) => s.clearInspection);
  const setActionToast = useGameStore((s) => s.setActionToast);
  const setSelectedOrderId = useGameStore((s) => s.setSelectedOrderId);

  // Two-step interactive group-merge selection state
  const [groupSelectMode, setGroupSelectMode] = useState<{
    kind: '3_TO_1' | '5_TO_2';
    itemId: string;
    candidates: GridCoord[];
    selected: GridCoord[];
  } | null>(null);

  // Clear stale groupSelectMode if board changes
  useEffect(() => {
    setGroupSelectMode(null);
  }, [board]);

  // Auto-dismiss floating merge score popup after ~1.2s without ever resurrecting dismissed IDs
  const [visibleMergeFxId, setVisibleMergeFxId] = useState<number | null>(null);
  const lastShownMergeFxIdRef = useRef<number | null>(null);
  const mergeFxTimerRef = useRef<number | null>(null);
  const isPlayableBoardPhase =
    phase === 'IDLE' ||
    phase === 'DRAGGING' ||
    phase === 'RESOLVING_MERGE' ||
    phase === 'ENV_TICK' ||
    phase === 'FEVER_ACTIVE';

  useEffect(() => {
    if (!lastMergeFx) {
      if (mergeFxTimerRef.current !== null) {
        window.clearTimeout(mergeFxTimerRef.current);
        mergeFxTimerRef.current = null;
      }
      setVisibleMergeFxId(null);
      return;
    }
    if (lastMergeFx.id === lastShownMergeFxIdRef.current) {
      return;
    }
    lastShownMergeFxIdRef.current = lastMergeFx.id;
    if (!isPlayableBoardPhase) {
      setVisibleMergeFxId(null);
      return;
    }
    if (mergeFxTimerRef.current !== null) {
      window.clearTimeout(mergeFxTimerRef.current);
    }
    setVisibleMergeFxId(lastMergeFx.id);
    mergeFxTimerRef.current = window.setTimeout(() => {
      mergeFxTimerRef.current = null;
      setVisibleMergeFxId(null);
    }, 1200);
  }, [lastMergeFx, isPlayableBoardPhase]);

  useEffect(() => {
    if (!isPlayableBoardPhase) {
      if (mergeFxTimerRef.current !== null) {
        window.clearTimeout(mergeFxTimerRef.current);
        mergeFxTimerRef.current = null;
      }
      setVisibleMergeFxId(null);
    }
  }, [isPlayableBoardPhase]);

  useEffect(() => {
    if (mergeFxTimerRef.current !== null) {
      window.clearTimeout(mergeFxTimerRef.current);
      mergeFxTimerRef.current = null;
    }
    setVisibleMergeFxId(null);
  }, [day]);

  useEffect(() => {
    return () => {
      if (mergeFxTimerRef.current !== null) {
        window.clearTimeout(mergeFxTimerRef.current);
      }
    };
  }, []);

  // Auto-clear action toast
  useEffect(() => {
    if (!lastActionToast) return;
    const t = window.setTimeout(() => setActionToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [lastActionToast, setActionToast]);

  const groupMergeEnabled = unlockedUiFeatures.includes('group_merge_3_5');
  const clusters = useMemo(
    () => (groupMergeEnabled && phase === 'IDLE' ? findMergeGroupClusters(board) : []),
    [board, groupMergeEnabled, phase]
  );

  // Count available items on board for order progress
  const itemCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const cell of getPlayableCells(board)) {
      if (cell.obstacle === 'NONE' && !cell.isLocked && cell.itemId && !SPAWNERS_BY_ID[cell.itemId]) {
        map.set(cell.itemId, (map.get(cell.itemId) ?? 0) + 1);
      }
    }
    return map;
  }, [board]);

  const iceSpreadEnabled = featureGate(bandAtDayStart, 'iceSpread');
  const activeLicenseMods = resolveLicenseModifiers(licenseId, starterId);
  const isBoardPlayable =
    !showSeasonSelect &&
    !showSeasonSummary &&
    !showStarterSelect &&
    (phase === 'IDLE' || phase === 'DRAGGING' || phase === 'FEVER_ACTIVE');

  const previewInfo = useMemo(() => {
    if (!isBoardPlayable || !selectedOrderId) return null;
    const order = orders.find((o) => o.id === selectedOrderId && !o.errand);
    if (!order) return null;
    const check = canFulfillOrder(board, order);
    if (!check.canFulfill) return null;
    const estimate = estimateOrderScore({
      order,
      matchedCells: check.matchedCells,
      board,
      jokers,
      recipeLevels,
      starterId,
      licenseId,
      licenseModifiers: activeLicenseMods,
      stepsLeft,
      isFeverActive: phase === 'FEVER_ACTIVE',
      teaBrickActive: teaBrickCharges > 0,
      comboMult: getComboMultiplier(comboCount, jokers),
    });
    return {
      order,
      matchedCells: check.matchedCells,
      estimate,
    };
  }, [
    isBoardPlayable,
    selectedOrderId,
    orders,
    board,
    jokers,
    recipeLevels,
    starterId,
    licenseId,
    stepsLeft,
    phase,
    teaBrickCharges,
    comboCount,
  ]);

  // Track Day 1 first merge & first order delivery without modifying src/engine/*
  useEffect(() => {
    if (day === 1 && lastMergeFx) {
      setHasMergedDay1(true);
    }
  }, [day, lastMergeFx]);

  useEffect(() => {
    if (day === 1 && ordersDeliveredThisStage > 0) {
      setHasDeliveredDay1(true);
    }
  }, [day, ordersDeliveredThisStage]);

  useEffect(() => {
    if (!onboardingDone && hasMergedDay1 && hasDeliveredDay1) {
      setOnboardingDone(true);
      setIsIdleHintVisible(false);
      writeDay1OnboardingDone();
    }
  }, [onboardingDone, hasMergedDay1, hasDeliveredDay1]);

  const isDay1OnboardingEligible =
    day === 1 &&
    !onboardingDone &&
    isBoardPlayable &&
    !showWeekendMarket &&
    !isRacing &&
    activeRunMode !== 'weekend_cup' &&
    !previewInfo &&
    !groupSelectMode &&
    !inspectedTarget;

  useEffect(() => {
    const clearTimer = () => {
      if (onboardingIdleTimerRef.current !== null) {
        window.clearTimeout(onboardingIdleTimerRef.current);
        onboardingIdleTimerRef.current = null;
      }
    };

    if (!isDay1OnboardingEligible) {
      clearTimer();
      setIsIdleHintVisible(false);
      return;
    }

    const scheduleIdleShow = () => {
      clearTimer();
      onboardingIdleTimerRef.current = window.setTimeout(() => {
        onboardingIdleTimerRef.current = null;
        setIsIdleHintVisible(true);
      }, 2000);
    };

    // Hide immediately on any progress or pointer/keyboard interaction, then wait 2s of inactivity
    setIsIdleHintVisible(false);
    scheduleIdleShow();

    const handleInteract = () => {
      setIsIdleHintVisible(false);
      scheduleIdleShow();
    };

    window.addEventListener('pointerdown', handleInteract, { passive: true, capture: true });
    window.addEventListener('keydown', handleInteract, { passive: true, capture: true });

    return () => {
      clearTimer();
      window.removeEventListener('pointerdown', handleInteract, { capture: true });
      window.removeEventListener('keydown', handleInteract, { capture: true });
    };
  }, [isDay1OnboardingEligible, board, orders, selectedOrderId]);

  const day1OnboardingGuide = useMemo(() => {
    if (!isDay1OnboardingEligible || !isIdleHintVisible || !anchors) return null;

    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const isMobileViewport = anchors.isPortrait || vw < 768;
    const boboWaistY = anchors.layoutDebug?.anchors.boboWaist?.y;
    const visibleOrders = orders
      .slice(0, 3)
      .map((order) => ({ order, pos: anchors.orders[order.id] }))
      .filter(
        (entry): entry is { order: (typeof orders)[number]; pos: { x: number; y: number; visible: boolean } } =>
          Boolean(entry.pos && entry.pos.visible)
      );
    const sortedVisibleOrders = isMobileViewport
      ? [...visibleOrders].sort((a, b) => a.pos.x - b.pos.x)
      : visibleOrders;
    const mobileLaneCount = Math.max(1, sortedVisibleOrders.length);

    // Step 3: Deliverable order exists (guide player to tap or drag to deliver)
    if (!hasDeliveredDay1) {
      const boardCorners = anchors.layoutDebug?.anchors.boardCorners;
      const boardMinY = boardCorners ? Math.min(boardCorners[0].y, boardCorners[1].y) : null;
      const railBottomY =
        isMobileViewport && boardMinY !== null
          ? Math.max(boboWaistY !== undefined ? Math.round(boboWaistY + 62) : 168, Math.round(boardMinY - 6))
          : boboWaistY !== undefined
            ? Math.round(boboWaistY + 68)
            : 180;
      for (let laneIdx = 0; laneIdx < sortedVisibleOrders.length; laneIdx++) {
        const { order, pos } = sortedVisibleOrders[laneIdx];
        if (order.errand) continue;
        if (canFulfillOrder(board, order).canFulfill) {
          const ringX = isMobileViewport
            ? Math.round(8 + ((vw - 16) / mobileLaneCount) * (laneIdx + 0.5))
            : Math.max(58, Math.min(vw - 58, pos.x));
          const ringY = isMobileViewport
            ? Math.round(railBottomY - 34)
            : Math.max(96, Math.round(pos.y - 36));
          return {
            step: 3 as const,
            message: '點單或拖給客人完成第一筆交單！',
            rings: [{ x: ringX, y: ringY, size: isMobileViewport ? 72 : 84 }],
            labelX: ringX,
            labelY: isMobileViewport ? ringY + 64 : Math.max(66, ringY - 56),
          };
        }
      }
    }

    // Step 2: Mergeable pair exists (guide player to drag two matching drinks to merge)
    const validMerges = findValidMerges(board);
    const preferredPair = validMerges.find((m) => !m.isDarkCuisine) ?? validMerges[0];
    if (preferredPair) {
      const fromPos = anchors.cells[`${preferredPair.from.row},${preferredPair.from.col}`];
      const toPos = anchors.cells[`${preferredPair.to.row},${preferredPair.to.col}`];
      if (fromPos?.visible && toPos?.visible) {
        const ringSize = Math.max(46, Math.min(68, Math.round((anchors.cellPx || 56) * 0.92)));
        const midX = Math.round((fromPos.x + toPos.x) / 2);
        const topY = Math.round(Math.min(fromPos.y, toPos.y) - ringSize * 0.72);
        return {
          step: 2 as const,
          message: '拖曳兩杯同階飲品合成升級！',
          rings: [
            { x: Math.round(fromPos.x), y: Math.round(fromPos.y), size: ringSize },
            { x: Math.round(toPos.x), y: Math.round(toPos.y), size: ringSize },
          ],
          labelX: midX,
          labelY: topY,
        };
      }
    }

    // Step 1: No mergeable pair yet — point to the tea cauldron / generator
    const spawnerCells = getPlayableCells(board).filter(
      (c) => c.obstacle === 'NONE' && !c.isLocked && c.itemId && Boolean(SPAWNERS_BY_ID[c.itemId])
    );
    const primarySpawner =
      spawnerCells.find((c) => c.itemId?.includes('tea')) ?? spawnerCells[0] ?? null;
    if (primarySpawner) {
      const pos = anchors.cells[`${primarySpawner.row},${primarySpawner.col}`];
      if (pos?.visible) {
        const ringSize = Math.max(48, Math.min(70, Math.round((anchors.cellPx || 56) * 0.96)));
        // On portrait mobile, place top-row spawner hints below the ring so they never overlap the Order Rail
        const placeBelow = isMobileViewport && primarySpawner.row <= 1;
        return {
          step: 1 as const,
          message: '點茶爐出料，泡出第一杯手搖！',
          rings: [{ x: Math.round(pos.x), y: Math.round(pos.y), size: ringSize }],
          labelX: Math.round(pos.x),
          labelY: Math.round(placeBelow ? pos.y + ringSize * 0.85 : pos.y - ringSize * 0.78),
        };
      }
    }

    return null;
  }, [isDay1OnboardingEligible, isIdleHintVisible, anchors, orders, board, hasDeliveredDay1]);

  if (!anchors) return null;

  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden">
      {/* 1. Customer Head-Mounted Order Bubbles (hidden during Weekend Market closure, R5b) */}
      {isBoardPlayable && !showWeekendMarket &&
        (() => {
          const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
          const isMobileViewport = anchors.isPortrait || vw < 768;
          const visibleOrders = orders
            .slice(0, 3)
            .map((order) => ({ order, pos: anchors.orders[order.id] }))
            .filter(
              (entry): entry is { order: (typeof orders)[number]; pos: { x: number; y: number; visible: boolean } } =>
                Boolean(entry.pos && entry.pos.visible)
            );
          const sortedVisible = [...visibleOrders].sort((a, b) => a.pos.x - b.pos.x);
          const mobileLaneCount = Math.max(1, sortedVisible.length);
          const mobileLaneWidth = isMobileViewport
            ? Math.floor((vw - 16 - (mobileLaneCount - 1) * 6) / mobileLaneCount)
            : 0;
          // On portrait mobile:
          // Dock all order slips as a crisp, equal-width horizontal Order Rail cleanly right above
          // the 3D board's top edge (reclaiming the collapsed 3D joker shelf space) so Bobo's head,
          // face, and hat behind the counter remain 100% unobstructed and taps never collide.
          const boboWaistY = anchors.layoutDebug?.anchors.boboWaist?.y;
          const boboHeadX = anchors.layoutDebug?.anchors.boboHead?.x ?? vw * 0.24;
          const boardCorners = anchors.layoutDebug?.anchors.boardCorners;
          const boardMinY = boardCorners ? Math.min(boardCorners[0].y, boardCorners[1].y) : null;
          const mobileRailBottomY =
            boardMinY !== null
              ? Math.max(
                  boboWaistY !== undefined ? Math.round(boboWaistY + 62) : 168,
                  Math.round(boardMinY - 6)
                )
              : boboWaistY !== undefined
                ? Math.round(boboWaistY + 66)
                : 210;

          // On narrow desktop viewports (e.g. 1024x768), ensure adjacent order slips (including wider
          // weekend limited orders) keep >= 136px center-to-center separation without colliding with Bobo.
          const desktopXs: number[] = [];
          if (!isMobileViewport) {
            const minDesktopGap = vw < 1280 ? 136 : 0;
            for (let i = 0; i < sortedVisible.length; i++) {
              let x = Math.max(58, Math.min(vw - 74, sortedVisible[i].pos.x));
              if (minDesktopGap > 0) {
                if (i === 0) {
                  x = Math.max(x, Math.round(boboHeadX + 92));
                } else {
                  x = Math.max(x, desktopXs[i - 1] + minDesktopGap);
                }
              }
              desktopXs.push(Math.min(vw - 74, x));
            }
          }

          return sortedVisible.map(({ order, pos }, laneIdx) => {
            const clampedX = isMobileViewport
              ? Math.round(8 + laneIdx * (mobileLaneWidth + 6) + mobileLaneWidth / 2)
              : desktopXs[laneIdx] ?? Math.max(58, Math.min(vw - 58, pos.x));
            const anchorStyle = isMobileViewport
              ? {
                  left: `${clampedX}px`,
                  top: `${mobileRailBottomY}px`,
                  transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
                  transformOrigin: 'bottom center',
                  width: `${Math.max(96, mobileLaneWidth)}px`,
                }
              : {
                  left: `${clampedX}px`,
                  top: `${pos.y}px`,
                  transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
                  transformOrigin: 'bottom center',
                };

            // Neighborhood Errand Wooden Plaque (木籤) at Bounty Customer Anchor
            if (order.errand) {
              const errand = order.errand;
              const rewardLabel =
                errand.rewardGold > 0
                  ? `+${errand.rewardGold} 金`
                  : `+${errand.rewardScore} 靈石`;
              return (
                <div
                  key={order.id}
                  style={{
                    ...anchorStyle,
                    fontFamily: "'Noto Sans TC', sans-serif",
                  }}
                  className={`pointer-events-none absolute ${isMobileViewport ? 'w-auto' : 'w-max'}`}
                >
                  <div
                    data-testid={`order-bubble-${order.id}`}
                    data-errand-kind={errand.kind}
                    data-errand-progress={`${errand.progress}/${errand.target}`}
                    onClick={() => {
                      if (selectedOrderId) setSelectedOrderId(null);
                      if (isMobileViewport) {
                        setInspectedMobileOrderId((prev) => (prev === order.id ? null : order.id));
                      }
                    }}
                    className="pointer-events-auto relative flex min-h-[54px] w-full max-w-full cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-[#4A3525] bg-[#E9CC9F] px-1.5 py-1 text-xs text-[#4A3525] shadow-[0_3px_0_#4A3525] sm:px-2.5 sm:py-1.5 sm:text-sm"
                  >
                    {/* Red hanging cord knot accent */}
                    <span className="absolute -top-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full border border-[#4A3525] bg-[#C84B31]" />
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      <ErrandKindGlyph kind={errand.kind} />
                      <span className="truncate text-xs font-black tracking-tight sm:text-sm">{errand.title}</span>
                      <span
                        data-testid={`errand-progress-${errand.kind}`}
                        className="rounded-full border border-[#4A3525] bg-[#FFF8EE] px-1 py-0.5 text-xs font-black leading-none text-[#4A3525] tabular-nums sm:px-1.5 sm:text-[13px]"
                      >
                        {errand.progress}/{errand.target}
                      </span>
                    </div>
                    {!isMobileViewport && (
                      <div className="max-w-[164px] text-center text-[13px] font-bold leading-tight text-[#4A3525]">
                        {errand.prompt}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      <span className="inline-flex items-center gap-0.5 rounded-full border border-[#4A3525]/80 bg-[#FFF3C4] px-1.5 py-0.5 text-xs font-black leading-none text-[#4A3525] tabular-nums sm:text-[13px]">
                        {errand.rewardGold > 0 ? (
                          <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <SpiritStoneGlyph className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{rewardLabel}</span>
                      </span>
                      {!isMobileViewport && orderRefreshesLeft > 0 && phase === 'IDLE' && (
                        <span
                          role="button"
                          tabIndex={0}
                          data-testid={`order-refresh-${order.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            refreshOrderSlot(order.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              refreshOrderSlot(order.id);
                            }
                          }}
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#A8D8EA] px-1.5 py-0.5 text-xs font-black text-[#4A3525] tabular-nums"
                        >
                          <RefreshInkGlyph className="h-3 w-3 shrink-0" />
                          <span>{orderRefreshesLeft}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            const fulfillCheck = canFulfillOrder(board, order);
            const ready = fulfillCheck.canFulfill;
            const isDragHover = dragHoveredOrderId === order.id;
            const isPreviewSelected = selectedOrderId === order.id && ready;
            const isRushUrgent = order.rushStepsLeft !== undefined && order.rushStepsLeft <= 3;

            const est = estimateOrderScore({
              order,
              matchedCells: fulfillCheck.matchedCells,
              board,
              jokers,
              recipeLevels,
              starterId,
              licenseId,
              licenseModifiers: activeLicenseMods,
              stepsLeft,
              isFeverActive: phase === 'FEVER_ACTIVE',
              teaBrickActive: teaBrickCharges > 0,
              comboMult: getComboMultiplier(comboCount, jokers),
            });

            const wishTopping = order.preferredTopping ? TOPPINGS_BY_ID[order.preferredTopping] : null;
            const orderAriaLabel = `${order.requirements
              .map((req) => `${ITEMS_BY_ID[req.itemId]?.name ?? '飲品'} ${Math.min(req.count, itemCounts.get(req.itemId) ?? 0)}/${req.count}`)
              .join('、')}${ready ? '，可立即蓋章交單' : ''}${
              order.rushStepsLeft !== undefined ? `，急單剩餘${order.rushStepsLeft}步` : ''
            }`;

            return (
              <div
                key={order.id}
                style={anchorStyle}
                className={`pointer-events-none absolute ${isMobileViewport ? 'w-auto' : 'w-max'}`}
              >
                <button
                  type="button"
                  data-testid={`order-bubble-${order.id}`}
                  data-preview-active={isPreviewSelected ? 'true' : 'false'}
                  data-ready={ready ? 'true' : 'false'}
                  aria-label={orderAriaLabel}
                  onClick={() => {
                    if (isRacing) {
                      if (ready) {
                        raceSubmitOrder(order.id);
                        onOrderDelivered?.(order.id);
                      }
                      return;
                    }
                    if (ready && !iceSpreadAnim) {
                      setInspectedMobileOrderId(null);
                      if (selectedOrderId === order.id) {
                        submitOrder(order.id);
                        if (day === 1) setHasDeliveredDay1(true);
                        onOrderDelivered?.(order.id);
                      } else {
                        setSelectedOrderId(order.id);
                      }
                    } else {
                      if (selectedOrderId) setSelectedOrderId(null);
                      if (isMobileViewport) {
                        setInspectedMobileOrderId((prev) => (prev === order.id ? null : order.id));
                      }
                    }
                  }}
                  className={`craft-order-slip pointer-events-auto relative flex min-h-[54px] w-full max-w-full flex-col items-center justify-center gap-0.5 px-1.5 py-1 text-[13px] text-[#4A3525] transition-transform sm:min-h-[44px] sm:w-auto sm:px-2.5 sm:py-1.5 sm:text-sm 2xl:px-3 2xl:py-2 ${
                    isPreviewSelected
                      ? 'craft-order-slip-ready scale-[1.03] cursor-pointer bg-[#FFEAC2] ring-2 ring-[#F4C453]'
                      : ready
                      ? 'craft-order-slip-ready cursor-pointer bg-[#FFF5D4] ring-2 ring-[#F4C453]/85'
                      : isDragHover
                      ? 'scale-[1.03] ring-2 ring-[#E8A838]'
                      : isMobileViewport
                      ? 'cursor-pointer'
                      : 'cursor-default'
                  }`}
                >
                  <div className="flex flex-col items-start gap-0.5 2xl:flex-row 2xl:flex-wrap 2xl:items-center 2xl:justify-center 2xl:gap-1.5">
                    {order.limitedOrder && (
                      <div className="flex w-full flex-wrap items-center justify-center gap-0.5 sm:gap-1">
                        <span
                          data-testid="limited-order-badge"
                          className="rounded-full border border-[#4A3525] bg-[#F7A072] px-1.5 py-0.5 text-xs leading-none font-black text-[#4A3525]"
                        >
                          {isMobileViewport ? '限定' : '活動限定'}
                        </span>
                        {order.limitedOrder.blackMarketBoosted && (
                          <span className="rounded-full border border-[#4A3525] bg-[#E5D4F0] px-1.5 py-0.5 text-xs leading-none font-black text-[#4A3525]">
                            黑市×2
                          </span>
                        )}
                        {isMobileViewport && wishTopping && (
                          <span
                            title={wishTopping.shortLabel}
                            className="inline-flex items-center gap-0.5 rounded-full border border-[#7A4E2D]/60 bg-[#EFE2CF] px-1 py-0.5 text-xs leading-none font-black text-[#4A3525]"
                          >
                            <span
                              className="h-2 w-2 shrink-0 rounded-full border border-[#4A3525]/70"
                              style={{ backgroundColor: wishTopping.colorHex }}
                              aria-hidden="true"
                            />
                            <span>{wishTopping.name}</span>
                          </span>
                        )}
                      </div>
                    )}
                    {order.requirements.map((req, rIdx) => {
                      const reqItem = ITEMS_BY_ID[req.itemId];
                      const haveCount = Math.min(req.count, itemCounts.get(req.itemId) ?? 0);
                      const reqMet = haveCount >= req.count;
                      return (
                        <div key={`${req.itemId}-${rIdx}`} className="flex items-center gap-1">
                          {reqItem && (
                            <AssetIcon
                              assetKey={reqItem.assetKey}
                              alt={reqItem.name}
                              className="h-5 w-5 shrink-0 object-contain sm:h-7 sm:w-7 2xl:h-8 2xl:w-8"
                            />
                          )}
                          <div className="flex min-w-0 flex-col items-start leading-tight">
                            <span className="max-w-[70px] truncate text-[13px] font-black text-[#4A3525] sm:max-w-[92px] sm:text-sm 2xl:max-w-[104px]">
                              {reqItem?.shortLabel ?? reqItem?.name ?? '飲品'}
                            </span>
                            <span className="flex items-center gap-0.5 whitespace-nowrap text-[13px] font-black tabular-nums text-[#4A3525] sm:gap-1 sm:text-sm">
                              <span className={reqMet ? 'text-[#285A47]' : 'text-[#4A3525]'}>
                                {reqMet ? `✓${haveCount}/${req.count}` : `${haveCount}/${req.count}`}
                              </span>
                              {rIdx === 0 && (
                                <>
                                  <SpiritStoneGlyph className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
                                  <span>{formatCompactNumber(est.minScore)}</span>
                                </>
                              )}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {((wishTopping && !(isMobileViewport && order.limitedOrder)) ||
                    order.rushStepsLeft !== undefined ||
                    ready ||
                    (!isMobileViewport && orderRefreshesLeft > 0)) && (
                    <div className="flex flex-wrap items-center justify-center gap-0.5 text-xs font-black sm:gap-1 sm:text-[13px]">
                      {wishTopping && !(isMobileViewport && order.limitedOrder) && (
                        <span
                          title={wishTopping.shortLabel}
                          className="inline-flex items-center gap-1 rounded-full border border-[#7A4E2D]/60 bg-[#EFE2CF] px-1.5 py-0.5 text-xs leading-none font-black text-[#4A3525]"
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full border border-[#4A3525]/70"
                            style={{ backgroundColor: wishTopping.colorHex }}
                            aria-hidden="true"
                          />
                          <span>+{wishTopping.name}</span>
                        </span>
                      )}
                      {order.rushStepsLeft !== undefined && (
                        <span
                          data-testid={`order-rush-badge-${order.id}`}
                          className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-full px-1 py-0.5 text-xs leading-none font-black text-[#4A3525] tabular-nums sm:px-1.5 sm:text-[13px] ${
                            isRushUrgent
                              ? 'border-2 border-[#A83021] bg-[#F7A072]'
                              : 'border border-[#4A3525] bg-[#FCE1B6]'
                          }`}
                        >
                          <CraftIcon assetKey="ui_rush_bolt" alt="急單" className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
                          <span>{isMobileViewport ? `${order.rushStepsLeft}步` : `急 ${order.rushStepsLeft}步`}</span>
                        </span>
                      )}
                      {ready && (
                        <span
                          data-testid={`order-ready-badge-${order.id}`}
                          className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-[#7B2216] bg-[#C83E2B] px-1.5 py-0.5 text-xs leading-none font-black text-[#FFF8EE] shadow-[0_1px_0_#7B2216] sm:text-[13px]"
                        >
                          <CraftIcon assetKey="ui_stamp_deliver" alt="" className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
                          <span>{isPreviewSelected ? '✓再點' : '✓交單'}</span>
                        </span>
                      )}
                      {!isMobileViewport && orderRefreshesLeft > 0 && phase === 'IDLE' && (
                        <span
                          role="button"
                          tabIndex={0}
                          data-testid={`order-refresh-${order.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            refreshOrderSlot(order.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              refreshOrderSlot(order.id);
                            }
                          }}
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#A8D8EA] px-1.5 py-0.5 text-xs font-black text-[#4A3525] tabular-nums"
                        >
                          <RefreshInkGlyph className="h-3 w-3 shrink-0" />
                          <span>{orderRefreshesLeft}</span>
                        </span>
                      )}
                    </div>
                  )}
                </button>
              </div>
            );
          });
        })()}

      {/* 1b & 1c. 3D Physical Shopfront Signposts (Gacha Machine + Race Notice Board / Leaderboard / Weekend Cup) */}
      <ShopPropSignposts
        anchors={anchors}
        isBoardPlayable={isBoardPlayable}
        showWeekendMarket={showWeekendMarket}
        activeRunMode={activeRunMode}
        racePhase={racePhase}
        showRaceModal={showRaceModal}
        race={race}
        seasonBand={seasonBand}
        gachaTickets={gachaTickets}
        leaderboardClaims={leaderboardClaims}
        onOpenGacha={() => setShowGachaDressing(true, 'gacha')}
        onOpenWeekendMarket={openWeekendMarket}
        onOpenEventCodex={openEventCodex}
        onOpenRaceLobby={openRaceLobby}
        onOpenLeaderboard={() => openLeaderboardModal('season')}
      />

      {/* 2. 3D Recycle Bin Floating Tag + Phase 2 License Edge Wooden Tags (non-blocking, outside board center) */}
      {isBoardPlayable && !showWeekendMarket && anchors.recycleBin.visible && (() => {
        const activeMods = resolveLicenseModifiers(licenseId, starterId);
        const recycleGoldLabel = 1 + (activeMods.recycleCoinBonus ?? 0);
        const emptyCellCount = countEmptyPlayableCells(board);
        const isSkipActive = Boolean(
          activeMods.skipMergeMinCombo !== undefined && comboCount >= activeMods.skipMergeMinCombo
        );
        const isTidyCrowded = Boolean(
          activeMods.crowdedEmptyThreshold !== undefined &&
            activeMods.crowdedDeliveryMult !== undefined &&
            emptyCellCount < activeMods.crowdedEmptyThreshold
        );
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
        const isCompactMobile = anchors.isPortrait || vw < 768;
        const boardCorners = anchors.layoutDebug?.anchors.boardCorners;
        const boardMaxX = boardCorners ? Math.max(boardCorners[1].x, boardCorners[2].x) : null;
        const boardMaxY = boardCorners ? Math.max(boardCorners[2].y, boardCorners[3].y) : null;
        const recycleEdgePad = isCompactMobile ? 66 : 58;
        const minDesktopClearX = !isCompactMobile && boardMaxX !== null ? Math.round(boardMaxX + 54) : recycleEdgePad;
        const clampedX = Math.max(
          Math.min(minDesktopClearX, vw - recycleEdgePad),
          Math.min(anchors.recycleBin.x, vw - recycleEdgePad)
        );
        // On portrait mobile, keep cleanly above the Hinoki Bottom Thumb Dock (and yield to the magnetic recycle tray during drag).
        const minMobileClearY = isCompactMobile && boardMaxY !== null ? Math.round(boardMaxY - 4) : anchors.recycleBin.y;
        const clampedY = Math.min(
          vh - (isCompactMobile ? 116 : 40),
          Math.max(anchors.recycleBin.y, minMobileClearY)
        );
        return (
          <>
            {isSkipActive && (
              <div
                data-testid="skip-active-badge"
                style={{
                  left: `${clampedX}px`,
                  top: `${Math.max(76, clampedY - 46)}px`,
                  transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
                  transformOrigin: 'bottom center',
                }}
                className="pointer-events-none absolute z-20 flex items-center gap-1 whitespace-nowrap rounded-xl border-2 border-[#4A3525] bg-[#FFE0B5] px-2.5 py-0.5 text-[13px] font-black text-[#4A3525] shadow-[0_2px_0_#4A3525]"
              >
                <CraftIcon assetKey="ui_rush_bolt" alt="" className="h-3.5 w-3.5 shrink-0" />
                <span>跳階中 +2 階</span>
              </div>
            )}

            {isTidyCrowded && (
              <div
                data-testid="tidy-crowded-badge"
                style={{
                  left: `${clampedX}px`,
                  top: `${Math.max(76, clampedY - 46)}px`,
                  transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
                  transformOrigin: 'bottom center',
                }}
                className="pointer-events-none absolute z-20 flex items-center gap-1 whitespace-nowrap rounded-xl border-2 border-[#4A3525] bg-[#FCEAE2] px-2.5 py-0.5 text-[13px] font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525]"
              >
                <WarningInkGlyph className="h-3.5 w-3.5 shrink-0" />
                <span>盤面太擠 ×{activeMods.crowdedDeliveryMult}</span>
              </div>
            )}

            {!(isCompactMobile && isDraggingTile) && (
              <div
                data-testid="recycle-bin-label"
                style={{
                  left: `${clampedX}px`,
                  top: `${clampedY}px`,
                  transform: 'translate(-50%, 2px) scale(var(--ui-scale))',
                  transformOrigin: 'top center',
                }}
                className="craft-wood-tag absolute flex items-center gap-1 whitespace-nowrap px-2.5 py-0.5 text-[13px] font-black tabular-nums xl:px-3 xl:py-1 xl:text-sm"
              >
                <span>回收 +{recycleGoldLabel}</span>
                <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5 shrink-0 xl:h-4 xl:w-4" />
              </div>
            )}
          </>
        );
      })()}

      {/* 2b. Blocked Corridor Floating Pill */}
      {isBoardPlayable && anchors.blockedHint && anchors.blockedHint.visible && (
        <div
          data-testid="blocked-corridor-pill"
          style={{
            left: `${anchors.blockedHint.x}px`,
            top: `${anchors.blockedHint.y}px`,
            transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
            transformOrigin: 'bottom center',
          }}
          className="absolute flex items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#E8483C] px-2.5 py-0.5 text-xs font-black text-[#FFF8EE] shadow-[0_3px_0_#4A3525]"
        >
          <span>✕ 通道受阻</span>
        </div>
      )}

      {/* 3. Cell Toppings & Terrain Cooldown Micro-Badges */}
      {isBoardPlayable &&
        board.map((row, r) =>
          row.map((cell, c) => {
            if (cell.terrain === 'VOID') return null;
            const pos = anchors.cells[`${r},${c}`];
            if (!pos || !pos.visible) return null;
            const hasToppings = cell.toppings && cell.toppings.length > 0;
            const hasCooldown = (cell.terrainCooldown ?? 0) > 0;
            if (!hasToppings && !hasCooldown) return null;

            return (
              <div
                key={`badge-${r}-${c}`}
                style={{
                  left: `${pos.x}px`,
                  top: `${pos.y}px`,
                  transform: 'translate(-50%, -125%) scale(var(--ui-scale))',
                  transformOrigin: 'bottom center',
                }}
                className="absolute flex items-center gap-0.5"
              >
                {cell.toppings?.map((tId, idx) => {
                  const topping = TOPPINGS_BY_ID[tId];
                  if (!topping) return null;
                  return (
                    <span
                      key={`${tId}-${idx}`}
                      title={topping.shortLabel}
                      className="inline-flex items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#FFF8EE] px-1.5 py-0.5 text-xs leading-none font-black text-[#4A3525] shadow-[0_1px_0_#4A3525]"
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: topping.colorHex }}
                        aria-hidden="true"
                      />
                      <span>{topping.name}</span>
                    </span>
                  );
                })}
                {hasCooldown && (
                  <span className="rounded-full border border-[#4A3525] bg-[#E8D5BE] px-1.5 text-xs font-bold tabular-nums text-[#4A3525]">
                    {cell.terrainCooldown}
                  </span>
                )}
              </div>
            );
          })
        )}

      {/* 4. Group Merge Floating Pills (✨ 3合1 / ✨ 5合2) */}
      {!groupSelectMode &&
        clusters.map((cluster) => {
          const pos = anchors.cells[`${cluster.anchor.row},${cluster.anchor.col}`];
          if (!pos || !pos.visible) return null;

          return (
            <div
              key={`cluster-${cluster.anchor.row}-${cluster.anchor.col}`}
              style={{
                left: `${pos.x}px`,
                top: `${pos.y}px`,
                transform: 'translate(-50%, -155%) scale(var(--ui-scale))',
                transformOrigin: 'bottom center',
              }}
              className="pointer-events-auto absolute flex items-center gap-1"
            >
              <button
                type="button"
                onClick={() => {
                  triggerGroupMerge(cluster.anchor.row, cluster.anchor.col, '3_TO_1');
                }}
                className="rounded-full border-2 border-[#4A3525] bg-[#FFF3C4] px-2.5 py-0.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:scale-105"
              >
                ✨ 3合1
              </button>
              {cluster.size >= 5 && (
                <button
                  type="button"
                  onClick={() => {
                    setGroupSelectMode({
                      kind: '5_TO_2',
                      itemId: cluster.itemId,
                      candidates: cluster.cells,
                      selected: cluster.consumedCells5,
                    });
                  }}
                  className="rounded-full border-2 border-[#4A3525] bg-[#F4B942] px-2.5 py-0.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:scale-105"
                >
                  ✨ 5合2
                </button>
              )}
            </div>
          );
        })}

      {/* Two-step Interactive Group-Merge Selection Highlights */}
      {groupSelectMode && (
        <>
          {groupSelectMode.candidates.map((coord) => {
            const pos = anchors.cells[`${coord.row},${coord.col}`];
            if (!pos || !pos.visible) return null;
            const selIdx = groupSelectMode.selected.findIndex(
              (s) => s.row === coord.row && s.col === coord.col
            );
            const isSelected = selIdx >= 0;
            return (
              <button
                key={`gsel-${coord.row}-${coord.col}`}
                type="button"
                onClick={() => {
                  setGroupSelectMode((prev) => {
                    if (!prev) return null;
                    const exists = prev.selected.some(
                      (s) => s.row === coord.row && s.col === coord.col
                    );
                    if (exists) {
                      return {
                        ...prev,
                        selected: prev.selected.filter(
                          (s) => !(s.row === coord.row && s.col === coord.col)
                        ),
                      };
                    }
                    const limit = prev.kind === '5_TO_2' ? 5 : 3;
                    if (prev.selected.length >= limit) return prev;
                    return { ...prev, selected: [...prev.selected, coord] };
                  });
                }}
                style={{
                  left: `${pos.x}px`,
                  top: `${pos.y}px`,
                  transform: 'translate(-50%, -120%) scale(var(--ui-scale))',
                  transformOrigin: 'bottom center',
                }}
                className={`pointer-events-auto absolute rounded-full border-2 border-[#4A3525] px-2 py-0.5 text-xs font-black ${
                  isSelected
                    ? selIdx === 0
                      ? 'bg-[#E85D4A] text-[#FFF8EE]'
                      : 'bg-[#F4B942] text-[#4A3525]'
                    : 'bg-[#FFF8EE] text-[#4A3525]'
                }`}
              >
                {isSelected ? (selIdx === 0 ? '★1' : `✓${selIdx + 1}`) : '選取'}
              </button>
            );
          })}
          <div
            style={{ transform: 'translateX(-50%) scale(var(--ui-scale))', transformOrigin: 'bottom center' }}
            className="pointer-events-auto fixed bottom-6 left-1/2 flex items-center gap-2 rounded-full border-2 border-[#4A3525] bg-[#FFF8EE] px-4 py-2 shadow-[0_4px_0_#4A3525]"
          >
            <span className="text-xs font-bold text-[#4A3525]">
              已選 {groupSelectMode.selected.length}/{groupSelectMode.kind === '5_TO_2' ? 5 : 3}
            </span>
            <button
              type="button"
              disabled={
                groupSelectMode.selected.length !== (groupSelectMode.kind === '5_TO_2' ? 5 : 3)
              }
              onClick={() => {
                const anchor = groupSelectMode.selected[0];
                if (anchor) {
                  triggerGroupMerge(
                    anchor.row,
                    anchor.col,
                    groupSelectMode.kind,
                    groupSelectMode.selected
                  );
                }
                setGroupSelectMode(null);
              }}
              className="rounded-full border border-[#4A3525] bg-[#8CD790] px-3 py-1 text-xs font-black text-[#4A3525] disabled:opacity-45"
            >
              確認合成
            </button>
            <button
              type="button"
              onClick={() => setGroupSelectMode(null)}
              className="rounded-full border border-[#4A3525] bg-[#E8D5BE] px-3 py-1 text-xs font-bold text-[#4A3525]"
            >
              取消
            </button>
          </div>
        </>
      )}

      {/* 5. Inspected Item / Obstacle Compact Floating Chip */}
      {/* 4b. 3D-Anchored Ice Countdown Paper Tags (hung at cell top-right corner, >=12px, <=25% item coverage, #4A3525 outline) */}
      {isBoardPlayable &&
        iceSpreadEnabled &&
        board.map((rowCells, r) =>
          rowCells.map((cell, c) => {
            if (cell.terrain === 'VOID' || cell.obstacle !== 'ICE') return null;
            const pos = anchors.cells[`${r},${c}`];
            if (!pos || !pos.visible) return null;
            const countdown = cell.iceCountdown ?? ICE_TUNING.iceSpreadSteps;
            const isWarning = countdown <= ICE_TUNING.iceWarningSteps;
            const isUrgent = countdown <= 1;
            const cellPx = Math.max(48, anchors.cellPx || 64);
            const cornerOffsetX = Math.round(cellPx * 0.23);
            const cornerOffsetY = -Math.round(cellPx * 0.23);
            return (
              <div
                key={`ice-tag-${r}-${c}`}
                data-testid={`ice-countdown-tag-${r}-${c}`}
                data-countdown={countdown}
                data-warning={isWarning ? 'true' : 'false'}
                style={{
                  left: `${pos.x + cornerOffsetX}px`,
                  top: `${pos.y + cornerOffsetY}px`,
                  transform: 'translate(-50%, -50%) scale(var(--ui-scale))',
                  transformOrigin: 'center center',
                  fontFamily: "'Noto Sans TC', sans-serif",
                }}
                className="pointer-events-none absolute z-15"
              >
                <span
                  className={`inline-flex min-w-[24px] items-center justify-center rounded-lg border-2 px-1.5 py-0.5 text-xs font-black leading-none tabular-nums shadow-[0_2px_0_#4A3525] ${
                    isUrgent
                      ? 'animate-pulse border-[#C84B31] bg-[#FFD6CC] text-[#4A3525] ring-2 ring-[#E85D4A]'
                      : isWarning
                        ? 'animate-pulse border-[#4A3525] bg-[#FFE8D6] text-[#4A3525] ring-2 ring-[#E85D4A]/80'
                        : 'border-[#4A3525] bg-[#EAF6FF]/95 text-[#4A3525]'
                  }`}
                >
                  {countdown}
                </span>
              </div>
            );
          })
        )}

      {inspectedTarget &&
        anchors.cells[`${inspectedTarget.row},${inspectedTarget.col}`]?.visible && (() => {
          const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
          const isMobileViewport = anchors.isPortrait || vw < 768;
          const pos = anchors.cells[`${inspectedTarget.row},${inspectedTarget.col}`];
          const itemDef = inspectedTarget.itemId ? ITEMS_BY_ID[inspectedTarget.itemId] : null;
          const darkRecipe = inspectedTarget.itemId
            ? DARK_RECIPES_BY_RESULT_ID[inspectedTarget.itemId]
            : null;
          const obsGuide =
            inspectedTarget.obstacle && inspectedTarget.obstacle !== 'NONE'
              ? OBSTACLE_GUIDE_BY_ID[inspectedTarget.obstacle]
              : null;
          const terrainGuide =
            inspectedTarget.terrain === 'SPIRIT_VEIN' ||
            inspectedTarget.terrain === 'SCORCHED' ||
            inspectedTarget.terrain === 'TOXIC_MIST'
              ? TERRAIN_GUIDE_BY_ID[inspectedTarget.terrain]
              : null;
          const descText = itemDef
            ? itemDef.description
            : obsGuide
              ? inspectedTarget.obstacle === 'ICE'
                ? iceSpreadEnabled
                  ? `${obsGuide.description}（剩餘 ${board[inspectedTarget.row]?.[inspectedTarget.col]?.iceCountdown ?? ICE_TUNING.iceSpreadSteps} 步擴散）`
                  : `${obsGuide.description}（本檔不擴散）`
                : obsGuide.description
              : terrainGuide
                ? terrainGuide.description
                : '';

          if (isMobileViewport) {
            return (
              <div
                data-testid="mobile-cell-inspector"
                style={{ bottom: 'calc(78px + max(8px, env(safe-area-inset-bottom)))' }}
                className="craft-hinoki-modal craft-washi-surface pointer-events-auto fixed inset-x-2 z-30 mx-auto flex max-w-md flex-col gap-2 p-3 text-sm text-[#4A3525]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {itemDef && (
                      <AssetIcon assetKey={itemDef.assetKey} alt={itemDef.name} className="h-8 w-8 shrink-0 object-contain" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-base font-black text-[#4A3525]">
                        {itemDef
                          ? `${itemDef.name} (Lv.${itemDef.level})`
                          : obsGuide
                            ? obsGuide.title
                            : terrainGuide
                              ? terrainGuide.title
                              : '格子資訊'}
                      </div>
                      {descText && (
                        <p className="mt-0.5 text-xs font-bold leading-snug text-[#5C3820]">
                          {descText}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearInspection}
                    aria-label="關閉格子資訊"
                    className="craft-stamp-close craft-press craft-focus-ring inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center text-sm font-black"
                  >
                    ✕
                  </button>
                </div>
                {darkRecipe && inspectedTarget.obstacle !== 'ICE' && (
                  <PaperButton
                    size="md"
                    variant="gold"
                    onClick={() => drinkSpecialBrew(inspectedTarget.row, inspectedTarget.col)}
                    className="min-h-[46px] w-full"
                  >
                    <CraftIcon assetKey="ui_recipe_tea_icon" alt="" className="h-4 w-4 shrink-0" />
                    <span>喝掉發動：{darkRecipe.skillLabel}</span>
                  </PaperButton>
                )}
              </div>
            );
          }

          const clampedLeft = Math.max(132, Math.min(vw - 132, pos.x));
          return (
            <div
              style={{
                left: `${clampedLeft}px`,
                top: `${pos.y}px`,
                transform: 'translate(-50%, 16px) scale(var(--ui-scale))',
                transformOrigin: 'top center',
              }}
              className="pointer-events-auto absolute z-30 flex max-w-[240px] flex-col gap-1 rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE] p-2.5 text-xs text-[#4A3525] shadow-[0_4px_0_#4A3525]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-black">
                  {itemDef && (
                    <AssetIcon assetKey={itemDef.assetKey} alt={itemDef.name} className="h-5 w-5 shrink-0 object-contain" />
                  )}
                  <span>
                    {itemDef
                      ? `${itemDef.name} (Lv.${itemDef.level})`
                      : obsGuide
                      ? obsGuide.title
                      : terrainGuide
                      ? terrainGuide.title
                      : '格子資訊'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={clearInspection}
                  aria-label="關閉格子資訊"
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[#E8D5BE] text-xs font-bold"
                >
                  ✕
                </button>
              </div>
              {descText && (
                <p className="text-xs leading-snug text-[#4A3525]/85">{descText}</p>
              )}
              {darkRecipe && inspectedTarget.obstacle !== 'ICE' && (
                <button
                  type="button"
                  onClick={() => drinkSpecialBrew(inspectedTarget.row, inspectedTarget.col)}
                  className="mt-1 inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1 rounded-xl border border-[#4A3525] bg-[#C7A4E0] px-2.5 py-1 text-xs font-black text-[#4A3525]"
                >
                  <CraftIcon assetKey="ui_recipe_tea_icon" alt="" className="h-3.5 w-3.5 shrink-0" />
                  <span>喝掉發動：{darkRecipe.skillLabel}</span>
                </button>
              )}
            </div>
          );
        })()}

      {/* 5b. Mobile Non-Ready Order / Errand Detail & Swap Strip (prevents misclicking inline refresh) */}
      {isBoardPlayable &&
        !showWeekendMarket &&
        inspectedMobileOrderId &&
        !previewInfo &&
        (() => {
          const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
          const isMobileViewport = anchors.isPortrait || vw < 768;
          if (!isMobileViewport) return null;
          const ord = orders.find((o) => o.id === inspectedMobileOrderId);
          if (!ord) return null;
          const wishTopping = ord.preferredTopping ? TOPPINGS_BY_ID[ord.preferredTopping] : null;
          return (
            <div
              data-testid="mobile-order-detail-strip"
              style={{ bottom: 'calc(78px + max(8px, env(safe-area-inset-bottom)))' }}
              className="craft-hinoki-modal craft-washi-surface pointer-events-auto fixed inset-x-2 z-30 mx-auto flex max-w-md flex-col gap-2 p-3 text-sm text-[#4A3525]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  {ord.errand ? (
                    <>
                      <div className="flex items-center gap-1.5 text-base font-black">
                        <ErrandKindGlyph kind={ord.errand.kind} />
                        <span>{ord.errand.title}</span>
                        <span className="craft-stamp craft-stamp-wood tabular-nums">
                          {ord.errand.progress}/{ord.errand.target}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-bold leading-snug text-[#5C3820]">
                        {ord.errand.prompt}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5 text-base font-black">
                        <span>
                          {ord.requirements
                            .map((r) => `${ITEMS_BY_ID[r.itemId]?.name ?? '飲品'} ×${r.count}`)
                            .join(' ＋ ')}
                        </span>
                        {wishTopping && (
                          <span className="craft-stamp craft-stamp-gold">
                            偏好 +{wishTopping.name}
                          </span>
                        )}
                        {ord.rushStepsLeft !== undefined && (
                          <span className="craft-stamp craft-stamp-vermilion tabular-nums">
                            急單剩 {ord.rushStepsLeft} 步
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs font-bold text-[#75563E]">
                        合成需求飲品後點單或拖給客人即可交單。
                      </p>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedMobileOrderId(null)}
                  aria-label="關閉訂單詳情"
                  className="craft-stamp-close craft-press craft-focus-ring inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center text-sm font-black"
                >
                  ✕
                </button>
              </div>
              {orderRefreshesLeft > 0 && phase === 'IDLE' && !isRacing && (
                <PaperButton
                  size="md"
                  variant="gold"
                  data-testid={`order-refresh-${ord.id}`}
                  onClick={() => {
                    refreshOrderSlot(ord.id);
                    setInspectedMobileOrderId(null);
                  }}
                  className="min-h-[46px] w-full tabular-nums"
                >
                  <RefreshInkGlyph className="h-4 w-4 shrink-0" />
                  <span>換掉這張點單（今日剩 {orderRefreshesLeft} 次）</span>
                </PaperButton>
              )}
            </div>
          );
        })()}

      {/* 6. 3D Joker Tooltip Popover */}
      {hoveredJokerIndex !== null &&
        jokers[hoveredJokerIndex] &&
        anchors.jokers[hoveredJokerIndex]?.visible && (() => {
          const jDef = JOKERS_BY_ID[jokers[hoveredJokerIndex]];
          const pos = anchors.jokers[hoveredJokerIndex];
          if (!jDef) return null;
          return (
            <div
              style={{
                left: `${pos.x}px`,
                top: `${pos.y}px`,
                transform: 'translate(-50%, -115%) scale(var(--ui-scale))',
                transformOrigin: 'bottom center',
              }}
              className="absolute z-30 w-52 rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE] p-2.5 text-xs text-[#4A3525] shadow-[0_4px_0_#4A3525]"
            >
              <div className="flex flex-wrap items-center gap-1">
                <span className="font-black">{jDef.name}</span>
                {jDef.axes.length === 0 ? (
                  <span className="rounded-full border border-[#4A3525] bg-[#F5E6D3] px-1.5 py-0.5 text-xs font-bold">
                    通用
                  </span>
                ) : (
                  jDef.axes.map((ax) => (
                    <span
                      key={ax}
                      className="rounded-full border border-[#4A3525] bg-[#FFF3C4] px-1.5 py-0.5 text-xs font-bold"
                    >
                      {LICENSE_AXIS_LABELS[ax]}
                    </span>
                  ))
                )}
              </div>
              <div className="mt-0.5 text-xs leading-snug text-[#4A3525]/85">
                {jDef.description}
              </div>
              {jDef.loreRelation && (
                <div className="mt-1 text-xs leading-snug text-[#8C5E35]">
                  {jDef.loreRelation}
                </div>
              )}
              <div className="mt-1 text-xs font-bold text-[#8C5E35]">左右拖曳可調整順序</div>
            </div>
          );
        })()}

      {/* 7. Floating Score Pop on Merge */}
      {lastMergeFx &&
        visibleMergeFxId === lastMergeFx.id &&
        anchors.cells[`${lastMergeFx.row},${lastMergeFx.col}`]?.visible && (() => {
          const pos = anchors.cells[`${lastMergeFx.row},${lastMergeFx.col}`];
          return (
            <div
              key={lastMergeFx.id}
              data-testid="merge-score-popup"
              style={{
                left: `${pos.x}px`,
                top: `${pos.y - 36}px`,
                transform: 'translate(-50%, -50%) scale(var(--ui-scale))',
                transformOrigin: 'center center',
              }}
              className="pointer-events-none absolute z-20"
            >
              <div className="flex animate-bounce items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#FFF3C4] px-2.5 py-0.5 text-[13px] font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525]">
                <span>+{lastMergeFx.score}</span>
                <SpiritStoneGlyph className="h-3.5 w-3.5 shrink-0" />
                {lastMergeFx.badgeText ? <span>· {lastMergeFx.badgeText}</span> : null}
              </div>
            </div>
          );
        })()}

      {/* 7b. Order Delivery Preview: 3D Cell Consumption Badges + Compact Score Breakdown Slip */}
      <OrderDeliveryPreviewOverlay
        anchors={anchors}
        previewInfo={previewInfo}
        iceSpreadBusy={Boolean(iceSpreadAnim)}
        canRefresh={phase === 'IDLE' && !isRacing}
        orderRefreshesLeft={orderRefreshesLeft}
        onRefresh={(orderId) => {
          refreshOrderSlot(orderId);
          setSelectedOrderId(null);
        }}
        onConfirm={(orderId) => {
          submitOrder(orderId);
          if (day === 1) setHasDeliveredDay1(true);
          onOrderDelivered?.(orderId);
        }}
        onCancel={() => setSelectedOrderId(null)}
      />

      {/* 8. Day 1 First-3-Steps Gentle Idle Onboarding (strictly pointer-events-none, respects prefers-reduced-motion) */}
      {day1OnboardingGuide && (() => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
        const clampedLabelX = Math.max(124, Math.min(vw - 124, day1OnboardingGuide.labelX));
        const clampedLabelY = Math.max(70, Math.min(vh - 52, day1OnboardingGuide.labelY));
        return (
          <div
            data-testid="day1-onboarding-hint"
            data-onboarding-step={String(day1OnboardingGuide.step)}
            aria-live="polite"
            className="pointer-events-none fixed inset-0 z-25 overflow-hidden"
          >
            {day1OnboardingGuide.rings.map((ring, idx) => (
              <div
                key={`onboard-ring-${day1OnboardingGuide.step}-${idx}`}
                style={{
                  left: `${ring.x}px`,
                  top: `${ring.y}px`,
                  width: `${ring.size}px`,
                  height: `${ring.size}px`,
                  transform: 'translate(-50%, -50%)',
                }}
                className={`pointer-events-none absolute rounded-full border-[3px] border-[#F4C453] shadow-[0_0_0_2px_#4A3525,0_0_18px_rgba(244,196,83,0.78)] ${
                  prefersReducedMotion ? '' : 'animate-pulse'
                }`}
              />
            ))}
            <div
              style={{
                left: `${clampedLabelX}px`,
                top: `${clampedLabelY}px`,
                transform: 'translate(-50%, -50%) scale(var(--ui-scale))',
                transformOrigin: 'center center',
              }}
              className="craft-wood-plaque pointer-events-none absolute flex max-w-[calc(100vw-24px)] items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-[13px] font-black text-[#4A3525] shadow-[0_3px_0_#4A3525,0_6px_14px_rgba(74,53,37,0.32)] sm:text-sm"
            >
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full border border-[#4A3525] bg-[#F4C453] ${
                  prefersReducedMotion ? '' : 'animate-pulse'
                }`}
                aria-hidden="true"
              />
              <span>{day1OnboardingGuide.message}</span>
            </div>
          </div>
        );
      })()}

      {/* 9. Action Toast / Softlock Banner */}
      {(lastActionToast || softlockWarning) && (
        <div
          style={{ transform: 'translateX(-50%) scale(var(--ui-scale))', transformOrigin: 'bottom center' }}
          className={`craft-wood-signpost pointer-events-none fixed left-1/2 z-30 max-w-[calc(100vw-24px)] whitespace-nowrap px-4 py-1.5 text-xs font-black sm:text-sm ${
            previewInfo ? 'bottom-44 sm:bottom-32' : 'bottom-24 sm:bottom-5'
          }`}
        >
          {softlockWarning ? '盤面擁擠，自動洗牌整理中！' : lastActionToast}
        </div>
      )}
    </div>
  );
}
