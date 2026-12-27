/**
 * src/engine-v2/prng.ts
 * 獨立可序列化確定性 PRNG（FNV-1a + Mulberry32），零 Math.random()、零外部引擎依賴。
 */

import type { PrngState } from './types';

export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 0x9e3779b9;
}

export function createPrng(seed: string): PrngState {
  return {
    seed,
    state: hashSeed(seed),
    calls: 0,
  };
}

export function nextFloat(prng: PrngState): { value: number; nextPrng: PrngState } {
  const nextState = (prng.state + 0x6d2b79f5) | 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;

  return {
    value,
    nextPrng: {
      seed: prng.seed,
      state: nextState >>> 0,
      calls: prng.calls + 1,
    },
  };
}

export function nextInt(
  prng: PrngState,
  min: number,
  max: number,
): { value: number; nextPrng: PrngState } {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  if (hi <= lo) {
    return { value: lo, nextPrng: prng };
  }
  const { value, nextPrng } = nextFloat(prng);
  return {
    value: lo + Math.floor(value * (hi - lo + 1)),
    nextPrng,
  };
}

export function pickWeighted<T extends string>(
  prng: PrngState,
  weights: Readonly<Record<T, number>>,
  keys: readonly T[],
): { item: T; nextPrng: PrngState } {
  let total = 0;
  for (const k of keys) {
    total += Math.max(0, weights[k] ?? 0);
  }
  if (total <= 0) {
    const { value, nextPrng } = nextInt(prng, 0, keys.length - 1);
    return { item: keys[value], nextPrng };
  }
  const { value, nextPrng } = nextFloat(prng);
  let cursor = value * total;
  for (const k of keys) {
    cursor -= Math.max(0, weights[k] ?? 0);
    if (cursor <= 0) {
      return { item: k, nextPrng };
    }
  }
  return { item: keys[keys.length - 1], nextPrng };
}
