import { audioManager } from '../../audio';
import { WEEKEND_WORLDVIEW_COPY } from '../../data';
import {
  formatSeasonLabel,
  formatWeekendRangeLabel,
  getCalendarState,
  getUpcomingWeekendSchedule,
  resolveWeekendSchedule,
} from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { CraftIcon, PaperButton } from '../kit';

export function TitleShutterModal() {
  const phase = useGameStore((s) => s.phase);
  const clockRevision = useGameStore((s) => s.clockRevision);
  const unlockShutter = useGameStore((s) => s.unlockShutter);

  void clockRevision;

  if (phase !== 'TITLE_LOCKED') return null;

  const cal = getCalendarState();
  const seasonLabel = formatSeasonLabel(cal.seasonId);
  const todaySchedule = resolveWeekendSchedule(cal.weekendId);
  const nextUpcoming = getUpcomingWeekendSchedule(undefined, 1)[0];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#2E1E13]/52 p-4 backdrop-blur-[2px]"
      style={{
        paddingTop: 'max(12px, env(safe-area-inset-top))',
        paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
      }}
    >
      <div className="ui-modal-scale craft-hinoki-modal flex w-full max-w-sm flex-col overflow-hidden text-center">
        {/* Carved Hinoki Signboard Header */}
        <div className="craft-hinoki-header flex flex-col items-center gap-1 px-5 py-3.5">
          <span className="craft-stamp craft-stamp-vermilion">
            {cal.isWeekend ? '週末公休・巷口市集開張' : '巷口靈茶舖・微縮模型茶攤'}
          </span>
          <h1 className="text-2xl font-black tracking-wide text-[#FFF7E8] sm:text-3xl">
            煉氣打工仔
          </h1>
          <p className="text-xs font-bold text-[#F3D9B4]">搖勻靈茶、拼湊法寶、撐過七日天劫！</p>
        </div>

        {/* Washi Parchment Center */}
        <div className="craft-washi-surface flex flex-col items-center px-5 py-5">
          <div className="craft-card-washi mb-5 flex h-32 w-32 items-center justify-center p-3">
            <CraftIcon
              assetKey="diorama_title_cup"
              alt="靈茶招牌杯"
              className="h-full w-full drop-shadow-[0_4px_6px_rgba(74,53,37,0.35)]"
            />
          </div>

          <PaperButton
            size="lg"
            variant="vermilion"
            silent
            data-testid="title-open-btn"
            onClick={() => {
              void audioManager.unlock();
              audioManager.playSfx('sfx_shutter_open');
              window.setTimeout(() => {
                audioManager.playVoice('voice_bobo_happy', {
                  cooldownMs: 3000,
                  cooldownKey: 'title_welcome',
                });
              }, 340);
              unlockShutter();
            }}
            className="w-full py-3 text-base"
          >
            {cal.isWeekend ? '半開鐵捲門・逛巷口市集' : '拉起鐵捲門開張'}
          </PaperButton>

          <div
            data-testid="title-weekend-banner"
            className={`craft-card-washi-inset mt-3.5 w-full px-3 py-2 text-xs font-bold ${
              cal.isWeekend ? 'bg-[#FFF3C4]/85 text-[#4A3525]' : 'text-[#75563E]'
            }`}
          >
            {cal.isWeekend ? (
              <>
                <div className="font-black text-[#B83828]">
                  {seasonLabel} · 週末公休（{todaySchedule.event?.title ?? WEEKEND_WORLDVIEW_COPY.freeMarketTitle}）
                </div>
                <div className="mt-0.5 text-xs font-bold text-[#5C3820]">
                  {WEEKEND_WORLDVIEW_COPY.timezoneNote}
                </div>
              </>
            ) : (
              <>
                <div className="font-black text-[#4A3525] tabular-nums">
                  {seasonLabel} · 平日營業中（距週末市集還有 {cal.daysUntilWeekend} 天）
                </div>
                {nextUpcoming && (
                  <div className="mt-0.5 text-xs font-bold text-[#75563E] tabular-nums">
                    下屆預告：{nextUpcoming.event?.title ?? WEEKEND_WORLDVIEW_COPY.freeMarketTitle}（
                    {formatWeekendRangeLabel(nextUpcoming.weekendId)}）
                  </div>
                )}
                <div className="mt-0.5 text-xs font-normal text-[#75563E]/90">
                  {WEEKEND_WORLDVIEW_COPY.timezoneNote}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
