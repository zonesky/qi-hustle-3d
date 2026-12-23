import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Coins,
  Gem,
  LayoutGrid,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  Zap,
} from 'lucide-react';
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
  getAssetEntry,
  resolveLicenseModifiers,
  shouldRenderRealAsset,
} from '../data';
import {
  canFulfillOrder,
  countEmptyPlayableCells,
  estimateOrderScore,
  featureGate,
  findMergeGroupClusters,
  formatCompactNumber,
  getCalendarState,
  getComboMultiplier,
  getPlayableCells,
  getUpcomingWeekendSchedule,
  getWeekendStatus,
} from '../engine';
import type { SceneAnchorsSnapshot } from '../scene/DioramaGameController';
import { useGameStore } from '../store/useGameStore';
import type { GridCoord } from '../types/board';

interface WorldAnchorsOverlayProps {
  anchors: SceneAnchorsSnapshot | null;
  hoveredJokerIndex: number | null;
  onOrderDelivered?: (orderId: string) => void;
}

function AssetIcon({ assetKey, alt, className }: { assetKey: string; alt: string; className?: string }) {
  const entry = getAssetEntry(assetKey);
  if (shouldRenderRealAsset(entry)) {
    return <img src={entry.path} alt={alt} className={className ?? 'h-7 w-7 object-contain'} />;
  }
  return <span className="text-lg leading-none">{entry.fallbackEmoji}</span>;
}

export function WorldAnchorsOverlay({
  anchors,
  hoveredJokerIndex,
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

  if (!anchors) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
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
          const sortedVisible = isMobileViewport
            ? [...visibleOrders].sort((a, b) => a.pos.x - b.pos.x)
            : visibleOrders;
          const mobileLaneCount = Math.max(1, sortedVisible.length);
          const mobileLaneWidth = isMobileViewport
            ? Math.floor((vw - 12) / mobileLaneCount)
            : 0;

          return sortedVisible.map(({ order, pos }, laneIdx) => {
            const clampedX = isMobileViewport
              ? Math.round(6 + mobileLaneWidth * (laneIdx + 0.5))
              : Math.max(58, Math.min(vw - 58, pos.x));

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
                    left: `${clampedX}px`,
                    top: `${pos.y}px`,
                    transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
                    transformOrigin: 'bottom center',
                    fontFamily: "'Noto Sans TC', sans-serif",
                    ...(isMobileViewport ? { maxWidth: `${Math.max(106, mobileLaneWidth - 4)}px` } : {}),
                  }}
                  className={`pointer-events-none absolute ${isMobileViewport ? 'w-auto' : 'w-max'}`}
                >
                  <div
                    data-testid={`order-bubble-${order.id}`}
                    data-errand-kind={errand.kind}
                    data-errand-progress={`${errand.progress}/${errand.target}`}
                    onClick={() => {
                      if (selectedOrderId) setSelectedOrderId(null);
                    }}
                    className="pointer-events-auto relative flex max-w-full flex-col items-center gap-0.5 rounded-xl border-2 border-[#4A3525] bg-[#E9CC9F] px-2 py-1.5 text-xs text-[#4A3525] shadow-[0_3px_0_#4A3525] sm:px-2.5"
                  >
                    {/* Red hanging cord knot accent */}
                    <span className="absolute -top-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full border border-[#4A3525] bg-[#C84B31]" />
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      {errand.kind === 'skip_merge' ? (
                        <Zap className="h-3.5 w-3.5 shrink-0 text-[#B86B1A]" />
                      ) : errand.kind === 'clear_obstacle' ? (
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#4A89B8]" />
                      ) : errand.kind === 'keep_empty' ? (
                        <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-[#5C8047]" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#8C4A27]" />
                      )}
                      <span className="text-xs font-black tracking-tight">{errand.title}</span>
                      <span
                        data-testid={`errand-progress-${errand.kind}`}
                        className="rounded-full border border-[#4A3525] bg-[#FFF8EE] px-1.5 py-0.5 text-xs font-black leading-none tabular-nums"
                      >
                        {errand.progress}/{errand.target}
                      </span>
                    </div>
                    <div className="max-w-[116px] text-center text-xs font-bold leading-tight text-[#4A3525]/90 sm:max-w-[164px]">
                      {errand.prompt}
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      <span className="inline-flex items-center gap-0.5 rounded-full border border-[#4A3525]/80 bg-[#FFF3C4] px-1.5 py-0.5 text-xs font-black leading-none tabular-nums">
                        {errand.rewardGold > 0 ? (
                          <Coins className="h-3 w-3 shrink-0 text-[#C27832]" />
                        ) : (
                          <Gem className="h-3 w-3 shrink-0 text-[#4A89B8]" />
                        )}
                        <span>{rewardLabel}</span>
                      </span>
                      {orderRefreshesLeft > 0 && phase === 'IDLE' && (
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
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#A8D8EA] px-1.5 py-0.5 text-xs font-black text-[#4A3525]"
                        >
                          <RefreshCw className="h-3 w-3 shrink-0" />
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

            return (
              <div
                key={order.id}
                style={{
                  left: `${clampedX}px`,
                  top: `${pos.y}px`,
                  transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
                  transformOrigin: 'bottom center',
                  ...(isMobileViewport ? { maxWidth: `${Math.max(96, mobileLaneWidth - 4)}px` } : {}),
                }}
                className={`pointer-events-none absolute ${isMobileViewport ? 'w-auto' : 'w-max'}`}
              >
                <button
                  type="button"
                  data-testid={`order-bubble-${order.id}`}
                  data-preview-active={isPreviewSelected ? 'true' : 'false'}
                  onClick={() => {
                    if (isRacing) {
                      if (ready) {
                        raceSubmitOrder(order.id);
                        onOrderDelivered?.(order.id);
                      }
                      return;
                    }
                    if (ready && !iceSpreadAnim) {
                      if (selectedOrderId === order.id) {
                        submitOrder(order.id);
                        onOrderDelivered?.(order.id);
                      } else {
                        setSelectedOrderId(order.id);
                      }
                    } else if (selectedOrderId) {
                      setSelectedOrderId(null);
                    }
                  }}
                  className={`pointer-events-auto flex max-w-full flex-col items-center gap-0.5 rounded-2xl border-2 border-[#4A3525] px-1.5 py-1 text-xs text-[#4A3525] transition-transform sm:px-2.5 sm:py-1.5 2xl:px-3 2xl:py-2 2xl:text-sm ${
                    isPreviewSelected
                      ? 'scale-105 cursor-pointer bg-[#FFE8B6] shadow-[0_4px_0_#4A3525] ring-2 ring-[#E85D4A]'
                      : ready
                      ? 'animate-bounce cursor-pointer bg-[#FFF3C4] shadow-[0_4px_0_#4A3525] ring-2 ring-[#E85D4A]'
                      : isDragHover
                      ? 'scale-105 bg-[#FFF8EE] shadow-[0_4px_0_#4A3525] ring-2 ring-[#F4B942]'
                      : 'cursor-default bg-[#FFF8EE]/95 shadow-[0_3px_0_#4A3525]'
                  }`}
                >
                  <div className="flex flex-col items-start gap-0.5 2xl:flex-row 2xl:flex-wrap 2xl:items-center 2xl:justify-center 2xl:gap-1.5">
                    {order.limitedOrder && (
                      <div className="flex w-full items-center justify-center gap-1 pb-0.5">
                        <span
                          data-testid="limited-order-badge"
                          className="rounded-full border border-[#4A3525] bg-[#F7A072] px-1.5 py-0.5 text-xs leading-none font-black text-[#4A3525]"
                        >
                          活動限定
                        </span>
                        {order.limitedOrder.blackMarketBoosted && (
                          <span className="rounded-full border border-[#4A3525] bg-[#E5D4F0] px-1.5 py-0.5 text-xs leading-none font-black text-[#4A3525]">
                            黑市 ×2
                          </span>
                        )}
                      </div>
                    )}
                    {order.requirements.map((req, rIdx) => {
                      const reqItem = ITEMS_BY_ID[req.itemId];
                      const haveCount = Math.min(req.count, itemCounts.get(req.itemId) ?? 0);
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
                            <span className="max-w-[74px] truncate text-xs font-black sm:max-w-[84px] 2xl:max-w-[96px] 2xl:text-sm">
                              {reqItem?.shortLabel ?? reqItem?.name ?? '飲品'}
                            </span>
                            <span className="flex items-center gap-0.5 whitespace-nowrap text-xs font-bold tabular-nums text-[#4A3525]/85 sm:gap-1 2xl:text-sm">
                              <span>{haveCount}/{req.count}</span>
                              {rIdx === 0 && (
                                <>
                                  <Gem className="h-3 w-3 shrink-0 text-[#4A89B8] 2xl:h-3.5 2xl:w-3.5" />
                                  <span>{formatCompactNumber(est.minScore)}</span>
                                </>
                              )}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {(wishTopping || order.rushStepsLeft !== undefined || ready || orderRefreshesLeft > 0) && (
                    <div className="flex flex-wrap items-center justify-center gap-1 text-xs font-bold">
                      {wishTopping && (
                        <span className="rounded-full bg-[#EFE2CF] px-1.5 py-0.5 text-xs">
                          {wishTopping.emoji}
                        </span>
                      )}
                      {order.rushStepsLeft !== undefined && (
                        <span className="rounded-full bg-[#F7A072] px-1.5 py-0.5 text-xs tabular-nums">
                          ⚡{order.rushStepsLeft}步
                        </span>
                      )}
                      {ready && (
                        <span className="rounded-full bg-[#E85D4A] px-2 py-0.5 text-xs font-black text-[#FFF8EE]">
                          {isPreviewSelected ? '再點交單' : '交單'}
                        </span>
                      )}
                      {orderRefreshesLeft > 0 && phase === 'IDLE' && (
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
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#A8D8EA] px-1.5 py-0.5 text-xs font-black text-[#4A3525]"
                        >
                          <RefreshCw className="h-3 w-3 shrink-0" />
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

      {/* 1b. 3D Physical Gacha Machine Anchor Tag + Weekday Forecast / Weekend Return Pill (right side, V2 non-overlapping) */}
      {isBoardPlayable && !showWeekendMarket && activeRunMode !== 'weekend_cup' && racePhase === 'idle' && anchors.gachaMachine?.visible && (() => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const isCompactMobile = anchors.isPortrait || vw < 768;
        const edgePad = isCompactMobile ? 56 : 88;
        const clampedX = Math.max(edgePad, Math.min(anchors.gachaMachine.x, vw - edgePad));
        const safeGachaTop = isCompactMobile
          ? Math.max(94, Math.min(anchors.gachaMachine.y, (anchors.bobo?.y ?? 160) - 6))
          : Math.max(96, anchors.gachaMachine.y);
        const cal = getCalendarState();
        const nextEv = !cal.isWeekend ? getUpcomingWeekendSchedule(undefined, 1)[0] : null;
        return (
          <div
            style={{
              left: `${clampedX}px`,
              top: `${safeGachaTop}px`,
              transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
              transformOrigin: 'bottom center',
            }}
            className="pointer-events-auto absolute flex flex-col items-center gap-1"
          >
            <button
              type="button"
              data-testid="gacha-machine-anchor"
              onClick={() => setShowGachaDressing(true, 'gacha')}
              className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#FFF3C4]/95 px-2 py-0.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525] transition-transform hover:scale-105 xl:px-3 xl:py-1 xl:text-sm"
              title="點擊機緣販賣機抽取造型"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#C84B31] xl:h-4 xl:w-4" />
              <span>{isCompactMobile ? '扭蛋' : '機緣販賣機'}</span>
              {gachaTickets > 0 && (
                <span className="rounded-full bg-[#E85D4A] px-1.5 text-xs font-black text-[#FFF8EE]">
                  {gachaTickets}
                </span>
              )}
            </button>
            {cal.isWeekend ? (
              <button
                type="button"
                data-testid="weekend-market-return-anchor"
                onClick={openWeekendMarket}
                className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#F7A072]/95 px-2 py-0.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:scale-105 xl:px-3 xl:py-1 xl:text-sm"
              >
                <Sparkles className="h-3 w-3 shrink-0 xl:h-3.5 xl:w-3.5" />
                <span>巷口市集</span>
              </button>
            ) : nextEv ? (
              <button
                type="button"
                data-testid="weekday-forecast-plaque"
                onClick={openEventCodex}
                className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525] bg-[#FFF8EE]/95 px-2 py-0.5 text-xs font-bold text-[#6E4C32] tabular-nums shadow-[0_1px_0_#4A3525] hover:bg-[#FFF3C4] xl:px-2.5 xl:py-1 xl:text-sm"
                title="平日預告牌：點擊查看未來排程與活動集章冊（週末才可進市集）"
              >
                <Calendar className="h-3 w-3 shrink-0 text-[#C84B31] xl:h-3.5 xl:w-3.5" />
                <span>
                  {isCompactMobile
                    ? `公休 ${nextEv.daysUntil}天`
                    : `預告：${nextEv.event?.title ?? '自由市集'}（${nextEv.daysUntil}天）`}
                </span>
              </button>
            ) : null}
          </div>
        );
      })()}

      {/* 1c. 3D Physical Race Notice Board Anchor Tag (檢定公告欄 + 週末盃賽狀態, zero emoji V-12) */}
      {isBoardPlayable && !showWeekendMarket && activeRunMode !== 'weekend_cup' && racePhase !== 'racing' && !showRaceModal && anchors.raceBoard?.visible && (() => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const isCompactMobile = anchors.isPortrait || vw < 768;
        const edgePad = isCompactMobile ? 64 : 138;
        const clampedX = Math.max(edgePad, Math.min(anchors.raceBoard.x, vw - edgePad));
        const safeTopY = isCompactMobile
          ? Math.max(94, Math.min(anchors.raceBoard.y, (anchors.bobo?.y ?? 140) - 8))
          : Math.max(138, anchors.raceBoard.y);
        const wk = getWeekendStatus();
        const weekendOpen = wk.isWeekend && (!seasonBand || featureGate(seasonBand, 'weekendRanked'));
        const hasActiveResume = Boolean(race.activeSession && race.activeSession.phase !== 'settled');
        return (
          <div
            style={{
              left: `${clampedX}px`,
              top: `${safeTopY}px`,
              transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
              transformOrigin: 'bottom center',
            }}
            className="pointer-events-auto absolute flex flex-col items-center gap-1"
          >
            <div className="flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                data-testid="race-board-anchor"
                onClick={() => openRaceLobby({ isWeekendCup: false })}
                className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#F7E5C4]/95 px-2.5 py-0.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525] transition-transform hover:scale-105 xl:px-3 xl:py-1 xl:text-sm"
                title="點擊檢定公告欄開始巷口拚翻桌"
              >
                <Swords className="h-3.5 w-3.5 shrink-0 text-[#B84A39] xl:h-4 xl:w-4" />
                <span>{hasActiveResume ? '續打檢定' : isCompactMobile ? '檢定' : '檢定公告欄'}</span>
              </button>
              <button
                type="button"
                data-testid="leaderboard-board-anchor"
                onClick={() => openLeaderboardModal('season')}
                className="relative flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#FFF3C4]/95 px-2.5 py-0.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525] transition-transform hover:scale-105 xl:px-3 xl:py-1 xl:text-sm"
                title="查看巷口宗門打工檢定榜"
              >
                <Trophy className="h-3.5 w-3.5 shrink-0 text-[#B86A1E] xl:h-4 xl:w-4" />
                <span>{isCompactMobile ? '檢定榜' : '打工檢定榜'}</span>
                {leaderboardClaims.some((c) => c.claimedAt === null) && (
                  <span className="h-2 w-2 rounded-full bg-[#E85D4A]" aria-label="有未領月結獎勵" />
                )}
              </button>
            </div>
            <button
              type="button"
              data-testid="race-weekend-cup-anchor"
              onClick={() => openRaceLobby({ isWeekendCup: true })}
              className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525] px-2 py-0.5 text-xs font-bold shadow-[0_1px_0_#4A3525] xl:px-2.5 xl:py-1 xl:text-sm ${
                weekendOpen
                  ? 'bg-[#FFE082]/95 text-[#4A3525]'
                  : 'bg-[#EDE2D0]/95 text-[#6E4C32]'
              }`}
              title={weekendOpen ? '週末計時盃賽開放中' : '週末盃賽週六日開放'}
            >
              {weekendOpen ? (
                <>
                  <Trophy className="h-3 w-3 shrink-0 text-[#9E5B10]" />
                  <span>週末盃開放</span>
                </>
              ) : (
                <>
                  <Calendar className="h-3 w-3 shrink-0 text-[#6E4C32]" />
                  <span>週末盃公休</span>
                </>
              )}
            </button>
          </div>
        );
      })()}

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
        const isCompactMobile = anchors.isPortrait || vw < 640;
        const recycleEdgePad = isCompactMobile ? 72 : 64;
        const clampedX = Math.max(
          recycleEdgePad,
          Math.min(anchors.recycleBin.x, vw - recycleEdgePad)
        );
        const clampedY = Math.min(
          anchors.recycleBin.y,
          (typeof window !== 'undefined' ? window.innerHeight : 844) - (isCompactMobile ? 32 : 44)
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
                className="pointer-events-none absolute z-20 flex items-center gap-1 whitespace-nowrap rounded-xl border-2 border-[#4A3525] bg-[#FFE0B5] px-2.5 py-0.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525]"
              >
                <Zap className="h-3.5 w-3.5 shrink-0 text-[#B86A1E]" />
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
                className="pointer-events-none absolute z-20 flex items-center gap-1 whitespace-nowrap rounded-xl border-2 border-[#4A3525] bg-[#FCEAE2] px-2.5 py-0.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525]"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#A63A2B]" />
                <span>盤面太擠 ×{activeMods.crowdedDeliveryMult}</span>
              </div>
            )}

            <div
              data-testid="recycle-bin-label"
              style={{
                left: `${clampedX}px`,
                top: `${clampedY}px`,
                transform: 'translate(-50%, 2px) scale(var(--ui-scale))',
                transformOrigin: 'top center',
              }}
              className="absolute flex items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-2.5 py-0.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525] xl:px-3 xl:py-1 xl:text-sm"
            >
              <span>回收 +{recycleGoldLabel}</span>
              <Coins className="h-3 w-3 text-[#C27832] xl:h-4 xl:w-4" />
            </div>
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
                {cell.toppings?.map((tId, idx) => (
                  <span
                    key={`${tId}-${idx}`}
                    className="rounded-full border border-[#4A3525] bg-[#FFF8EE] px-1 text-xs leading-tight shadow-[0_1px_0_#4A3525]"
                  >
                    {TOPPINGS_BY_ID[tId]?.emoji}
                  </span>
                ))}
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

          return (
            <div
              style={{
                left: `${pos.x}px`,
                top: `${pos.y}px`,
                transform: 'translate(-50%, 16px) scale(var(--ui-scale))',
                transformOrigin: 'top center',
              }}
              className="pointer-events-auto absolute z-30 flex max-w-[240px] flex-col gap-1 rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE] p-2.5 text-xs text-[#4A3525] shadow-[0_4px_0_#4A3525]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-black">
                  {itemDef
                    ? `${itemDef.emoji} ${itemDef.name} (Lv.${itemDef.level})`
                    : obsGuide
                    ? `${obsGuide.icon} ${obsGuide.title}`
                    : terrainGuide
                    ? `${terrainGuide.icon} ${terrainGuide.title}`
                    : '格子資訊'}
                </span>
                <button
                  type="button"
                  onClick={clearInspection}
                  className="rounded-full bg-[#E8D5BE] px-1.5 py-0.5 text-xs font-bold"
                >
                  ✕
                </button>
              </div>
              {itemDef && (
                <p className="text-xs leading-snug text-[#4A3525]/85">{itemDef.description}</p>
              )}
              {obsGuide && (
                <p className="text-xs leading-snug text-[#4A3525]/85">
                  {inspectedTarget.obstacle === 'ICE'
                    ? iceSpreadEnabled
                      ? `${obsGuide.description}（剩餘 ${board[inspectedTarget.row]?.[inspectedTarget.col]?.iceCountdown ?? ICE_TUNING.iceSpreadSteps} 步擴散）`
                      : `${obsGuide.description}（本檔不擴散）`
                    : obsGuide.description}
                </p>
              )}
              {terrainGuide && !obsGuide && (
                <p className="text-xs leading-snug text-[#4A3525]/85">{terrainGuide.description}</p>
              )}
              {darkRecipe && inspectedTarget.obstacle !== 'ICE' && (
                <button
                  type="button"
                  onClick={() => drinkSpecialBrew(inspectedTarget.row, inspectedTarget.col)}
                  className="mt-1 rounded-xl border border-[#4A3525] bg-[#C7A4E0] px-2.5 py-1 text-xs font-black text-[#4A3525]"
                >
                  🍹 喝掉發動：{darkRecipe.skillLabel}
                </button>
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
              <div className="flex animate-bounce items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#FFF3C4] px-2.5 py-0.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525]">
                <span>+{lastMergeFx.score}</span>
                <Gem className="h-3 w-3 text-[#4A89B8]" />
                {lastMergeFx.badgeText ? <span>· {lastMergeFx.badgeText}</span> : null}
              </div>
            </div>
          );
        })()}

      {/* 7b. Order Delivery Preview: 3D Cell Consumption Badges + Compact Score Breakdown Slip */}
      {previewInfo && (
        <>
          {previewInfo.matchedCells.map((cell) => {
            const pos = anchors.cells[`${cell.row},${cell.col}`];
            if (!pos || !pos.visible) return null;
            return (
              <div
                key={`preview-cell-${cell.row}-${cell.col}`}
                data-testid={`order-preview-cell-${cell.row}-${cell.col}`}
                style={{
                  left: `${pos.x}px`,
                  top: `${pos.y}px`,
                  transform: 'translate(-50%, -135%) scale(var(--ui-scale))',
                  transformOrigin: 'bottom center',
                  fontFamily: "'Noto Sans TC', sans-serif",
                }}
                className="pointer-events-none absolute z-25"
              >
                <span className="inline-flex items-center whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#E85D4A] px-2 py-0.5 text-xs font-black leading-none text-[#FFF8EE] shadow-[0_2px_0_#4A3525]">
                  ✓ 消耗
                </span>
              </div>
            );
          })}

          {(() => {
            const { order, estimate } = previewInfo;
            const baseChipsTotal = estimate.itemsBaseChips + estimate.orderBonusChips;
            const combinedToppingMult = Number(
              (estimate.toppingMult * estimate.preferredToppingMult).toFixed(2)
            );
            const scoreRangeText =
              estimate.hasRandomness && estimate.maxScore > estimate.minScore
                ? `${formatCompactNumber(estimate.minScore)}~${formatCompactNumber(estimate.maxScore)}`
                : formatCompactNumber(estimate.minScore);
            return (
              <div
                data-testid="order-preview-panel"
                data-preview-order-id={order.id}
                style={{
                  transform: 'translateX(-50%) scale(var(--ui-scale))',
                  transformOrigin: 'bottom center',
                  fontFamily: "'Noto Sans TC', sans-serif",
                }}
                className="pointer-events-auto fixed bottom-3 left-1/2 z-30 flex max-w-[calc(100vw-16px)] flex-col items-center gap-1.5 rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/98 px-3 py-2 text-xs text-[#4A3525] shadow-[0_4px_0_#4A3525]"
              >
                <div className="flex flex-wrap items-center justify-center gap-1.5 font-black tabular-nums">
                  <span>交單預覽</span>
                  <span className="inline-flex items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#FFF3C4] px-2 py-0.5 text-xs">
                    <Gem className="h-3 w-3 shrink-0 text-[#4A89B8]" />
                    <span data-testid="order-preview-score">{scoreRangeText}</span>
                  </span>
                  {estimate.toppingBonusGold > 0 && (
                    <span className="inline-flex items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#FFE8B6] px-1.5 py-0.5 text-xs">
                      <Coins className="h-3 w-3 shrink-0 text-[#C27832]" />
                      <span>+{estimate.toppingBonusGold}</span>
                    </span>
                  )}
                </div>

                <div
                  data-testid="order-preview-breakdown"
                  className="flex flex-wrap items-center justify-center gap-1 text-xs font-bold tabular-nums"
                >
                  <span className="rounded-full border border-[#4A3525]/60 bg-[#EFE2CF] px-2 py-0.5">
                    基礎 {baseChipsTotal}
                  </span>
                  <span
                    className={`rounded-full border border-[#4A3525]/60 px-2 py-0.5 ${
                      combinedToppingMult > 1 ? 'bg-[#FFF3C4]' : 'bg-[#EFE2CF]/70'
                    }`}
                  >
                    配料 ×{combinedToppingMult}
                  </span>
                  <span
                    className={`rounded-full border border-[#4A3525]/60 px-2 py-0.5 ${
                      estimate.rushMult > 1 ? 'bg-[#F7A072]' : 'bg-[#EFE2CF]/70'
                    }`}
                  >
                    急單 ×{estimate.rushMult}
                  </span>
                  <span
                    className={`rounded-full border border-[#4A3525]/60 px-2 py-0.5 ${
                      estimate.effectiveComboMult > 1 ? 'bg-[#FFF3C4]' : 'bg-[#EFE2CF]/70'
                    }`}
                  >
                    連擊 ×{estimate.effectiveComboMult}
                  </span>
                  {estimate.crowdedMult < 1 && (
                    <span
                      data-testid="preview-crowded-mult"
                      className="inline-flex items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#FCEAE2] px-2 py-0.5 font-black text-[#A63A2B]"
                    >
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      <span>盤面太擠 ×{estimate.crowdedMult}</span>
                    </span>
                  )}
                  {estimate.quickMult < 1 && (
                    <span
                      data-testid="preview-quick-mult"
                      className="rounded-full border border-[#4A3525] bg-[#FCEAE2] px-2 py-0.5 font-black text-[#A63A2B]"
                    >
                      快單 ×{estimate.quickMult}
                    </span>
                  )}
                  {estimate.darkDeliveryMult !== 1 && (
                    <span
                      data-testid="preview-dark-mult"
                      className={`rounded-full border border-[#4A3525] px-2 py-0.5 font-black ${
                        estimate.darkDeliveryMult < 1
                          ? 'bg-[#FCEAE2] text-[#A63A2B]'
                          : 'bg-[#E5D4F0] text-[#4A3525]'
                      }`}
                    >
                      {estimate.darkDeliveryMult < 1 ? '特調' : '黑市'} ×{estimate.darkDeliveryMult}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="order-preview-confirm"
                    disabled={Boolean(iceSpreadAnim)}
                    onClick={() => {
                      if (!iceSpreadAnim) {
                        submitOrder(order.id);
                        onOrderDelivered?.(order.id);
                      }
                    }}
                    className="cursor-pointer rounded-full border-2 border-[#4A3525] bg-[#E85D4A] px-3.5 py-1 text-xs font-black text-[#FFF8EE] shadow-[0_2px_0_#4A3525] hover:brightness-105 disabled:opacity-50"
                  >
                    確認交單
                  </button>
                  <button
                    type="button"
                    data-testid="order-preview-cancel"
                    onClick={() => setSelectedOrderId(null)}
                    className="cursor-pointer rounded-full border-2 border-[#4A3525] bg-[#E8D5BE] px-3 py-1 text-xs font-bold text-[#4A3525]"
                  >
                    取消
                  </button>
                </div>
              </div>
            );
          })()}
        </>
      )}

      {/* 8. Action Toast / Softlock Banner */}
      {(lastActionToast || softlockWarning) && (
        <div
          style={{ transform: 'translateX(-50%) scale(var(--ui-scale))', transformOrigin: 'bottom center' }}
          className={`pointer-events-none fixed left-1/2 z-30 rounded-full border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-4 py-1.5 text-xs font-black text-[#4A3525] shadow-[0_3px_0_#4A3525] sm:text-sm ${
            previewInfo ? 'bottom-32' : 'bottom-5'
          }`}
        >
          {softlockWarning ? '盤面擁擠，自動洗牌整理中！' : lastActionToast}
        </div>
      )}
    </div>
  );
}
