import { AlertTriangle, Gem } from 'lucide-react';
import { formatCompactNumber, type OrderScoreEstimate } from '../../engine';
import type { SceneAnchorsSnapshot } from '../../scene/DioramaGameController';
import type { CustomerOrder, GridCoord } from '../../types/board';
import { CraftIcon, PaperButton } from '../kit';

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
 * 3D-projected cell consumption stamps and bottom handcrafted tea-shop order preview receipt slip.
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
            }}
            className="pointer-events-none absolute z-25"
          >
            <span className="craft-stamp craft-stamp-vermilion whitespace-nowrap shadow-[0_2px_0_#7B2216]">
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
          bottom: 'max(12px, env(safe-area-inset-bottom))',
        }}
        className="craft-hinoki-modal pointer-events-auto fixed left-1/2 z-30 flex max-w-[calc(100vw-16px)] flex-col overflow-hidden text-xs"
      >
        <div className="craft-hinoki-header flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 font-black text-[#FFF7E8] tabular-nums">
          <span>交單預覽明細</span>
          <span className="craft-stamp craft-stamp-gold">
            <Gem className="h-3 w-3 shrink-0 text-[#3F7D9E]" />
            <span data-testid="order-preview-score">{scoreRangeText}</span>
          </span>
          {estimate.toppingBonusGold > 0 && (
            <span className="craft-stamp craft-stamp-wood">
              <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5" />
              <span>+{estimate.toppingBonusGold}</span>
            </span>
          )}
        </div>

        <div className="craft-washi-surface flex flex-col items-center gap-2 px-3 py-2">
          <div
            data-testid="order-preview-breakdown"
            className="flex flex-wrap items-center justify-center gap-1 text-xs font-bold tabular-nums"
          >
            <span className="craft-stamp craft-stamp-wood">基礎 {baseChipsTotal}</span>
            <span className={`craft-stamp ${combinedToppingMult > 1 ? 'craft-stamp-gold' : 'craft-stamp-wood'}`}>
              配料 ×{combinedToppingMult}
            </span>
            <span className={`craft-stamp ${estimate.rushMult > 1 ? 'craft-stamp-vermilion' : 'craft-stamp-wood'}`}>
              急單 ×{estimate.rushMult}
            </span>
            <span className={`craft-stamp ${estimate.effectiveComboMult > 1 ? 'craft-stamp-gold' : 'craft-stamp-wood'}`}>
              連擊 ×{estimate.effectiveComboMult}
            </span>
            {estimate.crowdedMult < 1 && (
              <span data-testid="preview-crowded-mult" className="craft-stamp craft-stamp-vermilion">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>盤面太擠 ×{estimate.crowdedMult}</span>
              </span>
            )}
            {estimate.quickMult < 1 && (
              <span data-testid="preview-quick-mult" className="craft-stamp craft-stamp-vermilion">
                快單 ×{estimate.quickMult}
              </span>
            )}
            {estimate.darkDeliveryMult !== 1 && (
              <span
                data-testid="preview-dark-mult"
                className={`craft-stamp ${
                  estimate.darkDeliveryMult < 1 ? 'craft-stamp-vermilion' : 'craft-stamp-gold'
                }`}
              >
                {estimate.darkDeliveryMult < 1 ? '特調' : '黑市'} ×{estimate.darkDeliveryMult}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <PaperButton
              size="sm"
              variant="vermilion"
              data-testid="order-preview-confirm"
              disabled={iceSpreadBusy}
              onClick={() => {
                if (!iceSpreadBusy) {
                  onConfirm(order.id);
                }
              }}
            >
              蓋章交單
            </PaperButton>
            <PaperButton
              size="sm"
              variant="washi"
              data-testid="order-preview-cancel"
              onClick={onCancel}
            >
              取消
            </PaperButton>
          </div>
        </div>
      </div>
    </>
  );
}
