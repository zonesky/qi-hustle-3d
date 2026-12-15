import type {
  WeekendEventDef,
  WeekendLimitedOrderTemplate,
  WeekendRewardDef,
} from '../types/weekend';

export const WEEKEND_WORLDVIEW_COPY = {
  closedPlaqueTitle: '週末公休・巷口市集',
  closedPlaqueSubtitle: '週六日茶舖公休，波波照樣在巷口擺攤交朋友！',
  timezoneNote: '活動切換一律以台北時間（UTC+8）為準',
  noFomoNotice: '所有週末活動皆採固定輪替復刻，錯過還會再來，不鎖內容不催課。',
  firstRunStampLabel: '首發紀念',
  rerunStampLabel: '復刻參與',
  freeMarketTitle: '巷口自由市集',
  freeMarketTheme: '本週末暫無主題活動，街坊照樣聚在門口補班練習兼抽常規機緣！',
  cupBoardTitle: '巷口拚翻桌・週末盃賽榜',
  seasonBoardTitle: '宗門打工檢定・賽季主榜',
  practiceNotice: '補班練習不推進主線天數、不寫入賽季主榜，每日獎勵有上限。',
  weekdayForecastTitle: '週末公休預告牌',
} as const;

export const WEEKEND_LIMITED_ORDER_TEMPLATES: WeekendLimitedOrderTemplate[] = [
  // evt_dandan_market (旦旦)
  {
    id: 'wlo_dandan_milk_tea',
    eventId: 'evt_dandan_market',
    characterId: 'dandan',
    customerId: 'cust_dandan',
    customerName: '金主旦旦',
    title: '市集特調・靈珠仙奶',
    requirements: [{ itemId: 'tea_3', count: 1 }],
    bonusChips: 110,
    preferredTopping: 'boba',
  },
  {
    id: 'wlo_dandan_vip_combo',
    eventId: 'evt_dandan_market',
    characterId: 'dandan',
    customerId: 'cust_dandan',
    customerName: '金主旦旦',
    title: '旦旦攤位・雙杯請客單',
    requirements: [
      { itemId: 'tea_2', count: 1 },
      { itemId: 'alchemy_2', count: 1 },
    ],
    bonusChips: 130,
    preferredTopping: 'iced',
  },
  // evt_mimi_tipsy_date (米米)
  {
    id: 'wlo_mimi_tipsy_brew',
    eventId: 'evt_mimi_tipsy_date',
    characterId: 'mimi',
    customerId: 'cust_mimi',
    customerName: '微醺米米',
    title: '約會限定・微醺保溫杯',
    requirements: [{ itemId: 'tea_3', count: 1 }],
    bonusChips: 115,
    preferredTopping: 'herbal',
  },
  {
    id: 'wlo_mimi_sober_tea',
    eventId: 'evt_mimi_tipsy_date',
    characterId: 'mimi',
    customerId: 'cust_mimi',
    customerName: '微醺米米',
    title: '米米攤位・醒酒仙茶',
    requirements: [
      { itemId: 'tea_2', count: 2 },
    ],
    bonusChips: 120,
    preferredTopping: 'iced',
  },
  // evt_danny_cat_patrol (丹尼)
  {
    id: 'wlo_danny_catnip_tea',
    eventId: 'evt_danny_cat_patrol',
    characterId: 'danny',
    customerId: 'cust_danny',
    customerName: '愛貓丹尼',
    title: '尋貓補給・貓薄荷靈茶',
    requirements: [{ itemId: 'alchemy_3', count: 1 }],
    bonusChips: 120,
    preferredTopping: 'herbal',
  },
  {
    id: 'wlo_danny_cat_snack',
    eventId: 'evt_danny_cat_patrol',
    characterId: 'danny',
    customerId: 'cust_danny',
    customerName: '愛貓丹尼',
    title: '丹尼攤位・主子點心組',
    requirements: [
      { itemId: 'tea_2', count: 1 },
      { itemId: 'alchemy_2', count: 1 },
    ],
    bonusChips: 125,
    preferredTopping: 'boba',
  },
  // evt_ahong_bento_rush (阿宏)
  {
    id: 'wlo_ahong_bento_tea',
    eventId: 'evt_ahong_bento_rush',
    characterId: 'ahong',
    customerId: 'cust_sword_immortal',
    customerName: '公休阿宏',
    title: '雞腿便當・解膩靈茶',
    requirements: [{ itemId: 'tea_3', count: 1 }],
    bonusChips: 115,
    preferredTopping: 'iced',
  },
  {
    id: 'wlo_ahong_overtime_combo',
    eventId: 'evt_ahong_bento_rush',
    characterId: 'ahong',
    customerId: 'cust_landlady',
    customerName: '巷口熟客',
    title: '公休檢定・回魂特調',
    requirements: [{ itemId: 'alchemy_3', count: 1 }],
    bonusChips: 125,
    preferredTopping: 'thunder',
  },
];

export const WEEKEND_LIMITED_ORDER_TEMPLATES_BY_ID: Record<string, WeekendLimitedOrderTemplate> =
  Object.fromEntries(WEEKEND_LIMITED_ORDER_TEMPLATES.map((t) => [t.id, t]));

export const WEEKEND_EVENTS: WeekendEventDef[] = [
  {
    eventId: 'evt_dandan_market',
    title: '旦旦巷口金主市集',
    theme: '旦旦包下茶舖門口擺黑卡拍賣攤，邀波波合賣靈珠仙奶！',
    characters: ['dandan', 'bobo'],
    featuredCharacterId: 'dandan',
    cup: {
      title: '金主翻桌靈石盃',
      milestone: 'score',
      stepLimit: 24,
      seedSalt: 'dandan-gold-market',
    },
    limitedOrders: ['wlo_dandan_milk_tea', 'wlo_dandan_vip_combo'],
    gachaPoolId: 'weekend_dandan',
    gossipEpisodeIds: ['ep_wk_dandan_01', 'ep_wk_dandan_02'],
    rewardTableId: 'wk_rewards_dandan',
    firstRunWeekendId: '2026-12-19',
  },
  {
    eventId: 'evt_mimi_tipsy_date',
    title: '米米微醺夜市約會',
    theme: '米米帶著保溫杯揪波波逛公休夜市，邊喝邊爆內門長老料！',
    characters: ['mimi', 'bobo'],
    featuredCharacterId: 'mimi',
    cup: {
      title: '微醺急單翻桌盃',
      milestone: 'orders',
      stepLimit: 24,
      seedSalt: 'mimi-tipsy-orders',
    },
    limitedOrders: ['wlo_mimi_tipsy_brew', 'wlo_mimi_sober_tea'],
    gachaPoolId: 'weekend_mimi',
    gossipEpisodeIds: ['ep_wk_mimi_01', 'ep_wk_mimi_02'],
    rewardTableId: 'wk_rewards_mimi',
    firstRunWeekendId: '2026-12-26',
  },
  {
    eventId: 'evt_danny_cat_patrol',
    title: '丹尼靈貓尋寶市集',
    theme: '丹尼肩上的招財靈貓鑽進市集紙箱堆，大家一起清障找主子！',
    characters: ['danny', 'bobo'],
    featuredCharacterId: 'danny',
    cup: {
      title: '靈貓清障檢定盃',
      milestone: 'clearObstacles',
      stepLimit: 24,
      seedSalt: 'danny-cat-clear',
    },
    limitedOrders: ['wlo_danny_catnip_tea', 'wlo_danny_cat_snack'],
    gachaPoolId: 'weekend_danny',
    gossipEpisodeIds: ['ep_wk_danny_01', 'ep_wk_danny_02'],
    rewardTableId: 'wk_rewards_danny',
    firstRunWeekendId: '2027-01-02',
  },
  {
    eventId: 'evt_ahong_bento_rush',
    title: '阿宏公休雞腿檢定',
    theme: '阿宏趁公休衝特大雞腿便當限時攤，順便考驗波波合成高階飲品！',
    characters: ['ahong', 'bobo'],
    featuredCharacterId: 'ahong',
    cup: {
      title: '雞腿高階調飲盃',
      milestone: 'tier',
      stepLimit: 24,
      seedSalt: 'ahong-bento-tier',
    },
    limitedOrders: ['wlo_ahong_bento_tea', 'wlo_ahong_overtime_combo'],
    gachaPoolId: 'weekend_ahong',
    gossipEpisodeIds: ['ep_wk_ahong_01', 'ep_wk_ahong_02'],
    rewardTableId: 'wk_rewards_ahong',
    firstRunWeekendId: '2027-01-09',
  },
];

export const WEEKEND_EVENTS_BY_ID: Record<string, WeekendEventDef> = Object.fromEntries(
  WEEKEND_EVENTS.map((ev) => [ev.eventId, ev])
);

export const WEEKEND_REWARDS: WeekendRewardDef[] = [
  {
    id: 'wk_order_m3',
    kind: 'gold',
    name: '市集攤主謝禮',
    description: '完成 3 筆活動限定訂單，獲得零用金幣 8 枚。',
    goldAmount: 8,
    accentHex: '#C27832',
  },
  {
    id: 'wk_order_m6',
    kind: 'tokens',
    name: '市集機緣抽獎券',
    description: '完成 6 筆活動限定訂單，獲得本檔機緣券 1 張。',
    tokenAmount: 1,
    accentHex: '#C84B31',
  },
  {
    id: 'wk_order_m10',
    kind: 'keepsake',
    name: '巷口好鄰居木牌',
    description: '完成 10 筆活動限定訂單，收藏純紀念市集木牌（零戰力）。',
    accentHex: '#8C522B',
  },
  {
    id: 'wk_cup_top3',
    kind: 'title',
    name: '巷口翻桌快手',
    description: '週末競速盃前三名紀念稱號（零戰力）。',
    accentHex: '#D97706',
  },
  {
    id: 'wk_cup_participant',
    kind: 'keepsake',
    name: '公休檢定參加章',
    description: '參加週末競速盃即可領取的紀念章（零戰力）。',
    accentHex: '#5B7A4A',
  },
];

export const WEEKEND_REWARDS_BY_ID: Record<string, WeekendRewardDef> = Object.fromEntries(
  WEEKEND_REWARDS.map((r) => [r.id, r])
);

/** Cup reward tables indexed by `WeekendEventDef.rewardTableId` (N6). */
export const WEEKEND_CUP_REWARD_TABLES: Record<
  string,
  { top3: string[]; participant: string[] }
> = {
  wk_rewards_dandan: {
    top3: ['wk_cup_top3', 'wk_cup_participant'],
    participant: ['wk_cup_participant'],
  },
  wk_rewards_mimi: {
    top3: ['wk_cup_top3', 'wk_cup_participant'],
    participant: ['wk_cup_participant'],
  },
  wk_rewards_danny: {
    top3: ['wk_cup_top3', 'wk_cup_participant'],
    participant: ['wk_cup_participant'],
  },
  wk_rewards_ahong: {
    top3: ['wk_cup_top3', 'wk_cup_participant'],
    participant: ['wk_cup_participant'],
  },
};

export const CUP_MILESTONE_LABELS: Record<
  'score' | 'tier' | 'orders' | 'clearObstacles',
  { name: string; unit: string; shortPrompt: string }
> = {
  score: { name: '靈石衝分', unit: '靈石', shortPrompt: '限步內拚最高靈石分數' },
  orders: { name: '快手交單', unit: '單', shortPrompt: '限步內完成最多顧客訂單' },
  clearObstacles: { name: '巷口清障', unit: '格', shortPrompt: '限步內清除最多蛛網與冰塊' },
  tier: { name: '高階合成', unit: '階', shortPrompt: '限步內合出最高階飲品或丹藥' },
};
