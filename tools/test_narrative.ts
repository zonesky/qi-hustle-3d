import assert from 'node:assert/strict';
import {
  BUSINESS_DAY_EPISODES,
  CHAPTERS,
  CHARACTERS,
  CHARACTERS_BY_ID,
  EPISODES,
  EPISODES_BY_ID,
  LORE_CLUES,
  WEEKEND_CHAPTER_EPISODES,
  WORLDVIEW_RULES,
} from '../src/data';
import {
  MAX_BUSINESS_DAYS,
  NON_COMPRESSIBLE_BUSINESS_DAYS,
  applyEpisodeCompletion,
  createDefaultNarrativeProgress,
  deferWeekendEpisode,
  getChapterForBusinessDay,
  getEffectiveBusinessDaySchedule,
  getEpisodeForBusinessDay,
  getNextBusinessDayToPlay,
  getWeekIndexOfMonth,
  getWeekdaysInSeasonMonth,
  getWeekendChapterSlotEpisode,
  interpolateDialogueText,
  migrateNarrativeProgress,
  resolveEpisodesDetailed,
  resolveEpisodesToPlay,
  setClockForTest,
} from '../src/engine';
import {
  META_RETENTION_KEY,
  META_SCHEMA_VERSION,
  buildMetaRetentionFromState,
  buildSettlementPatch,
  loadMetaRetention,
} from '../src/store/storeHelpers';
import { useGameStore } from '../src/store/useGameStore';
import type { BubbleIcon, DialogueSfxId, ExpressionId } from '../src/types/narrative';

// Minimal in-memory localStorage mock for Node store integration tests
const memStorage = new Map<string, string>();
if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => memStorage.set(k, v),
      removeItem: (k: string) => memStorage.delete(k),
      clear: () => memStorage.clear(),
    },
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✅ ${name}`);
}

const VALID_EXPRESSIONS = new Set<ExpressionId>([
  'deadpan',
  'sparkle',
  'crying',
  'rage_shake',
  'blush_drunk',
  'petrified',
]);
const VALID_BUBBLES = new Set<BubbleIcon>([
  'none',
  'exclamation',
  'sweat',
  'heart',
  'money',
  'anger',
  'music',
]);
const VALID_SFX = new Set<DialogueSfxId>([
  'sfx_char_pop',
  'sfx_thunder_zap',
  'sfx_shaker_shake',
  'sfx_coin_cascade',
  'sfx_char_gasp',
  'sfx_char_meow',
  'sfx_char_petrify',
]);
const VALID_FOCUS = new Set(['counter', 'street', 'board']);
const CLASSICAL_FORBIDDEN = [
  '本座',
  '爾等',
  '吾',
  '汝',
  '寡人',
  '放肆',
  '敢爾',
  '此乃',
  '毋須',
];

console.log('📜 [Test Narrative] 任務包 7：月制劇情章節資料驗證與單元／整合測試');

// ============================================================
// 1. Narrative Data Linter (§8)
// ============================================================
test('Linter: Every dialogue line <= 35 chars with max placeholders', () => {
  const maxChars = WORLDVIEW_RULES.maxDialogueChars;
  assert.equal(maxChars, 35);
  for (const ep of EPISODES) {
    for (const [idx, line] of ep.lines.entries()) {
      const expanded = interpolateDialogueText(line.text, {
        targetStones: '120,000',
        seasonLabel: '2027-01',
      });
      assert.ok(
        expanded.length <= maxChars,
        `${ep.id} line ${idx + 1} too long (${expanded.length} > ${maxChars}): ${expanded}`
      );
    }
  }
});

test('Linter: Zero classical Chinese forbidden words', () => {
  for (const ep of EPISODES) {
    for (const [idx, line] of ep.lines.entries()) {
      for (const word of CLASSICAL_FORBIDDEN) {
        assert.ok(
          !line.text.includes(word),
          `${ep.id} line ${idx + 1} contains forbidden classical word "${word}": ${line.text}`
        );
      }
    }
  }
});

test('Linter: Character cards & genderLocks consistency + pronoun/self-reference checks', () => {
  for (const c of CHARACTERS) {
    const lock = WORLDVIEW_RULES.genderLocks[c.id];
    assert.ok(lock, `Missing genderLock for character ${c.id}`);
    assert.equal(lock.pronoun, c.pronoun, `Pronoun mismatch for ${c.id}`);
    assert.equal(lock.gender, c.gender, `Gender mismatch for ${c.id}`);
  }

  // Validate required NPC cards exist (§5.4)
  for (const npcId of ['sword_immortal', 'master', 'landlady_turtle']) {
    assert.ok(CHARACTERS_BY_ID[npcId], `Missing required NPC card: ${npcId}`);
    assert.ok(WORLDVIEW_RULES.genderLocks[npcId], `Missing genderLock for NPC: ${npcId}`);
  }

  // Validate speaker pronoun locks in explicit sentences referring to a single named character
  const lockedNames = CHARACTERS.map((c) => ({ id: c.id, name: c.name, pronoun: c.pronoun }));
  for (const ep of EPISODES) {
    for (const [idx, line] of ep.lines.entries()) {
      const speaker = CHARACTERS_BY_ID[line.speakerId];
      assert.ok(speaker, `${ep.id} line ${idx + 1} unknown speakerId: ${line.speakerId}`);
      const clauses = line.text.split(/[，。！？；—]/).filter(Boolean);
      for (const clause of clauses) {
        // Check third-person pronoun mismatches when exactly one other locked character is mentioned
        const othersMentioned = lockedNames.filter(
          (c) => c.id !== line.speakerId && clause.includes(c.name)
        );
        if (othersMentioned.length === 1) {
          const target = othersMentioned[0];
          const wrongPronoun = target.pronoun === '她' ? '他' : '她';
          // Only flag direct pronoun usage right after or referencing that single character
          const reWrong = new RegExp(`${target.name}.{0,6}${wrongPronoun}|${wrongPronoun}.{0,4}${target.name}`);
          assert.ok(
            !reWrong.test(clause),
            `${ep.id} line ${idx + 1} possible pronoun mismatch for ${target.name} (expected ${target.pronoun}): ${clause}`
          );
        }
      }
    }
  }
});

test('Linter: speakerId, expression, bubble, sfx, cameraFocus strictly in whitelists', () => {
  for (const ep of EPISODES) {
    for (const [idx, line] of ep.lines.entries()) {
      assert.ok(CHARACTERS_BY_ID[line.speakerId], `${ep.id} line ${idx + 1} invalid speakerId`);
      assert.ok(VALID_EXPRESSIONS.has(line.expression), `${ep.id} line ${idx + 1} invalid expression`);
      assert.ok(VALID_BUBBLES.has(line.bubble), `${ep.id} line ${idx + 1} invalid bubble`);
      if (line.sfx !== undefined) {
        assert.ok(VALID_SFX.has(line.sfx), `${ep.id} line ${idx + 1} invalid sfx: ${line.sfx}`);
      }
      if (line.cameraFocus !== undefined) {
        assert.ok(VALID_FOCUS.has(line.cameraFocus), `${ep.id} line ${idx + 1} invalid cameraFocus`);
      }
    }
  }
});

test('Linter: Global unique episode IDs, B1-B22 each have exactly 1 intro + 1 clear', () => {
  const seenIds = new Set<string>();
  for (const ep of EPISODES) {
    assert.ok(!seenIds.has(ep.id), `Duplicate episode id: ${ep.id}`);
    seenIds.add(ep.id);
  }
  for (let b = 1; b <= MAX_BUSINESS_DAYS; b++) {
    const intros = BUSINESS_DAY_EPISODES.filter((ep) => ep.businessDay === b && ep.slot === 'intro');
    const clears = BUSINESS_DAY_EPISODES.filter((ep) => ep.businessDay === b && ep.slot === 'clear');
    assert.equal(intros.length, 1, `B${b} must have exactly 1 intro, got ${intros.length}`);
    assert.equal(clears.length, 1, `B${b} must have exactly 1 clear, got ${clears.length}`);
    const clearEp = clears[0];
    assert.ok(
      Boolean(clearEp.foreshadow || clearEp.rewards || clearEp.isGossipTeaser),
      `B${b} clear (${clearEp.id}) must carry foreshadow, rewards, or isGossipTeaser`
    );
  }
  assert.equal(CHAPTERS.length, 4, 'Must define exactly 4 chapters');
  assert.equal(getChapterForBusinessDay(1).id, 'ch1');
  assert.equal(getChapterForBusinessDay(6).id, 'ch2');
  assert.equal(getChapterForBusinessDay(11).id, 'ch3');
  assert.equal(getChapterForBusinessDay(22).id, 'ch4');
});

test('Linter: W1-W5 weekend chapter episodes have valid weekIndex & weekday', () => {
  for (let w = 1; w <= 5; w++) {
    const sat = WEEKEND_CHAPTER_EPISODES.filter((ep) => ep.weekIndex === w && ep.weekday === 6);
    const sun = WEEKEND_CHAPTER_EPISODES.filter((ep) => ep.weekIndex === w && ep.weekday === 0);
    assert.equal(sat.length, 1, `W${w} Saturday must have 1 weekend_gossip episode`);
    assert.equal(sun.length, 1, `W${w} Sunday must have 1 weekend_date episode`);
    assert.equal(sat[0].category, 'weekend_gossip');
    assert.equal(sun[0].category, 'weekend_date');
  }
});

test('Linter: All 4 lore clues have plant/echo/payoff and payoff matches revealedInEpisodeId', () => {
  assert.equal(LORE_CLUES.length, 4);
  for (const clue of LORE_CLUES) {
    const beats = BUSINESS_DAY_EPISODES.filter((ep) => ep.foreshadow?.clueId === clue.id);
    const plants = beats.filter((ep) => ep.foreshadow?.beat === 'plant');
    const echoes = beats.filter((ep) => ep.foreshadow?.beat === 'echo');
    const payoffs = beats.filter((ep) => ep.foreshadow?.beat === 'payoff');
    assert.ok(plants.length >= 1, `${clue.id} missing plant beat`);
    assert.ok(echoes.length >= 1, `${clue.id} missing echo beat`);
    assert.equal(payoffs.length, 1, `${clue.id} must have exactly 1 payoff beat`);
    assert.equal(
      payoffs[0].id,
      clue.revealedInEpisodeId,
      `${clue.id} payoff episode (${payoffs[0].id}) must match revealedInEpisodeId (${clue.revealedInEpisodeId})`
    );
    assert.equal(
      payoffs[0].rewards?.unlockClueId,
      clue.id,
      `${clue.id} payoff episode must grant rewards.unlockClueId`
    );
    assert.ok(clue.hint && clue.hint.length > 0, `${clue.id} missing non-spoiler hint`);
  }
  // Ensure existing IDs are preserved
  assert.ok(EPISODES_BY_ID['ep_day_01_intro']);
  assert.ok(EPISODES_BY_ID['ep_day_07_clear']);
  assert.ok(EPISODES_BY_ID['ep_day_07_clear'].lines[0].text.includes('{targetStones}'));
});

// ============================================================
// 2. Trigger Engine & Compression Unit Tests (§8 & 2026-12-15 Revised Spec)
// ============================================================
test('Engine: dayStart / dayCleared unseen plays, seen skips, max 1 episode', () => {
  const progress = createDefaultNarrativeProgress('2026-12');
  const startEps = resolveEpisodesToPlay({
    seasonId: '2026-12',
    businessDay: 1,
    phase: 'dayStart',
    weekday: 1,
    weekIndex: 1,
    progress,
  });
  assert.equal(startEps.length, 1);
  assert.equal(startEps[0].id, 'ep_day_01_intro');

  const afterIntro = applyEpisodeCompletion(progress, startEps[0]).progress;
  const startAgain = resolveEpisodesToPlay({
    seasonId: '2026-12',
    businessDay: 1,
    phase: 'dayStart',
    weekday: 1,
    weekIndex: 1,
    progress: afterIntro,
  });
  assert.equal(startAgain.length, 0);

  const clearEps = resolveEpisodesToPlay({
    seasonId: '2026-12',
    businessDay: 1,
    phase: 'dayCleared',
    weekday: 1,
    weekIndex: 1,
    progress: afterIntro,
  });
  assert.equal(clearEps.length, 1);
  assert.equal(clearEps[0].id, 'ep_day_01_clear');
  // Engine itself must NOT mutate lastBusinessDayCompleted
  assert.equal(afterIntro.lastBusinessDayCompleted, 0);

  const afterClear = applyEpisodeCompletion(afterIntro, clearEps[0]).progress;
  assert.equal(afterClear.lastBusinessDayCompleted, 1);
});

test('Engine: 2026-12-15 revised weekendLogin — B1 gate, advance deferral & max 1/day', () => {
  // B1 gate: before B1 completed, weekendLogin plays nothing
  const p0 = createDefaultNarrativeProgress('2026-12');
  const blockedBeforeB1 = resolveEpisodesDetailed({
    seasonId: '2026-12',
    businessDay: 1,
    phase: 'weekendLogin',
    weekday: 6,
    weekIndex: 1,
    dateTaipei: '2026-12-05',
    progress: p0,
    hasPlayedAdvanceToday: false,
  });
  assert.equal(blockedBeforeB1.episodes.length, 0);

  const progress = { ...p0, lastBusinessDayCompleted: 1 };
  // Played advance run on Saturday W1 -> gossip deferred, no episode played
  const withAdvance = resolveEpisodesDetailed({
    seasonId: '2026-12',
    businessDay: 2,
    phase: 'weekendLogin',
    weekday: 6,
    weekIndex: 1,
    dateTaipei: '2026-12-05',
    progress,
    hasPlayedAdvanceToday: true,
  });
  assert.equal(withAdvance.episodes.length, 0);
  assert.deepEqual(withAdvance.deferredEpisodeIds, ['ep_wk_ch_w1_sat']);

  // Defer it into progress
  const deferredProg = deferWeekendEpisode(progress, 'ep_wk_ch_w1_sat');
  assert.deepEqual(deferredProg.deferredWeekendEpisodeIds, ['ep_wk_ch_w1_sat']);

  // Next day (Sunday W1) without advance plays scheduled Sunday date first
  const sunNoAdv = resolveEpisodesDetailed({
    seasonId: '2026-12',
    businessDay: 2,
    phase: 'weekendLogin',
    weekday: 0,
    weekIndex: 1,
    dateTaipei: '2026-12-06',
    progress: deferredProg,
    hasPlayedAdvanceToday: false,
  });
  assert.equal(sunNoAdv.episodes[0]?.id, 'ep_wk_ch_w1_sun');

  // After Sunday W1 seen on a later weekend date, rerun pool returns deferred Saturday W1 first!
  const afterSun = applyEpisodeCompletion(deferredProg, sunNoAdv.episodes[0], { seasonId: '2026-12' }).progress;
  const rerunSat = resolveEpisodesDetailed({
    seasonId: '2026-12',
    businessDay: 2,
    phase: 'weekendLogin',
    weekday: 0,
    weekIndex: 1,
    dateTaipei: '2026-12-13',
    progress: afterSun,
    hasPlayedAdvanceToday: false,
  });
  assert.equal(rerunSat.episodes[0]?.id, 'ep_wk_ch_w1_sat');

  const afterRerun = applyEpisodeCompletion(afterSun, rerunSat.episodes[0], { seasonId: '2027-01' }).progress;
  assert.equal(afterRerun.weekendSeen['ep_wk_ch_w1_sat'], '2027-01');
  assert.equal(afterRerun.deferredWeekendEpisodeIds.length, 0);
});

test('Engine: Compression when month has < 22 business days preserves anchors & B22 last', () => {
  const sched19 = getEffectiveBusinessDaySchedule(19);
  assert.equal(sched19.totalSlots, 19);
  assert.equal(sched19.businessDays[sched19.businessDays.length - 1], MAX_BUSINESS_DAYS);
  assert.equal(sched19.compressedDays.length, 3);
  for (const anchor of NON_COMPRESSIBLE_BUSINESS_DAYS) {
    assert.ok(sched19.businessDays.includes(anchor), `Anchor B${anchor} must never be compressed`);
  }
  // B3, B8, B12 are the first 3 compressible days
  assert.ok(!sched19.businessDays.includes(3));
  assert.ok(!sched19.businessDays.includes(8));
  assert.ok(!sched19.businessDays.includes(12));
  assert.ok(sched19.businessDays.includes(17));
});

test('Engine: Reward idempotency, skip marks unread, archive replay grants nothing', () => {
  const ep = getEpisodeForBusinessDay(18, 'clear')!;
  const p0 = createDefaultNarrativeProgress('2026-12');
  const firstSkip = applyEpisodeCompletion(p0, ep, { skipped: true, seasonId: '2026-12' });
  assert.equal(firstSkip.achievementPointsGained, 80);
  assert.equal(firstSkip.unlockedClueId, 'clue_master_fried_chicken');
  assert.ok(firstSkip.progress.skippedEpisodeIds.includes(ep.id));
  assert.ok(firstSkip.progress.unlockedClueIds.includes('clue_master_fried_chicken'));
  assert.equal(firstSkip.progress.lastBusinessDayCompleted, 18);

  // Re-completing normally does NOT double reward
  const duplicate = applyEpisodeCompletion(firstSkip.progress, ep, { skipped: false, seasonId: '2026-12' });
  assert.equal(duplicate.achievementPointsGained, 0);
  assert.equal(duplicate.unlockedClueId, null);
  assert.equal(duplicate.progress.achievementPoints, 80);

  // Replay from archive clears unread badge and grants nothing
  const replay = applyEpisodeCompletion(firstSkip.progress, ep, { fromArchive: true, seasonId: '2027-01' });
  assert.equal(replay.achievementPointsGained, 0);
  assert.ok(!replay.progress.skippedEpisodeIds.includes(ep.id));
});

test('Engine: Legacy save migration & META_SCHEMA_VERSION === 6 & cross-season retention (U5)', () => {
  assert.equal(META_SCHEMA_VERSION, 6);
  const migrated = migrateNarrativeProgress(undefined, {
    seasonId: '2026-12',
    legacyUnlockedClueIds: ['clue_bald_immortal'],
  });
  assert.equal(migrated.lastBusinessDayCompleted, 0);
  assert.deepEqual(migrated.unlockedClueIds, ['clue_bald_immortal']);
  assert.equal(migrated.version, 1);

  // Store rollover test: narrativeProgress retained across month boundary (U5)
  memStorage.clear();
  setClockForTest(() => new Date('2026-12-20T12:00:00+08:00'));
  const prog = applyEpisodeCompletion(
    createDefaultNarrativeProgress('2026-12'),
    EPISODES_BY_ID['ep_b14_clear'],
    { seasonId: '2026-12' }
  ).progress;
  useGameStore.setState({ narrativeProgress: prog });
  const savedMeta = buildMetaRetentionFromState(useGameStore.getState());
  memStorage.set(META_RETENTION_KEY, JSON.stringify(savedMeta));
  const reloaded = loadMetaRetention();
  assert.equal(reloaded.narrativeProgress.lastBusinessDayCompleted, 14);
  assert.ok(reloaded.narrativeProgress.unlockedClueIds.includes('clue_bald_immortal'));

  // Advance clock to next month -> narrative progress persists
  setClockForTest(() => new Date('2027-01-05T12:00:00+08:00'));
  useGameStore.getState().ensureSeasonRollover();
  assert.equal(useGameStore.getState().narrativeProgress.lastBusinessDayCompleted, 14);
  assert.ok(useGameStore.getState().narrativeProgress.unlockedClueIds.includes('clue_bald_immortal'));
  assert.equal(getWeekIndexOfMonth('2026-12-19'), 3);
  assert.equal(getWeekendChapterSlotEpisode(3, 6)?.id, 'ep_wk_ch_w3_sat');
  setClockForTest(null);
});

// Helper to complete any active dialogue episode via advanceDialogue
function finishActiveDialogue() {
  let guard = 0;
  while (useGameStore.getState().activeEpisode && guard < 40) {
    useGameStore.getState().advanceDialogue();
    guard++;
  }
  assert.equal(useGameStore.getState().activeEpisode, null, 'Dialogue should finish cleanly');
}

function resetStoreForNarrativeTest(overrides?: Record<string, unknown>) {
  memStorage.clear();
  const base = useGameStore.getState();
  useGameStore.setState({
    phase: 'IDLE',
    day: 1,
    highestClearDay: 0,
    hasCompletedFirstLicensePick: true,
    lastSelectedLicenseId: 'license_shaker',
    licenseId: 'license_shaker',
    activeRunMode: 'main',
    activeEpisode: null,
    activeEpisodeFromArchive: false,
    dialogueLineIndex: 0,
    settlement: null,
    lastCupSettlement: null,
    pendingPostWeekendRestore: null,
    showWeekendMarket: false,
    showSeasonSelect: false,
    showSeasonSummary: false,
    showStarterSelect: false,
    seasonBusinessDaysOverride: null,
    season: {
      ...base.season,
      seasonId: '2026-12',
      band: 'normal',
      selectedTier: 2,
    },
    weekend: {
      schema: 1,
      participated: {},
      eventStamps: {},
      gossipArchive: [],
      affinity: {},
      limitedOrdersCompletedByEvent: {},
      limitedOrderMilestonesClaimed: [],
      practiceDaily: null,
      practiceDailyByDate: {},
      weekendMainlineAdvance: {},
      ownedRewardIds: [],
    },
    narrativeProgress: createDefaultNarrativeProgress('2026-12'),
    ...overrides,
  });
}

// ============================================================
// 3. R1 Store Integration: Weekday B1 -> B2 -> B3 -> B4 strict order & no replay
// ============================================================
test('R1 Store: Weekday progression walks B1 -> B2 -> B3 -> B4 strictly in order without replaying seen', () => {
  setClockForTest(() => new Date('2026-12-14T10:00:00+08:00')); // Monday (2026-12 has 23 weekdays -> full 22 B)
  resetStoreForNarrativeTest();

  const expectedIntros = ['ep_day_01_intro', 'ep_day_02_intro', 'ep_b03_intro', 'ep_day_03_intro'];
  const expectedClears = ['ep_day_01_clear', 'ep_day_02_clear', 'ep_b03_clear', 'ep_day_03_clear'];

  // Day 1 via startNewRun
  useGameStore.getState().startNewRun('starter_boba_king', 1, 'license_shaker');

  for (let i = 0; i < 4; i++) {
    const bDay = i + 1;
    const intro = useGameStore.getState().activeEpisode;
    assert.equal(intro?.id, expectedIntros[i], `B${bDay} intro must be ${expectedIntros[i]}`);
    assert.equal(useGameStore.getState().activeEpisodeFromArchive, false);
    finishActiveDialogue();

    // Win the day -> triggers clear episode for B{bDay}
    useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 5 });
    const winPatch = buildSettlementPatch(useGameStore.getState(), true);
    useGameStore.setState(winPatch);
    const clear = useGameStore.getState().activeEpisode;
    assert.equal(clear?.id, expectedClears[i], `B${bDay} clear must be ${expectedClears[i]}`);
    assert.equal(useGameStore.getState().activeEpisodeFromArchive, false);
    finishActiveDialogue();
    assert.equal(useGameStore.getState().narrativeProgress.lastBusinessDayCompleted, bDay);

    if (i < 3) {
      // Simulate having viewed archive before proceeding to next day to ensure activeEpisodeFromArchive resets
      useGameStore.setState({ activeEpisodeFromArchive: true });
      useGameStore.getState().proceedToShop();
      useGameStore.getState().proceedToNextDay();
    }
  }

  // Re-starting a new run after B4 must NOT replay B1..B4 intro; it should advance to B5 intro
  useGameStore.getState().startNewRun('starter_boba_king', 1, 'license_shaker');
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_b05_intro');
  setClockForTest(null);
});

// ============================================================
// 4. R2 Store Integration: Weekend advance B clear routing, failed run no-advance, highestClearDay=7 & B<22
// ============================================================
test('R2 Store: Weekend advance clears B3 cleanly (2->3, no main leaderboard), fail does not advance B, highestClearDay=7 continues B<22', () => {
  const sat = new Date('2026-12-19T14:00:00+08:00');
  setClockForTest(() => new Date(sat.getTime()));
  const progAtB2 = {
    ...createDefaultNarrativeProgress('2026-12'),
    lastBusinessDayCompleted: 2,
    seenEpisodeIds: ['ep_day_01_intro', 'ep_day_01_clear', 'ep_day_02_intro', 'ep_day_02_clear'],
  };
  resetStoreForNarrativeTest({
    highestClearDay: 2,
    narrativeProgress: progAtB2,
  });
  const mainRunsBefore = useGameStore.getState().leaderboard.runs.length;

  // Start Sat advance on B3 -> plays B3 intro
  assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_b03_intro');
  finishActiveDialogue();

  // Lose Sat advance -> NO clear episode, B remains 2
  const losePatch = buildSettlementPatch(useGameStore.getState(), false);
  useGameStore.setState(losePatch);
  assert.equal(useGameStore.getState().activeEpisode, null);
  assert.equal(useGameStore.getState().narrativeProgress.lastBusinessDayCompleted, 2);
  useGameStore.getState().dismissPracticeSettlement();

  // Retry Sat advance & WIN -> plays B3 clear (NOT B4!), B advances 2 -> 3, no main leaderboard write
  assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
  // B3 intro already seen -> does not replay
  assert.equal(useGameStore.getState().activeEpisode, null);
  useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 200, stepsLeft: 4 });
  const winPatch = buildSettlementPatch(useGameStore.getState(), true);
  useGameStore.setState(winPatch);
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_b03_clear', 'Weekend advance clear must play B3 clear');
  assert.equal(useGameStore.getState().leaderboard.runs.length, mainRunsBefore, 'Must NEVER enter main leaderboard');
  finishActiveDialogue();
  assert.equal(useGameStore.getState().narrativeProgress.lastBusinessDayCompleted, 3);
  useGameStore.getState().dismissPracticeSettlement();

  // highestClearDay = 7 with B = 7 (< 22) can still play weekend advance on Sunday (uses Day 7 difficulty, advances B8)
  const sun = new Date('2026-12-20T14:00:00+08:00');
  setClockForTest(() => new Date(sun.getTime()));
  useGameStore.setState({
    highestClearDay: 7,
    narrativeProgress: {
      ...useGameStore.getState().narrativeProgress,
      lastBusinessDayCompleted: 7,
    },
  });
  assert.equal(useGameStore.getState().startWeekendAdvanceRun(sun), true, 'highestClearDay=7 & B<22 must allow weekend advance');
  assert.equal(useGameStore.getState().day, 7, 'Stage difficulty caps at Day 7 while advancing B8..B22');
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_b08_intro');
  finishActiveDialogue();
  useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 200, stepsLeft: 4 });
  useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_b08_clear');
  finishActiveDialogue();
  assert.equal(useGameStore.getState().narrativeProgress.lastBusinessDayCompleted, 8);
  useGameStore.getState().dismissPracticeSettlement();

  // Once B22 is completed, weekend advance is closed
  const nextSat = new Date('2026-12-26T14:00:00+08:00');
  setClockForTest(() => new Date(nextSat.getTime()));
  useGameStore.setState({
    narrativeProgress: {
      ...useGameStore.getState().narrativeProgress,
      lastBusinessDayCompleted: 22,
    },
  });
  assert.equal(useGameStore.getState().startWeekendAdvanceRun(nextSat), false, 'B22 completed must close weekend advance');
  setClockForTest(null);
});

// ============================================================
// 5. R3 Store Integration: Gameplay wiring, B1 gate, start-of-run deferral (lose still defers), next-day catch-up, max 1/day
// ============================================================
test('R3 Store: Weekend login/market wiring, B1 gate, start-of-run deferral on loss, next-day catch-up stamp & max 1/day', () => {
  const sat = new Date('2026-12-19T10:00:00+08:00'); // Saturday W3
  setClockForTest(() => new Date(sat.getTime()));

  // 1) B1 gate: lastBusinessDayCompleted = 0 -> openWeekendMarket does NOT trigger weekend chapter
  resetStoreForNarrativeTest({ highestClearDay: 0 });
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode, null, 'Must not trigger weekend story before B1 completed');
  assert.equal(useGameStore.getState().showWeekendMarket, true);

  // 2) No advance played & B1 done -> openWeekendMarket auto-triggers W3 Sat gossip; repeated same-day call does NOT double-play
  resetStoreForNarrativeTest({
    highestClearDay: 1,
    narrativeProgress: {
      ...createDefaultNarrativeProgress('2026-12'),
      lastBusinessDayCompleted: 1,
    },
  });
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_wk_ch_w3_sat');
  assert.equal(useGameStore.getState().phase, 'DIALOGUE_LOCK');
  finishActiveDialogue();
  assert.equal(useGameStore.getState().narrativeProgress.weekendSeen['ep_wk_ch_w3_sat'], '2026-12');
  // Repeated trigger on same day MUST NOT chain-play rerun pool
  const secondSameDay = useGameStore.getState().triggerWeekendStoryLogin({ now: sat });
  assert.equal(secondSameDay, null, 'Max 1 weekend story auto-triggered per calendar day');
  assert.equal(useGameStore.getState().activeEpisode, null);

  // 3) Advance started & LOST -> does NOT play today & enters rerun pool; same-day openWeekendMarket/trigger MUST NOT play it
  resetStoreForNarrativeTest({
    highestClearDay: 1,
    narrativeProgress: {
      ...createDefaultNarrativeProgress('2026-12'),
      lastBusinessDayCompleted: 1,
    },
  });
  assert.equal(useGameStore.getState().startWeekendAdvanceRun(sat), true);
  finishActiveDialogue(); // finish B2 intro
  // Lose the advance run
  useGameStore.setState(buildSettlementPatch(useGameStore.getState(), false));
  useGameStore.getState().dismissPracticeSettlement();
  assert.ok(
    useGameStore.getState().narrativeProgress.deferredWeekendEpisodeIds.includes('ep_wk_ch_w3_sat'),
    'Started & lost advance must defer today gossip to rerun pool'
  );
  // Same-day trigger / market open MUST NOT play the deferred episode
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode, null, 'Deferred episode must NOT play on same day after losing advance');
  assert.equal(useGameStore.getState().triggerWeekendStoryLogin({ now: sat }), null);

  // 4) Next day (Sunday W3) without advance -> plays Sunday date, then next weekend catches up deferred Sat gossip with first-watch stamp
  const sun = new Date('2026-12-20T10:00:00+08:00');
  setClockForTest(() => new Date(sun.getTime()));
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_wk_ch_w3_sun');
  finishActiveDialogue();
  // Same Sunday cannot chain-play the deferred Sat episode
  assert.equal(useGameStore.getState().triggerWeekendStoryLogin({ now: sun }), null);

  // On next Sunday (after seeing W4 Sun or when scheduled slot is already seen), catch-up plays deferred W3 Sat and grants first-watch stamp
  const nextSun = new Date('2026-12-27T10:00:00+08:00');
  setClockForTest(() => new Date(nextSun.getTime()));
  useGameStore.setState({
    narrativeProgress: {
      ...useGameStore.getState().narrativeProgress,
      seenEpisodeIds: [...useGameStore.getState().narrativeProgress.seenEpisodeIds, 'ep_wk_ch_w4_sun'],
    },
  });
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_wk_ch_w3_sat', 'Rerun pool must catch up deferred W3 Sat episode');
  finishActiveDialogue();
  assert.equal(
    useGameStore.getState().narrativeProgress.weekendSeen['ep_wk_ch_w3_sat'],
    '2026-12',
    'Catch-up must grant full first-watch stamp'
  );
  assert.equal(useGameStore.getState().narrativeProgress.deferredWeekendEpisodeIds.length, 0);
  setClockForTest(null);
});

// ============================================================
// 6. R4 + S2 Store Integration: 19-weekday season compression with player-visible <=35-char recap lines
// ============================================================
test('R4+S2 Store: 19-weekday season compresses B3/B8/B12 with visible <=35-char recap lines, lands B22 on day 19, preserves all 4 clues', () => {
  assert.equal(getWeekdaysInSeasonMonth('2026-02'), 20);
  assert.equal(getWeekdaysInSeasonMonth('2026-12'), 23);

  setClockForTest(() => new Date('2026-12-14T10:00:00+08:00'));
  resetStoreForNarrativeTest({ seasonBusinessDaysOverride: 19 });

  const playedBDays: number[] = [];
  const visibleRecapLines = new Map<number, string>();

  useGameStore.getState().startNewRun('starter_boba_king', 1, 'license_shaker');

  for (let slotIdx = 1; slotIdx <= 19; slotIdx++) {
    const intro = useGameStore.getState().activeEpisode;
    assert.ok(intro, `Slot ${slotIdx} must play an intro episode`);
    const bDay = intro!.businessDay!;
    playedBDays.push(bDay);
    const firstLine = intro!.lines[0];
    assert.ok(firstLine, `B${bDay} intro must have at least 1 dialogue line`);
    if (firstLine.text.startsWith('【前情濃縮】')) {
      visibleRecapLines.set(bDay, firstLine.text);
      assert.ok(
        firstLine.text.length <= WORLDVIEW_RULES.maxDialogueChars,
        `Compressed recap line on B${bDay} exceeds ${WORLDVIEW_RULES.maxDialogueChars} chars (${firstLine.text.length}): ${firstLine.text}`
      );
      for (const word of CLASSICAL_FORBIDDEN) {
        assert.ok(
          !firstLine.text.includes(word),
          `Compressed recap line on B${bDay} contains forbidden word "${word}"`
        );
      }
      assert.ok(CHARACTERS_BY_ID[firstLine.speakerId], `Invalid speakerId on B${bDay} recap`);
      assert.ok(VALID_EXPRESSIONS.has(firstLine.expression), `Invalid expression on B${bDay} recap`);
      assert.ok(VALID_BUBBLES.has(firstLine.bubble), `Invalid bubble on B${bDay} recap`);
      // Static episode must NOT be mutated
      const staticEp = EPISODES_BY_ID[intro!.id];
      assert.ok(
        !staticEp.lines[0].text.startsWith('【前情濃縮】'),
        `Static JSON episode ${intro!.id} must not be mutated`
      );
      assert.equal(
        intro!.lines.length,
        staticEp.lines.length + 1,
        `Compressed intro ${intro!.id} must prepend exactly 1 recap line`
      );
    }
    finishActiveDialogue();

    useGameStore.setState({ stageScore: useGameStore.getState().targetScore + 100, stepsLeft: 4 });
    useGameStore.setState(buildSettlementPatch(useGameStore.getState(), true));
    const clear = useGameStore.getState().activeEpisode;
    assert.equal(clear?.businessDay, bDay, `Slot ${slotIdx} clear must match B${bDay}`);
    finishActiveDialogue();

    if (slotIdx < 19) {
      useGameStore.getState().proceedToShop();
      useGameStore.getState().proceedToNextDay();
    }
  }

  assert.equal(playedBDays.length, 19);
  assert.equal(playedBDays[18], 22, 'B22 must land on the 19th (final) day');
  assert.ok(!playedBDays.includes(3), 'B3 must be compressed');
  assert.ok(!playedBDays.includes(8), 'B8 must be compressed');
  assert.ok(!playedBDays.includes(12), 'B12 must be compressed');
  assert.ok(visibleRecapLines.has(4), 'B4 intro must prepend visible <=35-char recap for compressed B3');
  assert.ok(visibleRecapLines.has(9), 'B9 intro must prepend visible <=35-char recap for compressed B8');
  assert.ok(visibleRecapLines.has(13), 'B13 intro must prepend visible <=35-char recap for compressed B12');

  // Also verify 18-weekday compression (B17 -> B18) recap line is visible and <= 35 chars
  const b18Compressed = resolveEpisodesToPlay({
    seasonId: '2026-12',
    businessDay: 18,
    phase: 'dayStart',
    weekday: 2,
    weekIndex: 3,
    progress: { ...createDefaultNarrativeProgress('2026-12'), lastBusinessDayCompleted: 16 },
    availableBusinessDays: 18,
  });
  assert.equal(b18Compressed.length, 1);
  assert.ok(b18Compressed[0].lines[0].text.startsWith('【前情濃縮】'));
  assert.ok(
    b18Compressed[0].lines[0].text.length <= WORLDVIEW_RULES.maxDialogueChars,
    `B18 compressed recap exceeds 35 chars: ${b18Compressed[0].lines[0].text}`
  );

  assert.equal(
    useGameStore.getState().narrativeProgress.unlockedClueIds.length,
    4,
    'Zero clue beats lost across 19-weekday compressed season'
  );
  assert.equal(getNextBusinessDayToPlay(useGameStore.getState().narrativeProgress, 19), 22);
  setClockForTest(null);
});

// ============================================================
// 7. S1 Store Integration: Restored SHOP_PHASE and starter draft on weekend login
// ============================================================
test('S1 Store: Weekend unlockShutter preserves restored SHOP_PHASE & starter draft without triggering gossip or burning daily quota', () => {
  const sat = new Date('2026-12-19T10:00:00+08:00');
  setClockForTest(() => new Date(sat.getTime()));

  // Scenario A: Restored SHOP_PHASE on weekend login
  resetStoreForNarrativeTest({
    phase: 'SHOP_PHASE',
    highestClearDay: 2,
    hasCompletedFirstLicensePick: true,
    licenseId: 'license_shaker',
    shopGold: 60,
    showStarterSelect: false,
    narrativeProgress: {
      ...createDefaultNarrativeProgress('2026-12'),
      lastBusinessDayCompleted: 2,
      seenEpisodeIds: ['ep_day_01_intro', 'ep_day_01_clear', 'ep_day_02_intro', 'ep_day_02_clear'],
    },
  });
  useGameStore.getState().unlockShutter();
  assert.equal(useGameStore.getState().phase, 'SHOP_PHASE', 'Restored SHOP_PHASE must remain intact on weekend login');
  assert.equal(useGameStore.getState().activeEpisode, null, 'Must NOT auto-play weekend gossip over restored SHOP_PHASE');
  assert.equal(useGameStore.getState().showWeekendMarket, false, 'Must NOT open market modal over restored SHOP_PHASE');
  assert.ok(
    !(useGameStore.getState().narrativeProgress.weekendStoryTriggeredDates ?? []).includes('2026-12-19'),
    'Daily weekend trigger marker must NOT be consumed while SHOP_PHASE is active'
  );

  // Player finishes shop -> proceeds to next day -> finishes B3 intro -> opens weekend market -> plays 1 weekend episode
  useGameStore.getState().proceedToNextDay();
  finishActiveDialogue(); // finish B3 intro
  assert.equal(useGameStore.getState().phase, 'IDLE');
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_wk_ch_w3_sat', 'Weekend gossip should play once after entering market');
  finishActiveDialogue();
  // Calling openWeekendMarket / triggerWeekendStoryLogin again same day must NOT play a second episode
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode, null, 'Must play at most 1 weekend episode that day');

  // Scenario B: Restored showStarterSelect (starter draft) on weekend login
  resetStoreForNarrativeTest({
    phase: 'TITLE_LOCKED',
    highestClearDay: 2,
    hasCompletedFirstLicensePick: true,
    licenseId: null,
    showStarterSelect: true,
    offeredLicenseIds: ['license_shaker', 'license_blackmarket', 'license_emptytable'],
    narrativeProgress: {
      ...createDefaultNarrativeProgress('2026-12'),
      lastBusinessDayCompleted: 2,
      seenEpisodeIds: ['ep_day_01_intro', 'ep_day_01_clear', 'ep_day_02_intro', 'ep_day_02_clear'],
    },
  });
  useGameStore.getState().unlockShutter();
  assert.equal(useGameStore.getState().showStarterSelect, true, 'Restored showStarterSelect must remain true on weekend login');
  assert.equal(useGameStore.getState().phase, 'IDLE', 'Phase must unlock to IDLE without DIALOGUE_LOCK');
  assert.equal(useGameStore.getState().activeEpisode, null, 'Must NOT auto-play weekend gossip over starter draft');
  assert.equal(useGameStore.getState().showWeekendMarket, false, 'Must NOT open market modal over starter draft');
  assert.ok(
    !(useGameStore.getState().narrativeProgress.weekendStoryTriggeredDates ?? []).includes('2026-12-19'),
    'Daily weekend trigger marker must NOT be consumed while starter draft is active'
  );

  // Player completes starter draft -> finishes B3 intro -> opens weekend market -> plays 1 weekend episode
  useGameStore.getState().startNewRun('starter_boba_king', 1, 'license_shaker');
  finishActiveDialogue(); // finish B3 intro
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_wk_ch_w3_sat', 'Weekend gossip should play once after starter draft finishes');
  finishActiveDialogue();
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode, null, 'Must play at most 1 weekend episode that day');

  setClockForTest(null);
});

// ============================================================
// 8. S3 Store Integration: Clock-rollback idempotency for daily 1-episode weekend trigger marker
// ============================================================
test('S3 Store: Weekend daily trigger marker is idempotent under clock rollback (Sat -> Sun -> rollback Sat)', () => {
  const sat = new Date('2026-12-19T10:00:00+08:00');
  const sun = new Date('2026-12-20T10:00:00+08:00');
  const satRollback = new Date('2026-12-19T16:00:00+08:00');

  setClockForTest(() => new Date(sat.getTime()));
  resetStoreForNarrativeTest({
    highestClearDay: 1,
    narrativeProgress: {
      ...createDefaultNarrativeProgress('2026-12'),
      lastBusinessDayCompleted: 1,
    },
  });

  // Saturday triggers 1 episode
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_wk_ch_w3_sat');
  finishActiveDialogue();

  // Sunday triggers 1 episode
  setClockForTest(() => new Date(sun.getTime()));
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode?.id, 'ep_wk_ch_w3_sun');
  finishActiveDialogue();

  const datesAfterSun = useGameStore.getState().narrativeProgress.weekendStoryTriggeredDates ?? [];
  assert.ok(datesAfterSun.includes('2026-12-19'), 'Saturday date must be retained in history');
  assert.ok(datesAfterSun.includes('2026-12-20'), 'Sunday date must be retained in history');

  // Roll clock back to Saturday -> MUST NOT trigger another episode (even from rerun pool)
  setClockForTest(() => new Date(satRollback.getTime()));
  const rollbackEp = useGameStore.getState().triggerWeekendStoryLogin({ now: satRollback });
  assert.equal(rollbackEp, null, 'Clock rollback to Saturday must NOT trigger another weekend episode');
  useGameStore.getState().openWeekendMarket();
  assert.equal(useGameStore.getState().activeEpisode, null, 'openWeekendMarket after rollback must NOT trigger another episode');

  // Backwards compatibility: legacy save with only lastWeekendStoryTriggeredDate migrates & blocks rollback
  const migrated = migrateNarrativeProgress({
    version: 1,
    seasonId: '2026-12',
    lastBusinessDayCompleted: 2,
    lastWeekendStoryTriggeredDate: '2026-12-20',
  });
  assert.deepEqual(migrated.weekendStoryTriggeredDates, ['2026-12-20']);
  const legacyRollback = resolveEpisodesToPlay({
    seasonId: '2026-12',
    businessDay: 3,
    phase: 'weekendLogin',
    weekday: 6,
    weekIndex: 3,
    dateTaipei: '2026-12-19',
    progress: migrated,
  });
  assert.equal(legacyRollback.length, 0, 'Legacy lastWeekendStoryTriggeredDate must also guard against clock rollback');

  setClockForTest(null);
});

console.log(`\n🎉 tools/test_narrative.ts: ${passed}/${passed} passed!`);
