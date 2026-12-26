import { useEffect, useMemo, useState } from 'react';
import { gachaSfx } from '../audio';
import { CraftIcon } from './kit';
import { CHARACTER_RIGS, COSMETIC_ITEMS_BY_ID, COSMETIC_SLOT_LABELS } from '../data/gacha';
import { GACHA_POOLS, getGachaPoolById } from '../data/gachaPools';
import { GACHA_TUNING } from '../data/tuning';
import { isPoolOpen } from '../engine/gacha';
import type {
  GachaCameoCutIn,
  GachaShowcaseAnchor,
  GachaTheaterPhase,
} from '../scene/gachaTheater/GachaTheaterController';
import { useGameStore } from '../store/useGameStore';
import type { CosmeticItem, CosmeticSlot, GachaPullRecord, Rarity } from '../types/cosmetics';

export interface GachaTheaterUiState {
  phase: GachaTheaterPhase;
  subtitle: { speaker: string | null; text: string } | null;
  smash: { headline: string; seal: string } | null;
  flashOpacity: number;
  charge: number;
  isPulling: boolean;
  chargeHint: string | null;
  cameoCutIn: GachaCameoCutIn | null;
  showcaseAnchors: GachaShowcaseAnchor[];
  skipped: boolean;
}

interface GachaTheaterOverlayProps {
  uiState: GachaTheaterUiState;
  onBeginPull: (clientY: number) => void;
  onUpdatePull: (clientY: number) => void;
  onReleasePull: () => void;
  onTriggerCrank: () => void;
  onFocusSlot?: (index: number | null) => void;
  onSkip: () => void;
}

const RARITY_BADGE_STYLE: Record<Rarity, string> = {
  N: 'bg-[#E8D5BE] text-[#4A3525]',
  R: 'bg-[#7CC6DF] text-[#4A3525]',
  SR: 'bg-[#B07FD9] text-[#FFF8EE]',
  SSR: 'bg-[#F4B942] text-[#4A3525] border border-[#4A3525]',
};

const RARITY_TITLE_GLOW: Record<Rarity, string> = {
  N: 'text-[#FFF8EE]',
  R: 'text-[#BCE9FF]',
  SR: 'text-[#E7C6FF]',
  SSR: 'text-[#FFE48F]',
};

const RARITY_ORDER: Record<Rarity, number> = {
  N: 0,
  R: 1,
  SR: 2,
  SSR: 3,
};

function resolveWardrobeTarget(
  records: GachaPullRecord[],
): { charId: string; slot: CosmeticSlot } | null {
  if (records.length === 0) return null;
  let bestItem: CosmeticItem | undefined;
  let bestScore = -1;
  for (const rec of records) {
    const item = COSMETIC_ITEMS_BY_ID[rec.itemId];
    if (!item) continue;
    const score = RARITY_ORDER[rec.rarity] * 10 + (rec.isDuplicate ? 0 : 5);
    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }
  if (!bestItem) return null;
  let charId = 'bobo';
  if (
    bestItem.compatibility !== 'universal' &&
    bestItem.compatibility.exclusiveCharacterIds.length > 0
  ) {
    charId = bestItem.compatibility.exclusiveCharacterIds[0];
  } else if (bestItem.storyCharacterId && CHARACTER_RIGS[bestItem.storyCharacterId]) {
    charId = bestItem.storyCharacterId;
  }
  return { charId, slot: bestItem.slot };
}

export function GachaTheaterOverlay({
  uiState,
  onBeginPull,
  onUpdatePull,
  onReleasePull,
  onTriggerCrank,
  onFocusSlot,
  onSkip,
}: GachaTheaterOverlayProps) {
  const activeGachaTheater = useGameStore((s) => s.activeGachaTheater);
  const gacha = useGameStore((s) => s.gacha);
  const season = useGameStore((s) => s.season);
  const pullGacha = useGameStore((s) => s.pullGacha);
  const openGachaTheater = useGameStore((s) => s.openGachaTheater);
  const startGachaTheaterPreview = useGameStore((s) => s.startGachaTheaterPreview);
  const closeGachaTheater = useGameStore((s) => s.closeGachaTheater);

  const [focusedIndex, setFocusedIndex] = useState<number>(0);

  // Auto-focus the highest rarity revealed item when settling
  useEffect(() => {
    if (!activeGachaTheater || uiState.phase !== 'settled') return;
    let best = 0;
    for (let i = 1; i < activeGachaTheater.records.length; i++) {
      if (
        RARITY_ORDER[activeGachaTheater.records[i].rarity] >
        RARITY_ORDER[activeGachaTheater.records[best].rarity]
      ) {
        best = i;
      }
    }
    setFocusedIndex(best);
    onFocusSlot?.(best);
  }, [activeGachaTheater, uiState.phase, onFocusSlot]);

  // Keyboard Enter / Space triggers crank in idle phase
  useEffect(() => {
    if (!activeGachaTheater || uiState.phase !== 'idle') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onTriggerCrank();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeGachaTheater, uiState.phase, onTriggerCrank]);

  const wardrobeTarget = useMemo(() => {
    if (!activeGachaTheater || activeGachaTheater.isPreview) return null;
    const hasOwned = activeGachaTheater.records.some((r) =>
      gacha.ownedCosmeticIds.includes(r.itemId),
    );
    if (!hasOwned) return null;
    return resolveWardrobeTarget(activeGachaTheater.records);
  }, [activeGachaTheater, gacha.ownedCosmeticIds]);

  if (!activeGachaTheater) return null;

  const { records, poolId, poolName, isPreview, previewPreset, previewLabel } = activeGachaTheater;
  const activeBand = season.band;
  const activeTokens = activeBand ? gacha.tokensByBand[activeBand] ?? 0 : 0;
  const activeShards = activeBand ? gacha.shardsByBand[activeBand] ?? 0 : 0;

  const currentPool = getGachaPoolById(poolId);
  const poolOpen = isPoolOpen(currentPool, season.seasonId, undefined, GACHA_POOLS).open;
  const preferredPullCount: 1 | 10 =
    records.length === 10
      ? activeTokens >= GACHA_TUNING.tenPullCostTokens
        ? 10
        : activeTokens >= GACHA_TUNING.pullCostTokens
          ? 1
          : 10
      : 1;
  const requiredTokens =
    preferredPullCount === 10 ? GACHA_TUNING.tenPullCostTokens : GACHA_TUNING.pullCostTokens;
  const canPullAgainReal = !isPreview && Boolean(activeBand) && poolOpen && activeTokens >= requiredTokens;

  const handlePullAgain = () => {
    if (isPreview) {
      startGachaTheaterPreview(previewPreset ?? (records.length === 10 ? 'ten_ssr_double' : 'single_ssr_fakeout'));
      return;
    }
    if (!canPullAgainReal) return;
    const res = pullGacha({ poolId: currentPool.id, count: preferredPullCount });
    if (res.ok && res.results.length > 0) {
      openGachaTheater({
        records: res.results,
        poolId: currentPool.id,
        poolName: currentPool.name,
        isPreview: false,
      });
    }
  };

  const activeRec = records[focusedIndex] ?? records[0];
  const activeItem = activeRec ? COSMETIC_ITEMS_BY_ID[activeRec.itemId] : null;

  const handleSelectFloatingItem = (idx: number, rarity: Rarity) => {
    setFocusedIndex(idx);
    onFocusSlot?.(idx);
    gachaSfx.playCardFlip(rarity);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-between pointer-events-none select-none"
      style={{ fontFamily: "'Noto Sans TC', sans-serif" }}
    >
      {/* Subtle warm paper-grain atmosphere during theater playback */}
      {uiState.phase !== 'settled' && (
        <div className="gacha-paper-grain pointer-events-none absolute inset-0" />
      )}

      {/* Cream-white transition flash */}
      {uiState.flashOpacity > 0.01 && (
        <div
          className="pointer-events-none fixed inset-0 z-50 bg-[#FFF8EE]"
          style={{ opacity: Math.min(1, uiState.flashOpacity) }}
        />
      )}

      {/* Top Safe-Zone Bar: Preview indicator + SKIP button */}
      {uiState.phase !== 'settled' && (
        <div className="pointer-events-none relative z-20 flex items-start justify-between p-3 sm:p-5">
          <div className="flex flex-col gap-1">
            {isPreview && (
              <div className="rounded-xl border-2 border-[#4A3525] bg-[#FFF1BE]/95 px-3 py-1.5 text-xs font-black text-[#4A3525] shadow-[0_3px_0_#4A3525]">
                無損演出預覽：{previewLabel ?? poolName}
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="gacha-skip-anim"
            onClick={onSkip}
            className="pointer-events-auto inline-flex min-h-[48px] min-w-[48px] cursor-pointer items-center gap-1.5 rounded-2xl border-2 border-[#4A3525] bg-[#F4B942] px-4 py-2 text-sm font-black text-[#4A3525] shadow-[0_4px_0_#4A3525] transition-transform active:translate-y-0.5"
          >
            <span>SKIP</span>
            <span aria-hidden="true" className="text-xs leading-none tracking-tighter">
              ▸▸
            </span>
          </button>
        </div>
      )}

      {/* Phase 0 Tactile Drag-to-Pull / Hold-and-Release Brass Lever */}
      {(uiState.phase === 'idle' || uiState.phase === 'charging') && (
        <div className="pointer-events-none relative z-20 mb-6 flex flex-col items-center gap-2.5 px-4">
          {/* Charge progress gauge */}
          <div className="w-64 overflow-hidden rounded-full border-2 border-[#4A3525] bg-[#2A170D]/85 p-1 shadow-[0_4px_16px_rgba(42,23,13,0.55)]">
            <div
              className="h-3 rounded-full transition-[width] duration-75"
              style={{
                width: `${Math.round(uiState.charge * 100)}%`,
                background:
                  uiState.charge >= 0.55
                    ? 'linear-gradient(90deg, #F4B942, #FFE48F, #E85D4A)'
                    : 'linear-gradient(90deg, #C89B6E, #F4B942)',
                boxShadow:
                  uiState.charge >= 0.55 ? '0 0 14px rgba(244, 185, 66, 0.95)' : 'none',
              }}
            />
          </div>

          <button
            type="button"
            data-testid="gacha-crank-btn"
            onPointerDown={(e) => {
              e.preventDefault();
              (e.currentTarget as HTMLButtonElement).setPointerCapture?.(e.pointerId);
              onBeginPull(e.clientY);
            }}
            onPointerMove={(e) => {
              if (uiState.isPulling) {
                onUpdatePull(e.clientY);
              }
            }}
            onPointerUp={(e) => {
              e.preventDefault();
              onReleasePull();
            }}
            onPointerCancel={() => {
              onReleasePull();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onTriggerCrank();
              }
            }}
            style={{
              transform: `translateY(${Math.round(uiState.charge * 18)}px) scale(${
                uiState.isPulling ? 0.98 : 1
              })`,
            }}
            className={`pointer-events-auto inline-flex min-h-[56px] cursor-grab select-none touch-none items-center gap-2.5 rounded-2xl border-[3px] border-[#4A3525] px-6 py-3 text-base font-black shadow-[0_6px_0_#4A3525] transition-colors active:cursor-grabbing ${
              uiState.charge >= 0.55
                ? 'bg-[#F4B942] text-[#4A3525] ring-4 ring-[#FFF1BE]/65'
                : 'bg-[#FFF8EE] text-[#4A3525] hover:bg-[#FFF1BE]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block shrink-0 text-sm leading-none transition-transform ${
                uiState.isPulling ? 'translate-y-1 text-[#E85D4A]' : 'text-[#8C5E35]'
              }`}
            >
              ▼
            </span>
            <span>
              {uiState.charge >= 0.55
                ? '靈氣滿格！放開拉桿發射！'
                : uiState.isPulling
                  ? `蓄力 ${Math.round(uiState.charge * 100)}%… 繼續往下拉！`
                  : '按住往下拉蓄力，放開開啟機緣！'}
            </span>
          </button>

          {uiState.chargeHint && (
            <div className="rounded-xl border-2 border-[#4A3525] bg-[#FFF1BE]/95 px-3 py-1 text-xs font-black text-[#E85D4A] shadow-[0_3px_0_#4A3525]">
              {uiState.chargeHint}
            </div>
          )}
        </div>
      )}

      {/* Anime-Style Diagonal Cameo Cut-In Banner (SSR Fakeout Slow-Mo Buildup!) */}
      {uiState.cameoCutIn && uiState.phase !== 'settled' && (
        <div
          data-testid="gacha-cameo-cutin"
          className="gacha-cutin-banner pointer-events-none fixed inset-x-0 bottom-24 z-30 flex items-center justify-center px-3 sm:bottom-28"
        >
          <div className="flex w-full max-w-2xl items-center gap-3 overflow-hidden rounded-2xl border-[3px] border-[#F4B942] bg-gradient-to-r from-[#2A170D]/95 via-[#4A2516]/95 to-[#2A170D]/90 px-4 py-2.5 text-[#FFF8EE] shadow-[0_8px_28px_rgba(244,185,66,0.45)]">
            <img
              src={uiState.cameoCutIn.standeeAsset}
              alt={uiState.cameoCutIn.speakerName}
              className="h-16 w-16 shrink-0 rounded-xl border-2 border-[#F4B942] bg-[#FFF8EE] object-contain p-0.5 sm:h-20 sm:w-20"
            />
            <div className="min-w-0 flex-1">
              <div className="inline-block rounded-md bg-[#E85D4A] px-2.5 py-0.5 text-xs font-black tracking-wider text-[#FFF8EE]">
                {uiState.cameoCutIn.speakerName} 緊急插播！
              </div>
              <p className="mt-1 text-base font-black tracking-wide text-[#FFF1BE] sm:text-lg">
                「{uiState.cameoCutIn.line}」
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SSR Calligraphy Smash Stamp */}
      {uiState.smash && uiState.phase !== 'settled' && (
        <div className="gacha-smash-pop pointer-events-none fixed inset-x-0 top-1/4 z-30 flex flex-col items-center justify-center px-4 text-center">
          <div
            className="rounded-2xl border-[3px] border-[#4A3525] bg-gradient-to-b from-[#FFE48F] to-[#F4B942] px-8 py-3 text-4xl font-black tracking-widest text-[#4A3525] shadow-[0_8px_0_#4A3525,0_0_40px_rgba(244,185,66,0.85)] sm:text-5xl"
          >
            {uiState.smash.headline}
          </div>
          <div className="mt-2.5 -rotate-3 rounded-lg border-2 border-[#FFF1BE] bg-[#E85D4A] px-4 py-1 text-sm font-black tracking-wider text-[#FFF8EE] shadow-[0_4px_14px_rgba(232,93,74,0.7)]">
            {uiState.smash.seal}
          </div>
        </div>
      )}

      {/* Non-shaking Bottom Subtitle Pill */}
      {uiState.subtitle &&
        uiState.phase !== 'settled' &&
        uiState.phase !== 'idle' &&
        uiState.phase !== 'charging' && (
          <div className="pointer-events-none relative z-20 mb-6 flex justify-center px-4">
            <div className="flex max-w-lg items-center gap-2 rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-4 py-2.5 text-sm font-black text-[#4A3525] shadow-[0_4px_0_#4A3525] sm:text-base">
              {uiState.subtitle.speaker && (
                <span className="shrink-0 rounded-lg border border-[#4A3525] bg-[#F4B942] px-2 py-0.5 text-xs font-black text-[#4A3525]">
                  {uiState.subtitle.speaker}
                </span>
              )}
              <span>{uiState.subtitle.text}</span>
            </div>
          </div>
        )}

      {/* ==================== DIEGETIC 3D FLOATING ITEM REVEAL (ZERO POPOUT MODAL!) ==================== */}
      {uiState.phase === 'settled' && (
        <div
          data-testid="gacha-result-overlay"
          className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between"
        >
          {/* Ultra-minimal translucent top header (never covers the 3D pond sky!) */}
          <div className="pointer-events-none flex items-start justify-between gap-2 bg-gradient-to-b from-[#1C120C]/70 via-[#1C120C]/25 to-transparent px-4 pt-3 pb-6 sm:px-6 sm:pt-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <CraftIcon assetKey="ui_stamp_deliver" alt="機緣印記" className="h-4 w-4" />
                <span className="truncate text-sm font-black tracking-wide text-[#FFF8EE] drop-shadow-[0_2px_6px_rgba(32,16,8,0.95)] sm:text-base">
                  {poolName} · {records.length === 10 ? '十連破殼現形' : '機緣破殼現形'}
                </span>
              </div>
              <p className="mt-0.5 text-xs font-bold text-[#F5E6D3]/90 tabular-nums drop-shadow-[0_1px_4px_rgba(32,16,8,0.95)]">
                {isPreview
                  ? `無損預覽：${previewLabel ?? ''}（不扣機緣券、不寫存檔）`
                  : `剩餘機緣券 ${activeTokens} 張 · 碎片 ${activeShards}`}
              </p>
            </div>
          </div>

          {/* 3D-Projected Diegetic Floating Item Anchors (Zero Box — pure interactive hitzones + slim floating micro-tags beneath each 3D floating item!) */}
          <div data-testid="gacha-result-grid" className="pointer-events-none fixed inset-0 z-10">
            {records.map((rec, idx) => {
              const item = COSMETIC_ITEMS_BY_ID[rec.itemId];
              const anchor = uiState.showcaseAnchors[idx];
              const isSingle = records.length === 1;
              const isFocused = focusedIndex === idx;
              const cx = anchor?.x ?? Math.round((typeof window !== 'undefined' ? window.innerWidth : 1280) * 0.5);
              const cy = anchor?.y ?? Math.round((typeof window !== 'undefined' ? window.innerHeight : 800) * 0.45);
              const sizePx = anchor?.sizePx ?? (isSingle ? 260 : 120);

              if (isSingle) {
                return (
                  <div
                    key={`${rec.pullId}-${idx}`}
                    data-testid={`gacha-result-card-${idx}`}
                    style={{
                      left: `${cx}px`,
                      top: `${cy}px`,
                      width: `${sizePx}px`,
                      height: `${sizePx}px`,
                    }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                    aria-label={item?.name ?? rec.itemId}
                  />
                );
              }

              return (
                <button
                  key={`${rec.pullId}-${idx}`}
                  type="button"
                  data-testid={`gacha-result-card-${idx}`}
                  onClick={() => handleSelectFloatingItem(idx, rec.rarity)}
                  style={{
                    left: `${cx}px`,
                    top: `${cy}px`,
                    width: `${Math.max(88, sizePx)}px`,
                    height: `${Math.max(88, sizePx)}px`,
                  }}
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer bg-transparent focus:outline-none"
                >
                  {/* Slim floating nameplate pinned neatly BELOW the floating 3D item (zero box covering the artwork!) */}
                  <div
                    className={`absolute left-1/2 top-[88%] flex -translate-x-1/2 flex-col items-center whitespace-nowrap transition-transform ${
                      isFocused ? 'scale-105' : 'opacity-90'
                    }`}
                  >
                    <div
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-black shadow-[0_3px_10px_rgba(24,12,6,0.75)] ${
                        isFocused
                          ? 'border border-[#FFE48F] bg-[#2A170D]/90 text-[#FFF8EE]'
                          : 'bg-[#2A170D]/72 text-[#FFF8EE]'
                      }`}
                    >
                      <span
                        className={`rounded px-1 text-[11px] font-black leading-tight ${RARITY_BADGE_STYLE[rec.rarity]}`}
                      >
                        {rec.rarity}
                      </span>
                      <span className="max-w-[96px] truncate sm:max-w-[124px]">
                        {item?.name ?? rec.itemId}
                      </span>
                    </div>
                    {rec.isDuplicate ? (
                      <span
                        data-testid={`gacha-dup-badge-${idx}`}
                        className="mt-0.5 text-[11px] font-black text-[#FFAE9E] tabular-nums drop-shadow-[0_1px_3px_rgba(24,12,6,0.95)]"
                      >
                        重複 +{rec.shardsGained} 碎
                      </span>
                    ) : (
                      <span className="mt-0.5 text-[11px] font-black text-[#A7F3B5] drop-shadow-[0_1px_3px_rgba(24,12,6,0.95)]">
                        NEW!
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Sleek Translucent Cinema Caption & Action Bar along the bottom edge (ZERO popout modal!) */}
          <div className="pointer-events-auto relative z-20 flex flex-col gap-2.5 bg-gradient-to-t from-[#1A100A]/92 via-[#1A100A]/62 to-transparent px-4 pt-8 pb-4 sm:flex-row sm:items-end sm:justify-between sm:px-7 sm:pb-6">
            {activeRec && (
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-md px-2.5 py-0.5 text-xs font-black tracking-wider ${RARITY_BADGE_STYLE[activeRec.rarity]}`}
                  >
                    {activeRec.rarity}
                  </span>
                  {activeItem && (
                    <span className="rounded-md bg-[#FFF8EE]/15 px-2 py-0.5 text-xs font-bold text-[#F5E6D3]">
                      {COSMETIC_SLOT_LABELS[activeItem.slot]}
                    </span>
                  )}
                  {activeRec.pityTriggered !== 'none' && (
                    <span className="rounded-md bg-[#E85D4A] px-2 py-0.5 text-xs font-black text-[#FFF8EE]">
                      保底觸發
                    </span>
                  )}
                  {activeRec.isDuplicate ? (
                    <span
                      data-testid="gacha-dup-badge-active"
                      className="text-xs font-black text-[#FFAE9E] tabular-nums"
                    >
                      重複 +{activeRec.shardsGained} 造型碎片
                    </span>
                  ) : (
                    <span className="text-xs font-black text-[#A7F3B5]">NEW! 首度入手</span>
                  )}
                </div>

                <h3
                  className={`mt-1 text-xl font-black tracking-wide drop-shadow-[0_2px_10px_rgba(24,12,6,0.95)] sm:text-2xl ${RARITY_TITLE_GLOW[activeRec.rarity]}`}
                >
                  {activeItem?.name ?? activeRec.itemId}
                </h3>

                {(activeItem?.ssrQuote || activeItem?.flavorText) && (
                  <p className="mt-0.5 max-w-2xl text-xs font-bold text-[#F5E6D3]/92 drop-shadow-[0_1px_6px_rgba(24,12,6,0.95)] sm:text-sm">
                    {activeItem.ssrQuote ? `「${activeItem.ssrQuote}」` : activeItem.flavorText}
                  </p>
                )}

                {records.length > 1 && (
                  <p className="mt-1 text-xs font-bold text-[#FFE48F]/80">
                    點選空中任一件浮空造型，可即時聚焦賞析
                  </p>
                )}
              </div>
            )}

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              {wardrobeTarget && (
                <button
                  type="button"
                  data-testid="gacha-go-wardrobe"
                  onClick={() => closeGachaTheater({ goToWardrobe: wardrobeTarget })}
                  className="min-h-[48px] cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#EAF6FF] px-4 py-2 text-sm font-black text-[#4A3525] shadow-[0_4px_0_#4A3525] transition-transform active:translate-y-0.5"
                >
                  前往衣櫃穿戴
                </button>
              )}

              <button
                type="button"
                data-testid="gacha-pull-again"
                disabled={!isPreview && !canPullAgainReal}
                onClick={handlePullAgain}
                className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-2xl border-2 border-[#4A3525] px-5 py-2 text-sm font-black shadow-[0_4px_0_#4A3525] transition-transform active:translate-y-0.5 tabular-nums ${
                  isPreview || canPullAgainReal
                    ? 'cursor-pointer bg-[#FFF1BE] text-[#4A3525] hover:bg-[#FFE48F]'
                    : 'cursor-not-allowed bg-[#D8C9B8]/80 text-[#7A6352] opacity-80'
                }`}
              >
                <CraftIcon assetKey="ui_shop_reroll" alt="再抽一次" className="h-4 w-4" />
                <span>
                  {isPreview
                    ? '再抽一次（重播）'
                    : !poolOpen
                      ? '此池公休中'
                      : !canPullAgainReal
                        ? `機緣券不足（需 ${requiredTokens} 券）`
                        : preferredPullCount === 10
                          ? `再來 10 連（${requiredTokens} 券）`
                          : `再抽 1 次（${requiredTokens} 券）`}
                </span>
              </button>

              <button
                type="button"
                data-testid="gacha-result-close"
                onClick={() => closeGachaTheater()}
                className="min-h-[48px] cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#F4B942] px-6 py-2 text-sm font-black text-[#4A3525] shadow-[0_4px_0_#4A3525] transition-transform active:translate-y-0.5"
              >
                收下造型 ✓
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
