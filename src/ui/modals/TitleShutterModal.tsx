import { audioManager } from '../../audio';
import { WEEKEND_WORLDVIEW_COPY, getAssetEntry, shouldRenderRealAsset } from '../../data';
import {
  formatSeasonLabel,
  formatWeekendRangeLabel,
  getCalendarState,
  getUpcomingWeekendSchedule,
  resolveWeekendSchedule,
} from '../../engine';
import { useGameStore } from '../../store/useGameStore';

export function TitleShutterModal() {
  const phase = useGameStore((s) => s.phase);
  const clockRevision = useGameStore((s) => s.clockRevision);
  const unlockShutter = useGameStore((s) => s.unlockShutter);

  void clockRevision;

  if (phase !== 'TITLE_LOCKED') return null;

  const titleCup = getAssetEntry('diorama_title_cup');
  const cal = getCalendarState();
  const seasonLabel = formatSeasonLabel(cal.seasonId);
  const todaySchedule = resolveWeekendSchedule(cal.weekendId);
  const nextUpcoming = getUpcomingWeekendSchedule(undefined, 1)[0];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/45 p-4 backdrop-blur-[2px]">
      <div className="ui-modal-scale flex w-full max-w-sm flex-col items-center rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-6 text-center text-[#4A3525] shadow-[0_10px_0_#4A3525]">
        <div className="mb-2 rounded-full border border-[#4A3525] bg-[#C89B6E] px-3 py-0.5 text-xs font-black text-[#FFF8EE]">
          {cal.isWeekend ? '週末公休・巷口市集開張' : '巷口靈茶舖 · 2.5D 紙雕茶攤'}
        </div>

        <h1 className="text-2xl font-black tracking-tight sm:text-3xl">煉氣打工仔</h1>
        <p className="mt-1 text-sm font-bold text-[#8C5E35]">搖勻靈茶、拼湊法寶、撐過七日天劫！</p>

        <div className="my-5 flex h-32 w-32 items-center justify-center rounded-2xl border-2 border-[#4A3525]/30 bg-[#F5E6D3] p-3">
          {shouldRenderRealAsset(titleCup) ? (
            <img
              src={titleCup.path}
              alt="靈茶招牌杯"
              className="h-full w-full object-contain drop-shadow-[0_4px_6px_rgba(74,53,37,0.35)]"
            />
          ) : (
            <span className="text-6xl">{titleCup.fallbackEmoji}</span>
          )}
        </div>

        <button
          type="button"
          data-testid="title-open-btn"
          onClick={() => {
            void audioManager.unlock();
            audioManager.playSfx('sfx_shutter_open');
            unlockShutter();
          }}
          className="w-full cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#F4B942] py-3.5 text-base font-black text-[#4A3525] shadow-[0_5px_0_#4A3525] transition-transform hover:scale-[1.02] active:translate-y-1"
        >
          {cal.isWeekend ? '半開鐵捲門・逛巷口市集' : '拉起鐵捲門開張'}
        </button>

        <div
          data-testid="title-weekend-banner"
          className={`mt-3 w-full rounded-xl border border-[#4A3525]/35 px-3 py-2 text-xs font-bold ${
            cal.isWeekend ? 'bg-[#FFF3C4] text-[#4A3525]' : 'bg-[#F5E6D3]/85 text-[#8C5E35]'
          }`}
        >
          {cal.isWeekend ? (
            <>
              <div className="font-black text-[#C84B31]">
                {seasonLabel} · 週末公休（{todaySchedule.event?.title ?? WEEKEND_WORLDVIEW_COPY.freeMarketTitle}）
              </div>
              <div className="mt-0.5 text-xs font-bold text-[#4A3525]/85">
                {WEEKEND_WORLDVIEW_COPY.timezoneNote}
              </div>
            </>
          ) : (
            <>
              <div className="font-black text-[#4A3525] tabular-nums">
                {seasonLabel} · 平日營業中（距週末市集還有 {cal.daysUntilWeekend} 天）
              </div>
              {nextUpcoming && (
                <div className="mt-0.5 text-xs font-bold text-[#6E4C32] tabular-nums">
                  下屆預告：{nextUpcoming.event?.title ?? WEEKEND_WORLDVIEW_COPY.freeMarketTitle}（
                  {formatWeekendRangeLabel(nextUpcoming.weekendId)}）
                </div>
              )}
              <div className="mt-0.5 text-xs font-normal text-[#6E4C32]/90">
                {WEEKEND_WORLDVIEW_COPY.timezoneNote}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
