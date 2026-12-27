import { memo, useEffect, useState } from 'react';
import {
  CHARACTER_DISPLAY_NAMES,
  CHARACTER_RIGS,
  COSMETIC_SLOT_LABELS,
  COSMETIC_SLOT_ORDER,
} from '../../data/gacha';
import type { CosmeticSlot } from '../../types/cosmetics';
import {
  PAPER_DOLL_MOUNT_FG_Z,
  PAPER_DOLL_SLOT_COLORS,
  type LayerImageTelemetry,
  type PaperDollTransformOverrides,
  computePaperDollLayerMetrics,
  resolveEffectiveRigAnchor,
} from './paperDollDiagnostics';

export type PaperDollBackdropMode = 'wood' | 'checker' | 'dark' | 'light';

export interface PaperDollDebugOptions {
  showGrid?: boolean;
  showAnchors?: boolean;
  showBBoxes?: boolean;
  backdrop?: PaperDollBackdropMode;
  hideBaseBody?: boolean;
  soloSlot?: CosmeticSlot | null;
  highlightSlot?: CosmeticSlot | null;
  zoom?: number;
  overrides?: PaperDollTransformOverrides;
  onImageTelemetry?: (key: string, info: LayerImageTelemetry) => void;
}

export interface PaperDollPreviewProps {
  charId: string;
  equipped: Partial<Record<CosmeticSlot, string>>;
  sizeClassName?: string;
  hideNameTag?: boolean;
  compact?: boolean;
  testId?: string;
  debug?: PaperDollDebugOptions;
}

const BACKDROP_STYLES: Record<PaperDollBackdropMode, React.CSSProperties> = {
  wood: {
    background:
      'radial-gradient(circle at 50% 42%, rgba(255,250,240,0.85) 0%, rgba(235,217,191,0.55) 72%, rgba(200,155,110,0.35) 100%)',
  },
  checker: {
    backgroundColor: '#E5DCCD',
    backgroundImage:
      'linear-gradient(45deg, #CFC3B1 25%, transparent 25%), linear-gradient(-45deg, #CFC3B1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #CFC3B1 75%), linear-gradient(-45deg, transparent 75%, #CFC3B1 75%)',
    backgroundSize: '16px 16px',
    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
  },
  dark: {
    background: '#221712',
  },
  light: {
    background: '#FFFDF8',
  },
};

export const PaperDollPreview = memo(function PaperDollPreview({
  charId,
  equipped,
  sizeClassName = 'h-44 w-44 sm:h-52 sm:w-52',
  hideNameTag = false,
  compact = false,
  testId = 'wardrobe-doll-preview',
  debug,
}: PaperDollPreviewProps) {
  const rig = CHARACTER_RIGS[charId];
  const [variantFailed, setVariantFailed] = useState(false);

  useEffect(() => {
    setVariantFailed(false);
  }, [charId, equipped.outfit, equipped.headgear, equipped.expression]);

  if (!rig) return null;

  const { baseSrc, usingVariant, riderTransform, layers } = computePaperDollLayerMetrics(
    charId,
    equipped,
    debug?.overrides,
    variantFailed
  );

  const visibleLayers = debug?.soloSlot
    ? layers.filter((layer) => layer.slot === debug.soloSlot)
    : layers;

  const mountLayer = visibleLayers.find((layer) => layer.slot === 'mount');
  const mountAnchor = resolveEffectiveRigAnchor(charId, 'mount', debug?.overrides);
  const backdropMode: PaperDollBackdropMode = debug?.backdrop ?? 'wood';
  const zoom = debug?.zoom ?? 1;
  const hasSvgOverlay = Boolean(debug?.showGrid || debug?.showAnchors || debug?.showBBoxes);
  const hasRiderOffset =
    !debug?.soloSlot &&
    (riderTransform.offsetX !== 0 ||
      riderTransform.offsetY !== 0 ||
      riderTransform.scale !== 1);
  const baseBodyStyle: React.CSSProperties | undefined = hasRiderOffset
    ? {
        transformOrigin: `${(rig.pivot.x / 256) * 100}% ${(rig.pivot.y / 256) * 100}%`,
        transform: `translate(${(riderTransform.offsetX / 256) * 100}%, ${(riderTransform.offsetY / 256) * 100}%) scale(${riderTransform.scale})`,
      }
    : undefined;

  return (
    <div
      data-testid={testId}
      className={`craft-wood-plaque relative mx-auto shrink-0 overflow-hidden ${sizeClassName}`}
    >
      {/* Stage backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={BACKDROP_STYLES[backdropMode]}
      />
      <div
        className={`pointer-events-none absolute ${compact ? 'inset-0.5' : 'inset-2.5'}`}
        style={
          zoom !== 1
            ? {
                transform: `scale(${zoom})`,
                transformOrigin: 'center center',
              }
            : undefined
        }
      >
        <div className="relative h-full w-full">
          {!debug?.hideBaseBody && (
            <img
              src={baseSrc}
              alt={CHARACTER_DISPLAY_NAMES[charId] ?? charId}
              decoding="async"
              draggable={false}
              onLoad={(e) => {
                debug?.onImageTelemetry?.('base', {
                  src: baseSrc,
                  status: 'loaded',
                  naturalWidth: e.currentTarget.naturalWidth,
                  naturalHeight: e.currentTarget.naturalHeight,
                });
              }}
              onError={() => {
                debug?.onImageTelemetry?.('base', {
                  src: baseSrc,
                  status: 'error',
                });
                if (usingVariant) setVariantFailed(true);
              }}
              style={baseBodyStyle}
              className="pointer-events-none absolute inset-0 z-[3] h-full w-full object-contain"
            />
          )}

          {mountLayer && mountAnchor && (mountLayer.item.contactShadow ?? true) && (
            <div
              aria-hidden="true"
              style={{
                left: `${((mountAnchor.x + riderTransform.offsetX) / 256) * 100}%`,
                top: `${((rig.pivot.y + (mountLayer.item.contactShadowOffsetY ?? riderTransform.offsetY)) / 256) * 100}%`,
                width: `${Math.round(34 * riderTransform.scale)}%`,
                height: '7%',
                zIndex: 2,
                transform: 'translate(-50%, -50%)',
                background:
                  'radial-gradient(ellipse at center, rgba(74,53,37,0.34) 0%, rgba(74,53,37,0) 75%)',
              }}
              className="pointer-events-none absolute rounded-full"
            />
          )}

          {visibleLayers.map((layer) => {
            if (layer.skipOverlayRender) {
              return null;
            }

            const {
              slot,
              item,
              resolvedAssetPath,
              effectiveAnchor,
              attachPoint,
              leftPct,
              topPct,
              sizePct,
              zIndex,
            } = layer;
            const telemetryKey = `${slot}:${item.id}`;
            const rot = item.fullCanvas ? 0 : effectiveAnchor.rotation;
            const imgStyle: React.CSSProperties = {
              left: `${leftPct}%`,
              top: `${topPct}%`,
              width: `${sizePct}%`,
              height: `${sizePct}%`,
              zIndex,
              transform: `translate(-${attachPoint.x * 100}%, -${attachPoint.y * 100}%) rotate(${rot}deg)`,
            };

            return (
              <div key={`${slot}-${item.id}`} className="contents">
                <img
                  src={resolvedAssetPath}
                  alt={item.name}
                  decoding="async"
                  draggable={false}
                  onLoad={(e) => {
                    debug?.onImageTelemetry?.(telemetryKey, {
                      src: resolvedAssetPath,
                      status: 'loaded',
                      naturalWidth: e.currentTarget.naturalWidth,
                      naturalHeight: e.currentTarget.naturalHeight,
                    });
                  }}
                  onError={() => {
                    debug?.onImageTelemetry?.(telemetryKey, {
                      src: resolvedAssetPath,
                      status: 'error',
                    });
                  }}
                  style={imgStyle}
                  className="pointer-events-none absolute object-contain"
                />
                {slot === 'mount' && item.foregroundAssetPath && (
                  <img
                    src={item.foregroundAssetPath}
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                    draggable={false}
                    onLoad={(e) => {
                      debug?.onImageTelemetry?.(`${telemetryKey}:fg`, {
                        src: item.foregroundAssetPath!,
                        status: 'loaded',
                        naturalWidth: e.currentTarget.naturalWidth,
                        naturalHeight: e.currentTarget.naturalHeight,
                      });
                    }}
                    onError={() => {
                      debug?.onImageTelemetry?.(`${telemetryKey}:fg`, {
                        src: item.foregroundAssetPath!,
                        status: 'error',
                      });
                    }}
                    style={{ ...imgStyle, zIndex: PAPER_DOLL_MOUNT_FG_Z }}
                    className="pointer-events-none absolute object-contain"
                  />
                )}
              </div>
            );
          })}

          {hasSvgOverlay && (
            <svg
              viewBox="0 0 256 256"
              aria-hidden="true"
              data-testid={`${testId}-debug-svg`}
              className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible"
            >
              {/* 256x256 coordinate grid + pivot */}
              {debug?.showGrid && (
                <g opacity={0.65}>
                  {[32, 64, 96, 128, 160, 192, 224].map((coord) => (
                    <g key={coord}>
                      <line
                        x1={coord}
                        y1={0}
                        x2={coord}
                        y2={256}
                        stroke={coord === 128 ? '#C84B31' : '#4A3525'}
                        strokeWidth={coord === 128 ? 1.2 : 0.6}
                        strokeDasharray={coord === 128 ? '4 3' : '2 3'}
                      />
                      <line
                        x1={0}
                        y1={coord}
                        x2={256}
                        y2={coord}
                        stroke={coord === 128 ? '#C84B31' : '#4A3525'}
                        strokeWidth={coord === 128 ? 1.2 : 0.6}
                        strokeDasharray={coord === 128 ? '4 3' : '2 3'}
                      />
                    </g>
                  ))}
                  <rect
                    x={0.5}
                    y={0.5}
                    width={255}
                    height={255}
                    fill="none"
                    stroke="#C84B31"
                    strokeWidth={1.2}
                    strokeDasharray="6 3"
                  />
                  {/* Rig foot pivot */}
                  <circle
                    cx={rig.pivot.x}
                    cy={rig.pivot.y}
                    r={3.5}
                    fill="#2F7D5B"
                    stroke="#FFF8EE"
                    strokeWidth={1}
                  />
                </g>
              )}

              {/* Bounding boxes & attach-point crosshairs for active equipped layers */}
              {debug?.showBBoxes &&
                visibleLayers.map((layer) => {
                  if (layer.skipOverlayRender) return null;
                  const isHighlighted = debug?.highlightSlot === layer.slot;
                  const color = layer.overflow.isOverflowing
                    ? '#D92D20'
                    : PAPER_DOLL_SLOT_COLORS[layer.slot];
                  return (
                    <g key={`bbox-${layer.slot}`}>
                      <rect
                        x={layer.bbox.left}
                        y={layer.bbox.top}
                        width={layer.sizePx}
                        height={layer.sizePx}
                        fill={isHighlighted ? `${color}18` : 'none'}
                        stroke={color}
                        strokeWidth={isHighlighted ? 2.2 : 1.3}
                        strokeDasharray={
                          layer.isShadowedVariant || layer.overflow.isOverflowing
                            ? undefined
                            : '4 2.5'
                        }
                      />
                      {/* AttachPoint crosshair at effective anchor */}
                      <line
                        x1={layer.effX - 6}
                        y1={layer.effY}
                        x2={layer.effX + 6}
                        y2={layer.effY}
                        stroke={color}
                        strokeWidth={1.6}
                      />
                      <line
                        x1={layer.effX}
                        y1={layer.effY - 6}
                        x2={layer.effX}
                        y2={layer.effY + 6}
                        stroke={color}
                        strokeWidth={1.6}
                      />
                      <circle
                        cx={layer.effX}
                        cy={layer.effY}
                        r={2.4}
                        fill="#FFF8EE"
                        stroke={color}
                        strokeWidth={1.4}
                      />
                    </g>
                  );
                })}

              {/* All 8 character rig anchor points */}
              {debug?.showAnchors &&
                COSMETIC_SLOT_ORDER.map((slot) => {
                  const anchor = resolveEffectiveRigAnchor(charId, slot, debug?.overrides);
                  if (!anchor) return null;
                  const color = PAPER_DOLL_SLOT_COLORS[slot];
                  const activeLayer = visibleLayers.find((l) => l.slot === slot);
                  const isFocused = debug?.highlightSlot === slot;
                  return (
                    <g key={`anchor-${slot}`}>
                      {activeLayer &&
                        !activeLayer.isActiveStandeeVariant &&
                        (activeLayer.effX !== anchor.x || activeLayer.effY !== anchor.y) && (
                          <line
                            x1={anchor.x}
                            y1={anchor.y}
                            x2={activeLayer.effX}
                            y2={activeLayer.effY}
                            stroke={color}
                            strokeWidth={1.4}
                            strokeDasharray="2 2"
                          />
                        )}
                      <circle
                        cx={anchor.x}
                        cy={anchor.y}
                        r={isFocused ? 4.5 : 3}
                        fill={color}
                        stroke="#FFF8EE"
                        strokeWidth={1.2}
                      />
                      {isFocused && (
                        <text
                          x={Math.min(220, Math.max(8, anchor.x + 6))}
                          y={Math.max(12, anchor.y - 5)}
                          fontSize={9}
                          fontWeight={800}
                          fill={color}
                          stroke="#FFF8EE"
                          strokeWidth={2.2}
                          paintOrder="stroke"
                        >
                          {COSMETIC_SLOT_LABELS[slot]} ({Math.round(anchor.x)},{Math.round(anchor.y)})
                        </text>
                      )}
                    </g>
                  );
                })}
            </svg>
          )}
        </div>
      </div>
      {!hideNameTag && (
        <div className="craft-wood-tag absolute bottom-1.5 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap px-2.5 py-0.5 text-xs font-black">
          {CHARACTER_DISPLAY_NAMES[charId] ?? charId}
        </div>
      )}
    </div>
  );
});
