/**
 * src/engine-v2/drafts.ts
 * 第 2～5 關第 2 回合末固定觸發之中段「三軸異質 3 選 1」選項池與確定性抽取／套用器。
 * - 3 條獨立戰術軸各抽 1 張：構築條件增幅（conditional_payoff）／規則扭曲與風險博弈（rule_twist）／即時盤面操作干預（board_intervention）
 * - 嚴禁出現純無條件 +15%/+20% 數值疊加
 * - 軸 C 盤面升級具完整確定性保底（無同口味 Lv.1 -> 任選無障礙 Lv.1 -> 仍不足則補 armedDraftBaseAdd +100）
 */

import { nextInt, pickWeighted } from './prng';
import type {
  BoardState,
  Coord,
  CupKind,
  DraftAxis,
  DraftOptionId,
  IceLayerCount,
  MidStageDraftChoice,
  PrngState,
} from './types';

export const DRAFT_OPTIONS_CATALOG: readonly MidStageDraftChoice[] = [
  // ======================== 軸 A：構築條件增幅 ========================
  {
    id: 'draft_payoff_full_solid',
    axis: 'conditional_payoff',
    axisLabel: '構築增幅',
    name: '滿杯不浪費',
    summary: '剩餘回合每次滿格（0 空格）引爆，額外 BaseAdd +150。',
  },
  {
    id: 'draft_payoff_order_sniper',
    axis: 'conditional_payoff',
    axisLabel: '構築增幅',
    name: '精準叫號單',
    summary: '剩餘回合每命中 1 杯訂單或 Boss 臨界反殺，BaseAdd +120（上限 +240）。',
  },
  {
    id: 'draft_payoff_high_tier',
    axis: 'conditional_payoff',
    axisLabel: '構築增幅',
    name: '大杯加濃',
    summary: '剩餘回合以 Lv.3+ 主杯起爆時，BuildMult +0.40（受 3.50× 護欄約束）。',
  },

  // ======================== 軸 B：規則扭曲與風險博弈 ========================
  {
    id: 'draft_twist_refresh_assistant',
    axis: 'rule_twist',
    axisLabel: '風險博弈',
    name: '副手續杯支援',
    summary: '立刻重置副手主動技可用次數 +1，多拚一次關鍵救援或爆發。',
  },
  {
    id: 'draft_twist_chain_overclock',
    axis: 'rule_twist',
    axisLabel: '風險博弈',
    name: '連環急件',
    summary: '剩餘回合連環引爆 BuildMult +0.55；但非連環單發 BuildMult -0.15（下限 0.85×）。',
  },
  {
    id: 'draft_twist_greedy_sludge',
    axis: 'rule_twist',
    axisLabel: '風險博弈',
    name: '殘盤逆轉',
    summary: '剩餘回合命中障礙（冰／汙）或覆蓋含 >=2 空格時，BaseAdd +110 且 BuildMult +0.25。',
  },

  // ======================== 軸 C：即時盤面操作干預 ========================
  {
    id: 'draft_board_promote_lv2',
    axis: 'board_intervention',
    axisLabel: '盤面操作',
    name: '現搖引信升級',
    summary: '立刻將最靠中央的 1 顆無障礙 Lv.1 升階為 Lv.2 炸彈杯（零留空）。',
  },
  {
    id: 'draft_board_crack_cleanse',
    axis: 'board_intervention',
    axisLabel: '盤面操作',
    name: '全場破冰除穢',
    summary: '立刻將全盤冰殼削 1 層並淨化至多 2 格危急汙染（無障礙時改補滿空格並升 1 顆 Lv.2）。',
  },
  {
    id: 'draft_board_twin_bomb',
    axis: 'board_intervention',
    axisLabel: '盤面操作',
    name: '雙引信開火',
    summary: '立刻原地升階 2 顆無障礙 Lv.1 為 Lv.2 炸彈杯；代價為下 1 次引爆不吃滿格加權。',
  },
];

export const DRAFT_OPTION_BY_ID: Readonly<Record<DraftOptionId, MidStageDraftChoice>> =
  DRAFT_OPTIONS_CATALOG.reduce(
    (acc, opt) => {
      acc[opt.id] = opt;
      return acc;
    },
    {} as Record<DraftOptionId, MidStageDraftChoice>,
  );

const AXES_ORDER: readonly DraftAxis[] = [
  'conditional_payoff',
  'rule_twist',
  'board_intervention',
];

/**
 * 以確定性 PRNG 從三條獨立戰術軸各抽 1 張，產出三張異質選項。
 */
export function drawMidStageDraftChoices(prng: PrngState): {
  choices: readonly MidStageDraftChoice[];
  nextPrng: PrngState;
} {
  let curPrng = prng;
  const choices: MidStageDraftChoice[] = [];

  for (const axis of AXES_ORDER) {
    const pool = DRAFT_OPTIONS_CATALOG.filter((o) => o.axis === axis);
    const picked = nextInt(curPrng, 0, pool.length - 1);
    curPrng = picked.nextPrng;
    choices.push(pool[picked.value]);
  }

  return { choices, nextPrng: curPrng };
}

export interface ApplyDraftImmediateInput {
  readonly optionId: DraftOptionId;
  readonly board: BoardState;
  readonly prng: PrngState;
  readonly nextCupSeq: number;
  readonly assistantChargesLeft: number;
  readonly armedDraftBaseAdd: number;
  readonly disableNextFullSolidBonus: boolean;
  readonly flavorWeights: Readonly<Record<CupKind, number>>;
  readonly activeKinds: readonly CupKind[];
}

export interface ApplyDraftImmediateResult {
  readonly board: BoardState;
  readonly prng: PrngState;
  readonly nextCupSeq: number;
  readonly assistantChargesLeft: number;
  readonly armedDraftBaseAdd: number;
  readonly disableNextFullSolidBonus: boolean;
  readonly persistentOptionId: DraftOptionId | null;
}

function listCenterSortedPlainLv1(board: BoardState): Coord[] {
  const { rows, cols, grid } = board;
  const centerR = (rows - 1) / 2;
  const centerC = (cols - 1) / 2;
  const coords: Coord[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cup = grid[r][c];
      if (cup && cup.tier === 1 && cup.corruptionCountdown === null && cup.iceLayers === 0) {
        coords.push({ row: r, col: c });
      }
    }
  }
  coords.sort((a, b) => {
    const da = Math.abs(a.row - centerR) + Math.abs(a.col - centerC);
    const db = Math.abs(b.row - centerR) + Math.abs(b.col - centerC);
    if (Math.abs(da - db) > 1e-6) return da - db;
    return a.row !== b.row ? a.row - b.row : a.col - b.col;
  });
  return coords;
}

/**
 * 套用 3 選 1 的立即效果（軸 B 副手續杯與軸 C 即時盤面干預）並決定是否掛上剩餘回合常駐效果。
 */
export function applyMidStageDraftOption(
  input: ApplyDraftImmediateInput,
): ApplyDraftImmediateResult {
  const {
    optionId,
    board,
    prng,
    nextCupSeq,
    assistantChargesLeft,
    armedDraftBaseAdd,
    disableNextFullSolidBonus,
    flavorWeights,
    activeKinds,
  } = input;

  if (optionId === 'draft_twist_refresh_assistant') {
    return {
      board,
      prng,
      nextCupSeq,
      assistantChargesLeft: assistantChargesLeft + 1,
      armedDraftBaseAdd,
      disableNextFullSolidBonus,
      persistentOptionId: null,
    };
  }

  if (
    optionId === 'draft_payoff_full_solid' ||
    optionId === 'draft_payoff_order_sniper' ||
    optionId === 'draft_payoff_high_tier' ||
    optionId === 'draft_twist_chain_overclock' ||
    optionId === 'draft_twist_greedy_sludge'
  ) {
    return {
      board,
      prng,
      nextCupSeq,
      assistantChargesLeft,
      armedDraftBaseAdd,
      disableNextFullSolidBonus,
      persistentOptionId: optionId,
    };
  }

  // 軸 C：即時盤面干預
  const nextGrid = board.grid.map((row) => [...row]);
  let curPrng = prng;
  let seq = nextCupSeq;
  let nextArmedDraftBaseAdd = armedDraftBaseAdd;
  let nextDisableFullSolid = disableNextFullSolidBonus;

  if (optionId === 'draft_board_promote_lv2') {
    const candidates = listCenterSortedPlainLv1(board);
    if (candidates.length > 0) {
      const target = candidates[0];
      const oldCup = nextGrid[target.row][target.col]!;
      seq += 1;
      nextGrid[target.row][target.col] = {
        ...oldCup,
        id: `cup_${seq}`,
        tier: 2,
      };
    } else {
      // 確定性保底：場上無可升階無障礙 Lv.1 時改發 +100 BaseAdd
      nextArmedDraftBaseAdd += 100;
    }
    return {
      board: { rows: board.rows, cols: board.cols, grid: nextGrid },
      prng: curPrng,
      nextCupSeq: seq,
      assistantChargesLeft,
      armedDraftBaseAdd: nextArmedDraftBaseAdd,
      disableNextFullSolidBonus: nextDisableFullSolid,
      persistentOptionId: null,
    };
  }

  if (optionId === 'draft_board_crack_cleanse') {
    let touchedObstacles = 0;
    const corrupted: Array<{ coord: Coord; countdown: number }> = [];

    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cup = nextGrid[r][c];
        if (!cup) continue;
        if (cup.iceLayers > 0) {
          nextGrid[r][c] = {
            ...cup,
            iceLayers: Math.max(0, cup.iceLayers - 1) as IceLayerCount,
          };
          touchedObstacles += 1;
        }
        if (cup.corruptionCountdown !== null) {
          corrupted.push({ coord: { row: r, col: c }, countdown: cup.corruptionCountdown });
        }
      }
    }

    corrupted.sort((a, b) =>
      a.countdown !== b.countdown
        ? a.countdown - b.countdown
        : a.coord.row !== b.coord.row
        ? a.coord.row - b.coord.row
        : a.coord.col - b.coord.col,
    );
    for (let i = 0; i < Math.min(2, corrupted.length); i++) {
      const { row, col } = corrupted[i].coord;
      const cup = nextGrid[row][col]!;
      nextGrid[row][col] = { ...cup, corruptionCountdown: null };
      touchedObstacles += 1;
    }

    if (touchedObstacles === 0) {
      // 無冰殼亦無汙染時：補滿所有空格，再將最靠中央的 1 顆 Lv.1 升階為 Lv.2（仍無則保底 +100）
      for (let r = 0; r < board.rows; r++) {
        for (let c = 0; c < board.cols; c++) {
          if (nextGrid[r][c] === null) {
            const picked = pickWeighted(curPrng, flavorWeights, activeKinds);
            curPrng = picked.nextPrng;
            seq += 1;
            nextGrid[r][c] = {
              id: `cup_${seq}`,
              kind: picked.item,
              tier: 1,
              corruptionCountdown: null,
              iceLayers: 0,
            };
          }
        }
      }
      const nextBoardTemp: BoardState = { rows: board.rows, cols: board.cols, grid: nextGrid };
      const candidates = listCenterSortedPlainLv1(nextBoardTemp);
      if (candidates.length > 0) {
        const t = candidates[0];
        const cup = nextGrid[t.row][t.col]!;
        seq += 1;
        nextGrid[t.row][t.col] = { ...cup, id: `cup_${seq}`, tier: 2 };
      } else {
        nextArmedDraftBaseAdd += 100;
      }
    }

    return {
      board: { rows: board.rows, cols: board.cols, grid: nextGrid },
      prng: curPrng,
      nextCupSeq: seq,
      assistantChargesLeft,
      armedDraftBaseAdd: nextArmedDraftBaseAdd,
      disableNextFullSolidBonus: nextDisableFullSolid,
      persistentOptionId: null,
    };
  }

  // draft_board_twin_bomb：優先挑 2 顆同口味無障礙 Lv.1；不足則改挑任意無障礙 Lv.1；仍不足則補 BaseAdd +100
  const candidates = listCenterSortedPlainLv1(board);
  let chosenPair: Coord[] = [];

  // 優先尋找同口味配對（取最靠中央的 2 顆）
  const byKind = new Map<CupKind, Coord[]>();
  for (const c of candidates) {
    const kind = nextGrid[c.row][c.col]!.kind;
    const list = byKind.get(kind) ?? [];
    list.push(c);
    byKind.set(kind, list);
  }
  for (const list of byKind.values()) {
    if (list.length >= 2) {
      chosenPair = [list[0], list[1]];
      break;
    }
  }

  // 保底 1：若無同口味配對，改挑任意無障礙 Lv.1（最多 2 顆）
  if (chosenPair.length === 0 && candidates.length > 0) {
    chosenPair = candidates.slice(0, 2);
  }

  if (chosenPair.length > 0) {
    for (const c of chosenPair) {
      const oldCup = nextGrid[c.row][c.col]!;
      seq += 1;
      nextGrid[c.row][c.col] = { ...oldCup, id: `cup_${seq}`, tier: 2 };
    }
    if (chosenPair.length < 2) {
      // 只升到 1 顆，補差額 +50 BaseAdd
      nextArmedDraftBaseAdd += 50;
    }
    nextDisableFullSolid = true;
  } else {
    // 保底 2：完全沒有無障礙 Lv.1，改發 BaseAdd +100（且不施加代價）
    nextArmedDraftBaseAdd += 100;
  }

  return {
    board: { rows: board.rows, cols: board.cols, grid: nextGrid },
    prng: curPrng,
    nextCupSeq: seq,
    assistantChargesLeft,
    armedDraftBaseAdd: nextArmedDraftBaseAdd,
    disableNextFullSolidBonus: nextDisableFullSolid,
    persistentOptionId: null,
  };
}
