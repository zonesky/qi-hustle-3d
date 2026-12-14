import {
  CPU_PROFILES_BY_ID,
  DEFAULT_MAX_JOKER_SLOTS,
  ITEMS_BY_ID,
  JOKERS_BY_ID,
  LAYOUTS_BY_ID,
  RACE_MILESTONES_BY_ID,
  RACE_TUNING,
  SEASON_TUNING,
  SPAWNERS_BY_ID,
  STAGES_BY_DAY,
  getEligibleCpuProfilesForBand,
  getEligibleMilestonesForBand,
  getMilestoneDef,
  resolveLicenseModifiers,
} from '../data';
import type {
  BoardCell,
  LicenseId,
  PrngState,
} from '../types/board';
import type {
  CpuSkillProfile,
  DifficultyBand,
  MilestoneDef,
  RaceAction,
  RaceBandStats,
  RaceConfig,
  RaceMatchMode,
  RaceProgressPoint,
  RaceResult,
  RaceSaveState,
  RaceSessionState,
  RaceSubStreams,
} from '../types/race';
import {
  applyAutoMerge,
  applyThunderStrike,
  cloneBoard,
  initializeStageBoard,
  mergeOrSwapCells,
  moveGoblin,
  recycleCell,
  spreadToxicMist,
  tapSpawner,
  tickBoardIceCountdownAndSpread,
  tickBoardTerrainCooldowns,
  triggerMergeGroupCluster,
} from './board';
import {
  drawLicenseOffers,
  getEffectiveJokerPrice,
  getEffectiveShopRerollCost,
} from './licenses';
import {
  canFulfillOrder,
  evaluateErrandEvent,
  fulfillOrder,
  generateOrdersForStage,
  rollShopJokers,
  tickOrderRushTimers,
} from './orders';
import { createPrng, hashSeed, nextFloat, pickOne } from './prng';
import {
  FEVER_CONFIG,
  getComboMultiplier,
  getOrderComboIncrement,
  getOverdraftConfig,
  resolveSpawnerTapCombo,
} from './scoring';
import {
  clampTierToBand,
  featureGate,
  getNow,
  isDifficultyBand,
  isWeekend,
} from './season';
import { findFulfillableOrderIds, findValidMerges } from './softlock';

const ALL_BANDS: readonly DifficultyBand[] = ['novice', 'normal', 'expert'];

function getLocalDateKey(now?: Date | number): string {
  const d = now instanceof Date ? now : typeof now === 'number' ? new Date(now) : getNow();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: SEASON_TUNING.seasonTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(d); // YYYY-MM-DD
}

function toHex8(n: number): string {
  return (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

/**
 * Deterministic commitment hash displayed before match start as 「檢定編號」.
 */
export function computeSeedCommitment(seed: string): string {
  const h1 = hashSeed(`commit::${seed}`);
  const h2 = hashSeed(`${seed}::verify`);
  const mixed = (h1 ^ Math.imul(h2, 2654435761)) >>> 0;
  return `CHK-${toHex8(mixed)}`;
}

export function verifySeedCommitment(seed: string, commitment: string): boolean {
  return computeSeedCommitment(seed) === commitment;
}

/**
 * Derive 7 isolated named PRNG sub-streams from a single race seed (§4.2).
 * Consuming randomness in one subsystem never contaminates any other subsystem.
 */
export function deriveRaceSubStreams(seed: string): RaceSubStreams {
  return {
    board: createPrng(`${seed}::board`),
    orders: createPrng(`${seed}::orders`),
    licenses: createPrng(`${seed}::licenses`),
    shop: createPrng(`${seed}::shop`),
    obstacles: createPrng(`${seed}::obstacles`),
    bounty: createPrng(`${seed}::bounty`),
    cpu: createPrng(`${seed}::cpu`),
  };
}

export function computeRaceSeed(params: {
  seasonId: string;
  band: DifficultyBand;
  tier: number;
  milestoneId: string;
  raceCounter: number;
  opponentId: string;
  weekendDateKey?: string;
}): string {
  // Weekend Cup (§4.3): true same-day shared puzzle ("全巷同題") derived from date + band + tier + milestone
  // without raceCounter or opponentId so all attempts/players on that weekend date share the exact same board & CPU curve.
  const raw = params.weekendDateKey
    ? [
        'WEEKEND_SHARED',
        params.seasonId,
        params.band,
        `T${params.tier}`,
        params.milestoneId,
        params.weekendDateKey,
      ].join('|')
    : [
        params.seasonId,
        params.band,
        `T${params.tier}`,
        params.milestoneId,
        `C${params.raceCounter}`,
        params.opponentId,
        'std',
      ].join('|');
  const h1 = toHex8(hashSeed(raw));
  const h2 = toHex8(hashSeed(`salt::${raw}`));
  return `RACE-${h1}${h2}`;
}

export function createEmptyRaceBandStats(): RaceBandStats {
  return { wins: 0, losses: 0, draws: 0 };
}

export function createDefaultRaceSaveState(now?: Date | number): RaceSaveState {
  const start = RACE_TUNING.ratingStart;
  return {
    ratingByBand: {
      novice: start,
      normal: start,
      expert: start,
    },
    seasonStatsByBand: {
      novice: createEmptyRaceBandStats(),
      normal: createEmptyRaceBandStats(),
      expert: createEmptyRaceBandStats(),
    },
    dailyRaceCount: {
      date: getLocalDateKey(now),
      count: 0,
    },
    activeRace: null,
    activeSession: null,
    recentResults: [],
    raceCounter: 0,
  };
}

function isValidPrngState(p: unknown): p is PrngState {
  return (
    Boolean(p) &&
    typeof p === 'object' &&
    typeof (p as PrngState).state === 'number' &&
    Number.isFinite((p as PrngState).state)
  );
}

function isValidRaceSession(raw: unknown, expectedRaceId: string): raw is RaceSessionState {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<RaceSessionState>;
  if (s.config?.raceId !== expectedRaceId) return false;
  if (
    s.phase !== 'matched' &&
    s.phase !== 'licensePick' &&
    s.phase !== 'racing' &&
    s.phase !== 'settled'
  ) {
    return false;
  }
  if (
    !Array.isArray(s.board) ||
    s.board.length === 0 ||
    !s.board.every(
      (row) =>
        Array.isArray(row) &&
        row.length > 0 &&
        row.every(
          (cell) =>
            Boolean(cell) &&
            typeof cell === 'object' &&
            typeof cell.terrain === 'string' &&
            typeof cell.obstacle === 'string'
        )
    )
  ) {
    return false;
  }
  if (!Array.isArray(s.orders)) return false;
  if (!Array.isArray(s.cpuTimeline) || s.cpuTimeline.length === 0) return false;
  if (!Array.isArray(s.offeredLicenseIds) || s.offeredLicenseIds.length === 0) return false;
  if (!s.subStreams || typeof s.subStreams !== 'object') return false;
  const sub = s.subStreams;
  if (
    !isValidPrngState(sub.board) ||
    !isValidPrngState(sub.orders) ||
    !isValidPrngState(sub.licenses) ||
    !isValidPrngState(sub.shop) ||
    !isValidPrngState(sub.obstacles) ||
    !isValidPrngState(sub.bounty) ||
    !isValidPrngState(sub.cpu)
  ) {
    return false;
  }
  if (
    !s.replay ||
    typeof s.replay !== 'object' ||
    !Array.isArray(s.replay.actions) ||
    !Array.isArray(s.replay.progressTimeline)
  ) {
    return false;
  }
  if (
    typeof s.stepTickCount !== 'number' ||
    !Number.isFinite(s.stepTickCount) ||
    typeof s.stepLimit !== 'number' ||
    !Number.isFinite(s.stepLimit) ||
    s.stepLimit <= 0 ||
    typeof s.targetMilestoneValue !== 'number' ||
    !Number.isFinite(s.targetMilestoneValue) ||
    s.targetMilestoneValue <= 0
  ) {
    return false;
  }
  return true;
}

/**
 * Idempotent migration of RaceSaveState.
 * Thoroughly validates `activeSession` and clears BOTH `activeRace` and `activeSession`
 * if either is missing or corrupted (no orphan `activeRace`).
 */
export function migrateRaceSaveState(raw: unknown, now?: Date | number): RaceSaveState {
  const fallback = createDefaultRaceSaveState(now);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<RaceSaveState>;

  const ratingByBand: Record<DifficultyBand, number> = { ...fallback.ratingByBand };
  if (obj.ratingByBand && typeof obj.ratingByBand === 'object') {
    for (const band of ALL_BANDS) {
      const val = obj.ratingByBand[band];
      if (typeof val === 'number' && Number.isFinite(val)) {
        ratingByBand[band] = Math.max(0, Math.round(val));
      }
    }
  }

  const seasonStatsByBand: Record<DifficultyBand, RaceBandStats> = {
    novice: createEmptyRaceBandStats(),
    normal: createEmptyRaceBandStats(),
    expert: createEmptyRaceBandStats(),
  };
  if (obj.seasonStatsByBand && typeof obj.seasonStatsByBand === 'object') {
    for (const band of ALL_BANDS) {
      const st = obj.seasonStatsByBand[band];
      if (st && typeof st === 'object') {
        seasonStatsByBand[band] = {
          wins: typeof st.wins === 'number' && Number.isFinite(st.wins) ? Math.max(0, Math.floor(st.wins)) : 0,
          losses: typeof st.losses === 'number' && Number.isFinite(st.losses) ? Math.max(0, Math.floor(st.losses)) : 0,
          draws: typeof st.draws === 'number' && Number.isFinite(st.draws) ? Math.max(0, Math.floor(st.draws)) : 0,
        };
      }
    }
  }

  const today = getLocalDateKey(now);
  let dailyRaceCount = { date: today, count: 0 };
  if (
    obj.dailyRaceCount &&
    typeof obj.dailyRaceCount === 'object' &&
    typeof obj.dailyRaceCount.date === 'string' &&
    typeof obj.dailyRaceCount.count === 'number' &&
    Number.isFinite(obj.dailyRaceCount.count)
  ) {
    dailyRaceCount =
      obj.dailyRaceCount.date === today
        ? { date: today, count: Math.max(0, Math.floor(obj.dailyRaceCount.count)) }
        : { date: today, count: 0 };
  }

  const raceCounter =
    typeof obj.raceCounter === 'number' && Number.isFinite(obj.raceCounter) && obj.raceCounter >= 0
      ? Math.floor(obj.raceCounter)
      : 0;

  let activeRace: RaceConfig | null = null;
  let activeSession: RaceSessionState | null = null;
  if (
    obj.activeRace &&
    typeof obj.activeRace === 'object' &&
    typeof obj.activeRace.raceId === 'string' &&
    typeof obj.activeRace.milestoneId === 'string' &&
    Boolean(RACE_MILESTONES_BY_ID[obj.activeRace.milestoneId]) &&
    isDifficultyBand(obj.activeRace.band) &&
    isValidRaceSession(obj.activeSession, obj.activeRace.raceId)
  ) {
    activeRace = obj.activeRace;
    activeSession = obj.activeSession;
  }

  const recentResults: RaceResult[] = Array.isArray(obj.recentResults)
    ? obj.recentResults
        .filter(
          (r): r is RaceResult =>
            Boolean(r) &&
            typeof r === 'object' &&
            typeof r.raceId === 'string' &&
            typeof r.settledAt === 'string'
        )
        .slice(0, RACE_TUNING.historyCap)
    : [];

  return {
    ratingByBand,
    seasonStatsByBand,
    dailyRaceCount,
    activeRace,
    activeSession,
    recentResults,
    raceCounter,
  };
}

/**
 * Soft-reset race ratings on season rollover (U5 default: converge halfway toward ratingStart).
 * Voids any unfinished previous-season activeRace/activeSession without deducting new-season Elo.
 * Preserves recentResults history.
 */
export function softResetRaceSeason(saveState: RaceSaveState): RaceSaveState {
  const start = RACE_TUNING.ratingStart;
  const ratio = RACE_TUNING.seasonSoftResetRatio;
  const nextRatingByBand: Record<DifficultyBand, number> = {
    novice: Math.round(start + (saveState.ratingByBand.novice - start) * ratio),
    normal: Math.round(start + (saveState.ratingByBand.normal - start) * ratio),
    expert: Math.round(start + (saveState.ratingByBand.expert - start) * ratio),
  };
  return {
    ...saveState,
    ratingByBand: nextRatingByBand,
    seasonStatsByBand: {
      novice: createEmptyRaceBandStats(),
      normal: createEmptyRaceBandStats(),
      expert: createEmptyRaceBandStats(),
    },
    activeRace: null,
    activeSession: null,
  };
}

/**
 * Draw 3 same-offer licenses (guaranteed 3 distinct axes) from the `licenses` sub-stream,
 * respecting the player's unlocked license pool (Phase 1 + unlocked Phase 2).
 */
export function drawRaceLicenseOffers(
  seed: string,
  unlockedLicenseIds: readonly string[] = []
): {
  offeredLicenseIds: LicenseId[];
  nextPrng: PrngState;
} {
  const sub = deriveRaceSubStreams(seed);
  const drawRes = drawLicenseOffers({
    prng: sub.licenses,
    isFirstRun: false,
    excludeLicenseId: null,
    unlockedLicenseIds,
  });
  return {
    offeredLicenseIds: drawRes.offeredLicenseIds,
    nextPrng: drawRes.prng,
  };
}

/**
 * Deterministically pick CPU's license from the same 3 offers using character preference + `cpu` sub-stream.
 */
export function pickCpuLicense(
  seed: string,
  offeredLicenseIds: readonly LicenseId[],
  profile: CpuSkillProfile
): LicenseId {
  for (const pref of profile.preferredLicenseIds) {
    if (offeredLicenseIds.includes(pref)) {
      return pref;
    }
  }
  const sub = deriveRaceSubStreams(seed);
  return pickOne(sub.cpu, offeredLicenseIds).item;
}

/**
 * Compute target median finish steps for a CPU profile & tier.
 */
export function getCpuTargetMedianSteps(
  profile: CpuSkillProfile,
  stepLimit: number,
  tier: number
): number {
  const range = SEASON_TUNING.bandTierRange[profile.band];
  const tierOffset = Math.max(0, tier - range.min);
  const tierFactor = Math.max(0.75, 1 - tierOffset * RACE_TUNING.tierSpeedStepPerTier);
  return stepLimit * profile.finishStepMedianRatio * tierFactor;
}

export interface GeneratedCpuTimeline {
  timeline: RaceProgressPoint[];
  sampledFinishStep: number;
  finishStep: number | null;
  finishMs: number | null;
  finalValue: number;
  actionCount: number;
}

/**
 * Pre-generate deterministic CPU progress timeline using ONLY the `cpu` sub-stream.
 * Zero rubber-banding: completely independent of player actions.
 */
export function generateCpuProgressTimeline(params: {
  seed: string;
  profile: CpuSkillProfile;
  stepLimit: number;
  targetValue: number;
  tier: number;
  timeLimitSec?: number;
}): GeneratedCpuTimeline {
  const { seed, profile, stepLimit, targetValue, tier, timeLimitSec } = params;
  let prng = deriveRaceSubStreams(seed).cpu;

  // Box-Muller transform for standard normal z ~ N(0, 1)
  const r1 = nextFloat(prng);
  prng = r1.nextPrng;
  const r2 = nextFloat(prng);
  prng = r2.nextPrng;
  const u1 = Math.max(1e-9, r1.value);
  const u2 = r2.value;
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);

  const targetMedian = getCpuTargetMedianSteps(profile, stepLimit, tier);
  const rawFinish = targetMedian * Math.exp(profile.finishStepSigma * z);
  const sampledFinishStep = Math.max(1, Math.min(Math.round(stepLimit * 2.5), Math.round(rawFinish)));

  const totalMs = (timeLimitSec ?? stepLimit * 4) * 1000;
  const timeline: RaceProgressPoint[] = [];
  let prevValue = 0;

  for (let step = 0; step <= stepLimit; step++) {
    const atMs = Math.round((step / Math.max(1, stepLimit)) * totalMs);
    if (step === 0) {
      timeline.push({ step: 0, value: 0, atMs: 0, stalled: false });
      continue;
    }

    if (step >= sampledFinishStep) {
      prevValue = targetValue;
      timeline.push({ step, value: targetValue, atMs, stalled: false });
      continue;
    }

    const ratio = Math.min(1, step / sampledFinishStep);
    const shaped = Math.pow(ratio, profile.curveExponent);
    const idealValue = Math.min(
      Math.max(0, targetValue - 1),
      Math.max(prevValue, Math.floor(shaped * targetValue))
    );

    const stallRoll = nextFloat(prng);
    prng = stallRoll.nextPrng;
    const stalled = stallRoll.value < profile.mistakeRate && step < sampledFinishStep - 1;
    const value = stalled ? prevValue : idealValue;
    prevValue = value;
    timeline.push({ step, value, atMs, stalled });
  }

  const finishedInLimit = sampledFinishStep <= stepLimit;
  const finishStep = finishedInLimit ? sampledFinishStep : null;
  const finishMs =
    finishedInLimit && timeLimitSec
      ? Math.round((sampledFinishStep / Math.max(1, stepLimit)) * timeLimitSec * 1000)
      : finishedInLimit
        ? Math.round((sampledFinishStep / Math.max(1, stepLimit)) * totalMs)
        : null;
  const finalValue = finishedInLimit ? targetValue : timeline[timeline.length - 1]?.value ?? 0;
  const effectiveSteps = finishedInLimit ? sampledFinishStep : stepLimit;
  const actionCount = Math.max(1, Math.round(effectiveSteps * RACE_TUNING.cpuActionPerStepRatio));

  return {
    timeline,
    sampledFinishStep,
    finishStep,
    finishMs,
    finalValue,
    actionCount,
  };
}

/**
 * Create a deterministic RaceConfig for matchmaking preview (`matched` phase).
 */
export function createRaceMatchConfig(params: {
  seasonId: string;
  band: DifficultyBand;
  tier: number;
  raceCounter: number;
  isWeekendCup?: boolean;
  now?: Date | number;
  forcedMilestoneId?: string;
  forcedOpponentProfileId?: string;
  unlockedLicenseIds?: readonly string[];
}): RaceConfig | null {
  const { seasonId, band, raceCounter, isWeekendCup = false, now } = params;
  if (!isDifficultyBand(band)) return null;
  const safeTier = clampTierToBand(params.tier, band);

  if (isWeekendCup) {
    if (!isWeekend(now) || !featureGate(band, 'weekendRanked')) {
      return null;
    }
  } else if (!featureGate(band, 'rankedBattle')) {
    return null;
  }

  const matchMode: RaceMatchMode = isWeekendCup ? 'timed' : 'steps';
  const weekendDateKey = isWeekendCup ? getLocalDateKey(now) : undefined;

  // Weekend Cup picks opponent from date-derived seed (shared across the whole alley for that day).
  const pickerPrng = createPrng(
    isWeekendCup
      ? `matchmake::weekend::${seasonId}::${band}::${safeTier}::${weekendDateKey}`
      : `matchmake::${seasonId}::${band}::${safeTier}::${raceCounter}::std`
  );

  const eligibleOpponents = getEligibleCpuProfilesForBand(band);
  const oppPick =
    params.forcedOpponentProfileId && CPU_PROFILES_BY_ID[params.forcedOpponentProfileId]
      ? { item: CPU_PROFILES_BY_ID[params.forcedOpponentProfileId], nextPrng: pickerPrng }
      : pickOne(pickerPrng, eligibleOpponents);

  const eligibleMilestones = getEligibleMilestonesForBand(band);
  let milestone: MilestoneDef;
  if (params.forcedMilestoneId && RACE_MILESTONES_BY_ID[params.forcedMilestoneId]) {
    milestone = RACE_MILESTONES_BY_ID[params.forcedMilestoneId];
  } else if (isWeekendCup) {
    milestone = RACE_MILESTONES_BY_ID[RACE_TUNING.weekendFixedMilestoneId] ?? eligibleMilestones[0];
  } else {
    milestone = pickOne(oppPick.nextPrng, eligibleMilestones).item;
  }

  const seed = computeRaceSeed({
    seasonId,
    band,
    tier: safeTier,
    milestoneId: milestone.id,
    raceCounter,
    opponentId: oppPick.item.id,
    weekendDateKey,
  });
  const seedCommitment = computeSeedCommitment(seed);
  const raceId = `${seasonId}_${band}_T${safeTier}_${raceCounter}_${toHex8(hashSeed(seed))}`;

  return {
    raceId,
    seasonId,
    band,
    tier: safeTier,
    milestoneId: milestone.id,
    seed,
    seedCommitment,
    engineVersion: RACE_TUNING.engineVersion,
    opponent: {
      kind: 'cpu',
      characterId: oppPick.item.characterId,
      skillProfileId: oppPick.item.id,
    },
    mode: 'cpu',
    matchMode,
    timeLimitSec: isWeekendCup ? RACE_TUNING.weekendTimeLimitSec : undefined,
    isWeekendCup,
    unlockedLicenseIds: params.unlockedLicenseIds ? [...params.unlockedLicenseIds] : [],
  };
}

function getRaceStageDay(band: DifficultyBand): number {
  if (band === 'novice') return 3;
  if (band === 'normal') return 4;
  return 5;
}

function countObstacles(board: BoardCell[][]): number {
  let count = 0;
  for (const row of board) {
    for (const cell of row) {
      if (cell.terrain !== 'VOID' && cell.obstacle !== 'NONE') {
        count += 1;
      }
    }
  }
  return count;
}

function ensureMilestoneObstacles(
  board: BoardCell[][],
  prng: PrngState,
  minObstacles: number
): { board: BoardCell[][]; prng: PrngState } {
  const existing = countObstacles(board);
  if (existing >= minObstacles) {
    return { board, prng };
  }
  const nextBoard = cloneBoard(board);
  let curPrng = prng;
  const candidates: Array<{ row: number; col: number }> = [];
  for (let r = 0; r < nextBoard.length; r++) {
    for (let c = 0; c < nextBoard[r].length; c++) {
      const cell = nextBoard[r][c];
      if (
        cell.terrain !== 'VOID' &&
        cell.obstacle === 'NONE' &&
        (!cell.itemId || !SPAWNERS_BY_ID[cell.itemId])
      ) {
        candidates.push({ row: r, col: c });
      }
    }
  }
  let needed = minObstacles - existing;
  while (needed > 0 && candidates.length > 0) {
    const pick = pickOne(curPrng, candidates);
    curPrng = pick.nextPrng;
    const idx = candidates.indexOf(pick.item);
    if (idx >= 0) candidates.splice(idx, 1);
    const cell = nextBoard[pick.item.row][pick.item.col];
    cell.obstacle = 'ICE';
    cell.iceCountdown = 10;
    needed -= 1;
  }
  return { board: nextBoard, prng: curPrng };
}

function getMaxItemTierOnBoard(board: BoardCell[][]): number {
  let maxTier = 0;
  for (const row of board) {
    for (const cell of row) {
      if (!cell.itemId || SPAWNERS_BY_ID[cell.itemId]) continue;
      const item = ITEMS_BY_ID[cell.itemId];
      if (item && item.level > maxTier) {
        maxTier = item.level;
      }
    }
  }
  return maxTier;
}

export function evaluateMilestoneValue(
  session: Pick<
    RaceSessionState,
    'stageScore' | 'deliveriesCount' | 'maxItemTierReached' | 'obstaclesCleared' | 'maxComboReached'
  >,
  milestone: MilestoneDef
): number {
  switch (milestone.kind) {
    case 'score':
      return session.stageScore;
    case 'deliveries':
      return session.deliveriesCount;
    case 'itemTier':
      return session.maxItemTierReached;
    case 'clearObstacle':
      return session.obstaclesCleared;
    case 'combo':
      return session.maxComboReached;
  }
}

export function computeFinalStateHash(session: RaceSessionState): string {
  const boardSig = session.board
    .map((row) =>
      row
        .map((c) => `${c.itemId ?? '_'}:${c.obstacle}:${c.terrain}`)
        .join(',')
    )
    .join(';');
  const payload = [
    session.config.seed,
    session.config.engineVersion,
    session.playerLicenseId ?? 'none',
    session.stepTickCount,
    session.actionCount,
    session.stageScore,
    session.deliveriesCount,
    session.obstaclesCleared,
    session.maxItemTierReached,
    session.maxComboReached,
    session.raceGold,
    session.jokers.join(','),
    boardSig,
  ].join('|');
  return `${toHex8(hashSeed(payload))}${toHex8(hashSeed(`fin::${payload}`))}`;
}

/**
 * Create a completely isolated RaceSessionState from RaceConfig.
 */
export function createInitialRaceSession(
  config: RaceConfig,
  startedAtMs = 0
): RaceSessionState {
  const milestone = getMilestoneDef(config.milestoneId);
  if (!milestone) {
    throw new Error(`Unknown race milestoneId: ${config.milestoneId}`);
  }
  const profileId = config.opponent.kind === 'cpu' ? config.opponent.skillProfileId : 'danny_normal';
  const profile = CPU_PROFILES_BY_ID[profileId] ?? getEligibleCpuProfilesForBand(config.band)[0];

  const subStreams = deriveRaceSubStreams(config.seed);
  const stageDay = getRaceStageDay(config.band);
  const stage = STAGES_BY_DAY[stageDay] ?? STAGES_BY_DAY[3];
  const layout = LAYOUTS_BY_ID[stage.layoutId];

  // 1. License offers from `licenses` sub-stream (respecting unlocked license pool)
  const offerRes = drawLicenseOffers({
    prng: subStreams.licenses,
    isFirstRun: false,
    excludeLicenseId: null,
    unlockedLicenseIds: config.unlockedLicenseIds ?? [],
  });
  subStreams.licenses = offerRes.prng;

  // 2. CPU license choice
  const cpuLicenseId = pickCpuLicense(config.seed, offerRes.offeredLicenseIds, profile);

  // 3. Initial board from `board` sub-stream
  const boardRes = initializeStageBoard({
    layout,
    activeSpawners: stage.activeSpawners,
    starterId: 'starter_boba_king',
    prng: subStreams.board,
  });
  subStreams.board = boardRes.prng;

  let board = boardRes.board;
  const targetMilestoneValue = milestone.targetByBand[config.band];
  const stepLimit = milestone.stepLimitByBand[config.band];

  if (milestone.kind === 'clearObstacle') {
    const obsRes = ensureMilestoneObstacles(board, subStreams.obstacles, targetMilestoneValue + 2);
    board = obsRes.board;
    subStreams.obstacles = obsRes.prng;
  }

  // 4. Initial orders from `orders` sub-stream
  const ordersRes = generateOrdersForStage({
    day: stageDay,
    activeSpawners: stage.activeSpawners,
    prng: subStreams.orders,
    band: config.band,
  });
  subStreams.orders = ordersRes.nextPrng;

  // 5. Initial shop offerings from `shop` sub-stream (U3 default: race shop open with same-seed shelf)
  const shopRes = rollShopJokers({
    prng: subStreams.shop,
    ownedJokers: [],
    prdShopRerollMisses: 0,
    day: stageDay,
  });
  subStreams.shop = shopRes.prng;

  // 6. Pre-generate CPU progress timeline from `cpu` sub-stream
  const cpuGen = generateCpuProgressTimeline({
    seed: config.seed,
    profile,
    stepLimit,
    targetValue: targetMilestoneValue,
    tier: config.tier,
    timeLimitSec: config.timeLimitSec,
  });

  const initialMaxTier = getMaxItemTierOnBoard(board);
  const initialSession: RaceSessionState = {
    config,
    phase: 'licensePick',
    subStreams,
    offeredLicenseIds: offerRes.offeredLicenseIds,
    playerLicenseId: null,
    cpuLicenseId,
    board,
    rows: boardRes.rows,
    cols: boardRes.cols,
    orders: ordersRes.orders,
    bountyRefreshCount: 0,
    usedErrandKindsToday: [],
    jokers: [],
    shopOfferings: shopRes.offers.map((o) => o.id),
    shopRerollCount: 0,
    raceGold: RACE_TUNING.startingCoins,
    stepTickCount: 0,
    stepLimit,
    actionCount: 0,
    freeMovesLeft: 3,
    prdByproductMisses: 0,
    feverCharge: 0,
    feverRemainingMs: 0,
    feverFreeSpawnsLeft: 0,
    stageScore: 0,
    comboCount: 0,
    maxComboReached: 0,
    deliveriesCount: 0,
    obstaclesCleared: 0,
    maxItemTierReached: initialMaxTier,
    currentMilestoneValue: 0,
    targetMilestoneValue,
    playerFinishedAtStep: null,
    playerFinishedAtMs: null,
    playerFinishedActionCount: null,
    cpuTimeline: cpuGen.timeline,
    cpuFinishStep: cpuGen.finishStep,
    cpuFinishMs: cpuGen.finishMs,
    cpuFinalValue: cpuGen.finalValue,
    cpuActionCount: cpuGen.actionCount,
    elapsedMs: 0,
    startedAtMs,
    replay: {
      raceId: config.raceId,
      seed: config.seed,
      engineVersion: config.engineVersion,
      actions: [],
      progressTimeline: [{ step: 0, value: 0, atMs: 0 }],
      finalStateHash: '',
    },
    result: null,
  };

  initialSession.currentMilestoneValue = evaluateMilestoneValue(initialSession, milestone);
  initialSession.replay.progressTimeline = [
    { step: 0, value: initialSession.currentMilestoneValue, atMs: 0 },
  ];
  initialSession.replay.finalStateHash = computeFinalStateHash(initialSession);
  return initialSession;
}

/**
 * Pure outcome tie-breaker matrix (§4.3).
 */
export function determineRaceOutcome(params: {
  matchMode: RaceMatchMode;
  playerFinishedStep: number | null;
  playerFinishedMs: number | null;
  playerFinalValue: number;
  playerActionCount: number;
  opponentFinishedStep: number | null;
  opponentFinishedMs: number | null;
  opponentFinalValue: number;
  opponentActionCount: number;
}): 'win' | 'lose' | 'draw' {
  const {
    matchMode,
    playerFinishedStep,
    playerFinishedMs,
    playerFinalValue,
    playerActionCount,
    opponentFinishedStep,
    opponentFinishedMs,
    opponentFinalValue,
    opponentActionCount,
  } = params;

  const pFinished = matchMode === 'timed' ? playerFinishedMs !== null : playerFinishedStep !== null;
  const oFinished = matchMode === 'timed' ? opponentFinishedMs !== null : opponentFinishedStep !== null;

  if (pFinished && !oFinished) return 'win';
  if (!pFinished && oFinished) return 'lose';

  if (pFinished && oFinished) {
    const pMetric = matchMode === 'timed' ? (playerFinishedMs as number) : (playerFinishedStep as number);
    const oMetric = matchMode === 'timed' ? (opponentFinishedMs as number) : (opponentFinishedStep as number);
    if (pMetric < oMetric) return 'win';
    if (pMetric > oMetric) return 'lose';
    // Tie on primary metric -> fewer total actions wins
    if (playerActionCount < opponentActionCount) return 'win';
    if (playerActionCount > opponentActionCount) return 'lose';
    return 'draw';
  }

  // Neither finished -> higher milestone progress wins
  if (playerFinalValue > opponentFinalValue) return 'win';
  if (playerFinalValue < opponentFinalValue) return 'lose';
  return 'draw';
}

export function getCpuRating(band: DifficultyBand, tier: number): number {
  const base = RACE_TUNING.cpuRatingByBand[band];
  const minTier = SEASON_TUNING.bandTierRange[band].min;
  return base + Math.max(0, tier - minTier) * RACE_TUNING.cpuRatingTierStep;
}

/**
 * Elo rating delta calculation (§4.6).
 * Novice band does not enter ranked leaderboard (ratingDelta = 0, per U1 default).
 */
export function calculateEloDelta(params: {
  band: DifficultyBand;
  playerRating: number;
  opponentRating: number;
  outcome: 'win' | 'lose' | 'draw' | 'abandoned';
}): number {
  if (params.band === 'novice') return 0;

  const K = RACE_TUNING.ratingK;
  const expected = 1 / (1 + Math.pow(10, (params.opponentRating - params.playerRating) / 400));

  if (params.outcome === 'abandoned') {
    const rawLoss = Math.round(K * (0 - expected));
    const scaled = Math.round(rawLoss * RACE_TUNING.abandonRatingFactor);
    return Math.max(-RACE_TUNING.abandonRatingCap, Math.min(-1, scaled));
  }

  const actual = params.outcome === 'win' ? 1 : params.outcome === 'draw' ? 0.5 : 0;
  return Math.round(K * (actual - expected));
}

export function computeRaceRewardTokens(params: {
  outcome: 'win' | 'lose' | 'draw' | 'abandoned';
  band: DifficultyBand;
  dailyCountBefore: number;
}): number {
  if (params.outcome === 'abandoned' || params.outcome === 'lose') return 0;
  if (params.dailyCountBefore >= RACE_TUNING.rewards.dailyRewardCap) return 0;

  const base =
    params.outcome === 'win' ? RACE_TUNING.rewards.win : RACE_TUNING.rewards.draw;

  if (params.band === 'novice') {
    return Math.floor(base * RACE_TUNING.rewards.noviceRewardFactor);
  }
  return base;
}

export function getCpuProgressAtStep(
  session: RaceSessionState,
  step?: number
): RaceProgressPoint {
  const s = Math.max(0, Math.min(session.stepLimit, step ?? session.stepTickCount));
  return session.cpuTimeline[s] ?? session.cpuTimeline[session.cpuTimeline.length - 1] ?? {
    step: s,
    value: 0,
    atMs: 0,
  };
}

export function getCpuProgressAtMs(
  session: RaceSessionState,
  elapsedMs: number
): RaceProgressPoint {
  const timeLimitMs = (session.config.timeLimitSec ?? RACE_TUNING.weekendTimeLimitSec) * 1000;
  const frac = Math.max(0, Math.min(1, elapsedMs / Math.max(1, timeLimitMs)));
  const idx = Math.round(frac * session.stepLimit);
  return getCpuProgressAtStep(session, idx);
}

/**
 * Pure reducer applying a single RaceAction to a RaceSessionState.
 * Used both live during gameplay AND during deterministic headless replay!
 */
export function applyRaceAction(
  session: RaceSessionState,
  action: RaceAction
): { session: RaceSessionState; applied: boolean; reason?: string } {
  const milestone = getMilestoneDef(session.config.milestoneId);
  if (!milestone) {
    return { session, applied: false, reason: 'UNKNOWN_MILESTONE' };
  }

  if (session.phase === 'settled') {
    return { session, applied: false, reason: 'ALREADY_SETTLED' };
  }

  const stageDay = getRaceStageDay(session.config.band);
  const stage = STAGES_BY_DAY[stageDay] ?? STAGES_BY_DAY[3];
  const nextSubStreams: RaceSubStreams = { ...session.subStreams };
  let nextBoard = session.board;
  let nextOrders = session.orders;
  let nextJokers = session.jokers;
  let nextShopOfferings = session.shopOfferings;
  let nextShopRerollCount = session.shopRerollCount;
  let nextRaceGold = session.raceGold;
  let nextStepTickCount = session.stepTickCount;
  let nextActionCount = session.actionCount;
  let nextFreeMovesLeft = session.freeMovesLeft;
  let nextPrdByproductMisses = session.prdByproductMisses;
  let nextFeverCharge = session.feverCharge;
  let nextFeverRemainingMs = session.feverRemainingMs;
  let nextFeverFreeSpawnsLeft = session.feverFreeSpawnsLeft;
  let nextStageScore = session.stageScore;
  let nextComboCount = session.comboCount;
  let nextMaxComboReached = session.maxComboReached;
  let nextDeliveriesCount = session.deliveriesCount;
  let nextObstaclesCleared = session.obstaclesCleared;
  let nextMaxItemTierReached = session.maxItemTierReached;
  let nextBountyRefreshCount = session.bountyRefreshCount;
  let nextUsedErrandKinds = session.usedErrandKindsToday;
  let nextPlayerLicenseId = session.playerLicenseId;
  let nextPhase: RaceSessionState['phase'] = session.phase;

  const mods = resolveLicenseModifiers(session.playerLicenseId, 'starter_boba_king');
  let explicitObstaclesCleared = 0;

  if (action.type === 'select_license') {
    if (session.phase !== 'licensePick') {
      return { session, applied: false, reason: 'NOT_IN_LICENSE_PICK' };
    }
    if (!session.offeredLicenseIds.includes(action.licenseId)) {
      return { session, applied: false, reason: 'LICENSE_NOT_OFFERED' };
    }
    nextPlayerLicenseId = action.licenseId;
    nextPhase = 'racing';
    const pickedMods = resolveLicenseModifiers(action.licenseId, 'starter_boba_king');
    // Re-generate initial orders respecting chosen license (e.g., blackmarket dark bounty) using orders sub-stream
    if (action.licenseId === 'license_blackmarket' || pickedMods.mainOrderLevelBonus) {
      const regenerated = generateOrdersForStage({
        day: stageDay,
        activeSpawners: stage.activeSpawners,
        prng: nextSubStreams.orders,
        licenseId: action.licenseId,
        licenseModifiers: pickedMods,
        band: session.config.band,
      });
      nextOrders = regenerated.orders;
      nextSubStreams.orders = regenerated.nextPrng;
    }
  } else {
    if (session.phase !== 'racing') {
      return { session, applied: false, reason: 'NOT_RACING' };
    }

    // Unified wall-clock timeout guard BEFORE applying any racing action (§4.3, P0-2):
    // Prevents timed-out actions (e.g. after background tab pause) from scoring a win.
    if (
      session.config.matchMode === 'timed' &&
      session.config.timeLimitSec &&
      Math.max(session.elapsedMs, action.atMs) >= session.config.timeLimitSec * 1000
    ) {
      return { session, applied: false, reason: 'TIME_LIMIT_REACHED' };
    }

    // Advance deterministic Fever expiration from action timestamp delta (P1-4)
    if (nextFeverRemainingMs > 0 && action.atMs > session.elapsedMs) {
      const dt = action.atMs - session.elapsedMs;
      nextFeverRemainingMs = Math.max(0, nextFeverRemainingMs - dt);
      if (nextFeverRemainingMs === 0) {
        nextFeverFreeSpawnsLeft = 0;
      }
    }

    const applyFeverDelta = (delta: number) => {
      if (delta <= 0 || nextFeverRemainingMs > 0) return;
      nextFeverCharge = Math.min(100, nextFeverCharge + delta);
      if (nextFeverCharge >= 100) {
        nextFeverCharge = 0;
        nextFeverRemainingMs = mods.feverDurationMs ?? FEVER_CONFIG.durationMs;
        nextFeverFreeSpawnsLeft = FEVER_CONFIG.maxFreeSpawns;
      }
    };

    switch (action.type) {
      case 'tap_spawner': {
        // Verify cell is actually an unlocked spawner BEFORE checking step limit (P0-3)
        const targetCell = nextBoard[action.row]?.[action.col];
        if (
          !targetCell ||
          !targetCell.itemId ||
          !SPAWNERS_BY_ID[targetCell.itemId] ||
          targetCell.obstacle !== 'NONE' ||
          targetCell.isLocked
        ) {
          return { session, applied: false, reason: 'NOT_A_SPAWNER' };
        }
        if (session.config.matchMode === 'steps' && session.stepTickCount >= session.stepLimit) {
          return { session, applied: false, reason: 'STEP_LIMIT_REACHED' };
        }
        const isFreeFeverSpawn = nextFeverRemainingMs > 0 && nextFeverFreeSpawnsLeft > 0;
        const stepsRemaining =
          session.config.matchMode === 'steps'
            ? Math.max(0, session.stepLimit - session.stepTickCount)
            : 999;
        const { maxOverdraftSteps } = getOverdraftConfig(nextJokers);
        const res = tapSpawner({
          board: nextBoard,
          row: action.row,
          col: action.col,
          stepsLeft: stepsRemaining,
          prng: nextSubStreams.board,
          prdByproductMisses: nextPrdByproductMisses,
          starterId: 'starter_boba_king',
          licenseId: nextPlayerLicenseId,
          licenseModifiers: mods,
          maxOverdraftSteps: session.config.matchMode === 'steps' ? 0 : maxOverdraftSteps,
          freeSpawn: isFreeFeverSpawn,
        });
        if (!res.success) {
          return { session, applied: false, reason: res.reason ?? 'SPAWN_FAILED' };
        }
        nextSubStreams.board = res.prng;
        nextBoard = res.board;
        nextPrdByproductMisses = res.prdByproductMisses;
        // Core step definition: +1 ONLY on successful spawner output (including Fever free spawns)
        nextStepTickCount += 1;
        nextActionCount += 1;
        nextFreeMovesLeft = 3;
        if (isFreeFeverSpawn) {
          nextFeverFreeSpawnsLeft = Math.max(0, nextFeverFreeSpawnsLeft - 1);
        }

        // Step-tick mechanics using isolated `obstacles` sub-stream
        nextBoard = tickBoardTerrainCooldowns(nextBoard);
        const iceRes = tickBoardIceCountdownAndSpread(nextBoard);
        nextBoard = iceRes.board;
        if (nextStepTickCount % 4 === 0 && stageDay >= 4) {
          const thunderRes = applyThunderStrike(nextBoard, nextSubStreams.obstacles);
          nextBoard = thunderRes.board;
          nextSubStreams.obstacles = thunderRes.prng;
        }
        if (nextStepTickCount % 5 === 0 && mods.initialToxicMistCells) {
          const toxicRes = spreadToxicMist(nextBoard, nextSubStreams.obstacles);
          nextBoard = toxicRes.board;
          nextSubStreams.obstacles = toxicRes.prng;
        }
        const goblinRes = moveGoblin(nextBoard, nextSubStreams.obstacles);
        nextBoard = goblinRes.board;
        nextSubStreams.obstacles = goblinRes.prng;
        if (mods.autoMergeIntervalSteps && nextStepTickCount % mods.autoMergeIntervalSteps === 0) {
          const autoRes = applyAutoMerge(nextBoard, 3);
          nextBoard = autoRes.board;
        }

        // Combo preservation on spawner tap using `board` sub-stream
        const comboRes =
          isFreeFeverSpawn && !mods.forceBreakComboOnSpawnerTap
            ? { nextComboCount, prng: nextSubStreams.board }
            : resolveSpawnerTapCombo({
                currentCombo: nextComboCount,
                jokers: nextJokers,
                prng: nextSubStreams.board,
                licenseId: nextPlayerLicenseId,
                licenseModifiers: mods,
              });
        nextComboCount = comboRes.nextComboCount;
        nextSubStreams.board = comboRes.prng;

        // Rush timers + errand tick using isolated `bounty` sub-stream
        const rushOrders = tickOrderRushTimers(nextOrders);
        const errandRes = evaluateErrandEvent({
          orders: rushOrders,
          event: { type: 'no_recycle_tick' },
          day: stageDay,
          activeSpawners: stage.activeSpawners,
          prng: nextSubStreams.bounty,
          bountyRefreshCount: nextBountyRefreshCount,
          usedErrandKindsToday: nextUsedErrandKinds,
          licenseId: nextPlayerLicenseId,
          licenseModifiers: mods,
          band: session.config.band,
        });
        nextOrders = errandRes.orders;
        nextSubStreams.bounty = errandRes.prng;
        nextBountyRefreshCount = errandRes.bountyRefreshCount;
        nextUsedErrandKinds = errandRes.usedErrandKindsToday;
        nextStageScore += errandRes.rewardScore;
        nextRaceGold += errandRes.rewardGold;
        break;
      }

      case 'merge_or_swap': {
        const stepsRemaining =
          session.config.matchMode === 'steps'
            ? Math.max(0, session.stepLimit - session.stepTickCount)
            : 999;
        const { maxOverdraftSteps } = getOverdraftConfig(nextJokers);
        const res = mergeOrSwapCells({
          board: nextBoard,
          fromRow: action.fromRow,
          fromCol: action.fromCol,
          toRow: action.toRow,
          toCol: action.toCol,
          starterId: 'starter_boba_king',
          stepsLeft: stepsRemaining,
          freeMovesLeft: nextFreeMovesLeft,
          jokers: nextJokers,
          feverActive: nextFeverRemainingMs > 0,
          comboCount: nextComboCount,
          prng: nextSubStreams.board,
          licenseId: nextPlayerLicenseId,
          licenseModifiers: mods,
          maxOverdraftSteps: session.config.matchMode === 'steps' ? 0 : maxOverdraftSteps,
        });
        if (!res.success || res.action === 'NONE') {
          return { session, applied: false, reason: res.reason ?? 'NO_MERGE_OR_MOVE' };
        }
        nextBoard = res.board;
        nextSubStreams.board = res.prng;
        if (res.usedFreeMove && !mods.freeOrganizeUnlimited) {
          nextFreeMovesLeft = Math.max(0, nextFreeMovesLeft - 1);
        }
        // Main-game organize cost (§4.3, P1-5): 3 free moves/swaps per spawner tap; 4th+ costs 1 step.
        // Pure MERGE always has stepCost = 0.
        if (res.stepCost && res.stepCost > 0) {
          nextStepTickCount += res.stepCost;
        }
        explicitObstaclesCleared += res.clearedObstacles.length;
        nextActionCount += 1;
        nextStageScore += res.mergeScoreDelta;
        nextComboCount = res.nextComboCount;
        nextMaxComboReached = Math.max(nextMaxComboReached, nextComboCount);
        applyFeverDelta(res.feverDelta);
        break;
      }

      case 'merge_group': {
        const res = triggerMergeGroupCluster({
          board: nextBoard,
          anchorRow: action.row,
          anchorCol: action.col,
          jokers: nextJokers,
          feverActive: nextFeverRemainingMs > 0,
          comboCount: nextComboCount,
          prng: nextSubStreams.board,
          licenseId: nextPlayerLicenseId,
          licenseModifiers: mods,
        });
        if (!res.success) {
          return { session, applied: false, reason: res.reason ?? 'NO_MERGE_GROUP' };
        }
        nextBoard = res.board;
        nextSubStreams.board = res.prng;
        explicitObstaclesCleared += res.clearedObstacles.length;
        nextActionCount += 1;
        nextStageScore += res.mergeScoreDelta;
        nextComboCount = res.nextComboCount;
        nextMaxComboReached = Math.max(nextMaxComboReached, nextComboCount);
        applyFeverDelta(res.feverDelta);
        break;
      }

      case 'recycle': {
        const res = recycleCell(nextBoard, action.row, action.col, {
          licenseId: nextPlayerLicenseId,
          licenseModifiers: mods,
          jokers: nextJokers,
        });
        if (!res.success) {
          return { session, applied: false, reason: res.reason ?? 'CANNOT_RECYCLE' };
        }
        nextBoard = res.board;
        nextRaceGold += res.goldEarned;
        nextActionCount += 1;
        // Notice: recycle NEVER increments stepTickCount!
        break;
      }

      case 'deliver_order': {
        const ord = nextOrders.find((o) => o.id === action.orderId);
        if (!ord || ord.errand) {
          return { session, applied: false, reason: 'ORDER_NOT_FOUND' };
        }
        if (!canFulfillOrder(nextBoard, ord).canFulfill) {
          return { session, applied: false, reason: 'ORDER_NOT_FULFILLABLE' };
        }
        const comboMult = getComboMultiplier(nextComboCount, nextJokers);
        const res = fulfillOrder({
          board: nextBoard,
          orders: nextOrders,
          orderId: action.orderId,
          preferredCell: action.preferredCell,
          starterId: 'starter_boba_king',
          stepsLeft: Math.max(0, session.stepLimit - session.stepTickCount),
          jokers: nextJokers,
          recipeLevels: { tea: 1, alchemy: 1 },
          day: stageDay,
          activeSpawners: stage.activeSpawners,
          isFeverActive: nextFeverRemainingMs > 0,
          comboMult,
          prng: nextSubStreams.orders,
          bountyRefreshCount: nextBountyRefreshCount,
          usedErrandKindsToday: nextUsedErrandKinds,
          licenseId: nextPlayerLicenseId,
          licenseModifiers: mods,
          band: session.config.band,
        });
        if (!res.success || !res.breakdown) {
          return { session, applied: false, reason: 'DELIVER_FAILED' };
        }
        nextBoard = res.board;
        nextOrders = res.orders;
        nextSubStreams.orders = res.prng;
        nextBountyRefreshCount = res.bountyRefreshCount;
        nextUsedErrandKinds = res.usedErrandKindsToday;
        nextStageScore += res.breakdown.finalScore;
        nextDeliveriesCount += 1;
        nextComboCount += getOrderComboIncrement(nextJokers);
        nextMaxComboReached = Math.max(nextMaxComboReached, nextComboCount);
        nextActionCount += 1;
        // Notice: deliver NEVER increments stepTickCount!
        break;
      }

      case 'buy_shop_joker': {
        if (!nextShopOfferings.includes(action.jokerId)) {
          return { session, applied: false, reason: 'JOKER_NOT_IN_SHOP' };
        }
        if (nextJokers.length >= DEFAULT_MAX_JOKER_SLOTS) {
          return { session, applied: false, reason: 'JOKER_SLOTS_FULL' };
        }
        const joker = JOKERS_BY_ID[action.jokerId];
        if (!joker) {
          return { session, applied: false, reason: 'UNKNOWN_JOKER' };
        }
        const price = getEffectiveJokerPrice(joker.costGold, mods);
        if (nextRaceGold < price) {
          return { session, applied: false, reason: 'INSUFFICIENT_RACE_GOLD' };
        }
        nextRaceGold -= price;
        nextJokers = [...nextJokers, action.jokerId];
        nextShopOfferings = nextShopOfferings.filter((id) => id !== action.jokerId);
        nextActionCount += 1;
        break;
      }

      case 'reroll_shop': {
        const cost = getEffectiveShopRerollCost(nextShopRerollCount, mods);
        if (nextRaceGold < cost) {
          return { session, applied: false, reason: 'INSUFFICIENT_RACE_GOLD' };
        }
        nextRaceGold -= cost;
        nextShopRerollCount += 1;
        const roll = rollShopJokers({
          prng: nextSubStreams.shop,
          ownedJokers: nextJokers,
          prdShopRerollMisses: nextShopRerollCount,
          day: stageDay,
        });
        nextSubStreams.shop = roll.prng;
        nextShopOfferings = roll.offers.map((o) => o.id);
        nextActionCount += 1;
        break;
      }
    }
  }

  // Update explicit obstacle clears (unaffected by concurrent ice spread/goblin) and max item tier
  if (explicitObstaclesCleared > 0) {
    nextObstaclesCleared += explicitObstaclesCleared;
  }
  const boardMaxTier = getMaxItemTierOnBoard(nextBoard);
  if (boardMaxTier > nextMaxItemTierReached) {
    nextMaxItemTierReached = boardMaxTier;
  }

  // License pick time never counts toward racing clock (P0-2)
  const nextElapsedMs =
    action.type === 'select_license' ? 0 : Math.max(session.elapsedMs, action.atMs);
  const nextMilestoneValue = evaluateMilestoneValue(
    {
      stageScore: nextStageScore,
      deliveriesCount: nextDeliveriesCount,
      maxItemTierReached: nextMaxItemTierReached,
      obstaclesCleared: nextObstaclesCleared,
      maxComboReached: nextMaxComboReached,
    },
    milestone
  );

  let nextPlayerFinishedAtStep = session.playerFinishedAtStep;
  let nextPlayerFinishedAtMs = session.playerFinishedAtMs;
  let nextPlayerFinishedActionCount = session.playerFinishedActionCount;

  if (nextPhase === 'racing' && nextMilestoneValue >= session.targetMilestoneValue) {
    nextPlayerFinishedAtStep = nextStepTickCount;
    nextPlayerFinishedAtMs = nextElapsedMs;
    nextPlayerFinishedActionCount = nextActionCount;
    nextPhase = 'settled';
  }

  // Auto-settle if steps exhausted AND no free merges or fulfillable orders remain
  if (
    nextPhase === 'racing' &&
    session.config.matchMode === 'steps' &&
    nextStepTickCount >= session.stepLimit
  ) {
    const mergesLeft = findValidMerges(nextBoard).length;
    const ordersLeft = findFulfillableOrderIds(nextBoard, nextOrders).length;
    if (mergesLeft === 0 && ordersLeft === 0) {
      nextPhase = 'settled';
    }
  }

  // Auto-settle if timed mode exceeded timeLimitSec
  if (
    nextPhase === 'racing' &&
    session.config.matchMode === 'timed' &&
    session.config.timeLimitSec &&
    nextElapsedMs >= session.config.timeLimitSec * 1000
  ) {
    nextPhase = 'settled';
  }

  const nextActions = [...session.replay.actions, action];
  const nextProgressTimeline = [
    ...session.replay.progressTimeline,
    { step: nextStepTickCount, value: nextMilestoneValue, atMs: nextElapsedMs },
  ];

  const updated: RaceSessionState = {
    ...session,
    phase: nextPhase,
    subStreams: nextSubStreams,
    playerLicenseId: nextPlayerLicenseId,
    board: nextBoard,
    orders: nextOrders,
    bountyRefreshCount: nextBountyRefreshCount,
    usedErrandKindsToday: nextUsedErrandKinds,
    jokers: nextJokers,
    shopOfferings: nextShopOfferings,
    shopRerollCount: nextShopRerollCount,
    raceGold: nextRaceGold,
    stepTickCount: nextStepTickCount,
    actionCount: nextActionCount,
    freeMovesLeft: nextFreeMovesLeft,
    prdByproductMisses: nextPrdByproductMisses,
    feverCharge: nextFeverCharge,
    feverRemainingMs: nextFeverRemainingMs,
    feverFreeSpawnsLeft: nextFeverFreeSpawnsLeft,
    stageScore: nextStageScore,
    comboCount: nextComboCount,
    maxComboReached: nextMaxComboReached,
    deliveriesCount: nextDeliveriesCount,
    obstaclesCleared: nextObstaclesCleared,
    maxItemTierReached: nextMaxItemTierReached,
    currentMilestoneValue: nextMilestoneValue,
    playerFinishedAtStep: nextPlayerFinishedAtStep,
    playerFinishedAtMs: nextPlayerFinishedAtMs,
    playerFinishedActionCount: nextPlayerFinishedActionCount,
    elapsedMs: nextElapsedMs,
    replay: {
      ...session.replay,
      actions: nextActions,
      progressTimeline: nextProgressTimeline,
      finalStateHash: '',
    },
  };
  updated.replay.finalStateHash = computeFinalStateHash(updated);

  return { session: updated, applied: true };
}

/**
 * Pure headless replay verifier (§2.3-2 & §4.8):
 * Replays an action log from scratch given RaceConfig and returns the final session & state hash.
 */
export function replayRaceActions(
  config: RaceConfig,
  actions: readonly RaceAction[]
): {
  session: RaceSessionState;
  finalStateHash: string;
  allApplied: boolean;
} {
  let session = createInitialRaceSession(config, 0);
  let allApplied = true;
  for (const act of actions) {
    const res = applyRaceAction(session, act);
    if (!res.applied) {
      allApplied = false;
    } else {
      session = res.session;
    }
  }
  return {
    session,
    finalStateHash: session.replay.finalStateHash,
    allApplied,
  };
}

/**
 * Pure idempotent settlement function (§4.6).
 * If `raceId` was already settled (exists in `recentResults` with `settledAt`), returns existing result
 * without mutating ratings, stats, daily count, or re-granting tokens!
 */
export function settleRaceState(params: {
  saveState: RaceSaveState;
  session: RaceSessionState;
  abandoned?: boolean;
  now?: Date | number;
  activeSeasonBand?: DifficultyBand | null;
  grantTokensFn: (band: DifficultyBand, amount: number, source: string) => boolean;
}): {
  nextSaveState: RaceSaveState;
  result: RaceResult;
  alreadySettled: boolean;
} {
  const { saveState, session, abandoned = false, now, activeSeasonBand, grantTokensFn } = params;
  const raceId = session.config.raceId;

  // Idempotency check by raceId
  const existing = saveState.recentResults.find((r) => r.raceId === raceId && Boolean(r.settledAt));
  if (existing) {
    return {
      nextSaveState: {
        ...saveState,
        activeRace: saveState.activeRace?.raceId === raceId ? null : saveState.activeRace,
        activeSession: saveState.activeSession?.config.raceId === raceId ? null : saveState.activeSession,
      },
      result: existing,
      alreadySettled: true,
    };
  }

  const band = session.config.band;
  const tier = session.config.tier;
  const outcome: RaceResult['outcome'] = abandoned
    ? 'abandoned'
    : determineRaceOutcome({
        matchMode: session.config.matchMode,
        playerFinishedStep: session.playerFinishedAtStep,
        playerFinishedMs: session.playerFinishedAtMs,
        playerFinalValue: session.currentMilestoneValue,
        playerActionCount: session.playerFinishedActionCount ?? session.actionCount,
        opponentFinishedStep: session.cpuFinishStep,
        opponentFinishedMs: session.cpuFinishMs,
        opponentFinalValue: session.cpuFinalValue,
        opponentActionCount: session.cpuActionCount,
      });

  const playerRating = saveState.ratingByBand[band] ?? RACE_TUNING.ratingStart;
  const opponentRating = getCpuRating(band, tier);
  const bandMismatch = activeSeasonBand !== undefined && activeSeasonBand !== band;

  const today = getLocalDateKey(now);
  const dailyCountBefore =
    saveState.dailyRaceCount.date === today ? saveState.dailyRaceCount.count : 0;
  const rewardTokens = computeRaceRewardTokens({
    outcome,
    band,
    dailyCountBefore,
  });

  let rewardGranted = true;
  let rewardError: string | undefined;
  if (rewardTokens > 0) {
    const ok = grantTokensFn(band, rewardTokens, 'race');
    if (!ok) {
      rewardGranted = false;
      rewardError = '獎勵券入帳遭拒（檔位不一致或尚未鎖定賽季檔位），本次未扣今日獎勵額度。';
    }
  }

  // If cross-band rejection occurred, avoid deducting/mutating rating or consuming daily quota (P1-6)
  const rewardRejected = rewardTokens > 0 && !rewardGranted;
  const ratingDelta =
    bandMismatch || rewardRejected
      ? 0
      : calculateEloDelta({
          band,
          playerRating,
          opponentRating,
          outcome,
        });

  const nowIso = (now instanceof Date ? now : typeof now === 'number' ? new Date(now) : getNow()).toISOString();
  const oppCharId = session.config.opponent.kind === 'cpu' ? session.config.opponent.characterId : 'danny';

  const result: RaceResult = {
    raceId,
    outcome,
    playerFinalStep: session.playerFinishedAtStep ?? session.stepTickCount,
    playerFinalValue: session.currentMilestoneValue,
    opponentFinalStep: session.cpuFinishStep ?? session.stepLimit,
    opponentFinalValue: session.cpuFinalValue,
    playerActionCount: session.playerFinishedActionCount ?? session.actionCount,
    opponentActionCount: session.cpuActionCount,
    ratingDelta,
    rewards: {
      gachaTokens: rewardGranted ? rewardTokens : 0,
      band,
    },
    rewardGranted,
    rewardError,
    cpuLicenseId: session.cpuLicenseId,
    playerLicenseId: session.playerLicenseId,
    revealedSeed: session.config.seed,
    seedCommitment: session.config.seedCommitment,
    milestoneId: session.config.milestoneId,
    band,
    tier,
    opponentCharacterId: oppCharId,
    matchMode: session.config.matchMode,
    settledAt: nowIso,
  };

  const prevStats = saveState.seasonStatsByBand[band] ?? createEmptyRaceBandStats();
  const nextStats: RaceBandStats = {
    wins: prevStats.wins + (outcome === 'win' ? 1 : 0),
    losses: prevStats.losses + (outcome === 'lose' || outcome === 'abandoned' ? 1 : 0),
    draws: prevStats.draws + (outcome === 'draw' ? 1 : 0),
  };

  // Abandon ALWAYS consumes a daily reward slot so abandoning is never better than losing (P0-1).
  // Only skip consuming daily count if token grant was rejected due to cross-band mismatch (P1-6).
  const nextDailyCount = rewardRejected ? dailyCountBefore : dailyCountBefore + 1;

  const nextSaveState: RaceSaveState = {
    ...saveState,
    ratingByBand: {
      ...saveState.ratingByBand,
      [band]: Math.max(0, playerRating + ratingDelta),
    },
    seasonStatsByBand: {
      ...saveState.seasonStatsByBand,
      [band]: nextStats,
    },
    dailyRaceCount: {
      date: today,
      count: nextDailyCount,
    },
    activeRace: null,
    activeSession: null,
    recentResults: [result, ...saveState.recentResults].slice(0, RACE_TUNING.historyCap),
  };

  return {
    nextSaveState,
    result,
    alreadySettled: false,
  };
}
