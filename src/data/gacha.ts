import type { CharacterLoadout, CharacterRigConfig, CosmeticItem, Rarity } from '../types/cosmetics';

export const CHARACTER_RIGS: Record<string, CharacterRigConfig> = {
  bobo: {
    characterId: 'bobo',
    baseBodyAsset: '/assets/characters/bobo_base.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 222, scale: 1.0, rotation: 0 },
      aura_back: { x: 128, y: 148, scale: 1.0, rotation: 0 },
      outfit: { x: 128, y: 150, scale: 1.0, rotation: 0 },
      expression: { x: 128, y: 108, scale: 1.0, rotation: 0 },
      face_acc: { x: 128, y: 106, scale: 1.0, rotation: 0 },
      headgear: { x: 128, y: 72, scale: 1.15, rotation: 0 },
      held_prop: { x: 168, y: 162, scale: 0.95, rotation: 0 },
      pet_follower: { x: 76, y: 186, scale: 0.9, rotation: 0 },
    },
  },
  ahong: {
    characterId: 'ahong',
    baseBodyAsset: '/assets/characters/ahong_base.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 224, scale: 1.0, rotation: 0 },
      aura_back: { x: 128, y: 140, scale: 1.05, rotation: 0 },
      outfit: { x: 128, y: 144, scale: 1.0, rotation: 0 },
      expression: { x: 132, y: 92, scale: 0.95, rotation: -3 },
      face_acc: { x: 132, y: 92, scale: 0.95, rotation: -3 },
      headgear: { x: 130, y: 58, scale: 1.0, rotation: -3 },
      held_prop: { x: 144, y: 152, scale: 1.0, rotation: 0 },
      pet_follower: { x: 74, y: 188, scale: 0.9, rotation: 0 },
    },
  },
  dandan: {
    characterId: 'dandan',
    baseBodyAsset: '/assets/characters/dandan_base.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 214, scale: 1.05, rotation: 0 },
      aura_back: { x: 128, y: 136, scale: 1.2, rotation: 0 },
      outfit: { x: 128, y: 140, scale: 1.0, rotation: 0 },
      expression: { x: 128, y: 80, scale: 0.95, rotation: 0 },
      face_acc: { x: 128, y: 80, scale: 0.95, rotation: 0 },
      headgear: { x: 128, y: 46, scale: 1.0, rotation: 0 },
      held_prop: { x: 174, y: 146, scale: 1.0, rotation: -5 },
      pet_follower: { x: 74, y: 186, scale: 0.9, rotation: 0 },
    },
  },
  mimi: {
    characterId: 'mimi',
    baseBodyAsset: '/assets/characters/mimi_base.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 222, scale: 1.0, rotation: 0 },
      aura_back: { x: 128, y: 142, scale: 1.0, rotation: 0 },
      outfit: { x: 128, y: 146, scale: 1.0, rotation: 0 },
      expression: { x: 130, y: 94, scale: 1.0, rotation: 6 },
      face_acc: { x: 130, y: 94, scale: 1.0, rotation: 6 },
      headgear: { x: 132, y: 58, scale: 1.0, rotation: 6 },
      held_prop: { x: 158, y: 156, scale: 1.05, rotation: 8 },
      pet_follower: { x: 72, y: 188, scale: 0.9, rotation: 0 },
    },
  },
  danny: {
    characterId: 'danny',
    baseBodyAsset: '/assets/characters/danny_base.webp',
    pivot: { x: 128, y: 224 },
    anchors: {
      mount: { x: 128, y: 224, scale: 1.05, rotation: 0 },
      aura_back: { x: 128, y: 136, scale: 1.15, rotation: 0 },
      outfit: { x: 128, y: 140, scale: 1.0, rotation: 0 },
      expression: { x: 128, y: 82, scale: 0.95, rotation: 0 },
      face_acc: { x: 128, y: 82, scale: 0.95, rotation: 0 },
      headgear: { x: 128, y: 48, scale: 1.0, rotation: 0 },
      held_prop: { x: 178, y: 152, scale: 1.0, rotation: 0 },
      pet_follower: { x: 90, y: 112, scale: 0.95, rotation: -4 },
    },
  },
};

export const COSMETIC_ITEMS: CosmeticItem[] = [
  {
    id: 'mount_blue_white_slipper',
    name: '藍白拖飛劍',
    slot: 'mount',
    rarity: 'N',
    compatibility: 'universal',
    assetType: 'svg',
    assetPath: '/assets/cosmetics/mount_slipper.svg',
    setId: 'set_nightmarket_boss',
    flavorText: '台味修仙必備入門座駕，防滑耐磨還可拍蟑螂。',
  },
  {
    id: 'mount_diamond_sword',
    name: '鑲鑽違停飛劍',
    slot: 'mount',
    rarity: 'SSR',
    compatibility: 'universal',
    assetType: 'svg',
    assetPath: '/assets/cosmetics/mount_diamond_sword.svg',
    flavorText: '旦旦同款，違停被開單直接拿靈石貼回去。',
  },
  {
    id: 'aura_merit_halo',
    name: '功德金光圈',
    slot: 'aura_back',
    rarity: 'R',
    compatibility: 'universal',
    assetType: 'svg',
    assetPath: '/assets/cosmetics/aura_merit.svg',
    flavorText: '看起來很有修為，其實是夜市 LED 燈條改的。',
  },
  {
    id: 'face_offwork_talisman',
    name: '額頭「想下班」符咒',
    slot: 'face_acc',
    rarity: 'R',
    compatibility: 'universal',
    assetType: 'svg',
    assetPath: '/assets/cosmetics/face_offwork.svg',
    setId: 'set_nightmarket_boss',
    flavorText: '貼上去後奧客會自動猶豫三秒。',
  },
  {
    id: 'headgear_sprout_hood',
    name: '波波發芽頭套',
    slot: 'headgear',
    rarity: 'SR',
    compatibility: 'universal',
    assetType: 'svg',
    assetPath: '/assets/cosmetics/headgear_sprout.svg',
    flavorText: '戴上後賣萌成功率直線上升。',
  },
  {
    id: 'held_chicken_bento',
    name: '靈米特大雞腿便當',
    slot: 'held_prop',
    rarity: 'SR',
    compatibility: 'universal',
    assetType: 'svg',
    assetPath: '/assets/cosmetics/held_bento.svg',
    setId: 'set_nightmarket_boss',
    flavorText: '阿宏的精神支柱，裡面有兩顆滷蛋。',
  },
  {
    id: 'pet_lazy_cat',
    name: '軟爛招財靈貓',
    slot: 'pet_follower',
    rarity: 'SR',
    compatibility: 'universal',
    assetType: 'svg',
    assetPath: '/assets/cosmetics/pet_cat.svg',
    flavorText: '丹尼的肩上常客，整天只想翻肚皮。',
  },
  {
    id: 'outfit_bobo_nightmarket',
    name: '波波夜市甜心圍裙',
    slot: 'outfit',
    rarity: 'SSR',
    compatibility: { exclusiveCharacterIds: ['bobo'] },
    replacesBaseBody: true,
    assetType: 'webp',
    assetPath: '/assets/cosmetics/outfit_bobo_nightmarket.webp',
    flavorText: '波波專屬套裝，直接替換素體確保零穿模。',
  },
];

export const DEFAULT_LOADOUTS: Record<string, CharacterLoadout> = {
  bobo: { characterId: 'bobo', equipped: { headgear: 'headgear_sprout_hood' } },
  ahong: { characterId: 'ahong', equipped: { held_prop: 'held_chicken_bento' } },
  dandan: { characterId: 'dandan', equipped: { mount: 'mount_diamond_sword' } },
  mimi: { characterId: 'mimi', equipped: {} },
  danny: { characterId: 'danny', equipped: { pet_follower: 'pet_lazy_cat' } },
};

const RARITY_WEIGHTS: Record<Rarity, number> = {
  N: 40,
  R: 20,
  SR: 10,
  SSR: 4,
};

const DUPLICATE_REFUND_COINS = 25;

/**
 * 依據外部 PRNG 提供的 [0, 1) 隨機數，決定性抽取一件飾品。
 * 若已擁有該飾品，回傳 isDuplicate = true 與折算金幣（25）。
 */
export function pickGachaCosmetic(
  roll: number,
  ownedIds: string[]
): { item: CosmeticItem; isDuplicate: boolean; refundCoins: number } {
  const clampedRoll = Number.isFinite(roll) ? Math.min(0.999999999, Math.max(0, roll)) : 0;
  const totalWeight = COSMETIC_ITEMS.reduce(
    (sum, item) => sum + (RARITY_WEIGHTS[item.rarity] ?? 1),
    0
  );

  let target = clampedRoll * totalWeight;
  let picked = COSMETIC_ITEMS[COSMETIC_ITEMS.length - 1];
  for (const item of COSMETIC_ITEMS) {
    const weight = RARITY_WEIGHTS[item.rarity] ?? 1;
    if (target < weight) {
      picked = item;
      break;
    }
    target -= weight;
  }

  const isDuplicate = ownedIds.includes(picked.id);
  return {
    item: picked,
    isDuplicate,
    refundCoins: isDuplicate ? DUPLICATE_REFUND_COINS : 0,
  };
}
