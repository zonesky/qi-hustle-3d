import { AlertTriangle, Coins, Gem } from 'lucide-react';
import { formatCompactNumber, type OrderScoreEstimate } from '../../engine';
import type { SceneAnchorsSnapshot } from '../../scene/DioramaGameController';
import type { CustomerOrder, GridCoord } from '../../types/board';

export interface OrderDeliveryPreviewData {
  order: CustomerOrder;
  matchedCells: GridCoord[];
  estimate: OrderScoreEstimate;
}

export interface OrderDeliveryPreviewOverlayProps {
  anchors: SceneAnchorsSnapshot;
  previewInfo: OrderDeliveryPreviewData | null;
  iceSpreadBusy: boolean;
  onConfirm: (orderId: string) => void;
  onCancel: () => void;
}

/**
 * 3D-projected cell consumption badges and bottom order-delivery score preview slip.
 */
export function OrderDeliveryPreviewOverlay({
  anchors,
  previewInfo,
  iceSpreadBusy,
  onConfirm,
  onCancel,
}: OrderDeliveryPreviewOverlayProps) {
  if (!previewInfo) return null;

  const { order, matchedCells, estimate } = previewInfo;
  const baseChipsTotal = estimate.itemsBaseChips + estimate.orderBonusChips;
  const combinedToppingMult = Number(
    (estimate.toppingMult * estimate.preferredToppingMult).toFixed(2)
  );
  const scoreRangeText =
    estimate.hasRandomness && estimate.maxScore > estimate.minScore
      ? `${formatCompactNumber(estimate.minScore)}~${formatCompactNumber(estimate.maxScore)}`
      : formatCompactNumber(estimate.minScore);

  return (
    <>
      {matchedCells.map((cell) => {
        const pos = anchors.cells[`${cell.row},${cell.col}`];
        if (!pos || !pos.visible) return null;
        return (
          <div
            key={`preview-cell-${cell.row}-${cell.col}`}
            data-testid={`order-preview-cell-${cell.row}-${cell.col}`}
            style={{
              left: `${pos.x}px`,
              top: `${pos.y}px`,
              transform: 'translate(-50%, -135%) scale(var(--ui-scale))',
              transformOrigin: 'bottom center',
              fontFamily: "'Noto Sans TC', sans-serif",
            }}
            className="pointer-events-none absolute z-25"
          >
            <span className="inline-flex items-center whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#E85D4A] px-2 py-0.5 text-xs font-black leading-none text-[#FFF8EE] shadow-[0_2px_0_#4A3525]">
              ✓ 消耗
            </span>
          </div>
        );
      })}

      <div
        data-testid="order-preview-panel"
        data-preview-order-id={order.id}
        style={{
          transform: 'translateX(-50%) scale(var(--ui-scale))',
          transformOrigin: 'bottom center',
          fontFamily: "'Noto Sans TC', sans-serif",
        }}
        className="pointer-events-auto fixed bottom-3 left-1/2 z-30 flex max-w-[calc(100vw-16px)] flex-col items-center gap-1.5 rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/98 px-3 py-2 text-xs text-[#4A3525] shadow-[0_4px_0_#4A3525]"
      >
        <div className="flex flex-wrap items-center justify-center gap-1.5 font-black tabular-nums">
          <span>交單預覽</span>
          <span className="inline-flex items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#FFF3C4] px-2 py-0.5 text-xs">
            <Gem className="h-3 w-3 shrink-0 text-[#4A89B8]" />
            <span data-testid="order-preview-score">{scoreRangeText}</span>
          </span>
          {estimate.toppingBonusGold > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#FFE8B6] px-1.5 py-0.5 text-xs">
              <Coins className="h-3 w-3 shrink-0 text-[#C27832]" />
              <span>+{estimate.toppingBonusGold}</span>
            </span>
          )}
        </div>

        <div
          data-testid="order-preview-breakdown"
          className="flex flex-wrap items-center justify-center gap-1 text-xs font-bold tabular-nums"
        >
          <span className="rounded-full border border-[#4A3525]/60 bg-[#EFE2CF] px-2 py-0.5">
            基礎 {baseChipsTotal}
          </span>
          <span
            className={`rounded-full border border-[#4A3525]/60 px-2 py-0.5 ${
              combinedToppingMult > 1 ? 'bg-[#FFF3C4]' : 'bg-[#EFE2CF]/70'
            }`}
          >
            配料 ×{combinedToppingMult}
          </span>
          <span
            className={`rounded-full border border-[#4A3525]/60 px-2 py-0.5 ${
              estimate.rushMult > 1 ? 'bg-[#F7A072]' : 'bg-[#EFE2CF]/70'
            }`}
          >
            急單 ×{estimate.rushMult}
          </span>
          <span
            className={`rounded-full border border-[#4A3525]/60 px-2 py-0.5 ${
              estimate.effectiveComboMult > 1 ? 'bg-[#FFF3C4]' : 'bg-[#EFE2CF]/70'
            }`}
          >
            連擊 ×{estimate.effectiveComboMult}
          </span>
          {estimate.crowdedMult < 1 && (
            <span
              data-testid="preview-crowded-mult"
              className="inline-flex items-center gap-0.5 rounded-full border border-[#4A3525] bg-[#FCEAE2] px-2 py-0.5 font-black text-[#A63A2B]"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>盤面太擠 ×{estimate.crowdedMult}</span>
            </span>
          )}
          {estimate.quickMult < 1 && (
            <span
              data-testid="preview-quick-mult"
              className="rounded-full border border-[#4A3525] bg-[#FCEAE2] px-2 py-0.5 font-black text-[#A63A2B]"
            >
              快單 ×{estimate.quickMult}
            </span>
          )}
          {estimate.darkDeliveryMult !== 1 && (
            <span
              data-testid="preview-dark-mult"
              className={`rounded-full border border-[#4A3525] px-2 py-0.5 font-black ${
                estimate.darkDeliveryMult < 1
                  ? 'bg-[#FCEAE2] text-[#A63A2B]'
                  : 'bg-[#E5D4F0] text-[#4A3525]'
              }`}
            >
              {estimate.darkDeliveryMult < 1 ? '特調' : '黑市'} ×{estimate.darkDeliveryMult}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="order-preview-confirm"
            disabled={iceSpreadBusy}
            onClick={() => {
              if (!iceSpreadBusy) {
                onConfirm(order.id);
              }
            }}
            className="cursor-pointer rounded-full border-2 border-[#4A3525] bg-[#E85D4A] px-3.5 py-1 text-xs font-black text-[#FFF8EE] shadow-[0_2px_0_#4A3525] hover:brightness-105 disabled:opacity-50"
          >
            確認交單
          </button>
          <button
            type="button"
            data-testid="order-preview-cancel"
            onClick={onCancel}
            className="cursor-pointer rounded-full border-2 border-[#4A3525] bg-[#E8D5BE] px-3 py-1 text-xs font-bold text-[#4A3525]"
          >
            取消
          </button>
        </div>
      </div>
    </>
  );
}
