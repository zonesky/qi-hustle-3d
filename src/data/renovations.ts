export interface ShopRenovationConfig {
  id: string;
  name: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  description: string;
  gossipLine: string;
  iconEmoji: string;
}

export const SHOP_RENOVATIONS: ShopRenovationConfig[] = [
  {
    id: 'reno_lanterns',
    name: '巷口霓虹靈燈',
    maxLevel: 3,
    baseCost: 80,
    costStep: 60,
    description: '換上省電聚靈燈管，夜晚巷口遠遠就看得到招牌。',
    gossipLine: '換了這個LED靈燈，連對面算命攤阿伯都跑來問哪裡買！',
    iconEmoji: '🏮',
  },
  {
    id: 'reno_counter',
    name: '檜木搖茶吧檯',
    maxLevel: 3,
    baseCost: 100,
    costStep: 80,
    description: '加寬防水檜木檯面，雪克杯一次擺三排也不怕打翻。',
    gossipLine: '新吧檯超好擦，搖珍奶手速直接變快兩倍耶！',
    iconEmoji: '🪵',
  },
  {
    id: 'reno_cat_shrine',
    name: '招財靈貓神龕',
    maxLevel: 3,
    baseCost: 120,
    costStep: 90,
    description: '供奉巷口橘貓的迷你神龕，據說摸頭就能招來好運。',
    gossipLine: '自從擺了貓咪神龕，這隻橘貓每天都在收銀台睡翻。',
    iconEmoji: '🐱',
  },
  {
    id: 'reno_bamboo_curtain',
    name: '青竹避邪門簾',
    maxLevel: 3,
    baseCost: 90,
    costStep: 70,
    description: '手工編織的靈竹門簾，能擋住店外灰塵順便過濾奧客。',
    gossipLine: '竹簾掛上去超有氣氛，奧客看到都會自動放輕腳步！',
    iconEmoji: '🎋',
  },
];

export function getRenovationCost(id: string, currentLevel: number): number {
  const reno = SHOP_RENOVATIONS.find((item) => item.id === id);
  if (!reno) return 0;
  const normalizedLevel = Number.isFinite(currentLevel) ? Math.max(0, Math.floor(currentLevel)) : 0;
  if (normalizedLevel >= reno.maxLevel) return 0;
  return reno.baseCost + normalizedLevel * reno.costStep;
}
