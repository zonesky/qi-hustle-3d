import { useEffect } from 'react';
import { JOKERS, LEADERBOARD_WORLDVIEW_COPY } from '../data';
import { useGameStore } from '../store/useGameStore';
import type { DebugJumpTargetId } from '../types/debug';

declare global {
  interface Window {
    __qiGame?: {
      store: typeof useGameStore;
      jumpSection: (targetId: DebugJumpTargetId) => boolean;
      jumpDay: (day: number) => void;
      setMockDate: (iso: string | null) => void;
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
  { id: 'recipe_book', label: '靈茶圖鑑' },
  { id: 'day_guide', label: '每日營業指南' },
  { id: 'weekend_market', label: '週末巷口市集' },
  { id: 'event_codex', label: '活動集章冊' },
];

interface DebugOverlayProps {
  open: boolean;
  onClose: () => void;
}

export function DebugOverlay({ open, onClose }: DebugOverlayProps) {
  const debugJumpDay = useGameStore((s) => s.debugJumpDay);
  const debugAddResources = useGameStore((s) => s.debugAddResources);
  const debugAddJoker = useGameStore((s) => s.debugAddJoker);
  const debugSpawnItem = useGameStore((s) => s.debugSpawnItem);
  const debugClearSave = useGameStore((s) => s.debugClearSave);
  const openLeaderboardModal = useGameStore((s) => s.openLeaderboardModal);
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

  if (!open) return null;

  return (
    <div className="fixed inset-y-0 right-0 z-50 flex w-72 flex-col border-l-[3px] border-[#4A3525] bg-[#FFF8EE] p-4 text-xs text-[#4A3525] shadow-2xl">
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
          <div className="mb-1.5 font-black text-[#8C5E35]">快速測試操作</div>
          <div className="flex flex-col gap-1.5">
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
  );
}
