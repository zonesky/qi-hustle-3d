/**
 * src/engine-v2/assistants.ts
 * 5 位副手主動技清冊與純無頭確定性執行器：
 * - 免選格、每關限 1 次（中段 3 選 1 可重置 +1）、不扣回合、不可與隊長同人
 * - 不破壞空格零倍率與乘區軟硬上限
 */

import { nextInt, pickWeighted } from './prng';
import type {
  ArmedAssistantBuff,
  AssistantId,
  AssistantSkillEvent,
  AssistantSkillSpec,
  BoardCell,
  BoardState,
  CaptainId,
  Coord,
  CupEntity,
  CupKind,
  IceLayerCount,
  PrngState,
} from './types';

export const ASSISTANT_SKILLS: Readonly<Record<AssistantId, AssistantSkillSpec>> = {
  bobo: {
    id: 'bobo',
    name: '波波',
    pronoun: '她',
    portraitAssetKey: 'char_bobo_base',
    skillName: '急救補料',
    shortSummary: '全盤空格補滿 Lv.1 救回滿格',
    description: '立刻將盤面所有空格補滿無汙染 Lv.1 實心杯，直接救回滿格爆發條件。',
  },
  ahong: {
    id: 'ahong',
    name: '阿宏',
    pronoun: '他',
    portraitAssetKey: 'char_ahong_base',
    skillName: '加班救場',
    shortSummary: '下次引爆忽略最多 2 空格扣分',
    description: '武裝下次引爆：計算覆蓋率時忽略最多 2 個空格（不觸發滿格加權）。',
  },
  dandan: {
    id: 'dandan',
    name: '旦旦',
    pronoun: '她',
    portraitAssetKey: 'char_dandan_base',
    skillName: '黑卡包場',
    shortSummary: '下次 BuildMult +0.35（連環再加分）',
    description: '武裝下次引爆：BuildMult +0.35（受軟上限保護），觸發連環每副彈再 BaseAdd +45。',
  },
  danny: {
    id: 'danny',
    name: '丹尼',
    pronoun: '他',
    portraitAssetKey: 'char_danny_base',
    skillName: '貓草引誘',
    shortSummary: '淨化最危急汙染／削冰並加分',
    description:
      '優先清除 1 格最危急焦糊或汙染並武裝命中汙染 BaseAdd +95；無汙染關卡改削 1 格冰殼，皆無則下次引爆 BaseAdd +55。',
  },
  mimi: {
    id: 'mimi',
    name: '米米',
    pronoun: '她',
    portraitAssetKey: 'char_mimi_base',
    skillName: '微醺洗牌',
    shortSummary: '重洗無障礙 Lv.1 保底多組配對',
    description:
      '原地重洗所有無汙染無冰殼的 Lv.1 基礎杯口味以確保充足配對（絕不動高階炸彈、汙染與冰殼）。',
  },
};

export function resolveValidAssistantId(
  captainId: CaptainId,
  preferred?: AssistantId,
): AssistantId {
  if (preferred && preferred !== captainId) {
    return preferred;
  }
  return captainId === 'bobo' ? 'danny' : 'bobo';
}

export interface AssistantExecutionInput {
  readonly assistantId: AssistantId;
  readonly board: BoardState;
  readonly prng: PrngState;
  readonly nextCupSeq: number;
  readonly armedAssistantBuff: ArmedAssistantBuff;
  readonly flavorWeights: Readonly<Record<CupKind, number>>;
  readonly activeKinds: readonly CupKind[];
}

export type AssistantExecutionResult =
  | { readonly ok: false; readonly reason: string }
  | {
      readonly ok: true;
      readonly board: BoardState;
      readonly prng: PrngState;
      readonly nextCupSeq: number;
      readonly armedAssistantBuff: ArmedAssistantBuff;
      readonly event: AssistantSkillEvent;
    };

function pickSafeFlavorForCell(
  grid: readonly (readonly BoardCell[])[],
  row: number,
  col: number,
  prng: PrngState,
  flavorWeights: Readonly<Record<CupKind, number>>,
  activeKinds: readonly CupKind[],
): { kind: CupKind; nextPrng: PrngState } {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const forbidden = new Set<CupKind>();

  const isPlainLv1 = (r: number, c: number): CupEntity | null => {
    if (r < 0 || r >= rows || c < 0 || c >= cols) return null;
    const cell = grid[r][c];
    if (!cell || cell.tier !== 1 || cell.corruptionCountdown !== null || cell.iceLayers > 0) {
      return null;
    }
    return cell;
  };

  // 避免立即形成橫／直 3 連
  const checkLine = (r1: number, c1: number, r2: number, c2: number) => {
    const a = isPlainLv1(r1, c1);
    const b = isPlainLv1(r2, c2);
    if (a && b && a.kind === b.kind) forbidden.add(a.kind);
  };
  checkLine(row, col - 2, row, col - 1);
  checkLine(row, col - 1, row, col + 1);
  checkLine(row, col + 1, row, col + 2);
  checkLine(row - 2, col, row - 1, col);
  checkLine(row - 1, col, row + 1, col);
  checkLine(row + 1, col, row + 2, col);

  const candidates = activeKinds.filter((k) => !forbidden.has(k));
  const pool = candidates.length > 0 ? candidates : activeKinds;
  const picked = pickWeighted(prng, flavorWeights, pool);
  return { kind: picked.item, nextPrng: picked.nextPrng };
}

export function executeAssistantSkill(
  input: AssistantExecutionInput,
): AssistantExecutionResult {
  const { assistantId, board, prng, nextCupSeq, armedAssistantBuff, flavorWeights, activeKinds } =
    input;
  const spec = ASSISTANT_SKILLS[assistantId];
  const { rows, cols } = board;

  if (assistantId === 'bobo') {
    const emptyCoords: Coord[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (board.grid[r][c] === null) {
          emptyCoords.push({ row: r, col: c });
        }
      }
    }
    if (emptyCoords.length === 0) {
      return { ok: false, reason: '盤面已滿無空格，暫不需發動急救補料' };
    }

    const nextGrid = board.grid.map((row) => [...row]);
    let curPrng = prng;
    let seq = nextCupSeq;
    for (const coord of emptyCoords) {
      const picked = pickSafeFlavorForCell(
        nextGrid,
        coord.row,
        coord.col,
        curPrng,
        flavorWeights,
        activeKinds,
      );
      curPrng = picked.nextPrng;
      seq += 1;
      nextGrid[coord.row][coord.col] = {
        id: `cup_${seq}`,
        kind: picked.kind,
        tier: 1,
        corruptionCountdown: null,
        iceLayers: 0,
      };
    }

    return {
      ok: true,
      board: { rows, cols, grid: nextGrid },
      prng: curPrng,
      nextCupSeq: seq,
      armedAssistantBuff,
      event: {
        assistantId,
        skillName: spec.skillName,
        summary: `已補滿 ${emptyCoords.length} 格 Lv.1 實心杯`,
        affectedCoords: emptyCoords,
      },
    };
  }

  if (assistantId === 'ahong') {
    if (armedAssistantBuff !== null) {
      return { ok: false, reason: '本回合已武裝副手增益，請先引爆後再使用' };
    }
    return {
      ok: true,
      board,
      prng,
      nextCupSeq,
      armedAssistantBuff: 'ahong_ignore_empty',
      event: {
        assistantId,
        skillName: spec.skillName,
        summary: '下次引爆忽略最多 2 個空格扣分（不含滿格加權）',
        affectedCoords: [],
      },
    };
  }

  if (assistantId === 'dandan') {
    if (armedAssistantBuff !== null) {
      return { ok: false, reason: '本回合已武裝副手增益，請先引爆後再使用' };
    }
    return {
      ok: true,
      board,
      prng,
      nextCupSeq,
      armedAssistantBuff: 'dandan_vip_boost',
      event: {
        assistantId,
        skillName: spec.skillName,
        summary: '下次引爆 BuildMult +0.35，連環每副彈再 +45 分',
        affectedCoords: [],
      },
    };
  }

  if (assistantId === 'danny') {
    if (armedAssistantBuff !== null) {
      return { ok: false, reason: '本回合已武裝副手增益，請先引爆後再使用' };
    }
    const nextGrid = board.grid.map((row) => [...row]);

    // 1. 優先尋找最危急汙染格（countdown === 0 焦糊優先，其次最小正倒數）
    let bestCorr: { coord: Coord; countdown: number } | null = null;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cup = nextGrid[r][c];
        if (!cup || cup.corruptionCountdown === null) continue;
        if (bestCorr === null || cup.corruptionCountdown < bestCorr.countdown) {
          bestCorr = { coord: { row: r, col: c }, countdown: cup.corruptionCountdown };
        }
      }
    }

    if (bestCorr) {
      const targetCup = nextGrid[bestCorr.coord.row][bestCorr.coord.col]!;
      nextGrid[bestCorr.coord.row][bestCorr.coord.col] = {
        ...targetCup,
        corruptionCountdown: null,
      };
      return {
        ok: true,
        board: { rows, cols, grid: nextGrid },
        prng,
        nextCupSeq,
        armedAssistantBuff: 'danny_corruption_add',
        event: {
          assistantId,
          skillName: spec.skillName,
          summary: '已淨化 1 格危急汙染，下次命中汙染額外 BaseAdd +95',
          affectedCoords: [bestCorr.coord],
        },
      };
    }

    // 2. 無汙染關卡：優先削 1 格冰殼（厚冰優先）
    let bestIce: { coord: Coord; layers: IceLayerCount } | null = null;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cup = nextGrid[r][c];
        if (!cup || cup.iceLayers <= 0) continue;
        if (bestIce === null || cup.iceLayers > bestIce.layers) {
          bestIce = { coord: { row: r, col: c }, layers: cup.iceLayers };
        }
      }
    }

    if (bestIce) {
      const targetCup = nextGrid[bestIce.coord.row][bestIce.coord.col]!;
      nextGrid[bestIce.coord.row][bestIce.coord.col] = {
        ...targetCup,
        iceLayers: Math.max(0, targetCup.iceLayers - 1) as IceLayerCount,
      };
      return {
        ok: true,
        board: { rows, cols, grid: nextGrid },
        prng,
        nextCupSeq,
        armedAssistantBuff: 'danny_flat_add',
        event: {
          assistantId,
          skillName: spec.skillName,
          summary: '已幫 1 格碎冰削去 1 層，下次引爆 BaseAdd +55',
          affectedCoords: [bestIce.coord],
        },
      };
    }

    // 3. 無汙染無冰殼：保底武裝下次引爆 BaseAdd +55，避免起始隊伍變空鍵
    return {
      ok: true,
      board,
      prng,
      nextCupSeq,
      armedAssistantBuff: 'danny_flat_add',
      event: {
        assistantId,
        skillName: spec.skillName,
        summary: '靈貓助陣！下次引爆額外 BaseAdd +55',
        affectedCoords: [],
      },
    };
  }

  // mimi：微醺洗牌（原地重排所有無汙染、無冰殼的 Lv.1 口味，保證多組可合併配對）
  const eligibleCoords: Coord[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cup = board.grid[r][c];
      if (cup && cup.tier === 1 && cup.corruptionCountdown === null && cup.iceLayers === 0) {
        eligibleCoords.push({ row: r, col: c });
      }
    }
  }
  if (eligibleCoords.length < 2) {
    return { ok: false, reason: '場上可洗牌的無障礙 Lv.1 杯不足 2 顆' };
  }

  // 以成對配額產生口味池（確保至少多組可合併配對）再確定性 Fisher-Yates 洗牌
  let curPrng = prng;
  const pairCount = Math.floor(eligibleCoords.length / 2);
  const flavorPool: CupKind[] = [];
  for (let p = 0; p < pairCount; p++) {
    const kind = activeKinds[p % activeKinds.length];
    flavorPool.push(kind, kind);
  }
  if (flavorPool.length < eligibleCoords.length) {
    const extra = pickWeighted(curPrng, flavorWeights, activeKinds);
    curPrng = extra.nextPrng;
    flavorPool.push(extra.item);
  }

  for (let i = flavorPool.length - 1; i > 0; i--) {
    const picked = nextInt(curPrng, 0, i);
    curPrng = picked.nextPrng;
    const tmp = flavorPool[i];
    flavorPool[i] = flavorPool[picked.value];
    flavorPool[picked.value] = tmp;
  }

  const nextGrid = board.grid.map((row) => [...row]);
  for (let i = 0; i < eligibleCoords.length; i++) {
    const coord = eligibleCoords[i];
    const oldCup = nextGrid[coord.row][coord.col]!;
    nextGrid[coord.row][coord.col] = {
      ...oldCup,
      kind: flavorPool[i],
    };
  }

  // 輕量局部消解洗出的自然 3 連（與另一格交換口味），避免洗牌直接白送天降
  for (let i = 0; i < eligibleCoords.length; i++) {
    const { row, col } = eligibleCoords[i];
    const curCup = nextGrid[row][col]!;
    const left1 = col >= 1 ? nextGrid[row][col - 1] : null;
    const left2 = col >= 2 ? nextGrid[row][col - 2] : null;
    const up1 = row >= 1 ? nextGrid[row - 1][col] : null;
    const up2 = row >= 2 ? nextGrid[row - 2][col] : null;
    const formsH =
      left1 &&
      left2 &&
      left1.tier === 1 &&
      left2.tier === 1 &&
      left1.corruptionCountdown === null &&
      left2.corruptionCountdown === null &&
      left1.iceLayers === 0 &&
      left2.iceLayers === 0 &&
      left1.kind === curCup.kind &&
      left2.kind === curCup.kind;
    const formsV =
      up1 &&
      up2 &&
      up1.tier === 1 &&
      up2.tier === 1 &&
      up1.corruptionCountdown === null &&
      up2.corruptionCountdown === null &&
      up1.iceLayers === 0 &&
      up2.iceLayers === 0 &&
      up1.kind === curCup.kind &&
      up2.kind === curCup.kind;

    if (formsH || formsV) {
      for (let j = eligibleCoords.length - 1; j >= 0; j--) {
        if (j === i) continue;
        const other = eligibleCoords[j];
        const otherCup = nextGrid[other.row][other.col]!;
        if (otherCup.kind !== curCup.kind) {
          nextGrid[row][col] = { ...curCup, kind: otherCup.kind };
          nextGrid[other.row][other.col] = { ...otherCup, kind: curCup.kind };
          break;
        }
      }
    }
  }

  return {
    ok: true,
    board: { rows, cols, grid: nextGrid },
    prng: curPrng,
    nextCupSeq,
    armedAssistantBuff,
    event: {
      assistantId,
      skillName: spec.skillName,
      summary: `已重洗 ${eligibleCoords.length} 顆 Lv.1 基礎杯口味，確保充足配對`,
      affectedCoords: eligibleCoords,
    },
  };
}
