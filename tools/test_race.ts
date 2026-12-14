import assert from 'node:assert/strict';
import {
  CPU_DIALOGUES,
  CPU_SKILL_PROFILES,
  LICENSES_BY_ID,
  RACE_MILESTONES_BY_ID,
  RACE_TUNING,
  SEASON_TUNING,
} from '../src/data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  applyRaceAction,
  calculateEloDelta,
  computeRaceRewardTokens,
  createDefaultGachaSaveState,
  createDefaultRaceSaveState,
  createInitialRaceSession,
  createRaceMatchConfig,
  determineRaceOutcome,
  drawRaceLicenseOffers,
  evaluateMilestoneValue,
  generateCpuProgressTimeline,
  getCpuTargetMedianSteps,
  grantGachaTokens,
  migrateRaceSaveState,
  migrateRunSnapshot,
  replayRaceActions,
  settleRaceState,
  softResetRaceSeason,
  verifySeedCommitment,
} from '../src/engine';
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
  // ActiveRunSnapshot v5 -> v6
  assert.equal(CURRENT_RUN_SCHEMA_VERSION, 6);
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
  assert.equal(m1.schemaVersion, 6);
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
  console.log('  ✓ [14/14] Worldview dialogue compliance (<=35 chars, >=2 lines/cat) verified');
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
console.log('✅ All 14 Race Versus unit & simulation test suites passed!');
