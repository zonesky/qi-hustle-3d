import { memo, useEffect, useState } from 'react';
import {
  CHARACTER_DISPLAY_NAMES,
  CHARACTER_RIGS,
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SLOT_SIZE_RATIO,
  resolveCharacterStandeeAsset,
} from '../../data/gacha';
import type { CosmeticItem, CosmeticSlot } from '../../types/cosmetics';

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

export const PaperDollPreview = memo(function PaperDollPreview({
  charId,
  equipped,
}: {
  charId: string;
  equipped: Partial<Record<CosmeticSlot, string>>;
}) {
  const rig = CHARACTER_RIGS[charId];
  const [variantFailed, setVariantFailed] = useState(false);

  useEffect(() => {
    setVariantFailed(false);
  }, [charId, equipped.outfit, equipped.expression]);

  if (!rig) return null;

  const resolvedBaseSrc = resolveCharacterStandeeAsset(charId, {
    characterId: charId,
    equipped,
  });
  const usingVariant = resolvedBaseSrc !== rig.baseBodyAsset && !variantFailed;
  const baseSrc = usingVariant ? resolvedBaseSrc : rig.baseBodyAsset;

  const equippedEntries = Object.entries(equipped)
    .map(([slotKey, itemId]) => {
      const slot = slotKey as CosmeticSlot;
      const item = itemId ? COSMETIC_ITEMS_BY_ID[itemId] : undefined;
      return item ? { slot, item } : null;
    })
    .filter((entry): entry is { slot: CosmeticSlot; item: CosmeticItem } => Boolean(entry));

  const mountEntry = equippedEntries.find((e) => e.slot === 'mount');
  const mountAnchor = rig.anchors.mount;

  return (
    <div
      data-testid="wardrobe-doll-preview"
      className="craft-wood-plaque relative mx-auto h-44 w-44 shrink-0 overflow-hidden sm:h-52 sm:w-52"
    >
      {/* Warm handcrafted stage vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(255,250,240,0.85) 0%, rgba(235,217,191,0.55) 72%, rgba(200,155,110,0.35) 100%)',
        }}
      />
      <div className="pointer-events-none absolute inset-2.5">
        <div className="relative h-full w-full">
          <img
            src={baseSrc}
            alt={CHARACTER_DISPLAY_NAMES[charId] ?? charId}
            decoding="async"
            draggable={false}
            onError={() => {
              if (usingVariant) setVariantFailed(true);
            }}
            className="pointer-events-none absolute inset-0 z-[3] h-full w-full object-contain"
          />
          {mountEntry && mountAnchor && (mountEntry.item.contactShadow ?? true) && (
            <div
              aria-hidden="true"
              style={{
                left: `${(mountAnchor.x / 256) * 100}%`,
                top: `${(rig.pivot.y / 256) * 100}%`,
                width: '36%',
                height: '8%',
                zIndex: 2,
                transform: 'translate(-50%, -50%)',
                background:
                  'radial-gradient(ellipse at center, rgba(74,53,37,0.26) 0%, rgba(74,53,37,0) 75%)',
              }}
              className="pointer-events-none absolute rounded-full"
            />
          )}
          {equippedEntries.map(({ slot, item }) => {
            if (
              item.renderMode === 'character_variant' &&
              usingVariant &&
              item.perCharacterAssets?.[charId] === resolvedBaseSrc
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
      </div>
      <div className="craft-wood-tag absolute bottom-1.5 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap px-2.5 py-0.5 text-xs font-black">
        {CHARACTER_DISPLAY_NAMES[charId] ?? charId}
      </div>
    </div>
  );
});
