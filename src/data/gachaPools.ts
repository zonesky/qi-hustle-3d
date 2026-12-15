import type { GachaPool } from '../types/cosmetics';
import { COSMETIC_ITEMS } from './gacha';

const STANDARD_ITEM_IDS = COSMETIC_ITEMS.filter((item) =>
  item.poolTags.includes('standard')
).map((item) => item.id);

const SEASON_FEATURED_IDS = COSMETIC_ITEMS.filter((item) =>
  item.poolTags.includes('season')
).map((item) => item.id);

const WEEKEND_ITEM_IDS = Array.from(
  new Set([
    ...STANDARD_ITEM_IDS,
    ...COSMETIC_ITEMS.filter((item) => item.poolTags.includes('weekend')).map((item) => item.id),
  ])
);

export const GACHA_POOLS: GachaPool[] = [
  {
    id: 'standard',
    name: '常駐機緣販賣機',
    subtitle: '全年無休・24 件台味市井常駐造型',
    kind: 'standard',
    featuredItemIds: [],
    itemIds: STANDARD_ITEM_IDS,
  },
  {
    id: 'season_nightmarket',
    name: '夜市限定機台',
    subtitle: '本月雙 SSR 機率 UP・復刻排程不絕版',
    kind: 'season',
    featuredItemIds: SEASON_FEATURED_IDS,
    itemIds: Array.from(new Set([...STANDARD_ITEM_IDS, ...SEASON_FEATURED_IDS])),
    seasonSchedule: {
      premiereSeasonId: '2026-12',
      premiereMonths: 3,
      rerunCycleMonths: 3,
      rerunSlot: 0,
      keepOpenWhenSoleSeasonPool: true,
    },
  },
  {
    id: 'weekend',
    name: '週末特休機緣台',
    subtitle: '真實日曆週六日開張・精選活動造型',
    kind: 'weekend',
    featuredItemIds: ['mount_diamond_sword', ...SEASON_FEATURED_IDS],
    itemIds: WEEKEND_ITEM_IDS,
    weekendOnly: true,
  },
  {
    id: 'weekend_dandan',
    name: '旦旦市集機緣台',
    subtitle: '旦旦金主市集限定・保底跨屆保留不歸零',
    kind: 'weekend',
    featuredItemIds: ['mount_dandan_gold_scooter', 'mount_diamond_sword'],
    itemIds: WEEKEND_ITEM_IDS,
    weekendOnly: true,
    weekendEventId: 'evt_dandan_market',
  },
  {
    id: 'weekend_mimi',
    name: '米米夜市機緣台',
    subtitle: '米米微醺約會限定・保底跨屆保留不歸零',
    kind: 'weekend',
    featuredItemIds: ['pet_mimi_drunk_slime'],
    itemIds: WEEKEND_ITEM_IDS,
    weekendOnly: true,
    weekendEventId: 'evt_mimi_tipsy_date',
  },
  {
    id: 'weekend_danny',
    name: '丹尼靈貓機緣台',
    subtitle: '丹尼尋寶市集限定・保底跨屆保留不歸零',
    kind: 'weekend',
    featuredItemIds: ['aura_danny_cat_galaxy', 'mount_diamond_sword'],
    itemIds: Array.from(new Set([...WEEKEND_ITEM_IDS, 'aura_danny_cat_galaxy'])),
    weekendOnly: true,
    weekendEventId: 'evt_danny_cat_patrol',
  },
  {
    id: 'weekend_ahong',
    name: '阿宏公休機緣台',
    subtitle: '阿宏雞腿檢定限定・保底跨屆保留不歸零',
    kind: 'weekend',
    featuredItemIds: ['outfit_ahong_overtime_suit', 'held_master_suitcase'],
    itemIds: Array.from(new Set([...WEEKEND_ITEM_IDS, 'outfit_ahong_overtime_suit', 'held_master_suitcase'])),
    weekendOnly: true,
    weekendEventId: 'evt_ahong_bento_rush',
  },
];

export const GACHA_POOLS_BY_ID: Record<string, GachaPool> = Object.fromEntries(
  GACHA_POOLS.map((pool) => [pool.id, pool])
);

export function getGachaPoolById(poolId: string): GachaPool {
  return GACHA_POOLS_BY_ID[poolId] ?? GACHA_POOLS[0];
}
