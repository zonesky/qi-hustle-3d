import assert from 'node:assert/strict';
import {
  EPISODES,
  GACHA_POOLS_BY_ID,
  ITEMS_BY_ID,
  LICENSE_TUNING,
  WEEKEND_EVENTS,
  WEEKEND_EVENTS_BY_ID,
  WEEKEND_TUNING,
  getUnlockedFeaturesForDay,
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
  RESTORED_MAIN_PHASE_KEY,
  STORAGE_KEY,
  buildSettlementPatch,
  restoreParkedMainRunPatch,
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
    const eventGossipEps = EPISODES.filter((e) => e.category === 'weekend_gossip' && Boolean(e.triggerCondition.eventId));
    assert.equal(eventGossipEps.length, 8);
    const gossipEps = EPISODES.filter((e) => e.category === 'weekend_gossip');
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
    assert.equal(META_SCHEMA_VERSION, 6);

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
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as unknown as { document?: unknown }).document = {
    addEventListener: () => {},
    removeEventListener: () => {},
    hidden: false,
  };

  function resetStoreForIntegration(overrides: Partial<ReturnType<typeof useGameStore.getState>> = {}) {
    memStorage.clear();
    useGameStore.setState({
      phase: 'IDLE',
      activeRunMode: 'main',
      activeWeekendId: null,
      activeWeekendEventId: null,
      practiceStartDateTaipei: null,
      advanceStartDateTaipei: null,
      weekendRepeatableGoldThisRun: 0,
      weekendMilestoneGoldThisRun: 0,
      pendingStreetRewards: [],
      pendingPostWeekendRestore: null,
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
      licenseId: 'license_shaker',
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

  // 18. R1 (B6): Practice settlement actually credits shopGold (exact capped value), does not burn score quota, and stops increasing after cap
  await test('Store R1: Practice settlement credits shopGold up to daily cap and stops when cap exhausted', () => {
    const sat = new Date('2026-12-19T14:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration({ shopGold: 0, highestClearDay: 3 });

    // Run 1: win with non-zero stageScore -> shopGold increases by exact goldAwarded, scoreEarned remains 0
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    const target1 = useGameStore.getState().targetScore;
    useGameStore.setState({ stageScore: target1 + 200, stepsLeft: 5 });
    const p1 = buildSettlementPatch(useGameStore.getState(), true);
    useGameStore.setState(p1);
    const gold1 = useGameStore.getState().settlement?.totalGoldEarned ?? 0;
    assert.ok(gold1 > 0, `Practice win must award positive gold (got ${gold1})`);
    assert.equal(useGameStore.getState().shopGold, gold1, 'shopGold must actually increase by goldAwarded');
    assert.equal(useGameStore.getState().weekend.practiceDaily?.scoreEarned, 0, 'Un-awarded score must not burn score quota');
    useGameStore.getState().dismissPracticeSettlement();
    assert.equal(useGameStore.getState().shopGold, gold1, 'dismissPracticeSettlement must preserve credited shopGold');

    // Exhaust remaining daily cap (runs = 3 or gold = 120)
    useGameStore.setState({
      weekend: {
        ...useGameStore.getState().weekend,
        practiceDaily: {
          dateTaipei: '2026-12-19',
          goldEarned: WEEKEND_TUNING.practiceDailyRewardCap.gold,
          scoreEarned: 0,
          runsRewarded: WEEKEND_TUNING.practiceDailyRewardCap.runs,
        },
      },
    });
    const goldBeforeExhausted = useGameStore.getState().shopGold;
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 4 });
    const p2 = buildSettlementPatch(useGameStore.getState(), true);
    useGameStore.setState(p2);
    assert.equal(useGameStore.getState().settlement?.totalGoldEarned, 0);
    assert.equal(useGameStore.getState().settlement?.practiceCapReached, true);
    assert.equal(useGameStore.getState().shopGold, goldBeforeExhausted, 'shopGold must not increase after daily cap exhausted');
  });

  // 19. R2 (B2): Non-board main states (license draft & post-settle shop) parked & restored safely; validates before deleting
  await test('Store R2: License draft & shop phase parked before weekend and restored cleanly; corrupt parked not lost pre-validation', () => {
    const sat = new Date('2026-12-19T15:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration({
      activeRunMode: 'main',
      phase: 'IDLE',
      showStarterSelect: true,
      licenseId: null,
      offeredLicenseIds: ['license_shaker', 'license_blackmarket', 'license_emptytable'],
      licenseRerollUsed: true,
      board: [],
    });

    // Enter Weekend Cup while in License Draft -> draft is parked
    assert.equal(useGameStore.getState().startWeekendCupRun(sat), true);
    assert.ok(memStorage.has(PARKED_MAIN_RUN_KEY));
    assert.equal(useGameStore.getState().showStarterSelect, false);

    // Settle Cup -> License Draft restored intact!
    useGameStore.getState().settleWeekendCupRun({ abandoned: false });
    const afterDraft = useGameStore.getState();
    assert.equal(afterDraft.activeRunMode, 'main');
    assert.equal(afterDraft.showStarterSelect, true);
    assert.deepEqual(afterDraft.offeredLicenseIds, [
      'license_shaker',
      'license_blackmarket',
      'license_emptytable',
    ]);
    assert.equal(afterDraft.licenseRerollUsed, true);
    assert.equal(memStorage.has(PARKED_MAIN_RUN_KEY), false);

    // Also test SHOP_PHASE parking + discoveredItemIds / seenGuideDays / feverFreeSpawnsLeft preservation
    resetStoreForIntegration({
      activeRunMode: 'main',
      phase: 'SHOP_PHASE',
      day: 3,
      licenseId: 'license_shaker',
      shopGold: 42,
      shopOfferings: ['joker_pearls'],
      shopRerollCount: 1,
      discoveredItemIds: ['tea_1', 'tea_2', 'tea_3', 'alchemy_1'],
      seenGuideDays: [1, 2, 3],
      feverFreeSpawnsLeft: 2,
    });
    assert.equal(useGameStore.getState().startWeekendCupRun(sat), true);
    useGameStore.getState().settleWeekendCupRun({ abandoned: false });
    const afterShop = useGameStore.getState();
    assert.equal(afterShop.phase, 'SHOP_PHASE');
    assert.equal(afterShop.shopGold, 42);
    assert.deepEqual(afterShop.shopOfferings, ['joker_pearls']);
    assert.equal(afterShop.shopRerollCount, 1);
    assert.deepEqual(afterShop.seenGuideDays, [1, 2, 3]);
    assert.ok(afterShop.discoveredItemIds.includes('tea_3'));
    assert.equal(afterShop.feverFreeSpawnsLeft, 2);

    // Validate-before-delete: corrupted JSON in PARKED_MAIN_RUN_KEY returns null without deleting key prematurely
    memStorage.set(PARKED_MAIN_RUN_KEY, '{"kind":"starter_select","offeredLicenseIds":[]}');
    const badRes = restoreParkedMainRunPatch();
    assert.equal(badRes, null);
    assert.equal(memStorage.has(PARKED_MAIN_RUN_KEY), true, 'Invalid parked payload must not be deleted pre-validation');
    memStorage.delete(PARKED_MAIN_RUN_KEY);
  });

  // 20. R3 (B10): Official cup settlement submits via LocalLeaderboardService (enqueues cupOutbox) & flushLeaderboardOutbox clears it
  await test('Store R3: Cup settlement enqueues cupOutbox via service and flushLeaderboardOutbox flushes it cleanly', async () => {
    const sat = new Date('2026-12-19T16:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration();

    assert.equal(useGameStore.getState().startWeekendCupRun(sat), true);
    useGameStore.setState({ stageScore: 1500, stepTickCount: 12 });
    const rec = useGameStore.getState().settleWeekendCupRun({ abandoned: false });
    assert.ok(rec);
    assert.equal(useGameStore.getState().leaderboard.cupOutbox?.includes(rec!.runId), true);

    const flushRes = await useGameStore.getState().flushLeaderboardOutbox();
    assert.equal(flushRes.flushed, 1);
    assert.equal(flushRes.remaining, 0);
    assert.equal(useGameStore.getState().leaderboard.cupOutbox?.length, 0);
  });

  // 21. R4 (B8/B9 residuals): Unlocked band blocks practice; stale seasonId blocks cup; missing practiceStartDateTaipei & inconsistent cup session rejected; mutual exclusion
  await test('Store R4 & Guards: Unlocked band blocks practice, stale seasonId blocks cup, corrupt practice/cup snapshots rejected, mutual exclusion', () => {
    const sat = new Date('2026-12-19T16:30:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));

    // R4(a): Unlocked band blocks practice (never falls back to novice)
    resetStoreForIntegration({
      season: { ...useGameStore.getState().season, band: null, seasonId: '2026-12' },
    });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(1, sat), false);
    assert.equal(useGameStore.getState().showSeasonSelect, true);

    // R4(b): Stale seasonId ('2026-11' on '2026-12-19') blocks Cup & Practice
    resetStoreForIntegration({
      season: { ...useGameStore.getState().season, band: 'normal', seasonId: '2026-11' },
    });
    assert.equal(useGameStore.getState().startWeekendCupRun(sat), false);
    assert.equal(useGameStore.getState().showSeasonSelect, true);
    resetStoreForIntegration({
      season: { ...useGameStore.getState().season, band: 'normal', seasonId: '2026-11' },
    });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(1, sat), false);
    assert.equal(useGameStore.getState().showSeasonSelect, true);

    // R4(c): Practice snapshot missing practiceStartDateTaipei is rejected by migrateRunSnapshot & voided by buildSettlementPatch
    const badPracSnap = {
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      prngState: createPrng('bad-prac'),
      day: 2,
      starterId: 'starter_boba_king',
      licenseId: 'license_shaker',
      board: [[]],
      rows: 1,
      cols: 0,
      jokers: [],
      stepsLeft: 5,
      stageScore: 100,
      targetScore: 100,
      shopGold: 0,
      orders: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: [],
      runMode: 'weekend_practice',
      weekendId: '2026-12-19',
      practiceStartDateTaipei: null,
      phase: 'IDLE',
      updatedAt: sat.getTime(),
    };
    assert.equal(migrateRunSnapshot(badPracSnap), null);

    // R4(d): Cup snapshot with mismatched session licenseId / weekendId rejected by migrateRunSnapshot
    const mismatchedCupSnap = {
      ...badPracSnap,
      runMode: 'weekend_cup',
      weekendId: '2026-12-19',
      weekendEventId: 'evt_dandan_market',
      licenseId: 'license_shaker',
      activeCupSession: {
        runId: 'cup-mismatch',
        weekendId: '2026-12-26', // mismatch!
        eventId: 'evt_dandan_market',
        band: 'normal',
        tierLevel: 4,
        licenseId: 'license_shaker',
        seed: 'wkcup:2026-12-19:normal:dandan-gold-market',
        milestoneKind: 'score',
        milestoneTarget: 1800,
        stepLimit: 24,
        startedAtMs: sat.getTime(),
        obstaclesCleared: 0,
        maxTierReached: 1,
        ordersDelivered: 0,
        isPracticeAttempt: false,
      },
    };
    assert.equal(migrateRunSnapshot(mismatchedCupSnap), null);

    // Mutual exclusion: cannot start Practice while Cup is active
    resetStoreForIntegration();
    assert.equal(useGameStore.getState().startWeekendCupRun(sat), true);
    assert.equal(useGameStore.getState().startWeekendPracticeRun(1, sat), false);
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), false);
    useGameStore.getState().settleWeekendCupRun({ abandoned: true });
  });

  // 22. Issue #18 Comment 7724257881: Weekend Mainline Advance compromise (1/day Sat & Sun, start-date attribution, idempotent, no main RunRecord, limited orders)
  await test('Store Compromise: Weekend Mainline Advance (1/day Sat & Sun, lose keeps quota, cross-midnight attribution, clock-back idempotency, no main RunRecord)', () => {
    const sat = new Date('2026-12-19T14:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));
    resetStoreForIntegration({ highestClearDay: 2, shopGold: 0 });
    const mainRunsBefore = useGameStore.getState().leaderboard.runs.length;
    const tokensBefore = useGameStore.getState().gacha.tokensByBand.normal ?? 0;

    // 1. Start Saturday advance -> targets Day 3 (next uncleared Day), bounty slot has weekend limited order
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    assert.equal(useGameStore.getState().activeRunMode, 'weekend_advance');
    assert.equal(useGameStore.getState().day, 3);
    assert.equal(useGameStore.getState().advanceStartDateTaipei, '2026-12-19');
    const bountyOrder = useGameStore.getState().orders.find((o) => o.slotType === 'bounty');
    assert.ok(bountyOrder?.limitedOrder, 'Weekend advance bounty slot must spawn weekend limited order');
    assert.equal(bountyOrder?.errand, undefined, 'Weekend advance must not spawn small errands');
    // Cannot start a second advance run while one is in progress
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), false);

    // 2. Lose Saturday advance -> quota NOT consumed, can retry Day 3!
    const losePatch = buildSettlementPatch(useGameStore.getState(), false);
    useGameStore.setState(losePatch);
    assert.equal(useGameStore.getState().highestClearDay, 2);
    assert.equal(useGameStore.getState().weekend.weekendMainlineAdvance['2026-12-19'], undefined);
    assert.equal(useGameStore.getState().settlement?.isWeekendAdvance, true);
    assert.equal(useGameStore.getState().settlement?.weekendAdvanceQuotaConsumed, false);
    useGameStore.getState().dismissPracticeSettlement();

    // 3. Retry Saturday advance & WIN -> advances to Day 3, grants tokens & gold, NO main RunRecord!
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    assert.equal(useGameStore.getState().day, 3);
    useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 150, stepsLeft: 4 });
    const winPatch = buildSettlementPatch(useGameStore.getState(), true);
    useGameStore.setState(winPatch);
    assert.equal(useGameStore.getState().highestClearDay, 3, 'Must advance mainline Day to 3');
    assert.ok(useGameStore.getState().weekend.weekendMainlineAdvance['2026-12-19'], 'Must record Sat quota');
    assert.equal(useGameStore.getState().settlement?.isWeekendAdvance, true);
    assert.equal(useGameStore.getState().settlement?.weekendAdvanceQuotaConsumed, true);
    assert.equal(useGameStore.getState().settlement?.leaderboardSummary, undefined, 'Must not show main leaderboard slip');
    assert.equal(useGameStore.getState().leaderboard.runs.length, mainRunsBefore, 'Must NEVER write main RunRecord');
    assert.ok((useGameStore.getState().gacha.tokensByBand.normal ?? 0) > tokensBefore, 'Must grant daily clear tokens');
    assert.ok(useGameStore.getState().shopGold > 0, 'Must credit clear gold');
    useGameStore.getState().dismissPracticeSettlement();

    // 4. Saturday quota now exhausted -> cannot start another advance on Saturday
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), false);

    // 5. Sunday quota resets -> start at Sat-next (Sun 23:59) and settle on Monday 00:05 -> attributed to Sun (2026-12-20)
    const sunLate = new Date('2026-12-20T23:59:00+08:00');
    setClockForTest(() => new Date(sunLate.getTime()));
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sunLate), true);
    assert.equal(useGameStore.getState().day, 4);
    assert.equal(useGameStore.getState().advanceStartDateTaipei, '2026-12-20');

    const monEarly = new Date('2026-12-21T00:05:00+08:00');
    setClockForTest(() => new Date(monEarly.getTime()));
    useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 3 });
    const sunWinPatch = buildSettlementPatch(useGameStore.getState(), true);
    useGameStore.setState(sunWinPatch);
    assert.equal(useGameStore.getState().highestClearDay, 4);
    assert.ok(useGameStore.getState().weekend.weekendMainlineAdvance['2026-12-20'], 'Cross-midnight finish must attribute to Sun start date');
    assert.equal(useGameStore.getState().weekend.weekendMainlineAdvance['2026-12-21'], undefined);
    useGameStore.getState().dismissPracticeSettlement();

    // 6. Turn clock back to Saturday -> idempotent, CANNOT advance a second time on 2026-12-19
    setClockForTest(() => new Date(sat.getTime()));
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), false);

    // 7. Practice review still works cleanly alongside exhausted advance quota
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    assert.equal(useGameStore.getState().activeRunMode, 'weekend_practice');
    const pracWin = buildSettlementPatch(useGameStore.getState(), true);
    useGameStore.setState(pracWin);
    assert.equal(useGameStore.getState().highestClearDay, 4, 'Practice review must never advance Day');
  });

  // 23. N3: NPC orders & clearObstacles milestone distributions keep Top 3 realistically reachable
  await test('Engine N3: NPC orders & clearObstacles cup distributions stay realistically reachable', () => {
    const ordBoard = buildCupBoardSnapshot({
      state: createDefaultLeaderboardSaveState(),
      weekendId: '2026-12-26', // evt_mimi_tipsy_date (orders)
      band: 'normal',
      now: new Date('2026-12-26T12:00:00+08:00'),
    });
    const ordTarget = WEEKEND_TUNING.cupMilestoneTargetByBand.orders.normal;
    const playerTargetOrdPts = computeCupPoints({
      milestoneKind: 'orders',
      milestoneValue: ordTarget + 1,
      milestoneTarget: ordTarget,
      stepsUsed: 18,
      stepLimit: 24,
    });
    const ordBeatenBy = ordBoard.rows.filter((r) => r.totalPoints > playerTargetOrdPts).length;
    assert.ok(ordBeatenBy <= 2, `Orders milestone +1 over target should be Top 3 (beaten by ${ordBeatenBy})`);

    const obsBoard = buildCupBoardSnapshot({
      state: createDefaultLeaderboardSaveState(),
      weekendId: '2027-01-02', // evt_danny_cat_patrol (clearObstacles)
      band: 'normal',
      now: new Date('2027-01-02T12:00:00+08:00'),
    });
    const obsTarget = WEEKEND_TUNING.cupMilestoneTargetByBand.clearObstacles.normal;
    const playerTargetObsPts = computeCupPoints({
      milestoneKind: 'clearObstacles',
      milestoneValue: obsTarget + 1,
      milestoneTarget: obsTarget,
      stepsUsed: 18,
      stepLimit: 24,
    });
    const obsBeatenBy = obsBoard.rows.filter((r) => r.totalPoints > playerTargetObsPts).length;
    assert.ok(obsBeatenBy <= 2, `ClearObstacles milestone +1 over target should be Top 3 (beaten by ${obsBeatenBy})`);
  });

  // 24. S1: Clearing weekend_advance Day 3 invalidates parked same-day main run (board / starter_select / shop) so it cannot re-settle into main leaderboard
  await test('Store S1: Advance D3 win invalidates parked D3 main run (board/draft/shop) & main leaderboard runs stay 0', () => {
    const sat = new Date('2026-12-19T14:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));

    // Case A: Main D3 board in progress -> Advance D3 win -> parked D3 invalidated, main runs unchanged
    resetStoreForIntegration({
      highestClearDay: 2,
      day: 3,
      stageScore: 400,
      stepsLeft: 10,
      shopGold: 50,
      licenseId: 'license_shaker',
      board: [[{ row: 0, col: 0, terrain: 'NORMAL', obstacle: 'NONE', itemId: 'tea_2', isLocked: false }]],
      rows: 1,
      cols: 1,
      orders: [],
    });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    assert.ok(memStorage.has(PARKED_MAIN_RUN_KEY), 'Main D3 board must be parked');
    useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 3 });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    assert.equal(useGameStore.getState().highestClearDay, 3);
    assert.equal(useGameStore.getState().leaderboard.runs.length, 0, 'Advance D3 must not write main RunRecord');
    assert.equal(memStorage.has(PARKED_MAIN_RUN_KEY), false, 'Parked D3 must be invalidated');
    assert.equal(useGameStore.getState().board.length, 0, 'Old D3 board must NOT be restored');
    assert.equal(useGameStore.getState().day, 4, 'Day must advance past cleared D3');
    assert.ok(useGameStore.getState().shopGold > 50, 'Parked shopGold + advance reward must be preserved');
    useGameStore.getState().dismissPracticeSettlement();
    useGameStore.getState().closeWeekendMarket();
    assert.equal(useGameStore.getState().board.length, 0);
    assert.equal(useGameStore.getState().leaderboard.runs.length, 0, 'Main runs must remain 0 after closing market');

    // Case B: Parked D3 starter_select -> Advance D3 win -> starter_select invalidated
    resetStoreForIntegration({
      highestClearDay: 2,
      day: 3,
      shopGold: 35,
      showStarterSelect: true,
      licenseId: null,
      offeredLicenseIds: ['license_shaker', 'license_blackmarket', 'license_emptytable'],
      board: [],
    });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 50, stepsLeft: 2 });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    useGameStore.getState().dismissPracticeSettlement();
    assert.equal(useGameStore.getState().showStarterSelect, false, 'Superseded D3 draft must be invalidated');
    assert.equal(useGameStore.getState().day, 4);
    assert.equal(useGameStore.getState().leaderboard.runs.length, 0);

    // Case C: Parked D2 SHOP_PHASE -> Advance D3 win -> shop invalidated so player cannot enter D3 from shop
    resetStoreForIntegration({
      highestClearDay: 2,
      day: 2,
      phase: 'SHOP_PHASE',
      shopGold: 45,
      licenseId: 'license_shaker',
      shopOfferings: ['joker_pearls'],
    });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 50, stepsLeft: 2 });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    useGameStore.getState().dismissPracticeSettlement();
    assert.equal(useGameStore.getState().phase, 'IDLE', 'Superseded D2 shop must not re-enter D3');
    assert.equal(useGameStore.getState().day, 4);
    assert.equal(useGameStore.getState().leaderboard.runs.length, 0);
  });

  // 25. S2: Practice & Advance settlement preserve parked phase / main settlement / starter_select across dismiss without coexistence
  await test('Store S2: All 3 parked kinds (board / shop+main-settle / starter_select) x practice & advance restore cleanly on dismiss', () => {
    const sat = new Date('2026-12-19T15:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));

    for (const mode of ['practice', 'advance'] as const) {
      // 1) Parked board
      resetStoreForIntegration({
        highestClearDay: 2,
        day: 2,
        stageScore: 321,
        stepsLeft: 7,
        licenseId: 'license_shaker',
        board: [[{ row: 0, col: 0, terrain: 'NORMAL', obstacle: 'NONE', itemId: 'tea_3', isLocked: false }]],
        rows: 1,
        cols: 1,
      });
      assert.equal(
        mode === 'practice'
          ? useGameStore.getState().startWeekendPracticeRun(2, sat)
          : useGameStore.getState().startWeekendAdvanceRun(sat),
        true
      );
      // Use loss for advance so parked board is restored rather than invalidated by S1
      useGameStore.setState(buildSettlementPatch(useGameStore.getState(), mode === 'practice'));
      assert.equal(useGameStore.getState().phase, 'STAGE_SETTLE');
      assert.equal(useGameStore.getState().showStarterSelect, false);
      useGameStore.getState().dismissPracticeSettlement();
      assert.equal(useGameStore.getState().phase, 'IDLE');
      assert.equal(useGameStore.getState().settlement, null);
      assert.equal(useGameStore.getState().board[0]?.[0]?.itemId, 'tea_3');

      // 2) Parked SHOP_PHASE
      resetStoreForIntegration({
        highestClearDay: 2,
        day: 2,
        phase: 'SHOP_PHASE',
        shopGold: 40,
        licenseId: 'license_shaker',
        shopOfferings: ['joker_pearls', 'joker_ice'],
        shopRerollCount: 2,
      });
      assert.equal(
        mode === 'practice'
          ? useGameStore.getState().startWeekendPracticeRun(2, sat)
          : useGameStore.getState().startWeekendAdvanceRun(sat),
        true
      );
      useGameStore.setState(buildSettlementPatch(useGameStore.getState(), mode === 'practice'));
      assert.equal(useGameStore.getState().phase, 'STAGE_SETTLE');
      useGameStore.getState().dismissPracticeSettlement();
      assert.equal(useGameStore.getState().phase, 'SHOP_PHASE', `${mode} dismiss must restore SHOP_PHASE`);
      assert.deepEqual(useGameStore.getState().shopOfferings, ['joker_pearls', 'joker_ice']);
      assert.equal(useGameStore.getState().shopRerollCount, 2);

      // 3) Parked main STAGE_SETTLE
      const mainSettle = {
        won: true,
        day: 2,
        stageScore: 999,
        targetScore: 500,
        baseSalary: 30,
        stepBonus: 10,
        interestBonus: 5,
        overTargetBonus: 15,
        overdraftStepsUsed: 0,
        overdraftPenalty: 0,
        overdraftInterest: 0,
        totalGoldEarned: 60,
      };
      resetStoreForIntegration({
        highestClearDay: 2,
        day: 2,
        phase: 'STAGE_SETTLE',
        settlement: mainSettle,
        licenseId: 'license_shaker',
      });
      assert.equal(
        mode === 'practice'
          ? useGameStore.getState().startWeekendPracticeRun(2, sat)
          : useGameStore.getState().startWeekendAdvanceRun(sat),
        true
      );
      useGameStore.setState(buildSettlementPatch(useGameStore.getState(), mode === 'practice'));
      assert.equal(
        mode === 'practice'
          ? useGameStore.getState().settlement?.isWeekendPractice
          : useGameStore.getState().settlement?.isWeekendAdvance,
        true
      );
      useGameStore.getState().dismissPracticeSettlement();
      assert.equal(useGameStore.getState().phase, 'STAGE_SETTLE', `${mode} dismiss must restore main STAGE_SETTLE`);
      assert.equal(useGameStore.getState().settlement?.stageScore, 999);
      assert.equal(useGameStore.getState().settlement?.isWeekendPractice, undefined);

      // 4) Parked starter_select (must NOT coexist with weekend settlement modal!)
      resetStoreForIntegration({
        highestClearDay: 2,
        day: 2,
        phase: 'IDLE',
        showStarterSelect: true,
        licenseId: null,
        offeredLicenseIds: ['license_shaker', 'license_blackmarket', 'license_emptytable'],
        licenseRerollUsed: true,
        shopGold: 75,
        board: [],
      });
      assert.equal(
        mode === 'practice'
          ? useGameStore.getState().startWeekendPracticeRun(2, sat)
          : useGameStore.getState().startWeekendAdvanceRun(sat),
        true
      );
      useGameStore.setState(buildSettlementPatch(useGameStore.getState(), mode === 'practice'));
      assert.equal(useGameStore.getState().phase, 'STAGE_SETTLE');
      assert.equal(useGameStore.getState().showStarterSelect, false, 'starter_select must NOT coexist with weekend settlement');
      useGameStore.getState().dismissPracticeSettlement();
      assert.equal(useGameStore.getState().phase, 'IDLE');
      assert.equal(useGameStore.getState().showStarterSelect, true, `${mode} dismiss must restore starter_select`);
      assert.deepEqual(useGameStore.getState().offeredLicenseIds, [
        'license_shaker',
        'license_blackmarket',
        'license_emptytable',
      ]);
      assert.ok(useGameStore.getState().shopGold >= 75, 'starter_select original shopGold must be preserved');
    }
  });

  // 26. S3: Restored shop_or_settle & starter_select persist across reload (hydrateFromStorage), preserving shopGold, and recover from corrupt STORAGE_KEY
  await test('Store S3: Restored shop & starter_select survive page reload with original shopGold & corrupt STORAGE_KEY recovery', () => {
    const sat = new Date('2026-12-19T15:30:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));

    // A: starter_select with shopGold=85 -> practice -> settle & dismiss -> reload -> preserved!
    resetStoreForIntegration({
      highestClearDay: 2,
      day: 2,
      showStarterSelect: true,
      licenseId: null,
      offeredLicenseIds: ['license_shaker', 'license_blackmarket'],
      licenseRerollUsed: true,
      shopGold: 85,
      board: [],
    });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), false));
    useGameStore.getState().dismissPracticeSettlement();
    assert.ok(memStorage.has(RESTORED_MAIN_PHASE_KEY), 'Restored starter_select must be persisted');
    assert.equal(useGameStore.getState().shopGold, 85);

    // Simulate page reload (wipe in-memory state, keep localStorage)
    useGameStore.setState({
      phase: 'TITLE_LOCKED',
      showStarterSelect: false,
      offeredLicenseIds: [],
      shopGold: 0,
      board: [],
    });
    useGameStore.getState().hydrateFromStorage();
    assert.equal(useGameStore.getState().showStarterSelect, true, 'starter_select must survive reload');
    assert.deepEqual(useGameStore.getState().offeredLicenseIds, ['license_shaker', 'license_blackmarket']);
    assert.equal(useGameStore.getState().shopGold, 85, 'starter_select shopGold must survive reload');

    // B: SHOP_PHASE -> practice -> settle & dismiss -> reload -> preserved!
    resetStoreForIntegration({
      highestClearDay: 2,
      day: 2,
      phase: 'SHOP_PHASE',
      licenseId: 'license_shaker',
      shopGold: 60,
      shopOfferings: ['joker_pearls'],
      shopRerollCount: 1,
    });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), false));
    useGameStore.getState().dismissPracticeSettlement();
    assert.ok(memStorage.has(RESTORED_MAIN_PHASE_KEY));

    useGameStore.setState({
      phase: 'TITLE_LOCKED',
      shopOfferings: [],
      shopGold: 0,
      board: [],
    });
    useGameStore.getState().hydrateFromStorage();
    assert.equal(useGameStore.getState().phase, 'SHOP_PHASE', 'SHOP_PHASE must survive reload');
    assert.deepEqual(useGameStore.getState().shopOfferings, ['joker_pearls']);
    assert.equal(useGameStore.getState().shopGold, 60);

    // C: Corrupt STORAGE_KEY while PARKED_MAIN_RUN_KEY has shop_or_settle -> hydrateFromStorage recovers it
    resetStoreForIntegration({
      highestClearDay: 2,
      day: 2,
      phase: 'SHOP_PHASE',
      licenseId: 'license_shaker',
      shopGold: 95,
      shopOfferings: ['joker_ice'],
    });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    memStorage.set(STORAGE_KEY, '{"schemaVersion":8,"runMode":"weekend_cup","activeCupSession":null}');
    useGameStore.setState({ phase: 'TITLE_LOCKED', shopOfferings: [], shopGold: 0, board: [] });
    useGameStore.getState().hydrateFromStorage();
    assert.equal(useGameStore.getState().phase, 'SHOP_PHASE', 'Corrupt STORAGE_KEY must recover parked SHOP_PHASE');
    assert.equal(useGameStore.getState().shopGold, 95);
    assert.deepEqual(useGameStore.getState().shopOfferings, ['joker_ice']);
  });

  // 27. S4: Practice daily cap cannot be bypassed via in-run repeatable gold; one-time milestone gold credited separately; Advance loss forfeits repeatable in-run gold
  await test('Store S4: Practice repeatable in-run gold obeys daily cap; milestone gold credited once; Advance loss forfeits repeatable gold', () => {
    const sat = new Date('2026-12-19T16:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));

    // Exhaust practice daily cap completely
    resetStoreForIntegration({
      shopGold: 50,
      highestClearDay: 3,
      weekend: {
        ...createDefaultWeekendProgress(),
        practiceDaily: {
          dateTaipei: '2026-12-19',
          goldEarned: WEEKEND_TUNING.practiceDailyRewardCap.gold,
          scoreEarned: 0,
          runsRewarded: WEEKEND_TUNING.practiceDailyRewardCap.runs,
        },
        practiceDailyByDate: {
          '2026-12-19': {
            dateTaipei: '2026-12-19',
            goldEarned: WEEKEND_TUNING.practiceDailyRewardCap.gold,
            scoreEarned: 0,
            runsRewarded: WEEKEND_TUNING.practiceDailyRewardCap.runs,
          },
        },
      },
    });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    // Simulate earning repeatable topping bonus gold (+30) during exhausted practice run
    useGameStore.setState({
      weekendRepeatableGoldThisRun: 30,
      weekendMilestoneGoldThisRun: 0,
      stageScore: useGameStore.getState().targetScore + 100,
    });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    assert.equal(useGameStore.getState().shopGold, 50, 'Exhausted practice cap must block repeatable in-run gold');
    assert.equal(useGameStore.getState().settlement?.totalGoldEarned, 0);
    useGameStore.getState().dismissPracticeSettlement();

    // One-time limited-order milestone gold (+60) is still credited once even when daily cap is exhausted
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    useGameStore.setState({
      weekendRepeatableGoldThisRun: 25,
      weekendMilestoneGoldThisRun: 60,
    });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    assert.equal(useGameStore.getState().shopGold, 110, 'One-time milestone gold (+60) credited; repeatable (+25) capped to 0');
    useGameStore.getState().dismissPracticeSettlement();

    // Advance loss forfeits repeatable in-run gold (+40) while preserving one-time milestone gold (+20)
    resetStoreForIntegration({ shopGold: 100, highestClearDay: 2 });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({
      weekendRepeatableGoldThisRun: 40,
      weekendMilestoneGoldThisRun: 20,
    });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), false));
    assert.equal(useGameStore.getState().shopGold, 120, 'Advance loss forfeits repeatable gold (+40), keeps one-time milestone (+20)');
  });

  // 28. S5: State-machine mutual exclusion guards
  await test('Store S5: Pending weekend settlement blocks new weekend runs; openWeekendMarket blocked in practice/advance; dismissPracticeSettlement ignores main settlement', () => {
    const sat = new Date('2026-12-19T16:30:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));

    // 1) openWeekendMarket blocked during active practice & advance
    resetStoreForIntegration({ highestClearDay: 2 });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    useGameStore.getState().openWeekendMarket();
    assert.equal(useGameStore.getState().showWeekendMarket, false, 'openWeekendMarket must be blocked during practice');
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));

    // 2) While weekend settlement is open, cannot start cup/practice/advance
    assert.equal(useGameStore.getState().settlement?.isWeekendPractice, true);
    assert.equal(useGameStore.getState().startWeekendCupRun(sat), false, 'Cannot start Cup while weekend settlement open');
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), false, 'Cannot start Practice while weekend settlement open');
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), false, 'Cannot start Advance while weekend settlement open');
    useGameStore.getState().dismissPracticeSettlement();

    // 3) openWeekendMarket blocked during active advance
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.getState().openWeekendMarket();
    assert.equal(useGameStore.getState().showWeekendMarket, false, 'openWeekendMarket must be blocked during advance');
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), false));
    useGameStore.getState().dismissPracticeSettlement();

    // 4) dismissPracticeSettlement must NOT clear a main-mode settlement
    resetStoreForIntegration({
      phase: 'STAGE_SETTLE',
      settlement: {
        won: true,
        day: 2,
        stageScore: 800,
        targetScore: 500,
        baseSalary: 30,
        stepBonus: 0,
        interestBonus: 0,
        overTargetBonus: 0,
        overdraftStepsUsed: 0,
        overdraftPenalty: 0,
        overdraftInterest: 0,
        totalGoldEarned: 30,
      },
    });
    useGameStore.getState().dismissPracticeSettlement();
    assert.equal(useGameStore.getState().phase, 'STAGE_SETTLE', 'Main settlement phase must not be cleared');
    assert.equal(useGameStore.getState().settlement?.stageScore, 800, 'Main settlement must remain intact');
  });

  // 29. S6: Strict calendar date, weekend correspondence, and non-null cup session consistency
  await test('Store S6: Fake calendar dates, weekday/wrong-weekend dates, and null/mismatched cup session fields are rejected', () => {
    const sat = new Date('2026-12-19T17:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));

    const baseSnap = {
      schemaVersion: CURRENT_RUN_SCHEMA_VERSION,
      prngState: createPrng('s6-test'),
      day: 3,
      starterId: 'starter_boba_king',
      licenseId: 'license_shaker',
      bandAtDayStart: 'normal',
      board: [[]],
      rows: 1,
      cols: 0,
      jokers: [],
      stepsLeft: 5,
      stageScore: 100,
      targetScore: 100,
      shopGold: 0,
      orders: [],
      recipeLevels: { tea: 1, alchemy: 1 },
      feverCharge: 0,
      flipTableUsed: false,
      prdByproductMisses: 0,
      prdShopRerollMisses: 0,
      unlockedUiFeatures: [],
      phase: 'IDLE',
      updatedAt: sat.getTime(),
    };

    // Fake calendar date '2026-99-99' rejected for practice & advance
    assert.equal(
      migrateRunSnapshot({
        ...baseSnap,
        runMode: 'weekend_practice',
        weekendId: '2026-12-19',
        practiceStartDateTaipei: '2026-99-99',
      }),
      null
    );
    assert.equal(
      migrateRunSnapshot({
        ...baseSnap,
        runMode: 'weekend_advance',
        weekendId: '2026-12-19',
        advanceStartDateTaipei: '2026-02-30',
      }),
      null
    );
    // Weekday date '2026-12-18' or wrong-weekend date '2026-12-26' rejected
    assert.equal(
      migrateRunSnapshot({
        ...baseSnap,
        runMode: 'weekend_advance',
        weekendId: '2026-12-19',
        advanceStartDateTaipei: '2026-12-18',
      }),
      null
    );
    assert.equal(
      migrateRunSnapshot({
        ...baseSnap,
        runMode: 'weekend_advance',
        weekendId: '2026-12-19',
        advanceStartDateTaipei: '2026-12-26',
      }),
      null
    );

    const validCupSession = {
      runId: 'cup-s6',
      weekendId: '2026-12-19',
      eventId: 'evt_dandan_market',
      band: 'normal',
      tierLevel: 4,
      licenseId: 'license_shaker',
      seed: 'wkcup:2026-12-19:normal:dandan-gold-market',
      milestoneKind: 'score',
      milestoneTarget: 1800,
      stepLimit: 24,
      startedAtMs: sat.getTime(),
      obstaclesCleared: 0,
      maxTierReached: 1,
      ordersDelivered: 0,
      isPracticeAttempt: false,
    };
    // Cup with null weekendId / null weekendEventId / null bandAtDayStart / mismatched band rejected
    assert.equal(
      migrateRunSnapshot({
        ...baseSnap,
        runMode: 'weekend_cup',
        weekendId: null,
        weekendEventId: 'evt_dandan_market',
        activeCupSession: validCupSession,
      }),
      null
    );
    assert.equal(
      migrateRunSnapshot({
        ...baseSnap,
        runMode: 'weekend_cup',
        weekendId: '2026-12-19',
        weekendEventId: null,
        activeCupSession: validCupSession,
      }),
      null
    );
    assert.equal(
      migrateRunSnapshot({
        ...baseSnap,
        runMode: 'weekend_cup',
        weekendId: '2026-12-19',
        weekendEventId: 'evt_dandan_market',
        bandAtDayStart: null,
        activeCupSession: validCupSession,
      }),
      null
    );
    assert.equal(
      migrateRunSnapshot({
        ...baseSnap,
        runMode: 'weekend_cup',
        weekendId: '2026-12-19',
        weekendEventId: 'evt_dandan_market',
        bandAtDayStart: 'expert',
        activeCupSession: validCupSession,
      }),
      null
    );

    // Settlement also rejects mismatched cup bandAtDayStart & fake advance date
    resetStoreForIntegration();
    assert.equal(useGameStore.getState().startWeekendCupRun(sat), true);
    useGameStore.setState({ bandAtDayStart: 'novice' });
    const voidedCup = buildSettlementPatch(useGameStore.getState(), true);
    assert.equal(voidedCup.lastCupSettlement, null);
    assert.equal(useGameStore.getState().leaderboard.cupRecords?.length ?? 0, 0);

    resetStoreForIntegration({ highestClearDay: 2 });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({ advanceStartDateTaipei: '2026-99-99' });
    const voidedAdv = buildSettlementPatch(useGameStore.getState(), true);
    assert.equal(voidedAdv.settlement, null);
    assert.equal(useGameStore.getState().highestClearDay, 2);
  });

  // 30. S7 + Non-blocking: Advance preserves target Day unlockedUiFeatures with parked run; flushOutbox concurrent-enqueue safe; practiceDailyByDate resists clock rollback
  await test('Store S7 & Non-blocking: Advance feature flags preserved with parked; flushOutbox async race safe; practice cap resists clock rollback', async () => {
    const sat = new Date('2026-12-19T17:30:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));

    // S7: Parked Day 1 run has only Day 1 features; winning Advance Day 2 must unlock Day 2 features
    resetStoreForIntegration({
      highestClearDay: 1,
      day: 1,
      licenseId: 'license_shaker',
      unlockedUiFeatures: getUnlockedFeaturesForDay(1),
      board: [[{ row: 0, col: 0, terrain: 'NORMAL', obstacle: 'NONE', itemId: 'tea_1', isLocked: false }]],
      rows: 1,
      cols: 1,
    });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    assert.equal(useGameStore.getState().day, 2);
    useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 3 });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    const expectedD2Features = getUnlockedFeaturesForDay(2);
    for (const feat of expectedD2Features) {
      assert.ok(
        useGameStore.getState().unlockedUiFeatures.includes(feat),
        `S7: Advance D2 win with parked run must preserve unlocked feature ${feat}`
      );
    }

    // Non-blocking 1: flushOutbox does NOT drop a cup runId submitted concurrently during async transport
    let lbState = createDefaultLeaderboardSaveState();
    const rec1: CupRecord = {
      runId: 'cup-async-1',
      weekendId: '2026-12-19',
      eventId: 'evt_dandan_market',
      band: 'normal',
      tierLevel: 4,
      licenseId: 'license_shaker',
      seed: 'seed-1',
      milestoneKind: 'score',
      milestoneValue: 1000,
      milestoneTarget: 1800,
      stepsUsed: 15,
      elapsedSec: 30,
      points: 1000,
      finishedAt: sat.toISOString(),
    };
    const rec2: CupRecord = { ...rec1, runId: 'cup-async-2', points: 1200 };
    let injectedDuringFlush = false;
    const svc = new LocalLeaderboardService({
      getState: () => lbState,
      setState: (next) => {
        lbState = next;
      },
      transportSubmitCup: async () => {
        await Promise.resolve();
        if (!injectedDuringFlush) {
          injectedDuringFlush = true;
          // Simulate concurrent submission while rec1 is being flushed
          svc.submitCupRecordSync(rec2);
        }
        return true;
      },
    });
    svc.submitCupRecordSync(rec1);
    const resFlush = await svc.flushOutbox();
    assert.equal(resFlush.flushed, 1);
    assert.equal(resFlush.remaining, 1, 'Concurrently submitted cup-async-2 must NOT be dropped');
    assert.deepEqual(lbState.cupOutbox, ['cup-async-2']);

    // Non-blocking 2: practiceDailyByDate prevents clock rollback (Sat cap hit -> Sun -> Sat) from resetting Sat cap
    const capGold = WEEKEND_TUNING.practiceDailyRewardCap.gold;
    let wp = createDefaultWeekendProgress();
    const satCap1 = computeCappedPracticeReward(wp, '2026-12-19', capGold, 0);
    wp = satCap1.nextProgress;
    assert.equal(satCap1.goldAwarded, capGold);
    // Advance to Sunday and earn Sunday practice reward
    const sunCap = computeCappedPracticeReward(wp, '2026-12-20', capGold, 0);
    wp = sunCap.nextProgress;
    assert.equal(sunCap.goldAwarded, capGold);
    // Roll clock back to Saturday -> Saturday cap is STILL exhausted!
    const satRollback = computeCappedPracticeReward(wp, '2026-12-19', capGold, 0);
    assert.equal(satRollback.goldAwarded, 0, 'Clock rollback to Saturday must NOT reset Saturday practice cap');
    assert.equal(satRollback.capReached, true);
  });

  // 31. T1: Street event thief gold (direct & pendingStreetRewards flush) and recycle gold routed through weekendRepeatableGoldThisRun
  await test('Store T1: Street event gold respects practice cap, advance loss forfeit, and parked/unparked consistency', () => {
    const sat = new Date('2026-12-19T18:00:00+08:00');
    setClockForTest(() => new Date(sat.getTime()));

    const exhaustedWeekend = {
      ...createDefaultWeekendProgress(),
      practiceDaily: {
        dateTaipei: '2026-12-19',
        goldEarned: WEEKEND_TUNING.practiceDailyRewardCap.gold,
        scoreEarned: 0,
        runsRewarded: WEEKEND_TUNING.practiceDailyRewardCap.runs,
      },
      practiceDailyByDate: {
        '2026-12-19': {
          dateTaipei: '2026-12-19',
          goldEarned: WEEKEND_TUNING.practiceDailyRewardCap.gold,
          scoreEarned: 0,
          runsRewarded: WEEKEND_TUNING.practiceDailyRewardCap.runs,
        },
      },
    };

    // (a) Practice cap exhausted (no parked run) + street thief x2 (1 direct, 1 pending flush) -> shopGold unchanged
    resetStoreForIntegration({ shopGold: 50, weekend: exhaustedWeekend });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    useGameStore.getState().triggerStreetEventReward('thief');
    assert.equal(useGameStore.getState().shopGold, 50, 'Direct street thief in practice must not bypass to shopGold');
    assert.equal(useGameStore.getState().weekendRepeatableGoldThisRun, 2);
    // Queue second thief while non-IDLE, then flushPendingQueue
    useGameStore.setState({ phase: 'RESOLVING' });
    useGameStore.getState().triggerStreetEventReward('thief');
    assert.equal(useGameStore.getState().pendingStreetRewards.length, 1);
    useGameStore.setState({ phase: 'IDLE' });
    useGameStore.getState().flushPendingQueue();
    assert.equal(useGameStore.getState().shopGold, 50, 'Pending street thief flush must not bypass to shopGold');
    assert.equal(useGameStore.getState().weekendRepeatableGoldThisRun, 4);
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    assert.equal(useGameStore.getState().shopGold, 50, 'Exhausted practice cap + street thief x2 must leave shopGold unchanged');
    useGameStore.getState().dismissPracticeSettlement();

    // (b) Practice cap exhausted WITH parked main run (shopGold=80) + street thief x2 -> restored shopGold unchanged (80)
    resetStoreForIntegration({
      shopGold: 80,
      day: 2,
      licenseId: 'license_shaker',
      board: [[{ row: 0, col: 0, terrain: 'NORMAL', obstacle: 'NONE', itemId: 'tea_1', isLocked: false }]],
      rows: 1,
      cols: 1,
      weekend: exhaustedWeekend,
    });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.getState().triggerStreetEventReward('thief');
    assert.equal(useGameStore.getState().weekendRepeatableGoldThisRun, 4);
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    assert.equal(useGameStore.getState().shopGold, 80, 'Exhausted practice cap + parked run + street thief x2 must leave shopGold at 80');
    useGameStore.getState().dismissPracticeSettlement();

    // (c) Practice cap NOT exhausted: parked (shopGold=80) vs unparked (shopGold=80) yield identical +4 gold delta on loss
    resetStoreForIntegration({ shopGold: 80 });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), false));
    const unparkedPracticeGold = useGameStore.getState().shopGold;
    assert.equal(unparkedPracticeGold, 84, 'Unparked practice with remaining cap credits +4 street thief gold');
    useGameStore.getState().dismissPracticeSettlement();

    resetStoreForIntegration({
      shopGold: 80,
      day: 2,
      licenseId: 'license_shaker',
      board: [[{ row: 0, col: 0, terrain: 'NORMAL', obstacle: 'NONE', itemId: 'tea_1', isLocked: false }]],
      rows: 1,
      cols: 1,
    });
    assert.equal(useGameStore.getState().startWeekendPracticeRun(2, sat), true);
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), false));
    assert.equal(
      useGameStore.getState().shopGold,
      unparkedPracticeGold,
      'Parked practice with remaining cap must match unparked street thief gold (+4 -> 84)'
    );
    useGameStore.getState().dismissPracticeSettlement();

    // (d) Advance loss (unparked & parked) forfeits street thief x2 gold
    resetStoreForIntegration({ shopGold: 100, highestClearDay: 2 });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({ phase: 'IDLE' });
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.setState({ phase: 'RESOLVING' });
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.setState({ phase: 'IDLE' });
    useGameStore.getState().flushPendingQueue();
    assert.equal(useGameStore.getState().weekendRepeatableGoldThisRun, 4);
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), false));
    assert.equal(useGameStore.getState().shopGold, 100, 'Advance loss (unparked) must NOT retain street thief gold');
    useGameStore.getState().dismissPracticeSettlement();

    resetStoreForIntegration({
      shopGold: 100,
      highestClearDay: 2,
      day: 2,
      licenseId: 'license_shaker',
      board: [[{ row: 0, col: 0, terrain: 'NORMAL', obstacle: 'NONE', itemId: 'tea_1', isLocked: false }]],
      rows: 1,
      cols: 1,
    });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({ phase: 'IDLE' });
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), false));
    assert.equal(useGameStore.getState().shopGold, 100, 'Advance loss (parked) must NOT retain street thief gold');
    useGameStore.getState().dismissPracticeSettlement();

    // (e) Advance win (unparked & parked) both preserve exact +4 street thief x2 gold
    resetStoreForIntegration({ shopGold: 100, highestClearDay: 2 });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({ phase: 'IDLE', stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 2 });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    const unparkedAdvanceBaseWinGold = useGameStore.getState().shopGold;

    resetStoreForIntegration({ shopGold: 100, highestClearDay: 2 });
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({ phase: 'IDLE', stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 2 });
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    assert.equal(
      useGameStore.getState().shopGold - unparkedAdvanceBaseWinGold,
      4,
      'Advance win (unparked) must credit exact +4 street thief x2 gold'
    );

    const parkedBase = {
      shopGold: 100,
      highestClearDay: 2,
      day: 2,
      licenseId: 'license_shaker' as const,
      board: [[{ row: 0, col: 0, terrain: 'NORMAL' as const, obstacle: 'NONE' as const, itemId: 'tea_1', isLocked: false }]],
      rows: 1,
      cols: 1,
    };
    resetStoreForIntegration(parkedBase);
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({ phase: 'IDLE', stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 2 });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    const parkedAdvanceBaseWinGold = useGameStore.getState().shopGold;

    resetStoreForIntegration(parkedBase);
    assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
    useGameStore.setState({ phase: 'IDLE', stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 2 });
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.getState().triggerStreetEventReward('thief');
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    assert.equal(
      useGameStore.getState().shopGold - parkedAdvanceBaseWinGold,
      4,
      'Advance win (parked) must credit exact +4 street thief x2 gold'
    );
  });

  setClockForTest(null);
  console.log(`🎉 All ${passed} weekend tests passed!`);
}

main().catch((err) => {
  console.error('❌ Weekend test failed:', err);
  process.exit(1);
});
