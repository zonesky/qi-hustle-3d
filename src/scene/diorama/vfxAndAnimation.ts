import * as THREE from 'three';
import { ICE_TUNING } from '../../data';
import type { FeedbackTier } from '../../data/uiTokens';
import type { GridCoord } from '../../types/board';
import {
  evaluateOvershootPopScale,
  type FeedbackTriggerResult,
} from './gameFeel';
import type {
  CellVisualState,
  CustomerVisualState,
  DragTargetKind,
  ParticleBurst,
} from './types';

interface HitFlashRing {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxScale: number;
  peakOpacity: number;
}

interface IceSpreadCreepFx {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  age: number;
  duration: number;
}

export interface AnimationFrameContext {
  dt: number;
  elapsed: number;
  isFeverActive: boolean;
  lanternGroups: THREE.Group[];
  lanternLight: THREE.PointLight | null;
  boboGroup: THREE.Group | null;
  customerMeshes: Map<string, CustomerVisualState>;
  recycleLidPivot: THREE.Group | null;
  recycleGlowRing: THREE.Mesh | null;
  isDraggingOverRecycle: boolean;
  dustPoints: THREE.Points | null;
  cellVisuals: Map<string, CellVisualState>;
  isDraggingCell: boolean;
  hoveredCell: GridCoord | null;
  getDragTargetKind: (r: number, c: number) => DragTargetKind;
  boboBaseY: number;
}

export class DioramaVfxManager {
  private effectsGroup: THREE.Group;
  private reducedMotion: boolean;
  private onFeedback?: (tier: FeedbackTier) => FeedbackTriggerResult | void;
  private particleBursts: ParticleBurst[] = [];
  private iceSpreadFxList: IceSpreadCreepFx[] = [];
  private flashRings: HitFlashRing[] = [];
  private boboExcitedTimer = 0;
  private recycleLidOpenProgress = 0;

  constructor(
    effectsGroup: THREE.Group,
    reducedMotion: boolean,
    onFeedback?: (tier: FeedbackTier) => FeedbackTriggerResult | void
  ) {
    this.effectsGroup = effectsGroup;
    this.reducedMotion = reducedMotion;
    this.onFeedback = onFeedback;
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  public resetRecycleLid(): void {
    this.recycleLidOpenProgress = 0;
  }

  private spawnImpactRing(
    origin: THREE.Vector3,
    colorHex: number,
    flashMode: 'none' | 'flash' | 'tint' | 'suppressed',
    maxScale = 1.45
  ): void {
    if (flashMode === 'none' || flashMode === 'suppressed') return;
    const isGentleTint = flashMode === 'tint' || this.reducedMotion;
    const geo = new THREE.RingGeometry(0.18, 0.42, 24);
    const mat = new THREE.MeshBasicMaterial({
      color: isGentleTint ? 0xf6c56d : colorHex,
      transparent: true,
      opacity: isGentleTint ? 0.34 : 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(origin.x, origin.y + 0.06, origin.z);
    mesh.scale.setScalar(0.35);
    this.effectsGroup.add(mesh);
    this.flashRings.push({
      mesh,
      age: 0,
      duration: isGentleTint ? 0.28 : 0.22,
      maxScale,
      peakOpacity: isGentleTint ? 0.34 : 0.72,
    });
  }

  public triggerOrderDeliveryFx(customerAnchor: THREE.Vector3 | null): void {
    const res = this.onFeedback?.('medium');
    const count = res?.particleCount ?? 22;
    if (customerAnchor) {
      const origin = customerAnchor.clone().add(new THREE.Vector3(0, -0.35, 0.2));
      this.spawnBurst(origin, 0xff8c5a, Math.max(14, count));
      this.spawnImpactRing(origin, 0xfff0c2, res?.flashMode ?? 'tint', 1.75);
    }
    this.boboExcitedTimer = 1.25;
  }

  public triggerMergeFx(cellVis: CellVisualState | null, tier: FeedbackTier = 'small'): void {
    const res = this.onFeedback?.(tier);
    const count =
      tier === 'large'
        ? Math.max(24, res?.particleCount ?? 24)
        : tier === 'medium'
          ? Math.max(16, res?.particleCount ?? 14)
          : Math.max(10, res?.particleCount ?? 8);
    if (cellVis) {
      const colorHex = tier === 'large' ? 0xffb347 : tier === 'medium' ? 0xffe478 : 0xffe066;
      this.spawnBurst(cellVis.worldPos.clone().add(new THREE.Vector3(0, 0.35, 0)), colorHex, count);
      cellVis.bouncePhase = 1.0;
      if (tier !== 'small') {
        this.spawnImpactRing(
          cellVis.worldPos,
          tier === 'large' ? 0xfff5d6 : 0xffe082,
          res?.flashMode ?? 'tint',
          tier === 'large' ? 1.85 : 1.35
        );
      }
    }
  }

  public triggerFeverStartFx(origin: THREE.Vector3): void {
    const res = this.onFeedback?.('large');
    this.spawnBurst(origin.clone().add(new THREE.Vector3(0, 0.55, 0)), 0xffc84a, 30);
    this.spawnImpactRing(origin, 0xffd25a, res?.flashMode ?? 'tint', 2.4);
    this.boboExcitedTimer = 1.8;
  }

  public dispose(): void {
    for (const fx of this.iceSpreadFxList) {
      this.effectsGroup.remove(fx.mesh);
      fx.mesh.geometry.dispose();
      (fx.mesh.material as THREE.Material).dispose();
    }
    this.iceSpreadFxList = [];
    for (const ring of this.flashRings) {
      this.effectsGroup.remove(ring.mesh);
      ring.mesh.geometry.dispose();
      (ring.mesh.material as THREE.Material).dispose();
    }
    this.flashRings = [];
    for (const b of this.particleBursts) {
      this.effectsGroup.remove(b.points);
      b.points.geometry.dispose();
      (b.points.material as THREE.Material).dispose();
    }
    this.particleBursts = [];
  }

  public triggerIceSpreadFx(
    events: ReadonlyArray<{ from: GridCoord; to: GridCoord }>,
    cellVisuals: Map<string, CellVisualState>,
    durationSec: number
  ): void {
    const safeDuration = Math.max(0.18, durationSec);
    for (const ev of events) {
      const fromVis = cellVisuals.get(`${ev.from.row},${ev.from.col}`);
      const toVis = cellVisuals.get(`${ev.to.row},${ev.to.col}`);
      if (!fromVis || !toVis) continue;

      if (!this.reducedMotion) {
        toVis.iceSpreadGrowPhase = 1.0;
      }

      const fromPos = fromVis.worldPos.clone().add(new THREE.Vector3(0, 0.045, 0));
      const toPos = toVis.worldPos.clone().add(new THREE.Vector3(0, 0.045, 0));
      const dist = Math.max(0.1, fromPos.distanceTo(toPos));

      const geo = new THREE.PlaneGeometry(0.28, dist);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xaee8ff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      const dx = toPos.x - fromPos.x;
      const dz = toPos.z - fromPos.z;
      mesh.rotation.z = -Math.atan2(dx, dz);
      mesh.position.copy(fromPos);
      mesh.scale.set(1, 0.05, 1);
      this.effectsGroup.add(mesh);

      this.iceSpreadFxList.push({
        mesh,
        from: fromPos,
        to: toPos,
        age: 0,
        duration: safeDuration,
      });

      this.spawnBurst(toPos.clone().add(new THREE.Vector3(0, 0.12, 0)), 0xaee8ff, 14);
    }
  }

  public spawnBurst(origin: THREE.Vector3, colorHex: number, count: number): void {
    if (this.reducedMotion) return;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = origin.x;
      positions[i * 3 + 1] = origin.y;
      positions[i * 3 + 2] = origin.z;
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 1.4 + Math.random() * 1.8;
      velocities[i * 3] = Math.cos(angle) * speed;
      velocities[i * 3 + 1] = 2.0 + Math.random() * 2.2;
      velocities[i * 3 + 2] = Math.sin(angle) * speed;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: colorHex,
      size: 0.18,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    this.effectsGroup.add(points);
    this.particleBursts.push({ points, velocities, age: 0, maxAge: 0.68 });
  }

  public updateFrame(ctx: AnimationFrameContext): void {
    const {
      dt,
      elapsed,
      isFeverActive,
      lanternGroups,
      lanternLight,
      boboGroup,
      customerMeshes,
      recycleLidPivot,
      recycleGlowRing,
      isDraggingOverRecycle,
      dustPoints,
      cellVisuals,
      isDraggingCell,
      hoveredCell,
      getDragTargetKind,
      boboBaseY,
    } = ctx;

    // Lantern gentle sway & warm light flicker
    if (!this.reducedMotion) {
      lanternGroups.forEach((l, idx) => {
        l.rotation.z = Math.sin(elapsed * 1.4 + idx * 1.8) * 0.06;
      });
      if (lanternLight) {
        lanternLight.intensity =
          (isFeverActive ? 3.2 : 2.3) + Math.sin(elapsed * 4.5) * 0.14;
      }
    }

    // Bobo breathing & Fever/delivery excitement
    if (boboGroup && !this.reducedMotion) {
      if (this.boboExcitedTimer > 0) {
        this.boboExcitedTimer = Math.max(0, this.boboExcitedTimer - dt);
      }
      const excited = isFeverActive || this.boboExcitedTimer > 0;
      const freq = excited ? 8.5 : 2.3;
      const amp = excited ? 0.12 : 0.03;
      const sY = 1 + Math.sin(elapsed * freq) * amp;
      const sX = 1 - Math.sin(elapsed * freq) * (amp * 0.6);
      boboGroup.scale.set(sX, sY, 1);
      boboGroup.position.y = boboBaseY + (excited ? Math.abs(Math.sin(elapsed * freq)) * 0.14 : 0);
    }

    // Customer standees: feet-planted bottom-pivot squash-and-stretch breathing & ready sway (zero vertical float)
    if (!this.reducedMotion) {
      let cIdx = 0;
      customerMeshes.forEach((cust) => {
        const phase = elapsed * (cust.ready ? 5.2 : 2.0) + cIdx * 1.3;
        const target = cust.bodyGroup ?? cust.group;
        if (cust.ready) {
          const sY = 1 + Math.sin(phase) * 0.035;
          const sX = 1 / Math.sqrt(sY);
          target.scale.set(sX, sY, 1);
          target.rotation.z = Math.sin(phase * 0.5) * 0.035;
        } else {
          const sY = 1 + Math.sin(phase) * 0.018;
          const sX = 1 / Math.sqrt(sY);
          target.scale.set(sX, sY, 1);
          target.rotation.z = 0;
        }
        cust.group.position.y = 0.0;
        cIdx++;
      });
    }

    // Recycle bucket gentle hover tilt & warm floor glow animation
    if (recycleLidPivot) {
      const openTarget = isDraggingOverRecycle ? 1 : 0;
      if (this.reducedMotion) {
        this.recycleLidOpenProgress = openTarget;
      } else {
        this.recycleLidOpenProgress +=
          (openTarget - this.recycleLidOpenProgress) * Math.min(1, dt * 14);
      }
      recycleLidPivot.rotation.z = Math.sin(elapsed * 10) * 0.08 * this.recycleLidOpenProgress;
      recycleLidPivot.position.y = 0.055 + 0.09 * this.recycleLidOpenProgress;
    }
    if (recycleGlowRing) {
      const gMat = recycleGlowRing.material as THREE.MeshBasicMaterial;
      const glowTarget = isDraggingOverRecycle ? 0.68 : 0;
      if (this.reducedMotion) {
        gMat.opacity = glowTarget;
      } else {
        gMat.opacity += (glowTarget - gMat.opacity) * Math.min(1, dt * 14);
      }
      const pulse =
        isDraggingOverRecycle && !this.reducedMotion
          ? 1.04 + Math.sin(elapsed * 7) * 0.05
          : 1.0;
      recycleGlowRing.scale.setScalar(pulse);
    }

    // Dust motes drift
    if (dustPoints && !this.reducedMotion) {
      dustPoints.rotation.y = Math.sin(elapsed * 0.08) * 0.06;
    }

    // Cell squash-and-stretch bounce, merge-target preview bob, and ice warning/spread animations
    cellVisuals.forEach((vis, key) => {
      const [rStr, cStr] = key.split(',');
      const rowNum = Number(rStr);
      const colNum = Number(cStr);

      if (vis.itemGroup) {
        const isMergeTarget =
          isDraggingCell &&
          hoveredCell?.row === rowNum &&
          hoveredCell?.col === colNum &&
          getDragTargetKind(rowNum, colNum) === 'merge';

        if (vis.bouncePhase > 0) {
          const popDuration = 0.22;
          vis.bouncePhase = Math.max(0, vis.bouncePhase - dt / popDuration);
          const elapsedPop = (1 - vis.bouncePhase) * popDuration;
          const pop = evaluateOvershootPopScale(elapsedPop, popDuration, 1.24, 0.78);
          vis.itemGroup.scale.set(pop.x, pop.y, pop.z);
          vis.itemGroup.position.y = 0.025 + Math.sin(vis.bouncePhase * Math.PI) * 0.06;
        } else if (isMergeTarget && !this.reducedMotion) {
          const bob = Math.abs(Math.sin(elapsed * 8.0)) * 0.07;
          vis.itemGroup.position.y = 0.025 + bob;
          vis.itemGroup.scale.set(1.06, 1.06, 1);
        } else {
          vis.itemGroup.scale.set(1, 1, 1);
          vis.itemGroup.position.y = 0.025;
        }
      }

      if (vis.obstacleGroup) {
        if (vis.iceSpreadGrowPhase > 0) {
          vis.iceSpreadGrowPhase = Math.max(0, vis.iceSpreadGrowPhase - dt / (ICE_TUNING.spreadAnimDurationMs / 1000));
          const progress = 1 - vis.iceSpreadGrowPhase;
          const eased = 1 - Math.pow(1 - progress, 3);
          const scale = 0.15 + 0.85 * eased;
          vis.obstacleGroup.scale.set(scale, scale, scale);
        } else {
          vis.obstacleGroup.scale.set(1, 1, 1);
        }

        const isIceWarning =
          vis.iceCountdown !== null && vis.iceCountdown <= ICE_TUNING.iceWarningSteps;
        if (isIceWarning && !this.reducedMotion) {
          const jitterPhase = elapsed * 26 + rowNum * 1.9 + colNum * 2.7;
          const amp = vis.iceCountdown === 1 ? 0.03 : 0.02;
          vis.obstacleGroup.position.x = Math.sin(jitterPhase) * amp;
        } else {
          vis.obstacleGroup.position.x = 0;
        }
      }

      if (vis.highlightRing) {
        const isBlockedHover =
          isDraggingCell &&
          hoveredCell?.row === rowNum &&
          hoveredCell?.col === colNum &&
          getDragTargetKind(rowNum, colNum) === 'blocked';
        if (isBlockedHover && !this.reducedMotion) {
          const pulse = 0.5 + 0.5 * Math.sin(elapsed * 12.0);
          const rMat = vis.highlightRing.material as THREE.MeshBasicMaterial;
          rMat.opacity = 0.55 + 0.45 * pulse;
          vis.highlightRing.scale.setScalar(0.95 + 0.11 * pulse);
        } else {
          vis.highlightRing.scale.setScalar(1);
        }
      }

      if (vis.iceWarningRing) {
        const ringMat = vis.iceWarningRing.material as THREE.MeshBasicMaterial;
        if (this.reducedMotion) {
          ringMat.opacity = 0.72;
          vis.iceWarningRing.scale.setScalar(1);
        } else {
          const pulseFreq = vis.iceCountdown === 1 ? 10.5 : 7.0;
          const wave = 0.5 + 0.5 * Math.sin(elapsed * pulseFreq);
          ringMat.opacity = 0.35 + 0.55 * wave;
          vis.iceWarningRing.scale.setScalar(0.98 + 0.05 * wave);
        }
      }
    });

    // Creeping frost ribbons during ice spread animation
    for (let i = this.iceSpreadFxList.length - 1; i >= 0; i--) {
      const fx = this.iceSpreadFxList[i];
      fx.age += dt;
      if (fx.age >= fx.duration) {
        this.effectsGroup.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        (fx.mesh.material as THREE.Material).dispose();
        this.iceSpreadFxList.splice(i, 1);
        continue;
      }
      const t = Math.min(1, fx.age / fx.duration);
      const growT = Math.min(1, t / 0.65);
      const easedGrow = 1 - Math.pow(1 - growT, 2);
      const mid = fx.from.clone().lerp(fx.to, easedGrow * 0.5);
      fx.mesh.position.copy(mid);
      fx.mesh.scale.set(1 + (1 - growT) * 0.2, Math.max(0.05, easedGrow), 1);
      const fadeOut = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1;
      (fx.mesh.material as THREE.MeshBasicMaterial).opacity = 0.88 * fadeOut;
    }

    // Impact flash / warm tint rings (WCAG 2.3.1 compliant)
    for (let i = this.flashRings.length - 1; i >= 0; i--) {
      const ring = this.flashRings[i];
      ring.age += dt;
      if (ring.age >= ring.duration) {
        this.effectsGroup.remove(ring.mesh);
        ring.mesh.geometry.dispose();
        (ring.mesh.material as THREE.Material).dispose();
        this.flashRings.splice(i, 1);
        continue;
      }
      const t = Math.min(1, ring.age / ring.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      ring.mesh.scale.setScalar(0.35 + (ring.maxScale - 0.35) * eased);
      (ring.mesh.material as THREE.MeshBasicMaterial).opacity = ring.peakOpacity * (1 - t);
    }

    // Particle bursts
    for (let i = this.particleBursts.length - 1; i >= 0; i--) {
      const b = this.particleBursts[i];
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.effectsGroup.remove(b.points);
        b.points.geometry.dispose();
        (b.points.material as THREE.Material).dispose();
        this.particleBursts.splice(i, 1);
        continue;
      }
      const posAttr = b.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let p = 0; p < arr.length; p += 3) {
        arr[p] += b.velocities[p] * dt;
        arr[p + 1] += b.velocities[p + 1] * dt;
        arr[p + 2] += b.velocities[p + 2] * dt;
        b.velocities[p + 1] -= 6.5 * dt;
      }
      posAttr.needsUpdate = true;
      (b.points.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - b.age / b.maxAge);
    }
  }
}
