import { useEffect, useMemo, useRef, useState } from 'react';
import { formatCompactNumber } from '../../engine';
import {
  JuiceFlyEventQueue,
  evaluateComboHeatVisuals,
  type JuiceFlyQueueItem,
} from '../../scene/diorama/gameFeel';
import {
  computeComboHeatState,
  type ComboHeatState,
  type JuiceFlyEvent,
} from '../../scene/diorama/types';
import { CraftIcon } from '../kit';

export interface HudTargetSelectors {
  coin?: string;
  spirit_stone?: string;
}

export interface JuiceFlyOverlayProps {
  /** World/HUD juice events to animate (flying coins/spirit stones & world popups). */
  events: ReadonlyArray<JuiceFlyEvent>;
  /** Fires once when a flying coin / spirit_stone arrives at its HUD counter target. */
  onParticleArrive?: (event: JuiceFlyEvent) => void;
  /** Fires when an event finishes its full animation so parent state can prune it cleanly. */
  onEventComplete?: (eventId: string) => void;
  /** Active combo heat state used to progressively scale popup size & warmth. */
  comboHeat?: ComboHeatState | null;
  /** Optional reduced-motion override (falls back to OS prefers-reduced-motion media query). */
  reducedMotion?: boolean;
  /** Optional custom CSS selectors for HUD particle targets. */
  targetSelectors?: HudTargetSelectors;
}

export interface Point2D {
  x: number;
  y: number;
}

interface FlyingParticleSpec {
  id: string;
  delayMs: number;
  durationMs: number;
  start: Point2D;
  control: Point2D;
  end: Point2D;
  spinDeg: number;
}

interface ArrivalFlare {
  id: string;
  x: number;
  y: number;
  color: string;
  elapsedMs: number;
  durationMs: number;
}

const DEFAULT_COIN_SELECTOR = '[data-hud-target="coin"], [data-testid="hud-gold"]';
const DEFAULT_SPIRIT_SELECTOR =
  '[data-hud-target="spirit_stone"], [data-testid="hud-spirit-stone"], [data-testid="hud-wooden-plaque"]';

/**
 * Evaluates a point along a quadratic Bezier curve at t in [0, 1].
 */
export function evaluateQuadraticBezier2D(
  start: Point2D,
  control: Point2D,
  end: Point2D,
  t: number
): Point2D {
  const clamped = Math.max(0, Math.min(1, t));
  const inv = 1 - clamped;
  return {
    x: inv * inv * start.x + 2 * inv * clamped * control.x + clamped * clamped * end.x,
    y: inv * inv * start.y + 2 * inv * clamped * control.y + clamped * clamped * end.y,
  };
}

/**
 * Resolves the HUD landing target coordinates for flying coin / spirit-stone particles,
 * honoring explicit event targets first, then DOM selectors, then top-left safe fallback.
 */
export function resolveHudTargetCoords(
  event: JuiceFlyEvent,
  selectors?: HudTargetSelectors
): Point2D {
  if (
    typeof event.targetScreenX === 'number' &&
    Number.isFinite(event.targetScreenX) &&
    typeof event.targetScreenY === 'number' &&
    Number.isFinite(event.targetScreenY)
  ) {
    return { x: event.targetScreenX, y: event.targetScreenY };
  }

  const isCoin = event.kind === 'coin';
  const fallback: Point2D = isCoin ? { x: 148, y: 30 } : { x: 226, y: 30 };

  if (typeof document === 'undefined') {
    return fallback;
  }

  const selector = isCoin
    ? selectors?.coin ?? DEFAULT_COIN_SELECTOR
    : selectors?.spirit_stone ?? DEFAULT_SPIRIT_SELECTOR;

  try {
    const el = document.querySelector(selector);
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        // When falling back to the full wooden plaque for spirit_stone, aim at its right-mid section
        const isGenericPlaque =
          !isCoin && el.getAttribute('data-testid') === 'hud-wooden-plaque';
        return {
          x: isGenericPlaque ? rect.left + rect.width * 0.68 : rect.left + rect.width * 0.5,
          y: rect.top + rect.height * 0.5,
        };
      }
    }
  } catch {
    // Ignore invalid custom selector in runtime edge cases
  }

  return fallback;
}

/**
 * Formats a clean localized world-space popup label for a JuiceFlyEvent.
 */
export function formatJuicePopupLabel(event: JuiceFlyEvent): string {
  if (event.label && event.label.trim().length > 0) {
    return event.label;
  }
  const formattedAmt =
    typeof event.amount === 'number' ? formatCompactNumber(Math.round(event.amount)) : null;

  switch (event.kind) {
    case 'spirit_stone':
      return formattedAmt ? `+${formattedAmt} 💎` : '+靈石 💎';
    case 'coin':
      return formattedAmt ? `+${formattedAmt}` : '+金幣';
    case 'combo':
      return formattedAmt ? `${formattedAmt}x 連擊！` : '連擊！';
    case 'artifact_boost':
      return formattedAmt ? `法寶 ×${formattedAmt}!` : '法寶加成！';
    default:
      return formattedAmt ? `+${formattedAmt}` : '';
  }
}

function evaluateBackEaseOut(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const m = clamped - 1;
  return 1 + 2.70158 * m * m * m + 1.70158 * m * m;
}

function clampScreenPoint(x: number, y: number): Point2D {
  if (typeof window === 'undefined') return { x, y };
  const marginX = 72;
  const marginTop = 58;
  const marginBottom = 42;
  return {
    x: Math.max(marginX, Math.min(window.innerWidth - marginX, x)),
    y: Math.max(marginTop, Math.min(window.innerHeight - marginBottom, y)),
  };
}

function buildFlyingParticles(
  event: JuiceFlyEvent,
  target: Point2D
): FlyingParticleSpec[] {
  if (event.kind !== 'coin' && event.kind !== 'spirit_stone') {
    return [];
  }

  const amount = event.amount ?? 1;
  const count = amount >= 180 ? 5 : amount >= 50 ? 4 : 3;
  const specs: FlyingParticleSpec[] = [];
  const dx = target.x - event.screenX;
  const dy = target.y - event.screenY;

  for (let i = 0; i < count; i++) {
    const fan = count > 1 ? i / (count - 1) - 0.5 : 0; // -0.5 .. +0.5
    const jitterX = fan * 28;
    const jitterY = Math.abs(fan) * 12;
    const start: Point2D = {
      x: event.screenX + jitterX,
      y: event.screenY + jitterY,
    };

    // High warm parabolic arc fanning slightly sideways so particles read individually
    const midX = (start.x + target.x) * 0.5 + fan * 96 - Math.sign(dx || 1) * 24;
    const arcLift = Math.max(76, Math.min(180, Math.hypot(dx, dy) * 0.28 + 64));
    const midY = Math.min(start.y, target.y) - arcLift - Math.abs(fan) * 24;

    specs.push({
      id: `${event.id}-p${i}`,
      delayMs: i * 48,
      durationMs: 490 + i * 24,
      start,
      control: { x: midX, y: midY },
      end: target,
      spinDeg: (i % 2 === 0 ? 1 : -1) * (160 + i * 35),
    });
  }

  return specs;
}

/**
 * Handcrafted Taiwanese tea-shop jade spirit-stone faceted token SVG (ink #4A3525, never #000000).
 */
function SpiritStoneTokenIcon({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <polygon
        points="14,2 24,11 19,25 9,25 4,11"
        fill="#2E7D5B"
        stroke="#4A3525"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <polygon points="14,4 21,11 14,13 7,11" fill="#82D4B0" />
      <polygon points="14,13 21,11 18,23 14,23" fill="#25674B" />
      <polygon points="14,6 16.5,10 14,11.5 11.5,10" fill="#FFF8EE" opacity="0.88" />
    </svg>
  );
}

/**
 * Full-screen pointer-events-none world & HUD juice overlay:
 * - Curved bezier flying coin / spirit-stone clusters targeting HUD counters with arrival callbacks
 * - Handcrafted world-space floating popups (+130 💎, 3x 連擊！, 法寶 ×1.5!) with Back Ease-Out rise & fade
 * - Progressive Combo Heat sizing & warmth across Combo 2 -> 3 -> 4 -> 5 -> Fever
 * - Simplified fade-only mode under `prefers-reduced-motion`
 */
export function JuiceFlyOverlay({
  events,
  onParticleArrive,
  onEventComplete,
  comboHeat = null,
  reducedMotion: reducedMotionProp,
  targetSelectors,
}: JuiceFlyOverlayProps) {
  const [osReducedMotion, setOsReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setOsReducedMotion(e.matches);
    setOsReducedMotion(mq.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const reducedMotion = reducedMotionProp ?? osReducedMotion;

  const queueRef = useRef<JuiceFlyEventQueue>(new JuiceFlyEventQueue(24));
  const particleMapRef = useRef<Map<string, FlyingParticleSpec[]>>(new Map());
  const targetMapRef = useRef<Map<string, Point2D>>(new Map());
  const flaresRef = useRef<ArrivalFlare[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number | null>(null);

  const onArriveRef = useRef(onParticleArrive);
  const onCompleteRef = useRef(onEventComplete);
  const reducedMotionRef = useRef(reducedMotion);
  onArriveRef.current = onParticleArrive;
  onCompleteRef.current = onEventComplete;
  reducedMotionRef.current = reducedMotion;

  const [, setRenderTick] = useState(0);

  const ensureLoopRunning = useMemo(() => {
    return () => {
      if (rafIdRef.current !== null || typeof window === 'undefined') return;
      lastFrameMsRef.current = performance.now();

      const tick = (nowMs: number) => {
        const prev = lastFrameMsRef.current ?? nowMs;
        lastFrameMsRef.current = nowMs;
        const dtMs = Math.min(64, Math.max(0, nowMs - prev));

        const stepRes = queueRef.current.step(dtMs);

        for (const arrivedEv of stepRes.arrived) {
          onArriveRef.current?.(arrivedEv);
          if (!reducedMotionRef.current) {
            const target = targetMapRef.current.get(arrivedEv.id);
            if (target) {
              flaresRef.current.push({
                id: `flare-${arrivedEv.id}`,
                x: target.x,
                y: target.y,
                color: arrivedEv.kind === 'coin' ? '#F4C453' : '#2E7D5B',
                elapsedMs: 0,
                durationMs: 280,
              });
            }
          }
        }

        for (const doneEv of stepRes.completed) {
          particleMapRef.current.delete(doneEv.id);
          targetMapRef.current.delete(doneEv.id);
          onCompleteRef.current?.(doneEv.id);
        }

        // Advance HUD arrival flares
        for (let i = flaresRef.current.length - 1; i >= 0; i--) {
          flaresRef.current[i].elapsedMs += dtMs;
          if (flaresRef.current[i].elapsedMs >= flaresRef.current[i].durationMs) {
            flaresRef.current.splice(i, 1);
          }
        }

        const hasWork =
          queueRef.current.getActiveCount() > 0 || flaresRef.current.length > 0;
        setRenderTick((t) => (t + 1) & 0x3fffffff);

        if (hasWork) {
          rafIdRef.current = window.requestAnimationFrame(tick);
        } else {
          rafIdRef.current = null;
          lastFrameMsRef.current = null;
        }
      };

      rafIdRef.current = window.requestAnimationFrame(tick);
    };
  }, []);

  // Enqueue any newly arrived events
  useEffect(() => {
    let added = false;
    for (const ev of events) {
      if (queueRef.current.enqueue(ev, reducedMotion)) {
        added = true;
        if (ev.kind === 'coin' || ev.kind === 'spirit_stone') {
          const target = resolveHudTargetCoords(ev, targetSelectors);
          targetMapRef.current.set(ev.id, target);
          if (!reducedMotion) {
            particleMapRef.current.set(ev.id, buildFlyingParticles(ev, target));
          }
        }
      }
    }
    if (added) {
      setRenderTick((t) => (t + 1) & 0x3fffffff);
      ensureLoopRunning();
    }
  }, [events, reducedMotion, targetSelectors, ensureLoopRunning]);

  // Clean teardown on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      queueRef.current.clear();
      particleMapRef.current.clear();
      targetMapRef.current.clear();
      flaresRef.current = [];
    };
  }, []);

  const activeItems: ReadonlyArray<JuiceFlyQueueItem> = queueRef.current.getActive();
  const activeFlares = flaresRef.current;

  if (activeItems.length === 0 && activeFlares.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="juice-fly-overlay"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[35] overflow-hidden select-none"
      style={{ fontFamily: '"Noto Sans TC", system-ui, sans-serif' }}
    >
      {/* Curved Bezier Flying Spirit-Stone & Coin Particles (omitted under reducedMotion) */}
      {!reducedMotion &&
        activeItems.map((item) => {
          const particles = particleMapRef.current.get(item.event.id);
          if (!particles || particles.length === 0) return null;

          return particles.map((p) => {
            const localElapsed = item.elapsedMs - p.delayMs;
            if (localElapsed < 0 || localElapsed > p.durationMs) return null;

            const rawT = Math.max(0, Math.min(1, localElapsed / p.durationMs));
            // Smooth acceleration into the HUD counter
            const easedT =
              rawT < 0.5
                ? 2 * rawT * rawT
                : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
            const pos = evaluateQuadraticBezier2D(p.start, p.control, p.end, easedT);
            const popIn = rawT < 0.16 ? 0.65 + (rawT / 0.16) * 0.45 : 1.0 - rawT * 0.16;
            const opacity = rawT > 0.88 ? Math.max(0, 1 - (rawT - 0.88) / 0.12) : 1;
            const rotate = p.spinDeg * rawT;

            return (
              <div
                key={p.id}
                data-testid={`juice-fly-particle-${item.event.kind}`}
                style={{
                  position: 'fixed',
                  left: 0,
                  top: 0,
                  transform: `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${popIn.toFixed(3)}) rotate(${rotate.toFixed(1)}deg)`,
                  opacity,
                  willChange: 'transform, opacity',
                }}
              >
                {item.event.kind === 'coin' ? (
                  <div
                    className="flex h-7 w-7 items-center justify-center rounded-full"
                    style={{
                      background:
                        'radial-gradient(circle at 35% 30%, #FFF8E0 0%, #F4C453 68%, #C98B22 100%)',
                      border: '2px solid #4A3525',
                      boxShadow:
                        '0 2px 0 rgba(74, 53, 37, 0.72), 0 0 10px rgba(244, 196, 83, 0.55)',
                    }}
                  >
                    <CraftIcon
                      assetKey="ui_gold_coin"
                      alt=""
                      className="h-5 w-5"
                    />
                  </div>
                ) : (
                  <div
                    className="flex h-7 w-7 items-center justify-center rounded-full"
                    style={{
                      background:
                        'radial-gradient(circle at 35% 30%, #E7F7EF 0%, #7CC4A5 62%, #2E7D5B 100%)',
                      border: '2px solid #4A3525',
                      boxShadow:
                        '0 2px 0 rgba(74, 53, 37, 0.72), 0 0 10px rgba(244, 196, 83, 0.45)',
                    }}
                  >
                    <SpiritStoneTokenIcon size={20} />
                  </div>
                )}
              </div>
            );
          });
        })}

      {/* HUD Target Impact Glow Rings */}
      {!reducedMotion &&
        activeFlares.map((flare) => {
          const t = Math.max(0, Math.min(1, flare.elapsedMs / flare.durationMs));
          const scale = 0.65 + t * 1.15;
          const opacity = (1 - t) * 0.75;
          return (
            <div
              key={flare.id}
              style={{
                position: 'fixed',
                left: 0,
                top: 0,
                width: 34,
                height: 34,
                borderRadius: '9999px',
                border: `3px solid ${flare.color}`,
                boxShadow: `0 0 12px ${flare.color}`,
                transform: `translate3d(${flare.x.toFixed(1)}px, ${flare.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`,
                opacity,
                willChange: 'transform, opacity',
              }}
            />
          );
        })}

      {/* World-Space Handcrafted Floating Popups (+130 💎, 3x 連擊！, 法寶 ×1.5!) */}
      {activeItems.map((item) => {
        const { event } = item;
        const t = Math.max(0, Math.min(1, item.elapsedMs / Math.max(1, item.durationMs)));
        const anchor = clampScreenPoint(event.screenX, event.screenY);

        // Determine effective combo heat profile for progressive scaling & warmth
        const effectiveHeat =
          comboHeat ??
          computeComboHeatState(
            event.kind === 'combo'
              ? event.amount ?? (event.comboTier ?? 2)
              : event.comboTier ?? 0,
            event.comboTier === 5
          );
        const heatProfile = evaluateComboHeatVisuals(
          effectiveHeat.comboCount,
          effectiveHeat.isFever,
          reducedMotion
        );

        const isCombo = event.kind === 'combo';
        const isArtifact = event.kind === 'artifact_boost';
        const isCoin = event.kind === 'coin';

        const baseScale = isCombo
          ? heatProfile.popupScale
          : isArtifact
            ? 1.06
            : 1 + heatProfile.warmth * 0.14;

        let scale = 1;
        let offsetY = 0;
        let opacity = 1;

        if (reducedMotion) {
          // Simplified fade-only mode (zero vertical rise or overshoot bounce)
          scale = 1;
          offsetY = 0;
          opacity = t < 0.15 ? t / 0.15 : t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
        } else {
          // Crisp Back Ease-Out pop-in + gentle upward rise & fade
          const enterT = Math.min(1, t / 0.26);
          const pop = 0.62 + 0.38 * evaluateBackEaseOut(enterT);
          scale = pop * baseScale;
          const riseDistance = isCombo ? 64 : isArtifact ? 56 : 48;
          const riseEase = 1 - Math.pow(1 - t, 2.4);
          offsetY = -riseDistance * riseEase;
          opacity =
            t < 0.12
              ? t / 0.12
              : t > 0.7
                ? Math.max(0, 1 - (t - 0.7) / 0.3)
                : 1;
        }

        const label = formatJuicePopupLabel(event);
        const fontSizePx = isCombo
          ? Math.max(16, heatProfile.popupFontSizePx)
          : isArtifact
            ? 15
            : 15;

        const badgeStyle = isCombo
          ? {
              background:
                effectiveHeat.isFever || effectiveHeat.tier >= 4
                  ? 'linear-gradient(180deg, #E25845 0%, #C84B31 100%)'
                  : 'linear-gradient(180deg, #F8D46B 0%, #E8A838 100%)',
              color:
                effectiveHeat.isFever || effectiveHeat.tier >= 4 ? '#FFF8EE' : '#4A3525',
              borderColor: '#4A3525',
              boxShadow: `0 3px 0 #4A3525, 0 0 ${Math.round(8 + heatProfile.warmth * 14)}px ${heatProfile.accentHex}88`,
            }
          : isArtifact
            ? {
                background: 'linear-gradient(180deg, #E3F3EC 0%, #C6E6D7 100%)',
                color: '#2E7D5B',
                borderColor: '#2E7D5B',
                boxShadow:
                  '0 2.5px 0 #4A3525, 0 5px 12px rgba(74, 53, 37, 0.26)',
              }
            : isCoin
              ? {
                  background: 'linear-gradient(180deg, #FFF7E2 0%, #F4D27B 100%)',
                  color: '#4A3525',
                  borderColor: '#4A3525',
                  boxShadow:
                    '0 2.5px 0 #4A3525, 0 4px 10px rgba(74, 53, 37, 0.28)',
                }
              : {
                  background: 'linear-gradient(180deg, #FFFBF2 0%, #F2E4CC 100%)',
                  color: '#4A3525',
                  borderColor: '#4A3525',
                  boxShadow:
                    '0 2.5px 0 #4A3525, 0 0 10px rgba(244, 196, 83, 0.48)',
                };

        return (
          <div
            key={event.id}
            data-testid={`juice-popup-${event.kind}`}
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              transform: `translate3d(${anchor.x.toFixed(1)}px, ${(anchor.y + offsetY).toFixed(1)}px, 0) translate(-50%, -100%) scale(${scale.toFixed(3)})`,
              opacity,
              willChange: 'transform, opacity',
            }}
          >
            <div
              className="inline-flex items-center gap-1.5 rounded-xl border-2 px-2.5 py-1 font-black whitespace-nowrap tabular-nums"
              style={{
                ...badgeStyle,
                fontSize: `${fontSizePx}px`,
                lineHeight: 1.15,
              }}
            >
              {isCoin && (
                <CraftIcon
                  assetKey="ui_gold_coin"
                  alt=""
                  className="h-4 w-4 shrink-0"
                />
              )}
              {event.kind === 'spirit_stone' && <SpiritStoneTokenIcon size={18} />}
              <span>{label}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
