/**
 * src/v2-3d/v2ProgressStore.ts
 * Phase 2B-2 獨立輕量進度持久化模組（v1 → v2 平滑遷移）。
 * - 完整保留 Phase 2B-1 既有關卡星等、最高分、解鎖角色／法寶與上次配裝。
 * - v1 舊檔升級為 v2 時，依拍板決策 #3 一次性補發已通關關卡首通碎片並自動合券。
 * - 採用可注入之 StorageLike 介面，確保於 Node 無頭單元測試零瀏覽器環境相依。
 */

import {
  CAPTAIN_IDS,
  DEFAULT_EQUIPPED_JOKERS,
  JOKER_SPECS,
  STAGE_CONFIGS,
  STAGE_IDS,
  STARTER_CAPTAIN_IDS,
  STARTER_JOKER_IDS,
  V2_PULL_HISTORY_LIMIT,
  applyCosmeticEquipToWardrobe,
  canCharacterEquipCosmetic,
  computeRetroactiveMigrationRewards,
  computeStageShardReward,
  convertShardsToTickets,
  createDefaultV2GachaState,
  createDefaultV2WardrobeState,
  executeV2GachaPull,
  normalizeEquippedJokers,
  resolveValidAssistantId,
  type CaptainId,
  type JokerId,
  type LoadoutSelection,
  type StageId,
  type StageShardRewardResult,
  type V2GachaPullResult,
  type V2GachaState,
  type V2WardrobeState,
} from '../engine-v2';
import {
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SLOT_ORDER,
  DEFAULT_LOADOUTS,
  DEFAULT_OWNED_COSMETIC_IDS,
} from '../data/gacha';
import type { CharacterLoadout, CosmeticSlot, GachaPullRecord } from '../types/cosmetics';

export const V2_PROGRESS_STORAGE_KEY = 'qi_hustle_v2_progress_v1';
export const V2_PROGRESS_SCHEMA_VERSION = 2 as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface V2ProgressState {
  readonly schemaVersion: typeof V2_PROGRESS_SCHEMA_VERSION;
  readonly clearedStages: readonly StageId[];
  readonly bestScores: Readonly<Partial<Record<StageId, number>>>;
  readonly bestStars: Readonly<Partial<Record<StageId, 1 | 2 | 3>>>;
  readonly unlockedCaptains: readonly CaptainId[];
  readonly unlockedJokers: readonly JokerId[];
  readonly lastLoadout: LoadoutSelection;
  readonly devUnlockAll: boolean;
  readonly gacha: V2GachaState;
  readonly wardrobe: V2WardrobeState;
}

export interface StageVictoryUnlockResult {
  readonly progress: V2ProgressState;
  readonly starsEarned: 1 | 2 | 3;
  readonly newlyUnlockedCaptain: CaptainId | null;
  readonly newlyUnlockedJokers: readonly JokerId[];
  readonly shardReward: StageShardRewardResult;
  readonly ticketsConverted: number;
}

export interface StageDefeatRewardResult {
  readonly progress: V2ProgressState;
  readonly shardReward: StageShardRewardResult;
  readonly ticketsConverted: number;
}

export interface CommittedGachaPullResult {
  readonly pullResult: V2GachaPullResult;
  readonly progress: V2ProgressState;
}

export function createDefaultV2Progress(): V2ProgressState {
  return {
    schemaVersion: V2_PROGRESS_SCHEMA_VERSION,
    clearedStages: [],
    bestScores: {},
    bestStars: {},
    unlockedCaptains: [...STARTER_CAPTAIN_IDS],
    unlockedJokers: [...STARTER_JOKER_IDS],
    lastLoadout: {
      stageId: 'stage_1_order',
      captainId: 'bobo',
      assistantId: 'danny',
      equippedJokers: [...DEFAULT_EQUIPPED_JOKERS],
    },
    devUnlockAll: false,
    gacha: createDefaultV2GachaState(),
    wardrobe: createDefaultV2WardrobeState(),
  };
}

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isStageId(v: unknown): v is StageId {
  return typeof v === 'string' && (STAGE_IDS as readonly string[]).includes(v);
}

function isCaptainId(v: unknown): v is CaptainId {
  return typeof v === 'string' && (CAPTAIN_IDS as readonly string[]).includes(v);
}

function isJokerId(v: unknown): v is JokerId {
  return typeof v === 'string' && Boolean(JOKER_SPECS[v as JokerId]);
}

function isCosmeticSlot(v: unknown): v is CosmeticSlot {
  return typeof v === 'string' && (COSMETIC_SLOT_ORDER as readonly string[]).includes(v);
}

function dedupe<T>(items: readonly T[]): T[] {
  const out: T[] = [];
  const seen = new Set<T>();
  for (const x of items) {
    if (seen.has(x)) continue;
    seen.add(x);
    out.push(x);
  }
  return out;
}

function sanitizePullHistory(raw: unknown): GachaPullRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: GachaPullRecord[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (
      typeof e.pullId !== 'string' ||
      typeof e.itemId !== 'string' ||
      !COSMETIC_ITEMS_BY_ID[e.itemId]
    ) {
      continue;
    }
    const rarity = e.rarity;
    if (rarity !== 'N' && rarity !== 'R' && rarity !== 'SR' && rarity !== 'SSR') {
      continue;
    }
    const pityTriggered =
      e.pityTriggered === 'sr' || e.pityTriggered === 'ssr' || e.pityTriggered === 'featured'
        ? e.pityTriggered
        : 'none';
    out.push({
      pullId: e.pullId,
      batchPullId: typeof e.batchPullId === 'string' ? e.batchPullId : undefined,
      seasonId: typeof e.seasonId === 'string' ? e.seasonId : 'v2-ch1',
      band: 'normal',
      poolId: typeof e.poolId === 'string' ? e.poolId : 'season_nightmarket',
      itemId: e.itemId,
      rarity,
      isDuplicate: Boolean(e.isDuplicate),
      shardsGained:
        typeof e.shardsGained === 'number' && Number.isFinite(e.shardsGained) && e.shardsGained >= 0
          ? Math.floor(e.shardsGained)
          : 0,
      pityTriggered,
      at: typeof e.at === 'string' ? e.at : '2026-12-28T00:00:00.000Z',
    });
    if (out.length >= V2_PULL_HISTORY_LIMIT) break;
  }
  return out;
}

function sanitizeGachaState(raw: unknown, fallbackCleared: readonly StageId[]): V2GachaState {
  if (!raw || typeof raw !== 'object') {
    const retro = computeRetroactiveMigrationRewards(fallbackCleared);
    return {
      ...createDefaultV2GachaState(),
      tickets: retro.tickets,
      shards: retro.shards,
      claimedFirstClearStages: retro.claimedFirstClearStages,
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawTickets =
    typeof obj.tickets === 'number' && Number.isFinite(obj.tickets) && obj.tickets >= 0
      ? Math.floor(obj.tickets)
      : 0;
  const rawShards =
    typeof obj.shards === 'number' && Number.isFinite(obj.shards) && obj.shards >= 0
      ? Math.floor(obj.shards)
      : 0;
  const normalized = convertShardsToTickets(rawTickets, rawShards);

  const rawPity = (obj.pity && typeof obj.pity === 'object' ? obj.pity : {}) as Record<
    string,
    unknown
  >;
  const sinceSrPlus =
    typeof rawPity.sinceSrPlus === 'number' &&
    Number.isFinite(rawPity.sinceSrPlus) &&
    rawPity.sinceSrPlus >= 0
      ? Math.floor(rawPity.sinceSrPlus)
      : 0;
  const sinceSsr =
    typeof rawPity.sinceSsr === 'number' &&
    Number.isFinite(rawPity.sinceSsr) &&
    rawPity.sinceSsr >= 0
      ? Math.floor(rawPity.sinceSsr)
      : 0;

  const pullCounter =
    typeof obj.pullCounter === 'number' &&
    Number.isFinite(obj.pullCounter) &&
    obj.pullCounter >= 0
      ? Math.floor(obj.pullCounter)
      : 0;

  const claimedFirstClearStages = Array.isArray(obj.claimedFirstClearStages)
    ? dedupe(obj.claimedFirstClearStages.filter(isStageId))
    : [];

  return {
    tickets: normalized.tickets,
    shards: normalized.shards,
    pity: {
      sinceSrPlus,
      sinceSsr,
      featuredGuaranteed: Boolean(rawPity.featuredGuaranteed),
    },
    pullCounter,
    claimedFirstClearStages,
    pullHistory: sanitizePullHistory(obj.pullHistory),
  };
}

function sanitizeWardrobeState(raw: unknown): V2WardrobeState {
  const defaults = createDefaultV2WardrobeState();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const rawOwned = Array.isArray(obj.ownedCosmeticIds)
    ? obj.ownedCosmeticIds.filter(
        (id): id is string => typeof id === 'string' && Boolean(COSMETIC_ITEMS_BY_ID[id]),
      )
    : [];
  const ownedCosmeticIds = dedupe([...DEFAULT_OWNED_COSMETIC_IDS, ...rawOwned]);
  const ownedSet = new Set(ownedCosmeticIds);

  const rawLoadouts =
    obj.loadouts && typeof obj.loadouts === 'object'
      ? (obj.loadouts as Record<string, unknown>)
      : {};

  const loadouts = {} as Record<CaptainId, CharacterLoadout>;
  for (const cid of CAPTAIN_IDS) {
    const entry = rawLoadouts[cid];
    if (entry && typeof entry === 'object' && 'equipped' in entry) {
      const eqRaw = (entry as Record<string, unknown>).equipped;
      const equipped: Partial<Record<CosmeticSlot, string>> = {};
      if (eqRaw && typeof eqRaw === 'object') {
        for (const [slotKey, itemId] of Object.entries(eqRaw as Record<string, unknown>)) {
          if (!isCosmeticSlot(slotKey) || typeof itemId !== 'string') continue;
          const item = COSMETIC_ITEMS_BY_ID[itemId];
          if (
            item &&
            item.slot === slotKey &&
            ownedSet.has(itemId) &&
            canCharacterEquipCosmetic(cid, itemId)
          ) {
            equipped[slotKey] = itemId;
          }
        }
      }
      loadouts[cid] = { characterId: cid, equipped };
    } else {
      loadouts[cid] = {
        characterId: cid,
        equipped: { ...(DEFAULT_LOADOUTS[cid]?.equipped ?? {}) },
      };
    }
  }

  return {
    ownedCosmeticIds,
    loadouts,
  };
}

export function sanitizeV2Progress(raw: unknown): V2ProgressState {
  const fallback = createDefaultV2Progress();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;

  const version = obj.schemaVersion;
  if (version !== 1 && version !== V2_PROGRESS_SCHEMA_VERSION) {
    return fallback;
  }

  const clearedStages = Array.isArray(obj.clearedStages)
    ? dedupe(obj.clearedStages.filter(isStageId))
    : [];

  const unlockedCaptains = dedupe([
    ...STARTER_CAPTAIN_IDS,
    ...(Array.isArray(obj.unlockedCaptains) ? obj.unlockedCaptains.filter(isCaptainId) : []),
  ]);

  const unlockedJokers = dedupe([
    ...STARTER_JOKER_IDS,
    ...(Array.isArray(obj.unlockedJokers) ? obj.unlockedJokers.filter(isJokerId) : []),
  ]);

  const bestScores: Partial<Record<StageId, number>> = {};
  if (obj.bestScores && typeof obj.bestScores === 'object') {
    for (const [k, v] of Object.entries(obj.bestScores as Record<string, unknown>)) {
      if (isStageId(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        bestScores[k] = Math.round(v);
      }
    }
  }

  const bestStars: Partial<Record<StageId, 1 | 2 | 3>> = {};
  if (obj.bestStars && typeof obj.bestStars === 'object') {
    for (const [k, v] of Object.entries(obj.bestStars as Record<string, unknown>)) {
      if (isStageId(k) && (v === 1 || v === 2 || v === 3)) {
        bestStars[k] = v;
      }
    }
  }

  const devUnlockAll = Boolean(obj.devUnlockAll);

  let lastLoadout = fallback.lastLoadout;
  if (obj.lastLoadout && typeof obj.lastLoadout === 'object') {
    const lo = obj.lastLoadout as Record<string, unknown>;
    const stageId: StageId = isStageId(lo.stageId) ? lo.stageId : 'stage_1_order';
    const rawCaptain: CaptainId = isCaptainId(lo.captainId) ? lo.captainId : 'bobo';
    const captainId: CaptainId =
      devUnlockAll || unlockedCaptains.includes(rawCaptain) ? rawCaptain : 'bobo';
    const rawAssistant = isCaptainId(lo.assistantId) ? lo.assistantId : undefined;
    const assistantCandidate =
      rawAssistant && (devUnlockAll || unlockedCaptains.includes(rawAssistant))
        ? rawAssistant
        : undefined;
    const assistantId = resolveValidAssistantId(captainId, assistantCandidate);
    const rawJokers = Array.isArray(lo.equippedJokers)
      ? lo.equippedJokers.filter(isJokerId)
      : [...DEFAULT_EQUIPPED_JOKERS];
    const allowedJokers = devUnlockAll
      ? rawJokers
      : rawJokers.filter((j) => unlockedJokers.includes(j));
    lastLoadout = {
      stageId,
      captainId,
      assistantId,
      equippedJokers: normalizeEquippedJokers(allowedJokers),
    };
  }

  // v1 → v2 平滑遷移：補發已通關關卡首通碎片並自動換算機緣券
  const gacha =
    version === 1
      ? sanitizeGachaState(null, clearedStages)
      : sanitizeGachaState(obj.gacha, clearedStages);

  const wardrobe =
    version === 1 ? createDefaultV2WardrobeState() : sanitizeWardrobeState(obj.wardrobe);

  return {
    schemaVersion: V2_PROGRESS_SCHEMA_VERSION,
    clearedStages,
    bestScores,
    bestStars,
    unlockedCaptains,
    unlockedJokers,
    lastLoadout,
    devUnlockAll,
    gacha,
    wardrobe,
  };
}

export function loadV2Progress(storage: StorageLike | null = getBrowserStorage()): V2ProgressState {
  if (!storage) return createDefaultV2Progress();
  try {
    const text = storage.getItem(V2_PROGRESS_STORAGE_KEY);
    if (!text) return createDefaultV2Progress();
    const parsed: unknown = JSON.parse(text);
    const migrated = sanitizeV2Progress(parsed);
    // 若由 v1 遷移上來，立即落盤為 v2 避免重複遷移
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as Record<string, unknown>).schemaVersion === 1
    ) {
      saveV2Progress(migrated, storage);
    }
    return migrated;
  } catch {
    return createDefaultV2Progress();
  }
}

export function saveV2Progress(
  progress: V2ProgressState,
  storage: StorageLike | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(V2_PROGRESS_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // 忽略儲存空間配額或隱私模式錯誤，不中斷遊玩
  }
}

export function isStageUnlocked(progress: V2ProgressState, stageId: StageId): boolean {
  if (progress.devUnlockAll) return true;
  const idx = STAGE_IDS.indexOf(stageId);
  if (idx <= 0) return true;
  const prevStageId = STAGE_IDS[idx - 1];
  return progress.clearedStages.includes(prevStageId);
}

export function isCaptainUnlocked(progress: V2ProgressState, captainId: CaptainId): boolean {
  return progress.devUnlockAll || progress.unlockedCaptains.includes(captainId);
}

export function isJokerUnlocked(progress: V2ProgressState, jokerId: JokerId): boolean {
  return progress.devUnlockAll || progress.unlockedJokers.includes(jokerId);
}

export function calculateStageStars(
  score: number,
  targetScore: number,
  turnsLeft: number,
): 1 | 2 | 3 {
  if (
    score >= Math.round(targetScore * 1.55) ||
    (score >= Math.round(targetScore * 1.25) && turnsLeft >= 1)
  ) {
    return 3;
  }
  if (score >= Math.round(targetScore * 1.2) || turnsLeft >= 1) {
    return 2;
  }
  return 1;
}

export function recordStageVictory(
  progress: V2ProgressState,
  stageId: StageId,
  score: number,
  turnsLeft: number,
  storage: StorageLike | null = getBrowserStorage(),
): StageVictoryUnlockResult {
  const stage = STAGE_CONFIGS[stageId];
  const starsEarned = calculateStageStars(score, stage.targetScore, turnsLeft);

  const clearedStages = dedupe([...progress.clearedStages, stageId]);
  const prevBestScore = progress.bestScores[stageId] ?? 0;
  const prevBestStars = progress.bestStars[stageId] ?? 0;

  let newlyUnlockedCaptain: CaptainId | null = null;
  const nextCaptains = [...progress.unlockedCaptains];
  if (stage.unlockRewards.captainId && !nextCaptains.includes(stage.unlockRewards.captainId)) {
    nextCaptains.push(stage.unlockRewards.captainId);
    newlyUnlockedCaptain = stage.unlockRewards.captainId;
  }

  const newlyUnlockedJokers: JokerId[] = [];
  const nextJokers = [...progress.unlockedJokers];
  for (const jid of stage.unlockRewards.jokerIds) {
    if (!nextJokers.includes(jid)) {
      nextJokers.push(jid);
      newlyUnlockedJokers.push(jid);
    }
  }

  const alreadyClaimedFirstClear = progress.gacha.claimedFirstClearStages.includes(stageId);
  const shardReward = computeStageShardReward({
    stageId,
    outcome: 'VICTORY',
    starsEarned,
    alreadyClaimedFirstClear,
    score,
    targetScore: stage.targetScore,
    turnsSpent: Math.max(0, stage.maxTurns - turnsLeft),
  });

  const converted = convertShardsToTickets(
    progress.gacha.tickets,
    progress.gacha.shards + shardReward.shardsAwarded,
  );

  const nextClaimedFirstClear = shardReward.isFirstClear
    ? dedupe([...progress.gacha.claimedFirstClearStages, stageId])
    : progress.gacha.claimedFirstClearStages;

  const nextProgress: V2ProgressState = {
    ...progress,
    clearedStages,
    bestScores: {
      ...progress.bestScores,
      [stageId]: Math.max(prevBestScore, Math.round(score)),
    },
    bestStars: {
      ...progress.bestStars,
      [stageId]: Math.max(prevBestStars, starsEarned) as 1 | 2 | 3,
    },
    unlockedCaptains: dedupe(nextCaptains),
    unlockedJokers: dedupe(nextJokers),
    gacha: {
      ...progress.gacha,
      tickets: converted.tickets,
      shards: converted.shards,
      claimedFirstClearStages: nextClaimedFirstClear,
    },
  };

  saveV2Progress(nextProgress, storage);

  return {
    progress: nextProgress,
    starsEarned,
    newlyUnlockedCaptain,
    newlyUnlockedJokers,
    shardReward,
    ticketsConverted: converted.ticketsConverted,
  };
}

export function recordStageDefeatReward(
  progress: V2ProgressState,
  stageId: StageId,
  score: number,
  turnsSpent: number,
  storage: StorageLike | null = getBrowserStorage(),
): StageDefeatRewardResult {
  const stage = STAGE_CONFIGS[stageId];
  const shardReward = computeStageShardReward({
    stageId,
    outcome: 'DEFEAT',
    alreadyClaimedFirstClear: progress.gacha.claimedFirstClearStages.includes(stageId),
    score,
    targetScore: stage.targetScore,
    turnsSpent,
  });

  if (shardReward.shardsAwarded <= 0) {
    return {
      progress,
      shardReward,
      ticketsConverted: 0,
    };
  }

  const converted = convertShardsToTickets(
    progress.gacha.tickets,
    progress.gacha.shards + shardReward.shardsAwarded,
  );

  const nextProgress: V2ProgressState = {
    ...progress,
    gacha: {
      ...progress.gacha,
      tickets: converted.tickets,
      shards: converted.shards,
    },
  };

  saveV2Progress(nextProgress, storage);

  return {
    progress: nextProgress,
    shardReward,
    ticketsConverted: converted.ticketsConverted,
  };
}

/**
 * 先落盤再演出：原子扣券、推進保底、入庫時裝與折返碎片並立即寫入 Storage。
 */
export function commitV2GachaPull(
  progress: V2ProgressState,
  count: 1 | 10,
  seed: string,
  storage: StorageLike | null = getBrowserStorage(),
  timestampIso?: string,
): CommittedGachaPullResult {
  const pullResult = executeV2GachaPull({
    gacha: progress.gacha,
    ownedCosmeticIds: progress.wardrobe.ownedCosmeticIds,
    count,
    seed,
    timestampIso,
  });

  if (!pullResult.ok) {
    return { pullResult, progress };
  }

  const nextProgress: V2ProgressState = {
    ...progress,
    gacha: pullResult.nextGacha,
    wardrobe: {
      ...progress.wardrobe,
      ownedCosmeticIds: pullResult.nextOwnedCosmeticIds,
    },
  };

  saveV2Progress(nextProgress, storage);

  return {
    pullResult,
    progress: nextProgress,
  };
}

/**
 * 全解鎖測評模式專用：發放測試用機緣券（僅 devUnlockAll === true 時允許）。
 */
export function grantDevTestTickets(
  progress: V2ProgressState,
  amount = 10,
  storage: StorageLike | null = getBrowserStorage(),
): V2ProgressState {
  if (!progress.devUnlockAll || amount <= 0) return progress;
  const nextProgress: V2ProgressState = {
    ...progress,
    gacha: {
      ...progress.gacha,
      tickets: progress.gacha.tickets + Math.floor(amount),
    },
  };
  saveV2Progress(nextProgress, storage);
  return nextProgress;
}

export function updateCharacterCosmeticEquip(
  progress: V2ProgressState,
  characterId: CaptainId,
  slot: CosmeticSlot,
  itemId: string | null,
  storage: StorageLike | null = getBrowserStorage(),
): V2ProgressState {
  const nextWardrobe = applyCosmeticEquipToWardrobe({
    wardrobe: progress.wardrobe,
    characterId,
    slot,
    itemId,
  });

  if (nextWardrobe === progress.wardrobe) {
    return progress;
  }

  const nextProgress: V2ProgressState = {
    ...progress,
    wardrobe: nextWardrobe,
  };

  saveV2Progress(nextProgress, storage);
  return nextProgress;
}
