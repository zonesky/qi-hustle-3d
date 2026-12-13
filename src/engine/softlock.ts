import { SPAWNERS_BY_ID } from '../data';
import type { BoardCell, CustomerOrder } from '../types/board';
import {
  canMergeItems,
  cloneBoard,
  countEmptyPlayableCells,
  findCorridorPath,
  getPlayableCells,
} from './board';

export interface MergePair {
  from: { row: number; col: number };
  to: { row: number; col: number };
  resultItemId: string;
  isDarkCuisine: boolean;
}

export type SoftlockStatus =
  | 'OK'
  | 'RECYCLE_RECOMMENDED'
  | 'FLIP_TABLE_TRIGGERED'
  | 'HARD_LOCKED';

export interface SoftlockReport {
  status: SoftlockStatus;
  emptyCellCount: number;
  validMerges: MergePair[];
  fulfillableOrderIds: string[];
  hasRecyclableItem: boolean;
  highlightRecycleBin: boolean;
  shouldFlipTable: boolean;
  canHarvestAtZeroSteps: boolean;
  shouldSettleStage: boolean;
}

/**
 * Find all legal merge pairs (same-item or dark cuisine) among unlocked playable cells.
 */
export function findValidMerges(board: BoardCell[][]): MergePair[] {
  const unlockedItems = getPlayableCells(board).filter(
    (c) =>
      c.obstacle === 'NONE' &&
      !c.isLocked &&
      c.itemId !== null &&
      !SPAWNERS_BY_ID[c.itemId]
  );

  const pairs: MergePair[] = [];
  for (let i = 0; i < unlockedItems.length; i++) {
    for (let j = i + 1; j < unlockedItems.length; j++) {
      const a = unlockedItems[i];
      const b = unlockedItems[j];
      const check = canMergeItems(a.itemId!, b.itemId!);
      if (
        check.canMerge &&
        check.resultItemId &&
        findCorridorPath(
          board,
          { row: a.row, col: a.col },
          { row: b.row, col: b.col }
        ) !== null
      ) {
        pairs.push({
          from: { row: a.row, col: a.col },
          to: { row: b.row, col: b.col },
          resultItemId: check.resultItemId,
          isDarkCuisine: check.isDarkCuisine,
        });
      }
    }
  }
  return pairs;
}

/**
 * Return IDs of unfulfilled orders whose requirements are currently satisfied by unlocked items on the board.
 */
export function findFulfillableOrderIds(
  board: BoardCell[][],
  orders: CustomerOrder[]
): string[] {
  const itemCounts = new Map<string, number>();
  for (const cell of getPlayableCells(board)) {
    if (
      cell.obstacle === 'NONE' &&
      !cell.isLocked &&
      cell.itemId !== null &&
      !SPAWNERS_BY_ID[cell.itemId]
    ) {
      itemCounts.set(cell.itemId, (itemCounts.get(cell.itemId) ?? 0) + 1);
    }
  }

  const fulfillable: string[] = [];
  for (const order of orders) {
    if (order.fulfilled) continue;
    let ok = true;
    for (const req of order.requirements) {
      if ((itemCounts.get(req.itemId) ?? 0) < req.count) {
        ok = false;
        break;
      }
    }
    if (ok) {
      fulfillable.push(order.id);
    }
  }
  return fulfillable;
}

/**
 * Check if any unlocked non-spawner item can be dragged to the recycle bin.
 */
export function hasRecyclableItems(board: BoardCell[][]): boolean {
  return getPlayableCells(board).some(
    (c) =>
      c.obstacle === 'NONE' &&
      !c.isLocked &&
      c.itemId !== null &&
      !SPAWNERS_BY_ID[c.itemId]
  );
}

/**
 * Detect softlock state and 0-step harvest grace period.
 * Called every time the game returns to IDLE.
 */
export function detectSoftlock(params: {
  board: BoardCell[][];
  orders: CustomerOrder[];
  stepsLeft: number;
  flipTableUsed: boolean;
  maxOverdraftSteps?: number;
}): SoftlockReport {
  const { board, orders, stepsLeft, flipTableUsed, maxOverdraftSteps = 0 } = params;
  const emptyCellCount = countEmptyPlayableCells(board);
  const validMerges = findValidMerges(board);
  const fulfillableOrderIds = findFulfillableOrderIds(board, orders);
  const hasRecyclable = hasRecyclableItems(board);

  const effectiveStepsLeft = stepsLeft + maxOverdraftSteps;
  const canHarvestAtZeroSteps =
    effectiveStepsLeft <= 0 && (validMerges.length > 0 || fulfillableOrderIds.length > 0);
  const shouldSettleStage = effectiveStepsLeft <= 0 && !canHarvestAtZeroSteps;

  if (
    emptyCellCount === 0 &&
    validMerges.length === 0 &&
    fulfillableOrderIds.length === 0
  ) {
    if (hasRecyclable) {
      return {
        status: 'RECYCLE_RECOMMENDED',
        emptyCellCount,
        validMerges,
        fulfillableOrderIds,
        hasRecyclableItem: true,
        highlightRecycleBin: true,
        shouldFlipTable: false,
        canHarvestAtZeroSteps,
        shouldSettleStage,
      };
    }

    return {
      status: flipTableUsed ? 'HARD_LOCKED' : 'FLIP_TABLE_TRIGGERED',
      emptyCellCount,
      validMerges,
      fulfillableOrderIds,
      hasRecyclableItem: false,
      highlightRecycleBin: false,
      shouldFlipTable: !flipTableUsed,
      canHarvestAtZeroSteps,
      shouldSettleStage,
    };
  }

  return {
    status: 'OK',
    emptyCellCount,
    validMerges,
    fulfillableOrderIds,
    hasRecyclableItem: hasRecyclable,
    highlightRecycleBin: false,
    shouldFlipTable: false,
    canHarvestAtZeroSteps,
    shouldSettleStage,
  };
}

/**
 * Ahong's emergency Flip-Table rescue (max once per stage):
 * Shatters up to 2 outermost obstacles and clears up to 2 non-spawner items.
 */
export function triggerAhongFlipTable(board: BoardCell[][]): {
  board: BoardCell[][];
  shatteredCount: number;
  clearedItemCount: number;
} {
  const nextBoard = cloneBoard(board);
  const rows = nextBoard.length;
  const cols = nextBoard[0]?.length ?? 0;
  const centerR = (rows - 1) / 2;
  const centerC = (cols - 1) / 2;

  // Shatter up to 2 outermost obstacles (excluding VOID)
  const obstacleCells = getPlayableCells(nextBoard)
    .filter((c) => c.obstacle !== 'NONE')
    .sort(
      (a, b) =>
        Math.abs(b.row - centerR) +
        Math.abs(b.col - centerC) -
        (Math.abs(a.row - centerR) + Math.abs(a.col - centerC))
    );

  let shatteredCount = 0;
  for (const cell of obstacleCells.slice(0, 2)) {
    nextBoard[cell.row][cell.col].obstacle = 'NONE';
    nextBoard[cell.row][cell.col].isLocked = false;
    nextBoard[cell.row][cell.col].iceCountdown = undefined;
    nextBoard[cell.row][cell.col].iceMaxCountdown = undefined;
    shatteredCount++;
  }

  // Clear up to 2 non-spawner items to guarantee breathing room
  const itemCells = getPlayableCells(nextBoard).filter(
    (c) => c.obstacle === 'NONE' && c.itemId !== null && !SPAWNERS_BY_ID[c.itemId]
  );

  let clearedItemCount = 0;
  for (const cell of itemCells.slice(0, 2)) {
    nextBoard[cell.row][cell.col].itemId = null;
    nextBoard[cell.row][cell.col].spiritInfused = false;
    clearedItemCount++;
  }

  return {
    board: nextBoard,
    shatteredCount,
    clearedItemCount,
  };
}
