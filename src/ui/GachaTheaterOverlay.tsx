import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, SkipForward, Sparkles } from 'lucide-react';
import { gachaSfx } from '../audio';
import { CHARACTER_RIGS, COSMETIC_ITEMS_BY_ID } from '../data/gacha';
import type {
  GachaCameoCutIn,
  GachaTheaterPhase,
} from '../scene/gachaTheater/GachaTheaterController';
import { RARITY_VISUALS } from '../scene/gachaTheater/stageAssets';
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
  skipped: boolean;
}

interface GachaTheaterOverlayProps {
  uiState: GachaTheaterUiState;
  onBeginPull: (clientY: number) => void;
  onUpdatePull: (clientY: number) => void;
  onReleasePull: () => void;
  onTriggerCrank: () => void;
  onSkip: () => void;
}

const RARITY_CARD_BG: Record<Rarity, string> = {
  N: 'bg-[#F7EFE2]',
  R: 'bg-[#EAF6FF]',
  SR: 'bg-[#EFE3F7]',
  SSR: 'bg-[#FFF1BE]',
};

const RARITY_BADGE_STYLE: Record<Rarity, string> = {
  N: 'bg-[#E8D5BE] text-[#4A3525]',
  R: 'bg-[#7CC6DF] text-[#4A3525]',
  SR: 'bg-[#B07FD9] text-[#FFF8EE]',
  SSR: 'bg-[#F4B942] text-[#4A3525] border border-[#4A3525]',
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
  onSkip,
}: GachaTheaterOverlayProps) {
  const activeGachaTheater = useGameStore((s) => s.activeGachaTheater);
  const gacha = useGameStore((s) => s.gacha);
  const season = useGameStore((s) => s.season);
  const closeGachaTheater = useGameStore((s) => s.closeGachaTheater);

  const [flippedIndices, setFlippedIndices] = useState<Set<number>>(() => new Set());
  const settledKeyRef = useRef<string | null>(null);

  // Reset or auto-flip all cards when entering settled state
  useEffect(() => {
    if (!activeGachaTheater) {
      settledKeyRef.current = null;
      setFlippedIndices(new Set());
      return;
    }
    if (uiState.phase === 'settled') {
      if (activeGachaTheater.records.length === 1 || uiState.skipped) {
        setFlippedIndices(new Set(activeGachaTheater.records.map((_, i) => i)));
      } else {
        // Only reset when a NEW session settles; never un-flip cards the player already revealed
        const key = activeGachaTheater.records.map((r) => r.pullId).join('|');
        if (settledKeyRef.current !== key) {
          settledKeyRef.current = key;
          setFlippedIndices(new Set());
        }
      }
    }
  }, [activeGachaTheater, uiState.phase, uiState.skipped]);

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

  const { records, poolName, isPreview, previewLabel } = activeGachaTheater;
  const activeBand = season.band;
  const activeTokens = activeBand ? gacha.tokensByBand[activeBand] ?? 0 : 0;
  const activeShards = activeBand ? gacha.shardsByBand[activeBand] ?? 0 : 0;

  const allFlipped = records.length <= 1 || flippedIndices.size >= records.length;

  const handleFlipCard = (idx: number, rarity: Rarity) => {
    if (flippedIndices.has(idx)) return;
    gachaSfx.playCardFlip(rarity);
    setFlippedIndices((prev) => {
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  };

  const handleFlipAll = () => {
    const highest = records.reduce<Rarity>(
      (acc, r) => (RARITY_ORDER[r.rarity] > RARITY_ORDER[acc] ? r.rarity : acc),
      'N',
    );
    gachaSfx.playCardFlip(highest);
    setFlippedIndices(new Set(records.map((_, i) => i)));
  };

  // Revealed SSR highlight (shown once at least one SSR card is flipped)
  const revealedSsrRecord = records.find(
    (r, idx) => r.rarity === 'SSR' && flippedIndices.has(idx),
  );
  const revealedSsrItem = revealedSsrRecord
    ? COSMETIC_ITEMS_BY_ID[revealedSsrRecord.itemId]
    : null;
  const ssrCharId =
    revealedSsrItem?.storyCharacterId && CHARACTER_RIGS[revealedSsrItem.storyCharacterId]
      ? revealedSsrItem.storyCharacterId
      : 'bobo';
  const ssrStandeeAsset = CHARACTER_RIGS[ssrCharId]?.baseBodyAsset;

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
            <SkipForward className="h-4 w-4" aria-hidden="true" />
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
            <ChevronDown
              className={`h-5 w-5 shrink-0 transition-transform ${
                uiState.isPulling ? 'translate-y-1 text-[#E85D4A]' : 'text-[#8C5E35]'
              }`}
              aria-hidden="true"
            />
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

      {/* ==================== SETTLEMENT OVERLAY ==================== */}
      {uiState.phase === 'settled' && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#362519]/78 p-2 sm:p-4">
          <div
            data-testid="gacha-result-overlay"
            className="flex max-h-[96dvh] w-full max-w-3xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-3 text-[#4A3525] shadow-[0_10px_0_#4A3525] sm:p-5"
          >
            {/* Preview Banner */}
            {isPreview && (
              <div className="mb-2 rounded-xl border-2 border-[#4A3525] bg-[#FFF1BE] px-3 py-1.5 text-center text-xs font-black text-[#4A3525]">
                無損演出預覽模式 · 不消耗機緣券、不寫入存檔
              </div>
            )}

            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b-2 border-[#4A3525]/20 pb-2">
              <div className="min-w-0">
                <h3 className="flex items-center gap-1.5 text-base font-black sm:text-lg">
                  <Sparkles className="h-4 w-4 shrink-0 text-[#E85D4A]" />
                  <span className="truncate">
                    {poolName}（{records.length === 10 ? '十連結果' : '單抽結果'}）
                  </span>
                </h3>
                <p className="text-xs font-bold text-[#8C5E35] tabular-nums">
                  {isPreview
                    ? `預覽樣本：${previewLabel ?? ''}`
                    : `剩餘機緣券 ${activeTokens} 張 · 碎片 ${activeShards}`}
                </p>
              </div>
            </div>

            {/* SSR Quote Highlight Banner with Character Standee */}
            {revealedSsrItem && (
              <div className="mt-2 flex items-center gap-2.5 rounded-2xl border-2 border-[#4A3525] bg-[#FFF1BE] px-3 py-1.5 text-xs font-black text-[#4A3525] sm:text-sm">
                {ssrStandeeAsset && (
                  <img
                    src={ssrStandeeAsset}
                    alt={ssrCharId}
                    className="h-10 w-10 shrink-0 rounded-xl border border-[#4A3525]/30 bg-[#FFF8EE] object-contain p-0.5"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <span className="text-[#E85D4A]">SSR「{revealedSsrItem.name}」</span>
                  {revealedSsrItem.ssrQuote && (
                    <span>：「{revealedSsrItem.ssrQuote}」</span>
                  )}
                </div>
              </div>
            )}

            {/* 1x Single Card vs 10x Interactive Talisman Flip Grid */}
            <div className="mt-2.5 flex-1 overflow-y-auto">
              <div
                data-testid="gacha-result-grid"
                className={
                  records.length > 1
                    ? 'grid grid-cols-2 gap-1.5 sm:grid-cols-5 sm:gap-2.5'
                    : 'mx-auto max-w-xs'
                }
              >
                {records.map((rec, idx) => {
                  const item = COSMETIC_ITEMS_BY_ID[rec.itemId];
                  const isFlipped = flippedIndices.has(idx);
                  const vis = RARITY_VISUALS[rec.rarity];
                  const backSeal =
                    rec.rarity === 'SSR' ? '仙' : rec.rarity === 'SR' ? '靈' : '緣';

                  if (records.length === 1) {
                    return (
                      <div
                        key={`${rec.pullId}-${idx}`}
                        data-testid={`gacha-result-card-${idx}`}
                        className={`flex flex-col items-center rounded-2xl border-[3px] border-[#4A3525] p-4 text-center shadow-[0_6px_0_#4A3525] ${RARITY_CARD_BG[rec.rarity]}`}
                      >
                        <img
                          src={item?.assetPath}
                          alt={item?.name ?? rec.itemId}
                          className="h-24 w-24 rounded-xl border-2 border-[#4A3525]/30 bg-[#FFF8EE] object-contain p-1.5"
                        />
                        <div className="mt-2.5 flex items-center justify-center gap-1.5">
                          <span
                            className={`rounded-md px-2 py-0.5 text-xs font-black ${RARITY_BADGE_STYLE[rec.rarity]}`}
                          >
                            {rec.rarity}
                          </span>
                          {rec.pityTriggered !== 'none' && (
                            <span className="rounded-md bg-[#E85D4A] px-2 py-0.5 text-xs font-black text-[#FFF8EE]">
                              保底
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-base font-black">
                          {item?.name ?? rec.itemId}
                        </div>
                        <div className="mt-0.5 text-sm font-bold tabular-nums">
                          {rec.isDuplicate ? (
                            <span
                              data-testid={`gacha-dup-badge-${idx}`}
                              className="text-[#E85D4A]"
                            >
                              重複 +{rec.shardsGained} 碎
                            </span>
                          ) : (
                            <span className="text-[#4B7F52]">NEW!</span>
                          )}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <button
                      key={`${rec.pullId}-${idx}`}
                      type="button"
                      data-testid={`gacha-result-card-${idx}`}
                      onClick={() => handleFlipCard(idx, rec.rarity)}
                      className={`gacha-flip-card block h-[78px] w-full cursor-pointer text-left sm:h-[154px] ${
                        isFlipped ? 'is-flipped' : ''
                      } ${uiState.skipped ? 'is-instant' : ''}`}
                    >
                      <div className="gacha-flip-inner">
                        {/* Card Back (Xuan-Paper Talisman) */}
                        <div
                          className="gacha-flip-face gacha-flip-back absolute inset-0 flex items-center justify-center gap-2 rounded-xl border-2 border-[#4A3525] p-2 sm:flex-col"
                          style={{
                            backgroundColor:
                              rec.rarity === 'SSR'
                                ? '#FFF1BE'
                                : rec.rarity === 'SR'
                                  ? '#EFE3F7'
                                  : '#F7EFE2',
                            borderColor: vis.border,
                          }}
                        >
                          <div
                            className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#4A3525] text-base font-black"
                            style={{ backgroundColor: vis.accent }}
                          >
                            {backSeal}
                          </div>
                          <span className="text-xs font-black text-[#4A3525]">
                            點擊翻牌
                          </span>
                        </div>

                        {/* Card Front (Revealed Cosmetic) */}
                        <div
                          className={`gacha-flip-face gacha-flip-front absolute inset-0 flex items-center gap-1.5 rounded-xl border-2 border-[#4A3525] p-1.5 sm:flex-col sm:justify-center sm:p-2 sm:text-center ${RARITY_CARD_BG[rec.rarity]}`}
                        >
                          <img
                            src={item?.assetPath}
                            alt={item?.name ?? rec.itemId}
                            className="h-10 w-10 shrink-0 rounded-lg border border-[#4A3525]/25 bg-[#FFF8EE] object-contain p-0.5 sm:h-14 sm:w-14"
                          />
                          <div className="min-w-0 flex-1 sm:w-full">
                            <div className="flex items-center gap-1 sm:justify-center">
                              <span
                                className={`rounded px-1 text-xs font-black ${RARITY_BADGE_STYLE[rec.rarity]}`}
                              >
                                {rec.rarity}
                              </span>
                              {rec.pityTriggered !== 'none' && (
                                <span className="rounded bg-[#E85D4A] px-1 text-xs font-black text-[#FFF8EE]">
                                  保底
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 truncate text-xs font-black">
                              {item?.name ?? rec.itemId}
                            </div>
                            <div className="text-xs font-bold tabular-nums">
                              {rec.isDuplicate ? (
                                <span
                                  data-testid={`gacha-dup-badge-${idx}`}
                                  className="text-[#E85D4A]"
                                >
                                  重複 +{rec.shardsGained} 碎
                                </span>
                              ) : (
                                <span className="text-[#4B7F52]">NEW!</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom Action Buttons (all >= 48px touch target) */}
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t-2 border-[#4A3525]/20 pt-2.5">
              {!allFlipped && (
                <button
                  type="button"
                  data-testid="gacha-flip-all"
                  onClick={handleFlipAll}
                  className="inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-xl border-2 border-[#4A3525] bg-[#FFF1BE] px-4 py-2 text-sm font-black text-[#4A3525] shadow-[0_3px_0_#4A3525]"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>一鍵全部翻開</span>
                </button>
              )}

              {wardrobeTarget && allFlipped && (
                <button
                  type="button"
                  data-testid="gacha-go-wardrobe"
                  onClick={() => closeGachaTheater({ goToWardrobe: wardrobeTarget })}
                  className="min-h-[48px] cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#EAF6FF] px-4 py-2 text-sm font-black text-[#4A3525] shadow-[0_3px_0_#4A3525]"
                >
                  前往衣櫃穿戴
                </button>
              )}

              <button
                type="button"
                data-testid="gacha-result-close"
                onClick={() => closeGachaTheater()}
                className="min-h-[48px] cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F4B942] px-5 py-2 text-sm font-black text-[#4A3525] shadow-[0_3px_0_#4A3525]"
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
