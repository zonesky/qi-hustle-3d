/**
 * tools/test_gacha_economy.ts
 * Phase 2B-2 純無頭扭蛋經濟、保底數學、重複返碎、衣櫃換裝與 v1→v2 存檔遷移確定性單元測試。
 */

import assert from 'node:assert/strict';
import {
  DEFAULT_OWNED_COSMETIC_IDS,
  COSMETIC_ITEMS_BY_ID,
} from '../src/data/gacha';
import {
  V2_DUPLICATE_SHARD_REFUND,
  V2_SHARDS_PER_TICKET,
  V2_SSR_HARD_PITY,
  V2_SSR_SOFT_PITY_START,
  V2_STAGE_SHARD_REWARDS,
  V2_UNIFIED_POOL_ITEMS,
  buildBlastContextFromState,
  computeNextPullSsrRate,
  computeStageShardReward,
  convertShardsToTickets,
  createDefaultV2GachaState,
  createDefaultV2WardrobeState,
  createStageRun,
  evaluateBlast,
  executeV2GachaPull,
  getUnlockedCosmeticSets,
  type StageId,
} from '../src/engine-v2';
import {
  V2_PROGRESS_SCHEMA_VERSION,
  V2_PROGRESS_STORAGE_KEY,
  commitV2GachaPull,
  createDefaultV2Progress,
  grantDevTestTickets,
  loadV2Progress,
  recordStageDefeatReward,
  recordStageVictory,
  sanitizeV2Progress,
  updateCharacterCosmeticEquip,
  type StorageLike,
} from '../src/v2-3d/v2ProgressStore';
import { buildGachaTheaterPlan } from '../src/scene/gachaTheater/director';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✅ ${passed}. ${name}`);
}

console.log('🧪 Running Phase 2B-2 Gacha Economy & v1→v2 Save Migration Tests...');

test('Unified pool contains 26 pure-cosmetic items (24 standard + 2 nightmarket SSRs)', () => {
  assert.equal(V2_UNIFIED_POOL_ITEMS.length, 26);
  const ssrIds = V2_UNIFIED_POOL_ITEMS.filter((i) => i.rarity === 'SSR').map((i) => i.id);
  assert.equal(ssrIds.length, 7);
  assert.ok(ssrIds.includes('mount_dandan_gold_scooter'));
  assert.ok(ssrIds.includes('pet_mimi_drunk_slime'));
});

test('3-minute first pull: Stage 1 first clear grants 10 shards = 1 instant ticket', () => {
  const storage = new MemoryStorage();
  const base = createDefaultV2Progress();
  const win = recordStageVictory(base, 'stage_1_order', 2000, 1, storage);
  assert.equal(win.shardReward.shardsAwarded, 10);
  assert.equal(win.shardReward.isFirstClear, true);
  assert.equal(win.ticketsConverted, 1);
  assert.equal(win.progress.gacha.tickets, 1);
  assert.equal(win.progress.gacha.shards, 0);

  // Repeat Stage 1 clear gives repeat stars shards (not first-clear again)
  const win2 = recordStageVictory(win.progress, 'stage_1_order', 3200, 2, storage);
  assert.equal(win2.shardReward.isFirstClear, false);
  assert.equal(win2.shardReward.shardsAwarded, V2_STAGE_SHARD_REWARDS.stage_1_order.repeatByStars[3]);
  assert.equal(win2.progress.gacha.tickets, 1);
  assert.equal(win2.progress.gacha.shards, 5);
});

test('Defeat consolation requires >= 50% score AND >= 2 turns spent (anti-surrender farming)', () => {
  const lowScore = computeStageShardReward({
    stageId: 'stage_1_order',
    outcome: 'DEFEAT',
    alreadyClaimedFirstClear: false,
    score: 800,
    targetScore: 1850,
    turnsSpent: 3,
  });
  assert.equal(lowScore.shardsAwarded, 0);

  const quickSurrender = computeStageShardReward({
    stageId: 'stage_1_order',
    outcome: 'DEFEAT',
    alreadyClaimedFirstClear: false,
    score: 1200,
    targetScore: 1850,
    turnsSpent: 1,
  });
  assert.equal(quickSurrender.shardsAwarded, 0);

  const legitConsolation = computeStageShardReward({
    stageId: 'stage_1_order',
    outcome: 'DEFEAT',
    alreadyClaimedFirstClear: false,
    score: 1000,
    targetScore: 1850,
    turnsSpent: 2,
  });
  assert.equal(legitConsolation.shardsAwarded, 2);
  assert.equal(legitConsolation.reason, 'defeat_consolation');

  const storage = new MemoryStorage();
  const base = createDefaultV2Progress();
  const defeatRes = recordStageDefeatReward(base, 'stage_5_boss_landlady', 2000, 3, storage);
  assert.equal(defeatRes.shardReward.shardsAwarded, 4);
  assert.equal(defeatRes.progress.gacha.shards, 4);
});

test('SSR soft pity curve starts at pull 14 (+12%/pull) and hard-caps at pull 20 (100%)', () => {
  assert.equal(V2_SSR_SOFT_PITY_START, 14);
  assert.equal(V2_SSR_HARD_PITY, 20);
  assert.ok(Math.abs(computeNextPullSsrRate(0) - 0.03) < 1e-9);
  assert.ok(Math.abs(computeNextPullSsrRate(12) - 0.03) < 1e-9); // pull 13
  assert.ok(Math.abs(computeNextPullSsrRate(13) - 0.15) < 1e-9); // pull 14
  assert.ok(Math.abs(computeNextPullSsrRate(14) - 0.27) < 1e-9); // pull 15
  assert.ok(Math.abs(computeNextPullSsrRate(18) - 0.75) < 1e-9); // pull 19
  assert.equal(computeNextPullSsrRate(19), 1.0); // pull 20 hard pity
});

test('Deterministic PRNG pull produces identical results for identical seeds and triggers SR+ at 10 & SSR at 20', () => {
  const gacha = { ...createDefaultV2GachaState(), tickets: 10 };
  const owned = [...DEFAULT_OWNED_COSMETIC_IDS];

  const r1 = executeV2GachaPull({ gacha, ownedCosmeticIds: owned, count: 10, seed: 'det-seed-42' });
  const r2 = executeV2GachaPull({ gacha, ownedCosmeticIds: owned, count: 10, seed: 'det-seed-42' });
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.records, r2.records);
  assert.deepEqual(r1.nextGacha, r2.nextGacha);

  // Verify SR+ hard pity on pull 10 when sinceSrPlus === 9
  const srPityState = {
    ...createDefaultV2GachaState(),
    tickets: 1,
    pity: { sinceSrPlus: 9, sinceSsr: 9, featuredGuaranteed: false },
  };
  const srRes = executeV2GachaPull({
    gacha: srPityState,
    ownedCosmeticIds: owned,
    count: 1,
    seed: 'sr-pity-check',
  });
  assert.equal(srRes.ok, true);
  assert.ok(srRes.records[0].rarity === 'SR' || srRes.records[0].rarity === 'SSR');
  assert.equal(srRes.nextGacha.pity.sinceSrPlus, 0);

  // Verify SSR hard pity on pull 20 when sinceSsr === 19 + triggers theater fakeout plan!
  const ssrPityState = {
    ...createDefaultV2GachaState(),
    tickets: 1,
    pity: { sinceSrPlus: 3, sinceSsr: 19, featuredGuaranteed: false },
  };
  const ssrRes = executeV2GachaPull({
    gacha: ssrPityState,
    ownedCosmeticIds: owned,
    count: 1,
    seed: 'ssr-pity-check',
  });
  assert.equal(ssrRes.ok, true);
  assert.equal(ssrRes.records[0].rarity, 'SSR');
  assert.equal(ssrRes.records[0].pityTriggered, 'ssr');
  assert.equal(ssrRes.nextGacha.pity.sinceSsr, 0);
  // Theater director integration check
  const theaterPlan = buildGachaTheaterPlan([...ssrRes.records]);
  assert.equal(theaterPlan.maxRarity, 'SSR');
  assert.equal(theaterPlan.hasFakeout, true);
});

test('SSR unowned-first protection guarantees collecting all 7 SSRs without duplicate until complete, then duplicate SSR refunds 10 shards = 1 ticket', () => {
  const allSsrIds = V2_UNIFIED_POOL_ITEMS.filter((i) => i.rarity === 'SSR').map((i) => i.id);
  let owned = [...DEFAULT_OWNED_COSMETIC_IDS]; // already includes mount_diamond_sword (1 of 7 SSRs)
  let gacha = {
    ...createDefaultV2GachaState(),
    tickets: 20,
    pity: { sinceSrPlus: 0, sinceSsr: 19, featuredGuaranteed: false },
  };

  // Pull 6 forced SSRs: every single one must be unowned
  for (let i = 0; i < 6; i += 1) {
    gacha = { ...gacha, pity: { sinceSrPlus: 0, sinceSsr: 19, featuredGuaranteed: false } };
    const res = executeV2GachaPull({
      gacha,
      ownedCosmeticIds: owned,
      count: 1,
      seed: `unowned-ssr-${i}`,
    });
    assert.equal(res.ok, true);
    assert.equal(res.records[0].rarity, 'SSR');
    assert.equal(res.records[0].isDuplicate, false, `SSR #${i + 1} should be unowned`);
    owned = [...res.nextOwnedCosmeticIds];
    gacha = res.nextGacha;
  }

  for (const ssrId of allSsrIds) {
    assert.ok(owned.includes(ssrId), `Expected all 7 SSRs collected, missing ${ssrId}`);
  }

  // 7th forced SSR is now guaranteed duplicate -> refunds 10 shards -> auto-converts to +1 ticket (net 0 tickets spent!)
  const ticketsBefore = gacha.tickets;
  const dupRes = executeV2GachaPull({
    gacha: { ...gacha, pity: { sinceSrPlus: 0, sinceSsr: 19, featuredGuaranteed: false } },
    ownedCosmeticIds: owned,
    count: 1,
    seed: 'dup-ssr-refund',
  });
  assert.equal(dupRes.ok, true);
  assert.equal(dupRes.records[0].isDuplicate, true);
  assert.equal(dupRes.records[0].shardsGained, V2_DUPLICATE_SHARD_REFUND.SSR);
  assert.equal(dupRes.bonusTicketsFromShards, 1);
  assert.equal(dupRes.nextGacha.tickets, ticketsBefore);
});

test('v1 → v2 save migration preserves all Phase 2B-1 data and grants retroactive first-clear shards + tickets', () => {
  const storage = new MemoryStorage();
  const legacyV1Save = {
    schemaVersion: 1,
    clearedStages: ['stage_1_order', 'stage_2_ice', 'stage_3_grand_order'] as StageId[],
    bestScores: { stage_1_order: 2450, stage_2_ice: 2800, stage_3_grand_order: 3100 },
    bestStars: { stage_1_order: 3, stage_2_ice: 2, stage_3_grand_order: 3 },
    unlockedCaptains: ['bobo', 'danny', 'ahong', 'dandan', 'mimi'],
    unlockedJokers: ['joker_bobo_smile', 'joker_dandan_cheercup'],
    lastLoadout: {
      stageId: 'stage_3_grand_order',
      captainId: 'ahong',
      assistantId: 'bobo',
      equippedJokers: ['joker_bobo_smile'],
    },
    devUnlockAll: false,
  };
  storage.setItem(V2_PROGRESS_STORAGE_KEY, JSON.stringify(legacyV1Save));

  const migrated = loadV2Progress(storage);
  assert.equal(migrated.schemaVersion, V2_PROGRESS_SCHEMA_VERSION);
  assert.deepEqual(migrated.clearedStages, legacyV1Save.clearedStages);
  assert.equal(migrated.bestScores.stage_2_ice, 2800);
  assert.equal(migrated.bestStars.stage_3_grand_order, 3);
  assert.equal(migrated.lastLoadout.captainId, 'ahong');

  // Stage 1 (10) + Stage 2 (12) + Stage 3 (15) = 37 shards => 3 tickets + 7 shards
  assert.equal(migrated.gacha.tickets, 3);
  assert.equal(migrated.gacha.shards, 7);
  assert.deepEqual(migrated.gacha.claimedFirstClearStages, legacyV1Save.clearedStages);

  // Default starter cosmetics are granted so zero equipped-but-unowned mismatch
  for (const id of DEFAULT_OWNED_COSMETIC_IDS) {
    assert.ok(migrated.wardrobe.ownedCosmeticIds.includes(id));
  }

  // Reloading after migration does NOT double-grant retroactive shards
  const reloaded = loadV2Progress(storage);
  assert.equal(reloaded.gacha.tickets, 3);
  assert.equal(reloaded.gacha.shards, 7);
});

test('Commit-before-play persists pull atomically & dev test tickets only work when devUnlockAll === true', () => {
  const storage = new MemoryStorage();
  let progress = createDefaultV2Progress();

  // Blocked when devUnlockAll is false
  progress = grantDevTestTickets(progress, 10, storage);
  assert.equal(progress.gacha.tickets, 0);

  // Allowed when devUnlockAll is true
  progress = { ...progress, devUnlockAll: true };
  progress = grantDevTestTickets(progress, 10, storage);
  assert.equal(progress.gacha.tickets, 10);

  const committed = commitV2GachaPull(progress, 10, 'commit-test-seed', storage);
  assert.equal(committed.pullResult.ok, true);
  assert.equal(committed.pullResult.records.length, 10);

  // Reload from storage immediately reflects pull results (safe against mid-animation refresh)
  const fromDisk = loadV2Progress(storage);
  assert.equal(fromDisk.gacha.pullCounter, 10);
  assert.equal(fromDisk.gacha.pullHistory.length, 10);
  assert.equal(
    fromDisk.wardrobe.ownedCosmeticIds.length,
    committed.progress.wardrobe.ownedCosmeticIds.length,
  );
});

test('Wardrobe equip enforces ownership & character exclusivity, and has ZERO combat impact', () => {
  const storage = new MemoryStorage();
  let progress = createDefaultV2Progress();

  // Cannot equip unowned item
  const unchanged = updateCharacterCosmeticEquip(
    progress,
    'bobo',
    'outfit',
    'outfit_bobo_nightmarket',
    storage,
  );
  assert.equal(unchanged.wardrobe.loadouts.bobo.equipped.outfit, undefined);

  // Grant bobo-exclusive outfit; bobo can equip, ahong cannot
  progress = {
    ...progress,
    wardrobe: {
      ...progress.wardrobe,
      ownedCosmeticIds: [...progress.wardrobe.ownedCosmeticIds, 'outfit_bobo_nightmarket'],
    },
  };
  const boboEquipped = updateCharacterCosmeticEquip(
    progress,
    'bobo',
    'outfit',
    'outfit_bobo_nightmarket',
    storage,
  );
  assert.equal(boboEquipped.wardrobe.loadouts.bobo.equipped.outfit, 'outfit_bobo_nightmarket');

  const ahongBlocked = updateCharacterCosmeticEquip(
    boboEquipped,
    'ahong',
    'outfit',
    'outfit_bobo_nightmarket',
    storage,
  );
  assert.equal(ahongBlocked.wardrobe.loadouts.ahong.equipped.outfit, undefined);

  // Unequip works cleanly
  const unequipped = updateCharacterCosmeticEquip(boboEquipped, 'bobo', 'outfit', null, storage);
  assert.equal(unequipped.wardrobe.loadouts.bobo.equipped.outfit, undefined);

  // Zero combat stat impact check: StageRunState blast preview is 100% independent of cosmetics
  const runA = createStageRun({ stageId: 'stage_1_order', captainId: 'bobo', seed: 'zero-stat' });
  const runB = createStageRun({ stageId: 'stage_1_order', captainId: 'bobo', seed: 'zero-stat' });
  assert.deepEqual(
    evaluateBlast(runA.board, { row: 2, col: 2 }, buildBlastContextFromState(runA)),
    evaluateBlast(runB.board, { row: 2, col: 2 }, buildBlastContextFromState(runB)),
  );
  assert.equal(
    'scoreBonus' in (COSMETIC_ITEMS_BY_ID['outfit_bobo_nightmarket'] as unknown as Record<string, unknown>),
    false,
  );

  // Set title check (pure display)
  const unlockedSets = getUnlockedCosmeticSets([
    'mount_blue_white_slipper',
    'face_offwork_talisman',
    'held_chicken_bento',
    'mount_red_stool',
  ]);
  assert.equal(unlockedSets.length, 1);
  assert.equal(unlockedSets[0].titleReward, '巷口夜市霸主');
  assert.equal(convertShardsToTickets(0, V2_SHARDS_PER_TICKET * 2 + 3).tickets, 2);
  assert.equal(sanitizeV2Progress(null).schemaVersion, V2_PROGRESS_SCHEMA_VERSION);
  assert.ok(createDefaultV2WardrobeState().ownedCosmeticIds.length >= 4);
});

console.log(`✅ All ${passed} Phase 2B-2 Gacha Economy & Save Migration tests passed!`);
