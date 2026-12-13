/**
 * Unit & Store Integration Tests for Issue #7:
 * - Bounty slot neighborhood errands (街坊小託付)
 * - Order delivery preview & preferredCell preservation (交單預覽)
 * - Regression checks for rush, preferred topping, Black Market license, and Day 1 coach
 */
import assert from 'node:assert/strict';

// Minimal window shim for Node.js store tests
if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: Record<string, unknown> }).window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: () => {},
    removeEventListener: () => {},
    location: { search: '' },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
  };
}
if (typeof globalThis.document === 'undefined') {
  (globalThis as unknown as { document: Record<string, unknown> }).document = {
    addEventListener: () => {},
    removeEventListener: () => {},
    hidden: false,
  };
}

import { ERRAND_TUNING, LAYOUTS_BY_ID, resolveLicenseModifiers } from '../src/data';
import {
  canFulfillOrder,
  countEmptyPlayableCells,
  createBoardFromLayout,
  createNeighborhoodErrand,
  createPrng,
  estimateOrderScore,
  evaluateErrandEvent,
  fulfillOrder,
  generateOrderForSlot,
  generateOrdersForStage,
  shouldGenerateBountyErrand,
  tickOrderRushTimers,
} from '../src/engine';
import { useGameStore } from '../src/store/useGameStore';
import type { CustomerOrder, ErrandKind } from '../src/types/board';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('🧪 Running Bounty Errands & Order Preview Tests...\n');

// ---------------------------------------------------------------------------
// 1. Day 1 / Day 2+ Alternation & Black Market Exception
// ---------------------------------------------------------------------------
test('Day 1 never spawns neighborhood errands across 20 bounty refreshes', () => {
  let prng = createPrng('errand-d1-test');
  for (let i = 0; i < 20; i++) {
    assert.equal(
      shouldGenerateBountyErrand({ day: 1, bountyRefreshCount: i, licenseId: 'license_shaker' }),
      false
    );
    const res = generateOrderForSlot({
      slotType: 'bounty',
      day: 1,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng,
      licenseId: 'license_shaker',
      bountyRefreshCount: i,
    });
    prng = res.nextPrng;
    assert.equal(res.order.errand, undefined, `Day 1 refresh #${i} must not be an errand`);
    assert.ok(res.order.requirements.length > 0);
  }
});

test('Day 2+ alternates bounty order and neighborhood errand without same-day repeats', () => {
  let prng = createPrng('errand-d2-alt');
  const used: ErrandKind[] = [];
  const pattern: Array<'order' | 'errand'> = [];

  for (let refreshCount = 0; refreshCount < 8; refreshCount++) {
    const res = generateOrderForSlot({
      slotType: 'bounty',
      day: 2,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng,
      licenseId: 'license_shaker',
      bountyRefreshCount: refreshCount,
      usedErrandKindsToday: used,
      lastErrandKind: used[used.length - 1] ?? null,
    });
    prng = res.nextPrng;
    if (res.order.errand) {
      pattern.push('errand');
      assert.equal(res.pickedErrandKind, res.order.errand.kind);
      used.push(res.order.errand.kind);
      // Copy guardrail: <= 35 chars
      assert.ok(res.order.errand.title.length <= 35);
      assert.ok(res.order.errand.prompt.length <= 35);
    } else {
      pattern.push('order');
    }
  }

  assert.deepEqual(pattern, [
    'order',
    'errand',
    'order',
    'errand',
    'order',
    'errand',
    'order',
    'errand',
  ]);
  // All 4 errands picked on Day 2 must be distinct (no same-day repeats)
  assert.equal(new Set(used).size, 4, `Expected 4 distinct errands, got: ${used.join(',')}`);
});

test('Black Market license forces dark bounty from Day 2+ with zero errands', () => {
  let prng = createPrng('errand-blackmarket');
  for (let refreshCount = 0; refreshCount < 10; refreshCount++) {
    assert.equal(
      shouldGenerateBountyErrand({
        day: 2,
        bountyRefreshCount: refreshCount,
        licenseId: 'license_blackmarket',
      }),
      false
    );
    const res = generateOrderForSlot({
      slotType: 'bounty',
      day: 2,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng,
      licenseId: 'license_blackmarket',
      bountyRefreshCount: refreshCount,
    });
    prng = res.nextPrng;
    assert.equal(res.order.errand, undefined, 'Black Market must never spawn errands');
    assert.equal(res.order.requirements.length, 1);
    assert.ok(
      res.order.requirements[0].itemId.startsWith('dark_'),
      `Expected dark_cuisine item, got ${res.order.requirements[0].itemId}`
    );
  }
});

// ---------------------------------------------------------------------------
// 2. All 4 Errands Completion, Single-Reward Guard, and Replacement
// ---------------------------------------------------------------------------
function makeOrdersWithErrand(kind: ErrandKind): CustomerOrder[] {
  const ord = generateOrdersForStage({
    day: 2,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    prng: createPrng(`errand-slot-${kind}`),
    licenseId: 'license_shaker',
  });
  return ord.orders.map((o) =>
    o.slotType === 'bounty'
      ? {
          ...o,
          id: `errand_test_${kind}`,
          requirements: [],
          bonusChips: 0,
          errand: createNeighborhoodErrand(kind),
        }
      : o
  );
}

test('skip_merge errand completes on skip-level merge and rewards only once', () => {
  const orders = makeOrdersWithErrand('skip_merge');
  const prng = createPrng('skip-merge-eval');

  const res1 = evaluateErrandEvent({
    orders,
    event: { type: 'skip_merge' },
    day: 2,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    prng,
    bountyRefreshCount: 1,
    usedErrandKindsToday: ['skip_merge'],
    licenseId: 'license_shaker',
  });
  assert.equal(res1.changed, true);
  assert.equal(res1.completedErrand?.kind, 'skip_merge');
  assert.equal(res1.rewardGold, ERRAND_TUNING.rewards.skip_merge.gold);
  assert.equal(res1.rewardScore, ERRAND_TUNING.rewards.skip_merge.score);
  assert.equal(res1.bountyRefreshCount, 2);
  const newBounty = res1.orders.find((o) => o.slotType === 'bounty');
  assert.equal(newBounty?.errand, undefined, 'Completed errand should rotate back to bounty order');

  // Re-evaluating same event on updated orders must not award again
  const res2 = evaluateErrandEvent({
    orders: res1.orders,
    event: { type: 'skip_merge' },
    day: 2,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    prng: res1.prng,
    bountyRefreshCount: res1.bountyRefreshCount,
    usedErrandKindsToday: res1.usedErrandKindsToday,
    licenseId: 'license_shaker',
  });
  assert.equal(res2.changed, false);
  assert.equal(res2.rewardGold, 0);
  assert.equal(res2.rewardScore, 0);

  // Even if manually passed an already-rewarded errand object, it must never reward twice
  const alreadyRewardedOrders = orders.map((o) =>
    o.errand ? { ...o, errand: { ...o.errand, completed: true, rewarded: true, progress: 1 } } : o
  );
  const res3 = evaluateErrandEvent({
    orders: alreadyRewardedOrders,
    event: { type: 'skip_merge' },
    day: 2,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    prng,
    bountyRefreshCount: 1,
    usedErrandKindsToday: ['skip_merge'],
    licenseId: 'license_shaker',
  });
  assert.equal(res3.changed, false);
  assert.equal(res3.rewardGold, 0);
  assert.equal(res3.rewardScore, 0);
});

test('clear_obstacle errand completes on clearing 1 obstacle and awards score once', () => {
  const orders = makeOrdersWithErrand('clear_obstacle');
  const res = evaluateErrandEvent({
    orders,
    event: { type: 'clear_obstacle', count: 1 },
    day: 2,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    prng: createPrng('clear-obs-eval'),
    bountyRefreshCount: 1,
    usedErrandKindsToday: ['clear_obstacle'],
    licenseId: 'license_shaker',
  });
  assert.equal(res.completedErrand?.kind, 'clear_obstacle');
  assert.equal(res.rewardScore, ERRAND_TUNING.rewards.clear_obstacle.score);
  assert.equal(res.rewardGold, ERRAND_TUNING.rewards.clear_obstacle.gold);
  assert.equal(res.orders.find((o) => o.slotType === 'bounty')?.errand, undefined);
});

test('keep_empty errand requires >= 6 empty cells on delivery', () => {
  const orders = makeOrdersWithErrand('keep_empty');
  const prng = createPrng('keep-empty-eval');

  // 5 empty cells -> not completed
  const failRes = evaluateErrandEvent({
    orders,
    event: { type: 'keep_empty', emptyCells: ERRAND_TUNING.keepEmptyMinCells - 1 },
    day: 2,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    prng,
    bountyRefreshCount: 1,
    usedErrandKindsToday: ['keep_empty'],
    licenseId: 'license_shaker',
  });
  assert.equal(failRes.changed, false);
  assert.equal(failRes.completedErrand, null);

  // 6 empty cells -> completed
  const passRes = evaluateErrandEvent({
    orders,
    event: { type: 'keep_empty', emptyCells: ERRAND_TUNING.keepEmptyMinCells },
    day: 2,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    prng,
    bountyRefreshCount: 1,
    usedErrandKindsToday: ['keep_empty'],
    licenseId: 'license_shaker',
  });
  assert.equal(passRes.completedErrand?.kind, 'keep_empty');
  assert.equal(passRes.rewardGold, ERRAND_TUNING.rewards.keep_empty.gold);
});

test('no_recycle errand counts 8 consecutive spawner ticks and resets on recycle', () => {
  let orders = makeOrdersWithErrand('no_recycle');
  let prng = createPrng('no-recycle-eval');

  for (let i = 1; i <= 3; i++) {
    const step = evaluateErrandEvent({
      orders,
      event: { type: 'no_recycle_tick' },
      day: 2,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng,
      bountyRefreshCount: 1,
      usedErrandKindsToday: ['no_recycle'],
      licenseId: 'license_shaker',
    });
    orders = step.orders;
    prng = step.prng;
    assert.equal(step.completedErrand, null);
    assert.equal(orders.find((o) => o.slotType === 'bounty')?.errand?.progress, i);
  }

  // Recycle resets streak back to 0
  const reset = evaluateErrandEvent({
    orders,
    event: { type: 'recycle_reset' },
    day: 2,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    prng,
    bountyRefreshCount: 1,
    usedErrandKindsToday: ['no_recycle'],
    licenseId: 'license_shaker',
  });
  orders = reset.orders;
  assert.equal(orders.find((o) => o.slotType === 'bounty')?.errand?.progress, 0);

  // 8 consecutive ticks complete the errand
  let completed = null;
  let totalScore = 0;
  for (let i = 1; i <= ERRAND_TUNING.noRecycleTargetTicks; i++) {
    const step = evaluateErrandEvent({
      orders,
      event: { type: 'no_recycle_tick' },
      day: 2,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng,
      bountyRefreshCount: 1,
      usedErrandKindsToday: ['no_recycle'],
      licenseId: 'license_shaker',
    });
    orders = step.orders;
    prng = step.prng;
    completed = step.completedErrand;
    totalScore += step.rewardScore;
  }
  assert.equal(completed?.kind, 'no_recycle');
  assert.equal(totalScore, ERRAND_TUNING.rewards.no_recycle.score);
  assert.equal(orders.find((o) => o.slotType === 'bounty')?.errand, undefined);
});

test('Uncompleted errand replaced via refreshOrderSlot gives no penalty and no reward', () => {
  const store = useGameStore.getState();
  store.selectSeasonBand('normal');
  store.startNewRun('starter_boba_king', 2, 'license_operator');
  const ordersWithErrand = makeOrdersWithErrand('no_recycle');
  const errandOrder = ordersWithErrand.find((o) => o.errand)!;
  useGameStore.setState({
    phase: 'IDLE',
    activeEpisode: null,
    activeDayGuideDay: null,
    orders: ordersWithErrand,
    bountyRefreshCount: 1,
    orderRefreshesLeft: 2,
    stageScore: 100,
    shopGold: 5,
  });

  useGameStore.getState().refreshOrderSlot(errandOrder.id);
  const after = useGameStore.getState();
  assert.equal(after.stageScore, 100, 'Replacing uncompleted errand must not deduct score');
  assert.equal(after.shopGold, 5, 'Replacing uncompleted errand must not award gold');
  assert.equal(after.bountyRefreshCount, 2);
  assert.equal(after.orders.find((o) => o.slotType === 'bounty')?.errand, undefined);
});

// ---------------------------------------------------------------------------
// 3. Order Delivery Preview Consistency, Cancel Safety, and preferredCell
// ---------------------------------------------------------------------------
test('Preview matched cells exactly match consumed cells on submitOrder; cancel consumes nothing', () => {
  const layout = LAYOUTS_BY_ID['layout_standard_wood'];
  const { board } = createBoardFromLayout(layout);
  // Place two tea_2 items: (2,1) plain, (2,2) with boba + preferred topping
  board[2][1].itemId = 'tea_2';
  board[2][2].itemId = 'tea_2';
  board[2][2].toppings = ['boba'];

  const order: CustomerOrder = {
    id: 'ord_preview_test',
    slotType: 'quick',
    customerId: 'cust_dandan',
    customerName: '金主旦旦',
    requirements: [{ itemId: 'tea_2', count: 1 }],
    bonusChips: 0,
    fulfilled: false,
    rushStepsLeft: 4,
    rushMult: 1.5,
    preferredTopping: 'boba',
  };

  useGameStore.setState({
    phase: 'IDLE',
    day: 2,
    board,
    rows: board.length,
    cols: board[0].length,
    orders: [order],
    jokers: [],
    stepsLeft: 15,
    stageScore: 0,
    targetScore: 850,
    shopGold: 0,
    comboCount: 2,
    selectedOrderId: null,
    showStarterSelect: false,
    iceSpreadAnim: null,
  });

  // Enter preview
  useGameStore.getState().setSelectedOrderId(order.id);
  const sPreview = useGameStore.getState();
  assert.equal(sPreview.selectedOrderId, order.id);
  assert.equal(sPreview.stepsLeft, 15, 'Entering preview must not consume steps');

  const previewCheck = canFulfillOrder(sPreview.board, order);
  assert.equal(previewCheck.canFulfill, true);
  assert.equal(previewCheck.matchedCells.length, 1);
  // Higher-value boba cell (2,2) must be picked deterministically
  assert.equal(previewCheck.matchedCells[0].row, 2);
  assert.equal(previewCheck.matchedCells[0].col, 2);

  // Verify estimate breakdown includes base, topping, rush, and combo
  const est = estimateOrderScore({
    order,
    matchedCells: previewCheck.matchedCells,
    board: sPreview.board,
    jokers: [],
    recipeLevels: { tea: 1, alchemy: 1 },
    starterId: 'starter_boba_king',
    licenseId: 'license_shaker',
    stepsLeft: 15,
    isFeverActive: false,
    comboMult: 1.35,
  });
  assert.ok(est.itemsBaseChips > 0);
  assert.ok(est.toppingMult > 1);
  assert.equal(est.preferredToppingMatched, true);
  assert.equal(est.rushMult, 1.5);
  assert.ok(est.effectiveComboMult > 1);

  // Cancel preview by tapping an empty cell -> no step cost, no item consumed
  useGameStore.getState().tapCell(2, 3);
  const sAfterCancel = useGameStore.getState();
  assert.equal(sAfterCancel.selectedOrderId, null);
  assert.equal(sAfterCancel.stepsLeft, 15);
  assert.equal(sAfterCancel.board[2][2].itemId, 'tea_2');
  assert.equal(sAfterCancel.board[2][1].itemId, 'tea_2');

  // Re-select and confirm delivery -> exact previewed cell (2,2) is consumed, (2,1) stays
  useGameStore.getState().setSelectedOrderId(order.id);
  useGameStore.getState().submitOrder(order.id);
  const sAfterSubmit = useGameStore.getState();
  assert.equal(sAfterSubmit.selectedOrderId, null);
  assert.equal(sAfterSubmit.board[2][2].itemId, null, 'Previewed cell (2,2) must be consumed');
  assert.equal(sAfterSubmit.board[2][1].itemId, 'tea_2', 'Unselected cell (2,1) must remain');
  assert.equal(sAfterSubmit.shopGold, 1, 'Preferred topping bonus +1 gold preserved');
});

test('preferredCell drag-delivery still consumes dragged cell first', () => {
  const layout = LAYOUTS_BY_ID['layout_standard_wood'];
  const { board } = createBoardFromLayout(layout);
  board[2][1].itemId = 'tea_2'; // plain
  board[2][2].itemId = 'tea_2';
  board[2][2].toppings = ['boba']; // higher value

  const order: CustomerOrder = {
    id: 'ord_pref_test',
    slotType: 'quick',
    customerId: 'cust_mimi',
    customerName: '微醺米米',
    requirements: [{ itemId: 'tea_2', count: 1 }],
    bonusChips: 0,
    fulfilled: false,
  };

  const res = fulfillOrder({
    board,
    orders: [order],
    orderId: order.id,
    day: 2,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    jokers: [],
    recipeLevels: { tea: 1, alchemy: 1 },
    starterId: 'starter_boba_king',
    licenseId: 'license_shaker',
    licenseModifiers: resolveLicenseModifiers('license_shaker'),
    stepsLeft: 15,
    isFeverActive: false,
    preferredCell: { row: 2, col: 1 },
    prng: createPrng('pref-cell-test'),
  });

  assert.equal(res.success, true);
  assert.equal(res.board[2][1].itemId, null, 'Dragged preferredCell (2,1) must be consumed');
  assert.equal(res.board[2][2].itemId, 'tea_2', 'Non-dragged cell (2,2) must remain');
});

// ---------------------------------------------------------------------------
// 4. Rush, Errand Non-Interference, and Day 1 Coach Regression
// ---------------------------------------------------------------------------
test('tickOrderRushTimers ticks rush orders while leaving errands intact', () => {
  const orders = makeOrdersWithErrand('no_recycle');
  orders[0] = { ...orders[0], rushStepsLeft: 2, rushMult: 1.5 };
  const ticked = tickOrderRushTimers(orders);
  assert.equal(ticked[0].rushStepsLeft, 1);
  assert.equal(ticked.find((o) => o.slotType === 'bounty')?.errand?.kind, 'no_recycle');
});

test('Day 1 coach progression (spawn -> merge_2 -> submit_order) remains intact with 0 errands', () => {
  const store = useGameStore.getState();
  store.startNewRun('starter_boba_king', 1, 'license_shaker');
  useGameStore.setState({
    phase: 'IDLE',
    activeEpisode: null,
    activeDayGuideDay: null,
    coachCompletedDays: [],
    coachCurrentStep: 0,
    coachDismissedForRun: false,
  });

  const s0 = useGameStore.getState();
  assert.equal(
    s0.orders.some((o) => Boolean(o.errand)),
    false,
    'Day 1 must not have errands'
  );
  assert.ok(countEmptyPlayableCells(s0.board) > 0);

  // Advance through all 3 Day 1 coach events
  useGameStore.getState().advanceCoachEvent('spawn');
  assert.equal(useGameStore.getState().coachCurrentStep, 1);
  useGameStore.getState().advanceCoachEvent('merge_2');
  assert.equal(useGameStore.getState().coachCurrentStep, 2);
  useGameStore.getState().advanceCoachEvent('submit_order');
  assert.ok(useGameStore.getState().coachCompletedDays.includes(1));
});

test('Store integration: no_recycle tracks stepTickCount only (merge/move ignored, recycle resets)', () => {
  const store = useGameStore.getState();
  store.startNewRun('starter_boba_king', 2, 'license_shaker');
  const sInit = useGameStore.getState();
  const ordersWithNoRecycle = makeOrdersWithErrand('no_recycle');
  // Find spawner_tea cell on Day 2 board
  let spawnerCoord: { row: number; col: number } | null = null;
  for (let r = 0; r < sInit.rows; r++) {
    for (let c = 0; c < sInit.cols; c++) {
      if (sInit.board[r][c].itemId === 'spawner_tea') {
        spawnerCoord = { row: r, col: c };
        break;
      }
    }
    if (spawnerCoord) break;
  }
  assert.ok(spawnerCoord, 'Day 2 board must have spawner_tea');

  const cleanBoard = sInit.board.map((row) =>
    row.map((cell) =>
      cell.row === spawnerCoord!.row && cell.col === spawnerCoord!.col
        ? cell
        : { ...cell, itemId: null, obstacle: 'NONE' as const, isLocked: false }
    )
  );
  // Put two tea_1 items for a merge test
  cleanBoard[2][1].itemId = 'tea_1';
  cleanBoard[2][2].itemId = 'tea_1';

  useGameStore.setState({
    phase: 'IDLE',
    activeEpisode: null,
    activeDayGuideDay: null,
    board: cleanBoard,
    orders: ordersWithNoRecycle,
    bountyRefreshCount: 1,
    stepTickCount: 0,
    stepsLeft: 20,
    stageScore: 0,
    targetScore: 5000,
    selectedOrderId: null,
    iceSpreadAnim: null,
  });

  // Merge does NOT increment stepTickCount or no_recycle progress
  useGameStore.getState().dropItem(2, 1, 2, 2);
  assert.equal(useGameStore.getState().stepTickCount, 0);
  assert.equal(
    useGameStore.getState().orders.find((o) => o.slotType === 'bounty')?.errand?.progress,
    0
  );

  // Spawner tap DOES increment stepTickCount and no_recycle progress
  useGameStore.getState().tapCell(spawnerCoord.row, spawnerCoord.col);
  assert.equal(useGameStore.getState().stepTickCount, 1);
  assert.equal(
    useGameStore.getState().orders.find((o) => o.slotType === 'bounty')?.errand?.progress,
    1
  );

  // Recycle resets no_recycle progress to 0
  useGameStore.getState().recycleItem(2, 2);
  assert.equal(
    useGameStore.getState().orders.find((o) => o.slotType === 'bounty')?.errand?.progress,
    0
  );
});

console.log(`\n✅ All ${passed} bounty errand & order preview tests passed!`);
process.exit(0);
