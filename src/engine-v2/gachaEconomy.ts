/**
 * src/engine-v2/gachaEconomy.ts
 * Phase 2B-2 純無頭確定性扭蛋經濟與時裝驗證核心（零 React / Three.js / DOM / Math.random()）。
 *
 * 工程紅線：
 * 1. 100% 純外觀（零加分、零倍率、零回合、零盤面數值影響），與 blast.ts 完全隔離。
 * 2. 滿 10 枚碎片自動合成 1 張機緣券；首通第 1 關掉 10 碎（2~3 分鐘內立即體驗首次 3D 扭蛋）。
 * 3. 單一 26 件「機緣販賣機」合輯台（常駐 24 件 + 夜市雙 SSR），SSR 優先未擁有保護。
 * 4. SR+ 第 10 抽硬保底；SSR 第 14 抽起每抽 +12% 軟保底、第 20 抽硬保底必出 SSR。
 */

import {
  COSMETIC_ITEMS,
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SETS,
  DEFAULT_LOADOUTS,
  DEFAULT_OWNED_COSMETIC_IDS,
} from '../data/gacha';
import { getGachaPoolById } from '../data/gachaPools';
import type {
  CharacterLoadout,
  CosmeticItem,
  CosmeticSetConfig,
  CosmeticSlot,
  GachaPityState,
  GachaPityTrigger,
  GachaPullRecord,
  Rarity,
} from '../types/cosmetics';
import { createPrng, nextFloat, nextInt } from './prng';
import type { CaptainId, StageId } from './types';

export const V2_SHARDS_PER_TICKET = 10 as const;
export const V2_UNIFIED_GACHA_POOL_ID = 'season_nightmarket' as const;
export const V2_UNIFIED_GACHA_POOL_NAME = '機緣販賣機' as const;
export const V2_UNIFIED_GACHA_POOL_SUBTITLE =
  '26 件台味市井與夜市限定外觀・純時裝零戰力加成・SSR 優先未擁有' as const;

export const V2_GACHA_BASE_RATES: Readonly<Record<Rarity, number>> = {
  N: 0.5,
  R: 0.32,
  SR: 0.15,
  SSR: 0.03,
};

export const V2_SR_HARD_PITY = 10 as const;
export const V2_SSR_SOFT_PITY_START = 14 as const;
export const V2_SSR_SOFT_PITY_STEP = 0.12 as const;
export const V2_SSR_HARD_PITY = 20 as const;
export const V2_PULL_HISTORY_LIMIT = 40 as const;

export const V2_DUPLICATE_SHARD_REFUND: Readonly<Record<Rarity, number>> = {
  N: 2,
  R: 4,
  SR: 6,
  SSR: 10,
};

export const V2_DEFEAT_CONSOLATION_MIN_SCORE_RATIO = 0.5 as const;
export const V2_DEFEAT_CONSOLATION_MIN_TURNS_SPENT = 2 as const;

export interface StageShardRewardConfig {
  readonly firstClear: number;
  readonly repeatByStars: Readonly<Record<1 | 2 | 3, number>>;
  readonly defeatConsolation: number;
}

export const V2_STAGE_SHARD_REWARDS: Readonly<Record<StageId, StageShardRewardConfig>> = {
  stage_1_order: {
    firstClear: 10,
    repeatByStars: { 1: 3, 2: 4, 3: 5 },
    defeatConsolation: 2,
  },
  stage_2_ice: {
    firstClear: 12,
    repeatByStars: { 1: 4, 2: 5, 3: 6 },
    defeatConsolation: 2,
  },
  stage_3_grand_order: {
    firstClear: 15,
    repeatByStars: { 1: 5, 2: 6, 3: 7 },
    defeatConsolation: 3,
  },
  stage_4_floating_turret: {
    firstClear: 18,
    repeatByStars: { 1: 6, 2: 7, 3: 8 },
    defeatConsolation: 3,
  },
  stage_5_boss_landlady: {
    firstClear: 25,
    repeatByStars: { 1: 7, 2: 9, 3: 10 },
    defeatConsolation: 4,
  },
};

export interface V2GachaState {
  readonly tickets: number;
  readonly shards: number;
  readonly pity: GachaPityState;
  readonly pullCounter: number;
  readonly claimedFirstClearStages: readonly StageId[];
  readonly pullHistory: readonly GachaPullRecord[];
}

export interface V2WardrobeState {
  readonly ownedCosmeticIds: readonly string[];
  readonly loadouts: Readonly<Record<CaptainId, CharacterLoadout>>;
}

export interface StageShardRewardResult {
  readonly shardsAwarded: number;
  readonly reason: 'first_clear' | 'repeat_clear' | 'defeat_consolation' | 'none';
  readonly isFirstClear: boolean;
}

export interface ShardConversionResult {
  readonly tickets: number;
  readonly shards: number;
  readonly ticketsConverted: number;
}

export interface V2GachaPullResult {
  readonly ok: boolean;
  readonly error?: 'INSUFFICIENT_TICKETS' | 'EMPTY_POOL';
  readonly records: readonly GachaPullRecord[];
  readonly nextGacha: V2GachaState;
  readonly nextOwnedCosmeticIds: readonly string[];
  readonly totalDuplicateShards: number;
  readonly bonusTicketsFromShards: number;
  readonly newItemIds: readonly string[];
}

export const V2_UNIFIED_POOL_ITEMS: readonly CosmeticItem[] = (() => {
  const pool = getGachaPoolById(V2_UNIFIED_GACHA_POOL_ID);
  const out: CosmeticItem[] = [];
  for (const id of pool.itemIds) {
    const item = COSMETIC_ITEMS_BY_ID[id];
    if (item) out.push(item);
  }
  return out;
})();

const UNIFIED_ITEMS_BY_RARITY: Readonly<Record<Rarity, readonly CosmeticItem[]>> = {
  N: V2_UNIFIED_POOL_ITEMS.filter((i) => i.rarity === 'N'),
  R: V2_UNIFIED_POOL_ITEMS.filter((i) => i.rarity === 'R'),
  SR: V2_UNIFIED_POOL_ITEMS.filter((i) => i.rarity === 'SR'),
  SSR: V2_UNIFIED_POOL_ITEMS.filter((i) => i.rarity === 'SSR'),
};

export function createDefaultV2GachaState(): V2GachaState {
  return {
    tickets: 0,
    shards: 0,
    pity: {
      sinceSrPlus: 0,
      sinceSsr: 0,
      featuredGuaranteed: false,
    },
    pullCounter: 0,
    claimedFirstClearStages: [],
    pullHistory: [],
  };
}

export function createDefaultV2WardrobeState(): V2WardrobeState {
  const cloneLoadout = (charId: CaptainId): CharacterLoadout => ({
    characterId: charId,
    equipped: { ...(DEFAULT_LOADOUTS[charId]?.equipped ?? {}) },
  });
  return {
    ownedCosmeticIds: [...DEFAULT_OWNED_COSMETIC_IDS],
    loadouts: {
      bobo: cloneLoadout('bobo'),
      danny: cloneLoadout('danny'),
      ahong: cloneLoadout('ahong'),
      dandan: cloneLoadout('dandan'),
      mimi: cloneLoadout('mimi'),
    },
  };
}

/**
 * 將碎片依滿 10 碎自動合成 1 張機緣券轉換，餘數保留為碎片。
 */
export function convertShardsToTickets(
  currentTickets: number,
  currentShards: number,
): ShardConversionResult {
  const safeTickets = Math.max(0, Math.floor(currentTickets));
  const safeShards = Math.max(0, Math.floor(currentShards));
  const ticketsConverted = Math.floor(safeShards / V2_SHARDS_PER_TICKET);
  return {
    tickets: safeTickets + ticketsConverted,
    shards: safeShards % V2_SHARDS_PER_TICKET,
    ticketsConverted,
  };
}

/**
 * 計算單關結算碎片獎勵（首通／重刷星等／惜敗進度保底）。
 */
export function computeStageShardReward(params: {
  stageId: StageId;
  outcome: 'VICTORY' | 'DEFEAT';
  starsEarned?: 1 | 2 | 3;
  alreadyClaimedFirstClear: boolean;
  score: number;
  targetScore: number;
  turnsSpent: number;
}): StageShardRewardResult {
  const cfg = V2_STAGE_SHARD_REWARDS[params.stageId];
  if (params.outcome === 'VICTORY') {
    if (!params.alreadyClaimedFirstClear) {
      return {
        shardsAwarded: cfg.firstClear,
        reason: 'first_clear',
        isFirstClear: true,
      };
    }
    const stars: 1 | 2 | 3 = params.starsEarned ?? 1;
    return {
      shardsAwarded: cfg.repeatByStars[stars],
      reason: 'repeat_clear',
      isFirstClear: false,
    };
  }

  const ratio = params.targetScore > 0 ? params.score / params.targetScore : 0;
  if (
    ratio >= V2_DEFEAT_CONSOLATION_MIN_SCORE_RATIO &&
    params.turnsSpent >= V2_DEFEAT_CONSOLATION_MIN_TURNS_SPENT
  ) {
    return {
      shardsAwarded: cfg.defeatConsolation,
      reason: 'defeat_consolation',
      isFirstClear: false,
    };
  }

  return {
    shardsAwarded: 0,
    reason: 'none',
    isFirstClear: false,
  };
}

/**
 * 計算下一抽的 SSR 有效機率（第 14 抽起每抽 +12%，第 20 抽硬保底 100%）。
 */
export function computeNextPullSsrRate(sinceSsr: number): number {
  const nextPullNum = Math.max(0, Math.floor(sinceSsr)) + 1;
  if (nextPullNum >= V2_SSR_HARD_PITY) {
    return 1.0;
  }
  if (nextPullNum >= V2_SSR_SOFT_PITY_START) {
    const softSteps = nextPullNum - (V2_SSR_SOFT_PITY_START - 1);
    return Math.min(1.0, V2_GACHA_BASE_RATES.SSR + softSteps * V2_SSR_SOFT_PITY_STEP);
  }
  return V2_GACHA_BASE_RATES.SSR;
}

/**
 * 執行純無頭確定性單抽或十連抽（不產生副作用，供存檔模組先落盤再播 3D 演出）。
 */
export function executeV2GachaPull(params: {
  gacha: V2GachaState;
  ownedCosmeticIds: readonly string[];
  count: 1 | 10;
  seed: string;
  timestampIso?: string;
}): V2GachaPullResult {
  const { gacha, ownedCosmeticIds, count, seed } = params;
  const timestampIso = params.timestampIso ?? '2026-12-28T00:00:00.000Z';

  if (gacha.tickets < count) {
    return {
      ok: false,
      error: 'INSUFFICIENT_TICKETS',
      records: [],
      nextGacha: gacha,
      nextOwnedCosmeticIds: [...ownedCosmeticIds],
      totalDuplicateShards: 0,
      bonusTicketsFromShards: 0,
      newItemIds: [],
    };
  }

  if (V2_UNIFIED_POOL_ITEMS.length === 0) {
    return {
      ok: false,
      error: 'EMPTY_POOL',
      records: [],
      nextGacha: gacha,
      nextOwnedCosmeticIds: [...ownedCosmeticIds],
      totalDuplicateShards: 0,
      bonusTicketsFromShards: 0,
      newItemIds: [],
    };
  }

  let prng = createPrng(seed);
  let sinceSrPlus = Math.max(0, Math.floor(gacha.pity.sinceSrPlus));
  let sinceSsr = Math.max(0, Math.floor(gacha.pity.sinceSsr));
  let pullCounter = Math.max(0, Math.floor(gacha.pullCounter));
  let ticketsAfterSpend = gacha.tickets - count;
  let shardsAcc = Math.max(0, Math.floor(gacha.shards));
  let totalDuplicateShards = 0;

  const ownedSet = new Set<string>(ownedCosmeticIds);
  const newItemIds: string[] = [];
  const records: GachaPullRecord[] = [];
  const batchPullId = `v2_batch_${pullCounter + 1}_${count}`;

  for (let i = 0; i < count; i += 1) {
    pullCounter += 1;
    const isSsrHardPity = sinceSsr + 1 >= V2_SSR_HARD_PITY;
    const isSrHardPity = sinceSrPlus + 1 >= V2_SR_HARD_PITY;
    const ssrRate = computeNextPullSsrRate(sinceSsr);

    let rarity: Rarity;
    let pityTriggered: GachaPityTrigger = 'none';

    if (isSsrHardPity) {
      rarity = 'SSR';
      pityTriggered = 'ssr';
    } else {
      const rollRes = nextFloat(prng);
      prng = rollRes.nextPrng;
      const roll = rollRes.value;

      if (roll < ssrRate) {
        rarity = 'SSR';
        pityTriggered = 'none';
      } else if (isSrHardPity) {
        rarity = 'SR';
        pityTriggered = 'sr';
      } else {
        const remainingProb = Math.max(1e-9, 1 - ssrRate);
        const nonSsrBase =
          V2_GACHA_BASE_RATES.SR + V2_GACHA_BASE_RATES.R + V2_GACHA_BASE_RATES.N;
        const srThreshold = ssrRate + remainingProb * (V2_GACHA_BASE_RATES.SR / nonSsrBase);
        const rThreshold =
          srThreshold + remainingProb * (V2_GACHA_BASE_RATES.R / nonSsrBase);
        if (roll < srThreshold) {
          rarity = 'SR';
        } else if (roll < rThreshold) {
          rarity = 'R';
        } else {
          rarity = 'N';
        }
      }
    }

    if (rarity === 'SSR') {
      sinceSsr = 0;
      sinceSrPlus = 0;
    } else if (rarity === 'SR') {
      sinceSsr += 1;
      sinceSrPlus = 0;
    } else {
      sinceSsr += 1;
      sinceSrPlus += 1;
    }

    // 單一 26 件合輯台：SSR 優先抽出未擁有品項
    const bucket = UNIFIED_ITEMS_BY_RARITY[rarity];
    let candidates = bucket;
    if (rarity === 'SSR') {
      const unownedSsr = bucket.filter((item) => !ownedSet.has(item.id));
      if (unownedSsr.length > 0) {
        candidates = unownedSsr;
      }
    }
    const pickRes = nextInt(prng, 0, candidates.length - 1);
    prng = pickRes.nextPrng;
    const picked = candidates[pickRes.value] ?? V2_UNIFIED_POOL_ITEMS[0];

    const isDuplicate = ownedSet.has(picked.id);
    const shardsGained = isDuplicate ? V2_DUPLICATE_SHARD_REFUND[picked.rarity] : 0;

    if (isDuplicate) {
      shardsAcc += shardsGained;
      totalDuplicateShards += shardsGained;
    } else {
      ownedSet.add(picked.id);
      newItemIds.push(picked.id);
    }

    records.push({
      pullId: `v2_pull_${pullCounter}_${i}`,
      batchPullId: count > 1 ? batchPullId : undefined,
      seasonId: 'v2-ch1',
      band: 'normal',
      poolId: V2_UNIFIED_GACHA_POOL_ID,
      itemId: picked.id,
      rarity: picked.rarity,
      isDuplicate,
      shardsGained,
      pityTriggered,
      at: timestampIso,
    });
  }

  const converted = convertShardsToTickets(ticketsAfterSpend, shardsAcc);
  const nextHistory = [...records, ...gacha.pullHistory].slice(0, V2_PULL_HISTORY_LIMIT);

  return {
    ok: true,
    records,
    nextGacha: {
      tickets: converted.tickets,
      shards: converted.shards,
      pity: {
        sinceSrPlus,
        sinceSsr,
        featuredGuaranteed: false,
      },
      pullCounter,
      claimedFirstClearStages: [...gacha.claimedFirstClearStages],
      pullHistory: nextHistory,
    },
    nextOwnedCosmeticIds: Array.from(ownedSet),
    totalDuplicateShards,
    bonusTicketsFromShards: converted.ticketsConverted,
    newItemIds,
  };
}

export function canCharacterEquipCosmetic(characterId: CaptainId, itemId: string): boolean {
  const item = COSMETIC_ITEMS_BY_ID[itemId];
  if (!item) return false;
  if (item.compatibility === 'universal') return true;
  return item.compatibility.exclusiveCharacterIds.includes(characterId);
}

const RARITY_RANK: Record<Rarity, number> = {
  SSR: 4,
  SR: 3,
  R: 2,
  N: 1,
};

/**
 * 列出指定角色與槽位可瀏覽之時裝（限 26 件合輯台或玩家已擁有品項，已擁有與高稀有度置前）。
 */
export function getWardrobeCatalogForSlot(params: {
  characterId: CaptainId;
  slot: CosmeticSlot;
  ownedCosmeticIds: readonly string[];
}): CosmeticItem[] {
  const ownedSet = new Set(params.ownedCosmeticIds);
  const poolIdSet = new Set(V2_UNIFIED_POOL_ITEMS.map((i) => i.id));
  const items = COSMETIC_ITEMS.filter(
    (item) =>
      item.slot === params.slot &&
      (poolIdSet.has(item.id) || ownedSet.has(item.id)) &&
      canCharacterEquipCosmetic(params.characterId, item.id),
  );

  return items.sort((a, b) => {
    const aOwned = ownedSet.has(a.id) ? 1 : 0;
    const bOwned = ownedSet.has(b.id) ? 1 : 0;
    if (aOwned !== bOwned) return bOwned - aOwned;
    if (RARITY_RANK[a.rarity] !== RARITY_RANK[b.rarity]) {
      return RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity];
    }
    return a.id.localeCompare(b.id);
  });
}

export function applyCosmeticEquipToWardrobe(params: {
  wardrobe: V2WardrobeState;
  characterId: CaptainId;
  slot: CosmeticSlot;
  itemId: string | null;
}): V2WardrobeState {
  const { wardrobe, characterId, slot, itemId } = params;
  const current = wardrobe.loadouts[characterId] ?? { characterId, equipped: {} };

  if (itemId === null) {
    const nextEquipped = { ...current.equipped };
    delete nextEquipped[slot];
    return {
      ...wardrobe,
      loadouts: {
        ...wardrobe.loadouts,
        [characterId]: { characterId, equipped: nextEquipped },
      },
    };
  }

  const item = COSMETIC_ITEMS_BY_ID[itemId];
  if (
    !item ||
    item.slot !== slot ||
    !wardrobe.ownedCosmeticIds.includes(itemId) ||
    !canCharacterEquipCosmetic(characterId, itemId)
  ) {
    return wardrobe;
  }

  return {
    ...wardrobe,
    loadouts: {
      ...wardrobe.loadouts,
      [characterId]: {
        characterId,
        equipped: {
          ...current.equipped,
          [slot]: itemId,
        },
      },
    },
  };
}

/**
 * 檢查已集齊之純展示套裝稱號（零任何戰鬥加成）。
 */
export function getUnlockedCosmeticSets(
  ownedCosmeticIds: readonly string[],
): CosmeticSetConfig[] {
  const ownedSet = new Set(ownedCosmeticIds);
  return COSMETIC_SETS.filter((set) => set.itemIds.every((id) => ownedSet.has(id)));
}

/**
 * 計算 v1 → v2 存檔遷移時，針對已通關關卡一次性補發之首通碎片與自動合券結果。
 */
export function computeRetroactiveMigrationRewards(
  clearedStages: readonly StageId[],
): {
  claimedFirstClearStages: StageId[];
  totalRetroShards: number;
  tickets: number;
  shards: number;
} {
  const uniqueStages: StageId[] = [];
  const seen = new Set<StageId>();
  let totalRetroShards = 0;

  for (const sid of clearedStages) {
    if (seen.has(sid)) continue;
    seen.add(sid);
    uniqueStages.push(sid);
    totalRetroShards += V2_STAGE_SHARD_REWARDS[sid]?.firstClear ?? 0;
  }

  const converted = convertShardsToTickets(0, totalRetroShards);
  return {
    claimedFirstClearStages: uniqueStages,
    totalRetroShards,
    tickets: converted.tickets,
    shards: converted.shards,
  };
}
