import type {
  BracketFeatureFlags,
  DifficultyBracketConfig,
  DifficultyBracketId,
} from '../types/board';

export interface DifficultyTierConfig {
  tier: number;
  title: string;
  targetScoreMult: number;
  stepModifier: number;
  ticketReward: number;
  description: string;
}

export const DEFAULT_LEGACY_BRACKET_ID: DifficultyBracketId = 'normal';

export const DIFFICULTY_BRACKETS: DifficultyBracketConfig[] = [
  {
    id: 'novice',
    name: '凡人試喝檔',
    shortName: '試喝檔',
    badgeLabel: '新手入門 · 階級 1–2',
    minTier: 1,
    maxTier: 2,
    defaultTier: 1,
    description: '只開合併、三槽交單、回收與蜘蛛網；冰不擴散、無急單與小託付。',
    flavorText: '波波帶你暖手試喝，先把基本功練穩不怕房東催租。',
    featurePills: ['核心循環', '冰不擴散', '無急單／小託付', '教學執照無代價'],
    features: {
      iceSpreadEnabled: false,
      rushOrdersEnabled: false,
      bountyErrandsEnabled: false,
      fixedNoCostTutorialLicense: true,
      highTierPressure: false,
    },
  },
  {
    id: 'normal',
    name: '巷口老主顧檔',
    shortName: '老主顧檔',
    badgeLabel: '標準營業 · 階級 3–5',
    minTier: 3,
    maxTier: 5,
    defaultTier: 3,
    description: '全開現行系統，含執照抽牌、急單、小託付與冰塊擴散。',
    flavorText: '阿宏說熟客最愛催單加料，這才是正港巷口打工味。',
    featurePills: ['全開現行系統', '執照抽牌', '急單與小託付', '冰塊倒數擴散'],
    features: {
      iceSpreadEnabled: true,
      rushOrdersEnabled: true,
      bountyErrandsEnabled: true,
      fixedNoCostTutorialLicense: false,
      highTierPressure: false,
    },
  },
  {
    id: 'elite',
    name: '飛升大掌櫃檔',
    shortName: '大掌櫃檔',
    badgeLabel: '高壓試煉 · 階級 6–8',
    minTier: 6,
    maxTier: 8,
    defaultTier: 6,
    description: '全開系統並鎖定階級 6–8 高壓目標，拚翻桌與榜首榮譽。',
    flavorText: '雷劫打烊也要準時出餐，敢簽這檔就別喊手軟。',
    featurePills: ['全開高壓', '階級 6–8', '高倍率目標', '榜首榮譽'],
    features: {
      iceSpreadEnabled: true,
      rushOrdersEnabled: true,
      bountyErrandsEnabled: true,
      fixedNoCostTutorialLicense: false,
      highTierPressure: true,
    },
  },
];

export const DIFFICULTY_BRACKETS_BY_ID: Record<DifficultyBracketId, DifficultyBracketConfig> =
  Object.fromEntries(DIFFICULTY_BRACKETS.map((b) => [b.id, b])) as Record<
    DifficultyBracketId,
    DifficultyBracketConfig
  >;

export function getDifficultyBracket(bracketId: DifficultyBracketId): DifficultyBracketConfig {
  return DIFFICULTY_BRACKETS_BY_ID[bracketId] ?? DIFFICULTY_BRACKETS_BY_ID.normal;
}

export function getBracketFeatureFlags(bracketId: DifficultyBracketId): BracketFeatureFlags {
  return getDifficultyBracket(bracketId).features;
}

export function getBracketForTier(tier: number): DifficultyBracketConfig {
  const clamped = Math.min(8, Math.max(1, Math.floor(tier)));
  const found = DIFFICULTY_BRACKETS.find((b) => clamped >= b.minTier && clamped <= b.maxTier);
  return found ?? DIFFICULTY_BRACKETS_BY_ID.normal;
}

export const DIFFICULTY_TIERS: DifficultyTierConfig[] = [
  {
    tier: 1,
    title: '凡人試喝',
    targetScoreMult: 1.0,
    stepModifier: 0,
    ticketReward: 1,
    description: '標準巷口營業難度，適合暖手練功。',
  },
  {
    tier: 2,
    title: '巷口老主顧',
    targetScoreMult: 1.15,
    stepModifier: 0,
    ticketReward: 1,
    description: '熟客點單變刁鑽，目標業績小幅提升。',
  },
  {
    tier: 3,
    title: '尖峰爆單潮',
    targetScoreMult: 1.3,
    stepModifier: -1,
    ticketReward: 2,
    description: '外送單湧入，每關步數 -1，目標提升 30%。',
  },
  {
    tier: 4,
    title: '靈脈亂流期',
    targetScoreMult: 1.5,
    stepModifier: -1,
    ticketReward: 2,
    description: '靈氣波動加劇，目標提升 50%，步數 -1。',
  },
  {
    tier: 5,
    title: '修仙奧客團',
    targetScoreMult: 1.7,
    stepModifier: -2,
    ticketReward: 3,
    description: '奧客上門踢館，目標 1.7 倍，步數 -2。',
  },
  {
    tier: 6,
    title: '夜市大亂鬥',
    targetScoreMult: 1.9,
    stepModifier: -2,
    ticketReward: 3,
    description: '全巷口拚翻桌率，目標 1.9 倍，步數 -2。',
  },
  {
    tier: 7,
    title: '天劫趕工夜',
    targetScoreMult: 2.15,
    stepModifier: -3,
    ticketReward: 4,
    description: '雷雨交加也要準時出餐，目標 2.15 倍，步數 -3。',
  },
  {
    tier: 8,
    title: '飛升大掌櫃',
    targetScoreMult: 2.4,
    stepModifier: -3,
    ticketReward: 4,
    description: '巷口傳說級試煉，目標 2.4 倍，步數 -3。',
  },
];

export function getDifficultyTier(tier: number): DifficultyTierConfig {
  const found = DIFFICULTY_TIERS.find((item) => item.tier === tier);
  if (found) return found;
  if (tier > DIFFICULTY_TIERS.length) {
    return DIFFICULTY_TIERS[DIFFICULTY_TIERS.length - 1];
  }
  return DIFFICULTY_TIERS[0];
}
