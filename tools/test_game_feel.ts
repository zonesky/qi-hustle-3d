/**
 * Headless unit test suite for `game-feel` & Audio/Voice systems.
 *
 * Verifies every mandatory `/game-feel` invariant:
 *  1. Overlapping hit-stops fired 30ms apart preserve the longer deadline and restore
 *     timeScale to pre-hit value (1.0) once the longer stop ends.
 *  2. Trauma decays linearly to exact 0 within `1 / decayRate` real seconds even while
 *     simulation timeScale is 0 (hit-stop never freezes shake off-center).
 *  3. Overshoot (`TRANS_BACK`) squash-and-stretch pop tween ends at exact rest scale (1,1,1).
 *  4. Scene switch / reset mid-effect restores timeScale=1.0, trauma=0, and zero offsets.
 *  5. WCAG 2.3.1 flash limiter never exceeds 3 bright flashes per 1.0s window, and
 *     accessibility toggles (`shakeStrength=0`, `reduceFlashing`, `reduceCameraMotion`)
 *     suppress motion/flashes cleanly.
 *  6. Ref-counted BGM ducking (`gacha` / `dialogue` / `voice` / `settle`) never stomps
 *     overlapping duckers and restores cleanly to 1.0.
 *  7. All 8 characters map cleanly to valid Taiwanese voice IDs respecting mood.
 */

import assert from 'node:assert/strict';
import {
  AudioManager,
  resolveStageBgm,
} from '../src/audio/audioManager';
import {
  AUDIO_MANIFEST,
  mapCustomerIdToSpeaker,
  resolveCharacterVoice,
} from '../src/data/audioManifest';
import {
  FlashRateLimiter,
  GameFeelCoordinator,
  HitStopController,
  TraumaShakeController,
  evaluateOvershootPopScale,
} from '../src/scene/diorama/gameFeel';

function testOverlappingHitStops(): void {
  const hs = new HitStopController();
  assert.equal(hs.getTimeScale(), 1.0);

  // First hit-stop: 60ms at 0.05 scale
  assert.equal(hs.trigger(0.06, 0.05), true);
  assert.equal(hs.getTimeScale(), 0.05);

  // Advance 30ms real time, then fire a second longer hit-stop (80ms)
  hs.update(0.03);
  assert.equal(hs.isActive(), true);
  assert.equal(hs.trigger(0.08, 0.02), true);
  assert.equal(hs.getTimeScale(), 0.02);

  // Advance 40ms (70ms total — past the first stop's 60ms deadline, still inside second's 80ms)
  hs.update(0.04);
  assert.equal(hs.isActive(), true, 'First timer must not prematurely restore during second stop');
  assert.equal(hs.getTimeScale(), 0.02);

  // Advance remaining 45ms -> must restore cleanly to exact pre-hit 1.0
  hs.update(0.045);
  assert.equal(hs.isActive(), false);
  assert.equal(hs.getTimeScale(), 1.0);

  // Hit-stop during slow-motion (0.5) must restore back to 0.5, never speed up!
  hs.setBaseTimeScale(0.5);
  hs.trigger(0.05, 0.05);
  assert.equal(hs.getTimeScale(), 0.05);
  hs.update(0.06);
  assert.equal(hs.getTimeScale(), 0.5);
}

function testTraumaDecayAtZeroTimeScale(): void {
  const coord = new GameFeelCoordinator({
    shakeStrength: 0.8,
    reduceFlashing: false,
    reduceCameraMotion: false,
  });

  // Freeze simulation completely at timeScale = 0 while max trauma is active
  coord.hitStop.trigger(0.15, 0);
  coord.shake.addTrauma(1.0);
  assert.equal(coord.hitStop.getTimeScale(), 0);
  assert.equal(coord.shake.getTrauma(), 1.0);

  // Step 0.1s in real time: simDt must be 0, yet trauma must have decayed!
  const step1 = coord.step(0.1);
  assert.equal(step1.simDt, 0);
  assert.ok(coord.shake.getTrauma() < 1.0, 'Trauma must decay on real time even at timeScale 0');
  assert.equal(step1.shake.active, true);

  // Step remaining real time up to 1 / decayRate + small margin
  const totalDecaySec = 1 / coord.shake.decayRate;
  const remaining = totalDecaySec - 0.1 + 0.02;
  const stepFinal = coord.step(remaining);
  assert.equal(coord.shake.getTrauma(), 0, 'Trauma must reach exact 0 within 1 / decayRate real sec');
  assert.equal(stepFinal.shake.offsetX, 0);
  assert.equal(stepFinal.shake.offsetY, 0);
  assert.equal(stepFinal.shake.rollRad, 0);
  assert.equal(stepFinal.shake.fovPunchDeg, 0);
  assert.equal(stepFinal.shake.active, false);
}

function testOvershootTweenRestSnap(): void {
  const start = evaluateOvershootPopScale(0, 0.22);
  assert.equal(start.done, false);
  assert.ok(start.x > 1.2 && start.y < 0.85, 'Initial frame must squash horizontally & compress vertically');

  let sawOvershoot = false;
  for (let ms = 10; ms < 220; ms += 10) {
    const sample = evaluateOvershootPopScale(ms / 1000, 0.22);
    if (sample.y > 1.005 || sample.x < 0.995) {
      sawOvershoot = true;
    }
  }
  assert.equal(sawOvershoot, true, 'Back ease-out pop should exhibit subtle overshoot');

  const end = evaluateOvershootPopScale(0.22, 0.22);
  assert.deepEqual(end, { x: 1, y: 1, z: 1, done: true });

  const pastEnd = evaluateOvershootPopScale(0.5, 0.22);
  assert.deepEqual(pastEnd, { x: 1, y: 1, z: 1, done: true });
}

function testSceneSwitchMidEffectReset(): void {
  const coord = new GameFeelCoordinator();
  coord.triggerFeedback('large', 1.0);
  assert.equal(coord.hitStop.isActive(), true);
  assert.ok(coord.shake.getTrauma() > 0);

  // Scene switch / Gacha transition mid-effect
  coord.reset();
  assert.equal(coord.hitStop.isActive(), false);
  assert.equal(coord.hitStop.getTimeScale(), 1.0);
  assert.equal(coord.shake.getTrauma(), 0);
  const sample = coord.step(0.016);
  assert.equal(sample.timeScale, 1.0);
  assert.equal(sample.shake.active, false);
  assert.equal(sample.shake.offsetX, 0);
  assert.equal(sample.shake.rollRad, 0);
  assert.equal(sample.shake.fovPunchDeg, 0);
}

function testAccessibilityAndWcagFlashLimit(): void {
  const limiter = new FlashRateLimiter();
  assert.equal(limiter.requestFlash(1.0, false), 'flash');
  assert.equal(limiter.requestFlash(1.2, false), 'flash');
  assert.equal(limiter.requestFlash(1.4, false), 'flash');
  // 4th flash inside 1.0s window MUST be suppressed (WCAG 2.3.1)
  assert.equal(limiter.requestFlash(1.6, false), 'suppressed');
  // After 1.0s window slides past t=1.0, next flash allowed again
  assert.equal(limiter.requestFlash(2.05, false), 'flash');
  // Reduce flashing converts all bright flashes into safe warm tint
  assert.equal(limiter.requestFlash(2.1, true), 'tint');

  const coord = new GameFeelCoordinator({
    shakeStrength: 0,
    reduceFlashing: true,
    reduceCameraMotion: true,
  });
  const res = coord.triggerFeedback('large', 3.0);
  assert.equal(res.hitStopApplied, false);
  assert.equal(res.flashMode, 'tint');
  const step = coord.step(0.016);
  assert.equal(step.shake.offsetX, 0);
  assert.equal(step.shake.rollRad, 0);
  assert.equal(step.shake.fovPunchDeg, 0);
}

function testLayeredBgmDuckingAndVoiceMapping(): void {
  const mgr = new AudioManager();
  assert.equal(mgr.getActiveDuckFactor(), 1.0);

  mgr.setBgmDuck('dialogue', true);
  assert.ok(mgr.getActiveDuckFactor() < 1.0 && mgr.getActiveDuckFactor() > 0.45);

  // Voice ducks deeper while dialogue is active
  mgr.setBgmDuck('voice', true);
  assert.ok(mgr.getActiveDuckFactor() < 0.5);

  // Ending voice restores to dialogue level, NOT 1.0
  mgr.setBgmDuck('voice', false);
  assert.ok(mgr.getActiveDuckFactor() > 0.5 && mgr.getActiveDuckFactor() < 1.0);

  // Ending dialogue restores full 1.0
  mgr.setBgmDuck('dialogue', false);
  assert.equal(mgr.getActiveDuckFactor(), 1.0);

  // Verify BGM resolution across stages
  assert.equal(resolveStageBgm(1), 'bgm_shop_day');
  assert.equal(resolveStageBgm(7), 'bgm_boss_day7');
  assert.equal(resolveStageBgm(8), 'bgm_night_endless');

  // Verify all 8 characters resolve to valid AUDIO_MANIFEST.voice IDs
  const speakers = [
    'bobo',
    'ahong',
    'dandan',
    'mimi',
    'danny',
    'sword_immortal',
    'master',
    'landlady_turtle',
  ];
  for (const s of speakers) {
    const vDefault = resolveCharacterVoice(s);
    const vPanic = resolveCharacterVoice(s, 'crying');
    const vCheer = resolveCharacterVoice(s, 'cheer');
    assert.ok(vDefault && AUDIO_MANIFEST.voice[vDefault], `Missing default voice for ${s}`);
    assert.ok(vPanic && AUDIO_MANIFEST.voice[vPanic], `Missing panic voice for ${s}`);
    assert.ok(vCheer && AUDIO_MANIFEST.voice[vCheer], `Missing cheer voice for ${s}`);
  }
  assert.equal(mapCustomerIdToSpeaker('cust_landlady'), 'landlady_turtle');
  assert.equal(mapCustomerIdToSpeaker('cust_sword_immortal'), 'sword_immortal');
}

function main(): void {
  testOverlappingHitStops();
  testTraumaDecayAtZeroTimeScale();
  testOvershootTweenRestSnap();
  testSceneSwitchMidEffectReset();
  testAccessibilityAndWcagFlashLimit();
  testLayeredBgmDuckingAndVoiceMapping();
  console.log('✅ All game-feel, hit-stop, trauma, WCAG flash & audio/voice invariants passed!');
}

main();
