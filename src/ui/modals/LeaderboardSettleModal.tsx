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
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

const REWARD_KIND_META = {
  title: { symbol: '★', label: '稱號牌', assetKey: 'ui_day_plaque' },
  frame: { symbol: '▣', label: '榜單邊框', assetKey: 'ui_recipe_scroll' },
  cosmetic: { symbol: '❖', label: '衣櫃部件', assetKey: 'ui_btn_wardrobe' },
  slip: { symbol: '◆', label: '紀念紙籤', assetKey: 'ui_stamp_deliver' },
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
    <ModalFrame
      id="leaderboard-settle-modal"
      open={showModal && Boolean(claim)}
      onClose={dismissLeaderboardSettleModal}
      closeLabel="收好"
      title={LEADERBOARD_WORLDVIEW_COPY.monthlySettleTitle}
      subtitle={`${bandPlaque.plaqueName}（${bandPlaque.tierHint}）· 以台北時間結算`}
      maxWidthClass="max-w-md"
      bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
      headerIcon={
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
          <CraftIcon assetKey="ui_recipe_scroll" alt="街坊榜結算" className="h-9 w-9" />
        </div>
      }
      footer={
        <div className="flex flex-col gap-2">
          {claim.rewardIds.length > 0 && !isClaimed ? (
            <PaperButton
              size="lg"
              variant="gold"
              silent
              data-testid="lb-claim-reward-btn"
              onClick={() => {
                audioManager.playSfx('sfx_coin_cascade');
                claimLeaderboardReward(claim.seasonId);
              }}
              className="w-full"
            >
              <CraftIcon assetKey="ui_btn_wardrobe" alt="領取獎勵" className="h-5 w-5" />
              <span>★ 收進衣櫃與榮譽牆</span>
            </PaperButton>
          ) : (
            <div
              data-testid="lb-claimed-badge"
              className="craft-text-label flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border-2 border-[#366C59] bg-[#DCEEE6] px-3 py-2 text-[#2F6150]"
            >
              <span aria-hidden="true">✓</span>
              <span>已妥善收進衣櫃與榮譽牆</span>
            </div>
          )}

          <PaperButton
            size="md"
            variant="washi"
            data-testid="lb-settle-close-btn"
            onClick={() => dismissLeaderboardSettleModal()}
            className="w-full"
          >
            收好結算紙籤
          </PaperButton>
        </div>
      }
    >
      <div
        data-testid="leaderboard-settle-modal"
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          {/* Season Settlement Notice Stamp */}
          <div className="flex justify-center">
            <StampBadge tone="gold" className="px-3 py-1 text-sm tabular-nums">
              <CraftIcon assetKey="ui_day_plaque" alt="街坊榜" className="h-4 w-4" />
              <span>
                ★ {formatSeasonLabel(claim.seasonId)} ·{' '}
                {LEADERBOARD_WORLDVIEW_COPY.monthlySettleBadge}
              </span>
            </StampBadge>
          </div>

          {/* Rank & Points Wooden Plaques */}
          <div className="grid grid-cols-2 gap-2.5 tabular-nums">
            <div className="craft-card-washi p-3 text-center">
              <div className="craft-text-body text-[#75563E]">街坊榜最終名次</div>
              <div
                data-testid="lb-settle-rank"
                className="craft-text-number-lg mt-1 text-[#4A3525]"
              >
                第 {claim.finalRank ?? '—'} 名
              </div>
              {displayStats !== null && (
                <div data-testid="lb-settle-beaten" className="craft-text-caption mt-1 text-[#5C3820]">
                  勝過 {displayStats.beatenPercent}% 街坊（前 {displayStats.topPercent}%）
                </div>
              )}
            </div>
            <div className="craft-card-washi p-3 text-center">
              <div className="craft-text-body text-[#75563E]">達成級距</div>
              <div
                data-testid="lb-settle-tier"
                className="craft-text-number-lg mt-1 text-[#8C522B]"
              >
                {tierConfig ? tierConfig.label : '再接再厲'}
              </div>
              <div className="craft-text-caption mt-1 text-[#5C3820]">
                <span className="craft-text-number text-[#4A3525]">
                  {claim.totalPoints.toLocaleString('en-US')}
                </span>{' '}
                分 · {claim.runsPlayed} 局
              </div>
            </div>
          </div>

          {/* Reward Tier Explanation & Physical Preview Cards */}
          <div className="craft-card-washi-inset bg-[#FFF3C4]/70 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="craft-text-label flex items-center gap-1.5 text-[#5C3820]">
                <CraftIcon assetKey="ui_btn_wardrobe" alt="榮譽獎勵" className="h-5 w-5" />
                <span>本月零戰力榮譽獎勵</span>
              </span>
              {tierConfig && (
                <StampBadge tone="wood">條件：{tierConfig.conditionText}</StampBadge>
              )}
            </div>

            {claim.rewardIds.length > 0 ? (
              <div className="space-y-2">
                {claim.rewardIds.map((rid) => {
                  const def = LEADERBOARD_REWARDS_BY_ID[rid];
                  if (!def) return null;
                  const cos = def.cosmeticItemId ? COSMETIC_ITEMS_BY_ID[def.cosmeticItemId] : null;
                  const kindMeta = REWARD_KIND_META[def.kind];
                  return (
                    <div
                      key={rid}
                      data-testid={`lb-settle-reward-${rid}`}
                      style={{ borderColor: def.accentHex, backgroundColor: def.bgHex }}
                      className="flex items-center gap-3 rounded-xl border-2 p-2.5 shadow-[0_2px_0_rgba(74,53,37,0.3)]"
                    >
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-[#5C3820] bg-[#FFF8EE] p-1">
                        {cos ? (
                          <img
                            src={cos.assetPath}
                            alt={def.name}
                            className="h-10 w-10 object-contain"
                          />
                        ) : def.kind === 'frame' ? (
                          <span
                            className="h-7 w-7 rounded-md border-[3px]"
                            style={{ borderColor: def.accentHex, backgroundColor: def.bgHex }}
                          />
                        ) : (
                          <CraftIcon
                            assetKey={kindMeta.assetKey}
                            alt={def.name}
                            className="h-8 w-8"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-base font-black text-[#4A3525]">
                            {def.name}
                          </span>
                          <StampBadge tone="wood" className="shrink-0">
                            {kindMeta.symbol} {kindMeta.label}
                          </StampBadge>
                        </div>
                        <p className="craft-text-body mt-0.5 text-[#5C3820]">{def.description}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="craft-text-body text-[#5C3820]">
                上季完成局數未滿 3 局，新賽季多開張幾局就能拿紀念紙籤喔！
              </p>
            )}
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}
