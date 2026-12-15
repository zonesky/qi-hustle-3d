import type { DifficultyBand } from './season';
import type { CupRecord, CupRewardClaim, WeekendId } from './weekend';

export type { CupRecord, CupRewardClaim, DifficultyBand, WeekendId };

/** Natural month in Asia/Taipei, e.g. '2026-12'. */
export type SeasonId = string;

export type LeaderboardBoardKind = 'season' | 'bestrun' | 'cup';

export type LeaderboardRewardTierId =
  | 'top1'
  | 'top3'
  | 'top10pct'
  | 'top30pct'
  | 'participation';

export type LeaderboardRewardKind = 'title' | 'frame' | 'cosmetic' | 'slip';

export interface LeaderboardRewardDef {
  id: string;
  kind: LeaderboardRewardKind;
  name: string;
  band: DifficultyBand;
  tierId: LeaderboardRewardTierId;
  description: string;
  /** CSS border/accent preview for frame rewards or badge tint. */
  accentHex: string;
  /** Secondary background tint for slip/frame preview. */
  bgHex: string;
  /** Optional linked cosmetic item ID in COSMETIC_ITEMS (for kind === 'cosmetic'). */
  cosmeticItemId?: string;
}

export interface RunRecord {
  runId: string;
  seasonId: SeasonId;
  band: DifficultyBand;
  tierLevel: number;
  dayIndex: number;
  licenseId: string | null;
  rawScore: number;
  targetScore: number;
  cleared: boolean;
  ordersDelivered: number;
  stepsUsed: number;
  seed: string;
  finishedAt: string; // ISO 8601
  appVersion: string;
  pointsVersion: number;
  /** Flagged when band/tier mismatch or corrupted targetScore; kept for audit, excluded from ranking. */
  suspicious?: boolean;
  /** Reserved for Task Pack 6 Weekend Cup runs (excluded from main season totalPoints). */
  cupId?: string;
}

export interface SeasonEntry {
  seasonId: SeasonId;
  band: DifficultyBand;
  totalPoints: number;
  bestRunPoints: number;
  countedRunIds: string[];
  runsPlayed: number;
  clearCount: number;
  lastImprovedAt: string | null;
}

export interface BoardRow {
  rank: number; // 1-based; ties share the same rank (1, 2, 2, 4)
  playerId: string; // 'self' or 'npc:<id>'
  displayName: string;
  isNpc: boolean;
  titleId: string | null;
  frameId: string | null;
  totalPoints: number;
  bestRunPoints: number;
  runsPlayed: number;
  isSelf: boolean;
  /** Worldview tag for neighborhood NPCs (e.g. role/signature joker). */
  npcSubtitle?: string;
}

export interface BoardSnapshot {
  seasonId: SeasonId;
  band: DifficultyBand;
  boardKind: LeaderboardBoardKind;
  rows: BoardRow[];
  selfRow: BoardRow | null;
  /** 0..100; null when totalPlayers < minPlayersForPercentile (20). */
  selfPercentile: number | null;
  totalPlayers: number;
  generatedAt: string;
  source: 'local' | 'remote';
}

export interface SeasonRewardClaim {
  seasonId: SeasonId;
  band: DifficultyBand;
  finalRank: number | null;
  percentile: number | null;
  totalPlayers: number;
  totalPoints: number;
  runsPlayed: number;
  tierId: LeaderboardRewardTierId | null;
  rewardIds: string[];
  claimedAt: string | null; // null = unclaimed; idempotent claim
}

export interface LeaderboardProfile {
  displayName: string | null;
  titleId: string | null;
  frameId: string | null;
}

export interface LeaderboardSaveState {
  schema: number;
  profile: LeaderboardProfile;
  runs: RunRecord[];
  outbox: string[]; // pending runIds awaiting sync
  claims: SeasonRewardClaim[];
  settledSeasons: SeasonId[];
  cupRecords?: CupRecord[];
  cupOutbox?: string[];
  cupClaims?: CupRewardClaim[];
}

export interface LeaderboardRunSettlementSummary {
  runId: string;
  seasonId: SeasonId;
  band: DifficultyBand;
  runPoints: number;
  enteredBest12: boolean;
  countedRuns: number;
  bestRunsCap: number;
  totalPointsAfter: number;
  rankBefore: number | null;
  rankAfter: number | null;
  /** Positive means moved up (e.g. #10 -> #8 => +2). */
  rankDelta: number;
  suspicious?: boolean;
}

export interface SubmitRunResult {
  accepted: boolean;
  duplicate: boolean;
  entry: SeasonEntry;
}

export interface SubmitCupResult {
  accepted: boolean;
  duplicate: boolean;
  bestPoints: number;
}

export interface LeaderboardService {
  submitRun(record: RunRecord): Promise<SubmitRunResult>;
  submitCupRecord(record: CupRecord): Promise<SubmitCupResult>;
  fetchBoard(
    seasonId: SeasonId,
    band: DifficultyBand,
    boardKind?: LeaderboardBoardKind
  ): Promise<BoardSnapshot>;
  fetchCupBoard(weekendId: WeekendId, band: DifficultyBand): Promise<BoardSnapshot>;
  fetchSelfEntry(seasonId: SeasonId, band: DifficultyBand): Promise<SeasonEntry | null>;
  fetchClaim(seasonId: SeasonId): Promise<SeasonRewardClaim | null>;
  claimReward(seasonId: SeasonId): Promise<SeasonRewardClaim>;
}
