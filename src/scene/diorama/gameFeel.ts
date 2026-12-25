import { FEEDBACK_TIERS, type FeedbackTier } from '../../data/uiTokens';
import type { GridCoord } from '../../types/board';
import {
  COMBO_HEAT_GLOW_HEX,
  computeComboHeatState,
  type ComboHeatState,
  type DragMagnetPreview,
  type JuiceFlyEvent,
  type OrderDeliveryFlightEvent,
  type WorldPoint3D,
} from './types';

export interface GameFeelSettings {
  /** 0..1 scalar for trauma camera shake (accessibility toggle). */
  shakeStrength: number;
  /** Replaces bright hit flashes with a gentle static warm tint (WCAG 2.3.1). */
  reduceFlashing: boolean;
  /** Suppresses camera roll and zoom/FOV punches. */
  reduceCameraMotion: boolean;
}

export const DEFAULT_GAME_FEEL_SETTINGS: GameFeelSettings = {
  shakeStrength: 0.75,
  reduceFlashing: false,
  reduceCameraMotion: false,
};

export interface ShakeSample {
  offsetX: number;
  offsetY: number;
  rollRad: number;
  fovPunchDeg: number;
  active: boolean;
}

export interface FeedbackTriggerResult {
  tier: FeedbackTier;
  hitStopApplied: boolean;
  flashMode: 'none' | 'flash' | 'tint' | 'suppressed';
  particleCount: number;
}

/**
 * Single-owner Hit-Stop controller aligned with `game-feel` skill:
 * - Advances strictly on unscaled real time so hit-stop never stalls at low time scale.
 * - Overlapping hits keep the longest deadline and slowest scale, then restore the
 *   pre-hit speed once the last deadline expires.
 * - Caps freeze duration at 0.15s to prevent input sluggishness.
 */
export class HitStopController {
  private currentScale = 1.0;
  private previousScale = 1.0;
  private remainingRealSec = 0;

  public getTimeScale(): number {
    return this.currentScale;
  }

  public isActive(): boolean {
    return this.remainingRealSec > 0;
  }

  public setBaseTimeScale(scale: number): void {
    const clamped = Math.max(0, Math.min(2, scale));
    if (this.remainingRealSec > 0) {
      this.previousScale = clamped;
    } else {
      this.previousScale = clamped;
      this.currentScale = clamped;
    }
  }

  public trigger(durationSec: number, slowScale = 0.05): boolean {
    if (durationSec <= 0) return false;
    const clampedDur = Math.min(0.15, durationSec);
    const clampedSlow = Math.max(0, Math.min(1, slowScale));

    if (this.remainingRealSec <= 0) {
      this.previousScale = this.currentScale;
    }
    this.remainingRealSec = Math.max(this.remainingRealSec, clampedDur);
    this.currentScale = Math.min(this.currentScale, clampedSlow);
    return true;
  }

  public update(realDtSec: number): number {
    if (this.remainingRealSec <= 0) return this.currentScale;
    const safeDt = Math.max(0, realDtSec);
    this.remainingRealSec -= safeDt;
    if (this.remainingRealSec <= 0) {
      this.restore();
    }
    return this.currentScale;
  }

  public restore(): void {
    if (this.remainingRealSec > 0 || this.currentScale !== this.previousScale) {
      this.currentScale = this.previousScale;
      this.remainingRealSec = 0;
    }
  }

  public reset(): void {
    this.previousScale = 1.0;
    this.currentScale = 1.0;
    this.remainingRealSec = 0;
  }
}

/**
 * Trauma-squared camera shake + roll + brief FOV zoom punch.
 * Uses layered incommensurate sines (never raw frame-to-frame random buzz) and decays
 * strictly on unscaled real time so trauma reaches 0 within 1 / decayRate seconds even
 * while hit-stop pauses simulation time.
 */
export class TraumaShakeController {
  public readonly decayRate: number;
  public readonly maxOffsetX: number;
  public readonly maxOffsetY: number;
  public readonly maxRollRad: number;
  public readonly maxFovPunchDeg: number;

  private trauma = 0;
  private shakeClock = 0;
  private fovPunchDeg = 0;

  constructor(opts?: {
    decayRate?: number;
    maxOffsetX?: number;
    maxOffsetY?: number;
    maxRollRad?: number;
    maxFovPunchDeg?: number;
  }) {
    this.decayRate = opts?.decayRate ?? 1.6;
    this.maxOffsetX = opts?.maxOffsetX ?? 0.13;
    this.maxOffsetY = opts?.maxOffsetY ?? 0.095;
    this.maxRollRad = opts?.maxRollRad ?? 0.018;
    this.maxFovPunchDeg = opts?.maxFovPunchDeg ?? 1.65;
  }

  public getTrauma(): number {
    return this.trauma;
  }

  public addTrauma(amount: number): void {
    if (amount <= 0) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  public triggerZoomPunch(amountDeg: number): void {
    if (amountDeg <= 0) return;
    this.fovPunchDeg = Math.min(this.maxFovPunchDeg, Math.max(this.fovPunchDeg, amountDeg));
  }

  private sampleAxis(seed: number, t: number): number {
    return 0.6 * Math.sin(t * 11.0 + seed) + 0.4 * Math.sin(t * 23.0 + seed * 2.0);
  }

  public update(realDtSec: number, settings: GameFeelSettings): ShakeSample {
    const safeDt = Math.max(0, realDtSec);
    const strength = Math.max(0, Math.min(1, settings.shakeStrength));

    if (this.fovPunchDeg > 0) {
      this.fovPunchDeg = Math.max(0, this.fovPunchDeg - 8.5 * safeDt);
    }

    if (this.trauma <= 0 && this.fovPunchDeg <= 0) {
      return { offsetX: 0, offsetY: 0, rollRad: 0, fovPunchDeg: 0, active: false };
    }

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - this.decayRate * safeDt);
      this.shakeClock += safeDt * 3.2;
    }

    if (this.trauma <= 1e-6) {
      this.trauma = 0;
    }

    const shake = this.trauma * this.trauma * strength;
    const offsetX = shake > 0 ? this.maxOffsetX * shake * this.sampleAxis(0.0, this.shakeClock) : 0;
    const offsetY = shake > 0 ? this.maxOffsetY * shake * this.sampleAxis(1.7, this.shakeClock) : 0;
    const rollRad =
      shake > 0 && !settings.reduceCameraMotion
        ? this.maxRollRad * shake * this.sampleAxis(3.1, this.shakeClock)
        : 0;
    const fovPunchDeg = settings.reduceCameraMotion ? 0 : this.fovPunchDeg;

    const active = shake > 0 || fovPunchDeg > 1e-5;
    if (!active) {
      return { offsetX: 0, offsetY: 0, rollRad: 0, fovPunchDeg: 0, active: false };
    }

    return { offsetX, offsetY, rollRad, fovPunchDeg, active: true };
  }

  public reset(): void {
    this.trauma = 0;
    this.shakeClock = 0;
    this.fovPunchDeg = 0;
  }
}

/**
 * WCAG 2.3.1 photosensitivity limiter: never permits more than 3 bright flashes in any
 * rolling 1.0-second window, and converts flashes to a gentle tint when reduceFlashing is set.
 */
export class FlashRateLimiter {
  private readonly maxPerSecond = 3;
  private timestamps: number[] = [];

  public requestFlash(
    nowSec: number,
    reduceFlashing: boolean
  ): 'flash' | 'tint' | 'suppressed' {
    if (reduceFlashing) return 'tint';
    const cutoff = nowSec - 1.0;
    this.timestamps = this.timestamps.filter((t) => t > cutoff);
    if (this.timestamps.length >= this.maxPerSecond) {
      return 'suppressed';
    }
    this.timestamps.push(nowSec);
    return 'flash';
  }

  public reset(): void {
    this.timestamps = [];
  }
}

/**
 * Cubic back ease-out squash-and-stretch pop helper.
 * Always snaps to exact rest scale (1, 1, 1) once elapsed >= duration.
 */
export function evaluateOvershootPopScale(
  elapsedSec: number,
  durationSec: number,
  squashX = 1.24,
  squashY = 0.78
): { x: number; y: number; z: number; done: boolean } {
  if (durationSec <= 0 || elapsedSec >= durationSec) {
    return { x: 1, y: 1, z: 1, done: true };
  }
  const t = Math.max(0, Math.min(1, elapsedSec / durationSec));
  const m = t - 1;
  // Standard Back ease-out overshoot curve (c1 = 1.70158, c3 = 2.70158)
  const ease = 1 + 2.70158 * m * m * m + 1.70158 * m * m;
  return {
    x: squashX + (1 - squashX) * ease,
    y: squashY + (1 - squashY) * ease,
    z: 1,
    done: false,
  };
}

/**
 * Unified single-owner coordinator for all diorama game-feel channels.
 */
export class GameFeelCoordinator {
  public readonly hitStop = new HitStopController();
  public readonly shake = new TraumaShakeController();
  public readonly flashLimiter = new FlashRateLimiter();
  private settings: GameFeelSettings;
  private comboHeat: ComboHeatState = computeComboHeatState(0, false);

  constructor(initialSettings?: Partial<GameFeelSettings>) {
    this.settings = {
      ...DEFAULT_GAME_FEEL_SETTINGS,
      ...initialSettings,
    };
  }

  public getSettings(): GameFeelSettings {
    return { ...this.settings };
  }

  public updateSettings(patch: Partial<GameFeelSettings>): void {
    this.settings = { ...this.settings, ...patch };
    if (this.settings.shakeStrength <= 0) {
      this.shake.reset();
    }
  }

  public getComboHeat(): ComboHeatState {
    return { ...this.comboHeat };
  }

  public setComboHeat(
    comboCount: number,
    isFever: boolean,
    nowSec = 0
  ): {
    state: ComboHeatState;
    changed: boolean;
    tierEscalated: boolean;
    flashMode: 'none' | 'flash' | 'tint' | 'suppressed';
  } {
    const prev = this.comboHeat;
    const next = computeComboHeatState(comboCount, isFever);
    const changed =
      prev.comboCount !== next.comboCount ||
      prev.tier !== next.tier ||
      prev.isFever !== next.isFever;
    const tierEscalated = next.tier > prev.tier || (!prev.isFever && next.isFever);
    this.comboHeat = next;

    const flashMode: 'none' | 'flash' | 'tint' | 'suppressed' = tierEscalated
      ? this.flashLimiter.requestFlash(
          nowSec,
          this.settings.reduceFlashing || this.settings.reduceCameraMotion
        )
      : 'none';

    return {
      state: { ...next },
      changed,
      tierEscalated,
      flashMode,
    };
  }

  public triggerFeedback(tier: FeedbackTier, nowSec: number): FeedbackTriggerResult {
    const spec = FEEDBACK_TIERS[tier];
    if (this.settings.shakeStrength > 0) {
      this.shake.addTrauma(spec.trauma * 0.65);
    }

    let hitStopApplied = false;
    // Skip re-triggering hit-stop on impacts that land during an active freeze
    if (spec.hitStopSec > 0 && !this.hitStop.isActive() && !this.settings.reduceCameraMotion) {
      hitStopApplied = this.hitStop.trigger(spec.hitStopSec, tier === 'large' ? 0.04 : 0.08);
    }

    if (tier === 'large' && !this.settings.reduceCameraMotion) {
      this.shake.triggerZoomPunch(1.35);
    } else if (tier === 'medium' && !this.settings.reduceCameraMotion) {
      this.shake.triggerZoomPunch(0.45);
    }

    const flashMode: 'none' | 'flash' | 'tint' | 'suppressed' =
      tier === 'small'
        ? 'none'
        : this.flashLimiter.requestFlash(nowSec, this.settings.reduceFlashing);

    return {
      tier,
      hitStopApplied,
      flashMode,
      particleCount: spec.particleCount,
    };
  }

  public step(realDtSec: number): {
    simDt: number;
    timeScale: number;
    shake: ShakeSample;
  } {
    const safeRealDt = Math.max(0, realDtSec);
    const timeScale = this.hitStop.update(safeRealDt);
    const shake = this.shake.update(safeRealDt, this.settings);
    return {
      simDt: safeRealDt * timeScale,
      timeScale,
      shake,
    };
  }

  public reset(): void {
    this.hitStop.reset();
    this.shake.reset();
    this.flashLimiter.reset();
    this.comboHeat = computeComboHeatState(0, false);
  }
}

/* ============================================================================
 * Magnetic Drag Anticipation
 * ========================================================================== */

export interface MagnetAnticipationPose {
  tiltX: number;
  tiltZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  liftY: number;
  pullStrength: number;
}

export const REST_MAGNET_POSE: Readonly<MagnetAnticipationPose> = Object.freeze({
  tiltX: 0,
  tiltZ: 0,
  scaleX: 1,
  scaleY: 1,
  scaleZ: 1,
  liftY: 0,
  pullStrength: 0,
});

/**
 * Computes smooth magnetic pull strength in [0, 1] based on XZ distance between
 * the dragged pointer world position and a valid merge target cell center.
 */
export function computeMagnetPullStrength(
  pointerWorld: WorldPoint3D,
  targetWorld: WorldPoint3D,
  maxRadius = 1.15
): number {
  const safeRadius = Math.max(0.05, maxRadius);
  const dist = Math.hypot(pointerWorld.x - targetWorld.x, pointerWorld.z - targetWorld.z);
  if (dist >= safeRadius) return 0;
  const norm = Math.max(0, Math.min(1, 1 - dist / safeRadius));
  // Ease-out curve starting at 0.28 so hovering anywhere inside the cell reads immediately
  const eased = 1 - (1 - norm) * (1 - norm);
  return Number((0.28 + 0.72 * eased).toFixed(4));
}

/**
 * Evaluates subtle magnetic tilt toward the dragged pointer + gentle anticipatory
 * scale-breath (1.0 -> 1.07). Always returns exact REST_MAGNET_POSE when pull <= 0,
 * and clamps tilt/oscillation cleanly in reducedMotion mode.
 */
export function evaluateMagnetAnticipationPose(params: {
  targetWorld: WorldPoint3D;
  pointerWorld: WorldPoint3D;
  pullStrength: number;
  elapsedSec: number;
  reducedMotion: boolean;
}): MagnetAnticipationPose {
  const pull = Math.max(0, Math.min(1, params.pullStrength));
  if (pull <= 1e-4) {
    return { ...REST_MAGNET_POSE };
  }

  if (params.reducedMotion) {
    const gentleScale = Number((1 + 0.03 * pull).toFixed(4));
    return {
      tiltX: 0,
      tiltZ: 0,
      scaleX: gentleScale,
      scaleY: gentleScale,
      scaleZ: 1,
      liftY: 0,
      pullStrength: pull,
    };
  }

  const dx = params.pointerWorld.x - params.targetWorld.x;
  const dz = params.pointerWorld.z - params.targetWorld.z;
  const dirX = Math.max(-1, Math.min(1, dx / 0.42));
  const dirZ = Math.max(-1, Math.min(1, dz / 0.42));

  // Tilt top of standee subtly toward dragged pointer without clipping tray walls
  const tiltX = Math.max(-0.14, Math.min(0.14, dirZ * 0.11 * pull));
  const tiltZ = Math.max(-0.16, Math.min(0.16, -dirX * 0.14 * pull));

  // Gentle anticipatory scale-breath spanning [1.0, 1.07]
  const breath = 0.5 + 0.5 * Math.sin(params.elapsedSec * 7.2);
  const scaleX = 1.0 + pull * (0.035 + 0.035 * breath);
  const scaleY = 1.0 + pull * (0.03 + 0.04 * breath);
  const liftY = pull * (0.025 + 0.03 * breath);

  return {
    tiltX,
    tiltZ,
    scaleX,
    scaleY,
    scaleZ: 1,
    liftY,
    pullStrength: pull,
  };
}

/**
 * Stateful tracker for magnetic merge hover previews.
 * Guarantees deterministic clearedCellKey reporting on leave, cancel, or drop
 * so no target standee is ever left stuck-tilted.
 */
export class MagnetHoverStateController {
  private preview: DragMagnetPreview | null = null;
  private pointerWorld: WorldPoint3D | null = null;
  private activeCellKey: string | null = null;

  public getPreview(): DragMagnetPreview | null {
    return this.preview ? { ...this.preview } : null;
  }

  public getPointerWorld(): WorldPoint3D | null {
    return this.pointerWorld ? { ...this.pointerWorld } : null;
  }

  public getActiveCellKey(): string | null {
    return this.activeCellKey;
  }

  public isActive(): boolean {
    return Boolean(this.preview?.active);
  }

  public update(
    next: DragMagnetPreview | null,
    pointerWorld: WorldPoint3D | null = null
  ): {
    changed: boolean;
    preview: DragMagnetPreview | null;
    clearedCellKey: string | null;
  } {
    const normalized = next && next.active ? { ...next } : null;
    const nextCellKey =
      normalized && normalized.targetType === 'cell' && normalized.targetCoord
        ? `${normalized.targetCoord.row},${normalized.targetCoord.col}`
        : null;

    const prevCellKey = this.activeCellKey;
    const clearedCellKey = prevCellKey && prevCellKey !== nextCellKey ? prevCellKey : null;

    const prev = this.preview;
    const changed =
      Boolean(prev) !== Boolean(normalized) ||
      (prev !== null &&
        normalized !== null &&
        (prev.targetType !== normalized.targetType ||
          prev.targetKind !== normalized.targetKind ||
          prev.targetOrderId !== normalized.targetOrderId ||
          prev.targetJokerIndex !== normalized.targetJokerIndex ||
          prev.targetCoord?.row !== normalized.targetCoord?.row ||
          prev.targetCoord?.col !== normalized.targetCoord?.col ||
          Math.abs(prev.pullStrength - normalized.pullStrength) >= 0.04));

    this.preview = normalized;
    this.pointerWorld = normalized && pointerWorld ? { ...pointerWorld } : null;
    this.activeCellKey = nextCellKey;

    return {
      changed,
      preview: this.getPreview(),
      clearedCellKey,
    };
  }

  /**
   * Transitions out of magnetic anticipation on a valid merge release and returns
   * the target coordinate to hand off into Back Ease-Out pop bounce.
   */
  public commitMergeHandoff(): {
    coord: GridCoord | null;
    clearedCellKey: string | null;
    wasActive: boolean;
  } {
    const wasActive = Boolean(this.preview?.active);
    const coord =
      this.preview?.active &&
      this.preview.targetType === 'cell' &&
      this.preview.targetKind === 'merge' &&
      this.preview.targetCoord
        ? { ...this.preview.targetCoord }
        : null;
    const clearedCellKey = this.activeCellKey;

    this.preview = null;
    this.pointerWorld = null;
    this.activeCellKey = null;

    return { coord, clearedCellKey, wasActive };
  }

  public reset(): {
    changed: boolean;
    clearedCellKey: string | null;
  } {
    const changed = this.preview !== null || this.activeCellKey !== null;
    const clearedCellKey = this.activeCellKey;
    this.preview = null;
    this.pointerWorld = null;
    this.activeCellKey = null;
    return { changed, clearedCellKey };
  }
}

/* ============================================================================
 * Parabolic Order Delivery Flight (Headless Math & Lifecycle Queue)
 * ========================================================================== */

export interface ParabolicFlightSample {
  x: number;
  y: number;
  z: number;
  progress: number;
  scale: number;
  tiltZ: number;
  done: boolean;
}

/**
 * Evaluates a smooth 3D parabolic arc from board cell to customer hands.
 * Snaps cleanly to exact destination rest coordinates & zero tilt when progress >= 1.
 */
export function evaluateParabolicFlight(
  from: WorldPoint3D,
  to: WorldPoint3D,
  progress: number,
  arcHeight?: number
): ParabolicFlightSample {
  const t = Math.max(0, Math.min(1, progress));
  if (t >= 1) {
    return {
      x: to.x,
      y: to.y,
      z: to.z,
      progress: 1,
      scale: 1,
      tiltZ: 0,
      done: true,
    };
  }

  // Snappy launch, graceful deceleration into customer hands
  const eased = 1 - Math.pow(1 - t, 2.15);
  const horizDist = Math.hypot(to.x - from.x, to.z - from.z);
  const peak = arcHeight ?? Math.max(1.15, Math.min(2.35, 0.92 + horizDist * 0.24));

  const x = from.x + (to.x - from.x) * eased;
  const z = from.z + (to.z - from.z) * eased;
  const baseY = from.y + (to.y - from.y) * eased;
  const arcOffsetY = 4 * peak * t * (1 - t);
  const y = baseY + arcOffsetY;

  const sinPi = Math.sin(t * Math.PI);
  const scale = 1 + 0.18 * sinPi;
  const dx = to.x - from.x;
  const leanDir = Math.abs(dx) < 0.05 ? 1 : Math.sign(dx);
  const tiltZ = -leanDir * 0.22 * sinPi;

  return {
    x,
    y,
    z,
    progress: t,
    scale,
    tiltZ,
    done: false,
  };
}

export interface ActiveDeliveryFlightEntry {
  event: OrderDeliveryFlightEvent;
  elapsedMs: number;
  durationMs: number;
  arcHeight?: number;
  reducedMotion: boolean;
}

/**
 * Deterministic headless queue managing parabolic 3D order delivery flights.
 * Automatically removes landed entries so visuals & GPU standees clean up with zero leaks.
 */
export class OrderDeliveryFlightQueue {
  private entries: ActiveDeliveryFlightEntry[] = [];

  public launch(
    event: OrderDeliveryFlightEvent,
    options?: { arcHeight?: number; reducedMotion?: boolean }
  ): string {
    const reducedMotion = Boolean(options?.reducedMotion);
    const baseDuration = Math.max(120, event.durationMs || 460);
    const durationMs = reducedMotion ? Math.min(120, baseDuration) : baseDuration;
    this.entries.push({
      event,
      elapsedMs: 0,
      durationMs,
      arcHeight: reducedMotion ? 0.15 : options?.arcHeight,
      reducedMotion,
    });
    return event.id;
  }

  public step(dtSec: number): {
    active: Array<{ event: OrderDeliveryFlightEvent; sample: ParabolicFlightSample }>;
    landed: OrderDeliveryFlightEvent[];
  } {
    const dtMs = Math.max(0, dtSec * 1000);
    const active: Array<{ event: OrderDeliveryFlightEvent; sample: ParabolicFlightSample }> = [];
    const landed: OrderDeliveryFlightEvent[] = [];

    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i];
      entry.elapsedMs += dtMs;
      const progress = Math.min(1, entry.elapsedMs / Math.max(1, entry.durationMs));
      const sample = evaluateParabolicFlight(
        entry.event.fromWorld,
        entry.event.toWorld,
        progress,
        entry.arcHeight
      );
      if (sample.done) {
        landed.push(entry.event);
        this.entries.splice(i, 1);
      } else {
        active.push({ event: entry.event, sample });
      }
    }

    // Preserve oldest-first order for deterministic callbacks
    active.reverse();
    landed.reverse();
    return { active, landed };
  }

  public getActiveCount(): number {
    return this.entries.length;
  }

  public getActiveEntries(): ReadonlyArray<ActiveDeliveryFlightEntry> {
    return this.entries;
  }

  public clear(): void {
    this.entries = [];
  }
}

/* ============================================================================
 * Combo Heat Escalation & Board-Border Glow Modulation
 * ========================================================================== */

export interface ComboHeatVisualProfile {
  heat: ComboHeatState;
  /** Progressively scales floating popup size across Combo 2 -> 3 -> 4 -> 5 -> Fever. */
  popupScale: number;
  /** Readable font size (>= 15px, up to 24px in Fever). */
  popupFontSizePx: number;
  /** Monotonic warmth factor in [0, 1]. */
  warmth: number;
  /** Warm handcrafted palette accent hex. */
  accentHex: string;
  /** Handcrafted ink color (never pure #000000). */
  inkHex: string;
  /** Subtle golden board-border glow opacity. */
  boardGlowOpacity: number;
  /** Breathing pulse amplitude (0 under reducedMotion). */
  boardGlowPulseAmp: number;
  /** Pulse angular speed in rad/s (< 2Hz, well below WCAG 3Hz flash limit). */
  boardGlowPulseSpeed: number;
  /** Short localized heat badge label. */
  heatLabel: string;
}

const COMBO_WARM_ACCENT_STEPS = [
  '#C89B6E', // 0: calm hinoki
  '#E8A838', // 1: warm tea gold
  '#F4C453', // 2: bright spirit gold
  '#F29B38', // 3: amber blaze
  '#E86B3A', // 4: fiery amber-vermilion
  '#C84B31', // 5 / Fever: handcrafted vermilion seal glow
] as const;

/**
 * Maps `computeComboHeatState(comboCount, isFever)` into progressive popup sizing,
 * warmth color temperature, and board-border golden glow parameters.
 */
export function evaluateComboHeatVisuals(
  comboCount: number,
  isFever: boolean,
  reducedMotion = false
): ComboHeatVisualProfile {
  const heat = computeComboHeatState(comboCount, isFever);

  // Smooth monotonic progression across 0, 1, 2, 3, 4, 5, 6+, Fever
  const countFactor = isFever
    ? 1.0
    : heat.comboCount <= 0
      ? 0
      : heat.comboCount === 1
        ? 0.16
        : Math.min(0.95, 0.34 + (heat.comboCount - 2) * 0.13);
  const warmth = Number(Math.max(heat.intensity * 0.85, countFactor).toFixed(4));

  const popupScale = Number((1.0 + warmth * 0.42).toFixed(4));
  const popupFontSizePx = Math.round(15 + warmth * 9); // 15px .. 24px (always >= 14px)

  const accentIdx = isFever
    ? 5
    : heat.comboCount >= 5
      ? Math.max(heat.tier, 4)
      : heat.comboCount >= 3
        ? Math.max(heat.tier, 3)
        : heat.tier;
  const accentHex = COMBO_WARM_ACCENT_STEPS[Math.min(5, Math.max(0, accentIdx))];

  const rawGlowOpacity = warmth <= 0 ? 0 : Math.min(0.54, 0.08 + warmth * 0.46);
  const boardGlowOpacity = reducedMotion ? Math.min(0.28, rawGlowOpacity * 0.7) : rawGlowOpacity;
  const boardGlowPulseAmp = reducedMotion || warmth <= 0 ? 0 : Math.min(0.11, 0.03 + warmth * 0.08);
  // 4.5..7.5 rad/s => 0.72..1.19 Hz (strictly under WCAG 3Hz photosensitivity threshold)
  const boardGlowPulseSpeed = 4.5 + warmth * 3.0;

  const heatLabel = isFever
    ? '狂熱沸騰！'
    : heat.comboCount >= 5
      ? `${heat.comboCount}x 連擊炙熱！`
      : heat.comboCount >= 2
        ? `${heat.comboCount}x 連擊！`
        : '';

  return {
    heat,
    popupScale,
    popupFontSizePx,
    warmth,
    accentHex,
    inkHex: '#4A3525',
    boardGlowOpacity: Number(boardGlowOpacity.toFixed(4)),
    boardGlowPulseAmp: Number(boardGlowPulseAmp.toFixed(4)),
    boardGlowPulseSpeed: Number(boardGlowPulseSpeed.toFixed(4)),
    heatLabel,
  };
}

export interface ComboHeatBoardGlowSample {
  opacity: number;
  colorHex: string;
  intensity: number;
  flashMode: 'none' | 'flash' | 'tint' | 'suppressed';
  active: boolean;
}

/**
 * Evaluates subtle golden board-border glow intensity strictly bounded by
 * FlashRateLimiter (WCAG 2.3.1) and reducedMotion.
 */
export function evaluateBoardBorderGlow(params: {
  comboHeat: ComboHeatState;
  elapsedSec: number;
  reducedMotion: boolean;
  flashLimiter?: FlashRateLimiter | null;
  nowSec?: number;
  pulseRequested?: boolean;
}): ComboHeatBoardGlowSample {
  const { comboHeat, elapsedSec, reducedMotion, flashLimiter, nowSec = elapsedSec, pulseRequested = false } = params;
  if (comboHeat.tier === 0 && !comboHeat.isFever && comboHeat.comboCount <= 0) {
    return {
      opacity: 0,
      colorHex: COMBO_HEAT_GLOW_HEX[0],
      intensity: 0,
      flashMode: 'none',
      active: false,
    };
  }

  const profile = evaluateComboHeatVisuals(comboHeat.comboCount, comboHeat.isFever, reducedMotion);

  let flashMode: 'none' | 'flash' | 'tint' | 'suppressed' = 'none';
  let surgeBoost = 0;

  if (pulseRequested) {
    if (flashLimiter) {
      flashMode = flashLimiter.requestFlash(nowSec, reducedMotion);
    } else {
      flashMode = reducedMotion ? 'tint' : 'flash';
    }

    if (flashMode === 'flash') {
      surgeBoost = 0.12;
    } else if (flashMode === 'tint') {
      surgeBoost = 0.04;
    } else {
      surgeBoost = 0;
    }
  }

  const wave =
    reducedMotion || flashMode === 'suppressed'
      ? 0
      : Math.sin(elapsedSec * profile.boardGlowPulseSpeed) * profile.boardGlowPulseAmp;

  const maxCap = reducedMotion ? 0.30 : 0.62;
  const opacity = Number(
    Math.max(0, Math.min(maxCap, profile.boardGlowOpacity + wave + surgeBoost)).toFixed(4)
  );

  return {
    opacity,
    colorHex: comboHeat.borderGlowHex || profile.accentHex,
    intensity: profile.warmth,
    flashMode,
    active: opacity > 0.005,
  };
}

/* ============================================================================
 * JuiceFlyEvent Queue & Cleanup (Headless Shared State for JuiceFlyOverlay)
 * ========================================================================== */

export interface JuiceFlyQueueItem {
  event: JuiceFlyEvent;
  elapsedMs: number;
  durationMs: number;
  arriveAtMs: number;
  arrived: boolean;
  completed: boolean;
}

export class JuiceFlyEventQueue {
  private readonly maxConcurrent: number;
  private items: JuiceFlyQueueItem[] = [];
  private seenIds = new Set<string>();

  constructor(maxConcurrent = 24) {
    this.maxConcurrent = Math.max(4, maxConcurrent);
  }

  public enqueue(event: JuiceFlyEvent, reducedMotion = false): boolean {
    if (this.seenIds.has(event.id)) return false;

    const isFlyingToken = event.kind === 'coin' || event.kind === 'spirit_stone';
    const durationMs = reducedMotion
      ? isFlyingToken
        ? 420
        : 520
      : isFlyingToken
        ? 860
        : event.kind === 'combo'
          ? 920
          : 880;
    const arriveAtMs = reducedMotion
      ? isFlyingToken
        ? 160
        : 0
      : isFlyingToken
        ? 560
        : 0;

    // Enforce bounded capacity by evicting oldest completed/stale entry first
    if (this.items.length >= this.maxConcurrent) {
      const evicted = this.items.shift();
      if (evicted) {
        this.seenIds.delete(evicted.event.id);
      }
    }

    this.seenIds.add(event.id);
    this.items.push({
      event,
      elapsedMs: 0,
      durationMs,
      arriveAtMs,
      arrived: !isFlyingToken,
      completed: false,
    });
    return true;
  }

  public step(dtMs: number): {
    arrived: JuiceFlyEvent[];
    completed: JuiceFlyEvent[];
    active: ReadonlyArray<JuiceFlyQueueItem>;
  } {
    const safeDt = Math.max(0, dtMs);
    const arrived: JuiceFlyEvent[] = [];
    const completed: JuiceFlyEvent[] = [];

    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      item.elapsedMs += safeDt;

      if (!item.arrived && item.elapsedMs >= item.arriveAtMs) {
        item.arrived = true;
        arrived.push(item.event);
      }

      if (item.elapsedMs >= item.durationMs) {
        item.completed = true;
        completed.push(item.event);
        this.seenIds.delete(item.event.id);
        this.items.splice(i, 1);
      }
    }

    arrived.reverse();
    completed.reverse();
    return {
      arrived,
      completed,
      active: this.items,
    };
  }

  public getActive(): ReadonlyArray<JuiceFlyQueueItem> {
    return this.items;
  }

  public getActiveCount(): number {
    return this.items.length;
  }

  public clear(): void {
    this.items = [];
    this.seenIds.clear();
  }
}
