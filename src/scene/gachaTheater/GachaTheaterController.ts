import * as THREE from 'three';
import { gachaSfx } from '../../audio';
import { CHARACTER_RIGS, COSMETIC_ITEMS_BY_ID } from '../../data/gacha';
import type { Rarity } from '../../types/cosmetics';
import { disposeObject3D, loadPathTexture } from '../papercraftFactory';
import type { GachaSlotPlan, GachaTheaterPlan } from './director';
import { createCinemaPostFx, type CinemaPostFx } from './postFx';
import { GachaTimeline } from './timeline';
import {
  RARITY_HDR_PALETTE,
  createBaguaMandalaRig,
  createBranchingLightningRig,
  createCometTrailRig,
  createQuarksVfxBank,
  createSpiritOrbRig,
  createSpiritWaterPondMaterial,
  createVolumetricPillarMaterial,
  type BaguaMandalaRig,
  type CometTrailRig,
  type QuarksVfxBank,
  type SpiritOrbRig,
} from './vfxShaders';

export type GachaTheaterPhase =
  | 'idle'
  | 'charging'
  | 'chase'
  | 'fountain'
  | 'climax'
  | 'hitstop'
  | 'smash'
  | 'rush'
  | 'flash'
  | 'settled';

export interface GachaCameoCutIn {
  charId: string;
  speakerName: string;
  standeeAsset: string;
  line: string;
}

export interface GachaTheaterCallbacks {
  onPhaseChange?: (phase: GachaTheaterPhase) => void;
  onSubtitleChange?: (subtitle: { speaker: string | null; text: string } | null) => void;
  onSmashChange?: (smash: { headline: string; seal: string } | null) => void;
  onFlashChange?: (opacity: number) => void;
  onChargeChange?: (info: { charge: number; isPulling: boolean; hint: string | null }) => void;
  onCameoCutIn?: (cutIn: GachaCameoCutIn | null) => void;
  onSettled?: (info: { skipped: boolean }) => void;
}

interface OrbSlotRuntime {
  slot: GachaSlotPlan;
  orb: SpiritOrbRig;
  trail: CometTrailRig;
  pillarMesh: THREE.Mesh;
  pillarMat: THREE.ShaderMaterial;
  pillarState: { opacity: number; heightScale: number };
  pondPos: THREE.Vector3;
  arcPeak: THREE.Vector3;
  arcStart: THREE.Vector3;
  trailActive: boolean;
}

const PULL_DRAG_DISTANCE_PX = 115;
const PULL_MIN_LAUNCH_CHARGE = 0.52;

export class GachaTheaterController {
  private container: HTMLElement;
  private plan: GachaTheaterPlan;
  private callbacks: GachaTheaterCallbacks;
  private reducedMotion: boolean;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private postFx: CinemaPostFx | null = null;
  private quarksVfx: QuarksVfxBank;
  private timeline: GachaTimeline | null = null;

  // 3 Real High-Craft Cinema Backdrop Acts (zero primitive flat-color slop!)
  private alleyGroup = new THREE.Group();
  private skyGroup = new THREE.Group();
  private pondGroup = new THREE.Group();

  private alleyBgMat!: THREE.MeshBasicMaterial;
  private skyBgMat!: THREE.MeshBasicMaterial;
  private pondBgMat!: THREE.MeshBasicMaterial;
  private machineGroup!: THREE.Group;
  private machineGlowMat!: THREE.MeshBasicMaterial;
  private dialHaloMesh!: THREE.Mesh;
  private boboGroup!: THREE.Group;
  private waterMat!: THREE.ShaderMaterial;
  private baguaRig!: BaguaMandalaRig;
  private lightningGroup!: THREE.Group;

  private orbRuntimes: OrbSlotRuntime[] = [];
  private preloadedImages: HTMLImageElement[] = [];

  private phase: GachaTheaterPhase = 'idle';
  private elapsed = 0;
  private viewportW = 1280;
  private viewportH = 800;
  private pointerNdc = new THREE.Vector2(0, 0);
  private raycaster = new THREE.Raycaster();
  private launched = false;
  private settledEmitted = false;
  private disposed = false;

  // Tactile Drag-to-Pull / Hold-and-Release Lever State (NEVER fires on pointerdown!)
  private isPointerPulling = false;
  private pullStartY = 0;
  private pullHoldElapsed = 0;
  private pullMaxDragPx = 0;
  private charge = 0;
  private lastRatchetStep = 0;
  private autoWindupActive = false;
  private autoWindupElapsed = 0;
  private chargeHint: string | null = null;
  private chargeHintTimer = 0;

  // Real-time cinematic FX proxies driven by timeline
  private hitstopRemaining = 0;
  private shakeIntensity = 0;
  private camPos = new THREE.Vector3(0, 1.35, 6.8);
  private camLook = new THREE.Vector3(0, 1.15, 0);
  private camFovProxy = { fov: 44 };
  private fxProxy = {
    bloom: 0.72,
    chromatic: 0,
    vignette: 0.42,
    alleyOpacity: 1,
    skyOpacity: 0,
    pondOpacity: 0,
    waterGlow: 0.35,
    waterRipple: 0,
    baguaOpacity: 0,
    flash: 0,
  };
  private waterColorProxy = { r: 0.35, g: 0.72, b: 0.95 };

  constructor(
    container: HTMLElement,
    plan: GachaTheaterPlan,
    callbacks: GachaTheaterCallbacks = {},
    options: { startSettled?: boolean } = {},
  ) {
    this.container = container;
    this.plan = plan;
    this.callbacks = callbacks;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this.viewportW = Math.max(1, container.clientWidth);
    this.viewportH = Math.max(1, container.clientHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x161c2e);

    this.camera = new THREE.PerspectiveCamera(44, this.viewportW / this.viewportH, 0.1, 90);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.buildCinemaStages();
    this.quarksVfx = createQuarksVfxBank(this.scene);
    this.prepareOrbRuntimes();
    this.preloadSettlementAssets();
    gachaSfx.beginTheater();

    if (options.startSettled) {
      this.skip();
    } else {
      this.applyIdleFraming();
      this.emitPhase('idle');
      this.emitCharge();
    }
  }

  private createBackdropPlane(
    assetPath: string,
    width: number,
    height: number,
    z: number,
    initialOpacity: number,
  ): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: initialOpacity,
      depthWrite: false,
    });
    loadPathTexture(assetPath, (tex) => {
      if (this.disposed) return;
      mat.map = tex;
      mat.needsUpdate = true;
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.set(0, 1.2, z);
    return { mesh, mat };
  }

  private createIllustratedStandee(
    assetPath: string,
    width: number,
    height: number,
  ): THREE.Group {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      alphaTest: 0.25,
      side: THREE.DoubleSide,
    });
    loadPathTexture(assetPath, (tex) => {
      if (this.disposed) return;
      mat.map = tex;
      mat.needsUpdate = true;
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.y = height * 0.5;
    group.add(mesh);
    return group;
  }

  private buildCinemaStages(): void {
    // Warm theatrical key + twilight rim lighting for sculptural 3D orbs & brass rings
    const ambient = new THREE.AmbientLight(0xffeed8, 1.15);
    const keyLight = new THREE.DirectionalLight(0xffd7a0, 1.8);
    keyLight.position.set(4, 9, 7);
    const rimLight = new THREE.PointLight(0xff9b42, 3.2, 18);
    rimLight.position.set(0, 2.2, 2.5);
    this.scene.add(ambient, keyLight, rimLight);

    // ===== ACT 0: Real Twilight Miniature Taiwanese Alley (alley_bg_empty.webp) =====
    const alleyBg = this.createBackdropPlane(
      '/assets/papercraft/diorama/alley_bg_empty.webp',
      24,
      13.5,
      -5.5,
      1,
    );
    this.alleyBgMat = alleyBg.mat;
    this.alleyGroup.add(alleyBg.mesh);

    // HDR Golden Aura behind gacha machine (swells as player drags lever 0 -> 1!)
    const auraCanvas = document.createElement('canvas');
    auraCanvas.width = 256;
    auraCanvas.height = 256;
    const actx = auraCanvas.getContext('2d')!;
    const grad = actx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(255, 232, 150, 0.95)');
    grad.addColorStop(0.45, 'rgba(255, 160, 66, 0.45)');
    grad.addColorStop(1, 'rgba(255, 120, 48, 0.0)');
    actx.fillStyle = grad;
    actx.fillRect(0, 0, 256, 256);
    const auraTex = new THREE.CanvasTexture(auraCanvas);
    auraTex.colorSpace = THREE.SRGBColorSpace;

    this.machineGlowMat = new THREE.MeshBasicMaterial({
      map: auraTex,
      color: new THREE.Color(1.4, 1.0, 0.45),
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const auraPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), this.machineGlowMat);
    auraPlane.position.set(0, 1.35, 1.2);
    this.alleyGroup.add(auraPlane);

    // Real 3D Papercraft Gacha Machine centerpiece
    this.machineGroup = this.createIllustratedStandee(
      '/assets/papercraft/diorama/prop_gacha_machine.webp',
      2.25,
      2.75,
    );
    this.machineGroup.name = 'gacha_machine_hit';
    this.machineGroup.position.set(0, 0.05, 1.65);

    // Glowing HDR brass dial halo centered right on the machine's physical brass crank
    const dialHaloGeo = new THREE.RingGeometry(0.24, 0.285, 36);
    const dialHaloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.9, 1.4, 0.42),
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.dialHaloMesh = new THREE.Mesh(dialHaloGeo, dialHaloMat);
    this.dialHaloMesh.position.set(0, 0.92, 0.06);
    this.machineGroup.add(this.dialHaloMesh);
    this.alleyGroup.add(this.machineGroup);

    // Bobo cheering standee beside machine
    this.boboGroup = this.createIllustratedStandee(
      '/assets/papercraft/standees/standee_bobo.webp',
      1.45,
      1.85,
    );
    this.boboGroup.position.set(-1.55, 0.02, 1.8);
    this.alleyGroup.add(this.boboGroup);
    this.scene.add(this.alleyGroup);

    // ===== ACT 1: Shinkai x Genshin x Jiufen Starry Wish Sky (gacha_sky_nebula.jpg) =====
    const skyBg = this.createBackdropPlane(
      '/assets/papercraft/diorama/gacha_sky_nebula.jpg',
      30,
      16.8,
      -8.5,
      0,
    );
    this.skyBgMat = skyBg.mat;
    this.skyGroup.add(skyBg.mesh);
    this.skyGroup.visible = false;
    this.scene.add(this.skyGroup);

    // ===== ACT 2 & 3: Starlit Spirit Tea Pond Sanctuary + Custom GLSL Reflective Water Pond =====
    const pondBg = this.createBackdropPlane(
      '/assets/papercraft/diorama/gacha_pond_sanctuary.webp',
      26,
      14.6,
      -9.5,
      0,
    );
    this.pondBgMat = pondBg.mat;
    this.pondGroup.add(pondBg.mesh);

    // Custom GLSL Mirror Water Pond Surface (animated caustics, lantern reflections, energy ripples)
    this.waterMat = createSpiritWaterPondMaterial();
    const waterGeo = new THREE.CircleGeometry(6.8, 64);
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.set(0, -0.35, -3.2);
    this.pondGroup.add(waterMesh);

    // 3-Ring Counter-Rotating HDR Bagua Mandala on water surface
    this.baguaRig = createBaguaMandalaRig();
    this.baguaRig.group.position.set(0, -0.28, -3.2);
    this.baguaRig.group.scale.setScalar(0.2);
    this.pondGroup.add(this.baguaRig.group);

    // Branching 3D HDR Lightning Bolt
    this.lightningGroup = createBranchingLightningRig();
    this.lightningGroup.visible = false;
    this.pondGroup.add(this.lightningGroup);

    this.pondGroup.visible = false;
    this.scene.add(this.pondGroup);
  }

  private prepareOrbRuntimes(): void {
    const count = this.plan.slots.length;
    const pondZ = -3.2;

    for (let i = 0; i < count; i++) {
      const slot = this.plan.slots[i];
      // Start all orbs in the sky as luminous Celestial Cyan (Genshin-style suspense!)
      const orb = createSpiritOrbRig('R');
      orb.group.position.set(0, 1.35, 1.65);
      orb.group.scale.setScalar(0.01);
      orb.group.visible = false;
      this.scene.add(orb.group);

      const trail = createCometTrailRig(36, RARITY_HDR_PALETTE.R.trail);
      trail.mesh.visible = false;
      this.scene.add(trail.mesh);

      // Semicircular panoramic arc above Spirit Tea Pond
      let targetX = 0;
      let targetZ = pondZ;
      let targetY = 1.25;
      if (count > 1) {
        const t = i / Math.max(1, count - 1);
        const angle = -Math.PI * 0.46 + t * Math.PI * 0.92;
        const radius = 3.55;
        targetX = Math.sin(angle) * radius;
        targetZ = pondZ - Math.cos(angle) * 1.55 + 0.35;
        targetY = 0.88 + Math.cos(angle) * 0.55;
      }

      // Parabolic starry sky arc coordinates (sweeping from upper-left to lower-right like Genshin!)
      const spreadIdx = count > 1 ? i - (count - 1) / 2 : 0;
      const arcStart = new THREE.Vector3(-4.2 + spreadIdx * 0.45, 5.2 + Math.abs(spreadIdx) * 0.18, -3.6);
      const arcPeak = new THREE.Vector3(spreadIdx * 0.62, 2.85 + Math.cos(spreadIdx * 0.4) * 0.5, -2.8);

      const initPal = RARITY_HDR_PALETTE[slot.initialPillarRarity];
      const pillarMat = createVolumetricPillarMaterial(initPal.core);
      const pillarGeo = new THREE.CylinderGeometry(
        count > 1 ? 0.17 : 0.52,
        count > 1 ? 0.27 : 0.78,
        8.5,
        24,
        1,
        true,
      );
      pillarGeo.translate(0, 4.25, 0);
      const pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
      pillarMesh.position.set(targetX, -0.32, targetZ);
      pillarMesh.visible = false;
      this.scene.add(pillarMesh);

      this.orbRuntimes.push({
        slot,
        orb,
        trail,
        pillarMesh,
        pillarMat,
        pillarState: { opacity: 0, heightScale: 0.05 },
        pondPos: new THREE.Vector3(targetX, targetY, targetZ),
        arcPeak,
        arcStart,
        trailActive: false,
      });
    }
  }

  private preloadSettlementAssets(): void {
    const seen = new Set<string>();
    for (const rec of this.plan.records) {
      const path = COSMETIC_ITEMS_BY_ID[rec.itemId]?.assetPath;
      if (!path || seen.has(path)) continue;
      seen.add(path);
      const img = new Image();
      img.src = path;
      this.preloadedImages.push(img);
    }
    if (this.plan.cameoCharId) {
      const rig = CHARACTER_RIGS[this.plan.cameoCharId];
      if (rig?.baseBodyAsset) {
        const img = new Image();
        img.src = rig.baseBodyAsset;
        this.preloadedImages.push(img);
      }
    }
  }

  private applyIdleFraming(): void {
    const portrait = this.viewportW / this.viewportH < 0.85;
    this.camera.aspect = this.viewportW / this.viewportH;
    this.camFovProxy.fov = portrait ? 56 : 42;
    this.camera.fov = this.camFovProxy.fov;
    this.camera.updateProjectionMatrix();

    if (this.phase === 'idle' || this.phase === 'charging') {
      this.camPos.set(0, portrait ? 1.5 : 1.4, portrait ? 7.9 : 6.6);
      this.camLook.set(portrait ? -0.22 : 0, 1.25, 0.5);
      this.boboGroup.position.set(portrait ? -0.92 : -1.55, 0.02, portrait ? 1.85 : 1.8);
      this.boboGroup.scale.setScalar(portrait ? 0.82 : 1.0);
    }
  }

  private emitPhase(next: GachaTheaterPhase): void {
    this.phase = next;
    this.callbacks.onPhaseChange?.(next);
  }

  private emitCharge(): void {
    this.callbacks.onChargeChange?.({
      charge: this.charge,
      isPulling: this.isPointerPulling || this.autoWindupActive,
      hint: this.chargeHint,
    });
  }

  public getPhase(): GachaTheaterPhase {
    return this.phase;
  }

  public resize(width: number, height: number): void {
    if (this.disposed) return;
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.camera.aspect = this.viewportW / this.viewportH;
    this.camera.updateProjectionMatrix();
    this.postFx?.resize(this.viewportW, this.viewportH);
    this.applyIdleFraming();
  }

  // ===== TRUE TACTILE DRAG-AND-RELEASE CRANK INPUT =====

  public handlePointerMove(clientX: number, clientY: number): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    }

    if (this.isPointerPulling && !this.launched) {
      this.updatePull(clientY);
      return;
    }

    if (this.phase === 'idle') {
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const hits = this.raycaster.intersectObject(this.machineGroup, true);
      this.container.style.cursor = hits.length > 0 ? 'grab' : '';
    } else {
      this.container.style.cursor = '';
    }
  }

  public handlePointerDown(clientX: number, clientY: number): boolean {
    if (this.disposed || this.launched || (this.phase !== 'idle' && this.phase !== 'charging')) {
      return false;
    }
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObject(this.machineGroup, true);
    if (hits.length > 0) {
      this.beginPull(clientY);
      return true;
    }
    return false;
  }

  public handlePointerUp(): void {
    if (!this.isPointerPulling || this.disposed || this.launched) return;
    this.releasePull();
  }

  /** Called on pointerdown on either the 3D gacha machine OR the UI brass pull lever. Never fires immediately! */
  public beginPull(clientY = 0): void {
    if (this.disposed || this.launched || this.autoWindupActive) return;
    if (this.phase !== 'idle' && this.phase !== 'charging') return;
    this.isPointerPulling = true;
    this.pullStartY = clientY;
    this.pullHoldElapsed = 0;
    this.pullMaxDragPx = 0;
    this.chargeHint = null;
    this.chargeHintTimer = 0;
    this.container.style.cursor = 'grabbing';
    this.emitPhase('charging');
    gachaSfx.playRatchetTick(0.05);
    this.emitCharge();
  }

  /** Called on pointermove while pulling down the brass lever or machine. */
  public updatePull(clientY: number): void {
    if (!this.isPointerPulling || this.disposed || this.launched) return;
    const dragPx = Math.max(0, clientY - this.pullStartY);
    if (dragPx > this.pullMaxDragPx) this.pullMaxDragPx = dragPx;
    const dragCharge = Math.min(1, dragPx / PULL_DRAG_DISTANCE_PX);
    const holdCharge = Math.min(1, this.pullHoldElapsed / 0.85);
    this.setChargeLevel(Math.max(dragCharge, holdCharge));
  }

  /** Called ONLY on pointerup (release!): launches if charged, springs back if incomplete drag, or winds up on quick tap. */
  public releasePull(): void {
    if (!this.isPointerPulling || this.disposed || this.launched) return;
    this.isPointerPulling = false;
    this.container.style.cursor = '';

    const wasDragged = this.pullMaxDragPx >= 14;
    if (this.charge >= PULL_MIN_LAUNCH_CHARGE) {
      this.launchSequence();
    } else if (wasDragged) {
      // Tactile feedback: dragged partway and let go early -> playful spring rebound!
      this.charge = 0;
      this.lastRatchetStep = 0;
      this.chargeHint = '再往下拉滿一點，放開才會發射！';
      this.chargeHintTimer = 2.0;
      gachaSfx.playSpringBounce();
      this.emitPhase('idle');
      this.emitCharge();
    } else {
      // Quick clean tap/click -> play full physical 0.72s wind-up crank animation BEFORE launching!
      this.triggerCrank();
    }
  }

  /** Keyboard Enter/Space or quick tap: plays physical 0.72s lever wind-up before launching. */
  public triggerCrank(): void {
    if (this.disposed || this.launched || this.autoWindupActive) return;
    if (this.phase !== 'idle' && this.phase !== 'charging') return;

    if (this.reducedMotion) {
      this.launchSequence();
      return;
    }

    this.isPointerPulling = false;
    this.autoWindupActive = true;
    this.autoWindupElapsed = 0;
    this.chargeHint = null;
    this.emitPhase('charging');
    this.emitCharge();
  }

  private setChargeLevel(next: number): void {
    const clamped = Math.max(0, Math.min(1, next));
    this.charge = clamped;
    const step = Math.floor(clamped * 5);
    if (step > this.lastRatchetStep && step <= 5) {
      this.lastRatchetStep = step;
      gachaSfx.playRatchetTick(clamped);
    }
    this.emitCharge();
  }

  private launchSequence(): void {
    if (this.disposed || this.launched) return;
    this.launched = true;
    this.isPointerPulling = false;
    this.autoWindupActive = false;
    this.charge = 1;
    this.container.style.cursor = '';
    this.emitCharge();

    gachaSfx.playCrank();

    if (this.reducedMotion) {
      this.runReducedMotionTimeline();
    } else {
      this.buildCinemaTimeline();
    }
  }

  private runReducedMotionTimeline(): void {
    const tl = new GachaTimeline();
    this.timeline = tl;

    tl.call(() => {
      this.emitPhase('fountain');
      this.alleyGroup.visible = false;
      this.pondGroup.visible = true;
      this.fxProxy.pondOpacity = 1;
      this.callbacks.onSubtitleChange?.({
        speaker: this.plan.openingSpeakerName,
        text: this.plan.openingLine,
      });
    }, 0);

    tl.call(() => {
      this.emitPhase('climax');
      this.callbacks.onSubtitleChange?.({
        speaker: this.plan.cameoSpeakerName ?? this.plan.openingSpeakerName,
        text: this.plan.climaxSubtitle,
      });
      if (this.plan.smashHeadline && this.plan.smashSeal) {
        this.callbacks.onSmashChange?.({
          headline: this.plan.smashHeadline,
          seal: this.plan.smashSeal,
        });
      }
      if (this.plan.maxRarity === 'SSR') {
        gachaSfx.playDirectSsrFanfare();
      } else if (this.plan.maxRarity === 'SR') {
        gachaSfx.playSrChord();
      } else {
        gachaSfx.playCommonChime();
      }
    }, 0.45);

    tl.addLabel('settled', 0.95);
    tl.call(() => this.completeSettlement(false), 'settled');
  }

  /**
   * 4-Act Genshin-Paced Cinema Choreography (5.2s N/R -> 6.4s SR -> 7.4s SSR Direct -> 8.5s SSR Fakeout):
   * - Act 1 (0.0s–2.35s): Heavy mechanical release -> skyward launch -> Shinkai x Genshin starry sky comet sweep & mid-flight color shift!
   * - Act 2 (2.35s–4.55s): Plunge into reflective Spirit Tea Pond -> cascading volumetric light pillars & sculptural orbs + 1.05s admire hold!
   * - Act 3 (4.55s–7.85s): SSR Fakeout slow-mo crack + 3-ring Bagua + Anime Cameo Cut-In + 0.18s Hitstop Branching Lightning + 1.47s Supernova Hold!
   * - Act 4 (7.85s–8.45s): Blazing orb rush into lens + warm bloom flash -> Settlement!
   */
  private buildCinemaTimeline(): void {
    const tl = new GachaTimeline();
    this.timeline = tl;
    const isTen = this.plan.count > 1;
    const portrait = this.viewportW / this.viewportH < 0.85;

    // Sky comet visual rarity: if fakeout is planned, intentionally fool the player in the sky with R/SR!
    const skyRevealRarity: Rarity = this.plan.hasFakeout
      ? this.plan.slots.some((s) => s.initialPillarRarity === 'SR')
        ? 'SR'
        : 'R'
      : this.plan.maxRarity;

    // =========================================================================
    // ACT 1A (0.00s – 0.55s): Heavy Brass CLANK! Recoil & Skyward Blast from Alley
    // =========================================================================
    tl.call(() => {
      this.emitPhase('chase');
      this.shakeIntensity = 0.14;
      this.callbacks.onSubtitleChange?.({
        speaker: this.plan.openingSpeakerName,
        text: this.plan.openingLine,
      });
      gachaSfx.playLaunchBurst();
      this.quarksVfx.setChargeIntensity(0, new THREE.Vector3(0, 1.1, 1.65));
      this.quarksVfx.burstAt(new THREE.Vector3(0, 1.85, 1.7), 'SSR', 55, 6.2);
    }, 0);

    // Chromatic shockwave + Bloom surge on release
    tl.fromTo(this.fxProxy, 0.35, { chromatic: 0.011 }, { chromatic: 0, ease: 'power3Out' }, 0);
    tl.fromTo(this.fxProxy, 0.45, { bloom: 1.85 }, { bloom: 0.85, ease: 'power2Out' }, 0);

    // Machine jumps & recoils, camera tilts UP toward the eaves
    tl.to(this.machineGroup.position, 0.12, { y: 0.32, ease: 'power2Out' }, 0);
    tl.to(this.machineGroup.position, 0.25, { y: 0.05, ease: 'backOut' }, 0.12);
    tl.to(this.boboGroup.position, 0.18, { y: 0.52, ease: 'power2Out' }, 0.06);
    tl.to(this.boboGroup.position, 0.24, { y: 0.02, ease: 'power2Out' }, 0.24);
    tl.to(this.camLook, 0.48, { y: 5.5, z: -2.0, ease: 'power3Out' }, 0.08);
    tl.to(this.fxProxy, 0.35, { alleyOpacity: 0, ease: 'power2Out' }, 0.28);

    // =========================================================================
    // ACT 1B (0.50s – 2.35s): Genshin-Style Starry Sky Comet Sweep & Mid-Flight Color Shift
    // =========================================================================
    const skyStart = 0.48;
    const skyDur = 1.85;
    tl.call(() => {
      this.alleyGroup.visible = false;
      this.skyGroup.visible = true;
      this.camPos.set(0, 1.2, 6.6);
      this.camLook.set(0, 1.5, -5.0);
      this.camFovProxy.fov = portrait ? 54 : 44;

      for (const rt of this.orbRuntimes) {
        rt.orb.setRarity('R', 1.15);
        rt.orb.group.position.copy(rt.arcStart);
        rt.orb.group.scale.setScalar(isTen ? 0.65 : 0.95);
        rt.orb.group.visible = true;
        rt.trail.reset(rt.arcStart);
        rt.trail.setColor(RARITY_HDR_PALETTE.R.trail);
        rt.trail.setOpacity(0.95);
        rt.trail.mesh.visible = true;
        rt.trailActive = true;
      }
      gachaSfx.playChase(this.plan.count);
    }, skyStart);

    tl.to(this.fxProxy, 0.32, { skyOpacity: 1, ease: 'power2Out' }, skyStart);
    // Sweeping cinematic camera pan across the Milky Way sky
    tl.fromTo(this.camPos, skyDur, { x: -1.1, y: 0.8, z: 7.0 }, { x: 0.9, y: 1.75, z: 5.8, ease: 'sineInOut' }, skyStart);
    tl.fromTo(this.camLook, skyDur, { x: -1.4, y: 2.2, z: -4.0 }, { x: 0.6, y: 0.8, z: -4.0, ease: 'sineInOut' }, skyStart);

    // Animate curved parabolic comet arcs across the starry sky
    const cometProgress = { t: 0 };
    tl.fromTo(
      cometProgress,
      skyDur,
      { t: 0 },
      {
        t: 1,
        ease: 'sineInOut',
        onUpdate: () => {
          const p = cometProgress.t;
          for (let i = 0; i < this.orbRuntimes.length; i++) {
            const rt = this.orbRuntimes[i];
            const stagger = isTen ? i * 0.032 : 0;
            const localP = Math.max(0, Math.min(1, (p - stagger) / Math.max(0.25, 1 - stagger * 0.7)));
            // Quadratic Bezier arc across the Milky Way: upper-left -> glowing sky apex -> plunging right-center
            const inv = 1 - localP;
            const endPtX = rt.pondPos.x * 0.7;
            const endPtY = -2.2;
            const endPtZ = -3.4;
            const x = inv * inv * rt.arcStart.x + 2 * inv * localP * rt.arcPeak.x + localP * localP * endPtX;
            const y = inv * inv * rt.arcStart.y + 2 * inv * localP * rt.arcPeak.y + localP * localP * endPtY;
            const z = inv * inv * rt.arcStart.z + 2 * inv * localP * rt.arcPeak.z + localP * localP * endPtZ;
            rt.orb.group.position.set(x, y, z);
          }
        },
      },
      skyStart,
    );

    // Mid-flight Genshin Color Shift at the Milky Way Apex (skyStart + 0.82s)!
    const shiftAt = skyStart + 0.82;
    tl.call(() => {
      const shiftPal = RARITY_HDR_PALETTE[skyRevealRarity];
      const boost = skyRevealRarity === 'SSR' ? 1.5 : skyRevealRarity === 'SR' ? 1.25 : 1.05;
      for (const rt of this.orbRuntimes) {
        const targetR = isTen ? rt.slot.initialPillarRarity : skyRevealRarity;
        const p = RARITY_HDR_PALETTE[targetR];
        rt.orb.setRarity(targetR, boost);
        rt.trail.setColor(p.trail);
      }
      this.quarksVfx.burstAt(new THREE.Vector3(0, 2.8, -2.8), skyRevealRarity, skyRevealRarity === 'SSR' ? 95 : 48, 7.2);
      gachaSfx.playCometShift(skyRevealRarity);
      this.shakeIntensity = skyRevealRarity === 'SSR' ? 0.16 : 0.07;
      this.waterColorProxy.r = shiftPal.rim.r;
      this.waterColorProxy.g = shiftPal.rim.g;
      this.waterColorProxy.b = shiftPal.rim.b;
    }, shiftAt);

    if (skyRevealRarity === 'SSR' || skyRevealRarity === 'SR') {
      tl.fromTo(
        this.fxProxy,
        0.55,
        { bloom: skyRevealRarity === 'SSR' ? 1.75 : 1.3 },
        { bloom: 0.9, ease: 'power2Out' },
        shiftAt,
      );
      tl.fromTo(
        this.fxProxy,
        0.4,
        { chromatic: skyRevealRarity === 'SSR' ? 0.01 : 0.005 },
        { chromatic: 0, ease: 'power3Out' },
        shiftAt,
      );
    }

    // Fade sky out into Pond Sanctuary
    tl.to(this.fxProxy, 0.25, { skyOpacity: 0, ease: 'power2Out' }, skyStart + skyDur - 0.22);

    // =========================================================================
    // ACT 2 (2.35s – 4.65s): Plunge into Mirror Spirit Pond & Volumetric Pillars!
    // =========================================================================
    const pondStart = skyStart + skyDur;
    const pillarStagger = isTen ? 0.13 : 0; // Crisp musical firework cadence!

    tl.addLabel('fountain', pondStart);
    tl.call(() => {
      this.emitPhase('fountain');
      this.skyGroup.visible = false;
      this.pondGroup.visible = true;
      this.fxProxy.pondOpacity = 1;
      this.shakeIntensity = 0.11;
      this.camPos.set(0, portrait ? 3.2 : 2.55, portrait ? 5.9 : 4.2);
      this.camLook.set(0, 0.95, -3.2);
      this.camFovProxy.fov = portrait ? 56 : 44;

      for (const rt of this.orbRuntimes) {
        rt.trailActive = false;
        rt.trail.setOpacity(0);
        rt.trail.mesh.visible = false;
        rt.orb.setRarity(rt.slot.initialPillarRarity, 1.15);
        rt.orb.group.position.set(rt.pondPos.x, -0.45, rt.pondPos.z);
        rt.orb.group.scale.setScalar(isTen ? 0.72 : 1.18);
      }

      gachaSfx.playPondSplash();
      this.callbacks.onSubtitleChange?.({
        speaker: this.plan.openingSpeakerName,
        text: isTen ? '靈潭炸光啦！快數有幾顆紫跟金！' : '靈潭起光了！屏住呼吸看結果！',
      });
    }, 'fountain');

    // Pond shockwave ripple + subtle camera pull-back framing all 10 pillars
    tl.fromTo(this.fxProxy, 1.1, { waterRipple: 0.02 }, { waterRipple: 1.0, ease: 'power2Out' }, pondStart);
    tl.to(this.fxProxy, 0.6, { waterGlow: 0.85, ease: 'power2Out' }, pondStart);
    tl.to(this.camPos, 1.3, { y: portrait ? 2.85 : 2.15, z: portrait ? 6.4 : 4.65, ease: 'power2Out' }, pondStart);

    // Sequential volumetric light pillars & ascending sculptural Spirit Orbs
    for (let i = 0; i < this.orbRuntimes.length; i++) {
      const rt = this.orbRuntimes[i];
      const at = pondStart + 0.1 + i * pillarStagger;
      tl.call(() => {
        rt.pillarMesh.visible = true;
        gachaSfx.playPillarPop(rt.slot.initialPillarRarity, i);
        this.quarksVfx.burstAt(
          new THREE.Vector3(rt.pondPos.x, -0.1, rt.pondPos.z),
          rt.slot.initialPillarRarity,
          isTen ? 22 : 54,
          4.2,
        );
      }, at);
      const pillarOpacity =
        rt.slot.initialPillarRarity === 'N'
          ? 0.42
          : rt.slot.initialPillarRarity === 'R'
            ? 0.72
            : 0.96;
      const pillarHeight =
        rt.slot.initialPillarRarity === 'N'
          ? 0.55
          : rt.slot.initialPillarRarity === 'R'
            ? 0.78
            : 1.0;
      tl.to(rt.pillarState, 0.28, { opacity: pillarOpacity, heightScale: pillarHeight, ease: 'power3Out' }, at);
      tl.to(
        rt.orb.group.position,
        0.52,
        {
          y: rt.pondPos.y + (rt.slot.initialPillarRarity === 'SSR' ? 0.45 : 0.05),
          ease: 'backOut',
        },
        at + 0.05,
      );
    }

    // Generous 1.05s BREATHING HOLD so the player can savor & count every cyan/purple/gold orb!
    const climaxStart = pondStart + 0.1 + this.orbRuntimes.length * pillarStagger + 1.05;
    tl.addLabel('climax', climaxStart);

    // =========================================================================
    // ACT 3: Dynamic Climax (Fakeout 3.4s / Direct SSR 2.5s / SR 1.55s / NR 1.05s)
    // =========================================================================
    let rushStart = climaxStart + 1.05;

    if (this.plan.hasFakeout && this.plan.fakeoutSlotIndex !== null) {
      const fakeRt = this.orbRuntimes[this.plan.fakeoutSlotIndex];
      const cameoId = this.plan.cameoCharId ?? 'ahong';
      const cameoRig = CHARACTER_RIGS[cameoId];

      // --- Slow-Mo Suspense Buildup (1.60s!) ---
      tl.call(() => {
        this.emitPhase('climax');
        this.callbacks.onSubtitleChange?.(null);
        if (this.plan.cameoSpeakerName && this.plan.cameoLine) {
          this.callbacks.onCameoCutIn?.({
            charId: cameoId,
            speakerName: this.plan.cameoSpeakerName,
            standeeAsset: cameoRig?.baseBodyAsset ?? '/assets/papercraft/standees/standee_ahong.webp',
            line: this.plan.cameoLine,
          });
        }
        gachaSfx.playCameoGasp();
        gachaSfx.playTensionRiser();
        this.waterColorProxy.r = 1.65;
        this.waterColorProxy.g = 1.05;
        this.waterColorProxy.b = 0.28;
      }, climaxStart);

      // Dramatic tight camera push-in onto the decoy orb + 3-ring Bagua Mandala expansion
      tl.to(
        this.camPos,
        1.45,
        {
          x: fakeRt.pondPos.x * 0.55,
          y: fakeRt.pondPos.y + 0.35,
          z: fakeRt.pondPos.z + (portrait ? 4.4 : 3.45),
          ease: 'power3Out',
        },
        climaxStart + 0.05,
      );
      tl.to(
        this.camLook,
        1.45,
        {
          x: fakeRt.pondPos.x,
          y: fakeRt.pondPos.y + 0.15,
          z: fakeRt.pondPos.z,
          ease: 'power3Out',
        },
        climaxStart + 0.05,
      );
      tl.to(this.fxProxy, 1.35, { vignette: 0.72, baguaOpacity: 0.95, waterGlow: 1.4, ease: 'power2Out' }, climaxStart + 0.1);
      tl.to(this.baguaRig.group.scale, 1.2, { x: 1.15, y: 1.15, z: 1.15, ease: 'backOut' }, climaxStart + 0.1);

      // Glowing golden energy cracks tear across the decoy orb shell!
      const crackProxy = { v: 0 };
      tl.fromTo(
        crackProxy,
        1.35,
        { v: 0 },
        {
          v: 1,
          ease: 'power2Out',
          onUpdate: () => {
            fakeRt.orb.setCrackProgress(crackProxy.v);
            this.shakeIntensity = 0.03 + crackProxy.v * 0.11;
          },
        },
        climaxStart + 0.2,
      );

      // --- 0.18s Cinematic Hitstop Impact Frame + Branching 3D HDR Lightning ---
      const hitstopAt = climaxStart + 1.6;
      tl.call(() => {
        this.emitPhase('hitstop');
        this.callbacks.onCameoCutIn?.(null);
        this.container.classList.add('gacha-impact-negative');
        this.lightningGroup.position.set(fakeRt.pondPos.x, fakeRt.pondPos.y, fakeRt.pondPos.z);
        this.lightningGroup.visible = true;
        this.fxProxy.bloom = 2.1;
        gachaSfx.playHitstopVacuum();
        this.hitstopRemaining = 0.18;
        tl.setFrozen(true);
      }, hitstopAt);

      // --- Golden Supernova Ascension + 1.47s Euphoria Hold! ---
      const smashAt = hitstopAt + 0.04;
      tl.call(() => {
        this.container.classList.remove('gacha-impact-negative');
        this.lightningGroup.visible = false;
        this.emitPhase('smash');
        this.shakeIntensity = 0.24;

        fakeRt.orb.setCrackProgress(0);
        fakeRt.orb.setRarity('SSR', 1.55);
        fakeRt.pillarMat.uniforms.uColor.value.copy(RARITY_HDR_PALETTE.SSR.core).multiplyScalar(1.3);

        // Massive three.quarks Golden Supernova Burst!
        this.quarksVfx.burstAt(
          new THREE.Vector3(fakeRt.pondPos.x, fakeRt.pondPos.y + 0.2, fakeRt.pondPos.z),
          'SSR',
          140,
          7.8,
        );
        this.quarksVfx.burstAt(
          new THREE.Vector3(fakeRt.pondPos.x, fakeRt.pondPos.y + 0.2, fakeRt.pondPos.z),
          'SSR',
          60,
          3.4,
        );

        this.callbacks.onSubtitleChange?.({
          speaker: this.plan.cameoSpeakerName ?? this.plan.openingSpeakerName,
          text: this.plan.climaxSubtitle,
        });
        if (this.plan.smashHeadline && this.plan.smashSeal) {
          this.callbacks.onSmashChange?.({
            headline: this.plan.smashHeadline,
            seal: this.plan.smashSeal,
          });
        }
        gachaSfx.playThunderFakeoutSmash();
      }, smashAt);

      tl.fromTo(this.fxProxy, 0.75, { chromatic: 0.016, bloom: 2.0 }, { chromatic: 0, bloom: 1.05, ease: 'power3Out' }, smashAt);
      tl.fromTo(this.fxProxy, 1.0, { waterRipple: 0.02 }, { waterRipple: 1.0, ease: 'power2Out' }, smashAt);
      tl.to(fakeRt.orb.group.scale, 0.35, { x: isTen ? 1.35 : 1.65, y: isTen ? 1.35 : 1.65, z: isTen ? 1.35 : 1.65, ease: 'backOut' }, smashAt);
      tl.to(fakeRt.pillarMesh.scale, 0.3, { x: 2.1, z: 2.1, ease: 'power3Out' }, smashAt);
      tl.to(this.camPos, 0.9, { x: 0, y: portrait ? 2.6 : 2.05, z: portrait ? 5.8 : 4.3, ease: 'power2Out' }, smashAt + 0.12);
      tl.to(this.camLook, 0.9, { x: 0, y: 1.15, z: -3.2, ease: 'power2Out' }, smashAt + 0.12);

      rushStart = smashAt + 1.5;
    } else if (this.plan.maxRarity === 'SSR') {
      // --- Direct SSR Molten Gold Ascension (2.45s!) ---
      tl.call(() => {
        this.emitPhase('smash');
        this.shakeIntensity = 0.18;
        this.waterColorProxy.r = 1.65;
        this.waterColorProxy.g = 1.1;
        this.waterColorProxy.b = 0.3;
        this.quarksVfx.burstAt(new THREE.Vector3(0, 1.3, -3.2), 'SSR', 120, 7.2);
        this.callbacks.onSubtitleChange?.({
          speaker: this.plan.openingSpeakerName,
          text: this.plan.climaxSubtitle,
        });
        if (this.plan.smashHeadline && this.plan.smashSeal) {
          this.callbacks.onSmashChange?.({
            headline: this.plan.smashHeadline,
            seal: this.plan.smashSeal,
          });
        }
        gachaSfx.playDirectSsrFanfare();
      }, climaxStart);

      tl.fromTo(this.fxProxy, 0.7, { chromatic: 0.012, bloom: 1.85 }, { chromatic: 0, bloom: 1.0, ease: 'power3Out' }, climaxStart);
      tl.to(this.fxProxy, 0.85, { baguaOpacity: 0.92, vignette: 0.65, waterGlow: 1.45, ease: 'power2Out' }, climaxStart);
      tl.to(this.baguaRig.group.scale, 0.9, { x: 1.15, y: 1.15, z: 1.15, ease: 'backOut' }, climaxStart);
      rushStart = climaxStart + 2.35;
    } else if (this.plan.maxRarity === 'SR') {
      // --- SR Imperial Amethyst Climax (1.55s) ---
      tl.call(() => {
        this.emitPhase('climax');
        this.waterColorProxy.r = 0.95;
        this.waterColorProxy.g = 0.45;
        this.waterColorProxy.b = 1.5;
        this.quarksVfx.burstAt(new THREE.Vector3(0, 1.2, -3.2), 'SR', 64, 5.2);
        this.callbacks.onSubtitleChange?.({
          speaker: this.plan.openingSpeakerName,
          text: this.plan.climaxSubtitle,
        });
        gachaSfx.playSrChord();
      }, climaxStart);
      tl.fromTo(this.fxProxy, 0.55, { bloom: 1.35 }, { bloom: 0.9, ease: 'power2Out' }, climaxStart);
      rushStart = climaxStart + 1.5;
    } else {
      // --- N/R Warm Lantern Climax (1.05s) ---
      tl.call(() => {
        this.emitPhase('climax');
        this.callbacks.onSubtitleChange?.({
          speaker: this.plan.openingSpeakerName,
          text: this.plan.climaxSubtitle,
        });
        gachaSfx.playCommonChime();
      }, climaxStart);
      rushStart = climaxStart + 1.0;
    }

    // =========================================================================
    // ACT 4: Blazing Lens Rush -> Warm Gold-Cream Bloom Flash -> Settlement
    // =========================================================================
    tl.addLabel('rush', rushStart);
    tl.call(() => {
      this.emitPhase('rush');
      this.callbacks.onSmashChange?.(null);
      this.callbacks.onCameoCutIn?.(null);
      gachaSfx.playSwarmRush();
    }, 'rush');

    for (let i = 0; i < this.orbRuntimes.length; i++) {
      const rt = this.orbRuntimes[i];
      tl.to(
        rt.orb.group.position,
        0.42,
        { x: this.camPos.x, y: this.camPos.y, z: this.camPos.z - 0.5, ease: 'expoIn' },
        rushStart + i * 0.018,
      );
      tl.to(rt.pillarState, 0.24, { opacity: 0, ease: 'power2Out' }, rushStart);
    }

    const flashAt = rushStart + 0.36;
    tl.call(() => this.emitPhase('flash'), flashAt);
    tl.to(
      this.fxProxy,
      0.2,
      {
        flash: 1,
        bloom: 2.2,
        ease: 'power2Out',
        onUpdate: () => this.callbacks.onFlashChange?.(this.fxProxy.flash),
      },
      flashAt,
    );

    const settledAt = flashAt + 0.24;
    tl.addLabel('settled', settledAt);
    tl.call(() => this.completeSettlement(false), 'settled');
  }

  private completeSettlement(skipped: boolean): void {
    if (this.settledEmitted || this.disposed) return;
    this.settledEmitted = true;
    this.container.classList.remove('gacha-impact-negative');
    this.callbacks.onSmashChange?.(null);
    this.callbacks.onCameoCutIn?.(null);
    this.callbacks.onSubtitleChange?.(null);
    this.callbacks.onFlashChange?.(0);
    this.emitPhase('settled');
    this.callbacks.onSettled?.({ skipped });
  }

  public skip(): void {
    if (this.disposed) return;
    this.launched = true;
    this.isPointerPulling = false;
    this.autoWindupActive = false;
    this.hitstopRemaining = 0;
    this.shakeIntensity = 0;
    this.container.classList.remove('gacha-impact-negative');
    this.container.style.cursor = '';
    gachaSfx.stopAll();
    if (this.timeline) {
      this.timeline.setFrozen(false);
      this.timeline.seek('settled');
    }
    this.completeSettlement(true);
  }

  public updateAndRender(renderer: THREE.WebGLRenderer, dt: number): void {
    if (this.disposed) return;
    const safeDt = Math.min(0.05, Math.max(0, dt));
    this.elapsed += safeDt;

    // Lazy-init pmndrs/postprocessing HDR Bloom composer on the host WebGLRenderer
    if (!this.postFx) {
      this.postFx = createCinemaPostFx(renderer, this.scene, this.camera, this.reducedMotion);
      this.postFx.resize(this.viewportW, this.viewportH);
    }

    // Charge hint auto-clear
    if (this.chargeHintTimer > 0) {
      this.chargeHintTimer -= safeDt;
      if (this.chargeHintTimer <= 0) {
        this.chargeHint = null;
        this.emitCharge();
      }
    }

    // Tactile Hold-to-Charge progression (when holding on machine/lever)
    if (this.isPointerPulling && !this.launched) {
      this.pullHoldElapsed += safeDt;
      const holdCharge = Math.min(1, this.pullHoldElapsed / 0.85);
      const dragCharge = Math.min(1, this.pullMaxDragPx / PULL_DRAG_DISTANCE_PX);
      this.setChargeLevel(Math.max(dragCharge, holdCharge));
    }

    // Automatic physical 0.72s lever wind-up (for quick tap / Enter / Space)
    if (this.autoWindupActive && !this.launched) {
      this.autoWindupElapsed += safeDt;
      const progress = Math.min(1, this.autoWindupElapsed / 0.72);
      this.setChargeLevel(progress);
      if (progress >= 1) {
        this.autoWindupActive = false;
        this.launchSequence();
      }
    }

    // Real-time Hitstop freeze countdown
    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining -= safeDt;
      if (this.hitstopRemaining <= 0) {
        this.hitstopRemaining = 0;
        this.timeline?.setFrozen(false);
      }
    }

    this.timeline?.advance(safeDt);

    // ===== Per-frame visual polish =====
    if (this.phase === 'idle' || this.phase === 'charging') {
      const px = this.reducedMotion ? 0 : this.pointerNdc.x * 0.28;
      const py = this.reducedMotion ? 0 : this.pointerNdc.y * 0.14;
      const zoomIn = this.charge * 0.65;
      const rattleX = this.charge > 0.05 && !this.reducedMotion ? (Math.random() - 0.5) * 0.09 * this.charge : 0;
      const rattleY = this.charge > 0.05 && !this.reducedMotion ? (Math.random() - 0.5) * 0.06 * this.charge : 0;

      this.machineGroup.position.x = rattleX;
      this.machineGroup.position.y = 0.05 + Math.abs(rattleY);
      this.machineGroup.rotation.z = rattleX * 1.1;

      // HDR aura & dial halo intensify smoothly with lever charge!
      this.machineGlowMat.opacity = 0.3 + this.charge * 0.7;
      this.machineGlowMat.color.setRGB(1.4 + this.charge * 1.5, 0.95 + this.charge * 0.95, 0.4 + this.charge * 0.35);
      const haloScale = 1 + Math.sin(this.elapsed * (4.0 + this.charge * 14.0)) * (0.06 + this.charge * 0.14);
      this.dialHaloMesh.scale.setScalar(haloScale);
      this.dialHaloMesh.rotation.z = -this.charge * Math.PI * 2.5;

      this.boboGroup.position.y = this.reducedMotion
        ? 0.02
        : 0.02 + Math.abs(Math.sin(this.elapsed * (2.6 + this.charge * 5.0))) * (0.07 + this.charge * 0.12);

      this.quarksVfx.setChargeIntensity(this.charge, new THREE.Vector3(0, 1.3, 1.7));

      this.camera.position.set(this.camPos.x + px, this.camPos.y + py, this.camPos.z - zoomIn);
      this.camera.lookAt(this.camLook);
      this.fxProxy.bloom = 0.68 + this.charge * 0.65;
    } else {
      let sx = 0;
      let sy = 0;
      if (!this.reducedMotion && this.shakeIntensity > 0.002) {
        sx = (Math.random() - 0.5) * this.shakeIntensity;
        sy = (Math.random() - 0.5) * this.shakeIntensity;
        this.shakeIntensity *= Math.pow(0.03, safeDt);
      } else {
        this.shakeIntensity = 0;
      }
      this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
      this.camera.lookAt(this.camLook);
    }

    if (Math.abs(this.camera.fov - this.camFovProxy.fov) > 0.05) {
      this.camera.fov = this.camFovProxy.fov;
      this.camera.updateProjectionMatrix();
    }

    // Update backdrops & GLSL shaders
    this.alleyBgMat.opacity = this.fxProxy.alleyOpacity;
    this.skyBgMat.opacity = this.fxProxy.skyOpacity;
    this.pondBgMat.opacity = this.fxProxy.pondOpacity;

    this.waterMat.uniforms.uTime.value = this.elapsed;
    this.waterMat.uniforms.uGlowIntensity.value = this.fxProxy.waterGlow;
    this.waterMat.uniforms.uRipplePhase.value = this.fxProxy.waterRipple;
    this.waterMat.uniforms.uGlowColor.value.setRGB(
      this.waterColorProxy.r,
      this.waterColorProxy.g,
      this.waterColorProxy.b,
    );

    this.baguaRig.setOpacity(this.fxProxy.baguaOpacity);
    if (this.fxProxy.baguaOpacity > 0.01) {
      this.baguaRig.update(safeDt);
    }

    // Update sculptural Spirit Orbs, curved HDR Comet Trails, and Volumetric Pillars
    for (const rt of this.orbRuntimes) {
      rt.orb.update(this.elapsed);
      rt.trail.mat.uniforms.uTime.value = this.elapsed;
      if (rt.trailActive && rt.orb.group.visible) {
        rt.trail.pushPoint(rt.orb.group.position, this.plan.count > 1 ? 0.34 : 0.54);
      }
      rt.pillarMat.uniforms.uTime.value = this.elapsed;
      rt.pillarMat.uniforms.uOpacity.value = rt.pillarState.opacity;
      rt.pillarMesh.scale.y = rt.pillarState.heightScale;
      if (rt.orb.group.visible && (this.phase === 'fountain' || this.phase === 'climax' || this.phase === 'smash')) {
        rt.orb.group.position.y += Math.sin(this.elapsed * 3.4 + rt.slot.index) * 0.0025;
      }
    }

    this.quarksVfx.update(safeDt);

    // Push live postprocessing values & render through HDR Mipmap Bloom composer
    this.postFx.setBloomIntensity(this.fxProxy.bloom);
    this.postFx.setChromaticAberration(this.fxProxy.chromatic);
    this.postFx.setVignette(this.fxProxy.vignette);
    this.postFx.render(this.scene, this.camera, safeDt);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.container.classList.remove('gacha-impact-negative');
    this.container.style.cursor = '';

    this.timeline?.kill();
    this.timeline = null;

    gachaSfx.endTheater();
    this.quarksVfx.dispose();
    this.postFx?.dispose();
    this.postFx = null;

    disposeObject3D(this.scene);
    this.preloadedImages = [];
  }
}
