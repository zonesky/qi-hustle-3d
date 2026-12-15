import { Sparkles, Trophy } from 'lucide-react';
import { audioManager } from '../../audio';
import {
  LEADERBOARD_BAND_PLAQUES,
  LICENSES_BY_ID,
  getAssetEntry,
  shouldRenderRealAsset,
} from '../../data';
import { formatCompactNumber } from '../../engine';
import { useGameStore } from '../../store/useGameStore';

export function StageSettleModal() {
  const phase = useGameStore((s) => s.phase);
  const settlement = useGameStore((s) => s.settlement);
  const proceedToShop = useGameStore((s) => s.proceedToShop);
  const restartRun = useGameStore((s) => s.restartRun);
  const openLeaderboardModal = useGameStore((s) => s.openLeaderboardModal);
  const dismissPracticeSettlement = useGameStore((s) => s.dismissPracticeSettlement);

  if (phase !== 'STAGE_SETTLE' || !settlement) return null;

  const iconEntry = getAssetEntry(settlement.won ? 'ui_settle_bento' : 'ui_settle_bankrupt');
  const unlockNotices = (settlement.unlockedLicenseNotices ?? [])
    .map((id) => LICENSES_BY_ID[id])
    .filter((d): d is NonNullable<typeof d> => Boolean(d));

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/50 p-4 backdrop-blur-[2px]">
      <div
        data-testid="stage-settle-modal"
        style={{ maxHeight: 'calc(90dvh / var(--ui-scale))' }}
        className="ui-modal-scale flex w-full max-w-md flex-col items-center overflow-y-auto rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-5 text-[#4A3525] shadow-[0_10px_0_#4A3525] sm:p-6"
      >
        <div className="mb-2 flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3]">
          {shouldRenderRealAsset(iconEntry) ? (
            <img src={iconEntry.path} alt="日結算" className="h-16 w-16 object-contain" />
          ) : (
            <span className="text-4xl">{iconEntry.fallbackEmoji}</span>
          )}
        </div>

        <h2 className="text-xl font-black">
          {settlement.isWeekendPractice
            ? `補班練習（Day ${settlement.day}）結算`
            : settlement.isWeekendAdvance
              ? settlement.won
                ? `週末主線推進（Day ${settlement.day}）通關！`
                : `週末主線推進（Day ${settlement.day}）靈石不足`
              : settlement.won
                ? `Day ${settlement.day} 打烊大吉！`
                : `Day ${settlement.day} 靈石不足`}
        </h2>

        {settlement.isWeekendPractice && (
          <div
            data-testid="practice-settle-notice"
            className="mt-2 w-full rounded-xl border border-[#4A3525]/40 bg-[#E8F4D8] px-3 py-1.5 text-center text-xs font-bold text-[#4A3525]"
          >
            補班練習不推進主線天數、不計入賽季主榜
            {settlement.practiceCapReached ? '（今日練習獎勵已達上限）' : ''}
          </div>
        )}

        {settlement.isWeekendAdvance && (
          <div
            data-testid="weekend-advance-settle-notice"
            className="mt-2 w-full rounded-xl border-2 border-[#4A3525] bg-[#FFF3C4] px-3 py-1.5 text-center text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525]"
          >
            <div>週末推進，不計賽季主榜</div>
            <div className="mt-0.5 font-bold text-[#6E4C32]">
              {settlement.won && settlement.weekendAdvanceQuotaConsumed
                ? '已推進主線進度並消耗今日 1 次推進額度'
                : settlement.won
                  ? '今日推進額度先前已消耗，未重複推進'
                  : '未通關不消耗今日推進額度，可重試本關'}
            </div>
          </div>
        )}

        {unlockNotices.length > 0 && (
          <div
            data-testid="license-unlock-slip"
            className="mt-3 w-full space-y-2 rounded-2xl border-2 border-[#4A3525] bg-[#FFF3C4] p-3 text-left shadow-[0_3px_0_#4A3525]"
          >
            {unlockNotices.map((lic) => (
              <div key={lic.id} className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-sm font-black text-[#4A3525]">
                  <Sparkles className="h-4 w-4 shrink-0 text-[#B86A1E]" />
                  <span>新執照解鎖：{lic.name}</span>
                  <span className="rounded-full border border-[#4A3525] bg-[#FFF8EE] px-2 py-0.5 text-xs font-black">
                    {lic.axisLabel}
                  </span>
                </div>
                <p className="text-xs font-bold leading-snug text-[#4A3525]/90">
                  {lic.unlockHint ?? lic.description}
                </p>
              </div>
            ))}
          </div>
        )}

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

        {/* Leaderboard Paper Slip (§8.1: entered best-12 vs not-entered + rank change) */}
        {settlement.leaderboardSummary && (() => {
          const lb = settlement.leaderboardSummary;
          const bandPlaque = LEADERBOARD_BAND_PLAQUES[lb.band];
          const deltaLabel =
            lb.rankDelta > 0
              ? `↑${lb.rankDelta}`
              : lb.rankDelta < 0
                ? `↓${Math.abs(lb.rankDelta)}`
                : '持平';
          return (
            <div
              data-testid="leaderboard-settle-slip"
              className="mt-3 w-full rounded-2xl border-2 border-[#4A3525] bg-[#FFF3C4] px-3.5 py-2.5 text-left shadow-[0_3px_0_#4A3525] tabular-nums"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-black text-[#4A3525] sm:text-sm">
                  <Trophy className="h-4 w-4 shrink-0 text-[#B86A1E]" />
                  <span>本局榜分 +{lb.runPoints.toLocaleString('en-US')}</span>
                </div>
                <button
                  type="button"
                  data-testid="settle-open-leaderboard-btn"
                  onClick={() => {
                    audioManager.playSfx('sfx_ui_click');
                    openLeaderboardModal('season');
                  }}
                  className="cursor-pointer rounded-lg border border-[#4A3525] bg-[#FFF8EE] px-2 py-0.5 text-xs font-black text-[#4A3525]"
                >
                  看{bandPlaque.plaqueName}
                </button>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs font-bold text-[#6E4C32]">
                {lb.enteredBest12 ? (
                  <span data-testid="lb-settle-slip-status" className="font-black text-[#4A3525]">
                    本季第 {lb.rankAfter ?? '—'} 名（{deltaLabel}）· 已入最佳 {lb.bestRunsCap} 局
                  </span>
                ) : (
                  <span data-testid="lb-settle-slip-status" className="font-black text-[#8C522B]">
                    未進本季最佳 {lb.bestRunsCap} 局（目前第 {lb.rankAfter ?? '—'} 名）
                  </span>
                )}
                <span>歸屬 {lb.seasonId}</span>
              </div>
            </div>
          );
        })()}

        <button
          type="button"
          data-testid="settle-continue-btn"
          onClick={() => {
            audioManager.playSfx('sfx_ui_click');
            if (settlement.isWeekendPractice || settlement.isWeekendAdvance) {
              dismissPracticeSettlement();
            } else if (settlement.won) {
              proceedToShop();
            } else {
              restartRun();
            }
          }}
          className={`mt-5 w-full cursor-pointer rounded-2xl border-2 border-[#4A3525] py-3 text-base font-black shadow-[0_4px_0_#4A3525] transition-transform hover:scale-[1.02] active:translate-y-0.5 ${
            settlement.isWeekendPractice
              ? 'bg-[#C9E4A6]'
              : settlement.isWeekendAdvance
                ? 'bg-[#F4B942]'
                : settlement.won
                  ? 'bg-[#F4B942]'
                  : 'bg-[#F7A072]'
          }`}
        >
          {settlement.isWeekendPractice || settlement.isWeekendAdvance
            ? '返回週末巷口市集'
            : settlement.won
              ? '前往批發夜市補貨'
              : '重新開張挑戰'}
        </button>
      </div>
    </div>
  );
}
