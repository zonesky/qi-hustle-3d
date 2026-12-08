import type { PrngState } from '../types/board';

/**
 * FNV-1a 32-bit string hash for deterministic seed initialization.
 */
export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Ensure non-zero state for Mulberry32
  return (h >>> 0) || 0x9e3779b9;
}

/**
 * Create a new serializable PRNG state from a string seed.
 */
export function createPrng(seed: string): PrngState {
  return {
    seed,
    state: hashSeed(seed),
    calls: 0,
  };
}

/**
 * Advance Mulberry32 PRNG and return a float in [0, 1) along with the next state.
 * Pure & deterministic — zero Math.random() usage.
 */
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

/**
 * Return a deterministic integer in [min, max] (inclusive).
 */
export function nextInt(
  prng: PrngState,
  min: number,
  max: number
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

/**
 * Pick one element from a non-empty array deterministically.
 */
export function pickOne<T>(
  prng: PrngState,
  items: readonly T[]
): { item: T; nextPrng: PrngState } {
  if (items.length === 0) {
    throw new Error('pickOne called with empty array');
  }
  const { value, nextPrng } = nextInt(prng, 0, items.length - 1);
  return { item: items[value], nextPrng };
}

/**
 * Deterministically shuffle an array using Fisher-Yates.
 */
export function shuffleArray<T>(
  prng: PrngState,
  items: readonly T[]
): { items: T[]; nextPrng: PrngState } {
  const copy = [...items];
  let current = prng;
  for (let i = copy.length - 1; i > 0; i--) {
    const { value: j, nextPrng } = nextInt(current, 0, i);
    current = nextPrng;
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return { items: copy, nextPrng: current };
}
