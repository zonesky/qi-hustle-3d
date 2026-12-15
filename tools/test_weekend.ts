import assert from 'node:assert/strict';
import {
  EPISODES,
  GACHA_POOLS_BY_ID,
  ITEMS_BY_ID,
  LICENSE_TUNING,
  WEEKEND_EVENTS,
  WEEKEND_EVENTS_BY_ID,
  WEEKEND_TUNING,
  resolveLicenseModifiers,
} from '../src/data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  LocalLeaderboardService,
  buildCupBoardSnapshot,
  calculateOrderScore,
  compareCupPerformance,
  computeCappedPracticeReward,
  computeCupPoints,
  computeCupSeed,
  createDefaultGachaSaveState,
  createDefaultLeaderboardSaveState,
  createDefaultWeekendProgress,
  createPrng,
  executeGachaPull,
  generateOrderForSlot,
  getCalendarState,
  getLimitedOrderTemplatesForEvent,
  getUpcomingWeekendSchedule,
  grantGachaTokens,
  isPoolOpen,
  markCupClaimRewarded,
  migrateRunSnapshot,
  migrateWeekendProgress,
  recordCupAttemptResult,
  recordCupAttemptStart,
  recordCupInLeaderboardState,
  recordEventParticipation,
  recordGossipEpisodeSeen,
  recordLimitedOrderCompletion,
  resolveCupLicenseId,
  resolveWeekendSchedule,
  setClockForTest,
  settleCupRewardsIfNeeded,
} from '../src/engine';
import type { BoardCell, CupRecord } from '../src/types';
import { META_SCHEMA_VERSION } from '../src/store/storeHelpers';

let passed = 0;
function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`  ✅ ${name}`);
    });
}

async function main() {
  console.log('🧪 Running Weekend Special Gameplay & Event Rerun Tests (Issue #18)...');

  // 1. Time & Asia/Taipei Calendar Boundaries
  await test('Fri 23:59 / Sat 00:00 / Sun 23:59 / Mon 00:00 (Asia/Taipei) branching is timezone-invariant', () => {
    const fri2359 = getCalendarState(new Date('2026-12-18T23:59:59+08:00'));
    assert.equal(fri2359.isWeekend, false);
    assert.equal(fri2359.weekday, 5);
    assert.equal(fri2359.nextWeekendId, '2026-12-19');
    assert.equal(fri2359.daysUntilWeekend, 1);

    const sat0000 = getCalendarState(new Date('2026-12-19T00:00:00+08:00'));
    assert.equal(sat0000.isWeekend, true);
    assert.equal(sat0000.weekday, 6);
    assert.equal(sat0000.weekendId, '2026-12-19');
    assert.equal(sat0000.daysUntilWeekend, 0);

    // Same instant expressed in UTC (Fri 16:00Z = Sat 00:00+08:00)
    const satViaUtc = getCalendarState(new Date('2026-12-18T16:00:00Z'));
    assert.equal(satViaUtc.isWeekend, true);
    assert.equal(satViaUtc.weekendId, '2026-12-19');

    const sun2359 = getCalendarState(new Date('2026-12-20T23:59:59+08:00'));
    assert.equal(sun2359.isWeekend, true);
    assert.equal(sun2359.weekday, 0);
    assert.equal(sun2359.weekendId, '2026-12-19');

    const mon0000 = getCalendarState(new Date('2026-12-21T00:00:00+08:00'));
    assert.equal(mon0000.isWeekend, false);
    assert.equal(mon0000.weekday, 1);
    assert.equal(mon0000.weekendId, '2026-12-19');
    assert.equal(mon0000.nextWeekendId, '2026-12-26');
    assert.equal(mon0000.daysUntilWeekend, 5);
  });

  // 2. Schedule Rotation, Max Rerun Gap <= 6 weeks, Missing Event Fallback
  await test('Fixed rotation schedule guarantees rerun gap <= 6 weeks & degrades missing event to Free Market', () => {
    assert.ok(WEEKEND_TUNING.eventRotation.length <= WEEKEND_TUNING.maxRerunGapWeeks);

    const first = resolveWeekendSchedule('2026-12-19');
    assert.equal(first.isFreeMarketFallback, false);
    assert.equal(first.event?.eventId, 'evt_dandan_market');
    assert.equal(first.isFirstRun, true);
    assert.equal(first.editionNumber, 1);

    // 4 weeks later -> rerun of evt_dandan_market
    const rerun = resolveWeekendSchedule('2027-01-16');
    assert.equal(rerun.event?.eventId, 'evt_dandan_market');
    assert.equal(rerun.isFirstRun, false);
    assert.equal(rerun.editionNumber, 2);

    // Upcoming 2 editions preview on a weekday
    const upcoming = getUpcomingWeekendSchedule(new Date('2026-12-16T12:00:00+08:00'), 2);
    assert.equal(upcoming.length, 2);
    assert.equal(upcoming[0].weekendId, '2026-12-19');
    assert.equal(upcoming[1].weekendId, '2026-12-26');

    // Missing eventId degrades cleanly to Free Market
    const missing = resolveWeekendSchedule('2026-12-19', {
      rotation: ['evt_does_not_exist'],
    });
    assert.equal(missing.isFreeMarketFallback, true);
    assert.equal(missing.event, null);
  });

  // 3. Weekend Practice Daily Cap
  await test('Weekend practice daily reward cap stops rewarding once cap is reached', () => {
    let prog = createDefaultWeekendProgress();
    const r1 = computeCappedPracticeReward(prog, '2026-12-19', 15, 600);
    assert.equal(r1.goldAwarded, 15);
    prog = r1.nextProgress;

    const r2 = computeCappedPracticeReward(prog, '2026-12-19', 15, 600);
    assert.equal(r2.goldAwarded, 15);
    prog = r2.nextProgress;

    // Gold cap (30) reached -> goldAwarded = 0
    const r3 = computeCappedPracticeReward(prog, '2026-12-19', 15, 600);
    assert.equal(r3.goldAwarded, 0);
    assert.equal(r3.capReached, true);
    prog = r3.nextProgress;

    // 4th run exceeds runs cap (3) -> 0 gold & 0 score
    const r4 = computeCappedPracticeReward(prog, '2026-12-19', 10, 500);
    assert.equal(r4.goldAwarded, 0);
    assert.equal(r4.scoreAwarded, 0);
    assert.equal(r4.capReached, true);
  });

  // 4. Cup Seed, Fixed License, Points Formula & Tie-Breaker
  await test('Cup seed & fixed license are deterministic per (weekendId, band) and differ across bands', () => {
    const ev = WEEKEND_EVENTS_BY_ID.evt_dandan_market;
    const s1 = computeCupSeed('2026-12-19', 'normal', ev.cup.seedSalt);
    const s2 = computeCupSeed('2026-12-19', 'normal', ev.cup.seedSalt);
    const sExpert = computeCupSeed('2026-12-19', 'expert', ev.cup.seedSalt);
    assert.equal(s1, s2);
    assert.notEqual(s1, sExpert);

    const lic1 = resolveCupLicenseId('2026-12-19', 'normal', ev);
    const lic2 = resolveCupLicenseId('2026-12-19', 'normal', ev);
    assert.equal(lic1, lic2);
    assert.ok(WEEKEND_TUNING.cupLicensePool.includes(lic1));
  });

  await test('Cup points formula & tie-breaker (points DESC -> stepsUsed ASC -> elapsedSec ASC)', () => {
    const pScore = computeCupPoints({
      milestoneKind: 'score',
      milestoneValue: 1800,
      milestoneTarget: 1800,
      stepsUsed: 20,
      stepLimit: 24,
    });
    // 1000 * 1.0 + 4 * 5 = 1020
    assert.equal(pScore, 1020);

    // Ratio capped at 2.5
    const pCapped = computeCupPoints({
      milestoneKind: 'score',
      milestoneValue: 999999,
      milestoneTarget: 1800,
      stepsUsed: 24,
      stepLimit: 24,
    });
    assert.equal(pCapped, 2500);

    // Tie-breaker: same points -> fewer steps wins; same steps -> fewer seconds wins
    assert.ok(
      compareCupPerformance(
        { points: 1000, stepsUsed: 18, elapsedSec: 90 },
        { points: 1000, stepsUsed: 20, elapsedSec: 50 }
      ) < 0
    );
    assert.ok(
      compareCupPerformance(
        { points: 1000, stepsUsed: 18, elapsedSec: 60 },
        { points: 1000, stepsUsed: 18, elapsedSec: 75 }
      ) < 0
    );
  });

  // 5. Cup Attempts, Best Score, Leaderboard Isolation & Monday Settlement
  await test('Cup attempts counted on start, best score submitted to Cup board, Monday settlement idempotent', async () => {
    const ev = WEEKEND_EVENTS_BY_ID.evt_dandan_market;
    let prog = createDefaultWeekendProgress();
    prog = recordCupAttemptStart(prog, '2026-12-19', ev, false);
    assert.equal(prog.participated['2026-12-19'].cupAttempts, 1);

    const res1 = recordCupAttemptResult(
      prog,
      '2026-12-19',
      ev,
      { points: 1100, milestoneValue: 1900, stepsUsed: 20, elapsedSec: 80, finishedAt: '2026-12-19T12:00:00+08:00' },
      false
    );
    assert.equal(res1.improvedBest, true);
    prog = res1.progress;

    // Worse run does not overwrite cupBest
    const res2 = recordCupAttemptResult(
      prog,
      '2026-12-19',
      ev,
      { points: 900, milestoneValue: 1500, stepsUsed: 22, elapsedSec: 90, finishedAt: '2026-12-19T13:00:00+08:00' },
      false
    );
    assert.equal(res2.improvedBest, false);
    assert.equal(res2.progress.participated['2026-12-19'].cupBest?.points, 1100);

    // Submit CupRecord via LocalLeaderboardService (isolated from main season runs)
    let lb = createDefaultLeaderboardSaveState();
    const svc = new LocalLeaderboardService({
      getState: () => lb,
      setState: (next) => {
        lb = next;
      },
      now: () => new Date('2026-12-19T14:00:00+08:00'),
    });
    const cupRec: CupRecord = {
      runId: 'cup-run-1',
      weekendId: '2026-12-19',
      eventId: ev.eventId,
      band: 'normal',
      tierLevel: 4,
      licenseId: 'license_shaker',
      seed: 'seed-1',
      milestoneKind: 'score',
      milestoneValue: 2200,
      milestoneTarget: 1800,
      stepsUsed: 18,
      elapsedSec: 70,
      points: 1252,
      finishedAt: '2026-12-19T14:00:00+08:00',
    };
    const sub1 = await svc.submitCupRecord(cupRec);
    assert.equal(sub1.accepted, true);
    assert.equal(sub1.duplicate, false);
    const subDup = await svc.submitCupRecord(cupRec);
    assert.equal(subDup.duplicate, true);
    assert.equal(lb.runs.length, 0); // Main season runs untouched!

    const cupBoard = await svc.fetchCupBoard('2026-12-19', 'normal');
    assert.equal(cupBoard.boardKind, 'cup');
    assert.ok(cupBoard.selfRow !== null);
    assert.ok(cupBoard.rows.some((r) => r.isNpc && r.npcSubtitle?.includes('街坊')));

    // Still Sunday -> not settled yet
    const sunSettle = settleCupRewardsIfNeeded({
      state: lb,
      now: new Date('2026-12-20T22:00:00+08:00'),
    });
    assert.equal(sunSettle.newlySettledClaims.length, 0);

    // Monday -> settled once, claim is strictly idempotent
    const monSettle = settleCupRewardsIfNeeded({
      state: lb,
      now: new Date('2026-12-21T08:00:00+08:00'),
    });
    assert.equal(monSettle.newlySettledClaims.length, 1);
    const c1 = markCupClaimRewarded(monSettle.nextState, '2026-12-19', 'normal');
    assert.equal(c1.newlyClaimed, true);
    const c2 = markCupClaimRewarded(c1.nextState, '2026-12-19', 'normal');
    assert.equal(c2.newlyClaimed, false);
  });

  // 6. Limited Orders + Black Market Multiplier + Cross-Edition Cumulative Idempotent Milestones
  await test('Weekend bounty slot spawns limited order (suppresses errand) and preserves Black Market 2x mult', () => {
    const templates = getLimitedOrderTemplatesForEvent('evt_dandan_market');
    const mods = resolveLicenseModifiers('license_blackmarket');

    // Even on odd bountyRefreshCount (where errand would normally spawn), limited order takes priority
    const gen = generateOrderForSlot({
      slotType: 'bounty',
      day: 3,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng: createPrng('wk-lo-test'),
      licenseId: 'license_blackmarket',
      licenseModifiers: mods,
      bountyRefreshCount: 1,
      band: 'normal',
      weekendLimitedOrder: { eventId: 'evt_dandan_market', templates },
    });
    assert.equal(gen.order.errand, undefined);
    assert.ok(gen.order.limitedOrder);
    assert.equal(gen.order.limitedOrder?.blackMarketBoosted, true);

    // Compare order score with vs without Black Market
    const normalGen = generateOrderForSlot({
      slotType: 'bounty',
      day: 3,
      activeSpawners: ['spawner_tea', 'spawner_alchemy'],
      prng: createPrng('wk-lo-test'),
      licenseId: 'license_shaker',
      bountyRefreshCount: 1,
      band: 'normal',
      weekendLimitedOrder: { eventId: 'evt_dandan_market', templates },
    });
    assert.equal(
      gen.order.bonusChips,
      Math.round(normalGen.order.bonusChips * LICENSE_TUNING.blackmarket.darkCuisineOrderMult)
    );

    const dummyBoard: BoardCell[][] = [[
      { row: 0, col: 0, terrain: 'NORMAL', obstacle: 'NONE', itemId: gen.order.requirements[0].itemId, isLocked: false },
    ]];
    const matchedCells: BoardCell[] = gen.order.requirements.flatMap((r, idx) =>
      Array.from({ length: r.count }, (_, j) => ({
        row: 0,
        col: idx + j,
        terrain: 'NORMAL' as const,
        obstacle: 'NONE' as const,
        itemId: r.itemId,
        isLocked: false,
      }))
    );
    const bmScore = calculateOrderScore({
      order: gen.order,
      matchedCells,
      board: dummyBoard,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_dark_alchemy',
      licenseId: 'license_blackmarket',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('score-bm'),
    });
    const normScore = calculateOrderScore({
      order: normalGen.order,
      matchedCells,
      board: dummyBoard,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_boba_king',
      licenseId: 'license_shaker',
      stepsLeft: 10,
      isFeverActive: false,
      prng: createPrng('score-bm'),
    });
    assert.ok(bmScore.breakdown.finalScore > normScore.breakdown.finalScore * 1.8);

    // Cross-edition cumulative milestones [3, 6, 10] & strict idempotency
    let prog = createDefaultWeekendProgress();
    const ev = WEEKEND_EVENTS_BY_ID.evt_dandan_market;
    for (let i = 0; i < 2; i++) {
      prog = recordLimitedOrderCompletion(prog, '2026-12-19', ev, 'dandan').progress;
    }
    assert.equal(prog.limitedOrderMilestonesClaimed.length, 0);
    // 3rd order in rerun edition (2027-01-16) triggers milestone 3!
    const m3 = recordLimitedOrderCompletion(prog, '2027-01-16', ev, 'dandan');
    assert.equal(m3.totalForEvent, 3);
    assert.equal(m3.newlyClaimedMilestones.length, 1);
    assert.equal(m3.newlyClaimedMilestones[0].count, 3);
    // Clock rollback to 2026-12-19 does NOT re-award milestone 3
    const m4 = recordLimitedOrderCompletion(m3.progress, '2026-12-19', ev, 'dandan');
    assert.equal(m4.newlyClaimedMilestones.length, 0);
  });

  // 7. Weekend Gacha Pool Window & Per-(Pool, Band) Rerun Pity Retention
  await test('Weekend gacha pool closes on weekday and preserves pity across reruns without cross-band transfer', () => {
    const pool = GACHA_POOLS_BY_ID.weekend_dandan;
    assert.ok(pool);

    // Weekday -> closed
    const weekdayCheck = isPoolOpen(pool, '2026-12', new Date('2026-12-16T12:00:00+08:00'));
    assert.equal(weekdayCheck.open, false);

    // Matching first-run weekend (2026-12-19) -> open
    const sat1 = new Date('2026-12-19T12:00:00+08:00');
    assert.equal(isPoolOpen(pool, '2026-12', sat1).open, true);

    // Different event weekend (2026-12-26 = mimi) -> dandan pool resting
    const satMimi = new Date('2026-12-26T12:00:00+08:00');
    assert.equal(isPoolOpen(pool, '2026-12', satMimi).open, false);

    // Pull 1x on first run in 'normal' band
    let gacha = createDefaultGachaSaveState();
    gacha = grantGachaTokens(gacha, {
      activeBand: 'normal',
      targetBand: 'normal',
      amount: 5,
      source: 'test',
    }).nextSaveState;
    const pull1 = executeGachaPull({
      pullId: 'wk-p1',
      count: 1,
      seasonId: '2026-12',
      band: 'normal',
      pool,
      saveState: gacha,
      now: sat1,
    });
    assert.equal(pull1.ok, true);
    const keyNormal = `${pool.id}:normal`;
    const keyExpert = `${pool.id}:expert`;
    const pityAfterFirst = pull1.nextSaveState.pityByPoolBand?.[keyNormal];
    assert.ok(pityAfterFirst);
    // Expert band pity remains untouched (no cross-band transfer)
    assert.equal(pull1.nextSaveState.pityByPoolBand?.[keyExpert], undefined);

    // Rerun 4 weeks later (2027-01-16) -> pool opens again & continues pity!
    const satRerun = new Date('2027-01-16T12:00:00+08:00');
    assert.equal(isPoolOpen(pool, '2027-01', satRerun).open, true);
    const pull2 = executeGachaPull({
      pullId: 'wk-p2',
      count: 1,
      seasonId: '2027-01',
      band: 'normal',
      pool,
      saveState: pull1.nextSaveState,
      now: satRerun,
    });
    assert.equal(pull2.ok, true);
    assert.ok(pull2.nextSaveState.pityByPoolBand?.[keyNormal]);
  });

  // 8. Gossip Archive, Affinity, and Worldview Copy Guardrail (<= 35 chars/line)
  await test('Gossip archive replay, affinity accumulation, and <= 35-char worldview copy guardrail', () => {
    const gossipEps = EPISODES.filter((e) => e.category === 'weekend_gossip');
    assert.equal(gossipEps.length, 8);
    for (const ep of gossipEps) {
      for (const line of ep.lines) {
        assert.ok(
          line.text.length <= 35,
          `Episode ${ep.id} line exceeds 35 chars (${line.text.length}): ${line.text}`
        );
      }
    }

    const ev = WEEKEND_EVENTS_BY_ID.evt_mimi_tipsy_date;
    let prog = createDefaultWeekendProgress();
    const g1 = recordGossipEpisodeSeen(prog, '2026-12-26', ev, 'ep_wk_mimi_01', 'mimi');
    assert.equal(g1.firstTimeSeen, true);
    assert.equal(g1.affinityGained, WEEKEND_TUNING.affinityPerEpisode);
    assert.ok(g1.progress.gossipArchive.includes('ep_wk_mimi_01'));

    // Re-watching in rerun does not double-grant affinity
    const g2 = recordGossipEpisodeSeen(g1.progress, '2027-01-23', ev, 'ep_wk_mimi_01', 'mimi');
    assert.equal(g2.firstTimeSeen, false);
    assert.equal(g2.affinityGained, 0);
    assert.equal(g2.progress.affinity.mimi, WEEKEND_TUNING.affinityPerEpisode);
  });

  // 9. First-Run vs Rerun Stamps & Save Migration / Corruption Recovery
  await test('First-run vs rerun stamps, v7->v8 snapshot migration, and corrupted weekend block recovery', () => {
    const ev = WEEKEND_EVENTS_BY_ID.evt_dandan_market;
    // Player A participates on firstRunWeekendId -> isFirstRun = true
    const progA = recordEventParticipation(createDefaultWeekendProgress(), '2026-12-19', ev);
    assert.equal(progA.eventStamps[ev.eventId].isFirstRun, true);
    assert.equal(progA.eventStamps[ev.eventId].editionsPlayed, 1);

    // Player B misses first run and joins on rerun (2027-01-16) -> isFirstRun = false
    const progB = recordEventParticipation(createDefaultWeekendProgress(), '2027-01-16', ev);
    assert.equal(progB.eventStamps[ev.eventId].isFirstRun, false);
    assert.equal(progB.eventStamps[ev.eventId].editionsPlayed, 1);

    // Schema versions bumped cleanly
    assert.equal(CURRENT_RUN_SCHEMA_VERSION, 8);
    assert.equal(META_SCHEMA_VERSION, 5);

    // Corrupted weekend block rebuilds cleanly
    const recovered = migrateWeekendProgress('corrupted-string' as unknown);
    assert.deepEqual(recovered.participated, {});
    assert.deepEqual(recovered.eventStamps, {});

    // Legacy v7 snapshot migrates to v8 with runMode = 'main'
    const v7Snap = {
      schemaVersion: 7,
      prngState: createPrng('legacy-v7'),
      day: 3,
      starterId: 'starter_boba_king',
      licenseId: 'license_shaker',
      board: [[]],
      rows: 1,
      cols: 0,
      jokers: [],
      stepsLeft: 10,
      stageScore: 100,
      targetScore: 500,
      shopGold: 5,
      orders: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: [],
      phase: 'IDLE',
      updatedAt: 1700000000000,
    };
    const migrated = migrateRunSnapshot(v7Snap);
    assert.ok(migrated);
    assert.equal(migrated?.schemaVersion, 8);
    assert.equal(migrated?.runMode, 'main');
  });

  // Verify every event's limited order itemIds exist in ITEMS_BY_ID
  await test('All weekend limited order templates reference valid itemIds', () => {
    for (const ev of WEEKEND_EVENTS) {
      const tpls = getLimitedOrderTemplatesForEvent(ev.eventId);
      assert.ok(tpls.length > 0, `Event ${ev.eventId} must have limited order templates`);
      for (const tpl of tpls) {
        for (const req of tpl.requirements) {
          assert.ok(ITEMS_BY_ID[req.itemId], `Unknown itemId ${req.itemId} in ${tpl.id}`);
        }
      }
    }
  });

  setClockForTest(null);
  console.log(`🎉 All ${passed} weekend tests passed!`);
}

main().catch((err) => {
  console.error('❌ Weekend test failed:', err);
  process.exit(1);
});
