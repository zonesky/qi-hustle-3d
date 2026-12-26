import { useEffect, useMemo, useState } from 'react';
import { audioManager } from '../../audio';
import {
  COSMETIC_ITEMS_BY_ID,
  LEADERBOARD_BAND_PLAQUES,
  LEADERBOARD_REWARDS_BY_ID,
  LEADERBOARD_TUNING,
  LEADERBOARD_WORLDVIEW_COPY,
  getCosmeticThumbPath,
  getLeaderboardRewardDef,
} from '../../data';
import {
  LocalLeaderboardService,
  computeDisplayRankStats,
  currentSeasonId,
  detectClockRollback,
  formatSeasonLabel,
  getCalendarState,
  getNow,
} from '../../engine';
import { getOwnedLeaderboardRewardIds } from '../../store/slices/leaderboardSlice';
import { useGameStore } from '../../store/useGameStore';
import type { BoardRow, BoardSnapshot, DifficultyBand } from '../../types/leaderboard';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

const BAND_ORDER: readonly DifficultyBand[] = ['novice', 'normal', 'expert'];

function getRowFrameStyle(row: BoardRow): { borderColor: string; backgroundColor: string } {
  const customFrame = row.frameId ? getLeaderboardRewardDef(row.frameId) : null;
  if (customFrame && customFrame.kind === 'frame') {
    return {
      borderColor: customFrame.accentHex,
      backgroundColor: customFrame.bgHex,
    };
  }
  if (row.rank === 1) {
    return { borderColor: '#C98A1C', backgroundColor: '#FFF4CC' };
  }
  if (row.rank === 2) {
    return { borderColor: '#7E8E9E', backgroundColor: '#F2F6FA' };
  }
  if (row.rank === 3) {
    return { borderColor: '#B67242', backgroundColor: '#FBEFE6' };
  }
  if (row.isSelf) {
    return { borderColor: '#C84638', backgroundColor: '#FFF1E8' };
  }
  return { borderColor: '#7A4E2D', backgroundColor: '#FFFBF2' };
}

function RankPinBadge({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <span
        aria-label="第 1 名"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[#5C3820] bg-[#F4C453] text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#5C3820]"
      >
        ★1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span
        aria-label="第 2 名"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[#5C3820] bg-[#D6E0EA] text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#5C3820]"
      >
        2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span
        aria-label="第 3 名"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[#5C3820] bg-[#E8B892] text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#5C3820]"
      >
        3
      </span>
    );
  }
  return (
    <span className="inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg border border-[#7A4E2D]/50 bg-[#EFE2CE] px-1.5 text-xs font-black text-[#5C3820] tabular-nums">
      #{rank}
    </span>
  );
}

export function LeaderboardModal() {
  const showLeaderboardModal = useGameStore((s) => s.showLeaderboardModal);
  if (!showLeaderboardModal) return null;
  return <LeaderboardModalContent />;
}

function LeaderboardModalContent() {
  const defaultTab = useGameStore((s) => s.leaderboardDefaultTab);
  const season = useGameStore((s) => s.season);
  const leaderboard = useGameStore((s) => s.leaderboard);
  const clockRevision = useGameStore((s) => s.clockRevision);

  const closeLeaderboardModal = useGameStore((s) => s.closeLeaderboardModal);
  const setLeaderboardDisplayName = useGameStore((s) => s.setLeaderboardDisplayName);
  const equipLeaderboardTitle = useGameStore((s) => s.equipLeaderboardTitle);
  const equipLeaderboardFrame = useGameStore((s) => s.equipLeaderboardFrame);
  const claimLeaderboardReward = useGameStore((s) => s.claimLeaderboardReward);
  const claimWeekendCupReward = useGameStore((s) => s.claimWeekendCupReward);

  const lockedBand: DifficultyBand = season.band ?? 'normal';
  const [selectedBand, setSelectedBand] = useState<DifficultyBand>(lockedBand);
  const [activeTab, setActiveTab] = useState<'season' | 'bestrun' | 'cup' | 'honor'>(defaultTab);
  const [snapshot, setSnapshot] = useState<BoardSnapshot | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  useEffect(() => {
    setSelectedBand(season.band ?? 'normal');
    setActiveTab(defaultTab);
    setEditingName(false);
  }, [season.band, defaultTab]);

  // Fetch BoardSnapshot strictly via LeaderboardService async interface (§3 & §6.1)
  useEffect(() => {
    if (activeTab === 'honor') return;
    let cancelled = false;
    const service = new LocalLeaderboardService({
      getState: () => useGameStore.getState().leaderboard,
      setState: () => {},
      getLockedBand: () => useGameStore.getState().season.band,
      now: () => getNow(),
    });
    if (activeTab === 'cup') {
      const cal = getCalendarState();
      void service.fetchCupBoard(cal.weekendId, selectedBand).then((snap) => {
        if (!cancelled) setSnapshot(snap);
      });
    } else {
      const seasonId = currentSeasonId();
      void service.fetchBoard(seasonId, selectedBand, activeTab).then((snap) => {
        if (!cancelled) setSnapshot(snap);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [selectedBand, activeTab, leaderboard, season.band, clockRevision]);

  const ownedRewardIds = useMemo(
    () => getOwnedLeaderboardRewardIds(leaderboard.claims),
    [leaderboard.claims]
  );

  const ownedTitles = useMemo(
    () =>
      Array.from(ownedRewardIds)
        .map((id) => LEADERBOARD_REWARDS_BY_ID[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d && d.kind === 'title')),
    [ownedRewardIds]
  );

  const ownedFrames = useMemo(
    () =>
      Array.from(ownedRewardIds)
        .map((id) => LEADERBOARD_REWARDS_BY_ID[id])
        .filter((d): d is NonNullable<typeof d> => Boolean(d && d.kind === 'frame')),
    [ownedRewardIds]
  );

  const unclaimedCupClaims = useMemo(
    () => (leaderboard.cupClaims ?? []).filter((c) => c.claimedAt === null),
    [leaderboard.cupClaims]
  );

  const currentSeason = useMemo(() => {
    void clockRevision;
    return currentSeasonId();
  }, [clockRevision]);

  const bandPlaque = LEADERBOARD_BAND_PLAQUES[selectedBand];
  const isClockRolledBack = detectClockRollback(season.lastSeenAt);
  const outboxCount = leaderboard.outbox.length;
  const unclaimedCount = leaderboard.claims.filter((c) => c.claimedAt === null).length;
  const selfName =
    leaderboard.profile.displayName?.trim() || LEADERBOARD_WORLDVIEW_COPY.defaultDisplayName;

  const handleSaveName = () => {
    if (setLeaderboardDisplayName(nameDraft)) {
      setEditingName(false);
    }
  };

  const modeTabs = [
    { id: 'season' as const, label: '本季總榜', assetKey: 'ui_day_plaque' },
    { id: 'bestrun' as const, label: '單局最高', assetKey: 'ui_stamp_deliver' },
    { id: 'cup' as const, label: '週末盃賽榜', assetKey: 'ui_order_clip' },
    {
      id: 'honor' as const,
      label: unclaimedCount > 0 ? `榮譽牆 (${unclaimedCount})` : '榮譽牆',
      assetKey: 'ui_btn_wardrobe',
    },
  ];

  return (
    <ModalFrame
      id="leaderboard"
      open
      onClose={() => {
        audioManager.playSfx('sfx_ui_click');
        closeLeaderboardModal();
      }}
      dialogTestId="leaderboard-modal"
      closeButtonTestId="leaderboard-close-btn"
      title={LEADERBOARD_WORLDVIEW_COPY.boardTitle}
      subtitle={`${formatSeasonLabel(currentSeason)} · ${LEADERBOARD_WORLDVIEW_COPY.boardSubtitle}`}
      maxWidthClass="max-w-2xl"
      bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
      headerIcon={
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
          <CraftIcon assetKey="ui_day_plaque" alt="街坊榜" className="h-9 w-9" />
        </div>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs font-bold text-[#5C3820]">
          <span>{LEADERBOARD_WORLDVIEW_COPY.taipeiTimezoneNotice}</span>
          <span data-testid="lb-total-players" className="shrink-0 tabular-nums">
            共 {snapshot?.totalPlayers ?? LEADERBOARD_TUNING.npcCountPerBand} 攤
          </span>
        </div>
      }
    >
      {/* 3 Hanging Wooden Band Plaques (學徒榜 / 夥計榜 / 掌櫃榜) */}
      <div
        data-testid="leaderboard-band-plaques"
        className="grid shrink-0 grid-cols-3 gap-2 border-b border-[#C89B6E]/55 bg-[#F4E6D0]/90 px-3.5 py-2.5 sm:px-5"
      >
        {BAND_ORDER.map((b) => {
          const cfg = LEADERBOARD_BAND_PLAQUES[b];
          const isSelected = selectedBand === b;
          const isLockedHere = season.band === b;
          return (
            <button
              key={b}
              type="button"
              data-testid={`lb-band-tab-${b}`}
              onClick={() => {
                audioManager.playSfx('sfx_ui_click');
                setSelectedBand(b);
              }}
              className={`craft-press craft-focus-ring flex min-h-[48px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 px-2 py-1.5 text-center ${
                isSelected
                  ? 'border-[#5C3820] bg-[#FFF9ED] shadow-[0_3px_0_#5C3820]'
                  : 'border-[#7A4E2D]/45 bg-[#EAE0CC] opacity-85 hover:opacity-100'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-black text-[#4A3525] sm:text-sm">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-[#4A3525]"
                  style={{ backgroundColor: cfg.accentHex }}
                />
                <span>{cfg.plaqueName}</span>
              </div>
              <span className="mt-0.5 text-xs font-bold text-[#75563E] tabular-nums">
                {cfg.tierHint}
                {isLockedHere ? '・本季' : ''}
              </span>
            </button>
          );
        })}
      </div>

      {/* Mode Tabs + Honest Local Notice */}
      <div className="craft-tab-strip flex shrink-0 flex-col gap-2 px-3.5 py-2 sm:px-5">
        <div
          role="tablist"
          aria-label="排行榜模式"
          className="flex flex-nowrap gap-1.5 overflow-x-auto sm:flex-wrap"
        >
          {modeTabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`lb-mode-tab-${tab.id}`}
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  setActiveTab(tab.id);
                }}
                className={`craft-tab-btn craft-focus-ring shrink-0 whitespace-nowrap px-3 py-1.5 text-xs sm:text-sm ${
                  active ? 'craft-tab-btn-active' : ''
                }`}
              >
                <CraftIcon assetKey={tab.assetKey} alt={tab.label} className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div
            data-testid="lb-honest-local-notice"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#7A4E2D]/45 bg-[#FFF6DC] px-2.5 py-1 text-xs font-bold text-[#4A3525]"
          >
            <CraftIcon assetKey="ui_clipboard" alt="榜單說明" className="h-4 w-4" />
            <span>{LEADERBOARD_WORLDVIEW_COPY.honestLocalNotice}</span>
          </div>

          {(isClockRolledBack || outboxCount > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {isClockRolledBack && (
                <StampBadge tone="vermilion">
                  <span data-testid="lb-clock-warning">
                    {LEADERBOARD_WORLDVIEW_COPY.clockRollbackNotice}
                  </span>
                </StampBadge>
              )}
              {outboxCount > 0 && (
                <StampBadge tone="gold" className="tabular-nums">
                  <span data-testid="lb-outbox-notice">有 {outboxCount} 局待同步</span>
                </StampBadge>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      {activeTab !== 'honor' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3.5 sm:p-4">
          <div className="craft-card-washi-inset mb-2 flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-3 py-1.5 text-xs font-bold text-[#75563E]">
            <span className="leading-snug">{bandPlaque.subtitle}</span>
            <span className="shrink-0 tabular-nums">
              取最佳 {LEADERBOARD_TUNING.bestRunsCount} 局 · 台北時間
            </span>
          </div>

          {/* Unclaimed Weekend Cup Rewards Banner (hoisted outside row list!) */}
          {activeTab === 'cup' && unclaimedCupClaims.length > 0 && (
            <div className="craft-order-slip craft-order-slip-ready mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs font-bold">
              <div className="flex items-center gap-1.5 text-[#4A3525]">
                <CraftIcon assetKey="ui_stamp_deliver" alt="盃賽獎勵" className="h-4 w-4" />
                <span>有已結算的週末競速盃獎勵可補領！</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {unclaimedCupClaims.map((c) => (
                  <PaperButton
                    key={`${c.weekendId}:${c.band}`}
                    size="sm"
                    variant="gold"
                    onClick={() => claimWeekendCupReward(c.weekendId, c.band)}
                    className="tabular-nums"
                  >
                    領取 {c.weekendId} 盃賽獎
                  </PaperButton>
                ))}
              </div>
            </div>
          )}

          {/* Scrollable Paper Rows */}
          <div
            data-testid="leaderboard-paper-list"
            className="craft-scroll-body min-h-0 flex-1 space-y-2 overflow-y-auto pr-1"
          >
            {(snapshot?.rows ?? []).map((row) => {
              const style = getRowFrameStyle(row);
              const isTop3 = row.rank <= 3;
              const titleDef = getLeaderboardRewardDef(row.titleId);
              const primaryScore =
                activeTab === 'bestrun' ? row.bestRunPoints : row.totalPoints;

              return (
                <div
                  key={row.playerId}
                  data-testid={row.isSelf ? 'lb-row-self' : `lb-row-${row.playerId}`}
                  style={{
                    borderColor: style.borderColor,
                    backgroundColor: style.backgroundColor,
                  }}
                  className={`craft-lazy-card relative flex items-center justify-between gap-2.5 rounded-xl border-2 px-3 shadow-[0_2px_0_rgba(92,56,32,0.35)] ${
                    isTop3 ? 'py-2.5' : 'py-2'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <RankPinBadge rank={row.rank} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-black text-[#4A3525]">
                          {row.displayName}
                        </span>
                        {row.isNpc && (
                          <StampBadge tone="wood">
                            <span data-testid="lb-npc-tag">{LEADERBOARD_WORLDVIEW_COPY.npcTag}</span>
                          </StampBadge>
                        )}
                        {row.isSelf && (
                          <StampBadge tone="vermilion">
                            <span>● {LEADERBOARD_WORLDVIEW_COPY.selfCordTag}</span>
                          </StampBadge>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs font-bold text-[#75563E]">
                        {titleDef ? (
                          <span className="truncate font-black text-[#8C522B]">
                            「{titleDef.name}」
                          </span>
                        ) : row.npcSubtitle ? (
                          <span className="truncate">{row.npcSubtitle}</span>
                        ) : (
                          <span className="truncate tabular-nums">本季 {row.runsPlayed} 局</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-base font-black text-[#4A3525]">
                      {primaryScore.toLocaleString('en-US')}
                    </div>
                    <div className="text-xs font-bold text-[#75563E]">
                      {activeTab === 'bestrun'
                        ? '單局最高分'
                        : activeTab === 'cup'
                          ? '週末盃賽分'
                          : `單局 ${row.bestRunPoints.toLocaleString('en-US')}`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pinned Self Slip OR Spectator Notice */}
          {snapshot?.selfRow ? (() => {
            const selfRankStats = computeDisplayRankStats(
              snapshot.selfRow.rank,
              snapshot.totalPlayers
            );
            return (
              <div
                data-testid="lb-self-pinned-slip"
                className="craft-order-slip craft-order-slip-ready mt-2.5 shrink-0 p-3"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <RankPinBadge rank={snapshot.selfRow.rank} />
                    <div className="min-w-0 flex-1">
                      {editingName ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            value={nameDraft}
                            maxLength={8}
                            onChange={(e) => setNameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveName();
                            }}
                            placeholder="2~8 字店名"
                            className="min-h-[44px] w-36 rounded-lg border-2 border-[#5C3820] bg-[#FFF9ED] px-2.5 py-1 text-sm font-bold text-[#4A3525]"
                          />
                          <PaperButton size="sm" variant="jade" onClick={handleSaveName}>
                            ✓ 儲存
                          </PaperButton>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-black text-[#4A3525]">
                            {selfName}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              audioManager.playSfx('sfx_ui_click');
                              setNameDraft(selfName);
                              setEditingName(true);
                            }}
                            className="craft-press craft-focus-ring inline-flex min-h-[32px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#7A4E2D]/55 bg-[#FFF9ED] px-2 py-0.5 text-xs font-black text-[#5C3820]"
                            title="修改公告欄店名"
                          >
                            <span>✎ 改名</span>
                          </button>
                        </div>
                      )}
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-bold text-[#75563E] tabular-nums">
                        <span>我的紙籤（{bandPlaque.plaqueName}）</span>
                        {selfRankStats !== null && (
                          <span data-testid="lb-self-rank-stats">
                            前 {selfRankStats.topPercent}%（勝過 {selfRankStats.beatenPercent}% 街坊）
                          </span>
                        )}
                        <span>已打 {snapshot.selfRow.runsPlayed} 局</span>
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-base font-black text-[#B83828]">
                      {(activeTab === 'bestrun'
                        ? snapshot.selfRow.bestRunPoints
                        : snapshot.selfRow.totalPoints
                      ).toLocaleString('en-US')}
                    </div>
                    <div className="text-xs font-bold text-[#75563E]">
                      {activeTab === 'bestrun'
                        ? '我的最高單局'
                        : activeTab === 'cup'
                          ? '我的盃賽最佳分'
                          : '我的本季榜分'}
                    </div>
                  </div>
                </div>
              </div>
            );
          })() : snapshot ? (
            <div
              data-testid="lb-spectator-notice"
              className="craft-card-washi-inset mt-2.5 flex shrink-0 flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-[#4A3525]"
            >
              <span className="leading-snug">
                {season.band
                  ? `本季鎖定「${LEADERBOARD_BAND_PLAQUES[season.band].plaqueName}」，目前僅旁觀${bandPlaque.plaqueName}街坊戰況。`
                  : '尚未鎖定本季檔位，選檔後即可掛上你的紅繩紙籤！'}
              </span>
              {season.band && (
                <PaperButton
                  size="sm"
                  variant="washi"
                  data-testid="lb-jump-locked-band-btn"
                  onClick={() => setSelectedBand(season.band!)}
                  className="shrink-0"
                >
                  回到{LEADERBOARD_BAND_PLAQUES[season.band].plaqueName}
                </PaperButton>
              )}
            </div>
          ) : null}
        </div>
      ) : (
        /* Honor Wall Tab (榮譽牆：歷季紙籤、補領獎勵、稱號與邊框換戴) */
        <div
          data-testid="leaderboard-honor-wall"
          className="craft-scroll-body min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3.5 sm:p-5"
        >
          {/* Equipped Title & Frame Selector */}
          <div className="craft-order-slip space-y-3 p-3.5">
            <div className="flex items-center gap-1.5 text-sm font-black text-[#5C3820]">
              <CraftIcon assetKey="ui_btn_wardrobe" alt="榮譽外觀" className="h-5 w-5" />
              <span>稱號與榜單邊框（零戰力純展示，跨季保留）</span>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-bold text-[#75563E]">已解鎖稱號：</div>
              {ownedTitles.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  <PaperButton
                    size="sm"
                    variant={leaderboard.profile.titleId === null ? 'gold' : 'washi'}
                    onClick={() => equipLeaderboardTitle(null)}
                  >
                    不佩戴
                  </PaperButton>
                  {ownedTitles.map((t) => (
                    <PaperButton
                      key={t.id}
                      size="sm"
                      variant={leaderboard.profile.titleId === t.id ? 'gold' : 'washi'}
                      onClick={() => equipLeaderboardTitle(t.id)}
                    >
                      {t.name}
                    </PaperButton>
                  ))}
                </div>
              ) : (
                <p className="text-xs font-bold text-[#75563E]">
                  領取月結算稱號後可在此隨時換戴。
                </p>
              )}
            </div>

            <div>
              <div className="mb-1.5 text-xs font-bold text-[#75563E]">已解鎖紙籤邊框：</div>
              {ownedFrames.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  <PaperButton
                    size="sm"
                    variant={leaderboard.profile.frameId === null ? 'gold' : 'washi'}
                    onClick={() => equipLeaderboardFrame(null)}
                  >
                    預設木框
                  </PaperButton>
                  {ownedFrames.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        audioManager.playSfx('sfx_ui_click');
                        equipLeaderboardFrame(f.id);
                      }}
                      style={{ borderColor: f.accentHex, backgroundColor: f.bgHex }}
                      className={`craft-press craft-focus-ring min-h-[44px] cursor-pointer rounded-xl border-2 px-3 py-1.5 text-xs font-black text-[#4A3525] ${
                        leaderboard.profile.frameId === f.id ? 'shadow-[0_3px_0_#5C3820]' : ''
                      }`}
                    >
                      {f.name}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs font-bold text-[#75563E]">
                  領取月結算邊框後可在此套用到公告欄紙籤。
                </p>
              )}
            </div>
          </div>

          {/* Historical Season Claims & Unclaimed Catch-Up */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-sm font-black text-[#5C3820]">
              <CraftIcon assetKey="ui_stamp_deliver" alt="歷季榮譽紙籤" className="h-5 w-5" />
              <span>歷季榮譽紙籤（永久保存，未領可隨時補領）</span>
            </div>

            {leaderboard.claims.length === 0 ? (
              <div className="craft-card-washi-inset p-4 text-center text-xs font-bold text-[#75563E]">
                {LEADERBOARD_WORLDVIEW_COPY.noClaimsYet}
              </div>
            ) : (
              [...leaderboard.claims]
                .sort((a, b) => b.seasonId.localeCompare(a.seasonId))
                .map((claim) => {
                  const bPlaque = LEADERBOARD_BAND_PLAQUES[claim.band];
                  const isUnclaimed = claim.claimedAt === null;
                  return (
                    <div
                      key={claim.seasonId}
                      data-testid={`lb-honor-claim-${claim.seasonId}`}
                      className="craft-card-washi p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-black text-[#4A3525] tabular-nums">
                            {formatSeasonLabel(claim.seasonId)} · {bPlaque.plaqueName}
                          </div>
                          <div className="mt-0.5 text-xs font-bold text-[#75563E] tabular-nums">
                            結算第 {claim.finalRank ?? '—'} 名 · 總榜分{' '}
                            {claim.totalPoints.toLocaleString('en-US')}（{claim.runsPlayed} 局）
                          </div>
                        </div>
                        {isUnclaimed ? (
                          <PaperButton
                            size="sm"
                            variant="gold"
                            silent
                            data-testid={`lb-honor-claim-btn-${claim.seasonId}`}
                            onClick={() => {
                              audioManager.playSfx('sfx_coin_cascade');
                              claimLeaderboardReward(claim.seasonId);
                            }}
                          >
                            ★ 補領獎勵
                          </PaperButton>
                        ) : (
                          <StampBadge tone="jade">✓ 已領取</StampBadge>
                        )}
                      </div>

                      {claim.rewardIds.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {claim.rewardIds.map((rid) => {
                            const def = LEADERBOARD_REWARDS_BY_ID[rid];
                            if (!def) return null;
                            const cos = def.cosmeticItemId
                              ? COSMETIC_ITEMS_BY_ID[def.cosmeticItemId]
                              : null;
                            return (
                              <span
                                key={rid}
                                style={{ borderColor: def.accentHex, backgroundColor: def.bgHex }}
                                className="inline-flex items-center gap-1.5 rounded-lg border-2 px-2 py-0.5 text-xs font-black text-[#4A3525]"
                              >
                                {cos && (
                                  <img
                                    src={getCosmeticThumbPath(cos.assetPath)}
                                    alt={def.name}
                                    onError={(e) => {
                                      if (e.currentTarget.src !== cos.assetPath) {
                                        e.currentTarget.src = cos.assetPath;
                                      }
                                    }}
                                    decoding="async"
                                    draggable={false}
                                    className="h-5 w-5 object-contain"
                                  />
                                )}
                                <span>{def.name}</span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
            )}
          </div>

          {/* Reserved Weekend Cup Notice */}
          <div className="craft-card-washi-inset flex items-center gap-2 px-3.5 py-2.5 text-xs font-bold text-[#75563E]">
            <CraftIcon assetKey="ui_recipe_scroll" alt="賽事公告" className="h-4 w-4" />
            <span>{LEADERBOARD_WORLDVIEW_COPY.weekendCupReservedNotice}</span>
          </div>
        </div>
      )}
    </ModalFrame>
  );
}
