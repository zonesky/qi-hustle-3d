/**
 * src/engine-v2/engine.ts
 * 無頭核心狀態機主入口：建局、嚴格同類同階合併、鎖定預覽、副手主動技、
 * 實體引爆結算（三池＋12法寶＋碎冰＋浮空炮台＋Boss雙核破盾）、第2回合末三軸3選1、
 * Boss 汙染倒數與擴散、勝負差額摘要與 Debug 軟鎖構造輔助。
 */

import { executeAssistantSkill, resolveValidAssistantId } from './assistants';
import { applyBlastClearToBoard, evaluateBlast, type BlastEvaluationContext } from './blast';
import { applyMidStageDraftOption, drawMidStageDraftChoices } from './drafts';
import { inBounds } from './footprints';
import { resolveDropAndCascades } from './gravityCascade';
import { DEFAULT_EQUIPPED_JOKERS, normalizeEquippedJokers } from './jokers';
import { createPrng, nextInt, pickWeighted } from './prng';
import {
  PLAYBACK_BUDGET_MS,
  SCORING_CONFIG,
  STAGE_CONFIGS,
  getActiveCupKinds,
} from './stageConfig';
import type {
  AssistantId,
  BoardCell,
  BoardSizePreset,
  BoardState,
  BossShieldState,
  CaptainId,
  Coord,
  CupEntity,
  CupKind,
  CupTier,
  DeficitSummary,
  EndOfTurnCorruptionEvent,
  FlavorCountPreset,
  JokerId,
  MidStageDraftChoice,
  OrderProgressState,
  PrngState,
  ScoreBreakdownStats,
  ScoringFormulaConfig,
  StageId,
  StageOutcome,
  StageRunState,
  TurnResolution,
  V2Action,
} from './types';

export interface CreateStageRunOptions {
  readonly stageId?: StageId;
  readonly captainId?: CaptainId;
  readonly assistantId?: AssistantId;
  readonly equippedJokers?: readonly JokerId[];
  readonly boardSize?: BoardSizePreset;
  readonly flavorCount?: FlavorCountPreset;
  readonly seed?: string;
  readonly scoring?: ScoringFormulaConfig;
}

const DEFAULT_SEED_BASE = 'v2-mainline-run-1';

function createInitialBoard(
  rows: number,
  cols: number,
  prng: PrngState,
  flavorWeights: Readonly<Record<CupKind, number>>,
  activeKinds: readonly CupKind[],
): { board: BoardState; prng: PrngState; nextCupSeq: number } {
  const grid: BoardCell[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => null),
  );
  let curPrng = prng;
  let seq = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const forbidden = new Set<CupKind>();
      const left1 = c >= 1 ? grid[r][c - 1] : null;
      const left2 = c >= 2 ? grid[r][c - 2] : null;
      if (left1 && left2 && left1.kind === left2.kind) {
        forbidden.add(left1.kind);
      }
      const up1 = r >= 1 ? grid[r - 1][c] : null;
      const up2 = r >= 2 ? grid[r - 2][c] : null;
      if (up1 && up2 && up1.kind === up2.kind) {
        forbidden.add(up1.kind);
      }

      const candidates = activeKinds.filter((k) => !forbidden.has(k));
      const pool = candidates.length > 0 ? candidates : activeKinds;
      const picked = pickWeighted(curPrng, flavorWeights, pool);
      curPrng = picked.nextPrng;
      seq += 1;

      grid[r][c] = {
        id: `cup_${seq}`,
        kind: picked.item,
        tier: 1,
        corruptionCountdown: null,
        iceLayers: 0,
      };
    }
  }

  return {
    board: { rows, cols, grid },
    prng: curPrng,
    nextCupSeq: seq,
  };
}

function injectInitialIce(
  board: BoardState,
  prng: PrngState,
  count: number,
): { board: BoardState; prng: PrngState } {
  if (count <= 0) return { board, prng };
  const nextGrid = board.grid.map((row) => [...row]);
  let curPrng = prng;

  // 優先在中央內圈區域分散放冰（避開正中心格，讓起手排陣容易以連環重疊破冰）
  const innerPool: Coord[] = [];
  const outerPool: Coord[] = [];
  const centerR = Math.floor(board.rows / 2);
  const centerC = Math.floor(board.cols / 2);

  for (let r = 0; r < board.rows; r++) {
    for (let c = 0; c < board.cols; c++) {
      const cup = nextGrid[r][c];
      if (!cup || cup.iceLayers > 0) continue;
      if (r === centerR && c === centerC) {
        outerPool.push({ row: r, col: c });
        continue;
      }
      if (r >= 1 && r <= board.rows - 2 && c >= 1 && c <= board.cols - 2) {
        innerPool.push({ row: r, col: c });
      } else {
        outerPool.push({ row: r, col: c });
      }
    }
  }

  for (let i = 0; i < count; i++) {
    const pool = innerPool.length > 0 ? innerPool : outerPool;
    if (pool.length === 0) break;
    const picked = nextInt(curPrng, 0, pool.length - 1);
    curPrng = picked.nextPrng;
    const coord = pool.splice(picked.value, 1)[0];
    const oldCup = nextGrid[coord.row][coord.col]!;
    nextGrid[coord.row][coord.col] = {
      ...oldCup,
      iceLayers: 2,
    };
  }

  return {
    board: { rows: board.rows, cols: board.cols, grid: nextGrid },
    prng: curPrng,
  };
}

export function hasAnyBombCup(board: BoardState): boolean {
  for (let r = 0; r < board.rows; r++) {
    for (let c = 0; c < board.cols; c++) {
      const cup = board.grid[r][c];
      if (cup && cup.tier >= 2 && cup.iceLayers === 0) return true;
    }
  }
  return false;
}

export function isSoftlockFallbackAvailable(
  board: BoardState,
  scoring: ScoringFormulaConfig = SCORING_CONFIG,
): boolean {
  if (scoring.lv1FallbackMode === 'always') return true;
  return !hasAnyBombCup(board) && !hasAnyLegalMerge(board);
}

/**
 * 檢查某杯是否剛好命中任一條尚未完成的精準訂單（供 UI 繪製防過階保護環）。
 */
export function doesCupMatchUnfinishedOrder(
  cup: CupEntity,
  orders: readonly OrderProgressState[],
): boolean {
  return orders.some(
    (o) => o.completedCount < o.requiredCount && o.kind === cup.kind && o.exactTier === cup.tier,
  );
}

/**
 * 驗證是否為合法免費拖曳合併：
 * 僅允許全盤同類且同階杯（tier < 4、非空格、非汙染、非冰殼），嚴禁拖進空格或異階／異類換位。
 */
export function validateMerge(
  board: BoardState,
  from: Coord,
  to: Coord,
): { ok: true } | { ok: false; reason: string } {
  if (
    !inBounds(from.row, from.col, board.rows, board.cols) ||
    !inBounds(to.row, to.col, board.rows, board.cols)
  ) {
    return { ok: false, reason: '超出盤面範圍' };
  }
  if (from.row === to.row && from.col === to.col) {
    return { ok: false, reason: '來源與目標不可為同一格' };
  }
  const src = board.grid[from.row][from.col];
  const dst = board.grid[to.row][to.col];
  if (!src) {
    return { ok: false, reason: '空格不可拖曳' };
  }
  if (!dst) {
    return { ok: false, reason: '禁止拖進空格（僅限同類同階合併）' };
  }
  if (src.iceLayers > 0 || dst.iceLayers > 0) {
    return { ok: false, reason: '冰封杯不可拖曳合併，請用炸彈波及破冰' };
  }
  if (src.corruptionCountdown !== null || dst.corruptionCountdown !== null) {
    return { ok: false, reason: '汙染／鎖盤杯不可拖曳合併，請用炸彈引爆清除' };
  }
  if (src.kind !== dst.kind) {
    return { ok: false, reason: '禁止不同口味互換（僅限同類同階合併）' };
  }
  if (src.tier !== dst.tier) {
    return { ok: false, reason: '禁止不同階互換（僅限同類同階合併）' };
  }
  if (src.tier >= 4) {
    return { ok: false, reason: '已達最高階 Lv.4，無法再合併' };
  }
  return { ok: true };
}

export function hasAnyLegalMerge(board: BoardState): boolean {
  const counts = new Map<string, number>();
  for (let r = 0; r < board.rows; r++) {
    for (let c = 0; c < board.cols; c++) {
      const cup = board.grid[r][c];
      if (!cup || cup.tier >= 4 || cup.corruptionCountdown !== null || cup.iceLayers > 0) continue;
      const key = `${cup.kind}:${cup.tier}`;
      const next = (counts.get(key) ?? 0) + 1;
      if (next >= 2) return true;
      counts.set(key, next);
    }
  }
  return false;
}

function injectCorruptions(
  board: BoardState,
  prng: PrngState,
  count: number,
  initialCountdown: number,
): { board: BoardState; prng: PrngState; injected: Coord[] } {
  const nextGrid = board.grid.map((row) => [...row]);
  let curPrng = prng;
  const injected: Coord[] = [];

  for (let i = 0; i < count; i++) {
    const lv1Pool: Coord[] = [];
    const fallbackPool: Coord[] = [];
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cup = nextGrid[r][c];
        if (!cup || cup.corruptionCountdown !== null || cup.iceLayers > 0) continue;
        if (cup.tier === 1) {
          lv1Pool.push({ row: r, col: c });
        } else {
          fallbackPool.push({ row: r, col: c });
        }
      }
    }

    const pool = lv1Pool.length > 0 ? lv1Pool : fallbackPool;
    if (pool.length === 0) break;

    const picked = nextInt(curPrng, 0, pool.length - 1);
    curPrng = picked.nextPrng;
    const target = pool[picked.value];
    const oldCup = nextGrid[target.row][target.col]!;
    nextGrid[target.row][target.col] = {
      ...oldCup,
      corruptionCountdown: initialCountdown,
    };
    injected.push(target);
  }

  return {
    board: { rows: board.rows, cols: board.cols, grid: nextGrid },
    prng: curPrng,
    injected,
  };
}

function advanceBossCorruption(
  board: BoardState,
  prng: PrngState,
  completedTurnNumber: number,
  stageId: StageId,
): { board: BoardState; prng: PrngState; event: EndOfTurnCorruptionEvent | null } {
  const cfg = STAGE_CONFIGS[stageId].corruption;
  if (!cfg.enabled) {
    return { board, prng, event: null };
  }

  const nextGrid = board.grid.map((row) => [...row]);
  let curPrng = prng;
  const tickedCoords: Coord[] = [];
  const eruptedSludgeCoords: Coord[] = [];
  const spreadCoords: Coord[] = [];

  for (let r = 0; r < board.rows; r++) {
    for (let c = 0; c < board.cols; c++) {
      const cup = nextGrid[r][c];
      if (!cup || cup.corruptionCountdown === null || cup.corruptionCountdown <= 0) continue;
      const nextCountdown = cup.corruptionCountdown - 1;
      nextGrid[r][c] = { ...cup, corruptionCountdown: nextCountdown };
      tickedCoords.push({ row: r, col: c });
      if (nextCountdown === 0) {
        eruptedSludgeCoords.push({ row: r, col: c });
      }
    }
  }

  const dirs: readonly [number, number][] = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (const erupted of eruptedSludgeCoords) {
    for (let s = 0; s < cfg.spreadCountOnZero; s++) {
      const candidates: Coord[] = [];
      for (const [dr, dc] of dirs) {
        const nr = erupted.row + dr;
        const nc = erupted.col + dc;
        if (!inBounds(nr, nc, board.rows, board.cols)) continue;
        const neighbor = nextGrid[nr][nc];
        if (neighbor && neighbor.corruptionCountdown === null && neighbor.iceLayers === 0) {
          candidates.push({ row: nr, col: nc });
        }
      }
      if (candidates.length === 0) break;
      const picked = nextInt(curPrng, 0, candidates.length - 1);
      curPrng = picked.nextPrng;
      const spreadTarget = candidates[picked.value];
      const oldCup = nextGrid[spreadTarget.row][spreadTarget.col]!;
      nextGrid[spreadTarget.row][spreadTarget.col] = {
        ...oldCup,
        corruptionCountdown: cfg.initialCountdown,
      };
      spreadCoords.push(spreadTarget);
    }
  }

  let updatedBoard: BoardState = { rows: board.rows, cols: board.cols, grid: nextGrid };
  let newlyInjectedCoords: Coord[] = [];

  if (cfg.spawnIntervalTurns > 0 && completedTurnNumber % cfg.spawnIntervalTurns === 0) {
    const injected = injectCorruptions(
      updatedBoard,
      curPrng,
      cfg.spawnCount,
      cfg.initialCountdown,
    );
    updatedBoard = injected.board;
    curPrng = injected.prng;
    newlyInjectedCoords = injected.injected;
  }

  return {
    board: updatedBoard,
    prng: curPrng,
    event: {
      tickedCoords,
      eruptedSludgeCoords,
      spreadCoords,
      newlyInjectedCoords,
    },
  };
}

function buildStats(
  activeBlastScore: number,
  cascadeScore: number,
  prev: Partial<ScoreBreakdownStats> = {},
): ScoreBreakdownStats {
  const totalScore = activeBlastScore + cascadeScore;
  const activeShareRatio = totalScore > 0 ? activeBlastScore / totalScore : 0;
  const cascadeShareRatio = totalScore > 0 ? cascadeScore / totalScore : 0;
  return {
    totalScore,
    activeBlastScore,
    cascadeScore,
    activeShareRatio,
    cascadeShareRatio,
    chainDetonationCount: prev.chainDetonationCount ?? 0,
    fullSolidTriggerCount: prev.fullSolidTriggerCount ?? 0,
    corruptionCounterCount: prev.corruptionCounterCount ?? 0,
    fallbackClearCount: prev.fallbackClearCount ?? 0,
    totalMergesUsed: prev.totalMergesUsed ?? 0,
    assistantUsesCount: prev.assistantUsesCount ?? 0,
  };
}

function evaluateOutcomeAndDeficit(
  stageId: StageId,
  board: BoardState,
  turnsLeft: number,
  targetScore: number,
  totalScore: number,
  orders: readonly OrderProgressState[],
  bossShield: BossShieldState | null,
): { outcome: StageOutcome; deficit: DeficitSummary | null } {
  const unfinishedOrders = orders
    .filter((o) => o.completedCount < o.requiredCount)
    .map((o) => ({
      id: o.id,
      label: o.label,
      remaining: o.requiredCount - o.completedCount,
    }));

  const scoreShortfall = Math.max(0, targetScore - totalScore);
  const remainingBossShield = bossShield ? Math.max(0, bossShield.remainingShield) : 0;

  if (scoreShortfall === 0 && unfinishedOrders.length === 0 && remainingBossShield === 0) {
    return { outcome: 'VICTORY', deficit: null };
  }

  const corruptionCfg = STAGE_CONFIGS[stageId].corruption;
  let sludgeCount = 0;
  const totalCells = board.rows * board.cols;
  if (corruptionCfg.enabled) {
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cup = board.grid[r][c];
        if (cup && cup.corruptionCountdown === 0) sludgeCount += 1;
      }
    }
  }
  const lockedBySludge =
    corruptionCfg.enabled &&
    sludgeCount / totalCells >= corruptionCfg.lockFailRatio &&
    !hasAnyBombCup(board) &&
    !hasAnyLegalMerge(board);

  if (turnsLeft <= 0 || lockedBySludge) {
    const parts: string[] = [];
    if (lockedBySludge) {
      parts.push('汙染擴散鎖盤');
    }
    if (scoreShortfall > 0) {
      parts.push(`差 ${scoreShortfall} 分`);
    }
    if (remainingBossShield > 0) {
      parts.push(`尚餘 ${remainingBossShield} 層護盾未破`);
    }
    for (const u of unfinishedOrders) {
      parts.push(`缺 ${u.remaining} 杯 ${u.label}`);
    }
    return {
      outcome: 'DEFEAT',
      deficit: {
        scoreShortfall,
        unfinishedOrders,
        remainingBossShield,
        lockedBySludge,
        headline: parts.join('／') || '未達過關目標',
      },
    };
  }

  return { outcome: 'PLAYING', deficit: null };
}

export function buildBlastContextFromState(
  state: StageRunState,
  scoring: ScoringFormulaConfig = SCORING_CONFIG,
): BlastEvaluationContext {
  const stage = STAGE_CONFIGS[state.stageId];
  return {
    equippedJokers: state.equippedJokers,
    armedAssistantBuff: state.armedAssistantBuff,
    activeDraftOptionId: state.activeDraftOptionId,
    armedDraftBaseAdd: state.armedDraftBaseAdd,
    disableNextFullSolidBonus: state.disableNextFullSolidBonus,
    mergesThisTurn: state.mergesThisTurn,
    turnsLeftBeforeDetonate: state.turnsLeft,
    ripeOnlyForCounterBonus:
      stage.modifiers.ripeOnlyForCounterBonus || scoring.ripeOnlyForCounterBonus,
    bossShield: state.bossShield,
    nextCupSeq: state.nextCupSeq,
  };
}

function recomputePreviewIfSelected(
  state: StageRunState,
  scoring: ScoringFormulaConfig,
): StageRunState {
  if (!state.selectedCoord || state.outcome !== 'PLAYING') {
    return { ...state, preview: null };
  }
  const cup = state.board.grid[state.selectedCoord.row]?.[state.selectedCoord.col] ?? null;
  if (!cup || cup.iceLayers > 0) {
    return { ...state, selectedCoord: null, preview: null };
  }
  const fallbackAllowed = isSoftlockFallbackAvailable(state.board, scoring);
  if (cup.tier === 1 && !fallbackAllowed) {
    return { ...state, selectedCoord: null, preview: null };
  }
  const evaluated = evaluateBlast(
    state.board,
    state.selectedCoord,
    state.captainId,
    state.orders,
    cup.tier === 1,
    scoring,
    buildBlastContextFromState(state, scoring),
  );
  return {
    ...state,
    preview: evaluated ? evaluated.preview : null,
  };
}

/**
 * 建立一局全新關卡（無教學彈窗、1 秒直達滿盤）。
 */
export function createStageRun(options: CreateStageRunOptions = {}): StageRunState {
  const stageId: StageId = options.stageId ?? 'stage_1_order';
  const captainId: CaptainId = options.captainId ?? 'bobo';
  const assistantId: AssistantId = resolveValidAssistantId(captainId, options.assistantId);
  const equippedJokers = normalizeEquippedJokers(
    options.equippedJokers ?? DEFAULT_EQUIPPED_JOKERS,
  );
  const stage = STAGE_CONFIGS[stageId];
  const boardSize: BoardSizePreset = options.boardSize ?? stage.defaultBoardSize;
  const flavorCount: FlavorCountPreset =
    options.flavorCount ?? (boardSize === 6 ? 4 : stage.defaultFlavorCount);
  const seed = options.seed ?? `${DEFAULT_SEED_BASE}:${stageId}:${boardSize}:f${flavorCount}`;
  const scoring = options.scoring ?? SCORING_CONFIG;
  const activeKinds = getActiveCupKinds(flavorCount);

  const initPrng = createPrng(seed);
  const created = createInitialBoard(
    boardSize,
    boardSize,
    initPrng,
    stage.flavorWeights,
    activeKinds,
  );

  let board = created.board;
  let prng = created.prng;

  if (stage.modifiers.initialIceCount > 0) {
    const iced = injectInitialIce(board, prng, stage.modifiers.initialIceCount);
    board = iced.board;
    prng = iced.prng;
  }

  if (stage.corruption.enabled && stage.corruption.spawnCount > 0) {
    const injected = injectCorruptions(
      board,
      prng,
      stage.corruption.spawnCount,
      stage.corruption.initialCountdown,
    );
    board = injected.board;
    prng = injected.prng;
  }

  const orders: OrderProgressState[] = stage.orders.map((o) => ({
    ...o,
    completedCount: 0,
  }));

  const bossShield: BossShieldState | null =
    stage.modifiers.bossShieldMax > 0
      ? {
          maxShield: stage.modifiers.bossShieldMax,
          remainingShield: stage.modifiers.bossShieldMax,
          breaksTriggered: 0,
        }
      : null;

  return {
    stageId,
    captainId,
    assistantId,
    assistantChargesLeft: 1,
    armedAssistantBuff: null,
    equippedJokers,
    boardSize,
    flavorCount,
    board,
    prng,
    nextCupSeq: created.nextCupSeq,
    turnIndex: 0,
    turnsLeft: stage.maxTurns,
    maxTurns: stage.maxTurns,
    targetScore: stage.targetScore,
    orders,
    bossShield,
    mergesThisTurn: 0,
    activeDraftOptionId: null,
    armedDraftBaseAdd: 0,
    disableNextFullSolidBonus: false,
    pendingDraftChoices: null,
    midStageDraftResolved: false,
    selectedCoord: null,
    preview: null,
    isSoftlockFallbackActive: isSoftlockFallbackAvailable(board, scoring),
    stats: buildStats(0, 0),
    outcome: 'PLAYING',
    deficit: null,
    lastResolution: null,
    lastAssistantEvent: null,
    lastError: null,
  };
}

/**
 * 裸測專用 Debug 工具：將盤面清空至僅剩 3/4 顆互異口味的 Lv.1 杯（0 炸彈、0 合法合併），
 * 立刻進入軟鎖保底狀態以便驗證「點選 Lv.1 單格清除 → 重力補滿全盤」。
 */
export function debugForceLv1SoftlockBoard(
  state: StageRunState,
  scoring: ScoringFormulaConfig = SCORING_CONFIG,
): StageRunState {
  const { rows, cols } = state.board;
  const grid: BoardCell[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => null),
  );

  const midRow = Math.floor(rows / 2);
  let seq = state.nextCupSeq;
  const activeKinds = getActiveCupKinds(state.flavorCount);
  const startCol = Math.max(0, Math.floor((cols - activeKinds.length) / 2));

  for (let i = 0; i < activeKinds.length; i++) {
    seq += 1;
    grid[midRow][startCol + i] = {
      id: `cup_${seq}`,
      kind: activeKinds[i],
      tier: 1,
      corruptionCountdown: null,
      iceLayers: 0,
    };
  }

  const nextBoard: BoardState = { rows, cols, grid };
  return {
    ...state,
    board: nextBoard,
    nextCupSeq: seq,
    turnsLeft: Math.max(1, state.turnsLeft),
    pendingDraftChoices: null,
    outcome: 'PLAYING',
    deficit: null,
    selectedCoord: null,
    preview: null,
    isSoftlockFallbackActive: isSoftlockFallbackAvailable(nextBoard, scoring),
    lastError: `已觸發 Debug 軟鎖盤面：僅剩 ${activeKinds.length} 顆互異 Lv.1，請點擊任一 Lv.1 並按「出餐引爆」測試單格保底清除。`,
  };
}

/**
 * 純無頭核心狀態機 Reducer：處理全部合法玩家操作。
 */
export function dispatchV2Action(
  state: StageRunState,
  action: V2Action,
  scoring: ScoringFormulaConfig = SCORING_CONFIG,
): StageRunState {
  switch (action.type) {
    case 'CONFIGURE_LOADOUT': {
      const { loadout } = action;
      const targetStage = STAGE_CONFIGS[loadout.stageId];
      const validAssistant = resolveValidAssistantId(loadout.captainId, loadout.assistantId);
      return createStageRun({
        stageId: loadout.stageId,
        captainId: loadout.captainId,
        assistantId: validAssistant,
        equippedJokers: normalizeEquippedJokers(loadout.equippedJokers),
        boardSize: targetStage.defaultBoardSize,
        flavorCount: targetStage.defaultFlavorCount,
        seed: action.seed,
        scoring,
      });
    }

    case 'RESTART_STAGE': {
      return createStageRun({
        stageId: state.stageId,
        captainId: state.captainId,
        assistantId: state.assistantId,
        equippedJokers: state.equippedJokers,
        boardSize: state.boardSize,
        flavorCount: state.flavorCount,
        seed: action.seed ?? state.prng.seed,
        scoring,
      });
    }

    case 'SWITCH_STAGE': {
      const targetStage = STAGE_CONFIGS[action.stageId];
      return createStageRun({
        stageId: action.stageId,
        captainId: state.captainId,
        assistantId: state.assistantId,
        equippedJokers: state.equippedJokers,
        boardSize: targetStage.defaultBoardSize,
        flavorCount: targetStage.defaultFlavorCount,
        seed: action.seed,
        scoring,
      });
    }

    case 'SET_BOARD_SIZE': {
      return createStageRun({
        stageId: state.stageId,
        captainId: state.captainId,
        assistantId: state.assistantId,
        equippedJokers: state.equippedJokers,
        boardSize: action.size,
        flavorCount: action.size === 6 ? 4 : 3,
        seed: action.seed ?? `${state.stageId}:${action.size}:${state.prng.calls + 1}`,
        scoring,
      });
    }

    case 'SWITCH_CAPTAIN': {
      if (action.captainId === state.captainId) return state;
      const nextAssistant = resolveValidAssistantId(action.captainId, state.assistantId);
      const switched: StageRunState = {
        ...state,
        captainId: action.captainId,
        assistantId: nextAssistant,
        lastError: null,
      };
      return recomputePreviewIfSelected(switched, scoring);
    }

    case 'CLEAR_SELECTION': {
      return {
        ...state,
        selectedCoord: null,
        preview: null,
        lastError: null,
      };
    }

    case 'PICK_DRAFT_OPTION': {
      if (state.outcome !== 'PLAYING') {
        return { ...state, lastError: '本局已結束，無法選擇中段增益' };
      }
      if (!state.pendingDraftChoices || state.pendingDraftChoices.length === 0) {
        return { ...state, lastError: '目前無待選之中段 3 選 1' };
      }
      const validChoice = state.pendingDraftChoices.find((c) => c.id === action.optionId);
      if (!validChoice) {
        return { ...state, lastError: '所選項目不在本次 3 選 1 清單中' };
      }

      const stage = STAGE_CONFIGS[state.stageId];
      const activeKinds = getActiveCupKinds(state.flavorCount);
      const applied = applyMidStageDraftOption({
        optionId: action.optionId,
        board: state.board,
        prng: state.prng,
        nextCupSeq: state.nextCupSeq,
        assistantChargesLeft: state.assistantChargesLeft,
        armedDraftBaseAdd: state.armedDraftBaseAdd,
        disableNextFullSolidBonus: state.disableNextFullSolidBonus,
        flavorWeights: stage.flavorWeights,
        activeKinds,
      });

      const nextState: StageRunState = {
        ...state,
        board: applied.board,
        prng: applied.prng,
        nextCupSeq: applied.nextCupSeq,
        assistantChargesLeft: applied.assistantChargesLeft,
        armedDraftBaseAdd: applied.armedDraftBaseAdd,
        disableNextFullSolidBonus: applied.disableNextFullSolidBonus,
        activeDraftOptionId: applied.persistentOptionId ?? state.activeDraftOptionId,
        pendingDraftChoices: null,
        midStageDraftResolved: true,
        isSoftlockFallbackActive: isSoftlockFallbackAvailable(applied.board, scoring),
        lastError: null,
      };
      return recomputePreviewIfSelected(nextState, scoring);
    }

    case 'USE_ASSISTANT_SKILL': {
      if (state.outcome !== 'PLAYING') {
        return { ...state, lastError: '本局已結束，請按 1 秒重開' };
      }
      if (state.pendingDraftChoices !== null) {
        return { ...state, lastError: '請先完成中段 3 選 1，再發動副手主動技' };
      }
      if (state.assistantChargesLeft <= 0) {
        return { ...state, lastError: '本關副手主動技已用畢' };
      }
      if (state.assistantId === state.captainId) {
        return { ...state, lastError: '副手不可與隊長同人' };
      }

      const stage = STAGE_CONFIGS[state.stageId];
      const activeKinds = getActiveCupKinds(state.flavorCount);
      const exec = executeAssistantSkill({
        assistantId: state.assistantId,
        board: state.board,
        prng: state.prng,
        nextCupSeq: state.nextCupSeq,
        armedAssistantBuff: state.armedAssistantBuff,
        flavorWeights: stage.flavorWeights,
        activeKinds,
      });

      if (!exec.ok) {
        return { ...state, lastError: exec.reason };
      }

      const updated: StageRunState = {
        ...state,
        board: exec.board,
        prng: exec.prng,
        nextCupSeq: exec.nextCupSeq,
        assistantChargesLeft: Math.max(0, state.assistantChargesLeft - 1),
        armedAssistantBuff: exec.armedAssistantBuff,
        isSoftlockFallbackActive: isSoftlockFallbackAvailable(exec.board, scoring),
        stats: {
          ...state.stats,
          assistantUsesCount: state.stats.assistantUsesCount + 1,
        },
        lastAssistantEvent: exec.event,
        lastError: null,
      };

      return recomputePreviewIfSelected(updated, scoring);
    }

    case 'MERGE': {
      if (state.outcome !== 'PLAYING') {
        return { ...state, lastError: '本局已結束，請按 1 秒重開' };
      }
      if (state.pendingDraftChoices !== null) {
        return { ...state, lastError: '請先完成中段 3 選 1，再進行合併' };
      }
      const check = validateMerge(state.board, action.from, action.to);
      if (!check.ok) {
        return { ...state, lastError: check.reason };
      }

      const nextGrid = state.board.grid.map((row) => [...row]);
      const targetCup = nextGrid[action.to.row][action.to.col]!;
      const nextTier = (targetCup.tier + 1) as CupTier;
      const nextSeq = state.nextCupSeq + 1;

      nextGrid[action.to.row][action.to.col] = {
        id: `cup_${nextSeq}`,
        kind: targetCup.kind,
        tier: nextTier,
        corruptionCountdown: null,
        iceLayers: 0,
      };
      nextGrid[action.from.row][action.from.col] = null;

      const nextBoard: BoardState = {
        rows: state.board.rows,
        cols: state.board.cols,
        grid: nextGrid,
      };

      return {
        ...state,
        board: nextBoard,
        nextCupSeq: nextSeq,
        mergesThisTurn: state.mergesThisTurn + 1,
        selectedCoord: null,
        preview: null,
        isSoftlockFallbackActive: isSoftlockFallbackAvailable(nextBoard, scoring),
        stats: {
          ...state.stats,
          totalMergesUsed: state.stats.totalMergesUsed + 1,
        },
        lastAssistantEvent: null,
        lastError: null,
      };
    }

    case 'SELECT_TARGET': {
      if (state.outcome !== 'PLAYING') {
        return { ...state, lastError: '本局已結束，請按 1 秒重開' };
      }
      if (!inBounds(action.target.row, action.target.col, state.board.rows, state.board.cols)) {
        return { ...state, lastError: '點擊超出盤面' };
      }
      const cup = state.board.grid[action.target.row][action.target.col];
      if (!cup) {
        return {
          ...state,
          selectedCoord: null,
          preview: null,
          lastError: '空格無法引爆，請先拖曳合併出 Lv.2+ 炸彈杯',
        };
      }
      if (cup.iceLayers > 0) {
        return {
          ...state,
          selectedCoord: null,
          preview: null,
          lastError: '冰封杯不可直接引爆，請以相鄰炸彈波及破冰',
        };
      }

      const fallbackAllowed = isSoftlockFallbackAvailable(state.board, scoring);
      if (cup.tier === 1 && !fallbackAllowed) {
        const hasBomb = hasAnyBombCup(state.board);
        return {
          ...state,
          lastError: hasBomb
            ? '盤面仍有 Lv.2+ 炸彈杯，請點選高階杯預覽，或先合併再鎖定'
            : '尚有同口味同階杯可合併，請先拖曳同口味同階杯合併造出 Lv.2+ 炸彈杯',
        };
      }

      const isFallback = cup.tier === 1;
      const evaluated = evaluateBlast(
        state.board,
        action.target,
        state.captainId,
        state.orders,
        isFallback,
        scoring,
        buildBlastContextFromState(state, scoring),
      );
      if (!evaluated) {
        return { ...state, lastError: '無法鎖定此格位' };
      }

      return {
        ...state,
        selectedCoord: action.target,
        preview: evaluated.preview,
        isSoftlockFallbackActive: fallbackAllowed,
        lastError: null,
      };
    }

    case 'DETONATE_SELECTED': {
      if (state.outcome !== 'PLAYING') {
        return { ...state, lastError: '本局已結束，請按 1 秒重開' };
      }
      if (state.pendingDraftChoices !== null) {
        return { ...state, lastError: '請先完成中段 3 選 1，再進行出餐引爆' };
      }
      if (!state.selectedCoord || !state.preview) {
        return {
          ...state,
          lastError: '請先點擊鎖定一顆炸彈杯（嚴禁未鎖定引爆）',
        };
      }

      const originCup = state.board.grid[state.selectedCoord.row][state.selectedCoord.col];
      if (!originCup || originCup.iceLayers > 0) {
        return {
          ...state,
          selectedCoord: null,
          preview: null,
          lastError: '鎖定目標已不可引爆，請重新選擇',
        };
      }

      const isFallback = originCup.tier === 1;
      const evaluated = evaluateBlast(
        state.board,
        state.selectedCoord,
        state.captainId,
        state.orders,
        isFallback,
        scoring,
        buildBlastContextFromState(state, scoring),
      );
      if (!evaluated) {
        return { ...state, lastError: '目標無法引爆' };
      }

      const { wave: blastWave } = evaluated;
      const stage = STAGE_CONFIGS[state.stageId];

      // 1. 套用精準訂單與 Boss 雙核破盾進度
      const nextOrders: OrderProgressState[] = state.orders.map((order) => {
        const delta = blastWave.orderDeltas[order.id] ?? 0;
        if (delta <= 0) return order;
        return {
          ...order,
          completedCount: Math.min(order.requiredCount, order.completedCount + delta),
        };
      });

      const nextBossShield: BossShieldState | null = state.bossShield
        ? {
            maxShield: state.bossShield.maxShield,
            remainingShield: Math.max(
              0,
              state.bossShield.remainingShield - blastWave.bossShieldDamage,
            ),
            breaksTriggered:
              state.bossShield.breaksTriggered + (blastWave.bossShieldDamage > 0 ? 1 : 0),
          }
        : null;

      // 2. 清除爆炸格位＋裂冰降層＋米米保溫留底
      const boardAfterBlast = applyBlastClearToBoard(state.board, blastWave);
      const seqAfterBlast = blastWave.mimiResidualSpawn
        ? state.nextCupSeq + 1
        : state.nextCupSeq;

      // 3. 重力掉落補滿（含第 4 關浮空炮台繞行）＋ Lv.1 3+ 天降連消迴圈
      const activeKinds = getActiveCupKinds(state.flavorCount);
      const dropAndCascade = resolveDropAndCascades(
        boardAfterBlast,
        state.prng,
        seqAfterBlast,
        stage.flavorWeights,
        activeKinds,
        scoring,
        isFallback ? scoring.fallbackCascadeScoreCap : null,
        { floatingBombs: stage.modifiers.floatingBombs },
      );

      const nextTurnNumber = state.turnIndex + 1;
      const nextTurnsLeft = Math.max(0, state.turnsLeft - 1);

      const activeBlastScoreDelta = blastWave.breakdown.totalBlastScore;
      const cascadeScoreDelta = dropAndCascade.totalCascadeScore;
      const nextActiveScore = state.stats.activeBlastScore + activeBlastScoreDelta;
      const nextCascadeScore = state.stats.cascadeScore + cascadeScoreDelta;

      const nextStats = buildStats(nextActiveScore, nextCascadeScore, {
        chainDetonationCount:
          state.stats.chainDetonationCount + (blastWave.breakdown.chainCount > 0 ? 1 : 0),
        fullSolidTriggerCount:
          state.stats.fullSolidTriggerCount +
          (blastWave.breakdown.fullSolidBonusApplied ? 1 : 0),
        corruptionCounterCount:
          state.stats.corruptionCounterCount + blastWave.breakdown.corruptionCounterCells,
        fallbackClearCount: state.stats.fallbackClearCount + (isFallback ? 1 : 0),
        totalMergesUsed: state.stats.totalMergesUsed,
        assistantUsesCount: state.stats.assistantUsesCount,
      });

      const preCorruptionOutcome = evaluateOutcomeAndDeficit(
        state.stageId,
        dropAndCascade.board,
        nextTurnsLeft,
        state.targetScore,
        nextStats.totalScore,
        nextOrders,
        nextBossShield,
      );

      let finalBoard = dropAndCascade.board;
      let finalPrng = dropAndCascade.prng;
      let endOfTurnCorruption: EndOfTurnCorruptionEvent | null = null;
      let finalOutcome = preCorruptionOutcome.outcome;
      let finalDeficit = preCorruptionOutcome.deficit;

      if (preCorruptionOutcome.outcome === 'PLAYING') {
        const corruptionStep = advanceBossCorruption(
          finalBoard,
          finalPrng,
          nextTurnNumber,
          state.stageId,
        );
        finalBoard = corruptionStep.board;
        finalPrng = corruptionStep.prng;
        endOfTurnCorruption = corruptionStep.event;

        const postCorruptionOutcome = evaluateOutcomeAndDeficit(
          state.stageId,
          finalBoard,
          nextTurnsLeft,
          state.targetScore,
          nextStats.totalScore,
          nextOrders,
          nextBossShield,
        );
        finalOutcome = postCorruptionOutcome.outcome;
        finalDeficit = postCorruptionOutcome.deficit;
      }

      // 第 2～5 關第 2 回合末固定觸發中段三軸 3 選 1（若已過關／失敗則直接結算不彈出）
      let pendingDraftChoices: readonly MidStageDraftChoice[] | null = null;
      if (
        finalOutcome === 'PLAYING' &&
        stage.modifiers.enableMidStageDraft &&
        !state.midStageDraftResolved &&
        nextTurnNumber === 2
      ) {
        const drawn = drawMidStageDraftChoices(finalPrng);
        pendingDraftChoices = drawn.choices;
        finalPrng = drawn.nextPrng;
      }

      const rawPlaybackMs =
        blastWave.suggestedDurationMs +
        dropAndCascade.initialDrop.suggestedDurationMs +
        dropAndCascade.cascadeWaves.reduce((sum, cw) => sum + cw.suggestedDurationMs, 0);

      const resolution: TurnResolution = {
        turnNumber: nextTurnNumber,
        blastWave,
        initialDrop: dropAndCascade.initialDrop,
        cascadeWaves: dropAndCascade.cascadeWaves,
        endOfTurnCorruption,
        activeBlastScoreDelta,
        cascadeScoreDelta,
        totalTurnScoreDelta: activeBlastScoreDelta + cascadeScoreDelta,
        estimatedTotalPlaybackMs: Math.min(PLAYBACK_BUDGET_MS.maxTotalMs, rawPlaybackMs),
      };

      return {
        ...state,
        board: finalBoard,
        prng: finalPrng,
        nextCupSeq: dropAndCascade.nextCupSeq,
        turnIndex: nextTurnNumber,
        turnsLeft: nextTurnsLeft,
        orders: nextOrders,
        bossShield: nextBossShield,
        armedAssistantBuff: null,
        armedDraftBaseAdd: 0,
        disableNextFullSolidBonus: false,
        mergesThisTurn: 0,
        pendingDraftChoices,
        selectedCoord: null,
        preview: null,
        isSoftlockFallbackActive: isSoftlockFallbackAvailable(finalBoard, scoring),
        stats: nextStats,
        outcome: finalOutcome,
        deficit: finalDeficit,
        lastResolution: resolution,
        lastAssistantEvent: null,
        lastError: null,
      };
    }
  }
}
