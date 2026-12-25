import { RefreshCw } from 'lucide-react';
import { LICENSES_BY_ID } from '../../data';
import { useGameStore } from '../../store/useGameStore';
import type { LicenseAxis } from '../../types/board';
import { CraftIcon, PaperButton } from '../kit';

const AXIS_STAMP_TONE: Record<LicenseAxis, { stamp: string; assetKey: string }> = {
  chain: { stamp: 'craft-stamp-gold', assetKey: 'ui_rush_bolt' },
  cross: { stamp: 'craft-stamp-vermilion', assetKey: 'ui_recipe_alchemy_icon' },
  board: { stamp: 'craft-stamp-jade', assetKey: 'ui_guide_map' },
  tempo: { stamp: 'craft-stamp-wood', assetKey: 'ui_fever_flame' },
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
    <div
      data-testid="license-select-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#2E1E13]/62 p-2 backdrop-blur-[2px] sm:p-5"
      style={{
        paddingTop: 'max(10px, env(safe-area-inset-top))',
        paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
      }}
    >
      <div className="ui-modal-scale craft-hinoki-modal flex max-h-[96dvh] w-full max-w-3xl flex-col overflow-hidden sm:max-h-[92dvh]">
        {/* Carved Hinoki Header Plaque */}
        <div className="craft-hinoki-header flex items-center justify-between gap-2 px-4 py-2.5 sm:flex-col sm:justify-center sm:px-6 sm:py-3.5 sm:text-center">
          <div className="flex items-center gap-2 sm:flex-col sm:gap-1">
            <span className="craft-stamp craft-stamp-vermilion">巷口商會核發・營業執照</span>
            <h2 className="text-base font-black tracking-wide text-[#FFF7E8] sm:text-xl">
              選擇本局營業執照
            </h2>
          </div>
          <p className="hidden text-xs font-bold text-[#F3D9B4] sm:block">
            三選一整局生效，每張牌照皆附帶專屬加成與營業代價。
          </p>
        </div>

        {/* Washi Surface Body */}
        <div className="craft-washi-surface flex-1 overflow-y-auto p-3 sm:p-5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3.5">
            {offeredLicenses.map((license) => {
              const axisMeta = AXIS_STAMP_TONE[license.axis];
              return (
                <button
                  key={license.id}
                  type="button"
                  data-testid={`license-card-${license.id}`}
                  data-axis={license.axis}
                  onClick={() => selectLicenseAndStart(license.id)}
                  className="craft-card-washi group flex cursor-pointer flex-col justify-between gap-2 p-2.5 text-left transition-transform hover:-translate-y-1 hover:brightness-[1.02] active:translate-y-0.5 sm:gap-3 sm:p-3.5"
                >
                  <div className="space-y-1.5 sm:space-y-2">
                    {/* Top Seal Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 sm:w-full sm:justify-between">
                        <span className={`craft-stamp ${axisMeta.stamp} shrink-0`}>
                          <CraftIcon assetKey={axisMeta.assetKey} alt={license.axisLabel} className="h-3.5 w-3.5" />
                          <span>{license.axisLabel}</span>
                        </span>
                        <span className="truncate text-sm font-black sm:hidden">{license.name}</span>
                        <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#7A4E2D]/45 bg-[#FFF8EC] p-1 shadow-[inset_0_1px_2px_rgba(74,53,37,0.12)] sm:flex">
                          <CraftIcon assetKey={axisMeta.assetKey} alt={license.name} className="h-7 w-7" />
                        </span>
                      </div>
                      <span className="craft-stamp craft-stamp-vermilion shrink-0 sm:hidden">
                        蓋章領取
                      </span>
                    </div>

                    <div className="hidden border-b border-dashed border-[#7A4E2D]/35 pb-1.5 sm:block">
                      <div className="text-base font-black text-[#4A3525]">{license.name}</div>
                      <div className="text-xs font-bold text-[#75563E]">{license.subtitle}</div>
                    </div>

                    <div className="craft-card-washi-inset px-2 py-1.5 sm:p-2">
                      <div className="hidden text-xs font-black text-[#2F6150] sm:block">◆ 規則加成</div>
                      <p className="text-xs leading-snug text-[#4A3525] sm:mt-0.5 sm:leading-relaxed">
                        <span className="font-black text-[#2F6150] sm:hidden">加成：</span>
                        {license.description}
                      </p>
                    </div>

                    <div className="rounded-lg border border-[#B83828]/35 bg-[#F8E4DC]/90 px-2 py-1.5 sm:p-2">
                      <div className="hidden text-xs font-black text-[#A83021] sm:block">▲ 營業代價</div>
                      <p className="text-xs leading-snug text-[#4A3525] sm:mt-0.5 sm:leading-relaxed">
                        <span className="font-black text-[#A83021] sm:hidden">代價：</span>
                        {license.costDescription}
                      </p>
                    </div>
                  </div>

                  <div className="craft-btn craft-btn-vermilion hidden w-full py-1.5 text-center text-xs sm:flex">
                    蓋章領取開張
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Hinoki Footer Bar */}
        <div className="craft-hinoki-footer flex items-center justify-center border-t-2 border-[#C89B6E]/60 px-4 py-2.5 sm:py-3">
          <PaperButton
            size="sm"
            variant="wood"
            data-testid="license-reroll-btn"
            disabled={licenseRerollUsed}
            onClick={() => rerollOfferedLicenses()}
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>{licenseRerollUsed ? '已使用免費重抽（0/1）' : '免費整組重抽（剩 1 次）'}</span>
          </PaperButton>
        </div>
      </div>
    </div>
  );
}
