import { useEffect } from 'react';
import { JOKERS, LEADERBOARD_WORLDVIEW_COPY } from '../data';
import type { LayoutDebugSnapshot } from '../scene/DioramaGameController';
import { useGameStore } from '../store/useGameStore';
import type { DebugJumpTargetId } from '../types/debug';

declare global {
  interface Window {
    __qiGame?: {
      store: typeof useGameStore;
      jumpSection: (targetId: DebugJumpTargetId) => boolean;
      jumpDay: (day: number) => void;
      setMockDate: (iso: string | null) => void;
      openWardrobeDebug: (focus?: { charId: string; slot?: import('../types/cosmetics').CosmeticSlot; itemId?: string }) => void;
      unlockAllCosmetics: () => number;
      equipStressTest: () => void;
      restoreStageLoadouts: () => void;
    };
  }
}

const JUMP_TARGETS: Array<{ id: DebugJumpTargetId; label: string }> = [
  { id: 'title', label: '標題鐵捲門' },
  { id: 'season_select', label: '月制賽季選檔' },
  { id: 'season_summary', label: '賽季結算紙籤' },
  { id: 'starter_select', label: '流派選擇' },
  { id: 'day_1', label: 'Day 1 可玩盤面' },
  { id: 'day_7_boss', label: 'Day 7 雷劫天尊' },
  { id: 'endless', label: '無盡夜市' },
  { id: 'fever', label: '狂熱搖搖杯' },
  { id: 'stage_settle_win', label: '日結算 (通關)' },
  { id: 'stage_settle_lose', label: '日結算 (失敗)' },
  { id: 'shop', label: '夜市批發店' },
  { id: 'gacha', label: '衣櫃與扭蛋' },
  { id: 'wardrobe_debug', label: '紙娃娃除錯台' },
  { id: 'recipe_book', label: '靈茶圖鑑' },
  { id: 'day_guide', label: '每日營業指南' },
  { id: 'weekend_market', label: '週末巷口市集' },
  { id: 'event_codex', label: '活動集章冊' },
];

interface DebugOverlayProps {
  open: boolean;
  onClose: () => void;
  layoutDebug?: LayoutDebugSnapshot | null;
  showLayoutOverlay?: boolean;
  onToggleLayoutOverlay?: () => void;
}

export function DebugOverlay({
  open,
  onClose,
  layoutDebug,
  showLayoutOverlay = false,
  onToggleLayoutOverlay,
}: DebugOverlayProps) {
  const debugJumpDay = useGameStore((s) => s.debugJumpDay);
  const debugAddResources = useGameStore((s) => s.debugAddResources);
  const debugAddJoker = useGameStore((s) => s.debugAddJoker);
  const debugSpawnItem = useGameStore((s) => s.debugSpawnItem);
  const debugClearSave = useGameStore((s) => s.debugClearSave);
  const openLeaderboardModal = useGameStore((s) => s.openLeaderboardModal);
  const startGachaTheaterPreview = useGameStore((s) => s.startGachaTheaterPreview);
  const setShowWardrobeDebug = useGameStore((s) => s.setShowWardrobeDebug);
  const debugUnlockAllCosmetics = useGameStore((s) => s.debugUnlockAllCosmetics);
  const debugEquipStressTestOnStage = useGameStore((s) => s.debugEquipStressTestOnStage);
  const debugRestoreStageLoadouts = useGameStore((s) => s.debugRestoreStageLoadouts);
  const debugPreviewSavedLoadouts = useGameStore((s) => s.debugPreviewSavedLoadouts);
  const debugInjectPreviousSeasonLeaderboard = useGameStore(
    (s) => s.debugInjectPreviousSeasonLeaderboard
  );

  useEffect(() => {
    const runJump = (targetId: DebugJumpTargetId) => {
      const ok = useGameStore.getState().debugJumpSection(targetId);
      if (targetId === 'day_1' || targetId === 'day_7_boss' || targetId === 'endless') {
        // Ensure unobstructed playable 3D board immediately
        useGameStore.setState({ activeDayGuideDay: null });
      }
      return ok;
    };

    window.__qiGame = {
      store: useGameStore,
      jumpSection: runJump,
      jumpDay: (day: number) => useGameStore.getState().debugJumpDay(day),
      setMockDate: (iso: string | null) => {
        useGameStore.getState().setMockClockIso(iso);
      },
      openWardrobeDebug: (focus) => {
        useGameStore.getState().setShowWardrobeDebug(true, focus ?? null);
      },
      unlockAllCosmetics: () => useGameStore.getState().debugUnlockAllCosmetics(),
      equipStressTest: () => useGameStore.getState().debugEquipStressTestOnStage(),
      restoreStageLoadouts: () => useGameStore.getState().debugRestoreStageLoadouts(),
    };

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const jump = params.get('jump') as DebugJumpTargetId | null;
      if (jump) {
        // Execute reliably after initial store hydration
        queueMicrotask(() => {
          runJump(jump);
        });
      }
    }
  }, []);

  const layoutVisualOverlay =
    showLayoutOverlay && layoutDebug ? (
      <div
        data-testid="layout-debug-overlay"
        className="pointer-events-none fixed inset-0 z-40 overflow-hidden text-xs font-bold text-[#4A3525]"
      >
        <svg className="h-full w-full">
          {/* Board Outer Frame Polygon */}
          <polygon
            points={layoutDebug.anchors.boardCorners
              .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
              .join(' ')}
            fill="rgba(244, 185, 66, 0.12)"
            stroke="#E85D4A"
            strokeWidth="2"
            strokeDasharray="6 4"
          />
          {/* Bobo vertical span: head -> chin -> waist -> feet */}
          <line
            x1={layoutDebug.anchors.boboHead.x}
            y1={layoutDebug.anchors.boboHead.y}
            x2={layoutDebug.anchors.boboFeet.x}
            y2={layoutDebug.anchors.boboFeet.y}
            stroke="#2F855A"
            strokeWidth="2.5"
          />
          <circle cx={layoutDebug.anchors.boboHead.x} cy={layoutDebug.anchors.boboHead.y} r="4" fill="#2F855A" />
          <circle cx={layoutDebug.anchors.boboChin.x} cy={layoutDebug.anchors.boboChin.y} r="4" fill="#F4B942" />
          <circle cx={layoutDebug.anchors.counterTop.x} cy={layoutDebug.anchors.counterTop.y} r="4" fill="#C84B31" />
          <circle cx={layoutDebug.anchors.awningBottom.x} cy={layoutDebug.anchors.awningBottom.y} r="4" fill="#4A89B8" />
        </svg>
        <div className="absolute right-2 bottom-2 rounded-xl border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-2.5 py-1.5 text-xs tabular-nums shadow-[0_3px_0_#4A3525]">
          <div>
            {layoutDebug.viewport.width}×{layoutDebug.viewport.height} ({layoutDebug.viewport.breakpoint}) · focus:{layoutDebug.cameraFocus}
          </div>
          <div>
            board:{layoutDebug.boardRectVw}vw (bot {layoutDebug.boardBottomDvh}dvh, cell {layoutDebug.cellPx}px) · shop:{layoutDebug.storefrontDvh}dvh
          </div>
          <div>
            bobo:{Math.round(layoutDebug.boboVisibleRatio * 100)}% (chin+{layoutDebug.boboChinAboveCounterPx}px, awning+{layoutDebug.boboHeadBelowAwningPx}px) · binGap:{layoutDebug.recycleGapToBoardPx}px
          </div>
        </div>
      </div>
    ) : null;

  if (!open) return layoutVisualOverlay;

  return (
    <>
      {layoutVisualOverlay}
      <div className="fixed inset-y-0 right-0 z-50 flex w-72 flex-col border-l-[3px] border-[#4A3525] bg-[#FFF8EE] p-4 text-xs text-[#4A3525] shadow-[0_8px_24px_rgba(74,53,37,0.32)]">
      <div className="flex items-center justify-between border-b-2 border-[#4A3525]/20 pb-2">
        <span className="text-sm font-black">🛠️ Debug 跳轉面板</span>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded-lg border border-[#4A3525] bg-[#F5E6D3] px-2 py-0.5 font-black"
        >
          ✕
        </button>
      </div>

      <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
        <div>
          <div className="mb-1.5 font-black text-[#8C5E35]">場景 / 階段跳轉</div>
          <div className="grid grid-cols-2 gap-1.5">
            {JUMP_TARGETS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  window.__qiGame?.jumpSection(t.id);
                }}
                className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#F5E6D3] px-2 py-1.5 text-left font-bold hover:bg-[#FFF3C4]"
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 font-black text-[#8C5E35]">🎬 扭蛋劇場無損預覽</div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['single_ssr_fakeout', '單抽 SSR 反轉'],
                ['ten_ssr_double', '十連 SSR 雙黃'],
                ['ten_sr', '十連 SR 紫暮'],
                ['ten_common', '十連全凡'],
              ] as const
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                data-testid={`debug-gacha-preview-${preset}`}
                onClick={() => {
                  onClose();
                  startGachaTheaterPreview(preset);
                }}
                className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#FFF1BE] px-2 py-1.5 text-left font-bold hover:bg-[#F4B942]"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 font-black text-[#8C5E35]">🎎 紙娃娃與全衣櫃除錯</div>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              data-testid="debug-open-paperdoll-workbench"
              onClick={() => {
                onClose();
                setShowWardrobeDebug(true);
              }}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#FFE6B8] px-2.5 py-1.5 text-left font-black hover:bg-[#F4B942]"
            >
              開啟紙娃娃＆全衣櫃除錯台
            </button>
            <button
              type="button"
              data-testid="debug-unlock-all-cosmetics"
              onClick={() => {
                debugUnlockAllCosmetics();
              }}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#D8E8C8] px-2.5 py-1.5 text-left font-bold hover:bg-[#C3DFAC]"
            >
              一鍵解鎖全部 32 件衣櫃造型
            </button>
            <button
              type="button"
              data-testid="debug-equip-stress-test"
              onClick={() => {
                debugEquipStressTestOnStage();
              }}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#EFE3F7] px-2.5 py-1.5 text-left font-bold hover:bg-[#DFC9EE]"
            >
              5 角色 8 槽滿裝預覽（不寫入存檔）
            </button>
            {debugPreviewSavedLoadouts && (
              <button
                type="button"
                data-testid="debug-restore-stage-loadouts"
                onClick={() => {
                  debugRestoreStageLoadouts();
                }}
                className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#F5E6D3] px-2.5 py-1.5 text-left font-bold hover:bg-[#EAD2B5]"
              >
                還原原始衣櫃穿搭
              </button>
            )}
          </div>
        </div>

        <div>
          <div className="mb-1.5 font-black text-[#8C5E35]">快速測試操作</div>
          <div className="flex flex-col gap-1.5">
            {onToggleLayoutOverlay && (
              <button
                type="button"
                data-testid="toggle-layout-debug-overlay"
                onClick={onToggleLayoutOverlay}
                className={`cursor-pointer rounded-xl border border-[#4A3525] px-2.5 py-1.5 font-bold ${
                  showLayoutOverlay ? 'bg-[#8CD790]' : 'bg-[#EAF6FF]'
                }`}
              >
                {showLayoutOverlay ? '✓ 構圖量測標線已開啟' : '開啟構圖量測標線 Overlay'}
              </button>
            )}
            <button
              type="button"
              onClick={() => debugAddResources(10, 50, 50)}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#FFF3C4] px-2.5 py-1.5 font-bold"
            >
              +10 步 / +50 金 / +50% 狂熱
            </button>
            <button
              type="button"
              onClick={() => debugSpawnItem('tea_3')}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#D8E8C8] px-2.5 py-1.5 font-bold"
            >
              生成 Lv.3 珍奶
            </button>
            <button
              type="button"
              onClick={() => {
                const firstJoker = JOKERS[0]?.id;
                if (firstJoker) debugAddJoker(firstJoker);
              }}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#EFE3F7] px-2.5 py-1.5 font-bold"
            >
              裝備測試法寶
            </button>
            <button
              type="button"
              onClick={() => debugJumpDay(2)}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#F5E6D3] px-2.5 py-1.5 font-bold"
            >
              跳轉 Day 2（3合1 / 詞條）
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                openLeaderboardModal('season');
              }}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#FFF3C4] px-2.5 py-1.5 font-bold"
            >
              開啟宗門打工檢定榜
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                debugInjectPreviousSeasonLeaderboard();
              }}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#FFE0B5] px-2.5 py-1.5 font-bold"
            >
              注入上月榜單並觸發月結算
            </button>
            <button
              type="button"
              onClick={() => useGameStore.getState().setMockClockIso('2026-12-16T12:00:00+08:00')}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#E8D5BE] px-2.5 py-1.5 font-bold"
            >
              假時鐘：平日（週三 12/16）
            </button>
            <button
              type="button"
              onClick={() => useGameStore.getState().setMockClockIso('2026-12-19T12:00:00+08:00')}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#FFF3C4] px-2.5 py-1.5 font-bold"
            >
              假時鐘：首發週末（週六 12/19）
            </button>
            <button
              type="button"
              onClick={() => useGameStore.getState().setMockClockIso('2027-01-16T12:00:00+08:00')}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#FFE0B5] px-2.5 py-1.5 font-bold"
            >
              假時鐘：復刻週末（週六 01/16）
            </button>
            <button
              type="button"
              onClick={() => useGameStore.getState().setMockClockIso(null)}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#F5E6D3] px-2.5 py-1.5 font-bold"
            >
              恢復真實系統時間
            </button>
            <button
              type="button"
              onClick={debugClearSave}
              className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#F7A072] px-2.5 py-1.5 font-black"
              title={LEADERBOARD_WORLDVIEW_COPY.resetWarningNote}
            >
              清除存檔重置（含檢定榜稱號）
            </button>
            <p className="text-xs leading-snug text-[#8C5E35]">
              {LEADERBOARD_WORLDVIEW_COPY.resetWarningNote}
            </p>
          </div>
        </div>
      </div>
    </div>
    </>
  );
}
