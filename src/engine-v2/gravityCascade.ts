/**
 * src/engine-v2/gravityCascade.ts
 * 重力下沉補料（DropWave）＋ 僅針對無障礙基礎 Lv.1 的 3+ 同類天降連消（CascadeWave[]）。
 * 核心不變量：
 * 1. Lv.2+ 高階炸彈杯免疫天降連消與自動升階；一般關卡隨重力下沉，第 4 關浮空詞條下懸浮定格原位。
 * 2. 碎冰杯（iceLayers > 0）與汙染杯隨正常重力下沉，且完全免疫 Lv.1 天降連消。
 * 3. 第 4 關浮空炮台：即使 Lv.2+ 停在頂列 row 0，新生成 Lv.1 仍正確繞過並填滿其下方 row 1+ 空格。
 */

import { coordKey } from './footprints';
import { pickWeighted } from './prng';
import { PLAYBACK_BUDGET_MS, SCORING_CONFIG } from './stageConfig';
import type {
  BoardCell,
  BoardState,
  CascadeMatchGroup,
  CascadeWave,
  Coord,
  CupEntity,
  CupKind,
  DropFallMove,
  DropSpawnEntry,
  DropWave,
  PrngState,
  ScoringFormulaConfig,
} from './types';

export interface GravityOptions {
  /** 第 4 關反轉詞條：所有 Lv.2+ 高階杯懸浮定格原位，Lv.1 繞過下落補滿 */
  readonly floatingBombs?: boolean;
}

export interface DropResult {
  readonly board: BoardState;
  readonly dropWave: DropWave;
  readonly prng: PrngState;
  readonly nextCupSeq: number;
}

export interface DropAndCascadeResult {
  readonly board: BoardState;
  readonly initialDrop: DropWave;
  readonly cascadeWaves: readonly CascadeWave[];
  readonly totalCascadeScore: number;
  readonly prng: PrngState;
  readonly nextCupSeq: number;
}

/**
 * 執行單次全盤重力下沉並於各欄空位補滿全新 Lv.1 基礎杯。
 * 支援第 4 關浮空炮台（Lv.2+ 定格原位，含頂列 row 0，下方空位由 Lv.1 繞過補滿）。
 */
export function applyGravityAndRefill(
  board: BoardState,
  prng: PrngState,
  nextCupSeq: number,
  flavorWeights: Readonly<Record<CupKind, number>>,
  activeKinds: readonly CupKind[],
  options: GravityOptions = {},
): DropResult {
  const { rows, cols } = board;
  const floatingBombs = Boolean(options.floatingBombs);
  const nextGrid: BoardCell[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => null),
  );

  const falls: DropFallMove[] = [];
  const spawns: DropSpawnEntry[] = [];
  let curPrng = prng;
  let seq = nextCupSeq;

  for (let col = 0; col < cols; col++) {
    if (!floatingBombs) {
      let writeRow = rows - 1;
      for (let row = rows - 1; row >= 0; row--) {
        const cup = board.grid[row][col];
        if (!cup) continue;
        nextGrid[writeRow][col] = cup;
        if (writeRow !== row) {
          falls.push({
            cupId: cup.id,
            from: { row, col },
            to: { row: writeRow, col },
            tier: cup.tier,
          });
        }
        writeRow -= 1;
      }

      const emptyCount = writeRow + 1;
      for (let r = writeRow; r >= 0; r--) {
        const picked = pickWeighted(curPrng, flavorWeights, activeKinds);
        curPrng = picked.nextPrng;
        seq += 1;
        const newCup: CupEntity = {
          id: `cup_${seq}`,
          kind: picked.item,
          tier: 1,
          corruptionCountdown: null,
          iceLayers: 0,
        };
        nextGrid[r][col] = newCup;
        spawns.push({
          cupId: newCup.id,
          kind: newCup.kind,
          tier: 1,
          spawnRowOffset: emptyCount - r,
          to: { row: r, col },
        });
      }
      continue;
    }

    // 第 4 關浮空炮台模式：Lv.2+ 定格原位，非定格杯由下往上填入非定格槽位，剩餘空槽由上方補滿 Lv.1
    const pinnedRow = new Array<boolean>(rows).fill(false);
    const movableCups: Array<{ origRow: number; cup: CupEntity }> = [];
    const openRowsBottomUp: number[] = [];

    for (let row = rows - 1; row >= 0; row--) {
      const cup = board.grid[row][col];
      if (cup && cup.tier >= 2) {
        pinnedRow[row] = true;
        nextGrid[row][col] = cup;
      } else {
        openRowsBottomUp.push(row);
        if (cup) {
          movableCups.push({ origRow: row, cup });
        }
      }
    }

    // 先將原本存活的非浮空杯（Lv.1／含冰殼或汙染）壓縮進由底往上的可用槽位
    let openCursor = 0;
    for (const item of movableCups) {
      const targetRow = openRowsBottomUp[openCursor];
      openCursor += 1;
      nextGrid[targetRow][col] = item.cup;
      if (targetRow !== item.origRow) {
        falls.push({
          cupId: item.cup.id,
          from: { row: item.origRow, col },
          to: { row: targetRow, col },
          tier: item.cup.tier,
        });
      }
    }

    // 剩餘未填滿的可用槽位（包含被 row 0 浮空炮台壓在底下的 row 1+ 空格）由頂部生成新 Lv.1 繞行填入
    const remainingOpenRows = openRowsBottomUp.slice(openCursor); // 由下往上排
    for (let i = 0; i < remainingOpenRows.length; i++) {
      const targetRow = remainingOpenRows[i];
      const picked = pickWeighted(curPrng, flavorWeights, activeKinds);
      curPrng = picked.nextPrng;
      seq += 1;
      const newCup: CupEntity = {
        id: `cup_${seq}`,
        kind: picked.item,
        tier: 1,
        corruptionCountdown: null,
        iceLayers: 0,
      };
      nextGrid[targetRow][col] = newCup;
      spawns.push({
        cupId: newCup.id,
        kind: newCup.kind,
        tier: 1,
        // 最底端新補位先行落入（spawnRowOffset = 1..remainingOpenRows.length），順暢穿過頂列浮空炮台
        spawnRowOffset: i + 1,
        to: { row: targetRow, col },
      });
    }
  }

  return {
    board: { rows, cols, grid: nextGrid },
    dropWave: {
      falls,
      spawns,
      suggestedDurationMs:
        falls.length === 0 && spawns.length === 0 ? 0 : PLAYBACK_BUDGET_MS.dropBaseMs,
    },
    prng: curPrng,
    nextCupSeq: seq,
  };
}

function isCascadeEligibleLv1(cup: BoardCell): cup is CupEntity {
  return (
    cup !== null &&
    cup.tier === 1 &&
    cup.corruptionCountdown === null &&
    cup.iceLayers === 0
  );
}

/**
 * 僅掃描「未汙染且無冰殼之 Lv.1 基礎杯」水平／垂直連續 >= 3 格同口味連線，
 * 並將同口味相交或正交相連的命中格合併為連消群組。
 */
export function findLv1MatchGroups(board: BoardState): Array<{ kind: CupKind; coords: Coord[] }> {
  const { rows, cols, grid } = board;
  const matchedMap = new Map<string, { coord: Coord; kind: CupKind }>();

  for (let r = 0; r < rows; r++) {
    let c = 0;
    while (c < cols) {
      const startCup = grid[r][c];
      if (!isCascadeEligibleLv1(startCup)) {
        c += 1;
        continue;
      }
      let end = c + 1;
      while (end < cols) {
        const nextCup = grid[r][end];
        if (!isCascadeEligibleLv1(nextCup) || nextCup.kind !== startCup.kind) break;
        end += 1;
      }
      if (end - c >= 3) {
        for (let x = c; x < end; x++) {
          matchedMap.set(`${r},${x}`, { coord: { row: r, col: x }, kind: startCup.kind });
        }
      }
      c = end;
    }
  }

  for (let c = 0; c < cols; c++) {
    let r = 0;
    while (r < rows) {
      const startCup = grid[r][c];
      if (!isCascadeEligibleLv1(startCup)) {
        r += 1;
        continue;
      }
      let end = r + 1;
      while (end < rows) {
        const nextCup = grid[end][c];
        if (!isCascadeEligibleLv1(nextCup) || nextCup.kind !== startCup.kind) break;
        end += 1;
      }
      if (end - r >= 3) {
        for (let y = r; y < end; y++) {
          matchedMap.set(`${y},${c}`, { coord: { row: y, col: c }, kind: startCup.kind });
        }
      }
      r = end;
    }
  }

  if (matchedMap.size === 0) return [];

  const visited = new Set<string>();
  const groups: Array<{ kind: CupKind; coords: Coord[] }> = [];
  const sortedKeys = Array.from(matchedMap.keys()).sort();

  const dirs: readonly [number, number][] = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  for (const startKey of sortedKeys) {
    if (visited.has(startKey)) continue;
    const startEntry = matchedMap.get(startKey)!;
    const queue = [startEntry];
    visited.add(startKey);
    const coords: Coord[] = [];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      coords.push(cur.coord);

      for (const [dr, dc] of dirs) {
        const nk = `${cur.coord.row + dr},${cur.coord.col + dc}`;
        if (visited.has(nk)) continue;
        const neighbor = matchedMap.get(nk);
        if (neighbor && neighbor.kind === startEntry.kind) {
          visited.add(nk);
          queue.push(neighbor);
        }
      }
    }

    coords.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
    groups.push({ kind: startEntry.kind, coords });
  }

  return groups;
}

/**
 * 執行完整「初次重力補滿 → Lv.1 3+ 自動天降連消迴圈」。
 */
export function resolveDropAndCascades(
  boardAfterBlast: BoardState,
  prng: PrngState,
  nextCupSeq: number,
  flavorWeights: Readonly<Record<CupKind, number>>,
  activeKinds: readonly CupKind[],
  scoring: ScoringFormulaConfig = SCORING_CONFIG,
  cascadeScoreCap: number | null = null,
  gravityOptions: GravityOptions = {},
): DropAndCascadeResult {
  const firstDrop = applyGravityAndRefill(
    boardAfterBlast,
    prng,
    nextCupSeq,
    flavorWeights,
    activeKinds,
    gravityOptions,
  );

  let currentBoard = firstDrop.board;
  let currentPrng = firstDrop.prng;
  let currentSeq = firstDrop.nextCupSeq;
  const cascadeWaves: CascadeWave[] = [];
  let totalCascadeScore = 0;

  for (let waveIndex = 0; waveIndex < scoring.maxCascadeWaves; waveIndex++) {
    const rawGroups = findLv1MatchGroups(currentBoard);
    if (rawGroups.length === 0) break;

    const table = scoring.cascadeWaveMultTable;
    const comboMult =
      table.length > 0 ? table[Math.min(waveIndex, table.length - 1)] : 0.5;
    const groups: CascadeMatchGroup[] = [];
    const clearedCoords: Coord[] = [];
    const seenClear = new Set<string>();
    let rawWaveSum = 0;

    const flavorCountKey = activeKinds.length >= 4 ? 4 : 3;
    const flavorRarityMult = scoring.cascadeFlavorMult[flavorCountKey] ?? 1;

    for (const rg of rawGroups) {
      const extraBonus = 1 + Math.max(0, rg.coords.length - 3) * scoring.cascadeExtraCellBonus;
      const groupScore = Math.round(
        rg.coords.length * scoring.cascadeBaseCellScore * flavorRarityMult * extraBonus,
      );
      rawWaveSum += groupScore;
      groups.push({
        kind: rg.kind,
        coords: rg.coords,
        groupScore,
      });
      for (const c of rg.coords) {
        const k = coordKey(c);
        if (!seenClear.has(k)) {
          seenClear.add(k);
          clearedCoords.push(c);
        }
      }
    }

    const rawWaveScore = Math.round(rawWaveSum * comboMult);
    const waveScore =
      cascadeScoreCap !== null
        ? Math.max(0, Math.min(rawWaveScore, cascadeScoreCap - totalCascadeScore))
        : rawWaveScore;
    totalCascadeScore += waveScore;

    const nextGrid = currentBoard.grid.map((row) => [...row]);
    for (const c of clearedCoords) {
      nextGrid[c.row][c.col] = null;
    }

    const followUp = applyGravityAndRefill(
      { rows: currentBoard.rows, cols: currentBoard.cols, grid: nextGrid },
      currentPrng,
      currentSeq,
      flavorWeights,
      activeKinds,
      gravityOptions,
    );

    const suggestedPlaybackSpeed = Math.min(
      PLAYBACK_BUDGET_MS.cascadeMaxSpeed,
      1 + waveIndex * PLAYBACK_BUDGET_MS.cascadeSpeedStep,
    );
    const suggestedDurationMs = Math.round(
      (PLAYBACK_BUDGET_MS.cascadeBaseWaveMs + followUp.dropWave.suggestedDurationMs) /
        suggestedPlaybackSpeed,
    );

    cascadeWaves.push({
      waveIndex,
      comboMult,
      groups,
      clearedCoords,
      waveScore,
      followUpDrop: followUp.dropWave,
      suggestedPlaybackSpeed,
      suggestedDurationMs,
    });

    currentBoard = followUp.board;
    currentPrng = followUp.prng;
    currentSeq = followUp.nextCupSeq;
  }

  return {
    board: currentBoard,
    initialDrop: firstDrop.dropWave,
    cascadeWaves,
    totalCascadeScore,
    prng: currentPrng,
    nextCupSeq: currentSeq,
  };
}
