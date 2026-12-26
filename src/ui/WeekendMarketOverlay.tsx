import { useEffect, useState } from 'react';
import {
  CHARACTER_DISPLAY_NAMES,
  CUP_MILESTONE_LABELS,
  EPISODES_BY_ID,
  LICENSES_BY_ID,
  WEEKEND_TUNING,
  WEEKEND_WORLDVIEW_COPY,
} from '../data';
import {
  MAX_BUSINESS_DAYS,
  formatWeekendRangeLabel,
  getAffinityTierLabel,
  getCalendarState,
  getNextBusinessDayToPlay,
  getWeekdaysInSeasonMonth,
  getWeekendMainlineAdvanceStatus,
  resolveCupLicenseId,
  resolveWeekendSchedule,
} from '../engine';
import type { SceneAnchorsSnapshot } from '../scene/DioramaGameController';
import { useGameStore } from '../store/useGameStore';
import { CraftIcon } from './kit';

type ActiveStallId = 'cup' | 'orders' | 'gacha' | 'gossip' | null;

interface WeekendMarketOverlayProps {
  anchors?: SceneAnchorsSnapshot | null;
}

export function WeekendMarketOverlay({ anchors }: WeekendMarketOverlayProps) {
  const showWeekendMarket = useGameStore((s) => s.showWeekendMarket);
  const phase = useGameStore((s) => s.phase);
  const seasonBand = useGameStore((s) => s.season.band);
  const seasonId = useGameStore((s) => s.season.seasonId);
  const highestClearDay = useGameStore((s) => s.highestClearDay);
  const weekend = useGameStore((s) => s.weekend);
  const narrativeProgress = useGameStore((s) => s.narrativeProgress);
  const seasonBusinessDaysOverride = useGameStore((s) => s.seasonBusinessDaysOverride);
  const clockRevision = useGameStore((s) => s.clockRevision);

  const startWeekendCupRun = useGameStore((s) => s.startWeekendCupRun);
  const startWeekendPracticeRun = useGameStore((s) => s.startWeekendPracticeRun);
  const startWeekendAdvanceRun = useGameStore((s) => s.startWeekendAdvanceRun);
  const openWeekendGacha = useGameStore((s) => s.openWeekendGacha);
  const watchWeekendGossip = useGameStore((s) => s.watchWeekendGossip);
  const openEventCodex = useGameStore((s) => s.openEventCodex);
  const openLeaderboardModal = useGameStore((s) => s.openLeaderboardModal);
  const closeWeekendMarket = useGameStore((s) => s.closeWeekendMarket);

  const [activeStall, setActiveStall] = useState<ActiveStallId>(null);

  // Re-evaluate calendar whenever clockRevision ticks
  void clockRevision;
  const cal = getCalendarState();

  // N1: Auto-close WeekendMarketOverlay if clock crosses midnight into a weekday
  useEffect(() => {
    if (showWeekendMarket && !cal.isWeekend) {
      setActiveStall(null);
      closeWeekendMarket();
    }
  }, [showWeekendMarket, cal.isWeekend, closeWeekendMarket]);

  useEffect(() => {
    if (!showWeekendMarket) {
      setActiveStall(null);
    }
  }, [showWeekendMarket]);

  if (!showWeekendMarket || !cal.isWeekend || phase === 'TITLE_LOCKED' || phase === 'DIALOGUE_LOCK') {
    return null;
  }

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
  const availableBusinessDays =
    seasonBusinessDaysOverride ?? getWeekdaysInSeasonMonth(seasonId);
  const nextBusinessDay = getNextBusinessDayToPlay(narrativeProgress, availableBusinessDays);
  const advanceStatus = getWeekendMainlineAdvanceStatus(
    weekend,
    cal.dateTaipei,
    highestClearDay,
    7,
    {
      lastBusinessDayCompleted: narrativeProgress.lastBusinessDayCompleted,
      maxBusinessDays: MAX_BUSINESS_DAYS,
      nextBusinessDay,
    }
  );
  const practiceReviewDay = Math.max(1, highestClearDay);
  const featuredCharId = eventDef?.featuredCharacterId ?? 'bobo';
  const featuredCharName = CHARACTER_DISPLAY_NAMES[featuredCharId] ?? featuredCharId;
  const charAffinity = weekend.affinity[featuredCharId] ?? 0;
  const affinityInfo = getAffinityTierLabel(charAffinity);
  const gossipIds = eventDef?.gossipEpisodeIds ?? [];

  // Compute scene-anchored positions for the 4 diegetic stall tags around the 3D diorama
  // so the center 3D tea shop & merge board remain 100% unobstructed on Desktop & Mobile (V1).
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const isCompactMobile = Boolean(anchors?.isPortrait) || vw < 640;

  // Top two stall tags anchor near 3D raceBoard (left) & gachaMachine (right), safely below the top closure plaque
  const minTopY = isCompactMobile ? 168 : 176;
  const maxTopY = Math.round(vh * 0.42);
  const clampTopY = (rawY?: number) =>
    Math.max(minTopY, Math.min(maxTopY, rawY ?? (isCompactMobile ? 196 : 230)));

  const cupTagPos = {
    x: isCompactMobile
      ? 12
      : Math.max(24, Math.min(vw * 0.24, (anchors?.raceBoard?.x ?? vw * 0.16) - 64)),
    y: clampTopY(anchors?.raceBoard?.y),
  };

  const gachaTagPos = {
    x: isCompactMobile
      ? 12
      : Math.max(24, Math.min(vw * 0.24, vw - (anchors?.gachaMachine?.x ?? vw * 0.84) - 64)),
    y: clampTopY(anchors?.gachaMachine?.y),
  };

  // Bottom two stall tags sit at the lower-left and lower-right alley corners, safely above the debug toggle
  const bottomTagY = isCompactMobile ? 56 : 62;

  return (
    <div
      data-testid="weekend-market-overlay"
      style={{ fontFamily: "'Noto Sans TC', sans-serif" }}
      className="pointer-events-none fixed inset-0 z-25"
    >
      {/* 1. Top Hanging Wooden Closure Plaque (Compact diegetic sign on awning, never covers board) */}
      <div className="pointer-events-none fixed top-[52px] left-1/2 z-26 w-[calc(100vw-20px)] max-w-md -translate-x-1/2 sm:top-[58px]">
        <div
          data-testid="weekend-closed-plaque"
          className="pointer-events-auto flex flex-col items-center rounded-2xl border-[2.5px] border-[#4A3525] bg-[#FFF8EE]/95 px-3 py-1.5 text-center text-[#4A3525] shadow-[0_4px_0_#4A3525] sm:px-4 sm:py-2"
        >
          <div className="flex flex-wrap items-center justify-center gap-1">
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525] bg-[#C84B31] px-2 py-0.5 text-xs font-black text-[#FFF8EE]">
              <CraftIcon assetKey="ui_day_plaque" alt="公休市集" className="h-3.5 w-3.5" />
              公休市集
            </span>
            <span className="whitespace-nowrap rounded-full border border-[#4A3525] bg-[#FFF3C4] px-2 py-0.5 text-xs font-black tabular-nums">
              {formatWeekendRangeLabel(cal.weekendId)}
            </span>
            {eventDef && (
              <span className="whitespace-nowrap rounded-full border border-[#4A3525] bg-[#E8D5BE] px-2 py-0.5 text-xs font-black">
                {sched.isFirstRun ? '首發屆' : `復刻第${sched.editionNumber}屆`}
              </span>
            )}
          </div>

          <h2 className="mt-1 text-sm font-black tracking-tight sm:text-base">
            {eventDef ? eventDef.title : WEEKEND_WORLDVIEW_COPY.freeMarketTitle}
          </h2>

          <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              data-testid="weekend-open-codex-btn"
              onClick={openEventCodex}
              className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#FFF3C4] px-2.5 py-0.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:brightness-105"
            >
              <CraftIcon assetKey="ui_recipe_book" alt="集章冊" className="h-3.5 w-3.5" />
              <span>集章冊</span>
            </button>
            <button
              type="button"
              data-testid="weekend-open-cup-board-btn"
              onClick={() => openLeaderboardModal('cup')}
              className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#F5E6D3] px-2.5 py-0.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:brightness-105"
            >
              <CraftIcon assetKey="ui_stamp_deliver" alt="盃賽榜" className="h-3.5 w-3.5" />
              <span>盃賽榜</span>
            </button>
            <button
              type="button"
              data-testid="weekend-close-market-btn"
              onClick={closeWeekendMarket}
              className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525]/70 bg-[#EDE2D0] px-2.5 py-0.5 text-xs font-bold text-[#4A3525]"
            >
              先看茶舖
            </button>
          </div>
        </div>
      </div>

      {/* 2. Four Diegetic 3D Scene-Anchored Stall Paper Tags (Non-overlapping, board stays 100% visible) */}
      {/* Stall 1 (Top-Left Anchor): 巷口拚翻桌（競速盃擂台攤） */}
      <button
        type="button"
        data-testid="weekend-stall-cup"
        onClick={() => setActiveStall('cup')}
        style={{ left: `${cupTagPos.x}px`, top: `${cupTagPos.y}px` }}
        className="pointer-events-auto fixed z-26 flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-2.5 py-1.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 sm:px-3 sm:py-2"
      >
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#4A3525] bg-[#F7A072]">
          <CraftIcon assetKey="ui_rush_bolt" alt="巷口拚翻桌" className="h-4 w-4" />
        </span>
        <span className="flex flex-col items-start leading-tight">
          <span>巷口拚翻桌</span>
          <span className="text-xs font-bold text-[#8C522B]">
            {eventDef ? `剩 ${cupAttemptsLeft}/${WEEKEND_TUNING.cupAttemptsMax} 次` : '自由市集'}
          </span>
        </span>
      </button>

      {/* Stall 3 (Top-Right Anchor): 市集扭蛋機 */}
      <button
        type="button"
        data-testid="weekend-stall-gacha"
        onClick={() => setActiveStall('gacha')}
        style={{ right: `${gachaTagPos.x}px`, top: `${gachaTagPos.y}px` }}
        className="pointer-events-auto fixed z-26 flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-2.5 py-1.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 sm:px-3 sm:py-2"
      >
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#4A3525] bg-[#FFF3C4]">
          <CraftIcon assetKey="ui_btn_wardrobe" alt="市集扭蛋機" className="h-4 w-4" />
        </span>
        <span className="flex flex-col items-start leading-tight">
          <span>市集扭蛋機</span>
          <span className="text-xs font-bold text-[#8C522B]">
            {eventDef ? `${featuredCharName}限定` : '常駐機緣'}
          </span>
        </span>
      </button>

      {/* Stall 4 (Bottom-Left Alley Anchor): 攤邊聊八卦 */}
      <button
        type="button"
        data-testid="weekend-stall-gossip"
        onClick={() => setActiveStall('gossip')}
        style={{ left: isCompactMobile ? '12px' : '24px', bottom: `${bottomTagY}px` }}
        className="pointer-events-auto fixed z-26 flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-2.5 py-1.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 sm:px-3 sm:py-2"
      >
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#4A3525] bg-[#F5D6E0]">
          <CraftIcon assetKey="ui_recipe_scroll" alt="攤邊聊八卦" className="h-4 w-4" />
        </span>
        <span className="flex flex-col items-start leading-tight">
          <span>攤邊聊八卦</span>
          <span className="text-xs font-bold text-[#8C522B]">
            {featuredCharName} 好感 {charAffinity}
          </span>
        </span>
      </button>

      {/* Stall 2 (Bottom-Right Alley Anchor): 街坊限定訂單（補班練習） */}
      <button
        type="button"
        data-testid="weekend-stall-orders"
        onClick={() => setActiveStall('orders')}
        style={{ right: isCompactMobile ? '12px' : '24px', bottom: `${bottomTagY}px` }}
        className="pointer-events-auto fixed z-26 flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-2.5 py-1.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 sm:px-3 sm:py-2"
      >
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#4A3525] bg-[#D8E8C8]">
          <CraftIcon assetKey="ui_recipe_tea_icon" alt="補班與限定單" className="h-4 w-4" />
        </span>
        <span className="flex flex-col items-start leading-tight">
          <span>補班與限定單</span>
          <span className="text-xs font-bold text-[#5B7A4A]">
            {advanceStatus.canAdvance
              ? `推B${advanceStatus.nextBusinessDay} · ${orderCount}/10單`
              : advanceStatus.allMainlineCleared
                ? `全通 · ${orderCount}/10單`
                : `已推 · ${orderCount}/10單`}
          </span>
        </span>
      </button>

      {/* 3. Subtle Bottom Taipei Timezone Slip (Centered, safely clear of bottom-left Debug button) */}
      <div className="pointer-events-none fixed bottom-2.5 left-1/2 z-25 hidden -translate-x-1/2 sm:block">
        <span className="inline-block whitespace-nowrap rounded-full border border-[#4A3525]/45 bg-[#FFF8EE]/90 px-3 py-0.5 text-xs font-bold text-[#6E4C32]">
          {WEEKEND_WORLDVIEW_COPY.timezoneNote} · {WEEKEND_WORLDVIEW_COPY.noFomoNotice}
        </span>
      </div>

      {/* 4. Focused Papercraft Stall Detail Modal (Opens when player clicks any of the 4 stall tags) */}
      {activeStall && (
        <div
          data-testid="weekend-stall-detail-modal"
          className="pointer-events-auto fixed inset-0 z-35 flex items-center justify-center bg-[#362519]/45 p-4 backdrop-blur-[2px]"
          onClick={() => setActiveStall(null)}
        >
          <div
            style={{ maxHeight: 'calc(86dvh / var(--ui-scale, 1))' }}
            className="ui-modal-scale flex w-full max-w-sm flex-col overflow-y-auto rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-5 text-[#4A3525] shadow-[0_10px_0_#4A3525]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b-2 border-[#4A3525]/20 pb-2.5">
              <span className="inline-flex items-center gap-1.5 text-base font-black">
                {activeStall === 'cup' && (
                  <>
                    <CraftIcon assetKey="ui_rush_bolt" alt="競速盃" className="h-5 w-5" />
                    <span>巷口拚翻桌・週末競速盃</span>
                  </>
                )}
                {activeStall === 'orders' && (
                  <>
                    <CraftIcon assetKey="ui_recipe_tea_icon" alt="限定單" className="h-5 w-5" />
                    <span>街坊限定訂單・補班練習</span>
                  </>
                )}
                {activeStall === 'gacha' && (
                  <>
                    <CraftIcon assetKey="ui_btn_wardrobe" alt="機緣台" className="h-5 w-5" />
                    <span>市集限定機緣台</span>
                  </>
                )}
                {activeStall === 'gossip' && (
                  <>
                    <CraftIcon assetKey="ui_recipe_scroll" alt="街坊八卦" className="h-5 w-5" />
                    <span>攤邊聊八卦・街坊好感</span>
                  </>
                )}
              </span>
              <button
                type="button"
                data-testid="weekend-stall-detail-close-btn"
                onClick={() => setActiveStall(null)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-xl border-2 border-[#4A3525] bg-[#F5E6D3] px-2.5 py-1 text-xs font-black"
              >
                <span aria-hidden="true">✕</span>
                <span>關閉</span>
              </button>
            </div>

            {activeStall === 'cup' && (
              <div className="mt-3 space-y-3 text-xs">
                <div className="rounded-2xl border-2 border-[#4A3525]/35 bg-[#F5E6D3] p-3 font-bold tabular-nums">
                  <div className="text-sm font-black text-[#4A3525]">
                    {eventDef ? eventDef.cup.title : '本週為自由市集，暫無競速盃'}
                  </div>
                  {eventDef && cupMilestoneInfo ? (
                    <div className="mt-1.5 space-y-1 text-[#6E4C32]">
                      <div>
                        目標里程碑：{cupMilestoneInfo.name}（限 {eventDef.cup.stepLimit} 步）
                      </div>
                      <div>同組指定執照：{cupLicenseName}</div>
                      <div>
                        正式挑戰次數：剩 {cupAttemptsLeft} / {WEEKEND_TUNING.cupAttemptsMax} 次
                      </div>
                      <div>本屆最佳分：{cupBestPoints !== null ? `${cupBestPoints} 分` : '尚未挑戰'}</div>
                    </div>
                  ) : (
                    <p className="mt-1 text-[#6E4C32]">自由市集期間可進行補班練習或抽常駐機緣。</p>
                  )}
                </div>
                <p className="font-bold text-[#6E4C32]">
                  同週末同難度檔位共用同一盤面種子與執照，成績僅計入週末盃賽榜，不影響賽季主榜。
                </p>
                <button
                  type="button"
                  data-testid="weekend-start-cup-btn"
                  disabled={!eventDef}
                  onClick={() => {
                    setActiveStall(null);
                    startWeekendCupRun();
                  }}
                  className="w-full cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#F4B942] py-2.5 text-sm font-black text-[#4A3525] shadow-[0_3px_0_#4A3525] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {cupAttemptsLeft > 0 ? '登台打競速盃' : '進入盃賽練習（不入榜）'}
                </button>
              </div>
            )}

            {activeStall === 'orders' && (
              <div className="mt-3 space-y-3 text-xs">
                {/* 1. Weekend Mainline Advance Quota Card (1 Day per weekend date, no main leaderboard) */}
                <div
                  data-testid="weekend-advance-card"
                  className="rounded-2xl border-2 border-[#4A3525]/45 bg-[#FFF3C4] p-3 font-bold tabular-nums"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-black text-[#4A3525]">週末主線推進（每日 1 次）</span>
                    <span
                      data-testid="weekend-advance-quota-badge"
                      className={`shrink-0 whitespace-nowrap rounded-full border border-[#4A3525] px-2 py-0.5 text-xs font-black ${
                        advanceStatus.canAdvance
                          ? 'bg-[#D8E8C8] text-[#4A6B38]'
                          : 'bg-[#EDE2D0] text-[#8C522B]'
                      }`}
                    >
                      {advanceStatus.allMainlineCleared
                        ? '主線已全通關'
                        : advanceStatus.alreadyUsedToday
                          ? '今日主線額度已用完'
                          : `可推 B${advanceStatus.nextBusinessDay} (1/1)`}
                    </span>
                  </div>
                  <p className="mt-1 text-[#6E4C32]">
                    週六、週日各可推進 1 個主線營業日（含劇情與獎勵，採 Day {advanceStatus.nextDay} 難度），本局不計入賽季主榜；通關才消耗額度。
                  </p>
                  <button
                    type="button"
                    data-testid="weekend-start-advance-btn"
                    disabled={!advanceStatus.canAdvance}
                    onClick={() => {
                      setActiveStall(null);
                      startWeekendAdvanceRun();
                    }}
                    className="mt-2 w-full cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F4B942] py-2 text-sm font-black text-[#4A3525] shadow-[0_3px_0_#4A3525] hover:brightness-105 disabled:cursor-not-allowed disabled:bg-[#E5D8C5] disabled:text-[#8C7055] disabled:shadow-none"
                  >
                    {advanceStatus.allMainlineCleared
                      ? '主線已全通關（請改打補班練習）'
                      : advanceStatus.alreadyUsedToday
                        ? '今日主線額度已用完'
                        : `推進主線 B${advanceStatus.nextBusinessDay}（Day ${advanceStatus.nextDay}，不計賽季主榜）`}
                  </button>
                </div>

                {/* 2. Practice Review Card (Replay cleared Day + Limited Orders) */}
                <div className="rounded-2xl border-2 border-[#4A3525]/35 bg-[#F5E6D3] p-3 font-bold tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-black">街坊補班練習（複習局）</span>
                    <span className="shrink-0 whitespace-nowrap rounded-full border border-[#4A3525] bg-[#D8E8C8] px-2 py-0.5 text-xs font-black text-[#4A6B38]">
                      限定單 {orderCount} / 10
                    </span>
                  </div>
                  <div className="mt-1.5 space-y-1 text-[#6E4C32]">
                    <div>懸賞槽換上活動限定單，跨屆累計永不歸零！</div>
                    <div className="flex items-center gap-1">
                      <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5" />
                      <span>階梯獎勵：3 單金幣 / 6 單機緣券 / 10 單紀念木牌</span>
                    </div>
                  </div>
                  <p className="mt-1.5 text-[#6E4C32]">{WEEKEND_WORLDVIEW_COPY.practiceNotice}</p>
                  <button
                    type="button"
                    data-testid="weekend-start-practice-btn"
                    disabled={!WEEKEND_TUNING.practiceEnabled}
                    onClick={() => {
                      setActiveStall(null);
                      startWeekendPracticeRun();
                    }}
                    className="mt-2 w-full cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#C9E4A6] py-2 text-sm font-black text-[#4A3525] shadow-[0_3px_0_#4A3525] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    開張補班練習（複習 Day {practiceReviewDay}）
                  </button>
                </div>
              </div>
            )}

            {activeStall === 'gacha' && (
              <div className="mt-3 space-y-3 text-xs">
                <div className="rounded-2xl border-2 border-[#4A3525]/35 bg-[#F5E6D3] p-3 font-bold">
                  <div className="text-sm font-black">
                    {eventDef ? `${featuredCharName}限定機緣台` : '常駐機緣販賣機'}
                  </div>
                  <p className="mt-1 text-[#6E4C32]">
                    純外觀零戰力、機率公開；同活動池復刻時保底完整保留，各難度檔位分開記帳。
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="weekend-open-gacha-btn"
                  onClick={() => {
                    setActiveStall(null);
                    openWeekendGacha(eventDef?.gachaPoolId ?? 'standard');
                  }}
                  className="w-full cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#FFE082] py-2.5 text-sm font-black text-[#4A3525] shadow-[0_3px_0_#4A3525] hover:brightness-105"
                >
                  前往週末扭蛋池
                </button>
              </div>
            )}

            {activeStall === 'gossip' && (
              <div className="mt-3 space-y-3 text-xs">
                <div className="flex items-center justify-between rounded-2xl border-2 border-[#4A3525]/35 bg-[#F5E6D3] p-3 font-bold tabular-nums">
                  <div>
                    <div className="text-sm font-black">
                      {featuredCharName} · {affinityInfo.title}
                    </div>
                    <div className="mt-0.5 text-[#6E4C32]">看完收進集章冊，復刻補看內容不打折。</div>
                  </div>
                  <span className="shrink-0 whitespace-nowrap rounded-full border border-[#4A3525] bg-[#F5D6E0] px-2.5 py-1 text-xs font-black text-[#C84B31]">
                    好感 {charAffinity}
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {gossipIds.length > 0 ? (
                    gossipIds.map((epId, idx) => {
                      const ep = EPISODES_BY_ID[epId];
                      const seen = weekend.gossipArchive.includes(epId);
                      const lockedByAffinity = idx >= 1 && !seen && charAffinity < 1;
                      return (
                        <button
                          key={epId}
                          type="button"
                          data-testid={`weekend-gossip-btn-${idx}`}
                          disabled={lockedByAffinity}
                          onClick={() => {
                            setActiveStall(null);
                            watchWeekendGossip(epId);
                          }}
                          className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-[#4A3525] px-3 py-2 text-left text-xs font-black ${
                            lockedByAffinity
                              ? 'cursor-not-allowed bg-[#EDE2D0] text-[#8C7055] opacity-75'
                              : seen
                                ? 'bg-[#EFE2CF] text-[#6E4C32]'
                                : 'bg-[#F9D8E6] text-[#4A3525] shadow-[0_2px_0_#4A3525]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1 leading-snug">
                            {lockedByAffinity ? (
                              <CraftIcon assetKey="ui_lock" alt="未解鎖" className="h-3.5 w-3.5" />
                            ) : (
                              <span>{seen ? '✓ 回看：' : '★ 新八卦：'}</span>
                            )}
                            <span>{ep?.title ?? epId}</span>
                          </span>
                          {lockedByAffinity && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#4A3525]/40 bg-[#FFF8EE] px-1.5 py-0.5 text-xs font-bold">
                              <CraftIcon assetKey="ui_lock" alt="未解鎖" className="h-3 w-3" />
                              好感1
                            </span>
                          )}
                        </button>
                      );
                    })
                  ) : (
                    <div className="rounded-xl border border-[#4A3525]/30 bg-[#F5E6D3] px-3 py-2 font-bold text-[#6E4C32]">
                      自由市集日，可至集章冊回看已收錄八卦。
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
