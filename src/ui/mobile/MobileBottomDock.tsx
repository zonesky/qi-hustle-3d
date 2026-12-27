import { useState } from 'react';
import { audioManager } from '../../audio';
import { JOKERS_BY_ID, LICENSE_AXIS_LABELS, resolveLicenseModifiers } from '../../data';
import {
  featureGate,
  getCalendarState,
  getUpcomingWeekendSchedule,
  getWeekendStatus,
} from '../../engine';
import type { DragRecycleUiState } from '../../scene/diorama/types';
import { useGameStore } from '../../store/useGameStore';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

export interface MobileBottomDockProps {
  dragRecycleState: DragRecycleUiState;
  jokerDrawerOpen: boolean;
  onCloseJokerDrawer: () => void;
  onOpenSettings: () => void;
  hidden?: boolean;
}

/**
 * Dedicated Portrait Mobile Hinoki Bottom Thumb Dock + Magnetic Drag-to-Recycle Tray
 * + Consolidated Alley Hub Drawer (檢定 / 檢定榜 / 週末盃 / 市集預告) + Joker Deck Drawer.
 *
 * Ergonomics (`game-ui-ux` & `game-ui-design`):
 * - Anchored cleanly inside `env(safe-area-inset-bottom)` within the one-handed thumb arc.
 * - Every interactive control >= 48x48px touch target with tactile overshoot feedback.
 * - During tile drag, morphs into a wide, unmissable magnetic recycle tray to eliminate
 *   bottom-right screen-edge / OS home-indicator gesture collisions.
 */
export function MobileBottomDock({
  dragRecycleState,
  jokerDrawerOpen,
  onCloseJokerDrawer,
  onOpenSettings,
  hidden = false,
}: MobileBottomDockProps) {
  const phase = useGameStore((s) => s.phase);
  const feverCharge = useGameStore((s) => s.feverCharge);
  const gachaTickets = useGameStore((s) => s.gachaTickets);
  const jokers = useGameStore((s) => s.jokers);
  const maxJokerSlots = useGameStore((s) => s.maxJokerSlots);
  const licenseId = useGameStore((s) => s.licenseId);
  const starterId = useGameStore((s) => s.starterId);
  const season = useGameStore((s) => s.season);
  const race = useGameStore((s) => s.race);
  const racePhase = useGameStore((s) => s.racePhase);
  const showWeekendMarket = useGameStore((s) => s.showWeekendMarket);
  const activeRunMode = useGameStore((s) => s.activeRunMode);
  const leaderboardClaims = useGameStore((s) => s.leaderboard.claims);

  const activateFever = useGameStore((s) => s.activateFever);
  const setShowGachaDressing = useGameStore((s) => s.setShowGachaDressing);
  const setShowRecipeBook = useGameStore((s) => s.setShowRecipeBook);
  const openRaceLobby = useGameStore((s) => s.openRaceLobby);
  const openLeaderboardModal = useGameStore((s) => s.openLeaderboardModal);
  const openWeekendMarket = useGameStore((s) => s.openWeekendMarket);
  const openEventCodex = useGameStore((s) => s.openEventCodex);
  const reorderJokers = useGameStore((s) => s.reorderJokers);

  const [alleyHubOpen, setAlleyHubOpen] = useState(false);

  const isFeverActive = phase === 'FEVER_ACTIVE';
  const feverReady = feverCharge >= 100 && !isFeverActive;
  const feverPct = Math.min(100, Math.round(feverCharge));

  const cal = getCalendarState();
  const wk = getWeekendStatus();
  const nextEv = !cal.isWeekend ? getUpcomingWeekendSchedule(undefined, 1)[0] : null;
  const weekendOpen =
    wk.isWeekend && (!season.band || featureGate(season.band, 'weekendRanked'));
  const hasActiveResume = Boolean(
    race.activeSession && race.activeSession.phase !== 'settled'
  );
  const hasUnclaimedReward = leaderboardClaims.some((c) => c.claimedAt === null);
  const hasAlleyAlert = hasUnclaimedReward || hasActiveResume || cal.isWeekend || weekendOpen;

  const activeMods = resolveLicenseModifiers(licenseId, starterId);
  const recycleGoldLabel = 1 + (activeMods.recycleCoinBonus ?? 0);

  const showDock =
    !hidden &&
    !showWeekendMarket &&
    racePhase !== 'racing' &&
    activeRunMode !== 'weekend_cup';

  return (
    <>
      {showDock && (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-0 z-25 px-2"
          style={{
            paddingBottom: 'max(8px, env(safe-area-inset-bottom))',
            paddingLeft: 'max(8px, env(safe-area-inset-left))',
            paddingRight: 'max(8px, env(safe-area-inset-right))',
          }}
        >
          {dragRecycleState.isDragging ? (
            /* Full-Width Magnetic Drag-to-Recycle Tray */
            <div
              data-testid="mobile-drag-recycle-tray"
              data-over={dragRecycleState.isOverRecycle ? 'true' : 'false'}
              className={`pointer-events-none mx-auto flex min-h-[62px] w-full max-w-md items-center justify-center gap-2.5 rounded-2xl border-[2.5px] px-4 py-2 text-base font-black tabular-nums transition-all duration-150 ${
                dragRecycleState.isOverRecycle
                  ? 'scale-[1.03] border-[#F4C453] bg-gradient-to-b from-[#E25845] to-[#B83828] text-[#FFF8EE] shadow-[0_0_0_3px_rgba(244,196,83,0.45),0_6px_18px_rgba(123,34,22,0.5)]'
                  : 'border-[#7B2216] bg-gradient-to-b from-[#7B2B1E]/95 to-[#5C2016]/95 text-[#FFF4E2] shadow-[0_4px_14px_rgba(36,16,8,0.42)]'
              }`}
            >
              <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-6 w-6 shrink-0" />
              <span>
                {dragRecycleState.isOverRecycle
                  ? `放開立即回收！+${recycleGoldLabel} 金幣`
                  : `拖至此處回收 +${recycleGoldLabel} 金幣`}
              </span>
            </div>
          ) : (
            /* Ergonomic 5-Button Hinoki Bottom Thumb Dock */
            <nav
              aria-label="茶舖快捷操作列"
              data-testid="mobile-bottom-dock"
              className="craft-mobile-dock pointer-events-auto mx-auto grid w-full max-w-md grid-cols-5 items-center gap-1 px-1.5 py-1.5"
            >
              {/* 1. Alley Hub (Race / Leaderboard / Weekend Cup / Market) */}
              <button
                type="button"
                data-testid="mobile-dock-alley"
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  audioManager.triggerHaptic(8);
                  setAlleyHubOpen(true);
                }}
                className="craft-dock-btn craft-press craft-focus-ring relative flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1"
              >
                <CraftIcon assetKey="ui_day_plaque" alt="" className="h-6 w-6 shrink-0" />
                <span className="text-xs leading-none font-black">巷口</span>
                {hasAlleyAlert && (
                  <span
                    className="absolute top-1 right-2 h-2.5 w-2.5 rounded-full border border-[#FFF8EE] bg-[#D94B38]"
                    aria-label="有開放活動或待領獎勵"
                  />
                )}
              </button>

              {/* 2. Recipe Book */}
              <button
                type="button"
                data-testid="mobile-dock-recipe"
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  audioManager.triggerHaptic(8);
                  setShowRecipeBook(true);
                }}
                className="craft-dock-btn craft-press craft-focus-ring flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1"
              >
                <CraftIcon assetKey="ui_btn_recipe" alt="" className="h-6 w-6 shrink-0" />
                <span className="text-xs leading-none font-black">圖鑑</span>
              </button>

              {/* 3. Center Hero: Fever Shaker Trigger / Charge Meter */}
              <button
                type="button"
                data-testid="mobile-dock-fever"
                onClick={() => {
                  if (feverReady) {
                    audioManager.triggerHaptic([18, 26, 22]);
                    activateFever();
                  } else {
                    audioManager.playSfx('sfx_ui_click');
                  }
                }}
                disabled={!feverReady && !isFeverActive}
                className={`craft-focus-ring relative -mt-2.5 flex min-h-[56px] flex-col items-center justify-center gap-0.5 overflow-hidden rounded-2xl border-2 px-1 py-1 text-xs font-black tabular-nums transition-transform ${
                  isFeverActive
                    ? 'animate-pulse border-[#FFF4D2] bg-gradient-to-b from-[#E85842] to-[#B83222] text-[#FFF8EE] shadow-[0_3px_0_#6B1B10,0_0_16px_rgba(232,88,66,0.55)]'
                    : feverReady
                      ? 'craft-press cursor-pointer border-[#5C3820] bg-gradient-to-b from-[#FFE072] to-[#E5A028] text-[#4A3525] shadow-[0_3px_0_#5C3820,0_0_14px_rgba(244,196,83,0.65)]'
                      : 'cursor-default border-[#5C3820] bg-gradient-to-b from-[#EFE0C7] to-[#DCC6A4] text-[#5C3820] shadow-[0_2px_0_#4A2C18]'
                }`}
                aria-label={
                  isFeverActive
                    ? '狂熱進行中'
                    : feverReady
                      ? '點擊發動狂熱搖搖杯'
                      : `狂熱充能 ${feverPct}%`
                }
              >
                {/* Bottom fill bar while charging */}
                {!feverReady && !isFeverActive && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#E8A838]/35 transition-all duration-300"
                    style={{ height: `${feverPct}%` }}
                  />
                )}
                <CraftIcon
                  assetKey="ui_fever_flame"
                  alt=""
                  className="relative z-10 h-6 w-6 shrink-0"
                />
                <span className="relative z-10 text-xs leading-none font-black">
                  {isFeverActive ? '狂熱中' : feverReady ? '點狂熱!' : `${feverPct}%`}
                </span>
              </button>

              {/* 4. Wardrobe & Gacha */}
              <button
                type="button"
                data-testid="mobile-dock-wardrobe"
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  audioManager.triggerHaptic(8);
                  setShowGachaDressing(true);
                }}
                className="craft-dock-btn craft-press craft-focus-ring relative flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1"
              >
                <CraftIcon assetKey="ui_btn_wardrobe" alt="" className="h-6 w-6 shrink-0" />
                <span className="text-xs leading-none font-black">衣櫃</span>
                {gachaTickets > 0 && (
                  <span className="absolute top-0.5 right-1 rounded-full border border-[#FFF8EE] bg-[#C83E2B] px-1.5 text-[11px] leading-tight font-black text-[#FFF8EE] tabular-nums">
                    {gachaTickets}
                  </span>
                )}
              </button>

              {/* 5. Settings Ledger */}
              <button
                type="button"
                data-testid="mobile-dock-settings"
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  audioManager.triggerHaptic(8);
                  onOpenSettings();
                }}
                className="craft-dock-btn craft-press craft-focus-ring flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1"
              >
                <CraftIcon assetKey="ui_btn_more" alt="" className="h-6 w-6 shrink-0" />
                <span className="text-xs leading-none font-black">設定</span>
              </button>
            </nav>
          )}
        </div>
      )}

      {/* Consolidated Alley Hub Bottom Sheet (Replaces 5 tiny 26px roof pills on mobile) */}
      <ModalFrame
        id="mobile-alley-hub"
        open={alleyHubOpen}
        onClose={() => setAlleyHubOpen(false)}
        dialogTestId="mobile-alley-hub-modal"
        title="巷口茶舖活動"
        subtitle="單手直達檢定、排行榜、週末市集與機緣扭蛋"
        maxWidthClass="max-w-md"
        headerIcon={
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1">
            <CraftIcon assetKey="ui_day_plaque" alt="" className="h-7 w-7" />
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-2.5">
          <button
            type="button"
            data-testid="mobile-alley-race"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setAlleyHubOpen(false);
              openRaceLobby({ isWeekendCup: false });
            }}
            className="craft-card-washi craft-press craft-focus-ring flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left"
          >
            <div className="min-w-0">
              <div className="text-base font-black text-[#4A3525]">
                {hasActiveResume ? '續打檢定・巷口拚翻桌' : '檢定公告欄・巷口拚翻桌'}
              </div>
              <div className="mt-0.5 text-xs font-bold text-[#75563E]">
                與熟客同盤競技，練手感拚名次
              </div>
            </div>
            <StampBadge tone={hasActiveResume ? 'vermilion' : 'wood'}>
              {hasActiveResume ? '進行中' : '前往'}
            </StampBadge>
          </button>

          <button
            type="button"
            data-testid="mobile-alley-leaderboard"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setAlleyHubOpen(false);
              openLeaderboardModal('season');
            }}
            className="craft-card-washi craft-press craft-focus-ring flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left"
          >
            <div className="min-w-0">
              <div className="text-base font-black text-[#4A3525]">宗門打工檢定榜</div>
              <div className="mt-0.5 text-xs font-bold text-[#75563E]">
                查看賽季名次、領取月結外觀獎勵
              </div>
            </div>
            <StampBadge tone={hasUnclaimedReward ? 'vermilion' : 'gold'}>
              {hasUnclaimedReward ? '有獎勵' : '榜單'}
            </StampBadge>
          </button>

          <button
            type="button"
            data-testid="mobile-alley-weekend-cup"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setAlleyHubOpen(false);
              openRaceLobby({ isWeekendCup: true });
            }}
            className="craft-card-washi craft-press craft-focus-ring flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left"
          >
            <div className="min-w-0">
              <div className="text-base font-black text-[#4A3525]">週末計時盃賽</div>
              <div className="mt-0.5 text-xs font-bold text-[#75563E]">
                {weekendOpen ? '本週末計時盃賽熱烈開放中！' : '每週六、週日限時開放挑戰'}
              </div>
            </div>
            <StampBadge tone={weekendOpen ? 'gold' : 'wood'}>
              {weekendOpen ? '開放中' : '公休'}
            </StampBadge>
          </button>

          {cal.isWeekend ? (
            <button
              type="button"
              data-testid="mobile-alley-market"
              onClick={() => {
                audioManager.playSfx('sfx_ui_click');
                setAlleyHubOpen(false);
                openWeekendMarket();
              }}
              className="craft-card-washi craft-press craft-focus-ring flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 border-[#B83828] px-3.5 py-2.5 text-left"
            >
              <div className="min-w-0">
                <div className="text-base font-black text-[#B83828]">巷口週末市集</div>
                <div className="mt-0.5 text-xs font-bold text-[#75563E]">
                  進入週末限定攤位、集章與故事活動
                </div>
              </div>
              <StampBadge tone="vermilion">逛市集</StampBadge>
            </button>
          ) : (
            <button
              type="button"
              data-testid="mobile-alley-codex"
              onClick={() => {
                audioManager.playSfx('sfx_ui_click');
                setAlleyHubOpen(false);
                openEventCodex();
              }}
              className="craft-card-washi craft-press craft-focus-ring flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left"
            >
              <div className="min-w-0">
                <div className="text-base font-black text-[#4A3525]">
                  市集排程與活動集章冊
                </div>
                <div className="mt-0.5 text-xs font-bold text-[#75563E] tabular-nums">
                  {nextEv
                    ? `下期預告：${nextEv.event?.title ?? '自由市集'}（還有 ${nextEv.daysUntil} 天）`
                    : '查看歷屆週末市集活動集章'}
                </div>
              </div>
              <StampBadge tone="wood">集章冊</StampBadge>
            </button>
          )}

          <button
            type="button"
            data-testid="mobile-alley-gacha"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setAlleyHubOpen(false);
              setShowGachaDressing(true, 'gacha');
            }}
            className="craft-card-washi craft-press craft-focus-ring flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left"
          >
            <div className="min-w-0">
              <div className="text-base font-black text-[#4A3525]">機緣販賣機・造型扭蛋</div>
              <div className="mt-0.5 text-xs font-bold text-[#75563E]">
                抽取波波與熟客的修仙手作造型
              </div>
            </div>
            <StampBadge tone={gachaTickets > 0 ? 'vermilion' : 'gold'}>
              {gachaTickets > 0 ? `券 ×${gachaTickets}` : '扭蛋'}
            </StampBadge>
          </button>
        </div>
      </ModalFrame>

      {/* Compact Mobile Joker Deck Bottom Sheet (Replaces bulky 3D joker shelf row on portrait) */}
      <ModalFrame
        id="mobile-joker-deck"
        open={jokerDrawerOpen}
        onClose={onCloseJokerDrawer}
        dialogTestId="mobile-joker-deck-modal"
        title={`鎮店法寶架（${jokers.length}/${maxJokerSlots}）`}
        subtitle="法寶「左加右乘」依序生效，可直接按左右鍵調整順序"
        maxWidthClass="max-w-md"
        headerIcon={
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1">
            <CraftIcon assetKey="ui_btn_recipe" alt="" className="h-7 w-7" />
          </div>
        }
      >
        {jokers.length === 0 ? (
          <div className="craft-card-washi-inset px-4 py-6 text-center">
            <p className="text-base font-black text-[#4A3525]">目前尚未裝備鎮店法寶</p>
            <p className="mt-1.5 text-sm font-bold leading-relaxed text-[#75563E]">
              打烊後前往夜市批發攤購買法寶，就能在此檢視詳細加成並隨時調整「左加右乘」排序！
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {jokers.map((jokerId, idx) => {
              const jDef = JOKERS_BY_ID[jokerId];
              if (!jDef) return null;
              return (
                <div
                  key={`${jokerId}-${idx}`}
                  data-testid={`mobile-joker-card-${idx}`}
                  className="craft-card-washi flex items-start justify-between gap-2.5 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-[#7A4E2D] px-1.5 py-0.5 text-xs font-black text-[#FFF7E8] tabular-nums">
                        #{idx + 1}
                      </span>
                      <span className="text-base font-black text-[#4A3525]">{jDef.name}</span>
                      {jDef.axes.length === 0 ? (
                        <StampBadge tone="wood">通用</StampBadge>
                      ) : (
                        jDef.axes.map((ax) => (
                          <StampBadge key={ax} tone="gold">
                            {LICENSE_AXIS_LABELS[ax]}
                          </StampBadge>
                        ))
                      )}
                    </div>
                    <p className="mt-1 text-sm font-bold leading-snug text-[#4A3525]/90">
                      {jDef.description}
                    </p>
                    {jDef.loreRelation && (
                      <p className="mt-1 text-xs font-bold leading-snug text-[#75563E]">
                        {jDef.loreRelation}
                      </p>
                    )}
                  </div>
                  {jokers.length > 1 && (
                    <div className="flex shrink-0 flex-col gap-1.5">
                      <PaperButton
                        size="sm"
                        variant="washi"
                        disabled={idx === 0}
                        onClick={() => {
                          audioManager.playSfx('sfx_ui_click');
                          audioManager.triggerHaptic(10);
                          reorderJokers(idx, idx - 1);
                        }}
                        aria-label={`將 ${jDef.name} 往前移`}
                        className="min-h-[44px] min-w-[44px] px-2.5"
                      >
                        ↑
                      </PaperButton>
                      <PaperButton
                        size="sm"
                        variant="washi"
                        disabled={idx === jokers.length - 1}
                        onClick={() => {
                          audioManager.playSfx('sfx_ui_click');
                          audioManager.triggerHaptic(10);
                          reorderJokers(idx, idx + 1);
                        }}
                        aria-label={`將 ${jDef.name} 往後移`}
                        className="min-h-[44px] min-w-[44px] px-2.5"
                      >
                        ↓
                      </PaperButton>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </ModalFrame>
    </>
  );
}
