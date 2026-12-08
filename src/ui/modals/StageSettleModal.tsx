import { audioManager } from '../../audio';
import { getAssetEntry, shouldRenderRealAsset } from '../../data';
import { formatCompactNumber } from '../../engine';
import { useGameStore } from '../../store/useGameStore';

export function StageSettleModal() {
  const phase = useGameStore((s) => s.phase);
  const settlement = useGameStore((s) => s.settlement);
  const proceedToShop = useGameStore((s) => s.proceedToShop);
  const restartRun = useGameStore((s) => s.restartRun);

  if (phase !== 'STAGE_SETTLE' || !settlement) return null;

  const iconEntry = getAssetEntry(settlement.won ? 'ui_settle_bento' : 'ui_settle_bankrupt');

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/50 p-4 backdrop-blur-[2px]">
      <div
        data-testid="stage-settle-modal"
        className="ui-modal-scale flex w-full max-w-md flex-col items-center rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-6 text-[#4A3525] shadow-[0_10px_0_#4A3525]"
      >
        <div className="mb-2 flex h-20 w-20 items-center justify-center rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3]">
          {shouldRenderRealAsset(iconEntry) ? (
            <img src={iconEntry.path} alt="日結算" className="h-16 w-16 object-contain" />
          ) : (
            <span className="text-4xl">{iconEntry.fallbackEmoji}</span>
          )}
        </div>

        <h2 className="text-xl font-black">
          {settlement.won ? `Day ${settlement.day} 打烊大吉！` : `Day ${settlement.day} 靈石不足`}
        </h2>

        <div className="mt-4 w-full space-y-2 rounded-2xl border-2 border-[#4A3525]/30 bg-[#F5E6D3] p-4 text-sm font-bold tabular-nums">
          <div className="flex justify-between">
            <span>今日靈石</span>
            <span>
              {formatCompactNumber(settlement.stageScore)} /{' '}
              {formatCompactNumber(settlement.targetScore)}
            </span>
          </div>
          <div className="flex justify-between">
            <span>底薪收入</span>
            <span>+{settlement.baseSalary} 🪙</span>
          </div>
          <div className="flex justify-between">
            <span>剩餘步數獎勵</span>
            <span>+{settlement.stepBonus} 🪙</span>
          </div>
          <div className="flex justify-between">
            <span>利息與超額獎金</span>
            <span>+{settlement.interestBonus + settlement.overTargetBonus} 🪙</span>
          </div>
          {settlement.overdraftPenalty > 0 && (
            <div className="flex justify-between text-[#B83A2A]">
              <span>賒帳罰金</span>
              <span>-{settlement.overdraftPenalty} 🪙</span>
            </div>
          )}
          <div className="flex justify-between border-t border-[#4A3525]/25 pt-2 text-base font-black">
            <span>結算淨收益</span>
            <span>+{settlement.totalGoldEarned} 🪙</span>
          </div>
        </div>

        <button
          type="button"
          data-testid="settle-continue-btn"
          onClick={() => {
            audioManager.playSfx('sfx_ui_click');
            if (settlement.won) {
              proceedToShop();
            } else {
              restartRun();
            }
          }}
          className={`mt-5 w-full cursor-pointer rounded-2xl border-2 border-[#4A3525] py-3 text-base font-black shadow-[0_4px_0_#4A3525] transition-transform hover:scale-[1.02] active:translate-y-0.5 ${
            settlement.won ? 'bg-[#F4B942]' : 'bg-[#F7A072]'
          }`}
        >
          {settlement.won ? '前往批發夜市補貨' : '重新開張挑戰'}
        </button>
      </div>
    </div>
  );
}
