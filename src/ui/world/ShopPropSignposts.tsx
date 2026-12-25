import { Calendar, Sparkles, Swords, Trophy } from 'lucide-react';
import {
  featureGate,
  getCalendarState,
  getUpcomingWeekendSchedule,
  getWeekendStatus,
} from '../../engine';
import type { SceneAnchorsSnapshot } from '../../scene/DioramaGameController';
import type { SeasonRewardClaim } from '../../types/leaderboard';
import type { RacePhase, RaceSaveState } from '../../types/race';
import type { DifficultyBand } from '../../types/season';
import type { ActiveRunMode } from '../../types/weekend';

export interface ShopPropSignpostsProps {
  anchors: SceneAnchorsSnapshot;
  isBoardPlayable: boolean;
  showWeekendMarket: boolean;
  activeRunMode: ActiveRunMode;
  racePhase: RacePhase;
  showRaceModal: boolean;
  race: RaceSaveState;
  seasonBand: DifficultyBand | null;
  gachaTickets: number;
  leaderboardClaims: SeasonRewardClaim[];
  onOpenGacha: () => void;
  onOpenWeekendMarket: () => void;
  onOpenEventCodex: () => void;
  onOpenRaceLobby: (opts: { isWeekendCup: boolean }) => void;
  onOpenLeaderboard: () => void;
}

/**
 * 3D-anchored shopfront signposts for the Gacha Machine (right) and Notice Board (left).
 * Isolated cleanly so Phase 3 can restyle them into diegetic wooden hanging signs.
 */
export function ShopPropSignposts({
  anchors,
  isBoardPlayable,
  showWeekendMarket,
  activeRunMode,
  racePhase,
  showRaceModal,
  race,
  seasonBand,
  gachaTickets,
  leaderboardClaims,
  onOpenGacha,
  onOpenWeekendMarket,
  onOpenEventCodex,
  onOpenRaceLobby,
  onOpenLeaderboard,
}: ShopPropSignpostsProps) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const isCompactMobile = anchors.isPortrait || vw < 768;

  const showGachaProp =
    isBoardPlayable &&
    !showWeekendMarket &&
    activeRunMode !== 'weekend_cup' &&
    racePhase === 'idle' &&
    anchors.gachaMachine?.visible;

  const showRaceProp =
    isBoardPlayable &&
    !showWeekendMarket &&
    activeRunMode !== 'weekend_cup' &&
    racePhase !== 'racing' &&
    !showRaceModal &&
    anchors.raceBoard?.visible;

  return (
    <>
      {showGachaProp && anchors.gachaMachine && (() => {
        const edgePad = isCompactMobile ? 56 : 88;
        const clampedX = Math.max(edgePad, Math.min(anchors.gachaMachine.x, vw - edgePad));
        const safeGachaTop = isCompactMobile
          ? Math.max(94, Math.min(anchors.gachaMachine.y, (anchors.bobo?.y ?? 160) - 6))
          : Math.max(96, anchors.gachaMachine.y);
        const cal = getCalendarState();
        const nextEv = !cal.isWeekend ? getUpcomingWeekendSchedule(undefined, 1)[0] : null;
        return (
          <div
            style={{
              left: `${clampedX}px`,
              top: `${safeGachaTop}px`,
              transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
              transformOrigin: 'bottom center',
            }}
            className="pointer-events-auto absolute flex flex-col items-center gap-1"
          >
            <button
              type="button"
              data-testid="gacha-machine-anchor"
              onClick={onOpenGacha}
              className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#FFF3C4]/95 px-2 py-0.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525] transition-transform hover:scale-105 xl:px-3 xl:py-1 xl:text-sm"
              title="點擊機緣販賣機抽取造型"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#C84B31] xl:h-4 xl:w-4" />
              <span>{isCompactMobile ? '扭蛋' : '機緣販賣機'}</span>
              {gachaTickets > 0 && (
                <span className="rounded-full bg-[#E85D4A] px-1.5 text-xs font-black text-[#FFF8EE]">
                  {gachaTickets}
                </span>
              )}
            </button>
            {cal.isWeekend ? (
              <button
                type="button"
                data-testid="weekend-market-return-anchor"
                onClick={onOpenWeekendMarket}
                className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#F7A072]/95 px-2 py-0.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:scale-105 xl:px-3 xl:py-1 xl:text-sm"
              >
                <Sparkles className="h-3 w-3 shrink-0 xl:h-3.5 xl:w-3.5" />
                <span>巷口市集</span>
              </button>
            ) : nextEv ? (
              <button
                type="button"
                data-testid="weekday-forecast-plaque"
                onClick={onOpenEventCodex}
                className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525] bg-[#FFF8EE]/95 px-2 py-0.5 text-xs font-bold text-[#6E4C32] tabular-nums shadow-[0_1px_0_#4A3525] hover:bg-[#FFF3C4] xl:px-2.5 xl:py-1 xl:text-sm"
                title="平日預告牌：點擊查看未來排程與活動集章冊（週末才可進市集）"
              >
                <Calendar className="h-3 w-3 shrink-0 text-[#C84B31] xl:h-3.5 xl:w-3.5" />
                <span>
                  {isCompactMobile
                    ? `公休 ${nextEv.daysUntil}天`
                    : `預告：${nextEv.event?.title ?? '自由市集'}（${nextEv.daysUntil}天）`}
                </span>
              </button>
            ) : null}
          </div>
        );
      })()}

      {showRaceProp && anchors.raceBoard && (() => {
        const edgePad = isCompactMobile ? 64 : 138;
        const clampedX = Math.max(edgePad, Math.min(anchors.raceBoard.x, vw - edgePad));
        const safeTopY = isCompactMobile
          ? Math.max(94, Math.min(anchors.raceBoard.y, (anchors.bobo?.y ?? 140) - 8))
          : Math.max(138, anchors.raceBoard.y);
        const wk = getWeekendStatus();
        const weekendOpen = wk.isWeekend && (!seasonBand || featureGate(seasonBand, 'weekendRanked'));
        const hasActiveResume = Boolean(race.activeSession && race.activeSession.phase !== 'settled');
        return (
          <div
            style={{
              left: `${clampedX}px`,
              top: `${safeTopY}px`,
              transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
              transformOrigin: 'bottom center',
            }}
            className="pointer-events-auto absolute flex flex-col items-center gap-1"
          >
            <div className="flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                data-testid="race-board-anchor"
                onClick={() => onOpenRaceLobby({ isWeekendCup: false })}
                className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#F7E5C4]/95 px-2.5 py-0.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525] transition-transform hover:scale-105 xl:px-3 xl:py-1 xl:text-sm"
                title="點擊檢定公告欄開始巷口拚翻桌"
              >
                <Swords className="h-3.5 w-3.5 shrink-0 text-[#B84A39] xl:h-4 xl:w-4" />
                <span>{hasActiveResume ? '續打檢定' : isCompactMobile ? '檢定' : '檢定公告欄'}</span>
              </button>
              <button
                type="button"
                data-testid="leaderboard-board-anchor"
                onClick={onOpenLeaderboard}
                className="relative flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#4A3525] bg-[#FFF3C4]/95 px-2.5 py-0.5 text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525] transition-transform hover:scale-105 xl:px-3 xl:py-1 xl:text-sm"
                title="查看巷口宗門打工檢定榜"
              >
                <Trophy className="h-3.5 w-3.5 shrink-0 text-[#B86A1E] xl:h-4 xl:w-4" />
                <span>{isCompactMobile ? '檢定榜' : '打工檢定榜'}</span>
                {leaderboardClaims.some((c) => c.claimedAt === null) && (
                  <span className="h-2 w-2 rounded-full bg-[#E85D4A]" aria-label="有未領月結獎勵" />
                )}
              </button>
            </div>
            <button
              type="button"
              data-testid="race-weekend-cup-anchor"
              onClick={() => onOpenRaceLobby({ isWeekendCup: true })}
              className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525] px-2 py-0.5 text-xs font-bold shadow-[0_1px_0_#4A3525] xl:px-2.5 xl:py-1 xl:text-sm ${
                weekendOpen
                  ? 'bg-[#FFE082]/95 text-[#4A3525]'
                  : 'bg-[#EDE2D0]/95 text-[#6E4C32]'
              }`}
              title={weekendOpen ? '週末計時盃賽開放中' : '週末盃賽週六日開放'}
            >
              {weekendOpen ? (
                <>
                  <Trophy className="h-3 w-3 shrink-0 text-[#9E5B10]" />
                  <span>週末盃開放</span>
                </>
              ) : (
                <>
                  <Calendar className="h-3 w-3 shrink-0 text-[#6E4C32]" />
                  <span>週末盃公休</span>
                </>
              )}
            </button>
          </div>
        );
      })()}
    </>
  );
}
