import assert from 'node:assert/strict';
import {
  FIRST_RUN_TUTORIAL_LICENSE_IDS,
  ITEMS_BY_ID,
  JOKERS_BY_ID,
  LAYOUTS_BY_ID,
  LICENSES,
  LICENSES_BY_ID,
  LICENSE_TUNING,
  STAGES_BY_DAY,
  getDifficultyTier,
  resolveLicenseModifiers,
} from '../src/data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  calculateMergeComboScore,
  calculateOrderScore,
  calculateStageSettleGold,
  createBoardFromLayout,
  createPrng,
  drawLicenseOffers,
  fulfillOrder,
  generateOrderForSlot,
  getEffectiveJokerPrice,
  getEffectiveShopRerollCost,
  initializeStageBoard,
  mergeOrSwapCells,
  migrateRunSnapshot,
  resolveSpawnerTapCombo,
  shouldForceDarkBounty,
  tapSpawner,
} from '../src/engine';
import type { ActiveRunSnapshot, BoardCell, CustomerOrder, LicenseId, StarterId } from '../src/types/board';

// Provide a minimal localStorage polyfill for Zustand store tests in Node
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
(globalThis as unknown as { document: { hidden: boolean; addEventListener: () => void; removeEventListener: () => void } }).document = {
  hidden: false,
  addEventListener: () => {},
  removeEventListener: () => {},
};

async function runTests() {
  const { useGameStore } = await import('../src/store/useGameStore');
  const { STORAGE_KEY } = await import('../src/store/storeHelpers');

  let passed = 0;
  const test = (name: string, fn: () => void) => {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  };

  console.log('🧪 Running License Deck Phase 1 unit & scenario tests...');

  // 1. Catalog & copy rules
  test('12 licenses (8 Phase 1 + 4 Phase 2) exist across 4 axes with copy <= 35 chars per sentence', () => {
    assert.equal(LICENSES.length, 12);
    const axes = new Set(LICENSES.map((l) => l.axis));
    assert.equal(axes.size, 4);
    for (const lic of LICENSES) {
      assert.ok(lic.description.length <= 35, `${lic.id} description > 35 chars`);
      assert.ok(lic.costDescription.length <= 35, `${lic.id} costDescription > 35 chars`);
    }
  });

  // 2. Stratified draw: 3 distinct axes, reproducible with same seed, excludes previous run license
  test('drawLicenseOffers guarantees 3 distinct axes, seed determinism, and previous-run exclusion', () => {
    for (let i = 0; i < 30; i++) {
      const seed = `seed-${i}`;
      const r1 = drawLicenseOffers({
        prng: createPrng(seed),
        isFirstRun: false,
        excludeLicenseId: 'license_shaker',
      });
      const r2 = drawLicenseOffers({
        prng: createPrng(seed),
        isFirstRun: false,
        excludeLicenseId: 'license_shaker',
      });
      assert.deepEqual(r1.offeredLicenseIds, r2.offeredLicenseIds);
      assert.equal(r1.offeredLicenseIds.length, 3);
      const axisSet = new Set(r1.offeredLicenseIds.map((id) => LICENSES_BY_ID[id].axis));
      assert.equal(axisSet.size, 3);
      assert.ok(!r1.offeredLicenseIds.includes('license_shaker'));
    }
  });

  // 3. First run fixed tutorial trio
  test('first run offers fixed tutorial trio (雪克/黑市/空桌)', () => {
    const res = drawLicenseOffers({
      prng: createPrng('any-seed'),
      isFirstRun: true,
    });
    assert.deepEqual(res.offeredLicenseIds, [...FIRST_RUN_TUTORIAL_LICENSE_IDS]);
  });

  // 4. Zero-overlap reroll: empty intersection with previous hand, excludes previous run license, seed-deterministic
  test('zero-overlap reroll: disjoint from previous offer, excludes previous run license, deterministic by seed', () => {
    for (const prevRunLicense of LICENSES.map((l) => l.id)) {
      for (let i = 0; i < 10; i++) {
        const seed = `reroll-${prevRunLicense}-${i}`;
        const first = drawLicenseOffers({
          prng: createPrng(seed),
          isFirstRun: false,
          excludeLicenseId: prevRunLicense,
        });
        const r1 = drawLicenseOffers({
          prng: first.prng,
          isFirstRun: false,
          excludeLicenseId: prevRunLicense,
          isReroll: true,
          previousOfferIds: first.offeredLicenseIds,
        });
        const r2 = drawLicenseOffers({
          prng: first.prng,
          isFirstRun: false,
          excludeLicenseId: prevRunLicense,
          isReroll: true,
          previousOfferIds: first.offeredLicenseIds,
        });
        assert.deepEqual(r1.offeredLicenseIds, r2.offeredLicenseIds);
        assert.equal(r1.offeredLicenseIds.length, 3);
        const axes = new Set(r1.offeredLicenseIds.map((id) => LICENSES_BY_ID[id].axis));
        assert.equal(axes.size, 3);
        const intersection = r1.offeredLicenseIds.filter((id) =>
          first.offeredLicenseIds.includes(id)
        );
        assert.deepEqual(intersection, []);
        assert.ok(!r1.offeredLicenseIds.includes(prevRunLicense));
      }
    }
  });

  // 5. Reroll allowed once & non-interactive board while open
  test('reroll works only once, has zero overlap in store, and blocks board interaction', () => {
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();
    useGameStore.getState().unlockShutter();
    assert.equal(useGameStore.getState().showSeasonSelect, true);
    useGameStore.getState().selectSeasonBand('normal');

    const s0 = useGameStore.getState();
    assert.equal(s0.showStarterSelect, true);
    assert.deepEqual(s0.offeredLicenseIds, [...FIRST_RUN_TUTORIAL_LICENSE_IDS]);
    assert.equal(s0.licenseRerollUsed, false);
    // No save snapshot written before selecting a license
    assert.equal(fakeWindow.localStorage.getItem(STORAGE_KEY), null);

    // Board must be non-interactive while license select modal is open
    const stepsBefore = s0.stepsLeft;
    s0.tapCell(0, 1);
    s0.startDragging(0, 1);
    assert.equal(useGameStore.getState().phase, 'IDLE');
    assert.equal(useGameStore.getState().stepsLeft, stepsBefore);

    useGameStore.getState().rerollOfferedLicenses();
    const s1 = useGameStore.getState();
    assert.equal(s1.licenseRerollUsed, true);
    const offerAfterFirstReroll = [...s1.offeredLicenseIds];
    assert.equal(new Set(offerAfterFirstReroll.map((id) => LICENSES_BY_ID[id].axis)).size, 3);
    assert.deepEqual(
      offerAfterFirstReroll.filter((id) => FIRST_RUN_TUTORIAL_LICENSE_IDS.includes(id)),
      []
    );
    assert.equal(fakeWindow.localStorage.getItem(STORAGE_KEY), null);

    // Second reroll is a no-op
    useGameStore.getState().rerollOfferedLicenses();
    assert.deepEqual(useGameStore.getState().offeredLicenseIds, offerAfterFirstReroll);
  });

  // 5. Save exists -> unlockShutter skips draw; restartRun redraws excluding previous pick
  test('existing save skips license draw; restartRun redraws excluding previous pick', () => {
    fakeWindow.localStorage.clear();
    useGameStore.getState().debugClearSave();
    useGameStore.getState().unlockShutter();
    useGameStore.getState().selectSeasonBand('normal');
    useGameStore.getState().selectLicenseAndStart('license_blackmarket');
    // Skip Day 1 intro dialogue so snapshot is written
    useGameStore.getState().skipDialogue();
    assert.ok(fakeWindow.localStorage.getItem(STORAGE_KEY));

    // Simulate reload with existing save
    useGameStore.setState({ phase: 'TITLE_LOCKED', showStarterSelect: false });
    useGameStore.getState().hydrateFromStorage();
    useGameStore.getState().unlockShutter();
    assert.equal(useGameStore.getState().showStarterSelect, false);
    assert.equal(useGameStore.getState().licenseId, 'license_blackmarket');

    // restartRun opens modal, clears old save, and excludes lastSelectedLicenseId
    useGameStore.getState().restartRun();
    const afterRestart = useGameStore.getState();
    assert.equal(afterRestart.showStarterSelect, true);
    assert.equal(afterRestart.licenseRerollUsed, false);
    assert.equal(fakeWindow.localStorage.getItem(STORAGE_KEY), null);
    assert.ok(!afterRestart.offeredLicenseIds.includes('license_blackmarket'));
  });

  // 6. Legacy v1 snapshot migration
  test('legacy v1 snapshots migrate all 4 starterIds to Phase 1 licenseIds', () => {
    const expectedMap: Array<[StarterId, LicenseId]> = [
      ['starter_boba_king', 'license_shaker'],
      ['starter_dark_alchemy', 'license_blackmarket'],
      ['starter_thunder_gambler', 'license_frenzy'],
      ['starter_chill_mart', 'license_emptytable'],
    ];
    for (const [legacyStarter, expectedLicense] of expectedMap) {
      const v1Snap: Partial<ActiveRunSnapshot> = {
        schemaVersion: 1,
        prngState: createPrng('legacy'),
        day: 3,
        starterId: legacyStarter,
        board: createBoardFromLayout(LAYOUTS_BY_ID.layout_broken_table).board,
        rows: 5,
        cols: 6,
        jokers: [],
        stepsLeft: 12,
        stageScore: 100,
        targetScore: 300,
        shopGold: 10,
        orders: [],
        recipeLevels: { tea: 1, alchemy: 1 },
        feverCharge: 0,
        flipTableUsed: false,
        prdByproductMisses: 0,
        prdShopRerollMisses: 0,
        unlockedUiFeatures: [],
        phase: 'IDLE',
        updatedAt: Date.now(),
      };
      const migrated = migrateRunSnapshot(v1Snap);
      assert.ok(migrated);
      assert.equal(migrated.schemaVersion, CURRENT_RUN_SCHEMA_VERSION);
      assert.equal(migrated.licenseId, expectedLicense);
      assert.deepEqual(migrated.offeredLicenseIds, [expectedLicense]);

      // Verify store can hydrate and continue playing
      fakeWindow.localStorage.setItem(STORAGE_KEY, JSON.stringify(v1Snap));
      useGameStore.getState().hydrateFromStorage();
      assert.equal(useGameStore.getState().licenseId, expectedLicense);
      assert.equal(useGameStore.getState().day, 3);
    }
  });

  // Helper clean 5x6 board
  const makeCleanBoard = (): BoardCell[][] =>
    createBoardFromLayout(LAYOUTS_BY_ID.layout_broken_table).board;

  // 7. License 1: 雪克 (Shaker)
  test('雪克: spawner tap always breaks combo (even with preserve joker); orderComboScale = 0.5', () => {
    const comboTap = resolveSpawnerTapCombo({
      currentCombo: 5,
      jokers: ['joker_magnet_shaker'], // combo_preserve_on_tap
      prng: createPrng('shaker-tap'),
      licenseId: 'license_shaker',
    });
    assert.equal(comboTap.nextComboCount, 0);
    assert.equal(comboTap.preserved, false);

    const board = makeCleanBoard();
    board[2][2].itemId = 'tea_3';
    const order: CustomerOrder = {
      id: 'ord_shaker',
      slotType: 'quick',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: 'tea_3', count: 1 }],
      bonusChips: 0,
      fulfilled: false,
    };
    const baseScore = calculateOrderScore({
      order,
      matchedCells: [board[2][2]],
      board,
      jokers: [],
      recipeLevels: { tea: 1 },
      starterId: 'starter_boba_king',
      licenseId: 'license_capital', // default orderComboScale 0.25
      stepsLeft: 10,
      isFeverActive: false,
      comboMult: 3.0,
      prng: createPrng('s1'),
    });
    const shakerScore = calculateOrderScore({
      order,
      matchedCells: [board[2][2]],
      board,
      jokers: [],
      recipeLevels: { tea: 1 },
      starterId: 'starter_boba_king',
      licenseId: 'license_shaker', // orderComboScale 0.5
      stepsLeft: 10,
      isFeverActive: false,
      comboMult: 3.0,
      prng: createPrng('s1'),
    });
    // At comboMult=3.0: default effective = 1 + 2*0.25 = 1.5; shaker effective = 1 + 2*0.5 = 2.0
    assert.ok(shakerScore.breakdown.finalScore > baseScore.breakdown.finalScore);
    assert.equal(
      Math.round(baseScore.breakdown.finalScore * (2.0 / 1.5)),
      shakerScore.breakdown.finalScore
    );
  });

  // 8. License 2: 狂熱 (Frenzy)
  test('狂熱: Fever 12s & 1.8x mult; merge itself gives 0 fever, combo milestone gives +25%', () => {
    const board = makeCleanBoard();
    board[2][1].itemId = 'tea_1';
    board[2][2].itemId = 'tea_1';

    // Non-milestone merge (combo 0 -> 1): 0 fever
    const m1 = mergeOrSwapCells({
      board,
      fromRow: 2,
      fromCol: 1,
      toRow: 2,
      toCol: 2,
      prng: createPrng('frenzy-1'),
      starterId: 'starter_thunder_gambler',
      licenseId: 'license_frenzy',
      comboCount: 0,
      feverActive: false,
    });
    assert.equal(m1.success, true);
    assert.equal(m1.feverDelta, 0);

    // Milestone merge (combo 2 -> 3): +25% fever
    const m3 = mergeOrSwapCells({
      board,
      fromRow: 2,
      fromCol: 1,
      toRow: 2,
      toCol: 2,
      prng: createPrng('frenzy-3'),
      starterId: 'starter_thunder_gambler',
      licenseId: 'license_frenzy',
      comboCount: 2,
      feverActive: false,
    });
    assert.equal(m3.feverDelta, LICENSE_TUNING.frenzy.comboMilestoneFeverCharge);

    // Fever duration 12s in store
    useGameStore.getState().selectLicenseAndStart('license_frenzy');
    useGameStore.getState().skipDialogue();
    useGameStore.setState({ feverCharge: 100, feverRemainingMs: 0 });
    useGameStore.getState().activateFever();
    assert.equal(useGameStore.getState().feverRemainingMs, 12000);

    // Fever order mult 1.8
    const order: CustomerOrder = {
      id: 'ord_frenzy',
      slotType: 'quick',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: 'tea_2', count: 1 }],
      bonusChips: 0,
      fulfilled: false,
    };
    const b2 = makeCleanBoard();
    b2[2][2].itemId = 'tea_2';
    const scoreRes = calculateOrderScore({
      order,
      matchedCells: [b2[2][2]],
      board: b2,
      jokers: [],
      recipeLevels: { tea: 1 },
      starterId: 'starter_thunder_gambler',
      licenseId: 'license_frenzy',
      stepsLeft: 10,
      isFeverActive: true,
      prng: createPrng('frenzy-score'),
    });
    assert.equal(scoreRes.breakdown.feverMult, 1.8);
  });

  // 9. License 3: 黑市 (Black Market)
  test('黑市: D1 bounty is dark cuisine, dark delivery x2, main order level +1', () => {
    assert.equal(shouldForceDarkBounty('license_blackmarket'), true);
    assert.equal(shouldForceDarkBounty('license_shaker'), false);

    const bountyRes = generateOrderForSlot({
      slotType: 'bounty',
      day: 1,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng: createPrng('bm-bounty'),
      licenseId: 'license_blackmarket',
    });
    const reqItem = ITEMS_BY_ID[bountyRes.order.requirements[0].itemId];
    assert.equal(reqItem?.line, 'dark_cuisine');

    const mainRes = generateOrderForSlot({
      slotType: 'main',
      day: 1,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng: createPrng('bm-main'),
      licenseId: 'license_blackmarket',
    });
    // Day 1 normal main is Lv.3; Black Market +1 => Lv.4
    assert.equal(ITEMS_BY_ID[mainRes.order.requirements[0].itemId]?.level, 4);

    // Dark delivery x2
    const darkItemId = bountyRes.order.requirements[0].itemId;
    const board = makeCleanBoard();
    board[2][2].itemId = darkItemId;
    const darkOrder: CustomerOrder = {
      id: 'ord_bm_dark',
      slotType: 'bounty',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: darkItemId, count: 1 }],
      bonusChips: 0,
      fulfilled: false,
    };
    const scoreRes = calculateOrderScore({
      order: darkOrder,
      matchedCells: [board[2][2]],
      board,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_dark_alchemy',
      licenseId: 'license_blackmarket',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('bm-score'),
    });
    assert.equal(scoreRes.breakdown.terrainMult, 2.0);
  });

  // 10. License 4: 毒霧 (Toxic)
  test('毒霧: 2 initial mist cells, drag purify +10% fever, normal item on mist x0.8, spreads every 5 ticks', () => {
    const built = initializeStageBoard({
      layout: LAYOUTS_BY_ID.layout_broken_table,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      starterId: 'starter_dark_alchemy',
      licenseId: 'license_toxic',
      prng: createPrng('toxic-init'),
    });
    const mistCount = built.board.flat().filter((c) => c.terrain === 'TOXIC_MIST').length;
    assert.equal(mistCount, 2);

    // Drag across toxic mist purifies it and grants +10% fever
    const board = makeCleanBoard();
    board[2][1].itemId = 'tea_1';
    board[2][2].terrain = 'TOXIC_MIST';
    board[2][2].itemId = null;
    board[2][3].itemId = null;
    const moveRes = mergeOrSwapCells({
      board,
      fromRow: 2,
      fromCol: 1,
      toRow: 2,
      toCol: 3,
      prng: createPrng('toxic-move'),
      starterId: 'starter_dark_alchemy',
      licenseId: 'license_toxic',
      feverActive: false,
    });
    assert.equal(moveRes.success, true);
    assert.equal(moveRes.board[2][2].terrain, 'NORMAL');
    assert.equal(moveRes.feverDelta, 10);

    // Normal item on TOXIC_MIST delivers at x0.8
    const b2 = makeCleanBoard();
    b2[2][2].terrain = 'TOXIC_MIST';
    b2[2][2].itemId = 'tea_2';
    const ord: CustomerOrder = {
      id: 'ord_toxic_norm',
      slotType: 'quick',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: 'tea_2', count: 1 }],
      bonusChips: 0,
      fulfilled: false,
    };
    const scoreRes = calculateOrderScore({
      order: ord,
      matchedCells: [b2[2][2]],
      board: b2,
      jokers: [],
      recipeLevels: { tea: 1 },
      starterId: 'starter_dark_alchemy',
      licenseId: 'license_toxic',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('toxic-score'),
    });
    assert.equal(scoreRes.breakdown.terrainMult, 0.8);

    // Spreads every 5 ticks in store
    useGameStore.getState().selectLicenseAndStart('license_toxic');
    useGameStore.getState().skipDialogue();
    const initMist = useGameStore
      .getState()
      .board.flat()
      .filter((c) => c.terrain === 'TOXIC_MIST').length;
    assert.equal(initMist, 2);
    const spawnerCell = useGameStore
      .getState()
      .board.flat()
      .find((c) => c.itemId === 'spawner_tea')!;
    for (let t = 0; t < 5; t++) {
      useGameStore.getState().tapCell(spawnerCell.row, spawnerCell.col);
    }
    const after5Mist = useGameStore
      .getState()
      .board.flat()
      .filter((c) => c.terrain === 'TOXIC_MIST').length;
    assert.equal(after5Mist, 3);
  });

  // 11. License 5: 空桌 (Empty Table)
  test('空桌: +0.2 mult per 4 empty cells (capped +1.0) and stage steps -20%', () => {
    useGameStore.getState().selectLicenseAndStart('license_emptytable');
    useGameStore.getState().skipDialogue();
    const expectedSteps = Math.round(STAGES_BY_DAY[1].maxSteps * 0.8);
    assert.equal(useGameStore.getState().stepsLeft, expectedSteps);

    // Layout broken table has 22 playable non-obstacle cells; put 1 item -> 21 empty => floor(21/4)=5 => +1.0 cap
    const board = makeCleanBoard();
    board[2][2].itemId = 'tea_2';
    const ord: CustomerOrder = {
      id: 'ord_empty',
      slotType: 'quick',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: 'tea_2', count: 1 }],
      bonusChips: 0,
      fulfilled: false,
    };
    const res = calculateOrderScore({
      order: ord,
      matchedCells: [board[2][2]],
      board,
      jokers: [],
      recipeLevels: { tea: 1 },
      starterId: 'starter_chill_mart',
      licenseId: 'license_emptytable',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('empty-1'),
    });
    assert.equal(res.breakdown.addedMult, 1.0);
  });

  // 12. License 6: 地形 (Terrain)
  test('地形: terrain cooldown -1 (3->2), guaranteed terrain topping even when allowToppings=false, byproduct halved', () => {
    const board = makeCleanBoard();
    board[2][1].itemId = 'tea_1';
    board[2][2].itemId = 'tea_1';
    board[2][2].terrain = 'SPIRIT_VEIN';

    const mergeRes = mergeOrSwapCells({
      board,
      fromRow: 2,
      fromCol: 1,
      toRow: 2,
      toCol: 2,
      prng: createPrng('terrain-merge'),
      starterId: 'starter_chill_mart',
      licenseId: 'license_terrain',
      allowToppings: false, // Day 1 before toppings unlock
    });
    assert.equal(mergeRes.success, true);
    assert.equal(mergeRes.board[2][2].terrainCooldown, 2);
    assert.ok(mergeRes.board[2][2].toppings?.includes('boba'));

    // Order fulfillment on terrain also sets cooldown to 2
    const b2 = makeCleanBoard();
    b2[2][2].terrain = 'SPIRIT_VEIN';
    b2[2][2].spiritInfused = true;
    b2[2][2].itemId = 'tea_2';
    const ord: CustomerOrder = {
      id: 'ord_terrain',
      slotType: 'quick',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: 'tea_2', count: 1 }],
      bonusChips: 0,
      fulfilled: false,
    };
    const fRes = fulfillOrder({
      board: b2,
      orders: [ord],
      orderId: 'ord_terrain',
      day: 1,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      jokers: [],
      recipeLevels: { tea: 1 },
      starterId: 'starter_chill_mart',
      licenseId: 'license_terrain',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('terrain-ord'),
    });
    assert.equal(fRes.board[2][2].terrainCooldown, 2);

    // Byproduct chance halved: at prdByproductMisses=5, normal guarantees 100%, terrain does NOT guarantee yet
    let normalByproducts = 0;
    let terrainByproducts = 0;
    const bTap = makeCleanBoard();
    bTap[2][2].itemId = 'spawner_tea';
    for (let i = 0; i < 60; i++) {
      const rNorm = tapSpawner({
        board: bTap,
        row: 2,
        col: 2,
        stepsLeft: 10,
        prng: createPrng(`byprod-${i}`),
        prdByproductMisses: 0,
        starterId: 'starter_boba_king',
        licenseId: 'license_shaker',
      });
      const rTerr = tapSpawner({
        board: bTap,
        row: 2,
        col: 2,
        stepsLeft: 10,
        prng: createPrng(`byprod-${i}`),
        prdByproductMisses: 0,
        starterId: 'starter_chill_mart',
        licenseId: 'license_terrain',
      });
      if (rNorm.isByproduct) normalByproducts += 1;
      if (rTerr.isByproduct) terrainByproducts += 1;
    }
    assert.ok(terrainByproducts < normalByproducts);
  });

  // 13. License 7: 操盤 (Operator)
  test('操盤: 2 free order refreshes per stage, rush mult 2.0, merge score -30%', () => {
    useGameStore.getState().selectLicenseAndStart('license_operator');
    useGameStore.getState().skipDialogue();
    assert.equal(useGameStore.getState().orderRefreshesLeft, 2);

    const firstOrderId = useGameStore.getState().orders[0].id;
    useGameStore.getState().refreshOrderSlot(firstOrderId);
    assert.equal(useGameStore.getState().orderRefreshesLeft, 1);
    assert.notEqual(useGameStore.getState().orders[0].id, firstOrderId);

    const secondOrderId = useGameStore.getState().orders[1].id;
    useGameStore.getState().refreshOrderSlot(secondOrderId);
    assert.equal(useGameStore.getState().orderRefreshesLeft, 0);

    // Third refresh is a no-op
    const thirdOrderId = useGameStore.getState().orders[2].id;
    useGameStore.getState().refreshOrderSlot(thirdOrderId);
    assert.equal(useGameStore.getState().orders[2].id, thirdOrderId);

    // Rush delivery mult 2.0
    const board = makeCleanBoard();
    board[2][2].itemId = 'tea_2';
    const rushOrd: CustomerOrder = {
      id: 'ord_rush',
      slotType: 'quick',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: 'tea_2', count: 1 }],
      bonusChips: 0,
      fulfilled: false,
      rushStepsLeft: 3,
      rushMult: 1.5,
    };
    const scoreRes = calculateOrderScore({
      order: rushOrd,
      matchedCells: [board[2][2]],
      board,
      jokers: [],
      recipeLevels: { tea: 1 },
      starterId: 'starter_boba_king',
      licenseId: 'license_operator',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('op-rush'),
    });
    assert.equal(scoreRes.breakdown.rushMult, 2.0);

    // Merge score -30%
    const normalMerge = calculateMergeComboScore({
      resultItemId: 'tea_4',
      comboCount: 2,
      licenseId: 'license_shaker',
    });
    const opMerge = calculateMergeComboScore({
      resultItemId: 'tea_4',
      comboCount: 2,
      licenseId: 'license_operator',
    });
    assert.equal(opMerge.score, Math.round(normalMerge.score * 0.7));
  });

  // 14. License 8: 資本 (Capital)
  test('資本: shop joker price -20%, free reroll, settle interest +10%, target score +10%', () => {
    const mods = resolveLicenseModifiers('license_capital');
    assert.equal(getEffectiveJokerPrice(10, mods), 8);
    assert.equal(getEffectiveShopRerollCost(0, mods), 0);
    assert.equal(getEffectiveShopRerollCost(3, mods), 0);

    const normalSettle = calculateStageSettleGold({ currentGold: 20, stepsLeft: 6 });
    const capitalSettle = calculateStageSettleGold({
      currentGold: 20,
      stepsLeft: 6,
      interestRateBonus: mods.settleGoldInterestRateBonus,
    });
    // 20 * 10% = +2 extra interest
    assert.equal(capitalSettle.interest, normalSettle.interest + 2);

    useGameStore.getState().selectLicenseAndStart('license_capital');
    useGameStore.getState().skipDialogue();
    const capitalTierMult = getDifficultyTier(
      useGameStore.getState().selectedDifficultyTier
    ).targetScoreMult;
    assert.equal(
      useGameStore.getState().targetScore,
      Math.round(STAGES_BY_DAY[1].targetScore * capitalTierMult * 1.1)
    );

    // Verify shop reroll costs 0 gold and joker costs -20% in store
    useGameStore.setState({ shopGold: 50 });
    useGameStore.getState().proceedToShop();
    const goldBeforeReroll = useGameStore.getState().shopGold;
    useGameStore.getState().rerollShop();
    assert.equal(useGameStore.getState().shopGold, goldBeforeReroll);

    const offeredJokerId = useGameStore.getState().shopOfferings[0];
    const baseCost = JOKERS_BY_ID[offeredJokerId].costGold;
    const expectedCost = getEffectiveJokerPrice(baseCost, mods);
    useGameStore.getState().buyShopJoker(offeredJokerId);
    assert.equal(useGameStore.getState().shopGold, goldBeforeReroll - expectedCost);
  });

  console.log(`✅ All ${passed} license unit & scenario tests passed!`);
}

runTests().catch((err) => {
  console.error('❌ License tests failed:', err);
  process.exit(1);
});
