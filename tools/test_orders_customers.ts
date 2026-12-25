/**
 * Unit tests for Stage-Themed Regular Counter Customers & Asset/Voice Mapping.
 */

import assert from 'node:assert/strict';
import { ASSET_MANIFEST } from '../src/data/assetsManifest';
import { mapCustomerIdToSpeaker } from '../src/data/audioManifest';
import { createPrng, generateOrderForSlot, generateOrdersForStage } from '../src/engine';
import { mapCustomerToStandeeKey } from '../src/scene/diorama/types';

const MAIN_CHARACTER_CUSTOMER_IDS = new Set([
  'cust_dandan',
  'cust_mimi',
  'cust_danny',
  'cust_sword_immortal',
  'cust_landlady',
]);

const EXPECTED_REGULAR_CUSTOMER_IDS = [
  'cust_errand_disciple',
  'cust_talisman_worker',
  'cust_rain_courier',
  'cust_alchemy_student',
  'cust_nightmarket_goblin',
  'cust_exam_inspector',
] as const;

function run() {
  // 1. All 6 new cust_* keys exist in ASSET_MANIFEST and map cleanly
  for (const id of EXPECTED_REGULAR_CUSTOMER_IDS) {
    const entry = ASSET_MANIFEST[id];
    assert.ok(entry, `ASSET_MANIFEST missing ${id}`);
    assert.equal(entry.status, 'approved', `${id} must be approved`);
    assert.equal(mapCustomerToStandeeKey(id), id, `mapCustomerToStandeeKey(${id}) should return ${id}`);
    const speaker = mapCustomerIdToSpeaker(id);
    assert.ok(speaker.length > 0, `mapCustomerIdToSpeaker(${id}) should return a valid speaker`);
  }

  // 2. Daily regular order generation across Day 1-8 never returns main characters
  const seenOverall = new Set<string>();
  const seenByDay = new Map<number, Set<string>>();

  for (let day = 1; day <= 8; day++) {
    const daySeen = new Set<string>();
    seenByDay.set(day, daySeen);

    for (let seed = 1; seed <= 100; seed++) {
      const prng = createPrng(`day_${day}_seed_${seed}`);
      const stageRes = generateOrdersForStage({
        day,
        activeSpawners: ['spawner_tea', 'spawner_alchemy'],
        prng,
      });

      assert.equal(stageRes.orders.length, 3, `Day ${day} should generate 3 orders`);
      for (const order of stageRes.orders) {
        assert.equal(
          MAIN_CHARACTER_CUSTOMER_IDS.has(order.customerId),
          false,
          `Main character ${order.customerId} leaked into regular Day ${day} order`
        );
        assert.ok(
          (EXPECTED_REGULAR_CUSTOMER_IDS as readonly string[]).includes(order.customerId),
          `Unexpected regular customer ${order.customerId}`
        );
        seenOverall.add(order.customerId);
        daySeen.add(order.customerId);
      }

      // Also test individual slot generation (including errand rotation on Day 2+)
      const slotRes = generateOrderForSlot({
        slotType: 'bounty',
        day,
        activeSpawners: ['spawner_tea', 'spawner_alchemy'],
        prng: stageRes.nextPrng,
        bountyRefreshCount: 1,
      });
      assert.equal(
        MAIN_CHARACTER_CUSTOMER_IDS.has(slotRes.order.customerId),
        false,
        `Main character ${slotRes.order.customerId} leaked into bounty/errand on Day ${day}`
      );
      seenOverall.add(slotRes.order.customerId);
      daySeen.add(slotRes.order.customerId);
    }
  }

  // 3. All 6 new regular customers appear across Day 1-8
  for (const id of EXPECTED_REGULAR_CUSTOMER_IDS) {
    assert.ok(seenOverall.has(id), `Regular customer ${id} never spawned across Day 1-8`);
  }

  // 4. Stage-themed customer pools vary appropriately
  assert.ok(seenByDay.get(3)?.has('cust_rain_courier'), 'Day 3 (梅雨雷劫季) should include cust_rain_courier');
  assert.ok(seenByDay.get(4)?.has('cust_alchemy_student'), 'Day 4 (煉丹房大爆炸) should include cust_alchemy_student');
  assert.ok(seenByDay.get(5)?.has('cust_exam_inspector'), 'Day 5 (寒冰停電夜) should include cust_exam_inspector');
  assert.ok(seenByDay.get(6)?.has('cust_nightmarket_goblin'), 'Day 6 (妖獸團購襲擊) should include cust_nightmarket_goblin');
  assert.equal(seenByDay.get(7)?.size, 6, 'Day 7 should cover all 6 regular customers');

  console.log('✅ Stage-themed regular customer tests passed!');
}

run();
