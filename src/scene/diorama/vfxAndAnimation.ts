import * as THREE from 'three';
import { ICE_TUNING } from '../../data';
import type { FeedbackTier } from '../../data/uiTokens';
import type { GridCoord } from '../../types/board';
import { DisposalRegistry } from '../core/disposalRegistry';
import { createDieCutPapercraftMesh, disposeObject3D } from '../papercraftFactory';
import {
  FlashRateLimiter,
  OrderDeliveryFlightQueue,
  evaluateBoardBorderGlow,
  evaluateComboHeatVisuals,
  evaluateMagnetAnticipationPose,
  evaluateOvershootPopScale,
  type ComboHeatBoardGlowSample,
  type FeedbackTriggerResult,
} from './gameFeel';
import {
  BOARD_Z_OFFSET,
  CELL_STEP,
  type CellVisualState,
  type ComboHeatState,
  type CustomerVisualState,
  type DragMagnetPreview,
  type DragTargetKind,
  type JuiceFlyEvent,
  type OrderDeliveryFlightEvent,
  type ParticleBurst,
  type ScreenAnchor,
  type WorldPoint3D,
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

interface FloatingAromaBurst {
  points: THREE.Points;
  velocities: Float32Array;
  age: number;
  maxAge: number;
  buoyancy: number;
}

export interface OrderDeliveryFlightLaunchOptions {
  projectToScreen?: (worldPos: THREE.Vector3) => ScreenAnchor;
  onJuiceFlyEvent?: (event: JuiceFlyEvent) => void;
  rewardAmount?: number;
  rewardKind?: 'coin' | 'spirit_stone';
  bonusGold?: number;
  comboHeat?: ComboHeatState | null;
  artifactLabel?: string;
  arcHeight?: number;
}

interface ActiveCupFlightVisual {
  event: OrderDeliveryFlightEvent;
  mesh: THREE.Group;
  options: OrderDeliveryFlightLaunchOptions;
  trailAccumSec: number;
}

export interface DioramaVfxJuiceHooks {
  onJuiceFlyEvent?: (event: JuiceFlyEvent) => void;
  projectToScreen?: (worldPos: THREE.Vector3) => ScreenAnchor;
}

export interface BoardBorderGlowBounds {
  width: number;
  depth: number;
  centerZ?: number;
}

export interface ComboBoardBorderGlowParams {
  comboHeat: ComboHeatState;
  elapsedSec: number;
  boardBounds?: BoardBorderGlowBounds | null;
  flashLimiter?: FlashRateLimiter | null;
  nowSec?: number;
  pulseRequested?: boolean;
}

/**
 * Pure helper to modulate subtle golden board-border glow intensity across
 * Combo 2 -> 3 -> 4 -> 5 -> Fever, strictly bounded by FlashRateLimiter & reducedMotion.
 */
export function computeBoardBorderGlowModulation(params: {
  comboHeat: ComboHeatState;
  elapsedSec: number;
  reducedMotion: boolean;
  flashLimiter?: FlashRateLimiter | null;
  nowSec?: number;
  pulseRequested?: boolean;
}): ComboHeatBoardGlowSample {
  return evaluateBoardBorderGlow(params);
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
  dragMagnetPreview?: DragMagnetPreview | null;
  dragPointerWorld?: WorldPoint3D | null;
  comboHeat?: ComboHeatState | null;
  boardBounds?: BoardBorderGlowBounds | null;
  flashLimiter?: FlashRateLimiter | null;
  nowSec?: number;
}

export class DioramaVfxManager {
  private effectsGroup: THREE.Group;
  private reducedMotion: boolean;
  private onFeedback?: (tier: FeedbackTier) => FeedbackTriggerResult | void;
  private juiceHooks: DioramaVfxJuiceHooks = {};
  private disposals = new DisposalRegistry();
  private particleBursts: ParticleBurst[] = [];
  private aromaBursts: FloatingAromaBurst[] = [];
  private iceSpreadFxList: IceSpreadCreepFx[] = [];
  private flashRings: HitFlashRing[] = [];
  private deliveryFlightQueue = new OrderDeliveryFlightQueue();
  private activeCupFlights = new Map<string, ActiveCupFlightVisual>();
  private customerJoyTimers = new Map<string, number>();
  private boardBorderGlowGroup: THREE.Group | null = null;
  private boardBorderGlowMat: THREE.MeshBasicMaterial | null = null;
  private boardBorderGlowSig = '';
  private lastComboGlowTier = 0;
  private juiceEventSeq = 0;
  private boboExcitedTimer = 0;
  private recycleLidOpenProgress = 0;

  constructor(
    effectsGroup: THREE.Group,
    reducedMotion: boolean,
    onFeedback?: (tier: FeedbackTier) => FeedbackTriggerResult | void,
    juiceHooks?: DioramaVfxJuiceHooks
  ) {
    this.effectsGroup = effectsGroup;
    this.reducedMotion = reducedMotion;
    this.onFeedback = onFeedback;
    if (juiceHooks) {
      this.juiceHooks = { ...juiceHooks };
    }
  }

  public setJuiceHooks(hooks: DioramaVfxJuiceHooks): void {
    this.juiceHooks = { ...this.juiceHooks, ...hooks };
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  public resetRecycleLid(): void {
    this.recycleLidOpenProgress = 0;
  }

  public getActiveDeliveryFlightCount(): number {
    return this.deliveryFlightQueue.getActiveCount();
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

  public triggerOrderDeliveryFx(
    customerAnchor: THREE.Vector3 | null,
    orderId?: string
  ): void {
    const res = this.onFeedback?.('medium');
    const count = res?.particleCount ?? 22;
    if (orderId) {
      this.customerJoyTimers.set(orderId, 0.56);
    }
    if (customerAnchor) {
      const origin = customerAnchor.clone().add(new THREE.Vector3(0, -0.35, 0.2));
      this.spawnWarmHeartAromaBurst(origin, Math.max(12, Math.round(count * 0.75)));
      this.spawnImpactRing(origin, 0xfff0c2, res?.flashMode ?? 'tint', 1.75);
    }
    this.boboExcitedTimer = 1.25;
  }

  /**
   * Launches a 3D parabolic drink standee flight from its board cell to the customer's hands.
   * On landing: disposes the flying standee, triggers customer joyful bounce + warm heart &
   * tea-aroma particle bursts, and emits projected `JuiceFlyEvent`s via `onJuiceFlyEvent`.
   */
  public launchOrderDeliveryFlight(
    event: OrderDeliveryFlightEvent,
    options: OrderDeliveryFlightLaunchOptions = {}
  ): void {
    // Clean up duplicate flight ID if re-triggered
    const existing = this.activeCupFlights.get(event.id);
    if (existing) {
      this.effectsGroup.remove(existing.mesh);
      disposeObject3D(existing.mesh);
      this.activeCupFlights.delete(event.id);
    }

    let cupMesh: THREE.Group;
    if (typeof document !== 'undefined') {
      cupMesh = createDieCutPapercraftMesh({
        assetKey: event.itemVisual.assetKey,
        width: 0.64,
        height: 0.64,
        tiltX: -0.24,
        label: event.itemVisual.label,
        contactShadow: false,
        castShadow: false,
      });
    } else {
      cupMesh = new THREE.Group();
      const proxyMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.64, 0.64),
        new THREE.MeshBasicMaterial({ color: 0xf4c453, transparent: true, opacity: 0.95 })
      );
      cupMesh.add(proxyMesh);
    }
    cupMesh.position.set(event.fromWorld.x, event.fromWorld.y, event.fromWorld.z);
    this.effectsGroup.add(cupMesh);

    this.activeCupFlights.set(event.id, {
      event,
      mesh: cupMesh,
      options,
      trailAccumSec: 0,
    });
    this.deliveryFlightQueue.launch(event, {
      arcHeight: options.arcHeight,
      reducedMotion: this.reducedMotion,
    });
  }

  private handleDeliveryFlightLanded(event: OrderDeliveryFlightEvent): void {
    const visual = this.activeCupFlights.get(event.id);
    if (visual) {
      this.effectsGroup.remove(visual.mesh);
      disposeObject3D(visual.mesh);
      this.activeCupFlights.delete(event.id);
    }

    // 1. Trigger customer joyful bounce & Bobo celebration
    this.customerJoyTimers.set(event.orderId, 0.58);
    this.boboExcitedTimer = Math.max(this.boboExcitedTimer, 1.3);

    // 2. Warm heart + golden tea-aroma particle burst & WCAG-safe impact ring
    const res = this.onFeedback?.('medium');
    const landingPos = new THREE.Vector3(event.toWorld.x, event.toWorld.y, event.toWorld.z);
    const count = Math.max(12, res?.particleCount ?? 14);
    this.spawnWarmHeartAromaBurst(landingPos, count);
    this.spawnImpactRing(landingPos, 0xf4c453, res?.flashMode ?? 'tint', 1.65);

    // 3. Project landing world coordinate to screen and emit JuiceFlyEvents
    const emit = visual?.options.onJuiceFlyEvent ?? this.juiceHooks.onJuiceFlyEvent;
    if (!emit) return;

    const project = visual?.options.projectToScreen ?? this.juiceHooks.projectToScreen;
    const projected: ScreenAnchor | null = project
      ? project(landingPos)
      : event.toScreen ?? event.fromScreen ?? null;

    if (!projected) return;
    const screenX = projected.x;
    const screenY = projected.y;
    const nowMs = Date.now();
    const comboHeat = visual?.options.comboHeat ?? null;
    const rewardKind = visual?.options.rewardKind ?? 'spirit_stone';
    const rewardAmount = visual?.options.rewardAmount;

    this.juiceEventSeq += 1;
    emit({
      id: `juice-${rewardKind}-${nowMs}-${this.juiceEventSeq}`,
      kind: rewardKind,
      screenX,
      screenY,
      worldPos: { ...event.toWorld },
      amount: rewardAmount,
      label: rewardAmount !== undefined ? undefined : event.itemVisual.label,
      comboTier: comboHeat?.tier,
      accentColor: event.itemVisual.accentColor ?? (rewardKind === 'coin' ? '#F4C453' : '#2E7D5B'),
      createdAt: nowMs,
    });

    if (visual?.options.bonusGold && visual.options.bonusGold > 0) {
      this.juiceEventSeq += 1;
      emit({
        id: `juice-coin-${nowMs}-${this.juiceEventSeq}`,
        kind: 'coin',
        screenX: screenX + 18,
        screenY: screenY - 12,
        worldPos: { ...event.toWorld },
        amount: visual.options.bonusGold,
        comboTier: comboHeat?.tier,
        accentColor: '#F4C453',
        createdAt: nowMs,
      });
    }

    if (comboHeat && (comboHeat.comboCount >= 2 || comboHeat.isFever)) {
      const profile = evaluateComboHeatVisuals(
        comboHeat.comboCount,
        comboHeat.isFever,
        this.reducedMotion
      );
      this.juiceEventSeq += 1;
      emit({
        id: `juice-combo-${nowMs}-${this.juiceEventSeq}`,
        kind: 'combo',
        screenX,
        screenY: screenY - 30,
        worldPos: { ...event.toWorld },
        amount: comboHeat.comboCount,
        label: profile.heatLabel || `${comboHeat.comboCount}x 連擊！`,
        comboTier: comboHeat.tier,
        accentColor: profile.accentHex,
        createdAt: nowMs,
      });
    }

    if (visual?.options.artifactLabel) {
      this.juiceEventSeq += 1;
      emit({
        id: `juice-artifact-${nowMs}-${this.juiceEventSeq}`,
        kind: 'artifact_boost',
        screenX: screenX - 16,
        screenY: screenY - 46,
        worldPos: { ...event.toWorld },
        label: visual.options.artifactLabel,
        comboTier: comboHeat?.tier,
        accentColor: '#2E7D5B',
        createdAt: nowMs,
      });
    }
  }

  private ensureBoardBorderGlowMesh(bounds: BoardBorderGlowBounds): void {
    const width = Math.max(1.5, bounds.width);
    const depth = Math.max(1.5, bounds.depth);
    const centerZ = bounds.centerZ ?? BOARD_Z_OFFSET;
    const sig = `${width.toFixed(2)}x${depth.toFixed(2)}@${centerZ.toFixed(2)}`;
    if (this.boardBorderGlowGroup && this.boardBorderGlowSig === sig) {
      return;
    }

    if (this.boardBorderGlowGroup) {
      this.effectsGroup.remove(this.boardBorderGlowGroup);
      disposeObject3D(this.boardBorderGlowGroup);
      this.boardBorderGlowGroup = null;
      this.boardBorderGlowMat = null;
    }

    const group = new THREE.Group();
    const thickness = 0.14;
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#F4C453'),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposals.track(mat);

    const horizGeo = new THREE.PlaneGeometry(width + thickness * 2, thickness);
    const vertGeo = new THREE.PlaneGeometry(thickness, depth);
    this.disposals.track(horizGeo);
    this.disposals.track(vertGeo);

    const y = 0.238;
    const halfW = width / 2 + thickness * 0.5;
    const halfD = depth / 2 + thickness * 0.5;

    const topStrip = new THREE.Mesh(horizGeo, mat);
    topStrip.rotation.x = -Math.PI / 2;
    topStrip.position.set(0, y, centerZ - halfD);
    group.add(topStrip);

    const bottomStrip = new THREE.Mesh(horizGeo, mat);
    bottomStrip.rotation.x = -Math.PI / 2;
    bottomStrip.position.set(0, y, centerZ + halfD);
    group.add(bottomStrip);

    const leftStrip = new THREE.Mesh(vertGeo, mat);
    leftStrip.rotation.x = -Math.PI / 2;
    leftStrip.position.set(-halfW, y, centerZ);
    group.add(leftStrip);

    const rightStrip = new THREE.Mesh(vertGeo, mat);
    rightStrip.rotation.x = -Math.PI / 2;
    rightStrip.position.set(halfW, y, centerZ);
    group.add(rightStrip);

    group.visible = false;
    this.effectsGroup.add(group);
    this.boardBorderGlowGroup = group;
    this.boardBorderGlowMat = mat;
    this.boardBorderGlowSig = sig;
  }

  /**
   * Modulates the subtle golden board-border glow intensity based on ComboHeatState.
   * Strictly bounded by FlashRateLimiter (WCAG 2.3.1) and reducedMotion.
   */
  public updateComboBoardBorderGlow(
    params: ComboBoardBorderGlowParams
  ): ComboHeatBoardGlowSample {
    const tierEscalated =
      params.comboHeat.tier > this.lastComboGlowTier ||
      (params.comboHeat.isFever && this.lastComboGlowTier < 5);
    this.lastComboGlowTier = params.comboHeat.isFever ? 5 : params.comboHeat.tier;

    const sample = computeBoardBorderGlowModulation({
      comboHeat: params.comboHeat,
      elapsedSec: params.elapsedSec,
      reducedMotion: this.reducedMotion,
      flashLimiter: params.flashLimiter,
      nowSec: params.nowSec ?? params.elapsedSec,
      pulseRequested: params.pulseRequested ?? tierEscalated,
    });

    if (!sample.active) {
      if (this.boardBorderGlowGroup && this.boardBorderGlowMat) {
        this.boardBorderGlowMat.opacity = 0;
        this.boardBorderGlowGroup.visible = false;
      }
      return sample;
    }

    const bounds = params.boardBounds ?? {
      width: 6 * CELL_STEP + 0.3,
      depth: 6 * CELL_STEP + 0.3,
      centerZ: BOARD_Z_OFFSET,
    };
    this.ensureBoardBorderGlowMesh(bounds);

    if (this.boardBorderGlowGroup && this.boardBorderGlowMat) {
      this.boardBorderGlowGroup.visible = true;
      this.boardBorderGlowMat.color.set(sample.colorHex);
      this.boardBorderGlowMat.opacity = sample.opacity;
    }
    return sample;
  }

  /**
   * Spawns warm heart-vermilion & golden tea-aroma buoyant particles on order delivery landing.
   */
  public spawnWarmHeartAromaBurst(origin: THREE.Vector3, count = 14): void {
    if (this.reducedMotion) return;
    const heartCount = Math.max(4, Math.round(count * 0.45));
    const aromaCount = Math.max(6, count - heartCount);

    this.spawnBuoyantBurst(origin, 0xe25845, heartCount, 0.22, 1.35, 0.78);
    this.spawnBuoyantBurst(
      origin.clone().add(new THREE.Vector3(0, 0.08, 0)),
      0xf4c453,
      aromaCount,
      0.18,
      1.85,
      0.92
    );
  }

  private spawnBuoyantBurst(
    origin: THREE.Vector3,
    colorHex: number,
    count: number,
    pointSize: number,
    buoyancy: number,
    maxAge: number
  ): void {
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.45;
      const spread = 0.06 + Math.random() * 0.12;
      positions[i * 3] = origin.x + Math.cos(angle) * spread;
      positions[i * 3 + 1] = origin.y + Math.random() * 0.1;
      positions[i * 3 + 2] = origin.z + Math.sin(angle) * spread;

      const radialSpeed = 0.45 + Math.random() * 0.85;
      velocities[i * 3] = Math.cos(angle) * radialSpeed;
      velocities[i * 3 + 1] = 0.9 + Math.random() * 1.1;
      velocities[i * 3 + 2] = Math.sin(angle) * radialSpeed;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: colorHex,
      size: pointSize,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    this.effectsGroup.add(points);
    this.aromaBursts.push({
      points,
      velocities,
      age: 0,
      maxAge,
      buoyancy,
    });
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
    this.activeCupFlights.forEach((flight) => {
      this.effectsGroup.remove(flight.mesh);
      disposeObject3D(flight.mesh);
    });
    this.activeCupFlights.clear();
    this.deliveryFlightQueue.clear();
    this.customerJoyTimers.clear();

    if (this.boardBorderGlowGroup) {
      this.effectsGroup.remove(this.boardBorderGlowGroup);
      disposeObject3D(this.boardBorderGlowGroup);
      this.boardBorderGlowGroup = null;
      this.boardBorderGlowMat = null;
      this.boardBorderGlowSig = '';
    }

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
    for (const ab of this.aromaBursts) {
      this.effectsGroup.remove(ab.points);
      ab.points.geometry.dispose();
      (ab.points.material as THREE.Material).dispose();
    }
    this.aromaBursts = [];
    this.disposals.disposeAll();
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
      dragMagnetPreview,
      dragPointerWorld,
      comboHeat,
      boardBounds,
      flashLimiter,
      nowSec,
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

    // Advance 3D parabolic order delivery cup flights BEFORE customer animation so landing bounce starts immediately
    if (this.deliveryFlightQueue.getActiveCount() > 0) {
      const stepRes = this.deliveryFlightQueue.step(dt);
      for (const { event, sample } of stepRes.active) {
        const visual = this.activeCupFlights.get(event.id);
        if (!visual) continue;
        visual.mesh.position.set(sample.x, sample.y, sample.z);
        visual.mesh.scale.setScalar(sample.scale);
        visual.mesh.rotation.z = sample.tiltZ;

        if (!this.reducedMotion) {
          visual.trailAccumSec += dt;
          if (visual.trailAccumSec >= 0.075) {
            visual.trailAccumSec = 0;
            this.spawnBuoyantBurst(
              new THREE.Vector3(sample.x, sample.y, sample.z),
              0xf4c453,
              2,
              0.12,
              0.9,
              0.32
            );
          }
        }
      }
      for (const landedEvent of stepRes.landed) {
        this.handleDeliveryFlightLanded(landedEvent);
      }
    }

    // Customer standees: feet-planted bottom-pivot squash-and-stretch breathing, ready sway & delivery joyful bounce
    let cIdx = 0;
    customerMeshes.forEach((cust, orderId) => {
      const target = cust.bodyGroup ?? cust.group;
      const joyRemaining = this.customerJoyTimers.get(orderId) ?? 0;
      let nextJoy = 0;

      if (joyRemaining > 0) {
        nextJoy = Math.max(0, joyRemaining - dt);
        if (nextJoy <= 0) {
          this.customerJoyTimers.delete(orderId);
        } else {
          this.customerJoyTimers.set(orderId, nextJoy);
        }
      }

      if (!this.reducedMotion) {
        if (joyRemaining > 0) {
          const joyDur = 0.58;
          const elapsedJoy = Math.min(joyDur, Math.max(0.016, joyDur - nextJoy));
          const pop = evaluateOvershootPopScale(elapsedJoy, joyDur * 0.72, 1.22, 0.82);
          const hop = Math.sin(Math.min(1, elapsedJoy / joyDur) * Math.PI) * 0.14;
          target.scale.set(pop.x, pop.y, 1);
          target.rotation.z = Math.sin(elapsedJoy * 18) * 0.06 * (nextJoy / joyDur);
          target.position.y = hop;
        } else {
          target.position.y = 0;
          const phase = elapsed * (cust.ready ? 5.2 : 2.0) + cIdx * 1.3;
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
        }
      } else {
        target.position.y = 0;
        target.scale.set(1, 1, 1);
        target.rotation.z = 0;
      }
      cust.group.position.y = 0.0;
      cIdx++;
    });

    // Modulate combo heat golden board-border glow (strictly bounded by FlashRateLimiter & reducedMotion)
    if (comboHeat) {
      this.updateComboBoardBorderGlow({
        comboHeat,
        elapsedSec: elapsed,
        boardBounds,
        flashLimiter,
        nowSec,
      });
    } else if (this.boardBorderGlowGroup && this.boardBorderGlowMat && this.boardBorderGlowGroup.visible) {
      this.boardBorderGlowMat.opacity = 0;
      this.boardBorderGlowGroup.visible = false;
      this.lastComboGlowTier = 0;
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
          // Seamless handoff from magnetic anticipation tilt into crisp Back Ease-Out pop bounce
          vis.itemGroup.rotation.x = 0;
          vis.itemGroup.rotation.z = 0;
          const popDuration = 0.22;
          vis.bouncePhase = Math.max(0, vis.bouncePhase - dt / popDuration);
          const elapsedPop = (1 - vis.bouncePhase) * popDuration;
          const pop = evaluateOvershootPopScale(elapsedPop, popDuration, 1.24, 0.78);
          vis.itemGroup.scale.set(pop.x, pop.y, pop.z);
          vis.itemGroup.position.y = 0.025 + Math.sin(vis.bouncePhase * Math.PI) * 0.06;
        } else if (isMergeTarget) {
          const hasMatchingPreview = Boolean(
            dragMagnetPreview?.active &&
              dragMagnetPreview.targetType === 'cell' &&
              dragMagnetPreview.targetCoord?.row === rowNum &&
              dragMagnetPreview.targetCoord?.col === colNum
          );
          const pullStrength = hasMatchingPreview
            ? dragMagnetPreview!.pullStrength
            : 0.75;
          const pointerWorld: WorldPoint3D =
            dragPointerWorld ??
            dragMagnetPreview?.snapWorldPos ?? {
              x: vis.worldPos.x,
              y: vis.worldPos.y,
              z: vis.worldPos.z,
            };
          const pose = evaluateMagnetAnticipationPose({
            targetWorld: {
              x: vis.worldPos.x,
              y: vis.worldPos.y,
              z: vis.worldPos.z,
            },
            pointerWorld,
            pullStrength,
            elapsedSec: elapsed,
            reducedMotion: this.reducedMotion,
          });
          const dampAlpha = this.reducedMotion ? 1 : 1 - Math.exp(-16 * Math.max(0, dt));
          vis.itemGroup.rotation.x += (pose.tiltX - vis.itemGroup.rotation.x) * dampAlpha;
          vis.itemGroup.rotation.z += (pose.tiltZ - vis.itemGroup.rotation.z) * dampAlpha;
          vis.itemGroup.scale.set(pose.scaleX, pose.scaleY, pose.scaleZ);
          vis.itemGroup.position.y = 0.025 + pose.liftY;
        } else {
          // Guarantee exact rest state (zero stuck-tilted or drifted standees)
          vis.itemGroup.rotation.x = 0;
          vis.itemGroup.rotation.z = 0;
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

    // Buoyant warm heart & tea-aroma bursts
    for (let i = this.aromaBursts.length - 1; i >= 0; i--) {
      const ab = this.aromaBursts[i];
      ab.age += dt;
      if (ab.age >= ab.maxAge) {
        this.effectsGroup.remove(ab.points);
        ab.points.geometry.dispose();
        (ab.points.material as THREE.Material).dispose();
        this.aromaBursts.splice(i, 1);
        continue;
      }
      const posAttr = ab.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const drag = Math.exp(-2.8 * dt);
      for (let p = 0; p < arr.length; p += 3) {
        ab.velocities[p] *= drag;
        ab.velocities[p + 2] *= drag;
        ab.velocities[p + 1] += ab.buoyancy * dt * 0.45;
        arr[p] += ab.velocities[p] * dt;
        arr[p + 1] += ab.velocities[p + 1] * dt;
        arr[p + 2] += ab.velocities[p + 2] * dt;
      }
      posAttr.needsUpdate = true;
      const progress = ab.age / ab.maxAge;
      const fade = progress < 0.2 ? progress / 0.2 : Math.max(0, 1 - (progress - 0.2) / 0.8);
      (ab.points.material as THREE.PointsMaterial).opacity = 0.92 * fade;
    }
  }
}
