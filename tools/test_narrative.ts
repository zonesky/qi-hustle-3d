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
  getWeekIndexOfMonth,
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

test('Engine: 2026-12-15 revised weekendLogin — advance defers gossip to rerun pool', () => {
  const progress = createDefaultNarrativeProgress('2026-12');
  // Played advance run on Saturday W1 -> gossip deferred, no episode played
  const withAdvance = resolveEpisodesDetailed({
    seasonId: '2026-12',
    businessDay: 2,
    phase: 'weekendLogin',
    weekday: 6,
    weekIndex: 1,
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
    progress: deferredProg,
    hasPlayedAdvanceToday: false,
  });
  assert.equal(sunNoAdv.episodes[0]?.id, 'ep_wk_ch_w1_sun');

  // After Sunday W1 seen, rerun pool returns deferred Saturday W1 first!
  const afterSun = applyEpisodeCompletion(deferredProg, sunNoAdv.episodes[0], { seasonId: '2026-12' }).progress;
  const rerunSat = resolveEpisodesDetailed({
    seasonId: '2026-12',
    businessDay: 2,
    phase: 'weekendLogin',
    weekday: 0,
    weekIndex: 1,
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

test('Store: triggerWeekendStoryLogin respects advance deferral vs non-advance playback', () => {
  memStorage.clear();
  setClockForTest(() => new Date('2026-12-19T10:00:00+08:00')); // Saturday W3
  useGameStore.setState({
    narrativeProgress: createDefaultNarrativeProgress('2026-12'),
    activeEpisode: null,
    phase: 'IDLE',
  });
  const deferred = useGameStore.getState().triggerWeekendStoryLogin({ hasPlayedAdvanceToday: true });
  assert.equal(deferred, null);
  assert.ok(useGameStore.getState().narrativeProgress.deferredWeekendEpisodeIds.includes('ep_wk_ch_w3_sat'));

  const played = useGameStore.getState().triggerWeekendStoryLogin({ hasPlayedAdvanceToday: false });
  assert.equal(played?.id, 'ep_wk_ch_w3_sat');
  assert.equal(useGameStore.getState().phase, 'DIALOGUE_LOCK');
  setClockForTest(null);
});

console.log(`\n🎉 tools/test_narrative.ts: ${passed}/${passed} passed!`);
