import type { SeasonRecord } from './board';
import type { CharacterLoadout } from './cosmetics';

export interface PlayerSaveDocument {
  schemaVersion: number; // 目前為 1，支援未來自動 Migration
  uid: string;
  authProvider: 'anonymous' | 'google';
  profile: {
    nickname: string;
    friendCode: string;
    customGreeting: string; // <= 25 字
    createdAt: number;
    updatedAt: number;
  };
  currencies: {
    spiritStones: number;
    achievementPoints: number;
    gachaTickets: number;
    moYuFragments: number;
  };
  progression: {
    highestClearDay: number;
    unlockedDifficultyTier: number; // 1 ~ 8
    season?: SeasonRecord | null;
    shopRenovations: Record<string, number>;
    unlockedClueIds: string[];
    unlockedRecipeIds: string[];
    unlockedStarterIds: string[];
  };
  cosmetics: {
    ownedItemIds: string[];
    loadouts: Record<string, CharacterLoadout>;
  };
  stats: {
    totalRuns: number;
    totalMerges: number;
    highestEndlessScore: number;
    pranksSent: number;
    pranksReceived: number;
  };
  activeRun: Record<string, unknown> | null; // 單局原子快照（含 prngState）
}

export interface InboxMessage {
  id: string;
  type: 'dark_cuisine_prank' | 'stall_gift' | 'system_reward';
  fromUid: string;
  fromNickname: string;
  fromLoadout: CharacterLoadout;
  payload: {
    itemId?: string;
    rewardTickets?: number;
    note?: string;
  };
  claimed: boolean;
  createdAt: number;
}

export interface CoopRoomMeta {
  hostUid: string;
  status: 'waiting' | 'playing' | 'settled';
  bossTargetScore: number;
  currentScore: number;
  createdAt: number;
}

export interface CoopPlayerState {
  nickname: string;
  contribution: number;
  lastFeverAt: number;
  loadoutSnapshot: CharacterLoadout;
  online: boolean;
}

export interface CoopDeliveryMessage {
  fromUid: string;
  toUid: string;
  itemId: string;
  level: number;
  acked: boolean;
  timestamp: number;
}
