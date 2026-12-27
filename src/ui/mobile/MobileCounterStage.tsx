import { memo, useEffect, useState } from 'react';
import { audioManager } from '../../audio';
import {
  ASSET_MANIFEST,
  ITEMS_BY_ID,
  TOPPINGS_BY_ID,
  resolveLicenseModifiers,
} from '../../data';
import {
  CHARACTER_RIGS,
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SLOT_SIZE_RATIO,
  resolveCharacterStandeeAsset,
} from '../../data/gacha';
import {
  canFulfillOrder,
  estimateOrderScore,
  formatCompactNumber,
  getComboMultiplier,
} from '../../engine';
import { mapCustomerToStandeeKey } from '../../scene/diorama/types';
import { useGameStore } from '../../store/useGameStore';
import type { CustomerOrder, NeighborhoodErrand } from '../../types/board';
import type { CosmeticItem, CosmeticSlot } from '../../types/cosmetics';
import { CraftIcon } from '../kit';

const SLOT_PREVIEW_Z: Record<CosmeticSlot, number> = {
  mount: 1,
  aura_back: 2,
  outfit: 4,
  expression: 5,
  face_acc: 6,
  headgear: 7,
  held_prop: 8,
  pet_follower: 9,
};

function SpiritStoneMiniGlyph({ className = 'h-3 w-3 shrink-0' }: { className?: string }) {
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

function ErrandMiniGlyph({ kind }: { kind: NeighborhoodErrand['kind'] }) {
  if (kind === 'no_recycle') {
    return <CraftIcon assetKey="ui_clipboard" alt="" className="h-3.5 w-3.5 shrink-0" />;
  }
  if (kind === 'skip_merge') {
    return <CraftIcon assetKey="ui_rush_bolt" alt="" className="h-3.5 w-3.5 shrink-0" />;
  }
  if (kind === 'clear_obstacle') {
    return <CraftIcon assetKey="ui_fever_flame" alt="" className="h-3.5 w-3.5 shrink-0" />;
  }
  return <CraftIcon assetKey="ui_order_clip" alt="" className="h-3.5 w-3.5 shrink-0" />;
}

/**
 * Crisp high-resolution 2D Bobo standee with live Wardrobe cosmetics synced to `characterLoadouts.bobo`.
 * Uses a strict 1:1 square doll frame so all 256x256 anchor coordinates (beanie, glasses, outfit) align pixel-perfectly.
 */
const MobileBoboCounterPortrait = memo(function MobileBoboCounterPortrait({
  equipped,
  isFever,
  comboCount,
  onTap,
}: {
  equipped: Partial<Record<CosmeticSlot, string>>;
  isFever: boolean;
  comboCount: number;
  onTap: () => void;
}) {
  const rig = CHARACTER_RIGS.bobo;
  const [variantFailed, setVariantFailed] = useState(false);

  useEffect(() => {
    setVariantFailed(false);
  }, [equipped.outfit, equipped.expression]);

  const resolvedBaseSrc = resolveCharacterStandeeAsset('bobo', {
    characterId: 'bobo',
    equipped,
  });
  const usingVariant = rig && resolvedBaseSrc !== rig.baseBodyAsset && !variantFailed;
  const baseSrc = usingVariant
    ? resolvedBaseSrc
    : rig?.baseBodyAsset ?? '/assets/characters/standee_bobo.webp';

  const equippedEntries = Object.entries(equipped)
    .map(([slotKey, itemId]) => {
      const slot = slotKey as CosmeticSlot;
      const item = itemId ? COSMETIC_ITEMS_BY_ID[itemId] : undefined;
      return item ? { slot, item } : null;
    })
    .filter((entry): entry is { slot: CosmeticSlot; item: CosmeticItem } => Boolean(entry));

  return (
    <button
      type="button"
      data-testid="mobile-bobo-portrait"
      onClick={onTap}
      aria-label="主角波波（點擊開啟衣櫃換裝）"
      className={`craft-press craft-focus-ring relative flex h-[146px] w-[76px] shrink-0 cursor-pointer flex-col items-center justify-between overflow-hidden rounded-xl border-2 px-0.5 pt-2 pb-1.5 transition-shadow min-[380px]:w-[84px] ${
        isFever
          ? 'border-[#D94B38] bg-gradient-to-b from-[#FFE6B8] to-[#F6C882] shadow-[0_0_0_2px_rgba(244,196,83,0.6),0_2px_0_#7B2216]'
          : 'border-[#7A4E2D] bg-gradient-to-b from-[#FFF9EE] to-[#EFE0C7] shadow-[0_2px_0_#5C3820]'
      }`}
    >
      {/* Subtle warm halo behind Bobo */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-1 top-2 h-20 rounded-full opacity-80"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(255,244,210,0.95) 0%, rgba(244,196,83,0.18) 68%, transparent 100%)',
        }}
      />

      {/* Strict 1:1 square layered doll box matching PaperDollPreview 256x256 coordinate grid */}
      <div className="pointer-events-none relative mt-1 h-[74px] w-[74px] shrink-0 min-[380px]:h-[82px] min-[380px]:w-[82px]">
        <img
          src={baseSrc}
          alt="波波"
          decoding="async"
          draggable={false}
          onError={() => {
            if (usingVariant) setVariantFailed(true);
          }}
          className="pointer-events-none absolute inset-0 z-[3] h-full w-full object-contain"
        />
        {rig &&
          equippedEntries.map(({ slot, item }) => {
            if (
              item.renderMode === 'character_variant' &&
              usingVariant &&
              item.perCharacterAssets?.bobo === resolvedBaseSrc
            ) {
              return null;
            }
            const anchor = rig.anchors[slot];
            if (!anchor) return null;
            const rot = anchor.rotation ?? 0;
            const scale = (anchor.scale ?? 1.0) * (item.physicalScale ?? 1.0);
            const ax = item.attachPoint?.x ?? 0.5;
            const ay = item.attachPoint?.y ?? 0.5;
            const layerZ = item.renderBehind ? 2 : SLOT_PREVIEW_Z[slot];

            if (item.fullCanvas) {
              const leftPct = 50 + ((anchor.x - 128) / 256) * 100;
              const topPct = 50 + ((anchor.y - 128) / 256) * 100;
              const sizePct = scale * 100;
              return (
                <img
                  key={`${slot}-${item.id}`}
                  src={item.assetPath}
                  alt={item.name}
                  decoding="async"
                  draggable={false}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${sizePct}%`,
                    height: `${sizePct}%`,
                    zIndex: layerZ,
                    transform: `translate(-${ax * 100}%, -${ay * 100}%) rotate(${rot}deg)`,
                  }}
                  className="pointer-events-none absolute object-contain"
                />
              );
            }

            const effX = anchor.x + (item.anchorOffset?.x ?? 0);
            const effY = anchor.y + (item.anchorOffset?.y ?? 0);
            const leftPct = (effX / 256) * 100;
            const topPct = (effY / 256) * 100;
            const sizePct =
              (item.replacesBaseBody ? 58 : COSMETIC_SLOT_SIZE_RATIO[slot] * 100) * scale;
            return (
              <img
                key={`${slot}-${item.id}`}
                src={item.assetPath}
                alt={item.name}
                decoding="async"
                draggable={false}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${sizePct}%`,
                  height: `${sizePct}%`,
                  zIndex: layerZ,
                  transform: `translate(-${ax * 100}%, -${ay * 100}%) rotate(${rot}deg)`,
                }}
                className="pointer-events-none absolute object-contain"
              />
            );
          })}
      </div>

      {/* Bottom wooden nametag */}
      <span
        className={`relative z-10 rounded px-2 py-0.5 text-[12px] leading-none font-black tabular-nums ${
          isFever
            ? 'bg-[#D94B38] text-[#FFF8EE]'
            : comboCount > 1
              ? 'bg-[#E8A838] text-[#4A3525]'
              : 'bg-[#6E4526] text-[#FFF7E8]'
        }`}
      >
        {isFever ? '狂熱!' : comboCount > 1 ? `波波×${comboCount}` : '波波'}
      </span>
    </button>
  );
});

export interface MobileCounterStageProps {
  orders: CustomerOrder[];
  itemCounts: Map<string, number>;
  isRacing: boolean;
  topOffsetPx?: number;
  onDeliverOrder: (orderId: string) => void;
  onInspectNonReadyOrder: (orderId: string) => void;
}

/**
 * Clean Portrait Mobile 2D Tea-Counter Stage (replaces blurry distant 3D buildings & overhanging roof):
 * - Left: High-res live 2D Bobo with pixel-aligned Wardrobe cosmetics
 * - Right: 3 equal-width 1-to-1 Customer Portrait + Tag Strip + Washi Order Slip cards (zero face occlusion, zero 360px text truncation)
 * - Supports both single-tap inspection/delivery AND direct cross-layer drag-and-drop from the 3D board onto `[data-order-id]`!
 */
export function MobileCounterStage({
  orders,
  itemCounts,
  isRacing,
  topOffsetPx = 54,
  onDeliverOrder,
  onInspectNonReadyOrder,
}: MobileCounterStageProps) {
  const mainBoard = useGameStore((s) => s.board);
  const mainJokers = useGameStore((s) => s.jokers);
  const race = useGameStore((s) => s.race);
  const board = isRacing && race.activeSession ? race.activeSession.board : mainBoard;
  const jokers = isRacing && race.activeSession ? race.activeSession.jokers : mainJokers;

  const phase = useGameStore((s) => s.phase);
  const recipeLevels = useGameStore((s) => s.recipeLevels);
  const starterId = useGameStore((s) => s.starterId);
  const licenseId = useGameStore((s) => s.licenseId);
  const stepsLeft = useGameStore((s) => s.stepsLeft);
  const teaBrickCharges = useGameStore((s) => s.teaBrickCharges);
  const comboCount = useGameStore((s) => s.comboCount);
  const dragHoveredOrderId = useGameStore((s) => s.dragHoveredOrderId);
  const selectedOrderId = useGameStore((s) => s.selectedOrderId);
  const iceSpreadAnim = useGameStore((s) => s.iceSpreadAnim);
  const characterLoadouts = useGameStore((s) => s.characterLoadouts);
  const setSelectedOrderId = useGameStore((s) => s.setSelectedOrderId);
  const setShowGachaDressing = useGameStore((s) => s.setShowGachaDressing);

  const activeLicenseMods = resolveLicenseModifiers(licenseId, starterId);
  const visibleOrders = orders.slice(0, 3);
  const boboEquipped = characterLoadouts.bobo?.equipped ?? {};

  return (
    <section
      aria-label="茶舖櫃台與顧客需求"
      data-testid="mobile-counter-stage"
      style={{
        top: `calc(${topOffsetPx}px + max(6px, env(safe-area-inset-top)))`,
        paddingLeft: 'max(8px, env(safe-area-inset-left))',
        paddingRight: 'max(8px, env(safe-area-inset-right))',
      }}
      className="pointer-events-none fixed inset-x-0 z-15 mx-auto w-full max-w-md"
    >
      <div className="craft-wood-plaque pointer-events-auto flex items-stretch gap-1.5 p-1.5">
        {/* Left: Crisp Live 2D Bobo Standee */}
        <MobileBoboCounterPortrait
          equipped={boboEquipped}
          isFever={phase === 'FEVER_ACTIVE'}
          comboCount={comboCount}
          onTap={() => {
            audioManager.playSfx('sfx_ui_click');
            audioManager.triggerHaptic(8);
            setShowGachaDressing(true, 'wardrobe');
          }}
        />

        {/* Right: 1-to-1 Customer Portrait + Dedicated Tag Strip + Order Slip Grid */}
        <div
          className="grid min-w-0 flex-1 gap-1"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, visibleOrders.length)}, minmax(0, 1fr))`,
          }}
        >
          {visibleOrders.map((order) => {
            const standeeKey = mapCustomerToStandeeKey(order.customerId);
            const standeePath =
              ASSET_MANIFEST[standeeKey]?.path ?? '/assets/characters/standee_ahong.webp';

            // Bounty Errand Card
            if (order.errand) {
              const errand = order.errand;
              const rewardLabel =
                errand.rewardGold > 0
                  ? `+${errand.rewardGold} 金`
                  : `+${errand.rewardScore} 靈石`;
              return (
                <button
                  key={order.id}
                  type="button"
                  data-testid={`order-bubble-${order.id}`}
                  data-order-id={order.id}
                  data-errand-kind={errand.kind}
                  data-errand-progress={`${errand.progress}/${errand.target}`}
                  onClick={() => {
                    if (selectedOrderId) setSelectedOrderId(null);
                    onInspectNonReadyOrder(order.id);
                  }}
                  className="craft-press craft-focus-ring relative flex h-[146px] min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border-2 border-[#5C3820] bg-[#EBD0A4] text-[#4A3525] shadow-[0_2px_0_#5C3820]"
                >
                  {/* Unobstructed Customer Portrait Window */}
                  <div className="relative flex h-[62px] w-full items-end justify-center overflow-hidden bg-gradient-to-b from-[#FAF0DD] to-[#E6CCA2]">
                    <img
                      src={standeePath}
                      alt={order.customerName}
                      decoding="async"
                      draggable={false}
                      className="h-[60px] w-full object-contain object-bottom"
                    />
                  </div>

                  {/* Clean Progress Tag Strip (never covers customer face) */}
                  <div className="flex items-center justify-center gap-1 border-t border-[#7A4E2D]/35 bg-[#E2C08D] px-1 py-0.5">
                    <span
                      data-testid={`errand-progress-${errand.kind}`}
                      className="rounded-full border border-[#4A3525] bg-[#FFF8EE] px-1.5 py-0.5 text-[12px] leading-none font-black tabular-nums"
                    >
                      {errand.progress}/{errand.target}
                    </span>
                  </div>

                  {/* Errand Slip Details */}
                  <div className="flex flex-1 flex-col items-center justify-center gap-1 bg-[#EBD0A4] px-1 py-1">
                    <div className="flex max-w-full items-center gap-0.5">
                      <ErrandMiniGlyph kind={errand.kind} />
                      <span className="truncate text-[12px] leading-tight font-black">
                        {errand.title}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-0.5 rounded-full border border-[#5C3820]/70 bg-[#FFF3C4] px-1.5 py-0.5 text-[12px] leading-none font-black tabular-nums">
                      {errand.rewardGold > 0 ? (
                        <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3 w-3 shrink-0" />
                      ) : (
                        <SpiritStoneMiniGlyph className="h-3 w-3 shrink-0" />
                      )}
                      <span>{rewardLabel}</span>
                    </span>
                  </div>
                </button>
              );
            }

            // Standard / Limited Customer Order Card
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

            const wishTopping = order.preferredTopping
              ? TOPPINGS_BY_ID[order.preferredTopping]
              : null;
            const primaryReq = order.requirements[0];
            const primaryItem = primaryReq ? ITEMS_BY_ID[primaryReq.itemId] : null;
            const haveCount = primaryReq
              ? Math.min(primaryReq.count, itemCounts.get(primaryReq.itemId) ?? 0)
              : 0;
            const reqMet = primaryReq ? haveCount >= primaryReq.count : false;
            const hasMetaTags = Boolean(
              order.limitedOrder || order.rushStepsLeft !== undefined || wishTopping
            );

            const orderAriaLabel = `${order.customerName}點單：${order.requirements
              .map(
                (req) =>
                  `${ITEMS_BY_ID[req.itemId]?.name ?? '飲品'} ${Math.min(
                    req.count,
                    itemCounts.get(req.itemId) ?? 0
                  )}/${req.count}`
              )
              .join('、')}${ready ? '，可立即蓋章交單' : ''}`;

            return (
              <button
                key={order.id}
                type="button"
                data-testid={`order-bubble-${order.id}`}
                data-order-id={order.id}
                data-preview-active={isPreviewSelected ? 'true' : 'false'}
                data-ready={ready ? 'true' : 'false'}
                aria-label={orderAriaLabel}
                onClick={() => {
                  if (isRacing) {
                    if (ready) onDeliverOrder(order.id);
                    return;
                  }
                  if (ready && !iceSpreadAnim) {
                    if (selectedOrderId === order.id) {
                      onDeliverOrder(order.id);
                    } else {
                      setSelectedOrderId(order.id);
                    }
                  } else {
                    if (selectedOrderId) setSelectedOrderId(null);
                    onInspectNonReadyOrder(order.id);
                  }
                }}
                className={`craft-press craft-focus-ring relative flex h-[146px] min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border-2 text-[#4A3525] transition-transform ${
                  isDragHover
                    ? 'scale-[1.04] border-[#D94B38] bg-[#FFE8BD] ring-2 ring-[#F4C453] shadow-[0_3px_0_#8D2619]'
                    : isPreviewSelected
                      ? 'scale-[1.02] border-[#B83828] bg-[#FFEAC2] ring-2 ring-[#F4C453] shadow-[0_2px_0_#8D2619]'
                      : ready
                        ? 'border-[#B83828] bg-[#FFF6DC] ring-2 ring-[#F4C453]/85 shadow-[0_2px_0_#8D2619]'
                        : 'border-[#6E4526] bg-[#FFFBF2] shadow-[0_2px_0_#5C3820]'
                }`}
              >
                {/* Zone 1: Unobstructed Crisp Customer Portrait */}
                <div className="relative flex h-[62px] w-full items-end justify-center overflow-hidden bg-gradient-to-b from-[#FAF0DD] to-[#EBD8BC]">
                  <img
                    src={standeePath}
                    alt={order.customerName}
                    decoding="async"
                    draggable={false}
                    className="h-[60px] w-full object-contain object-bottom"
                  />
                </div>

                {/* Zone 2: Dedicated Tag Bar between Portrait & Demand (never blocks customer face!) */}
                {hasMetaTags && (
                  <div className="flex items-center justify-center gap-0.5 border-t border-[#7A4E2D]/25 bg-[#F4E6CF] px-0.5 py-0.5">
                    {order.limitedOrder && (
                      <span
                        data-testid="limited-order-badge"
                        className="rounded bg-[#F7A072] px-1 py-0.5 text-[12px] leading-none font-black text-[#4A3525]"
                      >
                        限
                      </span>
                    )}
                    {order.rushStepsLeft !== undefined && (
                      <span
                        data-testid={`order-rush-badge-${order.id}`}
                        className={`rounded px-1 py-0.5 text-[12px] leading-none font-black tabular-nums ${
                          isRushUrgent
                            ? 'bg-[#D94B38] text-[#FFF8EE]'
                            : 'bg-[#FCE1B6] text-[#4A3525]'
                        }`}
                      >
                        {order.rushStepsLeft}步
                      </span>
                    )}
                    {wishTopping && (
                      <span
                        title={wishTopping.shortLabel}
                        className="inline-flex items-center gap-0.5 rounded bg-[#FFF8EE] px-1 py-0.5 text-[12px] leading-none font-black text-[#4A3525]"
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

                {/* Zone 3: Clean Washi Demand Slip (full untruncated drink name even on 360px) */}
                <div className="flex flex-1 flex-col items-center justify-center gap-0.5 border-t border-[#7A4E2D]/30 px-0.5 py-1">
                  <div className="flex max-w-full items-center justify-center gap-0.5">
                    {primaryItem && (
                      <CraftIcon
                        assetKey={primaryItem.assetKey}
                        alt={primaryItem.name}
                        className="h-5 w-5 shrink-0 object-contain min-[380px]:h-6 min-[380px]:w-6"
                      />
                    )}
                    <span className="whitespace-nowrap text-[12px] leading-tight font-black text-[#4A3525] min-[380px]:text-[13px]">
                      {primaryItem?.shortLabel ?? primaryItem?.name ?? '飲品'}
                    </span>
                  </div>

                  {ready ? (
                    <span
                      data-testid={`order-ready-badge-${order.id}`}
                      className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-[#7B2216] bg-[#C83E2B] px-1.5 py-0.5 text-[12px] leading-none font-black text-[#FFF8EE] tabular-nums shadow-[0_1px_0_#7B2216]"
                    >
                      <CraftIcon assetKey="ui_stamp_deliver" alt="" className="h-3 w-3 shrink-0" />
                      <span>
                        {isPreviewSelected ? '再點' : '交單'} {formatCompactNumber(est.minScore)}
                      </span>
                    </span>
                  ) : (
                    <div className="flex items-center justify-center gap-1 whitespace-nowrap text-[12px] leading-none font-black tabular-nums">
                      <span className={reqMet ? 'text-[#285A47]' : 'text-[#5C3820]'}>
                        {haveCount}/{primaryReq?.count ?? 1}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[#4A3525]">
                        <SpiritStoneMiniGlyph className="h-3 w-3 shrink-0" />
                        <span>{formatCompactNumber(est.minScore)}</span>
                      </span>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
