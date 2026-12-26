import {
  ASSET_MANIFEST,
  CPU_CHARACTER_NAMES,
  CPU_DIALOGUES,
  RACE_TUNING,
  getMilestoneDef,
} from '../data';
import { getCpuProgressAtMs, getCpuProgressAtStep } from '../engine';
import type { SceneAnchorsSnapshot } from '../scene/DioramaGameController';
import { useGameStore } from '../store/useGameStore';
import { CraftIcon } from './kit';

function getCharImg(charId: string): string {
  const key = `standee_${charId}`;
  return ASSET_MANIFEST[key]?.path ?? '/assets/standee_bobo.png';
}

function formatSec(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface RaceWorldOverlayProps {
  anchors: SceneAnchorsSnapshot | null;
}

/**
 * Diegetic 3D-anchored in-race HUD mounted over the fullscreen 3D board during `racePhase === 'racing'`.
 * - Player progress paper strip anchored above Bobo on the left side of the tea counter (§7.1, V-14)
 * - Opponent progress paper strip anchored above the 3D opponent standee on the right side of the counter
 * - Milestone wooden tag anchored directly above the top edge of the 3D merge board
 * - Zero emoji characters (uses approved CraftIcon papercraft emblems so headless/Linux environments never render tofu boxes, V-12)
 */
export function RaceWorldOverlay({ anchors }: RaceWorldOverlayProps) {
  const racePhase = useGameStore((s) => s.racePhase);
  const activeSession = useGameStore((s) => s.race.activeSession);
  const setShowRaceShop = useGameStore((s) => s.setShowRaceShop);
  const settleActiveRaceNow = useGameStore((s) => s.settleActiveRaceNow);
  const abandonActiveRace = useGameStore((s) => s.abandonActiveRace);

  if (racePhase !== 'racing' || !activeSession) return null;

  const milestone = getMilestoneDef(activeSession.config.milestoneId);
  const target = Math.max(1, activeSession.targetMilestoneValue);
  const playerVal = activeSession.currentMilestoneValue;
  const playerPct = Math.min(100, Math.round((playerVal / target) * 100));

  const cpuPoint =
    activeSession.config.matchMode === 'timed'
      ? getCpuProgressAtMs(activeSession, activeSession.elapsedMs)
      : getCpuProgressAtStep(activeSession, activeSession.stepTickCount);
  const cpuVal = cpuPoint.value;
  const cpuPct = Math.min(100, Math.round((cpuVal / target) * 100));

  const oppCharId =
    activeSession.config.opponent.kind === 'cpu'
      ? activeSession.config.opponent.characterId
      : 'danny';
  const oppMeta = CPU_CHARACTER_NAMES[oppCharId] ?? { name: '丹尼', pronoun: '他' };
  const dialogues = CPU_DIALOGUES[oppCharId];
  const oppLine = cpuPoint.stalled
    ? dialogues?.stalled[activeSession.stepTickCount % (dialogues.stalled.length || 1)] ??
      '卡了一下！'
    : cpuVal > playerVal
      ? dialogues?.leading[0] ?? '領先囉！'
      : dialogues?.trailing[0] ?? '快追上了！';

  const isTimed = activeSession.config.matchMode === 'timed';
  const timeLimitMs =
    (activeSession.config.timeLimitSec ?? RACE_TUNING.weekendTimeLimitSec) * 1000;
  const remainingMs = Math.max(0, timeLimitMs - activeSession.elapsedMs);
  const stepsExhausted = !isTimed && activeSession.stepTickCount >= activeSession.stepLimit;
  const isFever = activeSession.feverRemainingMs > 0;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const isMobile = Boolean(anchors?.isPortrait) || vw < 640;
  const stripWidth = isMobile ? Math.min(176, Math.floor((vw - 16) / 2)) : 204;

  // Compute 3D-anchored coordinates with safe viewport clamping so strips hug the counter standees
  const boboAnchor = anchors?.bobo?.visible ? anchors.bobo : null;
  const oppAnchor = anchors?.raceOpponent?.visible ? anchors.raceOpponent : null;
  const boardTopAnchor = anchors?.boardTopCenter?.visible ? anchors.boardTopCenter : null;

  const playerLeft = isMobile
    ? 6
    : boboAnchor
      ? Math.max(12, Math.min(vw / 2 - stripWidth - 20, Math.round(boboAnchor.x - stripWidth / 2)))
      : 16;
  const playerTop = isMobile
    ? 8
    : boboAnchor
      ? Math.max(12, Math.min(Math.round(vh * 0.24), Math.round(boboAnchor.y - 118)))
      : 20;

  const oppLeft = isMobile
    ? vw - stripWidth - 6
    : oppAnchor
      ? Math.max(vw / 2 + 20, Math.min(vw - stripWidth - 12, Math.round(oppAnchor.x - stripWidth / 2)))
      : vw - stripWidth - 16;
  const oppTop = isMobile
    ? 8
    : oppAnchor
      ? Math.max(12, Math.min(Math.round(vh * 0.24), Math.round(oppAnchor.y - 118)))
      : 20;

  const milestoneTop = boardTopAnchor
    ? Math.max(isMobile ? 124 : 52, Math.min(Math.round(vh * 0.44), Math.round(boardTopAnchor.y - 38)))
    : isMobile
      ? 128
      : 58;
  const milestoneLeft = boardTopAnchor
    ? Math.max(140, Math.min(vw - 140, Math.round(boardTopAnchor.x)))
    : Math.round(vw / 2);

  return (
    <div className="pointer-events-none fixed inset-0 z-30">
      {/* 1. Left Counter Player Progress Paper Strip (anchored above Bobo) */}
      <div
        data-testid="race-player-strip"
        style={{ left: `${playerLeft}px`, top: `${playerTop}px`, width: `${stripWidth}px` }}
        className="pointer-events-auto absolute rounded-xl border-2 border-[#2E7D5B] bg-[#FFFDF7]/95 p-2 text-[#4A3525] shadow-[0_3px_0_#4A3525]"
      >
        <div className="flex items-center justify-between text-xs font-black tabular-nums">
          <span className="inline-flex items-center gap-1 text-[#1F6347]">
            <span>我方茶舖</span>
            {isFever && <CraftIcon assetKey="ui_fever_flame" alt="狂熱" className="h-3.5 w-3.5" />}
          </span>
          <span>{playerPct}%</span>
        </div>
        <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full border border-[#4A3525]/40 bg-[#EADBC4]">
          <div
            className="h-full bg-[#2E7D5B] transition-all duration-200"
            style={{ width: `${playerPct}%` }}
          />
        </div>
        <div className="mt-1 flex items-center justify-between text-xs font-bold tabular-nums text-[#5E412C]">
          <span>
            {playerVal}/{target} {milestone?.unitLabel}
          </span>
          <span className="inline-flex items-center gap-0.5">
            <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5" />
            <span>{activeSession.raceGold}</span>
          </span>
        </div>
        <div className="mt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            data-testid="race-open-shop-btn"
            onClick={() => setShowRaceShop(true)}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#4A3525] bg-[#FFE7A0] px-1.5 py-1 text-xs font-black"
          >
            <CraftIcon assetKey="ui_shop_cart" alt="法寶" className="h-3.5 w-3.5" />
            <span>法寶</span>
          </button>
          {stepsExhausted ? (
            <button
              type="button"
              data-testid="race-finish-now-btn"
              onClick={() => settleActiveRaceNow()}
              className="flex-1 rounded-lg border border-[#4A3525] bg-[#E89B3C] px-1.5 py-1 text-xs font-black text-[#FFFDF7]"
            >
              結算
            </button>
          ) : (
            <button
              type="button"
              data-testid="race-abandon-btn"
              onClick={() => abandonActiveRace()}
              className="rounded-lg border border-[#4A3525]/50 bg-[#FCE5D8] px-2 py-1 text-xs font-black text-[#8E3524]"
            >
              棄賽
            </button>
          )}
        </div>
      </div>

      {/* 2. Right Counter Opponent Progress Paper Strip (anchored above 3D Opponent Standee) */}
      <div
        data-testid="race-opponent-strip"
        style={{ left: `${oppLeft}px`, top: `${oppTop}px`, width: `${stripWidth}px` }}
        className="pointer-events-auto absolute rounded-xl border-2 border-[#C85A32] bg-[#FFFDF7]/95 p-2 text-[#4A3525] shadow-[0_3px_0_#4A3525]"
      >
        <div className="flex items-center gap-1.5">
          <img
            src={getCharImg(oppCharId)}
            alt={oppMeta.name}
            className={`h-8 w-8 shrink-0 rounded-lg border border-[#4A3525] bg-[#F7E7C8] object-contain ${
              cpuPoint.stalled ? 'animate-pulse' : ''
            }`}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between text-xs font-black tabular-nums">
              <span className="truncate text-[#9E3728]">{oppMeta.name}（電腦）</span>
              <span>{cpuPct}%</span>
            </div>
            <div className="text-xs font-bold tabular-nums text-[#6E4C32]">
              {cpuVal}/{target} {milestone?.unitLabel}
            </div>
          </div>
        </div>
        <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full border border-[#4A3525]/40 bg-[#EADBC4]">
          <div
            className="h-full bg-[#C85A32] transition-all duration-200"
            style={{ width: `${cpuPct}%` }}
          />
        </div>
        <div className="mt-1 flex items-start gap-1 rounded bg-[#FFF4DC] px-1.5 py-0.5 text-xs font-bold leading-snug text-[#5E412C]">
          {cpuPoint.stalled ? (
            <CraftIcon assetKey="ui_mystery_q" alt="卡頓" className="mt-0.5 h-3.5 w-3.5" />
          ) : (
            <CraftIcon assetKey="ui_recipe_scroll" alt="喊話" className="mt-0.5 h-3.5 w-3.5" />
          )}
          <span className="break-words">{oppLine}</span>
        </div>
      </div>

      {/* 3. Milestone Wooden Tag (anchored directly above top edge of 3D merge board, §7.1) */}
      <div
        data-testid="race-milestone-tag"
        style={{
          left: `${milestoneLeft}px`,
          top: `${milestoneTop}px`,
          transform: 'translate(-50%, 0)',
        }}
        className="pointer-events-auto absolute max-w-[94vw] rounded-xl border-2 border-[#4A3525] bg-[#F7E5C4]/95 px-2.5 py-1 text-[#4A3525] shadow-[0_3px_0_#4A3525]"
      >
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs font-black tabular-nums">
          <span className="inline-flex items-center gap-1">
            <CraftIcon assetKey="ui_order_clip" alt="檢定目標" className="h-3.5 w-3.5" />
            <span>{milestone?.name ?? '競速檢定'}</span>
          </span>
          <span className="rounded bg-[#FFF8EB] px-1.5 py-0.5">
            目標 {target} {milestone?.unitLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
              stepsExhausted
                ? 'bg-[#FCE5D8] text-[#8E3524]'
                : 'bg-[#FFE7A0] text-[#4A3525]'
            }`}
          >
            {isTimed ? (
              <>
                <CraftIcon assetKey="ui_rush_bolt" alt="倒數計時" className="h-3.5 w-3.5" />
                <span>{formatSec(remainingMs)}</span>
              </>
            ) : (
              <>
                <CraftIcon assetKey="ui_pill_steps" alt="步數" className="h-3.5 w-3.5" />
                <span>
                  {activeSession.stepTickCount}/{activeSession.stepLimit} 步
                </span>
              </>
            )}
          </span>
          <span className="hidden rounded bg-[#EFE0C4] px-1.5 py-0.5 text-xs sm:inline">
            {activeSession.config.seedCommitment}
          </span>
        </div>
      </div>
    </div>
  );
}
