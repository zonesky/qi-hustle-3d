import { RefreshCw } from 'lucide-react';
import { audioManager } from '../../audio';
import { LICENSES_BY_ID, getAssetEntry, shouldRenderRealAsset } from '../../data';
import { useGameStore } from '../../store/useGameStore';
import type { LicenseAxis } from '../../types/board';

const AXIS_BADGE_STYLE: Record<LicenseAxis, string> = {
  chain: 'bg-[#FFE0B5] text-[#4A3525]',
  cross: 'bg-[#E5D4F0] text-[#4A3525]',
  board: 'bg-[#D6EAD0] text-[#4A3525]',
  tempo: 'bg-[#CBE6F2] text-[#4A3525]',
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
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/55 p-3 backdrop-blur-[2px] sm:p-5"
    >
      <div className="ui-modal-scale flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-4 text-[#4A3525] shadow-[0_10px_0_#4A3525] sm:p-6">
        <div className="mb-3 text-center">
          <div className="inline-block rounded-full border border-[#4A3525] bg-[#F5E6D3] px-3 py-0.5 text-xs font-black">
            營業執照抽牌
          </div>
          <h2 className="mt-1 text-lg font-black sm:text-xl">選擇本局營業執照</h2>
          <p className="mt-0.5 text-xs font-bold text-[#8C5E35]">
            三選一整局生效，每張都有專屬加成與代價。
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 overflow-y-auto pr-0.5 sm:grid-cols-3">
          {offeredLicenses.map((license) => {
            const skinEntry = getAssetEntry(license.boardSkinId);
            return (
              <button
                key={license.id}
                type="button"
                data-testid={`license-card-${license.id}`}
                data-axis={license.axis}
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  selectLicenseAndStart(license.id);
                }}
                className="flex cursor-pointer flex-col justify-between gap-2.5 rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-3.5 text-left shadow-[0_4px_0_#4A3525] transition-transform hover:-translate-y-0.5 hover:bg-[#FFF3C4] active:translate-y-0.5"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full border border-[#4A3525] px-2.5 py-0.5 text-xs font-black ${AXIS_BADGE_STYLE[license.axis]}`}
                    >
                      {license.axisLabel}
                    </span>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#4A3525]/40 bg-[#FFF8EE]">
                      {shouldRenderRealAsset(skinEntry) ? (
                        <img
                          src={skinEntry.path}
                          alt={license.name}
                          className="h-8 w-8 rounded-lg object-cover"
                        />
                      ) : (
                        <span className="text-xl">{skinEntry.fallbackEmoji}</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-base font-black">{license.name}</div>
                    <div className="text-xs font-bold text-[#8C5E35]">{license.subtitle}</div>
                  </div>

                  <div className="rounded-xl border border-[#4A3525]/25 bg-[#FFF8EE]/90 p-2">
                    <div className="text-xs font-black text-[#2F6B3F]">規則加成</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#4A3525]">
                      {license.description}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#4A3525]/25 bg-[#FCEAE2] p-2">
                    <div className="text-xs font-black text-[#A63A2B]">營業代價</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#4A3525]">
                      {license.costDescription}
                    </p>
                  </div>
                </div>

                <div className="w-full rounded-xl border border-[#4A3525] bg-[#F4B942] py-1.5 text-center text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525]">
                  領取此執照開張
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-center border-t-2 border-[#4A3525]/15 pt-3">
          <button
            type="button"
            data-testid="license-reroll-btn"
            disabled={licenseRerollUsed}
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              rerollOfferedLicenses();
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-2 border-[#4A3525] bg-[#A8D8EA] px-4 py-2 text-xs font-black text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>{licenseRerollUsed ? '已使用免費重抽（0/1）' : '免費整組重抽（剩 1 次）'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
