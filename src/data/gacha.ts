import type {
  CharacterLoadout,
  CharacterRigConfig,
  CosmeticItem,
  CosmeticSetConfig,
  CosmeticSlot,
} from '../types/cosmetics';

export const COSMETIC_SLOT_ORDER: CosmeticSlot[] = [
  'headgear',
  'face_acc',
  'expression',
  'outfit',
  'held_prop',
  'mount',
  'aura_back',
  'pet_follower',
];

export const COSMETIC_SLOT_LABELS: Record<CosmeticSlot, string> = {
  mount: '座駕',
  aura_back: '光環',
  outfit: '服裝',
  expression: '表情',
  face_acc: '臉部配件',
  headgear: '頭飾',
  held_prop: '手持',
  pet_follower: '靈寵',
};

/**
 * Unified cosmetic plane-to-standee size ratio shared 1:1 by BOTH 2D Wardrobe Preview
 * (`GachaDressingModal.tsx`) AND 3D Diorama Stage (`papercraftFactory.ts`).
 */
export const COSMETIC_SLOT_SIZE_RATIO: Record<CosmeticSlot, number> = {
  mount: 0.56,
  aura_back: 0.86,
  outfit: 0.62,
  expression: 0.34,
  face_acc: 0.32,
  headgear: 0.38,
  held_prop: 0.34,
  pet_follower: 0.34,
};

export const CHARACTER_DISPLAY_NAMES: Record<string, string> = {
  bobo: '波波',
  ahong: '阿宏',
  dandan: '旦旦',
  mimi: '米米',
  danny: '丹尼',
};

export const GACHA_WORLDVIEW_COPY = {
  machineName: '機緣販賣機',
  machineNotice: '機率公開，童叟無欺——修仙消費者保護協會監製',
  bandExplanation:
    '不同檔位對應不同機緣等級的機台；高端機台設於內門弟子專區，機緣較濃但營業壓力也大。',
  tokenName: '機緣券',
  shardName: '造型碎片',
  weekendClosedLabel: '公休中，週六開張',
  unselectedBandNotice: '尚未登記本季營業檔位，目前僅可瀏覽衣櫃與圖鑑。',
  insufficientTokensNotice: '本檔機緣券不足！通關每日營業或完成週末活動可獲得本檔機緣券。',
  noArbitrageNotice: '各檔機緣券、碎片與保底分開記帳，不跨檔轉移，換檔後舊檔餘額會妥善保留。',
} as const;

export const CHARACTER_RIGS: Record<string, CharacterRigConfig> = {
  bobo: {
    characterId: 'bobo',
    baseBodyAsset: '/assets/papercraft/standees/standee_bobo.webp',
    facelessBodyAsset: '/assets/papercraft/standees/standee_bobo_faceless.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 222, scale: 1.0, rotation: 0 },
      aura_back: { x: 128, y: 112, scale: 1.05, rotation: 0 },
      outfit: { x: 128, y: 150, scale: 1.0, rotation: 0 },
      expression: { x: 128, y: 96, scale: 1.0, rotation: 0 },
      face_acc: { x: 128, y: 96, scale: 1.0, rotation: 0 },
      headgear: { x: 128, y: 74, scale: 1.06, rotation: 0 },
      held_prop: { x: 170, y: 174, scale: 1.0, rotation: 0 },
      pet_follower: { x: 64, y: 206, scale: 0.92, rotation: 0 },
    },
  },
  ahong: {
    characterId: 'ahong',
    baseBodyAsset: '/assets/papercraft/standees/standee_ahong.webp',
    facelessBodyAsset: '/assets/papercraft/standees/standee_ahong_faceless.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 222, scale: 1.0, rotation: 0 },
      aura_back: { x: 128, y: 108, scale: 1.05, rotation: 0 },
      outfit: { x: 128, y: 144, scale: 1.0, rotation: 0 },
      expression: { x: 128, y: 92, scale: 0.94, rotation: 0 },
      face_acc: { x: 128, y: 92, scale: 0.94, rotation: 0 },
      headgear: { x: 128, y: 68, scale: 0.96, rotation: 0 },
      held_prop: { x: 170, y: 170, scale: 1.0, rotation: 0 },
      pet_follower: { x: 64, y: 206, scale: 0.92, rotation: 0 },
    },
  },
  dandan: {
    characterId: 'dandan',
    baseBodyAsset: '/assets/papercraft/standees/standee_dandan.webp',
    facelessBodyAsset: '/assets/papercraft/standees/standee_dandan_faceless.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 222, scale: 1.0, rotation: 0 },
      aura_back: { x: 128, y: 108, scale: 1.08, rotation: 0 },
      outfit: { x: 128, y: 140, scale: 1.0, rotation: 0 },
      expression: { x: 128, y: 88, scale: 0.92, rotation: 0 },
      face_acc: { x: 128, y: 88, scale: 0.92, rotation: 0 },
      headgear: { x: 128, y: 66, scale: 0.95, rotation: 0 },
      held_prop: { x: 172, y: 164, scale: 1.0, rotation: 0 },
      pet_follower: { x: 64, y: 206, scale: 0.92, rotation: 0 },
    },
  },
  mimi: {
    characterId: 'mimi',
    baseBodyAsset: '/assets/papercraft/standees/standee_mimi.webp',
    facelessBodyAsset: '/assets/papercraft/standees/standee_mimi_faceless.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 222, scale: 1.0, rotation: 0 },
      aura_back: { x: 128, y: 108, scale: 1.05, rotation: 0 },
      outfit: { x: 128, y: 146, scale: 1.0, rotation: 0 },
      expression: { x: 128, y: 90, scale: 0.92, rotation: 0 },
      face_acc: { x: 128, y: 90, scale: 0.92, rotation: 0 },
      headgear: { x: 128, y: 68, scale: 0.96, rotation: 0 },
      held_prop: { x: 170, y: 166, scale: 1.0, rotation: 0 },
      pet_follower: { x: 64, y: 206, scale: 0.92, rotation: 0 },
    },
  },
  danny: {
    characterId: 'danny',
    baseBodyAsset: '/assets/papercraft/standees/standee_danny.webp',
    facelessBodyAsset: '/assets/papercraft/standees/standee_danny_faceless.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 222, scale: 1.0, rotation: 0 },
      aura_back: { x: 128, y: 108, scale: 1.05, rotation: 0 },
      outfit: { x: 128, y: 140, scale: 1.0, rotation: 0 },
      expression: { x: 128, y: 93, scale: 0.94, rotation: 0 },
      face_acc: { x: 128, y: 93, scale: 0.94, rotation: 0 },
      headgear: { x: 128, y: 66, scale: 0.96, rotation: 0 },
      held_prop: { x: 170, y: 174, scale: 1.0, rotation: 0 },
      pet_follower: { x: 64, y: 206, scale: 0.92, rotation: 0 },
    },
  },
};

export const COSMETIC_ITEMS: CosmeticItem[] = [
  // === 既有 8 件（補齊 poolTags / storyCharacterId / loreEntry）===
  {
    id: 'mount_blue_white_slipper',
    name: '藍白拖飛劍',
    slot: 'mount',
    rarity: 'N',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.65 },
    anchorOffset: { y: 4 },
    physicalScale: 0.92,
    contactShadow: true,
    contactShadowOffsetY: -18,
    foregroundAssetPath: '/assets/cosmetics/mount_slipper_fg.webp',
    riderTransform: { offsetX: -4, offsetY: -18, scale: 0.92 },
    assetType: 'webp',
    assetPath: '/assets/cosmetics/mount_slipper.webp',
    setId: 'set_nightmarket_boss',
    storyCharacterId: 'ahong',
    poolTags: ['standard', 'weekend'],
    flavorText: '台味修仙必備入門座駕，防滑耐磨還可拍蟑螂。',
  },
  {
    id: 'mount_diamond_sword',
    name: '鑲鑽違停飛劍',
    slot: 'mount',
    rarity: 'SSR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.66 },
    anchorOffset: { y: 4 },
    physicalScale: 1.05,
    contactShadow: true,
    contactShadowOffsetY: -26,
    foregroundAssetPath: '/assets/cosmetics/mount_diamond_sword_fg.webp',
    riderTransform: { offsetX: 6, offsetY: -26, scale: 0.9 },
    assetType: 'webp',
    assetPath: '/assets/cosmetics/mount_diamond_sword.webp',
    storyCharacterId: 'dandan',
    poolTags: ['standard', 'weekend'],
    flavorText: '旦旦同款，違停被開單直接拿靈石貼回去。',
    ssrQuote: '不用找了，紅單拿靈石貼回去就好啦！',
    loreEntry: {
      painPoint: '巷口停車位比金丹還難搶，每天都有人被拖吊。',
      xianxiaTwist: '旦旦把飛劍貼滿水鑽，違停直接貼一疊靈石當罰單。',
      facepalm: '城管看到閃瞎雙眼，乾脆幫她指揮交通。',
      warmEnding: '她說停在茶舖門口最安心，順便請全店喝仙奶。',
    },
  },
  {
    id: 'aura_merit_halo',
    name: '功德金光圈',
    slot: 'aura_back',
    rarity: 'R',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.5 },
    physicalScale: 1.0,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/aura_merit.webp',
    storyCharacterId: 'bobo',
    poolTags: ['standard'],
    flavorText: '看起來很有修為，其實是夜市 LED 燈條改的。',
  },
  {
    id: 'face_offwork_talisman',
    name: '額頭「想下班」符咒',
    slot: 'face_acc',
    rarity: 'R',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.5 },
    anchorOffset: { y: -20 },
    physicalScale: 0.44,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/face_offwork.webp',
    setId: 'set_nightmarket_boss',
    storyCharacterId: 'ahong',
    poolTags: ['standard', 'weekend'],
    flavorText: '貼上去後奧客會自動猶豫三秒。',
  },
  {
    id: 'headgear_sprout_hood',
    name: '波波發芽頭套',
    slot: 'headgear',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.72 },
    physicalScale: 1.12,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/headgear_sprout.webp',
    storyCharacterId: 'bobo',
    poolTags: ['standard', 'weekend'],
    flavorText: '戴上後賣萌成功率直線上升。',
  },
  {
    id: 'held_chicken_bento',
    name: '靈米特大雞腿便當',
    slot: 'held_prop',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.35, y: 0.62 },
    physicalScale: 0.95,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/held_bento.webp',
    setId: 'set_nightmarket_boss',
    storyCharacterId: 'ahong',
    poolTags: ['standard', 'weekend'],
    flavorText: '阿宏的精神支柱，裡面有兩顆滷蛋。',
  },
  {
    id: 'pet_lazy_cat',
    name: '軟爛招財靈貓',
    slot: 'pet_follower',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.78 },
    physicalScale: 0.95,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/pet_cat.webp',
    storyCharacterId: 'danny',
    poolTags: ['standard', 'weekend'],
    flavorText: '丹尼的肩上常客，整天只想翻肚皮。',
  },
  {
    id: 'outfit_bobo_nightmarket',
    name: '波波夜市甜心圍裙',
    slot: 'outfit',
    rarity: 'SSR',
    compatibility: { exclusiveCharacterIds: ['bobo'] },
    renderMode: 'character_variant',
    physicalScale: 1.0,
    perCharacterAssets: {
      bobo: '/assets/cosmetics/outfit_bobo_nightmarket.webp',
    },
    replacesBaseBody: true,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/outfit_bobo_nightmarket.webp',
    storyCharacterId: 'bobo',
    poolTags: ['standard'],
    flavorText: '波波專屬套裝，直接替換素體確保零穿模。',
    ssrQuote: '波波換上夜市圍裙囉，今天也會努力搖茶！',
    loreEntry: {
      painPoint: '外門夜市租金月月漲，新攤想吸客實在太難。',
      xianxiaTwist: '波波拿宗門贈品布料自己縫出蕾絲邊靈氣圍裙。',
      facepalm: '阿宏試穿差點撐破縫線，立刻被她搶了回去。',
      warmEnding: '穿上後熟客都誇可愛，小費箱終於叮噹響。',
    },
  },

  // === 新增 16 件常駐池造型（共 24 件常駐，滿足 8 槽 >=2、4 稀有度 >=4）===
  {
    id: 'headgear_plastic_bag',
    name: '紅白條紋防雨袋',
    slot: 'headgear',
    rarity: 'N',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.78 },
    physicalScale: 1.08,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/headgear_plastic_bag.webp',
    storyCharacterId: 'bobo',
    poolTags: ['standard'],
    flavorText: '梅雨季趕外送套頭剛剛好，防水又省靈石。',
  },
  {
    id: 'face_receipt_bandaid',
    name: '靈石發票OK繃',
    slot: 'face_acc',
    rarity: 'N',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.5 },
    anchorOffset: { x: 20, y: 16 },
    physicalScale: 0.36,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/face_receipt_bandaid.webp',
    storyCharacterId: 'ahong',
    poolTags: ['standard'],
    flavorText: '沒中獎的收據貼臉上，至少能擋一下油煙。',
  },
  {
    id: 'held_boba_straw',
    name: '特粗吸珍珠靈管',
    slot: 'held_prop',
    rarity: 'N',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.44, y: 0.68 },
    physicalScale: 1.1,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/held_boba_straw.webp',
    storyCharacterId: 'bobo',
    poolTags: ['standard'],
    flavorText: '口徑大到連丹藥都能一口吸起來。',
  },
  {
    id: 'aura_steam_cloud',
    name: '煮茶白煙小雲朵',
    slot: 'aura_back',
    rarity: 'N',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.5 },
    physicalScale: 1.0,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/aura_steam_cloud.webp',
    storyCharacterId: 'ahong',
    poolTags: ['standard'],
    flavorText: '別人身後是仙氣，咱們身後是剛開鍋的茶蒸氣。',
  },
  {
    id: 'expr_deadpan_shift',
    name: '認命加班死魚眼',
    slot: 'expression',
    rarity: 'N',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    fullCanvas: true,
    physicalScale: 1.0,
    perCharacterAssets: {
      bobo: '/assets/papercraft/faces/face_bobo__expr_deadpan_shift.webp',
      ahong: '/assets/papercraft/faces/face_ahong__expr_deadpan_shift.webp',
      dandan: '/assets/papercraft/faces/face_dandan__expr_deadpan_shift.webp',
      mimi: '/assets/papercraft/faces/face_mimi__expr_deadpan_shift.webp',
      danny: '/assets/papercraft/faces/face_danny__expr_deadpan_shift.webp',
    },
    assetType: 'webp',
    assetPath: '/assets/cosmetics/expr_deadpan_shift.webp',
    storyCharacterId: 'ahong',
    poolTags: ['standard'],
    flavorText: '看透洞府房租與業績後的平靜眼神。',
  },
  {
    id: 'mount_red_stool',
    name: '巷口紅塑膠凳',
    slot: 'mount',
    rarity: 'R',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.88 },
    anchorOffset: { y: 12 },
    physicalScale: 0.62,
    contactShadow: true,
    contactShadowOffsetY: -46,
    riderTransform: { offsetX: 0, offsetY: -46, scale: 0.82 },
    assetType: 'webp',
    assetPath: '/assets/cosmetics/mount_red_stool.webp',
    setId: 'set_nightmarket_boss',
    storyCharacterId: 'dandan',
    poolTags: ['standard', 'weekend'],
    flavorText: '旦旦最愛坐這張聽八卦，疊十張還能當飛劍。',
  },
  {
    id: 'outfit_convenience_apron',
    name: '巷口特勤綠圍裙',
    slot: 'outfit',
    rarity: 'R',
    compatibility: 'universal',
    renderMode: 'character_variant',
    physicalScale: 1.0,
    perCharacterAssets: {
      bobo: '/assets/papercraft/standees/standee_bobo__outfit_convenience_apron.webp',
      ahong: '/assets/papercraft/standees/standee_ahong__outfit_convenience_apron.webp',
      dandan: '/assets/papercraft/standees/standee_dandan__outfit_convenience_apron.webp',
      mimi: '/assets/papercraft/standees/standee_mimi__outfit_convenience_apron.webp',
      danny: '/assets/papercraft/standees/standee_danny__outfit_convenience_apron.webp',
    },
    assetType: 'webp',
    assetPath: '/assets/cosmetics/outfit_convenience_apron.webp',
    storyCharacterId: 'ahong',
    loreClueId: 'clue_ascension_battery',
    poolTags: ['standard'],
    flavorText: '口袋塞滿吸管跟發票，比宗門道袍耐髒十倍。',
  },
  {
    id: 'expr_sparkle_tips',
    name: '看到小費亮晶晶眼',
    slot: 'expression',
    rarity: 'R',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    fullCanvas: true,
    physicalScale: 1.0,
    perCharacterAssets: {
      bobo: '/assets/papercraft/faces/face_bobo__expr_sparkle_tips.webp',
      ahong: '/assets/papercraft/faces/face_ahong__expr_sparkle_tips.webp',
      dandan: '/assets/papercraft/faces/face_dandan__expr_sparkle_tips.webp',
      mimi: '/assets/papercraft/faces/face_mimi__expr_sparkle_tips.webp',
      danny: '/assets/papercraft/faces/face_danny__expr_sparkle_tips.webp',
    },
    assetType: 'webp',
    assetPath: '/assets/cosmetics/expr_sparkle_tips.webp',
    storyCharacterId: 'bobo',
    poolTags: ['standard'],
    flavorText: '只要客人說不用找了，她的眼睛就會自動發光。',
  },
  {
    id: 'pet_paper_crane',
    name: '傳單折紙靈鶴',
    slot: 'pet_follower',
    rarity: 'R',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.8 },
    physicalScale: 0.92,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/pet_paper_crane.webp',
    storyCharacterId: 'mimi',
    loreClueId: 'clue_thunder_leaflet',
    poolTags: ['standard'],
    flavorText: '拿對面丹藥行的傳單折的，飛累了就幫扇風。',
  },
  {
    id: 'headgear_sword_wig',
    name: '高冷劍仙飄逸假髮',
    slot: 'headgear',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'character_variant',
    physicalScale: 1.0,
    perCharacterAssets: {
      bobo: '/assets/papercraft/standees/standee_bobo__headgear_sword_wig.webp',
      ahong: '/assets/papercraft/standees/standee_ahong__headgear_sword_wig.webp',
      dandan: '/assets/papercraft/standees/standee_dandan__headgear_sword_wig.webp',
      mimi: '/assets/papercraft/standees/standee_mimi__headgear_sword_wig.webp',
      danny: '/assets/papercraft/standees/standee_danny__headgear_sword_wig.webp',
    },
    assetType: 'webp',
    assetPath: '/assets/cosmetics/headgear_sword_wig.webp',
    storyCharacterId: 'dandan',
    loreClueId: 'clue_bald_immortal',
    poolTags: ['standard', 'weekend'],
    flavorText: '雷風吹落掛在茶舖招牌上，髮質意外柔順。',
    loreEntry: {
      painPoint: '外門偶像天天趕通告，壓力大到髮際線狂退。',
      xianxiaTwist: '一場梅雨雷風把劍仙的飄逸長髮直接吹飛。',
      facepalm: '假髮精準掛在茶舖招牌上，全巷口都看到了。',
      warmEnding: '大家很有默契假裝沒認出來，默默收進失物箱。',
    },
  },
  {
    id: 'held_mimi_thermos',
    name: '五十八度靈氣保溫杯',
    slot: 'held_prop',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.55 },
    physicalScale: 1.08,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/held_mimi_thermos.webp',
    storyCharacterId: 'mimi',
    poolTags: ['standard', 'weekend'],
    flavorText: '米米堅稱裡面裝熱茶，但打開整條巷子都微醺。',
  },
  {
    id: 'face_blackcard_shades',
    name: '靈石黑卡墨鏡',
    slot: 'face_acc',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.5 },
    physicalScale: 0.9,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/face_blackcard_shades.webp',
    storyCharacterId: 'dandan',
    poolTags: ['standard'],
    flavorText: '旦旦出門必戴，能自動過濾推銷傳單。',
  },
  {
    id: 'expr_blush_tipsy',
    name: '微醺爆料桃紅臉',
    slot: 'expression',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    fullCanvas: true,
    physicalScale: 1.0,
    perCharacterAssets: {
      bobo: '/assets/papercraft/faces/face_bobo__expr_blush_tipsy.webp',
      ahong: '/assets/papercraft/faces/face_ahong__expr_blush_tipsy.webp',
      dandan: '/assets/papercraft/faces/face_dandan__expr_blush_tipsy.webp',
      mimi: '/assets/papercraft/faces/face_mimi__expr_blush_tipsy.webp',
      danny: '/assets/papercraft/faces/face_danny__expr_blush_tipsy.webp',
    },
    assetType: 'webp',
    assetPath: '/assets/cosmetics/expr_blush_tipsy.webp',
    storyCharacterId: 'mimi',
    poolTags: ['standard'],
    flavorText: '米米喝兩口就開始講內門長老的秘密。',
  },
  {
    id: 'held_master_suitcase',
    name: '師父跑路鹽酥雞箱',
    slot: 'held_prop',
    rarity: 'SSR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.16 },
    physicalScale: 0.95,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/held_master_suitcase.webp',
    storyCharacterId: 'bobo',
    loreClueId: 'clue_master_fried_chicken',
    poolTags: ['standard'],
    flavorText: '傳說師父沒飛升，拎著這咖去夜市買鹽酥雞。',
    ssrQuote: '嗚哇！裡面竟然還有半包九層塔跟欠條！',
    loreEntry: {
      painPoint: '師父留下一堆洞府帳單就宣布閉關飛升。',
      xianxiaTwist: '包租婆靈龜卻在夜市撞見他排隊買鹽酥雞。',
      facepalm: '被城管追著跑時，這咖行李箱直接甩在巷口。',
      warmEnding: '波波打開箱子發現半張茶方，茶舖總算能開張。',
    },
  },
  {
    id: 'outfit_ahong_overtime_suit',
    name: '阿宏爆肝值班道袍',
    slot: 'outfit',
    rarity: 'SSR',
    compatibility: { exclusiveCharacterIds: ['ahong'] },
    renderMode: 'character_variant',
    physicalScale: 1.0,
    perCharacterAssets: {
      ahong: '/assets/cosmetics/outfit_ahong_overtime_suit.webp',
    },
    replacesBaseBody: true,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/outfit_ahong_overtime_suit.webp',
    storyCharacterId: 'ahong',
    loreClueId: 'clue_ascension_battery',
    poolTags: ['standard'],
    flavorText: '阿宏專屬戰袍，他靠這件撐過無數尖峰爆單夜。',
    ssrQuote: '只要準時下班吃到雞腿便當，加班也能撐住！',
    loreEntry: {
      painPoint: '外門考過煉氣三層就被抓去上界無薪發電實習。',
      xianxiaTwist: '阿宏偷偷把實習道袍改成茶舖防濺工作服。',
      facepalm: '背後還縫著「今天不加班」五個大字超顯眼。',
      warmEnding: '他說待在巷口搖茶比去上界當電池快樂多了。',
    },
  },
  {
    id: 'aura_danny_cat_galaxy',
    name: '丹尼主子踏踏星環',
    slot: 'aura_back',
    rarity: 'SSR',
    compatibility: { exclusiveCharacterIds: ['danny'] },
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.5 },
    physicalScale: 1.06,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/aura_danny_cat_galaxy.webp',
    storyCharacterId: 'danny',
    poolTags: ['standard'],
    flavorText: '丹尼專屬光環，他的肩上永遠留給靈貓踩奶。',
    ssrQuote: '抱歉，主子正在我胸口踏踏所以我不能動。',
    loreEntry: {
      painPoint: '下雨天巷口總有流浪靈貓淋成落湯雞。',
      xianxiaTwist: '丹尼一出手就用靈氣烘乾出整圈肉球星環。',
      facepalm: '原本想耍帥放電，結果滿身都是貓毛打噴嚏。',
      warmEnding: '每隻吃飽的靈貓都賴在他肩上呼嚕打瞌睡。',
    },
  },

  // === 賽季／週末精選 UP 造型（復刻後仍可得，不鎖永久）===
  {
    id: 'mount_dandan_gold_scooter',
    name: '旦旦純金改裝飛劍',
    slot: 'mount',
    rarity: 'SSR',
    compatibility: { exclusiveCharacterIds: ['dandan'] },
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.86 },
    anchorOffset: { x: 6, y: 14 },
    physicalScale: 1.15,
    contactShadow: true,
    contactShadowOffsetY: -22,
    foregroundAssetPath: '/assets/cosmetics/mount_dandan_gold_scooter_fg.webp',
    riderTransform: { offsetX: -10, offsetY: -22, scale: 0.82 },
    assetType: 'webp',
    assetPath: '/assets/cosmetics/mount_dandan_gold_scooter.webp',
    storyCharacterId: 'dandan',
    firstSeasonId: '2026-12',
    poolTags: ['season', 'weekend'],
    flavorText: '旦旦本月限定塗裝，她說停車費直接包年。',
    ssrQuote: '這台停在茶舖門口，整條街瞬間變高級啦！',
    loreEntry: {
      painPoint: '夜市巷道顛簸，普通飛劍騎久了會抖到漏茶。',
      xianxiaTwist: '旦旦直接砸重金請鍛造長老包上純金避震器。',
      facepalm: '結果太重飛不超過三尺，活像一台金色機車。',
      warmEnding: '她笑著說低空滑行剛好方便邊騎邊喝仙奶。',
    },
  },
  {
    id: 'pet_mimi_drunk_slime',
    name: '五十八度微醺靈糰',
    slot: 'pet_follower',
    rarity: 'SSR',
    compatibility: { exclusiveCharacterIds: ['mimi'] },
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.84 },
    physicalScale: 0.86,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/pet_mimi_drunk_slime.webp',
    storyCharacterId: 'mimi',
    firstSeasonId: '2026-12',
    poolTags: ['season', 'weekend'],
    flavorText: '米米調酒滴到地上長出來的，她走到哪跟到哪。',
    ssrQuote: '嘿嘿，這團不是熱茶渣，是我的特調小夥伴！',
    loreEntry: {
      painPoint: '宗門限酒令害米米只好偷偷在巷口調高粱茶。',
      xianxiaTwist: '灑出的靈氣高粱吸飽茶香竟凝成一團粉紅靈糰。',
      facepalm: '靈糰走路左搖右晃，還會對著路燈打飽嗝。',
      warmEnding: '米米給牠取名小五八，天天一起來茶舖報到。',
    },
  },
  // ===== Leaderboard Monthly Settlement Rewards (lb_ prefix, non-gacha, non-decomposable) =====
  {
    id: 'lb_headgear_novice_crown',
    name: '學徒金葉小紙冠',
    slot: 'headgear',
    rarity: 'SSR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.78 },
    anchorOffset: { y: -12 },
    physicalScale: 0.72,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/lb_headgear_novice_crown.webp',
    storyCharacterId: 'bobo',
    poolTags: ['leaderboard'],
    flavorText: '學徒榜魁首紙冠，波波說戴著煮茶特別順手。',
  },
  {
    id: 'lb_headgear_normal_crown',
    name: '翻桌王金紙冠',
    slot: 'headgear',
    rarity: 'SSR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.78 },
    anchorOffset: { y: -12 },
    physicalScale: 0.72,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/lb_headgear_normal_crown.webp',
    storyCharacterId: 'bobo',
    poolTags: ['leaderboard'],
    flavorText: '夥計榜魁首金紙冠，巷口街坊一眼認得出來。',
  },
  {
    id: 'lb_headgear_expert_crown',
    name: '高端・掌櫃金紋冠',
    slot: 'headgear',
    rarity: 'SSR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.78 },
    anchorOffset: { y: -12 },
    physicalScale: 0.72,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/lb_headgear_expert_crown.webp',
    storyCharacterId: 'bobo',
    poolTags: ['leaderboard'],
    flavorText: '掌櫃榜高端魁首冠，學貸還清有望的榮譽標記。',
  },
  {
    id: 'lb_prop_novice_shaker',
    name: '學徒紀念竹雪克杯',
    slot: 'held_prop',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.56 },
    physicalScale: 0.96,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/lb_prop_novice_shaker.webp',
    storyCharacterId: 'ahong',
    poolTags: ['leaderboard'],
    flavorText: '學徒榜前 30% 紀念杯，阿宏說搖起來很輕巧。',
  },
  {
    id: 'lb_prop_normal_shaker',
    name: '夥計紅繩雪克杯',
    slot: 'held_prop',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.56 },
    physicalScale: 0.94,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/lb_prop_normal_shaker.webp',
    storyCharacterId: 'bobo',
    poolTags: ['leaderboard'],
    flavorText: '夥計榜前 30% 紀念杯，紅繩纏著絕不手滑。',
  },
  {
    id: 'lb_prop_expert_shaker',
    name: '高端・玄鐵雪克杯',
    slot: 'held_prop',
    rarity: 'SR',
    compatibility: 'universal',
    renderMode: 'attached_prop',
    attachPoint: { x: 0.5, y: 0.56 },
    physicalScale: 0.84,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/lb_prop_expert_shaker.webp',
    storyCharacterId: 'danny',
    poolTags: ['leaderboard'],
    flavorText: '掌櫃榜高端前 30% 紀念杯，搖十次冰塊都不化。',
  },
];

export const COSMETIC_ITEMS_BY_ID: Record<string, CosmeticItem> = Object.fromEntries(
  COSMETIC_ITEMS.map((item) => [item.id, item])
);

/**
 * Resolves a lightweight 160x160 UI thumbnail path for list/codex cards so modals
 * avoid decoding dozens of 1024x1024 full-res textures simultaneously.
 */
export function getCosmeticThumbPath(assetPath: string): string {
  return assetPath.startsWith('/assets/cosmetics/')
    ? assetPath.replace('/assets/cosmetics/', '/assets/cosmetics/thumbs/')
    : assetPath;
}

/**
 * Pre-composited dual-variant standees so `outfit` + `headgear_sword_wig` stack freely
 * alongside any expression, face accessory, held prop, mount, aura, or pet with zero conflict.
 * Key format: `${characterId}::${outfitId}::${headgearId}`
 */
export const STANDEE_COMBO_ASSETS: Record<string, string> = {
  'bobo::outfit_convenience_apron::headgear_sword_wig':
    '/assets/papercraft/standees/standee_bobo__outfit_convenience_apron__headgear_sword_wig.webp',
  'bobo::outfit_bobo_nightmarket::headgear_sword_wig':
    '/assets/papercraft/standees/standee_bobo__outfit_bobo_nightmarket__headgear_sword_wig.webp',
  'ahong::outfit_convenience_apron::headgear_sword_wig':
    '/assets/papercraft/standees/standee_ahong__outfit_convenience_apron__headgear_sword_wig.webp',
  'ahong::outfit_ahong_overtime_suit::headgear_sword_wig':
    '/assets/papercraft/standees/standee_ahong__outfit_ahong_overtime_suit__headgear_sword_wig.webp',
  'dandan::outfit_convenience_apron::headgear_sword_wig':
    '/assets/papercraft/standees/standee_dandan__outfit_convenience_apron__headgear_sword_wig.webp',
  'mimi::outfit_convenience_apron::headgear_sword_wig':
    '/assets/papercraft/standees/standee_mimi__outfit_convenience_apron__headgear_sword_wig.webp',
  'danny::outfit_convenience_apron::headgear_sword_wig':
    '/assets/papercraft/standees/standee_danny__outfit_convenience_apron__headgear_sword_wig.webp',
};

export function resolveCharacterStandeeAsset(
  characterId: string,
  loadout?: CharacterLoadout
): string {
  const rig = CHARACTER_RIGS[characterId];
  const fallback = rig?.baseBodyAsset ?? '';
  if (!loadout) return fallback;

  const outfitId = loadout.equipped.outfit;
  const headgearId = loadout.equipped.headgear;
  if (outfitId && headgearId) {
    const comboKey = `${characterId}::${outfitId}::${headgearId}`;
    const comboAsset = STANDEE_COMBO_ASSETS[comboKey];
    if (comboAsset) {
      return comboAsset;
    }
  }

  if (outfitId) {
    const outfit = COSMETIC_ITEMS_BY_ID[outfitId];
    if (outfit?.renderMode === 'character_variant' && outfit.perCharacterAssets?.[characterId]) {
      return outfit.perCharacterAssets[characterId];
    }
  }

  if (headgearId) {
    const headgear = COSMETIC_ITEMS_BY_ID[headgearId];
    if (headgear?.renderMode === 'character_variant' && headgear.perCharacterAssets?.[characterId]) {
      return headgear.perCharacterAssets[characterId];
    }
  }

  const exprId = loadout.equipped.expression;
  if (exprId) {
    const expr = COSMETIC_ITEMS_BY_ID[exprId];
    if (expr?.renderMode === 'character_variant' && expr.perCharacterAssets?.[characterId]) {
      return expr.perCharacterAssets[characterId];
    }
  }

  return fallback;
}

export const COSMETIC_SETS: CosmeticSetConfig[] = [
  {
    id: 'set_nightmarket_boss',
    name: '外門夜市霸主組',
    titleReward: '巷口夜市霸主',
    description: '收齊藍白拖飛劍、想下班符咒、特大雞腿便當與紅塑膠凳，解鎖純展示稱號。',
    itemIds: [
      'mount_blue_white_slipper',
      'face_offwork_talisman',
      'held_chicken_bento',
      'mount_red_stool',
    ],
  },
];

export const DEFAULT_LOADOUTS: Record<string, CharacterLoadout> = {
  bobo: { characterId: 'bobo', equipped: { headgear: 'headgear_sprout_hood' } },
  ahong: { characterId: 'ahong', equipped: { held_prop: 'held_chicken_bento' } },
  dandan: { characterId: 'dandan', equipped: { mount: 'mount_diamond_sword' } },
  mimi: { characterId: 'mimi', equipped: {} },
  danny: { characterId: 'danny', equipped: { pet_follower: 'pet_lazy_cat' } },
};

/**
 * 預設穿戴的 4 件元老造型 ID（§3.4：遷移與初始建檔時直接授予玩家，避免「穿著但未擁有」矛盾）
 */
export const DEFAULT_OWNED_COSMETIC_IDS: string[] = Array.from(
  new Set(
    Object.values(DEFAULT_LOADOUTS).flatMap((loadout) =>
      Object.values(loadout.equipped).filter((id): id is string => typeof id === 'string')
    )
  )
);
