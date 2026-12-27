import {
  CHARACTER_DISPLAY_NAMES,
  CHARACTER_RIGS,
  COSMETIC_ITEMS,
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SLOT_LABELS,
  COSMETIC_SLOT_ORDER,
  COSMETIC_SLOT_SIZE_RATIO,
  STANDEE_COMBO_ASSETS,
  resolveCharacterStandeeAsset,
} from '../../data/gacha';
import type {
  AnchorTransform,
  CharacterLoadout,
  CosmeticItem,
  CosmeticSlot,
} from '../../types/cosmetics';

export const PAPER_DOLL_SLOT_Z: Record<CosmeticSlot, number> = {
  mount: 1,
  aura_back: 2,
  outfit: 4,
  expression: 5,
  face_acc: 6,
  headgear: 7,
  held_prop: 8,
  pet_follower: 9,
};

export const PAPER_DOLL_MOUNT_FG_Z = 4;

export const PAPER_DOLL_SLOT_COLORS: Record<CosmeticSlot, string> = {
  headgear: '#D94B38',
  face_acc: '#C67B17',
  expression: '#9A4AA6',
  outfit: '#2F7D5B',
  held_prop: '#2E6DA4',
  mount: '#8C5E35',
  aura_back: '#B8860B',
  pet_follower: '#C94B7C',
};

export interface ItemTransformOverride {
  anchorOffsetX?: number;
  anchorOffsetY?: number;
  physicalScale?: number;
  attachPointX?: number;
  attachPointY?: number;
  renderBehind?: boolean;
}

export interface RigAnchorOverride {
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
}

export interface PaperDollTransformOverrides {
  /** Keyed by cosmetic item ID */
  items?: Record<string, ItemTransformOverride>;
  /** Keyed by `${charId}:${slot}` */
  rigAnchors?: Record<string, RigAnchorOverride>;
}

export interface PaperDollLayerMetrics {
  slot: CosmeticSlot;
  item: CosmeticItem;
  /** Resolved image URL (uses perCharacterAssets[charId] when available, else item.assetPath) */
  resolvedAssetPath: string;
  baseAnchor: AnchorTransform;
  effectiveAnchor: { x: number; y: number; scale: number; rotation: number };
  anchorOffset: { x: number; y: number };
  attachPoint: { x: number; y: number };
  physicalScale: number;
  totalScale: number;
  renderBehind: boolean;
  zIndex: number;
  effX: number;
  effY: number;
  sizePx: number;
  leftPct: number;
  topPct: number;
  sizePct: number;
  bbox: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  };
  overflow: {
    top: number;
    right: number;
    bottom: number;
    left: number;
    maxPx: number;
    isOverflowing: boolean;
  };
  isCompatible: boolean;
  /** True when this item provides the active full-standee variant replacing the base body. */
  isActiveStandeeVariant: boolean;
  /**
   * True when this item is a `character_variant` that is NOT the active standee
   * (either shadowed by a higher-priority variant like `outfit`, or missing a
   * variant asset for `charId`). Renderers always suppress `character_variant`
   * items from floating overlay rendering so no mini-character ever gets pasted.
   */
  isShadowedVariant: boolean;
  /** True when this item must be skipped from attached-prop overlay rendering. */
  skipOverlayRender: boolean;
}

export interface ResolvedRiderTransform {
  offsetX: number;
  offsetY: number;
  scale: number;
}

export type PaperDollIssueSeverity = 'error' | 'warn' | 'info';

export type PaperDollIssueCode =
  | 'VARIANT_CONFLICT'
  | 'CANVAS_OVERFLOW'
  | 'INCOMPATIBLE_CHAR'
  | 'MISSING_VARIANT_ASSET'
  | 'IMAGE_LOAD_ERROR'
  | 'NON_SQUARE_TEXTURE';

export interface PaperDollAuditIssue {
  id: string;
  severity: PaperDollIssueSeverity;
  code: PaperDollIssueCode;
  charId: string;
  slot?: CosmeticSlot;
  itemId?: string;
  message: string;
  detail?: string;
}

export interface LayerImageTelemetry {
  src: string;
  status: 'loading' | 'loaded' | 'error';
  naturalWidth?: number;
  naturalHeight?: number;
}

export function isCosmeticCompatibleWithChar(item: CosmeticItem, charId: string): boolean {
  return (
    item.compatibility === 'universal' ||
    item.compatibility.exclusiveCharacterIds.includes(charId)
  );
}

export function resolveEffectiveRigAnchor(
  charId: string,
  slot: CosmeticSlot,
  overrides?: PaperDollTransformOverrides
): { x: number; y: number; scale: number; rotation: number } | null {
  const rig = CHARACTER_RIGS[charId];
  const base = rig?.anchors[slot];
  if (!base) return null;
  const rigOvr = overrides?.rigAnchors?.[`${charId}:${slot}`];
  return {
    x: rigOvr?.x ?? base.x,
    y: rigOvr?.y ?? base.y,
    scale: rigOvr?.scale ?? base.scale ?? 1.0,
    rotation: rigOvr?.rotation ?? base.rotation ?? 0,
  };
}

export function resolveEffectiveItemTransform(
  item: CosmeticItem,
  overrides?: PaperDollTransformOverrides
) {
  const itemOvr = overrides?.items?.[item.id];
  return {
    anchorOffsetX: itemOvr?.anchorOffsetX ?? item.anchorOffset?.x ?? 0,
    anchorOffsetY: itemOvr?.anchorOffsetY ?? item.anchorOffset?.y ?? 0,
    physicalScale: itemOvr?.physicalScale ?? item.physicalScale ?? 1.0,
    attachPointX: itemOvr?.attachPointX ?? item.attachPoint?.x ?? 0.5,
    attachPointY: itemOvr?.attachPointY ?? item.attachPoint?.y ?? 0.5,
    renderBehind: itemOvr?.renderBehind ?? Boolean(item.renderBehind),
  };
}

/**
 * Computes exact 256x256 paper-doll layer metrics matching both `PaperDollPreview` (2D)
 * and `createCosmeticsOverlayGroup` (3D).
 */
export function computePaperDollLayerMetrics(
  charId: string,
  equipped: Partial<Record<CosmeticSlot, string>>,
  overrides?: PaperDollTransformOverrides,
  variantFailed = false
): {
  baseSrc: string;
  resolvedVariantSrc: string;
  usingVariant: boolean;
  riderTransform: ResolvedRiderTransform;
  layers: PaperDollLayerMetrics[];
} {
  const rig = CHARACTER_RIGS[charId];
  if (!rig) {
    return {
      baseSrc: '',
      resolvedVariantSrc: '',
      usingVariant: false,
      riderTransform: { offsetX: 0, offsetY: 0, scale: 1 },
      layers: [],
    };
  }

  const resolvedVariantSrc = resolveCharacterStandeeAsset(charId, {
    characterId: charId,
    equipped,
  });
  const usingVariant = resolvedVariantSrc !== rig.baseBodyAsset && !variantFailed;
  const baseSrc = usingVariant ? resolvedVariantSrc : rig.baseBodyAsset;

  const mountItem = equipped.mount ? COSMETIC_ITEMS_BY_ID[equipped.mount] : undefined;
  const riderTransform: ResolvedRiderTransform = {
    offsetX: mountItem?.riderTransform?.offsetX ?? 0,
    offsetY: mountItem?.riderTransform?.offsetY ?? 0,
    scale: mountItem?.riderTransform?.scale ?? 1.0,
  };

  const layers: PaperDollLayerMetrics[] = [];

  for (const slot of COSMETIC_SLOT_ORDER) {
    const itemId = equipped[slot];
    if (!itemId) continue;
    const item = COSMETIC_ITEMS_BY_ID[itemId];
    if (!item) continue;
    const baseAnchor = rig.anchors[slot];
    const effectiveAnchor = resolveEffectiveRigAnchor(charId, slot, overrides);
    if (!baseAnchor || !effectiveAnchor) continue;

    const itemTf = resolveEffectiveItemTransform(item, overrides);
    const followsRider = slot !== 'mount' && slot !== 'pet_follower';
    const riderScale = followsRider ? riderTransform.scale : 1.0;
    const totalScale = item.fullCanvas
      ? itemTf.physicalScale * riderScale
      : effectiveAnchor.scale * itemTf.physicalScale * riderScale;
    const zIndex = itemTf.renderBehind ? 2 : PAPER_DOLL_SLOT_Z[slot];

    const isVariantItem = item.renderMode === 'character_variant';
    const comboKey =
      equipped.outfit && equipped.headgear
        ? `${charId}::${equipped.outfit}::${equipped.headgear}`
        : null;
    const isJointComboActive = Boolean(
      comboKey &&
        usingVariant &&
        STANDEE_COMBO_ASSETS[comboKey] === resolvedVariantSrc &&
        (slot === 'outfit' || slot === 'headgear')
    );
    const isActiveStandeeVariant =
      isVariantItem &&
      usingVariant &&
      (isJointComboActive || item.perCharacterAssets?.[charId] === resolvedVariantSrc);

    const isShadowedVariant =
      isVariantItem &&
      Boolean(item.perCharacterAssets?.[charId]) &&
      !isActiveStandeeVariant &&
      !variantFailed;

    const skipOverlayRender = isVariantItem;
    const resolvedAssetPath = item.perCharacterAssets?.[charId] ?? item.assetPath;

    const rawEffX = item.fullCanvas
      ? 128 + itemTf.anchorOffsetX
      : effectiveAnchor.x + itemTf.anchorOffsetX;
    const rawEffY = item.fullCanvas
      ? 128 + itemTf.anchorOffsetY
      : effectiveAnchor.y + itemTf.anchorOffsetY;

    const effX = followsRider
      ? rig.pivot.x + (rawEffX - rig.pivot.x) * riderTransform.scale + riderTransform.offsetX
      : rawEffX;
    const effY = followsRider
      ? rig.pivot.y + (rawEffY - rig.pivot.y) * riderTransform.scale + riderTransform.offsetY
      : rawEffY;

    const baseRatio = item.fullCanvas
      ? 1.0
      : item.replacesBaseBody
        ? 0.58
        : COSMETIC_SLOT_SIZE_RATIO[slot];
    const sizePx = baseRatio * 256 * totalScale;
    const sizePct = baseRatio * 100 * totalScale;

    const leftPct = (effX / 256) * 100;
    const topPct = (effY / 256) * 100;

    const left = effX - itemTf.attachPointX * sizePx;
    const top = effY - itemTf.attachPointY * sizePx;
    const right = left + sizePx;
    const bottom = top + sizePx;

    const overflowTop = Math.max(0, -top);
    const overflowLeft = Math.max(0, -left);
    const overflowRight = Math.max(0, right - 256);
    const overflowBottom = Math.max(0, bottom - 256);
    const maxPx = Math.max(overflowTop, overflowLeft, overflowRight, overflowBottom);

    layers.push({
      slot,
      item,
      resolvedAssetPath,
      baseAnchor,
      effectiveAnchor,
      anchorOffset: { x: itemTf.anchorOffsetX, y: itemTf.anchorOffsetY },
      attachPoint: { x: itemTf.attachPointX, y: itemTf.attachPointY },
      physicalScale: itemTf.physicalScale,
      totalScale,
      renderBehind: itemTf.renderBehind,
      zIndex,
      effX,
      effY,
      sizePx,
      leftPct,
      topPct,
      sizePct,
      bbox: { left, top, right, bottom },
      overflow: {
        top: overflowTop,
        right: overflowRight,
        bottom: overflowBottom,
        left: overflowLeft,
        maxPx,
        isOverflowing: !skipOverlayRender && maxPx > 4,
      },
      isCompatible: isCosmeticCompatibleWithChar(item, charId),
      isActiveStandeeVariant,
      isShadowedVariant,
      skipOverlayRender,
    });
  }

  return { baseSrc, resolvedVariantSrc, usingVariant, riderTransform, layers };
}

/**
 * Audits a single character's equipped loadout for structural / rendering flaws.
 */
export function auditPaperDollLoadout(
  charId: string,
  equipped: Partial<Record<CosmeticSlot, string>>,
  overrides?: PaperDollTransformOverrides,
  imageTelemetry?: Record<string, LayerImageTelemetry>
): PaperDollAuditIssue[] {
  const issues: PaperDollAuditIssue[] = [];
  const charLabel = CHARACTER_DISPLAY_NAMES[charId] ?? charId;
  const { layers } = computePaperDollLayerMetrics(charId, equipped, overrides);

  for (const layer of layers) {
    const { slot, item } = layer;
    const slotLabel = COSMETIC_SLOT_LABELS[slot];

    if (!layer.isCompatible) {
      issues.push({
        id: `incompat:${charId}:${item.id}`,
        severity: 'info',
        code: 'INCOMPATIBLE_CHAR',
        charId,
        slot,
        itemId: item.id,
        message: `${charLabel} 試穿了非專屬造型「${item.name}」`,
        detail: '此造型為特定角色專屬，正常遊玩不可跨角穿戴。',
      });
    }

    if (
      item.renderMode === 'character_variant' &&
      layer.isCompatible &&
      !item.perCharacterAssets?.[charId]
    ) {
      issues.push({
        id: `missing_variant:${charId}:${item.id}`,
        severity: 'error',
        code: 'MISSING_VARIANT_ASSET',
        charId,
        slot,
        itemId: item.id,
        message: `「${item.name}」缺少 ${charLabel} 的 character_variant 立牌圖`,
        detail: `renderMode 為 character_variant 但 perCharacterAssets.${charId} 未設定，將回退為懸浮貼片。`,
      });
    }

    if (layer.isShadowedVariant) {
      const winnerSlot = equipped.outfit
        ? 'outfit'
        : equipped.headgear && COSMETIC_ITEMS_BY_ID[equipped.headgear]?.renderMode === 'character_variant'
          ? 'headgear'
          : 'expression';
      const winnerId = equipped[winnerSlot];
      const winnerName = winnerId ? COSMETIC_ITEMS_BY_ID[winnerId]?.name ?? winnerId : '立牌變體';
      issues.push({
        id: `variant_conflict:${charId}:${item.id}:${winnerId ?? ''}`,
        severity: 'info',
        code: 'VARIANT_CONFLICT',
        charId,
        slot,
        itemId: item.id,
        message: `整套立牌優先：「${winnerName}」優先顯示，暫時略過「${item.name}」`,
        detail:
          '2D 與 3D 皆已統一不重複貼圖（不會再出現臉部／身體疊加小人）；卸下優先變體即可顯示此項。',
      });
    }

    if (layer.overflow.isOverflowing) {
      const edges: string[] = [];
      if (layer.overflow.top > 4) edges.push(`上 +${Math.round(layer.overflow.top)}px`);
      if (layer.overflow.bottom > 4) edges.push(`下 +${Math.round(layer.overflow.bottom)}px`);
      if (layer.overflow.left > 4) edges.push(`左 +${Math.round(layer.overflow.left)}px`);
      if (layer.overflow.right > 4) edges.push(`右 +${Math.round(layer.overflow.right)}px`);
      issues.push({
        id: `overflow:${charId}:${item.id}`,
        severity: layer.overflow.maxPx >= 24 ? 'warn' : 'info',
        code: 'CANVAS_OVERFLOW',
        charId,
        slot,
        itemId: item.id,
        message: `${charLabel} 的${slotLabel}「${item.name}」超出 256×256 預覽框（${edges.join('、')}）`,
        detail: '在 overflow-hidden 的 2D 預覽框或手機櫃台頭像中可能被裁切。',
      });
    }
  }

  if (imageTelemetry) {
    for (const [key, info] of Object.entries(imageTelemetry)) {
      if (info.status === 'error') {
        issues.push({
          id: `img_err:${charId}:${key}:${info.src}`,
          severity: 'error',
          code: 'IMAGE_LOAD_ERROR',
          charId,
          message: `貼圖載入失敗（404/損壞）：${info.src}`,
          detail: `圖層鍵值：${key}`,
        });
      } else if (
        info.status === 'loaded' &&
        info.naturalWidth &&
        info.naturalHeight
      ) {
        const ratio = info.naturalWidth / info.naturalHeight;
        if (Math.abs(ratio - 1) > 0.08) {
          issues.push({
            id: `aspect:${charId}:${key}:${info.src}`,
            severity: 'warn',
            code: 'NON_SQUARE_TEXTURE',
            charId,
            message: `非正方形貼圖（${info.naturalWidth}×${info.naturalHeight}）：${info.src}`,
            detail:
              '紙娃娃系統以 1:1 方形平面計算 attachPoint，長寬比偏離 1:1 會讓 object-contain 留白導致錨點微偏。',
          });
        }
      }
    }
  }

  return issues;
}

/**
 * Full static audit across all 5 characters × all 32 cosmetic items + outfit/expression variant pairs.
 */
export function auditAllPaperDollCombinations(
  overrides?: PaperDollTransformOverrides
): {
  totalCombinations: number;
  issues: PaperDollAuditIssue[];
  countsBySeverity: Record<PaperDollIssueSeverity, number>;
} {
  const charIds = Object.keys(CHARACTER_RIGS);
  const issues: PaperDollAuditIssue[] = [];
  let totalCombinations = 0;

  for (const charId of charIds) {
    // 1. Single-item sweep for every compatible item
    for (const item of COSMETIC_ITEMS) {
      if (!isCosmeticCompatibleWithChar(item, charId)) continue;
      totalCombinations += 1;
      const singleIssues = auditPaperDollLoadout(
        charId,
        { [item.slot]: item.id },
        overrides
      );
      issues.push(...singleIssues);
    }

    // 2. Variant pair conflict check (compatible outfit variant × compatible headgear variant)
    const outfitVariants = COSMETIC_ITEMS.filter(
      (i) =>
        i.slot === 'outfit' &&
        i.renderMode === 'character_variant' &&
        isCosmeticCompatibleWithChar(i, charId)
    );
    const otherVariants = COSMETIC_ITEMS.filter(
      (i) =>
        i.slot !== 'outfit' &&
        i.renderMode === 'character_variant' &&
        isCosmeticCompatibleWithChar(i, charId)
    );
    if (outfitVariants.length > 0 && otherVariants.length > 0) {
      const second = otherVariants[0];
      const sampleIssues = auditPaperDollLoadout(
        charId,
        { outfit: outfitVariants[0].id, [second.slot]: second.id },
        overrides
      ).filter((iss) => iss.code === 'VARIANT_CONFLICT');
      issues.push(...sampleIssues);
    }
  }

  const severityRank: Record<PaperDollIssueSeverity, number> = {
    error: 0,
    warn: 1,
    info: 2,
  };
  issues.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  const countsBySeverity: Record<PaperDollIssueSeverity, number> = {
    error: 0,
    warn: 0,
    info: 0,
  };
  for (const iss of issues) {
    countsBySeverity[iss.severity] += 1;
  }

  return { totalCombinations, issues, countsBySeverity };
}

/**
 * Builds a deterministic full 8-slot compatible stress-test loadout for a character.
 */
export function buildStressTestLoadout(charId: string): CharacterLoadout {
  const equipped: Partial<Record<CosmeticSlot, string>> = {};
  for (const slot of COSMETIC_SLOT_ORDER) {
    const candidates = COSMETIC_ITEMS.filter(
      (i) => i.slot === slot && isCosmeticCompatibleWithChar(i, charId)
    );
    if (candidates.length === 0) continue;
    // Prefer character-exclusive showcase piece when available so signature cosmetics are visible
    const exclusive = candidates.find((i) => i.compatibility !== 'universal');
    equipped[slot] = (exclusive ?? candidates[0]).id;
  }
  return { characterId: charId, equipped };
}

/**
 * Builds a loadout specifically pairing a compatible outfit variant + expression variant
 * to inspect 2D/3D variant interaction.
 */
export function buildVariantConflictLoadout(charId: string): CharacterLoadout {
  const outfit =
    COSMETIC_ITEMS.find(
      (i) =>
        i.slot === 'outfit' &&
        i.compatibility !== 'universal' &&
        isCosmeticCompatibleWithChar(i, charId)
    ) ??
    COSMETIC_ITEMS.find(
      (i) => i.slot === 'outfit' && isCosmeticCompatibleWithChar(i, charId)
    );
  const expr = COSMETIC_ITEMS.find(
    (i) => i.slot === 'expression' && isCosmeticCompatibleWithChar(i, charId)
  );
  const equipped: Partial<Record<CosmeticSlot, string>> = {};
  if (outfit) equipped.outfit = outfit.id;
  if (expr) equipped.expression = expr.id;
  return { characterId: charId, equipped };
}

/**
 * Builds a randomized compatible loadout for visual mix-and-match inspection.
 */
export function buildRandomCompatibleLoadout(
  charId: string,
  rng: () => number = Math.random
): CharacterLoadout {
  const equipped: Partial<Record<CosmeticSlot, string>> = {};
  for (const slot of COSMETIC_SLOT_ORDER) {
    const candidates = COSMETIC_ITEMS.filter(
      (i) => i.slot === slot && isCosmeticCompatibleWithChar(i, charId)
    );
    if (candidates.length === 0) continue;
    const pickIdx = Math.floor(rng() * candidates.length);
    equipped[slot] = candidates[pickIdx].id;
  }
  return { characterId: charId, equipped };
}

/**
 * Formats modified item & rig anchor overrides into a copy-ready `src/data/gacha.ts` patch snippet.
 */
export function formatOverridesSnippet(
  charId: string,
  slot: CosmeticSlot,
  itemId: string | undefined,
  overrides: PaperDollTransformOverrides
): string {
  const lines: string[] = [];
  const rigAnchor = resolveEffectiveRigAnchor(charId, slot, overrides);
  const rigOvr = overrides.rigAnchors?.[`${charId}:${slot}`];

  if (rigAnchor && rigOvr) {
    lines.push(
      `// CHARACTER_RIGS.${charId}.anchors.${slot}`,
      `${slot}: { x: ${Math.round(rigAnchor.x)}, y: ${Math.round(rigAnchor.y)}, scale: ${Number(rigAnchor.scale.toFixed(2))}, rotation: ${Math.round(rigAnchor.rotation)} },`
    );
  }

  if (itemId) {
    const item = COSMETIC_ITEMS_BY_ID[itemId];
    const itemOvr = overrides.items?.[itemId];
    if (item && itemOvr) {
      const tf = resolveEffectiveItemTransform(item, overrides);
      lines.push(`// COSMETIC_ITEMS (${item.id} / ${item.name})`);
      lines.push(
        `attachPoint: { x: ${Number(tf.attachPointX.toFixed(2))}, y: ${Number(tf.attachPointY.toFixed(2))} },`
      );
      if (tf.anchorOffsetX !== 0 || tf.anchorOffsetY !== 0) {
        lines.push(
          `anchorOffset: { x: ${Math.round(tf.anchorOffsetX)}, y: ${Math.round(tf.anchorOffsetY)} },`
        );
      }
      lines.push(`physicalScale: ${Number(tf.physicalScale.toFixed(2))},`);
      if (tf.renderBehind) {
        lines.push(`renderBehind: true,`);
      }
    }
  }

  if (lines.length === 0) {
    return '// 尚未微調任何座標或縮放參數';
  }
  return lines.join('\n');
}
