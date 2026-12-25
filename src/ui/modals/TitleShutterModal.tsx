import { useEffect, useRef, useState } from 'react';
import { audioManager } from '../../audio';
import { ASSET_MANIFEST, WEEKEND_WORLDVIEW_COPY } from '../../data';
import {
  formatSeasonLabel,
  formatWeekendRangeLabel,
  getCalendarState,
  getUpcomingWeekendSchedule,
  resolveWeekendSchedule,
} from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { CraftIcon, PaperButton, StampBadge } from '../kit';

export function TitleShutterModal() {
  const phase = useGameStore((s) => s.phase);
  const clockRevision = useGameStore((s) => s.clockRevision);
  const unlockShutter = useGameStore((s) => s.unlockShutter);
  const [isRollingUp, setIsRollingUp] = useState(false);
  const [muted, setMuted] = useState(() => audioManager.getSettings().muted);
  const curtainRef = useRef<HTMLDivElement | null>(null);

  void clockRevision;

  useEffect(() => {
    return audioManager.subscribeSettings((settings) => {
      setMuted(settings.muted);
    });
  }, []);

  useEffect(() => {
    if (phase === 'TITLE_LOCKED') {
      setIsRollingUp(false);
    }
  }, [phase]);

  useEffect(() => {
    if (phase !== 'TITLE_LOCKED' || isRollingUp) return;
    const root = curtainRef.current;
    if (!root) return;
    root.querySelector<HTMLButtonElement>('[data-testid="title-open-btn"]')?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    root.addEventListener('keydown', onKeyDown);
    return () => root.removeEventListener('keydown', onKeyDown);
  }, [phase, isRollingUp]);

  useEffect(() => {
    if (!isRollingUp) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(
      () => {
        setIsRollingUp(false);
      },
      prefersReduced ? 20 : 540
    );
    return () => window.clearTimeout(timer);
  }, [isRollingUp]);

  if (phase !== 'TITLE_LOCKED' && !isRollingUp) return null;

  const cal = getCalendarState();
  const seasonLabel = formatSeasonLabel(cal.seasonId);
  const todaySchedule = resolveWeekendSchedule(cal.weekendId);
  const nextUpcoming = getUpcomingWeekendSchedule(undefined, 1)[0];
  const shutterBgPath = ASSET_MANIFEST.diorama_title_shutter.path;

  const handleOpenShutter = () => {
    if (isRollingUp) return;
    void audioManager.unlock();
    audioManager.playSfx('sfx_shutter_open');
    window.setTimeout(() => {
      audioManager.playVoice('voice_bobo_happy', {
        cooldownMs: 3000,
        cooldownKey: 'title_welcome',
      });
    }, 340);
    setIsRollingUp(true);
    unlockShutter();
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    audioManager.setSettings({ muted: nextMuted });
    if (!nextMuted) {
      void audioManager.unlock();
      audioManager.playSfx('sfx_ui_click');
    }
  };

  return (
    <div
      ref={curtainRef}
      role="dialog"
      aria-modal="true"
      aria-label="靈氣手搖茶舖・煉氣打工仔開張鐵捲門"
      data-testid="title-shutter-curtain"
      className={`fixed inset-0 z-40 flex flex-col justify-between overflow-hidden bg-[#362519] ${
        isRollingUp ? 'shutter-roll-up pointer-events-none' : ''
      }`}
      style={{
        paddingTop: 'max(14px, env(safe-area-inset-top))',
        paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(16px, env(safe-area-inset-left))',
        paddingRight: 'max(16px, env(safe-area-inset-right))',
      }}
    >
      {/* Fullscreen Opaque Traditional Taiwanese Roll-Up Metal Shutter Curtain */}
      <img
        src={shutterBgPath}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none"
      />
      {/* Airy edge vignette only — keeps corrugated shutter & red lanterns clearly visible */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(46,30,19,0.52)_0%,rgba(46,30,19,0.06)_30%,rgba(46,30,19,0.04)_64%,rgba(46,30,19,0.58)_100%)]"
      />

      {/* TOP ZONE: Hanging Carved Hinoki Calligraphy Wooden Plaque */}
      <header className="relative z-10 mx-auto flex w-full max-w-lg flex-col items-center pt-1 sm:pt-3">
        {/* Decorative wooden/brass hanging ropes beneath eaves */}
        <div
          aria-hidden="true"
          className="flex w-44 items-end justify-between px-4 sm:w-56"
        >
          <span className="h-3.5 w-1.5 rounded-t-sm border border-[#3A200F] bg-gradient-to-b from-[#C89B6E] to-[#7A4E2D] shadow-sm" />
          <span className="h-3.5 w-1.5 rounded-t-sm border border-[#3A200F] bg-gradient-to-b from-[#C89B6E] to-[#7A4E2D] shadow-sm" />
        </div>

        {/* Carved Hinoki Signboard Plaque */}
        <div className="craft-pop-in relative w-full rounded-2xl border-[3px] border-[#3F2412] bg-[linear-gradient(180deg,#8A5A35_0%,#663E21_55%,#523019_100%)] px-4 py-3 shadow-[0_6px_0_#3A200F,0_14px_28px_rgba(36,20,10,0.55),inset_0_1.5px_0_rgba(255,232,190,0.38)] sm:px-6 sm:py-4">
          {/* Inner gilded frame border */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-1.5 rounded-xl border border-[#F4C453]/45"
          />
          {/* Corner brass nails */}
          <span
            aria-hidden="true"
            className="absolute top-2.5 left-2.5 h-2 w-2 rounded-full border border-[#3A200F] bg-[#F4C453]"
          />
          <span
            aria-hidden="true"
            className="absolute top-2.5 right-2.5 h-2 w-2 rounded-full border border-[#3A200F] bg-[#F4C453]"
          />

          <div className="relative flex items-center justify-center gap-3 sm:gap-4">
            {/* Tea Cup Medallion */}
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-2 border-[#F4C453]/70 bg-[radial-gradient(circle_at_35%_30%,#FFF9ED_0%,#ECD7B6_100%)] p-1.5 shadow-[0_3px_0_#3A200F] sm:h-16 sm:w-16">
              <CraftIcon
                assetKey="diorama_title_cup"
                alt="靈氣手搖茶舖招牌杯"
                className="h-full w-full drop-shadow-[0_2px_4px_rgba(74,53,37,0.35)]"
              />
            </div>

            {/* Calligraphy Title & Subtitle */}
            <div className="min-w-0 text-left">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="craft-text-caption tracking-[0.18em] text-[#F4C453]">
                  靈氣手搖茶舖
                </span>
                <StampBadge tone={cal.isWeekend ? 'gold' : 'vermilion'}>
                  {cal.isWeekend ? '★ 週末市集' : '◆ 巷口營業'}
                </StampBadge>
              </div>
              <h1 className="mt-0.5 text-2xl font-black tracking-[0.12em] text-[#FFF7E8] [text-shadow:0_2px_0_#3A200F] sm:text-3xl">
                煉氣打工仔
              </h1>
              <p className="craft-text-body mt-0.5 text-[#F3D9B4]">
                搖勻靈茶、拼湊法寶、撐過七日天劫！
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* MIDDLE OPEN SHUTTER SPACE — intentionally unobstructed to showcase the 3D metal shutter */}
      <div className="flex-1" aria-hidden="true" />

      {/* LOWER-CENTER & BOTTOM ZONE: Vermilion Stamp CTA near Shutter Handle + Bottom Wooden Season Plaque */}
      <div className="relative z-10 mx-auto flex w-full max-w-xl flex-col items-center gap-3 pb-1 sm:gap-4 sm:pb-2">
        {/* Anchored right above the physical shutter handle */}
        <div className="flex flex-col items-center gap-1.5">
          <PaperButton
            size="lg"
            variant="vermilion"
            silent
            data-testid="title-open-btn"
            onClick={handleOpenShutter}
            className="min-h-[56px] min-w-[248px] rounded-2xl border-[3px] border-[#5E1910] px-7 py-3.5 text-lg tracking-wider shadow-[0_5px_0_#5E1910,0_12px_26px_rgba(46,30,19,0.58)] sm:min-w-[290px] sm:px-9 sm:text-xl"
          >
            <CraftIcon
              assetKey="ui_stamp_deliver"
              alt="開張印章"
              className="h-6 w-6 drop-shadow-[0_1px_1px_rgba(58,32,15,0.45)]"
            />
            <span>{cal.isWeekend ? '半開鐵捲門・逛巷口市集' : '拉起鐵捲門開張'}</span>
          </PaperButton>
        </div>

        {/* Bottom Edge: Compact Handcrafted Wooden Season Plaque + Secondary Audio Trigger */}
        <div className="flex w-full flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          <div
            data-testid="title-weekend-banner"
            className="craft-wood-signpost flex min-h-[48px] flex-1 items-center gap-2.5 px-3.5 py-2 text-left"
          >
            <CraftIcon
              assetKey="ui_day_plaque"
              alt="賽季木牌"
              className="h-7 w-7 shrink-0 drop-shadow-[0_1px_2px_rgba(36,20,10,0.45)]"
            />
            <div className="min-w-0 flex-1">
              {cal.isWeekend ? (
                <>
                  <div className="craft-text-label truncate text-[#FFE8B6] tabular-nums">
                    ★ {seasonLabel} · 週末公休（
                    {todaySchedule.event?.title ?? WEEKEND_WORLDVIEW_COPY.freeMarketTitle}）
                  </div>
                  <div className="craft-text-caption mt-0.5 truncate text-[#F3D9B4]">
                    {WEEKEND_WORLDVIEW_COPY.timezoneNote}
                  </div>
                </>
              ) : (
                <>
                  <div className="craft-text-label truncate text-[#FFF7E8] tabular-nums">
                    ◆ {seasonLabel} · 平日營業（距週末市集{' '}
                    <span className="text-[#F4C453]">{cal.daysUntilWeekend}</span> 天）
                  </div>
                  <div className="craft-text-caption mt-0.5 truncate text-[#F3D9B4] tabular-nums">
                    {nextUpcoming
                      ? `下屆預告：${nextUpcoming.event?.title ?? WEEKEND_WORLDVIEW_COPY.freeMarketTitle}（${formatWeekendRangeLabel(nextUpcoming.weekendId)}）· `
                      : ''}
                    {WEEKEND_WORLDVIEW_COPY.timezoneNote}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-center gap-2">
            <PaperButton
              size="sm"
              variant="wood"
              silent
              onClick={handleToggleMute}
              aria-label={muted ? '開啟音效' : '切換靜音'}
              aria-pressed={muted}
              className="min-h-[48px] px-3.5 text-sm whitespace-nowrap"
            >
              <span aria-hidden="true">{muted ? '✕' : '♪'}</span>
              <span>{muted ? '靜音中' : '音效開'}</span>
            </PaperButton>
          </div>
        </div>
      </div>
    </div>
  );
}
