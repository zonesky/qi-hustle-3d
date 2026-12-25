import { Award, BookOpen, Calendar, Heart, Stamp, X } from 'lucide-react';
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
import { useModalStack } from '../kit';

const FEATURED_AFFINITY_CHARACTERS = ['dandan', 'mimi', 'danny', 'ahong'] as const;

export function EventCodexModal() {
  const showEventCodex = useGameStore((s) => s.showEventCodex);
  const weekend = useGameStore((s) => s.weekend);
  const cupRecords = useGameStore((s) => s.leaderboard.cupRecords ?? []);
  const clockRevision = useGameStore((s) => s.clockRevision);

  const closeEventCodex = useGameStore((s) => s.closeEventCodex);
  const watchWeekendGossip = useGameStore((s) => s.watchWeekendGossip);

  void clockRevision;

  useModalStack('event-codex', showEventCodex, closeEventCodex);

  if (!showEventCodex) return null;

  const cal = getCalendarState();
  const upcoming = getUpcomingWeekendSchedule(undefined, 2);

  return (
    <div
      style={{ fontFamily: "'Noto Sans TC', sans-serif" }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/50 p-3 backdrop-blur-[2px] sm:p-5"
    >
      <div
        data-testid="event-codex-modal"
        style={{ maxHeight: 'calc(88dvh / var(--ui-scale, 1))' }}
        className="ui-modal-scale craft-hinoki-modal craft-washi-surface flex w-full max-w-2xl flex-col p-4 sm:p-5"
      >
        <div className="flex items-start justify-between gap-2 border-b-2 border-[#4A3525]/20 pb-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-lg font-black sm:text-xl">
              <Stamp className="h-5 w-5 shrink-0 text-[#C84B31]" />
              <span>巷口活動集章冊</span>
            </h2>
            <p className="mt-0.5 text-xs font-bold text-[#8C5E35]">
              {WEEKEND_WORLDVIEW_COPY.noFomoNotice}
            </p>
          </div>
          <button
            type="button"
            data-testid="event-codex-close-btn"
            onClick={closeEventCodex}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border-2 border-[#4A3525] bg-[#F5E6D3] px-3 py-1.5 text-xs font-black"
          >
            <X className="h-3.5 w-3.5 shrink-0" />
            <span>關閉</span>
          </button>
        </div>

        <div className="mt-3 flex-1 space-y-4 overflow-y-auto pr-1">
          {/* Upcoming 2 Editions Schedule Preview (Transparent No-FOMO, §5.7) */}
          <section data-testid="event-codex-upcoming">
            <div className="mb-1.5 flex items-center justify-between text-xs font-black text-[#8C5E35]">
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                未來 2 屆公休排程預告（台北時間）
              </span>
              <span className="tabular-nums">今日：{cal.dateTaipei}</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {upcoming.map((item) => (
                <div
                  key={item.weekendId}
                  className="rounded-2xl border-2 border-[#4A3525]/45 bg-[#FFF3C4]/80 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between font-black tabular-nums">
                    <span>{formatWeekendRangeLabel(item.weekendId)}</span>
                    <span className="rounded-full border border-[#4A3525] bg-[#FFF8EE] px-2 py-0.5 text-xs">
                      還有 {item.daysUntil} 天
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-black">
                    {item.event ? item.event.title : WEEKEND_WORLDVIEW_COPY.freeMarketTitle}
                  </div>
                  <div className="mt-0.5 text-xs font-bold text-[#6E4C32]">
                    {item.isFirstRun ? '★ 首發屆（參與蓋首發紀念戳）' : '↺ 復刻屆（內容與獎勵完整重製）'}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Event Stamp Collection (首發 / 復刻 Stamps) */}
          <section data-testid="event-codex-stamps">
            <div className="mb-1.5 text-xs font-black text-[#8C5E35]">
              🏮 歷屆活動紀念戳記（首發戳純紀念，不鎖內容與戰力）
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {WEEKEND_EVENTS.map((ev) => {
                const stamp = weekend.eventStamps[ev.eventId];
                const orderTotal = weekend.limitedOrdersCompletedByEvent[ev.eventId] ?? 0;
                // N6: Aggregate best historical cup score for this event across editions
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
                    className="flex flex-col justify-between rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-3 text-xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-black text-sm">{ev.title}</div>
                        {stamp ? (
                          <span
                            data-testid={`codex-stamp-${ev.eventId}`}
                            className={`shrink-0 whitespace-nowrap rounded-full border-2 border-[#4A3525] px-2 py-0.5 text-xs font-black ${
                              stamp.isFirstRun
                                ? 'bg-[#E85D4A] text-[#FFF8EE]'
                                : 'bg-[#F4B942] text-[#4A3525]'
                            }`}
                          >
                            {stamp.isFirstRun
                              ? WEEKEND_WORLDVIEW_COPY.firstRunStampLabel
                              : WEEKEND_WORLDVIEW_COPY.rerunStampLabel}
                          </span>
                        ) : (
                          <span className="shrink-0 whitespace-nowrap rounded-full border border-[#4A3525]/40 bg-[#EDE2D0] px-2 py-0.5 text-xs font-bold text-[#6E4C32]">
                            尚未參與
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs font-bold text-[#6E4C32]">{ev.theme}</p>
                    </div>

                    <div className="mt-2 space-y-1 border-t border-[#4A3525]/20 pt-1.5 text-xs font-bold tabular-nums">
                      <div className="flex justify-between">
                        <span>限定訂單跨屆累計</span>
                        <span>{orderTotal} / 10 單</span>
                      </div>
                      <div className="flex justify-between">
                        <span>歷屆盃賽最佳分</span>
                        <span>{bestCupPoints > 0 ? `${bestCupPoints} 分` : '尚未紀錄'}</span>
                      </div>
                      {stamp && (
                        <div className="flex justify-between text-[#8C522B]">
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

          {/* N6: Owned Weekend Cup Titles & Keepsakes Shelf (§5.7) */}
          <section data-testid="event-codex-keepsakes">
            <div className="mb-1.5 flex items-center gap-1 text-xs font-black text-[#8C5E35]">
              <Award className="h-3.5 w-3.5 text-[#C84B31]" />
              週末紀念稱號與收藏小物（純紀念、零戰力）
            </div>
            {weekend.ownedRewardIds.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {weekend.ownedRewardIds.map((rid) => {
                  const def = WEEKEND_REWARDS_BY_ID[rid];
                  if (!def) return null;
                  return (
                    <span
                      key={rid}
                      title={def.description}
                      className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#FFF3C4] px-2.5 py-1 text-xs font-black text-[#4A3525]"
                    >
                      <Award className="h-3 w-3 shrink-0" style={{ color: def.accentHex }} />
                      <span>{def.name}</span>
                    </span>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-[#4A3525]/30 bg-[#EDE2D0]/60 px-3 py-2 text-xs font-bold text-[#6E4C32]">
                參加週末競速盃或累積限定訂單，即可收藏紀念稱號與街坊小物！
              </div>
            )}
          </section>

          {/* Character Affinity & Gossip Archive Replay (§5.6) */}
          <section data-testid="event-codex-gossip">
            <div className="mb-1.5 flex items-center gap-1 text-xs font-black text-[#8C5E35]">
              <Heart className="h-3.5 w-3.5 text-[#C84B31]" />
              街坊好感與八卦劇情回看
            </div>
            <div className="mb-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {FEATURED_AFFINITY_CHARACTERS.map((charId) => {
                const pts = weekend.affinity[charId] ?? 0;
                const tier = getAffinityTierLabel(pts);
                return (
                  <div
                    key={charId}
                    className="rounded-xl border border-[#4A3525] bg-[#FFF3C4]/60 p-2 text-center text-xs"
                  >
                    <div className="font-black">{CHARACTER_DISPLAY_NAMES[charId]}</div>
                    <div className="mt-0.5 font-bold text-[#C84B31] tabular-nums">
                      好感 {pts}
                    </div>
                    <div className="text-xs font-bold text-[#6E4C32]">{tier.title}</div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1.5">
              {WEEKEND_EVENTS.flatMap((ev) => ev.gossipEpisodeIds).map((epId) => {
                const ep = EPISODES_BY_ID[epId];
                if (!ep) return null;
                const unlocked = weekend.gossipArchive.includes(epId);
                return (
                  <div
                    key={epId}
                    className={`flex items-center justify-between gap-2 rounded-xl border border-[#4A3525] px-3 py-2 text-xs ${
                      unlocked ? 'bg-[#FFF8EE]' : 'bg-[#EDE2D0]/70 opacity-80'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-black">
                        {unlocked ? ep.title : '？？？ （於該活動週末市集解鎖）'}
                      </div>
                      <div className="truncate text-xs font-bold text-[#6E4C32]">
                        {unlocked ? ep.summary : '復刻補看內容完整不打折'}
                      </div>
                    </div>
                    {unlocked && (
                      <button
                        type="button"
                        data-testid={`codex-replay-${epId}`}
                        onClick={() => watchWeekendGossip(epId, { fromArchive: true })}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#4A3525] bg-[#F9D8E6] px-2.5 py-1 text-xs font-black text-[#4A3525]"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        回看
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
