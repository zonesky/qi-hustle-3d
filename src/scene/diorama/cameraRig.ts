import * as THREE from 'three';
import { FEEDBACK_TIERS, type FeedbackTier } from '../../data/uiTokens';
import type { ShakeSample } from './gameFeel';
import { STAGE_METRICS } from './stageBuilder';
import { BOARD_Z_OFFSET, CELL_STEP, type CameraFocusMode } from './types';

export interface BoardWorldBounds {
  leftX: number;
  rightX: number;
  topZ: number;
  bottomZ: number;
  y: number;
}

export interface CameraFramingResult {
  isPortrait: boolean;
  layoutChanged: boolean;
}

/**
 * Diorama camera rig aligned with `camera-systems` and `game-feel` skills:
 *  - Deterministic nested binary-search viewport framing for desktop, ultrawide, and portrait mobile
 *  - Frame-rate-independent exponential smoothing (`1 - Math.exp(-rate * dt)`)
 *  - Decaying trauma-squared screen shake (accessible under `prefers-reduced-motion`)
 */
export class DioramaCameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly baseCamPos = new THREE.Vector3(0, 10.5, 11.2);
  public readonly baseCamLookAt = new THREE.Vector3(0, 0.25, -0.75);
  public readonly targetCamPos = new THREE.Vector3(0, 10.5, 11.2);
  public readonly targetCamLookAt = new THREE.Vector3(0, 0.25, -0.75);

  private currentCamPos = new THREE.Vector3(0, 10.5, 11.2);
  private currentCamLookAt = new THREE.Vector3(0, 0.25, -0.75);
  private initialized = false;
  private isPortraitLayout = false;
  private lastViewportWidth = 1280;
  private focusMode: CameraFocusMode = 'default';
  private reducedMotion: boolean;
  private baseFov = 30.5;
  private appliedFovPunch = 0;

  private trauma = 0;
  private shakeTime = 0;
  private readonly traumaDecayRate = 2.1;
  private readonly maxShakeOffset = 0.085;

  constructor(camera: THREE.PerspectiveCamera, reducedMotion: boolean) {
    this.camera = camera;
    this.reducedMotion = reducedMotion;
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (reduced) {
      this.trauma = 0;
      if (this.appliedFovPunch !== 0) {
        this.appliedFovPunch = 0;
        this.camera.fov = this.baseFov;
        this.camera.updateProjectionMatrix();
      }
    }
  }

  public isPortrait(): boolean {
    return this.isPortraitLayout;
  }

  public getFocusMode(): CameraFocusMode {
    return this.focusMode;
  }

  public setFocusMode(mode: CameraFocusMode, immediate = false): boolean {
    if (mode === this.focusMode && !immediate) return false;
    this.focusMode = mode;
    this.applyFocusTarget(immediate);
    return true;
  }

  public addTrauma(amount: number): void {
    if (this.reducedMotion || amount <= 0) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  public triggerFeedback(tier: FeedbackTier): void {
    this.addTrauma(FEEDBACK_TIERS[tier].trauma * 0.45);
  }

  public computeBoardOuterBounds(rows: number, cols: number): BoardWorldBounds {
    const halfColsSpan = ((cols - 1) * CELL_STEP) / 2;
    const halfRowsSpan = ((rows - 1) * CELL_STEP) / 2;
    const outerHalfCell = (CELL_STEP + 0.32) / 2;
    return {
      leftX: -(halfColsSpan + outerHalfCell),
      rightX: halfColsSpan + outerHalfCell,
      topZ: BOARD_Z_OFFSET - (halfRowsSpan + outerHalfCell),
      bottomZ: BOARD_Z_OFFSET + (halfRowsSpan + outerHalfCell),
      y: 0.22,
    };
  }

  public updateFraming(
    viewportWidth: number,
    viewportHeight: number,
    rows: number,
    cols: number,
    fog: THREE.Fog | THREE.FogExp2 | null,
    immediate = false
  ): CameraFramingResult {
    const w = Math.max(1, viewportWidth);
    const h = Math.max(1, viewportHeight);
    const aspect = w / h;
    const isPortrait = aspect < 0.80;
    const layoutChanged =
      isPortrait !== this.isPortraitLayout || Math.abs(w - this.lastViewportWidth) > 1;
    this.isPortraitLayout = isPortrait;
    this.lastViewportWidth = w;

    this.camera.aspect = aspect;
    this.baseFov = isPortrait ? 24.0 : 30.5;
    this.camera.fov = this.baseFov;
    this.appliedFovPunch = 0;
    this.camera.updateProjectionMatrix();

    const bounds = this.computeBoardOuterBounds(rows, cols);
    // On portrait mobile (3D buildings hidden), center the 3D board cleanly inside the open vertical playfield
    // between the 2D Bobo+Order Counter (~220px from top) and the Hinoki Bottom Thumb Dock (~82px from bottom)
    // so there is zero awkward empty stone void on any phone aspect ratio (360x800, 390x844, 430x932).
    let targetBottomDvh = 3.0;
    if (isPortrait) {
      const topReservedPx = 222;
      const bottomReservedPx = 86;
      const openHeightPx = Math.max(260, h - topReservedPx - bottomReservedPx);
      const estBoardHeightPx = Math.min(w * 0.985 * Math.sin(THREE.MathUtils.degToRad(74.0)), openHeightPx);
      const extraSpacePx = Math.max(0, openHeightPx - estBoardHeightPx);
      // Slight ergonomic bias (45% bottom / 55% top of spare room) keeps board comfortable for one-handed thumb reach
      const desiredBottomPx = bottomReservedPx + extraSpacePx * 0.44;
      targetBottomDvh = THREE.MathUtils.clamp((desiredBottomPx / h) * 100, 12.0, 24.0);
    }
    let targetBoardVw = isPortrait
      ? 98.5
      : aspect > 1.82
      ? THREE.MathUtils.lerp(60.0, 58.2, THREE.MathUtils.clamp((aspect - 1.82) / 0.45, 0, 1))
      : 60.0;

    let pitchDeg: number;
    if (isPortrait) {
      // Dedicated clean top-down portrait merge-board framing (3D buildings hidden on portrait):
      // - 74° pitch + 24° telephoto FOV renders crisp near-square tiles (sin 74° = 0.961)
      // - 98.5vw board width maximizes tile touch area (~62px cells) and minimizes misclicks
      // - 13.5dvh bottom runway centers the board cleanly between the 2D Bobo+Order Counter and Bottom Thumb Dock
      pitchDeg = 74.0;
    } else if (aspect <= 1.78) {
      const tAspect = THREE.MathUtils.clamp((aspect - 1.0) / (1.78 - 1.0), 0, 1);
      pitchDeg = THREE.MathUtils.lerp(38.0, 33.4, tAspect);
    } else {
      const tWide = THREE.MathUtils.clamp((aspect - 1.78) / 0.52, 0, 1);
      pitchDeg = THREE.MathUtils.lerp(33.4, 27.2, tWide);
    }

    const lookY = isPortrait ? 0.36 : 0.45;
    const targetBottomNdcY = -1 + (targetBottomDvh / 100) * 2;

    const testCorners = [
      new THREE.Vector3(bounds.leftX, bounds.y, bounds.topZ),
      new THREE.Vector3(bounds.rightX, bounds.y, bounds.topZ),
      new THREE.Vector3(bounds.rightX, bounds.y, bounds.bottomZ),
      new THREE.Vector3(bounds.leftX, bounds.y, bounds.bottomZ),
      new THREE.Vector3(bounds.leftX, bounds.y, bounds.bottomZ - CELL_STEP),
      new THREE.Vector3(bounds.rightX, bounds.y, bounds.bottomZ - CELL_STEP),
    ];

    const projTmp = new THREE.Vector3();
    const roofCheckPt = new THREE.Vector3(0, STAGE_METRICS.roofTopY, -4.45);
    // Top center edge of the twilight sky backdrop in stageBuilder.ts (PlaneGeometry 38x22 at y=6.4, z=-11.4, rx=-0.10)
    const skyTopCheckPt = new THREE.Vector3(
      0,
      6.4 + 11.0 * Math.cos(0.10),
      -11.4 + 11.0 * Math.sin(0.10)
    );

    const solveForPitch = (pDeg: number, boardVw: number) => {
      const pRad = THREE.MathUtils.degToRad(pDeg);
      const tFrac = boardVw / 100;
      const measureBoardAt = (d: number, lz: number) => {
        this.camera.position.set(0, lookY + d * Math.sin(pRad), lz + d * Math.cos(pRad));
        this.camera.lookAt(0, lookY, lz);
        this.camera.updateMatrixWorld(true);
        this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        for (const pt of testCorners) {
          projTmp.copy(pt).project(this.camera);
          if (projTmp.x < minX) minX = projTmp.x;
          if (projTmp.x > maxX) maxX = projTmp.x;
          if (projTmp.y < minY) minY = projTmp.y;
        }
        return { widthFrac: (maxX - minX) / 2, minY };
      };

      let distLo = 5.5;
      let distHi = 45.0;
      let bDist = 14.0;
      let bLookZ = -0.5;

      for (let dIter = 0; dIter < 16; dIter++) {
        const midDist = (distLo + distHi) / 2;
        let lzLo = -10.0;
        let lzHi = 4.5;
        let curLz = 0.0;
        let curM = measureBoardAt(midDist, curLz);
        for (let zIter = 0; zIter < 14; zIter++) {
          curLz = (lzLo + lzHi) / 2;
          curM = measureBoardAt(midDist, curLz);
          if (curM.minY < targetBottomNdcY) {
            lzLo = curLz;
          } else {
            lzHi = curLz;
          }
        }
        bDist = midDist;
        bLookZ = curLz;
        if (curM.widthFrac > tFrac) {
          distLo = midDist;
        } else {
          distHi = midDist;
        }
      }

      this.camera.position.set(0, lookY + bDist * Math.sin(pRad), bLookZ + bDist * Math.cos(pRad));
      this.camera.lookAt(0, lookY, bLookZ);
      this.camera.updateMatrixWorld(true);
      this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
      const roofNdcY = projTmp.copy(roofCheckPt).project(this.camera).y;
      const skyTopNdcY = projTmp.copy(skyTopCheckPt).project(this.camera).y;
      return { bestDist: bDist, bestLookZ: bLookZ, pitchRad: pRad, roofNdcY, skyTopNdcY };
    };

    let solved = solveForPitch(pitchDeg, targetBoardVw);

    if (!isPortrait && solved.roofNdcY > 0.96) {
      for (let step = 0; step < 6 && solved.roofNdcY > 0.96; step++) {
        pitchDeg = Math.max(24.5, pitchDeg - 1.4);
        targetBoardVw = Math.max(58.0, targetBoardVw - 0.35);
        solved = solveForPitch(pitchDeg, targetBoardVw);
      }
    }

    const { bestDist, bestLookZ, pitchRad } = solved;
    this.baseCamPos.set(
      0,
      lookY + bestDist * Math.sin(pitchRad),
      bestLookZ + bestDist * Math.cos(pitchRad)
    );
    this.baseCamLookAt.set(0, lookY, bestLookZ);

    if (fog instanceof THREE.Fog) {
      const camDist = this.baseCamPos.distanceTo(this.baseCamLookAt);
      fog.near = camDist + 12;
      fog.far = camDist + 38;
    }

    this.applyFocusTarget(immediate);
    return { isPortrait, layoutChanged };
  }

  public applyFocusTarget(immediate: boolean): void {
    const mode = this.focusMode;
    if (mode === 'counter') {
      const lookTarget = this.isPortraitLayout
        ? new THREE.Vector3(-0.35, 1.25, -3.25)
        : new THREE.Vector3(-0.45, 1.28, -3.35);
      const offset = this.baseCamPos.clone().sub(this.baseCamLookAt).multiplyScalar(0.76);
      offset.y = Math.max(2.8, offset.y * 0.72);
      this.targetCamLookAt.copy(lookTarget);
      this.targetCamPos.copy(lookTarget).add(offset);
    } else if (mode === 'street') {
      const lookTarget = this.isPortraitLayout
        ? new THREE.Vector3(0.0, 2.15, -3.75)
        : new THREE.Vector3(0.0, 2.05, -3.85);
      const offset = this.baseCamPos.clone().sub(this.baseCamLookAt).multiplyScalar(0.92);
      offset.y = Math.max(2.6, offset.y * 0.62);
      this.targetCamLookAt.copy(lookTarget);
      this.targetCamPos.copy(lookTarget).add(offset);
    } else {
      this.targetCamPos.copy(this.baseCamPos);
      this.targetCamLookAt.copy(this.baseCamLookAt);
    }

    if (immediate) {
      this.snapImmediate();
    }
  }

  public snapImmediate(): void {
    this.currentCamPos.copy(this.targetCamPos);
    this.currentCamLookAt.copy(this.targetCamLookAt);
    this.camera.position.copy(this.targetCamPos);
    this.camera.lookAt(this.targetCamLookAt);
    this.camera.updateMatrixWorld();
    this.initialized = true;
  }

  /**
   * Advances camera exponential smoothing and applies trauma-squared shake,
   * optional roll, and brief FOV zoom punch on unscaled real time.
   * Returns true if the camera moved this frame (requiring 2D anchor re-projection).
   */
  public update(dt: number, externalShake?: ShakeSample): boolean {
    let moved = false;
    if (!this.initialized || this.reducedMotion) {
      if (
        !this.initialized ||
        this.currentCamPos.distanceToSquared(this.targetCamPos) > 1e-6 ||
        this.currentCamLookAt.distanceToSquared(this.targetCamLookAt) > 1e-6
      ) {
        this.currentCamPos.copy(this.targetCamPos);
        this.currentCamLookAt.copy(this.targetCamLookAt);
        moved = true;
      }
      this.initialized = true;
    } else {
      const posDistSq = this.currentCamPos.distanceToSquared(this.targetCamPos);
      const lookDistSq = this.currentCamLookAt.distanceToSquared(this.targetCamLookAt);
      if (posDistSq > 1e-6 || lookDistSq > 1e-6) {
        const alpha = 1 - Math.exp(-10.5 * dt);
        this.currentCamPos.lerp(this.targetCamPos, alpha);
        this.currentCamLookAt.lerp(this.targetCamLookAt, alpha);
        if (this.currentCamPos.distanceToSquared(this.targetCamPos) < 1e-5) {
          this.currentCamPos.copy(this.targetCamPos);
        }
        if (this.currentCamLookAt.distanceToSquared(this.targetCamLookAt) < 1e-5) {
          this.currentCamLookAt.copy(this.targetCamLookAt);
        }
        moved = true;
      }
    }

    let rollRad = 0;
    let fovPunch = 0;

    if (externalShake) {
      if (externalShake.active) {
        this.camera.position.set(
          this.currentCamPos.x + externalShake.offsetX,
          this.currentCamPos.y + externalShake.offsetY,
          this.currentCamPos.z
        );
        rollRad = externalShake.rollRad;
        fovPunch = externalShake.fovPunchDeg;
        moved = true;
      } else {
        this.camera.position.copy(this.currentCamPos);
      }
    } else if (this.trauma > 0.001 && !this.reducedMotion) {
      this.trauma = Math.max(0, this.trauma - this.traumaDecayRate * dt);
      const shake = this.trauma * this.trauma * this.maxShakeOffset;
      this.shakeTime += dt * 36.0;
      this.camera.position.set(
        this.currentCamPos.x + Math.sin(this.shakeTime * 1.7) * shake,
        this.currentCamPos.y + Math.sin(this.shakeTime * 2.3) * shake * 0.7,
        this.currentCamPos.z
      );
      moved = true;
    } else {
      this.trauma = 0;
      this.camera.position.copy(this.currentCamPos);
    }

    if (Math.abs(fovPunch - this.appliedFovPunch) > 1e-4) {
      this.appliedFovPunch = fovPunch;
      this.camera.fov = this.baseFov - fovPunch;
      this.camera.updateProjectionMatrix();
      moved = true;
    }

    this.camera.lookAt(this.currentCamLookAt);
    if (Math.abs(rollRad) > 1e-5) {
      this.camera.rotateZ(rollRad);
    }
    return moved;
  }
}
