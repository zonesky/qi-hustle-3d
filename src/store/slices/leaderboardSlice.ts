import {
  COSMETIC_ITEMS_BY_ID,
  LEADERBOARD_REWARDS_BY_ID,
  LEADERBOARD_TUNING,
  SEASON_TUNING,
} from '../../data';
import {
  LocalLeaderboardService,
  currentSeasonId,
  getNow,
  markClaimRewarded,
  settleCupRewardsIfNeeded,
  settleLeaderboardSeasonsIfNeeded,
} from '../../engine';
import type { DifficultyBand, RunRecord, SeasonId, SeasonRewardClaim } from '../../types/leaderboard';
import {
  type GameSliceCreator,
  type GameStoreState,
  buildMetaRetentionFromState,
  saveMetaRetention,
} from '../storeHelpers';

export type LeaderboardSlice = Pick<
  GameStoreState,
  | 'openLeaderboardModal'
  | 'closeLeaderboardModal'
  | 'setLeaderboardDisplayName'
  | 'equipLeaderboardTitle'
  | 'equipLeaderboardFrame'
  | 'settleLeaderboardIfNeeded'
  | 'claimLeaderboardReward'
  | 'dismissLeaderboardSettleModal'
  | 'flushLeaderboardOutbox'
  | 'debugInjectPreviousSeasonLeaderboard'
>;

function computePreviousSeasonId(seasonId: SeasonId): SeasonId {
  const m = /^(\d{4})-(\d{2})$/.exec(seasonId);
  if (!m) return '2026-11';
  let year = Number(m[1]);
  let month = Number(m[2]) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getOwnedLeaderboardRewardIds(claims: readonly SeasonRewardClaim[]): Set<string> {
  const owned = new Set<string>();
  for (const c of claims) {
    if (c.claimedAt !== null) {
      for (const id of c.rewardIds) {
        owned.add(id);
      }
    }
  }
  return owned;
}

export const createLeaderboardSlice: GameSliceCreator<LeaderboardSlice> = (set, get) => {
  const createService = () =>
    new LocalLeaderboardService({
      getState: () => get().leaderboard,
      setState: (next) => {
        set({ leaderboard: next });
        saveMetaRetention(buildMetaRetentionFromState(get(), { leaderboard: next }));
      },
      getLockedBand: () => get().season.band,
      now: () => getNow(),
    });

  return {
    openLeaderboardModal: (defaultTab = 'season') => {
      // Trigger monthly settlement check, Monday+ cup settlement (B4), and non-blocking outbox flush
      get().settleLeaderboardIfNeeded();
      const cur = get();
      const cupSettle = settleCupRewardsIfNeeded({ state: cur.leaderboard, now: getNow() });
      if (cupSettle.nextState !== cur.leaderboard) {
        set({ leaderboard: cupSettle.nextState });
        saveMetaRetention(buildMetaRetentionFromState(get(), { leaderboard: cupSettle.nextState }));
      }
      void get().flushLeaderboardOutbox();
      set({
        showLeaderboardModal: true,
        leaderboardDefaultTab: defaultTab,
      });
    },

    closeLeaderboardModal: () => {
      set({ showLeaderboardModal: false });
    },

    setLeaderboardDisplayName: (rawName: string) => {
      const trimmed = rawName.trim();
      if (trimmed.length < 2 || trimmed.length > 8) {
        set({ lastActionToast: '店名需為 2 到 8 個字喔！' });
        return false;
      }
      const cur = get();
      const nextLb = {
        ...cur.leaderboard,
        profile: {
          ...cur.leaderboard.profile,
          displayName: trimmed,
        },
      };
      set({
        leaderboard: nextLb,
        lastActionToast: `公告欄店名已更新為「${trimmed}」`,
      });
      saveMetaRetention(buildMetaRetentionFromState(get(), { leaderboard: nextLb }));
      return true;
    },

    equipLeaderboardTitle: (titleId: string | null) => {
      const cur = get();
      if (titleId !== null) {
        const owned = getOwnedLeaderboardRewardIds(cur.leaderboard.claims);
        const def = LEADERBOARD_REWARDS_BY_ID[titleId];
        if (!def || def.kind !== 'title' || !owned.has(titleId)) {
          return false;
        }
      }
      const nextLb = {
        ...cur.leaderboard,
        profile: {
          ...cur.leaderboard.profile,
          titleId,
        },
      };
      set({
        leaderboard: nextLb,
        lastActionToast: titleId
          ? `已佩戴稱號「${LEADERBOARD_REWARDS_BY_ID[titleId]?.name ?? ''}」`
          : '已卸下稱號',
      });
      saveMetaRetention(buildMetaRetentionFromState(get(), { leaderboard: nextLb }));
      return true;
    },

    equipLeaderboardFrame: (frameId: string | null) => {
      const cur = get();
      if (frameId !== null) {
        const owned = getOwnedLeaderboardRewardIds(cur.leaderboard.claims);
        const def = LEADERBOARD_REWARDS_BY_ID[frameId];
        if (!def || def.kind !== 'frame' || !owned.has(frameId)) {
          return false;
        }
      }
      const nextLb = {
        ...cur.leaderboard,
        profile: {
          ...cur.leaderboard.profile,
          frameId,
        },
      };
      set({
        leaderboard: nextLb,
        lastActionToast: frameId
          ? `已換上邊框「${LEADERBOARD_REWARDS_BY_ID[frameId]?.name ?? ''}」`
          : '已恢復預設紙籤邊框',
      });
      saveMetaRetention(buildMetaRetentionFromState(get(), { leaderboard: nextLb }));
      return true;
    },

    settleLeaderboardIfNeeded: (now) => {
      const cur = get();
      const res = settleLeaderboardSeasonsIfNeeded({
        state: cur.leaderboard,
        now: now ?? getNow(),
      });
      if (res.nextState === cur.leaderboard && res.newlySettledClaims.length === 0) {
        return [];
      }
      const latestClaim =
        res.newlySettledClaims.length > 0
          ? res.newlySettledClaims[res.newlySettledClaims.length - 1]
          : null;
      const shouldOpenModalNow = Boolean(latestClaim && !cur.showSeasonSummary);
      set({
        leaderboard: res.nextState,
        ...(latestClaim
          ? {
              pendingLeaderboardClaimSeasonId: latestClaim.seasonId,
              ...(shouldOpenModalNow ? { showLeaderboardSettleModal: true } : {}),
            }
          : {}),
      });
      saveMetaRetention(buildMetaRetentionFromState(get(), { leaderboard: res.nextState }));
      return res.newlySettledClaims;
    },

    claimLeaderboardReward: (seasonId: SeasonId) => {
      const cur = get();
      const res = markClaimRewarded(cur.leaderboard, seasonId, getNow());
      if (!res.claim) return null;
      if (!res.newlyClaimed) {
        // Strictly idempotent: already claimed, never duplicate cosmetics
        return res.claim;
      }

      // Grant any lb_ wardrobe cosmetics idempotently into gacha.ownedCosmeticIds (zero currency)
      const ownedSet = new Set(cur.gacha.ownedCosmeticIds);
      const nextFirstObtained = { ...cur.gacha.firstObtainedSeason };
      let addedCosmeticCount = 0;

      for (const rewardId of res.claim.rewardIds) {
        const def = LEADERBOARD_REWARDS_BY_ID[rewardId];
        if (def?.kind === 'cosmetic' && def.cosmeticItemId && COSMETIC_ITEMS_BY_ID[def.cosmeticItemId]) {
          if (!ownedSet.has(def.cosmeticItemId)) {
            ownedSet.add(def.cosmeticItemId);
            addedCosmeticCount += 1;
          }
          if (!nextFirstObtained[def.cosmeticItemId]) {
            nextFirstObtained[def.cosmeticItemId] = seasonId;
          }
        }
      }

      const nextGacha = {
        ...cur.gacha,
        ownedCosmeticIds: Array.from(ownedSet),
        firstObtainedSeason: nextFirstObtained,
      };

      // Auto-equip title/frame only if player has none equipped yet
      let nextLb = res.nextState;
      const autoTitle =
        nextLb.profile.titleId ??
        res.claim.rewardIds.find((id) => LEADERBOARD_REWARDS_BY_ID[id]?.kind === 'title') ??
        null;
      const autoFrame =
        nextLb.profile.frameId ??
        res.claim.rewardIds.find((id) => LEADERBOARD_REWARDS_BY_ID[id]?.kind === 'frame') ??
        null;
      if (autoTitle !== nextLb.profile.titleId || autoFrame !== nextLb.profile.frameId) {
        nextLb = {
          ...nextLb,
          profile: {
            ...nextLb.profile,
            titleId: autoTitle,
            frameId: autoFrame,
          },
        };
      }

      set({
        leaderboard: nextLb,
        gacha: nextGacha,
        ownedCosmeticIds: nextGacha.ownedCosmeticIds,
        lastActionToast:
          addedCosmeticCount > 0
            ? `已領取 ${seasonId} 街坊榜獎勵，${addedCosmeticCount} 件外觀已收進衣櫃！`
            : `已領取 ${seasonId} 街坊榜稱號與紀念紙籤！`,
      });
      saveMetaRetention(
        buildMetaRetentionFromState(get(), {
          leaderboard: nextLb,
          gacha: nextGacha,
          ownedCosmeticIds: nextGacha.ownedCosmeticIds,
        })
      );
      return res.claim;
    },

    dismissLeaderboardSettleModal: () => {
      const cur = get();
      set({
        showLeaderboardSettleModal: false,
        pendingLeaderboardClaimSeasonId: null,
        ...(cur.season.band === null && !cur.showSeasonSummary ? { showSeasonSelect: true } : {}),
      });
    },

    flushLeaderboardOutbox: async () => {
      const svc = createService();
      return svc.flushOutbox();
    },

    debugInjectPreviousSeasonLeaderboard: () => {
      const cur = get();
      const now = getNow();
      const curSeason = currentSeasonId(now);
      const prevSeason = computePreviousSeasonId(curSeason);
      const band: DifficultyBand = cur.season.band ?? 'normal';
      const tier = SEASON_TUNING.defaultTierByBand[band];

      // Remove any existing settled marker / claim for prevSeason so QA can re-trigger cleanly
      const cleanedRuns = cur.leaderboard.runs.filter((r) => r.seasonId !== prevSeason);
      const cleanedClaims = cur.leaderboard.claims.filter((c) => c.seasonId !== prevSeason);
      const cleanedSettled = cur.leaderboard.settledSeasons.filter((s) => s !== prevSeason);

      const injectedRuns: RunRecord[] = [];
      for (let i = 0; i < 12; i++) {
        const dayStr = String(i + 1).padStart(2, '0');
        injectedRuns.push({
          runId: `debug-${prevSeason}-${band}-${i + 1}`,
          seasonId: prevSeason,
          band,
          tierLevel: tier,
          dayIndex: (i % 7) + 1,
          licenseId: cur.licenseId ?? 'license_shaker',
          rawScore: 3000,
          targetScore: 1200,
          cleared: true,
          ordersDelivered: 12,
          stepsUsed: 18,
          seed: `debug-seed-${i + 1}`,
          finishedAt: `${prevSeason}-${dayStr}T14:00:00+08:00`,
          appVersion: LEADERBOARD_TUNING.appVersion,
          pointsVersion: LEADERBOARD_TUNING.pointsVersion,
        });
      }

      const preSettleState = {
        ...cur.leaderboard,
        runs: [...cleanedRuns, ...injectedRuns],
        claims: cleanedClaims,
        settledSeasons: cleanedSettled,
      };
      const settled = settleLeaderboardSeasonsIfNeeded({
        state: preSettleState,
        now,
      });
      const claim = settled.newlySettledClaims[0] ?? null;

      set({
        leaderboard: settled.nextState,
        pendingLeaderboardClaimSeasonId: claim?.seasonId ?? null,
        showLeaderboardSettleModal: Boolean(claim),
        showLeaderboardModal: false,
        lastActionToast: claim
          ? `Debug：已注入 ${prevSeason} 紀錄並觸發街坊榜結算！`
          : 'Debug：無法產生上月結算',
      });
      saveMetaRetention(buildMetaRetentionFromState(get(), { leaderboard: settled.nextState }));
      return claim;
    },
  };
};
