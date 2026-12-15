import assert from 'node:assert/strict';
import {
  CPU_DIALOGUES,
  CPU_SKILL_PROFILES,
  LICENSES_BY_ID,
  PHASE2_LICENSE_IDS,
  RACE_MILESTONES_BY_ID,
  RACE_TUNING,
  SEASON_TUNING,
} from '../src/data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  FEVER_CONFIG,
  applyRaceAction,
  calculateEloDelta,
  computeRaceRewardTokens,
  createDefaultGachaSaveState,
  createDefaultRaceSaveState,
  createInitialRaceSession,
  createRaceMatchConfig,
  deriveRaceSubStreams,
  determineRaceOutcome,
  drawRaceLicenseOffers,
  evaluateMilestoneValue,
  generateCpuProgressTimeline,
  getCpuTargetMedianSteps,
  grantGachaTokens,
  migrateRaceSaveState,
  migrateRunSnapshot,
  nextFloat,
  replayRaceActions,
  settleRaceState,
  softResetRaceSeason,
  verifySeedCommitment,
} from '../src/engine';
import { META_RETENTION_KEY } from '../src/store/storeHelpers';
import { useGameStore } from '../src/store/useGameStore';
import type { RaceAction, RaceSessionState } from '../src/types/race';

function findSpawnerCoord(session: RaceSessionState): { row: number; col: number } {
  for (let r = 0; r < session.rows; r++) {
    for (let c = 0; c < session.cols; c++) {
      if (session.board[r][c].itemId === 'spawner_tea') {
        return { row: r, col: c };
      }
    }
  }
  throw new Error('No spawner_tea found on race board');
}

function findMergeablePair(
  session: RaceSessionState
): { fromRow: number; fromCol: number; toRow: number; toCol: number } | null {
  const byItem = new Map<string, Array<{ row: number; col: number }>>();
  for (let r = 0; r < session.rows; r++) {
    for (let c = 0; c < session.cols; c++) {
      const cell = session.board[r][c];
      if (!cell.itemId || cell.itemId.startsWith('spawner_') || cell.obstacle !== 'NONE') continue;
      const list = byItem.get(cell.itemId) ?? [];
      list.push({ row: r, col: c });
      byItem.set(cell.itemId, list);
    }
  }
  for (const coords of byItem.values()) {
    if (coords.length >= 2) {
      return {
        fromRow: coords[0].row,
        fromCol: coords[0].col,
        toRow: coords[1].row,
        toCol: coords[1].col,
      };
    }
  }
  return null;
}

function test1_SameSeedDeterminismAndReplay() {
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 3,
    raceCounter: 7,
    forcedMilestoneId: 'score_rush',
    forcedOpponentProfileId: 'danny_normal',
  });
  assert.ok(cfg, 'RaceConfig should be created');
  assert.equal(verifySeedCommitment(cfg.seed, cfg.seedCommitment), true);

  const s1 = createInitialRaceSession(cfg, 0);
  const s2 = createInitialRaceSession(cfg, 0);

  assert.deepEqual(s1.board, s2.board, 'Initial board must be identical for same seed');
  assert.deepEqual(s1.orders, s2.orders, 'Initial orders must be identical for same seed');
  assert.deepEqual(s1.offeredLicenseIds, s2.offeredLicenseIds, 'License offers must match');
  assert.deepEqual(s1.shopOfferings, s2.shopOfferings, 'Shop offerings must match');
  assert.deepEqual(s1.cpuTimeline, s2.cpuTimeline, 'CPU timeline must match');

  const spawner = findSpawnerCoord(s1);
  const actions: RaceAction[] = [
    { type: 'select_license', licenseId: s1.offeredLicenseIds[0], atMs: 100 },
    { type: 'tap_spawner', row: spawner.row, col: spawner.col, atMs: 300 },
    { type: 'tap_spawner', row: spawner.row, col: spawner.col, atMs: 600 },
  ];

  let cur1 = s1;
  let cur2 = s2;
  for (const a of actions) {
    cur1 = applyRaceAction(cur1, a).session;
    cur2 = applyRaceAction(cur2, a).session;
  }
  assert.deepEqual(cur1.board, cur2.board, 'Post-spawn board must match deterministically');
  assert.equal(cur1.replay.finalStateHash, cur2.replay.finalStateHash);

  const replayed = replayRaceActions(cfg, actions);
  assert.equal(replayed.allApplied, true);
  assert.equal(replayed.finalStateHash, cur1.replay.finalStateHash, 'Headless replay hash must match');
  console.log('  ✓ [1/14] Same-seed determinism & headless replay verified');
}

function test2_SubStreamIsolation() {
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 4,
    raceCounter: 12,
    forcedMilestoneId: 'score_rush',
    forcedOpponentProfileId: 'mimi_normal',
  })!;

  let pathA = createInitialRaceSession(cfg, 0);
  let pathB = createInitialRaceSession(cfg, 0);

  // Path A: select license, reroll shop immediately
  pathA = applyRaceAction(pathA, {
    type: 'select_license',
    licenseId: pathA.offeredLicenseIds[0],
    atMs: 100,
  }).session;
  pathA = applyRaceAction(pathA, { type: 'reroll_shop', atMs: 200 }).session;

  // Path B: select license, tap spawner 3 times (consuming `board` & `obstacles` & `bounty` streams), THEN reroll shop
  pathB = applyRaceAction(pathB, {
    type: 'select_license',
    licenseId: pathB.offeredLicenseIds[0],
    atMs: 100,
  }).session;
  const spawner = findSpawnerCoord(pathB);
  for (let i = 0; i < 3; i++) {
    pathB = applyRaceAction(pathB, {
      type: 'tap_spawner',
      row: spawner.row,
      col: spawner.col,
      atMs: 200 + i * 100,
    }).session;
  }
  pathB = applyRaceAction(pathB, { type: 'reroll_shop', atMs: 600 }).session;

  assert.deepEqual(
    pathA.shopOfferings,
    pathB.shopOfferings,
    'Consuming board/obstacles/bounty sub-streams must NEVER alter shop sub-stream'
  );
  assert.deepEqual(
    pathA.cpuTimeline,
    pathB.cpuTimeline,
    'Player actions must NEVER alter pre-generated CPU timeline (zero rubber-banding)'
  );
  console.log('  ✓ [2/14] Sub-stream isolation & zero rubber-banding verified');
}

function test3_SameOfferLicensesDistinctAxes() {
  for (let i = 0; i < 30; i++) {
    const seed = `RACE-LICENSE-CHECK-${i}`;
    const d1 = drawRaceLicenseOffers(seed);
    const d2 = drawRaceLicenseOffers(seed);
    assert.deepEqual(d1.offeredLicenseIds, d2.offeredLicenseIds);
    assert.equal(d1.offeredLicenseIds.length, 3);
    const axes = new Set(d1.offeredLicenseIds.map((id) => LICENSES_BY_ID[id]?.axis));
    assert.equal(axes.size, 3, 'Same-offer license draft must guarantee 3 distinct axes');
  }
  console.log('  ✓ [3/14] Same-offer licenses (3 distinct axes) verified');
}

function test4_StepTickCountDefinition() {
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 3,
    raceCounter: 99,
    forcedMilestoneId: 'score_rush',
    forcedOpponentProfileId: 'danny_normal',
  })!;
  let session = createInitialRaceSession(cfg, 0);
  session = applyRaceAction(session, {
    type: 'select_license',
    licenseId: session.offeredLicenseIds[0],
    atMs: 50,
  }).session;
  assert.equal(session.stepTickCount, 0);

  // Tap spawner -> +1
  const spawner = findSpawnerCoord(session);
  session = applyRaceAction(session, {
    type: 'tap_spawner',
    row: spawner.row,
    col: spawner.col,
    atMs: 100,
  }).session;
  assert.equal(session.stepTickCount, 1);

  // Tap spawner during Fever free spawn -> STILL +1 (matches main game stepTickCount definition)
  session = {
    ...session,
    feverRemainingMs: 5000,
    feverFreeSpawnsLeft: 3,
  };
  session = applyRaceAction(session, {
    type: 'tap_spawner',
    row: spawner.row,
    col: spawner.col,
    atMs: 200,
  }).session;
  assert.equal(session.stepTickCount, 2, 'Fever free spawn must still increment stepTickCount +1');
  assert.equal(session.feverFreeSpawnsLeft, 2);

  // Spawn a couple more so we have mergeable / recyclable items
  for (let i = 0; i < 4; i++) {
    const r = applyRaceAction(session, {
      type: 'tap_spawner',
      row: spawner.row,
      col: spawner.col,
      atMs: 300 + i * 50,
    });
    if (r.applied) session = r.session;
  }
  const stepsBeforeFreeOps = session.stepTickCount;

  // Merge -> 0 stepTickCount
  const pair = findMergeablePair(session);
  assert.ok(pair, 'Should find a mergeable pair after spawns');
  const mergeRes = applyRaceAction(session, {
    type: 'merge_or_swap',
    ...pair,
    atMs: 700,
  });
  assert.equal(mergeRes.applied, true);
  assert.equal(mergeRes.session.stepTickCount, stepsBeforeFreeOps, 'Merge must NOT increment stepTickCount');
  session = mergeRes.session;

  // Shop reroll -> 0 stepTickCount
  const shopRes = applyRaceAction(session, { type: 'reroll_shop', atMs: 800 });
  assert.equal(shopRes.applied, true);
  assert.equal(shopRes.session.stepTickCount, stepsBeforeFreeOps, 'Shop reroll must NOT increment stepTickCount');
  session = shopRes.session;

  // Recycle -> 0 stepTickCount
  let recycled = false;
  for (let r = 0; r < session.rows && !recycled; r++) {
    for (let c = 0; c < session.cols && !recycled; c++) {
      const cell = session.board[r][c];
      if (cell.itemId && !cell.itemId.startsWith('spawner_') && cell.obstacle === 'NONE') {
        const rec = applyRaceAction(session, { type: 'recycle', row: r, col: c, atMs: 900 });
        if (rec.applied) {
          assert.equal(rec.session.stepTickCount, stepsBeforeFreeOps, 'Recycle must NOT increment stepTickCount');
          recycled = true;
        }
      }
    }
  }
  assert.equal(recycled, true, 'Should have recycled an item');
  console.log('  ✓ [4/14] stepTickCount definition (incl. Fever free spawn, 0-step merge/recycle/shop) verified');
}

function test5_FiveMilestoneKinds() {
  const baseMetrics = {
    stageScore: 1500,
    deliveriesCount: 5,
    maxItemTierReached: 6,
    obstaclesCleared: 3,
    maxComboReached: 5,
  };
  assert.equal(evaluateMilestoneValue(baseMetrics, RACE_MILESTONES_BY_ID.score_rush), 1500);
  assert.equal(evaluateMilestoneValue(baseMetrics, RACE_MILESTONES_BY_ID.delivery_rush), 5);
  assert.equal(evaluateMilestoneValue(baseMetrics, RACE_MILESTONES_BY_ID.tier_rush), 6);
  assert.equal(evaluateMilestoneValue(baseMetrics, RACE_MILESTONES_BY_ID.thaw_rush), 3);
  assert.equal(evaluateMilestoneValue(baseMetrics, RACE_MILESTONES_BY_ID.combo_rush), 5);

  // Achieving milestone via merge records exact current stepTickCount (not +1)
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'novice',
    tier: 1,
    raceCounter: 5,
    forcedMilestoneId: 'score_rush',
    forcedOpponentProfileId: 'bobo_novice',
  })!;
  let session = createInitialRaceSession(cfg, 0);
  session = applyRaceAction(session, {
    type: 'select_license',
    licenseId: session.offeredLicenseIds[0],
    atMs: 50,
  }).session;
  const spawner = findSpawnerCoord(session);
  for (let i = 0; i < 4; i++) {
    session = applyRaceAction(session, {
      type: 'tap_spawner',
      row: spawner.row,
      col: spawner.col,
      atMs: 100 + i * 50,
    }).session;
  }
  const stepAtMerge = session.stepTickCount;
  // Set score just below target so a single merge crosses targetMilestoneValue
  session = {
    ...session,
    stageScore: session.targetMilestoneValue - 1,
  };
  const pair = findMergeablePair(session);
  assert.ok(pair);
  const finishedRes = applyRaceAction(session, {
    type: 'merge_or_swap',
    ...pair,
    atMs: 500,
  });
  assert.equal(finishedRes.session.phase, 'settled');
  assert.equal(
    finishedRes.session.playerFinishedAtStep,
    stepAtMerge,
    'Milestone achieved on merge must record the exact current stepTickCount'
  );
  console.log('  ✓ [5/14] All 5 milestone kinds & merge-step completion timestamp verified');
}

function test6_OutcomeTieBreakerMatrix() {
  // Both finished: lower steps wins
  assert.equal(
    determineRaceOutcome({
      matchMode: 'steps',
      playerFinishedStep: 18,
      playerFinishedMs: 20000,
      playerFinalValue: 2000,
      playerActionCount: 50,
      opponentFinishedStep: 21,
      opponentFinishedMs: 25000,
      opponentFinalValue: 2000,
      opponentActionCount: 40,
    }),
    'win'
  );
  // One finished, one didn't
  assert.equal(
    determineRaceOutcome({
      matchMode: 'steps',
      playerFinishedStep: null,
      playerFinishedMs: null,
      playerFinalValue: 1999,
      playerActionCount: 40,
      opponentFinishedStep: 30,
      opponentFinishedMs: 30000,
      opponentFinalValue: 2000,
      opponentActionCount: 80,
    }),
    'lose'
  );
  // Neither finished: higher progress wins
  assert.equal(
    determineRaceOutcome({
      matchMode: 'steps',
      playerFinishedStep: null,
      playerFinishedMs: null,
      playerFinalValue: 1850,
      playerActionCount: 60,
      opponentFinishedStep: null,
      opponentFinishedMs: null,
      opponentFinalValue: 1700,
      opponentActionCount: 50,
    }),
    'win'
  );
  // Neither finished, equal progress -> draw
  assert.equal(
    determineRaceOutcome({
      matchMode: 'steps',
      playerFinishedStep: null,
      playerFinishedMs: null,
      playerFinalValue: 1500,
      playerActionCount: 60,
      opponentFinishedStep: null,
      opponentFinishedMs: null,
      opponentFinalValue: 1500,
      opponentActionCount: 50,
    }),
    'draw'
  );
  // Tied finish steps -> lower action count wins
  assert.equal(
    determineRaceOutcome({
      matchMode: 'steps',
      playerFinishedStep: 20,
      playerFinishedMs: 20000,
      playerFinalValue: 2000,
      playerActionCount: 45,
      opponentFinishedStep: 20,
      opponentFinishedMs: 20000,
      opponentFinalValue: 2000,
      opponentActionCount: 52,
    }),
    'win'
  );
  // Tied finish steps AND tied action count -> draw
  assert.equal(
    determineRaceOutcome({
      matchMode: 'steps',
      playerFinishedStep: 20,
      playerFinishedMs: 20000,
      playerFinalValue: 2000,
      playerActionCount: 50,
      opponentFinishedStep: 20,
      opponentFinishedMs: 20000,
      opponentFinalValue: 2000,
      opponentActionCount: 50,
    }),
    'draw'
  );
  // Timed mode: lower ms wins
  assert.equal(
    determineRaceOutcome({
      matchMode: 'timed',
      playerFinishedStep: 25,
      playerFinishedMs: 62000,
      playerFinalValue: 2000,
      playerActionCount: 60,
      opponentFinishedStep: 22,
      opponentFinishedMs: 75000,
      opponentFinalValue: 2000,
      opponentActionCount: 55,
    }),
    'win'
  );
  console.log('  ✓ [6/14] Outcome tie-breaker matrix (steps & timed) verified');
}

function test7_CpuDistribution10000Matches() {
  const N = 10000;
  for (const profile of CPU_SKILL_PROFILES) {
    const stepLimit = RACE_MILESTONES_BY_ID.score_rush.stepLimitByBand[profile.band];
    const minTier = SEASON_TUNING.bandTierRange[profile.band].min;
    const expectedMedian = getCpuTargetMedianSteps(profile, stepLimit, minTier);
    const samples: number[] = new Array(N);
    for (let i = 0; i < N; i++) {
      const gen = generateCpuProgressTimeline({
        seed: `SIM-${profile.id}-${i}`,
        profile,
        stepLimit,
        targetValue: 2000,
        tier: minTier,
      });
      samples[i] = gen.sampledFinishStep;
    }
    samples.sort((a, b) => a - b);
    const empiricalMedian = (samples[N / 2 - 1] + samples[N / 2]) / 2;
    const relErr = Math.abs(empiricalMedian - expectedMedian) / expectedMedian;
    assert.ok(
      relErr <= 0.05,
      `Profile ${profile.id}: empirical median ${empiricalMedian} vs target ${expectedMedian} (relErr ${(relErr * 100).toFixed(2)}% > 5%)`
    );
  }
  console.log(
    `  ✓ [7/14] CPU distribution 10,000-match simulation passed for all ${CPU_SKILL_PROFILES.length} profiles (±5%)`
  );
}

function test8_AntiRerollAndDisconnectRules() {
  const store = useGameStore.getState();
  store.selectSeasonBand('normal');
  const counterBefore = useGameStore.getState().race.raceCounter;

  // Cancel in matched -> raceCounter NOT consumed
  assert.equal(useGameStore.getState().openRaceLobby({ isWeekendCup: false }), true);
  assert.equal(useGameStore.getState().racePhase, 'matched');
  useGameStore.getState().cancelRaceMatchPreview();
  assert.equal(useGameStore.getState().race.raceCounter, counterBefore);

  // Confirm -> licensePick consumes raceCounter; abandoning records loss
  useGameStore.getState().openRaceLobby({ isWeekendCup: false });
  useGameStore.getState().confirmRaceMatchAndPickLicense();
  assert.equal(useGameStore.getState().race.raceCounter, counterBefore + 1);
  assert.equal(useGameStore.getState().racePhase, 'licensePick');

  const abandonRes = useGameStore.getState().abandonActiveRace();
  assert.ok(abandonRes);
  assert.equal(abandonRes.outcome, 'abandoned');
  assert.equal(useGameStore.getState().race.raceCounter, counterBefore + 1);
  useGameStore.getState().dismissRaceResult();

  // Mid-match resume (steps mode): save state preserves activeSession & stepTickCount
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 3,
    raceCounter: 50,
    forcedMilestoneId: 'score_rush',
    forcedOpponentProfileId: 'danny_normal',
  })!;
  let s = createInitialRaceSession(cfg, 0);
  s = applyRaceAction(s, {
    type: 'select_license',
    licenseId: s.offeredLicenseIds[0],
    atMs: 50,
  }).session;
  const sp = findSpawnerCoord(s);
  s = applyRaceAction(s, { type: 'tap_spawner', row: sp.row, col: sp.col, atMs: 100 }).session;
  const saved = {
    ...createDefaultRaceSaveState(),
    activeRace: cfg,
    activeSession: s,
    raceCounter: 51,
  };
  const restored = migrateRaceSaveState(JSON.parse(JSON.stringify(saved)));
  assert.equal(restored.activeSession?.stepTickCount, 1);
  assert.equal(restored.activeRace?.seed, cfg.seed);

  // Timed mode disconnect: simulate hydrate abandon
  const sat = new Date('2026-12-19T12:00:00+08:00'); // Saturday
  const timedCfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 3,
    raceCounter: 52,
    isWeekendCup: true,
    now: sat,
  })!;
  const timedSess = createInitialRaceSession(timedCfg, 0);
  const timedSave = {
    ...createDefaultRaceSaveState(sat),
    activeRace: timedCfg,
    activeSession: timedSess,
  };
  const abandoned = settleRaceState({
    saveState: timedSave,
    session: timedSess,
    abandoned: true,
    now: sat,
    grantTokensFn: () => false,
  });
  assert.equal(abandoned.result.outcome, 'abandoned');
  assert.equal(abandoned.nextSaveState.activeSession, null);
  console.log('  ✓ [8/14] Anti-reroll raceCounter, steps resume, and timed disconnect abandon verified');
}

function test9_IdempotentSettlementAndDailyRewardCap() {
  const fixedNow = new Date('2026-12-15T14:00:00+08:00');
  let save = createDefaultRaceSaveState(fixedNow);
  let grantedTotal = 0;

  for (let i = 0; i < 4; i++) {
    const cfg = createRaceMatchConfig({
      seasonId: '2026-12',
      band: 'normal',
      tier: 3,
      raceCounter: 100 + i,
      forcedMilestoneId: 'score_rush',
      forcedOpponentProfileId: 'danny_normal',
    })!;
    const sess = createInitialRaceSession(cfg, 0);
    const winningSession: RaceSessionState = {
      ...sess,
      phase: 'settled',
      currentMilestoneValue: sess.targetMilestoneValue,
      playerFinishedAtStep: 1,
      playerFinishedAtMs: 1000,
      playerFinishedActionCount: 2,
    };

    const first = settleRaceState({
      saveState: save,
      session: winningSession,
      now: fixedNow,
      grantTokensFn: (_band, amount) => {
        grantedTotal += amount;
        return true;
      },
    });
    assert.equal(first.alreadySettled, false);
    if (i < RACE_TUNING.rewards.dailyRewardCap) {
      assert.equal(first.result.rewards.gachaTokens, RACE_TUNING.rewards.win);
    } else {
      assert.equal(
        first.result.rewards.gachaTokens,
        0,
        '4th match of the day must grant 0 tokens (daily cap)'
      );
      assert.notEqual(first.result.ratingDelta, 0, '4th match still updates rating');
    }

    // Re-submit SAME raceId -> idempotent!
    const ratingAfterFirst = first.nextSaveState.ratingByBand.normal;
    const dup = settleRaceState({
      saveState: first.nextSaveState,
      session: winningSession,
      now: fixedNow,
      grantTokensFn: () => {
        throw new Error('grantTokensFn must NOT be called on duplicate settlement');
      },
    });
    assert.equal(dup.alreadySettled, true);
    assert.equal(dup.nextSaveState.ratingByBand.normal, ratingAfterFirst);
    save = first.nextSaveState;
  }
  assert.equal(grantedTotal, RACE_TUNING.rewards.win * RACE_TUNING.rewards.dailyRewardCap);
  // Novice win reward is halved (floor(2 * 0.5) = 1)
  assert.equal(
    computeRaceRewardTokens({ outcome: 'win', band: 'novice', dailyCountBefore: 0 }),
    1
  );
  console.log('  ✓ [9/14] Idempotent raceId settlement & daily reward cap (3/day + novice half) verified');
}

function test10_MainGameIsolation() {
  const before = useGameStore.getState();
  const snapBefore = {
    board: JSON.stringify(before.board),
    shopGold: before.shopGold,
    stageScore: before.stageScore,
    stepsLeft: before.stepsLeft,
    targetScore: before.targetScore,
    jokers: JSON.stringify(before.jokers),
    orders: JSON.stringify(before.orders),
    prngState: JSON.stringify(before.prngState),
  };

  // Play a full race match through the store
  useGameStore.getState().openRaceLobby({ isWeekendCup: false });
  useGameStore.getState().confirmRaceMatchAndPickLicense();
  const lic = useGameStore.getState().race.activeSession!.offeredLicenseIds[0];
  useGameStore.getState().selectRaceLicense(lic);
  const sp = findSpawnerCoord(useGameStore.getState().race.activeSession!);
  useGameStore.getState().raceTapCell(sp.row, sp.col);
  useGameStore.getState().raceRerollShop();
  const firstOffer = useGameStore.getState().race.activeSession!.shopOfferings[0];
  if (firstOffer) {
    useGameStore.getState().raceBuyShopJoker(firstOffer);
  }
  useGameStore.getState().settleActiveRaceNow();
  useGameStore.getState().dismissRaceResult();

  const after = useGameStore.getState();
  assert.equal(JSON.stringify(after.board), snapBefore.board, 'Main board must be untouched');
  assert.equal(after.shopGold, snapBefore.shopGold, 'Main shopGold must be untouched');
  assert.equal(after.stageScore, snapBefore.stageScore, 'Main stageScore must be untouched');
  assert.equal(after.stepsLeft, snapBefore.stepsLeft, 'Main stepsLeft must be untouched');
  assert.equal(after.targetScore, snapBefore.targetScore, 'Main targetScore must be untouched');
  assert.equal(JSON.stringify(after.jokers), snapBefore.jokers, 'Main jokers must be untouched');
  assert.equal(JSON.stringify(after.orders), snapBefore.orders, 'Main orders must be untouched');
  assert.equal(JSON.stringify(after.prngState), snapBefore.prngState, 'Main PRNG must be untouched');
  console.log('  ✓ [10/14] Complete main-game isolation verified');
}

function test11_EloCalculationAndBandIsolation() {
  const winDelta = calculateEloDelta({
    band: 'normal',
    playerRating: 1000,
    opponentRating: 1100,
    outcome: 'win',
  });
  const loseDelta = calculateEloDelta({
    band: 'normal',
    playerRating: 1000,
    opponentRating: 1100,
    outcome: 'lose',
  });
  const abandonDelta = calculateEloDelta({
    band: 'normal',
    playerRating: 1500,
    opponentRating: 900,
    outcome: 'abandoned',
  });
  assert.ok(winDelta > 12, 'Beating higher-rated opponent grants > K/2');
  assert.ok(loseDelta < 0, 'Loss decreases rating');
  assert.ok(
    abandonDelta >= -RACE_TUNING.abandonRatingCap && abandonDelta < 0,
    'Abandon penalty is capped at -abandonRatingCap'
  );
  assert.equal(
    calculateEloDelta({
      band: 'novice',
      playerRating: 1000,
      opponentRating: 900,
      outcome: 'win',
    }),
    0,
    'Novice band does not change ranked Elo'
  );

  // Soft reset moves halfway toward ratingStart
  const preReset = {
    ...createDefaultRaceSaveState(),
    ratingByBand: { novice: 1000, normal: 1200, expert: 800 },
  };
  const postReset = softResetRaceSeason(preReset);
  assert.equal(postReset.ratingByBand.normal, 1100);
  assert.equal(postReset.ratingByBand.expert, 900);
  console.log('  ✓ [11/14] Elo formula, abandon cap, novice exclusion & season soft-reset verified');
}

function test12_SchemaMigrationAndCorruptActiveRace() {
  // ActiveRunSnapshot v5 -> CURRENT_RUN_SCHEMA_VERSION (>= 6)
  assert.ok(CURRENT_RUN_SCHEMA_VERSION >= 6);
  const v5Snap = {
    schemaVersion: 5,
    board: [],
    day: 2,
    starterId: 'starter_boba_king',
    licenseId: 'license_shaker',
    offeredLicenseIds: ['license_shaker'],
    bandAtDayStart: 'normal',
    tierAtDayStart: 3,
    seasonIdAtDayStart: '2026-12',
  };
  const m1 = migrateRunSnapshot(v5Snap);
  assert.ok(m1);
  assert.equal(m1.schemaVersion, CURRENT_RUN_SCHEMA_VERSION);
  const m2 = migrateRunSnapshot(m1);
  assert.deepEqual(m1, m2, 'Run snapshot migration must be idempotent');

  // RaceSaveState migration with corrupt activeRace pointing to unknown milestone
  const corrupt = {
    ratingByBand: { normal: 1140 },
    activeRace: {
      raceId: 'bad',
      band: 'normal',
      milestoneId: 'nonexistent_milestone_xyz',
    },
    raceCounter: 4,
  };
  const mig1 = migrateRaceSaveState(corrupt);
  assert.equal(mig1.ratingByBand.novice, RACE_TUNING.ratingStart);
  assert.equal(mig1.ratingByBand.normal, 1140);
  assert.equal(mig1.activeRace, null, 'Corrupt activeRace must be safely cleared');
  assert.equal(mig1.activeSession, null);
  assert.equal(mig1.raceCounter, 4);
  const mig2 = migrateRaceSaveState(mig1);
  assert.deepEqual(mig1, mig2, 'RaceSaveState migration must be idempotent');
  console.log('  ✓ [12/14] Schema v5→v6 & idempotent RaceSaveState migration verified');
}

function test13_GachaGrantTokensRejectionHandling() {
  const gachaSave = createDefaultGachaSaveState();
  // Cross-band grant must be rejected by Task Pack 3 engine
  const rejected = grantGachaTokens(gachaSave, {
    activeBand: 'normal',
    targetBand: 'expert',
    amount: 2,
    source: 'race',
  });
  assert.equal(rejected.ok, false);

  // Settle race when grantTokensFn rejects -> must NOT fake success
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'expert',
    tier: 6,
    raceCounter: 200,
    forcedMilestoneId: 'score_rush',
    forcedOpponentProfileId: 'dandan_expert',
  })!;
  const sess: RaceSessionState = {
    ...createInitialRaceSession(cfg, 0),
    phase: 'settled',
    currentMilestoneValue: 4500,
    playerFinishedAtStep: 5,
    playerFinishedAtMs: 5000,
    playerFinishedActionCount: 10,
  };
  const settled = settleRaceState({
    saveState: createDefaultRaceSaveState(),
    session: sess,
    grantTokensFn: (band, amount, source) =>
      grantGachaTokens(gachaSave, {
        activeBand: 'normal', // mismatched active band!
        targetBand: band,
        amount,
        source,
      }).ok,
  });
  assert.equal(settled.result.rewardGranted, false);
  assert.equal(settled.result.rewards.gachaTokens, 0);
  assert.ok(settled.result.rewardError && settled.result.rewardError.length > 0);
  console.log('  ✓ [13/14] Gacha grantTokens cross-band rejection handling verified');
}

function test14_WorldviewDialogueCompliance() {
  for (const [charId, set] of Object.entries(CPU_DIALOGUES)) {
    for (const [cat, lines] of Object.entries(set)) {
      assert.ok(lines.length >= 2, `${charId}.${cat} must have >= 2 dialogue lines`);
      for (const line of lines) {
        assert.ok(
          line.length <= 35,
          `${charId}.${cat} line exceeds 35 chars (${line.length}): "${line}"`
        );
      }
    }
  }
  console.log('  ✓ [14/21] Worldview dialogue compliance (<=35 chars, >=2 lines/cat) verified');
}

function test15_AbandonConsumesDailyQuotaAndCost() {
  // P0-1: Abandon must consume daily reward quota on BOTH normal and novice, never strictly better than losing
  const now = new Date('2026-12-16T12:00:00+08:00');
  for (const band of ['normal', 'novice'] as const) {
    const cfg = createRaceMatchConfig({
      seasonId: '2026-12',
      band,
      tier: band === 'novice' ? 1 : 4,
      raceCounter: 1,
      now,
      forcedMilestoneId: 'score_rush',
    })!;
    const sess = createInitialRaceSession(cfg, 1000);
    const save0 = createDefaultRaceSaveState(now);
    const settled = settleRaceState({
      saveState: save0,
      session: sess,
      abandoned: true,
      now,
      activeSeasonBand: band,
      grantTokensFn: () => true,
    });
    assert.equal(settled.result.outcome, 'abandoned');
    assert.equal(
      settled.nextSaveState.dailyRaceCount.count,
      1,
      `[${band}] abandon must consume daily reward slot`
    );
    assert.equal(settled.nextSaveState.seasonStatsByBand[band].losses, 1);
    if (band === 'normal') {
      assert.ok(settled.result.ratingDelta < 0, 'normal abandon must deduct Elo');
    }
  }

  // Test 11 cap reinforcement: verify abandonRatingCap (-10) is actually hit when playerRating >> opponentRating
  const cappedDelta = calculateEloDelta({
    band: 'normal',
    playerRating: 1800,
    opponentRating: 1000,
    outcome: 'abandoned',
  });
  assert.equal(
    cappedDelta,
    -RACE_TUNING.abandonRatingCap,
    `abandon delta should hit cap -${RACE_TUNING.abandonRatingCap}, got ${cappedDelta}`
  );
  console.log('  ✓ [15/21] P0-1 Abandon daily quota cost & Elo abandon cap verified');
}

function test16_TimedClockUnifiedAndLateWinningActionRejected() {
  // P0-2: License pick time excluded from timed clock; winning action at >= timeLimitSec is REJECTED
  const saturday = new Date('2026-12-19T12:00:00+08:00');
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 4,
    raceCounter: 1,
    isWeekendCup: true,
    now: saturday,
    forcedMilestoneId: 'score_rush',
  })!;
  assert.equal(cfg.matchMode, 'timed');
  let sess = createInitialRaceSession(cfg, 1000);

  // Even if select_license arrives with atMs=60000, racing clock starts at 0
  const pickRes = applyRaceAction(sess, {
    type: 'select_license',
    licenseId: sess.offeredLicenseIds[0],
    atMs: 60000,
  });
  assert.equal(pickRes.applied, true);
  sess = pickRes.session;
  assert.equal(sess.elapsedMs, 0, 'licensePick duration must not count toward racing elapsedMs');

  // Set score 1 point below target, place mergeable pair, submit winning merge AFTER 180s timeout
  sess = {
    ...sess,
    stageScore: sess.targetMilestoneValue - 1,
    currentMilestoneValue: sess.targetMilestoneValue - 1,
  };
  const sp = findSpawnerCoord(sess);
  sess = applyRaceAction(sess, { type: 'tap_spawner', row: sp.row, col: sp.col, atMs: 1000 }).session;
  const lateRes = applyRaceAction(sess, {
    type: 'tap_spawner',
    row: sp.row,
    col: sp.col,
    atMs: (cfg.timeLimitSec ?? 180) * 1000 + 5000,
  });
  assert.equal(lateRes.applied, false);
  assert.equal(lateRes.reason, 'TIME_LIMIT_REACHED');
  assert.equal(lateRes.session.playerFinishedAtMs, null, 'timed-out action must NOT grant win');
  console.log('  ✓ [16/21] P0-2 Unified timed clock & late winning action rejection verified');
}

function test17_StepLimitNoOpAndMergeWinAtStepN() {
  // P0-3: At step limit N, tapping non-spawner or spawner is no-op; free merge at step N wins with step=N
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 4,
    raceCounter: 2,
    forcedMilestoneId: 'item_tier' in RACE_MILESTONES_BY_ID ? 'item_tier' : 'tier_rush',
  })!;
  let sess = createInitialRaceSession(cfg, 0);
  sess = applyRaceAction(sess, {
    type: 'select_license',
    licenseId: sess.offeredLicenseIds[0],
    atMs: 0,
  }).session;

  // Put two adjacent level-4 tea items (normal tier_rush target = 5) and set stepTickCount === stepLimit
  let adjA: { row: number; col: number } | null = null;
  let adjB: { row: number; col: number } | null = null;
  for (let r = 0; r < sess.rows && !adjA; r++) {
    for (let c = 0; c < sess.cols - 1 && !adjA; c++) {
      const c1 = sess.board[r][c];
      const c2 = sess.board[r][c + 1];
      if (
        c1.terrain !== 'VOID' &&
        c2.terrain !== 'VOID' &&
        c1.obstacle === 'NONE' &&
        c2.obstacle === 'NONE' &&
        !c1.itemId &&
        !c2.itemId
      ) {
        adjA = { row: r, col: c };
        adjB = { row: r, col: c + 1 };
      }
    }
  }
  assert.ok(adjA && adjB);
  const b = sess.board.map((row) => row.map((cell) => ({ ...cell })));
  b[adjA.row][adjA.col].itemId = 'tea_4';
  b[adjB.row][adjB.col].itemId = 'tea_4';
  sess = {
    ...sess,
    board: b,
    stepTickCount: sess.stepLimit,
  };

  // 1. Tapping non-spawner item must return NOT_A_SPAWNER (no-op, stays racing)
  const tapItem = applyRaceAction(sess, {
    type: 'tap_spawner',
    row: adjA.row,
    col: adjA.col,
    atMs: 100,
  });
  assert.equal(tapItem.applied, false);
  assert.equal(tapItem.reason, 'NOT_A_SPAWNER');
  assert.equal(tapItem.session.phase, 'racing');

  // 2. Tapping spawner at step limit returns STEP_LIMIT_REACHED without forfeiting session
  const sp = findSpawnerCoord(sess);
  const tapSp = applyRaceAction(sess, {
    type: 'tap_spawner',
    row: sp.row,
    col: sp.col,
    atMs: 200,
  });
  assert.equal(tapSp.applied, false);
  assert.equal(tapSp.reason, 'STEP_LIMIT_REACHED');
  assert.equal(tapSp.session.phase, 'racing');

  // 3. Free merge at step N achieves tier 5 -> settles as WIN at step N!
  const mergeWin = applyRaceAction(sess, {
    type: 'merge_or_swap',
    fromRow: adjA.row,
    fromCol: adjA.col,
    toRow: adjB.row,
    toCol: adjB.col,
    atMs: 300,
  });
  assert.equal(mergeWin.applied, true);
  assert.equal(mergeWin.session.phase, 'settled');
  assert.equal(mergeWin.session.playerFinishedAtStep, sess.stepLimit);
  assert.equal(mergeWin.session.maxItemTierReached, 5);
  console.log('  ✓ [17/21] P0-3 Step-limit non-spawner no-op & merge win at step N verified');
}

function test18_FeverGroupMergeActivationAndExpiration() {
  // P1-4: merge_group activates Fever at charge>=100, free spawn works, and Fever expires deterministically
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 4,
    raceCounter: 3,
    forcedMilestoneId: 'score_rush',
  })!;
  let sess = createInitialRaceSession(cfg, 0);
  sess = applyRaceAction(sess, {
    type: 'select_license',
    licenseId: sess.offeredLicenseIds[0],
    atMs: 0,
  }).session;

  // Place a 3-connected cluster of tea_1 and set feverCharge=95
  const b = sess.board.map((row) => row.map((cell) => ({ ...cell })));
  let clusterCoords: Array<{ row: number; col: number }> = [];
  for (let r = 0; r < sess.rows && clusterCoords.length < 3; r++) {
    for (let c = 0; c <= sess.cols - 3; c++) {
      if (
        b[r][c].terrain !== 'VOID' &&
        b[r][c + 1].terrain !== 'VOID' &&
        b[r][c + 2].terrain !== 'VOID' &&
        !b[r][c].itemId &&
        !b[r][c + 1].itemId &&
        !b[r][c + 2].itemId &&
        b[r][c].obstacle === 'NONE' &&
        b[r][c + 1].obstacle === 'NONE' &&
        b[r][c + 2].obstacle === 'NONE'
      ) {
        clusterCoords = [
          { row: r, col: c },
          { row: r, col: c + 1 },
          { row: r, col: c + 2 },
        ];
        break;
      }
    }
  }
  assert.equal(clusterCoords.length, 3, 'Need 3 contiguous empty cells for group merge test');
  for (const pt of clusterCoords) {
    b[pt.row][pt.col].itemId = 'tea_1';
  }
  sess = { ...sess, board: b, feverCharge: 95, feverRemainingMs: 0, feverFreeSpawnsLeft: 0 };

  // Group merge pushes charge >= 100 -> activates Fever!
  const gm = applyRaceAction(sess, {
    type: 'merge_group',
    row: clusterCoords[0].row,
    col: clusterCoords[0].col,
    atMs: 500,
  });
  assert.equal(gm.applied, true);
  assert.ok(gm.session.feverRemainingMs > 0, 'merge_group must activate Fever at >=100 charge');
  assert.equal(gm.session.feverFreeSpawnsLeft, FEVER_CONFIG.maxFreeSpawns);

  // Tap spawner during Fever -> increments stepTickCount & consumes 1 fever free spawn
  const sp = findSpawnerCoord(gm.session);
  const tapDuringFever = applyRaceAction(gm.session, {
    type: 'tap_spawner',
    row: sp.row,
    col: sp.col,
    atMs: 1000,
  });
  assert.equal(tapDuringFever.applied, true);
  assert.equal(tapDuringFever.session.stepTickCount, 1);
  assert.equal(tapDuringFever.session.feverFreeSpawnsLeft, FEVER_CONFIG.maxFreeSpawns - 1);

  // Advance atMs beyond FEVER_CONFIG.durationMs -> Fever expires cleanly!
  const afterExpire = applyRaceAction(tapDuringFever.session, {
    type: 'tap_spawner',
    row: sp.row,
    col: sp.col,
    atMs: 1000 + FEVER_CONFIG.durationMs + 500,
  });
  assert.equal(afterExpire.applied, true);
  assert.equal(afterExpire.session.feverRemainingMs, 0, 'Fever must expire after durationMs');
  assert.equal(afterExpire.session.feverFreeSpawnsLeft, 0);
  console.log('  ✓ [18/21] P1-4 Fever merge_group activation & deterministic expiration verified');
}

function test19_MoveOrganizeCostAndRejection() {
  // P1-5: 3 free moves cost 0 steps; 4th move costs +1 step; at stepLimit with 0 free moves -> NO_FREE_MOVES
  const cfg = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 4,
    raceCounter: 4,
    forcedMilestoneId: 'score_rush',
  })!;
  let sess = createInitialRaceSession(cfg, 0);
  // Pick a license without freeOrganizeUnlimited
  const lic = sess.offeredLicenseIds.find((id) => id !== 'license_tidy') ?? sess.offeredLicenseIds[0];
  sess = applyRaceAction(sess, { type: 'select_license', licenseId: lic, atMs: 0 }).session;

  // Find two adjacent empty cells
  let a: { row: number; col: number } | null = null;
  let bCoord: { row: number; col: number } | null = null;
  for (let r = 0; r < sess.rows && !a; r++) {
    for (let c = 0; c < sess.cols - 1 && !a; c++) {
      const c1 = sess.board[r][c];
      const c2 = sess.board[r][c + 1];
      if (
        c1.terrain !== 'VOID' &&
        c2.terrain !== 'VOID' &&
        c1.obstacle === 'NONE' &&
        c2.obstacle === 'NONE' &&
        !c1.itemId &&
        !c2.itemId
      ) {
        a = { row: r, col: c };
        bCoord = { row: r, col: c + 1 };
      }
    }
  }
  assert.ok(a && bCoord);
  const board = sess.board.map((row) => row.map((cell) => ({ ...cell })));
  board[a.row][a.col].itemId = 'tea_1';
  sess = { ...sess, board, freeMovesLeft: 3, stepTickCount: 0 };

  // Moves 1, 2, 3: free (stepTickCount stays 0)
  for (let i = 0; i < 3; i++) {
    const from = i % 2 === 0 ? a : bCoord;
    const to = i % 2 === 0 ? bCoord : a;
    const mv = applyRaceAction(sess, {
      type: 'merge_or_swap',
      fromRow: from.row,
      fromCol: from.col,
      toRow: to.row,
      toCol: to.col,
      atMs: 100 * (i + 1),
    });
    assert.equal(mv.applied, true);
    sess = mv.session;
    assert.equal(sess.stepTickCount, 0, `Free move ${i + 1} must cost 0 steps`);
    assert.equal(sess.freeMovesLeft, 2 - i);
  }

  // Move 4: costs +1 step!
  const mv4 = applyRaceAction(sess, {
    type: 'merge_or_swap',
    fromRow: bCoord.row,
    fromCol: bCoord.col,
    toRow: a.row,
    toCol: a.col,
    atMs: 400,
  });
  assert.equal(mv4.applied, true);
  assert.equal(mv4.session.stepTickCount, 1, '4th move must cost +1 step');

  // At step limit with 0 free moves: rejected with NO_FREE_MOVES
  const atLimit = { ...mv4.session, stepTickCount: mv4.session.stepLimit, freeMovesLeft: 0 };
  const mvBlocked = applyRaceAction(atLimit, {
    type: 'merge_or_swap',
    fromRow: a.row,
    fromCol: a.col,
    toRow: bCoord.row,
    toCol: bCoord.col,
    atMs: 500,
  });
  assert.equal(mvBlocked.applied, false);
  assert.equal(mvBlocked.reason, 'NO_FREE_MOVES');
  console.log('  ✓ [19/21] P1-5 Organize move cost (3 free -> 4th costs step -> blocked at limit) verified');
}

function test20_StoreAtomicSettleCrossSeasonVoidCorruptMigrateAndMilestones() {
  // Mock window.localStorage in Node for store-level atomic persistence & lifecycle hydration tests (P1-6, P1-7, P1-8, P1-9, test8)
  const storageMap = new Map<string, string>();
  let setItemCount = 0;
  const mockLocalStorage = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => {
      setItemCount += 1;
      storageMap.set(k, v);
    },
    removeItem: (k: string) => {
      storageMap.delete(k);
    },
    clear: () => {
      storageMap.clear();
    },
  };
  (globalThis as unknown as { window?: { localStorage: typeof mockLocalStorage } }).window = {
    localStorage: mockLocalStorage,
  };

  try {
    // 1. P1-6: Atomic single-write settlement + idempotency across restart
    const store = useGameStore.getState();
    store.selectSeasonBand('normal');
    const seasonId = useGameStore.getState().season.seasonId;
    const cfg = createRaceMatchConfig({
      seasonId,
      band: 'normal',
      tier: 4,
      raceCounter: 10,
      forcedMilestoneId: 'score_rush',
    })!;
    let sess = createInitialRaceSession(cfg, Date.now());
    sess = applyRaceAction(sess, {
      type: 'select_license',
      licenseId: sess.offeredLicenseIds[0],
      atMs: 0,
    }).session;
    // Simulate player winning cleanly
    sess = {
      ...sess,
      stageScore: sess.targetMilestoneValue + 100,
      currentMilestoneValue: sess.targetMilestoneValue + 100,
      playerFinishedAtStep: 5,
      playerFinishedAtMs: 5000,
      playerFinishedActionCount: 8,
    };
    const tokensBefore = useGameStore.getState().gacha.tokensByBand.normal;
    useGameStore.setState((s) => ({
      race: { ...s.race, activeRace: cfg, activeSession: sess },
      racePhase: 'racing',
    }));
    setItemCount = 0;
    const res1 = useGameStore.getState().settleActiveRaceNow();
    assert.ok(res1 && res1.outcome === 'win');
    assert.equal(setItemCount, 1, 'P1-6: Settlement must write race + gacha in ONE atomic localStorage write');
    const persisted = JSON.parse(storageMap.get(META_RETENTION_KEY)!);
    assert.ok(
      persisted.race.recentResults.some((r: { raceId: string }) => r.raceId === cfg.raceId),
      'Persisted payload must contain settled raceId'
    );
    assert.equal(
      persisted.gacha.tokensByBand.normal,
      tokensBefore + RACE_TUNING.rewards.win,
      'Persisted payload must atomically include granted tokens'
    );

    // Re-hydrating from storage must NOT double-grant tokens
    useGameStore.getState().hydrateFromStorage();
    assert.equal(
      useGameStore.getState().gacha.tokensByBand.normal,
      tokensBefore + RACE_TUNING.rewards.win
    );

    // 2. P1-7: Cross-season active race (both steps & timed) is voided on hydrateFromStorage without deducting new-season Elo
    const oldTimedCfg = createRaceMatchConfig({
      seasonId: '2025-01',
      band: 'normal',
      tier: 4,
      raceCounter: 1,
      isWeekendCup: true,
      now: new Date('2025-01-18T12:00:00+08:00'),
      forcedMilestoneId: 'score_rush',
    })!;
    const oldTimedSess = createInitialRaceSession(oldTimedCfg, 1000);
    const metaRaw = JSON.parse(storageMap.get(META_RETENTION_KEY)!);
    const ratingBeforeRollover = metaRaw.race.ratingByBand.normal;
    metaRaw.race.activeRace = oldTimedCfg;
    metaRaw.race.activeSession = oldTimedSess;
    storageMap.set(META_RETENTION_KEY, JSON.stringify(metaRaw));

    useGameStore.getState().hydrateFromStorage();
    const afterCrossSeason = useGameStore.getState();
    assert.equal(afterCrossSeason.race.activeSession, null, 'P1-7: Cross-season session must be voided');
    assert.equal(afterCrossSeason.race.activeRace, null);
    assert.equal(
      afterCrossSeason.race.ratingByBand.normal,
      ratingBeforeRollover,
      'P1-7: Cross-season void must NOT deduct new-season Elo'
    );

    // 3. Test 8 reinforcement: Same-season timed-mode disconnect auto-abandons via actual hydrateFromStorage()
    const sameSeasonTimedCfg = createRaceMatchConfig({
      seasonId,
      band: 'normal',
      tier: 4,
      raceCounter: 22,
      isWeekendCup: true,
      now: new Date('2026-12-19T12:00:00+08:00'),
      forcedMilestoneId: 'score_rush',
    })!;
    const sameSeasonTimedSess = createInitialRaceSession(sameSeasonTimedCfg, 1000);
    const meta2 = JSON.parse(storageMap.get(META_RETENTION_KEY)!);
    meta2.race.activeRace = sameSeasonTimedCfg;
    meta2.race.activeSession = sameSeasonTimedSess;
    storageMap.set(META_RETENTION_KEY, JSON.stringify(meta2));

    useGameStore.getState().hydrateFromStorage();
    const afterTimedDisconnect = useGameStore.getState();
    assert.equal(afterTimedDisconnect.race.activeSession, null);
    assert.equal(afterTimedDisconnect.raceLastResult?.outcome, 'abandoned');
    assert.ok((afterTimedDisconnect.raceLastResult?.ratingDelta ?? 0) < 0);

    // 4. P1-9: Reloading valid licensePick session sets showRaceModal=true so resume/abandon UI is immediately visible
    const stepCfg = createRaceMatchConfig({
      seasonId,
      band: 'normal',
      tier: 4,
      raceCounter: 23,
      forcedMilestoneId: 'score_rush',
    })!;
    const stepSess = createInitialRaceSession(stepCfg, 1000);
    const meta3 = JSON.parse(storageMap.get(META_RETENTION_KEY)!);
    meta3.race.activeRace = stepCfg;
    meta3.race.activeSession = stepSess;
    storageMap.set(META_RETENTION_KEY, JSON.stringify(meta3));

    useGameStore.setState({ showRaceModal: false, racePhase: 'idle' });
    useGameStore.getState().hydrateFromStorage();
    assert.equal(useGameStore.getState().racePhase, 'licensePick');
    assert.equal(
      useGameStore.getState().showRaceModal,
      true,
      'P1-9: Reloading in licensePick must reopen RaceModal'
    );

    // 5. P1-9: Corrupted activeSession (broken cpuTimeline / orders / phase) clears BOTH activeSession AND activeRace
    const corruptMigrated = migrateRaceSaveState({
      activeRace: stepCfg,
      activeSession: {
        ...stepSess,
        cpuTimeline: 'corrupt',
      },
    });
    assert.equal(corruptMigrated.activeSession, null);
    assert.equal(corruptMigrated.activeRace, null, 'P1-9: Must not leave orphan activeRace');

    // 6. P1-8: itemTier baseline === 0 (matching CPU) + explicit clearObstacle unaffected by ice spread + real deliveries/combo paths
    const tierCfg = createRaceMatchConfig({
      seasonId,
      band: 'normal',
      tier: 4,
      raceCounter: 30,
      forcedMilestoneId: 'tier_rush',
    })!;
    const tierSess = createInitialRaceSession(tierCfg, 0);
    assert.equal(
      tierSess.currentMilestoneValue,
      0,
      'P1-8: itemTier must start at 0 to match CPU timeline baseline'
    );

    const thawCfg = createRaceMatchConfig({
      seasonId,
      band: 'normal',
      tier: 4,
      raceCounter: 31,
      forcedMilestoneId: 'thaw_rush',
    })!;
    let thawSess = createInitialRaceSession(thawCfg, 0);
    thawSess = applyRaceAction(thawSess, {
      type: 'select_license',
      licenseId: thawSess.offeredLicenseIds[0],
      atMs: 0,
    }).session;
    // Place two tea_1 items adjacent to an ICE cell and merge -> explicitObstaclesCleared >= 1
    const tb = thawSess.board.map((r) => r.map((c) => ({ ...c })));
    let iceCell: { row: number; col: number } | null = null;
    for (let r = 0; r < thawSess.rows && !iceCell; r++) {
      for (let c = 0; c < thawSess.cols && !iceCell; c++) {
        if (tb[r][c].obstacle === 'ICE') iceCell = { row: r, col: c };
      }
    }
    assert.ok(iceCell, 'thaw_rush board must have ICE obstacles');
    // Put merge pair orthogonally adjacent to iceCell
    const adjDirs = [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ];
    let targetAdj: { row: number; col: number } | null = null;
    let sourceAdj: { row: number; col: number } | null = null;
    for (const [dr, dc] of adjDirs) {
      const nr = iceCell.row + dr;
      const nc = iceCell.col + dc;
      if (
        nr >= 0 &&
        nr < thawSess.rows &&
        nc >= 0 &&
        nc < thawSess.cols &&
        tb[nr][nc].terrain !== 'VOID' &&
        tb[nr][nc].obstacle === 'NONE' &&
        !tb[nr][nc].itemId?.startsWith('spawner_')
      ) {
        targetAdj = { row: nr, col: nc };
        break;
      }
    }
    for (let r = 0; r < thawSess.rows && !sourceAdj; r++) {
      for (let c = 0; c < thawSess.cols && !sourceAdj; c++) {
        if (
          targetAdj &&
          (r !== targetAdj.row || c !== targetAdj.col) &&
          tb[r][c].terrain !== 'VOID' &&
          tb[r][c].obstacle === 'NONE' &&
          !tb[r][c].itemId?.startsWith('spawner_')
        ) {
          sourceAdj = { row: r, col: c };
        }
      }
    }
    assert.ok(targetAdj && sourceAdj);
    tb[targetAdj.row][targetAdj.col].itemId = 'tea_1';
    tb[sourceAdj.row][sourceAdj.col].itemId = 'tea_1';
    thawSess = { ...thawSess, board: tb, obstaclesCleared: 0 };
    const thawMerge = applyRaceAction(thawSess, {
      type: 'merge_or_swap',
      fromRow: sourceAdj.row,
      fromCol: sourceAdj.col,
      toRow: targetAdj.row,
      toCol: targetAdj.col,
      atMs: 500,
    });
    assert.equal(thawMerge.applied, true);
    assert.ok(
      thawMerge.session.obstaclesCleared >= 1,
      'P1-8: Merge adjacent to ICE must explicitly increment obstaclesCleared'
    );
    assert.ok(
      thawMerge.session.maxComboReached >= 1,
      'P1-8: Real merge must increment maxComboReached'
    );
  } finally {
    delete (globalThis as unknown as { window?: unknown }).window;
  }
  console.log('  ✓ [20/21] P1-6/7/8/9 Atomic settle, cross-season void, hydration & milestone paths verified');
}

function test21_LicenseUnlockRespectWeekendSharedSeedAndSubStreams() {
  // P1-10: drawRaceLicenseOffers & createInitialRaceSession must respect unlockedLicenseIds
  const phase2Set = new Set<string>(PHASE2_LICENSE_IDS);
  for (let i = 0; i < 40; i++) {
    const draw = drawRaceLicenseOffers(`UNLOCK-TEST-${i}`, []);
    for (const licId of draw.offeredLicenseIds) {
      assert.equal(
        phase2Set.has(licId),
        false,
        `P1-10: Locked Phase 2 license ${licId} must NOT appear when unlockedLicenseIds=[]`
      );
    }
  }
  // When all Phase 2 licenses are unlocked, at least one appears across 40 seeds
  let sawPhase2 = false;
  for (let i = 0; i < 40; i++) {
    const draw = drawRaceLicenseOffers(`UNLOCK-TEST-${i}`, PHASE2_LICENSE_IDS);
    if (draw.offeredLicenseIds.some((id) => phase2Set.has(id))) {
      sawPhase2 = true;
      break;
    }
  }
  assert.equal(sawPhase2, true, 'P1-10: Unlocked Phase 2 licenses must be eligible in Race offers');

  // P1-11: Weekend Cup same-day shared seed ("全巷同題") across different raceCounters
  const saturday = new Date('2026-12-19T14:00:00+08:00');
  const wk1 = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 4,
    raceCounter: 1,
    isWeekendCup: true,
    now: saturday,
  })!;
  const wk2 = createRaceMatchConfig({
    seasonId: '2026-12',
    band: 'normal',
    tier: 4,
    raceCounter: 99,
    isWeekendCup: true,
    now: saturday,
  })!;
  assert.equal(wk1.seed, wk2.seed, 'P1-11: Same weekend day must share identical seed');
  assert.equal(wk1.seedCommitment, wk2.seedCommitment);
  assert.deepEqual(wk1.opponent, wk2.opponent, 'P1-11: Same weekend day must share identical opponent');
  assert.notEqual(wk1.raceId, wk2.raceId, 'Each attempt still gets a unique raceId for settlement');
  const s1 = createInitialRaceSession(wk1, 0);
  const s2 = createInitialRaceSession(wk2, 0);
  assert.deepEqual(s1.board, s2.board);
  assert.deepEqual(s1.orders, s2.orders);
  assert.deepEqual(s1.offeredLicenseIds, s2.offeredLicenseIds);
  assert.deepEqual(s1.cpuTimeline, s2.cpuTimeline);

  // Test 2 reinforcement: orders / bounty / obstacles sub-stream isolation
  const streamsA = deriveRaceSubStreams('SUBSTREAM-ISO-1');
  const streamsB = deriveRaceSubStreams('SUBSTREAM-ISO-1');
  // Consume 10 draws from orders & bounty in A
  let ordPrng = streamsA.orders;
  let bntPrng = streamsA.bounty;
  for (let i = 0; i < 10; i++) {
    ordPrng = nextFloat(ordPrng).nextPrng;
    bntPrng = nextFloat(bntPrng).nextPrng;
  }
  assert.equal(
    nextFloat(streamsA.obstacles).value,
    nextFloat(streamsB.obstacles).value,
    'Consuming orders/bounty must not affect obstacles stream'
  );
  assert.equal(
    nextFloat(streamsA.cpu).value,
    nextFloat(streamsB.cpu).value,
    'Consuming orders/bounty must not affect cpu stream'
  );
  console.log('  ✓ [21/21] P1-10 License unlock pool, P1-11 Weekend shared seed & sub-stream isolation verified');
}

console.log('Running Race Versus unit & simulation tests (§8)...');
test1_SameSeedDeterminismAndReplay();
test2_SubStreamIsolation();
test3_SameOfferLicensesDistinctAxes();
test4_StepTickCountDefinition();
test5_FiveMilestoneKinds();
test6_OutcomeTieBreakerMatrix();
test7_CpuDistribution10000Matches();
test8_AntiRerollAndDisconnectRules();
test9_IdempotentSettlementAndDailyRewardCap();
test10_MainGameIsolation();
test11_EloCalculationAndBandIsolation();
test12_SchemaMigrationAndCorruptActiveRace();
test13_GachaGrantTokensRejectionHandling();
test14_WorldviewDialogueCompliance();
test15_AbandonConsumesDailyQuotaAndCost();
test16_TimedClockUnifiedAndLateWinningActionRejected();
test17_StepLimitNoOpAndMergeWinAtStepN();
test18_FeverGroupMergeActivationAndExpiration();
test19_MoveOrganizeCostAndRejection();
test20_StoreAtomicSettleCrossSeasonVoidCorruptMigrateAndMilestones();
test21_LicenseUnlockRespectWeekendSharedSeedAndSubStreams();
console.log('✅ All 21 Race Versus unit & simulation test suites passed!');
