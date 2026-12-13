import {
  ALL_LICENSE_AXES,
  DEFAULT_LEGACY_BRACKET_ID,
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
import { clampTierToBracket, getSeasonWindow, isDifficultyBracketId } from './season';

export const CURRENT_RUN_SCHEMA_VERSION = 3;

export interface DrawLicenseOffersResult {
  offeredLicenseIds: LicenseId[];
  prng: PrngState;
}

/**
 * Stratified PRNG draw of 3 licenses from 3 distinct axes.
 * - First run (non-reroll): fixed tutorial trio (雪克／黑市／空桌), deterministic, no PRNG draw.
 * - Normal run: excludes `excludeLicenseId` (previous run's picked license).
 * - Reroll: guarantees zero overlap with `previousOfferIds` AND still excludes `excludeLicenseId`.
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

  const excludedSet = new Set<LicenseId>();
  if (excludeLicenseId) {
    excludedSet.add(excludeLicenseId);
  }
  if (isReroll) {
    for (const id of previousOfferIds) {
      excludedSet.add(id);
    }
  }

  const eligibleAxes = ALL_LICENSE_AXES.filter((axis) =>
    LICENSES.some((l) => l.axis === axis && !excludedSet.has(l.id))
  );
  const axisCandidates = eligibleAxes.length >= 3 ? eligibleAxes : ALL_LICENSE_AXES;

  const shuffledAxes = shuffleArray(prng, axisCandidates);
  let currentPrng = shuffledAxes.nextPrng;
  const chosenAxes = shuffledAxes.items.slice(0, 3);
  const picked: LicenseId[] = [];

  for (const axis of chosenAxes) {
    const axisPool = LICENSES.filter((l) => l.axis === axis);
    const filtered = axisPool.filter((l) => !excludedSet.has(l.id));
    const pool = filtered.length > 0 ? filtered : axisPool;
    const res = pickOne(currentPrng, pool);
    currentPrng = res.nextPrng;
    picked.push(res.item.id);
  }

  return { offeredLicenseIds: picked, prng: currentPrng };
}

/**
 * Migrate v1/v2 snapshots to v3 (adding licenseId, offeredLicenseIds, and
 * monthly season difficultyBracket/difficultyTier/seasonId with 'normal' legacy default).
 * Returns null if snapshot is invalid or unsupported version.
 */
export function migrateRunSnapshot(raw: unknown, now?: Date | number): ActiveRunSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const snap = raw as Partial<ActiveRunSnapshot>;
  if (!Array.isArray(snap.board)) return null;

  const fallbackSeasonId = getSeasonWindow(now).seasonId;

  if (snap.schemaVersion === CURRENT_RUN_SCHEMA_VERSION || snap.schemaVersion === 2) {
    const licenseId = isLicenseId(snap.licenseId)
      ? snap.licenseId
      : mapLegacyStarterToLicenseId(snap.starterId);
    const offeredLicenseIds =
      Array.isArray(snap.offeredLicenseIds) && snap.offeredLicenseIds.every(isLicenseId)
        ? snap.offeredLicenseIds
        : [licenseId];
    const difficultyBracket = isDifficultyBracketId(snap.difficultyBracket)
      ? snap.difficultyBracket
      : DEFAULT_LEGACY_BRACKET_ID;
    const difficultyTier = clampTierToBracket(
      typeof snap.difficultyTier === 'number' ? snap.difficultyTier : 3,
      difficultyBracket
    );
    const seasonId =
      typeof snap.seasonId === 'string' && /^\d{4}-\d{2}$/.test(snap.seasonId)
        ? snap.seasonId
        : fallbackSeasonId;
    return {
      ...(snap as ActiveRunSnapshot),
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      licenseId,
      offeredLicenseIds,
      difficultyBracket,
      difficultyTier,
      seasonId,
    };
  }

  if (snap.schemaVersion === 1) {
    const mappedLicenseId = mapLegacyStarterToLicenseId(snap.starterId);
    const mods = resolveLicenseModifiers(mappedLicenseId);
    const difficultyBracket = DEFAULT_LEGACY_BRACKET_ID;
    return {
      ...(snap as ActiveRunSnapshot),
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      licenseId: mappedLicenseId,
      offeredLicenseIds: [mappedLicenseId],
      difficultyBracket,
      difficultyTier: clampTierToBracket(3, difficultyBracket),
      seasonId: fallbackSeasonId,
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
