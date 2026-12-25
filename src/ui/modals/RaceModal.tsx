import { useMemo } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  CheckCircle2,
  Coins,
  Flag,
  Handshake,
  RefreshCw,
  ScrollText,
  Store,
  Swords,
  Target,
  Ticket,
  Trophy,
} from 'lucide-react';
import {
  ASSET_MANIFEST,
  CPU_CHARACTER_NAMES,
  CPU_DIALOGUES,
  CPU_PROFILES_BY_ID,
  DEFAULT_LOADOUTS,
  JOKERS_BY_ID,
  LICENSES_BY_ID,
  RACE_TUNING,
  getMilestoneDef,
  getRaceTitleForRating,
  resolveLicenseModifiers,
} from '../../data';
import {
  featureGate,
  getEffectiveJokerPrice,
  getEffectiveShopRerollCost,
  getWeekendStatus,
  verifySeedCommitment,
} from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { useModalStack } from '../kit';
import type { DifficultyBand, RaceProgressPoint } from '../../types/race';

const BAND_LABEL: Record<DifficultyBand, string> = {
  novice: '新手檔',
  normal: '普通檔',
  expert: '高端檔',
};

function getCharacterPortraitUrl(charId: string): string {
  const standeeKey = `standee_${charId}`;
  return ASSET_MANIFEST[standeeKey]?.path ?? '/assets/standee_bobo.png';
}

function RaceProgressCurveSvg({
  playerPoints,
  cpuPoints,
  stepLimit,
  targetValue,
}: {
  playerPoints: readonly RaceProgressPoint[];
  cpuPoints: readonly RaceProgressPoint[];
  stepLimit: number;
  targetValue: number;
}) {
  const w = 280;
  const h = 76;
  const padX = 10;
  const padY = 8;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;
  const maxStep = Math.max(1, stepLimit);
  const maxVal = Math.max(1, targetValue);

  const toPolyline = (pts: readonly RaceProgressPoint[]) => {
    if (pts.length === 0) return `${padX},${h - padY}`;
    return pts
      .map((p) => {
        const x = padX + (Math.min(maxStep, p.step) / maxStep) * innerW;
        const y = h - padY - (Math.min(maxVal, p.value) / maxVal) * innerH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <div className="rounded-xl border-2 border-[#4A3525]/35 bg-[#FFFDF7] px-2 py-1.5">
      <div className="mb-1 flex items-center justify-between text-xs font-bold text-[#4A3525]">
        <span>進度曲線回顧</span>
        <span className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#2E7D5B]" />我方
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#C85A32]" />對手
          </span>
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[72px] w-full overflow-visible">
        {/* Target dashed line */}
        <line
          x1={padX}
          y1={padY}
          x2={w - padX}
          y2={padY}
          stroke="#4A3525"
          strokeOpacity="0.25"
          strokeDasharray="4 3"
          strokeWidth="1"
        />
        <line
          x1={padX}
          y1={h - padY}
          x2={w - padX}
          y2={h - padY}
          stroke="#4A3525"
          strokeOpacity="0.3"
          strokeWidth="1"
        />
        <polyline
          fill="none"
          stroke="#C85A32"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={toPolyline(cpuPoints)}
        />
        <polyline
          fill="none"
          stroke="#2E7D5B"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={toPolyline(playerPoints)}
        />
      </svg>
    </div>
  );
}

export function RaceModal() {
  const showRaceModal = useGameStore((s) => s.showRaceModal);
  const showRaceShop = useGameStore((s) => s.showRaceShop);
  const racePhase = useGameStore((s) => s.racePhase);
  const raceMatchPreview = useGameStore((s) => s.raceMatchPreview);
  const race = useGameStore((s) => s.race);
  const raceLastResult = useGameStore((s) => s.raceLastResult);
  const raceLastSettledSession = useGameStore((s) => s.raceLastSettledSession);
  const season = useGameStore((s) => s.season);
  const characterLoadouts = useGameStore((s) => s.characterLoadouts);

  const openRaceLobby = useGameStore((s) => s.openRaceLobby);
  const closeRaceLobby = useGameStore((s) => s.closeRaceLobby);
  const cancelRaceMatchPreview = useGameStore((s) => s.cancelRaceMatchPreview);
  const confirmRaceMatchAndPickLicense = useGameStore((s) => s.confirmRaceMatchAndPickLicense);
  const selectRaceLicense = useGameStore((s) => s.selectRaceLicense);
  const raceBuyShopJoker = useGameStore((s) => s.raceBuyShopJoker);
  const raceRerollShop = useGameStore((s) => s.raceRerollShop);
  const setShowRaceShop = useGameStore((s) => s.setShowRaceShop);
  const abandonActiveRace = useGameStore((s) => s.abandonActiveRace);
  const dismissRaceResult = useGameStore((s) => s.dismissRaceResult);

  const weekendStatus = useMemo(() => getWeekendStatus(), [showRaceModal, racePhase]);

  useModalStack(
    'race-lobby',
    showRaceModal && racePhase === 'idle' && !raceMatchPreview && !showRaceShop,
    closeRaceLobby
  );
  const activeSession = race.activeSession;

  // 1. Race Shop Drawer (during active race)
  if (showRaceShop && racePhase === 'racing' && activeSession) {
    const mods = resolveLicenseModifiers(activeSession.playerLicenseId, 'starter_boba_king');
    const rerollCost = getEffectiveShopRerollCost(activeSession.shopRerollCount, mods);
    return (
      <div
        data-testid="race-shop-modal"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#362519]/70 p-3 backdrop-blur-[2px]"
      >
        <div className="w-full max-w-md rounded-2xl border-[3px] border-[#4A3525] bg-[#FFF8EB] p-4 text-[#4A3525] shadow-[0_12px_32px_rgba(74,53,37,0.45)]">
          <div className="flex items-center justify-between border-b-2 border-[#4A3525]/20 pb-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-base font-black">
                <Store className="h-4 w-4 text-[#B84A39]" />
                <span>檢定法寶貨架（同種子）</span>
              </h2>
              <p className="text-xs font-medium text-[#7A593E]">
                使用對戰專用金幣，不動用主線茶舖存款
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-xl border-2 border-[#4A3525] bg-[#FFE7A0] px-2.5 py-1 text-sm font-black tabular-nums">
              <Coins className="h-4 w-4 text-[#C27832]" />
              <span>{activeSession.raceGold}</span>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {activeSession.shopOfferings.length === 0 ? (
              <div className="rounded-xl border-2 border-[#4A3525]/25 bg-[#F5E8D3] p-3 text-center text-xs font-bold">
                貨架已清空，可刷新換一批同種子法寶！
              </div>
            ) : (
              activeSession.shopOfferings.map((jId) => {
                const j = JOKERS_BY_ID[jId];
                if (!j) return null;
                const price = getEffectiveJokerPrice(j.costGold, mods);
                const canAfford = activeSession.raceGold >= price && activeSession.jokers.length < 4;
                return (
                  <div
                    key={jId}
                    className="flex items-center justify-between gap-2 rounded-xl border-2 border-[#4A3525]/35 bg-[#FFFDF7] p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-black">{j.name}</div>
                      <div className="text-xs text-[#6E4C32]">{j.description}</div>
                    </div>
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => raceBuyShopJoker(jId)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border-2 border-[#4A3525] bg-[#F4C462] px-3 py-1.5 text-xs font-black tabular-nums text-[#4A3525] transition hover:brightness-105 disabled:opacity-45"
                    >
                      <Coins className="h-3.5 w-3.5 text-[#8C5214]" />
                      <span>{price}</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={activeSession.raceGold < rerollCost}
              onClick={() => raceRerollShop()}
              className="inline-flex items-center gap-1 rounded-xl border-2 border-[#4A3525] bg-[#F0DFC4] px-3 py-2 text-xs font-black tabular-nums disabled:opacity-45"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>刷新貨架（{rerollCost} 金）</span>
            </button>
            <button
              type="button"
              onClick={() => setShowRaceShop(false)}
              className="rounded-xl border-2 border-[#4A3525] bg-[#4A3525] px-4 py-2 text-xs font-black text-[#FFF8EB]"
            >
              回到對戰盤面
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!showRaceModal) return null;

  // 2. Match Preview Modal (`matched`)
  if (racePhase === 'matched' && raceMatchPreview) {
    const milestone = getMilestoneDef(raceMatchPreview.milestoneId);
    const oppCharId =
      raceMatchPreview.opponent.kind === 'cpu' ? raceMatchPreview.opponent.characterId : 'danny';
    const oppProfile =
      raceMatchPreview.opponent.kind === 'cpu'
        ? CPU_PROFILES_BY_ID[raceMatchPreview.opponent.skillProfileId]
        : null;
    const oppMeta = CPU_CHARACTER_NAMES[oppCharId] ?? { name: '丹尼', pronoun: '他' };
    const openingLine = CPU_DIALOGUES[oppCharId]?.opening[0] ?? '同批材料包，來拚翻桌吧！';
    const band = raceMatchPreview.band;
    const targetVal = milestone?.targetByBand[band] ?? 0;
    const stepLimit = milestone?.stepLimitByBand[band] ?? 30;
    const playerRating = race.ratingByBand[band] ?? RACE_TUNING.ratingStart;
    const rankTitle = getRaceTitleForRating(playerRating);
    const bandStats = race.seasonStatsByBand[band] ?? { wins: 0, losses: 0, draws: 0 };
    const dailyUsed = race.dailyRaceCount.count;
    const canEnterWeekend = weekendStatus.isWeekend && featureGate(band, 'weekendRanked');
    const oppLoadout = characterLoadouts[oppCharId] ?? DEFAULT_LOADOUTS[oppCharId];
    const equippedCount = Object.values(oppLoadout?.equipped ?? {}).filter(Boolean).length;

    return (
      <div
        data-testid="race-match-modal"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#362519]/72 p-3 backdrop-blur-[2px]"
      >
        <div className="max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-2xl border-[3px] border-[#4A3525] bg-[#FFF8EB] p-4 text-[#4A3525] shadow-[0_14px_36px_rgba(74,53,37,0.48)]">
          {/* Header */}
          <div className="flex items-start justify-between gap-2 border-b-2 border-[#4A3525]/20 pb-2.5">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-lg border border-[#4A3525] bg-[#FFE7A0] px-2 py-0.5 text-xs font-black">
                  {BAND_LABEL[band]}・階級 {raceMatchPreview.tier}
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#4A3525]/40 bg-[#F3E4CB] px-2 py-0.5 text-xs font-bold">
                  {raceMatchPreview.isWeekendCup ? (
                    <>
                      <Trophy className="h-3.5 w-3.5 text-[#9E5B10]" />
                      <span>週末計時盃賽</span>
                    </>
                  ) : (
                    <>
                      <Swords className="h-3.5 w-3.5 text-[#B84A39]" />
                      <span>宗門打工檢定</span>
                    </>
                  )}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-black">巷口拚翻桌・檢定配對</h2>
            </div>
            <div className="text-right text-xs font-bold tabular-nums">
              <div className="inline-flex items-center gap-1">
                <span className="rounded bg-[#F2DFC1] px-1.5 py-0.5 text-[11px] font-black text-[#6E4C32]">
                  {rankTitle.badge}
                </span>
                <span>{rankTitle.title}</span>
              </div>
              <div className="text-[#7A593E]">
                {band === 'novice' ? '新手陪練（不計分）' : `積分 ${playerRating}`}
              </div>
            </div>
          </div>

          {/* Opponent Standee Card */}
          <div className="mt-3 flex items-center gap-3 rounded-xl border-2 border-[#4A3525] bg-[#FFFDF7] p-3">
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border-2 border-[#4A3525] bg-[#F7E7C8]">
              <img
                src={getCharacterPortraitUrl(oppCharId)}
                alt={oppMeta.name}
                className="h-full w-full object-contain"
              />
              <span className="absolute right-0.5 bottom-0.5 rounded bg-[#4A3525] px-1 text-xs font-bold text-[#FFF8EB]">
                電腦
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-base font-black">{oppMeta.name}</span>
                {oppProfile && (
                  <span className="rounded-md bg-[#F2DFC1] px-1.5 py-0.5 text-xs font-bold text-[#6E4C32]">
                    {oppProfile.personalityTag}
                  </span>
                )}
                <span className="text-xs font-bold text-[#7A593E]">
                  造型 {equippedCount} 件
                </span>
              </div>
              <p className="mt-1 rounded-lg bg-[#FFF4DC] px-2 py-1 text-xs font-bold leading-snug text-[#4A3525]">
                「{openingLine}」
              </p>
            </div>
          </div>

          {/* Milestone Wooden Plaque */}
          <div className="mt-3 rounded-xl border-2 border-[#4A3525] bg-[#F6E4C4] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 text-sm font-black">
                <Target className="h-4 w-4 text-[#B84A39]" />
                <span>{milestone?.name ?? '競速檢定'}</span>
              </div>
              <span
                data-testid="race-seed-commitment"
                className="rounded-md border border-[#4A3525]/40 bg-[#FFF8EB] px-2 py-0.5 text-xs font-black tabular-nums"
              >
                編號 {raceMatchPreview.seedCommitment}
              </span>
            </div>
            <p className="mt-1 text-xs font-medium text-[#6E4C32]">{milestone?.description}</p>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-[#4A3525]/30 bg-[#FFFDF7] p-1.5">
                <div className="text-xs font-bold text-[#7A593E]">目標值</div>
                <div className="text-sm font-black tabular-nums">
                  {targetVal} {milestone?.unitLabel}
                </div>
              </div>
              <div className="rounded-lg border border-[#4A3525]/30 bg-[#FFFDF7] p-1.5">
                <div className="text-xs font-bold text-[#7A593E]">
                  {raceMatchPreview.matchMode === 'timed' ? '限時' : '步數上限'}
                </div>
                <div className="text-sm font-black tabular-nums">
                  {raceMatchPreview.matchMode === 'timed'
                    ? `${raceMatchPreview.timeLimitSec ?? RACE_TUNING.weekendTimeLimitSec} 秒`
                    : `${stepLimit} 步`}
                </div>
              </div>
              <div className="rounded-lg border border-[#4A3525]/30 bg-[#FFFDF7] p-1.5">
                <div className="text-xs font-bold text-[#7A593E]">今日獎勵</div>
                <div className="text-sm font-black tabular-nums">
                  {Math.min(dailyUsed, RACE_TUNING.rewards.dailyRewardCap)}/
                  {RACE_TUNING.rewards.dailyRewardCap} 場
                </div>
              </div>
            </div>
            {raceMatchPreview.matchMode === 'timed' && (
              <p className="mt-2 flex items-center gap-1 rounded-lg bg-[#FCE5D8] px-2 py-1 text-xs font-bold text-[#8E3524]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>計時盃賽中斷或關閉視窗將視為棄賽，不補發獎勵。</span>
              </p>
            )}
          </div>

          {/* Weekend Cup Status Strip */}
          <div
            data-testid="race-weekend-status"
            className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border-2 border-[#4A3525]/35 bg-[#FFFDF7] px-3 py-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 font-black">
                {weekendStatus.isWeekend ? (
                  <>
                    <Trophy className="h-3.5 w-3.5 text-[#9E5B10]" />
                    <span>週末盃賽開放中</span>
                  </>
                ) : (
                  <>
                    <Calendar className="h-3.5 w-3.5 text-[#6E4C32]" />
                    <span>週末盃賽公休中</span>
                  </>
                )}
              </span>
              <span className="font-medium text-[#6E4C32]">
                （{weekendStatus.dayLabel}・{weekendStatus.isWeekend ? '週六日限時全巷同題' : '週六日開放'}）
              </span>
            </div>
            {canEnterWeekend && !raceMatchPreview.isWeekendCup && (
              <button
                type="button"
                onClick={() => openRaceLobby({ isWeekendCup: true })}
                className="shrink-0 rounded-lg border-2 border-[#4A3525] bg-[#FFE082] px-2 py-1 text-xs font-black"
              >
                切週末盃
              </button>
            )}
            {raceMatchPreview.isWeekendCup && (
              <button
                type="button"
                onClick={() => openRaceLobby({ isWeekendCup: false })}
                className="shrink-0 rounded-lg border-2 border-[#4A3525] bg-[#F0DFC4] px-2 py-1 text-xs font-black"
              >
                切一般賽
              </button>
            )}
          </div>

          {/* Season Record & Action Buttons */}
          <div className="mt-2 flex items-center justify-between text-xs font-bold text-[#6E4C32] tabular-nums">
            <span>
              本季戰績：{bandStats.wins} 勝 {bandStats.losses} 敗 {bandStats.draws} 平
            </span>
            <span>同種子・同手執照・不動主線</span>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              data-testid="race-cancel-match-btn"
              onClick={cancelRaceMatchPreview}
              className="flex-1 rounded-xl border-2 border-[#4A3525] bg-[#F0DFC4] py-2.5 text-sm font-black text-[#4A3525]"
            >
              先回茶舖
            </button>
            <button
              type="button"
              data-testid="race-confirm-match-btn"
              onClick={confirmRaceMatchAndPickLicense}
              className="flex-[1.5] rounded-xl border-2 border-[#4A3525] bg-[#E89B3C] py-2.5 text-sm font-black text-[#FFFDF7] shadow-[0_3px_0_#4A3525] active:translate-y-0.5"
            >
              開始檢定（選執照）
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Same-Offer License Pick Modal (`licensePick`)
  if (racePhase === 'licensePick' && activeSession) {
    return (
      <div
        data-testid="race-license-pick-modal"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#362519]/75 p-3 backdrop-blur-[2px]"
      >
        <div className="max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-2xl border-[3px] border-[#4A3525] bg-[#FFF8EB] p-4 text-[#4A3525] shadow-[0_14px_36px_rgba(74,53,37,0.48)]">
          <div className="border-b-2 border-[#4A3525]/20 pb-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-1.5 text-base font-black">
                <ScrollText className="h-4 w-4 text-[#B84A39]" />
                <span>檢定標準材料包：同手執照三選一</span>
              </h2>
              <span className="rounded bg-[#F3E4CB] px-2 py-0.5 text-xs font-black tabular-nums">
                {activeSession.config.seedCommitment}
              </span>
            </div>
            <p className="mt-1 text-xs font-medium text-[#6E4C32]">
              你與對手拿到完全相同的三張執照候選，各自挑選一張後開局！
            </p>
          </div>

          <div className="mt-3 space-y-2">
            {activeSession.offeredLicenseIds.map((licId) => {
              const lic = LICENSES_BY_ID[licId];
              if (!lic) return null;
              return (
                <button
                  key={licId}
                  type="button"
                  data-testid={`race-license-option-${licId}`}
                  onClick={() => selectRaceLicense(licId)}
                  className="w-full rounded-xl border-2 border-[#4A3525] bg-[#FFFDF7] p-3 text-left transition hover:bg-[#FFF2D4] active:translate-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-black">{lic.name}</span>
                    <span className="rounded-md bg-[#F2DFC1] px-2 py-0.5 text-xs font-bold text-[#6E4C32]">
                      {lic.axis}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-bold text-[#2E7D5B]">＋ {lic.description}</div>
                  <div className="mt-0.5 text-xs font-medium text-[#9E3728]">
                    － {lic.costDescription}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#7A593E]">
              棄賽將計敗並消耗今日獎勵資格
            </span>
            <div className="flex items-center gap-1.5">
              {activeSession.config.matchMode !== 'timed' && (
                <button
                  type="button"
                  data-testid="race-license-defer-btn"
                  onClick={() => closeRaceLobby()}
                  className="rounded-lg border-2 border-[#4A3525]/40 bg-[#F0DFC4] px-2.5 py-1.5 text-xs font-black text-[#4A3525]"
                >
                  暫回茶舖
                </button>
              )}
              <button
                type="button"
                data-testid="race-license-abandon-btn"
                onClick={() => abandonActiveRace()}
                className="rounded-lg border-2 border-[#4A3525]/50 bg-[#FCE5D8] px-3 py-1.5 text-xs font-black text-[#8E3524]"
              >
                棄賽
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 4. Settlement Modal (`settled`)
  if (racePhase === 'settled' && raceLastResult) {
    const res = raceLastResult;
    const milestone = getMilestoneDef(res.milestoneId);
    const oppMeta = CPU_CHARACTER_NAMES[res.opponentCharacterId] ?? { name: '丹尼', pronoun: '他' };
    const closingLine =
      res.outcome === 'win'
        ? CPU_DIALOGUES[res.opponentCharacterId]?.lose[0] ?? '這場你手速太快啦！'
        : CPU_DIALOGUES[res.opponentCharacterId]?.win[0] ?? '這場我先達標囉！';
    const outcomeBanner =
      res.outcome === 'win'
        ? { title: '檢定勝出！巷口翻桌王', icon: 'win' as const, bg: 'bg-[#DDF3E4] text-[#1F6347]' }
        : res.outcome === 'draw'
          ? { title: '難分軒輊！握手平手', icon: 'draw' as const, bg: 'bg-[#FFF0C2] text-[#7D5610]' }
          : res.outcome === 'abandoned'
            ? { title: '中途棄賽', icon: 'abandoned' as const, bg: 'bg-[#F5DFD7] text-[#8E3524]' }
            : { title: '差一點點！下次再拚', icon: 'lose' as const, bg: 'bg-[#FCE5D8] text-[#8E3524]' };

    const newRating = race.ratingByBand[res.band] ?? RACE_TUNING.ratingStart;
    const rankTitle = getRaceTitleForRating(newRating);
    const seedVerified = verifySeedCommitment(res.revealedSeed, res.seedCommitment);
    const playerLicName = res.playerLicenseId ? LICENSES_BY_ID[res.playerLicenseId]?.name : '未選';
    const cpuLicName = res.cpuLicenseId ? LICENSES_BY_ID[res.cpuLicenseId]?.name : '未選';

    return (
      <div
        data-testid="race-settle-modal"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#362519]/75 p-3 backdrop-blur-[2px]"
      >
        <div className="max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-2xl border-[3px] border-[#4A3525] bg-[#FFF8EB] p-3.5 text-[#4A3525] shadow-[0_14px_36px_rgba(74,53,37,0.5)]">
          {/* Outcome Header */}
          <div
            className={`rounded-xl border-2 border-[#4A3525] px-3 py-2 text-center ${outcomeBanner.bg}`}
          >
            <div className="inline-flex items-center justify-center gap-1.5 text-base font-black">
              {outcomeBanner.icon === 'win' ? (
                <Award className="h-4 w-4 shrink-0" />
              ) : outcomeBanner.icon === 'draw' ? (
                <Handshake className="h-4 w-4 shrink-0" />
              ) : outcomeBanner.icon === 'abandoned' ? (
                <Flag className="h-4 w-4 shrink-0" />
              ) : (
                <Swords className="h-4 w-4 shrink-0" />
              )}
              <span>{outcomeBanner.title}</span>
            </div>
            <div className="text-xs font-bold">
              {milestone?.name} ・ {BAND_LABEL[res.band]} 階級 {res.tier}
            </div>
          </div>

          {/* Opponent Reaction */}
          <div className="mt-2.5 flex items-center gap-2.5 rounded-xl border-2 border-[#4A3525]/35 bg-[#FFFDF7] p-2">
            <img
              src={getCharacterPortraitUrl(res.opponentCharacterId)}
              alt={oppMeta.name}
              className="h-12 w-12 shrink-0 rounded-lg border border-[#4A3525] bg-[#F7E7C8] object-contain"
            />
            <div className="min-w-0 flex-1 text-xs">
              <div className="font-black">{oppMeta.name}（電腦對手）</div>
              <div className="mt-0.5 font-medium text-[#5E412C]">「{closingLine}」</div>
            </div>
          </div>

          {/* Comparison Grid */}
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs tabular-nums">
            <div className="rounded-xl border-2 border-[#2E7D5B] bg-[#F2FBF5] p-2">
              <div className="font-black text-[#1F6347]">我方茶舖</div>
              <div className="mt-1 text-sm font-black">
                {res.playerFinalValue} {milestone?.unitLabel}
              </div>
              <div className="text-[#5E412C]">
                步數 {res.playerFinalStep}・操作 {res.playerActionCount}
              </div>
              <div className="mt-0.5 truncate text-[#6E4C32]">執照：{playerLicName}</div>
            </div>
            <div className="rounded-xl border-2 border-[#C85A32] bg-[#FFF6F2] p-2">
              <div className="font-black text-[#9E3728]">{oppMeta.name}</div>
              <div className="mt-1 text-sm font-black">
                {res.opponentFinalValue} {milestone?.unitLabel}
              </div>
              <div className="text-[#5E412C]">
                步數 {res.opponentFinalStep}・操作 {res.opponentActionCount}
              </div>
              <div className="mt-0.5 truncate text-[#6E4C32]">執照：{cpuLicName}</div>
            </div>
          </div>

          {/* Dual Progress Curve */}
          {raceLastSettledSession && (
            <div className="mt-2.5">
              <RaceProgressCurveSvg
                playerPoints={raceLastSettledSession.replay.progressTimeline}
                cpuPoints={raceLastSettledSession.cpuTimeline}
                stepLimit={raceLastSettledSession.stepLimit}
                targetValue={raceLastSettledSession.targetMilestoneValue}
              />
            </div>
          )}

          {/* Rating & Rewards */}
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs tabular-nums">
            <div className="rounded-xl border-2 border-[#4A3525]/35 bg-[#FFFDF7] p-2">
              <div className="font-bold text-[#7A593E]">賽季積分</div>
              <div className="mt-0.5 text-sm font-black">
                {res.band === 'novice' ? (
                  '新手檔不計分'
                ) : (
                  <>
                    {newRating}{' '}
                    <span
                      className={
                        res.ratingDelta >= 0 ? 'text-[#2E7D5B]' : 'text-[#9E3728]'
                      }
                    >
                      ({res.ratingDelta >= 0 ? `+${res.ratingDelta}` : res.ratingDelta})
                    </span>
                  </>
                )}
              </div>
              <div className="text-[#6E4C32]">
                [{rankTitle.badge}] {rankTitle.title}
              </div>
            </div>
            <div className="rounded-xl border-2 border-[#4A3525]/35 bg-[#FFFDF7] p-2">
              <div className="font-bold text-[#7A593E]">檢定獎勵</div>
              <div className="mt-0.5 inline-flex items-center gap-1 text-sm font-black text-[#B86A14]">
                <Ticket className="h-4 w-4 shrink-0" />
                <span>
                  {res.rewards.gachaTokens > 0
                    ? `+${res.rewards.gachaTokens} 張扭蛋券`
                    : '+0 張'}
                </span>
              </div>
              <div className="text-[#6E4C32]">
                今日 {Math.min(race.dailyRaceCount.count, RACE_TUNING.rewards.dailyRewardCap)}/
                {RACE_TUNING.rewards.dailyRewardCap} 場
              </div>
            </div>
          </div>

          {!res.rewardGranted && res.rewardError && (
            <div
              data-testid="race-reward-error"
              className="mt-2 flex items-center gap-1 rounded-lg border border-[#9E3728] bg-[#FCE5D8] px-2.5 py-1.5 text-xs font-bold text-[#8E3524]"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{res.rewardError}</span>
            </div>
          )}

          {/* Seed Reveal & Verification */}
          <div className="mt-2 rounded-lg bg-[#F3E4CB] px-2.5 py-1.5 text-xs font-bold text-[#5E412C] tabular-nums">
            <div className="flex items-center gap-1">
              <span>檢定編號：{res.seedCommitment}</span>
              {seedVerified ? (
                <span className="inline-flex items-center gap-0.5 text-[#1F6347]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>雜湊驗證一致</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 text-[#9E3728]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>不一致</span>
                </span>
              )}
            </div>
            <div className="truncate">公開種子：{res.revealedSeed}</div>
          </div>

          {/* Actions */}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              data-testid="race-settle-close-btn"
              onClick={dismissRaceResult}
              className="flex-1 rounded-xl border-2 border-[#4A3525] bg-[#F0DFC4] py-2 text-sm font-black"
            >
              返回茶舖
            </button>
            {season.band && (
              <button
                type="button"
                data-testid="race-rematch-btn"
                onClick={() => {
                  dismissRaceResult();
                  openRaceLobby({ isWeekendCup: res.matchMode === 'timed' });
                }}
                className="flex-1 rounded-xl border-2 border-[#4A3525] bg-[#E89B3C] py-2 text-sm font-black text-[#FFFDF7] shadow-[0_3px_0_#4A3525]"
              >
                再來一場
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
}
