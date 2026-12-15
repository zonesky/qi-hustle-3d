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
import {
  META_SCHEMA_VERSION,
  PARKED_MAIN_RUN_KEY,
  STORAGE_KEY,
  buildSettlementPatch,
} from '../src/store/storeHelpers';
import { useGameStore } from '../src/store/useGameStore';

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
    // B3: bonusChips is NOT pre-multiplied in orders.ts; Black Market darkCuisineOrderMult (x2) applies exactly once in scoring.ts
    assert.equal(gen.order.bonusChips, normalGen.order.bonusChips);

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
    // Compare with identical starterId so ONLY Black Market darkCuisineOrderMult (x2) differs
    const bmScore = calculateOrderScore({
      order: gen.order,
      matchedCells,
      board: dummyBoard,
      jokers: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      starterId: 'starter_boba_king',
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
    assert.equal(
      bmScore.breakdown.finalScore,
      Math.round(normScore.breakdown.finalScore * LICENSE_TUNING.blackmarket.darkCuisineOrderMult)
    );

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

  // Verify every event's limited order itemIds exist in ITEMS_BY_ID & gossip has no unlockClueId (N5)
  await test('All weekend limited order templates reference valid itemIds and gossip has no main unlockClueId', () => {
    for (const ev of WEEKEND_EVENTS) {
      const tpls = getLimitedOrderTemplatesForEvent(ev.eventId);
      assert.ok(tpls.length > 0, `Event ${ev.eventId} must have limited order templates`);
      for (const tpl of tpls) {
        for (const req of tpl.requirements) {
          assert.ok(ITEMS_BY_ID[req.itemId], `Unknown itemId ${req.itemId} in ${tpl.id}`);
        }
      }
    }
    const gossipEps = EPISODES.filter((e) => e.category === 'weekend_gossip');
    for (const ep of gossipEps) {
      assert.equal(ep.rewards?.unlockClueId, undefined, `Gossip ${ep.id} must not unlock main clues`);
    }
  });

  // Setup lightweight localStorage mock for Zustand store integration tests (B1-B10, N1-N7)
  const memStorage = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => memStorage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memStorage.set(k, v);
    },
    removeItem: (k: string) => {
      memStorage.delete(k);
    },
    clear: () => memStorage.clear(),
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mockLocalStorage,
    setTimeout,
    clearTimeout,
  };

  function resetStoreForIntegration(overrides: Partial<ReturnType<typeof useGameStore.getState>> = {}) {
    memStorage.clear();
    useGameStore.setState({
      phase: 'IDLE',
      activeRunMode: 'main',
      activeWeekendId: null,
      activeWeekendEventId: null,
      practiceStartDateTaipei: null,
      activeCupSession: null,
      pendingWeekendGossipReward: null,
      showWeekendMarket: false,
      showEventCodex: false,
      showSeasonSelect: false,
      showSeasonSummary: false,
      showStarterSelect: false,
      lastCupSettlement: null,
      settlement: null,
      highestClearDay: 3,
      hasCompletedFirstLicensePick: true,
      selectedDifficultyTier: 4,
      season: {
        ...useGameStore.getState().season,
        seasonId: '2026-12',
        band: 'normal',
        selectedTier: 4,
      },
      weekend: createDefaultWeekendProgress(),
      leaderboard: createDefaultLeaderboardSaveState(),
      board: [],
      orders: [],
      ...overrides,
    });
  }

  // 11. B1 & B10: Cup settlement clears board (cannot continue as main) and writes cupOutbox without touching main runs
  await test('Store B1 & B10: Cup settlement isolates main leaderboard runs, clears board, and queues cupOutbox', () => {
    const sat = new Date('2026-12-19T14:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration();

    const started = useGameStore.getState().startWeekendCupRun(sat);
    assert.equal(started, true);
    assert.equal(useGameStore.getState().activeRunMode, 'weekend_cup');
    assert.ok(useGameStore.getState().board.length > 0);

    // Simulate some progress and settle
    useGameStore.setState({ stageScore: 950, stepTickCount: 12 });
    const rec = useGameStore.getState().settleWeekendCupRun({ abandoned: false });
    assert.ok(rec && rec.points > 0);

    const after = useGameStore.getState();
    assert.equal(after.activeRunMode, 'main');
    assert.equal(after.board.length, 0, 'Settled cup board must be cleared when no parked main run');
    assert.equal(after.leaderboard.runs.length, 0, 'Main leaderboard runs must remain untouched');
    assert.equal(after.leaderboard.cupRecords?.length, 1);
    assert.ok(
      after.leaderboard.cupOutbox?.includes(rec!.runId),
      'Cup runId must be recorded in cupOutbox (§6)'
    );

    // Closing market ("先看茶舖") and attempting board interaction cannot settle a main run
    after.dismissCupSettlement();
    useGameStore.getState().closeWeekendMarket();
    useGameStore.getState().tapCell(0, 0);
    assert.equal(useGameStore.getState().leaderboard.runs.length, 0);
  });

  // 12. B2: Cross-boundary Friday main run is parked on Weekend Cup/Practice start and restored on settle
  await test('Store B2: Friday main run is parked before weekend mode and restored seamlessly on settle', () => {
    const sat = new Date('2026-12-19T10:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration({
      day: 5,
      stageScore: 777,
      stepsLeft: 9,
      licenseId: 'license_blackmarket',
      starterId: 'starter_dark_alchemy',
      board: [
        [
          { row: 0, col: 0, terrain: 'NORMAL', obstacle: 'NONE', itemId: 'tea_3', isLocked: false },
        ],
      ],
      rows: 1,
      cols: 1,
      orders: [],
    });

    const started = useGameStore.getState().startWeekendCupRun(sat);
    assert.equal(started, true);
    assert.ok(memStorage.has(PARKED_MAIN_RUN_KEY), 'Friday main run must be parked');
    assert.equal(useGameStore.getState().activeRunMode, 'weekend_cup');

    // Settle Cup -> Friday main run must be restored intact!
    useGameStore.getState().settleWeekendCupRun({ abandoned: false });
    const restored = useGameStore.getState();
    assert.equal(restored.activeRunMode, 'main');
    assert.equal(restored.day, 5);
    assert.equal(restored.stageScore, 777);
    assert.equal(restored.stepsLeft, 9);
    assert.equal(restored.licenseId, 'license_blackmarket');
    assert.equal(restored.board[0]?.[0]?.itemId, 'tea_3');
    assert.equal(memStorage.has(PARKED_MAIN_RUN_KEY), false);
  });

  // 13. B4: Cross-boundary Sunday->Monday Cup finish re-evaluates & upgrades Monday settlement claim
  await test('Store B4: Sunday cup run finished on Monday updates Monday settlement rank/rewards without clawback', () => {
    const sun = new Date('2026-12-20T23:55:00+08:00');
    setClockForTest(() => new Date(sun.getTime()));
    resetStoreForIntegration();

    // Attempt 1 on Sunday with low score
    useGameStore.getState().startWeekendCupRun(sun);
    useGameStore.setState({ stageScore: 100, stepTickCount: 24 });
    useGameStore.getState().settleWeekendCupRun({ abandoned: false });

    // Monday 00:01: settle initial claim (low score -> participant only)
    const mon1 = new Date('2026-12-21T00:01:00+08:00');
    setClockForTest(() => new Date(mon1.getTime()));
    const s1 = settleCupRewardsIfNeeded({ state: useGameStore.getState().leaderboard, now: mon1 });
    assert.equal(s1.newlySettledClaims.length, 1);
    const claimed = markCupClaimRewarded(s1.nextState, '2026-12-19', 'normal', mon1);
    useGameStore.setState({ leaderboard: claimed.nextState });

    // Simulate a Sunday-started cup session finishing on Monday 00:05 with a massive score (Top 3!)
    const mon2 = new Date('2026-12-21T00:05:00+08:00');
    setClockForTest(() => new Date(mon2.getTime()));
    useGameStore.setState({
      activeRunMode: 'weekend_cup',
      activeWeekendId: '2026-12-19',
      activeWeekendEventId: 'evt_dandan_market',
      stageScore: 4500,
      stepTickCount: 5,
      activeCupSession: {
        runId: 'sun-to-mon-top3',
        weekendId: '2026-12-19',
        eventId: 'evt_dandan_market',
        band: 'normal',
        tierLevel: 4,
        licenseId: 'license_shaker',
        seed: 'wkcup:2026-12-19:normal:dandan-gold-market',
        milestoneKind: 'score',
        milestoneTarget: 1800,
        stepLimit: 24,
        startedAtMs: sun.getTime(),
        accumulatedPlaySec: 25,
        lastActivityAtMs: mon2.getTime(),
        obstaclesCleared: 0,
        maxTierReached: 3,
        ordersDelivered: 2,
        isPracticeAttempt: false,
      },
    });
    useGameStore.getState().settleWeekendCupRun({ abandoned: false });
    const updatedClaim = useGameStore
      .getState()
      .leaderboard.cupClaims?.find((c) => c.weekendId === '2026-12-19' && c.band === 'normal');
    assert.ok(updatedClaim);
    assert.ok(updatedClaim!.rewardIds.includes('wk_cup_participant'), 'Must never claw back claimed reward');
    assert.ok(updatedClaim!.rewardIds.includes('wk_cup_top3'), 'Upgraded Top 3 reward must be unlocked');
    assert.equal(updatedClaim!.claimedAt, null, 'Upgraded claim must be claimable');
  });

  // 14. B5: Abandoning a Cup run counts attempt but NEVER records a score to leaderboard
  await test('Store B5: Abandoning Weekend Cup consumes attempt but writes zero leaderboard records', () => {
    const sat = new Date('2026-12-19T15:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration();

    useGameStore.getState().startWeekendCupRun(sat);
    useGameStore.setState({ stageScore: 2000, stepTickCount: 10 });
    const rec = useGameStore.getState().settleWeekendCupRun({ abandoned: true });
    assert.equal(rec, null);
    assert.equal(useGameStore.getState().weekend.participated['2026-12-19']?.cupAttempts, 1);
    assert.equal(useGameStore.getState().leaderboard.cupRecords?.length, 0);
    assert.equal(useGameStore.getState().lastCupSettlement, null);
  });

  // 15. B6 & B7 & B8: Practice cap keyed by start date, first-run stamp, pre-premiere fallback, and band gate
  await test('Store B6, B7 & B8: Practice start-date cap, first-run stamp on market/practice, pre-premiere fallback, band lock gate', () => {
    // B7: Before firstRunWeekendId (2026-12-12 < 2026-12-19) -> Free Market fallback
    const preSched = resolveWeekendSchedule('2026-12-12');
    assert.equal(preSched.isFreeMarketFallback, true);
    assert.equal(preSched.event, null);

    // B8: Unlocked season band blocks Cup start and opens season select
    const sat = new Date('2026-12-19T11:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration({
      season: { ...useGameStore.getState().season, band: null },
    });
    const cupBlocked = useGameStore.getState().startWeekendCupRun(sat);
    assert.equal(cupBlocked, false);
    assert.equal(useGameStore.getState().showSeasonSelect, true);

    // B7: Opening weekend market on firstRunWeekendId stamps isFirstRun = true
    resetStoreForIntegration({ selectedDifficultyTier: 8 });
    useGameStore.getState().openWeekendMarket();
    assert.equal(useGameStore.getState().weekend.eventStamps.evt_dandan_market?.isFirstRun, true);

    // B8: Practice clamps tier (selectedDifficultyTier=8 in normal band -> clamped to 6)
    const sun = new Date('2026-12-20T23:50:00+08:00');
    setClockForTest(() => new Date(sun.getTime()));
    const pracStarted = useGameStore.getState().startWeekendPracticeRun(2, sun);
    assert.equal(pracStarted, true);
    assert.ok(useGameStore.getState().tierAtDayStart <= 6, 'Practice tier must be clamped to band max');
    assert.equal(useGameStore.getState().practiceStartDateTaipei, '2026-12-20');

    // B6: Settle Sunday practice on Monday -> cap ledger keyed to Sunday (2026-12-20), mode reset to main
    const mon = new Date('2026-12-21T00:10:00+08:00');
    setClockForTest(() => new Date(mon.getTime()));
    const patch = buildSettlementPatch(useGameStore.getState(), true);
    useGameStore.setState(patch);
    assert.equal(useGameStore.getState().activeRunMode, 'main');
    assert.equal(useGameStore.getState().weekend.practiceDaily?.dateTaipei, '2026-12-20');
  });

  // 16. B9 & N4 & N7: Corrupted Cup snapshot never falls through to main; crash resume preserves board & caps offline elapsedSec
  await test('Store B9, N4 & N7: Corrupted cup snapshot rejected; crash resume keeps board & caps offline elapsedSec', () => {
    const sat = new Date('2026-12-19T12:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration();

    // B9: Corrupted weekend_cup snapshot with null activeCupSession -> migrateRunSnapshot returns null
    const badSnap = {
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      prngState: createPrng('bad'),
      day: 4,
      starterId: 'starter_boba_king',
      licenseId: 'license_shaker',
      board: [[]],
      rows: 1,
      cols: 0,
      jokers: [],
      stepsLeft: 10,
      stageScore: 0,
      targetScore: 100,
      shopGold: 0,
      orders: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: [],
      runMode: 'weekend_cup',
      weekendId: '2026-12-19',
      activeCupSession: null,
      phase: 'IDLE',
      updatedAt: sat.getTime(),
    };
    assert.equal(migrateRunSnapshot(badSnap), null);

    // N4 & N7: Start Cup, simulate 15-minute crash/reload -> board preserved & elapsedSec <= 60s
    useGameStore.getState().startWeekendCupRun(sat);
    const savedBoardBefore = JSON.stringify(useGameStore.getState().board);
    const savedRunId = useGameStore.getState().activeCupSession?.runId;
    assert.ok(memStorage.has(STORAGE_KEY));

    const fifteenMinLater = new Date(sat.getTime() + 15 * 60 * 1000);
    setClockForTest(() => new Date(fifteenMinLater.getTime()));
    useGameStore.getState().hydrateFromStorage();
    assert.equal(useGameStore.getState().activeRunMode, 'weekend_cup');
    assert.equal(useGameStore.getState().activeCupSession?.runId, savedRunId);
    assert.equal(JSON.stringify(useGameStore.getState().board), savedBoardBefore);

    const rec = useGameStore.getState().settleWeekendCupRun({ abandoned: false });
    assert.ok(rec);
    assert.ok(rec!.elapsedSec <= 60, `Crash gap must not inflate elapsedSec (got ${rec!.elapsedSec})`);
  });

  // 17. N1, N2, N3 & N7: Gossip slice gating, legacy weekend gacha resting, NPC milestone scaling, novice weekend D1, weekday block
  await test('Store N1, N2, N3 & N7: Gossip gating, legacy pool rest, NPC milestone scaling, novice weekend D1 & weekday block', () => {
    const sat = new Date('2026-12-19T12:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration();

    // N2: Legacy generic 'weekend' pool rests when themed event pool is active
    assert.equal(isPoolOpen(GACHA_POOLS_BY_ID.weekend, '2026-12', sat).open, false);
    assert.equal(isPoolOpen(GACHA_POOLS_BY_ID.weekend_dandan, '2026-12', sat).open, true);

    // N1: Unowned archive replay rejected; wrong-weekend episode rejected; affinity granted on completion
    assert.equal(
      useGameStore.getState().watchWeekendGossip('ep_wk_dandan_01', { fromArchive: true }),
      false
    );
    assert.equal(useGameStore.getState().watchWeekendGossip('ep_wk_mimi_01', { now: sat }), false);
    // Episode 2 locked until affinity >= 1
    assert.equal(useGameStore.getState().watchWeekendGossip('ep_wk_dandan_02', { now: sat }), false);
    // Open Episode 1 -> affinity NOT yet granted before finishing
    assert.equal(useGameStore.getState().watchWeekendGossip('ep_wk_dandan_01', { now: sat }), true);
    assert.equal(useGameStore.getState().weekend.affinity.dandan ?? 0, 0);
    // Finish Episode 1 -> affinity granted & Episode 2 unlocked!
    useGameStore.getState().skipDialogue();
    assert.equal(useGameStore.getState().weekend.affinity.dandan, WEEKEND_TUNING.affinityPerEpisode);
    assert.equal(useGameStore.getState().watchWeekendGossip('ep_wk_dandan_02', { now: sat }), true);
    useGameStore.getState().skipDialogue();

    // N3: NPC cup scores for 'tier' milestone (2027-01-09) stay realistically reachable (<= 1770)
    const tierBoard = buildCupBoardSnapshot({
      state: createDefaultLeaderboardSaveState(),
      weekendId: '2027-01-09',
      band: 'normal',
      now: new Date('2027-01-09T12:00:00+08:00'),
    });
    const maxNpcTierPts = Math.max(...tierBoard.rows.map((r) => r.totalPoints));
    assert.ok(maxNpcTierPts <= 1770, `Tier NPC max (${maxNpcTierPts}) must be reachable`);

    // N7: Novice (new player) on weekend enters D1 flow (not weekend market)
    resetStoreForIntegration({
      phase: 'TITLE_LOCKED',
      highestClearDay: 0,
      hasCompletedFirstLicensePick: false,
      season: { ...useGameStore.getState().season, band: 'normal' },
    });
    useGameStore.getState().unlockShutter();
    assert.equal(useGameStore.getState().showWeekendMarket, false, 'New player on weekend must run D1 first');

    // N7: Weekday blocks Cup & Market entry
    const wed = new Date('2026-12-16T12:00:00+08:00');
    setClockForTest(() => new Date(wed.getTime()));
    resetStoreForIntegration();
    assert.equal(useGameStore.getState().startWeekendCupRun(wed), false);
    useGameStore.getState().openWeekendMarket();
    assert.equal(useGameStore.getState().showWeekendMarket, false);
    assert.equal(useGameStore.getState().showEventCodex, true);
  });

  setClockForTest(null);
  console.log(`🎉 All ${passed} weekend tests passed!`);
}

main().catch((err) => {
  console.error('❌ Weekend test failed:', err);
  process.exit(1);
});
