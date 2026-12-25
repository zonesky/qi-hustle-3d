import assert from 'node:assert/strict';
import { COSMETIC_ITEMS } from '../src/data/gacha';
import {
  GACHA_THEATER_COPY,
  buildGachaTheaterPlan,
  fnv1a32,
} from '../src/scene/gachaTheater/director';
import { GachaTimeline, evaluateEase, type EasingName } from '../src/scene/gachaTheater/timeline';
import type { GachaPullRecord, Rarity } from '../src/types/cosmetics';

function makeRecord(
  idx: number,
  rarity: Rarity,
  overrides: Partial<GachaPullRecord> = {},
): GachaPullRecord {
  const matchItem = COSMETIC_ITEMS.find((i) => i.rarity === rarity) ?? COSMETIC_ITEMS[0];
  return {
    pullId: `pull_${idx}_${rarity}`,
    batchPullId: 'batch_test',
    seasonId: '2026-12',
    band: 'normal',
    poolId: 'standard',
    itemId: matchItem.id,
    rarity,
    isDuplicate: false,
    shardsGained: 0,
    pityTriggered: 'none',
    at: '2026-12-24T12:00:00Z',
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✅ ${passed}. ${name}`);
}

console.log('🧪 Running 3D Gacha Theater Unit Tests...');

test('GachaTimeline: easing presets produce bounded monotonic endpoints', () => {
  const presets: EasingName[] = [
    'linear',
    'power2Out',
    'power3Out',
    'power4In',
    'power4Out',
    'expoIn',
    'backOut',
    'sineInOut',
  ];
  for (const name of presets) {
    assert.equal(evaluateEase(name, 0), 0, `${name}(0) should be 0`);
    assert.equal(evaluateEase(name, 1), 1, `${name}(1) should be 1`);
    const mid = evaluateEase(name, 0.5);
    assert.ok(Number.isFinite(mid), `${name}(0.5) should be finite`);
  }
});

test('GachaTimeline: to(), fromTo(), setFrozen(), and one-shot callbacks', () => {
  const tl = new GachaTimeline();
  const obj = { x: 0, y: 10 };
  let callCount = 0;

  tl.to(obj, 1.0, { x: 100, ease: 'linear' }, 0);
  tl.fromTo(obj, 0.5, { y: 20 }, { y: 50, ease: 'linear' }, 0.5);
  tl.call(() => {
    callCount++;
  }, 0.5);
  tl.addLabel('settled', 1.0);

  tl.advance(0.25);
  assert.ok(Math.abs(obj.x - 25) < 1e-6);
  assert.equal(callCount, 0);

  tl.setFrozen(true);
  tl.advance(0.5);
  assert.ok(Math.abs(obj.x - 25) < 1e-6, 'frozen timeline must not advance');

  tl.setFrozen(false);
  tl.advance(0.25);
  assert.ok(Math.abs(obj.x - 50) < 1e-6);
  assert.equal(callCount, 1);

  tl.advance(0.5);
  assert.ok(Math.abs(obj.x - 100) < 1e-6);
  assert.ok(Math.abs(obj.y - 50) < 1e-6);
  assert.equal(callCount, 1, 'callback must fire strictly once');
});

test('GachaTimeline: seek("settled") skips intermediate callbacks cleanly', () => {
  const tl = new GachaTimeline();
  const obj = { x: 0 };
  const fired: string[] = [];

  tl.to(obj, 2.0, { x: 200, ease: 'linear' }, 0);
  tl.call(() => fired.push('mid1'), 0.4);
  tl.call(() => fired.push('mid2'), 1.2);
  tl.addLabel('settled', 2.0);
  tl.call(() => fired.push('end'), 'settled');

  tl.seek('settled');
  assert.deepEqual(fired, ['end']);
  assert.equal(obj.x, 200);
});

test('Director: 1x and 10x rarity & fakeout policy (auto, forced, disabled)', () => {
  // Single SSR forced fakeout
  const singleForced = buildGachaTheaterPlan([makeRecord(0, 'SSR')], { forceFakeout: true });
  assert.equal(singleForced.count, 1);
  assert.equal(singleForced.maxRarity, 'SSR');
  assert.equal(singleForced.hasFakeout, true);
  assert.equal(singleForced.fakeoutSlotIndex, 0);
  assert.ok(singleForced.slots[0].initialPillarRarity === 'N' || singleForced.slots[0].initialPillarRarity === 'R');
  assert.equal(singleForced.skyTheme, 'lacquer_night');

  // Single SSR forced direct
  const singleDirect = buildGachaTheaterPlan([makeRecord(0, 'SSR')], { forceFakeout: false });
  assert.equal(singleDirect.hasFakeout, false);
  assert.equal(singleDirect.slots[0].initialPillarRarity, 'SSR');

  // Pity SSR forces fakeout in auto
  const pitySsr = buildGachaTheaterPlan([makeRecord(0, 'SSR', { pityTriggered: 'ssr' })]);
  assert.equal(pitySsr.hasFakeout, true);
  assert.equal(pitySsr.fakeoutSlotIndex, 0);

  // Double SSR in 10-pull keeps first direct gold and fakes out second
  const tenDouble = buildGachaTheaterPlan([
    makeRecord(0, 'N'),
    makeRecord(1, 'SSR'),
    makeRecord(2, 'R'),
    makeRecord(3, 'SR'),
    makeRecord(4, 'SSR'),
    makeRecord(5, 'N'),
    makeRecord(6, 'N'),
    makeRecord(7, 'R'),
    makeRecord(8, 'N'),
    makeRecord(9, 'N'),
  ]);
  assert.equal(tenDouble.count, 10);
  assert.equal(tenDouble.hasFakeout, true);
  assert.equal(tenDouble.fakeoutSlotIndex, 4);
  assert.equal(tenDouble.slots[1].initialPillarRarity, 'SSR');
  assert.ok(tenDouble.slots[4].initialPillarRarity === 'N' || tenDouble.slots[4].initialPillarRarity === 'R');

  // SR max
  const tenSr = buildGachaTheaterPlan([makeRecord(0, 'N'), makeRecord(1, 'SR')]);
  assert.equal(tenSr.maxRarity, 'SR');
  assert.equal(tenSr.skyTheme, 'twilight_plum');
  assert.equal(tenSr.hasFakeout, false);

  // N/R max
  const tenCommon = buildGachaTheaterPlan([makeRecord(0, 'N'), makeRecord(1, 'R')]);
  assert.equal(tenCommon.maxRarity, 'R');
  assert.equal(tenCommon.skyTheme, 'afternoon');
});

test('Director: single non-pity SSR fakeout rate is ~50% across pullIds', () => {
  let fakeoutCount = 0;
  for (let i = 0; i < 100; i++) {
    const plan = buildGachaTheaterPlan([makeRecord(i, 'SSR', { pullId: `seed_${i}` })]);
    if (plan.hasFakeout) fakeoutCount++;
  }
  assert.ok(fakeoutCount >= 30 && fakeoutCount <= 70, `expected ~50%, got ${fakeoutCount}%`);
  // Determinism check
  assert.equal(fnv1a32('seed_42'), fnv1a32('seed_42'));
});

test('Copy & Worldview: all theater lines <= 35 chars and zero forbidden classical Chinese', () => {
  const allLines: string[] = [
    ...GACHA_THEATER_COPY.openingSingle,
    ...GACHA_THEATER_COPY.openingTen,
    ...Object.values(GACHA_THEATER_COPY.cameoWarning),
    ...GACHA_THEATER_COPY.climaxDirectSsr,
    GACHA_THEATER_COPY.climaxFakeoutAftermath,
    GACHA_THEATER_COPY.climaxSr,
    GACHA_THEATER_COPY.climaxCommon,
    GACHA_THEATER_COPY.smashFakeoutHeadline,
    GACHA_THEATER_COPY.smashDirectSsrHeadline,
    GACHA_THEATER_COPY.smashSeal,
  ];
  const forbidden = ['仙品出世', '天道賜茶', '萬茶歸宗'];
  for (const line of allLines) {
    assert.ok(line.length <= 35, `line exceeds 35 chars (${line.length}): ${line}`);
    for (const bad of forbidden) {
      assert.ok(!line.includes(bad), `line contains forbidden classical phrase ${bad}: ${line}`);
    }
  }
});

console.log(`\n📊 Gacha Theater Unit Tests Summary: ${passed} passed, 0 failed`);
