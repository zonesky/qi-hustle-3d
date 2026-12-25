import type { CharacterLoadout } from '../../types/cosmetics';
import type { SeasonState } from '../../types/season';
import { DEFAULT_LOADOUTS, isLicenseId } from '../../data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  clampTierToBand,
  createDefaultGachaSaveState,
  createDefaultLeaderboardSaveState,
  createDefaultLicenseMeta,
  createDefaultNarrativeProgress,
  createDefaultRaceSaveState,
  createDefaultWeekendProgress,
  createInitialSeasonState,
  migrateGachaSaveState,
  migrateLeaderboardSaveState,
  migrateLegacySeason,
  migrateLicenseMeta,
  migrateNarrativeProgress,
  migrateRaceSaveState,
  migrateWeekendProgress,
} from '../../engine';
import type { GameStoreState, MetaRetentionState } from '../types';

export const STORAGE_KEY = 'qi_hustle_active_run_v1';
export const PARKED_MAIN_RUN_KEY = 'qi_hustle_parked_main_run_v1';
export const RESTORED_MAIN_PHASE_KEY = 'qi_hustle_restored_main_phase_v1';
export const META_UNLOCKED_KEY = 'qi_hustle_meta_unlocked_v1';
export const META_RETENTION_KEY = 'qi_hustle_meta_retention_v1';
export const COACH_STORAGE_KEY = 'qi_hustle_coach_v1';
export const SCHEMA_VERSION = CURRENT_RUN_SCHEMA_VERSION;

export function loadCoachCompletedDays(): number[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(COACH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((d): d is number => typeof d === 'number' && Number.isFinite(d));
  } catch {
    return [];
  }
}

export function saveCoachCompletedDays(days: number[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(COACH_STORAGE_KEY, JSON.stringify(days));
  } catch {
    // Ignore storage quota errors
  }
}
export const DEFAULT_DISCOVERED_ITEMS: string[] = ['tea_1', 'alchemy_1'];
export const MAX_DAILY_STREET_EVENTS = 2;

export const META_SCHEMA_VERSION = 6;

export function generateRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}


export function cloneDefaultLoadouts(): Record<string, CharacterLoadout> {
  const result: Record<string, CharacterLoadout> = {};
  for (const [charId, loadout] of Object.entries(DEFAULT_LOADOUTS)) {
    result[charId] = {
      characterId: loadout.characterId,
      equipped: { ...loadout.equipped },
    };
  }
  return result;
}

export function getDefaultMetaRetention(now?: Date | number): MetaRetentionState {
  const initialSeason = createInitialSeasonState(now);
  const gacha = createDefaultGachaSaveState();
  return {
    metaSchemaVersion: META_SCHEMA_VERSION,
    unlockedDifficultyTier: 1,
    selectedDifficultyTier: initialSeason.selectedTier,
    highestClearDay: 0,
    season: initialSeason,
    gacha,
    gachaTickets: 0,
    ownedCosmeticIds: [...gacha.ownedCosmeticIds],
    characterLoadouts: gacha.loadouts,
    shopRenovations: {},
    lastSelectedLicenseId: null,
    hasCompletedFirstLicensePick: false,
    licenseMeta: createDefaultLicenseMeta(),
    race: createDefaultRaceSaveState(now),
    leaderboard: createDefaultLeaderboardSaveState(),
    weekend: createDefaultWeekendProgress(),
    narrativeProgress: createDefaultNarrativeProgress(initialSeason.seasonId),
  };
}

export function loadMetaRetention(now?: Date | number): MetaRetentionState {
  const fallback = getDefaultMetaRetention(now);
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(META_RETENTION_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MetaRetentionState>;
    const unlockedDifficultyTier =
      typeof parsed.unlockedDifficultyTier === 'number' && Number.isFinite(parsed.unlockedDifficultyTier)
        ? Math.min(8, Math.max(1, Math.floor(parsed.unlockedDifficultyTier)))
        : 1;
    const highestClearDay =
      typeof parsed.highestClearDay === 'number' && Number.isFinite(parsed.highestClearDay)
        ? Math.max(0, Math.floor(parsed.highestClearDay))
        : 0;
    const selectedRaw =
      typeof parsed.selectedDifficultyTier === 'number' && Number.isFinite(parsed.selectedDifficultyTier)
        ? Math.floor(parsed.selectedDifficultyTier)
        : undefined;
    const season = migrateLegacySeason({
      rawSeason: parsed.season,
      legacySelectedTier: selectedRaw,
      highestClearDay,
      now,
    });
    const selectedDifficultyTier = season.band
      ? clampTierToBand(season.selectedTier, season.band)
      : season.selectedTier;
    const normalizedSeason: SeasonState = { ...season, selectedTier: selectedDifficultyTier };
    const gacha = migrateGachaSaveState({
      gacha: parsed.gacha,
      ownedCosmeticIds: parsed.ownedCosmeticIds,
      characterLoadouts: parsed.characterLoadouts,
    });
    const gachaTickets = normalizedSeason.band
      ? gacha.tokensByBand[normalizedSeason.band] ?? 0
      : 0;
    const shopRenovations: Record<string, number> = {};
    if (parsed.shopRenovations && typeof parsed.shopRenovations === 'object') {
      for (const [id, lv] of Object.entries(parsed.shopRenovations)) {
        if (typeof lv === 'number' && Number.isFinite(lv) && lv >= 0) {
          shopRenovations[id] = Math.floor(lv);
        }
      }
    }
    const lastSelectedLicenseId = isLicenseId(parsed.lastSelectedLicenseId)
      ? parsed.lastSelectedLicenseId
      : null;
    const hasCompletedFirstLicensePick = Boolean(parsed.hasCompletedFirstLicensePick);
    const licenseMeta = migrateLicenseMeta({
      rawLicenseMeta: parsed.licenseMeta,
      highestClearDay,
      hasEndlessRecord: highestClearDay >= 8,
    });
    const race = migrateRaceSaveState(parsed.race, now);
    const leaderboard = migrateLeaderboardSaveState(parsed.leaderboard);
    const weekend = migrateWeekendProgress(parsed.weekend);
    const narrativeProgress = migrateNarrativeProgress(parsed.narrativeProgress, {
      seasonId: normalizedSeason.seasonId,
    });
    return {
      metaSchemaVersion: META_SCHEMA_VERSION,
      unlockedDifficultyTier,
      selectedDifficultyTier,
      highestClearDay,
      season: normalizedSeason,
      gacha,
      gachaTickets,
      ownedCosmeticIds: gacha.ownedCosmeticIds,
      characterLoadouts: gacha.loadouts,
      shopRenovations,
      lastSelectedLicenseId,
      hasCompletedFirstLicensePick,
      licenseMeta,
      race,
      leaderboard,
      weekend,
      narrativeProgress,
    };
  } catch {
    return fallback;
  }
}

export function buildMetaRetentionFromState(
  state: GameStoreState,
  overrides?: Partial<MetaRetentionState>
): MetaRetentionState {
  const nextGacha = overrides?.gacha ?? state.gacha;
  const nextSeason = overrides?.season ?? state.season;
  const activeTokens = nextSeason.band ? nextGacha.tokensByBand[nextSeason.band] ?? 0 : 0;
  return {
    metaSchemaVersion: META_SCHEMA_VERSION,
    unlockedDifficultyTier: state.unlockedDifficultyTier,
    selectedDifficultyTier: state.selectedDifficultyTier,
    highestClearDay: state.highestClearDay,
    season: nextSeason,
    gacha: nextGacha,
    gachaTickets: activeTokens,
    ownedCosmeticIds: nextGacha.ownedCosmeticIds,
    characterLoadouts: nextGacha.loadouts,
    shopRenovations: state.shopRenovations,
    lastSelectedLicenseId: state.lastSelectedLicenseId,
    hasCompletedFirstLicensePick: state.hasCompletedFirstLicensePick,
    licenseMeta: state.licenseMeta,
    race: state.race,
    leaderboard: state.leaderboard,
    weekend: state.weekend,
    narrativeProgress: state.narrativeProgress,
    ...overrides,
  };
}

export function saveMetaRetention(meta: MetaRetentionState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(META_RETENTION_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}


export function loadMetaUnlocked(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  return window.localStorage.getItem(META_UNLOCKED_KEY) === '1';
}

export function saveMetaUnlocked(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(META_UNLOCKED_KEY, '1');
}

