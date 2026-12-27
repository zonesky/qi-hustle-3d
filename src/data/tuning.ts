import type { LegacyDifficultyBand, Rarity } from '../types/cosmetics';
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
      result[key] = Math.min(bounds.max, Math.max(bounds.min, val));
    }
  });
  return result;
}

export const DEFAULT_TUNING: TuningConfig = clampConfig(tuningRaw.defaults);

export const TUNING_PRESETS: Record<TuningPresetName, TuningConfig> = {
  default: DEFAULT_TUNING,
  snappy: clampConfig(DEFAULT_TUNING, tuningRaw.presets?.snappy),
};

let currentTuning: TuningConfig = { ...DEFAULT_TUNING };
const listeners = new Set<(config: TuningConfig) => void>();

function notifyListeners(): void {
  const snapshot = { ...currentTuning };
  listeners.forEach((fn) => fn(snapshot));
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

export interface GachaTuningConfig {
  readonly ratesByBand: Record<LegacyDifficultyBand, Record<Rarity, number>>;
  readonly featuredRate: number;
  readonly srPityByBand: Record<LegacyDifficultyBand, number>;
  readonly ssrPityByBand: Record<LegacyDifficultyBand, number>;
  readonly pullCostTokens: number;
  readonly tenPullCostTokens: number;
  readonly duplicateShards: Record<Rarity, number>;
  readonly shardExchangePrice: Record<Exclude<Rarity, 'N'>, number>;
  readonly dailyClearTokens: number;
  readonly pullHistoryCap: number;
}

export const GACHA_TUNING: GachaTuningConfig = {
  ratesByBand: {
    novice: { N: 44, R: 35, SR: 17, SSR: 4 },
    normal: { N: 40, R: 35, SR: 20, SSR: 5 },
    expert: { N: 37, R: 34, SR: 23, SSR: 6 },
  },
  featuredRate: 0.5,
  srPityByBand: { novice: 10, normal: 10, expert: 10 },
  ssrPityByBand: { novice: 40, normal: 50, expert: 60 },
  pullCostTokens: 1,
  tenPullCostTokens: 10,
  duplicateShards: { N: 1, R: 3, SR: 10, SSR: 30 },
  shardExchangePrice: { R: 30, SR: 100, SSR: 300 },
  dailyClearTokens: 1,
  pullHistoryCap: 200,
};

// Runtime assertion: every band's disclosed rarity rates must sum to exactly 100%
for (const band of ['novice', 'normal', 'expert'] as const) {
  const rates = GACHA_TUNING.ratesByBand[band];
  const total = rates.N + rates.R + rates.SR + rates.SSR;
  if (Math.abs(total - 100) > 1e-6) {
    throw new Error(`GACHA_TUNING.ratesByBand.${band} must sum to 100, got ${total}`);
  }
}
