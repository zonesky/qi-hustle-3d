/**
 * src/engine-v2/engine.ts
 * 無頭核心狀態機主入口：建局、嚴格同類同階合併、鎖定預覽、實體引爆結算、
 * Boss 汙染倒數與擴散、勝負差額摘要與 Debug 軟鎖構造輔助。
 */

import { applyBlastClearToBoard, evaluateBlast } from './blast';
import { inBounds } from './footprints';
import { resolveDropAndCascades } from './gravityCascade';
import { createPrng, nextInt, pickWeighted } from './prng';
import {
  PLAYBACK_BUDGET_MS,
  SCORING_CONFIG,
  STAGE_CONFIGS,
  getActiveCupKinds,
} from './stageConfig';
import type {
  BoardCell,
  BoardSizePreset,
  BoardState,
  CaptainId,
  Coord,
  CupEntity,
  CupKind,
  CupTier,
  DeficitSummary,
  EndOfTurnCorruptionEvent,
  FlavorCountPreset,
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
      // 開局避開立即形成 3 連的口味，保持盤面乾淨且具備充足配對可合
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
      };
    }
  }

  return {
    board: { rows, cols, grid },
    prng: curPrng,
    nextCupSeq: seq,
  };
}

export function hasAnyBombCup(board: BoardState): boolean {
  for (let r = 0; r < board.rows; r++) {
    for (let c = 0; c < board.cols; c++) {
      const cup = board.grid[r][c];
      if (cup && cup.tier >= 2) return true;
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
 * 僅允許全盤同類且同階杯（tier < 4、非空格、非汙染），嚴禁拖進空格或異階／異類換位。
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
      if (!cup || cup.tier >= 4 || cup.corruptionCountdown !== null) continue;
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
        if (!cup || cup.corruptionCountdown !== null) continue;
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

  // 1. 推進既有倒數（汙2 -> 汙1；汙1 -> 0 爆發鎖盤並擴散）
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

  // 2. 剛歸 0 爆發的格位向正交鄰格擴散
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
        if (neighbor && neighbor.corruptionCountdown === null) {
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

  // 3. 每隔 spawnIntervalTurns 回合投放新一波汙染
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
  };
}

function evaluateOutcomeAndDeficit(
  stageId: StageId,
  board: BoardState,
  turnsLeft: number,
  targetScore: number,
  totalScore: number,
  orders: readonly OrderProgressState[],
): { outcome: StageOutcome; deficit: DeficitSummary | null } {
  const unfinishedOrders = orders
    .filter((o) => o.completedCount < o.requiredCount)
    .map((o) => ({
      id: o.id,
      label: o.label,
      remaining: o.requiredCount - o.completedCount,
    }));

  const scoreShortfall = Math.max(0, targetScore - totalScore);
  if (scoreShortfall === 0 && unfinishedOrders.length === 0) {
    return { outcome: 'VICTORY', deficit: null };
  }

  // 檢查 Boss 焦糊鎖盤強制敗北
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
    for (const u of unfinishedOrders) {
      parts.push(`缺 ${u.remaining} 杯 ${u.label}`);
    }
    return {
      outcome: 'DEFEAT',
      deficit: {
        scoreShortfall,
        unfinishedOrders,
        lockedBySludge,
        headline: parts.join('／') || '未達過關目標',
      },
    };
  }

  return { outcome: 'PLAYING', deficit: null };
}

/**
 * 建立一局全新測試關卡（無教學彈窗、1 秒直達滿盤）。
 */
export function createStageRun(options: CreateStageRunOptions = {}): StageRunState {
  const stageId: StageId = options.stageId ?? 'stage_1_order';
  const captainId: CaptainId = options.captainId ?? 'bobo';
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

  // Boss 關開局即投放首批汙染（汙2），讓玩家第 1 回合就面臨「立刻清 vs 硬扛組連環」抉擇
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

  return {
    stageId,
    captainId,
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
    selectedCoord: null,
    preview: null,
    isSoftlockFallbackActive: isSoftlockFallbackAvailable(board, scoring),
    stats: buildStats(0, 0),
    outcome: 'PLAYING',
    deficit: null,
    lastResolution: null,
    lastError: null,
  };
}

/**
 * 裸測專用 Debug 工具：將盤面清空至僅剩 3 顆互異口味的 Lv.1 杯（0 炸彈、0 合法合併），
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
    };
  }

  const nextBoard: BoardState = { rows, cols, grid };
  return {
    ...state,
    board: nextBoard,
    nextCupSeq: seq,
    turnsLeft: Math.max(1, state.turnsLeft),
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
    case 'RESTART_STAGE': {
      return createStageRun({
        stageId: state.stageId,
        captainId: state.captainId,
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
        boardSize: action.size,
        flavorCount: action.size === 6 ? 4 : 3,
        seed: action.seed ?? `${state.stageId}:${action.size}:${state.prng.calls + 1}`,
        scoring,
      });
    }

    case 'SWITCH_CAPTAIN': {
      if (action.captainId === state.captainId) return state;
      let nextPreview = state.preview;
      if (state.selectedCoord && state.outcome === 'PLAYING') {
        const cup = state.board.grid[state.selectedCoord.row]?.[state.selectedCoord.col] ?? null;
        if (cup) {
          const isFallback = cup.tier === 1;
          const evaluated = evaluateBlast(
            state.board,
            state.selectedCoord,
            action.captainId,
            state.orders,
            isFallback,
            scoring,
          );
          nextPreview = evaluated ? evaluated.preview : null;
        }
      }
      return {
        ...state,
        captainId: action.captainId,
        preview: nextPreview,
        lastError: null,
      };
    }

    case 'CLEAR_SELECTION': {
      return {
        ...state,
        selectedCoord: null,
        preview: null,
        lastError: null,
      };
    }

    case 'MERGE': {
      if (state.outcome !== 'PLAYING') {
        return { ...state, lastError: '本局已結束，請按 1 秒重開' };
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
      };
      // 合併後來源格暫留空格不即時補料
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
        // 合法合併後自動取消先前鎖定，避免誤炸
        selectedCoord: null,
        preview: null,
        isSoftlockFallbackActive: isSoftlockFallbackAvailable(nextBoard, scoring),
        stats: {
          ...state.stats,
          totalMergesUsed: state.stats.totalMergesUsed + 1,
        },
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
      if (!state.selectedCoord || !state.preview) {
        return {
          ...state,
          lastError: '請先點擊鎖定一顆炸彈杯（嚴禁未鎖定引爆）',
        };
      }

      const originCup = state.board.grid[state.selectedCoord.row][state.selectedCoord.col];
      if (!originCup) {
        return {
          ...state,
          selectedCoord: null,
          preview: null,
          lastError: '鎖定目標已不存在，請重新選擇',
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
      );
      if (!evaluated) {
        return { ...state, lastError: '目標無法引爆' };
      }

      const { wave: blastWave } = evaluated;
      const stage = STAGE_CONFIGS[state.stageId];

      // 1. 套用精準訂單進度（僅主動引爆推進，天降不罰不亂改）
      const nextOrders: OrderProgressState[] = state.orders.map((order) => {
        const delta = blastWave.orderDeltas[order.id] ?? 0;
        if (delta <= 0) return order;
        return {
          ...order,
          completedCount: Math.min(order.requiredCount, order.completedCount + delta),
        };
      });

      // 2. 清除爆炸格位
      const boardAfterBlast = applyBlastClearToBoard(state.board, blastWave);

      // 3. 重力掉落補滿 ＋ Lv.1 3+ 天降連消迴圈（保底回合套用天降封頂，杜絕洗盤白嫖）
      const activeKinds = getActiveCupKinds(state.flavorCount);
      const dropAndCascade = resolveDropAndCascades(
        boardAfterBlast,
        state.prng,
        state.nextCupSeq,
        stage.flavorWeights,
        activeKinds,
        scoring,
        isFallback ? scoring.fallbackCascadeScoreCap : null,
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
      });

      // 先檢查是否已立即達標勝利（若已勝利不需再投放新一波 Boss 汙染）
      const preCorruptionOutcome = evaluateOutcomeAndDeficit(
        state.stageId,
        dropAndCascade.board,
        nextTurnsLeft,
        state.targetScore,
        nextStats.totalScore,
        nextOrders,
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
        );
        finalOutcome = postCorruptionOutcome.outcome;
        finalDeficit = postCorruptionOutcome.deficit;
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
        selectedCoord: null,
        preview: null,
        isSoftlockFallbackActive: isSoftlockFallbackAvailable(finalBoard, scoring),
        stats: nextStats,
        outcome: finalOutcome,
        deficit: finalDeficit,
        lastResolution: resolution,
        lastError: null,
      };
    }
  }
}
