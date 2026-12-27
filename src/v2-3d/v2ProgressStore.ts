/**
 * src/v2-3d/v2ProgressStore.ts
 * Phase 2B-1 獨立輕量進度持久化模組（零 Phase 2B-2 抽獎券／碎片／時裝欄位）。
 * 採用可注入之 StorageLike 介面，確保於 Node 無頭單元測試零瀏覽器環境相依。
 */

import {
  CAPTAIN_IDS,
  DEFAULT_EQUIPPED_JOKERS,
  JOKER_SPECS,
  STAGE_CONFIGS,
  STAGE_IDS,
  STARTER_CAPTAIN_IDS,
  STARTER_JOKER_IDS,
  normalizeEquippedJokers,
  resolveValidAssistantId,
  type CaptainId,
  type JokerId,
  type LoadoutSelection,
  type StageId,
} from '../engine-v2';

export const V2_PROGRESS_STORAGE_KEY = 'qi_hustle_v2_progress_v1';
export const V2_PROGRESS_SCHEMA_VERSION = 1 as const;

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
}

export interface StageVictoryUnlockResult {
  readonly progress: V2ProgressState;
  readonly starsEarned: 1 | 2 | 3;
  readonly newlyUnlockedCaptain: CaptainId | null;
  readonly newlyUnlockedJokers: readonly JokerId[];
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

export function sanitizeV2Progress(raw: unknown): V2ProgressState {
  const fallback = createDefaultV2Progress();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== V2_PROGRESS_SCHEMA_VERSION) return fallback;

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

  return {
    schemaVersion: V2_PROGRESS_SCHEMA_VERSION,
    clearedStages,
    bestScores,
    bestStars,
    unlockedCaptains,
    unlockedJokers,
    lastLoadout,
    devUnlockAll,
  };
}

export function loadV2Progress(storage: StorageLike | null = getBrowserStorage()): V2ProgressState {
  if (!storage) return createDefaultV2Progress();
  try {
    const text = storage.getItem(V2_PROGRESS_STORAGE_KEY);
    if (!text) return createDefaultV2Progress();
    const parsed: unknown = JSON.parse(text);
    return sanitizeV2Progress(parsed);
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
  if (score >= Math.round(targetScore * 1.55) || (score >= Math.round(targetScore * 1.25) && turnsLeft >= 1)) {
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
  };

  saveV2Progress(nextProgress, storage);

  return {
    progress: nextProgress,
    starsEarned,
    newlyUnlockedCaptain,
    newlyUnlockedJokers,
  };
}
