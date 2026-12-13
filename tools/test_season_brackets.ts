import assert from 'node:assert/strict';
import {
  DIFFICULTY_BRACKETS,
  DIFFICULTY_TIERS,
  NOVICE_TUTORIAL_LICENSE_ID,
  NOVICE_TUTORIAL_LICENSE_META,
  STAGES_BY_DAY,
  getBracketFeatureFlags,
  getDifficultyTier,
  resolveLicenseModifiers,
} from '../src/data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  canSwitchBracket,
  clampTierToBracket,
  createPrng,
  createSeasonRecord,
  generateOrderForSlot,
  generateOrdersForStage,
  getAllowedTiersForBracket,
  getSeasonWindow,
  getWeekendStatus,
  isSeasonActive,
  migrateLegacySeason,
  migrateRunSnapshot,
  shouldGenerateBountyErrand,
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
  const { META_RETENTION_KEY, STORAGE_KEY, loadMetaRetention } = await import(
    '../src/store/storeHelpers'
  );

  let passed = 0;
  const test = (name: string, fn: () => void) => {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  };

  console.log('🧪 Running Difficulty Brackets & Monthly Season Framework tests...');

  // 1. Catalog & worldview copy rules (<= 35 chars, 3 brackets mapping 1-2, 3-5, 6-8)
  test('3 brackets map 1-2 / 3-5 / 6-8 and all copy obeys <= 35 chars rule', () => {
    assert.equal(DIFFICULTY_BRACKETS.length, 3);
    const byId = Object.fromEntries(DIFFICULTY_BRACKETS.map((b) => [b.id, b]));
    assert.deepEqual([byId.novice.minTier, byId.novice.maxTier], [1, 2]);
    assert.deepEqual([byId.normal.minTier, byId.normal.maxTier], [3, 5]);
    assert.deepEqual([byId.elite.minTier, byId.elite.maxTier], [6, 8]);

    for (const b of DIFFICULTY_BRACKETS) {
      assert.ok(b.description.length <= 35, `${b.id} description > 35 chars (${b.description.length})`);
      assert.ok(b.flavorText.length <= 35, `${b.id} flavorText > 35 chars (${b.flavorText.length})`);
    }
    assert.ok(NOVICE_TUTORIAL_LICENSE_META.description.length <= 35);
    assert.ok(NOVICE_TUTORIAL_LICENSE_META.costDescription.length <= 35);
    assert.ok(getWeekendStatus(new Date(2026, 11, 12)).notice.length <= 35);
    assert.ok(getWeekendStatus(new Date(2026, 11, 14)).notice.length <= 35);
  });

  // 2. Monthly season locking & re-selection after month rollover
  test('season locks bracket within same month and unlocks for re-selection next month', () => {
    const decMid = new Date(2026, 11, 15, 12, 0, 0); // 2026-12-15
    const decEnd = new Date(2026, 11, 31, 23, 59, 0); // 2026-12-31
    const janStart = new Date(2027, 0, 1, 0, 1, 0); // 2027-01-01

    const winDec = getSeasonWindow(decMid);
    assert.equal(winDec.seasonId, '2026-12');
    assert.equal(winDec.daysRemaining, 17);

    const rec = createSeasonRecord('novice', decMid);
    assert.equal(rec.seasonId, '2026-12');
    assert.equal(rec.bracketId, 'novice');
    assert.deepEqual(rec.tierRange, [1, 2]);
    assert.equal(rec.selectedTier, 1);

    assert.equal(isSeasonActive(rec, decMid), true);
    assert.equal(canSwitchBracket(rec, decEnd), false);
    assert.equal(isSeasonActive(rec, janStart), false);
    assert.equal(canSwitchBracket(rec, janStart), true);

    // Store enforcement: locked in Dec, unlocked in Jan
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();
    const ok1 = useGameStore.getState().selectSeasonBracket('novice', decMid);
    assert.equal(ok1, true);
    assert.equal(useGameStore.getState().difficultyBracket, 'novice');

    // Attempt to switch mid-season -> rejected
    const blocked = useGameStore.getState().selectSeasonBracket('elite', decEnd);
    assert.equal(blocked, false);
    assert.equal(useGameStore.getState().difficultyBracket, 'novice');

    // Next month arrives -> re-selection succeeds
    const ok2 = useGameStore.getState().selectSeasonBracket('elite', janStart);
    assert.equal(ok2, true);
    assert.equal(useGameStore.getState().difficultyBracket, 'elite');
    assert.equal(useGameStore.getState().season?.seasonId, '2027-01');
    assert.deepEqual(useGameStore.getState().season?.tierRange, [6, 8]);
  });

  // 3. Tier range restriction & Day/Difficulty independence
  test('tier selection clamps strictly to bracket range and applies difficultyTiers modifiers on any day', () => {
    assert.equal(clampTierToBracket(5, 'novice'), 2);
    assert.equal(clampTierToBracket(0, 'novice'), 1);
    assert.equal(clampTierToBracket(1, 'normal'), 3);
    assert.equal(clampTierToBracket(8, 'normal'), 5);
    assert.equal(clampTierToBracket(3, 'elite'), 6);
    assert.equal(clampTierToBracket(8, 'elite'), 8);

    assert.deepEqual(
      getAllowedTiersForBracket('novice').map((t) => t.tier),
      [1, 2]
    );
    assert.deepEqual(
      getAllowedTiersForBracket('normal').map((t) => t.tier),
      [3, 4, 5]
    );
    assert.deepEqual(
      getAllowedTiersForBracket('elite').map((t) => t.tier),
      [6, 7, 8]
    );

    // Same Day 1 played with Elite T6 vs T8 applies DIFFICULTY_TIERS targetScoreMult & stepModifier
    const now = new Date(2026, 11, 15, 10, 0, 0);
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();
    useGameStore.getState().selectSeasonBracket('elite', now);

    // Out-of-range tier 1 clamps to 6
    useGameStore.getState().selectDifficultyTier(1);
    assert.equal(useGameStore.getState().selectedDifficultyTier, 6);
    useGameStore.getState().startNewRun('starter_boba_king', 1, 'license_shaker');
    const stage1 = STAGES_BY_DAY[1];
    const t6 = getDifficultyTier(6);
    assert.equal(useGameStore.getState().targetScore, Math.round(stage1.targetScore * t6.targetScoreMult));
    assert.equal(useGameStore.getState().stepsLeft, Math.max(1, stage1.maxSteps + t6.stepModifier));

    // Switch to T8 on same Day 1
    useGameStore.getState().selectDifficultyTier(8);
    assert.equal(useGameStore.getState().selectedDifficultyTier, 8);
    useGameStore.getState().startNewRun('starter_boba_king', 1, 'license_shaker');
    const t8 = getDifficultyTier(8);
    assert.equal(useGameStore.getState().targetScore, Math.round(stage1.targetScore * t8.targetScoreMult));
    assert.equal(useGameStore.getState().stepsLeft, Math.max(1, stage1.maxSteps + t8.stepModifier));
    assert.ok(t8.targetScoreMult > t6.targetScoreMult);
    assert.equal(DIFFICULTY_TIERS.length, 8);
  });

  // 4. Novice bracket feature flags: no ice spread, no rush, no errands, fixed no-cost tutorial license
  test('novice bracket disables ice spread, rush orders, bounty errands, and uses no-cost tutorial license', () => {
    const noviceFlags = getBracketFeatureFlags('novice');
    assert.equal(noviceFlags.iceSpreadEnabled, false);
    assert.equal(noviceFlags.rushOrdersEnabled, false);
    assert.equal(noviceFlags.bountyErrandsEnabled, false);
    assert.equal(noviceFlags.fixedNoCostTutorialLicense, true);

    // 4a. No rush orders across 50 generated Day 3 stages
    let prng = createPrng('novice-no-rush');
    for (let i = 0; i < 50; i++) {
      const res = generateOrdersForStage({
        day: 3,
        activeSpawners: ['spawner_tea', 'spawner_alchemy'],
        prng,
        licenseId: NOVICE_TUTORIAL_LICENSE_ID,
        bracketId: 'novice',
      });
      prng = res.nextPrng;
      for (const ord of res.orders) {
        assert.equal(ord.rushStepsLeft, undefined, 'Novice must never spawn rush orders');
        assert.equal(ord.rushMult, undefined, 'Novice must never spawn rush mult');
      }
    }

    // 4b. No bounty errands on Day 2+ odd refreshes
    assert.equal(
      shouldGenerateBountyErrand({
        day: 3,
        bountyRefreshCount: 1,
        licenseId: NOVICE_TUTORIAL_LICENSE_ID,
        bracketId: 'novice',
      }),
      false
    );
    const bountySlot = generateOrderForSlot({
      slotType: 'bounty',
      day: 3,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng: createPrng('novice-no-errand'),
      bountyRefreshCount: 1,
      licenseId: NOVICE_TUTORIAL_LICENSE_ID,
      bracketId: 'novice',
    });
    assert.equal(bountySlot.order.errand, undefined);

    // 4c. Fixed tutorial license has zero cost (no forceBreakComboOnSpawnerTap, no step/target penalty)
    const noviceMods = resolveLicenseModifiers(NOVICE_TUTORIAL_LICENSE_ID, 'starter_boba_king', 'novice');
    assert.equal(Boolean(noviceMods.forceBreakComboOnSpawnerTap), false);
    assert.equal(noviceMods.stageStepsMultiplier, undefined);
    assert.equal(noviceMods.stageTargetScoreMultiplier, undefined);

    // 4d. Ice does NOT count down or spread on spawner tap in novice mode
    const now = new Date(2026, 11, 15, 10, 0, 0);
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();
    useGameStore.getState().selectSeasonBracket('novice', now);
    // Novice immediately starts Day 1 without showing StarterSelectModal
    assert.equal(useGameStore.getState().showStarterSelect, false);
    assert.equal(useGameStore.getState().licenseId, NOVICE_TUTORIAL_LICENSE_ID);

    useGameStore.getState().startNewRun('starter_boba_king', 3, NOVICE_TUTORIAL_LICENSE_ID);
    useGameStore.setState({ phase: 'IDLE', activeEpisode: null, activeDayGuideDay: null });
    useGameStore.getState().debugSetObstacle(2, 2, 'ICE', 1);

    // Find spawner_tea and tap it 3 times
    let spawnerCoord: { row: number; col: number } | null = null;
    for (const row of useGameStore.getState().board) {
      for (const cell of row) {
        if (cell.itemId === 'spawner_tea') {
          spawnerCoord = { row: cell.row, col: cell.col };
        }
      }
    }
    assert.ok(spawnerCoord, 'spawner_tea should exist on Day 3');
    const iceCountBefore = useGameStore
      .getState()
      .board.flat()
      .filter((c) => c.obstacle === 'ICE').length;

    useGameStore.getState().tapCell(spawnerCoord!.row, spawnerCoord!.col);
    useGameStore.getState().tapCell(spawnerCoord!.row, spawnerCoord!.col);

    const afterBoard = useGameStore.getState().board;
    const iceCountAfter = afterBoard.flat().filter((c) => c.obstacle === 'ICE').length;
    assert.equal(afterBoard[2][2].iceCountdown, 1, 'Novice ice countdown must not decrement');
    assert.equal(iceCountAfter, iceCountBefore, 'Novice ice must not spread');
    assert.equal(useGameStore.getState().iceSpreadAnim, null);
  });

  // 5. Normal bracket keeps full systems enabled
  test('normal bracket keeps ice spread, rush orders, and bounty errands enabled', () => {
    const normalFlags = getBracketFeatureFlags('normal');
    assert.equal(normalFlags.iceSpreadEnabled, true);
    assert.equal(normalFlags.rushOrdersEnabled, true);
    assert.equal(normalFlags.bountyErrandsEnabled, true);
    assert.equal(normalFlags.fixedNoCostTutorialLicense, false);

    assert.equal(
      shouldGenerateBountyErrand({
        day: 3,
        bountyRefreshCount: 1,
        licenseId: 'license_shaker',
        bracketId: 'normal',
      }),
      true
    );

    let sawRush = false;
    let prng = createPrng('normal-rush-check');
    for (let i = 0; i < 30; i++) {
      const res = generateOrdersForStage({
        day: 3,
        activeSpawners: ['spawner_tea', 'spawner_alchemy'],
        prng,
        licenseId: 'license_shaker',
        bracketId: 'normal',
      });
      prng = res.nextPrng;
      if (res.orders.some((o) => o.rushStepsLeft !== undefined)) {
        sawRush = true;
        break;
      }
    }
    assert.equal(sawRush, true, 'Normal bracket should generate rush orders on Day 3');
  });

  // 6. Real-calendar weekend detection (Sat=6, Sun=0 => weekend; Mon-Fri => weekday)
  test('real-calendar weekend detection accurately classifies all 7 days of the week', () => {
    // 2026-12-12 is Saturday, 2026-12-13 is Sunday, 2026-12-14..18 are Mon..Fri
    const sat = getWeekendStatus(new Date(2026, 11, 12, 10, 0, 0));
    assert.equal(sat.isWeekend, true);
    assert.equal(sat.dayOfWeek, 6);
    assert.equal(sat.dayLabel, '週六');

    const sun = getWeekendStatus(new Date(2026, 11, 13, 18, 30, 0));
    assert.equal(sun.isWeekend, true);
    assert.equal(sun.dayOfWeek, 0);
    assert.equal(sun.dayLabel, '週日');

    for (let dayNum = 14; dayNum <= 18; dayNum++) {
      const wd = getWeekendStatus(new Date(2026, 11, dayNum, 9, 0, 0));
      assert.equal(wd.isWeekend, false, `2026-12-${dayNum} should be a weekday`);
    }
  });

  // 7. Legacy save migration: no season/bracket defaults to 'normal' without breaking active run
  test('legacy meta and v1/v2 run snapshots migrate to normal bracket without breaking ongoing run', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);

    // 7a. Pure helper migration
    const migratedMetaSeason = migrateLegacySeason({
      rawSeason: undefined,
      hasLegacyData: true,
      legacySelectedTier: 1,
      now,
    });
    assert.ok(migratedMetaSeason);
    assert.equal(migratedMetaSeason!.bracketId, 'normal');
    assert.equal(migratedMetaSeason!.selectedTier, 3);
    assert.deepEqual(migratedMetaSeason!.tierRange, [3, 5]);

    // Brand new player (no legacy data) gets null season so SeasonSelectModal opens
    const freshSeason = migrateLegacySeason({
      rawSeason: undefined,
      hasLegacyData: false,
      now,
    });
    assert.equal(freshSeason, null);

    // 7b. Legacy localStorage meta + v2 active run snapshot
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
    const loadedMeta = loadMetaRetention(now);
    assert.ok(loadedMeta.season);
    assert.equal(loadedMeta.season!.bracketId, 'normal');
    assert.equal(loadedMeta.selectedDifficultyTier, 4);
    assert.equal(loadedMeta.gachaTickets, 5);

    const legacyV2Snap: ActiveRunSnapshot = {
      schemaVersion: 2,
      prngState: createPrng('legacy-v2-run'),
      day: 4,
      starterId: 'starter_boba_king',
      licenseId: 'license_shaker',
      offeredLicenseIds: ['license_shaker'],
      board: [],
      rows: 5,
      cols: 6,
      jokers: ['joker_1'],
      stepsLeft: 9,
      stageScore: 420,
      targetScore: 1000,
      shopGold: 35,
      orders: [],
      recipeLevels: { tea: 2, alchemy: 1 },
      feverCharge: 40,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: ['board_grid', 'orders_3slot'],
      phase: 'IDLE',
      updatedAt: now.getTime(),
    };

    const migratedSnap = migrateRunSnapshot(legacyV2Snap, now);
    assert.ok(migratedSnap);
    assert.equal(migratedSnap!.schemaVersion, CURRENT_RUN_SCHEMA_VERSION);
    assert.equal(migratedSnap!.difficultyBracket, 'normal');
    assert.equal(migratedSnap!.difficultyTier, 3);
    assert.equal(migratedSnap!.seasonId, '2026-12');
    // Ongoing run progress is preserved intact
    assert.equal(migratedSnap!.day, 4);
    assert.equal(migratedSnap!.stepsLeft, 9);
    assert.equal(migratedSnap!.stageScore, 420);
    assert.equal(migratedSnap!.shopGold, 35);
    assert.deepEqual(migratedSnap!.jokers, ['joker_1']);

    // Hydrate + unlockShutter resumes ongoing run without opening SeasonSelectModal
    fakeWindow.localStorage.setItem(STORAGE_KEY, JSON.stringify(legacyV2Snap));
    useGameStore.setState({ phase: 'TITLE_LOCKED', showSeasonSelect: false, showStarterSelect: false });
    useGameStore.getState().hydrateFromStorage();
    useGameStore.getState().unlockShutter();
    const resumed = useGameStore.getState();
    assert.equal(resumed.showSeasonSelect, false);
    assert.equal(resumed.showStarterSelect, false);
    assert.equal(resumed.difficultyBracket, 'normal');
    assert.equal(resumed.day, 4);
    assert.equal(resumed.stageScore, 420);
    assert.equal(resumed.stepsLeft, 9);
  });

  console.log(`✅ All ${passed} season & difficulty bracket tests passed!`);
}

runTests().catch((err) => {
  console.error('❌ Season & difficulty bracket tests failed:', err);
  process.exit(1);
});
