import { CUP_MILESTONE_LABELS, LICENSES_BY_ID, WEEKEND_EVENTS_BY_ID } from '../data';
import { useGameStore } from '../store/useGameStore';
import { CraftIcon } from './kit';

export function WeekendCupHud() {
  const activeRunMode = useGameStore((s) => s.activeRunMode);
  const activeCupSession = useGameStore((s) => s.activeCupSession);
  const stageScore = useGameStore((s) => s.stageScore);
  const stepTickCount = useGameStore((s) => s.stepTickCount);
  const lastCupSettlement = useGameStore((s) => s.lastCupSettlement);

  const settleWeekendCupRun = useGameStore((s) => s.settleWeekendCupRun);
  const dismissCupSettlement = useGameStore((s) => s.dismissCupSettlement);
  const openLeaderboardModal = useGameStore((s) => s.openLeaderboardModal);

  return (
    <>
      {/* In-Cup Wooden Paper Slip (Milestone + Remaining Steps + Fixed License) */}
      {activeRunMode === 'weekend_cup' && activeCupSession && (() => {
        const ev = WEEKEND_EVENTS_BY_ID[activeCupSession.eventId];
        const mInfo = CUP_MILESTONE_LABELS[activeCupSession.milestoneKind];
        const licName =
          LICENSES_BY_ID[activeCupSession.licenseId]?.name ?? activeCupSession.licenseId;
        const stepsRemaining = Math.max(0, activeCupSession.stepLimit - stepTickCount);
        const liveValue =
          activeCupSession.milestoneKind === 'score'
            ? stageScore
            : activeCupSession.milestoneKind === 'orders'
              ? activeCupSession.ordersDelivered
              : activeCupSession.milestoneKind === 'clearObstacles'
                ? activeCupSession.obstaclesCleared
                : activeCupSession.maxTierReached;

        return (
          <div
            data-testid="weekend-cup-hud"
            style={{ fontFamily: "'Noto Sans TC', sans-serif" }}
            className="pointer-events-none fixed top-[50px] left-1/2 z-25 w-max max-w-[calc(100vw-16px)] -translate-x-1/2 sm:top-[62px]"
          >
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-2xl border-2 border-[#4A3525] bg-[#FFF3C4]/95 px-2 py-1 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_3px_0_#4A3525] sm:gap-1.5 sm:px-3 sm:py-1.5">
              <span className="hidden items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525] bg-[#F7A072] px-2 py-0.5 text-xs sm:inline-flex">
                <CraftIcon assetKey="ui_day_plaque" alt="週末競速盃" className="h-3.5 w-3.5" />
                {ev?.cup.title ?? '週末競速盃'}
                {activeCupSession.isPracticeAttempt ? '（練習）' : ''}
              </span>

              <span
                data-testid="cup-milestone-progress"
                className="whitespace-nowrap rounded-full border border-[#4A3525]/50 bg-[#FFF8EE] px-2 py-0.5"
              >
                {mInfo.name} {liveValue}/{activeCupSession.milestoneTarget}
              </span>

              <span
                data-testid="cup-steps-remaining"
                className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-[#4A3525]/50 bg-[#FFF8EE] px-2 py-0.5"
              >
                <CraftIcon assetKey="ui_pill_steps" alt="剩餘步數" className="h-3.5 w-3.5" />
                剩{stepsRemaining}步
              </span>

              <span
                data-testid="cup-fixed-license"
                className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-[#4A3525]/50 bg-[#E8D5BE] px-2 py-0.5"
              >
                <CraftIcon assetKey="ui_recipe_scroll" alt="指定執照" className="h-3.5 w-3.5" />
                {licName}
              </span>

              <button
                type="button"
                data-testid="cup-finish-early-btn"
                onClick={() => settleWeekendCupRun({ abandoned: false })}
                className="inline-flex cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-full border border-[#4A3525] bg-[#E85D4A] px-2 py-0.5 text-xs font-black text-[#FFF8EE] hover:brightness-105"
              >
                <CraftIcon assetKey="ui_stamp_deliver" alt="結算" className="h-3.5 w-3.5" />
                結算
              </button>

              <button
                type="button"
                data-testid="cup-abandon-btn"
                onClick={() => settleWeekendCupRun({ abandoned: true })}
                title="放棄本局（計次不入榜）"
                className="inline-flex cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-full border border-[#4A3525]/70 bg-[#EDE2D0] px-2 py-0.5 text-xs font-bold text-[#6E4C32] hover:bg-[#E2D3BC]"
              >
                <span aria-hidden="true">✕</span>
                放棄
              </button>
            </div>
          </div>
        );
      })()}

      {/* Cup Settlement Paper Slip */}
      {lastCupSettlement && (() => {
        const { record, improvedBest, isPracticeAttempt, rank, totalPlayers } = lastCupSettlement;
        const ev = WEEKEND_EVENTS_BY_ID[record.eventId];
        const mInfo = CUP_MILESTONE_LABELS[record.milestoneKind];
        return (
          <div
            data-testid="cup-settlement-modal"
            style={{ fontFamily: "'Noto Sans TC', sans-serif" }}
            className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/45 p-4 backdrop-blur-[2px]"
          >
            <div className="ui-modal-scale w-full max-w-sm rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-5 text-[#4A3525] shadow-[0_8px_0_#4A3525]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#F4B942] px-2.5 py-0.5 text-xs font-black">
                  <CraftIcon assetKey="ui_stamp_deliver" alt="結算印章" className="h-4 w-4" />
                  {isPracticeAttempt ? '盃賽練習結算' : '週末競速盃結算'}
                </span>
                <span className="text-xs font-bold text-[#8C5E35] tabular-nums">
                  {record.weekendId}
                </span>
              </div>

              <h3 className="mt-2 text-lg font-black">{ev?.cup.title ?? '巷口拚翻桌'}</h3>

              <div className="mt-3 space-y-1.5 rounded-2xl border-2 border-[#4A3525]/35 bg-[#F5E6D3] p-3 text-xs font-bold tabular-nums">
                <div className="flex justify-between">
                  <span>盃賽總分</span>
                  <span className="text-base font-black text-[#C84B31]">
                    {record.points} 分{improvedBest ? '（刷新最佳！）' : ''}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>里程碑（{mInfo.name}）</span>
                  <span>
                    {record.milestoneValue} / {record.milestoneTarget} {mInfo.unit}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>實耗步數 / 用時</span>
                  <span>
                    {record.stepsUsed} 步 · {record.elapsedSec} 秒
                  </span>
                </div>
                {!isPracticeAttempt && rank !== null && (
                  <div className="flex justify-between border-t border-[#4A3525]/20 pt-1.5">
                    <span>目前盃賽榜名次</span>
                    <span className="font-black text-[#8C522B]">
                      第 {rank} 名 / {totalPlayers} 人
                    </span>
                  </div>
                )}
              </div>

              <p className="mt-2 text-xs font-bold text-[#6E4C32]">
                {isPracticeAttempt
                  ? '本次為次數用完後的練習局，不計入盃賽榜與賽季主榜。'
                  : '盃賽成績僅計入週末盃賽榜（不影響賽季主榜），週一自動結算發獎。'}
              </p>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    dismissCupSettlement();
                    openLeaderboardModal('cup');
                  }}
                  className="flex-1 cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#FFF3C4] py-2 text-xs font-black text-[#4A3525] shadow-[0_3px_0_#4A3525]"
                >
                  查看盃賽榜
                </button>
                <button
                  type="button"
                  data-testid="cup-settlement-close-btn"
                  onClick={dismissCupSettlement}
                  className="flex-1 cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F4B942] py-2 text-xs font-black text-[#4A3525] shadow-[0_3px_0_#4A3525]"
                >
                  回巷口市集
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
