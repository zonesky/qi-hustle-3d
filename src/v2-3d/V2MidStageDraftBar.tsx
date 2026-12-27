import { useState } from 'react';
import type { DraftOptionId, MidStageDraftChoice } from '../engine-v2';
import { PaperButton, StampBadge } from '../ui/kit';
import type { V2LayoutMode } from './v2CameraFraming';

export interface V2MidStageDraftBarProps {
  choices: readonly MidStageDraftChoice[];
  layoutMode: V2LayoutMode;
  onPick: (optionId: DraftOptionId) => void;
}

const AXIS_TONE = {
  conditional_payoff: 'gold',
  rule_twist: 'vermilion',
  board_intervention: 'jade',
} as const;

/**
 * 第 2～5 關第 2 回合末固定觸發之中段「三軸異質 3 選 1」浮動和紙紙條：
 * - 支援一鍵收合「先看盤面」檢視實時 3D 盤面與鎖定預覽（收合態零遮擋 3D 棋盤安全盒）
 * - 收合與展開期間引擎自動鎖定合併／引爆／副手技，直到選定 1 張
 */
export function V2MidStageDraftBar({
  choices,
  layoutMode,
  onPick,
}: V2MidStageDraftBarProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (collapsed) {
    // 停靠於各視口安全邊緣（直屏緊貼頂帶下方獨立停靠，避免蓋住備戰／重開鍵，且與 3D 棋盤＋木架交集 0px²）
    const dockClass =
      layoutMode === 'portrait'
        ? 'fixed top-[calc(var(--v2-safe-top)+110px)] right-[calc(var(--v2-safe-right)+10px)] z-30'
        : layoutMode === 'landscape-compact'
        ? 'fixed bottom-[calc(var(--v2-safe-bottom)+8px)] left-[calc(var(--v2-safe-left)+6px)] z-30 w-[min(194px,calc(23vw-4px))]'
        : 'fixed top-[calc(var(--v2-safe-top)+14px)] right-[calc(var(--v2-safe-right)+14px)] z-30';

    return (
      <div className={`pointer-events-auto ${dockClass}`} data-v2-draft-state="collapsed">
        <PaperButton
          variant="gold"
          size="md"
          onClick={() => setCollapsed(false)}
          data-v2-action="draft-expand"
          className="w-full !min-h-[44px] !px-3 !text-[13px] !font-black"
        >
          展開中段 3 選 1（待選）
        </PaperButton>
      </div>
    );
  }

  const isCompactLandscape = layoutMode === 'landscape-compact';

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#2c1e15]/48 p-3"
      data-v2-draft-state="expanded"
      data-v2-modal="mid-stage-draft"
    >
      <div
        className={`v2-washi-box flex w-full flex-col gap-2.5 p-3.5 ${
          isCompactLandscape ? 'max-w-[780px]' : 'max-w-[640px]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[16px] font-black text-[#4A3525]">
              中段應變 3 選 1（第 2 回合末）
            </div>
            <div className="text-[12px] font-bold text-[#6c4f38]">
              三軸異質戰術擇一，選定前可收合檢視盤面與預覽範圍
            </div>
          </div>
          <PaperButton
            variant="washi"
            size="sm"
            onClick={() => setCollapsed(true)}
            data-v2-action="draft-collapse"
            className="!min-h-[44px] shrink-0 !px-3 !text-[12px] !font-extrabold"
          >
            先看盤面
          </PaperButton>
        </div>

        <div
          className={
            layoutMode === 'portrait'
              ? 'flex flex-col gap-2'
              : 'grid grid-cols-3 gap-2.5'
          }
        >
          {choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              data-v2-draft-option={choice.id}
              onClick={() => onPick(choice.id)}
              className="flex min-h-[82px] flex-col justify-between gap-1.5 rounded-xl border-2 border-[#4A3525] bg-[#fffbf2] p-2.5 text-left shadow-[0_3px_0_#4A3525] transition hover:-translate-y-0.5 hover:bg-[#fff2d4] active:translate-y-0"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[14px] font-black text-[#3f2614]">{choice.name}</span>
                <StampBadge
                  tone={AXIS_TONE[choice.axis]}
                  className="shrink-0 !px-1.5 !py-0.5 !text-[11px]"
                >
                  {choice.axisLabel}
                </StampBadge>
              </div>
              <p className="text-[12px] font-bold leading-snug text-[#5a3f2b]">
                {choice.summary}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
