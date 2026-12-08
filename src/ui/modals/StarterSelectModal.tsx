import { audioManager } from '../../audio';
import { STARTERS, getAssetEntry, shouldRenderRealAsset } from '../../data';
import { useGameStore } from '../../store/useGameStore';

export function StarterSelectModal() {
  const showStarterSelect = useGameStore((s) => s.showStarterSelect);
  const selectStarterAndStart = useGameStore((s) => s.selectStarterAndStart);

  if (!showStarterSelect) return null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/50 p-4 backdrop-blur-[2px]">
      <div className="ui-modal-scale flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-5 text-[#4A3525] shadow-[0_10px_0_#4A3525]">
        <div className="mb-3 text-center">
          <div className="inline-block rounded-full border border-[#4A3525] bg-[#F5E6D3] px-3 py-0.5 text-xs font-black">
            營業執照登記
          </div>
          <h2 className="mt-1 text-xl font-black">選擇今日開店流派</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
          {STARTERS.map((starter) => {
            const skinEntry = getAssetEntry(starter.boardSkinId);
            return (
              <button
                key={starter.id}
                type="button"
                data-testid={`starter-${starter.id}`}
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  selectStarterAndStart(starter.id);
                }}
                className="flex cursor-pointer flex-col items-start gap-2 rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-4 text-left shadow-[0_4px_0_#4A3525] transition-transform hover:-translate-y-0.5 hover:bg-[#FFF3C4] active:translate-y-0.5"
              >
                <div className="flex w-full items-center gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#4A3525]/40 bg-[#FFF8EE]">
                    {shouldRenderRealAsset(skinEntry) ? (
                      <img
                        src={skinEntry.path}
                        alt={starter.name}
                        className="h-10 w-10 rounded-lg object-cover"
                      />
                    ) : (
                      <span className="text-2xl">{skinEntry.fallbackEmoji}</span>
                    )}
                  </div>
                  <div>
                    <div className="text-base font-black">{starter.name}</div>
                    <div className="text-xs font-bold text-[#8C5E35]">{starter.subtitle}</div>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-[#4A3525]/90">{starter.description}</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
