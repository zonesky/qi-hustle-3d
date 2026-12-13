export type DifficultyBand = 'novice' | 'normal' | 'expert';

export type FeatureId =
  | 'licenseDraft'
  | 'iceSpread'
  | 'smallErrand'
  | 'darkBounty'
  | 'shopJokers'
  | 'gacha'
  | 'rankedBattle'
  | 'leaderboard'
  | 'weekendRanked';

export interface SeasonStats {
  daysCleared: number;
  clearedDays?: number[];
  bestScoreByTier: Record<number, number>;
  runsPlayed: number;
}

export interface SeasonSummary {
  seasonId: string;
  band: DifficultyBand;
  stats: SeasonStats;
  settledAt: string;
}

export interface SeasonState {
  seasonId: string; // 'YYYY-MM' in seasonTimezone
  band: DifficultyBand | null; // null = not yet selected this season
  bandLockedAt: string | null; // ISO timestamp, synced with band
  selectedTier: number; // active tier within band range (or recommendation hint when band=null)
  seasonStats: SeasonStats;
  lastSeasonSummary: SeasonSummary | null;
  lastSeenAt: string; // ISO timestamp, monotonic forward-only for clock rollback guard
}

export interface DifficultyBandConfig {
  id: DifficultyBand;
  name: string;
  shortName: string;
  tierRangeLabel: string;
  minTier: number;
  maxTier: number;
  defaultTier: number;
  tagline: string;
  flavorText: string;
  lockNotice: string;
}

export interface WeekendStatus {
  isWeekend: boolean;
  dayOfWeek: number;
  dayLabel: string;
  modeLabel: string;
  notice: string;
}
