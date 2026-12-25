import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  Clock,
  Crown,
  Edit3,
  Gift,
  Info,
  Medal,
  Pin,
  ScrollText,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { audioManager } from '../../audio';
import { useModalStack } from '../kit';
import {
  COSMETIC_ITEMS_BY_ID,
  LEADERBOARD_BAND_PLAQUES,
  LEADERBOARD_REWARDS_BY_ID,
  LEADERBOARD_TUNING,
  LEADERBOARD_WORLDVIEW_COPY,
  getLeaderboardRewardDef,
} from '../../data';
import {
  LocalLeaderboardService,
  computeDisplayRankStats,
  currentSeasonId,
  detectClockRollback,
  getCalendarState,
  formatSeasonLabel,
  getNow,
} from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { getOwnedLeaderboardRewardIds } from '../../store/slices/leaderboardSlice';
import type { BoardRow, BoardSnapshot, DifficultyBand } from '../../types/leaderboard';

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
  return { borderColor: '#4A3525', backgroundColor: '#FFFDF8' };
}

function RankPinBadge({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#F4B942] text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525]">
        <Crown className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#D6E0EA] text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525]">
        2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#E8B892] text-xs font-black text-[#4A3525] tabular-nums shadow-[0_2px_0_#4A3525]">
        3
      </span>
    );
  }
  return (
    <span className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-lg border border-[#4A3525]/40 bg-[#F5E6D3] px-1.5 text-xs font-black text-[#4A3525] tabular-nums">
      #{rank}
    </span>
  );
}

export function LeaderboardModal() {
  const showLeaderboardModal = useGameStore((s) => s.showLeaderboardModal);
  const defaultTab = useGameStore((s) => s.leaderboardDefaultTab);
  const season = useGameStore((s) => s.season);
  const leaderboard = useGameStore((s) => s.leaderboard);
  const closeLeaderboardModal = useGameStore((s) => s.closeLeaderboardModal);
  const setLeaderboardDisplayName = useGameStore((s) => s.setLeaderboardDisplayName);
  const equipLeaderboardTitle = useGameStore((s) => s.equipLeaderboardTitle);
  const equipLeaderboardFrame = useGameStore((s) => s.equipLeaderboardFrame);
  const claimLeaderboardReward = useGameStore((s) => s.claimLeaderboardReward);

  const lockedBand: DifficultyBand = season.band ?? 'normal';
  const [selectedBand, setSelectedBand] = useState<DifficultyBand>(lockedBand);
  const [activeTab, setActiveTab] = useState<'season' | 'bestrun' | 'cup' | 'honor'>(defaultTab);
  const [snapshot, setSnapshot] = useState<BoardSnapshot | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const clockRevision = useGameStore((s) => s.clockRevision);
  const claimWeekendCupReward = useGameStore((s) => s.claimWeekendCupReward);

  useEffect(() => {
    if (!showLeaderboardModal) return;
    setSelectedBand(season.band ?? 'normal');
    setActiveTab(defaultTab);
    setEditingName(false);
  }, [showLeaderboardModal, season.band, defaultTab]);

  useModalStack('leaderboard', showLeaderboardModal, closeLeaderboardModal);

  // Fetch BoardSnapshot strictly via LeaderboardService async interface (§3 & §6.1)
  useEffect(() => {
    if (!showLeaderboardModal || activeTab === 'honor') return;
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
  }, [showLeaderboardModal, selectedBand, activeTab, leaderboard, season.band, clockRevision]);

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

  if (!showLeaderboardModal) return null;

  const currentSeason = currentSeasonId();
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

  return (
    <div
      data-testid="leaderboard-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/60 p-2 backdrop-blur-[2px] sm:p-4"
    >
      {/* Wooden Notice Board Frame (巷口木製公告欄 — zero web table feel) */}
      <div
        style={{ maxHeight: 'calc(90dvh / var(--ui-scale))' }}
        className="ui-modal-scale relative flex w-full max-w-xl flex-col overflow-hidden rounded-3xl border-[4px] border-[#4A3525] bg-[#C99B68] p-2 text-[#4A3525] shadow-[0_10px_0_#4A3525] sm:p-3"
      >
        {/* Wooden Beam Header */}
        <div className="relative flex items-center justify-between gap-2 rounded-2xl border-2 border-[#4A3525] bg-[#6E4427] px-3 py-2 text-[#FFF8EE] shadow-[0_3px_0_#4A3525] sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border-2 border-[#4A3525] bg-[#F4B942] text-[#4A3525]">
              <Trophy className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-base font-black tracking-tight sm:text-lg">
                {LEADERBOARD_WORLDVIEW_COPY.boardTitle}
              </h2>
              <p className="text-xs leading-snug font-bold text-[#FFE8C8] tabular-nums">
                {formatSeasonLabel(currentSeason)} · {LEADERBOARD_WORLDVIEW_COPY.boardSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="leaderboard-close-btn"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              closeLeaderboardModal();
            }}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#FFF8EE] text-[#4A3525] shadow-[0_2px_0_#4A3525] transition-transform hover:scale-105"
            aria-label="關閉公告欄"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Parchment Cork Surface */}
        <div className="mt-2 flex min-h-0 flex-1 flex-col rounded-2xl border-2 border-[#4A3525] bg-[#FAF0DC] p-2.5 sm:p-3">
          {/* 3 Hanging Wooden Band Plaques (學徒榜 / 夥計榜 / 掌櫃榜) */}
          <div
            data-testid="leaderboard-band-plaques"
            className="grid grid-cols-3 gap-1.5 sm:gap-2"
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
                  className={`relative flex cursor-pointer flex-col items-center rounded-xl border-2 px-2 py-1.5 text-center transition-transform active:translate-y-0.5 ${
                    isSelected
                      ? 'border-[#4A3525] bg-[#FFF8EE] shadow-[0_3px_0_#4A3525]'
                      : 'border-[#4A3525]/40 bg-[#EFE0C6] opacity-85 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center gap-1 text-xs font-black sm:text-sm">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-[#4A3525]"
                      style={{ backgroundColor: cfg.accentHex }}
                    />
                    <span>{cfg.plaqueName}</span>
                  </div>
                  <span className="text-xs font-bold text-[#6E4C32] tabular-nums">
                    {cfg.tierHint}
                    {isLockedHere ? '・本季' : ''}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Paper Sub-Mode Slips + Honest Local Notice */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'season', label: '本季總榜' },
                  { id: 'bestrun', label: '單局最高' },
                  { id: 'cup', label: '週末盃賽榜' },
                  { id: 'honor', label: unclaimedCount > 0 ? `榮譽牆 (${unclaimedCount})` : '榮譽牆' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`lb-mode-tab-${tab.id}`}
                  onClick={() => {
                    audioManager.playSfx('sfx_ui_click');
                    setActiveTab(tab.id);
                  }}
                  className={`cursor-pointer rounded-xl border-2 px-2.5 py-1 text-xs font-black transition-transform ${
                    activeTab === tab.id
                      ? 'border-[#4A3525] bg-[#F4B942] text-[#4A3525] shadow-[0_2px_0_#4A3525]'
                      : 'border-[#4A3525]/35 bg-[#FFF8EE] text-[#6E4C32]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div
              data-testid="lb-honest-local-notice"
              className="inline-flex items-center gap-1 rounded-lg border border-[#4A3525]/40 bg-[#FFF3C4] px-2 py-0.5 text-xs font-bold text-[#4A3525]"
            >
              <Info className="h-3.5 w-3.5 shrink-0 text-[#8C522B]" />
              <span>{LEADERBOARD_WORLDVIEW_COPY.honestLocalNotice}</span>
            </div>
          </div>

          {/* Gentle Warning Slips (Clock Rollback / Outbox Pending) */}
          {(isClockRolledBack || outboxCount > 0) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {isClockRolledBack && (
                <div
                  data-testid="lb-clock-warning"
                  className="inline-flex items-center gap-1 rounded-xl border border-[#B84A39] bg-[#FDE8E4] px-2.5 py-1 text-xs font-bold text-[#8E2F23]"
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>{LEADERBOARD_WORLDVIEW_COPY.clockRollbackNotice}</span>
                </div>
              )}
              {outboxCount > 0 && (
                <div
                  data-testid="lb-outbox-notice"
                  className="inline-flex items-center gap-1 rounded-xl border border-[#8C522B] bg-[#FFF0D1] px-2.5 py-1 text-xs font-bold text-[#6E4427] tabular-nums"
                >
                  <ScrollText className="h-3.5 w-3.5 shrink-0" />
                  <span>有 {outboxCount} 局待同步</span>
                </div>
              )}
            </div>
          )}

          {/* Main Scrollable Notice Paper Area */}
          {activeTab !== 'honor' ? (
            <>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-xl border border-dashed border-[#4A3525]/35 bg-[#FFF8EE]/80 px-2.5 py-1 text-xs font-bold text-[#6E4C32]">
                <span className="leading-snug">{bandPlaque.subtitle}</span>
                <span className="shrink-0 tabular-nums">
                  取最佳 {LEADERBOARD_TUNING.bestRunsCount} 局 · 台北時間
                </span>
              </div>

              <div
                data-testid="leaderboard-paper-list"
                className="mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1"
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
                      className={`relative flex items-center justify-between gap-2 rounded-2xl border-2 px-2.5 shadow-[0_2px_0_rgba(74,53,37,0.35)] ${
                        isTop3 ? 'py-2.5' : 'py-1.5'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <RankPinBadge rank={row.rank} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-black text-[#4A3525] sm:text-sm">
                              {row.displayName}
                            </span>
                            {row.isNpc && (
                              <span
                                data-testid="lb-npc-tag"
                                className="shrink-0 rounded-md border border-[#4A3525]/45 bg-[#EFE0C6] px-1.5 py-0.5 text-xs leading-none font-bold text-[#6E4C32]"
                              >
                                {LEADERBOARD_WORLDVIEW_COPY.npcTag}
                              </span>
                            )}
                            {row.isSelf && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[#B83A2A] bg-[#E85D4A] px-1.5 py-0.5 text-xs leading-none font-black text-[#FFF8EE]">
                                <Pin className="h-3 w-3 shrink-0" />
                                {LEADERBOARD_WORLDVIEW_COPY.selfCordTag}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#6E4C32]">
                            {titleDef ? (
                              <span className="truncate font-black text-[#8C522B]">
                                「{titleDef.name}」
                              </span>
                            ) : row.npcSubtitle ? (
                              <span className="truncate">{row.npcSubtitle}</span>
                            ) : (
                              <span className="truncate tabular-nums">
                                本季 {row.runsPlayed} 局
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-sm font-black text-[#4A3525] sm:text-base">
                          {primaryScore.toLocaleString('en-US')}
                        </div>
                        <div className="text-xs font-bold text-[#8C5E35]">
                          {activeTab === 'cup' && (leaderboard.cupClaims ?? []).some((c) => c.claimedAt === null) && (
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[#4A3525] bg-[#FFF3C4] px-3 py-2 text-xs font-bold">
                          <span>🏆 有已結算的週末競速盃獎勵可補領！</span>
                          {(leaderboard.cupClaims ?? [])
                            .filter((c) => c.claimedAt === null)
                            .map((c) => (
                              <button
                                key={`${c.weekendId}:${c.band}`}
                                type="button"
                                onClick={() => claimWeekendCupReward(c.weekendId, c.band)}
                                className="cursor-pointer rounded-lg border border-[#4A3525] bg-[#F4B942] px-2.5 py-1 text-xs font-black text-[#4A3525]"
                              >
                                領取 {c.weekendId} 盃賽獎
                              </button>
                            ))}
                        </div>
                      )}
                      {activeTab === 'bestrun' ? '單局最高分' : activeTab === 'cup' ? '週末盃賽分' : `單局 ${row.bestRunPoints.toLocaleString('en-US')}`}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pinned Self Slip (only on locked band or bands with runs) OR Spectator Notice */}
              {snapshot?.selfRow ? (() => {
                const selfRankStats = computeDisplayRankStats(
                  snapshot.selfRow.rank,
                  snapshot.totalPlayers
                );
                return (
                <div
                  data-testid="lb-self-pinned-slip"
                  className="mt-2 rounded-2xl border-2 border-[#B83A2A] bg-[#FFF1E8] p-2.5 shadow-[0_3px_0_#4A3525]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <RankPinBadge rank={snapshot.selfRow.rank} />
                      <div className="min-w-0 flex-1">
                        {editingName ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={nameDraft}
                              maxLength={8}
                              onChange={(e) => setNameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveName();
                              }}
                              placeholder="2~8 字店名"
                              className="w-32 rounded-lg border-2 border-[#4A3525] bg-[#FFF8EE] px-2 py-0.5 text-xs font-bold text-[#4A3525]"
                            />
                            <button
                              type="button"
                              onClick={handleSaveName}
                              className="inline-flex cursor-pointer items-center rounded-lg border border-[#4A3525] bg-[#8CD790] px-2 py-0.5 text-xs font-black text-[#4A3525]"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-black text-[#4A3525] sm:text-sm">
                              {selfName}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setNameDraft(selfName);
                                setEditingName(true);
                              }}
                              className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-md border border-[#4A3525]/35 bg-[#FFF8EE] px-1.5 py-0.5 text-xs font-bold text-[#6E4C32]"
                              title="修改公告欄店名"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>改名</span>
                            </button>
                          </div>
                        )}
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-bold text-[#8C522B] tabular-nums">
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
                      <div className="text-sm font-black text-[#B83A2A] sm:text-base">
                        {(activeTab === 'bestrun'
                          ? snapshot.selfRow.bestRunPoints
                          : snapshot.selfRow.totalPoints
                        ).toLocaleString('en-US')}
                      </div>
                      <div className="text-xs font-bold text-[#6E4C32]">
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
                  className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-dashed border-[#4A3525]/55 bg-[#EFE0C6] px-3 py-2 text-xs font-bold text-[#4A3525]"
                >
                  <span className="leading-snug">
                    {season.band
                      ? `本季鎖定「${LEADERBOARD_BAND_PLAQUES[season.band].plaqueName}」，目前僅旁觀${bandPlaque.plaqueName}街坊戰況。`
                      : `尚未鎖定本季檔位，選檔後即可掛上你的紅繩紙籤！`}
                  </span>
                  {season.band && (
                    <button
                      type="button"
                      data-testid="lb-jump-locked-band-btn"
                      onClick={() => {
                        audioManager.playSfx('sfx_ui_click');
                        setSelectedBand(season.band!);
                      }}
                      className="shrink-0 cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#FFF8EE] px-2.5 py-1 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525] transition-transform active:translate-y-0.5"
                    >
                      回到{LEADERBOARD_BAND_PLAQUES[season.band].plaqueName}
                    </button>
                  )}
                </div>
              ) : null}
            </>
          ) : (
            /* Honor Wall Tab (榮譽牆：歷季紙籤、補領獎勵、稱號與邊框換戴) */
            <div
              data-testid="leaderboard-honor-wall"
              className="mt-2 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1"
            >
              {/* Equipped Title & Frame Selector */}
              <div className="rounded-2xl border-2 border-[#4A3525]/40 bg-[#FFF8EE] p-3">
                <div className="flex items-center gap-1.5 text-xs font-black text-[#8C522B]">
                  <Award className="h-4 w-4 shrink-0" />
                  <span>稱號與榜單邊框（零戰力純展示，跨季保留）</span>
                </div>
                <div className="mt-2 space-y-2">
                  <div>
                    <div className="mb-1 text-xs font-bold text-[#6E4C32]">已解鎖稱號：</div>
                    {ownedTitles.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => equipLeaderboardTitle(null)}
                          className={`cursor-pointer rounded-xl border px-2.5 py-1 text-xs font-bold ${
                            leaderboard.profile.titleId === null
                              ? 'border-[#4A3525] bg-[#F4B942] font-black'
                              : 'border-[#4A3525]/35 bg-[#F5E6D3]'
                          }`}
                        >
                          不佩戴
                        </button>
                        {ownedTitles.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => equipLeaderboardTitle(t.id)}
                            className={`cursor-pointer rounded-xl border-2 px-2.5 py-1 text-xs font-black ${
                              leaderboard.profile.titleId === t.id
                                ? 'border-[#4A3525] bg-[#F4B942] shadow-[0_2px_0_#4A3525]'
                                : 'border-[#4A3525]/35 bg-[#FFF8EE]'
                            }`}
                          >
                            {t.name}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#6E4C32]/85">領取月結算稱號後可在此隨時換戴。</p>
                    )}
                  </div>

                  <div>
                    <div className="mb-1 text-xs font-bold text-[#6E4C32]">已解鎖紙籤邊框：</div>
                    {ownedFrames.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => equipLeaderboardFrame(null)}
                          className={`cursor-pointer rounded-xl border px-2.5 py-1 text-xs font-bold ${
                            leaderboard.profile.frameId === null
                              ? 'border-[#4A3525] bg-[#F4B942] font-black'
                              : 'border-[#4A3525]/35 bg-[#F5E6D3]'
                          }`}
                        >
                          預設木框
                        </button>
                        {ownedFrames.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => equipLeaderboardFrame(f.id)}
                            style={{ borderColor: f.accentHex, backgroundColor: f.bgHex }}
                            className={`cursor-pointer rounded-xl border-2 px-2.5 py-1 text-xs font-black text-[#4A3525] ${
                              leaderboard.profile.frameId === f.id ? 'shadow-[0_2px_0_#4A3525]' : ''
                            }`}
                          >
                            {f.name}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#6E4C32]/85">領取月結算邊框後可在此套用到公告欄紙籤。</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Historical Season Claims & Unclaimed Catch-Up */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-black text-[#8C522B]">
                  <span className="flex items-center gap-1">
                    <Medal className="h-4 w-4 shrink-0" />
                    歷季榮譽紙籤（永久保存，未領可隨時補領）
                  </span>
                </div>

                {leaderboard.claims.length === 0 ? (
                  <div className="rounded-2xl border-2 border-dashed border-[#4A3525]/35 bg-[#FFF8EE]/80 p-4 text-center text-xs font-bold text-[#6E4C32]">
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
                          className="rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE] p-3 shadow-[0_3px_0_#4A3525]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="text-sm font-black text-[#4A3525] tabular-nums">
                                {formatSeasonLabel(claim.seasonId)} · {bPlaque.plaqueName}
                              </div>
                              <div className="text-xs font-bold text-[#6E4C32] tabular-nums">
                                結算第 {claim.finalRank ?? '—'} 名 · 總榜分{' '}
                                {claim.totalPoints.toLocaleString('en-US')}（{claim.runsPlayed} 局）
                              </div>
                            </div>
                            {isUnclaimed ? (
                              <button
                                type="button"
                                data-testid={`lb-honor-claim-btn-${claim.seasonId}`}
                                onClick={() => {
                                  audioManager.playSfx('sfx_coin_cascade');
                                  claimLeaderboardReward(claim.seasonId);
                                }}
                                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border-2 border-[#4A3525] bg-[#F4B942] px-3 py-1.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525]"
                              >
                                <Gift className="h-3.5 w-3.5" />
                                補領獎勵
                              </button>
                            ) : (
                              <span className="shrink-0 rounded-xl border border-[#4A3525]/35 bg-[#E9F5E3] px-2.5 py-1 text-xs font-black text-[#3B6E41]">
                                已領取
                              </span>
                            )}
                          </div>

                          {claim.rewardIds.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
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
                                    className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-bold text-[#4A3525]"
                                  >
                                    {cos && (
                                      <img
                                        src={cos.assetPath}
                                        alt={def.name}
                                        className="h-4 w-4 object-contain"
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
              <div className="flex items-center gap-1.5 rounded-xl border border-dashed border-[#4A3525]/35 bg-[#F5E6D3]/80 px-3 py-2 text-xs font-bold text-[#6E4C32]">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#B86A1E]" />
                <span>{LEADERBOARD_WORLDVIEW_COPY.weekendCupReservedNotice}</span>
              </div>
            </div>
          )}

          {/* Footer Timezone Notice */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs font-bold text-[#6E4C32]">
            <span>{LEADERBOARD_WORLDVIEW_COPY.taipeiTimezoneNotice}</span>
            <span data-testid="lb-total-players" className="shrink-0 tabular-nums">
              共 {snapshot?.totalPlayers ?? LEADERBOARD_TUNING.npcCountPerBand} 攤
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
