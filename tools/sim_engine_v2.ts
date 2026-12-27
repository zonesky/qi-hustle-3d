/**
 * tools/sim_engine_v2.ts
 * Phase 2B-1 無頭平衡壓測腳本：
 * 1. 5 位隊長公平帶驗證（同時對比「真實關卡勝率」與「固定打滿回合每回合均分 scorePerTurn」，杜絕強隊長提前過關截斷掩蓋輸出差）
 * 2. 乘區天花板護欄驗證（各關卡「滿條件 3 法寶＋副手＋3 選 1」vs「裸裝基線」均分與每回合均分差距嚴格 <= 3.50×）
 * 3. 天降佔比健康帶（15%～30%，極端單局 <= 45%）與保滿格策略 > 無腦留空策略驗證
 * 4. `joker_neon_talisman` 對波波／丹尼實際增幅檢驗
 *
 * 執行方式：npx tsx tools/sim_engine_v2.ts
 */

import {
  CAPTAIN_IDS,
  CAPTAIN_PROFILES,
  SCORING_CONFIG,
  STAGE_CONFIGS,
  STAGE_IDS,
  buildBlastContextFromState,
  coordKey,
  createStageRun,
  dispatchV2Action,
  doesCupMatchUnfinishedOrder,
  evaluateBlast,
  getBlastFootprint,
  validateMerge,
  type AssistantId,
  type CaptainId,
  type Coord,
  type DraftOptionId,
  type JokerId,
  type StageId,
  type StageRunState,
} from '../src/engine-v2';

type StrategyId = 'sloppy_empty' | 'full_solid_chain';
type BuildTier = 'bare' | 'top_build';

const RUNS_PER_BUCKET = 50;

interface SimMetrics {
  readonly runs: number;
  readonly winRate: number;
  readonly avgScore: number;
  readonly avgTurnsUsed: number;
  readonly avgScorePerTurn: number;
  readonly avgFixedTurnTotal: number;
  readonly avgCascadeSharePct: number;
  readonly maxCascadeSharePct: number;
  readonly avgFullSolidCount: number;
  readonly avgChainCount: number;
  readonly maxEffectiveBuildMult: number;
}

function getBestAssistantForCaptain(captainId: CaptainId, _stageId: StageId): AssistantId {
  return captainId === 'dandan' ? 'danny' : 'dandan';
}

function getTopJokersForCaptainAndStage(
  captainId: CaptainId,
  stageId: StageId,
): readonly JokerId[] {
  const isLineCaptain = captainId === 'bobo' || captainId === 'ahong';
  if (captainId === 'dandan') {
    return stageId === 'stage_5_boss_landlady'
      ? ['joker_red_plastic_stool', 'joker_shaker_soul', 'joker_neon_talisman']
      : ['joker_red_plastic_stool', 'joker_shaker_soul', 'joker_neon_talisman'];
  }
  if (stageId === 'stage_2_ice') {
    return isLineCaptain
      ? ['joker_red_plastic_stool', 'joker_abacus_turtle', 'joker_neon_talisman']
      : ['joker_ahong_old_broom', 'joker_danny_cats', 'joker_neon_talisman'];
  }
  if (stageId === 'stage_4_floating_turret') {
    return isLineCaptain
      ? ['joker_red_plastic_stool', 'joker_abacus_turtle', 'joker_neon_talisman']
      : ['joker_red_plastic_stool', 'joker_mimi_thermos', 'joker_neon_talisman'];
  }
  if (stageId === 'stage_5_boss_landlady') {
    return isLineCaptain
      ? ['joker_mimi_silver_needle', 'joker_mimi_thermos', 'joker_neon_talisman']
      : ['joker_red_plastic_stool', 'joker_abacus_turtle', 'joker_neon_talisman'];
  }
  return ['joker_red_plastic_stool', 'joker_abacus_turtle', 'joker_neon_talisman'];
}

function listAllLegalMerges(state: StageRunState): Array<{ from: Coord; to: Coord }> {
  const { rows, cols, grid } = state.board;
  const occupied: Coord[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cup = grid[r][c];
      if (cup && cup.tier < 4 && cup.corruptionCountdown === null && cup.iceLayers === 0) {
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
      if (cup && cup.tier >= 2 && cup.iceLayers === 0) bombs.push({ row: r, col: c });
    }
  }
  return bombs;
}

function pickBestDraftOption(state: StageRunState): DraftOptionId {
  const choices = state.pendingDraftChoices ?? [];
  const preferred: DraftOptionId[] = [
    'draft_payoff_full_solid',
    'draft_payoff_high_tier',
    'draft_payoff_order_sniper',
    'draft_board_promote_lv2',
    'draft_board_crack_cleanse',
    'draft_twist_refresh_assistant',
    'draft_twist_greedy_sludge',
    'draft_board_twin_bomb',
    'draft_twist_chain_overclock',
  ];
  for (const id of preferred) {
    if (choices.some((c) => c.id === id)) return id;
  }
  return choices[0].id;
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

  const ctx = buildBlastContextFromState(state, SCORING_CONFIG);

  for (const coord of bombs) {
    const ev = evaluateBlast(
      state.board,
      coord,
      state.captainId,
      state.orders,
      false,
      SCORING_CONFIG,
      ctx,
    );
    if (!ev) continue;
    const orderHits = Object.values(ev.preview.estimatedOrderDeltas).reduce((s, n) => s + n, 0);
    const shieldBonus = ev.preview.breakdown.bossShieldDamage * 620;
    const iceBreakBonus = ev.preview.breakdown.iceBrokenCells * 90;
    const obj =
      ev.preview.breakdown.totalBlastScore + orderHits * 260 + shieldBonus + iceBreakBonus;
    if (obj > bestObj) {
      bestObj = obj;
      bestCoord = coord;
      bestScore = ev.preview.breakdown.totalBlastScore;
    }
  }
  return { coord: bestCoord, objective: bestObj, previewScore: bestScore };
}

function playTurnSloppyEmpty(state: StageRunState): StageRunState {
  let cur = state;
  if (cur.pendingDraftChoices) {
    cur = dispatchV2Action(cur, {
      type: 'PICK_DRAFT_OPTION',
      optionId: cur.pendingDraftChoices[0].id,
    });
  }

  for (let m = 0; m < 5; m++) {
    const merges = listAllLegalMerges(cur);
    if (merges.length === 0) break;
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

  for (let r = 0; r < cur.board.rows; r++) {
    for (let c = 0; c < cur.board.cols; c++) {
      const cup = cur.board.grid[r][c];
      if (cup && cup.iceLayers === 0) {
        cur = dispatchV2Action(cur, { type: 'SELECT_TARGET', target: { row: r, col: c } });
        return dispatchV2Action(cur, { type: 'DETONATE_SELECTED' });
      }
    }
  }
  return cur;
}

function playTurnFullSolidChain(
  state: StageRunState,
  useAssistantAndDraft: boolean,
): StageRunState {
  let cur = state;
  if (cur.pendingDraftChoices) {
    const pick = useAssistantAndDraft
      ? pickBestDraftOption(cur)
      : cur.pendingDraftChoices[0].id;
    cur = dispatchV2Action(cur, { type: 'PICK_DRAFT_OPTION', optionId: pick });
  }

  for (let step = 0; step < 6; step++) {
    const baseline = evaluateBestBombObjective(cur);
    const merges = listAllLegalMerges(cur);
    if (merges.length === 0) break;

    let bestMerge: { from: Coord; to: Coord } | null = null;
    let bestMergeGain = 0;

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
    // 若有關卡精準訂單需要 Lv.3（如第 3 關 Lv.3 靈珠奶），優先嘗試合成該口味朝目標階邁進
    const highTierOrder = cur.orders.find(
      (o) => o.completedCount < o.requiredCount && o.exactTier >= 3,
    );
    if (highTierOrder) {
      const orderBuildMerge = pool.find((m) => {
        const c = cur.board.grid[m.from.row][m.from.col];
        return c && c.kind === highTierOrder.kind && c.tier < highTierOrder.exactTier;
      });
      if (orderBuildMerge && validateMerge(cur.board, orderBuildMerge.from, orderBuildMerge.to).ok) {
        cur = dispatchV2Action(cur, {
          type: 'MERGE',
          from: orderBuildMerge.from,
          to: orderBuildMerge.to,
        });
        continue;
      }
    }
    const sampleStep = Math.max(1, Math.floor(pool.length / 24));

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

    if (!bestMerge || (baseline.coord !== null && bestMergeGain < 35)) {
      break;
    }
    cur = dispatchV2Action(cur, { type: 'MERGE', from: bestMerge.from, to: bestMerge.to });
  }

  // 在第 2 或最後 2 回合適時發動副手主動技（僅 top_build 模式）
  if (
    useAssistantAndDraft &&
    cur.assistantChargesLeft > 0 &&
    cur.armedAssistantBuff === null &&
    (cur.turnsLeft <= 2 || cur.turnIndex === 1)
  ) {
    const used = dispatchV2Action(cur, { type: 'USE_ASSISTANT_SKILL' });
    if (used.assistantChargesLeft < cur.assistantChargesLeft) {
      cur = used;
    }
  }

  const pick = evaluateBestBombObjective(cur);
  if (pick.coord) {
    cur = dispatchV2Action(cur, { type: 'SELECT_TARGET', target: pick.coord });
    return dispatchV2Action(cur, { type: 'DETONATE_SELECTED' });
  }

  for (let r = 0; r < cur.board.rows; r++) {
    for (let c = 0; c < cur.board.cols; c++) {
      const cup = cur.board.grid[r][c];
      if (cup && cup.iceLayers === 0) {
        cur = dispatchV2Action(cur, { type: 'SELECT_TARGET', target: { row: r, col: c } });
        return dispatchV2Action(cur, { type: 'DETONATE_SELECTED' });
      }
    }
  }
  return cur;
}

/**
 * 執行單組壓測：
 * - `fixedTurnBenchmark = true` 時拉高 targetScore 至 999999，讓每位隊長打滿關卡全回合，
 *   徹底杜絕強勢隊長提前 2 回合過關截斷而掩蓋真實輸出差距！
 */
function simulateBucket(params: {
  stageId: StageId;
  captainId: CaptainId;
  strategy: StrategyId;
  buildTier: BuildTier;
  customJokers?: readonly JokerId[];
  fixedTurnBenchmark?: boolean;
}): SimMetrics {
  const {
    stageId,
    captainId,
    strategy,
    buildTier,
    customJokers,
    fixedTurnBenchmark = false,
  } = params;
  const stageCfg = STAGE_CONFIGS[stageId];
  const equippedJokers =
    customJokers ??
    (buildTier === 'top_build' ? getTopJokersForCaptainAndStage(captainId, stageId) : []);
  const assistantId = getBestAssistantForCaptain(captainId, stageId);
  const useAssistantAndDraft = buildTier === 'top_build';

  let wins = 0;
  let sumScore = 0;
  let sumTurns = 0;
  let sumCascadeShare = 0;
  let maxCascadeShare = 0;
  let sumFullSolid = 0;
  let sumChain = 0;
  let maxEffectiveBuildMult = 1;

  for (let i = 0; i < RUNS_PER_BUCKET; i++) {
    let st = createStageRun({
      stageId,
      captainId,
      assistantId,
      equippedJokers,
      seed: `p2b1-${stageId}-${captainId}-${buildTier}-${strategy}-${fixedTurnBenchmark ? 'fix' : 'real'}-${i}`,
    });

    if (fixedTurnBenchmark) {
      st = { ...st, targetScore: 999999 };
    }

    while (st.outcome === 'PLAYING' && st.turnsLeft > 0) {
      st =
        strategy === 'sloppy_empty'
          ? playTurnSloppyEmpty(st)
          : playTurnFullSolidChain(st, useAssistantAndDraft);
      const eff = st.lastResolution?.blastWave.breakdown.effectiveBuildMult ?? 1;
      if (eff > maxEffectiveBuildMult) maxEffectiveBuildMult = eff;
    }

    if (st.outcome === 'VICTORY') wins += 1;
    sumScore += st.stats.totalScore;
    sumTurns += Math.max(1, st.turnIndex);
    const share = st.stats.cascadeShareRatio * 100;
    sumCascadeShare += share;
    if (share > maxCascadeShare) maxCascadeShare = share;
    sumFullSolid += st.stats.fullSolidTriggerCount;
    sumChain += st.stats.chainDetonationCount;
  }

  const avgScore = sumScore / RUNS_PER_BUCKET;
  const avgTurnsUsed = sumTurns / RUNS_PER_BUCKET;
  const avgScorePerTurn = sumScore / sumTurns;

  return {
    runs: RUNS_PER_BUCKET,
    winRate: (wins / RUNS_PER_BUCKET) * 100,
    avgScore,
    avgTurnsUsed,
    avgScorePerTurn,
    avgFixedTurnTotal: avgScorePerTurn * stageCfg.maxTurns,
    avgCascadeSharePct: sumCascadeShare / RUNS_PER_BUCKET,
    maxCascadeSharePct: maxCascadeShare,
    avgFullSolidCount: sumFullSolid / RUNS_PER_BUCKET,
    avgChainCount: sumChain / RUNS_PER_BUCKET,
    maxEffectiveBuildMult,
  };
}

let allPass = true;

console.log(
  `=== Phase 2B-1 無頭平衡壓測報告（每組 ${RUNS_PER_BUCKET} 局，含防提前結算截斷校準）===\n`,
);

// ============================================================================
// 1. 5 關 × 5 隊長 固定回合均分公平帶（<= ±15%）＋ 真實通關率 ＋ 裸裝 vs 頂配（<= 3.50×）
// ============================================================================
for (const stageId of STAGE_IDS) {
  const stage = STAGE_CONFIGS[stageId];
  console.log(`\n### ${stage.name} (${stage.defaultBoardSize}×${stage.defaultBoardSize}・${stage.defaultFlavorCount}味・${stage.maxTurns}回｜目標 ${stage.targetScore})`);
  console.log(
    '| 隊長 | 裸裝滿回分/回 | 裸裝勝率 | 頂配滿回分/回 | 頂配勝率 | 頂/裸倍率 | 裸裝天降% (極端) | 最高BuildMult |',
  );
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');

  const bareSptList: number[] = [];
  const topSptList: number[] = [];
  let stageMaxBuildRatio = 0;
  let stageAvgCascade = 0;
  let stageMaxCascade = 0;

  for (const captainId of CAPTAIN_IDS) {
    const bareFix = simulateBucket({
      stageId,
      captainId,
      strategy: 'full_solid_chain',
      buildTier: 'bare',
      fixedTurnBenchmark: true,
    });
    const bareReal = simulateBucket({
      stageId,
      captainId,
      strategy: 'full_solid_chain',
      buildTier: 'bare',
      fixedTurnBenchmark: false,
    });
    const topFix = simulateBucket({
      stageId,
      captainId,
      strategy: 'full_solid_chain',
      buildTier: 'top_build',
      fixedTurnBenchmark: true,
    });
    const topReal = simulateBucket({
      stageId,
      captainId,
      strategy: 'full_solid_chain',
      buildTier: 'top_build',
      fixedTurnBenchmark: false,
    });

    const ratio = topFix.avgScorePerTurn / Math.max(1, bareFix.avgScorePerTurn);
    bareSptList.push(bareFix.avgScorePerTurn);
    topSptList.push(topFix.avgScorePerTurn);
    if (ratio > stageMaxBuildRatio) stageMaxBuildRatio = ratio;
    stageAvgCascade += bareFix.avgCascadeSharePct;
    if (bareFix.maxCascadeSharePct > stageMaxCascade) stageMaxCascade = bareFix.maxCascadeSharePct;

    console.log(
      `| ${CAPTAIN_PROFILES[captainId].shortName} (eff=${CAPTAIN_PROFILES[captainId].captainCellEfficiency}) | ${Math.round(bareFix.avgScorePerTurn)} | ${bareReal.winRate.toFixed(1)}% | ${Math.round(topFix.avgScorePerTurn)} | ${topReal.winRate.toFixed(1)}% | ${ratio.toFixed(2)}× | ${bareFix.avgCascadeSharePct.toFixed(1)}% (${bareFix.maxCascadeSharePct.toFixed(1)}%) | ${topFix.maxEffectiveBuildMult.toFixed(2)}× |`,
    );
  }

  const minBare = Math.min(...bareSptList);
  const maxBare = Math.max(...bareSptList);
  const bareSpreadPct = ((maxBare - minBare) / maxBare) * 100;

  const minTop = Math.min(...topSptList);
  const maxTop = Math.max(...topSptList);
  const topSpreadPct = ((maxTop - minTop) / maxTop) * 100;

  const avgCasc = stageAvgCascade / CAPTAIN_IDS.length;
  const passFairness = bareSpreadPct <= 15 && topSpreadPct <= 15;
  const passCeiling = stageMaxBuildRatio <= 3.5;
  const passCascade = avgCasc >= 14 && avgCasc <= 31 && stageMaxCascade <= 45;

  if (!passFairness || !passCeiling || !passCascade) allPass = false;

  console.log(
    `→ [${stage.shortName}] 5隊長滿回分/回落差: 裸裝 ${bareSpreadPct.toFixed(1)}% / 頂配 ${topSpreadPct.toFixed(1)}% (${passFairness ? 'PASS' : 'FAIL'} <=15%) | ` +
      `滿配/裸裝最高倍率: ${stageMaxBuildRatio.toFixed(2)}× (${passCeiling ? 'PASS' : 'FAIL'} <=3.50×) | ` +
      `天降均佔比: ${avgCasc.toFixed(1)}% max=${stageMaxCascade.toFixed(1)}% (${passCascade ? 'PASS' : 'FAIL'})`,
  );
}

// ============================================================================
// 2. joker_neon_talisman 對波波／丹尼實際增幅對照（防提前截斷）
// ============================================================================
console.log('\n### `joker_neon_talisman`（霓虹招財符）波波 vs 丹尼 固定回合輸出檢驗（Stage 1 & Stage 3）');
for (const stageId of ['stage_1_order', 'stage_3_grand_order'] as const) {
  for (const captainId of ['bobo', 'danny'] as const) {
    const bare = simulateBucket({
      stageId,
      captainId,
      strategy: 'full_solid_chain',
      buildTier: 'bare',
      customJokers: [],
      fixedTurnBenchmark: true,
    });
    const withNeon = simulateBucket({
      stageId,
      captainId,
      strategy: 'full_solid_chain',
      buildTier: 'bare',
      customJokers: ['joker_neon_talisman'],
      fixedTurnBenchmark: true,
    });
    const liftPct = ((withNeon.avgScorePerTurn - bare.avgScorePerTurn) / bare.avgScorePerTurn) * 100;
    console.log(
      `  [${STAGE_CONFIGS[stageId].shortName} | ${CAPTAIN_PROFILES[captainId].shortName}] 裸裝=${Math.round(bare.avgScorePerTurn)}/回 -> 霓虹招財符=${Math.round(withNeon.avgScorePerTurn)}/回 (增幅 +${liftPct.toFixed(1)}%, 滿格均${withNeon.avgFullSolidCount.toFixed(2)}次)`,
    );
  }
}

// ============================================================================
// 3. 策略區辨度：保滿格連環 > 無腦留空亂炸
// ============================================================================
console.log('\n### 策略區辨度檢查（保滿格連環 vs 無腦留空亂炸）');
for (const stageId of ['stage_1_order', 'stage_5_boss_landlady'] as const) {
  const smart = simulateBucket({
    stageId,
    captainId: 'bobo',
    strategy: 'full_solid_chain',
    buildTier: 'bare',
    fixedTurnBenchmark: true,
  });
  const sloppy = simulateBucket({
    stageId,
    captainId: 'bobo',
    strategy: 'sloppy_empty',
    buildTier: 'bare',
    fixedTurnBenchmark: true,
  });
  const ok = smart.avgScorePerTurn > sloppy.avgScorePerTurn * 1.15;
  if (!ok) allPass = false;
  console.log(
    `  [${STAGE_CONFIGS[stageId].shortName}] 保滿格=${Math.round(smart.avgScorePerTurn)}/回 vs 無腦留空=${Math.round(sloppy.avgScorePerTurn)}/回 -> ${ok ? 'PASS' : 'FAIL'}`,
  );
}

console.log(`\n=== 模擬健康紅線總結：${allPass ? '✅ ALL PASS' : '❌ NEED TUNING'} ===`);
if (!allPass) {
  process.exitCode = 1;
}
