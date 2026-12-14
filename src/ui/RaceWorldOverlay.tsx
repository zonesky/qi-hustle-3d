import {
  ASSET_MANIFEST,
  CPU_CHARACTER_NAMES,
  CPU_DIALOGUES,
  RACE_TUNING,
  getMilestoneDef,
} from '../data';
import { getCpuProgressAtMs, getCpuProgressAtStep } from '../engine';
import { useGameStore } from '../store/useGameStore';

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

/**
 * Diegetic in-race HUD mounted over the fullscreen 3D board during `racePhase === 'racing'`.
 * Zero web-page header bar: uses handcrafted wooden tags & paper strips pinned to scene edges,
 * leaving the 3D merge board as the largest unobstructed play area (§7.1, §9-3).
 */
export function RaceWorldOverlay() {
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

  return (
    <div className="pointer-events-none fixed inset-0 z-30">
      {/* Top-Center Milestone Wooden Tag (above board edge, §7.1) */}
      <div
        data-testid="race-milestone-tag"
        className="pointer-events-auto absolute top-2 left-1/2 -translate-x-1/2 rounded-xl border-2 border-[#4A3525] bg-[#F7E5C4]/95 px-3 py-1.5 text-[#4A3525] shadow-[0_3px_0_#4A3525]"
      >
        <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-xs font-black tabular-nums">
          <span>🎯 {milestone?.name ?? '競速檢定'}</span>
          <span className="rounded bg-[#FFF8EB] px-1.5 py-0.5">
            目標 {target} {milestone?.unitLabel}
          </span>
          <span
            className={`rounded px-1.5 py-0.5 ${
              stepsExhausted
                ? 'bg-[#FCE5D8] text-[#8E3524]'
                : 'bg-[#FFE7A0] text-[#4A3525]'
            }`}
          >
            {isTimed
              ? `⏱️ ${formatSec(remainingMs)}`
              : `👣 ${activeSession.stepTickCount}/${activeSession.stepLimit} 步`}
          </span>
          <span className="hidden rounded bg-[#EFE0C4] px-1.5 py-0.5 text-xs sm:inline">
            {activeSession.config.seedCommitment}
          </span>
        </div>
      </div>

      {/* Left-Side Player Progress Paper Strip (pinned near player wooden plaque) */}
      <div
        data-testid="race-player-strip"
        className="pointer-events-auto absolute top-16 left-2 w-[166px] rounded-xl border-2 border-[#2E7D5B] bg-[#FFFDF7]/95 p-2 text-[#4A3525] shadow-[0_3px_0_#4A3525] sm:top-20 sm:left-3 sm:w-[196px]"
      >
        <div className="flex items-center justify-between text-xs font-black tabular-nums">
          <span className="text-[#1F6347]">🧋 我方進度</span>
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
          <span>💰 {activeSession.raceGold}</span>
        </div>
        <div className="mt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            data-testid="race-open-shop-btn"
            onClick={() => setShowRaceShop(true)}
            className="flex-1 rounded-lg border border-[#4A3525] bg-[#FFE7A0] px-1.5 py-1 text-xs font-black"
          >
            🏮 法寶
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

      {/* Right-Side Opponent Progress Paper Strip (opposite side of counter, §7.1) */}
      <div
        data-testid="race-opponent-strip"
        className="pointer-events-auto absolute top-16 right-2 w-[166px] rounded-xl border-2 border-[#C85A32] bg-[#FFFDF7]/95 p-2 text-[#4A3525] shadow-[0_3px_0_#4A3525] sm:top-20 sm:right-3 sm:w-[206px]"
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
        <div className="mt-1 truncate rounded bg-[#FFF4DC] px-1.5 py-0.5 text-xs font-bold text-[#5E412C]">
          {cpuPoint.stalled ? `💦 ${oppLine}` : `💬 ${oppLine}`}
        </div>
      </div>
    </div>
  );
}
