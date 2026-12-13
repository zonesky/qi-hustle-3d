import type { DifficultyBand, DifficultyBandConfig } from '../types/season';
import { SEASON_TUNING } from './tuning';

export interface DifficultyTierConfig {
  tier: number;
  title: string;
  targetScoreMult: number;
  stepModifier: number;
  ticketReward: number;
  description: string;
}

export const SEASON_COPY = {
  modalTitle: '登記本月營業檔位',
  modalSubtitle: '本月只能打這一檔喔，下個月結算後可重選。',
  separatePoolNotice: '排行榜與扭蛋將依所選檔位分開計算。',
  confirmWarning: '選了本月不能換，確定要鎖定這一檔嗎？',
  recommendedStamp: '建議檔位',
  summaryClosingLines: [
    '這個月洞府房租差點繳不出來，結果還是撐過去了！',
    '上界發電實習先等等，咱們巷口茶舖生意才剛起飛。',
    '波波算完帳差點翻白眼，但靈石袋還算有份量。',
    '這個月也活下來了，下個月再一起拚翻桌！',
  ] as const,
} as const;

export const DIFFICULTY_BANDS: DifficultyBandConfig[] = [
  {
    id: 'novice',
    name: '巷口新攤',
    shortName: '新手檔',
    tierRangeLabel: `難度 ${SEASON_TUNING.bandTierRange.novice.min}–${SEASON_TUNING.bandTierRange.novice.max} 階`,
    minTier: SEASON_TUNING.bandTierRange.novice.min,
    maxTier: SEASON_TUNING.bandTierRange.novice.max,
    defaultTier: SEASON_TUNING.defaultTierByBand.novice,
    tagline: '適合剛開張暖手，先把合併跟交單練順。',
    flavorText: '波波先陪你熟悉茶舖，月底租金別太緊張。',
    lockNotice: '週末僅開輕鬆劇情，不打排位賽。',
  },
  {
    id: 'normal',
    name: '街坊老店',
    shortName: '普通檔',
    tierRangeLabel: `難度 ${SEASON_TUNING.bandTierRange.normal.min}–${SEASON_TUNING.bandTierRange.normal.max} 階`,
    minTier: SEASON_TUNING.bandTierRange.normal.min,
    maxTier: SEASON_TUNING.bandTierRange.normal.max,
    defaultTier: SEASON_TUNING.defaultTierByBand.normal,
    tagline: '完整巷口營業節奏，熟客點單有挑戰。',
    flavorText: '阿宏說這檔最剛好，業績跟獎池都很穩。',
    lockNotice: '完整開放系統與週末排位活動。',
  },
  {
    id: 'expert',
    name: '宗門指定',
    shortName: '高端檔',
    tierRangeLabel: `難度 ${SEASON_TUNING.bandTierRange.expert.min}–${SEASON_TUNING.bandTierRange.expert.max} 階`,
    minTier: SEASON_TUNING.bandTierRange.expert.min,
    maxTier: SEASON_TUNING.bandTierRange.expert.max,
    defaultTier: SEASON_TUNING.defaultTierByBand.expert,
    tagline: '高壓 6–8 階目標，拚翻桌跟榜首榮譽。',
    flavorText: '丹尼笑說敢簽這檔才算高手，別喊手軟。',
    lockNotice: '直上 6–8 階高壓試煉，爭奪宗門榜首。',
  },
];

export const DIFFICULTY_BANDS_BY_ID: Record<DifficultyBand, DifficultyBandConfig> =
  Object.fromEntries(DIFFICULTY_BANDS.map((b) => [b.id, b])) as Record<
    DifficultyBand,
    DifficultyBandConfig
  >;

export function getDifficultyBandConfig(band: DifficultyBand): DifficultyBandConfig {
  return DIFFICULTY_BANDS_BY_ID[band] ?? DIFFICULTY_BANDS_BY_ID.normal;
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
