import type { ItemTopping, ToppingDefinition } from '../types/board';

export const MAX_ITEM_TOPPINGS = 2;

export const TOPPINGS: ToppingDefinition[] = [
  {
    id: 'boba',
    name: '珍珠',
    emoji: '🫧',
    shortLabel: '珍珠 ×1.35',
    description: '合成與交付靈石 ×1.35',
    colorHex: '#C27832',
  },
  {
    id: 'iced',
    name: '冰鎮',
    emoji: '🧊',
    shortLabel: '冰鎮 +1步',
    description: '交付時額外 +1 步數',
    colorHex: '#4A89B8',
  },
  {
    id: 'thunder',
    name: '雷劈',
    emoji: '⚡',
    shortLabel: '雷劈 +15%狂熱',
    description: '合成與交付時額外 +15% 狂熱充能',
    colorHex: '#B87314',
  },
  {
    id: 'herbal',
    name: '藥氣',
    emoji: '🌿',
    shortLabel: '藥氣 +1金',
    description: '交付時額外 +1 商店銅錢',
    colorHex: '#4A8C5C',
  },
];

export const TOPPINGS_BY_ID: Record<ItemTopping, ToppingDefinition> = Object.fromEntries(
  TOPPINGS.map((t) => [t.id, t])
) as Record<ItemTopping, ToppingDefinition>;

export const ALL_TOPPING_IDS: ItemTopping[] = TOPPINGS.map((t) => t.id);
