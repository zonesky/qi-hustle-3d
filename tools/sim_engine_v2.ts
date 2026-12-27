/**
 * tools/sim_engine_v2.ts
 * Gate 1A 輕量無頭平衡壓測腳本：
 * 針對 5×5 / 6×6 × (3 口味 vs 4 口味) × (波波 / 丹尼) × (無腦猛合留空 vs 保滿格連環策略)
 * 各跑 200 局，驗證 3 條健康紅線：
 *   1. 平均天降分數佔比落在 15%～30%（且單局極端值 <= 45%）
 *   2. 同關卡下波波與丹尼均分落差控制在 ±15% 以內
 *   3. 「保滿格／連環策略」的勝率與均分顯著高於「無腦留空亂炸策略」
 *
 * 執行方式：npx tsx tools/sim_engine_v2.ts
 */

import {
  SCORING_CONFIG,
  STAGE_CONFIGS,
  coordKey,
  createStageRun,
  dispatchV2Action,
  doesCupMatchUnfinishedOrder,
  evaluateBlast,
  getBlastFootprint,
  validateMerge,
  type BoardSizePreset,
  type CaptainId,
  type Coord,
  type FlavorCountPreset,
  type StageId,
  type StageRunState,
} from '../src/engine-v2';

type StrategyId = 'sloppy_empty' | 'full_solid_chain';

const RUNS_PER_BUCKET = 200;

interface BucketResult {
  readonly label: string;
  readonly stageId: StageId;
  readonly boardSize: BoardSizePreset;
  readonly flavorCount: FlavorCountPreset;
  readonly captainId: CaptainId;
  readonly strategy: StrategyId;
  readonly runs: number;
  readonly winRate: number;
  readonly avgScore: number;
  readonly avgActiveScore: number;
  readonly avgCascadeScore: number;
  readonly avgCascadeSharePct: number;
  readonly maxCascadeSharePct: number;
  readonly avgFullSolidCount: number;
  readonly avgChainCount: number;
  readonly avgTurnsUsed: number;
  readonly avgScorePerTurn: number;
}

function listAllLegalMerges(state: StageRunState): Array<{ from: Coord; to: Coord }> {
  const { rows, cols, grid } = state.board;
  const occupied: Coord[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cup = grid[r][c];
      if (cup && cup.tier < 4 && cup.corruptionCountdown === null) {
        occupied.push({ row: r, col: c });
      }
    }
  }
  const merges: Array<{ from: Coord; to: Coord }> = [];
  for (let i = 0; i < occupied.length; i++) {
    for (let j = 0; j < occupied.length; j++) {
      if (i === j) continue;
      const a = occupied[i];
      const b = occupied[j];
      const ca = grid[a.row][a.col]!;
      const cb = grid[b.row][b.col]!;
      if (ca.kind === cb.kind && ca.tier === cb.tier) {
        merges.push({ from: a, to: b });
      }
    }
  }
  return merges;
}

function findAllBombs(state: StageRunState): Coord[] {
  const bombs: Coord[] = [];
  for (let r = 0; r < state.board.rows; r++) {
    for (let c = 0; c < state.board.cols; c++) {
      const cup = state.board.grid[r][c];
      if (cup && cup.tier >= 2) bombs.push({ row: r, col: c });
    }
  }
  return bombs;
}

/**
 * 策略 A：無腦猛合留空（每回合盲合 4～5 次、優先把同排相鄰格合出空洞、不避開精準訂單、隨手選第一顆炸彈亂炸）
 */
function playTurnSloppyEmpty(state: StageRunState): StageRunState {
  let cur = state;
  for (let m = 0; m < 5; m++) {
    const merges = listAllLegalMerges(cur);
    if (merges.length === 0) break;
    // 偏好把同列相鄰格合在一起（製造範圍內空格）或盲目合高階
    merges.sort((a, b) => {
      const distA = Math.abs(a.from.row - a.to.row) + Math.abs(a.from.col - a.to.col);
      const distB = Math.abs(b.from.row - b.to.row) + Math.abs(b.from.col - b.to.col);
      return distA - distB;
    });
    const chosen = merges[0];
    cur = dispatchV2Action(cur, { type: 'MERGE', from: chosen.from, to: chosen.to });
  }

  const bombs = findAllBombs(cur);
  if (bombs.length > 0) {
    cur = dispatchV2Action(cur, { type: 'SELECT_TARGET', target: bombs[0] });
    return dispatchV2Action(cur, { type: 'DETONATE_SELECTED' });
  }

  // Softlock fallback
  for (let r = 0; r < cur.board.rows; r++) {
    for (let c = 0; c < cur.board.cols; c++) {
      if (cur.board.grid[r][c]) {
        cur = dispatchV2Action(cur, { type: 'SELECT_TARGET', target: { row: r, col: c } });
        return dispatchV2Action(cur, { type: 'DETONATE_SELECTED' });
      }
    }
  }
  return cur;
}

function evaluateBestBombObjective(state: StageRunState): {
  coord: Coord | null;
  objective: number;
  previewScore: number;
} {
  const bombs = findAllBombs(state);
  let bestCoord: Coord | null = null;
  let bestObj = -1;
  let bestScore = 0;

  for (const coord of bombs) {
    const ev = evaluateBlast(state.board, coord, state.captainId, state.orders, false, SCORING_CONFIG);
    if (!ev) continue;
    const orderHits = Object.values(ev.preview.estimatedOrderDeltas).reduce((s, n) => s + n, 0);
    // 精準訂單關適度加權推動尚未完成之訂單
    const obj = ev.preview.breakdown.totalBlastScore + orderHits * 260;
    if (obj > bestObj) {
      bestObj = obj;
      bestCoord = coord;
      bestScore = ev.preview.breakdown.totalBlastScore;
    }
  }
  return { coord: bestCoord, objective: bestObj, previewScore: bestScore };
}

/**
 * 策略 B：保滿格／連環策略（從爆炸範圍外拉料合入目標區、避免破壞滿格、善用連環與 3× 汙染反殺、保護精準訂單不過階）
 */
function playTurnFullSolidChain(state: StageRunState): StageRunState {
  let cur = state;

  for (let step = 0; step < 6; step++) {
    const baseline = evaluateBestBombObjective(cur);
    const merges = listAllLegalMerges(cur);
    if (merges.length === 0) break;

    let bestMerge: { from: Coord; to: Coord } | null = null;
    let bestMergeGain = 0;

    // 優先從預計爆炸範圍外拉料合入，避免自己挖空自己、並保護精準訂單成品不過階
    const filtered = merges.filter((m) => {
      const srcCup = cur.board.grid[m.from.row][m.from.col]!;
      if (doesCupMatchUnfinishedOrder(srcCup, cur.orders)) return false;
      const dstCup = cur.board.grid[m.to.row][m.to.col]!;
      const nextTier = (dstCup.tier + 1) as 2 | 3 | 4;
      const nextFp = getBlastFootprint(
        cur.captainId,
        nextTier,
        m.to,
        cur.board.rows,
        cur.board.cols,
      );
      const fromKey = coordKey(m.from);
      return !nextFp.some((c) => coordKey(c) === fromKey);
    });

    const pool = filtered.length > 0 ? filtered : merges;
    const sampleStep = Math.max(1, Math.floor(pool.length / 50));

    for (let i = 0; i < pool.length; i += sampleStep) {
      const m = pool[i];
      if (!validateMerge(cur.board, m.from, m.to).ok) continue;
      const sim = dispatchV2Action(cur, { type: 'MERGE', from: m.from, to: m.to });
      const evalAfter = evaluateBestBombObjective(sim);
      const gain = evalAfter.objective - baseline.objective;
      if (gain > bestMergeGain) {
        bestMergeGain = gain;
        bestMerge = m;
      }
    }

    if (!bestMerge || (baseline.coord !== null && bestMergeGain < 30)) {
      break;
    }
    cur = dispatchV2Action(cur, { type: 'MERGE', from: bestMerge.from, to: bestMerge.to });
  }

  const pick = evaluateBestBombObjective(cur);
  if (pick.coord) {
    cur = dispatchV2Action(cur, { type: 'SELECT_TARGET', target: pick.coord });
    return dispatchV2Action(cur, { type: 'DETONATE_SELECTED' });
  }

  // Fallback
  for (let r = 0; r < cur.board.rows; r++) {
    for (let c = 0; c < cur.board.cols; c++) {
      if (cur.board.grid[r][c]) {
        cur = dispatchV2Action(cur, { type: 'SELECT_TARGET', target: { row: r, col: c } });
        return dispatchV2Action(cur, { type: 'DETONATE_SELECTED' });
      }
    }
  }
  return cur;
}

function simulateBucket(
  stageId: StageId,
  boardSize: BoardSizePreset,
  flavorCount: FlavorCountPreset,
  captainId: CaptainId,
  strategy: StrategyId,
): BucketResult {
  let wins = 0;
  let sumScore = 0;
  let sumActive = 0;
  let sumCascade = 0;
  let sumCascadeShare = 0;
  let maxCascadeShare = 0;
  let sumFullSolid = 0;
  let sumChain = 0;
  let sumTurns = 0;

  for (let i = 0; i < RUNS_PER_BUCKET; i++) {
    let st = createStageRun({
      stageId,
      captainId,
      boardSize,
      flavorCount,
      seed: `sim-${stageId}-${boardSize}-f${flavorCount}-${captainId}-${strategy}-${i}`,
    });

    while (st.outcome === 'PLAYING' && st.turnsLeft > 0) {
      st = strategy === 'sloppy_empty' ? playTurnSloppyEmpty(st) : playTurnFullSolidChain(st);
    }

    if (st.outcome === 'VICTORY') wins += 1;
    sumScore += st.stats.totalScore;
    sumActive += st.stats.activeBlastScore;
    sumCascade += st.stats.cascadeScore;
    const share = st.stats.cascadeShareRatio * 100;
    sumCascadeShare += share;
    if (share > maxCascadeShare) maxCascadeShare = share;
    sumFullSolid += st.stats.fullSolidTriggerCount;
    sumChain += st.stats.chainDetonationCount;
    sumTurns += Math.max(1, st.turnIndex);
  }

  return {
    label: `${boardSize}×${boardSize} ${flavorCount}味 | ${captainId === 'bobo' ? '波波' : '丹尼'} | ${strategy === 'full_solid_chain' ? '保滿格連環' : '無腦留空'}`,
    stageId,
    boardSize,
    flavorCount,
    captainId,
    strategy,
    runs: RUNS_PER_BUCKET,
    winRate: (wins / RUNS_PER_BUCKET) * 100,
    avgScore: sumScore / RUNS_PER_BUCKET,
    avgActiveScore: sumActive / RUNS_PER_BUCKET,
    avgCascadeScore: sumCascade / RUNS_PER_BUCKET,
    avgCascadeSharePct: sumCascadeShare / RUNS_PER_BUCKET,
    maxCascadeSharePct: maxCascadeShare,
    avgFullSolidCount: sumFullSolid / RUNS_PER_BUCKET,
    avgChainCount: sumChain / RUNS_PER_BUCKET,
    avgTurnsUsed: sumTurns / RUNS_PER_BUCKET,
    avgScorePerTurn: sumScore / sumTurns,
  };
}

const configs: Array<{ stageId: StageId; boardSize: BoardSizePreset; flavorCount: FlavorCountPreset }> = [
  { stageId: 'stage_1_order', boardSize: 5, flavorCount: 3 },
  { stageId: 'stage_1_order', boardSize: 5, flavorCount: 4 },
  { stageId: 'stage_2_boss_corruption', boardSize: 6, flavorCount: 3 },
  { stageId: 'stage_2_boss_corruption', boardSize: 6, flavorCount: 4 },
];

const results: BucketResult[] = [];
for (const cfg of configs) {
  for (const captainId of ['bobo', 'danny'] as const) {
    for (const strategy of ['full_solid_chain', 'sloppy_empty'] as const) {
      results.push(
        simulateBucket(cfg.stageId, cfg.boardSize, cfg.flavorCount, captainId, strategy),
      );
    }
  }
}

console.log(
  `=== Gate 1A 無頭模擬壓測報告（每組 ${RUNS_PER_BUCKET} 局，共 ${results.length * RUNS_PER_BUCKET} 局）===`,
);
console.log(
  `關1目標=${STAGE_CONFIGS.stage_1_order.targetScore} ｜ 關2目標=${STAGE_CONFIGS.stage_2_boss_corruption.targetScore} ｜ cascadeBase=${SCORING_CONFIG.cascadeBaseCellScore} ｜ maxWaves=${SCORING_CONFIG.maxCascadeWaves} ｜ fallbackCap=${SCORING_CONFIG.fallbackCascadeScoreCap}\n`,
);

console.log(
  '| 組合 | 勝率 | 均回合 | 均分 | 分/回合 | 主動均分 | 天降均分 | 天降均佔比 | 天降極端最高 | 均滿格 | 均連環 |',
);
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const r of results) {
  console.log(
    `| ${r.label} | ${r.winRate.toFixed(1)}% | ${r.avgTurnsUsed.toFixed(2)} | ${Math.round(r.avgScore)} | ${Math.round(r.avgScorePerTurn)} | ${Math.round(r.avgActiveScore)} | ${Math.round(r.avgCascadeScore)} | ${r.avgCascadeSharePct.toFixed(1)}% | ${r.maxCascadeSharePct.toFixed(1)}% | ${r.avgFullSolidCount.toFixed(2)} | ${r.avgChainCount.toFixed(2)} |`,
  );
}

console.log('\n=== 3 條健康紅線檢查（針對保滿格／連環主力策略）===');
for (const cfg of configs) {
  const boboSmart = results.find(
    (r) =>
      r.boardSize === cfg.boardSize &&
      r.flavorCount === cfg.flavorCount &&
      r.captainId === 'bobo' &&
      r.strategy === 'full_solid_chain',
  )!;
  const dannySmart = results.find(
    (r) =>
      r.boardSize === cfg.boardSize &&
      r.flavorCount === cfg.flavorCount &&
      r.captainId === 'danny' &&
      r.strategy === 'full_solid_chain',
  )!;
  const boboSloppy = results.find(
    (r) =>
      r.boardSize === cfg.boardSize &&
      r.flavorCount === cfg.flavorCount &&
      r.captainId === 'bobo' &&
      r.strategy === 'sloppy_empty',
  )!;
  const dannySloppy = results.find(
    (r) =>
      r.boardSize === cfg.boardSize &&
      r.flavorCount === cfg.flavorCount &&
      r.captainId === 'danny' &&
      r.strategy === 'sloppy_empty',
  )!;

  const avgCasc = (boboSmart.avgCascadeSharePct + dannySmart.avgCascadeSharePct) / 2;
  const maxCasc = Math.max(boboSmart.maxCascadeSharePct, dannySmart.maxCascadeSharePct);
  const redline1 = avgCasc >= 15 && avgCasc <= 30 && maxCasc <= 45;

  const gapPct =
    (Math.abs(boboSmart.avgScore - dannySmart.avgScore) /
      Math.max(boboSmart.avgScore, dannySmart.avgScore)) *
    100;
  const redline2 = gapPct <= 15;

  const redline3 =
    boboSmart.avgScore > boboSloppy.avgScore * 1.15 &&
    dannySmart.avgScore > dannySloppy.avgScore * 1.15 &&
    boboSmart.winRate >= boboSloppy.winRate &&
    dannySmart.winRate >= dannySloppy.winRate;

  console.log(
    `[${cfg.boardSize}×${cfg.boardSize}・${cfg.flavorCount}口味 (${cfg.stageId})] ` +
      `紅線1(天降15~30%, max<=45%): ${redline1 ? 'PASS' : 'FAIL'} (均${avgCasc.toFixed(1)}%, max ${maxCasc.toFixed(1)}%) | ` +
      `紅線2(雙隊長±15%): ${redline2 ? 'PASS' : 'FAIL'} (波波${Math.round(boboSmart.avgScore)} vs 丹尼${Math.round(dannySmart.avgScore)}, 差${gapPct.toFixed(1)}%) | ` +
      `紅線3(保滿格>留空): ${redline3 ? 'PASS' : 'FAIL'} (波波 ${Math.round(boboSmart.avgScore)}>${Math.round(boboSloppy.avgScore)}, 丹尼 ${Math.round(dannySmart.avgScore)}>${Math.round(dannySloppy.avgScore)})`,
  );
}
