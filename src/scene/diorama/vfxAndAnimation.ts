import * as THREE from 'three';
import { ICE_TUNING } from '../../data';
import type { GridCoord } from '../../types/board';
import type {
  CellVisualState,
  CustomerVisualState,
  DragTargetKind,
  ParticleBurst,
} from './types';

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
  camera: THREE.PerspectiveCamera;
  baseCamPos: THREE.Vector3;
  baseCamLookAt: THREE.Vector3;
  targetCamPos: THREE.Vector3;
  targetCamLookAt: THREE.Vector3;
  boboBaseY: number;
}

export class DioramaVfxManager {
  private effectsGroup: THREE.Group;
  private reducedMotion: boolean;
  private particleBursts: ParticleBurst[] = [];
  private iceSpreadFxList: IceSpreadCreepFx[] = [];
  private shakeIntensity = 0;
  private boboExcitedTimer = 0;
  private recycleLidOpenProgress = 0;
  private currentCamPos = new THREE.Vector3();
  private currentCamLookAt = new THREE.Vector3();
  private camStartPos = new THREE.Vector3();
  private camStartLookAt = new THREE.Vector3();
  private lastTargetPos = new THREE.Vector3();
  private lastTargetLookAt = new THREE.Vector3();
  private camLerpElapsed = 1;
  private camLerpDuration = 0.45;
  private camInitialized = false;

  constructor(effectsGroup: THREE.Group, reducedMotion: boolean) {
    this.effectsGroup = effectsGroup;
    this.reducedMotion = reducedMotion;
  }

  public resetRecycleLid(): void {
    this.recycleLidOpenProgress = 0;
  }

  public snapCameraImmediate(pos: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.currentCamPos.copy(pos);
    this.currentCamLookAt.copy(lookAt);
    this.camStartPos.copy(pos);
    this.camStartLookAt.copy(lookAt);
    this.lastTargetPos.copy(pos);
    this.lastTargetLookAt.copy(lookAt);
    this.camLerpElapsed = this.camLerpDuration;
    this.camInitialized = true;
  }

  public triggerOrderDeliveryFx(customerAnchor: THREE.Vector3 | null): void {
    if (customerAnchor) {
      this.spawnBurst(customerAnchor.clone().add(new THREE.Vector3(0, -0.35, 0.2)), 0xff8c5a, 24);
    }
    this.boboExcitedTimer = 1.1;
    if (!this.reducedMotion) {
      this.shakeIntensity = Math.min(0.09, this.shakeIntensity + 0.045);
    }
  }

  public triggerMergeFx(cellVis: CellVisualState | null): void {
    if (cellVis) {
      this.spawnBurst(cellVis.worldPos.clone().add(new THREE.Vector3(0, 0.35, 0)), 0xffe066, 16);
      cellVis.bouncePhase = 1.0;
    }
    if (!this.reducedMotion) {
      this.shakeIntensity = Math.min(0.08, this.shakeIntensity + 0.035);
    }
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

  public updateFrame(ctx: AnimationFrameContext): { anchorsDirty: boolean } {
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
      camera,
      baseCamPos,
      baseCamLookAt,
      targetCamPos,
      targetCamLookAt,
      boboBaseY,
    } = ctx;
    void baseCamPos;
    void baseCamLookAt;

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

    // Customer standees subtle breathing / ready bounce
    if (!this.reducedMotion) {
      let cIdx = 0;
      customerMeshes.forEach((cust) => {
        const phase = elapsed * (cust.ready ? 5.2 : 2.0) + cIdx * 1.3;
        const lift = cust.ready ? Math.abs(Math.sin(phase)) * 0.09 : Math.sin(phase) * 0.015;
        cust.group.position.y = 0.01 + lift;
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
          vis.bouncePhase = Math.max(0, vis.bouncePhase - dt * 3.8);
          const s = 1 + Math.sin(vis.bouncePhase * Math.PI) * 0.24;
          vis.itemGroup.scale.set(1 / Math.sqrt(s), s, 1);
          vis.itemGroup.position.y = 0.025;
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

    // Smooth camera focus transition (<= 600ms cubic ease-out) + micro-shake
    let anchorsDirty = false;
    if (!this.camInitialized) {
      this.currentCamPos.copy(targetCamPos);
      this.currentCamLookAt.copy(targetCamLookAt);
      this.lastTargetPos.copy(targetCamPos);
      this.lastTargetLookAt.copy(targetCamLookAt);
      this.camLerpElapsed = this.camLerpDuration;
      this.camInitialized = true;
    } else if (
      this.lastTargetPos.distanceToSquared(targetCamPos) > 1e-6 ||
      this.lastTargetLookAt.distanceToSquared(targetCamLookAt) > 1e-6
    ) {
      this.camStartPos.copy(this.currentCamPos);
      this.camStartLookAt.copy(this.currentCamLookAt);
      this.lastTargetPos.copy(targetCamPos);
      this.lastTargetLookAt.copy(targetCamLookAt);
      this.camLerpElapsed = this.reducedMotion ? this.camLerpDuration : 0;
    }

    if (this.camLerpElapsed < this.camLerpDuration) {
      this.camLerpElapsed = Math.min(this.camLerpDuration, this.camLerpElapsed + dt);
      const t = this.camLerpElapsed / this.camLerpDuration;
      const eased = 1 - Math.pow(1 - t, 3);
      this.currentCamPos.lerpVectors(this.camStartPos, targetCamPos, eased);
      this.currentCamLookAt.lerpVectors(this.camStartLookAt, targetCamLookAt, eased);
      anchorsDirty = true;
    } else {
      this.currentCamPos.copy(targetCamPos);
      this.currentCamLookAt.copy(targetCamLookAt);
    }

    const isShaking = this.shakeIntensity > 0.001 && !this.reducedMotion;
    if (isShaking) {
      camera.position.set(
        this.currentCamPos.x + (Math.random() - 0.5) * this.shakeIntensity,
        this.currentCamPos.y + (Math.random() - 0.5) * this.shakeIntensity,
        this.currentCamPos.z
      );
      this.shakeIntensity *= Math.pow(0.08, dt);
      anchorsDirty = true;
    } else {
      camera.position.copy(this.currentCamPos);
    }
    camera.lookAt(this.currentCamLookAt);

    return { anchorsDirty };
  }
}
