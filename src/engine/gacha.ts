import {
  COSMETIC_ITEMS_BY_ID,
  DEFAULT_LOADOUTS,
  DEFAULT_OWNED_COSMETIC_IDS,
  GACHA_TUNING,
  type GachaTuningConfig,
} from '../data';
import type {
  CharacterLoadout,
  CosmeticItem,
  CosmeticSlot,
  GachaPityState,
  GachaPityTrigger,
  GachaPool,
  GachaPullRecord,
  GachaSaveState,
  Rarity,
} from '../types/cosmetics';
import type { DifficultyBand } from '../types/season';
import { createPrng, nextFloat, pickOne } from './prng';
import { getNow, isWeekend } from './season';
import { getCalendarState } from './calendar';
import { resolveWeekendSchedule } from './weekend';

const ALL_BANDS: readonly DifficultyBand[] = ['novice', 'normal', 'expert'];
const RARITY_DESC: readonly Rarity[] = ['SSR', 'SR', 'R', 'N'];

export interface EffectiveRatesResult {
  rates: Record<Rarity, number>;
  buckets: Record<Rarity, CosmeticItem[]>;
  fallbackUsed: boolean;
  foldedRarities: Rarity[];
}

export interface GachaDisclosureBandRow {
  band: DifficultyBand;
  rates: Record<Rarity, number>;
  srPity: number;
  ssrPity: number;
}

export interface GachaDisclosureTable {
  activeBand: DifficultyBand | null;
  poolId: string;
  bands: GachaDisclosureBandRow[];
  featuredRate: number;
  pullCostTokens: number;
  tenPullCostTokens: number;
  duplicateShards: Record<Rarity, number>;
  shardExchangePrice: Record<Exclude<Rarity, 'N'>, number>;
  fallbackUsed: boolean;
}

export function createEmptyPityState(): GachaPityState {
  return {
    sinceSrPlus: 0,
    sinceSsr: 0,
    featuredGuaranteed: false,
  };
}

export function createZeroBandNumbers(): Record<DifficultyBand, number> {
  return { novice: 0, normal: 0, expert: 0 };
}

export function createEmptyPityByBand(): Record<DifficultyBand, GachaPityState> {
  return {
    novice: createEmptyPityState(),
    normal: createEmptyPityState(),
    expert: createEmptyPityState(),
  };
}

export function cloneLoadoutsMap(
  source: Record<string, CharacterLoadout> = DEFAULT_LOADOUTS
): Record<string, CharacterLoadout> {
  const result: Record<string, CharacterLoadout> = {};
  for (const [charId, loadout] of Object.entries(source)) {
    result[charId] = {
      characterId: charId,
      equipped: { ...(loadout?.equipped ?? {}) },
    };
  }
  return result;
}

export function createDefaultGachaSaveState(): GachaSaveState {
  const firstObtainedSeason: Record<string, string> = {};
  for (const id of DEFAULT_OWNED_COSMETIC_IDS) {
    firstObtainedSeason[id] = 'legacy';
  }
  return {
    ownedCosmeticIds: [...DEFAULT_OWNED_COSMETIC_IDS],
    loadouts: cloneLoadoutsMap(DEFAULT_LOADOUTS),
    tokensByBand: createZeroBandNumbers(),
    shardsByBand: createZeroBandNumbers(),
    pityByBand: createEmptyPityByBand(),
    pityByPoolBand: {},
    pullHistory: [],
    firstObtainedSeason,
    pullCounter: 0,
  };
}

function normalizeBandNumbers(raw: unknown): Record<DifficultyBand, number> {
  const out = createZeroBandNumbers();
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Partial<Record<DifficultyBand, unknown>>;
  for (const band of ALL_BANDS) {
    const val = obj[band];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      out[band] = Math.floor(val);
    }
  }
  return out;
}

function normalizePityByBand(raw: unknown): Record<DifficultyBand, GachaPityState> {
  const out = createEmptyPityByBand();
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Partial<Record<DifficultyBand, Partial<GachaPityState>>>;
  for (const band of ALL_BANDS) {
    const p = obj[band];
    if (p && typeof p === 'object') {
      out[band] = {
        sinceSrPlus:
          typeof p.sinceSrPlus === 'number' && Number.isFinite(p.sinceSrPlus) && p.sinceSrPlus >= 0
            ? Math.floor(p.sinceSrPlus)
            : 0,
        sinceSsr:
          typeof p.sinceSsr === 'number' && Number.isFinite(p.sinceSsr) && p.sinceSsr >= 0
            ? Math.floor(p.sinceSsr)
            : 0,
        featuredGuaranteed: Boolean(p.featuredGuaranteed),
      };
    }
  }
  return out;
}

/**
 * Idempotent migration for GachaSaveState (§3.4):
 * - Ensures the 4 DEFAULT_LOADOUTS cosmetics are granted as owned with 'legacy' stamp.
 * - Preserves unknown itemIds in ownedCosmeticIds without crashing.
 * - Initializes missing band ledgers to 0 / false without wiping existing balances.
 * - Re-running migration on already-migrated state produces identical data.
 */
export function migrateGachaSaveState(raw: {
  gacha?: Partial<GachaSaveState> | null;
  ownedCosmeticIds?: unknown;
  characterLoadouts?: unknown;
}): GachaSaveState {
  const gacha = raw.gacha && typeof raw.gacha === 'object' ? raw.gacha : null;

  const ownedSource = Array.isArray(gacha?.ownedCosmeticIds)
    ? gacha.ownedCosmeticIds
    : Array.isArray(raw.ownedCosmeticIds)
      ? raw.ownedCosmeticIds
      : [];

  const ownedSet = new Set<string>();
  for (const id of ownedSource) {
    if (typeof id === 'string' && id.length > 0) {
      ownedSet.add(id);
    }
  }
  for (const defaultId of DEFAULT_OWNED_COSMETIC_IDS) {
    ownedSet.add(defaultId);
  }

  const firstObtainedSeason: Record<string, string> = {};
  if (gacha?.firstObtainedSeason && typeof gacha.firstObtainedSeason === 'object') {
    for (const [itemId, seasonId] of Object.entries(gacha.firstObtainedSeason)) {
      if (typeof seasonId === 'string' && seasonId.length > 0) {
        firstObtainedSeason[itemId] = seasonId;
      }
    }
  }
  for (const defaultId of DEFAULT_OWNED_COSMETIC_IDS) {
    if (!firstObtainedSeason[defaultId]) {
      firstObtainedSeason[defaultId] = 'legacy';
    }
  }

  const loadouts = cloneLoadoutsMap(DEFAULT_LOADOUTS);
  const rawLoadouts =
    gacha?.loadouts && typeof gacha.loadouts === 'object'
      ? gacha.loadouts
      : raw.characterLoadouts && typeof raw.characterLoadouts === 'object'
        ? (raw.characterLoadouts as Record<string, CharacterLoadout>)
        : null;
  if (rawLoadouts) {
    for (const [charId, loadout] of Object.entries(rawLoadouts)) {
      if (loadout && typeof loadout === 'object' && loadout.equipped && typeof loadout.equipped === 'object') {
        loadouts[charId] = {
          characterId: charId,
          equipped: { ...loadout.equipped },
        };
      }
    }
  }

  const pullHistory: GachaPullRecord[] = Array.isArray(gacha?.pullHistory)
    ? gacha.pullHistory
        .filter(
          (rec): rec is GachaPullRecord =>
            Boolean(rec) &&
            typeof rec === 'object' &&
            typeof rec.pullId === 'string' &&
            typeof rec.itemId === 'string'
        )
        .slice(-GACHA_TUNING.pullHistoryCap)
    : [];

  const pullCounter =
    typeof gacha?.pullCounter === 'number' &&
    Number.isFinite(gacha.pullCounter) &&
    gacha.pullCounter >= 0
      ? Math.floor(gacha.pullCounter)
      : pullHistory.length;

  const pityByPoolBand: Record<string, GachaPityState> = {};
  if (gacha?.pityByPoolBand && typeof gacha.pityByPoolBand === 'object') {
    for (const [key, p] of Object.entries(gacha.pityByPoolBand)) {
      if (key && p && typeof p === 'object') {
        pityByPoolBand[key] = {
          sinceSrPlus:
            typeof p.sinceSrPlus === 'number' && Number.isFinite(p.sinceSrPlus) && p.sinceSrPlus >= 0
              ? Math.floor(p.sinceSrPlus)
              : 0,
          sinceSsr:
            typeof p.sinceSsr === 'number' && Number.isFinite(p.sinceSsr) && p.sinceSsr >= 0
              ? Math.floor(p.sinceSsr)
              : 0,
          featuredGuaranteed: Boolean(p.featuredGuaranteed),
        };
      }
    }
  }

  return {
    ownedCosmeticIds: Array.from(ownedSet),
    loadouts,
    tokensByBand: normalizeBandNumbers(gacha?.tokensByBand),
    shardsByBand: normalizeBandNumbers(gacha?.shardsByBand),
    pityByBand: normalizePityByBand(gacha?.pityByBand),
    pityByPoolBand,
    pullHistory,
    firstObtainedSeason,
    pullCounter,
  };
}

export function validateGachaRates(
  ratesByBand: Record<DifficultyBand, Record<Rarity, number>> = GACHA_TUNING.ratesByBand
): boolean {
  for (const band of ALL_BANDS) {
    const r = ratesByBand[band];
    const sum = r.N + r.R + r.SR + r.SSR;
    if (Math.abs(sum - 100) > 1e-6) {
      return false;
    }
  }
  return true;
}

/**
 * Compute effective rarity rates for a pool & band, folding empty rarity buckets
 * downward (SSR -> SR -> R -> N; or upward if N is also empty) so sum stays 100% (§4.3).
 */
export function computeEffectiveRates(
  band: DifficultyBand,
  pool: GachaPool,
  itemsById: Record<string, CosmeticItem> = COSMETIC_ITEMS_BY_ID,
  ratesByBand: Record<DifficultyBand, Record<Rarity, number>> = GACHA_TUNING.ratesByBand
): EffectiveRatesResult {
  const buckets: Record<Rarity, CosmeticItem[]> = { N: [], R: [], SR: [], SSR: [] };
  for (const id of pool.itemIds) {
    const item = itemsById[id];
    if (item) {
      buckets[item.rarity].push(item);
    }
  }

  const base = ratesByBand[band];
  const rates: Record<Rarity, number> = {
    N: base.N,
    R: base.R,
    SR: base.SR,
    SSR: base.SSR,
  };

  const foldedRarities: Rarity[] = [];
  let fallbackUsed = false;

  // Fold empty buckets downward: SSR -> SR -> R -> N
  for (let i = 0; i < RARITY_DESC.length; i++) {
    const rarity = RARITY_DESC[i];
    if (buckets[rarity].length === 0 && rates[rarity] > 0) {
      fallbackUsed = true;
      foldedRarities.push(rarity);
      const amount = rates[rarity];
      rates[rarity] = 0;
      let targetRarity: Rarity | null = null;
      // Search lower rarity first
      for (let j = i + 1; j < RARITY_DESC.length; j++) {
        if (buckets[RARITY_DESC[j]].length > 0) {
          targetRarity = RARITY_DESC[j];
          break;
        }
      }
      // If all lower rarities are empty, fold upward to nearest non-empty rarity
      if (!targetRarity) {
        for (let j = i - 1; j >= 0; j--) {
          if (buckets[RARITY_DESC[j]].length > 0) {
            targetRarity = RARITY_DESC[j];
            break;
          }
        }
      }
      if (targetRarity) {
        rates[targetRarity] += amount;
      }
    }
  }

  if (fallbackUsed) {
    console.warn(
      `[gacha] Pool "${pool.id}" missing rarities [${foldedRarities.join(', ')}]; folded into adjacent tier.`
    );
  }

  return { rates, buckets, fallbackUsed, foldedRarities };
}

/**
 * Generate full probability disclosure table directly from GACHA_TUNING (§4.2).
 */
export function getDisclosureTable(
  activeBand: DifficultyBand | null,
  pool: GachaPool,
  itemsById: Record<string, CosmeticItem> = COSMETIC_ITEMS_BY_ID,
  tuning: GachaTuningConfig = GACHA_TUNING
): GachaDisclosureTable {
  let fallbackUsed = false;
  const bands: GachaDisclosureBandRow[] = ALL_BANDS.map((band) => {
    const eff = computeEffectiveRates(band, pool, itemsById, tuning.ratesByBand);
    if (eff.fallbackUsed) fallbackUsed = true;
    return {
      band,
      rates: eff.rates,
      srPity: tuning.srPityByBand[band],
      ssrPity: tuning.ssrPityByBand[band],
    };
  });

  return {
    activeBand,
    poolId: pool.id,
    bands,
    featuredRate: tuning.featuredRate,
    pullCostTokens: tuning.pullCostTokens,
    tenPullCostTokens: tuning.tenPullCostTokens,
    duplicateShards: { ...tuning.duplicateShards },
    shardExchangePrice: { ...tuning.shardExchangePrice },
    fallbackUsed,
  };
}

export interface PoolAvailability {
  open: boolean;
  mode?: 'standard' | 'premiere' | 'rerun' | 'weekend' | 'resting' | 'upcoming';
  nextOpenSeasonId?: string;
  reason?: string;
}

function parseSeasonMonthIndex(seasonId: string): number | null {
  const m = /^(\d{4})-(\d{2})$/.exec(seasonId.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  return year * 12 + (month - 1);
}

function formatSeasonMonthIndex(monthIndex: number): string {
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function isPoolOpen(
  pool: GachaPool,
  seasonId: string,
  now?: Date | number,
  allPools?: readonly GachaPool[]
): PoolAvailability {
  if (pool.weekendOnly) {
    if (!isWeekend(now)) {
      return { open: false, mode: 'resting', reason: '公休中，週六開張' };
    }
    const cal = getCalendarState(now);
    const sched = resolveWeekendSchedule(cal.weekendId);
    if (pool.weekendEventId) {
      if (sched.event?.eventId !== pool.weekendEventId) {
        return {
          open: false,
          mode: 'resting',
          reason: '本週末輪休中，復刻時自動開張且保底保留',
        };
      }
    } else if (pool.id === 'weekend' && sched.event && !sched.isFreeMarketFallback && sched.event.gachaPoolId) {
      // N2: When a themed weekend event pool is active, rest the legacy generic weekend pool
      // so players cannot bypass event pool rotation or split pity.
      return {
        open: false,
        mode: 'resting',
        reason: '本週末由主題活動機緣台接棒開張',
      };
    }
    return { open: true, mode: 'weekend' };
  }
  if (pool.seasonSchedule) {
    const sched = pool.seasonSchedule;
    const currentIdx = parseSeasonMonthIndex(seasonId);
    const premiereIdx = parseSeasonMonthIndex(sched.premiereSeasonId);
    const premiereMonths = Math.max(1, Math.floor(sched.premiereMonths ?? 1));
    const cycleMonths = Math.max(1, Math.floor(sched.rerunCycleMonths));
    const slot = ((Math.floor(sched.rerunSlot ?? 0) % cycleMonths) + cycleMonths) % cycleMonths;

    if (currentIdx !== null && premiereIdx !== null) {
      const offset = currentIdx - premiereIdx;
      if (offset < 0) {
        return {
          open: false,
          mode: 'upcoming',
          nextOpenSeasonId: sched.premiereSeasonId,
          reason: `將於 ${sched.premiereSeasonId} 首波開放`,
        };
      }
      if (offset < premiereMonths) {
        return { open: true, mode: 'premiere' };
      }

      // Post-premiere: if this is the sole active season pool and fallback is enabled, keep open in rerun mode
      const seasonPoolCount = allPools
        ? allPools.filter((p) => p.kind === 'season').length
        : 1;
      if (sched.keepOpenWhenSoleSeasonPool && seasonPoolCount <= 1) {
        return { open: true, mode: 'rerun' };
      }

      // Cyclic rerun window: guaranteed to reopen within <= cycleMonths - 1 seasons (Spec §4.6: 最遲隔 2 季復刻)
      const rerunOffset = offset - premiereMonths;
      const mod = rerunOffset % cycleMonths;
      if (mod === slot) {
        return { open: true, mode: 'rerun' };
      }
      const deltaToNext = (slot - mod + cycleMonths) % cycleMonths || cycleMonths;
      const nextOpenSeasonId = formatSeasonMonthIndex(currentIdx + deltaToNext);
      return {
        open: false,
        mode: 'resting',
        nextOpenSeasonId,
        reason: `本賽季輪休，將於 ${nextOpenSeasonId} 復刻回歸`,
      };
    }
    // Unparseable custom seasonId fallback: keep open in rerun mode rather than permanently locking
    return { open: true, mode: 'rerun' };
  }
  if (pool.openSeasonIds && pool.openSeasonIds.length > 0) {
    if (!pool.openSeasonIds.includes(seasonId)) {
      return { open: false, mode: 'resting', reason: '本賽季尚未開放，將於後續復刻回歸' };
    }
    return { open: true, mode: 'premiere' };
  }
  return { open: true, mode: pool.kind === 'season' ? 'premiere' : 'standard' };
}

export function getNextWeekendDateLabel(now?: Date | number): string {
  const base = now instanceof Date ? new Date(now.getTime()) : typeof now === 'number' ? new Date(now) : getNow();
  const dow = base.getDay();
  const daysUntilSat = dow === 6 ? 0 : dow === 0 ? 6 : 6 - dow;
  const target = new Date(base.getTime() + daysUntilSat * 86400_000);
  const m = target.getMonth() + 1;
  const d = target.getDate();
  return `${m}/${d}（週六）`;
}

export interface ExecuteGachaPullParams {
  pullId: string;
  count: 1 | 10;
  seasonId: string;
  band: DifficultyBand | null;
  pool: GachaPool;
  saveState: GachaSaveState;
  itemsById?: Record<string, CosmeticItem>;
  tuning?: GachaTuningConfig;
  now?: Date | number;
  bypassPoolOpenCheck?: boolean;
  disablePityForTest?: boolean;
}

export interface ExecuteGachaPullResult {
  ok: boolean;
  reason?:
    | 'BAND_NOT_SELECTED'
    | 'POOL_CLOSED'
    | 'INSUFFICIENT_TOKENS'
    | 'EMPTY_POOL';
  results: GachaPullRecord[];
  nextSaveState: GachaSaveState;
  idempotentReplay: boolean;
}

/**
 * Atomic, deterministic, idempotent two-stage gacha pull engine (§4.3, §4.4, §4.7).
 */
export function executeGachaPull(params: ExecuteGachaPullParams): ExecuteGachaPullResult {
  const {
    pullId,
    count,
    seasonId,
    band,
    pool,
    saveState,
    itemsById = COSMETIC_ITEMS_BY_ID,
    tuning = GACHA_TUNING,
    now,
    bypassPoolOpenCheck = false,
    disablePityForTest = false,
  } = params;

  // 1. Idempotency check by pullId / batchPullId (§4.7)
  const existing = saveState.pullHistory.filter(
    (rec) => rec.batchPullId === pullId || rec.pullId === pullId
  );
  if (existing.length > 0) {
    return {
      ok: true,
      results: existing,
      nextSaveState: saveState,
      idempotentReplay: true,
    };
  }

  // 2. Band lock check (§6.1)
  if (!band) {
    return {
      ok: false,
      reason: 'BAND_NOT_SELECTED',
      results: [],
      nextSaveState: saveState,
      idempotentReplay: false,
    };
  }

  // 3. Pool open check (§4.6)
  if (!bypassPoolOpenCheck) {
    const openCheck = isPoolOpen(pool, seasonId, now);
    if (!openCheck.open) {
      return {
        ok: false,
        reason: 'POOL_CLOSED',
        results: [],
        nextSaveState: saveState,
        idempotentReplay: false,
      };
    }
  }

  // 4. Token balance check — reject whole batch if insufficient (§4.7)
  const cost = count === 10 ? tuning.tenPullCostTokens : tuning.pullCostTokens;
  const currentTokens = saveState.tokensByBand[band] ?? 0;
  if (currentTokens < cost) {
    return {
      ok: false,
      reason: 'INSUFFICIENT_TOKENS',
      results: [],
      nextSaveState: saveState,
      idempotentReplay: false,
    };
  }

  // 5. Effective rates & pool buckets (§4.3)
  const { rates, buckets } = computeEffectiveRates(band, pool, itemsById, tuning.ratesByBand);
  const totalPoolItems =
    buckets.N.length + buckets.R.length + buckets.SR.length + buckets.SSR.length;
  if (totalPoolItems === 0) {
    return {
      ok: false,
      reason: 'EMPTY_POOL',
      results: [],
      nextSaveState: saveState,
      idempotentReplay: false,
    };
  }

  const featuredSsrItems = pool.featuredItemIds
    .map((id) => itemsById[id])
    .filter((item): item is CosmeticItem => Boolean(item && item.rarity === 'SSR'));
  const featuredIdSet = new Set(featuredSsrItems.map((i) => i.id));
  const nonFeaturedSsrItems = buckets.SSR.filter((item) => !featuredIdSet.has(item.id));

  const srPityThreshold = tuning.srPityByBand[band];
  const ssrPityThreshold = tuning.ssrPityByBand[band];

  const ownedSet = new Set(saveState.ownedCosmeticIds);
  const nextFirstObtained = { ...saveState.firstObtainedSeason };
  const nextTokensByBand: Record<DifficultyBand, number> = {
    ...saveState.tokensByBand,
    [band]: currentTokens - cost,
  };
  const nextShardsByBand: Record<DifficultyBand, number> = {
    ...saveState.shardsByBand,
  };
  const usePoolBandPity = pool.kind === 'weekend' && Boolean(pool.weekendEventId);
  const poolBandKey = `${pool.id}:${band}`;
  const pity: GachaPityState = usePoolBandPity
    ? { ...(saveState.pityByPoolBand?.[poolBandKey] ?? createEmptyPityState()) }
    : { ...saveState.pityByBand[band] };

  const atIso = (
    now instanceof Date ? now : typeof now === 'number' ? new Date(now) : getNow()
  ).toISOString();

  const records: GachaPullRecord[] = [];
  let counter = saveState.pullCounter;

  for (let i = 0; i < count; i++) {
    const seed = `${seasonId}:${band}:${counter}`;
    counter += 1;
    let prng = createPrng(seed);

    let rarity: Rarity;
    let pityTriggered: GachaPityTrigger = 'none';

    const hitSsrPity =
      !disablePityForTest && pity.sinceSsr + 1 >= ssrPityThreshold && buckets.SSR.length > 0;
    const hitSrPity =
      !disablePityForTest &&
      !hitSsrPity &&
      pity.sinceSrPlus + 1 >= srPityThreshold &&
      (buckets.SR.length > 0 || buckets.SSR.length > 0);

    if (hitSsrPity) {
      rarity = 'SSR';
      pityTriggered = 'ssr';
    } else if (hitSrPity) {
      pityTriggered = 'sr';
      const srWeight = buckets.SR.length > 0 ? rates.SR : 0;
      const ssrWeight = buckets.SSR.length > 0 ? rates.SSR : 0;
      const combined = srWeight + ssrWeight;
      if (combined <= 0 || ssrWeight <= 0) {
        rarity = buckets.SR.length > 0 ? 'SR' : 'SSR';
      } else if (srWeight <= 0) {
        rarity = 'SSR';
      } else {
        const roll = nextFloat(prng);
        prng = roll.nextPrng;
        rarity = roll.value * combined < ssrWeight ? 'SSR' : 'SR';
      }
    } else {
      const roll = nextFloat(prng);
      prng = roll.nextPrng;
      const target = roll.value * 100;
      let acc = 0;
      rarity = 'N';
      for (const r of RARITY_DESC) {
        acc += rates[r];
        if (target < acc && buckets[r].length > 0) {
          rarity = r;
          break;
        }
      }
      // Safety fallback if floating point landed right on 100
      if (buckets[rarity].length === 0) {
        rarity = RARITY_DESC.find((r) => buckets[r].length > 0) ?? 'N';
      }
    }

    // Stage 2: uniform pick within rarity bucket (with UP rule for SSR on UP pools)
    let pickedItem: CosmeticItem;
    if (rarity === 'SSR' && featuredSsrItems.length > 0) {
      if (pity.featuredGuaranteed) {
        const res = pickOne(prng, featuredSsrItems);
        prng = res.nextPrng;
        pickedItem = res.item;
        pity.featuredGuaranteed = false;
        pityTriggered = 'featured';
      } else {
        const upRoll = nextFloat(prng);
        prng = upRoll.nextPrng;
        if (upRoll.value < tuning.featuredRate) {
          const res = pickOne(prng, featuredSsrItems);
          prng = res.nextPrng;
          pickedItem = res.item;
        } else {
          const offPool = nonFeaturedSsrItems.length > 0 ? nonFeaturedSsrItems : buckets.SSR;
          const res = pickOne(prng, offPool);
          prng = res.nextPrng;
          pickedItem = res.item;
          if (!featuredIdSet.has(pickedItem.id)) {
            pity.featuredGuaranteed = true;
          }
        }
      }
    } else {
      const res = pickOne(prng, buckets[rarity]);
      prng = res.nextPrng;
      pickedItem = res.item;
    }

    // Update pity counters (§4.4)
    pity.sinceSrPlus = rarity === 'SR' || rarity === 'SSR' ? 0 : pity.sinceSrPlus + 1;
    pity.sinceSsr = rarity === 'SSR' ? 0 : pity.sinceSsr + 1;

    // Duplicate check -> band-specific shards (§4.5)
    const isDuplicate = ownedSet.has(pickedItem.id);
    let shardsGained = 0;
    if (isDuplicate) {
      shardsGained = tuning.duplicateShards[rarity];
      nextShardsByBand[band] = (nextShardsByBand[band] ?? 0) + shardsGained;
    } else {
      ownedSet.add(pickedItem.id);
      if (!nextFirstObtained[pickedItem.id]) {
        if (!pickedItem.firstSeasonId || pickedItem.firstSeasonId === seasonId) {
          nextFirstObtained[pickedItem.id] = seasonId;
        }
      }
    }

    records.push({
      pullId: count === 1 ? pullId : `${pullId}#${i}`,
      batchPullId: pullId,
      seasonId,
      band,
      poolId: pool.id,
      itemId: pickedItem.id,
      rarity,
      isDuplicate,
      shardsGained,
      pityTriggered,
      at: atIso,
    });
  }

  const nextPityByBand: Record<DifficultyBand, GachaPityState> = usePoolBandPity
    ? saveState.pityByBand
    : {
        ...saveState.pityByBand,
        [band]: pity,
      };
  const nextPityByPoolBand: Record<string, GachaPityState> = usePoolBandPity
    ? {
        ...(saveState.pityByPoolBand ?? {}),
        [poolBandKey]: pity,
      }
    : { ...(saveState.pityByPoolBand ?? {}) };

  const nextHistory = [...saveState.pullHistory, ...records].slice(-tuning.pullHistoryCap);

  return {
    ok: true,
    results: records,
    idempotentReplay: false,
    nextSaveState: {
      ownedCosmeticIds: Array.from(ownedSet),
      loadouts: saveState.loadouts,
      tokensByBand: nextTokensByBand,
      shardsByBand: nextShardsByBand,
      pityByBand: nextPityByBand,
      pityByPoolBand: nextPityByPoolBand,
      pullHistory: nextHistory,
      firstObtainedSeason: nextFirstObtained,
      pullCounter: counter,
    },
  };
}

/**
 * Grant gacha tokens strictly into the matching active band (§4.5, §6.2).
 * Rejects cross-band grants with a warning log to prevent arbitrage.
 */
export function grantGachaTokens(
  saveState: GachaSaveState,
  params: {
    activeBand: DifficultyBand | null;
    targetBand: DifficultyBand;
    amount: number;
    source: string;
  }
): { ok: boolean; reason?: 'BAND_MISMATCH' | 'INVALID_AMOUNT'; nextSaveState: GachaSaveState } {
  const { activeBand, targetBand, amount, source } = params;
  if (!Number.isFinite(amount) || Math.floor(amount) <= 0) {
    return { ok: false, reason: 'INVALID_AMOUNT', nextSaveState: saveState };
  }
  if (!activeBand || activeBand !== targetBand) {
    console.warn(
      `[gacha] Rejected token grant from "${source}": targetBand=${targetBand} != activeBand=${String(activeBand)}`
    );
    return { ok: false, reason: 'BAND_MISMATCH', nextSaveState: saveState };
  }
  const delta = Math.floor(amount);
  return {
    ok: true,
    nextSaveState: {
      ...saveState,
      tokensByBand: {
        ...saveState.tokensByBand,
        [targetBand]: (saveState.tokensByBand[targetBand] ?? 0) + delta,
      },
    },
  };
}

/**
 * Return item IDs eligible for shard exchange: standard pool + ended season pools,
 * excluding N rarity (§4.5).
 */
export function getExchangeableCosmeticIds(
  pools: readonly GachaPool[],
  currentSeasonId: string,
  itemsById: Record<string, CosmeticItem> = COSMETIC_ITEMS_BY_ID
): string[] {
  const eligible = new Set<string>();
  for (const pool of pools) {
    const isStandard = pool.kind === 'standard';
    const seasonStatus = pool.kind === 'season' ? isPoolOpen(pool, currentSeasonId, undefined, pools) : null;
    const isEndedSeason =
      pool.kind === 'season' &&
      (seasonStatus?.mode === 'rerun' ||
        seasonStatus?.mode === 'resting' ||
        (Array.isArray(pool.openSeasonIds) &&
          pool.openSeasonIds.length > 0 &&
          !pool.openSeasonIds.includes(currentSeasonId)));
    if (isStandard || isEndedSeason) {
      for (const id of pool.itemIds) {
        const item = itemsById[id];
        if (item && item.rarity !== 'N') {
          eligible.add(id);
        }
      }
    }
  }
  return Array.from(eligible);
}

/**
 * Exchange same-band shards for a specific R/SR/SSR cosmetic without affecting pity (§4.5).
 */
export function exchangeCosmeticWithShards(
  saveState: GachaSaveState,
  params: {
    band: DifficultyBand | null;
    itemId: string;
    pools: readonly GachaPool[];
    seasonId: string;
    itemsById?: Record<string, CosmeticItem>;
    tuning?: GachaTuningConfig;
  }
): {
  ok: boolean;
  reason?:
    | 'BAND_NOT_SELECTED'
    | 'ITEM_NOT_FOUND'
    | 'NOT_EXCHANGEABLE'
    | 'ALREADY_OWNED'
    | 'INSUFFICIENT_SHARDS';
  cost: number;
  nextSaveState: GachaSaveState;
} {
  const {
    band,
    itemId,
    pools,
    seasonId,
    itemsById = COSMETIC_ITEMS_BY_ID,
    tuning = GACHA_TUNING,
  } = params;

  if (!band) {
    return { ok: false, reason: 'BAND_NOT_SELECTED', cost: 0, nextSaveState: saveState };
  }
  const item = itemsById[itemId];
  if (!item) {
    return { ok: false, reason: 'ITEM_NOT_FOUND', cost: 0, nextSaveState: saveState };
  }
  if (item.rarity === 'N') {
    return { ok: false, reason: 'NOT_EXCHANGEABLE', cost: 0, nextSaveState: saveState };
  }
  const exchangeable = getExchangeableCosmeticIds(pools, seasonId, itemsById);
  if (!exchangeable.includes(itemId)) {
    return { ok: false, reason: 'NOT_EXCHANGEABLE', cost: 0, nextSaveState: saveState };
  }
  if (saveState.ownedCosmeticIds.includes(itemId)) {
    return { ok: false, reason: 'ALREADY_OWNED', cost: 0, nextSaveState: saveState };
  }

  const cost = tuning.shardExchangePrice[item.rarity];
  const currentShards = saveState.shardsByBand[band] ?? 0;
  if (currentShards < cost) {
    return { ok: false, reason: 'INSUFFICIENT_SHARDS', cost, nextSaveState: saveState };
  }

  const nextFirstObtained = { ...saveState.firstObtainedSeason };
  if (!nextFirstObtained[itemId] && (!item.firstSeasonId || item.firstSeasonId === seasonId)) {
    nextFirstObtained[itemId] = seasonId;
  }

  return {
    ok: true,
    cost,
    nextSaveState: {
      ...saveState,
      ownedCosmeticIds: [...saveState.ownedCosmeticIds, itemId],
      shardsByBand: {
        ...saveState.shardsByBand,
        [band]: currentShards - cost,
      },
      firstObtainedSeason: nextFirstObtained,
    },
  };
}

/**
 * Validate equipping a cosmetic item onto a character slot (§4.8, §8-12).
 */
export function validateEquipCosmetic(params: {
  charId: string;
  slot: CosmeticSlot;
  cosmeticId: string | null;
  ownedCosmeticIds: readonly string[];
  itemsById?: Record<string, CosmeticItem>;
}): { ok: boolean; reason?: 'NOT_FOUND' | 'SLOT_MISMATCH' | 'NOT_OWNED' | 'CHARACTER_EXCLUSIVE' } {
  const { charId, slot, cosmeticId, ownedCosmeticIds, itemsById = COSMETIC_ITEMS_BY_ID } = params;
  if (cosmeticId === null) {
    return { ok: true };
  }
  const item = itemsById[cosmeticId];
  if (!item) {
    return { ok: false, reason: 'NOT_FOUND' };
  }
  if (item.slot !== slot) {
    return { ok: false, reason: 'SLOT_MISMATCH' };
  }
  if (!ownedCosmeticIds.includes(cosmeticId)) {
    return { ok: false, reason: 'NOT_OWNED' };
  }
  if (
    item.compatibility !== 'universal' &&
    !item.compatibility.exclusiveCharacterIds.includes(charId)
  ) {
    return { ok: false, reason: 'CHARACTER_EXCLUSIVE' };
  }
  return { ok: true };
}
