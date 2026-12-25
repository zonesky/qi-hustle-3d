import { FEEDBACK_TIERS, type FeedbackTier } from '../../data/uiTokens';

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
  }
}
