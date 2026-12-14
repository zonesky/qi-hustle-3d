import type { BoardCell, CustomerOrder, ErrandKind, GridCoord, LicenseId, PrngState } from './board';
import type { DifficultyBand } from './season';

export type { DifficultyBand };

export type MilestoneKind =
  | 'score'
  | 'itemTier'
  | 'deliveries'
  | 'clearObstacle'
  | 'combo';

export type RaceMatchMode = 'steps' | 'timed';

export type RacePhase = 'idle' | 'matched' | 'licensePick' | 'racing' | 'settled';

export interface MilestoneDef {
  id: string;
  kind: MilestoneKind;
  name: string;
  description: string;
  unitLabel: string;
  targetByBand: Record<DifficultyBand, number>;
  stepLimitByBand: Record<DifficultyBand, number>;
  timeLimitSec?: number;
  noviceAllowed: boolean;
}

export type OpponentRef =
  | { kind: 'cpu'; characterId: string; skillProfileId: string }
  | { kind: 'ghost'; playerLabel: string; loadoutSnapshot: unknown; replayRef: string };

export interface RaceConfig {
  raceId: string;
  seasonId: string;
  band: DifficultyBand;
  tier: number;
  milestoneId: string;
  seed: string;
  seedCommitment: string;
  engineVersion: string;
  opponent: OpponentRef;
  mode: 'cpu' | 'asyncGhost';
  matchMode: RaceMatchMode;
  timeLimitSec?: number;
  isWeekendCup?: boolean;
  unlockedLicenseIds?: string[];
}

export interface RaceProgressPoint {
  step: number;
  value: number;
  atMs: number;
  stalled?: boolean;
}

export interface RaceResult {
  raceId: string;
  outcome: 'win' | 'lose' | 'draw' | 'abandoned';
  playerFinalStep: number;
  playerFinalValue: number;
  opponentFinalStep: number;
  opponentFinalValue: number;
  playerActionCount: number;
  opponentActionCount: number;
  ratingDelta: number;
  rewards: { gachaTokens: number; band: DifficultyBand };
  rewardGranted: boolean;
  rewardError?: string;
  cpuLicenseId?: LicenseId | null;
  playerLicenseId?: LicenseId | null;
  revealedSeed: string;
  seedCommitment: string;
  milestoneId: string;
  band: DifficultyBand;
  tier: number;
  opponentCharacterId: string;
  matchMode: RaceMatchMode;
  settledAt: string;
}

export interface CpuSkillProfile {
  id: string;
  characterId: string;
  band: DifficultyBand;
  finishStepMedianRatio: number;
  finishStepSigma: number;
  curveExponent: number;
  mistakeRate: number;
  preferredLicenseIds: readonly LicenseId[];
  personalityTag: string;
}

export interface RaceSubStreams {
  board: PrngState;
  orders: PrngState;
  licenses: PrngState;
  shop: PrngState;
  obstacles: PrngState;
  bounty: PrngState;
  cpu: PrngState;
}

export type RaceAction =
  | { type: 'select_license'; licenseId: LicenseId; atMs: number }
  | { type: 'tap_spawner'; row: number; col: number; atMs: number }
  | {
      type: 'merge_or_swap';
      fromRow: number;
      fromCol: number;
      toRow: number;
      toCol: number;
      atMs: number;
    }
  | { type: 'merge_group'; row: number; col: number; atMs: number }
  | { type: 'recycle'; row: number; col: number; atMs: number }
  | { type: 'deliver_order'; orderId: string; preferredCell?: GridCoord; atMs: number }
  | { type: 'buy_shop_joker'; jokerId: string; atMs: number }
  | { type: 'reroll_shop'; atMs: number };

export interface RaceReplay {
  raceId: string;
  seed: string;
  engineVersion: string;
  actions: RaceAction[];
  progressTimeline: RaceProgressPoint[];
  finalStateHash: string;
}

export interface RaceSessionState {
  config: RaceConfig;
  phase: Exclude<RacePhase, 'idle'>;
  subStreams: RaceSubStreams;
  offeredLicenseIds: LicenseId[];
  playerLicenseId: LicenseId | null;
  cpuLicenseId: LicenseId | null;
  board: BoardCell[][];
  rows: number;
  cols: number;
  orders: CustomerOrder[];
  bountyRefreshCount: number;
  usedErrandKindsToday: ErrandKind[];
  jokers: string[];
  shopOfferings: string[];
  shopRerollCount: number;
  raceGold: number;
  stepTickCount: number;
  stepLimit: number;
  actionCount: number;
  freeMovesLeft: number;
  prdByproductMisses: number;
  feverCharge: number;
  feverRemainingMs: number;
  feverFreeSpawnsLeft: number;
  stageScore: number;
  comboCount: number;
  maxComboReached: number;
  deliveriesCount: number;
  obstaclesCleared: number;
  maxItemTierReached: number;
  currentMilestoneValue: number;
  targetMilestoneValue: number;
  playerFinishedAtStep: number | null;
  playerFinishedAtMs: number | null;
  playerFinishedActionCount: number | null;
  cpuTimeline: RaceProgressPoint[];
  cpuFinishStep: number | null;
  cpuFinishMs: number | null;
  cpuFinalValue: number;
  cpuActionCount: number;
  elapsedMs: number;
  startedAtMs: number;
  replay: RaceReplay;
  result: RaceResult | null;
}

export interface RaceBandStats {
  wins: number;
  losses: number;
  draws: number;
}

export interface RaceSaveState {
  ratingByBand: Record<DifficultyBand, number>;
  seasonStatsByBand: Record<DifficultyBand, RaceBandStats>;
  dailyRaceCount: { date: string; count: number };
  activeRace: RaceConfig | null;
  activeSession: RaceSessionState | null;
  recentResults: RaceResult[];
  raceCounter: number;
}

export interface RaceTitleRank {
  minRating: number;
  title: string;
  badge: string;
}
