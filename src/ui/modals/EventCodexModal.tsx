import { useMemo } from 'react';
import {
  CHARACTER_DISPLAY_NAMES,
  EPISODES_BY_ID,
  WEEKEND_EVENTS,
  WEEKEND_REWARDS_BY_ID,
  WEEKEND_WORLDVIEW_COPY,
} from '../../data';
import {
  formatWeekendRangeLabel,
  getAffinityTierLabel,
  getCalendarState,
  getUpcomingWeekendSchedule,
} from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

const FEATURED_AFFINITY_CHARACTERS = ['dandan', 'mimi', 'danny', 'ahong'] as const;

export function EventCodexModal() {
  const showEventCodex = useGameStore((s) => s.showEventCodex);
  if (!showEventCodex) return null;
  return <EventCodexModalContent />;
}

function EventCodexModalContent() {
  const weekend = useGameStore((s) => s.weekend);
  const cupRecords = useGameStore((s) => s.leaderboard.cupRecords ?? []);
  const clockRevision = useGameStore((s) => s.clockRevision);

  const closeEventCodex = useGameStore((s) => s.closeEventCodex);
  const watchWeekendGossip = useGameStore((s) => s.watchWeekendGossip);

  const cal = useMemo(() => {
    void clockRevision;
    return getCalendarState();
  }, [clockRevision]);

  const upcoming = useMemo(() => {
    void clockRevision;
    return getUpcomingWeekendSchedule(undefined, 2);
  }, [clockRevision]);

  const gossipArchiveSet = useMemo(() => new Set(weekend.gossipArchive), [weekend.gossipArchive]);

  return (
    <ModalFrame
      id="event-codex"
      open
      onClose={closeEventCodex}
      dialogTestId="event-codex-modal"
      closeButtonTestId="event-codex-close-btn"
      title="巷口活動集章冊"
      subtitle={WEEKEND_WORLDVIEW_COPY.noFomoNotice}
      maxWidthClass="max-w-3xl"
      headerIcon={
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
          <CraftIcon assetKey="ui_stamp_deliver" alt="活動集章冊" className="h-9 w-9" />
        </div>
      }
      headerAccessory={
        <StampBadge tone="wood" className="hidden tabular-nums sm:inline-flex">
          今日 {cal.dateTaipei}
        </StampBadge>
      }
    >
      <div className="space-y-4">
        {/* Upcoming 2 Editions Schedule Preview (Transparent No-FOMO, §5.7) */}
        <section data-testid="event-codex-upcoming">
          <div className="mb-2 flex items-center justify-between gap-2 text-sm font-black text-[#5C3820]">
            <span className="inline-flex items-center gap-1.5">
              <CraftIcon assetKey="ui_day_plaque" alt="公休排程" className="h-5 w-5" />
              <span>未來 2 屆公休排程預告（台北時間）</span>
            </span>
            <span className="text-xs font-bold text-[#75563E] tabular-nums sm:hidden">
              {cal.dateTaipei}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {upcoming.map((item) => (
              <div key={item.weekendId} className="craft-order-slip p-3 text-xs">
                <div className="flex items-center justify-between gap-2 font-black tabular-nums">
                  <span className="text-[#5C3820]">{formatWeekendRangeLabel(item.weekendId)}</span>
                  <StampBadge tone="gold">還有 {item.daysUntil} 天</StampBadge>
                </div>
                <div className="mt-1.5 text-sm font-black text-[#4A3525]">
                  {item.event ? item.event.title : WEEKEND_WORLDVIEW_COPY.freeMarketTitle}
                </div>
                <div className="mt-0.5 text-xs font-bold text-[#75563E]">
                  {item.isFirstRun
                    ? '★ 首發屆（參與蓋首發紀念戳）'
                    : '↺ 復刻屆（內容與獎勵完整重製）'}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Event Stamp Collection (首發 / 復刻 Stamps) */}
        <section data-testid="event-codex-stamps">
          <div className="mb-2 flex items-center gap-1.5 text-sm font-black text-[#5C3820]">
            <CraftIcon assetKey="ui_stamp_deliver" alt="活動紀念戳記" className="h-5 w-5" />
            <span>歷屆活動紀念戳記（首發戳純紀念，不鎖內容與戰力）</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {WEEKEND_EVENTS.map((ev) => {
              const stamp = weekend.eventStamps[ev.eventId];
              const orderTotal = weekend.limitedOrdersCompletedByEvent[ev.eventId] ?? 0;
              const bestCupPoints = Math.max(
                0,
                ...Object.values(weekend.participated)
                  .filter((p) => p.eventId === ev.eventId && p.cupBest)
                  .map((p) => p.cupBest!.points),
                ...cupRecords.filter((r) => r.eventId === ev.eventId).map((r) => r.points)
              );
              return (
                <div
                  key={ev.eventId}
                  data-testid={`codex-event-${ev.eventId}`}
                  className="craft-card-washi craft-lazy-card flex flex-col justify-between p-3 text-xs"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-black text-[#4A3525]">{ev.title}</div>
                      {stamp ? (
                        <StampBadge
                          tone={stamp.isFirstRun ? 'vermilion' : 'gold'}
                          className="shrink-0 whitespace-nowrap"
                        >
                          <span data-testid={`codex-stamp-${ev.eventId}`}>
                            {stamp.isFirstRun
                              ? WEEKEND_WORLDVIEW_COPY.firstRunStampLabel
                              : WEEKEND_WORLDVIEW_COPY.rerunStampLabel}
                          </span>
                        </StampBadge>
                      ) : (
                        <StampBadge tone="wood" className="shrink-0 whitespace-nowrap">
                          尚未參與
                        </StampBadge>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-bold text-[#75563E]">{ev.theme}</p>
                  </div>

                  <div className="mt-2.5 space-y-1 border-t border-[#7A4E2D]/25 pt-2 text-xs font-bold text-[#4A3525] tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-[#75563E]">限定訂單跨屆累計</span>
                      <span>{orderTotal} / 10 單</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#75563E]">歷屆盃賽最佳分</span>
                      <span>{bestCupPoints > 0 ? `${bestCupPoints} 分` : '尚未紀錄'}</span>
                    </div>
                    {stamp && (
                      <div className="flex justify-between text-[#75563E]">
                        <span>首參日期：{stamp.firstSeenWeekendId}</span>
                        <span>參加 {stamp.editionsPlayed} 屆</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Owned Weekend Cup Titles & Keepsakes Shelf (§5.7) */}
        <section data-testid="event-codex-keepsakes">
          <div className="mb-2 flex items-center gap-1.5 text-sm font-black text-[#5C3820]">
            <CraftIcon assetKey="ui_btn_wardrobe" alt="紀念稱號" className="h-5 w-5" />
            <span>週末紀念稱號與收藏小物（純紀念、零戰力）</span>
          </div>
          {weekend.ownedRewardIds.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {weekend.ownedRewardIds.map((rid) => {
                const def = WEEKEND_REWARDS_BY_ID[rid];
                if (!def) return null;
                return (
                  <StampBadge key={rid} tone="gold">
                    <span title={def.description}>★ {def.name}</span>
                  </StampBadge>
                );
              })}
            </div>
          ) : (
            <div className="craft-card-washi-inset px-3.5 py-2.5 text-xs font-bold text-[#75563E]">
              參加週末競速盃或累積限定訂單，即可收藏紀念稱號與街坊小物！
            </div>
          )}
        </section>

        {/* Character Affinity & Gossip Archive Replay (§5.6) */}
        <section data-testid="event-codex-gossip">
          <div className="mb-2 flex items-center gap-1.5 text-sm font-black text-[#5C3820]">
            <CraftIcon assetKey="ui_recipe_scroll" alt="街坊好感與八卦" className="h-5 w-5" />
            <span>街坊好感與八卦劇情回看</span>
          </div>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {FEATURED_AFFINITY_CHARACTERS.map((charId) => {
              const pts = weekend.affinity[charId] ?? 0;
              const tier = getAffinityTierLabel(pts);
              return (
                <div
                  key={charId}
                  className="craft-order-slip p-2.5 text-center text-xs"
                >
                  <div className="text-sm font-black text-[#4A3525]">
                    {CHARACTER_DISPLAY_NAMES[charId]}
                  </div>
                  <div className="mt-0.5 text-sm font-black text-[#C83F2D] tabular-nums">
                    好感 {pts}
                  </div>
                  <div className="mt-0.5 text-xs font-bold text-[#75563E]">{tier.title}</div>
                </div>
              );
            })}
          </div>

          <div className="space-y-2">
            {WEEKEND_EVENTS.flatMap((ev) => ev.gossipEpisodeIds).map((epId) => {
              const ep = EPISODES_BY_ID[epId];
              if (!ep) return null;
              const unlocked = gossipArchiveSet.has(epId);
              return (
                <div
                  key={epId}
                  className={`craft-lazy-card flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs ${
                    unlocked ? 'craft-card-washi' : 'craft-card-washi-inset opacity-80'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-black text-[#4A3525]">
                      {unlocked ? ep.title : '？？？ （於該活動週末市集解鎖）'}
                    </div>
                    <div className="mt-0.5 truncate text-xs font-bold text-[#75563E]">
                      {unlocked ? ep.summary : '復刻補看內容完整不打折'}
                    </div>
                  </div>
                  {unlocked && (
                    <PaperButton
                      size="sm"
                      variant="washi"
                      data-testid={`codex-replay-${epId}`}
                      onClick={() => watchWeekendGossip(epId, { fromArchive: true })}
                      className="shrink-0"
                    >
                      <CraftIcon assetKey="ui_recipe_scroll" alt="回看" className="h-4 w-4" />
                      <span>回看</span>
                    </PaperButton>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </ModalFrame>
  );
}
