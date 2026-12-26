import { useMemo } from 'react';
import { audioManager } from '../../audio';
import {
  ASSET_MANIFEST,
  CPU_CHARACTER_NAMES,
  CPU_DIALOGUES,
  CPU_PROFILES_BY_ID,
  DEFAULT_LOADOUTS,
  JOKERS_BY_ID,
  LICENSE_AXIS_LABELS,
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
import type { DifficultyBand, RaceProgressPoint } from '../../types/race';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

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
    <div className="craft-card-washi-inset px-3 py-2">
      <div className="mb-1 flex items-center justify-between text-xs font-black text-[#4A3525]">
        <span>進度曲線回顧</span>
        <span className="flex items-center gap-2.5 text-xs font-bold">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#3F7D68]" />
            我方
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#C83F2D]" />
            對手
          </span>
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[72px] w-full overflow-visible">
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
          stroke="#C83F2D"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={toPolyline(cpuPoints)}
        />
        <polyline
          fill="none"
          stroke="#3F7D68"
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
  if (!showRaceModal && !showRaceShop) return null;
  return <RaceModalContent />;
}

function RaceModalContent() {
  const showRaceModal = useGameStore((s) => s.showRaceModal);
  const showRaceShop = useGameStore((s) => s.showRaceShop);
  const racePhase = useGameStore((s) => s.racePhase);
  const raceMatchPreview = useGameStore((s) => s.raceMatchPreview);
  const race = useGameStore((s) => s.race);
  const raceLastResult = useGameStore((s) => s.raceLastResult);
  const raceLastSettledSession = useGameStore((s) => s.raceLastSettledSession);
  const season = useGameStore((s) => s.season);
  const characterLoadouts = useGameStore((s) => s.characterLoadouts);
  const clockRevision = useGameStore((s) => s.clockRevision);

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

  const weekendStatus = useMemo(() => {
    void clockRevision;
    void showRaceModal;
    void racePhase;
    return getWeekendStatus();
  }, [showRaceModal, racePhase, clockRevision]);

  const activeSession = race.activeSession;

  // 1. Race Shop Drawer (during active race)
  if (showRaceShop && racePhase === 'racing' && activeSession) {
    const mods = resolveLicenseModifiers(activeSession.playerLicenseId, 'starter_boba_king');
    const rerollCost = getEffectiveShopRerollCost(activeSession.shopRerollCount, mods);
    return (
      <ModalFrame
        id="race-shop"
        open
        onClose={() => setShowRaceShop(false)}
        dialogTestId="race-shop-modal"
        closeLabel="回盤面"
        title="檢定法寶貨架（同種子）"
        subtitle="使用對戰專用金幣，不動用主線茶舖存款"
        maxWidthClass="max-w-lg"
        headerIcon={
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
            <CraftIcon assetKey="ui_shop_cart" alt="檢定法寶貨架" className="h-9 w-9" />
          </div>
        }
        headerAccessory={
          <StampBadge tone="gold" className="tabular-nums">
            <CraftIcon assetKey="ui_gold_coin" alt="對戰金幣" className="h-4 w-4" />
            <span>{activeSession.raceGold}</span>
          </StampBadge>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <PaperButton
              size="md"
              variant="washi"
              disabled={activeSession.raceGold < rerollCost}
              onClick={() => raceRerollShop()}
              className="tabular-nums"
            >
              <CraftIcon assetKey="ui_shop_reroll" alt="刷新貨架" className="h-4 w-4" />
              <span>刷新貨架（{rerollCost} 金）</span>
            </PaperButton>
            <PaperButton
              size="md"
              variant="wood"
              onClick={() => setShowRaceShop(false)}
            >
              回到對戰盤面
            </PaperButton>
          </div>
        }
      >
        <div className="space-y-2.5">
          {activeSession.shopOfferings.length === 0 ? (
            <div className="craft-card-washi-inset p-4 text-center text-xs font-bold text-[#75563E]">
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
                  className="craft-card-washi flex items-center justify-between gap-2.5 p-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[#7A4E2D] bg-[#FFF9ED] p-1">
                      <CraftIcon assetKey={j.assetKey} alt={j.name} className="h-8 w-8" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-black text-[#4A3525]">{j.name}</div>
                      <div className="mt-0.5 text-xs font-bold text-[#75563E]">{j.description}</div>
                    </div>
                  </div>
                  <PaperButton
                    size="sm"
                    variant="gold"
                    disabled={!canAfford}
                    onClick={() => raceBuyShopJoker(jId)}
                    className="shrink-0 tabular-nums"
                  >
                    <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4" />
                    <span>{price}</span>
                  </PaperButton>
                </div>
              );
            })
          )}
        </div>
      </ModalFrame>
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
      <ModalFrame
        id="race-match"
        open
        onClose={cancelRaceMatchPreview}
        dialogTestId="race-match-modal"
        closeLabel="回茶舖"
        title="巷口拚翻桌・檢定配對"
        subtitle={`${BAND_LABEL[band]}・階級 ${raceMatchPreview.tier} · ${
          raceMatchPreview.isWeekendCup ? '週末計時盃賽' : '宗門打工檢定'
        }`}
        maxWidthClass="max-w-lg"
        headerIcon={
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
            <CraftIcon
              assetKey={raceMatchPreview.isWeekendCup ? 'ui_stamp_deliver' : 'ui_day_plaque'}
              alt="檢定配對"
              className="h-9 w-9"
            />
          </div>
        }
        footer={
          <div className="flex items-center gap-2.5">
            <PaperButton
              size="md"
              variant="washi"
              data-testid="race-cancel-match-btn"
              onClick={cancelRaceMatchPreview}
              className="flex-1"
            >
              先回茶舖
            </PaperButton>
            <PaperButton
              size="md"
              variant="vermilion"
              data-testid="race-confirm-match-btn"
              onClick={confirmRaceMatchAndPickLicense}
              className="flex-[1.5]"
            >
              開始檢定（選執照）
            </PaperButton>
          </div>
        }
      >
        <div className="space-y-3">
          {/* Band / Rank Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <StampBadge tone="gold">
                {BAND_LABEL[band]}・階級 {raceMatchPreview.tier}
              </StampBadge>
              <StampBadge tone={raceMatchPreview.isWeekendCup ? 'vermilion' : 'wood'}>
                {raceMatchPreview.isWeekendCup ? '★ 週末計時盃賽' : '宗門打工檢定'}
              </StampBadge>
            </div>
            <div className="text-right text-xs font-bold text-[#5C3820] tabular-nums">
              <span>
                [{rankTitle.badge}] {rankTitle.title}
              </span>
              <span className="ml-1.5 text-[#75563E]">
                {band === 'novice' ? '新手陪練（不計分）' : `積分 ${playerRating}`}
              </span>
            </div>
          </div>

          {/* Opponent Standee Card */}
          <div className="craft-card-washi flex items-center gap-3 p-3">
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border-2 border-[#5C3820] bg-[#F7E7C8]">
              <img
                src={getCharacterPortraitUrl(oppCharId)}
                alt={oppMeta.name}
                draggable={false}
                className="h-full w-full object-contain"
              />
              <span className="absolute right-0.5 bottom-0.5 rounded bg-[#5C3820] px-1.5 py-0.5 text-xs font-black text-[#FFF7E8]">
                電腦
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-base font-black text-[#4A3525]">{oppMeta.name}</span>
                {oppProfile && <StampBadge tone="wood">{oppProfile.personalityTag}</StampBadge>}
                <span className="text-xs font-bold text-[#75563E] tabular-nums">
                  造型 {equippedCount} 件
                </span>
              </div>
              <p className="craft-card-washi-inset mt-1.5 px-2.5 py-1.5 text-xs font-bold leading-snug text-[#4A3525]">
                「{openingLine}」
              </p>
            </div>
          </div>

          {/* Milestone Wooden Plaque */}
          <div className="craft-order-slip space-y-2.5 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-black text-[#4A3525]">
                <CraftIcon assetKey="ui_order_clip" alt="檢定目標" className="h-5 w-5" />
                <span>{milestone?.name ?? '競速檢定'}</span>
              </div>
              <StampBadge tone="wood" className="tabular-nums">
                <span data-testid="race-seed-commitment">
                  編號 {raceMatchPreview.seedCommitment}
                </span>
              </StampBadge>
            </div>
            <p className="text-xs font-bold text-[#75563E]">{milestone?.description}</p>
            <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
              <div className="craft-card-washi-inset p-2">
                <div className="text-xs font-bold text-[#75563E]">目標值</div>
                <div className="mt-0.5 text-sm font-black text-[#4A3525]">
                  {targetVal} {milestone?.unitLabel}
                </div>
              </div>
              <div className="craft-card-washi-inset p-2">
                <div className="text-xs font-bold text-[#75563E]">
                  {raceMatchPreview.matchMode === 'timed' ? '限時' : '步數上限'}
                </div>
                <div className="mt-0.5 text-sm font-black text-[#4A3525]">
                  {raceMatchPreview.matchMode === 'timed'
                    ? `${raceMatchPreview.timeLimitSec ?? RACE_TUNING.weekendTimeLimitSec} 秒`
                    : `${stepLimit} 步`}
                </div>
              </div>
              <div className="craft-card-washi-inset p-2">
                <div className="text-xs font-bold text-[#75563E]">今日獎勵</div>
                <div className="mt-0.5 text-sm font-black text-[#4A3525]">
                  {Math.min(dailyUsed, RACE_TUNING.rewards.dailyRewardCap)}/
                  {RACE_TUNING.rewards.dailyRewardCap} 場
                </div>
              </div>
            </div>
            {raceMatchPreview.matchMode === 'timed' && (
              <div className="rounded-xl border-2 border-[#B83828]/50 bg-[#FDECE6] px-3 py-1.5 text-xs font-bold text-[#7B2216]">
                ▲ 計時盃賽中斷或關閉視窗將視為棄賽，不補發獎勵。
              </div>
            )}
          </div>

          {/* Weekend Cup Status Strip */}
          <div
            data-testid="race-weekend-status"
            className="craft-card-washi flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <CraftIcon
                assetKey={weekendStatus.isWeekend ? 'ui_stamp_deliver' : 'ui_day_plaque'}
                alt="週末盃狀態"
                className="h-4 w-4"
              />
              <span className="font-black text-[#4A3525]">
                {weekendStatus.isWeekend ? '週末盃賽開放中' : '週末盃賽公休中'}
              </span>
              <span className="font-bold text-[#75563E]">
                （{weekendStatus.dayLabel}・
                {weekendStatus.isWeekend ? '週六日限時全巷同題' : '週六日開放'}）
              </span>
            </div>
            {canEnterWeekend && !raceMatchPreview.isWeekendCup && (
              <PaperButton
                size="sm"
                variant="gold"
                onClick={() => openRaceLobby({ isWeekendCup: true })}
              >
                切週末盃
              </PaperButton>
            )}
            {raceMatchPreview.isWeekendCup && (
              <PaperButton
                size="sm"
                variant="washi"
                onClick={() => openRaceLobby({ isWeekendCup: false })}
              >
                切一般賽
              </PaperButton>
            )}
          </div>

          {/* Season Record */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#75563E] tabular-nums">
            <span>
              本季戰績：{bandStats.wins} 勝 {bandStats.losses} 敗 {bandStats.draws} 平
            </span>
            <span>同種子・同手執照・不動主線</span>
          </div>
        </div>
      </ModalFrame>
    );
  }

  // 3. Same-Offer License Pick Modal (`licensePick`)
  if (racePhase === 'licensePick' && activeSession) {
    return (
      <ModalFrame
        id="race-license-pick"
        open
        disableBackdropClose
        disableEscapeClose
        dialogTestId="race-license-pick-modal"
        title="檢定標準材料包：同手執照三選一"
        subtitle="你與對手拿到完全相同的三張執照候選，各自挑選一張後開局！"
        maxWidthClass="max-w-lg"
        headerIcon={
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
            <CraftIcon assetKey="ui_recipe_scroll" alt="同手執照" className="h-9 w-9" />
          </div>
        }
        headerAccessory={
          <StampBadge tone="wood" className="tabular-nums">
            {activeSession.config.seedCommitment}
          </StampBadge>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#75563E]">
              棄賽將計敗並消耗今日獎勵資格
            </span>
            <div className="flex items-center gap-2">
              {activeSession.config.matchMode !== 'timed' && (
                <PaperButton
                  size="sm"
                  variant="washi"
                  data-testid="race-license-defer-btn"
                  onClick={() => closeRaceLobby()}
                >
                  暫回茶舖
                </PaperButton>
              )}
              <PaperButton
                size="sm"
                variant="vermilion"
                data-testid="race-license-abandon-btn"
                onClick={() => abandonActiveRace()}
              >
                棄賽
              </PaperButton>
            </div>
          </div>
        }
      >
        <div className="space-y-2.5">
          {activeSession.offeredLicenseIds.map((licId) => {
            const lic = LICENSES_BY_ID[licId];
            if (!lic) return null;
            return (
              <button
                key={licId}
                type="button"
                data-testid={`race-license-option-${licId}`}
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  selectRaceLicense(licId);
                }}
                className="craft-order-slip craft-press craft-focus-ring block w-full cursor-pointer p-3.5 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-[#4A3525]">{lic.name}</span>
                  <StampBadge tone="gold">{LICENSE_AXIS_LABELS[lic.axis] ?? lic.axis}</StampBadge>
                </div>
                <div className="mt-1.5 text-xs font-black text-[#2F6150]">＋ {lic.description}</div>
                <div className="mt-0.5 text-xs font-bold text-[#B83828]">
                  － {lic.costDescription}
                </div>
              </button>
            );
          })}
        </div>
      </ModalFrame>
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
        ? {
            title: '✓ 檢定勝出！巷口翻桌王',
            tone: 'jade' as const,
            iconKey: 'ui_settle_bento',
          }
        : res.outcome === 'draw'
          ? {
              title: '◈ 難分軒輊！握手平手',
              tone: 'gold' as const,
              iconKey: 'ui_stamp_deliver',
            }
          : res.outcome === 'abandoned'
            ? {
                title: '✕ 中途棄賽',
                tone: 'vermilion' as const,
                iconKey: 'ui_settle_bankrupt',
              }
            : {
                title: '✕ 差一點點！下次再拚',
                tone: 'vermilion' as const,
                iconKey: 'ui_settle_bankrupt',
              };

    const newRating = race.ratingByBand[res.band] ?? RACE_TUNING.ratingStart;
    const rankTitle = getRaceTitleForRating(newRating);
    const seedVerified = verifySeedCommitment(res.revealedSeed, res.seedCommitment);
    const playerLicName = res.playerLicenseId ? LICENSES_BY_ID[res.playerLicenseId]?.name : '未選';
    const cpuLicName = res.cpuLicenseId ? LICENSES_BY_ID[res.cpuLicenseId]?.name : '未選';

    return (
      <ModalFrame
        id="race-settle"
        open
        onClose={dismissRaceResult}
        dialogTestId="race-settle-modal"
        closeLabel="返回"
        title={outcomeBanner.title}
        subtitle={`${milestone?.name ?? '競速檢定'} ・ ${BAND_LABEL[res.band]} 階級 ${res.tier}`}
        maxWidthClass="max-w-lg"
        headerIcon={
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
            <CraftIcon assetKey={outcomeBanner.iconKey} alt="檢定結算" className="h-9 w-9" />
          </div>
        }
        footer={
          <div className="flex items-center gap-2.5">
            <PaperButton
              size="md"
              variant="washi"
              data-testid="race-settle-close-btn"
              onClick={dismissRaceResult}
              className="flex-1"
            >
              返回茶舖
            </PaperButton>
            {season.band && (
              <PaperButton
                size="md"
                variant="vermilion"
                data-testid="race-rematch-btn"
                onClick={() => {
                  dismissRaceResult();
                  openRaceLobby({ isWeekendCup: res.matchMode === 'timed' });
                }}
                className="flex-1"
              >
                再來一場
              </PaperButton>
            )}
          </div>
        }
      >
        <div className="space-y-3">
          {/* Opponent Reaction */}
          <div className="craft-card-washi flex items-center gap-3 p-2.5">
            <img
              src={getCharacterPortraitUrl(res.opponentCharacterId)}
              alt={oppMeta.name}
              decoding="async"
              draggable={false}
              className="h-14 w-14 shrink-0 rounded-xl border-2 border-[#5C3820] bg-[#F7E7C8] object-contain"
            />
            <div className="min-w-0 flex-1 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-black text-[#4A3525]">
                  {oppMeta.name}（電腦對手）
                </span>
                <StampBadge tone={outcomeBanner.tone}>
                  {res.outcome === 'win'
                    ? '勝出'
                    : res.outcome === 'draw'
                      ? '平手'
                      : res.outcome === 'abandoned'
                        ? '棄賽'
                        : '惜敗'}
                </StampBadge>
              </div>
              <div className="mt-1 font-bold text-[#75563E]">「{closingLine}」</div>
            </div>
          </div>

          {/* Comparison Grid */}
          <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums">
            <div className="rounded-xl border-2 border-[#366C59] bg-[#E8F4EE] p-2.5">
              <div className="font-black text-[#2F6150]">我方茶舖</div>
              <div className="mt-1 text-base font-black text-[#4A3525]">
                {res.playerFinalValue} {milestone?.unitLabel}
              </div>
              <div className="font-bold text-[#5C3820]">
                步數 {res.playerFinalStep}・操作 {res.playerActionCount}
              </div>
              <div className="mt-0.5 truncate font-bold text-[#75563E]">執照：{playerLicName}</div>
            </div>
            <div className="rounded-xl border-2 border-[#B83828] bg-[#FDECE6] p-2.5">
              <div className="font-black text-[#B83828]">{oppMeta.name}</div>
              <div className="mt-1 text-base font-black text-[#4A3525]">
                {res.opponentFinalValue} {milestone?.unitLabel}
              </div>
              <div className="font-bold text-[#5C3820]">
                步數 {res.opponentFinalStep}・操作 {res.opponentActionCount}
              </div>
              <div className="mt-0.5 truncate font-bold text-[#75563E]">執照：{cpuLicName}</div>
            </div>
          </div>

          {/* Dual Progress Curve */}
          {raceLastSettledSession && (
            <RaceProgressCurveSvg
              playerPoints={raceLastSettledSession.replay.progressTimeline}
              cpuPoints={raceLastSettledSession.cpuTimeline}
              stepLimit={raceLastSettledSession.stepLimit}
              targetValue={raceLastSettledSession.targetMilestoneValue}
            />
          )}

          {/* Rating & Rewards */}
          <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums">
            <div className="craft-order-slip p-2.5">
              <div className="font-bold text-[#75563E]">賽季積分</div>
              <div className="mt-0.5 text-sm font-black text-[#4A3525]">
                {res.band === 'novice' ? (
                  '新手檔不計分'
                ) : (
                  <>
                    {newRating}{' '}
                    <span className={res.ratingDelta >= 0 ? 'text-[#2F6150]' : 'text-[#B83828]'}>
                      ({res.ratingDelta >= 0 ? `+${res.ratingDelta}` : res.ratingDelta})
                    </span>
                  </>
                )}
              </div>
              <div className="mt-0.5 font-bold text-[#75563E]">
                [{rankTitle.badge}] {rankTitle.title}
              </div>
            </div>
            <div className="craft-order-slip p-2.5">
              <div className="font-bold text-[#75563E]">檢定獎勵</div>
              <div className="mt-0.5 flex items-center gap-1 text-sm font-black text-[#8C5214]">
                <CraftIcon assetKey="ui_stamp_deliver" alt="機緣券" className="h-4 w-4" />
                <span>
                  {res.rewards.gachaTokens > 0
                    ? `+${res.rewards.gachaTokens} 張扭蛋券`
                    : '+0 張'}
                </span>
              </div>
              <div className="mt-0.5 font-bold text-[#75563E]">
                今日 {Math.min(race.dailyRaceCount.count, RACE_TUNING.rewards.dailyRewardCap)}/
                {RACE_TUNING.rewards.dailyRewardCap} 場
              </div>
            </div>
          </div>

          {!res.rewardGranted && res.rewardError && (
            <div
              data-testid="race-reward-error"
              className="rounded-xl border-2 border-[#B83828] bg-[#FDECE6] px-3 py-2 text-xs font-bold text-[#7B2216]"
            >
              ▲ {res.rewardError}
            </div>
          )}

          {/* Seed Reveal & Verification */}
          <div className="craft-card-washi-inset space-y-1 px-3 py-2 text-xs font-bold text-[#5C3820] tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span>檢定編號：{res.seedCommitment}</span>
              <StampBadge tone={seedVerified ? 'jade' : 'vermilion'}>
                {seedVerified ? '✓ 雜湊驗證一致' : '✕ 不一致'}
              </StampBadge>
            </div>
            <div className="truncate text-[#75563E]">公開種子：{res.revealedSeed}</div>
          </div>
        </div>
      </ModalFrame>
    );
  }

  return null;
}
