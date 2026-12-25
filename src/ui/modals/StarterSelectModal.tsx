import { LICENSES_BY_ID } from '../../data';
import { useGameStore } from '../../store/useGameStore';
import type { LicenseAxis } from '../../types/board';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

const AXIS_STAMP_TONE: Record<
  LicenseAxis,
  { tone: 'gold' | 'vermilion' | 'jade' | 'wood'; symbol: string; assetKey: string }
> = {
  chain: { tone: 'gold', symbol: '◆', assetKey: 'ui_rush_bolt' },
  cross: { tone: 'vermilion', symbol: '❖', assetKey: 'ui_recipe_alchemy_icon' },
  board: { tone: 'jade', symbol: '▣', assetKey: 'ui_guide_map' },
  tempo: { tone: 'wood', symbol: '▲', assetKey: 'ui_fever_flame' },
};

export function StarterSelectModal() {
  const showStarterSelect = useGameStore((s) => s.showStarterSelect);
  const offeredLicenseIds = useGameStore((s) => s.offeredLicenseIds);
  const licenseRerollUsed = useGameStore((s) => s.licenseRerollUsed);
  const selectLicenseAndStart = useGameStore((s) => s.selectLicenseAndStart);
  const rerollOfferedLicenses = useGameStore((s) => s.rerollOfferedLicenses);

  if (!showStarterSelect) return null;

  const offeredLicenses = offeredLicenseIds
    .map((id) => LICENSES_BY_ID[id])
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  return (
    <ModalFrame
      id="license-select-modal"
      open={showStarterSelect}
      disableBackdropClose
      disableEscapeClose
      title="選擇本局營業執照"
      subtitle="三選一整局生效，每張牌照皆附帶專屬加成與營業代價。"
      maxWidthClass="max-w-3xl"
      bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
      headerIcon={
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F] sm:h-11 sm:w-11">
          <CraftIcon assetKey="ui_clipboard" alt="營業執照" className="h-8 w-8 sm:h-9 sm:w-9" />
        </div>
      }
      headerAccessory={
        <StampBadge tone="vermilion" className="hidden sm:inline-flex">
          ★ 巷口商會核發
        </StampBadge>
      }
      footer={
        <div className="flex items-center justify-center">
          <PaperButton
            size="md"
            variant="wood"
            data-testid="license-reroll-btn"
            disabled={licenseRerollUsed}
            onClick={() => rerollOfferedLicenses()}
            className="w-full sm:w-auto sm:px-6"
          >
            <CraftIcon assetKey="ui_shop_reroll" alt="重抽執照" className="h-4 w-4" />
            <span>
              {licenseRerollUsed
                ? '🔒 已使用免費重抽（0/1）'
                : '✓ 免費整組重抽（剩 1 次）'}
            </span>
          </PaperButton>
        </div>
      }
    >
      <div
        data-testid="license-select-modal"
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <div className="flex-1 overflow-y-auto p-2.5 sm:p-5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3.5">
            {offeredLicenses.map((license) => {
              const axisMeta = AXIS_STAMP_TONE[license.axis];
              return (
                <button
                  key={license.id}
                  type="button"
                  data-testid={`license-card-${license.id}`}
                  data-axis={license.axis}
                  onClick={() => selectLicenseAndStart(license.id)}
                  className="craft-card-washi craft-press craft-focus-ring group flex cursor-pointer flex-col justify-between gap-1.5 p-2.5 text-left sm:gap-3 sm:p-4"
                >
                  <div className="space-y-1.5 sm:space-y-2.5">
                    {/* Top Dual-coded Axis Seal + Title */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 sm:w-full sm:justify-between">
                        <StampBadge tone={axisMeta.tone} className="shrink-0">
                          <CraftIcon
                            assetKey={axisMeta.assetKey}
                            alt={license.axisLabel}
                            className="h-3.5 w-3.5"
                          />
                          <span>
                            {axisMeta.symbol} {license.axisLabel}
                          </span>
                        </StampBadge>
                        <span className="truncate text-base font-black text-[#4A3525] sm:hidden">
                          {license.name}
                        </span>
                        <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#7A4E2D]/45 bg-[#FFF8EC] p-1 shadow-[inset_0_1px_2px_rgba(74,53,37,0.12)] sm:flex">
                          <CraftIcon
                            assetKey={axisMeta.assetKey}
                            alt={license.name}
                            className="h-8 w-8"
                          />
                        </span>
                      </div>
                      <span className="craft-stamp craft-stamp-vermilion shrink-0 sm:hidden">
                        ★ 蓋章
                      </span>
                    </div>

                    <div className="hidden border-b border-dashed border-[#7A4E2D]/35 pb-2 sm:block">
                      <div className="text-lg font-black text-[#4A3525]">{license.name}</div>
                      <div className="craft-text-caption mt-0.5 text-[#75563E]">
                        {license.subtitle}
                      </div>
                    </div>

                    {/* Dual-coded Bonus Block */}
                    <div className="craft-card-washi-inset px-2 py-1 sm:p-2.5">
                      <div className="craft-text-caption hidden font-black text-[#2F6150] sm:block">
                        ✓ 規則加成
                      </div>
                      <p className="craft-text-body text-[#4A3525] sm:mt-0.5">
                        <span className="font-black text-[#2F6150] sm:hidden">✓ 加成：</span>
                        {license.description}
                      </p>
                    </div>

                    {/* Dual-coded Cost Block */}
                    <div className="rounded-lg border border-[#B83828]/40 bg-[#F8E4DC]/92 px-2 py-1 sm:p-2.5">
                      <div className="craft-text-caption hidden font-black text-[#A83021] sm:block">
                        ▲ 營業代價
                      </div>
                      <p className="craft-text-body text-[#4A3525] sm:mt-0.5">
                        <span className="font-black text-[#A83021] sm:hidden">▲ 代價：</span>
                        {license.costDescription}
                      </p>
                    </div>
                  </div>

                  <div className="craft-btn craft-btn-vermilion hidden min-h-[44px] w-full px-3 py-2 text-center text-sm sm:flex">
                    <CraftIcon assetKey="ui_stamp_deliver" alt="蓋章" className="h-4 w-4" />
                    <span>蓋章領取開張</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}
