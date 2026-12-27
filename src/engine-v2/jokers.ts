/**
 * src/engine-v2/jokers.ts
 * Phase 2B-1 精選 12 件法寶清冊與純無頭三池評估器。
 * - 100% 對應 src/data/assetsManifest.ts 既有核准 joker_* 貼圖鍵值
 * - 自動按「左槽 BaseAdd -> 右槽 BuildMult -> 全域唯一條件獨立乘」排序，使 3D 90ms 左→右並行快閃完全對齊計分管線
 * - 全域條件獨立乘至多生效 1 件（複數觸發時僅取最高者）
 */

import type {
  CupTier,
  JokerId,
  JokerSlotKind,
  JokerSpec,
  JokerTriggerEntry,
} from './types';

export const JOKER_SLOT_ORDER: Readonly<Record<JokerSlotKind, number>> = {
  base_add: 0,
  build_mult: 1,
  conditional_mult: 2,
};

export const JOKER_CATALOG: readonly JokerSpec[] = [
  // ======================== 左槽 BaseAdd（6 件） ========================
  {
    id: 'joker_bobo_smile',
    assetKey: 'joker_bobo_smile',
    name: '波波元氣笑臉',
    slotKind: 'base_add',
    starterUnlocked: true,
    unlockStageId: null,
    shortTag: '加分',
    description: '主動引爆每炸 1 顆實心杯 BaseAdd +10（上限 +90）',
  },
  {
    id: 'joker_red_plastic_stool',
    assetKey: 'joker_red_plastic_stool',
    name: '巷口紅塑膠凳',
    slotKind: 'base_add',
    starterUnlocked: true,
    unlockStageId: null,
    shortTag: '加分',
    description: '滿格（0 空格）引爆時 BaseAdd +75',
  },
  {
    id: 'joker_ahong_bento',
    assetKey: 'joker_ahong_bento',
    name: '阿宏特大雞腿便當',
    slotKind: 'base_add',
    starterUnlocked: true,
    unlockStageId: null,
    shortTag: '加分',
    description: '以 Lv.3+ 主杯起爆時 BaseAdd +85',
  },
  {
    id: 'joker_dandan_cheercup',
    assetKey: 'joker_dandan_cheercup',
    name: '旦旦打氣仙奶',
    slotKind: 'base_add',
    starterUnlocked: false,
    unlockStageId: 'stage_1_order',
    shortTag: '加分',
    description: '每命中 1 杯精準訂單 BaseAdd +45（上限 +135）',
  },
  {
    id: 'joker_ahong_old_broom',
    assetKey: 'joker_ahong_old_broom',
    name: '阿宏陳年掃把',
    slotKind: 'base_add',
    starterUnlocked: false,
    unlockStageId: 'stage_2_ice',
    shortTag: '加分',
    description: '每削冰／破冰或清除 1 格汙染 BaseAdd +35（上限 +140）',
  },
  {
    id: 'joker_mimi_silver_needle',
    assetKey: 'joker_mimi_silver_needle',
    name: '米米驗毒銀針',
    slotKind: 'base_add',
    starterUnlocked: false,
    unlockStageId: 'stage_3_grand_order',
    shortTag: '加分',
    description: '本回合免費合併 >=3 次 BaseAdd +70（>=5 次 +105）',
  },

  // ======================== 右槽 BuildMult 加法池（4 件） ========================
  {
    id: 'joker_shaker_soul',
    assetKey: 'joker_shaker_soul',
    name: '手搖雪克魂',
    slotKind: 'build_mult',
    starterUnlocked: true,
    unlockStageId: null,
    shortTag: '倍率',
    description: '連環引爆（>=1 連）BuildMult +0.20（>=2 連 +0.35）',
  },
  {
    id: 'joker_danny_cats',
    assetKey: 'joker_danny_cats',
    name: '丹尼靈貓護駕',
    slotKind: 'build_mult',
    starterUnlocked: true,
    unlockStageId: null,
    shortTag: '倍率',
    description: '命中任一汙染／焦糊或冰殼格時 BuildMult +0.35',
  },
  {
    id: 'joker_mimi_thermos',
    assetKey: 'joker_mimi_thermos',
    name: '米米 58 度保溫杯',
    slotKind: 'build_mult',
    starterUnlocked: false,
    unlockStageId: 'stage_2_ice',
    shortTag: '倍率',
    description: 'Lv.3+ 起爆且實心覆蓋 >=80% 時 +0.35（Lv.4 主杯 +0.50）',
  },
  {
    id: 'joker_abacus_turtle',
    assetKey: 'joker_abacus_turtle',
    name: '包租婆催租算盤',
    slotKind: 'build_mult',
    starterUnlocked: false,
    unlockStageId: 'stage_4_floating_turret',
    shortTag: '倍率',
    description: '剩餘回合 <=2（尾盤決戰）時 BuildMult +0.45',
  },

  // ======================== 全域唯一條件獨立乘（2 件，至多生效 1 件） ========================
  {
    id: 'joker_neon_talisman',
    assetKey: 'joker_neon_talisman',
    name: '霓虹招財符',
    slotKind: 'conditional_mult',
    starterUnlocked: true,
    unlockStageId: null,
    shortTag: '獨乘',
    description: '滿格（0 空格）且命中 >=3 實心杯時獨立乘 ×1.30（全域至多生效 1 枚獨乘）',
  },
  {
    id: 'joker_dandan_blackcard',
    assetKey: 'joker_dandan_blackcard',
    name: '旦旦無限黑卡',
    slotKind: 'conditional_mult',
    starterUnlocked: false,
    unlockStageId: 'stage_3_grand_order',
    shortTag: '獨乘',
    description: '連環 >=2 連或觸發汙染反殺時獨立乘 ×1.35（全域至多生效 1 枚獨乘）',
  },
];

export const JOKER_SPECS: Readonly<Record<JokerId, JokerSpec>> = JOKER_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<JokerId, JokerSpec>,
);

export const STARTER_JOKER_IDS: readonly JokerId[] = JOKER_CATALOG.filter(
  (j) => j.starterUnlocked,
).map((j) => j.id);

export const DEFAULT_EQUIPPED_JOKERS: readonly JokerId[] = [
  'joker_bobo_smile',
  'joker_shaker_soul',
  'joker_neon_talisman',
];

const CATALOG_INDEX_MAP: Readonly<Record<JokerId, number>> = JOKER_CATALOG.reduce(
  (acc, item, idx) => {
    acc[item.id] = idx;
    return acc;
  },
  {} as Record<JokerId, number>,
);

/**
 * 去重、上限 3 件並依「左槽 BaseAdd -> 右槽 BuildMult -> 全域條件獨立乘」自動排序，
 * 讓 3D 木架由左至右 90ms 並行快閃與三池計分管線完全一致。
 */
export function normalizeEquippedJokers(ids: readonly JokerId[]): JokerId[] {
  const unique: JokerId[] = [];
  const seen = new Set<JokerId>();
  for (const id of ids) {
    if (!JOKER_SPECS[id] || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
    if (unique.length >= 3) break;
  }
  unique.sort((a, b) => {
    const orderA = JOKER_SLOT_ORDER[JOKER_SPECS[a].slotKind];
    const orderB = JOKER_SLOT_ORDER[JOKER_SPECS[b].slotKind];
    if (orderA !== orderB) return orderA - orderB;
    return (CATALOG_INDEX_MAP[a] ?? 0) - (CATALOG_INDEX_MAP[b] ?? 0);
  });
  return unique;
}

export interface JokerEvaluationContext {
  readonly isFallbackSingleClear: boolean;
  readonly originTier: CupTier;
  readonly solidCount: number;
  readonly emptyCount: number;
  readonly coverageRatio: number;
  readonly fullSolidBonusApplied: boolean;
  readonly chainCount: number;
  readonly orderHitsCount: number;
  readonly corruptionClearedCount: number;
  readonly corruptionCounterCells: number;
  readonly iceTouchedCount: number;
  readonly mergesThisTurn: number;
  readonly turnsLeftBeforeDetonate: number;
}

export interface JokerEvaluationResult {
  readonly triggers: readonly JokerTriggerEntry[];
  readonly totalBaseAdd: number;
  readonly totalBuildMultAdd: number;
  readonly bestConditionalMult: number;
}

/**
 * 評估 3 格木架上已裝配法寶的觸發結果（預覽與實際 BlastWave 100% 共用）。
 */
export function evaluateEquippedJokers(
  equippedJokers: readonly JokerId[],
  ctx: JokerEvaluationContext,
): JokerEvaluationResult {
  const ordered = normalizeEquippedJokers(equippedJokers);

  interface RawEval {
    slotIndex: 0 | 1 | 2;
    jokerId: JokerId;
    slotKind: JokerSlotKind;
    triggered: boolean;
    baseAddDelta: number;
    buildMultDelta: number;
    conditionalMult: number;
    badgeText: string;
  }

  const rawEvals: RawEval[] = ordered.map((jokerId, index) => {
    const spec = JOKER_SPECS[jokerId];
    const slotIndex = index as 0 | 1 | 2;

    if (ctx.isFallbackSingleClear) {
      return {
        slotIndex,
        jokerId,
        slotKind: spec.slotKind,
        triggered: false,
        baseAddDelta: 0,
        buildMultDelta: 0,
        conditionalMult: 1,
        badgeText: '',
      };
    }

    let baseAddDelta = 0;
    let buildMultDelta = 0;
    let conditionalMult = 1;

    switch (jokerId) {
      case 'joker_bobo_smile': {
        if (ctx.solidCount > 0) {
          baseAddDelta = Math.min(90, ctx.solidCount * 10);
        }
        break;
      }
      case 'joker_red_plastic_stool': {
        if (ctx.emptyCount === 0 && ctx.solidCount > 0) {
          baseAddDelta = 75;
        }
        break;
      }
      case 'joker_ahong_bento': {
        if (ctx.originTier >= 3) {
          baseAddDelta = 85;
        }
        break;
      }
      case 'joker_dandan_cheercup': {
        if (ctx.orderHitsCount > 0) {
          baseAddDelta = Math.min(135, ctx.orderHitsCount * 45);
        }
        break;
      }
      case 'joker_ahong_old_broom': {
        const obstacles = ctx.iceTouchedCount + ctx.corruptionClearedCount;
        if (obstacles > 0) {
          baseAddDelta = Math.min(140, obstacles * 35);
        }
        break;
      }
      case 'joker_mimi_silver_needle': {
        if (ctx.mergesThisTurn >= 5) {
          baseAddDelta = 105;
        } else if (ctx.mergesThisTurn >= 3) {
          baseAddDelta = 70;
        }
        break;
      }
      case 'joker_shaker_soul': {
        if (ctx.chainCount >= 2) {
          buildMultDelta = 0.35;
        } else if (ctx.chainCount >= 1) {
          buildMultDelta = 0.2;
        }
        break;
      }
      case 'joker_danny_cats': {
        if (ctx.corruptionClearedCount > 0 || ctx.iceTouchedCount > 0) {
          buildMultDelta = 0.35;
        }
        break;
      }
      case 'joker_mimi_thermos': {
        if (ctx.originTier >= 3 && ctx.coverageRatio >= 0.8) {
          buildMultDelta = ctx.originTier >= 4 ? 0.5 : 0.35;
        }
        break;
      }
      case 'joker_abacus_turtle': {
        if (ctx.turnsLeftBeforeDetonate <= 2) {
          buildMultDelta = 0.45;
        }
        break;
      }
      case 'joker_neon_talisman': {
        if (ctx.emptyCount === 0 && ctx.solidCount >= 3) {
          conditionalMult = 1.3;
        }
        break;
      }
      case 'joker_dandan_blackcard': {
        if (ctx.chainCount >= 2 || ctx.corruptionCounterCells >= 1) {
          conditionalMult = 1.35;
        }
        break;
      }
    }

    const triggered = baseAddDelta > 0 || buildMultDelta > 0 || conditionalMult > 1;
    let badgeText = '';
    if (baseAddDelta > 0) badgeText = `+${baseAddDelta}`;
    else if (buildMultDelta > 0) badgeText = `+${buildMultDelta.toFixed(2)}×`;
    else if (conditionalMult > 1) badgeText = `×${conditionalMult.toFixed(2)}`;

    return {
      slotIndex,
      jokerId,
      slotKind: spec.slotKind,
      triggered,
      baseAddDelta,
      buildMultDelta,
      conditionalMult,
      badgeText,
    };
  });

  // 全域唯一條件獨立乘：複數觸發時僅保留最高倍率者
  let bestConditionalIdx = -1;
  let bestConditionalMult = 1;
  for (let i = 0; i < rawEvals.length; i++) {
    const ev = rawEvals[i];
    if (ev.conditionalMult > bestConditionalMult) {
      bestConditionalMult = ev.conditionalMult;
      bestConditionalIdx = i;
    }
  }

  let totalBaseAdd = 0;
  let totalBuildMultAdd = 0;
  const triggers: JokerTriggerEntry[] = rawEvals.map((ev, idx) => {
    totalBaseAdd += ev.baseAddDelta;
    totalBuildMultAdd += ev.buildMultDelta;
    const isSuperseded =
      ev.conditionalMult > 1 && bestConditionalIdx !== -1 && idx !== bestConditionalIdx;
    return {
      slotIndex: ev.slotIndex,
      jokerId: ev.jokerId,
      slotKind: ev.slotKind,
      triggered: ev.triggered && !isSuperseded,
      baseAddDelta: ev.baseAddDelta,
      buildMultDelta: ev.buildMultDelta,
      conditionalMult: isSuperseded ? 1 : ev.conditionalMult,
      supersededByHigherMult: isSuperseded,
      badgeText: isSuperseded ? '取高' : ev.badgeText,
    };
  });

  return {
    triggers,
    totalBaseAdd,
    totalBuildMultAdd,
    bestConditionalMult,
  };
}
