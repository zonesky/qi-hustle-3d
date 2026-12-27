/**
 * tools/test_engine_v2.ts
 * Gate 1A 純無頭引擎（src/engine-v2/*）獨立單元測試。
 * 不依賴、亦不修改既有 15 套舊引擎測試。
 *
 * 執行方式：npx tsx tools/test_engine_v2.ts
 */

import assert from 'node:assert/strict';
import {
  CAPTAIN_PROFILES,
  SCORING_CONFIG,
  STAGE_CONFIGS,
  createPrng,
  createStageRun,
  debugForceLv1SoftlockBoard,
  dispatchV2Action,
  evaluateBlast,
  getActiveCupKinds,
  getBlastFootprint,
  resolveDropAndCascades,
  validateMerge,
  type BoardCell,
  type BoardState,
  type CupEntity,
  type CupKind,
  type CupTier,
  type StageRunState,
} from '../src/engine-v2';

let passed = 0;
let seq = 9000;

function makeCup(
  kind: CupKind,
  tier: CupTier,
  corruptionCountdown: number | null = null,
): CupEntity {
  seq += 1;
  return {
    id: `tcup_${seq}`,
    kind,
    tier,
    corruptionCountdown,
  };
}

function makeBoard(rows: number, cols: number, fill?: (r: number, c: number) => BoardCell): BoardState {
  const grid: BoardCell[][] = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => (fill ? fill(r, c) : null)),
  );
  return { rows, cols, grid };
}

function runTest(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

console.log('=== engine-v2 Gate 1A 獨立單元測試 ===');

// ---------------------------------------------------------------------------
// 1. 免費拖曳合併硬規則（僅限同類同階、留空不補料、禁空移、禁異階/異類換位）
// ---------------------------------------------------------------------------
runTest('1. 免費拖曳合併硬規則：僅允許同類同階合併且留空不補料', () => {
  const board = makeBoard(5, 5, (r, c) => {
    if (r === 0 && c === 0) return makeCup('qingcha', 1);
    if (r === 0 && c === 1) return makeCup('qingcha', 1);
    if (r === 0 && c === 2) return makeCup('boba', 1);
    if (r === 0 && c === 3) return makeCup('qingcha', 2);
    if (r === 1 && c === 0) return makeCup('qingcha', 4);
    if (r === 1 && c === 1) return makeCup('qingcha', 4);
    if (r === 2 && c === 0) return makeCup('mint', 1, 2); // 汙染杯
    if (r === 2 && c === 1) return makeCup('mint', 1);
    return null;
  });

  // 合法同類同階
  assert.equal(validateMerge(board, { row: 0, col: 0 }, { row: 0, col: 1 }).ok, true);
  // 禁止拖進空格
  assert.equal(validateMerge(board, { row: 0, col: 0 }, { row: 0, col: 4 }).ok, false);
  // 禁止異類互換
  assert.equal(validateMerge(board, { row: 0, col: 0 }, { row: 0, col: 2 }).ok, false);
  // 禁止異階互換
  assert.equal(validateMerge(board, { row: 0, col: 0 }, { row: 0, col: 3 }).ok, false);
  // 禁止 Lv.4 再合
  assert.equal(validateMerge(board, { row: 1, col: 0 }, { row: 1, col: 1 }).ok, false);
  // 禁止汙染杯拖曳
  assert.equal(validateMerge(board, { row: 2, col: 0 }, { row: 2, col: 1 }).ok, false);

  // 透過 dispatch 驗證實際狀態變更：B 升級、A 留空、不扣回合
  const baseState: StageRunState = {
    ...createStageRun({ stageId: 'stage_1_order', seed: 'merge-rule-test' }),
    board,
  };
  const afterMerge = dispatchV2Action(baseState, {
    type: 'MERGE',
    from: { row: 0, col: 0 },
    to: { row: 0, col: 1 },
  });
  assert.equal(afterMerge.board.grid[0][0], null, '來源格必須留空不即時補料');
  assert.equal(afterMerge.board.grid[0][1]?.tier, 2, '目標格必須升級為 Lv.2');
  assert.equal(afterMerge.board.grid[0][1]?.kind, 'qingcha');
  assert.equal(afterMerge.turnsLeft, baseState.turnsLeft, '合併不得消耗回合');
  assert.equal(afterMerge.stats.totalMergesUsed, 1);

  // 非法拖進空格：盤面零變動且回報錯誤訊息
  const rejected = dispatchV2Action(afterMerge, {
    type: 'MERGE',
    from: { row: 0, col: 1 },
    to: { row: 0, col: 0 },
  });
  assert.equal(rejected.board.grid[0][1]?.tier, 2);
  assert.equal(rejected.board.grid[0][0], null);
  assert.ok(rejected.lastError !== null);
});

// ---------------------------------------------------------------------------
// 2. 隊長範圍與盤面尺寸預設（Stage 1 = 5×5, Stage 2 = 6×6, 波波 Lv.4 = 整排+上下1格）
// ---------------------------------------------------------------------------
runTest('2. 隊長爆炸形狀與 5×5／6×6 盤面尺寸規格驗證', () => {
  assert.equal(STAGE_CONFIGS.stage_1_order.defaultBoardSize, 5);
  assert.equal(STAGE_CONFIGS.stage_2_boss_corruption.defaultBoardSize, 6);

  // 波波 Lv.2 / Lv.3 / Lv.4 於 5×5 中心 (2,2)
  assert.equal(getBlastFootprint('bobo', 2, { row: 2, col: 2 }, 5, 5).length, 3);
  assert.equal(getBlastFootprint('bobo', 3, { row: 2, col: 2 }, 5, 5).length, 5);
  const boboLv4_5x5 = getBlastFootprint('bobo', 4, { row: 2, col: 2 }, 5, 5);
  assert.equal(boboLv4_5x5.length, 7, '波波 Lv.4 於 5×5 中心必須為 7 格（整橫排5 + 上下各1）');
  assert.ok(boboLv4_5x5.some((c) => c.row === 1 && c.col === 2));
  assert.ok(boboLv4_5x5.some((c) => c.row === 3 && c.col === 2));

  // 波波 Lv.4 於 6×6 中心 (2,2) 必須為 8 格（整橫排6 + 上下各1）
  const boboLv4_6x6 = getBlastFootprint('bobo', 4, { row: 2, col: 2 }, 6, 6);
  assert.equal(boboLv4_6x6.length, 8, '波波 Lv.4 於 6×6 中心必須為 8 格');

  // 丹尼 Lv.2 / Lv.3 / Lv.4 於 6×6 中心 (2,2)
  assert.equal(getBlastFootprint('danny', 2, { row: 2, col: 2 }, 6, 6).length, 5);
  assert.equal(getBlastFootprint('danny', 3, { row: 2, col: 2 }, 6, 6).length, 9);
  assert.equal(getBlastFootprint('danny', 4, { row: 2, col: 2 }, 6, 6).length, 13);
});

// ---------------------------------------------------------------------------
// 3. 空格覆蓋率懲罰（單格計分非整次歸零）＋ 滿格 +25% 加權 ＋ 隊長效率係數
// ---------------------------------------------------------------------------
runTest('3. 空格覆蓋率倍率（0.5+0.5*ratio）、隊長效率與滿格 +25% 加權驗證', () => {
  // 盤面 A：第 2 列全滿（5 實心：中心 Lv.3 + 4 顆 Lv.1）
  const fullBoard = makeBoard(5, 5, (r, c) =>
    r === 2 && c === 2 ? makeCup('qingcha', 3) : makeCup('mint', 1),
  );
  const fullEval = evaluateBlast(fullBoard, { row: 2, col: 2 }, 'bobo', [], false, SCORING_CONFIG)!;
  assert.equal(fullEval.preview.breakdown.solidCount, 5);
  assert.equal(fullEval.preview.breakdown.emptyCount, 0);
  assert.equal(fullEval.preview.breakdown.coverageRatio, 1);
  assert.equal(fullEval.preview.breakdown.solidCoverageMult, 1);
  assert.equal(fullEval.preview.breakdown.captainEfficiency, CAPTAIN_PROFILES.bobo.captainCellEfficiency);
  assert.equal(fullEval.preview.breakdown.fullSolidBonusApplied, true);
  assert.equal(fullEval.preview.breakdown.fullSolidMult, 1 + SCORING_CONFIG.fullSolidBonusRate);

  const expectedFullRaw = SCORING_CONFIG.tierBaseCellScore[3] + 4 * SCORING_CONFIG.tierBaseCellScore[1];
  const expectedFullScore = Math.round(
    expectedFullRaw *
      CAPTAIN_PROFILES.bobo.captainCellEfficiency *
      1.0 *
      (1 + SCORING_CONFIG.fullSolidBonusRate),
  );
  assert.equal(fullEval.preview.breakdown.totalBlastScore, expectedFullScore);

  // 盤面 B：第 2 列有 2 空格（3 實心：中心 Lv.3 + 2 顆 Lv.1 + 2 空格 -> 覆蓋率 3/5 = 0.6 -> 覆蓋倍率 0.80）
  const gappedBoard = makeBoard(5, 5, (r, c) => {
    if (r === 2 && (c === 0 || c === 4)) return null;
    if (r === 2 && c === 2) return makeCup('qingcha', 3);
    return makeCup('mint', 1);
  });
  const gapEval = evaluateBlast(gappedBoard, { row: 2, col: 2 }, 'bobo', [], false, SCORING_CONFIG)!;
  assert.equal(gapEval.preview.breakdown.solidCount, 3);
  assert.equal(gapEval.preview.breakdown.emptyCount, 2);
  assert.equal(gapEval.preview.breakdown.coverageRatio, 0.6);
  assert.equal(
    gapEval.preview.breakdown.solidCoverageMult,
    SCORING_CONFIG.coverageMultFloor + (1 - SCORING_CONFIG.coverageMultFloor) * 0.6,
  );
  assert.equal(gapEval.preview.breakdown.fullSolidBonusApplied, false);
  assert.equal(gapEval.preview.breakdown.fullSolidMult, 1);
  assert.ok(gapEval.preview.breakdown.totalBlastScore > 0, '掃到空格為單格計分＋覆蓋率懲罰，不可整次歸零');
  assert.ok(
    gapEval.preview.breakdown.totalBlastScore < fullEval.preview.breakdown.totalBlastScore,
    '有空格時得分必須顯著低於滿格爆發',
  );

  const expectedGapRaw = SCORING_CONFIG.tierBaseCellScore[3] + 2 * SCORING_CONFIG.tierBaseCellScore[1];
  const expectedGapScore = Math.round(
    expectedGapRaw *
      CAPTAIN_PROFILES.bobo.captainCellEfficiency *
      (SCORING_CONFIG.coverageMultFloor + (1 - SCORING_CONFIG.coverageMultFloor) * 0.6),
  );
  assert.equal(gapEval.preview.breakdown.totalBlastScore, expectedGapScore);
});

// ---------------------------------------------------------------------------
// 4. 連環引爆（⚡ BFS 多波、重疊去重、不誤罰起爆格）＋ 預覽 === 實得
// ---------------------------------------------------------------------------
runTest('4. 連環引爆（⚡ 多波展開、無空格誤罰）與鎖定預覽 === 實際得分', () => {
  // 5×5 全滿盤，第 2 列放置 3 顆相鄰波波炸彈：(2,0) Lv.2 → 觸發 (2,1) Lv.2 → 觸發 (2,2) Lv.3
  const board = makeBoard(5, 5, (r, c) => {
    if (r === 2 && c === 0) return makeCup('qingcha', 2);
    if (r === 2 && c === 1) return makeCup('boba', 2);
    if (r === 2 && c === 2) return makeCup('mint', 3);
    return makeCup('qingcha', 1);
  });

  const baseState: StageRunState = {
    ...createStageRun({ stageId: 'stage_1_order', captainId: 'bobo', seed: 'chain-test' }),
    board,
    orders: [],
  };

  // 點擊 (2,0) 僅鎖定預覽，不扣回合
  const selected = dispatchV2Action(baseState, {
    type: 'SELECT_TARGET',
    target: { row: 2, col: 0 },
  });
  assert.equal(selected.turnsLeft, baseState.turnsLeft, '點擊鎖定不可扣回合（嚴禁單點即炸）');
  assert.ok(selected.preview !== null);
  assert.equal(selected.preview.breakdown.chainCount, 2, '應串聯引爆 2 顆額外炸彈杯');
  assert.equal(selected.preview.chainLinks.length, 2);
  assert.equal(selected.preview.breakdown.emptyCount, 0, '相鄰連環不可誤判已爆原格為空格');
  assert.equal(selected.preview.breakdown.fullSolidBonusApplied, true);
  assert.equal(selected.preview.breakdown.solidCount, 5, '整條第 2 列 5 格去重計分');
  assert.equal(
    selected.preview.breakdown.chainMult,
    1 + 2 * SCORING_CONFIG.chainMultStep,
  );

  // 按實體「出餐引爆」後，實際 BlastWave 得分與預覽 100% 相等
  const previewScore = selected.preview.breakdown.totalBlastScore;
  const detonated = dispatchV2Action(selected, { type: 'DETONATE_SELECTED' });
  assert.equal(detonated.turnsLeft, baseState.turnsLeft - 1);
  assert.ok(detonated.lastResolution !== null);
  assert.equal(
    detonated.lastResolution.blastWave.breakdown.totalBlastScore,
    previewScore,
    '鎖定預覽得分必須與實際引爆得分完全一致',
  );
  assert.equal(detonated.lastResolution.blastWave.subWaves.length, 3);
  assert.equal(detonated.stats.chainDetonationCount, 1);
});

// ---------------------------------------------------------------------------
// 5. 高階杯免疫天降連消（只隨重力下沉，絕不被 3+ 連消吃掉或自動升階）
// ---------------------------------------------------------------------------
runTest('5. 高階杯免疫天降連消與自動亂合，僅 Lv.1 觸發 3+ 天降連消', () => {
  const highA = makeCup('qingcha', 2);
  const highB = makeCup('qingcha', 2);
  const highC = makeCup('qingcha', 2);
  const highD = makeCup('boba', 3);

  // 構造 5×5：第 1 列有 3 顆同色 Lv.2 青茶（絕不可被連消），第 4 列有 3 顆同色 Lv.1 薄荷（必觸發連消）
  const board = makeBoard(5, 5, (r, c) => {
    if (r === 1 && c === 0) return highA;
    if (r === 1 && c === 1) return highB;
    if (r === 1 && c === 2) return highC;
    if (r === 2 && c === 3) return highD;
    if (r === 4 && (c === 0 || c === 1 || c === 2)) return makeCup('mint', 1);
    // 其餘交替避免非預期 3 連
    const kinds: CupKind[] = ['qingcha', 'boba', 'mint'];
    return makeCup(kinds[(r * 2 + c) % 3], 1);
  });

  const result = resolveDropAndCascades(
    board,
    createPrng('immunity-test'),
    100,
    STAGE_CONFIGS.stage_1_order.flavorWeights,
    getActiveCupKinds(3),
    SCORING_CONFIG,
  );

  assert.ok(result.cascadeWaves.length >= 1, '底部 3 顆 Lv.1 薄荷應觸發至少 1 波天降連消');
  assert.ok(result.cascadeWaves.length <= SCORING_CONFIG.maxCascadeWaves, '天降波次不可超過上限');
  assert.ok(result.totalCascadeScore > 0);

  // 收集連消後的盤面上所有高階杯，驗證 4 顆高階杯全數完好且階級不變
  const survivingById = new Map<string, CupEntity>();
  for (let r = 0; r < result.board.rows; r++) {
    for (let c = 0; c < result.board.cols; c++) {
      const cup = result.board.grid[r][c];
      if (cup && cup.tier >= 2) {
        survivingById.set(cup.id, cup);
      }
    }
  }

  for (const expected of [highA, highB, highC, highD]) {
    const found = survivingById.get(expected.id);
    assert.ok(found, `高階杯 ${expected.id} (Lv.${expected.tier}) 不得被天降連消吃掉`);
    assert.equal(found.tier, expected.tier, `高階杯 ${expected.id} 不得被天降自動升階`);
  }

  // 驗證原本位於第 1 列的 highA/B/C 因下方第 4 列 Lv.1 消除而確實隨重力下沉
  let highARow = -1;
  for (let r = 0; r < result.board.rows; r++) {
    if (result.board.grid[r][0]?.id === highA.id) highARow = r;
  }
  assert.ok(highARow > 1, '高階杯下方清除後應隨重力自然下沉');
});

// ---------------------------------------------------------------------------
// 6. Lv.1 軟鎖保底清除（softlock_only 預設 vs always 開關）
// ---------------------------------------------------------------------------
runTest('6. Lv.1 軟鎖保底單格清除與滿盤重力補料驗證', () => {
  // 開局全 Lv.1 但仍有合法合併時，軟鎖保底不得開啟且不可直接鎖定 Lv.1
  const openingRun = createStageRun({ stageId: 'stage_1_order', seed: 'softlock-opening-check' });
  assert.equal(
    openingRun.isSoftlockFallbackActive,
    false,
    '開局雖無 Lv.2+ 但尚有合法合併，不應誤亮軟鎖保底',
  );
  const blockedOpeningLv1 = dispatchV2Action(openingRun, {
    type: 'SELECT_TARGET',
    target: { row: 0, col: 0 },
  });
  assert.equal(
    blockedOpeningLv1.selectedCoord,
    null,
    '開局尚有合法合併時不應允許直接鎖定 Lv.1 保底',
  );

  // 當場上有 Lv.2+ 炸彈杯且 lv1FallbackMode === 'softlock_only' 時，不可選 Lv.1
  const boardWithBomb = makeBoard(5, 5, (r, c) =>
    r === 0 && c === 0 ? makeCup('qingcha', 2) : makeCup('boba', 1),
  );
  const stateWithBomb: StageRunState = {
    ...createStageRun({ stageId: 'stage_1_order', seed: 'softlock-check' }),
    board: boardWithBomb,
    isSoftlockFallbackActive: false,
  };
  const blockedSelect = dispatchV2Action(stateWithBomb, {
    type: 'SELECT_TARGET',
    target: { row: 2, col: 2 },
  });
  assert.equal(blockedSelect.selectedCoord, null, '場上有 Lv.2+ 時預設不允許鎖定 Lv.1');

  // 熱切 always 開關則允許鎖定 Lv.1
  const alwaysSelect = dispatchV2Action(
    stateWithBomb,
    { type: 'SELECT_TARGET', target: { row: 2, col: 2 } },
    { ...SCORING_CONFIG, lv1FallbackMode: 'always' },
  );
  assert.ok(alwaysSelect.preview?.isFallbackSingleClear === true);

  // 觸發 Debug 強制清空至只剩 Lv.1 測試軟鎖保底
  const softlocked = debugForceLv1SoftlockBoard(stateWithBomb);
  assert.equal(softlocked.isSoftlockFallbackActive, true);

  // 找到其中 1 顆 Lv.1 並鎖定
  let targetCoord = { row: 2, col: 2 };
  outer: for (let r = 0; r < softlocked.board.rows; r++) {
    for (let c = 0; c < softlocked.board.cols; c++) {
      if (softlocked.board.grid[r][c]?.tier === 1) {
        targetCoord = { row: r, col: c };
        break outer;
      }
    }
  }

  const lockedLv1 = dispatchV2Action(softlocked, {
    type: 'SELECT_TARGET',
    target: targetCoord,
  });
  assert.ok(lockedLv1.preview !== null);
  assert.equal(lockedLv1.preview.isFallbackSingleClear, true);
  assert.equal(lockedLv1.preview.cells.length, 1, 'Lv.1 保底僅清單格，無擴散');
  assert.equal(lockedLv1.preview.breakdown.fullSolidBonusApplied, false);
  assert.equal(lockedLv1.preview.breakdown.totalBlastScore, SCORING_CONFIG.lv1FallbackScore);

  const cleared = dispatchV2Action(lockedLv1, { type: 'DETONATE_SELECTED' });
  assert.equal(cleared.turnsLeft, lockedLv1.turnsLeft - 1);
  assert.equal(cleared.stats.fallbackClearCount, 1);
  assert.ok(
    (cleared.lastResolution?.cascadeScoreDelta ?? 0) <= SCORING_CONFIG.fallbackCascadeScoreCap,
    '觸發 Lv.1 軟鎖保底的該回合，天降連消分數必須受 fallbackCascadeScoreCap 封頂防白嫖',
  );

  // 重力掉落後全盤 25 格必須完全補滿（零空格）
  let nonNullCount = 0;
  for (let r = 0; r < cleared.board.rows; r++) {
    for (let c = 0; c < cleared.board.cols; c++) {
      if (cleared.board.grid[r][c] !== null) nonNullCount += 1;
    }
  }
  assert.equal(nonNullCount, 25, '單格保底清除後必須觸發重力補滿全盤');
});

// ---------------------------------------------------------------------------
// 7. 關卡 1 精準階級訂單（防過階）＋ 關卡 2 Boss 汙染 3x 反殺與倒數擴散
// ---------------------------------------------------------------------------
runTest('7. 關卡 1 精準階級訂單防過階 ＋ 關卡 2 Boss 汙染 3× 反殺與擴散', () => {
  // Stage 1：Lv.2 青茶計入進度，Lv.3 青茶（合過頭）不計入進度
  const s1Board = makeBoard(5, 5, (r, c) => {
    if (r === 2 && c === 1) return makeCup('qingcha', 2); // 精準命中
    if (r === 2 && c === 2) return makeCup('qingcha', 3); // 合過頭，不算
    return makeCup('mint', 1);
  });
  const s1State: StageRunState = {
    ...createStageRun({ stageId: 'stage_1_order', captainId: 'bobo', seed: 'order-exact' }),
    board: s1Board,
  };
  const s1Sel = dispatchV2Action(s1State, { type: 'SELECT_TARGET', target: { row: 2, col: 2 } });
  assert.equal(
    s1Sel.preview?.estimatedOrderDeltas['ord_qingcha_lv2'],
    1,
    'Lv.3 炸到 1 顆 Lv.2 青茶僅計 1 件，Lv.3 本身合過頭不計入',
  );

  // Stage 2：任意倒數（汙2）捲入 Lv.2+ 炸彈即觸發 3× 反殺分
  const s2Kinds: CupKind[] = ['qingcha', 'boba', 'mint'];
  const s2Board = makeBoard(6, 6, (r, c) => {
    if (r === 2 && c === 2) return makeCup('boba', 3);
    if (r === 2 && c === 3) return makeCup('qingcha', 1, 2); // 汙2
    if (r === 5 && c === 5) return makeCup('mint', 1, 1); // 汙1（刻意不炸它，測試回合末爆發擴散）
    return makeCup(s2Kinds[(r * 2 + c) % 3], 1);
  });
  const s2State: StageRunState = {
    ...createStageRun({ stageId: 'stage_2_boss_corruption', captainId: 'danny', seed: 'boss-3x' }),
    board: s2Board,
  };

  // 預設 ripeOnlyForCounterBonus === false：汙2 捲入即享 3x
  const s2Eval = evaluateBlast(s2Board, { row: 2, col: 2 }, 'danny', [], false, SCORING_CONFIG)!;
  assert.equal(s2Eval.preview.breakdown.corruptionCounterCells, 1);
  const counterCell = s2Eval.preview.cells.find((c) => c.coord.row === 2 && c.coord.col === 3)!;
  assert.equal(counterCell.isCorruptionCounter, true);
  assert.equal(
    counterCell.cellContributionScore,
    SCORING_CONFIG.tierBaseCellScore[1] * SCORING_CONFIG.corruptionCounterMult,
  );

  // 開啟 ripeOnlyForCounterBonus === true 時，汙2 不觸發 3x
  const ripeOnlyEval = evaluateBlast(
    s2Board,
    { row: 2, col: 2 },
    'danny',
    [],
    false,
    { ...SCORING_CONFIG, ripeOnlyForCounterBonus: true },
  )!;
  assert.equal(ripeOnlyEval.preview.breakdown.corruptionCounterCells, 0);

  // 實際引爆 (2,2)：遠處 (5,5) 的 汙1 在回合末應歸 0 鎖盤並向鄰格擴散
  const s2Sel = dispatchV2Action(s2State, { type: 'SELECT_TARGET', target: { row: 2, col: 2 } });
  const s2After = dispatchV2Action(s2Sel, { type: 'DETONATE_SELECTED' });
  assert.equal(s2After.stats.corruptionCounterCount, 1);
  assert.ok(
    (s2After.lastResolution?.endOfTurnCorruption?.eruptedSludgeCoords.length ?? 0) >= 1,
    '未清的 汙1 在回合末必須歸 0 爆發',
  );
  assert.ok(
    (s2After.lastResolution?.endOfTurnCorruption?.spreadCoords.length ?? 0) >= 1,
    '爆發的汙染必須向正交鄰格擴散',
  );
});

// ---------------------------------------------------------------------------
// 8. 結算差額、1 秒重開、尺寸切換與確定性 PRNG 驗證
// ---------------------------------------------------------------------------
runTest('8. 失敗差額摘要、1 秒重開、5×5/6×6 熱切與確定性回放驗證', () => {
  // 同 seed 跑兩次完全相同動作，結果必須位元級一致
  const runDeterministic = (): StageRunState => {
    let st = createStageRun({ stageId: 'stage_1_order', captainId: 'bobo', seed: 'det-seed-42' });
    // 強制 5 回合都走 Lv.1 保底清除以便確定觸發 DEFEAT
    for (let t = 0; t < 5; t++) {
      st = dispatchV2Action(
        st,
        { type: 'SELECT_TARGET', target: { row: 0, col: 0 } },
        { ...SCORING_CONFIG, lv1FallbackMode: 'always' },
      );
      st = dispatchV2Action(
        st,
        { type: 'DETONATE_SELECTED' },
        { ...SCORING_CONFIG, lv1FallbackMode: 'always' },
      );
    }
    return st;
  };

  const runA = runDeterministic();
  const runB = runDeterministic();
  assert.equal(runA.stats.totalScore, runB.stats.totalScore);
  assert.deepEqual(runA.lastResolution, runB.lastResolution, '同 seed 同操作必須完全確定性');

  // 若未達標必進入 DEFEAT 且附帶明確差額文案
  if (runA.outcome === 'DEFEAT') {
    assert.ok(runA.deficit !== null);
    assert.ok(runA.deficit.headline.length > 0);
  }

  // 1 秒重開完整重置狀態
  const restarted = dispatchV2Action(runA, { type: 'RESTART_STAGE' });
  assert.equal(restarted.turnIndex, 0);
  assert.equal(restarted.turnsLeft, 5);
  assert.equal(restarted.stats.totalScore, 0);
  assert.equal(restarted.outcome, 'PLAYING');

  // 熱切盤面尺寸 5×5 <-> 6×6
  const resized6 = dispatchV2Action(restarted, { type: 'SET_BOARD_SIZE', size: 6 });
  assert.equal(resized6.boardSize, 6);
  assert.equal(resized6.board.rows, 6);
  assert.equal(resized6.board.cols, 6);
  const resized5 = dispatchV2Action(resized6, { type: 'SET_BOARD_SIZE', size: 5 });
  assert.equal(resized5.boardSize, 5);
  assert.equal(resized5.board.rows, 5);
});

console.log(`\n🎉 engine-v2 單元測試全部通過（${passed}/${passed}）`);
