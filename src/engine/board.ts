import {
  ALL_TOPPING_IDS,
  DARK_RECIPES_BY_RESULT_ID,
  ICE_TUNING,
  ITEMS_BY_ID,
  JOKERS_BY_ID,
  LAYOUTS,
  LICENSE_TUNING,
  MAX_ITEM_TOPPINGS,
  SPAWNERS_BY_ID,
  STAGES_BY_DAY,
  findDarkRecipe,
  getNextMergeItemId,
  getUnlockedFeaturesForDay,
  resolveLicenseModifiers,
} from '../data';
import type {
  BoardCell,
  BoardLayoutConfig,
  CellObstacle,
  CellTerrain,
  DarkRecipeDefinition,
  GridCoord,
  ItemTopping,
  LicenseId,
  LicenseModifiers,
  MergeOrSwapResult,
  PrngState,
  ShopBoosterId,
  SpecialBrewSkillId,
  StageConfig,
  StarterId,
} from '../types/board';
import { getEffectiveTerrainCooldown } from './licenses';
import { nextFloat, pickOne, shuffleArray } from './prng';
import {
  calculateMergeComboScore,
  getComboMultiplier,
  getNextComboCount,
} from './scoring';

export type { MergeOrSwapResult };

export const MAX_BOARD_DIM = 8;

export interface TapSpawnerResult {
  success: boolean;
  reason?: 'NO_STEPS' | 'BOARD_FULL' | 'INVALID_SPAWNER' | 'SPAWNER_DISABLED';
  board: BoardCell[][];
  stepsLeft: number;
  spawnedItemId: string | null;
  spawnedAt: { row: number; col: number } | null;
  isByproduct: boolean;
  prdByproductMisses: number;
  usedOverdraft?: boolean;
  prng: PrngState;
}

export interface RecycleResult {
  success: boolean;
  reason?: 'INVALID_CELL' | 'EMPTY_CELL' | 'LOCKED_CELL' | 'CANNOT_RECYCLE_SPAWNER';
  board: BoardCell[][];
  recycledItemId: string | null;
  goldEarned: number;
}

export interface ThunderStrikeResult {
  triggered: boolean;
  target: { row: number; col: number } | null;
  outcome: 'UPGRADED' | 'SCORCHED' | 'NONE';
  board: BoardCell[][];
  prng: PrngState;
}

export interface AutoMergeResult {
  merged: boolean;
  from: { row: number; col: number } | null;
  to: { row: number; col: number } | null;
  resultItemId: string | null;
  bonusScore: number;
  board: BoardCell[][];
}

export interface ToxicMistSpreadResult {
  spread: boolean;
  target: GridCoord | null;
  board: BoardCell[][];
  prng: PrngState;
}

export interface GoblinMoveResult {
  moved: boolean;
  from: GridCoord | null;
  to: GridCoord | null;
  board: BoardCell[][];
  prng: PrngState;
}

export interface IceSpreadEvent {
  from: GridCoord;
  to: GridCoord;
  frozeItemId: string | null;
}

export interface IceTickResult {
  board: BoardCell[][];
  spreadEvents: IceSpreadEvent[];
  hasUrgentOneStepIce: boolean;
}

function charToCellSpec(ch: string): {
  terrain: CellTerrain;
  obstacle: CellObstacle;
  isLocked: boolean;
} {
  switch (ch) {
    case '_':
      return { terrain: 'VOID', obstacle: 'NONE', isLocked: false };
    case 'V':
      return { terrain: 'SPIRIT_VEIN', obstacle: 'NONE', isLocked: false };
    case 'S':
      return { terrain: 'SCORCHED', obstacle: 'NONE', isLocked: false };
    case 'T':
      return { terrain: 'TOXIC_MIST', obstacle: 'NONE', isLocked: false };
    case 'W':
      return { terrain: 'NORMAL', obstacle: 'WEB', isLocked: true };
    case 'I':
      return { terrain: 'NORMAL', obstacle: 'ICE', isLocked: true };
    case 'R':
      return { terrain: 'NORMAL', obstacle: 'RUBBLE', isLocked: true };
    case '.':
    default:
      return { terrain: 'NORMAL', obstacle: 'NONE', isLocked: false };
  }
}

export function cloneBoard(board: BoardCell[][]): BoardCell[][] {
  return board.map((row) =>
    row.map((cell) => ({
      ...cell,
      ...(cell.toppings ? { toppings: [...cell.toppings] } : {}),
    }))
  );
}

/**
 * Parse an irregular ASCII layout into a 2D BoardCell matrix (up to 8x8).
 */
export function createBoardFromLayout(layout: BoardLayoutConfig): {
  board: BoardCell[][];
  rows: number;
  cols: number;
} {
  const rows = Math.min(layout.asciiMap.length, MAX_BOARD_DIM);
  const cols = Math.min(
    layout.asciiMap.reduce((max, line) => Math.max(max, line.length), 0),
    MAX_BOARD_DIM
  );

  const board: BoardCell[][] = [];
  let iceIndex = 0;
  for (let r = 0; r < rows; r++) {
    const line = layout.asciiMap[r] ?? '';
    const rowCells: BoardCell[] = [];
    for (let c = 0; c < cols; c++) {
      const ch = c < line.length ? line[c] : '_';
      const spec = charToCellSpec(ch);
      const cell: BoardCell = {
        row: r,
        col: c,
        terrain: spec.terrain,
        obstacle: spec.obstacle,
        itemId: null,
        isLocked: spec.isLocked,
      };
      if (spec.obstacle === 'ICE') {
        const initCd =
          ICE_TUNING.initialCountdownCycle[iceIndex % ICE_TUNING.initialCountdownCycle.length];
        iceIndex++;
        cell.iceCountdown = initCd;
        cell.iceMaxCountdown = initCd;
      }
      rowCells.push(cell);
    }
    board.push(rowCells);
  }

  return { board, rows, cols };
}

export function isValidCoord(board: BoardCell[][], row: number, col: number): boolean {
  return row >= 0 && row < board.length && col >= 0 && col < (board[0]?.length ?? 0);
}

/**
 * Return all non-VOID cells on the board.
 */
export function getPlayableCells(board: BoardCell[][]): BoardCell[] {
  const result: BoardCell[] = [];
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      if (board[r][c].terrain !== 'VOID') {
        result.push(board[r][c]);
      }
    }
  }
  return result;
}

/**
 * Return all non-VOID, obstacle-free, empty cells on the board.
 */
export function getEmptyPlayableCells(board: BoardCell[][]): BoardCell[] {
  const result: BoardCell[] = [];
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      const cell = board[r][c];
      if (cell.terrain !== 'VOID' && cell.obstacle === 'NONE' && cell.itemId === null) {
        result.push(cell);
      }
    }
  }
  return result;
}

/**
 * Count empty playable cells (strictly excludes VOID and obstacles).
 */
export function countEmptyPlayableCells(board: BoardCell[][]): number {
  return getEmptyPlayableCells(board).length;
}

/**
 * Orthogonal neighbors strictly excluding out-of-bounds and VOID cells.
 */
export function getNeighbors(board: BoardCell[][], row: number, col: number): BoardCell[] {
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  const neighbors: BoardCell[] = [];
  for (const [dr, dc] of dirs) {
    const nr = row + dr;
    const nc = col + dc;
    if (isValidCoord(board, nr, nc) && board[nr][nc].terrain !== 'VOID') {
      neighbors.push(board[nr][nc]);
    }
  }
  return neighbors;
}

const CORRIDOR_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

/**
 * Find shortest 4-directional corridor path from `from` to `to`.
 * Adjacent 1-tile moves are allowed directly when `to` is valid, non-VOID, unlocked, and obstacle-free.
 * Longer paths require every intermediate cell to be empty, non-VOID, unlocked, and obstacle-free.
 */
export function findCorridorPath(
  board: BoardCell[][],
  from: GridCoord,
  to: GridCoord
): GridCoord[] | null {
  if (!isValidCoord(board, from.row, from.col) || !isValidCoord(board, to.row, to.col)) {
    return null;
  }
  if (from.row === to.row && from.col === to.col) {
    return null;
  }

  const fromCell = board[from.row][from.col];
  const toCell = board[to.row][to.col];

  if (
    fromCell.terrain === 'VOID' ||
    fromCell.isLocked ||
    fromCell.obstacle !== 'NONE' ||
    toCell.terrain === 'VOID' ||
    toCell.isLocked ||
    toCell.obstacle !== 'NONE'
  ) {
    return null;
  }

  const manhattan = Math.abs(from.row - to.row) + Math.abs(from.col - to.col);
  if (manhattan === 1) {
    return [
      { row: from.row, col: from.col },
      { row: to.row, col: to.col },
    ];
  }

  const rows = board.length;
  const cols = board[0]?.length ?? 0;
  const visited: boolean[][] = Array.from({ length: rows }, () =>
    Array<boolean>(cols).fill(false)
  );
  const parent: Array<Array<GridCoord | null>> = Array.from({ length: rows }, () =>
    Array<GridCoord | null>(cols).fill(null)
  );

  const queue: GridCoord[] = [{ row: from.row, col: from.col }];
  visited[from.row][from.col] = true;

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    for (const [dr, dc] of CORRIDOR_DIRS) {
      const nr = curr.row + dr;
      const nc = curr.col + dc;
      if (!isValidCoord(board, nr, nc) || visited[nr][nc]) continue;

      if (nr === to.row && nc === to.col) {
        const path: GridCoord[] = [{ row: to.row, col: to.col }];
        let trace: GridCoord | null = curr;
        while (trace) {
          path.push({ row: trace.row, col: trace.col });
          trace = parent[trace.row][trace.col];
        }
        path.reverse();
        return path;
      }

      const nextCell = board[nr][nc];
      if (
        nextCell.terrain !== 'VOID' &&
        nextCell.obstacle === 'NONE' &&
        !nextCell.isLocked &&
        nextCell.itemId === null
      ) {
        visited[nr][nc] = true;
        parent[nr][nc] = curr;
        queue.push({ row: nr, col: nc });
      }
    }
  }

  return null;
}

/**
 * Return true if any cell along `path` (start, intermediate, or end) is SPIRIT_VEIN.
 */
export function doesPathTouchSpiritVein(board: BoardCell[][], path: GridCoord[]): boolean {
  return path.some((coord) => board[coord.row]?.[coord.col]?.terrain === 'SPIRIT_VEIN');
}

/**
 * Place active spawners and starter-specific terrain/items on a fresh board.
 */
export function initializeStageBoard(params: {
  layout: BoardLayoutConfig;
  activeSpawners: Array<'spawner_tea' | 'spawner_alchemy'>;
  starterId: StarterId;
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
  prng: PrngState;
  pendingBoosters?: ShopBoosterId[];
}): {
  board: BoardCell[][];
  rows: number;
  cols: number;
  prng: PrngState;
} {
  const { board, rows, cols } = createBoardFromLayout(params.layout);
  let currentPrng = params.prng;
  const mods =
    params.licenseModifiers ?? resolveLicenseModifiers(params.licenseId, params.starterId);
  const allowedSpawners = mods.activeSpawners ?? params.activeSpawners;

  // Effective spawners respect both stage config and active license/starter whitelist
  const effectiveSpawners = params.activeSpawners.filter((s) =>
    allowedSpawners.includes(s)
  );

  // Place spawners on clean NORMAL/SPIRIT_VEIN cells, preferring top/center playable slots
  const emptyCells = getEmptyPlayableCells(board);
  for (let i = 0; i < effectiveSpawners.length && emptyCells.length > 0; i++) {
    const spawnerId = effectiveSpawners[i];
    // Pick deterministic well-spaced positions: first near top-left/center, second near top-right/center
    const targetIdx =
      i === 0
        ? Math.min(1, emptyCells.length - 1)
        : Math.max(0, Math.min(emptyCells.length - 1, Math.floor(emptyCells.length / 2)));
    const chosen = emptyCells.splice(targetIdx, 1)[0];
    board[chosen.row][chosen.col].itemId = spawnerId;
  }

  // License / Starter: initial TOXIC_MIST cells (e.g. Toxic license: 2 per stage)
  const initialMistCells = mods.initialToxicMistCells ?? 0;
  if (initialMistCells > 0) {
    const candidates = getEmptyPlayableCells(board).filter((c) => c.terrain === 'NORMAL');
    let placed = 0;
    let pool = [...candidates];
    while (placed < initialMistCells && pool.length > 0) {
      const { item: picked, nextPrng } = pickOne(currentPrng, pool);
      currentPrng = nextPrng;
      board[picked.row][picked.col].terrain = 'TOXIC_MIST';
      pool = pool.filter((c) => !(c.row === picked.row && c.col === picked.col));
      placed++;
    }
  }

  return { board, rows, cols, prng: currentPrng };
}

/**
 * Tap a spawner on the board. Costs -1 step.
 * Uses PRD for byproduct chance (base 15%, +15% per miss, guaranteed on 6th).
 */
export function tapSpawner(params: {
  board: BoardCell[][];
  row: number;
  col: number;
  stepsLeft: number;
  prng: PrngState;
  prdByproductMisses: number;
  starterId: StarterId;
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
  maxOverdraftSteps?: number;
  freeSpawn?: boolean;
}): TapSpawnerResult {
  const {
    board,
    row,
    col,
    stepsLeft,
    prng,
    prdByproductMisses,
    starterId,
    licenseId,
    licenseModifiers,
    maxOverdraftSteps = 0,
    freeSpawn = false,
  } = params;
  const mods = licenseModifiers ?? resolveLicenseModifiers(licenseId, starterId);

  if (!isValidCoord(board, row, col)) {
    return {
      success: false,
      reason: 'INVALID_SPAWNER',
      board,
      stepsLeft,
      spawnedItemId: null,
      spawnedAt: null,
      isByproduct: false,
      prdByproductMisses,
      prng,
    };
  }

  const cell = board[row][col];
  const spawnerId = cell.itemId;
  const spawner = spawnerId ? SPAWNERS_BY_ID[spawnerId] : undefined;
  if (!spawner || cell.terrain === 'VOID') {
    return {
      success: false,
      reason: 'INVALID_SPAWNER',
      board,
      stepsLeft,
      spawnedItemId: null,
      spawnedAt: null,
      isByproduct: false,
      prdByproductMisses,
      prng,
    };
  }

  const allowedSpawners = mods.activeSpawners ?? ['spawner_tea', 'spawner_alchemy'];
  if (!allowedSpawners.includes(spawner.id as 'spawner_tea' | 'spawner_alchemy')) {
    return {
      success: false,
      reason: 'SPAWNER_DISABLED',
      board,
      stepsLeft,
      spawnedItemId: null,
      spawnedAt: null,
      isByproduct: false,
      prdByproductMisses,
      prng,
    };
  }

  if (!freeSpawn && stepsLeft <= -maxOverdraftSteps) {
    return {
      success: false,
      reason: 'NO_STEPS',
      board,
      stepsLeft,
      spawnedItemId: null,
      spawnedAt: null,
      isByproduct: false,
      prdByproductMisses,
      prng,
    };
  }

  const emptyCells = getEmptyPlayableCells(board);
  if (emptyCells.length === 0) {
    return {
      success: false,
      reason: 'BOARD_FULL',
      board,
      stepsLeft,
      spawnedItemId: null,
      spawnedAt: null,
      isByproduct: false,
      prdByproductMisses,
      prng,
    };
  }

  // Prefer empty playable cells adjacent to the spawner if available, else any empty playable cell
  const adjacentEmpty = getNeighbors(board, row, col).filter(
    (n) => n.obstacle === 'NONE' && n.itemId === null
  );
  const candidatePool = adjacentEmpty.length > 0 ? adjacentEmpty : emptyCells;

  const { item: targetCell, nextPrng: prngAfterPick } = pickOne(prng, candidatePool);

  // PRD byproduct roll: base 0.15 + 0.15 * misses (guaranteed on 6th by default, scaled by license)
  const byproductMult = mods.byproductChanceMultiplier ?? 1.0;
  const pityThreshold =
    byproductMult < 1
      ? Math.ceil(LICENSE_TUNING.defaultByproductPityMisses / Math.max(0.05, byproductMult))
      : LICENSE_TUNING.defaultByproductPityMisses;
  const chance =
    prdByproductMisses >= pityThreshold
      ? 1.0
      : (spawner.byproductBaseChance + prdByproductMisses * 0.15) * byproductMult;
  const { value: roll, nextPrng: prngAfterRoll } = nextFloat(prngAfterPick);
  const isByproduct = roll < chance;
  const spawnedItemId = isByproduct ? spawner.byproductItemId : spawner.primaryItemId;
  const nextMisses = isByproduct ? 0 : prdByproductMisses + 1;

  const nextBoard = cloneBoard(board);
  nextBoard[targetCell.row][targetCell.col].itemId = spawnedItemId;

  const usedOverdraft = !freeSpawn && stepsLeft <= 0;

  return {
    success: true,
    board: nextBoard,
    stepsLeft: freeSpawn ? stepsLeft : stepsLeft - 1,
    spawnedItemId,
    spawnedAt: { row: targetCell.row, col: targetCell.col },
    isByproduct,
    prdByproductMisses: nextMisses,
    usedOverdraft,
    prng: prngAfterRoll,
  };
}

/**
 * Check if two item IDs can merge (standard same-item merge or cross-line dark cuisine).
 */
export function canMergeItems(
  itemAId: string,
  itemBId: string
): {
  canMerge: boolean;
  resultItemId: string | null;
  isDarkCuisine: boolean;
  darkRecipe: DarkRecipeDefinition | null;
} {
  if (SPAWNERS_BY_ID[itemAId] || SPAWNERS_BY_ID[itemBId]) {
    return { canMerge: false, resultItemId: null, isDarkCuisine: false, darkRecipe: null };
  }

  if (itemAId === itemBId) {
    const nextId = getNextMergeItemId(itemAId);
    if (nextId) {
      return { canMerge: true, resultItemId: nextId, isDarkCuisine: false, darkRecipe: null };
    }
    return { canMerge: false, resultItemId: null, isDarkCuisine: false, darkRecipe: null };
  }

  const dark = findDarkRecipe(itemAId, itemBId);
  if (dark) {
    return {
      canMerge: true,
      resultItemId: dark.resultItemId,
      isDarkCuisine: true,
      darkRecipe: dark,
    };
  }

  return { canMerge: false, resultItemId: null, isDarkCuisine: false, darkRecipe: null };
}

export interface MergeGroupCluster {
  itemId: string;
  size: number;
  groupKind: '3_TO_1' | '5_TO_2';
  anchor: GridCoord;
  cells: GridCoord[];
  consumedCells3: GridCoord[];
  consumedCells5: GridCoord[];
}

/**
 * Deterministically select the exact `count` cells (including `anchor`) that will be consumed.
 */
export function selectMergeGroupConsumedCells(
  cells: readonly GridCoord[],
  anchor: GridCoord,
  count: number
): GridCoord[] {
  const others = cells
    .filter((c) => !(c.row === anchor.row && c.col === anchor.col))
    .sort((a, b) => {
      const da = Math.abs(a.row - anchor.row) + Math.abs(a.col - anchor.col);
      const db = Math.abs(b.row - anchor.row) + Math.abs(b.col - anchor.col);
      if (da !== db) return da - db;
      if (a.row !== b.row) return a.row - b.row;
      return a.col - b.col;
    });
  return [anchor, ...others.slice(0, Math.max(0, count - 1))];
}

function pickClusterAnchor(cells: GridCoord[]): GridCoord {
  const avgRow = cells.reduce((acc, c) => acc + c.row, 0) / cells.length;
  const avgCol = cells.reduce((acc, c) => acc + c.col, 0) / cells.length;
  let best = cells[0];
  let bestDist = Math.abs(best.row - avgRow) + Math.abs(best.col - avgCol);
  for (let i = 1; i < cells.length; i++) {
    const c = cells[i];
    const dist = Math.abs(c.row - avgRow) + Math.abs(c.col - avgCol);
    if (
      dist < bestDist - 1e-9 ||
      (Math.abs(dist - bestDist) <= 1e-9 &&
        (c.row < best.row || (c.row === best.row && c.col < best.col)))
    ) {
      best = c;
      bestDist = dist;
    }
  }
  return best;
}

function getConnectedSameItemCluster(
  board: BoardCell[][],
  startRow: number,
  startCol: number,
  itemId: string
): GridCoord[] {
  const rows = board.length;
  const cols = board[0]?.length ?? 0;
  const visited = new Set<string>([`${startRow},${startCol}`]);
  const queue: GridCoord[] = [{ row: startRow, col: startCol }];
  const cluster: GridCoord[] = [{ row: startRow, col: startCol }];
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const [dr, dc] of dirs) {
      const nr = cur.row + dr;
      const nc = cur.col + dc;
      const key = `${nr},${nc}`;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || visited.has(key)) continue;
      const cell = board[nr][nc];
      if (
        cell.terrain === 'VOID' ||
        cell.isLocked ||
        cell.obstacle !== 'NONE' ||
        cell.itemId !== itemId
      ) {
        continue;
      }
      visited.add(key);
      const coord = { row: nr, col: nc };
      queue.push(coord);
      cluster.push(coord);
    }
  }

  return cluster;
}

/**
 * Find all 4-directionally connected same-item clusters of size >= 3 (excluding VOID, locked, obstacle, spawners, max-level).
 */
export function findMergeGroupClusters(board: BoardCell[][]): MergeGroupCluster[] {
  const rows = board.length;
  const cols = board[0]?.length ?? 0;
  const visited = new Set<string>();
  const clusters: MergeGroupCluster[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const key = `${r},${c}`;
      if (visited.has(key)) continue;
      const cell = board[r][c];
      if (
        !cell ||
        cell.terrain === 'VOID' ||
        cell.isLocked ||
        cell.obstacle !== 'NONE' ||
        !cell.itemId ||
        SPAWNERS_BY_ID[cell.itemId] ||
        !getNextMergeItemId(cell.itemId)
      ) {
        visited.add(key);
        continue;
      }

      const group = getConnectedSameItemCluster(board, r, c, cell.itemId);
      for (const coord of group) {
        visited.add(`${coord.row},${coord.col}`);
      }
      if (group.length >= 3) {
        const anchor = pickClusterAnchor(group);
        clusters.push({
          itemId: cell.itemId,
          size: group.length,
          groupKind: group.length >= 5 ? '5_TO_2' : '3_TO_1',
          anchor,
          cells: group,
          consumedCells3: selectMergeGroupConsumedCells(group, anchor, 3),
          consumedCells5:
            group.length >= 5 ? selectMergeGroupConsumedCells(group, anchor, 5) : [],
        });
      }
    }
  }

  return clusters;
}

/**
 * Decrement terrainCooldown by 1 on all cells where terrainCooldown > 0.
 */
export function tickBoardTerrainCooldowns(board: BoardCell[][]): BoardCell[][] {
  let changed = false;
  const next = board.map((row) =>
    row.map((cell) => {
      const cd = cell.terrainCooldown ?? 0;
      if (cd <= 0) return cell;
      changed = true;
      return {
        ...cell,
        ...(cell.toppings ? { toppings: [...cell.toppings] } : {}),
        terrainCooldown: Math.max(0, cd - 1),
      };
    })
  );
  return changed ? next : board;
}

export interface ConsumeSpecialBrewResult {
  success: boolean;
  reason?: 'INVALID_CELL' | 'NOT_SPECIAL_BREW';
  skillId?: SpecialBrewSkillId;
  recipe?: DarkRecipeDefinition;
  board: BoardCell[][];
  clearedObstacles: Array<{ row: number; col: number; obstacle: CellObstacle }>;
  resetTerrains: GridCoord[];
  bonusSteps: number;
  refillFreeMoves: boolean;
  enchantedCells: GridCoord[];
  bonusFever: number;
  prng: PrngState;
}

/**
 * Consume a cross-line special brew item on the board to trigger its board skill (0 steps).
 */
export function consumeSpecialBrewSkill(params: {
  board: BoardCell[][];
  row: number;
  col: number;
  prng: PrngState;
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
  source?: 'dark_cuisine_skill' | 'other';
}): ConsumeSpecialBrewResult {
  const {
    board,
    row,
    col,
    prng,
    licenseId,
    licenseModifiers,
    source = 'dark_cuisine_skill',
  } = params;
  const mods = licenseModifiers ?? (licenseId ? resolveLicenseModifiers(licenseId) : {});
  const skillMult =
    source === 'dark_cuisine_skill' ? Math.max(1, Math.floor(mods.darkSkillMult ?? 1)) : 1;
  if (!isValidCoord(board, row, col)) {
    return {
      success: false,
      reason: 'INVALID_CELL',
      board,
      clearedObstacles: [],
      resetTerrains: [],
      bonusSteps: 0,
      refillFreeMoves: false,
      enchantedCells: [],
      bonusFever: 0,
      prng,
    };
  }

  const cell = board[row][col];
  if (
    cell.terrain === 'VOID' ||
    cell.isLocked ||
    cell.obstacle !== 'NONE' ||
    !cell.itemId
  ) {
    return {
      success: false,
      reason: 'INVALID_CELL',
      board,
      clearedObstacles: [],
      resetTerrains: [],
      bonusSteps: 0,
      refillFreeMoves: false,
      enchantedCells: [],
      bonusFever: 0,
      prng,
    };
  }

  const recipe = DARK_RECIPES_BY_RESULT_ID[cell.itemId];
  if (!recipe) {
    return {
      success: false,
      reason: 'NOT_SPECIAL_BREW',
      board,
      clearedObstacles: [],
      resetTerrains: [],
      bonusSteps: 0,
      refillFreeMoves: false,
      enchantedCells: [],
      bonusFever: 0,
      prng,
    };
  }

  const nextBoard = cloneBoard(board);
  nextBoard[row][col].itemId = null;
  nextBoard[row][col].spiritInfused = false;
  nextBoard[row][col].toppings = undefined;

  const clearedObstacles: Array<{ row: number; col: number; obstacle: CellObstacle }> = [];
  const resetTerrains: GridCoord[] = [];
  const enchantedCells: GridCoord[] = [];
  let bonusSteps = 0;
  let refillFreeMoves = false;
  let bonusFever = 0;
  let currentPrng = prng;

  if (recipe.skillId === 'clear_obstacles') {
    const firstPassCleared: GridCoord[] = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = row + dr;
        const nc = col + dc;
        if (!isValidCoord(nextBoard, nr, nc)) continue;
        const target = nextBoard[nr][nc];
        if (target.terrain === 'VOID') continue;
        if (target.obstacle !== 'NONE') {
          clearedObstacles.push({ row: nr, col: nc, obstacle: target.obstacle });
          firstPassCleared.push({ row: nr, col: nc });
          target.obstacle = 'NONE';
          target.isLocked = false;
          target.iceCountdown = undefined;
          target.iceMaxCountdown = undefined;
        }
        if ((target.terrainCooldown ?? 0) > 0) {
          target.terrainCooldown = 0;
          resetTerrains.push({ row: nr, col: nc });
        }
      }
    }
    // Special Brew License (darkSkillMult > 1): chain-clear adjacent obstacle in deterministic Up/Right/Down/Left order
    if (skillMult > 1 && firstPassCleared.length > 0) {
      const chainDirs: ReadonlyArray<readonly [number, number]> = [
        [-1, 0], // 上
        [0, 1],  // 右
        [1, 0],  // 下
        [0, -1], // 左
      ];
      const extraPerOrigin = skillMult - 1;
      for (const origin of firstPassCleared) {
        let extraCleared = 0;
        for (const [dr, dc] of chainDirs) {
          if (extraCleared >= extraPerOrigin) break;
          const nr = origin.row + dr;
          const nc = origin.col + dc;
          if (!isValidCoord(nextBoard, nr, nc)) continue;
          const target = nextBoard[nr][nc];
          if (target.terrain === 'VOID' || target.obstacle === 'NONE') continue;
          clearedObstacles.push({ row: nr, col: nc, obstacle: target.obstacle });
          target.obstacle = 'NONE';
          target.isLocked = false;
          target.iceCountdown = undefined;
          target.iceMaxCountdown = undefined;
          extraCleared += 1;
        }
      }
    }
  } else if (recipe.skillId === 'restore_steps') {
    bonusSteps = 2 * skillMult;
    refillFreeMoves = true;
  } else if (recipe.skillId === 'thunder_enchant') {
    bonusFever = 25;
    const candidates = getNeighbors(nextBoard, row, col).filter(
      (n) =>
        n.terrain !== 'VOID' &&
        !n.isLocked &&
        n.obstacle === 'NONE' &&
        n.itemId !== null &&
        !SPAWNERS_BY_ID[n.itemId] &&
        !(n.toppings ?? []).includes('thunder') &&
        (n.toppings?.length ?? 0) < MAX_ITEM_TOPPINGS
    );
    if (candidates.length > 0) {
      const shuffled = shuffleArray(currentPrng, candidates);
      currentPrng = shuffled.nextPrng;
      const picked = shuffled.items.slice(0, 2 * skillMult);
      for (const target of picked) {
        const existing = nextBoard[target.row][target.col].toppings ?? [];
        nextBoard[target.row][target.col].toppings = appendUniqueToppings(existing, ['thunder']);
        enchantedCells.push({ row: target.row, col: target.col });
      }
    }
  }

  return {
    success: true,
    skillId: recipe.skillId,
    recipe,
    board: nextBoard,
    clearedObstacles,
    resetTerrains,
    bonusSteps,
    refillFreeMoves,
    enchantedCells,
    bonusFever,
    prng: currentPrng,
  };
}

function appendUniqueToppings(
  base: ItemTopping[],
  additions: readonly ItemTopping[]
): ItemTopping[] {
  const result = [...base];
  for (const t of additions) {
    if (result.length >= MAX_ITEM_TOPPINGS) break;
    if (!result.includes(t)) {
      result.push(t);
    }
  }
  return result;
}

function getTerrainTopping(terrain: CellTerrain): ItemTopping | null {
  switch (terrain) {
    case 'SPIRIT_VEIN':
      return 'boba';
    case 'SCORCHED':
      return 'thunder';
    case 'TOXIC_MIST':
      return 'herbal';
    default:
      return null;
  }
}

function ensureGuaranteedTopping(base: readonly ItemTopping[], required: ItemTopping): ItemTopping[] {
  if (base.includes(required)) return [...base];
  if (base.length < MAX_ITEM_TOPPINGS) return [...base, required];
  return [...base.slice(0, MAX_ITEM_TOPPINGS - 1), required];
}

function purifyToxicMistAlongPath(board: BoardCell[][], path: readonly GridCoord[]): number {
  if (path.length <= 2) return 0;
  let purified = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const coord = path[i];
    const cell = board[coord.row]?.[coord.col];
    if (cell && cell.terrain === 'TOXIC_MIST') {
      cell.terrain = 'NORMAL';
      cell.terrainCooldown = 0;
      purified += 1;
    }
  }
  return purified;
}

function clearObstaclesAroundOrigins(
  board: BoardCell[][],
  origins: readonly GridCoord[],
  allMergeCoords?: readonly GridCoord[]
): Array<{ row: number; col: number; obstacle: CellObstacle }> {
  const clearedObstacles: Array<{ row: number; col: number; obstacle: CellObstacle }> = [];
  const clearedCoordKeys = new Set<string>();
  for (const origin of origins) {
    for (const neighbor of getNeighbors(board, origin.row, origin.col)) {
      const nKey = `${neighbor.row},${neighbor.col}`;
      if (neighbor.obstacle !== 'NONE' && !clearedCoordKeys.has(nKey)) {
        clearedCoordKeys.add(nKey);
        clearedObstacles.push({
          row: neighbor.row,
          col: neighbor.col,
          obstacle: neighbor.obstacle,
        });
        board[neighbor.row][neighbor.col].obstacle = 'NONE';
        board[neighbor.row][neighbor.col].isLocked = false;
        board[neighbor.row][neighbor.col].iceCountdown = undefined;
        board[neighbor.row][neighbor.col].iceMaxCountdown = undefined;
      }
    }
  }

  // Uncleared ICE cells adjacent to other participating merge cells gain +iceAdjacentMergeBonusSteps (capped at initial max)
  if (allMergeCoords && allMergeCoords.length > 0) {
    const boostedCoordKeys = new Set<string>();
    for (const coord of allMergeCoords) {
      for (const neighbor of getNeighbors(board, coord.row, coord.col)) {
        const nKey = `${neighbor.row},${neighbor.col}`;
        if (clearedCoordKeys.has(nKey) || boostedCoordKeys.has(nKey)) continue;
        const target = board[neighbor.row][neighbor.col];
        if (target.obstacle === 'ICE') {
          boostedCoordKeys.add(nKey);
          const current = target.iceCountdown ?? ICE_TUNING.iceSpreadSteps;
          const cap = target.iceMaxCountdown ?? Math.max(current, ICE_TUNING.iceSpreadSteps);
          target.iceMaxCountdown = cap;
          target.iceCountdown = Math.min(cap, current + ICE_TUNING.iceAdjacentMergeBonusSteps);
        }
      }
    }
  }

  return clearedObstacles;
}

function applySkipMergeLevels(
  normalResultId: string,
  extraLevels: number
): { resultItemId: string; skipped: boolean } {
  let curId = normalResultId;
  let skipped = false;
  const steps = Math.max(0, Math.floor(extraLevels));
  for (let i = 0; i < steps; i++) {
    const def = ITEMS_BY_ID[curId];
    if (!def?.nextLevelId || !ITEMS_BY_ID[def.nextLevelId]) break;
    curId = def.nextLevelId;
    skipped = true;
  }
  return { resultItemId: curId, skipped };
}

export interface TriggerMergeGroupResult {
  success: boolean;
  reason?: 'INVALID_CELL' | 'CLUSTER_TOO_SMALL';
  board: BoardCell[][];
  resultItemId: string | null;
  mergeGroupSize: number;
  anchor: GridCoord;
  extraResultCoord: GridCoord | null;
  clearedObstacles: Array<{ row: number; col: number; obstacle: CellObstacle }>;
  quenchedScorched: boolean;
  spiritInfused: boolean;
  grantedToppings: ItemTopping[];
  skippedLevel: boolean;
  feverDelta: number;
  nextComboCount: number;
  comboMult: number;
  mergeScoreDelta: number;
  stepRefunded: number;
  prng: PrngState;
}

/**
 * Trigger a 3-to-1 or 5-to-2 group merge on a connected same-item cluster anchored at (anchorRow, anchorCol).
 */
export function triggerMergeGroupCluster(params: {
  board: BoardCell[][];
  anchorRow: number;
  anchorCol: number;
  prng: PrngState;
  comboCount?: number;
  jokers?: readonly string[];
  feverActive?: boolean;
  allowToppings?: boolean;
  stepRefundsThisStage?: number;
  requestedMode?: '3_TO_1' | '5_TO_2';
  selectedCoords?: readonly GridCoord[];
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
}): TriggerMergeGroupResult {
  const {
    board,
    anchorRow,
    anchorCol,
    prng,
    comboCount = 0,
    jokers = [],
    feverActive = false,
    allowToppings = true,
    stepRefundsThisStage = 0,
    requestedMode,
    selectedCoords,
    licenseId,
    licenseModifiers,
  } = params;
  const mods = licenseModifiers ?? (licenseId ? resolveLicenseModifiers(licenseId) : {});
  const anchor: GridCoord = { row: anchorRow, col: anchorCol };
  const currentComboMult = getComboMultiplier(comboCount, jokers);
  const noopBase: TriggerMergeGroupResult = {
    success: false,
    reason: 'INVALID_CELL',
    board,
    resultItemId: null,
    mergeGroupSize: 0,
    anchor,
    extraResultCoord: null,
    clearedObstacles: [],
    quenchedScorched: false,
    spiritInfused: false,
    grantedToppings: [],
    skippedLevel: false,
    feverDelta: 0,
    nextComboCount: comboCount,
    comboMult: currentComboMult,
    mergeScoreDelta: 0,
    stepRefunded: 0,
    prng,
  };

  if (!isValidCoord(board, anchorRow, anchorCol)) return noopBase;
  const anchorCell = board[anchorRow][anchorCol];
  if (
    !anchorCell ||
    anchorCell.terrain === 'VOID' ||
    anchorCell.isLocked ||
    anchorCell.obstacle !== 'NONE' ||
    !anchorCell.itemId ||
    SPAWNERS_BY_ID[anchorCell.itemId]
  ) {
    return noopBase;
  }

  const normalNextItemId = getNextMergeItemId(anchorCell.itemId);
  if (!normalNextItemId) return noopBase;
  let nextItemId = normalNextItemId;
  let skippedLevel = false;
  if (
    mods.skipMergeMinCombo !== undefined &&
    comboCount >= mods.skipMergeMinCombo
  ) {
    const skipRes = applySkipMergeLevels(nextItemId, mods.skipMergeExtraLevels ?? 1);
    nextItemId = skipRes.resultItemId;
    skippedLevel = skipRes.skipped;
  }

  const fullCluster = getConnectedSameItemCluster(board, anchorRow, anchorCol, anchorCell.itemId);
  if (fullCluster.length < 3) {
    return { ...noopBase, reason: 'CLUSTER_TOO_SMALL' };
  }

  const mergeGroupSize =
    requestedMode === '3_TO_1'
      ? 3
      : requestedMode === '5_TO_2' && fullCluster.length >= 5
        ? 5
        : fullCluster.length >= 5
          ? 5
          : 3;

  let consumedCoords: GridCoord[];
  if (selectedCoords && selectedCoords.length > 0) {
    const clusterKeySet = new Set(fullCluster.map((c) => `${c.row},${c.col}`));
    const seen = new Set<string>();
    const deduped: GridCoord[] = [];
    for (const c of selectedCoords) {
      const k = `${c.row},${c.col}`;
      if (!clusterKeySet.has(k) || seen.has(k)) {
        return { ...noopBase, reason: 'INVALID_CELL' };
      }
      seen.add(k);
      deduped.push({ row: c.row, col: c.col });
    }
    if (deduped.length !== mergeGroupSize) {
      return { ...noopBase, reason: 'INVALID_CELL' };
    }
    consumedCoords = deduped;
  } else {
    consumedCoords = selectMergeGroupConsumedCells(fullCluster, anchor, mergeGroupSize);
  }
  const extraResultCoord: GridCoord | null =
    mergeGroupSize === 5 ? consumedCoords[1] ?? null : null;

  const nextBoard = cloneBoard(board);
  let currentPrng = prng;
  const nextComboCount = getNextComboCount(comboCount, jokers);
  const anchorTerrainReady = (anchorCell.terrainCooldown ?? 0) === 0;
  const consumedInfused = consumedCoords.some((c) => Boolean(board[c.row][c.col].spiritInfused));
  const infused = Boolean(
    consumedInfused || (anchorCell.terrain === 'SPIRIT_VEIN' && anchorTerrainReady)
  );

  let inheritedToppings: ItemTopping[] = [];
  if (allowToppings) {
    for (const coord of consumedCoords) {
      const cellToppings = board[coord.row][coord.col].toppings ?? [];
      inheritedToppings = appendUniqueToppings(inheritedToppings, cellToppings);
    }
  }

  for (const coord of consumedCoords) {
    nextBoard[coord.row][coord.col].itemId = null;
    nextBoard[coord.row][coord.col].spiritInfused = false;
    nextBoard[coord.row][coord.col].toppings = undefined;
  }

  const obstacleOrigins: GridCoord[] = extraResultCoord ? [anchor, extraResultCoord] : [anchor];
  const clearedObstacles = clearObstaclesAroundOrigins(nextBoard, obstacleOrigins, consumedCoords);
  const meltedIce = clearedObstacles.some((o) => o.obstacle === 'ICE');
  const grantedToppings: ItemTopping[] = [];

  let primaryToppings = [...inheritedToppings];
  const terrainCooldownVal = getEffectiveTerrainCooldown(mods);
  const terrainTopping = anchorTerrainReady ? getTerrainTopping(anchorCell.terrain) : null;
  if (allowToppings) {
    const available = ALL_TOPPING_IDS.filter((t) => !primaryToppings.includes(t));
    if (available.length > 0) {
      const picked = pickOne(currentPrng, available);
      currentPrng = picked.nextPrng;
      if (picked.item) {
        primaryToppings = appendUniqueToppings(primaryToppings, [picked.item]);
        grantedToppings.push(picked.item);
      }
    }
    if (terrainTopping) {
      primaryToppings = mods.guaranteeTerrainTopping
        ? ensureGuaranteedTopping(primaryToppings, terrainTopping)
        : appendUniqueToppings(primaryToppings, [terrainTopping]);
      nextBoard[anchorRow][anchorCol].terrainCooldown = terrainCooldownVal;
    }
    if (meltedIce) {
      primaryToppings = appendUniqueToppings(primaryToppings, ['iced']);
    }
  } else if (mods.guaranteeTerrainTopping && terrainTopping) {
    primaryToppings = ensureGuaranteedTopping(primaryToppings, terrainTopping);
    nextBoard[anchorRow][anchorCol].terrainCooldown = terrainCooldownVal;
  }

  nextBoard[anchorRow][anchorCol].itemId = nextItemId;
  nextBoard[anchorRow][anchorCol].spiritInfused = infused;
  nextBoard[anchorRow][anchorCol].toppings =
    primaryToppings.length > 0 ? primaryToppings : undefined;

  let secondaryToppings: ItemTopping[] = [];
  if (mergeGroupSize === 5 && extraResultCoord) {
    if (allowToppings) {
      secondaryToppings = [...inheritedToppings];
      const available2 = ALL_TOPPING_IDS.filter((t) => !secondaryToppings.includes(t));
      if (available2.length > 0) {
        const picked2 = pickOne(currentPrng, available2);
        currentPrng = picked2.nextPrng;
        if (picked2.item) {
          secondaryToppings = appendUniqueToppings(secondaryToppings, [picked2.item]);
          if (!grantedToppings.includes(picked2.item)) {
            grantedToppings.push(picked2.item);
          }
        }
      }
      if (meltedIce) {
        secondaryToppings = appendUniqueToppings(secondaryToppings, ['iced']);
      }
    }
    nextBoard[extraResultCoord.row][extraResultCoord.col].itemId = nextItemId;
    nextBoard[extraResultCoord.row][extraResultCoord.col].spiritInfused = infused;
    nextBoard[extraResultCoord.row][extraResultCoord.col].toppings =
      secondaryToppings.length > 0 ? secondaryToppings : undefined;
  }

  let quenchedScorched = false;
  let feverDelta = feverActive
    ? 0
    : mods.feverOnlyFromComboMilestone
      ? nextComboCount > 0 &&
        nextComboCount % LICENSE_TUNING.frenzy.comboMilestoneInterval === 0
        ? LICENSE_TUNING.frenzy.comboMilestoneFeverCharge
        : 0
      : 10;
  const finalItem = ITEMS_BY_ID[nextItemId];
  if (nextBoard[anchorRow][anchorCol].terrain === 'SCORCHED' && finalItem?.line === 'tea') {
    nextBoard[anchorRow][anchorCol].terrain = 'NORMAL';
    nextBoard[anchorRow][anchorCol].terrainCooldown = 0;
    quenchedScorched = true;
    if (!feverActive && !mods.feverOnlyFromComboMilestone) {
      feverDelta += 15;
    }
  }

  if (
    !feverActive &&
    !mods.feverOnlyFromComboMilestone &&
    (primaryToppings.includes('thunder') || secondaryToppings.includes('thunder'))
  ) {
    feverDelta += 15;
  }

  const groupMergeMult = mergeGroupSize >= 5 ? 1.6 : 1.35;
  const mergeScoreRes = calculateMergeComboScore({
    resultItemId: nextItemId,
    comboCount: nextComboCount,
    spiritInfused: infused,
    feverActive,
    jokers,
    toppings: primaryToppings,
    groupMergeMult,
    licenseId,
    licenseModifiers: mods,
  });

  let stepRefunded = 0;
  let totalRefunds = stepRefundsThisStage;
  for (const jId of jokers) {
    const rule = JOKERS_BY_ID[jId]?.comboRule;
    if (
      rule?.kind === 'combo_step_refund' &&
      nextComboCount > 0 &&
      nextComboCount % rule.everyCombo === 0 &&
      totalRefunds < rule.maxRefundPerStage
    ) {
      stepRefunded += 1;
      totalRefunds += 1;
    }
  }

  return {
    success: true,
    board: nextBoard,
    resultItemId: nextItemId,
    mergeGroupSize,
    anchor,
    extraResultCoord,
    clearedObstacles,
    quenchedScorched,
    spiritInfused: infused,
    grantedToppings,
    skippedLevel,
    feverDelta,
    nextComboCount,
    comboMult: mergeScoreRes.comboMult,
    mergeScoreDelta: mergeScoreRes.score,
    stepRefunded,
    prng: currentPrng,
  };
}

/**
 * Move, merge, dark-merge, or swap two cells.
 * Dragging onto a mergeable cell always performs an exact 2-merge (0 steps).
 * Pure move/swap uses freeMovesLeft first, then 1 step.
 */
export function mergeOrSwapCells(params: {
  board: BoardCell[][];
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  prng: PrngState;
  starterId: StarterId;
  licenseId?: LicenseId | null;
  licenseModifiers?: LicenseModifiers;
  comboCount?: number;
  jokers?: readonly string[];
  stepRefundsThisStage?: number;
  feverActive?: boolean;
  freeMovesLeft?: number;
  stepsLeft?: number;
  maxOverdraftSteps?: number;
  allowToppings?: boolean;
}): MergeOrSwapResult {
  const {
    board,
    fromRow,
    fromCol,
    toRow,
    toCol,
    prng,
    starterId,
    licenseId,
    licenseModifiers,
    comboCount = 0,
    jokers = [],
    stepRefundsThisStage = 0,
    feverActive = false,
    freeMovesLeft = 3,
    stepsLeft = 999,
    maxOverdraftSteps = 0,
    allowToppings = true,
  } = params;
  const mods = licenseModifiers ?? resolveLicenseModifiers(licenseId, starterId);
  const currentComboMult = getComboMultiplier(comboCount, jokers);
  const comboNoopFields = {
    nextComboCount: comboCount,
    comboMult: currentComboMult,
    mergeScoreDelta: 0,
    spawnedByproducts: [] as Array<{ row: number; col: number; itemId: string }>,
    stepRefunded: 0,
  };

  if (!isValidCoord(board, fromRow, fromCol) || !isValidCoord(board, toRow, toCol)) {
    return {
      success: false,
      action: 'NONE',
      reason: 'INVALID_CELL',
      board,
      resultItemId: null,
      clearedObstacles: [],
      quenchedScorched: false,
      feverDelta: 0,
      skippedLevel: false,
      darkRecipe: null,
      ...comboNoopFields,
      prng,
    };
  }

  if (fromRow === toRow && fromCol === toCol) {
    return {
      success: false,
      action: 'NONE',
      reason: 'SAME_CELL',
      board,
      resultItemId: null,
      clearedObstacles: [],
      quenchedScorched: false,
      feverDelta: 0,
      skippedLevel: false,
      darkRecipe: null,
      ...comboNoopFields,
      prng,
    };
  }

  const fromCell = board[fromRow][fromCol];
  const toCell = board[toRow][toCol];

  if (fromCell.terrain === 'VOID' || toCell.terrain === 'VOID') {
    return {
      success: false,
      action: 'NONE',
      reason: 'INVALID_CELL',
      board,
      resultItemId: null,
      clearedObstacles: [],
      quenchedScorched: false,
      feverDelta: 0,
      skippedLevel: false,
      darkRecipe: null,
      ...comboNoopFields,
      prng,
    };
  }

  if (
    fromCell.isLocked ||
    fromCell.obstacle !== 'NONE' ||
    toCell.isLocked ||
    toCell.obstacle !== 'NONE'
  ) {
    return {
      success: false,
      action: 'NONE',
      reason: 'LOCKED_CELL',
      board,
      resultItemId: null,
      clearedObstacles: [],
      quenchedScorched: false,
      feverDelta: 0,
      skippedLevel: false,
      darkRecipe: null,
      ...comboNoopFields,
      prng,
    };
  }

  if (!fromCell.itemId) {
    return {
      success: false,
      action: 'NONE',
      reason: 'EMPTY_SOURCE',
      board,
      resultItemId: null,
      clearedObstacles: [],
      quenchedScorched: false,
      feverDelta: 0,
      skippedLevel: false,
      darkRecipe: null,
      ...comboNoopFields,
      prng,
    };
  }

  const path = findCorridorPath(
    board,
    { row: fromRow, col: fromCol },
    { row: toRow, col: toCol }
  );
  if (!path) {
    return {
      success: false,
      action: 'NONE',
      reason: 'PATH_BLOCKED',
      board,
      resultItemId: null,
      clearedObstacles: [],
      quenchedScorched: false,
      feverDelta: 0,
      skippedLevel: false,
      darkRecipe: null,
      ...comboNoopFields,
      prng,
    };
  }

  const nextBoard = cloneBoard(board);

  // Move to empty cell (carries existing spiritInfused & toppings, never grants new infusion)
  if (!toCell.itemId) {
    const canFreeMove = Boolean(mods.freeOrganizeUnlimited) || freeMovesLeft > 0;
    if (!canFreeMove && stepsLeft <= -maxOverdraftSteps) {
      return {
        success: false,
        action: 'NONE',
        reason: 'NO_FREE_MOVES',
        board,
        resultItemId: null,
        clearedObstacles: [],
        quenchedScorched: false,
        feverDelta: 0,
        skippedLevel: false,
        darkRecipe: null,
        ...comboNoopFields,
        prng,
      };
    }

    const carriedInfused = Boolean(fromCell.spiritInfused);
    const carriedToppings = fromCell.toppings?.slice(0, MAX_ITEM_TOPPINGS);
    nextBoard[toRow][toCol].itemId = fromCell.itemId;
    nextBoard[toRow][toCol].spiritInfused = carriedInfused;
    nextBoard[toRow][toCol].toppings = carriedToppings?.length ? [...carriedToppings] : undefined;
    nextBoard[fromRow][fromCol].itemId = null;
    nextBoard[fromRow][fromCol].spiritInfused = false;
    nextBoard[fromRow][fromCol].toppings = undefined;
    const purifiedMistCount = purifyToxicMistAlongPath(nextBoard, path);
    const moveFeverDelta =
      !feverActive && purifiedMistCount > 0 && mods.toxicMistPurifyFeverBonus
        ? purifiedMistCount * mods.toxicMistPurifyFeverBonus
        : 0;
    return {
      success: true,
      action: 'MOVE',
      board: nextBoard,
      resultItemId: fromCell.itemId,
      clearedObstacles: [],
      quenchedScorched: false,
      feverDelta: moveFeverDelta,
      skippedLevel: false,
      darkRecipe: null,
      path,
      spiritInfused: carriedInfused,
      usedFreeMove: canFreeMove,
      stepCost: canFreeMove ? 0 : 1,
      ...comboNoopFields,
      prng,
    };
  }

  // Check merge
  const mergeCheck = canMergeItems(fromCell.itemId, toCell.itemId);
  if (mergeCheck.canMerge && mergeCheck.resultItemId) {
    let finalResultId = mergeCheck.resultItemId;
    let currentPrng = prng;
    let skippedLevel = false;
    const nextComboCount = getNextComboCount(comboCount, jokers);

    // Skip License (Phase 2): pre-merge combo >= skipMergeMinCombo skips +1 extra level (manual merge only, never dark cuisine)
    if (!mergeCheck.isDarkCuisine) {
      if (
        mods.skipMergeMinCombo !== undefined &&
        comboCount >= mods.skipMergeMinCombo
      ) {
        const skipRes = applySkipMergeLevels(finalResultId, mods.skipMergeExtraLevels ?? 1);
        finalResultId = skipRes.resultItemId;
        skippedLevel = skipRes.skipped;
      }

      // Legacy Starter compatibility: teaSkipLevelChance
      const resultItem = ITEMS_BY_ID[finalResultId];
      const teaSkipChance = mods.teaSkipLevelChance ?? 0;
      if (
        !skippedLevel &&
        teaSkipChance > 0 &&
        resultItem?.line === 'tea' &&
        resultItem.nextLevelId
      ) {
        const { value: roll, nextPrng } = nextFloat(currentPrng);
        currentPrng = nextPrng;
        if (roll < teaSkipChance) {
          finalResultId = resultItem.nextLevelId;
          skippedLevel = true;
        }
      }

      // Combo Joker: combo_skip_level (e.g. joker_neon_talisman)
      if (!skippedLevel) {
        for (const jId of jokers) {
          const rule = JOKERS_BY_ID[jId]?.comboRule;
          const curItem = ITEMS_BY_ID[finalResultId];
          if (
            rule?.kind === 'combo_skip_level' &&
            nextComboCount >= rule.minCombo &&
            curItem?.nextLevelId &&
            curItem.level < rule.maxResultLevel
          ) {
            const { value: roll, nextPrng } = nextFloat(currentPrng);
            currentPrng = nextPrng;
            if (roll < rule.chance) {
              finalResultId = curItem.nextLevelId;
              skippedLevel = true;
              break;
            }
          }
        }
      }
    }

    // Drag-and-drop merge is always an exact 2-merge (3-to-1 / 5-to-2 is triggered explicitly)
    const mergeGroupSize = 2;
    const consumedCoords: GridCoord[] = [
      { row: fromRow, col: fromCol },
      { row: toRow, col: toCol },
    ];
    const extraResultCoord: GridCoord | null = null;

    const toTerrainReady = (toCell.terrainCooldown ?? 0) === 0;
    const consumedInfused = consumedCoords.some((c) => Boolean(board[c.row][c.col].spiritInfused));
    const infused = Boolean(
      consumedInfused || (toCell.terrain === 'SPIRIT_VEIN' && toTerrainReady)
    );

    // Inherit toppings from consumed cells (deduped, max 2) when toppings are unlocked
    let inheritedToppings: ItemTopping[] = [];
    if (allowToppings) {
      for (const coord of consumedCoords) {
        const cellToppings = board[coord.row][coord.col].toppings ?? [];
        inheritedToppings = appendUniqueToppings(inheritedToppings, cellToppings);
      }
    }

    // Clear all consumed cells first
    for (const coord of consumedCoords) {
      nextBoard[coord.row][coord.col].itemId = null;
      nextBoard[coord.row][coord.col].spiritInfused = false;
      nextBoard[coord.row][coord.col].toppings = undefined;
    }

    // Clear orthogonal obstacles around merge target (and boost uncleared ice adjacent to merge source)
    const clearedObstacles = clearObstaclesAroundOrigins(
      nextBoard,
      [{ row: toRow, col: toCol }],
      consumedCoords
    );

    const meltedIce = clearedObstacles.some((o) => o.obstacle === 'ICE');
    const grantedToppings: ItemTopping[] = [];

    // Primary output toppings
    let primaryToppings = [...inheritedToppings];
    const terrainCooldownVal = getEffectiveTerrainCooldown(mods);
    const terrainTopping = toTerrainReady ? getTerrainTopping(toCell.terrain) : null;
    if (allowToppings) {
      if (terrainTopping) {
        primaryToppings = mods.guaranteeTerrainTopping
          ? ensureGuaranteedTopping(primaryToppings, terrainTopping)
          : appendUniqueToppings(primaryToppings, [terrainTopping]);
        nextBoard[toRow][toCol].terrainCooldown = terrainCooldownVal;
      }
      if (meltedIce) {
        primaryToppings = appendUniqueToppings(primaryToppings, ['iced']);
      }
    } else if (mods.guaranteeTerrainTopping && terrainTopping) {
      primaryToppings = ensureGuaranteedTopping(primaryToppings, terrainTopping);
      nextBoard[toRow][toCol].terrainCooldown = terrainCooldownVal;
    }

    nextBoard[toRow][toCol].itemId = finalResultId;
    nextBoard[toRow][toCol].spiritInfused = infused;
    nextBoard[toRow][toCol].toppings = primaryToppings.length > 0 ? primaryToppings : undefined;

    // Purify intermediate TOXIC_MIST cells traversed during drag
    const purifiedMistCount = purifyToxicMistAlongPath(nextBoard, path);

    // Quench SCORCHED terrain if tea item is merged onto it
    let quenchedScorched = false;
    let feverDelta = feverActive
      ? 0
      : mods.feverOnlyFromComboMilestone
        ? nextComboCount > 0 &&
          nextComboCount % LICENSE_TUNING.frenzy.comboMilestoneInterval === 0
          ? LICENSE_TUNING.frenzy.comboMilestoneFeverCharge
          : 0
        : mergeCheck.isDarkCuisine
          ? 15
          : 10;
    if (!feverActive && purifiedMistCount > 0 && mods.toxicMistPurifyFeverBonus) {
      feverDelta += purifiedMistCount * mods.toxicMistPurifyFeverBonus;
    }
    const finalItem = ITEMS_BY_ID[finalResultId];
    if (nextBoard[toRow][toCol].terrain === 'SCORCHED' && finalItem?.line === 'tea') {
      nextBoard[toRow][toCol].terrain = 'NORMAL';
      nextBoard[toRow][toCol].terrainCooldown = 0;
      quenchedScorched = true;
      if (!feverActive && !mods.feverOnlyFromComboMilestone) {
        feverDelta += 15;
      }
    }

    // Thunder topping grants +15% fever charge on merge (outside Fever)
    if (!feverActive && !mods.feverOnlyFromComboMilestone && primaryToppings.includes('thunder')) {
      feverDelta += 15;
    }

    const groupMergeMult = 1.0;

    // Combo score delta
    const mergeScoreRes = calculateMergeComboScore({
      resultItemId: finalResultId,
      comboCount: nextComboCount,
      spiritInfused: infused,
      feverActive,
      jokers,
      toppings: primaryToppings,
      groupMergeMult,
      licenseId,
      licenseModifiers: mods,
    });

    // Combo Joker: combo_spawn_item into adjacent empty playable cell
    const spawnedByproducts: Array<{ row: number; col: number; itemId: string }> = [];
    for (const jId of jokers) {
      const rule = JOKERS_BY_ID[jId]?.comboRule;
      if (
        rule?.kind === 'combo_spawn_item' &&
        finalItem?.line === rule.line &&
        nextComboCount >= rule.minCombo
      ) {
        const adjEmpty = getNeighbors(nextBoard, toRow, toCol).filter(
          (n) =>
            n.terrain !== 'VOID' &&
            n.obstacle === 'NONE' &&
            !n.isLocked &&
            n.itemId === null
        );
        if (adjEmpty.length > 0) {
          const picked = pickOne(currentPrng, adjEmpty);
          currentPrng = picked.nextPrng;
          const target = picked.item;
          if (target) {
            nextBoard[target.row][target.col].itemId = rule.spawnItemId;
            nextBoard[target.row][target.col].spiritInfused =
              target.terrain === 'SPIRIT_VEIN' && (target.terrainCooldown ?? 0) === 0;
            spawnedByproducts.push({
              row: target.row,
              col: target.col,
              itemId: rule.spawnItemId,
            });
          }
        }
      }
    }

    // Combo Joker: combo_step_refund
    let stepRefunded = 0;
    let totalRefunds = stepRefundsThisStage;
    for (const jId of jokers) {
      const rule = JOKERS_BY_ID[jId]?.comboRule;
      if (
        rule?.kind === 'combo_step_refund' &&
        nextComboCount > 0 &&
        nextComboCount % rule.everyCombo === 0 &&
        totalRefunds < rule.maxRefundPerStage
      ) {
        stepRefunded += 1;
        totalRefunds += 1;
      }
    }

    return {
      success: true,
      action: mergeCheck.isDarkCuisine ? 'DARK_MERGE' : 'MERGE',
      board: nextBoard,
      resultItemId: finalResultId,
      clearedObstacles,
      quenchedScorched,
      feverDelta,
      skippedLevel,
      darkRecipe: mergeCheck.darkRecipe,
      path,
      spiritInfused: infused,
      mergeGroupSize,
      grantedToppings,
      extraResultCoord,
      stepCost: 0,
      nextComboCount,
      comboMult: mergeScoreRes.comboMult,
      mergeScoreDelta: mergeScoreRes.score,
      spawnedByproducts,
      stepRefunded,
      prng: currentPrng,
    };
  }

  // Otherwise swap — ONLY allowed when 4-directionally adjacent
  const isAdjacent = Math.abs(fromRow - toRow) + Math.abs(fromCol - toCol) === 1;
  if (!isAdjacent) {
    return {
      success: false,
      action: 'NONE',
      reason: 'PATH_BLOCKED',
      board,
      resultItemId: null,
      clearedObstacles: [],
      quenchedScorched: false,
      feverDelta: 0,
      skippedLevel: false,
      darkRecipe: null,
      ...comboNoopFields,
      prng,
    };
  }

  const canFreeMove = Boolean(mods.freeOrganizeUnlimited) || freeMovesLeft > 0;
  if (!canFreeMove && stepsLeft <= -maxOverdraftSteps) {
    return {
      success: false,
      action: 'NONE',
      reason: 'NO_FREE_MOVES',
      board,
      resultItemId: null,
      clearedObstacles: [],
      quenchedScorched: false,
      feverDelta: 0,
      skippedLevel: false,
      darkRecipe: null,
      ...comboNoopFields,
      prng,
    };
  }

  const fromToppings = fromCell.toppings?.slice(0, MAX_ITEM_TOPPINGS);
  const toToppings = toCell.toppings?.slice(0, MAX_ITEM_TOPPINGS);
  nextBoard[toRow][toCol].itemId = fromCell.itemId;
  nextBoard[toRow][toCol].spiritInfused = Boolean(fromCell.spiritInfused);
  nextBoard[toRow][toCol].toppings = fromToppings?.length ? [...fromToppings] : undefined;
  nextBoard[fromRow][fromCol].itemId = toCell.itemId;
  nextBoard[fromRow][fromCol].spiritInfused = Boolean(toCell.spiritInfused);
  nextBoard[fromRow][fromCol].toppings = toToppings?.length ? [...toToppings] : undefined;

  const purifiedMistCount = purifyToxicMistAlongPath(nextBoard, path);
  const swapFeverDelta =
    !feverActive && purifiedMistCount > 0 && mods.toxicMistPurifyFeverBonus
      ? purifiedMistCount * mods.toxicMistPurifyFeverBonus
      : 0;

  return {
    success: true,
    action: 'SWAP',
    board: nextBoard,
    resultItemId: toCell.itemId,
    clearedObstacles: [],
    quenchedScorched: false,
    feverDelta: swapFeverDelta,
    skippedLevel: false,
    darkRecipe: null,
    path,
    usedFreeMove: canFreeMove,
    stepCost: canFreeMove ? 0 : 1,
    ...comboNoopFields,
    prng,
  };
}

/**
 * Recycle an unlocked non-spawner item for +1 shopGold (0 steps).
 */
export function recycleCell(
  board: BoardCell[][],
  row: number,
  col: number,
  options?: {
    licenseId?: LicenseId | null;
    licenseModifiers?: LicenseModifiers;
    jokers?: readonly string[];
  }
): RecycleResult {
  if (!isValidCoord(board, row, col) || board[row][col].terrain === 'VOID') {
    return {
      success: false,
      reason: 'INVALID_CELL',
      board,
      recycledItemId: null,
      goldEarned: 0,
    };
  }

  const cell = board[row][col];
  if (!cell.itemId) {
    return {
      success: false,
      reason: 'EMPTY_CELL',
      board,
      recycledItemId: null,
      goldEarned: 0,
    };
  }

  if (cell.isLocked || cell.obstacle !== 'NONE') {
    return {
      success: false,
      reason: 'LOCKED_CELL',
      board,
      recycledItemId: null,
      goldEarned: 0,
    };
  }

  if (SPAWNERS_BY_ID[cell.itemId]) {
    return {
      success: false,
      reason: 'CANNOT_RECYCLE_SPAWNER',
      board,
      recycledItemId: null,
      goldEarned: 0,
    };
  }

  const emptyBeforeRecycle = countEmptyPlayableCells(board);
  const mods =
    options?.licenseModifiers ??
    (options?.licenseId ? resolveLicenseModifiers(options.licenseId) : {});
  let goldEarned = 1 + (mods.recycleCoinBonus ?? 0);
  if (options?.jokers) {
    for (const jId of options.jokers) {
      const rule = JOKERS_BY_ID[jId]?.specialRule;
      if (
        rule?.kind === 'recycle_empty_gold' &&
        emptyBeforeRecycle >= rule.minEmptyCells
      ) {
        goldEarned += rule.bonusGold;
      }
    }
  }

  const nextBoard = cloneBoard(board);
  const recycledItemId = nextBoard[row][col].itemId;
  nextBoard[row][col].itemId = null;
  nextBoard[row][col].spiritInfused = false;
  nextBoard[row][col].toppings = undefined;

  return {
    success: true,
    board: nextBoard,
    recycledItemId,
    goldEarned,
  };
}

/**
 * Gravity drop within columns, strictly skipping VOID and locked/obstacle cells.
 */
export function applyGravityDrop(board: BoardCell[][]): BoardCell[][] {
  const nextBoard = cloneBoard(board);
  const rows = nextBoard.length;
  const cols = nextBoard[0]?.length ?? 0;

  for (let c = 0; c < cols; c++) {
    // Scan bottom-up; items can fall into lower empty playable cells in the same contiguous non-VOID/non-locked segment
    let writeRow = rows - 1;
    while (writeRow >= 0) {
      const target = nextBoard[writeRow][c];
      if (target.terrain === 'VOID' || target.obstacle !== 'NONE' || target.isLocked) {
        writeRow--;
        continue;
      }
      if (target.itemId !== null) {
        writeRow--;
        continue;
      }

      // Find nearest movable item above in the same column without crossing VOID/obstacles
      let readRow = writeRow - 1;
      let foundRow = -1;
      while (readRow >= 0) {
        const src = nextBoard[readRow][c];
        if (src.terrain === 'VOID' || src.obstacle !== 'NONE' || src.isLocked) {
          break;
        }
        if (src.itemId !== null && !SPAWNERS_BY_ID[src.itemId]) {
          foundRow = readRow;
          break;
        }
        readRow--;
      }

      if (foundRow !== -1) {
        nextBoard[writeRow][c].itemId = nextBoard[foundRow][c].itemId;
        nextBoard[writeRow][c].spiritInfused = Boolean(nextBoard[foundRow][c].spiritInfused);
        nextBoard[writeRow][c].toppings = nextBoard[foundRow][c].toppings
          ? [...nextBoard[foundRow][c].toppings!]
          : undefined;
        nextBoard[foundRow][c].itemId = null;
        nextBoard[foundRow][c].spiritInfused = false;
        nextBoard[foundRow][c].toppings = undefined;
        writeRow--;
      } else {
        writeRow--;
      }
    }
  }

  return nextBoard;
}

/**
 * Remap retained items from a previous stage board to a new layout, never landing on VOID.
 */
export function remapItemsToNewLayout(params: {
  oldBoard: BoardCell[][];
  newLayout: BoardLayoutConfig;
  activeSpawners: Array<'spawner_tea' | 'spawner_alchemy'>;
  starterId: StarterId;
  prng: PrngState;
}): {
  board: BoardCell[][];
  rows: number;
  cols: number;
  prng: PrngState;
} {
  const init = initializeStageBoard({
    layout: params.newLayout,
    activeSpawners: params.activeSpawners,
    starterId: params.starterId,
    prng: params.prng,
  });

  // Collect non-spawner items from oldBoard
  const retainedItems: Array<{
    itemId: string;
    spiritInfused: boolean;
    toppings?: ItemTopping[];
    oldRow: number;
    oldCol: number;
  }> = [];
  for (let r = 0; r < params.oldBoard.length; r++) {
    for (let c = 0; c < params.oldBoard[r].length; c++) {
      const cell = params.oldBoard[r][c];
      if (cell.terrain !== 'VOID' && cell.itemId && !SPAWNERS_BY_ID[cell.itemId]) {
        retainedItems.push({
          itemId: cell.itemId,
          spiritInfused: Boolean(cell.spiritInfused),
          ...(cell.toppings?.length ? { toppings: [...cell.toppings] } : {}),
          oldRow: r,
          oldCol: c,
        });
      }
    }
  }

  const nextBoard = cloneBoard(init.board);
  for (const item of retainedItems) {
    const empty = getEmptyPlayableCells(nextBoard);
    if (empty.length === 0) break;
    // Map to nearest valid empty playable cell by Manhattan distance
    empty.sort(
      (a, b) =>
        Math.abs(a.row - item.oldRow) +
        Math.abs(a.col - item.oldCol) -
        (Math.abs(b.row - item.oldRow) + Math.abs(b.col - item.oldCol))
    );
    const dest = empty[0];
    nextBoard[dest.row][dest.col].itemId = item.itemId;
    nextBoard[dest.row][dest.col].spiritInfused = item.spiritInfused;
    nextBoard[dest.row][dest.col].toppings = item.toppings ? [...item.toppings] : undefined;
  }

  return {
    board: nextBoard,
    rows: init.rows,
    cols: init.cols,
    prng: init.prng,
  };
}

/**
 * Thunder strike mechanic (strictly operates on playableCells, never VOID).
 */
export function applyThunderStrike(board: BoardCell[][], prng: PrngState): ThunderStrikeResult {
  const candidates = getPlayableCells(board).filter(
    (c) => c.obstacle === 'NONE' && (!c.itemId || !SPAWNERS_BY_ID[c.itemId])
  );
  if (candidates.length === 0) {
    return { triggered: false, target: null, outcome: 'NONE', board, prng };
  }

  const { item: target, nextPrng: prng1 } = pickOne(prng, candidates);
  const { value: roll, nextPrng: prng2 } = nextFloat(prng1);
  const nextBoard = cloneBoard(board);

  if (target.itemId) {
    const item = ITEMS_BY_ID[target.itemId];
    if (item && item.level <= 3 && roll < 0.55) {
      const upgradedId = item.line === 'alchemy' ? 'alchemy_4' : 'tea_4';
      nextBoard[target.row][target.col].itemId = upgradedId;
      return {
        triggered: true,
        target: { row: target.row, col: target.col },
        outcome: 'UPGRADED',
        board: nextBoard,
        prng: prng2,
      };
    }
  }

  nextBoard[target.row][target.col].terrain = 'SCORCHED';
  return {
    triggered: true,
    target: { row: target.row, col: target.col },
    outcome: 'SCORCHED',
    board: nextBoard,
    prng: prng2,
  };
}

/**
 * Auto-merge two identical low-level items (for Chill Mart / Danny's Cats).
 */
export function applyAutoMerge(board: BoardCell[][], maxLevel = 3): AutoMergeResult {
  const byItemId = new Map<string, BoardCell[]>();
  for (const cell of getPlayableCells(board)) {
    if (!cell.itemId || cell.isLocked || cell.obstacle !== 'NONE') continue;
    if (SPAWNERS_BY_ID[cell.itemId]) continue;
    const def = ITEMS_BY_ID[cell.itemId];
    if (!def || def.level > maxLevel || !def.nextLevelId) continue;

    const list = byItemId.get(cell.itemId) ?? [];
    list.push(cell);
    byItemId.set(cell.itemId, list);
  }

  for (const [, cells] of byItemId) {
    if (cells.length >= 2) {
      const [first, second] = cells;
      const nextId = getNextMergeItemId(first.itemId!);
      if (!nextId) continue;

      const nextBoard = cloneBoard(board);
      const secondReady =
        second.terrain === 'SPIRIT_VEIN' && (second.terrainCooldown ?? 0) === 0;
      const infused = Boolean(
        first.spiritInfused || second.spiritInfused || secondReady
      );
      nextBoard[first.row][first.col].itemId = null;
      nextBoard[first.row][first.col].spiritInfused = false;
      nextBoard[first.row][first.col].toppings = undefined;
      nextBoard[second.row][second.col].itemId = nextId;
      nextBoard[second.row][second.col].spiritInfused = infused;
      if (secondReady) {
        nextBoard[second.row][second.col].terrainCooldown = 3;
      }
      const mergedToppings = appendUniqueToppings(first.toppings ?? [], second.toppings ?? []);
      nextBoard[second.row][second.col].toppings =
        mergedToppings.length > 0 ? mergedToppings : undefined;
      const upgradedDef = ITEMS_BY_ID[nextId];

      return {
        merged: true,
        from: { row: first.row, col: first.col },
        to: { row: second.row, col: second.col },
        resultItemId: nextId,
        bonusScore: upgradedDef ? Math.round(upgradedDef.baseScore * 0.5) : 20,
        board: nextBoard,
      };
    }
  }

  return {
    merged: false,
    from: null,
    to: null,
    resultItemId: null,
    bonusScore: 0,
    board,
  };
}

/**
 * Spread toxic mist from an existing TOXIC_MIST cell to an adjacent non-VOID playable cell.
 * Safe no-op if no eligible adjacent cell exists.
 */
export function spreadToxicMist(board: BoardCell[][], prng: PrngState): ToxicMistSpreadResult {
  const mistCells = getPlayableCells(board).filter((c) => c.terrain === 'TOXIC_MIST');
  if (mistCells.length === 0) {
    return { spread: false, target: null, board, prng };
  }

  const candidateMap = new Map<string, BoardCell>();
  for (const mistCell of mistCells) {
    for (const neighbor of getNeighbors(board, mistCell.row, mistCell.col)) {
      if (
        neighbor.terrain !== 'VOID' &&
        neighbor.terrain !== 'TOXIC_MIST' &&
        neighbor.terrain !== 'SPIRIT_VEIN' &&
        neighbor.obstacle === 'NONE' &&
        (!neighbor.itemId || !SPAWNERS_BY_ID[neighbor.itemId])
      ) {
        candidateMap.set(`${neighbor.row},${neighbor.col}`, neighbor);
      }
    }
  }

  const candidates = Array.from(candidateMap.values());
  if (candidates.length === 0) {
    return { spread: false, target: null, board, prng };
  }

  const { item: target, nextPrng } = pickOne(prng, candidates);
  const nextBoard = cloneBoard(board);
  nextBoard[target.row][target.col].terrain = 'TOXIC_MIST';

  return {
    spread: true,
    target: { row: target.row, col: target.col },
    board: nextBoard,
    prng: nextPrng,
  };
}

/**
 * Fixed clockwise direction order (Up, Right, Down, Left) for deterministic ice spread targeting.
 */
const ICE_SPREAD_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0], // 上
  [0, 1],  // 右
  [1, 0],  // 下
  [0, -1], // 左
];

/**
 * Normalize legacy ICE cells that lack iceCountdown / iceMaxCountdown fields.
 */
export function normalizeBoardIceCountdowns(board: BoardCell[][]): BoardCell[][] {
  let needsUpdate = false;
  for (const row of board) {
    for (const cell of row) {
      if (
        cell.obstacle === 'ICE' &&
        (typeof cell.iceCountdown !== 'number' || typeof cell.iceMaxCountdown !== 'number')
      ) {
        needsUpdate = true;
        break;
      }
    }
    if (needsUpdate) break;
  }
  if (!needsUpdate) return board;

  const nextBoard = cloneBoard(board);
  let iceIndex = 0;
  for (let r = 0; r < nextBoard.length; r++) {
    for (let c = 0; c < nextBoard[r].length; c++) {
      const cell = nextBoard[r][c];
      if (cell.obstacle === 'ICE') {
        const defaultCd =
          ICE_TUNING.initialCountdownCycle[iceIndex % ICE_TUNING.initialCountdownCycle.length];
        iceIndex++;
        if (typeof cell.iceCountdown !== 'number') {
          cell.iceCountdown = defaultCd;
        }
        if (typeof cell.iceMaxCountdown !== 'number') {
          cell.iceMaxCountdown = Math.max(cell.iceCountdown, defaultCd);
        }
      }
    }
  }
  return nextBoard;
}

/**
 * Tick all existing ICE cells by -1 step (called only on successful spawner tap).
 * When an ICE cell reaches 0, it spreads to 1 adjacent NORMAL cell (empty first, then lowest-level
 * non-spawner item, tie-broken Up -> Right -> Down -> Left), respecting the 25% playable-cell cap.
 * Newly spread ice starts at iceSpreadSteps and does not tick or chain-spread on the same step.
 */
export function tickBoardIceCountdownAndSpread(board: BoardCell[][]): IceTickResult {
  const existingIceCoords: GridCoord[] = [];
  let totalPlayable = 0;
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      const cell = board[r][c];
      if (cell.terrain !== 'VOID') {
        totalPlayable++;
        if (cell.obstacle === 'ICE') {
          existingIceCoords.push({ row: r, col: c });
        }
      }
    }
  }

  if (existingIceCoords.length === 0) {
    return { board, spreadEvents: [], hasUrgentOneStepIce: false };
  }

  const nextBoard = cloneBoard(board);
  const readyToSpread: GridCoord[] = [];
  let hasUrgentOneStepIce = false;

  // Phase 1: Decrement only pre-existing ice cells
  for (const coord of existingIceCoords) {
    const cell = nextBoard[coord.row][coord.col];
    const current = cell.iceCountdown ?? ICE_TUNING.iceSpreadSteps;
    if (cell.iceMaxCountdown === undefined) {
      cell.iceMaxCountdown = Math.max(current, ICE_TUNING.iceSpreadSteps);
    }
    const nextCd = current - 1;
    cell.iceCountdown = nextCd;
    if (nextCd === 1) {
      hasUrgentOneStepIce = true;
    } else if (nextCd <= 0) {
      readyToSpread.push(coord);
    }
  }

  // Phase 2: Resolve spreads for ice cells that reached <= 0
  let currentIceCount = existingIceCoords.length;
  const spreadEvents: IceSpreadEvent[] = [];

  for (const src of readyToSpread) {
    const srcCell = nextBoard[src.row][src.col];
    // Reset countdown to iceSpreadSteps regardless of whether spread succeeds
    srcCell.iceCountdown = ICE_TUNING.iceSpreadSteps;
    srcCell.iceMaxCountdown = Math.max(
      srcCell.iceMaxCountdown ?? ICE_TUNING.iceSpreadSteps,
      ICE_TUNING.iceSpreadSteps
    );

    // Check 25% playable-cell cap
    if (totalPlayable === 0 || currentIceCount / totalPlayable >= ICE_TUNING.iceMaxRatio) {
      continue;
    }

    // Find best eligible adjacent cell: empty first, then lowest-level non-spawner item; tie-break Up, Right, Down, Left
    let bestTarget: BoardCell | null = null;
    let bestIsEmpty = false;
    let bestLevel = Infinity;

    for (const [dr, dc] of ICE_SPREAD_DIRS) {
      const nr = src.row + dr;
      const nc = src.col + dc;
      if (!isValidCoord(nextBoard, nr, nc)) continue;
      const candidate = nextBoard[nr][nc];
      if (candidate.terrain !== 'NORMAL') continue;
      if (candidate.obstacle !== 'NONE' || candidate.isLocked) continue;
      if (candidate.itemId && SPAWNERS_BY_ID[candidate.itemId]) continue;

      if (candidate.itemId === null) {
        // First empty cell in Up -> Right -> Down -> Left order wins immediately
        bestTarget = candidate;
        bestIsEmpty = true;
        break;
      } else if (!bestIsEmpty) {
        const level = ITEMS_BY_ID[candidate.itemId]?.level ?? 99;
        if (level < bestLevel) {
          bestLevel = level;
          bestTarget = candidate;
        }
      }
    }

    if (!bestTarget) {
      continue;
    }

    bestTarget.obstacle = 'ICE';
    bestTarget.isLocked = true;
    bestTarget.iceCountdown = ICE_TUNING.iceSpreadSteps;
    bestTarget.iceMaxCountdown = ICE_TUNING.iceSpreadSteps;
    currentIceCount++;

    spreadEvents.push({
      from: { row: src.row, col: src.col },
      to: { row: bestTarget.row, col: bestTarget.col },
      frozeItemId: bestTarget.itemId,
    });
  }

  return {
    board: nextBoard,
    spreadEvents,
    hasUrgentOneStepIce,
  };
}

/**
 * Move an existing goblin (RUBBLE) obstacle to an adjacent empty non-VOID cell.
 * Safe no-op if no goblin obstacle exists or all are blocked.
 */
export function moveGoblin(board: BoardCell[][], prng: PrngState): GoblinMoveResult {
  const goblinCells = getPlayableCells(board).filter((c) => c.obstacle === 'RUBBLE');
  if (goblinCells.length === 0) {
    return { moved: false, from: null, to: null, board, prng };
  }

  const validMoves: Array<{ from: GridCoord; to: GridCoord }> = [];
  for (const fromCell of goblinCells) {
    for (const neighbor of getNeighbors(board, fromCell.row, fromCell.col)) {
      if (
        neighbor.terrain !== 'VOID' &&
        neighbor.obstacle === 'NONE' &&
        !neighbor.isLocked &&
        neighbor.itemId === null
      ) {
        validMoves.push({
          from: { row: fromCell.row, col: fromCell.col },
          to: { row: neighbor.row, col: neighbor.col },
        });
      }
    }
  }

  if (validMoves.length === 0) {
    return { moved: false, from: null, to: null, board, prng };
  }

  const { item: chosen, nextPrng } = pickOne(prng, validMoves);
  const nextBoard = cloneBoard(board);
  nextBoard[chosen.from.row][chosen.from.col].obstacle = 'NONE';
  nextBoard[chosen.from.row][chosen.from.col].isLocked = false;
  nextBoard[chosen.to.row][chosen.to.col].obstacle = 'RUBBLE';
  nextBoard[chosen.to.row][chosen.to.col].isLocked = true;

  return {
    moved: true,
    from: chosen.from,
    to: chosen.to,
    board: nextBoard,
    prng: nextPrng,
  };
}

/**
 * Generate a scaled StageConfig for Endless Mode (day > 7: 24H 無盡大夜班).
 */
export function generateEndlessStage(day: number): StageConfig {
  const safeDay = Math.max(8, Math.floor(day));
  const endlessIndex = safeDay - 7;
  const baseTarget = STAGES_BY_DAY[7]?.targetScore ?? 120000;
  const scaledTarget = Math.min(
    Number.MAX_SAFE_INTEGER,
    Math.round(baseTarget * Math.pow(1.45, endlessIndex))
  );
  const maxSteps = 35 + Math.min(10, Math.floor(endlessIndex / 2));

  // Cycle through the richer Day 3-7 layouts for endless variety
  const endlessLayouts = LAYOUTS.length > 2 ? LAYOUTS.slice(2) : LAYOUTS;
  const layout = endlessLayouts[(endlessIndex - 1) % endlessLayouts.length];

  return {
    day: safeDay,
    title: `24H 無盡大夜班：第 ${safeDay} 夜`,
    targetScore: scaledTarget,
    maxSteps,
    layoutId: layout.id,
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    unlockedFeatures: getUnlockedFeaturesForDay(safeDay),
    mechanics: {
      hasThunderStrikes: true,
      hasToxicMist: true,
      hasMovingGoblin: true,
      hasFeverMode: true,
    },
  };
}

/**
 * Resolve StageConfig for any day (1-7 story stages, 8+ Endless Mode).
 */
export function getStageConfigForDay(day: number): StageConfig {
  const safeDay = Math.max(1, Math.floor(day));
  if (safeDay <= 7) {
    return STAGES_BY_DAY[safeDay] ?? STAGES_BY_DAY[1];
  }
  return generateEndlessStage(safeDay);
}
