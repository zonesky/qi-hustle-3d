import { FlaskConical, LayoutGrid, RefreshCw, TrendingUp, Zap } from 'lucide-react';
import { audioManager } from '../../audio';
import { LICENSES_BY_ID } from '../../data';
import { useGameStore } from '../../store/useGameStore';
import type { LicenseAxis } from '../../types/board';

const AXIS_BADGE_STYLE: Record<LicenseAxis, string> = {
  chain: 'bg-[#FFE0B5] text-[#4A3525]',
  cross: 'bg-[#E5D4F0] text-[#4A3525]',
  board: 'bg-[#D6EAD0] text-[#4A3525]',
  tempo: 'bg-[#CBE6F2] text-[#4A3525]',
};

function AxisIcon({ axis, className }: { axis: LicenseAxis; className?: string }) {
  const cls = className ?? 'h-3.5 w-3.5 shrink-0';
  switch (axis) {
    case 'chain':
      return <Zap className={cls} />;
    case 'cross':
      return <FlaskConical className={cls} />;
    case 'board':
      return <LayoutGrid className={cls} />;
    case 'tempo':
      return <TrendingUp className={cls} />;
  }
}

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
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/55 p-2 backdrop-blur-[2px] sm:p-5"
    >
      <div className="ui-modal-scale flex max-h-[96dvh] w-full max-w-3xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-3 text-[#4A3525] shadow-[0_8px_0_#4A3525] sm:max-h-[92dvh] sm:p-6 sm:shadow-[0_10px_0_#4A3525]">
        <div className="mb-2 flex items-center justify-between gap-2 sm:mb-3 sm:block sm:text-center">
          <div className="flex items-center gap-2 sm:flex-col sm:gap-1">
            <span className="inline-block rounded-full border border-[#4A3525] bg-[#F5E6D3] px-2.5 py-0.5 text-xs font-black">
              營業執照抽牌
            </span>
            <h2 className="text-base font-black sm:text-xl">選擇本局營業執照</h2>
          </div>
          <p className="hidden text-xs font-bold text-[#8C5E35] sm:mt-0.5 sm:block">
            三選一整局生效，每張都有專屬加成與代價。
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
          {offeredLicenses.map((license) => (
            <button
              key={license.id}
              type="button"
              data-testid={`license-card-${license.id}`}
              data-axis={license.axis}
              onClick={() => {
                audioManager.playSfx('sfx_ui_click');
                selectLicenseAndStart(license.id);
              }}
              className="flex cursor-pointer flex-col justify-between gap-1.5 rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-2.5 text-left shadow-[0_3px_0_#4A3525] transition-transform hover:-translate-y-0.5 hover:bg-[#FFF3C4] active:translate-y-0.5 sm:gap-2.5 sm:p-3.5 sm:shadow-[0_4px_0_#4A3525]"
            >
              <div className="space-y-1.5 sm:space-y-2">
                {/* Mobile: single compact header row; Desktop: axis badge + icon + stacked title */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 sm:w-full sm:justify-between">
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-[#4A3525] px-2 py-0.5 text-xs font-black ${AXIS_BADGE_STYLE[license.axis]}`}
                    >
                      <AxisIcon axis={license.axis} className="h-3.5 w-3.5 shrink-0" />
                      <span>{license.axisLabel}</span>
                    </span>
                    <span className="truncate text-sm font-black sm:hidden">{license.name}</span>
                    <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#4A3525]/40 bg-[#FFF8EE] sm:flex">
                      <AxisIcon axis={license.axis} className="h-5 w-5 text-[#4A3525]" />
                    </span>
                  </div>
                  <span className="shrink-0 rounded-lg border border-[#4A3525] bg-[#F4B942] px-2.5 py-0.5 text-xs font-black text-[#4A3525] shadow-[0_1px_0_#4A3525] sm:hidden">
                    選取
                  </span>
                </div>

                <div className="hidden sm:block">
                  <div className="text-base font-black">{license.name}</div>
                  <div className="text-xs font-bold text-[#8C5E35]">{license.subtitle}</div>
                </div>

                <div className="rounded-xl border border-[#4A3525]/25 bg-[#FFF8EE]/90 px-2 py-1 sm:p-2">
                  <div className="hidden text-xs font-black text-[#2F6B3F] sm:block">規則加成</div>
                  <p className="text-xs leading-snug text-[#4A3525] sm:mt-0.5 sm:leading-relaxed">
                    <span className="font-black text-[#2F6B3F] sm:hidden">加成：</span>
                    {license.description}
                  </p>
                </div>

                <div className="rounded-xl border border-[#4A3525]/25 bg-[#FCEAE2] px-2 py-1 sm:p-2">
                  <div className="hidden text-xs font-black text-[#A63A2B] sm:block">營業代價</div>
                  <p className="text-xs leading-snug text-[#4A3525] sm:mt-0.5 sm:leading-relaxed">
                    <span className="font-black text-[#A63A2B] sm:hidden">代價：</span>
                    {license.costDescription}
                  </p>
                </div>
              </div>

              <div className="hidden w-full rounded-xl border border-[#4A3525] bg-[#F4B942] py-1.5 text-center text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] sm:block">
                領取此執照開張
              </div>
            </button>
          ))}
        </div>

        <div className="mt-2 flex items-center justify-center border-t-2 border-[#4A3525]/15 pt-2 sm:mt-3 sm:pt-3">
          <button
            type="button"
            data-testid="license-reroll-btn"
            disabled={licenseRerollUsed}
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              rerollOfferedLicenses();
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-2 border-[#4A3525] bg-[#A8D8EA] px-4 py-1.5 text-xs font-black text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 sm:py-2"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>{licenseRerollUsed ? '已使用免費重抽（0/1）' : '免費整組重抽（剩 1 次）'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
