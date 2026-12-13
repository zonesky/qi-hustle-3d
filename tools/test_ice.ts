import assert from 'node:assert/strict';
import {
  ICE_TUNING,
  LAYOUTS_BY_ID,
} from '../src/data';
import {
  createBoardFromLayout,
  createPrng,
  detectSoftlock,
  fulfillOrder,
  mergeOrSwapCells,
  tickBoardIceCountdownAndSpread,
} from '../src/engine';
import type { BoardCell, BoardLayoutConfig, CustomerOrder } from '../src/types/board';

// Minimal window/document polyfill for Zustand store tests in Node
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

const { useGameStore } = await import('../src/store/useGameStore');

function makeBoard(asciiMap: string[]): BoardCell[][] {
  const layout: BoardLayoutConfig = {
    id: 'test_layout',
    name: 'Test',
    asciiMap,
  };
  return createBoardFromLayout(layout).board;
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('🧪 Running Ice Countdown & Spread v2 tests...');

// 1. Tuning constants sanity
test('ICE_TUNING constants match spec', () => {
  assert.equal(ICE_TUNING.iceSpreadSteps, 10);
  assert.equal(ICE_TUNING.iceMaxRatio, 0.25);
  assert.equal(ICE_TUNING.iceWarningSteps, 3);
  assert.equal(ICE_TUNING.iceAdjacentMergeBonusSteps, 2);
  assert.deepEqual([...ICE_TUNING.initialCountdownCycle], [8, 10, 12]);
});

// 2. Initial ice countdown staggered 8 / 10 / 12
test('initial ice countdowns stagger 8 / 10 / 12 and do not spread simultaneously', () => {
  const layout = LAYOUTS_BY_ID.layout_bagua_ring;
  assert.ok(layout, 'layout_bagua_ring must exist');
  const { board } = createBoardFromLayout(layout);
  const iceCells: BoardCell[] = [];
  for (const row of board) {
    for (const cell of row) {
      if (cell.obstacle === 'ICE') iceCells.push(cell);
    }
  }
  assert.equal(iceCells.length, 6);
  assert.deepEqual(
    iceCells.map((c) => c.iceCountdown),
    [8, 10, 12, 8, 10, 12]
  );
  assert.deepEqual(
    iceCells.map((c) => c.iceMaxCountdown),
    [8, 10, 12, 8, 10, 12]
  );

  let cur = board;
  for (let step = 1; step <= 7; step++) {
    const res = tickBoardIceCountdownAndSpread(cur);
    assert.equal(res.spreadEvents.length, 0, `no spread at step ${step}`);
    cur = res.board;
  }
  // Step 8: only the two 8-step ice cells spread (2 spreads, not all 6)
  const step8 = tickBoardIceCountdownAndSpread(cur);
  assert.equal(step8.spreadEvents.length, 2, 'only 8-step ice cells spread at step 8');
  cur = step8.board;

  // Step 9: no spreads
  const step9 = tickBoardIceCountdownAndSpread(cur);
  assert.equal(step9.spreadEvents.length, 0);
  cur = step9.board;

  // Step 10: only the 10-step ice cells spread (may be capped by 25% ratio)
  const step10 = tickBoardIceCountdownAndSpread(cur);
  assert.ok(step10.spreadEvents.length >= 1 && step10.spreadEvents.length <= 2);
});

// 3. Spread priority: empty first, then lowest-level non-spawner item; Up -> Right -> Down -> Left tie-break; no chain spread
test('spread prioritizes empty cells (Up->Right->Down->Left) and new ice does not chain', () => {
  const board = makeBoard([
    '.....',
    '.....',
    '..I..',
    '.....',
    '.....',
  ]);
  board[2][2].iceCountdown = 1;
  board[2][2].iceMaxCountdown = 10;

  // Up (1,2) is empty -> should spread to (1,2) first
  const res1 = tickBoardIceCountdownAndSpread(board);
  assert.equal(res1.spreadEvents.length, 1);
  assert.deepEqual(res1.spreadEvents[0].to, { row: 1, col: 2 });
  assert.equal(res1.spreadEvents[0].frozeItemId, null);
  assert.equal(res1.board[2][2].iceCountdown, ICE_TUNING.iceSpreadSteps);
  // Newly spread ice has countdown = iceSpreadSteps (did not tick on creation step)
  assert.equal(res1.board[1][2].obstacle, 'ICE');
  assert.equal(res1.board[1][2].iceCountdown, ICE_TUNING.iceSpreadSteps);

  // Now put items on Up (1,2) and Right (2,3), leave Down (3,2) and Left (2,1) empty -> Down (3,2) wins over Left
  const board2 = makeBoard([
    '.....',
    '.....',
    '..I..',
    '.....',
    '.....',
  ]);
  board2[2][2].iceCountdown = 1;
  board2[1][2].itemId = 'tea_1';
  board2[2][3].itemId = 'tea_1';
  const res2 = tickBoardIceCountdownAndSpread(board2);
  assert.equal(res2.spreadEvents.length, 1);
  assert.deepEqual(res2.spreadEvents[0].to, { row: 3, col: 2 });
});

test('when no adjacent empty cell, freezes lowest-level non-spawner item and preserves itemId', () => {
  const board = makeBoard([
    '.....',
    '.....',
    '..I..',
    '.....',
    '.....',
  ]);
  board[2][2].iceCountdown = 1;
  board[1][2].itemId = 'tea_4';       // Up: Lv.4
  board[2][3].itemId = 'tea_2';       // Right: Lv.2
  board[3][2].itemId = 'alchemy_2';   // Down: Lv.2 (tie with Right -> Right wins!)
  board[2][1].itemId = 'tea_3';       // Left: Lv.3

  const res = tickBoardIceCountdownAndSpread(board);
  assert.equal(res.spreadEvents.length, 1);
  assert.deepEqual(res.spreadEvents[0].to, { row: 2, col: 3 });
  assert.equal(res.spreadEvents[0].frozeItemId, 'tea_2');
  assert.equal(res.board[2][3].obstacle, 'ICE');
  assert.equal(res.board[2][3].isLocked, true);
  assert.equal(res.board[2][3].itemId, 'tea_2');
  assert.equal(res.board[2][3].iceCountdown, ICE_TUNING.iceSpreadSteps);
});

// 4. Never spreads to spawner, special terrain, existing obstacle, or VOID; resets countdown when blocked
test('no legal target -> does not spread to spawner/special terrain/obstacle/VOID, resets countdown', () => {
  const board = makeBoard([
    '._V_.',
    '.SIW.',
    '..T..',
    '.....',
    '.....',
  ]);
  // (1,2) is ICE: Up=(0,2)=SPIRIT_VEIN, Right=(1,3)=WEB, Down=(2,2)=TOXIC_MIST, Left=(1,1)=SCORCHED
  board[1][2].iceCountdown = 1;
  const res = tickBoardIceCountdownAndSpread(board);
  assert.equal(res.spreadEvents.length, 0);
  assert.equal(res.board[1][2].iceCountdown, ICE_TUNING.iceSpreadSteps);

  // Also test spawner + VOID surround
  const board2 = makeBoard([
    '._._.',
    '__I__',
    '.....',
    '.....',
  ]);
  board2[1][2].iceCountdown = 1;
  board2[0][2].itemId = 'spawner_tea';
  board2[2][2].itemId = 'spawner_alchemy';
  const res2 = tickBoardIceCountdownAndSpread(board2);
  assert.equal(res2.spreadEvents.length, 0);
  assert.equal(res2.board[0][2].obstacle, 'NONE');
  assert.equal(res2.board[2][2].obstacle, 'NONE');
  assert.equal(res2.board[1][2].iceCountdown, ICE_TUNING.iceSpreadSteps);
});

// 5. Frozen item released after adjacent merge can be moved and delivered
test('frozen item is locked while frozen, then movable and deliverable after ice cracks', () => {
  const board = makeBoard([
    '.....',
    '.....',
    '.....',
    '.....',
  ]);
  // Freeze tea_3 at (1,2)
  board[1][2].itemId = 'tea_3';
  board[1][2].obstacle = 'ICE';
  board[1][2].isLocked = true;
  board[1][2].iceCountdown = 1;
  board[1][2].iceMaxCountdown = 10;

  // Put two tea_1 at (2,1) and (2,2) so merging to (2,2) cracks (1,2)
  board[2][1].itemId = 'tea_1';
  board[2][2].itemId = 'tea_1';

  const order: CustomerOrder = {
    id: 'ord_test',
    slotType: 'quick',
    customerId: 'cust_dandan',
    customerName: '旦旦',
    requirements: [{ itemId: 'tea_3', count: 1 }],
    bonusChips: 50,
    fulfilled: false,
  };

  // While frozen: cannot move and cannot fulfill order
  const blockedMove = mergeOrSwapCells({
    board,
    fromRow: 1,
    fromCol: 2,
    toRow: 1,
    toCol: 3,
    prng: createPrng('ice-rel'),
    starterId: 'starter_boba_king',
  });
  assert.equal(blockedMove.success, false);
  const blockedOrder = fulfillOrder({
    board,
    orders: [order],
    orderId: order.id,
    day: 1,
    activeSpawners: ['spawner_tea'],
    jokers: [],
    recipeLevels: { tea: 1, alchemy: 1 },
    starterId: 'starter_boba_king',
    stepsLeft: 10,
    isFeverActive: false,
    prng: createPrng('ice-ord-1'),
  });
  assert.equal(blockedOrder.success, false);

  // Merge (2,1) -> (2,2) cracks ice at (1,2)
  const mergeRes = mergeOrSwapCells({
    board,
    fromRow: 2,
    fromCol: 1,
    toRow: 2,
    toCol: 2,
    prng: createPrng('ice-rel'),
    starterId: 'starter_boba_king',
  });
  assert.equal(mergeRes.success, true);
  assert.equal(mergeRes.board[1][2].obstacle, 'NONE');
  assert.equal(mergeRes.board[1][2].isLocked, false);
  assert.equal(mergeRes.board[1][2].itemId, 'tea_3');
  assert.equal(mergeRes.board[1][2].iceCountdown, undefined);

  // Now movable!
  const moveRes = mergeOrSwapCells({
    board: mergeRes.board,
    fromRow: 1,
    fromCol: 2,
    toRow: 1,
    toCol: 3,
    prng: mergeRes.prng,
    starterId: 'starter_boba_king',
  });
  assert.equal(moveRes.success, true);
  assert.equal(moveRes.board[1][3].itemId, 'tea_3');

  // Now deliverable!
  const deliverRes = fulfillOrder({
    board: moveRes.board,
    orders: [order],
    orderId: order.id,
    day: 1,
    activeSpawners: ['spawner_tea'],
    jokers: [],
    recipeLevels: { tea: 1, alchemy: 1 },
    starterId: 'starter_boba_king',
    stepsLeft: 10,
    isFeverActive: false,
    prng: moveRes.prng,
  });
  assert.equal(deliverRes.success, true);
});

// 6. 25% cap stops spread (denominator = playable non-VOID cells only)
test('25% playable-cell cap prevents spread and resets countdown', () => {
  // 4x4 with 4 VOID corners = 12 playable cells -> 25% = 3 ice cells
  const board = makeBoard([
    '_.._',
    'III.',
    '....',
    '_.._',
  ]);
  board[1][0].iceCountdown = 1;
  board[1][1].iceCountdown = 5;
  board[1][2].iceCountdown = 7;

  const res = tickBoardIceCountdownAndSpread(board);
  assert.equal(res.spreadEvents.length, 0, '3/12 = 25% cap must stop spread');
  assert.equal(res.board[1][0].iceCountdown, ICE_TUNING.iceSpreadSteps);
  assert.equal(res.board[1][1].iceCountdown, 4);
  assert.equal(res.board[1][2].iceCountdown, 6);
});

// 7. Merge clearance takes priority over spread; uncleared adjacent ice gets +2 capped at initial max
test('adjacent merge clears ice (even at 0/1 countdown) and boosts uncleared adjacent ice +2 capped', () => {
  const board = makeBoard([
    '.....',
    '.....',
    '.....',
    '.....',
  ]);
  // Merge from (2,1) -> (2,2):
  // - (1,2) is orthogonally adjacent to merge target (2,2) with countdown 0 -> MUST be cleared, NOT spread
  // - (2,0) is orthogonally adjacent to merge source (2,1) with countdown 5, max 8 -> becomes 7
  // - (1,1) is orthogonally adjacent to merge source (2,1) with countdown 7, max 8 -> capped at 8
  board[2][1].itemId = 'tea_1';
  board[2][2].itemId = 'tea_1';

  board[1][2].obstacle = 'ICE';
  board[1][2].isLocked = true;
  board[1][2].iceCountdown = 0;
  board[1][2].iceMaxCountdown = 8;

  board[2][0].obstacle = 'ICE';
  board[2][0].isLocked = true;
  board[2][0].iceCountdown = 5;
  board[2][0].iceMaxCountdown = 8;

  board[1][1].obstacle = 'ICE';
  board[1][1].isLocked = true;
  board[1][1].iceCountdown = 7;
  board[1][1].iceMaxCountdown = 8;

  const res = mergeOrSwapCells({
    board,
    fromRow: 2,
    fromCol: 1,
    toRow: 2,
    toCol: 2,
    prng: createPrng('ice-prio'),
    starterId: 'starter_boba_king',
  });
  assert.equal(res.success, true);
  assert.equal(res.board[1][2].obstacle, 'NONE', 'target-adjacent ice cleared');
  assert.equal(res.board[2][0].obstacle, 'ICE');
  assert.equal(res.board[2][0].iceCountdown, 7, 'uncleared source-adjacent ice +2');
  assert.equal(res.board[1][1].obstacle, 'ICE');
  assert.equal(res.board[1][1].iceCountdown, 8, 'uncleared source-adjacent ice capped at max 8');
});

// 8. Step counting in real Zustand store: ONLY spawner tap (normal + Fever) decrements; merge/move/recycle/deliver/drag-cancel/failed-tap do NOT
test('store step counting: only successful spawner tap (incl. Fever free spawn) ticks ice', () => {
  memStorage.clear();
  useGameStore.getState().selectSeasonBand('normal');
  useGameStore.getState().selectLicenseAndStart('license_shaker');
  // Put board into clean IDLE state with known spawner, ice, and items
  const s0 = useGameStore.getState();
  const cleanBoard = makeBoard([
    '......',
    '......',
    '......',
    '......',
    '......',
  ]);
  cleanBoard[0][0].itemId = 'spawner_tea';
  cleanBoard[2][2].obstacle = 'ICE';
  cleanBoard[2][2].isLocked = true;
  cleanBoard[2][2].iceCountdown = 6;
  cleanBoard[2][2].iceMaxCountdown = 10;
  cleanBoard[4][0].itemId = 'tea_1';
  cleanBoard[4][1].itemId = 'tea_1';
  cleanBoard[4][3].itemId = 'tea_2';
  cleanBoard[4][4].itemId = 'tea_3';

  const testOrder: CustomerOrder = {
    id: 'ord_store_test',
    slotType: 'quick',
    customerId: 'cust_dandan',
    customerName: '旦旦',
    requirements: [{ itemId: 'tea_3', count: 1 }],
    bonusChips: 50,
    fulfilled: false,
  };

  useGameStore.setState({
    phase: 'IDLE',
    showStarterSelect: false,
    activeEpisode: null,
    activeDayGuideDay: null,
    board: cleanBoard,
    rows: 5,
    cols: 6,
    stepsLeft: 10,
    orders: [testOrder],
    iceSpreadAnim: null,
    feverRemainingMs: 0,
    feverFreeSpawnsLeft: 0,
    stepTickCount: 0,
    targetScore: 999999,
  });

  // 1) Normal spawner tap -> countdown 6 -> 5
  useGameStore.getState().tapCell(0, 0);
  assert.equal(useGameStore.getState().board[2][2].iceCountdown, 5);

  // 2) Fever free spawner tap -> countdown 5 -> 4
  useGameStore.setState({ feverRemainingMs: 8000, feverFreeSpawnsLeft: 3 });
  useGameStore.getState().tapCell(0, 0);
  assert.equal(useGameStore.getState().board[2][2].iceCountdown, 4);

  // 3) Move item (4,3) -> (4,2): must NOT decrement
  useGameStore.getState().dropItem(4, 3, 4, 2);
  assert.equal(useGameStore.getState().board[2][2].iceCountdown, 4);

  // 4) Merge items (4,0) -> (4,1): must NOT decrement
  useGameStore.getState().dropItem(4, 0, 4, 1);
  assert.equal(useGameStore.getState().board[2][2].iceCountdown, 4);

  // 5) Recycle item at (4,2): must NOT decrement
  useGameStore.getState().recycleItem(4, 2);
  assert.equal(useGameStore.getState().board[2][2].iceCountdown, 4);

  // 6) Drag cancel: must NOT decrement
  useGameStore.getState().startDragging(4, 1);
  useGameStore.getState().endDragging();
  assert.equal(useGameStore.getState().board[2][2].iceCountdown, 4);

  // 7) Submit order (consumes tea_3 at (4,4)): must NOT decrement
  useGameStore.getState().submitOrder('ord_store_test');
  assert.equal(useGameStore.getState().board[2][2].iceCountdown, 4);

  // 8) Failed spawner tap (NO_STEPS): must NOT decrement
  useGameStore.setState({ stepsLeft: 0, feverRemainingMs: 0, feverFreeSpawnsLeft: 0, phase: 'IDLE' });
  useGameStore.getState().tapCell(0, 0);
  assert.equal(useGameStore.getState().board[2][2].iceCountdown, 4);

  // Keep reference to s0 to avoid unused warning
  assert.ok(s0);
});

// 9. Input lock during ice spread animation
test('spread animation locks board input until completeIceSpreadAnim unlocks it', () => {
  const board = makeBoard([
    '.....',
    '.....',
    '..I..',
    '.....',
    '.....',
  ]);
  board[0][0].itemId = 'spawner_tea';
  board[2][2].iceCountdown = 1;
  board[2][2].iceMaxCountdown = 10;

  useGameStore.setState({
    phase: 'IDLE',
    showStarterSelect: false,
    board,
    rows: 5,
    cols: 5,
    stepsLeft: 5,
    iceSpreadAnim: null,
    targetScore: 999999,
  });

  // Tap spawner -> triggers spread -> sets iceSpreadAnim
  useGameStore.getState().tapCell(0, 0);
  const anim = useGameStore.getState().iceSpreadAnim;
  assert.ok(anim, 'iceSpreadAnim should be active after spread');
  assert.equal(anim.events.length, 1);
  const stepsBeforeLockedTap = useGameStore.getState().stepsLeft;

  // Attempt another spawner tap while animation is active -> must be ignored
  useGameStore.getState().tapCell(0, 0);
  assert.equal(useGameStore.getState().stepsLeft, stepsBeforeLockedTap, 'tap must be ignored during spread anim');

  // Complete animation -> input unlocks
  useGameStore.getState().completeIceSpreadAnim(anim.id);
  assert.equal(useGameStore.getState().iceSpreadAnim, null);
  useGameStore.getState().tapCell(0, 0);
  assert.equal(useGameStore.getState().stepsLeft, stepsBeforeLockedTap - 1, 'tap works after unlock');
});

// 10. Repeated spread does not cause empty-cell softlock (game remains playable via merge/deliver)
test('repeated spreads hitting 25% cap or full board still allow merge and order delivery', () => {
  const board = makeBoard([
    '....',
    '....',
    '....',
    '....',
  ]);
  // 16 playable cells -> 25% cap = 4 ice cells
  board[0][0].itemId = 'spawner_tea';
  board[0][1].obstacle = 'ICE';
  board[0][1].isLocked = true;
  board[0][1].iceCountdown = 1;
  board[0][1].iceMaxCountdown = 10;

  // Fill remaining cells with mergeable items
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (board[r][c].obstacle === 'NONE' && board[r][c].itemId === null) {
        board[r][c].itemId = 'tea_1';
      }
    }
  }

  let cur = board;
  for (let i = 0; i < 40; i++) {
    cur = tickBoardIceCountdownAndSpread(cur).board;
  }

  const iceCount = cur.flat().filter((c) => c.obstacle === 'ICE').length;
  assert.equal(iceCount, 4, 'ice count stops at 25% cap (4/16)');

  const order: CustomerOrder = {
    id: 'ord_full',
    slotType: 'quick',
    customerId: 'cust_dandan',
    customerName: '旦旦',
    requirements: [{ itemId: 'tea_1', count: 1 }],
    bonusChips: 30,
    fulfilled: false,
  };
  const report = detectSoftlock({
    board: cur,
    orders: [order],
    stepsLeft: 5,
    flipTableUsed: false,
  });
  assert.equal(report.status, 'OK');
  assert.ok(report.validMerges.length > 0, 'merges still available');
  assert.ok(report.fulfillableOrderIds.includes('ord_full'), 'orders still deliverable');
});

console.log(`✅ All ${passed} Ice Countdown & Spread v2 tests passed!`);
