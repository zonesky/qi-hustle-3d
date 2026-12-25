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
import * as THREE from 'three';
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
  JuiceFlyEventQueue,
  MagnetHoverStateController,
  OrderDeliveryFlightQueue,
  REST_MAGNET_POSE,
  TraumaShakeController,
  computeMagnetPullStrength,
  evaluateBoardBorderGlow,
  evaluateComboHeatVisuals,
  evaluateMagnetAnticipationPose,
  evaluateOvershootPopScale,
  evaluateParabolicFlight,
} from '../src/scene/diorama/gameFeel';
import {
  computeComboHeatState,
  type CellVisualState,
  type CustomerVisualState,
  type DragMagnetPreview,
  type JuiceFlyEvent,
  type OrderDeliveryFlightEvent,
} from '../src/scene/diorama/types';
import {
  DioramaVfxManager,
  computeBoardBorderGlowModulation,
} from '../src/scene/diorama/vfxAndAnimation';
import {
  evaluateQuadraticBezier2D,
  formatJuicePopupLabel,
  resolveHudTargetCoords,
} from '../src/ui/world/JuiceFlyOverlay';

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

function testMagnetHoverActivationAndReset(): void {
  const targetWorld = { x: 0.94, y: 0.21, z: 1.1 };
  const nearPointer = { x: 1.24, y: 0.72, z: 1.32 };
  const farPointer = { x: 3.5, y: 0.72, z: 3.5 };

  const pullNear = computeMagnetPullStrength(nearPointer, targetWorld);
  const pullCenter = computeMagnetPullStrength(targetWorld, targetWorld);
  const pullFar = computeMagnetPullStrength(farPointer, targetWorld);
  assert.ok(pullNear > 0.28 && pullNear < 1.0, 'Near pointer should produce partial magnetic pull');
  assert.equal(pullCenter, 1.0, 'Center pointer should produce peak magnetic pull');
  assert.equal(pullFar, 0, 'Pointer beyond max radius must yield zero magnetic pull');

  const pose = evaluateMagnetAnticipationPose({
    targetWorld,
    pointerWorld: nearPointer,
    pullStrength: pullNear,
    elapsedSec: 0.25,
    reducedMotion: false,
  });
  assert.ok(pose.tiltZ < 0, 'Standee should lean toward +X pointer (negative tiltZ)');
  assert.ok(pose.tiltX > 0, 'Standee should lean toward +Z pointer (positive tiltX)');
  assert.ok(pose.scaleX >= 1.0 && pose.scaleX <= 1.071, 'Anticipatory scaleX must stay in [1.0, 1.07]');
  assert.ok(pose.scaleY >= 1.0 && pose.scaleY <= 1.071, 'Anticipatory scaleY must stay in [1.0, 1.07]');

  const zeroPose = evaluateMagnetAnticipationPose({
    targetWorld,
    pointerWorld: nearPointer,
    pullStrength: 0,
    elapsedSec: 0.25,
    reducedMotion: false,
  });
  assert.deepEqual(zeroPose, REST_MAGNET_POSE);

  const reducedPose = evaluateMagnetAnticipationPose({
    targetWorld,
    pointerWorld: nearPointer,
    pullStrength: 1.0,
    elapsedSec: 0.25,
    reducedMotion: true,
  });
  assert.equal(reducedPose.tiltX, 0);
  assert.equal(reducedPose.tiltZ, 0);
  assert.equal(reducedPose.liftY, 0);
  assert.ok(reducedPose.scaleX <= 1.031);

  // Stateful MagnetHoverStateController lifecycle: activate -> switch -> leave -> reactivate -> cancel -> merge handoff
  const ctrl = new MagnetHoverStateController();
  assert.equal(ctrl.isActive(), false);

  const previewA: DragMagnetPreview = {
    active: true,
    targetType: 'cell',
    sourceCoord: { row: 0, col: 0 },
    targetCoord: { row: 1, col: 2 },
    targetOrderId: null,
    targetJokerIndex: null,
    targetKind: 'merge',
    pullStrength: pullNear,
    snapWorldPos: targetWorld,
  };
  const r1 = ctrl.update(previewA, nearPointer);
  assert.equal(r1.changed, true);
  assert.equal(r1.clearedCellKey, null);
  assert.equal(ctrl.getActiveCellKey(), '1,2');

  // Hovering away clears active cell and reports clearedCellKey
  const rLeave = ctrl.update(null, null);
  assert.equal(rLeave.changed, true);
  assert.equal(rLeave.clearedCellKey, '1,2');
  assert.equal(ctrl.isActive(), false);
  assert.equal(ctrl.getPreview(), null);

  // Re-activate then cancel via reset()
  ctrl.update(previewA, nearPointer);
  const rCancel = ctrl.reset();
  assert.equal(rCancel.changed, true);
  assert.equal(rCancel.clearedCellKey, '1,2');
  assert.equal(ctrl.isActive(), false);

  // Re-activate then commit merge handoff
  ctrl.update(previewA, nearPointer);
  const handoff = ctrl.commitMergeHandoff();
  assert.equal(handoff.wasActive, true);
  assert.equal(handoff.clearedCellKey, '1,2');
  assert.deepEqual(handoff.coord, { row: 1, col: 2 });
  assert.equal(ctrl.isActive(), false);

  // Verify 3D DioramaVfxManager magnet tilt + clean reset + merge pop handoff
  const effectsGroup = new THREE.Group();
  const vfx = new DioramaVfxManager(effectsGroup, false);
  const cellGroup = new THREE.Group();
  const itemGroup = new THREE.Group();
  const dummyGeo = new THREE.PlaneGeometry(0.5, 0.5);
  const dummyMat = new THREE.MeshBasicMaterial();
  const vis: CellVisualState = {
    cellGroup,
    slotMesh: new THREE.Mesh(dummyGeo, dummyMat),
    terrainOverlay: null,
    itemGroup,
    obstacleGroup: null,
    iceWarningRing: null,
    highlightPad: new THREE.Mesh(dummyGeo, dummyMat),
    highlightRing: new THREE.Mesh(dummyGeo, dummyMat),
    bouncePhase: 0,
    iceCountdown: null,
    iceSpreadGrowPhase: 0,
    itemSignature: 'tea_1',
    obstacleSignature: 'NONE',
    terrainSignature: 'NORMAL:0',
    worldPos: new THREE.Vector3(targetWorld.x, targetWorld.y, targetWorld.z),
  };
  const cellVisuals = new Map<string, CellVisualState>([['1,2', vis]]);

  vfx.updateFrame({
    dt: 0.05,
    elapsed: 0.5,
    isFeverActive: false,
    lanternGroups: [],
    lanternLight: null,
    boboGroup: null,
    customerMeshes: new Map(),
    recycleLidPivot: null,
    recycleGlowRing: null,
    isDraggingOverRecycle: false,
    dustPoints: null,
    cellVisuals,
    isDraggingCell: true,
    hoveredCell: { row: 1, col: 2 },
    getDragTargetKind: () => 'merge',
    boboBaseY: 0,
    dragMagnetPreview: previewA,
    dragPointerWorld: nearPointer,
  });
  assert.ok(Math.abs(itemGroup.rotation.z) > 0.001, 'Magnet hover must tilt standee toward pointer');
  assert.ok(itemGroup.scale.x > 1.0 && itemGroup.scale.x <= 1.071);

  // Handoff into merge pop bounce clears tilt immediately
  vis.bouncePhase = 1.0;
  vfx.updateFrame({
    dt: 0.02,
    elapsed: 0.52,
    isFeverActive: false,
    lanternGroups: [],
    lanternLight: null,
    boboGroup: null,
    customerMeshes: new Map(),
    recycleLidPivot: null,
    recycleGlowRing: null,
    isDraggingOverRecycle: false,
    dustPoints: null,
    cellVisuals,
    isDraggingCell: false,
    hoveredCell: null,
    getDragTargetKind: () => 'none',
    boboBaseY: 0,
  });
  assert.equal(itemGroup.rotation.x, 0, 'Merge pop handoff must zero magnet tiltX');
  assert.equal(itemGroup.rotation.z, 0, 'Merge pop handoff must zero magnet tiltZ');

  // Hover leave / cancel guarantees exact rest transform (zero stuck-tilted standees)
  vis.bouncePhase = 0;
  itemGroup.rotation.set(0.09, 0, -0.11);
  vfx.updateFrame({
    dt: 0.016,
    elapsed: 0.6,
    isFeverActive: false,
    lanternGroups: [],
    lanternLight: null,
    boboGroup: null,
    customerMeshes: new Map(),
    recycleLidPivot: null,
    recycleGlowRing: null,
    isDraggingOverRecycle: false,
    dustPoints: null,
    cellVisuals,
    isDraggingCell: false,
    hoveredCell: null,
    getDragTargetKind: () => 'none',
    boboBaseY: 0,
  });
  assert.equal(itemGroup.rotation.x, 0);
  assert.equal(itemGroup.rotation.z, 0);
  assert.equal(itemGroup.scale.x, 1);
  assert.equal(itemGroup.scale.y, 1);
  assert.equal(itemGroup.position.y, 0.025);

  vfx.dispose();
  dummyGeo.dispose();
  dummyMat.dispose();
}

function testParabolicDeliveryFlightAndCleanup(): void {
  const from = { x: -0.94, y: 0.5, z: 1.1 };
  const to = { x: 0.34, y: 0.76, z: -2.7 };

  const start = evaluateParabolicFlight(from, to, 0);
  assert.equal(start.done, false);
  assert.equal(start.x, from.x);
  assert.equal(start.y, from.y);
  assert.equal(start.z, from.z);

  const mid = evaluateParabolicFlight(from, to, 0.5);
  assert.equal(mid.done, false);
  const linearMidY = (from.y + to.y) * 0.5;
  assert.ok(mid.y > linearMidY + 1.0, 'Parabolic apex must rise smoothly above straight line');
  assert.ok(mid.scale > 1.1, 'Cup should subtly pop at parabolic apex');

  const end = evaluateParabolicFlight(from, to, 1.0);
  assert.deepEqual(end, {
    x: to.x,
    y: to.y,
    z: to.z,
    progress: 1,
    scale: 1,
    tiltZ: 0,
    done: true,
  });

  // Queue progression and automatic cleanup
  const queue = new OrderDeliveryFlightQueue();
  const flightEvent: OrderDeliveryFlightEvent = {
    id: 'flight-test-1',
    orderId: 'order-1',
    customerId: 'cust_dandan',
    sourceCoord: { row: 2, col: 1 },
    fromWorld: from,
    toWorld: to,
    fromScreen: { x: 420, y: 540, visible: true },
    toScreen: { x: 520, y: 210, visible: true },
    itemVisual: { itemId: 'tea_boba_3', assetKey: 'item_boba_3', label: '珍珠奶茶' },
    durationMs: 460,
    createdAt: 1000,
  };
  queue.launch(flightEvent);
  assert.equal(queue.getActiveCount(), 1);

  const stepMid = queue.step(0.23);
  assert.equal(stepMid.active.length, 1);
  assert.equal(stepMid.landed.length, 0);
  assert.equal(queue.getActiveCount(), 1);

  const stepEnd = queue.step(0.25);
  assert.equal(stepEnd.active.length, 0);
  assert.equal(stepEnd.landed.length, 1);
  assert.equal(stepEnd.landed[0].id, 'flight-test-1');
  assert.equal(queue.getActiveCount(), 0, 'Completed flight must be removed from queue');

  // End-to-end DioramaVfxManager delivery flight -> landing -> customer bounce + JuiceFlyEvent + cleanup
  const effectsGroup = new THREE.Group();
  const emittedJuice: JuiceFlyEvent[] = [];
  const vfx = new DioramaVfxManager(effectsGroup, false, undefined, {
    onJuiceFlyEvent: (ev) => emittedJuice.push(ev),
    projectToScreen: () => ({ x: 512, y: 224, visible: true }),
  });

  const custGroup = new THREE.Group();
  const bodyGroup = new THREE.Group();
  custGroup.add(bodyGroup);
  const customerMeshes = new Map<string, CustomerVisualState>([
    [
      'order-1',
      {
        group: custGroup,
        bodyGroup,
        anchorWorld: new THREE.Vector3(0.34, 1.38, -2.92),
        ready: true,
        order: {
          id: 'order-1',
          customerId: 'cust_dandan',
          customerName: '旦旦',
          requirements: [],
          rewardChips: 130,
          rewardGold: 15,
          isRush: false,
          patienceLeft: 5,
          maxPatience: 5,
        } as unknown as CustomerVisualState['order'],
      },
    ],
  ]);

  vfx.launchOrderDeliveryFlight(flightEvent, {
    rewardAmount: 130,
    rewardKind: 'spirit_stone',
    bonusGold: 15,
    comboHeat: computeComboHeatState(3, false),
    artifactLabel: '法寶 ×1.5!',
  });
  assert.equal(vfx.getActiveDeliveryFlightCount(), 1);

  // Mid-flight step
  vfx.updateFrame({
    dt: 0.2,
    elapsed: 0.2,
    isFeverActive: false,
    lanternGroups: [],
    lanternLight: null,
    boboGroup: null,
    customerMeshes,
    recycleLidPivot: null,
    recycleGlowRing: null,
    isDraggingOverRecycle: false,
    dustPoints: null,
    cellVisuals: new Map(),
    isDraggingCell: false,
    hoveredCell: null,
    getDragTargetKind: () => 'none',
    boboBaseY: 0,
  });
  assert.equal(vfx.getActiveDeliveryFlightCount(), 1);
  assert.equal(emittedJuice.length, 0);

  // Landing step
  vfx.updateFrame({
    dt: 0.3,
    elapsed: 0.5,
    isFeverActive: false,
    lanternGroups: [],
    lanternLight: null,
    boboGroup: null,
    customerMeshes,
    recycleLidPivot: null,
    recycleGlowRing: null,
    isDraggingOverRecycle: false,
    dustPoints: null,
    cellVisuals: new Map(),
    isDraggingCell: false,
    hoveredCell: null,
    getDragTargetKind: () => 'none',
    boboBaseY: 0,
  });
  assert.equal(vfx.getActiveDeliveryFlightCount(), 0, '3D cup flight must clean up on landing');
  assert.equal(emittedJuice.length, 4, 'Landing should emit spirit_stone, bonus coin, combo, and artifact_boost');
  assert.equal(emittedJuice[0].kind, 'spirit_stone');
  assert.equal(emittedJuice[0].screenX, 512);
  assert.equal(emittedJuice[0].screenY, 224);
  assert.equal(emittedJuice[0].amount, 130);
  assert.equal(emittedJuice[1].kind, 'coin');
  assert.equal(emittedJuice[2].kind, 'combo');
  assert.equal(emittedJuice[3].kind, 'artifact_boost');

  // Next frame exercises customer joyful bounce
  vfx.updateFrame({
    dt: 0.08,
    elapsed: 0.58,
    isFeverActive: false,
    lanternGroups: [],
    lanternLight: null,
    boboGroup: null,
    customerMeshes,
    recycleLidPivot: null,
    recycleGlowRing: null,
    isDraggingOverRecycle: false,
    dustPoints: null,
    cellVisuals: new Map(),
    isDraggingCell: false,
    hoveredCell: null,
    getDragTargetKind: () => 'none',
    boboBaseY: 0,
  });
  assert.ok(bodyGroup.position.y > 0, 'Customer standee must perform joyful bounce on delivery landing');

  // Dispose removes all remaining VFX children cleanly
  vfx.dispose();
  assert.equal(effectsGroup.children.length, 0, 'VFX dispose must leave zero leaked Three.js children');
}

function testComboHeatEscalationAndJuiceQueue(): void {
  // Progressive escalation across Combo 0 -> 1 -> 2 -> 3 -> 4 -> 5 -> 6 -> Fever
  const samples = [
    evaluateComboHeatVisuals(0, false),
    evaluateComboHeatVisuals(1, false),
    evaluateComboHeatVisuals(2, false),
    evaluateComboHeatVisuals(3, false),
    evaluateComboHeatVisuals(4, false),
    evaluateComboHeatVisuals(5, false),
    evaluateComboHeatVisuals(6, false),
    evaluateComboHeatVisuals(5, true),
  ];

  for (let i = 1; i < samples.length; i++) {
    assert.ok(
      samples[i].popupScale > samples[i - 1].popupScale,
      `popupScale must strictly increase at step ${i} (${samples[i].popupScale} > ${samples[i - 1].popupScale})`
    );
    assert.ok(
      samples[i].warmth > samples[i - 1].warmth,
      `warmth must strictly increase at step ${i}`
    );
    assert.ok(samples[i].popupFontSizePx >= 15, 'Readable popup font size must be >= 14px');
    assert.notEqual(samples[i].inkHex.toUpperCase(), '#000000', 'Never use pure black #000000');
  }
  assert.equal(samples[samples.length - 1].heat.tier, 5);
  assert.equal(samples[samples.length - 1].heat.isFever, true);

  // GameFeelCoordinator combo heat state transitions & reset
  const coord = new GameFeelCoordinator();
  const c2 = coord.setComboHeat(2, false, 1.0);
  assert.equal(c2.changed, true);
  assert.equal(c2.tierEscalated, true);
  assert.equal(c2.state.tier, 2);
  const cFever = coord.setComboHeat(3, true, 1.1);
  assert.equal(cFever.state.tier, 5);
  assert.equal(cFever.state.isFever, true);
  coord.reset();
  assert.equal(coord.getComboHeat().tier, 0);
  assert.equal(coord.getComboHeat().comboCount, 0);

  // JuiceFlyEventQueue lifecycle: enqueue, dedupe, arrival trigger, auto-cleanup, max capacity
  const jQueue = new JuiceFlyEventQueue(4);
  const evCoin: JuiceFlyEvent = {
    id: 'j-coin-1',
    kind: 'coin',
    screenX: 400,
    screenY: 360,
    amount: 45,
    createdAt: 100,
  };
  const evCombo: JuiceFlyEvent = {
    id: 'j-combo-1',
    kind: 'combo',
    screenX: 400,
    screenY: 320,
    amount: 3,
    label: '3x 連擊！',
    comboTier: 2,
    createdAt: 100,
  };
  assert.equal(jQueue.enqueue(evCoin, false), true);
  assert.equal(jQueue.enqueue(evCoin, false), false, 'Duplicate event ID must be ignored');
  assert.equal(jQueue.enqueue(evCombo, false), true);
  assert.equal(jQueue.getActiveCount(), 2);

  // Before arrival (~300ms)
  const s1 = jQueue.step(300);
  assert.equal(s1.arrived.length, 0);
  assert.equal(s1.completed.length, 0);

  // Past coin arrival (~600ms total)
  const s2 = jQueue.step(300);
  assert.equal(s2.arrived.length, 1);
  assert.equal(s2.arrived[0].id, 'j-coin-1');
  assert.equal(s2.completed.length, 0);

  // Past all completion (~1000ms total)
  const s3 = jQueue.step(400);
  assert.equal(s3.arrived.length, 0, 'Arrival callback must fire only once');
  assert.equal(s3.completed.length, 2);
  assert.equal(jQueue.getActiveCount(), 0, 'Completed JuiceFlyEvents must clean up automatically');

  // Bounded capacity eviction
  for (let i = 0; i < 6; i++) {
    jQueue.enqueue({
      id: `cap-${i}`,
      kind: 'spirit_stone',
      screenX: 200,
      screenY: 200,
      amount: 10,
      createdAt: 200 + i,
    });
  }
  assert.equal(jQueue.getActiveCount(), 4, 'Queue must stay strictly bounded to maxConcurrent');

  // Overlay pure helpers (Bezier & label formatting)
  const bezMid = evaluateQuadraticBezier2D(
    { x: 0, y: 100 },
    { x: 50, y: 0 },
    { x: 100, y: 100 },
    0.5
  );
  assert.deepEqual(bezMid, { x: 50, y: 50 });
  assert.equal(
    formatJuicePopupLabel({ id: 'a', kind: 'spirit_stone', screenX: 0, screenY: 0, amount: 130, createdAt: 0 }),
    '+130 💎'
  );
  assert.equal(
    formatJuicePopupLabel({ id: 'b', kind: 'combo', screenX: 0, screenY: 0, amount: 3, createdAt: 0 }),
    '3x 連擊！'
  );
  assert.deepEqual(
    resolveHudTargetCoords({
      id: 'c',
      kind: 'coin',
      screenX: 10,
      screenY: 10,
      targetScreenX: 120,
      targetScreenY: 32,
      createdAt: 0,
    }),
    { x: 120, y: 32 }
  );
}

function testComboGlowFlashThrottlingAndReducedMotion(): void {
  const limiter = new FlashRateLimiter();
  const calmHeat = computeComboHeatState(0, false);
  const calmGlow = evaluateBoardBorderGlow({
    comboHeat: calmHeat,
    elapsedSec: 1.0,
    reducedMotion: false,
    flashLimiter: limiter,
    nowSec: 1.0,
  });
  assert.equal(calmGlow.active, false);
  assert.equal(calmGlow.opacity, 0);

  // Rapid combo tier-up pulses inside 1.0s window MUST be throttled after 3 flashes (WCAG 2.3.1)
  const feverHeat = computeComboHeatState(5, true);
  const p1 = computeBoardBorderGlowModulation({
    comboHeat: feverHeat,
    elapsedSec: 1.0,
    reducedMotion: false,
    flashLimiter: limiter,
    nowSec: 1.0,
    pulseRequested: true,
  });
  const p2 = computeBoardBorderGlowModulation({
    comboHeat: feverHeat,
    elapsedSec: 1.1,
    reducedMotion: false,
    flashLimiter: limiter,
    nowSec: 1.1,
    pulseRequested: true,
  });
  const p3 = computeBoardBorderGlowModulation({
    comboHeat: feverHeat,
    elapsedSec: 1.2,
    reducedMotion: false,
    flashLimiter: limiter,
    nowSec: 1.2,
    pulseRequested: true,
  });
  const p4 = computeBoardBorderGlowModulation({
    comboHeat: feverHeat,
    elapsedSec: 1.3,
    reducedMotion: false,
    flashLimiter: limiter,
    nowSec: 1.3,
    pulseRequested: true,
  });
  assert.equal(p1.flashMode, 'flash');
  assert.equal(p2.flashMode, 'flash');
  assert.equal(p3.flashMode, 'flash');
  assert.equal(p4.flashMode, 'suppressed', '4th combo border pulse within 1.0s must be suppressed');
  assert.ok(p4.opacity <= 0.62);

  // reducedMotion clamps board glow opacity & removes breathing oscillation completely
  const rmA = computeBoardBorderGlowModulation({
    comboHeat: feverHeat,
    elapsedSec: 2.0,
    reducedMotion: true,
    flashLimiter: limiter,
    nowSec: 2.0,
    pulseRequested: true,
  });
  const rmB = computeBoardBorderGlowModulation({
    comboHeat: feverHeat,
    elapsedSec: 2.45,
    reducedMotion: true,
    flashLimiter: limiter,
    nowSec: 2.45,
    pulseRequested: true,
  });
  assert.equal(rmA.flashMode, 'tint');
  assert.ok(rmA.opacity <= 0.30, 'reducedMotion board glow must stay gently capped <= 0.30');
  assert.equal(rmA.opacity, rmB.opacity, 'reducedMotion board glow must not oscillate over time');

  // Verify reducedMotion JuiceFlyEventQueue still completes & fires arrival cleanly
  const rmQueue = new JuiceFlyEventQueue();
  rmQueue.enqueue(
    {
      id: 'rm-coin',
      kind: 'coin',
      screenX: 300,
      screenY: 300,
      amount: 20,
      createdAt: 0,
    },
    true
  );
  const rmStep = rmQueue.step(200);
  assert.equal(rmStep.arrived.length, 1, 'reducedMotion must still fire HUD arrival callback');
  const rmDone = rmQueue.step(300);
  assert.equal(rmDone.completed.length, 1);
  assert.equal(rmQueue.getActiveCount(), 0);
}

function main(): void {
  testOverlappingHitStops();
  testTraumaDecayAtZeroTimeScale();
  testOvershootTweenRestSnap();
  testSceneSwitchMidEffectReset();
  testAccessibilityAndWcagFlashLimit();
  testLayeredBgmDuckingAndVoiceMapping();
  testMagnetHoverActivationAndReset();
  testParabolicDeliveryFlightAndCleanup();
  testComboHeatEscalationAndJuiceQueue();
  testComboGlowFlashThrottlingAndReducedMotion();
  console.log('✅ All game-feel, magnet anticipation, parabolic delivery, combo heat, WCAG flash & audio/voice invariants passed!');
}

main();
