import * as THREE from 'three';
import type { GridCoord } from '../../types/board';
import type {
  CellVisualState,
  CustomerVisualState,
  DragTargetKind,
  ParticleBurst,
} from './types';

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
}

export class DioramaVfxManager {
  private effectsGroup: THREE.Group;
  private reducedMotion: boolean;
  private particleBursts: ParticleBurst[] = [];
  private shakeIntensity = 0;
  private boboExcitedTimer = 0;
  private recycleLidOpenProgress = 0;

  constructor(effectsGroup: THREE.Group, reducedMotion: boolean) {
    this.effectsGroup = effectsGroup;
    this.reducedMotion = reducedMotion;
  }

  public resetRecycleLid(): void {
    this.recycleLidOpenProgress = 0;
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
      boboGroup.position.y = 0.0 + (excited ? Math.abs(Math.sin(elapsed * freq)) * 0.16 : 0);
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

    // Trash can flip-top lid & warm floor glow animation
    if (recycleLidPivot) {
      const openTarget = isDraggingOverRecycle ? 1 : 0;
      if (this.reducedMotion) {
        this.recycleLidOpenProgress = openTarget;
      } else {
        this.recycleLidOpenProgress +=
          (openTarget - this.recycleLidOpenProgress) * Math.min(1, dt * 14);
      }
      recycleLidPivot.rotation.x = -0.78 * this.recycleLidOpenProgress;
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

    // Cell squash-and-stretch bounce & merge-target preview bob
    cellVisuals.forEach((vis, key) => {
      if (!vis.itemGroup) return;
      const [rStr, cStr] = key.split(',');
      const isMergeTarget =
        isDraggingCell &&
        hoveredCell?.row === Number(rStr) &&
        hoveredCell?.col === Number(cStr) &&
        getDragTargetKind(Number(rStr), Number(cStr)) === 'merge';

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
    });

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

    // Camera micro-shake
    let anchorsDirty = false;
    const isShaking = this.shakeIntensity > 0.001 && !this.reducedMotion;
    if (isShaking) {
      camera.position.set(
        baseCamPos.x + (Math.random() - 0.5) * this.shakeIntensity,
        baseCamPos.y + (Math.random() - 0.5) * this.shakeIntensity,
        baseCamPos.z
      );
      this.shakeIntensity *= Math.pow(0.08, dt);
      anchorsDirty = true;
    } else {
      camera.position.copy(baseCamPos);
    }
    camera.lookAt(baseCamLookAt);

    return { anchorsDirty };
  }
}
