import assert from 'node:assert/strict';
import {
  ALL_LICENSE_AXES,
  FIRST_RUN_TUTORIAL_LICENSE_IDS,
  ITEMS_BY_ID,
  JOKERS,
  JOKERS_BY_ID,
  LICENSES,
  LICENSES_BY_ID,
  LICENSE_TUNING,
  PHASE1_LICENSE_IDS,
  PHASE2_LICENSE_IDS,
} from '../src/data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  applyAutoMerge,
  calculateMergeComboScore,
  calculateOrderScore,
  canFulfillOrder,
  consumePendingUnlockNotices,
  consumeSpecialBrewSkill,
  countEmptyPlayableCells,
  createBoardFromLayout,
  createDefaultLicenseMeta,
  createInitialSeasonState,
  createPrng,
  drawLicenseOffers,
  ensureSeasonCurrent,
  estimateOrderScore,
  fulfillOrder,
  generateOrderForSlot,
  mergeOrSwapCells,
  migrateLicenseMeta,
  migrateRunSnapshot,
  recordLicenseMilestone,
  recycleCell,
  rollShopJokers,
  shouldForceDarkBounty,
  shouldGenerateBountyErrand,
  shouldSuppressSmallErrand,
  tickOrderRushTimers,
  triggerMergeGroupCluster,
} from '../src/engine';
import type { BoardCell, CustomerOrder, JokerDefinition, LicenseId } from '../src/types/board';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

const g = globalThis as unknown as {
  window?: {
    localStorage: Storage;
    location: { search: string };
    addEventListener: () => void;
    removeEventListener: () => void;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
  };
  document?: {
    addEventListener: () => void;
    removeEventListener: () => void;
    hidden: boolean;
  };
};
if (!g.window) {
  g.window = {
    localStorage: makeMemoryStorage(),
    location: { search: '' },
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
}
if (!g.document) {
  g.document = {
    addEventListener: () => {},
    removeEventListener: () => {},
    hidden: false,
  };
}

function makeSimpleBoard(asciiMap: string[]): BoardCell[][] {
  return createBoardFromLayout({
    id: 'test_phase2_board',
    name: 'test_phase2_board',
    asciiMap,
  }).board;
}

async function runTests() {
  const { useGameStore } = await import('../src/store/useGameStore');
  const { META_RETENTION_KEY, loadMetaRetention } = await import('../src/store/storeHelpers');

  let passed = 0;
  const test = (name: string, fn: () => void) => {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  };

  console.log('🧪 Running License Deck Phase 2 unit & integration tests...');

  // 1. 跳階邊界：combo=3 結果 +1 階；combo=4 結果 +2 階；最高階不溢出；3合1也只+1
  test('1. 跳階邊界：combo=3 正常+1階、combo=4 跳+2階、最高階不溢出、群組合併只+1', () => {
    // combo=3 -> tea_1 + tea_1 => tea_2 (no skip)
    const b3 = makeSimpleBoard(['....', '....']);
    b3[0][0].itemId = 'tea_1';
    b3[0][1].itemId = 'tea_1';
    const r3 = mergeOrSwapCells({
      board: b3,
      fromRow: 0,
      fromCol: 0,
      toRow: 0,
      toCol: 1,
      prng: createPrng('skip-c3'),
      licenseId: 'license_skip',
      comboCount: 3,
      jokers: [],
    });
    assert.equal(r3.success, true);
    assert.equal(r3.resultItemId, 'tea_2');
    assert.equal(r3.skippedLevel, false);

    // combo=4 -> tea_1 + tea_1 => tea_3 (+2 levels from material!)
    const b4 = makeSimpleBoard(['....', '....']);
    b4[0][0].itemId = 'tea_1';
    b4[0][1].itemId = 'tea_1';
    const r4 = mergeOrSwapCells({
      board: b4,
      fromRow: 0,
      fromCol: 0,
      toRow: 0,
      toCol: 1,
      prng: createPrng('skip-c4'),
      licenseId: 'license_skip',
      comboCount: 4,
      jokers: [],
    });
    assert.equal(r4.success, true);
    assert.equal(r4.resultItemId, 'tea_3');
    assert.equal(r4.skippedLevel, true);

    // Near-max level: tea_5 + tea_5 -> normalResult=tea_6 (max), skip does not overflow or create invalid itemId
    const bMax = makeSimpleBoard(['....', '....']);
    bMax[0][0].itemId = 'tea_5';
    bMax[0][1].itemId = 'tea_5';
    const rMax = mergeOrSwapCells({
      board: bMax,
      fromRow: 0,
      fromCol: 0,
      toRow: 0,
      toCol: 1,
      prng: createPrng('skip-max'),
      licenseId: 'license_skip',
      comboCount: 6,
      jokers: [],
    });
    assert.equal(rMax.success, true);
    assert.equal(rMax.resultItemId, 'tea_6');
    assert.ok(ITEMS_BY_ID[rMax.resultItemId!]);
    assert.equal(rMax.skippedLevel, false);

    // 3-to-1 group merge at combo=4 -> only +1 extra level (tea_1 -> tea_3)
    const bGroup = makeSimpleBoard(['....', '....']);
    bGroup[0][0].itemId = 'tea_1';
    bGroup[0][1].itemId = 'tea_1';
    bGroup[0][2].itemId = 'tea_1';
    const rGroup = triggerMergeGroupCluster({
      board: bGroup,
      anchorRow: 0,
      anchorCol: 0,
      prng: createPrng('skip-group'),
      licenseId: 'license_skip',
      comboCount: 4,
      jokers: [],
    });
    assert.equal(rGroup.success, true);
    assert.equal(rGroup.resultItemId, 'tea_3');
    assert.equal(rGroup.skippedLevel, true);
  });

  // 2. 跳階代價與範圍：合併分 ×0.5、交付分不受影響、黑暗合成與自動合併不跳階、跳過訂單階級不可交付
  test('2. 跳階代價與範圍：合併分 ×0.5、交付不打折、黑暗與自動合併不跳階、跳過訂單階級不可交單', () => {
    const baseMerge = calculateMergeComboScore({
      resultItemId: 'tea_3',
      comboCount: 5,
      licenseId: 'license_frenzy',
    });
    const skipMerge = calculateMergeComboScore({
      resultItemId: 'tea_3',
      comboCount: 5,
      licenseId: 'license_skip',
    });
    assert.equal(skipMerge.score, Math.max(1, Math.round(baseMerge.score * 0.5)));

    // Dark cuisine synthesis does NOT skip even at combo >= 4
    const bDark = makeSimpleBoard(['....', '....']);
    bDark[0][0].itemId = 'tea_1';
    bDark[0][1].itemId = 'alchemy_1';
    const rDark = mergeOrSwapCells({
      board: bDark,
      fromRow: 0,
      fromCol: 0,
      toRow: 0,
      toCol: 1,
      prng: createPrng('skip-dark'),
      licenseId: 'license_skip',
      comboCount: 5,
      jokers: [],
    });
    assert.equal(rDark.success, true);
    assert.equal(rDark.action, 'DARK_MERGE');
    assert.equal(rDark.resultItemId, 'dark_scalp_tea');
    assert.equal(rDark.skippedLevel, false);

    // Auto-merge does NOT skip
    const bAuto = makeSimpleBoard(['....', '....']);
    bAuto[0][0].itemId = 'tea_1';
    bAuto[0][1].itemId = 'tea_1';
    const rAuto = applyAutoMerge(bAuto, 3);
    assert.equal(rAuto.merged, true);
    assert.equal(rAuto.resultItemId, 'tea_2');

    // Skipping over order-required level (order wants tea_2, board gets tea_3) -> order cannot be fulfilled
    const bOrder = makeSimpleBoard(['....', '....']);
    bOrder[0][0].itemId = 'tea_1';
    bOrder[0][1].itemId = 'tea_1';
    const rSkipOrder = mergeOrSwapCells({
      board: bOrder,
      fromRow: 0,
      fromCol: 0,
      toRow: 0,
      toCol: 1,
      prng: createPrng('skip-order'),
      licenseId: 'license_skip',
      comboCount: 4,
      jokers: [],
    });
    assert.equal(rSkipOrder.resultItemId, 'tea_3');
    const orderWantTea2: CustomerOrder = {
      id: 'ord_tea2',
      slotType: 'quick',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: 'tea_2', count: 1 }],
      bonusChips: 0,
      fulfilled: false,
    };
    assert.equal(canFulfillOrder(rSkipOrder.board, orderWantTea2).canFulfill, false);

    // Delivery score unaffected by license_skip
    const orderWantTea3: CustomerOrder = {
      ...orderWantTea2,
      id: 'ord_tea3',
      requirements: [{ itemId: 'tea_3', count: 1 }],
    };
    const matched = canFulfillOrder(rSkipOrder.board, orderWantTea3).matchedCells;
    const scoreNormal = calculateOrderScore({
      order: orderWantTea3,
      matchedCells: matched,
      board: rSkipOrder.board,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_boba_king',
      licenseId: 'license_frenzy',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('score-norm'),
    });
    const scoreSkip = calculateOrderScore({
      order: orderWantTea3,
      matchedCells: matched,
      board: rSkipOrder.board,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_boba_king',
      licenseId: 'license_skip',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('score-skip'),
    });
    assert.equal(scoreSkip.breakdown.finalScore, scoreNormal.breakdown.finalScore);
  });

  // 3. 特調三技能＋黑暗交付 ×0.6＋非黑暗技能來源不翻倍
  test('3. 特調三技能：清障上右下左確定性清2格、單障不退費、+4步、雷弧×2、黑暗交付×0.6、他源不翻倍', () => {
    // 3a. Clear obstacles deterministic Up -> Right -> Down -> Left chain clear
    const bObs = makeSimpleBoard([
      '.W...',
      'WW...',
      '.....',
      '.....',
    ]);
    // Brew at (2, 2): 3x3 covers rows 1..3, cols 1..3 -> only (1,1) is inside 3x3!
    // Adjacent to (1,1) outside 3x3: UP=(0,1) [WEB], LEFT=(1,0) [WEB]
    bObs[2][2].itemId = 'dark_scalp_tea';

    const resNormal = consumeSpecialBrewSkill({
      board: bObs,
      row: 2,
      col: 2,
      prng: createPrng('obs-norm'),
      licenseId: 'license_shaker',
    });
    assert.equal(resNormal.clearedObstacles.length, 1);
    assert.deepEqual(
      resNormal.clearedObstacles.map((o) => `${o.row},${o.col}`),
      ['1,1']
    );

    const resSpecial = consumeSpecialBrewSkill({
      board: bObs,
      row: 2,
      col: 2,
      prng: createPrng('obs-spec'),
      licenseId: 'license_special',
    });
    assert.equal(resSpecial.clearedObstacles.length, 2);
    // Must pick UP (0,1) before LEFT (1,0)
    assert.deepEqual(
      resSpecial.clearedObstacles.map((o) => `${o.row},${o.col}`),
      ['1,1', '0,1']
    );
    assert.equal(resSpecial.board[1][0].obstacle, 'WEB');

    // Non-recursion & reproducibility check: 3-cell chain (2,1)->(1,1)->(0,1); brew at (3,2)
    // (2,1) is in 3x3; (1,1) is UP of (2,1) and gets chain-cleared; (0,1) is UP of (1,1) and MUST NOT recurse!
    const bChain = makeSimpleBoard([
      '.W...',
      '.W...',
      '.W...',
      '.....',
      '.....',
    ]);
    bChain[3][2].itemId = 'dark_scalp_tea';
    const resChain1 = consumeSpecialBrewSkill({
      board: bChain,
      row: 3,
      col: 2,
      prng: createPrng('chain-non-recurse'),
      licenseId: 'license_special',
    });
    const resChain2 = consumeSpecialBrewSkill({
      board: bChain,
      row: 3,
      col: 2,
      prng: createPrng('chain-non-recurse'),
      licenseId: 'license_special',
    });
    assert.deepEqual(resChain1.clearedObstacles, resChain2.clearedObstacles);
    assert.deepEqual(
      resChain1.clearedObstacles.map((o) => `${o.row},${o.col}`),
      ['2,1', '1,1']
    );
    assert.equal(resChain1.board[0][1].obstacle, 'WEB', 'Chain clear must NOT recurse');

    // Non-dark source does NOT double
    const resOtherSource = consumeSpecialBrewSkill({
      board: bObs,
      row: 2,
      col: 2,
      prng: createPrng('obs-other'),
      licenseId: 'license_special',
      source: 'other',
    });
    assert.equal(resOtherSource.clearedObstacles.length, 1);

    // Only 1 obstacle available -> clears 1, no refund/extra steps
    const bSingleObs = makeSimpleBoard([
      '.....',
      '.I...',
      '.....',
      '.....',
    ]);
    bSingleObs[2][2].itemId = 'dark_scalp_tea';
    const resSingle = consumeSpecialBrewSkill({
      board: bSingleObs,
      row: 2,
      col: 2,
      prng: createPrng('obs-single'),
      licenseId: 'license_special',
    });
    assert.equal(resSingle.clearedObstacles.length, 1);
    assert.equal(resSingle.bonusSteps, 0);

    // 3b. restore_steps: +2 -> +4
    const bStep = makeSimpleBoard(['...', '...']);
    bStep[0][0].itemId = 'dark_stinky_elixir';
    const resStep = consumeSpecialBrewSkill({
      board: bStep,
      row: 0,
      col: 0,
      prng: createPrng('step-spec'),
      licenseId: 'license_special',
    });
    assert.equal(resStep.bonusSteps, 4);

    // 3c. thunder_enchant: max 2 -> max 4 neighbors
    const bTh = makeSimpleBoard(['...', '...', '...']);
    bTh[1][1].itemId = 'dark_thunder_boba';
    bTh[0][1].itemId = 'tea_1';
    bTh[2][1].itemId = 'tea_1';
    bTh[1][0].itemId = 'tea_1';
    bTh[1][2].itemId = 'tea_1';
    const resThNormal = consumeSpecialBrewSkill({
      board: bTh,
      row: 1,
      col: 1,
      prng: createPrng('th-norm'),
      licenseId: 'license_shaker',
    });
    const resThSpecial = consumeSpecialBrewSkill({
      board: bTh,
      row: 1,
      col: 1,
      prng: createPrng('th-spec'),
      licenseId: 'license_special',
    });
    assert.equal(resThNormal.enchantedCells.length, 2);
    assert.equal(resThSpecial.enchantedCells.length, 4);

    // 3d. Dark delivery score ×0.6 (stacks multiplicatively with TOXIC_MIST ×3); normal delivery unaffected
    const bDeliver = makeSimpleBoard(['T...', '....']);
    bDeliver[0][0].itemId = 'dark_scalp_tea';
    bDeliver[0][1].itemId = 'tea_2';
    const darkOrder: CustomerOrder = {
      id: 'ord_dark',
      slotType: 'bounty',
      customerId: 'cust_mimi',
      customerName: '微醺米米',
      requirements: [{ itemId: 'dark_scalp_tea', count: 1 }],
      bonusChips: 100,
      fulfilled: false,
    };
    const darkEst = estimateOrderScore({
      order: darkOrder,
      matchedCells: [bDeliver[0][0]],
      board: bDeliver,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_dark_alchemy',
      licenseId: 'license_special',
      stepsLeft: 10,
      isFeverActive: false,
    });
    const darkScore = calculateOrderScore({
      order: darkOrder,
      matchedCells: [bDeliver[0][0]],
      board: bDeliver,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_dark_alchemy',
      licenseId: 'license_special',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('dark-score'),
    });
    assert.equal(darkEst.darkDeliveryMult, 0.6);
    assert.equal(darkEst.terrainMult, 1.8); // TOXIC_MIST 3.0 * 0.6
    assert.equal(darkEst.minScore, darkScore.breakdown.finalScore);
    assert.equal(darkScore.breakdown.darkDeliveryMult, 0.6);
  });

  // 4. 整理：連續整理 10 次不扣步、回收 +1 金、空格=3 交付 ×0.7 / 空格=4 不觸發、預覽=結算
  test('4. 整理：連移10次0扣步、回收+1金、空格3打七折/空格4不觸發、消耗前計算、預覽=結算', () => {
    let b = makeSimpleBoard(['....', '....']);
    b[0][0].itemId = 'tea_1';
    let curRow = 0;
    let curCol = 0;
    let prng = createPrng('tidy-moves');
    for (let i = 0; i < 10; i++) {
      const nextCol = curCol === 0 ? 1 : 0;
      const mv = mergeOrSwapCells({
        board: b,
        fromRow: curRow,
        fromCol: curCol,
        toRow: curRow,
        toCol: nextCol,
        prng,
        licenseId: 'license_tidy',
        freeMovesLeft: 0, // even with 0 normal free moves!
        stepsLeft: 5,
      });
      assert.equal(mv.success, true);
      assert.equal(mv.stepCost, 0, `move ${i} should cost 0 steps`);
      b = mv.board;
      prng = mv.prng;
      curCol = nextCol;
    }

    // Recycle coin bonus +1 (1 -> 2 gold)
    const recRes = recycleCell(b, curRow, curCol, { licenseId: 'license_tidy' });
    assert.equal(recRes.success, true);
    assert.equal(recRes.goldEarned, 2);

    // Crowded delivery: 3 empty cells BEFORE consumption -> ×0.7; 4 empty cells -> ×1.0
    const b3Empty = makeSimpleBoard(['....', '....']); // 8 cells
    // Fill 5 cells -> 3 empty cells
    b3Empty[0][0].itemId = 'tea_2';
    b3Empty[0][1].itemId = 'tea_1';
    b3Empty[0][2].itemId = 'tea_1';
    b3Empty[0][3].itemId = 'tea_1';
    b3Empty[1][0].itemId = 'tea_1';
    assert.equal(countEmptyPlayableCells(b3Empty), 3);

    const ord: CustomerOrder = {
      id: 'ord_tidy',
      slotType: 'main',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: 'tea_2', count: 1 }],
      bonusChips: 0,
      fulfilled: false,
    };
    const est3 = estimateOrderScore({
      order: ord,
      matchedCells: [b3Empty[0][0]],
      board: b3Empty,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_chill_mart',
      licenseId: 'license_tidy',
      stepsLeft: 10,
      isFeverActive: false,
    });
    const ful3 = fulfillOrder({
      board: b3Empty,
      orders: [ord],
      orderId: ord.id,
      day: 2,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_chill_mart',
      licenseId: 'license_tidy',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('tidy-3'),
    });
    assert.equal(est3.crowdedMult, 0.7);
    assert.equal(ful3.success, true);
    assert.equal(ful3.breakdown!.crowdedMult, 0.7);
    assert.equal(est3.minScore, ful3.breakdown!.finalScore);
    // After consuming tea_2 there are 4 empty cells, confirming penalty was computed BEFORE consumption!
    assert.equal(countEmptyPlayableCells(ful3.board), 4);

    // Exactly 4 empty cells -> no penalty
    const b4Empty = makeSimpleBoard(['....', '....']);
    b4Empty[0][0].itemId = 'tea_2';
    b4Empty[0][1].itemId = 'tea_1';
    b4Empty[0][2].itemId = 'tea_1';
    b4Empty[0][3].itemId = 'tea_1';
    assert.equal(countEmptyPlayableCells(b4Empty), 4);
    const est4 = estimateOrderScore({
      order: ord,
      matchedCells: [b4Empty[0][0]],
      board: b4Empty,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_chill_mart',
      licenseId: 'license_tidy',
      stepsLeft: 10,
      isFeverActive: false,
    });
    assert.equal(est4.crowdedMult, 1.0);
    assert.ok(est4.minScore > est3.minScore);
  });

  // 5. 懸賞：bounty chips ×3 且必附 rush（逾時保留 chips）、quick ×0.7、D2 起零小託付
  test('5. 懸賞：bounty bonusChips×3＋必附rush＋逾時不失chips、quick×0.7、D2零小託付、特調照常輪替', () => {
    const baseBounty = generateOrderForSlot({
      slotType: 'bounty',
      day: 2,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng: createPrng('bounty-base'),
      licenseId: 'license_shaker',
      bountyRefreshCount: 0,
    }).order;
    const specBounty = generateOrderForSlot({
      slotType: 'bounty',
      day: 2,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng: createPrng('bounty-base'),
      licenseId: 'license_bounty',
      bountyRefreshCount: 0,
    }).order;
    assert.equal(specBounty.bonusChips, baseBounty.bonusChips * 3);
    assert.equal(specBounty.rushStepsLeft, LICENSE_TUNING.bounty.rushSteps);
    assert.equal(specBounty.rushMult, LICENSE_TUNING.bounty.rushMult);

    // Tick rush to expiry -> rush removed, bonusChips preserved!
    let ticked = [specBounty];
    for (let i = 0; i < LICENSE_TUNING.bounty.rushSteps; i++) {
      ticked = tickOrderRushTimers(ticked);
    }
    assert.equal(ticked[0].rushStepsLeft, undefined);
    assert.equal(ticked[0].rushMult, undefined);
    assert.equal(ticked[0].bonusChips, specBounty.bonusChips);

    // Small errand suppression interface (§4.5)
    assert.equal(shouldSuppressSmallErrand('license_bounty'), true);
    assert.equal(shouldForceDarkBounty('license_bounty'), false);
    assert.equal(shouldSuppressSmallErrand('license_blackmarket'), true);
    assert.equal(shouldForceDarkBounty('license_blackmarket'), true);
    assert.equal(shouldSuppressSmallErrand('license_special'), false);
    assert.equal(shouldSuppressSmallErrand('license_skip'), false);
    assert.equal(shouldSuppressSmallErrand('license_tidy'), false);

    // D2+ bounty refresh with license_bounty -> 0 errands; with license_special -> alternates errands
    for (let refresh = 0; refresh < 10; refresh++) {
      assert.equal(
        shouldGenerateBountyErrand({
          day: 2,
          bountyRefreshCount: refresh,
          licenseId: 'license_bounty',
        }),
        false
      );
    }
    assert.equal(
      shouldGenerateBountyErrand({
        day: 2,
        bountyRefreshCount: 1,
        licenseId: 'license_special',
      }),
      true
    );

    // Quick slot ×0.7, main slot unaffected, preview == settled
    const b = makeSimpleBoard(['....', '....']);
    b[0][0].itemId = 'tea_2';
    const quickOrd: CustomerOrder = {
      id: 'ord_q',
      slotType: 'quick',
      customerId: 'cust_dandan',
      customerName: '金主旦旦',
      requirements: [{ itemId: 'tea_2', count: 1 }],
      bonusChips: 0,
      fulfilled: false,
    };
    const mainOrd: CustomerOrder = { ...quickOrd, id: 'ord_m', slotType: 'main' };
    const estQ = estimateOrderScore({
      order: quickOrd,
      matchedCells: [b[0][0]],
      board: b,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_thunder_gambler',
      licenseId: 'license_bounty',
      stepsLeft: 10,
      isFeverActive: false,
    });
    const calcQ = calculateOrderScore({
      order: quickOrd,
      matchedCells: [b[0][0]],
      board: b,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_thunder_gambler',
      licenseId: 'license_bounty',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('q-score'),
    });
    const estM = estimateOrderScore({
      order: mainOrd,
      matchedCells: [b[0][0]],
      board: b,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_thunder_gambler',
      licenseId: 'license_bounty',
      stepsLeft: 10,
      isFeverActive: false,
    });
    assert.equal(estQ.quickMult, 0.7);
    assert.equal(estQ.minScore, calcQ.breakdown.finalScore);
    assert.equal(estM.quickMult, 1.0);
    assert.equal(estQ.minScore, Math.round(estM.minScore * 0.7));
  });

  // 6. 里程碑解鎖與未解鎖卡隔離（2026-12-14 修訂：懸賞由首次 bounty 交付解鎖）
  test('6. 里程碑：10連擊/黑暗交付/通關D3/首次bounty交付各解鎖且只提示一次；未解鎖卡永不進池；未知ID安全忽略', () => {
    let meta = createDefaultLicenseMeta();

    // Locked cards never appear in draw pool across 50 seeds
    for (let i = 0; i < 50; i++) {
      const draw = drawLicenseOffers({
        prng: createPrng(`locked-seed-${i}`),
        isFirstRun: false,
        unlockedLicenseIds: meta.unlockedLicenseIds,
      });
      for (const id of draw.offeredLicenseIds) {
        assert.ok(PHASE1_LICENSE_IDS.includes(id), `Locked card ${id} leaked into pool`);
      }
    }

    // 10 combo -> unlock license_skip
    const rCombo9 = recordLicenseMilestone(meta, { type: 'combo_reached', combo: 9 });
    assert.equal(rCombo9.newlyUnlockedIds.length, 0);
    const rCombo10 = recordLicenseMilestone(rCombo9.meta, { type: 'combo_reached', combo: 10 });
    assert.deepEqual(rCombo10.newlyUnlockedIds, ['license_skip']);
    meta = rCombo10.meta;
    // Repeat 12 combo -> no duplicate unlock or notice
    const rCombo12 = recordLicenseMilestone(meta, { type: 'combo_reached', combo: 12 });
    assert.equal(rCombo12.newlyUnlockedIds.length, 0);
    meta = rCombo12.meta;

    // Dark delivery -> unlock license_special
    const rDark = recordLicenseMilestone(meta, { type: 'dark_delivery' });
    assert.deepEqual(rDark.newlyUnlockedIds, ['license_special']);
    meta = rDark.meta;

    // Day 3 cleared -> unlock license_tidy
    const rDay3 = recordLicenseMilestone(meta, { type: 'day_cleared', day: 3 });
    assert.deepEqual(rDay3.newlyUnlockedIds, ['license_tidy']);
    meta = rDay3.meta;

    // Entering endless alone does NOT unlock license_bounty (per 2026-12-14 Spec rev)
    const rEndless = recordLicenseMilestone(meta, { type: 'endless_entered' });
    assert.equal(rEndless.newlyUnlockedIds.length, 0);
    meta = rEndless.meta;

    // First bounty delivery -> unlock license_bounty
    const rBounty = recordLicenseMilestone(meta, { type: 'bounty_delivery' });
    assert.deepEqual(rBounty.newlyUnlockedIds, ['license_bounty']);
    meta = rBounty.meta;
    // Second bounty delivery -> no duplicate unlock or notice
    const rBounty2 = recordLicenseMilestone(meta, { type: 'bounty_delivery' });
    assert.equal(rBounty2.newlyUnlockedIds.length, 0);
    meta = rBounty2.meta;

    // Consume pending notices -> returns all 4 once, second call returns empty
    const f1 = consumePendingUnlockNotices(meta);
    assert.equal(f1.notices.length, 4);
    const f2 = consumePendingUnlockNotices(f1.meta);
    assert.equal(f2.notices.length, 0);

    // Unknown IDs in downgraded save are safely ignored
    const migratedUnknown = migrateLicenseMeta({
      rawLicenseMeta: {
        unlockedLicenseIds: ['license_skip', 'license_future_v99'],
        milestoneCounters: { bestComboEver: 10 },
        pendingUnlockNotices: ['license_future_v99'],
      },
    });
    assert.deepEqual(migratedUnknown.unlockedLicenseIds, ['license_skip']);
    assert.deepEqual(migratedUnknown.pendingUnlockNotices, []);
  });

  // 7. 回溯遷移＋冪等＋restartRun 與賽季結算不清解鎖
  test('7. 回溯遷移：通關D5老存檔解鎖整理、有bounty紀錄解鎖懸賞、跳階/特調從0計數、冪等、restartRun與賽季結算不清解鎖', () => {
    const legacyD5 = migrateLicenseMeta({ highestClearDay: 5, hasEndlessRecord: false });
    assert.deepEqual(legacyD5.unlockedLicenseIds, ['license_tidy']);
    assert.equal(legacyD5.milestoneCounters.highestDayCleared, 5);
    assert.equal(legacyD5.milestoneCounters.bestComboEver, 0);
    assert.equal(legacyD5.milestoneCounters.darkDeliveriesEver, 0);
    assert.equal(legacyD5.milestoneCounters.bountyDeliveriesEver, 0);
    // Verifiable bounty record retroactively unlocks license_bounty
    const legacyWithBounty = migrateLicenseMeta({ highestClearDay: 5, hasBountyRecord: true });
    assert.deepEqual(legacyWithBounty.unlockedLicenseIds, ['license_tidy', 'license_bounty']);
    // Idempotent
    const again = migrateLicenseMeta({ rawLicenseMeta: legacyD5, highestClearDay: 5 });
    assert.deepEqual(again, legacyD5);

    // Snapshot schema migration v1/v2/v3 -> v4 idempotent & chill_mart -> license_emptytable preserved
    const v1Snap = {
      schemaVersion: 1,
      prngState: createPrng('v1'),
      day: 2,
      starterId: 'starter_chill_mart',
      board: makeSimpleBoard(['....']),
      rows: 1,
      cols: 4,
      jokers: [],
      stepsLeft: 10,
      stageScore: 0,
      targetScore: 100,
      shopGold: 5,
      orders: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: [],
      phase: 'IDLE',
      updatedAt: 1,
    };
    const m1 = migrateRunSnapshot(v1Snap);
    assert.ok(m1);
    assert.equal(m1!.schemaVersion, CURRENT_RUN_SCHEMA_VERSION);
    assert.equal(m1!.licenseId, 'license_emptytable');
    assert.deepEqual(migrateRunSnapshot(m1), m1);

    // Store persistence: restartRun and season rollover NEVER clear licenseMeta
    g.window!.localStorage.clear();
    const s = useGameStore.getState();
    const unlockedMeta = recordLicenseMilestone(
      recordLicenseMilestone(createDefaultLicenseMeta(), { type: 'combo_reached', combo: 10 }).meta,
      { type: 'day_cleared', day: 4 }
    ).meta;
    useGameStore.setState({
      season: { ...createInitialSeasonState(Date.UTC(2026, 11, 15)), band: 'normal', bandLockedAt: '2026-12-15T00:00:00.000Z' },
      licenseMeta: unlockedMeta,
    });
    s.restartRun();
    assert.deepEqual(useGameStore.getState().licenseMeta.unlockedLicenseIds, [
      'license_skip',
      'license_tidy',
    ]);
    // Season rollover
    const rollRes = ensureSeasonCurrent(useGameStore.getState().season, Date.UTC(2027, 0, 2));
    assert.equal(rollRes.changed, true);
    assert.deepEqual(useGameStore.getState().licenseMeta.unlockedLicenseIds, [
      'license_skip',
      'license_tidy',
    ]);
    // Verify loadMetaRetention reads retroactive migration properly
    g.window!.localStorage.setItem(
      META_RETENTION_KEY,
      JSON.stringify({ highestClearDay: 5, unlockedDifficultyTier: 1, selectedDifficultyTier: 3 })
    );
    const loaded = loadMetaRetention();
    assert.deepEqual(loaded.licenseMeta.unlockedLicenseIds, ['license_tidy']);
  });

  // 8. 法寶標籤與保底＋4 件新法寶場景測試
  test('8. 法寶標籤與保底：每軸>=2件、preferredLine不影響保底、4件新法寶含上限與門檻', () => {
    // Every axis has >= 2 matching jokers (exclusive + universal)
    for (const axis of ALL_LICENSE_AXES) {
      const exclusive = JOKERS.filter((j) => j.axes.includes(axis));
      const universal = JOKERS.filter((j) => j.axes.length === 0);
      assert.ok(exclusive.length >= 2, `axis ${axis} should have >=2 exclusive jokers`);
      assert.ok(exclusive.length + universal.length >= 2);
    }

    // preferredLine no longer affects pity: construct pool where preferredLine disagrees with axes
    const testPool: JokerDefinition[] = [
      {
        ...JOKERS_BY_ID.joker_bobo_smile,
        id: 'fake_dark_pref_board_axis',
        preferredLine: 'dark_cuisine',
        axes: ['board'],
      },
      {
        ...JOKERS_BY_ID.joker_mimi_thermos,
        id: 'fake_tea_pref_cross_axis',
        preferredLine: 'tea',
        axes: ['cross'],
      },
      {
        ...JOKERS_BY_ID.joker_danny_cats,
        id: 'fake_other_1',
        preferredLine: 'dark_cuisine',
        axes: ['tempo'],
      },
      {
        ...JOKERS_BY_ID.joker_shaker_soul,
        id: 'fake_other_2',
        preferredLine: 'dark_cuisine',
        axes: ['chain'],
      },
    ];
    // Asking for cross axis with 2 prior misses MUST guarantee fake_tea_pref_cross_axis (not dark_cuisine preferredLine ones)
    const rolled = rollShopJokers({
      prng: createPrng('pity-axes-only'),
      licenseAxis: 'cross',
      preferredLine: 'dark_cuisine',
      ownedJokers: [],
      prdShopRerollMisses: 2,
      count: 2,
      jokerPoolOverride: testPool,
    });
    assert.ok(
      rolled.offers.some((o) => o.id === 'fake_tea_pref_cross_axis'),
      'Pity must match axes=cross regardless of preferredLine'
    );

    // Null licenseAxis falls back to universal jokers cleanly
    const rolledNull = rollShopJokers({
      prng: createPrng('pity-null-axis'),
      licenseAxis: null,
      ownedJokers: [],
      prdShopRerollMisses: 2,
      count: 3,
    });
    assert.ok(rolledNull.offers.some((o) => o.axes.length === 0));

    // New Joker 1: 阿宏的舊掃把 (emptyCells >= 6 -> +1 extra gold; emptyCells = 5 -> no extra)
    const b6 = makeSimpleBoard(['....', '....']); // 8 cells
    b6[0][0].itemId = 'tea_1';
    b6[0][1].itemId = 'tea_1';
    assert.equal(countEmptyPlayableCells(b6), 6);
    const broom6 = recycleCell(b6, 0, 0, { jokers: ['joker_ahong_old_broom'] });
    assert.equal(broom6.goldEarned, 2);
    const b5 = makeSimpleBoard(['....', '....']);
    b5[0][0].itemId = 'tea_1';
    b5[0][1].itemId = 'tea_1';
    b5[0][2].itemId = 'tea_1';
    assert.equal(countEmptyPlayableCells(b5), 5);
    const broom5 = recycleCell(b5, 0, 0, { jokers: ['joker_ahong_old_broom'] });
    assert.equal(broom5.goldEarned, 1);

    // New Joker 2: 丹尼的黑卡副卡 (bounty bonusChips +20%, stacks multiplicatively with license_bounty ×3)
    const bountyOrd = generateOrderForSlot({
      slotType: 'bounty',
      day: 2,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng: createPrng('sub-card'),
      licenseId: 'license_bounty',
    }).order;
    const bSub = makeSimpleBoard(['....', '....']);
    bSub[0][0].itemId = bountyOrd.requirements[0].itemId;
    if (bountyOrd.requirements.length > 1) {
      bSub[0][1].itemId = bountyOrd.requirements[1].itemId;
    } else if (bountyOrd.requirements[0].count === 2) {
      bSub[0][1].itemId = bountyOrd.requirements[0].itemId;
    }
    const matchedSub = canFulfillOrder(bSub, bountyOrd).matchedCells;
    const scoreNoSub = calculateOrderScore({
      order: bountyOrd,
      matchedCells: matchedSub,
      board: bSub,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_thunder_gambler',
      licenseId: 'license_bounty',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('sub-1'),
    });
    const scoreWithSub = calculateOrderScore({
      order: bountyOrd,
      matchedCells: matchedSub,
      board: bSub,
      jokers: ['joker_danny_blackcard_sub'],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_thunder_gambler',
      licenseId: 'license_bounty',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('sub-2'),
    });
    const estWithSub = estimateOrderScore({
      order: bountyOrd,
      matchedCells: matchedSub,
      board: bSub,
      jokers: ['joker_danny_blackcard_sub'],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_thunder_gambler',
      licenseId: 'license_bounty',
      stepsLeft: 10,
      isFeverActive: false,
    });
    assert.equal(scoreWithSub.breakdown.addedChips, Math.round(bountyOrd.bonusChips * 0.2));
    assert.ok(scoreWithSub.breakdown.finalScore > scoreNoSub.breakdown.finalScore);
    assert.equal(estWithSub.minScore, scoreWithSub.breakdown.finalScore);

    // New Joker 3 & 4 via Store: 旦旦的應援手搖杯 (combo>=6 -> +10% fever, re-arms on combo reset)
    // and 米米的試毒銀針 (dark delivery +1 step, capped at 3 per run)
    const testBoard = makeSimpleBoard(['....', '....']);
    testBoard[0][0].itemId = 'tea_1';
    testBoard[0][1].itemId = 'tea_1';
    useGameStore.setState({
      phase: 'IDLE',
      showSeasonSelect: false,
      showSeasonSummary: false,
      showStarterSelect: false,
      iceSpreadAnim: null,
      board: testBoard,
      rows: 2,
      cols: 4,
      jokers: ['joker_dandan_cheercup'],
      comboCount: 5,
      feverCharge: 0,
      feverRemainingMs: 0,
      cheerCupTriggeredForStreak: false,
      licenseId: 'license_frenzy', // frenzy gives 0 merge fever unless milestone (6 is milestone -> +25 + 10 = 35)
      stepsLeft: 10,
      targetScore: 999999,
      stageScore: 0,
    });
    useGameStore.getState().dropItem(0, 0, 0, 1);
    assert.equal(useGameStore.getState().comboCount, 6);
    assert.equal(useGameStore.getState().cheerCupTriggeredForStreak, true);
    assert.equal(useGameStore.getState().feverCharge, 35); // 25 (frenzy milestone) + 10 (cheerCup)

    // Silver needle cap: 4 dark deliveries -> only first 3 grant +1 step
    for (let i = 0; i < 4; i++) {
      const db = makeSimpleBoard(['....', '....']);
      db[0][0].itemId = 'dark_scalp_tea';
      const dOrd: CustomerOrder = {
        id: `needle_ord_${i}`,
        slotType: 'bounty',
        customerId: 'cust_mimi',
        customerName: '微醺米米',
        requirements: [{ itemId: 'dark_scalp_tea', count: 1 }],
        bonusChips: 50,
        fulfilled: false,
      };
      useGameStore.setState({
        phase: 'IDLE',
        board: db,
        orders: [dOrd],
        jokers: ['joker_mimi_silver_needle'],
        licenseId: 'license_blackmarket',
        stepsLeft: 10,
        stageScore: 0,
        targetScore: 999999,
        darkDeliveryStepBonusesThisRun: i === 0 ? 0 : useGameStore.getState().darkDeliveryStepBonusesThisRun,
      });
      const stepsBefore = useGameStore.getState().stepsLeft;
      useGameStore.getState().submitOrder(dOrd.id);
      const stepsAfter = useGameStore.getState().stepsLeft;
      if (i < 3) {
        assert.equal(stepsAfter, stepsBefore + 1, `delivery ${i + 1} should grant +1 step`);
      } else {
        assert.equal(stepsAfter, stepsBefore, '4th dark delivery must hit per-run cap of 3');
      }
    }
  });

  // 9. 抽牌窮舉：全部 16 種解鎖子集 (0..4 張) × 上一局選過任一卡 -> 三約束恆可滿足、同種子可重現、重抽零重疊
  test('9. 抽牌窮舉：16種解鎖子集(8-12張池) × 任一上局卡皆滿足三約束、零重疊重抽、首次固定三張', () => {
    // First run always fixed trio even when all 4 Phase 2 cards are unlocked
    const first = drawLicenseOffers({
      prng: createPrng('first-all-unlocked'),
      isFirstRun: true,
      unlockedLicenseIds: [...PHASE2_LICENSE_IDS],
    });
    assert.deepEqual(first.offeredLicenseIds, [...FIRST_RUN_TUTORIAL_LICENSE_IDS]);

    // Exhaust all 2^4 = 16 unlock subsets
    for (let mask = 0; mask < 16; mask++) {
      const unlocked: LicenseId[] = [];
      for (let bit = 0; bit < 4; bit++) {
        if ((mask & (1 << bit)) !== 0) {
          unlocked.push(PHASE2_LICENSE_IDS[bit]);
        }
      }
      const poolIds = [...PHASE1_LICENSE_IDS, ...unlocked];
      for (const prevPick of poolIds) {
        const seed = `ex-${mask}-${prevPick}`;
        const d1 = drawLicenseOffers({
          prng: createPrng(seed),
          isFirstRun: false,
          excludeLicenseId: prevPick,
          unlockedLicenseIds: unlocked,
        });
        const d1Repeat = drawLicenseOffers({
          prng: createPrng(seed),
          isFirstRun: false,
          excludeLicenseId: prevPick,
          unlockedLicenseIds: unlocked,
        });
        assert.deepEqual(d1.offeredLicenseIds, d1Repeat.offeredLicenseIds);
        assert.equal(d1.relaxedConstraint, 'none');
        assert.equal(d1.offeredLicenseIds.length, 3);
        assert.equal(new Set(d1.offeredLicenseIds.map((id) => LICENSES_BY_ID[id].axis)).size, 3);
        assert.ok(!d1.offeredLicenseIds.includes(prevPick));

        const reroll = drawLicenseOffers({
          prng: d1.prng,
          isFirstRun: false,
          excludeLicenseId: prevPick,
          isReroll: true,
          previousOfferIds: d1.offeredLicenseIds,
          unlockedLicenseIds: unlocked,
        });
        assert.equal(reroll.relaxedConstraint, 'none');
        assert.equal(reroll.offeredLicenseIds.length, 3);
        assert.equal(
          new Set(reroll.offeredLicenseIds.map((id) => LICENSES_BY_ID[id].axis)).size,
          3
        );
        assert.ok(!reroll.offeredLicenseIds.includes(prevPick));
        for (const id of reroll.offeredLicenseIds) {
          assert.ok(
            !d1.offeredLicenseIds.includes(id),
            `Reroll overlap detected for mask=${mask} prev=${prevPick}: ${id}`
          );
        }
      }
    }

    // Abnormal constrained pool relaxation test: relaxes ③ first, NEVER relaxes ②
    const tinyPool = [
      LICENSES_BY_ID.license_shaker,
      LICENSES_BY_ID.license_frenzy,
      LICENSES_BY_ID.license_blackmarket,
      LICENSES_BY_ID.license_toxic,
      LICENSES_BY_ID.license_emptytable,
      LICENSES_BY_ID.license_terrain,
    ]; // only 3 axes, 2 cards each -> reroll after excluding 3 prev + 1 lastRun has no strict solution
    const abFirst = drawLicenseOffers({
      prng: createPrng('abnormal-1'),
      isFirstRun: false,
      excludeLicenseId: 'license_shaker',
      customPoolOverride: tinyPool,
    });
    const abReroll = drawLicenseOffers({
      prng: abFirst.prng,
      isFirstRun: false,
      excludeLicenseId: 'license_shaker',
      isReroll: true,
      previousOfferIds: abFirst.offeredLicenseIds,
      customPoolOverride: tinyPool,
    });
    assert.equal(abReroll.relaxedConstraint, 'exclude_last_run');
    for (const id of abReroll.offeredLicenseIds) {
      assert.ok(!abFirst.offeredLicenseIds.includes(id), 'Constraint ② must NEVER be relaxed');
    }
  });

  // 10. 文案與世界觀規則檢核
  test('10. 新執照與新法寶文案符合單句<=35字與世界觀規則', () => {
    for (const id of PHASE2_LICENSE_IDS) {
      const lic = LICENSES_BY_ID[id];
      assert.ok(lic.description.length <= 35, `${id} description > 35`);
      assert.ok(lic.costDescription.length <= 35, `${id} costDescription > 35`);
      assert.ok((lic.unlockHint ?? '').length <= 35, `${id} unlockHint > 35`);
    }
    const newJokerIds = [
      'joker_dandan_cheercup',
      'joker_mimi_silver_needle',
      'joker_ahong_old_broom',
      'joker_danny_blackcard_sub',
    ];
    for (const jId of newJokerIds) {
      const j = JOKERS_BY_ID[jId];
      assert.ok(j, `Missing new joker ${jId}`);
      assert.ok(j.description.length <= 35, `${jId} description > 35`);
      assert.ok((j.loreRelation ?? '').length > 0 && (j.loreRelation ?? '').length <= 35, `${jId} loreRelation`);
    }
    assert.equal(LICENSES.length, 12);
    assert.equal(JOKERS.length, 16);
  });

  console.log(`✅ All ${passed} License Phase 2 tests passed!`);
}

runTests().catch((err) => {
  console.error('❌ License Phase 2 tests failed:', err);
  process.exit(1);
});
