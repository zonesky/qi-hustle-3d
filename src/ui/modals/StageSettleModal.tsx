import { audioManager } from '../../audio';
import { LEADERBOARD_BAND_PLAQUES, LICENSES_BY_ID } from '../../data';
import { formatCompactNumber } from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

export function StageSettleModal() {
  const phase = useGameStore((s) => s.phase);
  const settlement = useGameStore((s) => s.settlement);
  const proceedToShop = useGameStore((s) => s.proceedToShop);
  const restartRun = useGameStore((s) => s.restartRun);
  const openLeaderboardModal = useGameStore((s) => s.openLeaderboardModal);
  const dismissPracticeSettlement = useGameStore((s) => s.dismissPracticeSettlement);

  if (phase !== 'STAGE_SETTLE' || !settlement) return null;

  const iconKey = settlement.won ? 'ui_settle_bento' : 'ui_settle_bankrupt';
  const unlockNotices = (settlement.unlockedLicenseNotices ?? [])
    .map((id) => LICENSES_BY_ID[id])
    .filter((d): d is NonNullable<typeof d> => Boolean(d));

  const titleText = settlement.isWeekendPractice
    ? `補班練習（Day ${settlement.day}）結算`
    : settlement.isWeekendAdvance
      ? settlement.won
        ? `週末主線推進（Day ${settlement.day}）通關！`
        : `週末主線推進（Day ${settlement.day}）靈石不足`
      : settlement.won
        ? `Day ${settlement.day} 打烊大吉！`
        : `Day ${settlement.day} 靈石不足`;

  const continueVariant = settlement.isWeekendPractice
    ? 'jade'
    : settlement.isWeekendAdvance || settlement.won
      ? 'gold'
      : 'vermilion';

  const continueLabel =
    settlement.isWeekendPractice || settlement.isWeekendAdvance
      ? '返回週末巷口市集'
      : settlement.won
        ? '前往批發夜市補貨'
        : '重新開張挑戰';

  return (
    <ModalFrame
      id="stage-settle-modal"
      open={phase === 'STAGE_SETTLE' && Boolean(settlement)}
      disableBackdropClose
      disableEscapeClose
      title={titleText}
      subtitle={settlement.won ? '✓ 本日達標，清點帳本與營收！' : '✕ 靈石未達門檻，整理後再戰！'}
      maxWidthClass="max-w-md"
      bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
      headerIcon={
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
          <CraftIcon assetKey={iconKey} alt="日結算" className="h-10 w-10" />
        </div>
      }
      footer={
        <PaperButton
          size="lg"
          variant={continueVariant}
          data-testid="settle-continue-btn"
          onClick={() => {
            if (settlement.isWeekendPractice || settlement.isWeekendAdvance) {
              dismissPracticeSettlement();
            } else if (settlement.won) {
              proceedToShop();
            } else {
              restartRun();
            }
          }}
          className="w-full"
        >
          {continueLabel}
        </PaperButton>
      }
    >
      <div data-testid="stage-settle-modal" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          {/* Outcome Hero Emblem + Dual-coded Status Stamp */}
          <div className="flex items-center justify-between gap-3 rounded-xl border-2 border-[#7A4E2D]/45 bg-[#FFF9ED] px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-2 border-[#5C3820] bg-[#F5E6D3] p-1.5">
                <CraftIcon assetKey={iconKey} alt="結算圖示" className="h-11 w-11" />
              </div>
              <div>
                <StampBadge tone={settlement.won ? 'jade' : 'vermilion'}>
                  {settlement.won ? '✓ 打烊通關' : '✕ 靈石不足'}
                </StampBadge>
                <div className="craft-text-caption mt-1 text-[#75563E]">本日靈石結算</div>
              </div>
            </div>
            <div className="text-right tabular-nums">
              <div className="craft-text-number-lg text-[#4A3525]">
                {formatCompactNumber(settlement.stageScore)}
              </div>
              <div className="craft-text-caption text-[#75563E]">
                目標 {formatCompactNumber(settlement.targetScore)}
              </div>
            </div>
          </div>

          {settlement.isWeekendPractice && (
            <div
              data-testid="practice-settle-notice"
              className="craft-text-body rounded-xl border-2 border-[#366C59]/60 bg-[#E6F2EA] px-3.5 py-2 text-center text-[#2F6150]"
            >
              ◈ 補班練習不推進主線天數、不計入賽季主榜
              {settlement.practiceCapReached ? '（今日練習獎勵已達上限）' : ''}
            </div>
          )}

          {settlement.isWeekendAdvance && (
            <div
              data-testid="weekend-advance-settle-notice"
              className="craft-card-washi bg-[#FFF3C4] px-3.5 py-2.5 text-center"
            >
              <div className="craft-text-label text-[#4A3525]">▲ 週末推進，不計賽季主榜</div>
              <div className="craft-text-body mt-0.5 text-[#5C3820]">
                {settlement.won && settlement.weekendAdvanceQuotaConsumed
                  ? '✓ 已推進主線進度並消耗今日 1 次推進額度'
                  : settlement.won
                    ? '● 今日推進額度先前已消耗，未重複推進'
                    : '○ 未通關不消耗今日推進額度，可重試本關'}
              </div>
            </div>
          )}

          {unlockNotices.length > 0 && (
            <div
              data-testid="license-unlock-slip"
              className="craft-card-washi space-y-2 bg-[#FFF4CF] p-3.5 text-left"
            >
              {unlockNotices.map((lic) => (
                <div key={lic.id} className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-base font-black text-[#4A3525]">
                    <CraftIcon assetKey="ui_stamp_deliver" alt="解鎖執照" className="h-5 w-5" />
                    <span>★ 新執照解鎖：{lic.name}</span>
                    <StampBadge tone="gold">{lic.axisLabel}</StampBadge>
                  </div>
                  <p className="craft-text-body text-[#4A3525]/92">
                    {lic.unlockHint ?? lic.description}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Revenue Breakdown Slip */}
          <div className="craft-card-washi space-y-2 p-4 tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="craft-text-body text-[#5C3820]">今日靈石</span>
              <span className="craft-text-number text-[#4A3525]">
                {formatCompactNumber(settlement.stageScore)} /{' '}
                {formatCompactNumber(settlement.targetScore)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="craft-text-body text-[#5C3820]">底薪收入</span>
              <span className="craft-text-number flex items-center gap-1 text-[#4A3525]">
                <span>+{settlement.baseSalary}</span>
                <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4" />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="craft-text-body text-[#5C3820]">剩餘步數獎勵</span>
              <span className="craft-text-number flex items-center gap-1 text-[#4A3525]">
                <span>+{settlement.stepBonus}</span>
                <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4" />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="craft-text-body text-[#5C3820]">利息與超額獎金</span>
              <span className="craft-text-number flex items-center gap-1 text-[#4A3525]">
                <span>+{settlement.interestBonus + settlement.overTargetBonus}</span>
                <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4" />
              </span>
            </div>
            {settlement.overdraftPenalty > 0 && (
              <div className="flex items-center justify-between gap-2 text-[#B83828]">
                <span className="craft-text-label">▲ 賒帳罰金</span>
                <span className="craft-text-number flex items-center gap-1">
                  <span>-{settlement.overdraftPenalty}</span>
                  <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4" />
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 border-t-2 border-dashed border-[#7A4E2D]/40 pt-2.5">
              <span className="text-base font-black text-[#4A3525]">結算淨收益</span>
              <span className="craft-text-number-lg flex items-center gap-1.5 text-[#8C522B]">
                <span>+{settlement.totalGoldEarned}</span>
                <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-5 w-5" />
              </span>
            </div>
          </div>

          {/* Leaderboard Paper Slip (§8.1) */}
          {settlement.leaderboardSummary &&
            (() => {
              const lb = settlement.leaderboardSummary;
              const bandPlaque = LEADERBOARD_BAND_PLAQUES[lb.band];
              const deltaLabel =
                lb.rankDelta > 0
                  ? `↑${lb.rankDelta}`
                  : lb.rankDelta < 0
                    ? `↓${Math.abs(lb.rankDelta)}`
                    : '＝持平';
              return (
                <div
                  data-testid="leaderboard-settle-slip"
                  className="craft-order-slip px-3.5 py-3 text-left tabular-nums"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <CraftIcon assetKey="ui_day_plaque" alt="街坊榜" className="h-5 w-5" />
                      <span className="craft-text-label text-[#4A3525]">
                        本局榜分 +{lb.runPoints.toLocaleString('en-US')}
                      </span>
                    </div>
                    <PaperButton
                      size="sm"
                      variant="washi"
                      silent
                      data-testid="settle-open-leaderboard-btn"
                      onClick={() => {
                        audioManager.playSfx('sfx_ui_click');
                        openLeaderboardModal('season');
                      }}
                      className="text-sm"
                    >
                      看{bandPlaque.plaqueName}
                    </PaperButton>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                    {lb.enteredBest12 ? (
                      <span
                        data-testid="lb-settle-slip-status"
                        className="craft-text-body font-black text-[#2F6150]"
                      >
                        ★ 本季第 {lb.rankAfter ?? '—'} 名（{deltaLabel}）· 已入最佳 {lb.bestRunsCap}{' '}
                        局
                      </span>
                    ) : (
                      <span
                        data-testid="lb-settle-slip-status"
                        className="craft-text-body font-black text-[#8C522B]"
                      >
                        ○ 未進本季最佳 {lb.bestRunsCap} 局（目前第 {lb.rankAfter ?? '—'} 名）
                      </span>
                    )}
                    <span className="craft-text-caption text-[#75563E]">歸屬 {lb.seasonId}</span>
                  </div>
                </div>
              );
            })()}
        </div>
      </div>
    </ModalFrame>
  );
}
