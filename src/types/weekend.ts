import type { ItemTopping, LicenseId } from './board';
import type { DifficultyBand } from './season';

/** Saturday date in Asia/Taipei ('YYYY-MM-DD'), e.g. '2026-12-19'. */
export type WeekendId = string;

export type CupMilestoneKind = 'score' | 'tier' | 'orders' | 'clearObstacles';

export type ActiveRunMode = 'main' | 'weekend_practice' | 'weekend_advance' | 'weekend_cup';

export interface CalendarState {
  nowTaipei: string; // ISO 8601 +08:00
  dateTaipei: string; // 'YYYY-MM-DD' in Asia/Taipei
  weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sun, 6 = Sat
  isWeekend: boolean; // Sat or Sun
  weekendId: WeekendId; // Current or most recent Saturday ('YYYY-MM-DD')
  nextWeekendId: WeekendId; // Upcoming Saturday (if weekend, equals weekendId; if weekday, next Saturday)
  daysUntilWeekend: number; // 0 on Sat/Sun, 1..5 on Mon..Fri
  seasonId: string; // 'YYYY-MM'
}

export interface WeekendLimitedOrderTemplate {
  id: string;
  eventId: string;
  characterId: string;
  customerId: string;
  customerName: string;
  title: string;
  requirements: Array<{ itemId: string; count: number }>;
  bonusChips: number;
  preferredTopping?: ItemTopping;
}

export interface WeekendLimitedOrderMeta {
  templateId: string;
  eventId: string;
  characterId: string;
  title: string;
  blackMarketBoosted?: boolean;
}

export interface WeekendEventDef {
  eventId: string;
  title: string;
  theme: string;
  characters: string[];
  featuredCharacterId: string;
  cup: {
    title: string;
    milestone: CupMilestoneKind;
    stepLimit: number;
    seedSalt: string;
  };
  limitedOrders: string[];
  gachaPoolId: string | null;
  gossipEpisodeIds: string[];
  rewardTableId: string;
  firstRunWeekendId: WeekendId;
}

export interface WeekendRewardDef {
  id: string;
  kind: 'title' | 'keepsake' | 'tokens' | 'gold';
  name: string;
  description: string;
  tokenAmount?: number;
  goldAmount?: number;
  accentHex: string;
}

export interface CupBestRecord {
  points: number;
  milestoneValue: number;
  stepsUsed: number;
  elapsedSec: number;
  finishedAt: string;
}

export interface WeekendParticipationRecord {
  eventId: string;
  cupBest: CupBestRecord | null;
  cupAttempts: number;
  ordersClaimed: string[];
  gossipSeen: string[];
  rewardsClaimed: string[];
}

export interface EventStampRecord {
  firstSeenWeekendId: WeekendId;
  isFirstRun: boolean;
  editionsPlayed: number;
  completed: boolean;
  lastPlayedWeekendId?: WeekendId;
}

export interface PracticeDailyLedger {
  dateTaipei: string;
  goldEarned: number;
  scoreEarned: number;
  runsRewarded: number;
}

export interface WeekendMainlineAdvanceRecord {
  day: number;
  runId: string;
  completedAt: number;
}

export interface WeekendProgress {
  schema: 1;
  participated: Record<WeekendId, WeekendParticipationRecord>;
  eventStamps: Record<string /* eventId */, EventStampRecord>;
  gossipArchive: string[];
  affinity: Record<string /* characterId */, number>;
  /** Cross-edition cumulative limited orders completed per eventId (zero FOMO). */
  limitedOrdersCompletedByEvent: Record<string, number>;
  /** Idempotent claimed milestone keys: `${eventId}:${milestoneCount}`. */
  limitedOrderMilestonesClaimed: string[];
  /** Daily cap ledger for weekend practice runs (most recent date). */
  practiceDaily: PracticeDailyLedger | null;
  /** Per-date (Asia/Taipei YYYY-MM-DD) daily cap ledgers for practice runs (clock-rollback resilient). */
  practiceDailyByDate?: Record<string, PracticeDailyLedger>;
  /** Idempotent per-date (Asia/Taipei YYYY-MM-DD) record of weekend mainline Day advances (1 per weekend day). */
  weekendMainlineAdvance: Record<string, WeekendMainlineAdvanceRecord>;
  /** Owned weekend keepsake / title reward IDs. */
  ownedRewardIds: string[];
}

export interface CupRecord {
  runId: string;
  weekendId: WeekendId;
  eventId: string;
  band: DifficultyBand;
  tierLevel: number;
  licenseId: LicenseId | null;
  seed: string;
  milestoneKind: CupMilestoneKind;
  milestoneValue: number;
  milestoneTarget: number;
  stepsUsed: number;
  elapsedSec: number;
  points: number;
  finishedAt: string;
}

export interface CupRewardClaim {
  weekendId: WeekendId;
  eventId: string;
  band: DifficultyBand;
  finalRank: number | null;
  totalPlayers: number;
  bestPoints: number;
  rewardIds: string[];
  claimedAt: string | null;
}

export interface ActiveCupSession {
  runId: string;
  weekendId: WeekendId;
  eventId: string;
  band: DifficultyBand;
  tierLevel: number;
  licenseId: LicenseId;
  seed: string;
  milestoneKind: CupMilestoneKind;
  milestoneTarget: number;
  stepLimit: number;
  startedAtMs: number;
  /** Active play seconds accumulated across actions (excludes crash/offline wall time, N4). */
  accumulatedPlaySec?: number;
  lastActivityAtMs?: number;
  obstaclesCleared: number;
  maxTierReached: number;
  ordersDelivered: number;
  isPracticeAttempt: boolean;
}

export interface ResolvedWeekendSchedule {
  weekendId: WeekendId;
  event: WeekendEventDef | null;
  requestedEventId: string | null;
  isFreeMarketFallback: boolean;
  isFirstRun: boolean;
  editionNumber: number;
}

export interface UpcomingWeekendItem {
  weekendId: WeekendId;
  daysUntil: number;
  event: WeekendEventDef | null;
  isFreeMarketFallback: boolean;
  isFirstRun: boolean;
}
