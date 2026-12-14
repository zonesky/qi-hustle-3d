import type { DifficultyBand, MilestoneDef } from '../types/race';
import { RACE_TUNING } from './tuning';

export const RACE_MILESTONES: readonly MilestoneDef[] = [
  {
    id: 'score_rush',
    kind: 'score',
    name: '拚翻桌：靈石衝刺',
    description: '在限定步數內先刷滿目標靈石分數，巷口拚手速！',
    unitLabel: '分',
    targetByBand: { ...RACE_TUNING.milestones.score_rush.targetByBand },
    stepLimitByBand: { ...RACE_TUNING.milestones.score_rush.stepLimitByBand },
    timeLimitSec: RACE_TUNING.weekendTimeLimitSec,
    noviceAllowed: true,
  },
  {
    id: 'delivery_rush',
    kind: 'deliveries',
    name: '外送尖峰：交單競速',
    description: '搶先送出指定杯數的顧客點單，別讓外送員等到睡著！',
    unitLabel: '單',
    targetByBand: { ...RACE_TUNING.milestones.delivery_rush.targetByBand },
    stepLimitByBand: { ...RACE_TUNING.milestones.delivery_rush.stepLimitByBand },
    timeLimitSec: RACE_TUNING.weekendTimeLimitSec,
    noviceAllowed: true,
  },
  {
    id: 'tier_rush',
    kind: 'itemTier',
    name: '煉出招牌：階級競速',
    description: '搶先合成出指定階級的招牌高階品項，檢定官當場驗貨！',
    unitLabel: '階',
    targetByBand: { ...RACE_TUNING.milestones.tier_rush.targetByBand },
    stepLimitByBand: { ...RACE_TUNING.milestones.tier_rush.stepLimitByBand },
    timeLimitSec: RACE_TUNING.weekendTimeLimitSec,
    noviceAllowed: false,
  },
  {
    id: 'thaw_rush',
    kind: 'clearObstacle',
    name: '解凍大作戰',
    description: '搶先敲碎指定數量的寒冰與障礙，別讓茶舖變冷凍庫！',
    unitLabel: '格',
    targetByBand: { ...RACE_TUNING.milestones.thaw_rush.targetByBand },
    stepLimitByBand: { ...RACE_TUNING.milestones.thaw_rush.stepLimitByBand },
    timeLimitSec: RACE_TUNING.weekendTimeLimitSec,
    noviceAllowed: false,
  },
  {
    id: 'combo_rush',
    kind: 'combo',
    name: '連鎖雪克秀',
    description: '搶先衝出指定連擊數，讓全條巷子聽見雪克杯的節奏！',
    unitLabel: '連擊',
    targetByBand: { ...RACE_TUNING.milestones.combo_rush.targetByBand },
    stepLimitByBand: { ...RACE_TUNING.milestones.combo_rush.stepLimitByBand },
    timeLimitSec: RACE_TUNING.weekendTimeLimitSec,
    noviceAllowed: false,
  },
];

export const RACE_MILESTONES_BY_ID: Record<string, MilestoneDef> = Object.fromEntries(
  RACE_MILESTONES.map((m) => [m.id, m])
);

export function getEligibleMilestonesForBand(band: DifficultyBand): MilestoneDef[] {
  if (band === 'novice') {
    return RACE_MILESTONES.filter((m) => m.noviceAllowed);
  }
  return [...RACE_MILESTONES];
}

export function getMilestoneDef(milestoneId: string): MilestoneDef | null {
  return RACE_MILESTONES_BY_ID[milestoneId] ?? null;
}
