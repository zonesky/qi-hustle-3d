import assert from 'node:assert/strict';
import {
  DIFFICULTY_BANDS,
  DIFFICULTY_TIERS,
  FIRST_RUN_TUTORIAL_LICENSE_IDS,
  SEASON_COPY,
  SEASON_TUNING,
} from '../src/data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  bandForTier,
  businessDaysInSeason,
  clampTierToBand,
  createInitialSeasonState,
  createPrng,
  currentSeasonId,
  daysRemainingInSeason,
  ensureSeasonCurrent,
  featureGate,
  isTierAllowed,
  isWeekend,
  ledgerKey,
  lockSeasonBand,
  migrateLegacySeason,
  migrateRunSnapshot,
  normalizeSeasonState,
  recommendBandForPlayer,
  recordSeasonDaySettle,
  recordSeasonRunStart,
  setClockForTest,
  shouldGenerateBountyErrand,
  tiersForBand,
} from '../src/engine';
import type { ActiveRunSnapshot } from '../src/types/board';

// Minimal localStorage/window polyfill for Zustand store tests in Node
const memStorage = new Map<string, string>();
const fakeWindow = {
  localStorage: {
    getItem: (k: string) => memStorage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memStorage.set(k, v);
    },
    removeItem: (k: string) => {
      memStorage.delete(k);
    },
    clear: () => {
      memStorage.clear();
    },
  },
  setTimeout,
  clearTimeout,
  addEventListener: () => {},
  removeEventListener: () => {},
  location: { search: '' },
};
(globalThis as unknown as { window: typeof fakeWindow }).window = fakeWindow;
(
  globalThis as unknown as {
    document: { hidden: boolean; addEventListener: () => void; removeEventListener: () => void };
  }
).document = {
  hidden: false,
  addEventListener: () => {},
  removeEventListener: () => {},
};

async function runTests() {
  const { useGameStore } = await import('../src/store/useGameStore');
  const { META_RETENTION_KEY, STORAGE_KEY, buildSettlementPatch, loadMetaRetention } = await import(
    '../src/store/storeHelpers'
  );

  let passed = 0;
  const test = (name: string, fn: () => void) => {
    setClockForTest(null);
    fn();
    setClockForTest(null);
    passed += 1;
    console.log(`  ✓ ${name}`);
  };

  console.log('🧪 Running Spec v2 Difficulty Bands & Monthly Season Framework tests...');

  // Test 1: bandForTier mapping & out-of-range handling
  test('1. bandForTier maps 1-2->novice, 3-5->normal, 6-8->expert, and 0/9->null', () => {
    assert.equal(bandForTier(1), 'novice');
    assert.equal(bandForTier(2), 'novice');
    assert.equal(bandForTier(3), 'normal');
    assert.equal(bandForTier(4), 'normal');
    assert.equal(bandForTier(5), 'normal');
    assert.equal(bandForTier(6), 'expert');
    assert.equal(bandForTier(7), 'expert');
    assert.equal(bandForTier(8), 'expert');
    assert.equal(bandForTier(0), null);
    assert.equal(bandForTier(9), null);
    assert.equal(bandForTier(2.5), null);
    assert.deepEqual(tiersForBand('novice'), [1, 2]);
    assert.deepEqual(tiersForBand('normal'), [3, 4, 5]);
    assert.deepEqual(tiersForBand('expert'), [6, 7, 8]);
    assert.equal(DIFFICULTY_TIERS.length, 8);
  });

  // Test 2: Novice tier API & clamping
  test('2. novice band rejects tier 3 and clamps out-of-range tier 6 back to lower bound', () => {
    assert.equal(isTierAllowed('novice', 1), true);
    assert.equal(isTierAllowed('novice', 2), true);
    assert.equal(isTierAllowed('novice', 3), false);
    assert.equal(isTierAllowed('novice', 6), false);
    assert.equal(clampTierToBand(6, 'novice'), SEASON_TUNING.defaultTierByBand.novice);

    const dec15 = new Date('2026-12-15T04:00:00Z');
    setClockForTest(() => dec15);
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();
    useGameStore.getState().selectSeasonBand('novice', dec15);
    const accepted = useGameStore.getState().selectDifficultyTier(6);
    assert.equal(accepted, false);
    assert.equal(useGameStore.getState().selectedDifficultyTier, 1);
    assert.equal(useGameStore.getState().season.selectedTier, 1);
  });

  // Test 3: Monthly season lock enforcement
  test('3. locking normal band prevents any band switch within the same month', () => {
    const dec10 = new Date('2026-12-10T04:00:00Z');
    const dec31 = new Date('2026-12-31T15:00:00Z'); // 2026-12-31 23:00 Asia/Taipei
    setClockForTest(() => dec10);
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();

    assert.equal(useGameStore.getState().selectSeasonBand('normal', dec10), true);
    assert.equal(useGameStore.getState().season.band, 'normal');
    assert.ok(useGameStore.getState().season.bandLockedAt);

    // Attempt switching to expert or novice within same month -> rejected
    setClockForTest(() => dec31);
    assert.equal(useGameStore.getState().selectSeasonBand('expert', dec31), false);
    assert.equal(useGameStore.getState().selectSeasonBand('novice', dec31), false);
    assert.equal(useGameStore.getState().season.band, 'normal');
  });

  // Test 4: Cross-month settlement & idempotency
  test('4. cross-month rollover archives 2026-12 into lastSeasonSummary, resets stats, and is idempotent', () => {
    const dec20 = new Date('2026-12-20T04:00:00Z');
    const jan01 = new Date('2027-01-01T00:05:00+08:00');
    let season = createInitialSeasonState(dec20);
    season = lockSeasonBand(season, 'normal', dec20).season;
    season = recordSeasonRunStart(season);
    season = recordSeasonDaySettle(season, { day: 1, won: true, stageScore: 880, tierAtDayStart: 3 });

    const r1 = ensureSeasonCurrent(season, jan01);
    assert.equal(r1.changed, true);
    assert.ok(r1.settledSummary);
    assert.equal(r1.settledSummary!.seasonId, '2026-12');
    assert.equal(r1.settledSummary!.band, 'normal');
    assert.equal(r1.settledSummary!.stats.daysCleared, 1);
    assert.equal(r1.settledSummary!.stats.bestScoreByTier[3], 880);
    assert.equal(r1.season.seasonId, '2027-01');
    assert.equal(r1.season.band, null);
    assert.equal(r1.season.bandLockedAt, null);
    assert.equal(r1.season.seasonStats.daysCleared, 0);
    assert.equal(r1.season.seasonStats.runsPlayed, 0);
    assert.deepEqual(r1.season.seasonStats.bestScoreByTier, {});

    // Idempotent second call in same month does NOT overwrite summary or re-settle
    const r2 = ensureSeasonCurrent(r1.season, new Date('2027-01-02T10:00:00+08:00'));
    assert.equal(r2.settledSummary, null);
    assert.deepEqual(r2.season.lastSeasonSummary, r1.season.lastSeasonSummary);
  });

  // Test 5: Skip-season (2026-10 -> 2027-01) produces ONLY one summary for 2026-10
  test('5. skipping multiple months settles only stored 2026-10 season with no empty intermediate summaries', () => {
    const oct12 = new Date('2026-10-12T04:00:00Z');
    const jan05 = new Date('2027-01-05T04:00:00Z');
    let season = createInitialSeasonState(oct12);
    season = lockSeasonBand(season, 'expert', oct12).season;
    season = recordSeasonRunStart(season);
    season = recordSeasonDaySettle(season, { day: 2, won: true, stageScore: 3200, tierAtDayStart: 6 });

    const res = ensureSeasonCurrent(season, jan05);
    assert.equal(res.season.seasonId, '2027-01');
    assert.equal(res.season.band, null);
    assert.ok(res.settledSummary);
    assert.equal(res.settledSummary!.seasonId, '2026-10');
    assert.equal(res.settledSummary!.band, 'expert');
    assert.equal(res.season.lastSeasonSummary?.seasonId, '2026-10');
  });

  // Test 6: Clock rollback guard
  test('6. clock rollback from 2027-01 expert to 2026-12-15 does NOT settle or unlock band', () => {
    const jan10 = new Date('2027-01-10T04:00:00Z');
    const rollbackDec = new Date('2026-12-15T04:00:00Z');
    let season = createInitialSeasonState(jan10);
    season = lockSeasonBand(season, 'expert', jan10).season;

    const res = ensureSeasonCurrent(season, rollbackDec);
    assert.equal(res.settledSummary, null);
    assert.equal(res.season.seasonId, '2027-01');
    assert.equal(res.season.band, 'expert');
    assert.equal(res.season.lastSeenAt, jan10.toISOString());
  });

  // Test 7: In-progress cross-month credits OLD season before settling after day ends
  test('7. in-progress day crossing month credits old season bestScoreByTier and settles after day ends', () => {
    const dec31 = new Date('2026-12-31T23:50:00+08:00');
    const jan01 = new Date('2027-01-01T00:10:00+08:00');
    setClockForTest(() => dec31);
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();
    useGameStore.getState().selectSeasonBand('normal', dec31);
    useGameStore.getState().selectDifficultyTier(4);
    useGameStore.getState().selectLicenseAndStart('license_shaker');
    useGameStore.getState().skipDialogue();

    assert.equal(useGameStore.getState().bandAtDayStart, 'normal');
    assert.equal(useGameStore.getState().tierAtDayStart, 4);
    assert.equal(useGameStore.getState().season.seasonId, '2026-12');

    // Midnight crosses to 2027-01 while day is in progress -> must NOT interrupt board
    setClockForTest(() => jan01);
    const midRoll = useGameStore.getState().ensureSeasonRollover(jan01, { isDayInProgress: true });
    assert.equal(midRoll, false);
    assert.equal(useGameStore.getState().showSeasonSummary, false);
    assert.equal(useGameStore.getState().season.seasonId, '2026-12');

    // Finish the day with score 1500 -> credits OLD season's bestScoreByTier[4]
    useGameStore.setState({ stageScore: 1500 });
    const patch = buildSettlementPatch(useGameStore.getState(), true);
    useGameStore.setState(patch);
    assert.equal(useGameStore.getState().season.seasonStats.bestScoreByTier[4], 1500);

    // Closing settlement (proceedToShop) now triggers season rollover & shows SeasonSummaryModal
    useGameStore.getState().proceedToShop();
    const afterClose = useGameStore.getState();
    assert.equal(afterClose.showSeasonSummary, true);
    assert.equal(afterClose.season.seasonId, '2027-01');
    assert.equal(afterClose.season.band, null);
    assert.equal(afterClose.season.lastSeasonSummary?.seasonId, '2026-12');
    assert.equal(afterClose.season.lastSeasonSummary?.stats.bestScoreByTier[4], 1500);
    // New season stats must NOT contain the old day's score
    assert.deepEqual(afterClose.season.seasonStats.bestScoreByTier, {});
  });

  // Test 8: Legacy save migration (v2 Phase 1 & v1 starterId) -> band=null, in-progress day intact
  test('8. legacy v1 & v2 saves migrate with band=null while preserving license and ongoing day', () => {
    const now = new Date('2026-12-15T12:00:00+08:00');
    setClockForTest(() => now);
    fakeWindow.localStorage.clear();
    fakeWindow.localStorage.setItem(
      META_RETENTION_KEY,
      JSON.stringify({
        unlockedDifficultyTier: 4,
        selectedDifficultyTier: 4,
        gachaTickets: 5,
        ownedCosmeticIds: ['hat_1'],
        characterLoadouts: {},
        shopRenovations: {},
      })
    );
    const meta = loadMetaRetention(now);
    assert.equal(meta.season.band, null);
    assert.equal(meta.season.seasonId, '2026-12');
    assert.equal(meta.season.selectedTier, 4); // kept as recommendation hint
    assert.equal(recommendBandForPlayer({ savedTier: meta.season.selectedTier }), 'normal');

    const legacyV2: ActiveRunSnapshot = {
      schemaVersion: 2,
      prngState: createPrng('legacy-v2'),
      day: 3,
      starterId: 'starter_boba_king',
      licenseId: 'license_blackmarket',
      offeredLicenseIds: ['license_blackmarket'],
      board: [],
      rows: 5,
      cols: 6,
      jokers: ['joker_1'],
      stepsLeft: 10,
      stageScore: 550,
      targetScore: 1200,
      shopGold: 22,
      orders: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 30,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: ['board_grid', 'orders_3slot'],
      phase: 'IDLE',
      updatedAt: now.getTime(),
    };
    const m2 = migrateRunSnapshot(legacyV2, now);
    assert.ok(m2);
    assert.equal(m2!.schemaVersion, CURRENT_RUN_SCHEMA_VERSION);
    assert.equal(m2!.licenseId, 'license_blackmarket');
    assert.equal(m2!.bandAtDayStart, null);
    assert.equal(m2!.day, 3);
    assert.equal(m2!.stageScore, 550);

    // v1 starterId snapshot migrates all the way to v3
    const legacyV1 = { ...legacyV2, schemaVersion: 1, licenseId: undefined, starterId: 'starter_chill_mart' };
    const m1 = migrateRunSnapshot(legacyV1, now);
    assert.ok(m1);
    assert.equal(m1!.schemaVersion, CURRENT_RUN_SCHEMA_VERSION);
    assert.equal(m1!.licenseId, 'license_emptytable');
    assert.equal(m1!.bandAtDayStart, null);

    // Ongoing legacy day resumes without interrupting with SeasonSelectModal
    fakeWindow.localStorage.setItem(STORAGE_KEY, JSON.stringify(legacyV2));
    useGameStore.setState({ phase: 'TITLE_LOCKED', showSeasonSelect: false, showStarterSelect: false });
    useGameStore.getState().hydrateFromStorage();
    useGameStore.getState().unlockShutter();
    assert.equal(useGameStore.getState().showSeasonSelect, false);
    assert.equal(useGameStore.getState().day, 3);
    assert.equal(useGameStore.getState().licenseId, 'license_blackmarket');
  });

  // Test 9: Migration idempotency & out-of-range selectedTier clamping without crash
  test('9. migration is idempotent and corrupted out-of-range selectedTier clamps to band lower bound', () => {
    const now = new Date('2026-12-15T12:00:00+08:00');
    const rawV2 = {
      schemaVersion: 2,
      prngState: createPrng('idem'),
      day: 2,
      starterId: 'starter_boba_king',
      licenseId: 'license_shaker',
      board: [],
      rows: 5,
      cols: 6,
      jokers: [],
      stepsLeft: 12,
      stageScore: 100,
      targetScore: 600,
      shopGold: 5,
      orders: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: ['board_grid'],
      phase: 'IDLE',
      updatedAt: now.getTime(),
    };
    const once = migrateRunSnapshot(rawV2, now);
    const twice = migrateRunSnapshot(once, now);
    assert.deepEqual(twice, once);

    const metaOnce = migrateLegacySeason({ rawSeason: undefined, legacySelectedTier: 2, now });
    const metaTwice = migrateLegacySeason({ rawSeason: metaOnce, legacySelectedTier: 2, now });
    assert.deepEqual(metaTwice, metaOnce);

    // Corrupted save: novice band with selectedTier = 8 -> clamps to lower bound (1)
    const badSeason = normalizeSeasonState(
      {
        seasonId: '2026-12',
        band: 'novice',
        bandLockedAt: now.toISOString(),
        selectedTier: 8,
        seasonStats: { daysCleared: 1, bestScoreByTier: {}, runsPlayed: 1 },
        lastSeasonSummary: null,
        lastSeenAt: now.toISOString(),
      },
      now
    );
    assert.ok(badSeason);
    assert.equal(badSeason!.selectedTier, 1);
  });

  // Test 10: restartRun does NOT reset season band or seasonStats
  test('10. restartRun + license redraw preserves locked season band and seasonStats', () => {
    const dec15 = new Date('2026-12-15T12:00:00+08:00');
    setClockForTest(() => dec15);
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();
    useGameStore.getState().selectSeasonBand('expert', dec15);
    useGameStore.getState().selectLicenseAndStart('license_shaker');
    useGameStore.getState().skipDialogue();

    const runsBefore = useGameStore.getState().season.seasonStats.runsPlayed;
    assert.equal(runsBefore, 1);

    useGameStore.getState().restartRun();
    const after = useGameStore.getState();
    assert.equal(after.season.band, 'expert');
    assert.equal(after.season.seasonStats.runsPlayed, 1);
    assert.equal(after.showStarterSelect, true);
    assert.equal(after.showSeasonSelect, false);
  });

  // Test 11: Feature gate AND with stages.ts day flags
  test('11. featureGate AND with day flags: D1 normal blocks smallErrand; novice disables weekendRanked', () => {
    assert.equal(featureGate('novice', 'weekendRanked'), false);
    assert.equal(featureGate('normal', 'weekendRanked'), true);
    assert.equal(featureGate('expert', 'weekendRanked'), true);
    assert.equal(featureGate('normal', 'smallErrand'), true);
    // Day 1 stage rule still blocks errands even when normal band enables smallErrand (AND)
    assert.equal(
      shouldGenerateBountyErrand({
        day: 1,
        bountyRefreshCount: 1,
        licenseId: 'license_shaker',
        band: 'normal',
      }),
      false
    );
    assert.equal(
      shouldGenerateBountyErrand({
        day: 2,
        bountyRefreshCount: 1,
        licenseId: 'license_shaker',
        band: 'normal',
      }),
      true
    );
  });

  // Test 12: SeasonStats deduplicates daysCleared and keeps max bestScoreByTier
  test('12. clearing same Day twice increments daysCleared once; bestScoreByTier tracks max by tierAtDayStart', () => {
    const now = new Date('2026-12-15T12:00:00+08:00');
    let season = createInitialSeasonState(now);
    season = lockSeasonBand(season, 'normal', now).season;
    season = recordSeasonDaySettle(season, { day: 2, won: true, stageScore: 900, tierAtDayStart: 3 });
    season = recordSeasonDaySettle(season, { day: 2, won: true, stageScore: 700, tierAtDayStart: 3 });
    season = recordSeasonDaySettle(season, { day: 2, won: true, stageScore: 1400, tierAtDayStart: 4 });
    season = recordSeasonDaySettle(season, { day: 3, won: false, stageScore: 1600, tierAtDayStart: 3 });

    assert.equal(season.seasonStats.daysCleared, 1); // Day 2 only counted once; Day 3 lost
    assert.equal(season.seasonStats.bestScoreByTier[3], 1600);
    assert.equal(season.seasonStats.bestScoreByTier[4], 1400);
  });

  // Test 13: Weekend detection in Asia/Taipei including UTC boundary
  test('13. isWeekend uses Asia/Taipei timezone accurately across UTC midnight boundaries', () => {
    // 2026-12-11T16:30:00Z == 2026-12-12 00:30 Asia/Taipei (Saturday!)
    assert.equal(isWeekend(new Date('2026-12-11T16:30:00Z')), true);
    // 2026-12-11T15:30:00Z == 2026-12-11 23:30 Asia/Taipei (Friday!)
    assert.equal(isWeekend(new Date('2026-12-11T15:30:00Z')), false);
    // 2026-12-13T15:30:00Z == 2026-12-13 23:30 Asia/Taipei (Sunday!)
    assert.equal(isWeekend(new Date('2026-12-13T15:30:00Z')), true);
    // 2026-12-13T16:05:00Z == 2026-12-14 00:05 Asia/Taipei (Monday!)
    assert.equal(isWeekend(new Date('2026-12-13T16:05:00Z')), false);
    assert.equal(currentSeasonId(new Date('2026-12-31T16:05:00Z')), '2027-01');
  });

  // Test 14: Unselected band blocks starting a new day; new player flow is band -> license -> D1 with no premature save
  test('14. band=null blocks startNewRun; new player flow is unlockShutter -> band -> license -> D1', () => {
    const now = new Date('2026-12-15T12:00:00+08:00');
    setClockForTest(() => now);
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();

    useGameStore.getState().unlockShutter();
    assert.equal(useGameStore.getState().showSeasonSelect, true);
    assert.equal(useGameStore.getState().showStarterSelect, false);
    assert.equal(fakeWindow.localStorage.getItem(STORAGE_KEY), null);

    // Attempting startNewRun while band is null -> blocked
    useGameStore.getState().startNewRun('starter_boba_king', 1, 'license_shaker');
    assert.equal(useGameStore.getState().showSeasonSelect, true);
    assert.equal(fakeWindow.localStorage.getItem(STORAGE_KEY), null);

    // Lock novice band -> proceeds to license draft (first-run fixed 3 cards), still no activeRun snapshot
    useGameStore.getState().selectSeasonBand('novice', now);
    assert.equal(useGameStore.getState().showSeasonSelect, false);
    assert.equal(useGameStore.getState().showStarterSelect, true);
    assert.deepEqual(useGameStore.getState().offeredLicenseIds, [...FIRST_RUN_TUTORIAL_LICENSE_IDS]);
    assert.equal(fakeWindow.localStorage.getItem(STORAGE_KEY), null);

    // Pick license -> D1 starts
    useGameStore.getState().selectLicenseAndStart('license_shaker');
    useGameStore.getState().skipDialogue();
    assert.equal(useGameStore.getState().day, 1);
    assert.ok(fakeWindow.localStorage.getItem(STORAGE_KEY));
  });

  // Test 15: Public helpers (ledgerKey, businessDaysInSeason, daysRemainingInSeason) & worldview copy <= 35 chars
  test('15. ledgerKey, businessDaysInSeason, daysRemainingInSeason, and all copy <= 35 chars', () => {
    assert.equal(ledgerKey('2026-12', 'normal'), '2026-12:normal');
    assert.equal(businessDaysInSeason('2026-12'), 23); // Dec 2026 has 23 weekdays
    assert.equal(daysRemainingInSeason(new Date('2026-12-31T10:00:00+08:00')), 1);
    assert.equal(daysRemainingInSeason(new Date('2026-12-01T10:00:00+08:00')), 31);

    for (const b of DIFFICULTY_BANDS) {
      assert.ok(b.tagline.length <= 35, `${b.id} tagline > 35`);
      assert.ok(b.flavorText.length <= 35, `${b.id} flavorText > 35`);
      assert.ok(b.lockNotice.length <= 35, `${b.id} lockNotice > 35`);
    }
    assert.ok(SEASON_COPY.modalSubtitle.length <= 35);
    assert.ok(SEASON_COPY.separatePoolNotice.length <= 35);
    assert.ok(SEASON_COPY.confirmWarning.length <= 35);
    for (const line of SEASON_COPY.summaryClosingLines) {
      assert.ok(line.length <= 35, `summaryClosingLine > 35: ${line}`);
    }
  });

  console.log(`✅ All ${passed} Spec v2 season & difficulty band tests passed!`);
}

runTests().catch((err) => {
  console.error('❌ Season & difficulty band tests failed:', err);
  process.exit(1);
});
