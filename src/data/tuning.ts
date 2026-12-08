import tuningRaw from './tuning.json';

export interface TuningConfig {
  dragThresholdPx: number;
  tapMaxDurationMs: number;
  idleHintDelayMs: number;
  jokerHighlightStepMs: number;
  jokerSettleDelayMs: number;
  hapticPulseMs: number;
  sfxMaxPlaybackRate: number;
}

export type TuningPresetName = 'default' | 'snappy';

interface TuningBounds {
  min: number;
  max: number;
}

const TUNING_BOUNDS: Record<keyof TuningConfig, TuningBounds> = {
  dragThresholdPx: { min: 2, max: 32 },
  tapMaxDurationMs: { min: 60, max: 500 },
  idleHintDelayMs: { min: 1000, max: 20000 },
  jokerHighlightStepMs: { min: 40, max: 1200 },
  jokerSettleDelayMs: { min: 40, max: 1200 },
  hapticPulseMs: { min: 5, max: 60 },
  sfxMaxPlaybackRate: { min: 1.0, max: 2.0 },
};

function clampConfig(base: TuningConfig, patch?: Partial<TuningConfig>): TuningConfig {
  const merged: TuningConfig = {
    dragThresholdPx: patch?.dragThresholdPx ?? base.dragThresholdPx,
    tapMaxDurationMs: patch?.tapMaxDurationMs ?? base.tapMaxDurationMs,
    idleHintDelayMs: patch?.idleHintDelayMs ?? base.idleHintDelayMs,
    jokerHighlightStepMs: patch?.jokerHighlightStepMs ?? base.jokerHighlightStepMs,
    jokerSettleDelayMs: patch?.jokerSettleDelayMs ?? base.jokerSettleDelayMs,
    hapticPulseMs: patch?.hapticPulseMs ?? base.hapticPulseMs,
    sfxMaxPlaybackRate: patch?.sfxMaxPlaybackRate ?? base.sfxMaxPlaybackRate,
  };

  const result = { ...base };
  (Object.keys(TUNING_BOUNDS) as Array<keyof TuningConfig>).forEach((key) => {
    const val = merged[key];
    const bounds = TUNING_BOUNDS[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      result[key] = Math.max(bounds.min, Math.min(bounds.max, val));
    }
  });
  return result;
}

export const DEFAULT_TUNING: TuningConfig = clampConfig(tuningRaw.defaults);

export const TUNING_PRESETS: Record<TuningPresetName, TuningConfig> = {
  default: clampConfig(DEFAULT_TUNING, tuningRaw.presets.default),
  snappy: clampConfig(DEFAULT_TUNING, tuningRaw.presets.snappy),
};

let currentTuning: TuningConfig = { ...DEFAULT_TUNING };
const listeners = new Set<(config: TuningConfig) => void>();

function notifyListeners(): void {
  const snapshot = { ...currentTuning };
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getTuning(): TuningConfig {
  return { ...currentTuning };
}

export function setTuning(patch: Partial<TuningConfig>): TuningConfig {
  currentTuning = clampConfig(currentTuning, patch);
  notifyListeners();
  return getTuning();
}

export function resetTuning(): TuningConfig {
  currentTuning = { ...DEFAULT_TUNING };
  notifyListeners();
  return getTuning();
}

export function applyTuningPreset(name: TuningPresetName): TuningConfig {
  const preset = TUNING_PRESETS[name] ?? DEFAULT_TUNING;
  currentTuning = { ...preset };
  notifyListeners();
  return getTuning();
}

export function subscribeTuning(listener: (config: TuningConfig) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
