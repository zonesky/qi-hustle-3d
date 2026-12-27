/**
 * src/engine-v2/blast.ts
 * 連環引爆 BFS、預覽計算與 BlastWave 結算核心（預覽與實際結算 100% 共用同一純函式）。
 */

import { coordKey, getBlastFootprint } from './footprints';
import { CAPTAIN_PROFILES, PLAYBACK_BUDGET_MS, SCORING_CONFIG } from './stageConfig';
import type {
  BlastCellPreview,
  BlastPreview,
  BlastScoreBreakdown,
  BlastSubWave,
  BlastWave,
  BoardState,
  CaptainId,
  ChainLinkPreview,
  Coord,
  CupEntity,
  OrderProgressState,
  ScoringFormulaConfig,
} from './types';

export interface BlastEvaluationResult {
  readonly preview: BlastPreview;
  readonly wave: BlastWave;
}

function isCorruptionCounterEligible(
  cup: CupEntity,
  scoring: ScoringFormulaConfig,
): boolean {
  if (cup.corruptionCountdown === null || cup.corruptionCountdown <= 0) {
    return false;
  }
  if (scoring.ripeOnlyForCounterBonus) {
    return cup.corruptionCountdown === 1;
  }
  return true;
}

/**
 * 單一純函式同時產出 BlastPreview 與 BlastWave，保證「鎖定預覽 === 實體出餐引爆實得」。
 */
export function evaluateBlast(
  board: BoardState,
  origin: Coord,
  captainId: CaptainId,
  orders: readonly OrderProgressState[],
  isFallbackSingleClear: boolean,
  scoring: ScoringFormulaConfig = SCORING_CONFIG,
): BlastEvaluationResult | null {
  const originCup = board.grid[origin.row]?.[origin.col] ?? null;
  if (!originCup) return null;

  const captain = CAPTAIN_PROFILES[captainId];

  // Case A：Lv.1 單格保底清除（無範圍擴散、不觸發連環、不吃滿格加權與 3x 反殺）
  if (isFallbackSingleClear) {
    const orderDeltas: Record<string, number> = {};
    const matchedOrderIds: string[] = [];
    let newlyCompletedLines = 0;

    for (const order of orders) {
      const remaining = Math.max(0, order.requiredCount - order.completedCount);
      if (remaining > 0 && originCup.kind === order.kind && originCup.tier === order.exactTier) {
        orderDeltas[order.id] = 1;
        matchedOrderIds.push(order.id);
        if (order.completedCount + 1 >= order.requiredCount) {
          newlyCompletedLines += 1;
        }
      }
    }

    const orderBonusScore = newlyCompletedLines * scoring.orderLineClearBonus;
    const totalBlastScore = scoring.lv1FallbackScore + orderBonusScore;

    const breakdown: BlastScoreBreakdown = {
      rawCellScore: scoring.lv1FallbackScore,
      solidCount: 1,
      emptyCount: 0,
      coverageRatio: 1,
      solidCoverageMult: 1,
      captainEfficiency: 1,
      fullSolidBonusApplied: false,
      fullSolidMult: 1,
      chainCount: 0,
      chainMult: 1,
      corruptionCounterCells: 0,
      orderBonusScore,
      totalBlastScore,
    };

    const cellPreview: BlastCellPreview = {
      coord: origin,
      waveDepth: 0,
      isEmpty: false,
      isChainTrigger: false,
      isCorruptionCounter: false,
      matchesOrderIds: matchedOrderIds,
      cellContributionScore: scoring.lv1FallbackScore,
    };

    const subWave: BlastSubWave = {
      waveDepth: 0,
      sourceCoord: origin,
      sourceTier: originCup.tier,
      sourceKind: originCup.kind,
      coveredCoords: [origin],
      triggeredChainCoords: [],
    };

    const corruptionClearedCoords =
      originCup.corruptionCountdown !== null ? [origin] : [];

    const preview: BlastPreview = {
      origin,
      isFallbackSingleClear: true,
      cells: [cellPreview],
      chainLinks: [],
      estimatedOrderDeltas: orderDeltas,
      breakdown,
    };

    const wave: BlastWave = {
      origin,
      isFallbackSingleClear: true,
      subWaves: [subWave],
      clearedCoords: [origin],
      emptyWastedCoords: [],
      corruptionClearedCoords,
      orderDeltas,
      breakdown,
      suggestedDurationMs: PLAYBACK_BUDGET_MS.blastBaseMs,
    };

    return { preview, wave };
  }

  // Case B：主動炸彈杯引爆（tier >= 2）＋ BFS 分層連環展開
  if (originCup.tier < 2) {
    return null;
  }

  const detonatedBombs = new Set<string>([coordKey(origin)]);
  const cellDepthMap = new Map<string, { coord: Coord; waveDepth: number }>();
  const chainLinks: ChainLinkPreview[] = [];
  const subWaves: BlastSubWave[] = [];

  let frontier: Array<{ coord: Coord; waveDepth: number }> = [
    { coord: origin, waveDepth: 0 },
  ];

  while (frontier.length > 0) {
    const nextFrontier: Array<{ coord: Coord; waveDepth: number }> = [];

    for (const item of frontier) {
      const bombCup = board.grid[item.coord.row][item.coord.col];
      if (!bombCup) continue;

      const covered = getBlastFootprint(
        captainId,
        bombCup.tier,
        item.coord,
        board.rows,
        board.cols,
      );
      const triggeredChainCoords: Coord[] = [];

      for (const c of covered) {
        const key = coordKey(c);
        if (!cellDepthMap.has(key)) {
          cellDepthMap.set(key, { coord: c, waveDepth: item.waveDepth });
        }
        const targetCup = board.grid[c.row][c.col];
        if (targetCup && targetCup.tier >= 2 && !detonatedBombs.has(key)) {
          detonatedBombs.add(key);
          triggeredChainCoords.push(c);
          chainLinks.push({
            from: item.coord,
            to: c,
            waveDepth: item.waveDepth + 1,
          });
          nextFrontier.push({ coord: c, waveDepth: item.waveDepth + 1 });
        }
      }

      subWaves.push({
        waveDepth: item.waveDepth,
        sourceCoord: item.coord,
        sourceTier: bombCup.tier,
        sourceKind: bombCup.kind,
        coveredCoords: covered,
        triggeredChainCoords,
      });
    }

    nextFrontier.sort((a, b) =>
      a.coord.row !== b.coord.row ? a.coord.row - b.coord.row : a.coord.col - b.coord.col,
    );
    frontier = nextFrontier;
  }

  // 對全體覆蓋格聯集去重，按 (row, col) 確定性排序
  const unionEntries = Array.from(cellDepthMap.values()).sort((a, b) =>
    a.coord.row !== b.coord.row ? a.coord.row - b.coord.row : a.coord.col - b.coord.col,
  );

  const originKey = coordKey(origin);
  const cells: BlastCellPreview[] = [];
  const clearedCoords: Coord[] = [];
  const emptyWastedCoords: Coord[] = [];
  const corruptionClearedCoords: Coord[] = [];

  // 追蹤未完成訂單的剩餘需求量
  const orderRemaining: Record<string, number> = {};
  const orderDeltas: Record<string, number> = {};
  for (const order of orders) {
    orderRemaining[order.id] = Math.max(0, order.requiredCount - order.completedCount);
  }

  let rawCellScore = 0;
  let solidCount = 0;
  let emptyCount = 0;
  let corruptionCounterCells = 0;

  for (const entry of unionEntries) {
    const { coord, waveDepth } = entry;
    const key = coordKey(coord);
    const cup = board.grid[coord.row][coord.col];

    if (cup === null) {
      // 空格零倍率：貢獻 0 分且不計入 solidCount（零倍率疊加）
      emptyCount += 1;
      emptyWastedCoords.push(coord);
      cells.push({
        coord,
        waveDepth,
        isEmpty: true,
        isChainTrigger: false,
        isCorruptionCounter: false,
        matchesOrderIds: [],
        cellContributionScore: 0,
      });
      continue;
    }

    solidCount += 1;
    clearedCoords.push(coord);

    if (cup.corruptionCountdown !== null) {
      corruptionClearedCoords.push(coord);
    }

    const isCounter = isCorruptionCounterEligible(cup, scoring);
    if (isCounter) {
      corruptionCounterCells += 1;
    }

    const baseScore = scoring.tierBaseCellScore[cup.tier];
    const cellContributionScore = Math.round(
      baseScore * (isCounter ? scoring.corruptionCounterMult * captain.corruptionBonusMult : 1),
    );
    rawCellScore += cellContributionScore;

    const matchesOrderIds: string[] = [];
    for (const order of orders) {
      if (
        orderRemaining[order.id] > 0 &&
        cup.kind === order.kind &&
        cup.tier === order.exactTier
      ) {
        orderRemaining[order.id] -= 1;
        orderDeltas[order.id] = (orderDeltas[order.id] ?? 0) + 1;
        matchesOrderIds.push(order.id);
      }
    }

    cells.push({
      coord,
      waveDepth,
      isEmpty: false,
      isChainTrigger: key !== originKey && detonatedBombs.has(key),
      isCorruptionCounter: isCounter,
      matchesOrderIds,
      cellContributionScore,
    });
  }

  let newlyCompletedLines = 0;
  for (const order of orders) {
    const delta = orderDeltas[order.id] ?? 0;
    if (
      order.completedCount < order.requiredCount &&
      order.completedCount + delta >= order.requiredCount
    ) {
      newlyCompletedLines += 1;
    }
  }

  const totalFootprintCount = solidCount + emptyCount;
  const coverageRatio = totalFootprintCount > 0 ? solidCount / totalFootprintCount : 0;
  const solidCoverageMult =
    scoring.coverageMultFloor + (1 - scoring.coverageMultFloor) * coverageRatio;
  const captainEfficiency = captain.captainCellEfficiency;
  const fullSolidBonusApplied = emptyCount === 0 && solidCount > 0;
  const fullSolidMult = fullSolidBonusApplied ? 1 + scoring.fullSolidBonusRate : 1;
  const chainCount = Math.max(0, detonatedBombs.size - 1);
  const chainMult = 1 + chainCount * scoring.chainMultStep;
  const orderBonusScore = newlyCompletedLines * scoring.orderLineClearBonus;

  const totalBlastScore =
    Math.round(
      rawCellScore * captainEfficiency * solidCoverageMult * fullSolidMult * chainMult,
    ) + orderBonusScore;

  const breakdown: BlastScoreBreakdown = {
    rawCellScore,
    solidCount,
    emptyCount,
    coverageRatio,
    solidCoverageMult,
    captainEfficiency,
    fullSolidBonusApplied,
    fullSolidMult,
    chainCount,
    chainMult,
    corruptionCounterCells,
    orderBonusScore,
    totalBlastScore,
  };

  const maxDepth = subWaves.reduce((m, s) => Math.max(m, s.waveDepth), 0);
  const suggestedDurationMs =
    PLAYBACK_BUDGET_MS.blastBaseMs + maxDepth * PLAYBACK_BUDGET_MS.blastPerSubWaveMs;

  const preview: BlastPreview = {
    origin,
    isFallbackSingleClear: false,
    cells,
    chainLinks,
    estimatedOrderDeltas: orderDeltas,
    breakdown,
  };

  const wave: BlastWave = {
    origin,
    isFallbackSingleClear: false,
    subWaves,
    clearedCoords,
    emptyWastedCoords,
    corruptionClearedCoords,
    orderDeltas,
    breakdown,
    suggestedDurationMs,
  };

  return { preview, wave };
}

/**
 * 將 BlastWave 實際套用至盤面（清除被炸格位，留待 DropWave 重力補滿）。
 */
export function applyBlastClearToBoard(board: BoardState, wave: BlastWave): BoardState {
  const nextGrid = board.grid.map((row) => [...row]);
  for (const c of wave.clearedCoords) {
    nextGrid[c.row][c.col] = null;
  }
  return {
    rows: board.rows,
    cols: board.cols,
    grid: nextGrid,
  };
}
