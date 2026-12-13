import {
  ALL_LICENSE_AXES,
  FIRST_RUN_TUTORIAL_LICENSE_IDS,
  LICENSES,
  LICENSES_BY_ID,
  LICENSE_TUNING,
  isLicenseId,
  mapLegacyStarterToLicenseId,
  resolveLicenseModifiers,
} from '../data';
import type {
  ActiveRunSnapshot,
  LicenseId,
  LicenseModifiers,
  PrngState,
} from '../types/board';
import { pickOne, shuffleArray } from './prng';

export const CURRENT_RUN_SCHEMA_VERSION = 2;

export interface DrawLicenseOffersResult {
  offeredLicenseIds: LicenseId[];
  prng: PrngState;
}

/**
 * Stratified PRNG draw of 3 licenses from 3 distinct axes.
 * - First run (non-reroll): fixed tutorial trio (雪克／黑市／空桌), deterministic, no PRNG draw.
 * - Normal run: excludes `excludeLicenseId` (previous run's picked license).
 * - Reroll: lifts previous-run exclusion and tries to avoid repeating the exact same offer set.
 */
export function drawLicenseOffers(params: {
  prng: PrngState;
  isFirstRun?: boolean;
  excludeLicenseId?: LicenseId | null;
  isReroll?: boolean;
  previousOfferIds?: readonly LicenseId[];
}): DrawLicenseOffersResult {
  const {
    prng,
    isFirstRun = false,
    excludeLicenseId = null,
    isReroll = false,
    previousOfferIds = [],
  } = params;

  if (isFirstRun && !isReroll) {
    return {
      offeredLicenseIds: [...FIRST_RUN_TUTORIAL_LICENSE_IDS],
      prng,
    };
  }

  let currentPrng = prng;
  const effectiveExclude = isReroll ? null : excludeLicenseId;

  const drawOnce = (p: PrngState): DrawLicenseOffersResult => {
    const shuffledAxes = shuffleArray(p, ALL_LICENSE_AXES);
    let nextP = shuffledAxes.nextPrng;
    const chosenAxes = shuffledAxes.items.slice(0, 3);
    const picked: LicenseId[] = [];

    for (const axis of chosenAxes) {
      const axisPool = LICENSES.filter((l) => l.axis === axis);
      const filtered = effectiveExclude
        ? axisPool.filter((l) => l.id !== effectiveExclude)
        : axisPool;
      const pool = filtered.length > 0 ? filtered : axisPool;
      const res = pickOne(nextP, pool);
      nextP = res.nextPrng;
      picked.push(res.item.id);
    }

    return { offeredLicenseIds: picked, prng: nextP };
  };

  let result = drawOnce(currentPrng);
  currentPrng = result.prng;

  // On reroll, attempt up to 3 extra draws if the exact same unordered set was rolled
  if (isReroll && previousOfferIds.length > 0) {
    const prevKey = [...previousOfferIds].sort().join(',');
    for (let attempt = 0; attempt < 3; attempt++) {
      const curKey = [...result.offeredLicenseIds].sort().join(',');
      if (curKey !== prevKey) break;
      result = drawOnce(currentPrng);
      currentPrng = result.prng;
    }
  }

  return result;
}

/**
 * Migrate v1 snapshots to v2 (adding licenseId & offeredLicenseIds).
 * Returns null if snapshot is invalid or unsupported version.
 */
export function migrateRunSnapshot(raw: unknown): ActiveRunSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const snap = raw as Partial<ActiveRunSnapshot>;
  if (!Array.isArray(snap.board)) return null;

  if (snap.schemaVersion === CURRENT_RUN_SCHEMA_VERSION) {
    const licenseId = isLicenseId(snap.licenseId)
      ? snap.licenseId
      : mapLegacyStarterToLicenseId(snap.starterId);
    const offeredLicenseIds =
      Array.isArray(snap.offeredLicenseIds) && snap.offeredLicenseIds.every(isLicenseId)
        ? snap.offeredLicenseIds
        : [licenseId];
    return {
      ...(snap as ActiveRunSnapshot),
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      licenseId,
      offeredLicenseIds,
    };
  }

  if (snap.schemaVersion === 1) {
    const mappedLicenseId = mapLegacyStarterToLicenseId(snap.starterId);
    const mods = resolveLicenseModifiers(mappedLicenseId);
    return {
      ...(snap as ActiveRunSnapshot),
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      licenseId: mappedLicenseId,
      offeredLicenseIds: [mappedLicenseId],
      orderRefreshesLeft: snap.orderRefreshesLeft ?? mods.freeOrderRefreshesPerStage ?? 0,
    };
  }

  return null;
}

/**
 * Interface hook for future bounty mini-quest rotation:
 * When holding Black Market license (`bountyDarkFromDay1`), bounty slot is ALWAYS
 * a dark cuisine bounty from Day 1 and never rotates to mini-quests.
 */
export function shouldForceDarkBounty(
  licenseId?: LicenseId | null,
  modifiers?: LicenseModifiers
): boolean {
  const mods = modifiers ?? (licenseId ? LICENSES_BY_ID[licenseId]?.modifiers : undefined);
  return Boolean(mods?.bountyDarkFromDay1);
}

export function getEffectiveJokerPrice(baseCost: number, modifiers?: LicenseModifiers): number {
  const mult = modifiers?.shopJokerPriceMultiplier ?? 1;
  return Math.max(1, Math.round(baseCost * mult));
}

export function getEffectiveShopRerollCost(
  rerollCount: number,
  modifiers?: LicenseModifiers
): number {
  if (modifiers?.shopRerollFree) return 0;
  return (
    LICENSE_TUNING.defaultShopRerollBaseCost +
    rerollCount * LICENSE_TUNING.defaultShopRerollStepCost
  );
}

export function getEffectiveTerrainCooldown(modifiers?: LicenseModifiers): number {
  const delta = modifiers?.terrainCooldownDelta ?? 0;
  return Math.max(1, LICENSE_TUNING.defaultTerrainCooldown + delta);
}
