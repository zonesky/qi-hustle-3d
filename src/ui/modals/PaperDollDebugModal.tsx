import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CHARACTER_DISPLAY_NAMES,
  CHARACTER_RIGS,
  COSMETIC_ITEMS,
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SLOT_LABELS,
  COSMETIC_SLOT_ORDER,
  STANDEE_COMBO_ASSETS,
  getCosmeticThumbPath,
} from '../../data/gacha';
import { useGameStore } from '../../store/useGameStore';
import type { CharacterLoadout, CosmeticItem, CosmeticSlot, Rarity } from '../../types/cosmetics';
import {
  type LayerImageTelemetry,
  type PaperDollAuditIssue,
  type PaperDollIssueSeverity,
  type PaperDollTransformOverrides,
  auditAllPaperDollCombinations,
  auditPaperDollLoadout,
  buildRandomCompatibleLoadout,
  buildStressTestLoadout,
  buildVariantConflictLoadout,
  computePaperDollLayerMetrics,
  formatOverridesSnippet,
  isCosmeticCompatibleWithChar,
  resolveEffectiveItemTransform,
  resolveEffectiveRigAnchor,
} from '../debug/paperDollDiagnostics';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';
import { type PaperDollBackdropMode, PaperDollPreview } from './PaperDollPreview';

type DebugTab = 'inspector' | 'matrix' | 'sheet' | 'audit';

const CHARACTER_IDS = Object.keys(CHARACTER_RIGS);

const RARITY_TONE: Record<Rarity, 'wood' | 'jade' | 'gold' | 'vermilion'> = {
  N: 'wood',
  R: 'jade',
  SR: 'gold',
  SSR: 'vermilion',
};

const SEVERITY_TONE: Record<PaperDollIssueSeverity, 'vermilion' | 'gold' | 'wood'> = {
  error: 'vermilion',
  warn: 'gold',
  info: 'wood',
};

const SEVERITY_LABEL: Record<PaperDollIssueSeverity, string> = {
  error: '嚴重',
  warn: '警告',
  info: '提示',
};

const BACKDROP_OPTIONS: Array<{ id: PaperDollBackdropMode; label: string }> = [
  { id: 'wood', label: '暖木底' },
  { id: 'checker', label: '透明棋盤' },
  { id: 'dark', label: '深墨底' },
  { id: 'light', label: '純白底' },
];

const ZOOM_OPTIONS = [1, 1.5, 2] as const;

interface TextureProbeResult {
  key: string;
  label: string;
  src: string;
  status: 'ok' | 'error' | 'non_square';
  naturalWidth?: number;
  naturalHeight?: number;
}

function buildInitialSandboxLoadouts(
  storeLoadouts: Record<string, CharacterLoadout>
): Record<string, Partial<Record<CosmeticSlot, string>>> {
  const out: Record<string, Partial<Record<CosmeticSlot, string>>> = {};
  for (const cid of CHARACTER_IDS) {
    out[cid] = { ...(storeLoadouts[cid]?.equipped ?? {}) };
  }
  return out;
}

export function PaperDollDebugModal() {
  const showWardrobeDebug = useGameStore((s) => s.showWardrobeDebug);
  if (!showWardrobeDebug) return null;
  return <PaperDollDebugModalContent />;
}

function PaperDollDebugModalContent() {
  const setShowWardrobeDebug = useGameStore((s) => s.setShowWardrobeDebug);
  const wardrobeDebugFocus = useGameStore((s) => s.wardrobeDebugFocus);
  const characterLoadouts = useGameStore((s) => s.characterLoadouts);
  const ownedCosmeticIds = useGameStore((s) => s.gacha.ownedCosmeticIds);
  const debugPreviewSavedLoadouts = useGameStore((s) => s.debugPreviewSavedLoadouts);
  const debugUnlockAllCosmetics = useGameStore((s) => s.debugUnlockAllCosmetics);
  const debugPreviewLoadoutsOnStage = useGameStore((s) => s.debugPreviewLoadoutsOnStage);
  const debugRestoreStageLoadouts = useGameStore((s) => s.debugRestoreStageLoadouts);

  const [tab, setTab] = useState<DebugTab>('inspector');
  const [charId, setCharId] = useState<string>(
    wardrobeDebugFocus?.charId && CHARACTER_RIGS[wardrobeDebugFocus.charId]
      ? wardrobeDebugFocus.charId
      : 'bobo'
  );
  const [activeSlot, setActiveSlot] = useState<CosmeticSlot>(
    wardrobeDebugFocus?.slot ?? 'headgear'
  );
  const [sandboxByChar, setSandboxByChar] = useState<
    Record<string, Partial<Record<CosmeticSlot, string>>>
  >(() => buildInitialSandboxLoadouts(characterLoadouts));

  // Shared visual inspection controls
  const [backdrop, setBackdrop] = useState<PaperDollBackdropMode>('checker');
  const [zoom, setZoom] = useState<number>(1);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showAnchors, setShowAnchors] = useState<boolean>(true);
  const [showBBoxes, setShowBBoxes] = useState<boolean>(true);
  const [hideBaseBody, setHideBaseBody] = useState<boolean>(false);
  const [soloActiveSlot, setSoloActiveSlot] = useState<boolean>(false);
  const [showIncompatible, setShowIncompatible] = useState<boolean>(false);

  // Live coordinate/scale tuner overrides (non-destructive)
  const [overrides, setOverrides] = useState<PaperDollTransformOverrides>({});
  const [copyToast, setCopyToast] = useState<string | null>(null);

  // Matrix tab state
  const [matrixItemId, setMatrixItemId] = useState<string>(
    wardrobeDebugFocus?.itemId ?? COSMETIC_ITEMS[0]?.id ?? ''
  );
  const [matrixKeepBaseLoadout, setMatrixKeepBaseLoadout] = useState<boolean>(false);

  // Sheet tab state
  const [sheetSlotFilter, setSheetSlotFilter] = useState<'ALL' | CosmeticSlot>('ALL');
  const [sheetOnlyIssues, setSheetOnlyIssues] = useState<boolean>(false);

  // Audit tab state
  const [auditSeverityFilter, setAuditSeverityFilter] = useState<'ALL' | PaperDollIssueSeverity>(
    'ALL'
  );
  const [liveTelemetry, setLiveTelemetry] = useState<Record<string, LayerImageTelemetry>>({});
  const [probeRunning, setProbeRunning] = useState<boolean>(false);
  const [probeResults, setProbeResults] = useState<TextureProbeResult[] | null>(null);

  // Sync focus when opened from Wardrobe modal
  useEffect(() => {
    if (!wardrobeDebugFocus) return;
    if (wardrobeDebugFocus.charId && CHARACTER_RIGS[wardrobeDebugFocus.charId]) {
      setCharId(wardrobeDebugFocus.charId);
    }
    if (wardrobeDebugFocus.slot) {
      setActiveSlot(wardrobeDebugFocus.slot);
    }
    if (wardrobeDebugFocus.itemId) {
      const targetItem = COSMETIC_ITEMS_BY_ID[wardrobeDebugFocus.itemId];
      if (targetItem) {
        setActiveSlot(targetItem.slot);
        setMatrixItemId(targetItem.id);
        setSandboxByChar((prev) => ({
          ...prev,
          [wardrobeDebugFocus.charId]: {
            ...(prev[wardrobeDebugFocus.charId] ?? {}),
            [targetItem.slot]: targetItem.id,
          },
        }));
      }
    }
  }, [wardrobeDebugFocus]);

  // Clear live telemetry when character changes
  useEffect(() => {
    setLiveTelemetry({});
  }, [charId]);

  const currentEquipped = useMemo(
    () => sandboxByChar[charId] ?? {},
    [sandboxByChar, charId]
  );

  const slotItems = useMemo(() => {
    return COSMETIC_ITEMS.filter((item) => {
      if (item.slot !== activeSlot) return false;
      if (!showIncompatible && !isCosmeticCompatibleWithChar(item, charId)) return false;
      return true;
    });
  }, [activeSlot, charId, showIncompatible]);

  const activeEquippedItemId = currentEquipped[activeSlot];
  const activeEquippedItem = activeEquippedItemId
    ? COSMETIC_ITEMS_BY_ID[activeEquippedItemId]
    : undefined;

  const setCharSlotItem = useCallback(
    (targetChar: string, slot: CosmeticSlot, itemId: string | null) => {
      setSandboxByChar((prev) => {
        const nextEquipped = { ...(prev[targetChar] ?? {}) };
        if (itemId === null) {
          delete nextEquipped[slot];
        } else {
          nextEquipped[slot] = itemId;
        }
        return { ...prev, [targetChar]: nextEquipped };
      });
    },
    []
  );

  const cycleActiveSlotItem = useCallback(
    (delta: 1 | -1) => {
      const compatibleItems = slotItems.filter((i) => isCosmeticCompatibleWithChar(i, charId));
      if (compatibleItems.length === 0) return;
      const curIdx = activeEquippedItemId
        ? compatibleItems.findIndex((i) => i.id === activeEquippedItemId)
        : -1;
      const nextIdx =
        curIdx === -1
          ? delta > 0
            ? 0
            : compatibleItems.length - 1
          : (curIdx + delta + compatibleItems.length) % compatibleItems.length;
      const nextItem = compatibleItems[nextIdx];
      if (nextItem) {
        setCharSlotItem(charId, activeSlot, nextItem.id);
        setMatrixItemId(nextItem.id);
      }
    },
    [slotItems, activeEquippedItemId, charId, activeSlot, setCharSlotItem]
  );

  // Keyboard arrow cycling in Inspector tab (ignore when typing in inputs/selects)
  useEffect(() => {
    if (tab !== 'inspector') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        cycleActiveSlotItem(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        cycleActiveSlotItem(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, cycleActiveSlotItem]);

  const handleImageTelemetry = useCallback((key: string, info: LayerImageTelemetry) => {
    setLiveTelemetry((prev) => {
      const cur = prev[key];
      if (
        cur &&
        cur.src === info.src &&
        cur.status === info.status &&
        cur.naturalWidth === info.naturalWidth &&
        cur.naturalHeight === info.naturalHeight
      ) {
        return prev;
      }
      return { ...prev, [key]: info };
    });
  }, []);

  const currentMetrics = useMemo(
    () => computePaperDollLayerMetrics(charId, currentEquipped, overrides),
    [charId, currentEquipped, overrides]
  );

  const currentIssues = useMemo(
    () => auditPaperDollLoadout(charId, currentEquipped, overrides, liveTelemetry),
    [charId, currentEquipped, overrides, liveTelemetry]
  );

  const fullAudit = useMemo(
    () => auditAllPaperDollCombinations(overrides),
    [overrides]
  );

  const filteredAuditIssues = useMemo(() => {
    if (auditSeverityFilter === 'ALL') return fullAudit.issues;
    return fullAudit.issues.filter((i) => i.severity === auditSeverityFilter);
  }, [fullAudit.issues, auditSeverityFilter]);

  // Live tuner helpers
  const activeRigAnchor = resolveEffectiveRigAnchor(charId, activeSlot, overrides);
  const activeItemTf = activeEquippedItem
    ? resolveEffectiveItemTransform(activeEquippedItem, overrides)
    : null;

  const updateItemOverride = useCallback(
    (
      itemId: string,
      patch: Partial<{
        anchorOffsetX: number;
        anchorOffsetY: number;
        physicalScale: number;
        attachPointX: number;
        attachPointY: number;
        renderBehind: boolean;
      }>
    ) => {
      setOverrides((prev) => ({
        ...prev,
        items: {
          ...(prev.items ?? {}),
          [itemId]: {
            ...(prev.items?.[itemId] ?? {}),
            ...patch,
          },
        },
      }));
    },
    []
  );

  const updateRigOverride = useCallback(
    (
      targetChar: string,
      slot: CosmeticSlot,
      patch: Partial<{ x: number; y: number; scale: number; rotation: number }>
    ) => {
      const key = `${targetChar}:${slot}`;
      setOverrides((prev) => ({
        ...prev,
        rigAnchors: {
          ...(prev.rigAnchors ?? {}),
          [key]: {
            ...(prev.rigAnchors?.[key] ?? {}),
            ...patch,
          },
        },
      }));
    },
    []
  );

  const resetActiveTuning = useCallback(() => {
    setOverrides((prev) => {
      const nextItems = { ...(prev.items ?? {}) };
      if (activeEquippedItemId) delete nextItems[activeEquippedItemId];
      const nextRigs = { ...(prev.rigAnchors ?? {}) };
      delete nextRigs[`${charId}:${activeSlot}`];
      return { items: nextItems, rigAnchors: nextRigs };
    });
  }, [activeEquippedItemId, charId, activeSlot]);

  const patchSnippet = useMemo(
    () => formatOverridesSnippet(charId, activeSlot, activeEquippedItemId, overrides),
    [charId, activeSlot, activeEquippedItemId, overrides]
  );

  const handleCopySnippet = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(patchSnippet);
      setCopyToast('已複製修正參數至剪貼簿');
    } catch {
      setCopyToast('剪貼簿權限受限，請直接選取下方程式碼複製');
    }
    window.setTimeout(() => setCopyToast(null), 2200);
  }, [patchSnippet]);

  const handleSyncToStage = useCallback(() => {
    const map: Record<string, CharacterLoadout> = {};
    for (const cid of CHARACTER_IDS) {
      map[cid] = {
        characterId: cid,
        equipped: { ...(sandboxByChar[cid] ?? {}) },
      };
    }
    debugPreviewLoadoutsOnStage(map);
  }, [sandboxByChar, debugPreviewLoadoutsOnStage]);

  const handleJumpToIssue = useCallback((issue: PaperDollAuditIssue) => {
    setCharId(issue.charId);
    if (issue.code === 'VARIANT_CONFLICT') {
      const conflictLoadout = buildVariantConflictLoadout(issue.charId);
      setSandboxByChar((prev) => ({
        ...prev,
        [issue.charId]: conflictLoadout.equipped,
      }));
      setActiveSlot('expression');
    } else if (issue.itemId) {
      const item = COSMETIC_ITEMS_BY_ID[issue.itemId];
      if (item) {
        setActiveSlot(item.slot);
        setSandboxByChar((prev) => ({
          ...prev,
          [issue.charId]: { [item.slot]: item.id },
        }));
      }
    }
    setTab('inspector');
  }, []);

  const handleRunTextureProbe = useCallback(async () => {
    setProbeRunning(true);
    const targets: Array<{ key: string; label: string; src: string }> = [];
    for (const [cid, rig] of Object.entries(CHARACTER_RIGS)) {
      targets.push({
        key: `base:${cid}`,
        label: `${CHARACTER_DISPLAY_NAMES[cid] ?? cid} 原版立牌`,
        src: rig.baseBodyAsset,
      });
    }
    for (const item of COSMETIC_ITEMS) {
      targets.push({
        key: `item:${item.id}`,
        label: `${item.name}（主圖）`,
        src: item.assetPath,
      });
      if (item.foregroundAssetPath) {
        targets.push({
          key: `item-fg:${item.id}`,
          label: `${item.name}（前景遮擋層）`,
          src: item.foregroundAssetPath,
        });
      }
      if (item.perCharacterAssets) {
        for (const [cid, p] of Object.entries(item.perCharacterAssets)) {
          if (p === item.assetPath) continue;
          targets.push({
            key: `variant:${item.id}:${cid}`,
            label: `${item.name}（${CHARACTER_DISPLAY_NAMES[cid] ?? cid} 變體）`,
            src: p,
          });
        }
      }
    }
    for (const [comboKey, comboPath] of Object.entries(STANDEE_COMBO_ASSETS)) {
      targets.push({
        key: `combo:${comboKey}`,
        label: `組合立牌（${comboKey}）`,
        src: comboPath,
      });
    }

    const results: TextureProbeResult[] = await Promise.all(
      targets.map(
        (t) =>
          new Promise<TextureProbeResult>((resolve) => {
            const img = new Image();
            img.onload = () => {
              const ratio = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
              resolve({
                ...t,
                status: Math.abs(ratio - 1) > 0.08 ? 'non_square' : 'ok',
                naturalWidth: img.naturalWidth,
                naturalHeight: img.naturalHeight,
              });
            };
            img.onerror = () => {
              resolve({ ...t, status: 'error' });
            };
            img.src = t.src;
          })
      )
    );

    setProbeResults(results);
    setProbeRunning(false);
  }, []);

  // Contact sheet items (only compatible items by default, so exclusive items never appear on wrong characters)
  const sheetItems = useMemo(() => {
    const base =
      sheetSlotFilter === 'ALL'
        ? COSMETIC_ITEMS
        : COSMETIC_ITEMS.filter((i) => i.slot === sheetSlotFilter);
    return base.filter((item) => {
      if (!showIncompatible && !isCosmeticCompatibleWithChar(item, charId)) return false;
      if (!sheetOnlyIssues) return true;
      const issues = auditPaperDollLoadout(charId, { [item.slot]: item.id }, overrides);
      return issues.some((iss) => iss.severity === 'error' || iss.severity === 'warn');
    });
  }, [sheetSlotFilter, sheetOnlyIssues, showIncompatible, charId, overrides]);

  const matrixItem: CosmeticItem | undefined =
    COSMETIC_ITEMS_BY_ID[matrixItemId] ?? COSMETIC_ITEMS[0];

  const debugOverlayControls = (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1">
        {BACKDROP_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            data-testid={`pd-backdrop-${opt.id}`}
            onClick={() => setBackdrop(opt.id)}
            className={`craft-tab-btn craft-focus-ring px-2 py-1 text-xs ${
              backdrop === opt.id ? 'craft-tab-btn-active' : ''
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <span className="text-[#C89B6E]" aria-hidden="true">
        |
      </span>
      <button
        type="button"
        data-testid="pd-toggle-grid"
        onClick={() => setShowGrid((v) => !v)}
        className={`craft-tab-btn craft-focus-ring px-2 py-1 text-xs ${
          showGrid ? 'craft-tab-btn-active' : ''
        }`}
      >
        {showGrid ? '✓ 格線' : '格線'}
      </button>
      <button
        type="button"
        data-testid="pd-toggle-anchors"
        onClick={() => setShowAnchors((v) => !v)}
        className={`craft-tab-btn craft-focus-ring px-2 py-1 text-xs ${
          showAnchors ? 'craft-tab-btn-active' : ''
        }`}
      >
        {showAnchors ? '✓ 錨點' : '錨點'}
      </button>
      <button
        type="button"
        data-testid="pd-toggle-bboxes"
        onClick={() => setShowBBoxes((v) => !v)}
        className={`craft-tab-btn craft-focus-ring px-2 py-1 text-xs ${
          showBBoxes ? 'craft-tab-btn-active' : ''
        }`}
      >
        {showBBoxes ? '✓ 包圍盒' : '包圍盒'}
      </button>
    </div>
  );

  const probeErrors = probeResults?.filter((r) => r.status === 'error') ?? [];
  const probeNonSquare = probeResults?.filter((r) => r.status === 'non_square') ?? [];

  return (
    <ModalFrame
      id="paper-doll-debug"
      open
      onClose={() => setShowWardrobeDebug(false)}
      maxWidthClass="max-w-5xl"
      dialogTestId="paper-doll-debug-modal"
      closeButtonTestId="close-paper-doll-debug-btn"
      title="紙娃娃與全衣櫃除錯檢視台"
      subtitle={`無損試穿全 ${COSMETIC_ITEMS.length} 件造型・5 角色對比・座標即時微調・瑕疵自動診斷`}
      headerIcon={<CraftIcon assetKey="ui_btn_wardrobe" alt="紙娃娃除錯台" className="h-9 w-9" />}
      headerAccessory={
        <div className="hidden items-center gap-1.5 sm:flex">
          <StampBadge tone={fullAudit.countsBySeverity.error > 0 ? 'vermilion' : 'jade'}>
            異常 {fullAudit.countsBySeverity.error} / 警示 {fullAudit.countsBySeverity.warn}
          </StampBadge>
          {debugPreviewSavedLoadouts && <StampBadge tone="gold">3D 舞台預覽中</StampBadge>}
        </div>
      }
      bodyClassName="flex flex-col gap-3 p-0 sm:p-0"
    >
      {/* Top Mode Tabs + Global Stage Sync Controls */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#C89B6E]/55 bg-[#F4E6D0]/90 px-3.5 py-2 sm:px-5">
        <div role="tablist" aria-label="紙娃娃除錯分頁" className="flex flex-wrap gap-1.5">
          {(
            [
              ['inspector', '單角色試穿 & 微調'],
              ['matrix', '5 角色同穿對比'],
              ['sheet', `全 ${COSMETIC_ITEMS.length} 件檢閱牆`],
              ['audit', `自動瑕疵掃描 (${fullAudit.countsBySeverity.error + fullAudit.countsBySeverity.warn})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-testid={`pd-tab-${id}`}
              onClick={() => setTab(id)}
              className={`craft-tab-btn craft-focus-ring px-3 py-1.5 text-xs font-black sm:text-sm ${
                tab === id ? 'craft-tab-btn-active' : ''
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <PaperButton
            size="sm"
            variant="jade"
            data-testid="pd-sync-stage-btn"
            onClick={handleSyncToStage}
          >
            同步預覽到 3D 舞台
          </PaperButton>
          {debugPreviewSavedLoadouts && (
            <PaperButton
              size="sm"
              variant="washi"
              data-testid="pd-restore-stage-btn"
              onClick={debugRestoreStageLoadouts}
            >
              還原舞台存檔
            </PaperButton>
          )}
          <PaperButton
            size="sm"
            variant="gold"
            data-testid="pd-unlock-all-btn"
            onClick={() => debugUnlockAllCosmetics()}
          >
            全解鎖 ({ownedCosmeticIds.length}/{COSMETIC_ITEMS.length})
          </PaperButton>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 space-y-3.5 overflow-y-auto px-3.5 pb-4 sm:px-5">
        {/* ==================== TAB 1: SINGLE DOLL INSPECTOR ==================== */}
        {tab === 'inspector' && (
          <div className="space-y-3" data-testid="pd-panel-inspector">
            {/* Character Switcher + Quick Presets */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {CHARACTER_IDS.map((cid) => {
                  const count = Object.keys(sandboxByChar[cid] ?? {}).length;
                  return (
                    <PaperButton
                      key={cid}
                      size="sm"
                      variant={charId === cid ? 'gold' : 'washi'}
                      data-testid={`pd-char-${cid}`}
                      onClick={() => setCharId(cid)}
                    >
                      {CHARACTER_DISPLAY_NAMES[cid] ?? cid}
                      <span className="ml-1 text-xs opacity-75 tabular-nums">({count})</span>
                    </PaperButton>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <PaperButton
                  size="sm"
                  variant="washi"
                  data-testid="pd-preset-clear"
                  onClick={() => setSandboxByChar((prev) => ({ ...prev, [charId]: {} }))}
                >
                  清空全部
                </PaperButton>
                <PaperButton
                  size="sm"
                  variant="gold"
                  data-testid="pd-preset-stress"
                  onClick={() =>
                    setSandboxByChar((prev) => ({
                      ...prev,
                      [charId]: buildStressTestLoadout(charId).equipped,
                    }))
                  }
                >
                  8 槽滿裝
                </PaperButton>
                <PaperButton
                  size="sm"
                  variant="vermilion"
                  data-testid="pd-preset-conflict"
                  onClick={() => {
                    const loadout = buildVariantConflictLoadout(charId);
                    setSandboxByChar((prev) => ({ ...prev, [charId]: loadout.equipped }));
                    setActiveSlot('expression');
                  }}
                >
                  服裝+表情疊加測
                </PaperButton>
                <PaperButton
                  size="sm"
                  variant="washi"
                  data-testid="pd-preset-random"
                  onClick={() =>
                    setSandboxByChar((prev) => ({
                      ...prev,
                      [charId]: buildRandomCompatibleLoadout(charId).equipped,
                    }))
                  }
                >
                  隨機混搭
                </PaperButton>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[310px_minmax(0,1fr)]">
              {/* Left Column: Enlarged Paper Doll Stage + Overlay Controls + Diagnostics */}
              <div className="space-y-3">
                <div className="craft-card-washi space-y-2.5 p-3">
                  <PaperDollPreview
                    charId={charId}
                    equipped={currentEquipped}
                    sizeClassName="h-60 w-60 sm:h-68 sm:w-68"
                    testId="pd-inspector-preview"
                    debug={{
                      showGrid,
                      showAnchors,
                      showBBoxes,
                      backdrop,
                      hideBaseBody,
                      soloSlot: soloActiveSlot ? activeSlot : null,
                      highlightSlot: activeSlot,
                      zoom,
                      overrides,
                      onImageTelemetry: handleImageTelemetry,
                    }}
                  />

                  {/* Backdrop + Overlay + Zoom Controls */}
                  <div className="space-y-2 border-t border-[#C89B6E]/45 pt-2">
                    {debugOverlayControls}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        data-testid="pd-toggle-base"
                        onClick={() => setHideBaseBody((v) => !v)}
                        className={`craft-tab-btn craft-focus-ring px-2 py-1 text-xs ${
                          hideBaseBody ? 'craft-tab-btn-active' : ''
                        }`}
                      >
                        {hideBaseBody ? '✓ 已隱藏素體' : '隱藏素體'}
                      </button>
                      <button
                        type="button"
                        data-testid="pd-toggle-solo"
                        onClick={() => setSoloActiveSlot((v) => !v)}
                        className={`craft-tab-btn craft-focus-ring px-2 py-1 text-xs ${
                          soloActiveSlot ? 'craft-tab-btn-active' : ''
                        }`}
                      >
                        {soloActiveSlot
                          ? `✓ 僅顯示「${COSMETIC_SLOT_LABELS[activeSlot]}」`
                          : '單槽隔離'}
                      </button>
                      <div className="ml-auto flex items-center gap-1 tabular-nums">
                        {ZOOM_OPTIONS.map((z) => (
                          <button
                            key={z}
                            type="button"
                            onClick={() => setZoom(z)}
                            className={`craft-tab-btn craft-focus-ring px-2 py-1 text-xs ${
                              zoom === z ? 'craft-tab-btn-active' : ''
                            }`}
                          >
                            {z}x
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Base Standee & Diagnostics Readout */}
                <div className="craft-order-slip space-y-2 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2 font-black text-[#4A3525]">
                    <span>即時診斷（{CHARACTER_DISPLAY_NAMES[charId]}）</span>
                    <StampBadge
                      tone={
                        currentIssues.some((i) => i.severity === 'error')
                          ? 'vermilion'
                          : currentIssues.some((i) => i.severity === 'warn')
                            ? 'gold'
                            : 'jade'
                      }
                    >
                      {currentIssues.length === 0 ? '無異常' : `${currentIssues.length} 項提醒`}
                    </StampBadge>
                  </div>
                  <div className="break-all rounded-lg border border-[#C89B6E]/45 bg-[#FFF9ED] px-2 py-1 text-xs font-bold text-[#75563E]">
                    底圖：{currentMetrics.baseSrc.replace('/assets/', '')}
                    {currentMetrics.usingVariant ? '（變體立牌）' : '（原版立牌）'}
                  </div>

                  {currentIssues.length === 0 ? (
                    <p className="font-bold text-[#2F6150]">
                      目前穿搭組合在 256×256 骨架與貼圖載入中皆無偵測到異常。
                    </p>
                  ) : (
                    <ul className="space-y-1.5" data-testid="pd-current-issues">
                      {currentIssues.map((iss) => (
                        <li
                          key={iss.id}
                          className="rounded-lg border border-[#C89B6E]/55 bg-[#FFF8EE] p-2"
                        >
                          <div className="flex items-center gap-1.5 font-black text-[#4A3525]">
                            <StampBadge tone={SEVERITY_TONE[iss.severity]}>
                              {SEVERITY_LABEL[iss.severity]}
                            </StampBadge>
                            <span>{iss.message}</span>
                          </div>
                          {iss.detail && (
                            <p className="mt-1 font-bold leading-snug text-[#75563E]">
                              {iss.detail}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Right Column: Slot Selector, All-Items Picker & Live Transform Tuner */}
              <div className="min-w-0 space-y-3">
                {/* Slot Tabs */}
                <div className="flex flex-wrap gap-1.5">
                  {COSMETIC_SLOT_ORDER.map((slot) => {
                    const equippedId = currentEquipped[slot];
                    const countInSlot = COSMETIC_ITEMS.filter(
                      (i) =>
                        i.slot === slot &&
                        (showIncompatible || isCosmeticCompatibleWithChar(i, charId))
                    ).length;
                    const active = activeSlot === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        data-testid={`pd-slot-${slot}`}
                        onClick={() => setActiveSlot(slot)}
                        className={`craft-tab-btn craft-focus-ring px-2.5 py-1.5 text-xs tabular-nums ${
                          active ? 'craft-tab-btn-active' : ''
                        }`}
                      >
                        <span>{COSMETIC_SLOT_LABELS[slot]}</span>
                        <span className="opacity-70">({countInSlot})</span>
                        {equippedId && <span className="text-[#2F6150]">✓</span>}
                      </button>
                    );
                  })}
                </div>

                {/* Quick Cycle Bar */}
                <div className="craft-card-washi-inset flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <PaperButton
                      size="sm"
                      variant="washi"
                      data-testid="pd-cycle-prev"
                      onClick={() => cycleActiveSlotItem(-1)}
                    >
                      ◀ 上一件
                    </PaperButton>
                    <PaperButton
                      size="sm"
                      variant="washi"
                      data-testid="pd-unequip-slot"
                      disabled={!activeEquippedItemId}
                      onClick={() => setCharSlotItem(charId, activeSlot, null)}
                    >
                      卸下此槽
                    </PaperButton>
                    <PaperButton
                      size="sm"
                      variant="washi"
                      data-testid="pd-cycle-next"
                      onClick={() => cycleActiveSlotItem(1)}
                    >
                      下一件 ▶
                    </PaperButton>
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 font-bold text-[#4A3525]">
                    <input
                      type="checkbox"
                      checked={showIncompatible}
                      onChange={(e) => setShowIncompatible(e.target.checked)}
                      className="h-4 w-4 accent-[#C84B31]"
                    />
                    <span>顯示他角專屬（灰階鎖定）</span>
                  </label>
                </div>

                {/* Items Grid for Active Slot */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {slotItems.map((item) => {
                    const isEquipped = activeEquippedItemId === item.id;
                    const compatible = isCosmeticCompatibleWithChar(item, charId);
                    const isVariant = item.renderMode === 'character_variant';
                    return (
                      <div
                        key={item.id}
                        data-testid={`pd-item-${item.id}`}
                        className={`flex items-center justify-between gap-2 p-2.5 text-xs ${
                          !compatible
                            ? 'craft-card-washi-inset opacity-45 grayscale'
                            : isEquipped
                              ? 'craft-order-slip craft-order-slip-ready'
                              : 'craft-card-washi'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[#7A4E2D]/55 bg-[#FFF9ED] p-1">
                            <img
                              src={getCosmeticThumbPath(item.assetPath)}
                              alt={item.name}
                              onError={(e) => {
                                if (e.currentTarget.src !== item.assetPath) {
                                  e.currentTarget.src = item.assetPath;
                                }
                              }}
                              decoding="async"
                              draggable={false}
                              className="h-9 w-9 object-contain"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1 font-black">
                              <span className="truncate text-sm text-[#4A3525]">{item.name}</span>
                              <StampBadge tone={RARITY_TONE[item.rarity]}>{item.rarity}</StampBadge>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs font-bold text-[#75563E]">
                              <span>
                                {isVariant
                                  ? '立牌變體'
                                  : item.fullCanvas
                                    ? '臉部貼層'
                                    : '貼片掛件'}
                              </span>
                              {!compatible && <StampBadge tone="wood">他角專屬</StampBadge>}
                              {item.renderBehind && <StampBadge tone="wood">後層</StampBadge>}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <PaperButton
                            size="sm"
                            variant={
                              !compatible ? 'washi' : isEquipped ? 'jade' : 'gold'
                            }
                            data-testid={`pd-tryon-${item.id}`}
                            disabled={!compatible}
                            onClick={() => {
                              if (!compatible) return;
                              setCharSlotItem(charId, item.slot, isEquipped ? null : item.id);
                              setMatrixItemId(item.id);
                            }}
                          >
                            {!compatible ? '不可穿' : isEquipped ? '✓ 試穿中' : '試穿'}
                          </PaperButton>
                          <button
                            type="button"
                            title="在 5 角色對比檢視此件"
                            onClick={() => {
                              setMatrixItemId(item.id);
                              setTab('matrix');
                            }}
                            className="craft-tab-btn craft-focus-ring px-2 py-2 text-xs font-black"
                          >
                            5角
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Live Coordinate & Scale Tuner */}
                <div className="craft-card-washi space-y-2.5 p-3 text-xs" data-testid="pd-tuner">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-black text-[#4A3525]">
                      即時座標微調器（{CHARACTER_DISPLAY_NAMES[charId]} ·{' '}
                      {COSMETIC_SLOT_LABELS[activeSlot]}
                      {activeEquippedItem ? ` · ${activeEquippedItem.name}` : ''}）
                    </div>
                    <div className="flex items-center gap-1.5">
                      <PaperButton size="sm" variant="washi" onClick={resetActiveTuning}>
                        重設此槽
                      </PaperButton>
                      <PaperButton
                        size="sm"
                        variant="jade"
                        data-testid="pd-copy-snippet"
                        onClick={handleCopySnippet}
                      >
                        複製修正參數
                      </PaperButton>
                    </div>
                  </div>

                  {copyToast && (
                    <div className="rounded-lg border border-[#2F7D5B] bg-[#E8F6EE] px-2.5 py-1 font-bold text-[#2F6150]">
                      {copyToast}
                    </div>
                  )}

                  {activeRigAnchor && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {/* Rig Anchor Controls */}
                      <div className="craft-card-washi-inset space-y-2 p-2.5 tabular-nums">
                        <div className="break-all font-black text-[#8C5E35]">
                          角色骨架錨點（{charId}.{activeSlot}）
                        </div>
                        <label className="flex items-center justify-between gap-2 font-bold">
                          <span>anchor.x: {Math.round(activeRigAnchor.x)}</span>
                          <input
                            type="range"
                            min={0}
                            max={256}
                            step={1}
                            value={activeRigAnchor.x}
                            onChange={(e) =>
                              updateRigOverride(charId, activeSlot, { x: Number(e.target.value) })
                            }
                            className="w-32 accent-[#C84B31]"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 font-bold">
                          <span>anchor.y: {Math.round(activeRigAnchor.y)}</span>
                          <input
                            type="range"
                            min={0}
                            max={256}
                            step={1}
                            value={activeRigAnchor.y}
                            onChange={(e) =>
                              updateRigOverride(charId, activeSlot, { y: Number(e.target.value) })
                            }
                            className="w-32 accent-[#C84B31]"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 font-bold">
                          <span>anchor.scale: {activeRigAnchor.scale.toFixed(2)}</span>
                          <input
                            type="range"
                            min={0.3}
                            max={2.0}
                            step={0.02}
                            value={activeRigAnchor.scale}
                            onChange={(e) =>
                              updateRigOverride(charId, activeSlot, {
                                scale: Number(e.target.value),
                              })
                            }
                            className="w-32 accent-[#C84B31]"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 font-bold">
                          <span>rotation: {Math.round(activeRigAnchor.rotation)}°</span>
                          <input
                            type="range"
                            min={-45}
                            max={45}
                            step={1}
                            value={activeRigAnchor.rotation}
                            onChange={(e) =>
                              updateRigOverride(charId, activeSlot, {
                                rotation: Number(e.target.value),
                              })
                            }
                            className="w-32 accent-[#C84B31]"
                          />
                        </label>
                      </div>

                      {/* Item-Level Controls */}
                      <div className="craft-card-washi-inset space-y-2 p-2.5 tabular-nums">
                        <div className="font-black text-[#8C5E35]">
                          道具偏移與掛點（{activeEquippedItem?.id ?? '尚未選取試穿道具'}）
                        </div>
                        {activeEquippedItem && activeItemTf ? (
                          <>
                            <label className="flex items-center justify-between gap-2 font-bold">
                              <span>offset.x: {Math.round(activeItemTf.anchorOffsetX)}</span>
                              <input
                                type="range"
                                min={-80}
                                max={80}
                                step={1}
                                value={activeItemTf.anchorOffsetX}
                                onChange={(e) =>
                                  updateItemOverride(activeEquippedItem.id, {
                                    anchorOffsetX: Number(e.target.value),
                                  })
                                }
                                className="w-32 accent-[#2F7D5B]"
                              />
                            </label>
                            <label className="flex items-center justify-between gap-2 font-bold">
                              <span>offset.y: {Math.round(activeItemTf.anchorOffsetY)}</span>
                              <input
                                type="range"
                                min={-80}
                                max={80}
                                step={1}
                                value={activeItemTf.anchorOffsetY}
                                onChange={(e) =>
                                  updateItemOverride(activeEquippedItem.id, {
                                    anchorOffsetY: Number(e.target.value),
                                  })
                                }
                                className="w-32 accent-[#2F7D5B]"
                              />
                            </label>
                            <label className="flex items-center justify-between gap-2 font-bold">
                              <span>physicalScale: {activeItemTf.physicalScale.toFixed(2)}</span>
                              <input
                                type="range"
                                min={0.2}
                                max={2.2}
                                step={0.02}
                                value={activeItemTf.physicalScale}
                                onChange={(e) =>
                                  updateItemOverride(activeEquippedItem.id, {
                                    physicalScale: Number(e.target.value),
                                  })
                                }
                                className="w-32 accent-[#2F7D5B]"
                              />
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="flex flex-col gap-0.5 font-bold">
                                <span>attachX: {activeItemTf.attachPointX.toFixed(2)}</span>
                                <input
                                  type="range"
                                  min={0}
                                  max={1}
                                  step={0.02}
                                  value={activeItemTf.attachPointX}
                                  onChange={(e) =>
                                    updateItemOverride(activeEquippedItem.id, {
                                      attachPointX: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-[#2F7D5B]"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5 font-bold">
                                <span>attachY: {activeItemTf.attachPointY.toFixed(2)}</span>
                                <input
                                  type="range"
                                  min={0}
                                  max={1}
                                  step={0.02}
                                  value={activeItemTf.attachPointY}
                                  onChange={(e) =>
                                    updateItemOverride(activeEquippedItem.id, {
                                      attachPointY: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-[#2F7D5B]"
                                />
                              </label>
                            </div>
                            <label className="flex cursor-pointer items-center gap-1.5 font-bold">
                              <input
                                type="checkbox"
                                checked={activeItemTf.renderBehind}
                                onChange={(e) =>
                                  updateItemOverride(activeEquippedItem.id, {
                                    renderBehind: e.target.checked,
                                  })
                                }
                                className="h-4 w-4 accent-[#2F7D5B]"
                              />
                              <span>renderBehind（繪製於角色立牌後方）</span>
                            </label>
                          </>
                        ) : (
                          <p className="font-bold text-[#75563E]">
                            請先在上方選取此槽位的一件造型試穿，即可微調偏移、縮放與掛點。
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <pre className="overflow-x-auto rounded-lg border border-[#C89B6E]/55 bg-[#FFF9ED] p-2 font-mono text-xs text-[#4A3525]">
                    {patchSnippet}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: 5-CHARACTER MATRIX ==================== */}
        {tab === 'matrix' && (
          <div className="space-y-3" data-testid="pd-panel-matrix">
            <div className="craft-card-washi flex flex-wrap items-center justify-between gap-2.5 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <label className="font-black text-[#4A3525]">
                  檢視造型：
                  <select
                    data-testid="pd-matrix-item-select"
                    value={matrixItem?.id ?? ''}
                    onChange={(e) => setMatrixItemId(e.target.value)}
                    className="ml-1.5 rounded-lg border-2 border-[#7A4E2D] bg-[#FFF9ED] px-2.5 py-1.5 text-xs font-bold text-[#4A3525]"
                  >
                    {COSMETIC_SLOT_ORDER.map((slot) => (
                      <optgroup key={slot} label={COSMETIC_SLOT_LABELS[slot]}>
                        {COSMETIC_ITEMS.filter((i) => i.slot === slot).map((item) => (
                          <option key={item.id} value={item.id}>
                            [{item.rarity}] {item.name} ({item.id})
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>

                <label className="flex cursor-pointer items-center gap-1.5 font-bold text-[#4A3525]">
                  <input
                    type="checkbox"
                    checked={matrixKeepBaseLoadout}
                    onChange={(e) => setMatrixKeepBaseLoadout(e.target.checked)}
                    className="h-4 w-4 accent-[#C84B31]"
                  />
                  <span>疊加各角色目前試穿穿搭</span>
                </label>
              </div>
              {debugOverlayControls}
            </div>

            {matrixItem && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {CHARACTER_IDS.map((cid) => {
                  const compatible = isCosmeticCompatibleWithChar(matrixItem, cid);
                  const equipped: Partial<Record<CosmeticSlot, string>> = !compatible
                    ? {}
                    : matrixKeepBaseLoadout
                      ? { ...(sandboxByChar[cid] ?? {}), [matrixItem.slot]: matrixItem.id }
                      : { [matrixItem.slot]: matrixItem.id };
                  const issues = compatible ? auditPaperDollLoadout(cid, equipped, overrides) : [];
                  const hasError = issues.some((i) => i.severity === 'error');
                  const hasWarn = issues.some((i) => i.severity === 'warn');

                  return (
                    <button
                      key={cid}
                      type="button"
                      disabled={!compatible}
                      data-testid={`pd-matrix-card-${cid}`}
                      onClick={() => {
                        if (!compatible) return;
                        setCharId(cid);
                        setActiveSlot(matrixItem.slot);
                        setSandboxByChar((prev) => ({
                          ...prev,
                          [cid]: equipped,
                        }));
                        setTab('inspector');
                      }}
                      className={`flex flex-col items-center gap-2 p-2.5 text-left ${
                        !compatible
                          ? 'craft-card-washi-inset cursor-not-allowed opacity-40 grayscale'
                          : 'craft-card-washi craft-press craft-focus-ring cursor-pointer'
                      }`}
                    >
                      <PaperDollPreview
                        charId={cid}
                        equipped={equipped}
                        sizeClassName="h-36 w-36 sm:h-40 sm:w-40"
                        testId={`pd-matrix-preview-${cid}`}
                        debug={{
                          showGrid,
                          showAnchors,
                          showBBoxes,
                          backdrop,
                          highlightSlot: compatible ? matrixItem.slot : null,
                          overrides,
                        }}
                      />
                      <div className="flex w-full flex-wrap items-center justify-center gap-1 text-xs">
                        {!compatible && <StampBadge tone="wood">不可穿（非專屬）</StampBadge>}
                        {hasError && <StampBadge tone="vermilion">異常</StampBadge>}
                        {!hasError && hasWarn && <StampBadge tone="gold">超框警告</StampBadge>}
                        {compatible && !hasError && !hasWarn && (
                          <StampBadge tone="jade">對齊正常</StampBadge>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 3: ALL-32 CONTACT SHEET ==================== */}
        {tab === 'sheet' && (
          <div className="space-y-3" data-testid="pd-panel-sheet">
            <div className="craft-card-washi space-y-2.5 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {CHARACTER_IDS.map((cid) => (
                    <PaperButton
                      key={cid}
                      size="sm"
                      variant={charId === cid ? 'gold' : 'washi'}
                      onClick={() => setCharId(cid)}
                    >
                      {CHARACTER_DISPLAY_NAMES[cid]}
                    </PaperButton>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-1.5 font-bold text-[#4A3525]">
                    <input
                      type="checkbox"
                      checked={showIncompatible}
                      onChange={(e) => setShowIncompatible(e.target.checked)}
                      className="h-4 w-4 accent-[#C84B31]"
                    />
                    <span>顯示他角專屬（灰階鎖定）</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5 font-bold text-[#4A3525]">
                    <input
                      type="checkbox"
                      checked={sheetOnlyIssues}
                      onChange={(e) => setSheetOnlyIssues(e.target.checked)}
                      className="h-4 w-4 accent-[#C84B31]"
                    />
                    <span>僅顯示有異常/警告</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setSheetSlotFilter('ALL')}
                    className={`craft-tab-btn craft-focus-ring px-2.5 py-1 text-xs ${
                      sheetSlotFilter === 'ALL' ? 'craft-tab-btn-active' : ''
                    }`}
                  >
                    全部 ({COSMETIC_ITEMS.length})
                  </button>
                  {COSMETIC_SLOT_ORDER.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setSheetSlotFilter(slot)}
                      className={`craft-tab-btn craft-focus-ring px-2.5 py-1 text-xs ${
                        sheetSlotFilter === slot ? 'craft-tab-btn-active' : ''
                      }`}
                    >
                      {COSMETIC_SLOT_LABELS[slot]}
                    </button>
                  ))}
                </div>
                {debugOverlayControls}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
              {sheetItems.map((item) => {
                const compatible = isCosmeticCompatibleWithChar(item, charId);
                const equipped: Partial<Record<CosmeticSlot, string>> = compatible
                  ? { [item.slot]: item.id }
                  : {};
                const issues = compatible ? auditPaperDollLoadout(charId, equipped, overrides) : [];
                const topIssue = issues.find((i) => i.severity === 'error' || i.severity === 'warn');

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!compatible}
                    data-testid={`pd-sheet-card-${item.id}`}
                    onClick={() => {
                      if (!compatible) return;
                      setActiveSlot(item.slot);
                      setSandboxByChar((prev) => ({
                        ...prev,
                        [charId]: { ...(prev[charId] ?? {}), [item.slot]: item.id },
                      }));
                      setTab('inspector');
                    }}
                    className={`flex flex-col items-center gap-1.5 p-2 text-left text-xs ${
                      !compatible
                        ? 'craft-card-washi-inset cursor-not-allowed opacity-40 grayscale'
                        : topIssue
                          ? 'craft-order-slip craft-press craft-focus-ring cursor-pointer'
                          : 'craft-card-washi craft-press craft-focus-ring cursor-pointer'
                    }`}
                  >
                    <PaperDollPreview
                      charId={charId}
                      equipped={equipped}
                      sizeClassName="h-32 w-32 sm:h-36 sm:w-36"
                      hideNameTag
                      testId={`pd-sheet-preview-${item.id}`}
                      debug={{
                        showGrid,
                        showAnchors: false,
                        showBBoxes,
                        backdrop,
                        highlightSlot: item.slot,
                        overrides,
                      }}
                    />
                    <div className="w-full space-y-0.5 text-center">
                      <div className="truncate font-black text-[#4A3525]">{item.name}</div>
                      <div className="flex flex-wrap items-center justify-center gap-1">
                        <StampBadge tone={RARITY_TONE[item.rarity]}>{item.rarity}</StampBadge>
                        <StampBadge tone="wood">{COSMETIC_SLOT_LABELS[item.slot]}</StampBadge>
                        {!compatible && <StampBadge tone="vermilion">跨角</StampBadge>}
                        {topIssue && (
                          <StampBadge tone={SEVERITY_TONE[topIssue.severity]}>
                            {topIssue.code === 'CANVAS_OVERFLOW' ? '超框' : '異常'}
                          </StampBadge>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== TAB 4: AUTOMATED FLAW AUDIT ==================== */}
        {tab === 'audit' && (
          <div className="space-y-3" data-testid="pd-panel-audit">
            <div className="craft-order-slip flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
              <div className="space-y-1">
                <div className="text-sm font-black text-[#4A3525] tabular-nums">
                  靜態組合掃描完成：共檢查 {fullAudit.totalCombinations} 組角色×造型 ＋ 雙變體疊圖測試
                </div>
                <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                  <StampBadge tone="vermilion">嚴重：{fullAudit.countsBySeverity.error}</StampBadge>
                  <StampBadge tone="gold">警告：{fullAudit.countsBySeverity.warn}</StampBadge>
                  <StampBadge tone="wood">提示：{fullAudit.countsBySeverity.info}</StampBadge>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', 'error', 'warn', 'info'] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setAuditSeverityFilter(sev)}
                    className={`craft-tab-btn craft-focus-ring px-2.5 py-1 text-xs ${
                      auditSeverityFilter === sev ? 'craft-tab-btn-active' : ''
                    }`}
                  >
                    {sev === 'ALL' ? '全部' : SEVERITY_LABEL[sev]}
                  </button>
                ))}
                <PaperButton
                  size="sm"
                  variant="gold"
                  data-testid="pd-run-texture-probe"
                  disabled={probeRunning}
                  onClick={handleRunTextureProbe}
                >
                  {probeRunning ? '探測貼圖中…' : '實測載入全部貼圖與尺寸'}
                </PaperButton>
              </div>
            </div>

            {probeResults && (
              <div className="craft-card-washi space-y-2 p-3 text-xs" data-testid="pd-probe-results">
                <div className="flex flex-wrap items-center justify-between gap-2 font-black text-[#4A3525] tabular-nums">
                  <span>貼圖實測結果：共探測 {probeResults.length} 張立牌與造型圖檔</span>
                  <div className="flex gap-1.5">
                    <StampBadge tone={probeErrors.length > 0 ? 'vermilion' : 'jade'}>
                      載入失敗 {probeErrors.length}
                    </StampBadge>
                    <StampBadge tone={probeNonSquare.length > 0 ? 'gold' : 'jade'}>
                      非 1:1 比例 {probeNonSquare.length}
                    </StampBadge>
                  </div>
                </div>
                {probeErrors.length === 0 && probeNonSquare.length === 0 ? (
                  <p className="font-bold text-[#2F6150]">
                    全部 {probeResults.length} 張貼圖皆正常載入且符合 1:1 方形骨架比例！
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {[...probeErrors, ...probeNonSquare].map((r) => (
                      <li
                        key={r.key}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C89B6E]/55 bg-[#FFF9ED] px-2.5 py-1.5"
                      >
                        <span className="font-bold text-[#4A3525]">
                          {r.label} — <code className="text-xs">{r.src}</code>
                        </span>
                        <StampBadge tone={r.status === 'error' ? 'vermilion' : 'gold'}>
                          {r.status === 'error'
                            ? '404 / 載入失敗'
                            : `${r.naturalWidth}×${r.naturalHeight}`}
                        </StampBadge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="space-y-2">
              {filteredAuditIssues.length === 0 ? (
                <div className="craft-card-washi p-4 text-center text-sm font-black text-[#2F6150]">
                  此篩選條件下沒有偵測到紙娃娃異常。
                </div>
              ) : (
                filteredAuditIssues.map((iss) => (
                  <div
                    key={iss.id}
                    data-testid={`pd-audit-issue-${iss.code}`}
                    className="craft-card-washi flex flex-wrap items-center justify-between gap-2.5 p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-black text-[#4A3525]">
                        <StampBadge tone={SEVERITY_TONE[iss.severity]}>
                          {SEVERITY_LABEL[iss.severity]}
                        </StampBadge>
                        <StampBadge tone="wood">
                          {CHARACTER_DISPLAY_NAMES[iss.charId] ?? iss.charId}
                        </StampBadge>
                        <span>{iss.message}</span>
                      </div>
                      {iss.detail && (
                        <p className="font-bold leading-snug text-[#75563E]">{iss.detail}</p>
                      )}
                    </div>
                    <PaperButton
                      size="sm"
                      variant="gold"
                      onClick={() => handleJumpToIssue(iss)}
                    >
                      立即定位試穿
                    </PaperButton>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}
