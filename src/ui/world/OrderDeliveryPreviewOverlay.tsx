import { formatCompactNumber, type OrderScoreEstimate } from '../../engine';
import type { SceneAnchorsSnapshot } from '../../scene/DioramaGameController';
import type { CustomerOrder, GridCoord } from '../../types/board';
import { CraftIcon, PaperButton } from '../kit';
import { useIsMobileLayout } from '../mobile/useIsMobileLayout';

function SpiritStoneStampGlyph({ className = 'h-3.5 w-3.5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className={className}>
      <polygon
        points="14,2 24,11 19,25 9,25 4,11"
        fill="#2E7D5B"
        stroke="#4A3525"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <polygon points="14,4 21,11 14,13 7,11" fill="#82D4B0" />
      <polygon points="14,13 21,11 18,23 14,23" fill="#25674B" />
    </svg>
  );
}

function WarningInkGlyph({ className = 'h-3.5 w-3.5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M12 3.2L21.2 19.6H2.8L12 3.2Z"
        fill="#FFF3C4"
        stroke="#4A3525"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M12 9.2V13.8" stroke="#4A3525" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="12" cy="17" r="1.35" fill="#4A3525" />
    </svg>
  );
}

export interface OrderDeliveryPreviewData {
  order: CustomerOrder;
  matchedCells: GridCoord[];
  estimate: OrderScoreEstimate;
}

export interface OrderDeliveryPreviewOverlayProps {
  anchors: SceneAnchorsSnapshot;
  previewInfo: OrderDeliveryPreviewData | null;
  iceSpreadBusy: boolean;
  canRefresh?: boolean;
  orderRefreshesLeft?: number;
  onRefresh?: (orderId: string) => void;
  onConfirm: (orderId: string) => void;
  onCancel: () => void;
}

/**
 * 3D-projected cell consumption stamps and bottom handcrafted tea-shop order preview receipt slip.
 * On portrait mobile, docks as a full-width thumb-ergonomic Bottom Action Sheet with single-line >=48px controls.
 */
export function OrderDeliveryPreviewOverlay({
  anchors,
  previewInfo,
  iceSpreadBusy,
  canRefresh = false,
  orderRefreshesLeft = 0,
  onRefresh,
  onConfirm,
  onCancel,
}: OrderDeliveryPreviewOverlayProps) {
  const isMobileLayout = useIsMobileLayout(anchors.isPortrait);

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

  const breakdownChips = (
    <div
      data-testid="order-preview-breakdown"
      className="flex flex-wrap items-center justify-center gap-1 text-xs font-black text-[#4A3525] tabular-nums sm:text-sm"
    >
      <span className="craft-stamp craft-stamp-wood">基礎 {baseChipsTotal}</span>
      <span
        className={`craft-stamp ${
          combinedToppingMult > 1 ? 'craft-stamp-gold' : 'craft-stamp-wood'
        }`}
      >
        配料 ×{combinedToppingMult}
      </span>
      <span
        className={`craft-stamp ${
          estimate.rushMult > 1 ? 'craft-stamp-vermilion' : 'craft-stamp-wood'
        }`}
      >
        {estimate.rushMult > 1 && (
          <CraftIcon assetKey="ui_rush_bolt" alt="" className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>急單 ×{estimate.rushMult}</span>
      </span>
      <span
        className={`craft-stamp ${
          estimate.effectiveComboMult > 1 ? 'craft-stamp-gold' : 'craft-stamp-wood'
        }`}
      >
        連擊 ×{estimate.effectiveComboMult}
      </span>
      {estimate.crowdedMult < 1 && (
        <span
          data-testid="preview-crowded-mult"
          className="craft-stamp craft-stamp-vermilion"
        >
          <WarningInkGlyph className="h-3.5 w-3.5 shrink-0" />
          <span>盤面太擠 ×{estimate.crowdedMult}</span>
        </span>
      )}
      {estimate.quickMult < 1 && (
        <span
          data-testid="preview-quick-mult"
          className="craft-stamp craft-stamp-vermilion"
        >
          <span>快單 ×{estimate.quickMult}</span>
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
  );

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
            <span className="craft-stamp craft-stamp-vermilion inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-black shadow-[0_2px_0_#7B2216]">
              <CraftIcon assetKey="ui_stamp_deliver" alt="" className="h-3.5 w-3.5 shrink-0" />
              <span>✓ 消耗</span>
            </span>
          </div>
        );
      })}

      {isMobileLayout ? (
        <div
          data-testid="order-preview-panel"
          data-preview-order-id={order.id}
          style={{
            paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
            paddingLeft: 'max(10px, env(safe-area-inset-left))',
            paddingRight: 'max(10px, env(safe-area-inset-right))',
          }}
          className="craft-hinoki-modal craft-washi-surface pointer-events-auto fixed inset-x-0 bottom-0 z-35 mx-auto flex w-full max-w-md flex-col overflow-hidden rounded-b-none border-b-0"
        >
          <div className="craft-hinoki-header flex items-center justify-between gap-2 px-3.5 py-2 font-black text-[#FFF7E8] tabular-nums">
            <span className="whitespace-nowrap text-sm">交單預覽明細</span>
            <div className="flex items-center gap-1.5">
              <span className="craft-stamp craft-stamp-gold text-sm">
                <SpiritStoneStampGlyph className="h-3.5 w-3.5 shrink-0" />
                <span data-testid="order-preview-score">{scoreRangeText}</span>
              </span>
              {estimate.toppingBonusGold > 0 && (
                <span className="craft-stamp craft-stamp-wood text-sm">
                  <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5 shrink-0" />
                  <span>+{estimate.toppingBonusGold}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2.5 px-3 pt-2.5 pb-1">
            {breakdownChips}

            <div className="flex items-center gap-2">
              <PaperButton
                size="md"
                variant="vermilion"
                data-testid="order-preview-confirm"
                disabled={iceSpreadBusy}
                onClick={() => {
                  if (!iceSpreadBusy) {
                    onConfirm(order.id);
                  }
                }}
                className="min-h-[48px] flex-1 whitespace-nowrap px-3 text-base"
              >
                <CraftIcon assetKey="ui_stamp_deliver" alt="" className="h-4 w-4 shrink-0" />
                <span>✓ 蓋章交單</span>
              </PaperButton>
              {canRefresh && orderRefreshesLeft > 0 && onRefresh && (
                <PaperButton
                  size="md"
                  variant="gold"
                  data-testid={`order-refresh-${order.id}`}
                  onClick={() => onRefresh(order.id)}
                  className="min-h-[48px] shrink-0 whitespace-nowrap px-3 text-sm tabular-nums"
                >
                  <span>↻ 換單 ({orderRefreshesLeft})</span>
                </PaperButton>
              )}
              <PaperButton
                size="md"
                variant="washi"
                data-testid="order-preview-cancel"
                onClick={onCancel}
                className="min-h-[48px] min-w-[70px] shrink-0 whitespace-nowrap px-3 text-sm"
              >
                取消
              </PaperButton>
            </div>
          </div>
        </div>
      ) : (
        <div
          data-testid="order-preview-panel"
          data-preview-order-id={order.id}
          style={{
            transform: 'translateX(-50%) scale(var(--ui-scale))',
            transformOrigin: 'bottom center',
            bottom: 'max(10px, env(safe-area-inset-bottom))',
          }}
          className="craft-hinoki-modal pointer-events-auto fixed left-1/2 z-30 flex max-w-[calc(100vw-16px)] flex-col overflow-hidden text-[13px] sm:text-sm"
        >
          <div className="craft-hinoki-header flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 font-black text-[#FFF7E8] tabular-nums">
            <span className="text-[13px] sm:text-sm">交單預覽明細</span>
            <span className="craft-stamp craft-stamp-gold text-[13px] sm:text-sm">
              <SpiritStoneStampGlyph className="h-3.5 w-3.5 shrink-0" />
              <span data-testid="order-preview-score">{scoreRangeText}</span>
            </span>
            {estimate.toppingBonusGold > 0 && (
              <span className="craft-stamp craft-stamp-wood text-[13px] sm:text-sm">
                <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5 shrink-0" />
                <span>+{estimate.toppingBonusGold}</span>
              </span>
            )}
          </div>

          <div className="craft-washi-surface flex flex-col items-center gap-2 px-3 py-2">
            {breakdownChips}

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
                className="whitespace-nowrap"
              >
                <CraftIcon assetKey="ui_stamp_deliver" alt="" className="h-4 w-4 shrink-0" />
                <span>✓ 蓋章交單</span>
              </PaperButton>
              <PaperButton
                size="sm"
                variant="washi"
                data-testid="order-preview-cancel"
                onClick={onCancel}
                className="whitespace-nowrap"
              >
                取消
              </PaperButton>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
