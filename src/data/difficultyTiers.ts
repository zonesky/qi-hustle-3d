export interface DifficultyTierConfig {
  tier: number;
  title: string;
  targetScoreMult: number;
  stepModifier: number;
  ticketReward: number;
  description: string;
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
