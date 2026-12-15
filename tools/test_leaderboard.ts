import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COSMETIC_ITEMS_BY_ID,
  LEADERBOARD_BAND_PLAQUES,
  LEADERBOARD_NPC_ROSTER,
  LEADERBOARD_REWARDS,
  LEADERBOARD_TUNING,
  LEADERBOARD_WORLDVIEW_COPY,
} from '../src/data';
import {
  CURRENT_RUN_SCHEMA_VERSION,
  LocalLeaderboardService,
  aggregateSeasonEntry,
  buildRankedBoardSnapshot,
  computeDisplayRankStats,
  computeRunPoints,
  createDefaultLeaderboardSaveState,
  detectClockRollback,
  evaluateMonthlyRewards,
  generateNpcCandidates,
  markClaimRewarded,
  migrateLeaderboardSaveState,
  migrateRunSnapshot,
  pruneOldLeaderboardRuns,
  recordRunInLeaderboardState,
  resolveSeasonIdForTimestamp,
  settleLeaderboardSeasonsIfNeeded,
} from '../src/engine';
import type { DifficultyBand, RunRecord } from '../src/types/leaderboard';

function makeRun(overrides: Partial<RunRecord> = {}): RunRecord {
  return {
    runId: `run-${Math.random().toString(36).slice(2, 8)}`,
    seasonId: '2026-12',
    band: 'normal',
    tierLevel: 3,
    dayIndex: 1,
    licenseId: 'license_shaker',
    rawScore: 1000,
    targetScore: 1000,
    cleared: true,
    ordersDelivered: 5,
    stepsUsed: 16,
    seed: 'test-seed',
    finishedAt: '2026-12-10T10:00:00+08:00',
    appVersion: LEADERBOARD_TUNING.appVersion,
    pointsVersion: LEADERBOARD_TUNING.pointsVersion,
    ...overrides,
  };
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  };

  console.log('🧪 Running Leaderboard Unit & Integration Tests (Issue #17)...');

  // 1. computeRunPoints: ratio 0 / 0.5 / 1 / 2.5 / 10, clearBonus, orderBonus cap, targetScore <= 0
  await test('computeRunPoints: ratio caps, clearBonus, orderBonus cap, and invalid targetScore', () => {
    // ratio 0, not cleared, 0 orders -> 0
    assert.equal(
      computeRunPoints(makeRun({ rawScore: 0, targetScore: 1000, cleared: false, ordersDelivered: 0 })),
      0
    );
    // ratio 0.5, not cleared, 3 orders -> 500 + 0 + 30 = 530
    assert.equal(
      computeRunPoints(makeRun({ rawScore: 500, targetScore: 1000, cleared: false, ordersDelivered: 3 })),
      530
    );
    // ratio 1.0, cleared, 5 orders -> 1000 + 200 + 50 = 1250
    assert.equal(
      computeRunPoints(makeRun({ rawScore: 1000, targetScore: 1000, cleared: true, ordersDelivered: 5 })),
      1250
    );
    // ratio 2.5 (at cap), cleared, 15 orders (at cap) -> 2500 + 200 + 150 = 2850
    assert.equal(
      computeRunPoints(makeRun({ rawScore: 2500, targetScore: 1000, cleared: true, ordersDelivered: 15 })),
      2850
    );
    // ratio 10 (above cap 2.5), cleared, 40 orders (above cap 15) -> capped at 2850
    assert.equal(
      computeRunPoints(makeRun({ rawScore: 10000, targetScore: 1000, cleared: true, ordersDelivered: 40 })),
      2850
    );
    // targetScore 0 -> 0 without throwing
    assert.equal(
      computeRunPoints(makeRun({ rawScore: 5000, targetScore: 0, cleared: true, ordersDelivered: 10 })),
      0
    );
  });

  // 2. Best 12 runs aggregation: 13th run drops lowest, deterministic tie selection, lastImprovedAt
  await test('aggregateSeasonEntry: best-12 cap, replacement, deterministic tie selection', () => {
    const runs: RunRecord[] = [];
    for (let i = 1; i <= 12; i++) {
      runs.push(
        makeRun({
          runId: `r-${String(i).padStart(2, '0')}`,
          rawScore: 1000 + i * 100, // strictly increasing
          targetScore: 1000,
          cleared: true,
          ordersDelivered: 0,
          finishedAt: `2026-12-${String(i).padStart(2, '0')}T12:00:00+08:00`,
        })
      );
    }
    const entry12 = aggregateSeasonEntry(runs, '2026-12', 'normal');
    assert.equal(entry12.countedRunIds.length, 12);
    assert.equal(entry12.runsPlayed, 12);
    assert.equal(entry12.lastImprovedAt, '2026-12-12T12:00:00+08:00');
    assert.ok(entry12.countedRunIds.includes('r-01'));

    // Add a 13th run that beats r-01 (1300 pts) with 2200 pts
    const highRun = makeRun({
      runId: 'r-13-high',
      rawScore: 2000,
      targetScore: 1000,
      cleared: true,
      ordersDelivered: 0,
      finishedAt: '2026-12-13T12:00:00+08:00',
    });
    const entry13 = aggregateSeasonEntry([...runs, highRun], '2026-12', 'normal');
    assert.equal(entry13.countedRunIds.length, 12);
    assert.equal(entry13.runsPlayed, 13);
    assert.ok(entry13.countedRunIds.includes('r-13-high'));
    assert.ok(!entry13.countedRunIds.includes('r-01'), 'Lowest run r-01 should be dropped');
    assert.equal(entry13.lastImprovedAt, '2026-12-13T12:00:00+08:00');

    // Add a 14th low run that does NOT enter top 12 -> totalPoints & lastImprovedAt unchanged
    const lowRun = makeRun({
      runId: 'r-14-low',
      rawScore: 500,
      targetScore: 1000,
      cleared: false,
      ordersDelivered: 0,
      finishedAt: '2026-12-14T12:00:00+08:00',
    });
    const entry14 = aggregateSeasonEntry([...runs, highRun, lowRun], '2026-12', 'normal');
    assert.equal(entry14.totalPoints, entry13.totalPoints);
    assert.equal(entry14.lastImprovedAt, entry13.lastImprovedAt);
    assert.ok(!entry14.countedRunIds.includes('r-14-low'));

    // Deterministic tie selection: 13 tied runs -> earliest 12 by finishedAt/runId always chosen
    const tiedRuns: RunRecord[] = [];
    for (let i = 1; i <= 13; i++) {
      tiedRuns.push(
        makeRun({
          runId: `tie-${String(i).padStart(2, '0')}`,
          rawScore: 1000,
          targetScore: 1000,
          cleared: true,
          ordersDelivered: 0,
          finishedAt: `2026-12-${String(i).padStart(2, '0')}T10:00:00+08:00`,
        })
      );
    }
    const tieA = aggregateSeasonEntry(tiedRuns, '2026-12', 'normal');
    const tieB = aggregateSeasonEntry([...tiedRuns].reverse(), '2026-12', 'normal');
    assert.deepEqual(tieA.countedRunIds, tieB.countedRunIds);
    assert.ok(!tieA.countedRunIds.includes('tie-13'));
  });

  // 3. Ranking ties (1, 2, 2, 4), sort key determinism, and percentile hidden when < 20 players
  await test('buildRankedBoardSnapshot: competition ties (1,2,2,4) and small-sample percentile guard', () => {
    const smallSnap = buildRankedBoardSnapshot({
      seasonId: '2026-12',
      band: 'normal',
      boardKind: 'season',
      candidates: [
        { playerId: 'p1', displayName: 'A', isNpc: true, titleId: null, frameId: null, totalPoints: 5000, bestRunPoints: 2000, runsPlayed: 5, lastImprovedAt: '2026-12-05T10:00:00+08:00' },
        { playerId: 'self', displayName: '我', isNpc: false, titleId: null, frameId: null, totalPoints: 4000, bestRunPoints: 1800, runsPlayed: 4, lastImprovedAt: '2026-12-06T10:00:00+08:00' },
        { playerId: 'p2', displayName: 'B', isNpc: true, titleId: null, frameId: null, totalPoints: 4000, bestRunPoints: 1800, runsPlayed: 4, lastImprovedAt: '2026-12-04T10:00:00+08:00' },
        { playerId: 'p3', displayName: 'C', isNpc: true, titleId: null, frameId: null, totalPoints: 3000, bestRunPoints: 1500, runsPlayed: 3, lastImprovedAt: '2026-12-03T10:00:00+08:00' },
      ],
    });
    assert.deepEqual(
      smallSnap.rows.map((r) => ({ id: r.playerId, rank: r.rank })),
      [
        { id: 'p1', rank: 1 },
        { id: 'p2', rank: 2 },
        { id: 'self', rank: 2 },
        { id: 'p3', rank: 4 },
      ]
    );
    assert.equal(smallSnap.selfPercentile, null, 'Percentile must be null when totalPlayers < 20');

    // Large sample (>= 20 players) shows percentile
    const largeCandidates = Array.from({ length: 20 }, (_, i) => ({
      playerId: i === 0 ? 'self' : `npc:${i}`,
      displayName: `P${i}`,
      isNpc: i !== 0,
      titleId: null,
      frameId: null,
      totalPoints: 20000 - i * 500,
      bestRunPoints: 2000,
      runsPlayed: 8,
      lastImprovedAt: '2026-12-10T10:00:00+08:00',
    }));
    const largeSnap = buildRankedBoardSnapshot({
      seasonId: '2026-12',
      band: 'normal',
      boardKind: 'season',
      candidates: largeCandidates,
    });
    assert.equal(largeSnap.selfRow?.rank, 1);
    assert.equal(largeSnap.selfPercentile, 100);

    // Display rank stats: rank 1/31 -> beaten 100% (top 4%), rank 31/31 -> beaten 0% (top 100%), <20 -> null
    const rank1Display = computeDisplayRankStats(1, 31);
    assert.deepEqual(rank1Display, {
      topPercent: 4,
      beatenPercent: 100,
      beatenCount: 30,
      opponentsCount: 30,
    });
    const rank31Display = computeDisplayRankStats(31, 31);
    assert.deepEqual(rank31Display, {
      topPercent: 100,
      beatenPercent: 0,
      beatenCount: 0,
      opponentsCount: 30,
    });
    assert.equal(computeDisplayRankStats(1, 19), null, 'Display stats must be null when totalPlayers < 20');

    // Reward selfPercentile formula at rank 31/31 stays unchanged (~3.2) for §5.4 evaluation
    const rank31Candidates = Array.from({ length: 31 }, (_, i) => ({
      playerId: i === 30 ? 'self' : `npc:${i}`,
      displayName: `P${i}`,
      isNpc: i !== 30,
      titleId: null,
      frameId: null,
      totalPoints: i === 30 ? 0 : 20000 - i * 500,
      bestRunPoints: i === 30 ? 0 : 2000,
      runsPlayed: i === 30 ? 0 : 8,
      lastImprovedAt: '2026-12-10T10:00:00+08:00',
    }));
    const rank31Snap = buildRankedBoardSnapshot({
      seasonId: '2026-12',
      band: 'normal',
      boardKind: 'season',
      candidates: rank31Candidates,
    });
    assert.equal(rank31Snap.selfRow?.rank, 31);
    assert.equal(rank31Snap.selfPercentile, 3.2);
  });

  // 4. Asia/Taipei timezone boundary (23:59 vs 00:01 across month)
  await test('resolveSeasonIdForTimestamp: Asia/Taipei month boundary independent of UTC/device TZ', () => {
    // 2026-12-31 23:59:00+08:00 is 2026-12-31 15:59:00Z -> still 2026-12 in Taipei
    const beforeMidnight = new Date('2026-12-31T15:59:00Z');
    // 2027-01-01 00:01:00+08:00 is 2026-12-31 16:01:00Z -> already 2027-01 in Taipei
    const afterMidnight = new Date('2026-12-31T16:01:00Z');
    assert.equal(resolveSeasonIdForTimestamp(beforeMidnight), '2026-12');
    assert.equal(resolveSeasonIdForTimestamp(afterMidnight), '2027-01');
  });

  // 5. NPC seed determinism & monotonic non-decreasing daily reveal curve
  await test('generateNpcCandidates: deterministic per seasonId+band and strictly monotonic within month', () => {
    const d1a = generateNpcCandidates('2026-12', 'normal', new Date('2026-12-01T12:00:00+08:00'));
    const d1b = generateNpcCandidates('2026-12', 'normal', new Date('2026-12-01T12:00:00+08:00'));
    assert.deepEqual(d1a, d1b);
    assert.equal(d1a.length, LEADERBOARD_TUNING.npcCountPerBand);
    assert.ok(d1a.every((n) => n.isNpc === true));

    // Check monotonic non-decreasing across every day of December 2026
    let prevById = new Map(d1a.map((n) => [n.playerId, n.totalPoints]));
    for (let day = 2; day <= 31; day++) {
      const ds = String(day).padStart(2, '0');
      const cur = generateNpcCandidates('2026-12', 'normal', new Date(`2026-12-${ds}T12:00:00+08:00`));
      for (const npc of cur) {
        const prev = prevById.get(npc.playerId) ?? 0;
        assert.ok(
          npc.totalPoints >= prev,
          `NPC ${npc.playerId} regressed on day ${day}: ${prev} -> ${npc.totalPoints}`
        );
      }
      prevById = new Map(cur.map((n) => [n.playerId, n.totalPoints]));
    }
  });

  // 6. Legacy save migration & corrupted block recovery
  await test('migrateLeaderboardSaveState: missing block -> empty; corrupted block -> rebuilt safely', () => {
    const empty = migrateLeaderboardSaveState(undefined);
    assert.equal(empty.runs.length, 0);
    assert.equal(empty.claims.length, 0);
    assert.equal(empty.schema, 1);

    const recovered1 = migrateLeaderboardSaveState('corrupted-string');
    assert.equal(recovered1.runs.length, 0);

    const recovered2 = migrateLeaderboardSaveState({ runs: 'not-an-array', claims: 123 });
    assert.equal(recovered2.runs.length, 0);

    // Run snapshot v6 -> v7 migration
    const migratedSnap = migrateRunSnapshot({
      schemaVersion: 6,
      board: [],
      rows: 5,
      cols: 6,
      day: 1,
      starterId: 'starter_boba_king',
      licenseId: 'license_shaker',
      offeredLicenseIds: ['license_shaker'],
      bandAtDayStart: 'normal',
      tierAtDayStart: 3,
      seasonIdAtDayStart: '2026-12',
      updatedAt: 1700000000000,
    });
    assert.ok(migratedSnap);
    assert.equal(migratedSnap.schemaVersion, CURRENT_RUN_SCHEMA_VERSION);
    assert.equal(migratedSnap.ordersDeliveredThisStage, 0);
    assert.equal(migratedSnap.stepTickCount, 0);
    assert.ok(typeof migratedSnap.currentRunId === 'string' && migratedSnap.currentRunId.length > 0);
  });

  // 7. Settlement idempotency by runId + band isolation + suspicious mismatch rejection
  await test('recordRunInLeaderboardState: runId idempotency, band isolation, and tier/band validation', () => {
    let state = createDefaultLeaderboardSaveState();
    const r1 = makeRun({ runId: 'idem-1', band: 'novice', tierLevel: 1, rawScore: 1500, targetScore: 1000 });
    const first = recordRunInLeaderboardState({ state, record: r1 });
    state = first.nextState;
    const second = recordRunInLeaderboardState({ state, record: r1 });
    assert.equal(second.duplicate, true);
    assert.equal(second.nextState.runs.length, 1);

    // Band isolation: novice run does NOT enter normal or expert
    assert.equal(aggregateSeasonEntry(state.runs, '2026-12', 'novice').runsPlayed, 1);
    assert.equal(aggregateSeasonEntry(state.runs, '2026-12', 'normal').runsPlayed, 0);
    assert.equal(aggregateSeasonEntry(state.runs, '2026-12', 'expert').runsPlayed, 0);

    // Mismatched tierLevel (tier 7 claimed in novice band) -> marked suspicious, excluded from ranking
    const badRun = makeRun({ runId: 'bad-tier', band: 'novice', tierLevel: 7, rawScore: 2000, targetScore: 1000 });
    const badRes = recordRunInLeaderboardState({ state, record: badRun });
    assert.equal(badRes.accepted, false);
    assert.equal(badRes.nextState.runs.find((r) => r.runId === 'bad-tier')?.suspicious, true);
    assert.equal(aggregateSeasonEntry(badRes.nextState.runs, '2026-12', 'novice').runsPlayed, 1);

    // Weekend cup run (cupId set) -> excluded from main season totalPoints
    const cupRun = makeRun({ runId: 'cup-1', band: 'novice', tierLevel: 1, cupId: '2026-W50' });
    const cupRes = recordRunInLeaderboardState({ state: badRes.nextState, record: cupRun });
    assert.equal(aggregateSeasonEntry(cupRes.nextState.runs, '2026-12', 'novice').runsPlayed, 1);
  });

  // 8. Monthly settlement idempotency, reward claim idempotency, and run pruning (keeps claims)
  await test('settleLeaderboardSeasonsIfNeeded + markClaimRewarded + pruneOldLeaderboardRuns', () => {
    let state = createDefaultLeaderboardSaveState();
    // Inject 12 top runs in 2026-11
    for (let i = 1; i <= 12; i++) {
      const res = recordRunInLeaderboardState({
        state,
        record: makeRun({
          runId: `nov-${i}`,
          seasonId: '2026-11',
          band: 'expert',
          tierLevel: 6,
          rawScore: 3000,
          targetScore: 1000,
          cleared: true,
          ordersDelivered: 15,
          finishedAt: `2026-11-${String(i).padStart(2, '0')}T12:00:00+08:00`,
        }),
      });
      state = res.nextState;
    }

    // Trigger settlement in 2026-12
    const s1 = settleLeaderboardSeasonsIfNeeded({
      state,
      now: new Date('2026-12-01T09:00:00+08:00'),
    });
    assert.equal(s1.newlySettledClaims.length, 1);
    const claim = s1.newlySettledClaims[0];
    assert.equal(claim.seasonId, '2026-11');
    assert.equal(claim.band, 'expert');
    assert.equal(claim.finalRank, 1);
    assert.equal(claim.tierId, 'top1');
    assert.ok(claim.rewardIds.includes('lb_title_expert_top1'));
    assert.ok(claim.rewardIds.includes('lb_headgear_expert_crown'));
    assert.ok(claim.rewardIds.includes('lb_slip_expert_memorial'));
    assert.equal(claim.claimedAt, null);

    // Second trigger is strictly idempotent
    const s2 = settleLeaderboardSeasonsIfNeeded({
      state: s1.nextState,
      now: new Date('2026-12-02T09:00:00+08:00'),
    });
    assert.equal(s2.newlySettledClaims.length, 0);

    // Claiming reward is idempotent
    const c1 = markClaimRewarded(s1.nextState, '2026-11', new Date('2026-12-02T10:00:00+08:00'));
    assert.equal(c1.newlyClaimed, true);
    assert.ok(c1.claim?.claimedAt);
    const c2 = markClaimRewarded(c1.nextState, '2026-11', new Date('2026-12-03T10:00:00+08:00'));
    assert.equal(c2.newlyClaimed, false);
    assert.equal(c2.claim?.claimedAt, c1.claim?.claimedAt);

    // Pruning keeps only latest 2 seasons of runs while preserving claims
    const multiSeasonRuns = [
      makeRun({ runId: 's1', seasonId: '2026-09' }),
      makeRun({ runId: 's2', seasonId: '2026-10' }),
      makeRun({ runId: 's3', seasonId: '2026-11' }),
      makeRun({ runId: 's4', seasonId: '2026-12' }),
    ];
    const pruned = pruneOldLeaderboardRuns(multiSeasonRuns, '2026-12', 2);
    assert.deepEqual(
      pruned.map((r) => r.seasonId).sort(),
      ['2026-11', '2026-12']
    );
    assert.equal(c1.nextState.claims.length, 1);
  });

  // 9. LocalLeaderboardService outbox retry (simulated failure -> retained -> retry succeeds -> removed)
  await test('LocalLeaderboardService: outbox retains on failure and clears on retry success', async () => {
    let memState = createDefaultLeaderboardSaveState();
    let shouldFail = true;
    const svc = new LocalLeaderboardService({
      getState: () => memState,
      setState: (next) => {
        memState = next;
      },
      now: () => new Date('2026-12-15T12:00:00+08:00'),
      transportSubmit: async () => !shouldFail,
    });

    const run = makeRun({ runId: 'outbox-1' });
    await svc.submitRun(run);
    assert.deepEqual(memState.outbox, ['outbox-1'], 'Failed transport must keep runId in outbox');

    // Retry while still failing
    const f1 = await svc.flushOutbox();
    assert.equal(f1.flushed, 0);
    assert.equal(f1.remaining, 1);

    // Now transport recovers -> flush clears outbox
    shouldFail = false;
    const f2 = await svc.flushOutbox();
    assert.equal(f2.flushed, 1);
    assert.equal(f2.remaining, 0);
    assert.equal(memState.outbox.length, 0);

    // Non-locked band isolation: locked in 'normal' -> novice & expert omit self (30 NPCs only)
    const lockedSvc = new LocalLeaderboardService({
      getState: () => createDefaultLeaderboardSaveState(),
      setState: () => {},
      getLockedBand: () => 'normal',
      now: () => new Date('2026-12-15T12:00:00+08:00'),
    });
    const normalBoard = await lockedSvc.fetchBoard('2026-12', 'normal', 'season');
    assert.equal(normalBoard.totalPlayers, 31);
    assert.ok(normalBoard.selfRow !== null);
    for (const otherBand of ['novice', 'expert'] as DifficultyBand[]) {
      const otherBoard = await lockedSvc.fetchBoard('2026-12', otherBand, 'season');
      assert.equal(otherBoard.totalPlayers, 30, `Non-locked band ${otherBand} must have 30 NPCs only`);
      assert.equal(otherBoard.selfRow, null, `Non-locked band ${otherBand} must not include selfRow`);
      assert.equal(otherBoard.selfPercentile, null);
      assert.ok(otherBoard.rows.every((r) => !r.isSelf));
    }
  });

  // 10. Clock rollback detection & reward tier parity across 3 bands + worldview copy checks
  await test('detectClockRollback, 3-band reward parity, and worldview copy compliance', () => {
    assert.equal(
      detectClockRollback('2026-12-15T12:00:00Z', new Date('2026-12-13T10:00:00Z'), 1),
      true
    );
    assert.equal(
      detectClockRollback('2026-12-15T12:00:00Z', new Date('2026-12-15T11:00:00Z'), 1),
      false
    );

    const bands: DifficultyBand[] = ['novice', 'normal', 'expert'];
    for (const band of bands) {
      const top1 = evaluateMonthlyRewards({ band, finalRank: 1, percentile: 100, runsPlayed: 5 });
      assert.equal(top1.tierId, 'top1');
      assert.equal(top1.rewardIds.length, 4, `${band} top1 should get title+frame+headgear+memorial slip`);
      assert.ok(LEADERBOARD_BAND_PLAQUES[band].plaqueName.length > 0);
    }

    // Strict 3-band reward spec parity across all tiers (same reward kinds, cosmetic slot & rarity)
    const rewardsById = Object.fromEntries(LEADERBOARD_REWARDS.map((r) => [r.id, r]));
    for (const tier of LEADERBOARD_TUNING.rewardTiers) {
      const specs = bands.map((band) => {
        const ids = tier.rewardIdsByBand[band];
        return ids
          .map((id) => {
            const def = rewardsById[id];
            assert.ok(def, `Missing reward def ${id}`);
            const cos = def.cosmeticItemId ? COSMETIC_ITEMS_BY_ID[def.cosmeticItemId] : null;
            return `${def.kind}:${cos?.slot ?? '-'}:${cos?.rarity ?? '-'}`;
          })
          .sort();
      });
      assert.deepEqual(specs[0], specs[1], `Tier ${tier.id} novice vs normal spec/rarity parity mismatch`);
      assert.deepEqual(specs[1], specs[2], `Tier ${tier.id} normal vs expert spec/rarity parity mismatch`);
    }
    assert.equal(COSMETIC_ITEMS_BY_ID.lb_headgear_novice_crown.rarity, 'SSR');
    assert.equal(COSMETIC_ITEMS_BY_ID.lb_headgear_normal_crown.rarity, 'SSR');
    assert.equal(COSMETIC_ITEMS_BY_ID.lb_headgear_expert_crown.rarity, 'SSR');
    assert.equal(COSMETIC_ITEMS_BY_ID.lb_prop_novice_shaker.rarity, 'SR');
    assert.equal(COSMETIC_ITEMS_BY_ID.lb_prop_normal_shaker.rarity, 'SR');
    assert.equal(COSMETIC_ITEMS_BY_ID.lb_prop_expert_shaker.rarity, 'SR');

    // All NPC subtitles & reward descriptions <= 35 chars and all lb_ cosmetic SVG files exist
    for (const npc of LEADERBOARD_NPC_ROSTER) {
      assert.ok(npc.subtitle.length <= 35, `NPC subtitle > 35 chars: ${npc.subtitle}`);
    }
    for (const r of LEADERBOARD_REWARDS) {
      assert.ok(r.description.length <= 35, `Reward desc > 35 chars: ${r.description}`);
      if (r.cosmeticItemId) {
        const cos = COSMETIC_ITEMS_BY_ID[r.cosmeticItemId];
        assert.ok(cos, `Missing cosmetic in COSMETIC_ITEMS: ${r.cosmeticItemId}`);
        const fsPath = path.resolve(process.cwd(), 'public', cos.assetPath.replace(/^\//, ''));
        assert.ok(fs.existsSync(fsPath), `Missing SVG asset: ${fsPath}`);
      }
    }
    assert.ok(LEADERBOARD_WORLDVIEW_COPY.honestLocalNotice.includes('街坊榜'));
  });

  console.log(`✅ All ${passed} Leaderboard unit & integration tests passed!`);
}

runTests().catch((err) => {
  console.error('❌ Leaderboard tests failed:', err);
  process.exit(1);
});
