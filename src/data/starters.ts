import type { StarterId, StarterLicense } from '../types/board';

export const STARTERS: StarterLicense[] = [
  {
    id: 'starter_boba_king',
    name: '巷口手搖霸主',
    subtitle: '高速雪克流',
    description: '開局茶飲灶台火力全開；茶飲類合併時 25% 機率直接跳升兩階，但丹爐禁用。',
    boardSkinId: 'skin_boba_king',
    activeSpawners: ['spawner_tea'],
    teaSkipLevelChance: 0.25,
    darkCuisineMult: 1.0,
    initialToxicMistCells: 0,
    thunderIntervalSteps: null,
    autoMergeIntervalSteps: null,
    preferredLine: 'tea',
  },
  {
    id: 'starter_dark_alchemy',
    name: '黑心煉丹地下室',
    subtitle: '實驗爆發流',
    description: '開局盤面固定生成 2 格毒霧格；所有跨產線黑暗料理售價 ×3。',
    boardSkinId: 'skin_dark_alchemy',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    teaSkipLevelChance: 0,
    darkCuisineMult: 3.0,
    initialToxicMistCells: 2,
    thunderIntervalSteps: null,
    autoMergeIntervalSteps: null,
    preferredLine: 'dark_cuisine',
  },
  {
    id: 'starter_thunder_gambler',
    name: '雷劫賭徒小吃攤',
    subtitle: '高風險倍數流',
    description: '每 5 步隨機降下雷劫，有機率把低階物直接劈成 Lv.4 焦黑神品（或劈成焦土）。',
    boardSkinId: 'skin_thunder_gambler',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    teaSkipLevelChance: 0,
    darkCuisineMult: 1.0,
    initialToxicMistCells: 0,
    thunderIntervalSteps: 5,
    autoMergeIntervalSteps: null,
    preferredLine: 'any',
  },
  {
    id: 'starter_chill_mart',
    name: '佛系摸魚便利店',
    subtitle: '自動化連鎖流',
    description: '盤面角落自帶軟爛小靈獸，每 4 步自動吸合兩個相同低階物並額外產靈石。',
    boardSkinId: 'skin_chill_mart',
    activeSpawners: ['spawner_tea', 'spawner_alchemy'],
    teaSkipLevelChance: 0,
    darkCuisineMult: 1.0,
    initialToxicMistCells: 0,
    thunderIntervalSteps: null,
    autoMergeIntervalSteps: 4,
    preferredLine: 'any',
  },
];

export const STARTERS_BY_ID: Record<StarterId, StarterLicense> = Object.fromEntries(
  STARTERS.map((s) => [s.id, s])
) as Record<StarterId, StarterLicense>;
