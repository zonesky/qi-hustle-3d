import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COSMETIC_ITEMS,
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SETS,
  COSMETIC_SLOT_ORDER,
  DEFAULT_OWNED_COSMETIC_IDS,
  GACHA_POOLS,
  GACHA_TUNING,
  getGachaPoolById,
} from '../src/data';
import {
  computeEffectiveRates,
  createDefaultGachaSaveState,
  exchangeCosmeticWithShards,
  executeGachaPull,
  getDisclosureTable,
  getExchangeableCosmeticIds,
  grantGachaTokens,
  isPoolOpen,
  migrateGachaSaveState,
  validateEquipCosmetic,
  validateGachaRates,
} from '../src/engine/gacha';
import type { GachaPool, GachaSaveState, Rarity } from '../src/types/cosmetics';
import type { DifficultyBand } from '../src/types/season';

const ALL_BANDS: DifficultyBand[] = ['novice', 'normal', 'expert'];
const ALL_RARITIES: Rarity[] = ['N', 'R', 'SR', 'SSR'];

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  ❌ ${name}`);
    console.error(err);
    failed += 1;
  }
}

function makeStateWithTokens(band: DifficultyBand, tokens: number, extra?: Partial<GachaSaveState>): GachaSaveState {
  const base = createDefaultGachaSaveState();
  return {
    ...base,
    ...extra,
    tokensByBand: {
      ...base.tokensByBand,
      ...(extra?.tokensByBand ?? {}),
      [band]: tokens,
    },
  };
}

console.log('🧪 Running Gacha Cosmetics & Wardrobe Unit Tests (Spec §8)...');

// Test 1: Probability table sums to 100% & disclosure table matches GACHA_TUNING dynamically
test('1. 機率表每檔合計 100%，且揭露表與 GACHA_TUNING 完全一致', () => {
  assert.equal(validateGachaRates(GACHA_TUNING.ratesByBand), true);
  const standardPool = getGachaPoolById('standard');
  for (const band of ALL_BANDS) {
    const r = GACHA_TUNING.ratesByBand[band];
    assert.equal(r.N + r.R + r.SR + r.SSR, 100, `${band} rates must sum to 100`);

    const disclosure = getDisclosureTable(band, standardPool, COSMETIC_ITEMS_BY_ID);
    assert.equal(disclosure.activeBand, band);
    assert.equal(disclosure.fallbackUsed, false);
    assert.equal(disclosure.featuredRate, GACHA_TUNING.featuredRate);
    assert.equal(disclosure.pullCostTokens, GACHA_TUNING.pullCostTokens);
    assert.equal(disclosure.tenPullCostTokens, GACHA_TUNING.tenPullCostTokens);
    assert.deepEqual(disclosure.duplicateShards, GACHA_TUNING.duplicateShards);
    assert.deepEqual(disclosure.shardExchangePrice, GACHA_TUNING.shardExchangePrice);

    const row = disclosure.bands.find((b) => b.band === band);
    assert.ok(row, `disclosure must contain row for ${band}`);
    assert.deepEqual(row.rates, GACHA_TUNING.ratesByBand[band]);
    assert.equal(row.srPity, GACHA_TUNING.srPityByBand[band]);
    assert.equal(row.ssrPity, GACHA_TUNING.ssrPityByBand[band]);
  }
});

// Test 2: Determinism — same seed/inputs -> identical sequence; different seed -> different sequence
test('2. 決定性：同種子同輸入結果一致，改種子序列不同', () => {
  const pool = getGachaPoolById('standard');
  const stateA = makeStateWithTokens('normal', 20);
  const resA1 = executeGachaPull({
    pullId: 'det-1',
    count: 10,
    seasonId: '2026-12',
    band: 'normal',
    pool,
    saveState: stateA,
  });
  const resA2 = executeGachaPull({
    pullId: 'det-1',
    count: 10,
    seasonId: '2026-12',
    band: 'normal',
    pool,
    saveState: stateA,
  });
  assert.equal(resA1.ok, true);
  assert.equal(resA2.ok, true);
  assert.deepEqual(
    resA1.results.map((r) => r.itemId),
    resA2.results.map((r) => r.itemId)
  );

  // Different seasonId (seed) produces different sequence
  const resB = executeGachaPull({
    pullId: 'det-1',
    count: 10,
    seasonId: '2027-01',
    band: 'normal',
    pool,
    saveState: stateA,
  });
  assert.equal(resB.ok, true);
  assert.notDeepEqual(
    resA1.results.map((r) => r.itemId),
    resB.results.map((r) => r.itemId)
  );
});

// Test 3: Distribution check (>=100,000 pulls per band, pure rate within ±1.5pp; with pity effective >= disclosed)
test('3. 分布驗證：每檔 100,000 抽純機率落於揭露值 ±1.5pp 內，開保底有效比例 ≥ 揭露值', () => {
  const pool = getGachaPoolById('standard');
  const TOTAL_PULLS = 100_000;
  const BATCHES = TOTAL_PULLS / 10;

  for (const band of ALL_BANDS) {
    // 3a. Pure rates (pity disabled)
    const counts: Record<Rarity, number> = { N: 0, R: 0, SR: 0, SSR: 0 };
    let state = makeStateWithTokens(band, TOTAL_PULLS + 100);
    for (let b = 0; b < BATCHES; b++) {
      const res = executeGachaPull({
        pullId: `dist-pure-${band}-${b}`,
        count: 10,
        seasonId: '2026-12',
        band,
        pool,
        saveState: state,
        disablePityForTest: true,
      });
      assert.equal(res.ok, true);
      for (const r of res.results) {
        counts[r.rarity] += 1;
      }
      // Keep pullHistory small for fast loop while preserving pullCounter
      state = { ...res.nextSaveState, pullHistory: [] };
    }

    const expected = GACHA_TUNING.ratesByBand[band];
    for (const rarity of ALL_RARITIES) {
      const pct = (counts[rarity] / TOTAL_PULLS) * 100;
      const diff = Math.abs(pct - expected[rarity]);
      assert.ok(
        diff <= 1.5,
        `${band} ${rarity} pure rate ${pct.toFixed(3)}% deviated from ${expected[rarity]}% by ${diff.toFixed(3)}pp (>1.5pp)`
      );
    }

    // 3b. With pity enabled (10,000 pulls): effective SR+ and SSR rates must be >= disclosed
    const PITY_PULLS = 10_000;
    let ssrWithPity = 0;
    let srPlusWithPity = 0;
    let pityState = makeStateWithTokens(band, PITY_PULLS + 100);
    for (let b = 0; b < PITY_PULLS / 10; b++) {
      const res = executeGachaPull({
        pullId: `dist-pity-${band}-${b}`,
        count: 10,
        seasonId: '2026-12',
        band,
        pool,
        saveState: pityState,
      });
      for (const r of res.results) {
        if (r.rarity === 'SSR') ssrWithPity += 1;
        if (r.rarity === 'SR' || r.rarity === 'SSR') srPlusWithPity += 1;
      }
      pityState = { ...res.nextSaveState, pullHistory: [] };
    }
    const effSsrPct = (ssrWithPity / PITY_PULLS) * 100;
    const effSrPlusPct = (srPlusWithPity / PITY_PULLS) * 100;
    assert.ok(
      effSsrPct >= expected.SSR - 0.5,
      `${band} effective SSR% (${effSsrPct.toFixed(2)}%) should be >= disclosed (${expected.SSR}%)`
    );
    assert.ok(
      effSrPlusPct >= expected.SR + expected.SSR - 0.5,
      `${band} effective SR+% (${effSrPlusPct.toFixed(2)}%) should be >= disclosed (${expected.SR + expected.SSR}%)`
    );
  }
});

// Test 4: Pity boundaries (SSR pity, SR pity, simultaneous SSR > SR, 10-pull step-by-step)
test('4. 保底邊界：SSR/SR 硬保底精準觸發、同時達門檻以 SSR 為準、十連逐抽結算', () => {
  const pool = getGachaPoolById('standard');

  for (const band of ALL_BANDS) {
    const ssrThreshold = GACHA_TUNING.ssrPityByBand[band];
    const srThreshold = GACHA_TUNING.srPityByBand[band];

    // SSR pity boundary
    const baseSsr = makeStateWithTokens(band, 5);
    baseSsr.pityByBand[band] = { sinceSrPlus: 0, sinceSsr: ssrThreshold - 1, featuredGuaranteed: false };
    const ssrRes = executeGachaPull({
      pullId: `pity-ssr-${band}`,
      count: 1,
      seasonId: '2026-12',
      band,
      pool,
      saveState: baseSsr,
    });
    assert.equal(ssrRes.ok, true);
    assert.equal(ssrRes.results[0].rarity, 'SSR');
    assert.equal(ssrRes.results[0].pityTriggered, 'ssr');
    assert.equal(ssrRes.nextSaveState.pityByBand[band].sinceSsr, 0);
    assert.equal(ssrRes.nextSaveState.pityByBand[band].sinceSrPlus, 0);

    // SR+ pity boundary
    const baseSr = makeStateWithTokens(band, 5);
    baseSr.pityByBand[band] = { sinceSrPlus: srThreshold - 1, sinceSsr: 0, featuredGuaranteed: false };
    const srRes = executeGachaPull({
      pullId: `pity-sr-${band}`,
      count: 1,
      seasonId: '2026-12',
      band,
      pool,
      saveState: baseSr,
    });
    assert.equal(srRes.ok, true);
    assert.ok(srRes.results[0].rarity === 'SR' || srRes.results[0].rarity === 'SSR');
    assert.equal(srRes.nextSaveState.pityByBand[band].sinceSrPlus, 0);

    // Simultaneous SR & SSR threshold -> SSR takes priority
    const baseBoth = makeStateWithTokens(band, 5);
    baseBoth.pityByBand[band] = {
      sinceSrPlus: srThreshold - 1,
      sinceSsr: ssrThreshold - 1,
      featuredGuaranteed: false,
    };
    const bothRes = executeGachaPull({
      pullId: `pity-both-${band}`,
      count: 1,
      seasonId: '2026-12',
      band,
      pool,
      saveState: baseBoth,
    });
    assert.equal(bothRes.results[0].rarity, 'SSR');
    assert.equal(bothRes.results[0].pityTriggered, 'ssr');
  }

  // Ten-pull resolves step-by-step so at least one SR+ is guaranteed within 10 pulls
  const tenState = makeStateWithTokens('novice', 10);
  const tenRes = executeGachaPull({
    pullId: 'pity-ten-step',
    count: 10,
    seasonId: '2026-12',
    band: 'novice',
    pool,
    saveState: tenState,
  });
  assert.equal(tenRes.ok, true);
  assert.equal(tenRes.results.length, 10);
  assert.ok(
    tenRes.results.some((r) => r.rarity === 'SR' || r.rarity === 'SSR'),
    'Ten-pull must contain at least one SR or SSR'
  );
});

// Test 5: UP guarantee (missed UP -> next SSR guaranteed UP & clears flag; standard pool never touches flag)
test('5. UP 大保底：歪後下一 SSR 必 UP 並清旗標；常駐池不動旗標', () => {
  const seasonPool = getGachaPoolById('season_nightmarket');
  const standardPool = getGachaPoolById('standard');
  const featuredSet = new Set(seasonPool.featuredItemIds);

  // Force SSR with featuredGuaranteed = true -> must hit featured and reset flag to false
  const s1 = makeStateWithTokens('normal', 10);
  s1.pityByBand.normal = {
    sinceSrPlus: 0,
    sinceSsr: GACHA_TUNING.ssrPityByBand.normal - 1,
    featuredGuaranteed: true,
  };
  const r1 = executeGachaPull({
    pullId: 'up-guarantee-hit',
    count: 1,
    seasonId: '2026-12',
    band: 'normal',
    pool: seasonPool,
    saveState: s1,
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.results[0].rarity, 'SSR');
  assert.equal(featuredSet.has(r1.results[0].itemId), true);
  assert.equal(r1.results[0].pityTriggered, 'featured');
  assert.equal(r1.nextSaveState.pityByBand.normal.featuredGuaranteed, false);

  // Standard pool SSR must NOT modify featuredGuaranteed (remains true if already true)
  const sStd = makeStateWithTokens('normal', 10);
  sStd.pityByBand.normal = {
    sinceSrPlus: 0,
    sinceSsr: GACHA_TUNING.ssrPityByBand.normal - 1,
    featuredGuaranteed: true,
  };
  const rStd = executeGachaPull({
    pullId: 'std-no-touch-flag',
    count: 1,
    seasonId: '2026-12',
    band: 'normal',
    pool: standardPool,
    saveState: sStd,
  });
  assert.equal(rStd.results[0].rarity, 'SSR');
  assert.equal(rStd.nextSaveState.pityByBand.normal.featuredGuaranteed, true);

  // Losing 50/50 on UP pool sets featuredGuaranteed = true
  let foundOffBanner = false;
  for (let i = 0; i < 40; i++) {
    const sTry = makeStateWithTokens('normal', 10, { pullCounter: i * 17 });
    sTry.pityByBand.normal = {
      sinceSrPlus: 0,
      sinceSsr: GACHA_TUNING.ssrPityByBand.normal - 1,
      featuredGuaranteed: false,
    };
    const rTry = executeGachaPull({
      pullId: `up-miss-try-${i}`,
      count: 1,
      seasonId: '2026-12',
      band: 'normal',
      pool: seasonPool,
      saveState: sTry,
    });
    if (!featuredSet.has(rTry.results[0].itemId)) {
      foundOffBanner = true;
      assert.equal(rTry.nextSaveState.pityByBand.normal.featuredGuaranteed, true);
      break;
    }
  }
  assert.equal(foundOffBanner, true, 'Should encounter at least one off-banner SSR in 40 tries');
});

// Test 6: Strict band isolation (no cross-band leakage; grantGachaTokens rejects mismatch)
test('6. 不跨檔：A 檔抽卡不影響 B 檔帳本；grantGachaTokens 檔位不符拒絕入帳', () => {
  const pool = getGachaPoolById('standard');
  const initial = createDefaultGachaSaveState();
  initial.tokensByBand = { novice: 15, normal: 20, expert: 30 };
  initial.shardsByBand = { novice: 5, normal: 10, expert: 25 };
  initial.pityByBand.expert = { sinceSrPlus: 4, sinceSsr: 12, featuredGuaranteed: true };

  const res = executeGachaPull({
    pullId: 'iso-pull-1',
    count: 10,
    seasonId: '2026-12',
    band: 'novice',
    pool,
    saveState: initial,
  });
  assert.equal(res.ok, true);
  assert.equal(res.nextSaveState.tokensByBand.novice, 5);
  assert.equal(res.nextSaveState.tokensByBand.normal, 20);
  assert.equal(res.nextSaveState.tokensByBand.expert, 30);
  assert.equal(res.nextSaveState.shardsByBand.normal, 10);
  assert.equal(res.nextSaveState.shardsByBand.expert, 25);
  assert.deepEqual(res.nextSaveState.pityByBand.expert, {
    sinceSrPlus: 4,
    sinceSsr: 12,
    featuredGuaranteed: true,
  });

  // Cross-band token grant must be rejected
  const origWarn = console.warn;
  console.warn = () => {};
  const badGrant = grantGachaTokens(res.nextSaveState, {
    activeBand: 'novice',
    targetBand: 'expert',
    amount: 5,
    source: 'battle_reward',
  });
  console.warn = origWarn;
  assert.equal(badGrant.ok, false);
  assert.equal(badGrant.reason, 'BAND_MISMATCH');
  assert.equal(badGrant.nextSaveState.tokensByBand.expert, 30);

  // Matching band token grant succeeds
  const goodGrant = grantGachaTokens(res.nextSaveState, {
    activeBand: 'novice',
    targetBand: 'novice',
    amount: 3,
    source: 'daily_clear',
  });
  assert.equal(goodGrant.ok, true);
  assert.equal(goodGrant.nextSaveState.tokensByBand.novice, 8);
  assert.equal(goodGrant.nextSaveState.tokensByBand.expert, 30);
});

// Test 7: Duplicate shards conversion & shard exchange without altering pity
test('7. 重複折算碎片依稀有度入同檔；碎片兌換扣款正確、不改保底、N 級禁兌', () => {
  const pool = getGachaPoolById('standard');
  const allOwnedState = makeStateWithTokens('normal', 10, {
    ownedCosmeticIds: COSMETIC_ITEMS.map((c) => c.id),
  });
  const res = executeGachaPull({
    pullId: 'dup-shards-test',
    count: 10,
    seasonId: '2026-12',
    band: 'normal',
    pool,
    saveState: allOwnedState,
  });
  assert.equal(res.ok, true);
  let expectedShards = 0;
  for (const r of res.results) {
    assert.equal(r.isDuplicate, true);
    assert.equal(r.shardsGained, GACHA_TUNING.duplicateShards[r.rarity]);
    expectedShards += GACHA_TUNING.duplicateShards[r.rarity];
  }
  assert.equal(res.nextSaveState.shardsByBand.normal, expectedShards);
  assert.equal(res.nextSaveState.shardsByBand.novice, 0);

  // Shard exchange for R item
  const exState = createDefaultGachaSaveState();
  exState.shardsByBand.normal = 50;
  exState.pityByBand.normal = { sinceSrPlus: 7, sinceSsr: 22, featuredGuaranteed: false };
  const exRes = exchangeCosmeticWithShards(exState, {
    band: 'normal',
    itemId: 'aura_merit_halo', // R
    pools: GACHA_POOLS,
    seasonId: '2026-12',
  });
  assert.equal(exRes.ok, true);
  assert.equal(exRes.cost, GACHA_TUNING.shardExchangePrice.R);
  assert.equal(exRes.nextSaveState.shardsByBand.normal, 50 - GACHA_TUNING.shardExchangePrice.R);
  assert.ok(exRes.nextSaveState.ownedCosmeticIds.includes('aura_merit_halo'));
  // Pity must be completely untouched
  assert.deepEqual(exRes.nextSaveState.pityByBand.normal, exState.pityByBand.normal);

  // N rarity cannot be exchanged
  const nRes = exchangeCosmeticWithShards(exState, {
    band: 'normal',
    itemId: 'mount_blue_white_slipper', // N
    pools: GACHA_POOLS,
    seasonId: '2026-12',
  });
  assert.equal(nRes.ok, false);
  assert.equal(nRes.reason, 'NOT_EXCHANGEABLE');
});

// Test 8: Empty rarity bucket folding (SSR -> SR -> R -> N, sum remains 100%)
test('8. 空稀有度併入次一級且總和維持 100%', () => {
  const noSsrPool: GachaPool = {
    id: 'test_no_ssr',
    name: '測試缺SSR池',
    subtitle: 'test',
    kind: 'standard',
    featuredItemIds: [],
    itemIds: COSMETIC_ITEMS.filter((i) => i.rarity !== 'SSR').map((i) => i.id),
  };
  const origWarn = console.warn;
  let warnCount = 0;
  console.warn = () => {
    warnCount += 1;
  };
  const eff = computeEffectiveRates('expert', noSsrPool, COSMETIC_ITEMS_BY_ID);
  console.warn = origWarn;

  assert.equal(eff.fallbackUsed, true);
  assert.ok(warnCount >= 1);
  assert.equal(eff.rates.SSR, 0);
  assert.equal(
    eff.rates.SR,
    GACHA_TUNING.ratesByBand.expert.SR + GACHA_TUNING.ratesByBand.expert.SSR
  );
  assert.equal(eff.rates.N + eff.rates.R + eff.rates.SR + eff.rates.SSR, 100);
});

// Test 9: Idempotent pullId & insufficient tokens whole-batch rejection
test('9. 交易冪等：同 pullId 重送不重扣不重擲；券不足整筆拒絕（十連不降級）', () => {
  const pool = getGachaPoolById('standard');
  const state = makeStateWithTokens('normal', 10);
  const first = executeGachaPull({
    pullId: 'idem-tx-99',
    count: 10,
    seasonId: '2026-12',
    band: 'normal',
    pool,
    saveState: state,
  });
  assert.equal(first.ok, true);
  assert.equal(first.idempotentReplay, false);
  assert.equal(first.nextSaveState.tokensByBand.normal, 0);

  // Replay exact same pullId -> returns same 10 results without deducting again
  const replay = executeGachaPull({
    pullId: 'idem-tx-99',
    count: 10,
    seasonId: '2026-12',
    band: 'normal',
    pool,
    saveState: first.nextSaveState,
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.nextSaveState.tokensByBand.normal, 0);
  assert.deepEqual(
    replay.results.map((r) => r.itemId),
    first.results.map((r) => r.itemId)
  );

  // Insufficient tokens for 10-pull (have 9) -> whole batch rejected, zero tokens spent
  const nineState = makeStateWithTokens('normal', 9);
  const rej = executeGachaPull({
    pullId: 'short-ten',
    count: 10,
    seasonId: '2026-12',
    band: 'normal',
    pool,
    saveState: nineState,
  });
  assert.equal(rej.ok, false);
  assert.equal(rej.reason, 'INSUFFICIENT_TOKENS');
  assert.equal(rej.results.length, 0);
  assert.equal(rej.nextSaveState.tokensByBand.normal, 9);
});

// Test 10: Migration (legacy save -> owns 4 defaults with 'legacy', 0 balances, idempotent, unknown itemId safe)
test('10. 舊存檔遷移：補發預設 4 件（legacy）、帳本歸零、重跑冪等、未知 itemId 不 crash', () => {
  const migrated1 = migrateGachaSaveState({
    ownedCosmeticIds: ['removed_legacy_hat_999'],
    characterLoadouts: {},
  });
  for (const defId of DEFAULT_OWNED_COSMETIC_IDS) {
    assert.ok(migrated1.ownedCosmeticIds.includes(defId), `Missing default item ${defId}`);
    assert.equal(migrated1.firstObtainedSeason[defId], 'legacy');
  }
  assert.ok(migrated1.ownedCosmeticIds.includes('removed_legacy_hat_999'));
  assert.deepEqual(migrated1.tokensByBand, { novice: 0, normal: 0, expert: 0 });
  assert.deepEqual(migrated1.shardsByBand, { novice: 0, normal: 0, expert: 0 });
  assert.equal(migrated1.pullHistory.length, 0);

  // Re-running migration on mutated state must preserve accumulated tokens and not duplicate owned IDs
  migrated1.tokensByBand.normal = 7;
  const migrated2 = migrateGachaSaveState({ gacha: migrated1 });
  assert.equal(migrated2.tokensByBand.normal, 7);
  assert.equal(
    migrated2.ownedCosmeticIds.length,
    new Set(migrated2.ownedCosmeticIds).size,
    'No duplicate owned IDs on re-migration'
  );
  assert.deepEqual(migrated2, migrated1);
});

// Test 11: Zero balance impact — no engine file (other than gacha.ts & index.ts) imports cosmetics/gacha
test('11. 零平衡影響：src/engine/（gacha.ts 與 index.ts 除外）嚴禁 import 造型或扭蛋模組', () => {
  const engineDir = path.resolve(process.cwd(), 'src/engine');
  const files = fs.readdirSync(engineDir).filter((f) => f.endsWith('.ts'));
  for (const file of files) {
    if (file === 'gacha.ts' || file === 'index.ts') continue;
    const raw = fs.readFileSync(path.join(engineDir, file), 'utf-8');
    // Strip block & line comments so JSDoc mentions (e.g. season.ts ledgerKey doc) do not false-positive
    const codeOnly = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.equal(
      /from\s+['"][^'"]*(cosmetics|gacha)[^'"]*['"]|ownedCosmeticIds|characterLoadouts|COSMETIC_ITEMS|GACHA_TUNING/i.test(
        codeOnly
      ),
      false,
      `Engine file src/engine/${file} must not import or reference cosmetics/gacha!`
    );
  }
});

// Test 12: Equip validation (exclusive rejected for wrong char, unowned rejected, replacesBaseBody accepted for owner)
test('12. 穿戴驗證：專屬造型禁穿不符角色、未擁有禁穿、replacesBaseBody 專屬穿戴正確', () => {
  const owned = ['outfit_bobo_nightmarket', 'headgear_sprout_hood'];

  // Exclusive item on wrong character -> rejected
  const wrongChar = validateEquipCosmetic({
    charId: 'ahong',
    slot: 'outfit',
    cosmeticId: 'outfit_bobo_nightmarket',
    ownedCosmeticIds: owned,
  });
  assert.equal(wrongChar.ok, false);
  assert.equal(wrongChar.reason, 'CHARACTER_EXCLUSIVE');

  // Exclusive replacesBaseBody item on matching character -> accepted
  const rightChar = validateEquipCosmetic({
    charId: 'bobo',
    slot: 'outfit',
    cosmeticId: 'outfit_bobo_nightmarket',
    ownedCosmeticIds: owned,
  });
  assert.equal(rightChar.ok, true);

  // Unowned item -> rejected
  const unowned = validateEquipCosmetic({
    charId: 'bobo',
    slot: 'mount',
    cosmeticId: 'mount_diamond_sword',
    ownedCosmeticIds: owned,
  });
  assert.equal(unowned.ok, false);
  assert.equal(unowned.reason, 'NOT_OWNED');

  // Unequip (null) -> always allowed
  const unequip = validateEquipCosmetic({
    charId: 'bobo',
    slot: 'headgear',
    cosmeticId: null,
    ownedCosmeticIds: owned,
  });
  assert.equal(unequip.ok, true);
});

// Test 13: Content & Worldview integrity (§4.8, §4.6, §7.2)
test('13. 內容與世界觀檢核：常駐池 ≥24 件、全槽位 ≥2、全稀有度 ≥4、文案 ≤35 字、圖檔齊全、週末池平日鎖定', () => {
  const stdPool = getGachaPoolById('standard');
  assert.ok(stdPool.itemIds.length >= 24, `Standard pool must have >=24 items, got ${stdPool.itemIds.length}`);

  const slotCounts: Record<string, number> = {};
  const rarityCounts: Record<string, number> = {};
  let exclusiveSsrCount = 0;

  for (const id of stdPool.itemIds) {
    const item = COSMETIC_ITEMS_BY_ID[id];
    assert.ok(item, `Missing cosmetic item ${id}`);
    slotCounts[item.slot] = (slotCounts[item.slot] ?? 0) + 1;
    rarityCounts[item.rarity] = (rarityCounts[item.rarity] ?? 0) + 1;
    if (item.rarity === 'SSR' && item.compatibility !== 'universal') {
      exclusiveSsrCount += 1;
    }
  }

  for (const slot of COSMETIC_SLOT_ORDER) {
    assert.ok((slotCounts[slot] ?? 0) >= 2, `Slot ${slot} must have >=2 items in standard pool`);
  }
  for (const rarity of ALL_RARITIES) {
    assert.ok((rarityCounts[rarity] ?? 0) >= 4, `Rarity ${rarity} must have >=4 items in standard pool`);
  }
  assert.ok(exclusiveSsrCount >= 2, `Standard pool must have >=2 exclusive SSRs, got ${exclusiveSsrCount}`);
  assert.ok(COSMETIC_SETS[0].itemIds.length >= 3, 'Complete set must have >=3 items');

  // Check all items have <= 35 char flavorText & ssrQuote and existing asset file in public/
  for (const item of COSMETIC_ITEMS) {
    assert.ok(
      item.flavorText.length <= 35,
      `flavorText too long (${item.flavorText.length}>35) for ${item.id}: ${item.flavorText}`
    );
    if (item.ssrQuote) {
      assert.ok(
        item.ssrQuote.length <= 35,
        `ssrQuote too long (${item.ssrQuote.length}>35) for ${item.id}: ${item.ssrQuote}`
      );
    }
    const assetFsPath = path.resolve(process.cwd(), 'public', item.assetPath.replace(/^\//, ''));
    assert.ok(fs.existsSync(assetFsPath), `Missing asset file: ${assetFsPath}`);
  }

  // Weekend pool closed on weekday (Monday), open on Saturday (themed event pool for 2026-12-19)
  const weekendPool = getGachaPoolById('weekend_dandan');
  const monday = new Date('2026-12-14T12:00:00+08:00');
  const saturday = new Date('2026-12-19T12:00:00+08:00');
  const sWk = makeStateWithTokens('normal', 10);
  const closedRes = executeGachaPull({
    pullId: 'wk-mon',
    count: 1,
    seasonId: '2026-12',
    band: 'normal',
    pool: weekendPool,
    saveState: sWk,
    now: monday,
  });
  assert.equal(closedRes.ok, false);
  assert.equal(closedRes.reason, 'POOL_CLOSED');

  const openRes = executeGachaPull({
    pullId: 'wk-sat',
    count: 1,
    seasonId: '2026-12',
    band: 'normal',
    pool: weekendPool,
    saveState: sWk,
    now: saturday,
  });
  assert.equal(openRes.ok, true);
});

// Test 14: Season pool derivable rotation & rerun schedule (never permanently closed after 2027-03)
test('14. 賽季池輪替與復刻推導：2027-03 以後不永久關閉，且多池輪替最遲隔 2 季復刻', () => {
  const seasonPool = getGachaPoolById('season_nightmarket');

  // Premiere window (2026-12 ~ 2027-02)
  for (const sId of ['2026-12', '2027-01', '2027-02']) {
    const status = isPoolOpen(seasonPool, sId, undefined, GACHA_POOLS);
    assert.equal(status.open, true, `Expected ${sId} to be open`);
    assert.equal(status.mode, 'premiere', `Expected ${sId} mode to be premiere`);
  }

  // Post-premiere (2027-03 onward): sole season pool stays open in rerun mode (no dead-end tab)
  for (const sId of ['2027-03', '2027-04', '2027-08', '2028-05']) {
    const status = isPoolOpen(seasonPool, sId, undefined, GACHA_POOLS);
    assert.equal(status.open, true, `Expected ${sId} to remain open in rerun mode`);
    assert.equal(status.mode, 'rerun', `Expected ${sId} mode to be rerun`);

    const sPost = makeStateWithTokens('normal', 10);
    const pullRes = executeGachaPull({
      pullId: `post-premiere-${sId}`,
      count: 1,
      seasonId: sId,
      band: 'normal',
      pool: seasonPool,
      saveState: sPost,
    });
    assert.equal(pullRes.ok, true, `Pull on ${sId} should succeed`);
  }

  // Post-premiere featured items become shard-exchangeable
  const exchangeablePost = getExchangeableCosmeticIds(GACHA_POOLS, '2027-03');
  for (const featId of seasonPool.featuredItemIds) {
    assert.ok(
      exchangeablePost.includes(featId),
      `Post-premiere featured item ${featId} should be shard-exchangeable in 2027-03`
    );
  }

  // Multi-pool cyclic rotation: with 2+ season pools, rerunCycleMonths=3 opens at least once every 3 seasons (最遲隔 2 季)
  const dummySecondSeasonPool: GachaPool = {
    ...seasonPool,
    id: 'season_lantern',
    seasonSchedule: {
      premiereSeasonId: '2027-03',
      premiereMonths: 1,
      rerunCycleMonths: 3,
      rerunSlot: 1,
      keepOpenWhenSoleSeasonPool: false,
    },
  };
  const multiPools = [...GACHA_POOLS, dummySecondSeasonPool];
  const cyclicMonths = ['2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08'];
  const statuses = cyclicMonths.map((sId) => isPoolOpen(seasonPool, sId, undefined, multiPools));
  assert.equal(statuses[0].open, true);
  assert.equal(statuses[0].mode, 'rerun');
  assert.equal(statuses[1].open, false);
  assert.equal(statuses[1].mode, 'resting');
  assert.equal(statuses[1].nextOpenSeasonId, '2027-06');
  assert.equal(statuses[2].open, false);
  assert.equal(statuses[2].nextOpenSeasonId, '2027-06');
  assert.equal(statuses[3].open, true);
  assert.equal(statuses[3].mode, 'rerun');
});

console.log(`\n📊 Gacha Unit Tests Summary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
