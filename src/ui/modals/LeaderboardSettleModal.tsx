import { Award, CheckCircle2, Crown, Gift, ScrollText, Sparkles } from 'lucide-react';
import { audioManager } from '../../audio';
import {
  COSMETIC_ITEMS_BY_ID,
  LEADERBOARD_BAND_PLAQUES,
  LEADERBOARD_REWARDS_BY_ID,
  LEADERBOARD_TUNING,
  LEADERBOARD_WORLDVIEW_COPY,
} from '../../data';
import { computeDisplayRankStats, formatSeasonLabel } from '../../engine';
import { useGameStore } from '../../store/useGameStore';

const REWARD_KIND_LABELS = {
  title: '稱號牌',
  frame: '榜單邊框',
  cosmetic: '衣櫃部件',
  slip: '紀念紙籤',
} as const;

export function LeaderboardSettleModal() {
  const showModal = useGameStore((s) => s.showLeaderboardSettleModal);
  const pendingSeasonId = useGameStore((s) => s.pendingLeaderboardClaimSeasonId);
  const claims = useGameStore((s) => s.leaderboard.claims);
  const claimLeaderboardReward = useGameStore((s) => s.claimLeaderboardReward);
  const dismissLeaderboardSettleModal = useGameStore((s) => s.dismissLeaderboardSettleModal);

  if (!showModal || !pendingSeasonId) return null;

  const claim = claims.find((c) => c.seasonId === pendingSeasonId);
  if (!claim) return null;

  const bandPlaque = LEADERBOARD_BAND_PLAQUES[claim.band];
  const tierConfig = LEADERBOARD_TUNING.rewardTiers.find((t) => t.id === claim.tierId);
  const isClaimed = claim.claimedAt !== null;
  const displayStats = computeDisplayRankStats(claim.finalRank, claim.totalPlayers);

  return (
    <div
      data-testid="leaderboard-settle-modal"
      className="fixed inset-0 z-45 flex items-center justify-center bg-[#362519]/60 p-3 backdrop-blur-[2px] sm:p-5"
    >
      <div
        style={{ maxHeight: 'calc(90dvh / var(--ui-scale))' }}
        className="ui-modal-scale flex w-full max-w-md flex-col overflow-y-auto rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-4 text-[#4A3525] shadow-[0_10px_0_#4A3525] sm:p-6"
      >
        {/* Header Badge (Honest Local Notice: 街坊榜結算) */}
        <div className="flex flex-col items-center border-b-2 border-dashed border-[#4A3525]/30 pb-3 text-center">
          <span className="inline-flex items-center gap-1 rounded-full border-2 border-[#4A3525] bg-[#FFE0B5] px-3 py-0.5 text-xs font-black">
            <Crown className="h-3.5 w-3.5 text-[#B86A1E]" />
            <span>
              {formatSeasonLabel(claim.seasonId)} · {LEADERBOARD_WORLDVIEW_COPY.monthlySettleBadge}
            </span>
          </span>
          <h2 className="mt-1.5 flex items-center gap-1.5 text-lg font-black sm:text-xl">
            <ScrollText className="h-5 w-5 text-[#8C522B]" />
            <span>{LEADERBOARD_WORLDVIEW_COPY.monthlySettleTitle}</span>
          </h2>
          <p className="mt-0.5 text-xs font-bold text-[#6E4C32]">
            {bandPlaque.plaqueName}（{bandPlaque.tierHint}）· 以台北時間結算
          </p>
        </div>

        {/* Rank & Points Summary */}
        <div className="mt-3 grid grid-cols-2 gap-2 tabular-nums">
          <div className="rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-2.5 text-center">
            <div className="text-xs font-bold text-[#8C5E35]">街坊榜最終名次</div>
            <div data-testid="lb-settle-rank" className="mt-0.5 text-xl font-black text-[#4A3525]">
              第 {claim.finalRank ?? '—'} 名
            </div>
            {displayStats !== null && (
              <div data-testid="lb-settle-beaten" className="text-xs font-bold text-[#6E4C32]">
                勝過 {displayStats.beatenPercent}% 街坊（前 {displayStats.topPercent}%）
              </div>
            )}
          </div>
          <div className="rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-2.5 text-center">
            <div className="text-xs font-bold text-[#8C5E35]">達成級距</div>
            <div data-testid="lb-settle-tier" className="mt-0.5 text-xl font-black text-[#B86A1E]">
              {tierConfig ? tierConfig.label : '再接再厲'}
            </div>
            <div className="text-xs font-bold text-[#6E4C32]">
              {claim.totalPoints.toLocaleString('en-US')} 分 · {claim.runsPlayed} 局
            </div>
          </div>
        </div>

        {/* Reward Tier Explanation & Physical Preview Cards */}
        <div className="mt-3 rounded-2xl border-2 border-[#4A3525]/35 bg-[#FFF3C4]/65 p-3">
          <div className="mb-2 flex items-center justify-between text-xs font-black text-[#8C522B]">
            <span className="flex items-center gap-1">
              <Gift className="h-4 w-4 shrink-0" />
              <span>本月零戰力榮譽獎勵</span>
            </span>
            {tierConfig && (
              <span className="rounded-md border border-[#4A3525]/35 bg-[#FFF8EE] px-1.5 py-0.5 text-xs font-bold">
                條件：{tierConfig.conditionText}
              </span>
            )}
          </div>

          {claim.rewardIds.length > 0 ? (
            <div className="space-y-2">
              {claim.rewardIds.map((rid) => {
                const def = LEADERBOARD_REWARDS_BY_ID[rid];
                if (!def) return null;
                const cos = def.cosmeticItemId ? COSMETIC_ITEMS_BY_ID[def.cosmeticItemId] : null;
                return (
                  <div
                    key={rid}
                    data-testid={`lb-settle-reward-${rid}`}
                    style={{ borderColor: def.accentHex, backgroundColor: def.bgHex }}
                    className="flex items-center gap-2.5 rounded-xl border-2 p-2 shadow-[0_2px_0_rgba(74,53,37,0.3)]"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[#4A3525] bg-[#FFF8EE]">
                      {cos ? (
                        <img src={cos.assetPath} alt={def.name} className="h-9 w-9 object-contain" />
                      ) : def.kind === 'title' ? (
                        <Award className="h-5 w-5 text-[#B86A1E]" />
                      ) : def.kind === 'frame' ? (
                        <span
                          className="h-6 w-6 rounded-md border-[3px]"
                          style={{ borderColor: def.accentHex, backgroundColor: def.bgHex }}
                        />
                      ) : (
                        <Sparkles className="h-5 w-5 text-[#8C522B]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-black text-[#4A3525]">
                          {def.name}
                        </span>
                        <span className="shrink-0 rounded-md border border-[#4A3525]/35 bg-[#FFF8EE] px-1.5 py-0.5 text-xs font-bold text-[#6E4C32]">
                          {REWARD_KIND_LABELS[def.kind]}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-bold leading-snug text-[#6E4C32]">
                        {def.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs font-bold text-[#6E4C32]">
              上季完成局數未滿 3 局，新賽季多開張幾局就能拿紀念紙籤喔！
            </p>
          )}
        </div>

        {/* Action Buttons */}
        <div className="mt-4 flex flex-col gap-2">
          {claim.rewardIds.length > 0 && !isClaimed ? (
            <button
              type="button"
              data-testid="lb-claim-reward-btn"
              onClick={() => {
                audioManager.playSfx('sfx_coin_cascade');
                claimLeaderboardReward(claim.seasonId);
              }}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-[#4A3525] bg-[#F4B942] py-3 text-base font-black text-[#4A3525] shadow-[0_4px_0_#4A3525] transition-transform hover:scale-[1.01] active:translate-y-0.5"
            >
              <Gift className="h-5 w-5" />
              <span>收進衣櫃與榮譽牆</span>
            </button>
          ) : (
            <div
              data-testid="lb-claimed-badge"
              className="flex items-center justify-center gap-1.5 rounded-2xl border-2 border-[#4E8A56] bg-[#E9F5E3] py-2 text-sm font-black text-[#3B6E41]"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>已妥善收進衣櫃與榮譽牆</span>
            </div>
          )}

          <button
            type="button"
            data-testid="lb-settle-close-btn"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              dismissLeaderboardSettleModal();
            }}
            className="w-full cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] py-2.5 text-sm font-black text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:scale-[1.01] active:translate-y-0.5"
          >
            收好結算紙籤
          </button>
        </div>
      </div>
    </div>
  );
}
