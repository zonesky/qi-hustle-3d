import { BookOpen, Calendar, Coins, Heart, Sparkles, Swords, Trophy, Utensils } from 'lucide-react';
import {
  CHARACTER_DISPLAY_NAMES,
  CUP_MILESTONE_LABELS,
  EPISODES_BY_ID,
  LICENSES_BY_ID,
  WEEKEND_TUNING,
  WEEKEND_WORLDVIEW_COPY,
} from '../data';
import {
  formatWeekendRangeLabel,
  getAffinityTierLabel,
  getCalendarState,
  resolveCupLicenseId,
  resolveWeekendSchedule,
} from '../engine';
import { useGameStore } from '../store/useGameStore';

export function WeekendMarketOverlay() {
  const showWeekendMarket = useGameStore((s) => s.showWeekendMarket);
  const phase = useGameStore((s) => s.phase);
  const seasonBand = useGameStore((s) => s.season.band);
  const weekend = useGameStore((s) => s.weekend);
  const clockRevision = useGameStore((s) => s.clockRevision);

  const startWeekendCupRun = useGameStore((s) => s.startWeekendCupRun);
  const startWeekendPracticeRun = useGameStore((s) => s.startWeekendPracticeRun);
  const openWeekendGacha = useGameStore((s) => s.openWeekendGacha);
  const watchWeekendGossip = useGameStore((s) => s.watchWeekendGossip);
  const openEventCodex = useGameStore((s) => s.openEventCodex);
  const openLeaderboardModal = useGameStore((s) => s.openLeaderboardModal);
  const closeWeekendMarket = useGameStore((s) => s.closeWeekendMarket);

  // Use clockRevision so React re-evaluates calendar when debug clock changes
  void clockRevision;

  if (!showWeekendMarket || phase === 'TITLE_LOCKED' || phase === 'DIALOGUE_LOCK') {
    return null;
  }

  const cal = getCalendarState();
  const sched = resolveWeekendSchedule(cal.weekendId);
  const eventDef = sched.event;
  const band = seasonBand ?? 'normal';
  const part = weekend.participated[cal.weekendId];

  const cupAttemptsUsed = part?.cupAttempts ?? 0;
  const cupAttemptsLeft = Math.max(0, WEEKEND_TUNING.cupAttemptsMax - cupAttemptsUsed);
  const cupBestPoints = part?.cupBest?.points ?? null;
  const cupLicenseId = eventDef ? resolveCupLicenseId(cal.weekendId, band, eventDef) : null;
  const cupLicenseName = cupLicenseId ? LICENSES_BY_ID[cupLicenseId]?.name ?? cupLicenseId : '無';
  const cupMilestoneInfo = eventDef ? CUP_MILESTONE_LABELS[eventDef.cup.milestone] : null;

  const orderCount = eventDef
    ? weekend.limitedOrdersCompletedByEvent[eventDef.eventId] ?? 0
    : 0;
  const featuredCharId = eventDef?.featuredCharacterId ?? 'bobo';
  const featuredCharName = CHARACTER_DISPLAY_NAMES[featuredCharId] ?? featuredCharId;
  const charAffinity = weekend.affinity[featuredCharId] ?? 0;
  const affinityInfo = getAffinityTierLabel(charAffinity);
  const gossipIds = eventDef?.gossipEpisodeIds ?? [];

  return (
    <div
      data-testid="weekend-market-overlay"
      style={{ fontFamily: "'Noto Sans TC', sans-serif" }}
      className="pointer-events-none fixed inset-0 z-25 flex flex-col justify-between p-2.5 pt-14 pb-3 sm:p-5 sm:pt-18 sm:pb-5"
    >
      {/* Top Hanging Wooden Closure Plaque (Diegetic sign over 3D tea shop) */}
      <div className="pointer-events-auto mx-auto flex w-full max-w-xl flex-col items-center">
        <div
          data-testid="weekend-closed-plaque"
          className="relative flex w-full flex-col items-center rounded-2xl border-[3px] border-[#4A3525] bg-[#FFF8EE]/95 px-3.5 py-2.5 text-center text-[#4A3525] shadow-[0_5px_0_#4A3525]"
        >
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#C84B31] px-2.5 py-0.5 text-xs font-black text-[#FFF8EE]">
              <Calendar className="h-3.5 w-3.5" />
              {WEEKEND_WORLDVIEW_COPY.closedPlaqueTitle}
            </span>
            <span className="rounded-full border border-[#4A3525] bg-[#FFF3C4] px-2 py-0.5 text-xs font-black tabular-nums">
              {formatWeekendRangeLabel(cal.weekendId)}
            </span>
            {eventDef && (
              <span className="rounded-full border border-[#4A3525] bg-[#E8D5BE] px-2 py-0.5 text-xs font-black">
                {sched.isFirstRun ? '首發屆' : `復刻第 ${sched.editionNumber} 屆`}
              </span>
            )}
          </div>

          <h2 className="mt-1 text-base font-black tracking-tight sm:text-xl">
            {eventDef ? eventDef.title : WEEKEND_WORLDVIEW_COPY.freeMarketTitle}
          </h2>
          <p className="mt-0.5 text-xs font-bold text-[#6E4C32]">
            {eventDef ? eventDef.theme : WEEKEND_WORLDVIEW_COPY.freeMarketTheme}
          </p>

          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              data-testid="weekend-open-codex-btn"
              onClick={openEventCodex}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border-2 border-[#4A3525] bg-[#FFF3C4] px-3 py-1 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:brightness-105"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>活動集章冊</span>
            </button>
            <button
              type="button"
              data-testid="weekend-open-cup-board-btn"
              onClick={() => openLeaderboardModal('cup')}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border-2 border-[#4A3525] bg-[#F5E6D3] px-3 py-1 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:brightness-105"
            >
              <Trophy className="h-3.5 w-3.5 text-[#B86A1E]" />
              <span>週末盃賽榜</span>
            </button>
            <button
              type="button"
              data-testid="weekend-close-market-btn"
              onClick={closeWeekendMarket}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#4A3525]/70 bg-[#EDE2D0] px-2.5 py-1 text-xs font-bold text-[#4A3525]"
            >
              先看看茶舖
            </button>
          </div>
        </div>
      </div>

      {/* Four Diegetic Market Stalls Positioned Around the 3D Alley Diorama (Non-overlapping on Desktop & Mobile) */}
      <div className="pointer-events-none mx-auto grid w-full max-w-4xl grid-cols-2 gap-2.5 sm:gap-4">
        {/* Stall 1: 巷口拚翻桌（競速盃擂台攤） */}
        <div
          data-testid="weekend-stall-cup"
          className="pointer-events-auto flex flex-col justify-between rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/94 p-2.5 text-[#4A3525] shadow-[0_4px_0_#4A3525] sm:p-3.5"
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#F7A072] px-2 py-0.5 text-xs font-black">
                <Swords className="h-3.5 w-3.5" />
                巷口拚翻桌
              </span>
              <span className="text-xs font-black text-[#8C522B] tabular-nums">
                剩 {cupAttemptsLeft}/{WEEKEND_TUNING.cupAttemptsMax} 次
              </span>
            </div>
            <div className="mt-1.5 text-sm font-black">
              {eventDef ? eventDef.cup.title : '本週無盃賽'}
            </div>
            {eventDef && cupMilestoneInfo ? (
              <div className="mt-1 space-y-0.5 text-xs font-bold text-[#6E4C32] tabular-nums">
                <div>
                  里程碑：{cupMilestoneInfo.name}（限 {eventDef.cup.stepLimit} 步）
                </div>
                <div>指定執照：{cupLicenseName}</div>
                <div>最佳盃賽分：{cupBestPoints !== null ? cupBestPoints : '尚未挑戰'}</div>
              </div>
            ) : (
              <p className="mt-1 text-xs font-bold text-[#6E4C32]">自由市集期間暫不開盃賽。</p>
            )}
          </div>
          <button
            type="button"
            data-testid="weekend-start-cup-btn"
            disabled={!eventDef}
            onClick={() => startWeekendCupRun()}
            className="mt-2.5 w-full cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F4B942] py-1.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cupAttemptsLeft > 0 ? '登台打競速盃' : '練習賽（不入榜）'}
          </button>
        </div>

        {/* Stall 2: 街坊限定訂單（補班練習攤） */}
        <div
          data-testid="weekend-stall-orders"
          className="pointer-events-auto flex flex-col justify-between rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/94 p-2.5 text-[#4A3525] shadow-[0_4px_0_#4A3525] sm:p-3.5"
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#D8E8C8] px-2 py-0.5 text-xs font-black">
                <Utensils className="h-3.5 w-3.5" />
                限定訂單攤
              </span>
              <span className="text-xs font-black text-[#5B7A4A] tabular-nums">
                {orderCount}/10 單
              </span>
            </div>
            <div className="mt-1.5 text-sm font-black">街坊補班練習</div>
            <div className="mt-1 space-y-0.5 text-xs font-bold text-[#6E4C32] tabular-nums">
              <div>懸賞槽換上限定單，跨屆累計不重置</div>
              <div className="flex items-center gap-1">
                <Coins className="h-3.5 w-3.5 text-[#C27832]" />
                <span>階梯獎：3 / 6 / 10 單</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="weekend-start-practice-btn"
            disabled={!WEEKEND_TUNING.practiceEnabled}
            onClick={() => startWeekendPracticeRun()}
            className="mt-2.5 w-full cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#C9E4A6] py-1.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            開張補班練習
          </button>
        </div>

        {/* Stall 3: 市集扭蛋機（週末扭蛋攤） */}
        <div
          data-testid="weekend-stall-gacha"
          className="pointer-events-auto flex flex-col justify-between rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/94 p-2.5 text-[#4A3525] shadow-[0_4px_0_#4A3525] sm:p-3.5"
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#FFF3C4] px-2 py-0.5 text-xs font-black">
                <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" />
                市集扭蛋機
              </span>
              <span className="text-xs font-black text-[#8C522B]">週末開張</span>
            </div>
            <div className="mt-1.5 text-sm font-black">
              {eventDef ? `${featuredCharName}限定機緣台` : '常駐機緣販賣機'}
            </div>
            <p className="mt-1 text-xs font-bold text-[#6E4C32]">
              機率公開、同池復刻保底保留，各檔分開記帳。
            </p>
          </div>
          <button
            type="button"
            data-testid="weekend-open-gacha-btn"
            onClick={() => openWeekendGacha(eventDef?.gachaPoolId ?? 'standard')}
            className="mt-2.5 w-full cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#FFE082] py-1.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:brightness-105"
          >
            前往週末扭蛋池
          </button>
        </div>

        {/* Stall 4: 攤邊聊八卦（角色八卦攤） */}
        <div
          data-testid="weekend-stall-gossip"
          className="pointer-events-auto flex flex-col justify-between rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/94 p-2.5 text-[#4A3525] shadow-[0_4px_0_#4A3525] sm:p-3.5"
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#F5D6E0] px-2 py-0.5 text-xs font-black">
                <Heart className="h-3.5 w-3.5 text-[#C84B31]" />
                攤邊聊八卦
              </span>
              <span className="text-xs font-black text-[#8C522B] tabular-nums">
                {featuredCharName} 好感 {charAffinity}
              </span>
            </div>
            <div className="mt-1.5 text-sm font-black">
              {featuredCharName} · {affinityInfo.title}
            </div>
            <p className="mt-0.5 text-xs font-bold text-[#6E4C32]">
              看過收進集章冊，復刻補看內容不打折。
            </p>
          </div>
          <div className="mt-2 flex flex-col gap-1">
            {gossipIds.length > 0 ? (
              gossipIds.map((epId, idx) => {
                const ep = EPISODES_BY_ID[epId];
                const seen = weekend.gossipArchive.includes(epId);
                return (
                  <button
                    key={epId}
                    type="button"
                    data-testid={`weekend-gossip-btn-${idx}`}
                    onClick={() => watchWeekendGossip(epId)}
                    className={`w-full cursor-pointer truncate rounded-xl border border-[#4A3525] px-2 py-1 text-left text-xs font-black ${
                      seen ? 'bg-[#EFE2CF] text-[#6E4C32]' : 'bg-[#F9D8E6] text-[#4A3525]'
                    }`}
                  >
                    {seen ? '✓ 回看：' : '★ 新八卦：'}
                    {ep?.title ?? epId}
                  </button>
                );
              })
            ) : (
              <div className="rounded-xl border border-[#4A3525]/30 bg-[#F5E6D3] px-2 py-1 text-xs font-bold text-[#6E4C32]">
                自由市集日，可至集章冊回看已收錄八卦。
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom subtle Taipei timezone & no-FOMO slip */}
      <div className="pointer-events-none mx-auto text-center">
        <span className="inline-block rounded-full border border-[#4A3525]/45 bg-[#FFF8EE]/90 px-3 py-0.5 text-xs font-bold text-[#6E4C32]">
          {WEEKEND_WORLDVIEW_COPY.timezoneNote} · {WEEKEND_WORLDVIEW_COPY.noFomoNotice}
        </span>
      </div>
    </div>
  );
}
