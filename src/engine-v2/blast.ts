/**
 * src/engine-v2/blast.ts
 * 連環引爆 BFS、三池計分（BaseAdd × BoardMult × BuildMult）、雙重軟硬上限、
 * 12 法寶觸發、碎冰裂冰／連環瞬破、米米保溫留底與 Boss 雙核破盾核心。
 * 鎖定預覽與實際 BlastWave 100% 共用同一純函式。
 */

import { coordKey, getBlastFootprint } from './footprints';
import { evaluateEquippedJokers } from './jokers';
import { CAPTAIN_PROFILES, PLAYBACK_BUDGET_MS, SCORING_CONFIG } from './stageConfig';
import type {
  ArmedAssistantBuff,
  BlastCellPreview,
  BlastPreview,
  BlastScoreBreakdown,
  BlastSubWave,
  BlastWave,
  BoardState,
  BossShieldState,
  CaptainId,
  ChainLinkPreview,
  Coord,
  CupEntity,
  CupTier,
  DraftOptionId,
  IceLayerCount,
  JokerId,
  OrderProgressState,
  ResidualCupSpawn,
  ScoringFormulaConfig,
} from './types';

export interface BlastEvaluationContext {
  readonly equippedJokers?: readonly JokerId[];
  readonly armedAssistantBuff?: ArmedAssistantBuff;
  readonly activeDraftOptionId?: DraftOptionId | null;
  readonly armedDraftBaseAdd?: number;
  readonly disableNextFullSolidBonus?: boolean;
  readonly mergesThisTurn?: number;
  readonly turnsLeftBeforeDetonate?: number;
  readonly ripeOnlyForCounterBonus?: boolean;
  readonly bossShield?: BossShieldState | null;
  readonly nextCupSeq?: number;
}

export interface BlastEvaluationResult {
  readonly preview: BlastPreview;
  readonly wave: BlastWave;
}

function isCorruptionCounterEligible(
  cup: CupEntity,
  ripeOnly: boolean,
): boolean {
  if (cup.corruptionCountdown === null || cup.corruptionCountdown <= 0) {
    return false;
  }
  if (ripeOnly) {
    return cup.corruptionCountdown === 1;
  }
  return true;
}

/**
 * 連環倍率邊際遞減與硬封頂（前 2 連各 +0.35x，第 3 連起 +0.15x，硬封頂 2.20x）。
 */
export function computeChainMult(
  chainCount: number,
  scoring: ScoringFormulaConfig = SCORING_CONFIG,
): number {
  if (chainCount <= 0) return 1;
  const initialSteps = Math.min(chainCount, scoring.chainMultInitialSteps);
  const lateSteps = Math.max(0, chainCount - scoring.chainMultInitialSteps);
  const raw = 1 + initialSteps * scoring.chainMultStep + lateSteps * scoring.chainMultLateStep;
  return Math.min(scoring.chainMultHardCap, Number(raw.toFixed(4)));
}

/**
 * BuildMult 分段軟上限（>2.50 溢出折半）與硬封頂（3.50x）。
 */
export function computeEffectiveBuildMult(
  rawBuildMult: number,
  scoring: ScoringFormulaConfig = SCORING_CONFIG,
): {
  readonly effectiveBuildMult: number;
  readonly softCapApplied: boolean;
  readonly hardCapApplied: boolean;
} {
  const clampedLow = Math.max(0.85, rawBuildMult);
  if (clampedLow <= scoring.buildMultSoftCapThreshold) {
    return {
      effectiveBuildMult: Number(clampedLow.toFixed(4)),
      softCapApplied: false,
      hardCapApplied: false,
    };
  }
  const softVal =
    scoring.buildMultSoftCapThreshold +
    (clampedLow - scoring.buildMultSoftCapThreshold) * scoring.buildMultSoftCapSlope;
  if (softVal >= scoring.buildMultHardCap) {
    return {
      effectiveBuildMult: scoring.buildMultHardCap,
      softCapApplied: true,
      hardCapApplied: true,
    };
  }
  return {
    effectiveBuildMult: Number(softVal.toFixed(4)),
    softCapApplied: true,
    hardCapApplied: false,
  };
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
  ctx: BlastEvaluationContext = {},
): BlastEvaluationResult | null {
  const originCup = board.grid[origin.row]?.[origin.col] ?? null;
  if (!originCup) return null;
  if (originCup.iceLayers > 0) return null;

  const captain = CAPTAIN_PROFILES[captainId];
  const equippedJokers = ctx.equippedJokers ?? [];
  const armedAssistantBuff = ctx.armedAssistantBuff ?? null;
  const activeDraftOptionId = ctx.activeDraftOptionId ?? null;
  const armedDraftBaseAdd = ctx.armedDraftBaseAdd ?? 0;
  const disableNextFullSolidBonus = ctx.disableNextFullSolidBonus ?? false;
  const mergesThisTurn = ctx.mergesThisTurn ?? 0;
  const turnsLeftBeforeDetonate = ctx.turnsLeftBeforeDetonate ?? 5;
  const ripeOnly = ctx.ripeOnlyForCounterBonus ?? scoring.ripeOnlyForCounterBonus;
  const bossShield = ctx.bossShield ?? null;
  const nextCupSeq = ctx.nextCupSeq ?? 9000;

  // Case A：Lv.1 單格保底清除（無範圍擴散、不觸發連環、不吃滿格加權／法寶／破盾與 3x 反殺）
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

    const jokerEval = evaluateEquippedJokers(equippedJokers, {
      isFallbackSingleClear: true,
      originTier: originCup.tier,
      solidCount: 1,
      emptyCount: 0,
      coverageRatio: 1,
      fullSolidBonusApplied: false,
      chainCount: 0,
      orderHitsCount: matchedOrderIds.length,
      corruptionClearedCount: originCup.corruptionCountdown !== null ? 1 : 0,
      corruptionCounterCells: 0,
      iceTouchedCount: 0,
      mergesThisTurn,
      turnsLeftBeforeDetonate,
    });

    const orderBonusScore = newlyCompletedLines * scoring.orderLineClearBonus;
    const totalBlastScore = scoring.lv1FallbackScore + orderBonusScore;

    const breakdown: BlastScoreBreakdown = {
      rawCellScore: scoring.lv1FallbackScore,
      baseAddScore: 0,
      solidCount: 1,
      emptyCount: 0,
      ignoredEmptyCount: 0,
      coverageRatio: 1,
      solidCoverageMult: 1,
      captainEfficiency: 1,
      fullSolidBonusApplied: false,
      fullSolidMult: 1,
      chainCount: 0,
      chainMult: 1,
      boardMult: 1,
      additiveBuildMult: 1,
      bestConditionalMult: 1,
      rawBuildMult: 1,
      effectiveBuildMult: 1,
      softCapApplied: false,
      hardCapApplied: false,
      corruptionCounterCells: 0,
      iceCrackedCells: 0,
      iceBrokenCells: 0,
      bossShieldDamage: 0,
      orderBonusScore,
      jokerTriggers: jokerEval.triggers,
      totalBlastScore,
    };

    const cellPreview: BlastCellPreview = {
      coord: origin,
      waveDepth: 0,
      hitCount: 1,
      isEmpty: false,
      isChainTrigger: false,
      isCorruptionCounter: false,
      iceLayersBefore: 0,
      iceLayersAfter: 0,
      isIceCrackedOnly: false,
      isIceBroken: false,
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
      iceCrackedCoords: [],
      iceBrokenCoords: [],
      mimiResidualSpawn: null,
      bossShieldDamage: 0,
      jokerTriggers: jokerEval.triggers,
      orderDeltas,
      breakdown,
      suggestedDurationMs: PLAYBACK_BUDGET_MS.blastBaseMs,
    };

    return { preview, wave };
  }

  // Case B：主動炸彈杯引爆（tier >= 2）＋ BFS 分層連環展開（同步統計每格被幾顆炸彈重疊命中）
  if (originCup.tier < 2) {
    return null;
  }

  const detonatedBombs = new Set<string>([coordKey(origin)]);
  const cellDepthMap = new Map<string, { coord: Coord; waveDepth: number }>();
  const hitCountByKey = new Map<string, number>();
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
        hitCountByKey.set(key, (hitCountByKey.get(key) ?? 0) + 1);
        if (!cellDepthMap.has(key)) {
          cellDepthMap.set(key, { coord: c, waveDepth: item.waveDepth });
        }
        const targetCup = board.grid[c.row][c.col];
        // 僅無冰殼的 Lv.2+ 高階杯可連環引爆
        if (targetCup && targetCup.tier >= 2 && targetCup.iceLayers === 0 && !detonatedBombs.has(key)) {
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
  const iceCrackedCoords: Coord[] = [];
  const iceBrokenCoords: Coord[] = [];

  const orderRemaining: Record<string, number> = {};
  const orderDeltas: Record<string, number> = {};
  for (const order of orders) {
    orderRemaining[order.id] = Math.max(0, order.requiredCount - order.completedCount);
  }

  let rawCellScore = 0;
  let solidCount = 0;
  let emptyCount = 0;
  let corruptionCounterCells = 0;
  let iceCrackedCells = 0;
  let iceBrokenCells = 0;

  for (const entry of unionEntries) {
    const { coord, waveDepth } = entry;
    const key = coordKey(coord);
    const hitCount = hitCountByKey.get(key) ?? 1;
    const cup = board.grid[coord.row][coord.col];

    if (cup === null) {
      // 空格零倍率：貢獻 0 分且不計入 solidCount
      emptyCount += 1;
      emptyWastedCoords.push(coord);
      cells.push({
        coord,
        waveDepth,
        hitCount,
        isEmpty: true,
        isChainTrigger: false,
        isCorruptionCounter: false,
        iceLayersBefore: 0,
        iceLayersAfter: 0,
        isIceCrackedOnly: false,
        isIceBroken: false,
        matchesOrderIds: [],
        cellContributionScore: 0,
      });
      continue;
    }

    // 實心格（含碎冰格，碎冰不扣覆蓋率）
    solidCount += 1;
    const iceBefore = cup.iceLayers;
    const iceAfter = Math.max(0, iceBefore - hitCount) as IceLayerCount;
    const baseScore = scoring.tierBaseCellScore[cup.tier];

    if (iceBefore > 0 && iceAfter > 0) {
      // 2 層冰被單顆炸彈命中：削至 1 層裂冰留場、不進訂單、給予原格底分 50% 即時回饋
      iceCrackedCells += 1;
      iceCrackedCoords.push(coord);
      const crackScore = Math.round(baseScore * scoring.iceCrackScoreRatio);
      rawCellScore += crackScore;

      cells.push({
        coord,
        waveDepth,
        hitCount,
        isEmpty: false,
        isChainTrigger: false,
        isCorruptionCounter: false,
        iceLayersBefore: iceBefore,
        iceLayersAfter: iceAfter,
        isIceCrackedOnly: true,
        isIceBroken: false,
        matchesOrderIds: [],
        cellContributionScore: crackScore,
      });
      continue;
    }

    // 一般實心格或本次破冰清除格（1->0 或 2->0 連環重疊瞬破）
    const isIceBroken = iceBefore > 0 && iceAfter === 0;
    if (isIceBroken) {
      iceBrokenCells += 1;
      iceBrokenCoords.push(coord);
    }

    clearedCoords.push(coord);

    if (cup.corruptionCountdown !== null) {
      corruptionClearedCoords.push(coord);
    }

    const isCounter = isCorruptionCounterEligible(cup, ripeOnly);
    if (isCounter) {
      corruptionCounterCells += 1;
    }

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
      hitCount,
      isEmpty: false,
      isChainTrigger: key !== originKey && detonatedBombs.has(key),
      isCorruptionCounter: isCounter,
      iceLayersBefore: iceBefore,
      iceLayersAfter: 0,
      isIceCrackedOnly: false,
      isIceBroken,
      matchesOrderIds,
      cellContributionScore,
    });
  }

  let newlyCompletedLines = 0;
  let totalOrderHits = 0;
  for (const order of orders) {
    const delta = orderDeltas[order.id] ?? 0;
    totalOrderHits += delta;
    if (
      order.completedCount < order.requiredCount &&
      order.completedCount + delta >= order.requiredCount
    ) {
      newlyCompletedLines += 1;
    }
  }

  // ==================== 池 2：BoardMult（盤面操作乘區） ====================
  const ignoredEmptyCount =
    armedAssistantBuff === 'ahong_ignore_empty' ? Math.min(2, emptyCount) : 0;
  const effectiveEmptyForCoverage = Math.max(0, emptyCount - ignoredEmptyCount);
  const effectiveFootprintCount = solidCount + effectiveEmptyForCoverage;
  const coverageRatio =
    effectiveFootprintCount > 0 ? solidCount / effectiveFootprintCount : 0;
  const solidCoverageMult =
    scoring.coverageMultFloor + (1 - scoring.coverageMultFloor) * coverageRatio;

  const captainEfficiency = captain.captainCellEfficiency;
  // 阿宏副手技絕不偽造滿格；軸 C 雙引信代價會停用本次滿格加權
  const fullSolidBonusApplied =
    emptyCount === 0 && solidCount > 0 && !disableNextFullSolidBonus;
  const fullSolidRate = captain.fullSolidBonusRateOverride ?? scoring.fullSolidBonusRate;
  const fullSolidMult = fullSolidBonusApplied ? 1 + fullSolidRate : 1;

  const chainCount = Math.max(0, detonatedBombs.size - 1);
  const chainMult = computeChainMult(chainCount, scoring);
  const boardMult = solidCoverageMult * fullSolidMult * chainMult;

  // ==================== 池 1 & 池 3：BaseAdd 與 BuildMult ====================
  const jokerEval = evaluateEquippedJokers(equippedJokers, {
    isFallbackSingleClear: false,
    originTier: originCup.tier,
    solidCount,
    emptyCount,
    coverageRatio,
    fullSolidBonusApplied,
    chainCount,
    orderHitsCount: totalOrderHits,
    corruptionClearedCount: corruptionClearedCoords.length,
    corruptionCounterCells,
    iceTouchedCount: iceCrackedCells + iceBrokenCells,
    mergesThisTurn,
    turnsLeftBeforeDetonate,
  });

  let baseAddScore = jokerEval.totalBaseAdd + armedDraftBaseAdd;
  let additiveBuildDelta = jokerEval.totalBuildMultAdd;

  // 旦旦隊長被動：連環引爆每顆副彈 BaseAdd +55
  if (captain.chainBaseAddPerBomb && chainCount > 0) {
    baseAddScore += chainCount * captain.chainBaseAddPerBomb;
  }

  // 副手武裝增益
  if (armedAssistantBuff === 'dandan_vip_boost') {
    additiveBuildDelta += 0.35;
    if (chainCount > 0) {
      baseAddScore += chainCount * 45;
    }
  } else if (armedAssistantBuff === 'danny_corruption_add') {
    if (corruptionClearedCoords.length > 0) {
      baseAddScore += 95;
    }
  } else if (armedAssistantBuff === 'danny_flat_add') {
    baseAddScore += 55;
  }

  // 中段 3 選 1 常駐效果
  if (activeDraftOptionId === 'draft_payoff_full_solid' && fullSolidBonusApplied) {
    baseAddScore += 150;
  } else if (activeDraftOptionId === 'draft_payoff_order_sniper') {
    const sniperHits = totalOrderHits + corruptionCounterCells;
    if (sniperHits > 0) {
      baseAddScore += Math.min(240, sniperHits * 120);
    }
  } else if (activeDraftOptionId === 'draft_payoff_high_tier' && originCup.tier >= 3) {
    additiveBuildDelta += 0.4;
  } else if (activeDraftOptionId === 'draft_twist_chain_overclock') {
    if (chainCount >= 1) {
      additiveBuildDelta += 0.55;
    } else {
      additiveBuildDelta -= 0.15;
    }
  } else if (activeDraftOptionId === 'draft_twist_greedy_sludge') {
    const touchedObstacle = iceCrackedCells + iceBrokenCells + corruptionClearedCoords.length > 0;
    if (touchedObstacle || emptyCount >= 2) {
      baseAddScore += 110;
      additiveBuildDelta += 0.25;
    }
  }

  const additiveBuildMult = Math.max(0.85, Number((1 + additiveBuildDelta).toFixed(4)));
  const bestConditionalMult = jokerEval.bestConditionalMult;
  const rawBuildMult = Number((additiveBuildMult * bestConditionalMult).toFixed(4));
  const { effectiveBuildMult, softCapApplied, hardCapApplied } = computeEffectiveBuildMult(
    rawBuildMult,
    scoring,
  );

  // 第 5 關 Boss 雙核破盾：連環引爆（>=1 連）或主動起爆 Lv.3+ 主杯各削 1 盾（同時達成一次削 2 盾）
  let bossShieldDamage = 0;
  if (bossShield && bossShield.remainingShield > 0) {
    const rawDamage = (chainCount >= 1 ? 1 : 0) + (originCup.tier >= 3 ? 1 : 0);
    bossShieldDamage = Math.min(bossShield.remainingShield, rawDamage);
  }

  // 米米專屬被動（保溫留底）：主動起爆 Lv.3+ 主杯清場後於原格留 1 顆降 1 階、清汙清冰餘溫杯
  let mimiResidualSpawn: ResidualCupSpawn | null = null;
  if (captain.retainResidualOnLv3Plus && originCup.tier >= 3) {
    const residualTier = (originCup.tier - 1) as CupTier;
    mimiResidualSpawn = {
      coord: origin,
      cup: {
        id: `cup_${nextCupSeq + 1}`,
        kind: originCup.kind,
        tier: residualTier,
        corruptionCountdown: null,
        iceLayers: 0,
      },
    };
  }

  const orderBonusScore = newlyCompletedLines * scoring.orderLineClearBonus;
  // captainEfficiency 正規化不同隊長單次覆蓋格數差異，使 BaseAdd 法寶／副手對 5 位隊長維持等值收益
  const normalizedCellScore = rawCellScore * captainEfficiency;
  const totalBlastScore =
    Math.round((normalizedCellScore + baseAddScore) * boardMult * effectiveBuildMult) +
    orderBonusScore;

  const breakdown: BlastScoreBreakdown = {
    rawCellScore,
    baseAddScore,
    solidCount,
    emptyCount,
    ignoredEmptyCount,
    coverageRatio,
    solidCoverageMult,
    captainEfficiency,
    fullSolidBonusApplied,
    fullSolidMult,
    chainCount,
    chainMult,
    boardMult: Number(boardMult.toFixed(4)),
    additiveBuildMult,
    bestConditionalMult,
    rawBuildMult,
    effectiveBuildMult,
    softCapApplied,
    hardCapApplied,
    corruptionCounterCells,
    iceCrackedCells,
    iceBrokenCells,
    bossShieldDamage,
    orderBonusScore,
    jokerTriggers: jokerEval.triggers,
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
    iceCrackedCoords,
    iceBrokenCoords,
    mimiResidualSpawn,
    bossShieldDamage,
    jokerTriggers: jokerEval.triggers,
    orderDeltas,
    breakdown,
    suggestedDurationMs,
  };

  return { preview, wave };
}

/**
 * 將 BlastWave 實際套用至盤面：
 * 1. 清除已爆破格位（clearedCoords）
 * 2. 將僅裂冰格位（iceCrackedCoords）的 iceLayers 降為 1 並留場
 * 3. 若觸發米米保溫留底，於原格置入降 1 階餘溫杯
 */
export function applyBlastClearToBoard(board: BoardState, wave: BlastWave): BoardState {
  const nextGrid = board.grid.map((row) => [...row]);

  for (const c of wave.clearedCoords) {
    nextGrid[c.row][c.col] = null;
  }

  for (const c of wave.iceCrackedCoords) {
    const cup = nextGrid[c.row][c.col];
    if (cup && cup.iceLayers > 1) {
      nextGrid[c.row][c.col] = {
        ...cup,
        iceLayers: (cup.iceLayers - 1) as IceLayerCount,
      };
    }
  }

  if (wave.mimiResidualSpawn) {
    const { coord, cup } = wave.mimiResidualSpawn;
    nextGrid[coord.row][coord.col] = cup;
  }

  return {
    rows: board.rows,
    cols: board.cols,
    grid: nextGrid,
  };
}
