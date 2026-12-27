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
 * Diegetic carved-cedar hanging wooden signboards anchored directly to the 3D Gacha Machine (right)
 * and 3D Notice Board (left). Replaces the generic floating white Tailwind pills over the awning.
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

  // On portrait mobile, the 5 cramped roof-ridge pills are consolidated into the
  // ergonomic Bottom Thumb Dock's Alley Hub drawer (while 3D props remain tappable).
  if (isCompactMobile) {
    return null;
  }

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

  const boboHeadY = anchors.layoutDebug?.anchors.boboHead?.y ?? anchors.bobo?.y ?? 340;
  const boboHeadX = anchors.layoutDebug?.anchors.boboHead?.x ?? anchors.bobo?.x ?? vw * 0.32;
  const signboardTopY = anchors.layoutDebug?.anchors.signboardTop?.y ?? boboHeadY;
  // On portrait mobile, dock both carved wooden plaques cleanly above the shop eaves & Bobo's head
  // (>=46px above Bobo's head, >=118px from top edge below the <=56px HUD bar), pinned to left/right
  // edges so there is ZERO overlap with Bobo, customer hat tops, order slips, or the 3D gacha machine.
  const safeMobileBottomY = Math.max(
    118,
    Math.round(Math.min(boboHeadY - 46, signboardTopY - 18))
  );

  return (
    <>
      {showGachaProp && anchors.gachaMachine && (() => {
        const edgePad = 88;
        const clampedX = Math.max(edgePad, Math.min(anchors.gachaMachine.x, vw - edgePad));
        const safeGachaTop = isCompactMobile
          ? safeMobileBottomY
          : Math.max(96, anchors.gachaMachine.y);
        const cal = getCalendarState();
        const nextEv = !cal.isWeekend ? getUpcomingWeekendSchedule(undefined, 1)[0] : null;
        return (
          <div
            style={
              isCompactMobile
                ? {
                    right: '8px',
                    top: `${safeGachaTop}px`,
                    transform: 'translate(0, -100%) scale(var(--ui-scale))',
                    transformOrigin: 'bottom right',
                  }
                : {
                    left: `${clampedX}px`,
                    top: `${safeGachaTop}px`,
                    transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
                    transformOrigin: 'bottom center',
                  }
            }
            className={`pointer-events-auto absolute flex flex-col gap-1 ${
              isCompactMobile ? 'items-end' : 'items-center'
            }`}
          >
            <button
              type="button"
              data-testid="gacha-machine-anchor"
              onClick={onOpenGacha}
              className="craft-wood-signpost-gold flex cursor-pointer items-center gap-1 whitespace-nowrap px-2 py-0.5 text-xs font-black tabular-nums xl:gap-1.5 xl:px-3 xl:py-1 xl:text-sm"
              title="點擊機緣販賣機抽取造型"
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#B83828] shadow-[0_0_0_1px_#FFF6E5]" aria-hidden="true" />
              <span>{isCompactMobile ? '扭蛋' : '機緣販賣機'}</span>
              {gachaTickets > 0 && (
                <span className="rounded bg-[#B83828] px-1.5 text-xs font-black text-[#FFF8EE]">
                  {gachaTickets}
                </span>
              )}
            </button>
            {cal.isWeekend ? (
              <button
                type="button"
                data-testid="weekend-market-return-anchor"
                onClick={onOpenWeekendMarket}
                className="craft-btn craft-btn-vermilion px-2 py-0.5 text-xs xl:px-3 xl:py-1 xl:text-sm"
              >
                <span>巷口市集</span>
              </button>
            ) : nextEv ? (
              <button
                type="button"
                data-testid="weekday-forecast-plaque"
                onClick={onOpenEventCodex}
                className="craft-wood-subtag flex cursor-pointer items-center gap-1 whitespace-nowrap px-2 py-0.5 text-xs font-black tabular-nums hover:brightness-105 xl:px-2.5 xl:text-xs"
                title="平日預告牌：點擊查看未來排程與活動集章冊（週末才可進市集）"
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#D94B38]" aria-hidden="true" />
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
        const edgePad = 124;
        const maxLeftOfBoboX = Math.max(edgePad, Math.round(boboHeadX - 150));
        const clampedX = Math.max(
          edgePad,
          Math.min(anchors.raceBoard.x, Math.min(vw - edgePad, maxLeftOfBoboX))
        );
        const safeTopY = isCompactMobile
          ? safeMobileBottomY
          : Math.max(134, anchors.raceBoard.y);
        const wk = getWeekendStatus();
        const weekendOpen = wk.isWeekend && (!seasonBand || featureGate(seasonBand, 'weekendRanked'));
        const hasActiveResume = Boolean(race.activeSession && race.activeSession.phase !== 'settled');
        return (
          <div
            style={
              isCompactMobile
                ? {
                    left: '8px',
                    top: `${safeTopY}px`,
                    transform: 'translate(0, -100%) scale(var(--ui-scale))',
                    transformOrigin: 'bottom left',
                  }
                : {
                    left: `${clampedX}px`,
                    top: `${safeTopY}px`,
                    transform: 'translate(-50%, -100%) scale(var(--ui-scale))',
                    transformOrigin: 'bottom center',
                  }
            }
            className={`pointer-events-auto absolute flex flex-col gap-1 ${
              isCompactMobile ? 'items-start' : 'items-center'
            }`}
          >
            <div className="flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                data-testid="race-board-anchor"
                onClick={() => onOpenRaceLobby({ isWeekendCup: false })}
                className="craft-wood-signpost flex cursor-pointer items-center gap-1 whitespace-nowrap px-2 py-0.5 text-xs font-black tabular-nums xl:gap-1.5 xl:px-3 xl:py-1 xl:text-sm"
                title="點擊檢定公告欄開始巷口拚翻桌"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#E85D4A] shadow-[0_0_0_1px_#F4C453]" aria-hidden="true" />
                <span>{hasActiveResume ? '續打檢定' : isCompactMobile ? '檢定' : '檢定公告欄'}</span>
              </button>
              <button
                type="button"
                data-testid="leaderboard-board-anchor"
                onClick={onOpenLeaderboard}
                className="craft-wood-signpost-gold relative flex cursor-pointer items-center gap-1 whitespace-nowrap px-2 py-0.5 text-xs font-black tabular-nums xl:px-3 xl:py-1 xl:text-sm"
                title="查看巷口宗門打工檢定榜"
              >
                <span>{isCompactMobile ? '檢定榜' : '打工檢定榜'}</span>
                {leaderboardClaims.some((c) => c.claimedAt === null) && (
                  <span className="h-2 w-2 rounded-full bg-[#B83828]" aria-label="有未領月結獎勵" />
                )}
              </button>
            </div>
            <button
              type="button"
              data-testid="race-weekend-cup-anchor"
              onClick={() => onOpenRaceLobby({ isWeekendCup: true })}
              className={`flex cursor-pointer items-center gap-1 whitespace-nowrap px-2 py-0.5 text-xs font-black xl:px-2.5 xl:text-xs ${
                weekendOpen
                  ? 'craft-wood-signpost-gold'
                  : 'craft-wood-subtag opacity-95'
              }`}
              title={weekendOpen ? '週末計時盃賽開放中' : '週末盃賽週六日開放'}
            >
              <span>{weekendOpen ? '週末盃開放' : '週末盃公休'}</span>
            </button>
          </div>
        );
      })()}
    </>
  );
}
