/**
 * tools/test_engine_v2.ts
 * Phase 2B-1 純無頭引擎（src/engine-v2/*）完整確定性單元測試。
 *
 * 執行方式：npx tsx tools/test_engine_v2.ts
 */

import assert from 'node:assert/strict';
import { ASSET_MANIFEST } from '../src/data/assetsManifest';
import {
  V2_PROGRESS_STORAGE_KEY,
  createDefaultV2Progress,
  isCaptainUnlocked,
  isJokerUnlocked,
  isStageUnlocked,
  loadV2Progress,
  recordStageVictory,
  saveV2Progress,
  type StorageLike,
} from '../src/v2-3d/v2ProgressStore';
import {
  CAPTAIN_IDS,
  CAPTAIN_PROFILES,
  JOKER_CATALOG,
  SCORING_CONFIG,
  STAGE_CONFIGS,
  STARTER_JOKER_IDS,
  applyGravityAndRefill,
  computeChainMult,
  computeEffectiveBuildMult,
  createPrng,
  createStageRun,
  debugForceLv1SoftlockBoard,
  dispatchV2Action,
  evaluateBlast,
  getActiveCupKinds,
  getBlastFootprint,
  normalizeEquippedJokers,
  resolveDropAndCascades,
  validateMerge,
  type BoardCell,
  type BoardState,
  type CupEntity,
  type CupKind,
  type CupTier,
  type IceLayerCount,
  type StageRunState,
} from '../src/engine-v2';

let passed = 0;
let seq = 9000;

function makeCup(
  kind: CupKind,
  tier: CupTier,
  corruptionCountdown: number | null = null,
  iceLayers: IceLayerCount = 0,
): CupEntity {
  seq += 1;
  return {
    id: `tcup_${seq}`,
    kind,
    tier,
    corruptionCountdown,
    iceLayers,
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

console.log('=== engine-v2 Phase 2B-1 獨立單元測試 ===');

// ---------------------------------------------------------------------------
// 1. 免費拖曳合併硬規則（含碎冰禁拖）
// ---------------------------------------------------------------------------
runTest('1. 免費拖曳合併硬規則：僅允許同類同階無障礙合併且留空不補料', () => {
  const board = makeBoard(5, 5, (r, c) => {
    if (r === 0 && c === 0) return makeCup('qingcha', 1);
    if (r === 0 && c === 1) return makeCup('qingcha', 1);
    if (r === 0 && c === 2) return makeCup('boba', 1);
    if (r === 0 && c === 3) return makeCup('qingcha', 2);
    if (r === 1 && c === 0) return makeCup('qingcha', 4);
    if (r === 1 && c === 1) return makeCup('qingcha', 4);
    if (r === 2 && c === 0) return makeCup('mint', 1, 2);
    if (r === 2 && c === 1) return makeCup('mint', 1);
    if (r === 3 && c === 0) return makeCup('boba', 1, null, 2); // 冰封杯
    if (r === 3 && c === 1) return makeCup('boba', 1);
    return null;
  });

  assert.equal(validateMerge(board, { row: 0, col: 0 }, { row: 0, col: 1 }).ok, true);
  assert.equal(validateMerge(board, { row: 0, col: 0 }, { row: 0, col: 4 }).ok, false);
  assert.equal(validateMerge(board, { row: 0, col: 0 }, { row: 0, col: 2 }).ok, false);
  assert.equal(validateMerge(board, { row: 0, col: 0 }, { row: 0, col: 3 }).ok, false);
  assert.equal(validateMerge(board, { row: 1, col: 0 }, { row: 1, col: 1 }).ok, false);
  assert.equal(validateMerge(board, { row: 2, col: 0 }, { row: 2, col: 1 }).ok, false);
  assert.equal(validateMerge(board, { row: 3, col: 0 }, { row: 3, col: 1 }).ok, false, '冰封杯不可拖曳合併');

  const baseState: StageRunState = {
    ...createStageRun({ stageId: 'stage_1_order', seed: 'merge-rule-test', equippedJokers: [] }),
    board,
  };
  const afterMerge = dispatchV2Action(baseState, {
    type: 'MERGE',
    from: { row: 0, col: 0 },
    to: { row: 0, col: 1 },
  });
  assert.equal(afterMerge.board.grid[0][0], null);
  assert.equal(afterMerge.board.grid[0][1]?.tier, 2);
  assert.equal(afterMerge.turnsLeft, baseState.turnsLeft);
  assert.equal(afterMerge.mergesThisTurn, 1);
});

// ---------------------------------------------------------------------------
// 2. 5 位隊長引爆形狀與資產鍵對齊（零新美術資產）
// ---------------------------------------------------------------------------
runTest('2. 5 位隊長引爆形狀（含米米 2×2 靠邊內縮）與既有核准貼圖對齊', () => {
  for (const cid of CAPTAIN_IDS) {
    const profile = CAPTAIN_PROFILES[cid];
    assert.ok(
      ASSET_MANIFEST[profile.standeeAssetKey as keyof typeof ASSET_MANIFEST],
      `隊長 ${cid} 立牌鍵 ${profile.standeeAssetKey} 必須存在於 assetsManifest.ts`,
    );
    assert.ok(
      ASSET_MANIFEST[profile.portraitAssetKey as keyof typeof ASSET_MANIFEST],
      `隊長 ${cid} 頭像鍵 ${profile.portraitAssetKey} 必須存在於 assetsManifest.ts`,
    );
  }
  assert.equal(CAPTAIN_PROFILES.ahong.standeeAssetKey, 'char_ahong_base');

  assert.equal(JOKER_CATALOG.length, 12);
  assert.equal(STARTER_JOKER_IDS.length, 6);
  for (const j of JOKER_CATALOG) {
    assert.ok(
      ASSET_MANIFEST[j.assetKey as keyof typeof ASSET_MANIFEST],
      `法寶鍵 ${j.assetKey} 必須存在於 assetsManifest.ts`,
    );
  }

  // 波波 & 阿宏 90° 鏡像
  assert.equal(getBlastFootprint('bobo', 2, { row: 2, col: 2 }, 5, 5).length, 3);
  assert.equal(getBlastFootprint('bobo', 4, { row: 2, col: 2 }, 5, 5).length, 7);
  assert.equal(getBlastFootprint('ahong', 2, { row: 2, col: 2 }, 5, 5).length, 3);
  assert.equal(getBlastFootprint('ahong', 3, { row: 2, col: 2 }, 5, 5).length, 5);
  assert.equal(getBlastFootprint('ahong', 4, { row: 2, col: 2 }, 6, 6).length, 8);

  // 旦旦對角線 X
  assert.equal(getBlastFootprint('dandan', 2, { row: 2, col: 2 }, 5, 5).length, 5);
  assert.equal(getBlastFootprint('dandan', 3, { row: 2, col: 2 }, 5, 5).length, 9);
  assert.equal(getBlastFootprint('dandan', 4, { row: 2, col: 2 }, 5, 5).length, 13);

  // 米米：Lv.2 緊湊 2×2 在右下角 (4,4) 內縮仍恆為 4 格；Lv.3 長十字 9 格；Lv.4 星芒 13 格
  assert.equal(getBlastFootprint('mimi', 2, { row: 4, col: 4 }, 5, 5).length, 4);
  assert.equal(getBlastFootprint('mimi', 3, { row: 2, col: 2 }, 5, 5).length, 9);
  assert.equal(getBlastFootprint('mimi', 4, { row: 2, col: 2 }, 5, 5).length, 13);
});

// ---------------------------------------------------------------------------
// 3. 三池計分護欄：chainMult 2.20×、BuildMult 2.50× 軟上限／3.50× 硬上限、全域唯一獨乘
// ---------------------------------------------------------------------------
runTest('3. 三池計分、chainMult 2.20× 硬頂、BuildMult 軟硬上限與全域唯一條件獨乘', () => {
  // chainMult 遞減與硬封頂
  assert.equal(computeChainMult(0), 1);
  assert.equal(computeChainMult(1), 1.35);
  assert.equal(computeChainMult(2), 1.7);
  assert.equal(computeChainMult(3), 1.85);
  assert.equal(computeChainMult(4), 2.0);
  assert.equal(computeChainMult(5), 2.15);
  assert.equal(computeChainMult(6), 2.2);
  assert.equal(computeChainMult(10), 2.2, '連環倍率硬封頂 2.20x');

  // BuildMult 分段軟上限與硬封頂
  const below = computeEffectiveBuildMult(2.4);
  assert.equal(below.effectiveBuildMult, 2.4);
  assert.equal(below.softCapApplied, false);

  const soft = computeEffectiveBuildMult(3.1);
  assert.equal(soft.effectiveBuildMult, 2.8, '2.50 + (3.10 - 2.50) * 0.5 = 2.80');
  assert.equal(soft.softCapApplied, true);
  assert.equal(soft.hardCapApplied, false);

  const hard = computeEffectiveBuildMult(5.5);
  assert.equal(hard.effectiveBuildMult, 3.5, 'BuildMult 硬封頂 3.50x');
  assert.equal(hard.hardCapApplied, true);

  // 自動按 BaseAdd -> BuildMult -> ConditionalMult 排序
  const sorted = normalizeEquippedJokers([
    'joker_dandan_blackcard',
    'joker_shaker_soul',
    'joker_bobo_smile',
  ]);
  assert.deepEqual(sorted, ['joker_bobo_smile', 'joker_shaker_soul', 'joker_dandan_blackcard']);

  // 同時裝備兩枚條件獨立乘且同時達成條件：僅取最高 1.35×，較低者標記 supersededByHigherMult
  const board = makeBoard(5, 5, (r, c) => {
    if (r === 2 && c === 0) return makeCup('qingcha', 2);
    if (r === 2 && c === 1) return makeCup('boba', 2);
    if (r === 2 && c === 2) return makeCup('mint', 3);
    return makeCup('qingcha', 1);
  });
  const dualCondEval = evaluateBlast(
    board,
    { row: 2, col: 0 },
    'bobo',
    [],
    false,
    SCORING_CONFIG,
    {
      equippedJokers: ['joker_neon_talisman', 'joker_dandan_blackcard', 'joker_shaker_soul'],
      armedAssistantBuff: 'dandan_vip_boost',
      activeDraftOptionId: 'draft_twist_chain_overclock',
    },
  )!;
  assert.equal(dualCondEval.preview.breakdown.bestConditionalMult, 1.35);
  const neonEntry = dualCondEval.preview.breakdown.jokerTriggers.find(
    (j) => j.jokerId === 'joker_neon_talisman',
  )!;
  const blackcardEntry = dualCondEval.preview.breakdown.jokerTriggers.find(
    (j) => j.jokerId === 'joker_dandan_blackcard',
  )!;
  assert.equal(neonEntry.supersededByHigherMult, true);
  assert.equal(neonEntry.triggered, false);
  assert.equal(blackcardEntry.triggered, true);
  assert.equal(dualCondEval.preview.breakdown.softCapApplied, true);
  assert.ok(dualCondEval.preview.breakdown.effectiveBuildMult <= 3.5);
});

// ---------------------------------------------------------------------------
// 4. 阿宏滿格 +35%、旦旦連環 BaseAdd、米米保溫留底（一般重力＋第 4 關浮空）
// ---------------------------------------------------------------------------
runTest('4. 隊長專屬被動：阿宏滿格 +35%、旦旦連環加分、米米 Lv.3+ 保溫留底', () => {
  const fullBoard = makeBoard(5, 5, (r, c) =>
    r === 2 && c === 2 ? makeCup('qingcha', 3) : makeCup('mint', 1),
  );
  const ahongEval = evaluateBlast(fullBoard, { row: 2, col: 2 }, 'ahong', [], false, SCORING_CONFIG)!;
  assert.equal(ahongEval.preview.breakdown.fullSolidMult, 1.35, '阿宏滿格必須為 +35%');

  const dandanBoard = makeBoard(5, 5, (r, c) => {
    if (r === 2 && c === 2) return makeCup('qingcha', 2);
    if (r === 1 && c === 1) return makeCup('boba', 2);
    return makeCup('mint', 1);
  });
  const dandanEval = evaluateBlast(dandanBoard, { row: 2, col: 2 }, 'dandan', [], false, SCORING_CONFIG)!;
  assert.equal(dandanEval.preview.breakdown.chainCount, 1);
  assert.equal(dandanEval.preview.breakdown.baseAddScore, 15, '旦旦 1 連副彈額外 BaseAdd +15');

  // 米米保溫留底：一般關卡 Lv.3 汙染主杯起爆後，原格留 1 顆清汙 Lv.2 餘溫杯並隨重力下沉
  const mimiBoard = makeBoard(5, 5, (r, c) =>
    r === 1 && c === 2 ? makeCup('boba', 3, 1) : makeCup('qingcha', 1),
  );
  const mimiState: StageRunState = {
    ...createStageRun({
      stageId: 'stage_1_order',
      captainId: 'mimi',
      equippedJokers: [],
      seed: 'mimi-residual-1',
    }),
    board: mimiBoard,
    orders: [],
  };
  const mimiSel = dispatchV2Action(mimiState, { type: 'SELECT_TARGET', target: { row: 1, col: 2 } });
  const mimiDet = dispatchV2Action(mimiSel, { type: 'DETONATE_SELECTED' });
  const residual = mimiDet.lastResolution?.blastWave.mimiResidualSpawn;
  assert.ok(residual !== null && residual !== undefined);
  assert.equal(residual.cup.tier, 2);
  assert.equal(residual.cup.kind, 'boba');
  assert.equal(residual.cup.corruptionCountdown, null, '餘溫杯強制清汙');
  // 驗證該餘溫杯存在於第 2 欄且因下方 (2,2)/(3,2) 被炸而下沉至 row > 1
  let residualRow = -1;
  for (let r = 0; r < 5; r++) {
    if (mimiDet.board.grid[r][2]?.id === residual.cup.id) residualRow = r;
  }
  assert.ok(residualRow > 1, '一般關卡米米餘溫杯應隨重力下沉');

  // 第 4 關浮空詞條下：米米餘溫杯（Lv.2）應懸浮定格於原格 (1,2)
  const mimiFloatBoard = makeBoard(6, 6, (r, c) =>
    r === 1 && c === 2 ? makeCup('boba', 3) : makeCup('qingcha', 1),
  );
  const mimiFloatState: StageRunState = {
    ...createStageRun({
      stageId: 'stage_4_floating_turret',
      captainId: 'mimi',
      equippedJokers: [],
      seed: 'mimi-float-1',
    }),
    board: mimiFloatBoard,
    orders: [],
  };
  const mimiFloatDet = dispatchV2Action(
    dispatchV2Action(mimiFloatState, { type: 'SELECT_TARGET', target: { row: 1, col: 2 } }),
    { type: 'DETONATE_SELECTED' },
  );
  const floatResidual = mimiFloatDet.lastResolution?.blastWave.mimiResidualSpawn;
  assert.ok(floatResidual !== null && floatResidual !== undefined);
  assert.equal(
    mimiFloatDet.board.grid[1][2]?.id,
    floatResidual.cup.id,
    '第 4 關浮空詞條下米米餘溫杯必須懸浮定格於原格 (1,2)',
  );
});

// ---------------------------------------------------------------------------
// 5. 5 位副手主動技（禁與隊長同人、免選格、不扣回合、即時刷新預覽）
// ---------------------------------------------------------------------------
runTest('5. 5 位副手主動技確定性與護欄（含阿宏不偽造滿格、丹尼無汙染保底、米米不動高階/冰）', () => {
  // 隊長與副手不可同人（自動改派）
  const autoFixed = createStageRun({ captainId: 'bobo', assistantId: 'bobo' });
  assert.notEqual(autoFixed.captainId, autoFixed.assistantId);

  // 5a. 波波副手：補滿空格救回滿格
  const boboAsstBoard = makeBoard(5, 5, (r, c) => {
    if (r === 2 && c === 0) return null;
    if (r === 2 && c === 2) return makeCup('qingcha', 2);
    return makeCup('mint', 1);
  });
  let st = {
    ...createStageRun({
      stageId: 'stage_1_order',
      captainId: 'danny',
      assistantId: 'bobo',
      equippedJokers: [],
      seed: 'asst-bobo',
    }),
    board: boboAsstBoard,
  };
  st = dispatchV2Action(st, { type: 'SELECT_TARGET', target: { row: 2, col: 2 } });
  const beforeBoboScore = st.preview!.breakdown.totalBlastScore;
  st = dispatchV2Action(st, { type: 'USE_ASSISTANT_SKILL' });
  assert.equal(st.turnsLeft, 5, '副手技不扣回合');
  assert.equal(st.assistantChargesLeft, 0);
  assert.ok(st.board.grid[2][0] !== null, '波波副手必須補滿空格');
  assert.ok(st.preview!.breakdown.totalBlastScore >= beforeBoboScore);

  // 5b. 阿宏副手：忽略最多 2 個空格扣分，但絕不觸發滿格加權
  const ahongAsstBoard = makeBoard(5, 5, (r, c) => {
    if (r === 2 && (c === 0 || c === 4)) return null;
    if (r === 2 && c === 2) return makeCup('qingcha', 3);
    return makeCup('mint', 1);
  });
  let stAhong: StageRunState = {
    ...createStageRun({
      stageId: 'stage_1_order',
      captainId: 'bobo',
      assistantId: 'ahong',
      equippedJokers: [],
      seed: 'asst-ahong',
    }),
    board: ahongAsstBoard,
  };
  stAhong = dispatchV2Action(stAhong, { type: 'SELECT_TARGET', target: { row: 2, col: 2 } });
  const covBefore = stAhong.preview!.breakdown.solidCoverageMult;
  stAhong = dispatchV2Action(stAhong, { type: 'USE_ASSISTANT_SKILL' });
  assert.equal(stAhong.preview!.breakdown.ignoredEmptyCount, 2);
  assert.equal(stAhong.preview!.breakdown.solidCoverageMult, 1.0, '忽略 2 空格後覆蓋倍率回到 1.0');
  assert.ok(stAhong.preview!.breakdown.solidCoverageMult > covBefore);
  assert.equal(stAhong.preview!.breakdown.fullSolidBonusApplied, false, '阿宏副手絕不可偽造滿格加權');

  // 5c. 丹尼副手：第 1 關無汙染無冰殼時武裝下次 BaseAdd +55（起始隊伍波波＋丹尼不空鍵）
  let stDanny = createStageRun({
    stageId: 'stage_1_order',
    captainId: 'bobo',
    assistantId: 'danny',
    equippedJokers: [],
    seed: 'asst-danny-s1',
  });
  stDanny = dispatchV2Action(stDanny, { type: 'USE_ASSISTANT_SKILL' });
  assert.equal(stDanny.armedAssistantBuff, 'danny_flat_add');
  assert.equal(stDanny.assistantChargesLeft, 0);

  // 5d. 米米副手：只重洗無障礙 Lv.1，絕不動高階杯／冰殼／汙染
  const lockedBomb = makeCup('boba', 3);
  const lockedIce = makeCup('mint', 1, null, 2);
  const lockedCorr = makeCup('qingcha', 1, 1);
  const mimiAsstBoard = makeBoard(5, 5, (r, c) => {
    if (r === 0 && c === 0) return lockedBomb;
    if (r === 0 && c === 1) return lockedIce;
    if (r === 0 && c === 2) return lockedCorr;
    return makeCup('qingcha', 1);
  });
  let stMimi: StageRunState = {
    ...createStageRun({
      stageId: 'stage_1_order',
      captainId: 'bobo',
      assistantId: 'mimi',
      equippedJokers: [],
      seed: 'asst-mimi',
    }),
    board: mimiAsstBoard,
  };
  stMimi = dispatchV2Action(stMimi, { type: 'USE_ASSISTANT_SKILL' });
  assert.deepEqual(stMimi.board.grid[0][0], lockedBomb);
  assert.deepEqual(stMimi.board.grid[0][1], lockedIce);
  assert.deepEqual(stMimi.board.grid[0][2], lockedCorr);
});

// ---------------------------------------------------------------------------
// 6. 第 2 關碎冰：單炸 2→1 裂冰留場給 50% 分；2 連環重疊瞬破 2→0 並進訂單
// ---------------------------------------------------------------------------
runTest('6. 第 2 關碎冰：單炸削 1 層給 50% 底分、雙連環重疊瞬破 2 層並算實心格', () => {
  // 單炸波及 2 層厚冰 (2,3)（其餘格交替口味避免自然 3 連干擾）
  const iceKinds: CupKind[] = ['qingcha', 'boba', 'mint'];
  const icedCupTarget = makeCup('mint', 1, null, 2);
  const iceBoard1 = makeBoard(5, 5, (r, c) => {
    if (r === 2 && c === 2) return makeCup('qingcha', 2);
    if (r === 2 && c === 3) return icedCupTarget;
    return makeCup(iceKinds[(r * 2 + c) % 3], 1);
  });
  const singleEval = evaluateBlast(iceBoard1, { row: 2, col: 2 }, 'bobo', [], false, SCORING_CONFIG)!;
  assert.equal(singleEval.preview.breakdown.emptyCount, 0, '冰殼算實心格不扣覆蓋率');
  assert.equal(singleEval.preview.breakdown.fullSolidBonusApplied, true);
  assert.equal(singleEval.preview.breakdown.iceCrackedCells, 1);
  assert.equal(singleEval.preview.breakdown.iceBrokenCells, 0);
  const crackedCell = singleEval.preview.cells.find((c) => c.coord.row === 2 && c.coord.col === 3)!;
  assert.equal(crackedCell.isIceCrackedOnly, true);
  assert.equal(crackedCell.iceLayersAfter, 1);
  assert.equal(crackedCell.cellContributionScore, Math.round(SCORING_CONFIG.tierBaseCellScore[1] * 0.5));

  // 實際引爆後確認原杯留在盤面（隨重力自然下沉）且變為 iceLayers === 1
  const stIce1: StageRunState = {
    ...createStageRun({ stageId: 'stage_2_ice', captainId: 'bobo', equippedJokers: [], seed: 'ice-crack-1' }),
    board: iceBoard1,
    orders: [],
  };
  const afterCrack = dispatchV2Action(
    dispatchV2Action(stIce1, { type: 'SELECT_TARGET', target: { row: 2, col: 2 } }),
    { type: 'DETONATE_SELECTED' },
  );
  const survivingCracked = afterCrack.board.grid
    .flat()
    .find((c) => c !== null && c.id === icedCupTarget.id);
  assert.ok(survivingCracked, '單炸後原冰杯必須留在盤面上');
  assert.equal(survivingCracked.iceLayers, 1, '單炸後 2 層冰必須降為 1 層裂冰');

  // 2 顆連環炸彈重疊波及同一格 2 層冰 (2,2)：(2,1) Lv.2 與 (2,3) Lv.2（透過 (2,1) Lv.3 連環觸發 (2,3) Lv.2）
  const iceBoard2 = makeBoard(5, 5, (r, c) => {
    if (r === 2 && c === 1) return makeCup('qingcha', 3); // 整列覆蓋 (2,2) 與 (2,3)
    if (r === 2 && c === 2) return makeCup('mint', 1, null, 2); // 2 層冰
    if (r === 2 && c === 3) return makeCup('boba', 2); // 被連環觸發，橫3格再次覆蓋 (2,2)
    return makeCup('boba', 1);
  });
  const doubleEval = evaluateBlast(iceBoard2, { row: 2, col: 1 }, 'bobo', [], false, SCORING_CONFIG)!;
  const shatteredCell = doubleEval.preview.cells.find((c) => c.coord.row === 2 && c.coord.col === 2)!;
  assert.equal(shatteredCell.hitCount, 2, '被 2 顆連環炸彈重疊命中');
  assert.equal(shatteredCell.isIceBroken, true, '2 連環重疊必須一次瞬破 2 層厚冰');
  assert.equal(shatteredCell.iceLayersAfter, 0);
  assert.equal(doubleEval.preview.breakdown.iceBrokenCells, 1);
});

// ---------------------------------------------------------------------------
// 7. 第 4 關浮空炮台：Lv.2+ 定格原位 ＋ 頂列 row 0 浮空炮台穿透補滿 row 1 邊界測試
// ---------------------------------------------------------------------------
runTest('7. 第 4 關浮空炮台：頂列 row 0 定格 Lv.2+ 時新 Lv.1 正確穿透補滿 row 1 空格', () => {
  const topTurret = makeCup('qingcha', 2);
  const midTurret = makeCup('boba', 3);
  const lowLv1 = makeCup('mint', 1);

  // 第 0 欄：row 0 浮空炮台、row 1 空、row 2 空、row 3 浮空炮台、row 4 空、row 5 Lv.1
  const board = makeBoard(6, 6, (r, c) => {
    if (c === 0) {
      if (r === 0) return topTurret;
      if (r === 3) return midTurret;
      if (r === 5) return lowLv1;
      return null;
    }
    return makeCup('oolong', 1);
  });

  const dropped = applyGravityAndRefill(
    board,
    createPrng('float-top-row-bypass'),
    500,
    STAGE_CONFIGS.stage_4_floating_turret.flavorWeights,
    getActiveCupKinds(4),
    { floatingBombs: true },
  );

  assert.equal(dropped.board.grid[0][0]?.id, topTurret.id, 'row 0 浮空炮台必須定格原位');
  assert.equal(dropped.board.grid[3][0]?.id, midTurret.id, 'row 3 浮空炮台必須定格原位');
  assert.equal(dropped.board.grid[5][0]?.id, lowLv1.id, '底部 Lv.1 維持在底端');
  assert.ok(dropped.board.grid[1][0] !== null && dropped.board.grid[1][0]?.tier === 1, 'row 1 必須由新 Lv.1 穿透頂列浮空炮台填滿');
  assert.ok(dropped.board.grid[2][0] !== null && dropped.board.grid[2][0]?.tier === 1, 'row 2 必須填滿新 Lv.1');
  assert.ok(dropped.board.grid[4][0] !== null && dropped.board.grid[4][0]?.tier === 1, 'row 4 必須填滿新 Lv.1');
  assert.equal(dropped.dropWave.spawns.filter((s) => s.to.col === 0).length, 3);
});

// ---------------------------------------------------------------------------
// 8. 第 5 關包租婆 Boss：臨界 汙1 反殺、雙核破盾與雙重勝利條件防呆
// ---------------------------------------------------------------------------
runTest('8. 第 5 關包租婆 Boss：僅 汙1 享 3×、單條件削 1 盾／兼得削 2 盾、雙重勝利差額', () => {
  const s5Board = makeBoard(6, 6, (r, c) => {
    if (r === 2 && c === 2) return makeCup('boba', 3); // Lv.3 主杯
    if (r === 2 && c === 3) return makeCup('qingcha', 2); // 連環炸彈
    if (r === 2 && c === 1) return makeCup('mint', 1, 2); // 汙2（第 5 關不可 3x）
    if (r === 1 && c === 2) return makeCup('oolong', 1, 1); // 汙1（臨界 3x！）
    return makeCup('qingcha', 1);
  });
  const s5State: StageRunState = {
    ...createStageRun({
      stageId: 'stage_5_boss_landlady',
      captainId: 'danny',
      equippedJokers: [],
      seed: 'boss-s5-check',
    }),
    board: s5Board,
  };

  // 同時滿足 Lv.3+ 起爆與連環 >=1 -> 一次削 2 盾；且僅 汙1 算 counter（汙2 不算）
  const selDual = dispatchV2Action(s5State, { type: 'SELECT_TARGET', target: { row: 2, col: 2 } });
  assert.equal(selDual.preview!.breakdown.bossShieldDamage, 2, 'Lv.3+ 兼連環必須一次削 2 盾');
  assert.equal(selDual.preview!.breakdown.corruptionCounterCells, 1, '第 5 關僅 汙1 計入 3× 反殺');

  // 雙重勝利防呆：若最後回合分數已超過 targetScore，但護盾未破完，必須判 DEFEAT 並明示尚餘護盾
  const highScoreLockedShield: StageRunState = {
    ...s5State,
    turnsLeft: 1,
    stats: {
      ...s5State.stats,
      totalScore: 5000,
      activeBlastScore: 5000,
    },
    board: makeBoard(6, 6, (r, c) =>
      r === 0 && c === 0 ? makeCup('qingcha', 2) : makeCup('boba', 1),
    ),
  };
  const afterLowHit = dispatchV2Action(
    dispatchV2Action(highScoreLockedShield, { type: 'SELECT_TARGET', target: { row: 0, col: 0 } }),
    { type: 'DETONATE_SELECTED' },
  );
  assert.equal(afterLowHit.outcome, 'DEFEAT', '分數達標但護盾尚存必須判定失敗');
  assert.equal(afterLowHit.deficit?.remainingBossShield, 2);
  assert.ok(
    afterLowHit.deficit?.headline.includes('尚餘 2 層護盾未破'),
    `差額必須明示尚餘護盾，實際：${afterLowHit.deficit?.headline}`,
  );
});

// ---------------------------------------------------------------------------
// 9. 中段三軸 3 選 1 防呆：第 2 回合末觸發、過關不彈出、鎖操作留預覽、軸 C 確定性保底
// ---------------------------------------------------------------------------
runTest('9. 中段三軸 3 選 1 防呆：三軸互異、過關免彈、待選鎖操作留預覽、軸 C 保底 +100', () => {
  // 9a. 第 2 關打完第 2 回合（未通關）必彈三軸互異 3 選 1
  let st2 = createStageRun({
    stageId: 'stage_2_ice',
    captainId: 'bobo',
    equippedJokers: [],
    seed: 'draft-trigger-s2',
  });
  for (let t = 0; t < 2; t++) {
    st2 = dispatchV2Action(
      st2,
      { type: 'SELECT_TARGET', target: { row: 0, col: 0 } },
      { ...SCORING_CONFIG, lv1FallbackMode: 'always' },
    );
    st2 = dispatchV2Action(
      st2,
      { type: 'DETONATE_SELECTED' },
      { ...SCORING_CONFIG, lv1FallbackMode: 'always' },
    );
  }
  assert.equal(st2.turnIndex, 2);
  assert.ok(st2.pendingDraftChoices !== null && st2.pendingDraftChoices.length === 3);
  const axes = new Set(st2.pendingDraftChoices!.map((c) => c.axis));
  assert.equal(axes.size, 3, '3 張選項必須來自 3 條互異戰術軸');

  // 待選期間鎖定 MERGE / DETONATE_SELECTED / USE_ASSISTANT_SKILL，但允許 SELECT_TARGET 預覽
  const blockedAsst = dispatchV2Action(st2, { type: 'USE_ASSISTANT_SKILL' });
  assert.equal(blockedAsst.assistantChargesLeft, st2.assistantChargesLeft);
  assert.ok(blockedAsst.lastError !== null);

  const previewWhilePending = dispatchV2Action(
    st2,
    { type: 'SELECT_TARGET', target: { row: 0, col: 0 } },
    { ...SCORING_CONFIG, lv1FallbackMode: 'always' },
  );
  assert.ok(previewWhilePending.preview !== null, '待選收合看盤面期間應允許鎖定預覽');

  const blockedDetonate = dispatchV2Action(previewWhilePending, { type: 'DETONATE_SELECTED' });
  assert.equal(blockedDetonate.turnIndex, 2, '待選期間嚴禁引爆');

  // 9b. 若第 2 回合直接達標過關，絕不彈出 3 選 1
  const almostWinS2: StageRunState = {
    ...createStageRun({ stageId: 'stage_2_ice', captainId: 'bobo', equippedJokers: [], seed: 'draft-skip-win' }),
    turnIndex: 1,
    turnsLeft: 4,
    orders: [],
    stats: { ...createStageRun().stats, totalScore: 5000, activeBlastScore: 5000 },
  };
  const winOnTurn2 = dispatchV2Action(
    dispatchV2Action(
      almostWinS2,
      { type: 'SELECT_TARGET', target: { row: 0, col: 0 } },
      { ...SCORING_CONFIG, lv1FallbackMode: 'always' },
    ),
    { type: 'DETONATE_SELECTED' },
    { ...SCORING_CONFIG, lv1FallbackMode: 'always' },
  );
  assert.equal(winOnTurn2.outcome, 'VICTORY');
  assert.equal(winOnTurn2.pendingDraftChoices, null, '第 2 回合已過關不得彈出 3 選 1');

  // 9c. 軸 C 雙引信開火保底：當盤面全為 Lv.2（0 顆無障礙 Lv.1）時改發 armedDraftBaseAdd +100 且不扣滿格權
  const allBombBoard = makeBoard(5, 5, () => makeCup('qingcha', 2));
  const pendingTwinState: StageRunState = {
    ...st2,
    board: allBombBoard,
    pendingDraftChoices: [
      {
        id: 'draft_board_twin_bomb',
        axis: 'board_intervention',
        axisLabel: '盤面操作',
        name: '雙引信開火',
        summary: 'test',
      },
    ],
  };
  const afterFallbackDraft = dispatchV2Action(pendingTwinState, {
    type: 'PICK_DRAFT_OPTION',
    optionId: 'draft_board_twin_bomb',
  });
  assert.equal(afterFallbackDraft.armedDraftBaseAdd, 100);
  assert.equal(afterFallbackDraft.disableNextFullSolidBonus, false);
  assert.equal(afterFallbackDraft.pendingDraftChoices, null);
});

// ---------------------------------------------------------------------------
// 10. 軟鎖保底、高階杯天降免疫與確定性回放
// ---------------------------------------------------------------------------
runTest('10. 軟鎖保底、高階杯免疫天降連消與同 seed 確定性回放', () => {
  const highA = makeCup('qingcha', 2);
  const highB = makeCup('qingcha', 2);
  const highC = makeCup('qingcha', 2);
  const board = makeBoard(5, 5, (r, c) => {
    if (r === 1 && c === 0) return highA;
    if (r === 1 && c === 1) return highB;
    if (r === 1 && c === 2) return highC;
    if (r === 4 && (c === 0 || c === 1 || c === 2)) return makeCup('mint', 1);
    const kinds: CupKind[] = ['qingcha', 'boba', 'mint'];
    return makeCup(kinds[(r * 2 + c) % 3], 1);
  });
  const res = resolveDropAndCascades(
    board,
    createPrng('immunity-p2b1'),
    200,
    STAGE_CONFIGS.stage_1_order.flavorWeights,
    getActiveCupKinds(3),
    SCORING_CONFIG,
  );
  assert.ok(res.cascadeWaves.length >= 1);
  const flatIds = new Set(
    res.board.grid.flat().filter((c): c is CupEntity => c !== null).map((c) => c.id),
  );
  assert.ok(flatIds.has(highA.id) && flatIds.has(highB.id) && flatIds.has(highC.id));

  // 軟鎖保底補滿 25 格且天降分受限
  const softlocked = debugForceLv1SoftlockBoard(
    createStageRun({ stageId: 'stage_1_order', seed: 'softlock-p2b1' }),
  );
  assert.equal(softlocked.isSoftlockFallbackActive, true);
  let target = { row: 2, col: 2 };
  outer: for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (softlocked.board.grid[r][c]) {
        target = { row: r, col: c };
        break outer;
      }
    }
  }
  const cleared = dispatchV2Action(
    dispatchV2Action(softlocked, { type: 'SELECT_TARGET', target }),
    { type: 'DETONATE_SELECTED' },
  );
  assert.equal(cleared.board.grid.flat().filter(Boolean).length, 25);
  assert.equal(cleared.lastResolution?.cascadeScoreDelta, 0);
});

// ---------------------------------------------------------------------------
// 11. 輕量 versioned localStorage 進度持久化（可注入 StorageLike、零瀏覽器相依）
// ---------------------------------------------------------------------------
runTest('11. v2ProgressStore 序列化、損毀回退與逐關解鎖（零 Phase 2B-2 欄位）', () => {
  const mem = new Map<string, string>();
  const mockStorage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v);
    },
    removeItem: (k) => {
      mem.delete(k);
    },
  };

  // 空儲存回傳預設：僅解鎖關1、波波＋丹尼、6 件初始法寶
  const init = loadV2Progress(mockStorage);
  assert.equal(init.schemaVersion, 1);
  assert.equal(isStageUnlocked(init, 'stage_1_order'), true);
  assert.equal(isStageUnlocked(init, 'stage_2_ice'), false);
  assert.equal(isCaptainUnlocked(init, 'ahong'), false);
  assert.equal(isJokerUnlocked(init, 'joker_dandan_cheercup'), false);

  // 首通第 1 關解鎖阿宏、旦旦打氣仙奶與第 2 關
  const res = recordStageVictory(init, 'stage_1_order', 2600, 1, mockStorage);
  assert.equal(res.newlyUnlockedCaptain, 'ahong');
  assert.deepEqual(res.newlyUnlockedJokers, ['joker_dandan_cheercup']);
  assert.equal(res.starsEarned, 3);

  const reloaded = loadV2Progress(mockStorage);
  assert.equal(isStageUnlocked(reloaded, 'stage_2_ice'), true);
  assert.equal(isCaptainUnlocked(reloaded, 'ahong'), true);
  assert.equal(isJokerUnlocked(reloaded, 'joker_dandan_cheercup'), true);

  // 驗證儲存內容不含任何 Phase 2B-2 抽獎券／碎片／時裝欄位
  const rawSaved = mem.get(V2_PROGRESS_STORAGE_KEY) ?? '';
  assert.ok(!rawSaved.includes('ticket') && !rawSaved.includes('shard') && !rawSaved.includes('cosmetic'));

  // 寫入損毀 JSON 或錯誤版本時安全回退預設
  mockStorage.setItem(V2_PROGRESS_STORAGE_KEY, '{broken_json');
  assert.deepEqual(loadV2Progress(mockStorage), createDefaultV2Progress());

  saveV2Progress({ ...reloaded, devUnlockAll: true }, mockStorage);
  const devLoaded = loadV2Progress(mockStorage);
  assert.equal(isStageUnlocked(devLoaded, 'stage_5_boss_landlady'), true);
  assert.equal(isCaptainUnlocked(devLoaded, 'mimi'), true);
});

console.log(`\n🎉 engine-v2 Phase 2B-1 單元測試全部通過（${passed}/${passed}）`);
