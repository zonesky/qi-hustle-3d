import * as THREE from 'three';
import { gachaSfx } from '../../audio';
import { COSMETIC_ITEMS_BY_ID } from '../../data/gacha';
import type { Rarity } from '../../types/cosmetics';
import { disposeObject3D } from '../papercraftFactory';
import type { GachaSlotPlan, GachaTheaterPlan } from './director';
import {
  PAPERCRAFT_COLORS,
  RARITY_VISUALS,
  buildAlleyDioramaStage,
  createRarityCapsuleTexture,
  createSpiritPillarMaterial,
  type AlleyStageRefs,
} from './stageAssets';
import { GachaTimeline } from './timeline';

export type GachaTheaterPhase =
  | 'idle'
  | 'chase'
  | 'fountain'
  | 'climax'
  | 'hitstop'
  | 'smash'
  | 'rush'
  | 'flash'
  | 'settled';

export interface GachaTheaterCallbacks {
  onPhaseChange?: (phase: GachaTheaterPhase) => void;
  onSubtitleChange?: (subtitle: { speaker: string | null; text: string } | null) => void;
  onSmashChange?: (smash: { headline: string; seal: string } | null) => void;
  onFlashChange?: (opacity: number) => void;
  onSettled?: (info: { skipped: boolean }) => void;
}

interface CapsuleSlotVisual {
  slot: GachaSlotPlan;
  group: THREE.Group;
  cardMesh: THREE.Mesh;
  cardMat: THREE.MeshBasicMaterial;
  pillarMesh: THREE.Mesh;
  pillarMat: THREE.ShaderMaterial;
  pillarState: { opacity: number; heightScale: number };
  basePos: THREE.Vector3;
  targetPos: THREE.Vector3;
}

export class GachaTheaterController {
  private container: HTMLElement;
  private plan: GachaTheaterPlan;
  private callbacks: GachaTheaterCallbacks;
  private reducedMotion: boolean;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private stage: AlleyStageRefs;
  private timeline: GachaTimeline | null = null;

  private capsuleVisuals: CapsuleSlotVisual[] = [];
  private rarityTextures = new Map<Rarity, THREE.CanvasTexture>();
  private preloadedImages: HTMLImageElement[] = [];

  private phase: GachaTheaterPhase = 'idle';
  private elapsed = 0;
  private pointerNdc = new THREE.Vector2(0, 0);
  private raycaster = new THREE.Raycaster();
  private cranked = false;
  private settledEmitted = false;
  private disposed = false;

  // Hitstop state (real-time countdown while timeline is frozen)
  private hitstopRemaining = 0;
  private shakeIntensity = 0;

  // Camera animation targets
  private camPos = new THREE.Vector3(0, 1.75, 7.6);
  private camLook = new THREE.Vector3(0, 1.05, 1.8);
  private skyColorProxy = { r: 0.918, g: 0.847, b: 0.753 }; // #EAD8C0
  private flashProxy = { opacity: 0 };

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

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PAPERCRAFT_COLORS.afternoonSky);
    this.scene.fog = new THREE.Fog(PAPERCRAFT_COLORS.afternoonSky, 14, 34);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.2, 60);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.stage = buildAlleyDioramaStage(plan.cameoCharId);
    this.scene.add(this.stage.root);

    this.prepareCapsuleVisuals();
    this.preloadSettlementAssets();
    gachaSfx.beginTheater();

    if (options.startSettled) {
      this.skip();
    } else {
      this.emitPhase('idle');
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
  }

  private getRarityTexture(rarity: Rarity): THREE.CanvasTexture {
    let tex = this.rarityTextures.get(rarity);
    if (!tex) {
      tex = createRarityCapsuleTexture(rarity);
      this.rarityTextures.set(rarity, tex);
    }
    return tex;
  }

  private prepareCapsuleVisuals(): void {
    const count = this.plan.slots.length;
    const pondZ = this.stage.pondCenter.z;

    for (let i = 0; i < count; i++) {
      const slot = this.plan.slots[i];
      const initRarity = slot.initialPillarRarity;
      const vis = RARITY_VISUALS[initRarity];

      const group = new THREE.Group();
      const cardTex = this.getRarityTexture(initRarity);
      const cardMat = new THREE.MeshBasicMaterial({
        map: cardTex,
        transparent: true,
        alphaTest: 0.1,
        side: THREE.DoubleSide,
      });
      const cardMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.76), cardMat);
      group.add(cardMesh);
      group.position.set(0, 1.05, 3.85);
      group.scale.setScalar(0.001);
      group.visible = false;
      this.scene.add(group);

      // Semicircular arc around pond for 10x, center for 1x
      let targetX = 0;
      let targetZ = pondZ;
      if (count > 1) {
        const t = i / Math.max(1, count - 1);
        const angle = -Math.PI * 0.42 + t * Math.PI * 0.84;
        const radius = 2.45;
        targetX = Math.sin(angle) * radius;
        targetZ = pondZ - Math.cos(angle) * radius * 0.62 + 0.5;
      }

      const pillarMat = createSpiritPillarMaterial(vis.pillarHex);
      const pillarGeo = new THREE.PlaneGeometry(count > 1 ? 0.95 : 1.55, 6.5);
      pillarGeo.translate(0, 3.25, 0);
      const pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
      pillarMesh.position.set(targetX, 0.06, targetZ);
      pillarMesh.visible = false;
      this.scene.add(pillarMesh);

      this.capsuleVisuals.push({
        slot,
        group,
        cardMesh,
        cardMat,
        pillarMesh,
        pillarMat,
        pillarState: { opacity: 0, heightScale: 0.1 },
        basePos: new THREE.Vector3(0, 1.05, 3.85),
        targetPos: new THREE.Vector3(targetX, 1.35, targetZ),
      });
    }
  }

  private emitPhase(next: GachaTheaterPhase): void {
    this.phase = next;
    this.callbacks.onPhaseChange?.(next);
  }

  public getPhase(): GachaTheaterPhase {
    return this.phase;
  }

  public resize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    // Slightly wider FOV on portrait mobile so 10-pillar arc & machine fit cleanly
    const portrait = w / h < 0.85;
    this.camera.fov = portrait ? 56 : 42;
    this.camera.updateProjectionMatrix();
    if (this.phase === 'idle' && !this.cranked) {
      // Portrait: pull camera back and bring Bobo closer so machine + Bobo both fit
      this.camPos.set(0, portrait ? 2.0 : 1.75, portrait ? 8.6 : 7.6);
      this.camLook.set(portrait ? -0.38 : 0, portrait ? 1.0 : 1.05, 1.8);
      this.stage.boboGroup.position.x = portrait ? -0.82 : -1.35;
      this.stage.boboGroup.position.z = portrait ? 4.25 : 3.95;
    }
  }

  public handlePointerMove(clientX: number, clientY: number): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    if (this.phase === 'idle') {
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const hits = this.raycaster.intersectObject(this.stage.machineGroup, true);
      this.container.style.cursor = hits.length > 0 ? 'pointer' : '';
    } else if (this.container.style.cursor === 'pointer') {
      this.container.style.cursor = '';
    }
  }

  public handlePointerDown(clientX: number, clientY: number): boolean {
    if (this.disposed || this.phase !== 'idle') return false;
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObject(this.stage.machineGroup, true);
    if (hits.length > 0) {
      this.triggerCrank();
      return true;
    }
    return false;
  }

  public triggerCrank(): void {
    if (this.disposed || this.cranked || this.phase !== 'idle') return;
    this.cranked = true;
    this.container.style.cursor = '';

    gachaSfx.playCrank();

    if (this.reducedMotion) {
      this.runReducedMotionTimeline();
    } else {
      this.buildMainTimeline();
    }
  }

  private runReducedMotionTimeline(): void {
    const tl = new GachaTimeline();
    this.timeline = tl;

    tl.call(() => {
      this.emitPhase('chase');
      this.callbacks.onSubtitleChange?.({
        speaker: this.plan.openingSpeakerName,
        text: this.plan.openingLine,
      });
    }, 0);

    tl.to(this.stage.crankHandleGroup.rotation, 0.25, { z: -Math.PI * 1.5, ease: 'power2Out' }, 0);
    tl.to(
      this.camPos,
      0.45,
      { x: 0, y: 2.2, z: 3.8, ease: 'sineInOut' },
      0.05,
    );
    tl.to(
      this.camLook,
      0.45,
      { x: 0, y: 1.2, z: this.stage.pondCenter.z, ease: 'sineInOut' },
      0.05,
    );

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
    }, 0.28);

    tl.addLabel('settled', 0.65);
    tl.call(() => {
      this.completeSettlement(false);
    }, 'settled');
  }

  private buildMainTimeline(): void {
    const tl = new GachaTimeline();
    this.timeline = tl;
    const isTen = this.plan.count > 1;
    const chaseDur = isTen ? 1.45 : 1.0;

    // --- Phase 1 & 2: Crank jolt + Alley Chase to Spirit Tea Pond ---
    tl.call(() => {
      this.emitPhase('chase');
      this.shakeIntensity = 0.08;
      this.callbacks.onSubtitleChange?.({
        speaker: this.plan.openingSpeakerName,
        text: this.plan.openingLine,
      });
      gachaSfx.playChase(this.plan.count);
    }, 0);

    tl.to(this.stage.crankHandleGroup.rotation, 0.26, { z: -Math.PI * 2, ease: 'backOut' }, 0);
    tl.to(this.stage.machineGroup.rotation, 0.12, { z: 0.08, ease: 'power2Out' }, 0);
    tl.to(this.stage.machineGroup.rotation, 0.16, { z: -0.06, ease: 'power2Out' }, 0.12);
    tl.to(this.stage.machineGroup.rotation, 0.18, { z: 0, ease: 'backOut' }, 0.28);
    tl.to(this.stage.machineGroup.position, 0.12, { y: 0.22, ease: 'power2Out' }, 0.04);
    tl.to(this.stage.machineGroup.position, 0.22, { y: 0, ease: 'backOut' }, 0.16);

    // Bobo hops excitedly and chases
    tl.to(this.stage.boboGroup.position, 0.2, { y: 0.48, ease: 'power2Out' }, 0.12);
    tl.to(this.stage.boboGroup.position, 0.2, { y: 0, ease: 'power2Out' }, 0.32);
    tl.to(
      this.stage.boboGroup.position,
      chaseDur * 0.75,
      { x: -3.6, z: 2.4, ease: 'power2Out' },
      0.22,
    );

    // Camera swoops down the alley behind the escaping capsules
    tl.to(
      this.camPos,
      chaseDur,
      { x: 0, y: isTen ? 3.25 : 2.35, z: isTen ? 1.2 : 0.4, ease: 'power2Out' },
      0.16,
    );
    tl.to(
      this.camLook,
      chaseDur,
      { x: 0, y: 1.05, z: this.stage.pondCenter.z, ease: 'power2Out' },
      0.16,
    );

    // Capsules launch out of machine and arc into the pond
    for (let i = 0; i < this.capsuleVisuals.length; i++) {
      const cap = this.capsuleVisuals[i];
      const stagger = isTen ? i * 0.055 : 0;
      const spreadX = isTen ? ((i % 2 === 0 ? 1 : -1) * (0.4 + (i % 5) * 0.32)) : 0;
      tl.call(() => {
        cap.group.visible = true;
      }, 0.14 + stagger);
      tl.fromTo(
        cap.group.scale,
        0.18,
        { x: 0.05, y: 0.05, z: 0.05 },
        { x: 1, y: 1, z: 1, ease: 'backOut' },
        0.14 + stagger,
      );
      tl.to(
        cap.group.position,
        chaseDur * 0.45,
        { x: spreadX, y: 2.35 + (i % 3) * 0.25, z: -0.8, ease: 'power2Out' },
        0.16 + stagger,
      );
      tl.to(
        cap.group.position,
        chaseDur * 0.45,
        {
          x: cap.targetPos.x,
          y: 0.25,
          z: cap.targetPos.z,
          ease: 'power4In',
        },
        0.16 + stagger + chaseDur * 0.45,
      );
    }

    // Pond splash & ripple rings
    const fountainStart = chaseDur + 0.12;
    tl.addLabel('fountain', fountainStart);
    tl.call(() => {
      this.emitPhase('fountain');
      this.shakeIntensity = 0.05;
      gachaSfx.playPondSplash();
      this.stage.rippleRings.forEach((ring, idx) => {
        ring.scale.setScalar(1);
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.85;
        tl.to(ring.scale, 0.75, { x: 6.5 + idx * 1.4, y: 6.5 + idx * 1.4, ease: 'power2Out' }, fountainStart + idx * 0.08);
        tl.to(ring.material, 0.75, { opacity: 0, ease: 'power2Out' }, fountainStart + idx * 0.08);
      });
    }, 'fountain');

    // --- Phase 3: 1-pillar / 10-pillar Rarity Fountain ---
    const pillarStagger = isTen ? 0.075 : 0;
    for (let i = 0; i < this.capsuleVisuals.length; i++) {
      const cap = this.capsuleVisuals[i];
      const at = fountainStart + i * pillarStagger;
      tl.call(() => {
        cap.pillarMesh.visible = true;
        gachaSfx.playPillarPop(cap.slot.initialPillarRarity, i);
      }, at);
      tl.to(cap.pillarState, 0.22, { opacity: 0.92, heightScale: 1, ease: 'power3Out' }, at);
      tl.to(
        cap.group.position,
        0.38,
        { y: cap.targetPos.y + (cap.slot.initialPillarRarity === 'SSR' ? 0.55 : 0.15), ease: 'backOut' },
        at + 0.04,
      );
    }

    const climaxStart = fountainStart + this.capsuleVisuals.length * pillarStagger + 0.45;
    tl.addLabel('climax', climaxStart);

    // --- Phase 4: Dynamic Climax (Fakeout vs Direct SSR vs SR vs N/R) ---
    let rushStart = climaxStart + 0.95;

    if (this.plan.hasFakeout && this.plan.fakeoutSlotIndex !== null) {
      const fakeCap = this.capsuleVisuals[this.plan.fakeoutSlotIndex];

      // Cameo pops up from pond bank with warning line
      tl.call(() => {
        this.emitPhase('climax');
        if (this.stage.cameoGroup) {
          this.stage.cameoGroup.visible = true;
        }
        if (this.plan.cameoSpeakerName && this.plan.cameoLine) {
          this.callbacks.onSubtitleChange?.({
            speaker: this.plan.cameoSpeakerName,
            text: this.plan.cameoLine,
          });
        }
        gachaSfx.playCameoGasp();
        gachaSfx.playTensionRiser();
      }, climaxStart);

      if (this.stage.cameoGroup) {
        tl.to(
          this.stage.cameoGroup.position,
          0.32,
          { y: 0, ease: 'backOut' },
          climaxStart,
        );
      }

      // Sky darkens to warm lacquer night (#2A170D), Bagua spins, camera pushes toward fakeout capsule
      tl.to(this.skyColorProxy, 0.5, { r: 0.165, g: 0.09, b: 0.051, ease: 'power2Out' }, climaxStart + 0.1);
      tl.to(this.stage.baguaMesh.material, 0.4, { opacity: 0.92, ease: 'power2Out' }, climaxStart + 0.1);
      tl.to(this.stage.baguaMesh.scale, 0.55, { x: 1.28, y: 1.28, ease: 'backOut' }, climaxStart + 0.1);
      tl.to(
        this.camPos,
        0.55,
        { x: fakeCap.targetPos.x * 0.45, y: 2.05, z: fakeCap.targetPos.z + 4.3, ease: 'power3Out' },
        climaxStart + 0.12,
      );
      tl.to(
        this.camLook,
        0.55,
        { x: fakeCap.targetPos.x, y: fakeCap.targetPos.y + 0.35, z: fakeCap.targetPos.z, ease: 'power3Out' },
        climaxStart + 0.12,
      );

      // Hitstop at climaxStart + 0.72 (0.14s freeze + negative filter + lightning)
      const hitstopAt = climaxStart + 0.72;
      tl.call(() => {
        this.emitPhase('hitstop');
        this.container.classList.add('gacha-impact-negative');
        this.stage.lightningGroup.position.set(fakeCap.targetPos.x, fakeCap.targetPos.y, fakeCap.targetPos.z);
        this.stage.lightningGroup.visible = true;
        gachaSfx.playHitstopVacuum();
        this.hitstopRemaining = 0.14;
        tl.setFrozen(true);
      }, hitstopAt);

      // Smash immediately after hitstop unfreezes
      const smashAt = hitstopAt + 0.04;
      tl.call(() => {
        this.container.classList.remove('gacha-impact-negative');
        this.stage.lightningGroup.visible = false;
        this.emitPhase('smash');
        this.shakeIntensity = 0.18;

        // Morph decoy capsule & pillar to SSR Gold
        fakeCap.cardMat.map = this.getRarityTexture('SSR');
        fakeCap.cardMat.needsUpdate = true;
        fakeCap.pillarMat.uniforms.uColor.value.setHex(RARITY_VISUALS.SSR.pillarHex);

        this.stage.confetti.burst(
          new THREE.Vector3(fakeCap.targetPos.x, fakeCap.targetPos.y + 0.4, fakeCap.targetPos.z),
          64,
          6.8,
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

      tl.to(fakeCap.group.scale, 0.28, { x: 1.55, y: 1.55, z: 1.55, ease: 'backOut' }, smashAt);
      rushStart = smashAt + 0.95;
    } else if (this.plan.maxRarity === 'SSR') {
      // Direct SSR Golden Climax
      tl.call(() => {
        this.emitPhase('climax');
        this.shakeIntensity = 0.12;
        this.stage.confetti.burst(new THREE.Vector3(0, 1.8, this.stage.pondCenter.z), 56, 6.0);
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

      tl.to(this.skyColorProxy, 0.45, { r: 0.165, g: 0.09, b: 0.051, ease: 'power2Out' }, climaxStart);
      tl.to(this.stage.baguaMesh.material, 0.35, { opacity: 0.9, ease: 'power2Out' }, climaxStart);
      tl.to(this.stage.baguaMesh.scale, 0.45, { x: 1.25, y: 1.25, ease: 'backOut' }, climaxStart);
      rushStart = climaxStart + 1.05;
    } else if (this.plan.maxRarity === 'SR') {
      // SR Twilight Plum Climax
      tl.call(() => {
        this.emitPhase('climax');
        this.stage.confetti.burst(new THREE.Vector3(0, 1.6, this.stage.pondCenter.z), 28, 4.2);
        this.callbacks.onSubtitleChange?.({
          speaker: this.plan.openingSpeakerName,
          text: this.plan.climaxSubtitle,
        });
        gachaSfx.playSrChord();
      }, climaxStart);
      tl.to(this.skyColorProxy, 0.45, { r: 0.294, g: 0.188, b: 0.345, ease: 'power2Out' }, climaxStart);
      rushStart = climaxStart + 0.85;
    } else {
      // N/R Sunny Afternoon Climax
      tl.call(() => {
        this.emitPhase('climax');
        this.callbacks.onSubtitleChange?.({
          speaker: this.plan.openingSpeakerName,
          text: this.plan.climaxSubtitle,
        });
        gachaSfx.playCommonChime();
      }, climaxStart);
      rushStart = climaxStart + 0.7;
    }

    // --- Phase 5: Swarm Rush into Camera + Cream-White Flash -> Settled ---
    tl.addLabel('rush', rushStart);
    tl.call(() => {
      this.emitPhase('rush');
      this.callbacks.onSmashChange?.(null);
      gachaSfx.playSwarmRush();
    }, 'rush');

    for (let i = 0; i < this.capsuleVisuals.length; i++) {
      const cap = this.capsuleVisuals[i];
      tl.to(
        cap.group.position,
        0.34,
        { x: this.camPos.x, y: this.camPos.y, z: this.camPos.z - 0.6, ease: 'expoIn' },
        rushStart + i * 0.015,
      );
      tl.to(cap.pillarState, 0.2, { opacity: 0, ease: 'power2Out' }, rushStart);
    }

    const flashAt = rushStart + 0.3;
    tl.call(() => {
      this.emitPhase('flash');
    }, flashAt);
    tl.to(
      this.flashProxy,
      0.16,
      {
        opacity: 1,
        ease: 'power2Out',
        onUpdate: () => this.callbacks.onFlashChange?.(this.flashProxy.opacity),
      },
      flashAt,
    );

    const settledAt = flashAt + 0.18;
    tl.addLabel('settled', settledAt);
    tl.call(() => {
      this.completeSettlement(false);
    }, 'settled');
  }

  private completeSettlement(skipped: boolean): void {
    if (this.settledEmitted || this.disposed) return;
    this.settledEmitted = true;
    this.container.classList.remove('gacha-impact-negative');
    this.callbacks.onSmashChange?.(null);
    this.callbacks.onSubtitleChange?.(null);
    this.callbacks.onFlashChange?.(0);
    this.emitPhase('settled');
    this.callbacks.onSettled?.({ skipped });
  }

  public skip(): void {
    if (this.disposed) return;
    this.cranked = true;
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

    // Handle Hitstop freeze countdown in real-time
    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining -= safeDt;
      if (this.hitstopRemaining <= 0) {
        this.hitstopRemaining = 0;
        this.timeline?.setFrozen(false);
      }
    }

    this.timeline?.advance(safeDt);

    // Idle parallax & gentle capsule bobbing
    if (this.phase === 'idle') {
      const px = this.reducedMotion ? 0 : this.pointerNdc.x * 0.35;
      const py = this.reducedMotion ? 0 : this.pointerNdc.y * 0.18;
      this.camera.position.set(this.camPos.x + px, this.camPos.y + py, this.camPos.z);
      this.camera.lookAt(this.camLook);
      this.stage.boboGroup.position.y = this.reducedMotion
        ? 0
        : Math.abs(Math.sin(this.elapsed * 2.6)) * 0.08;
      const pulse = this.reducedMotion ? 1 : 1 + Math.sin(this.elapsed * 4.2) * 0.08;
      this.stage.crankHandleGroup.scale.set(pulse, pulse, 1);
    } else {
      // Camera shake decay
      let sx = 0;
      let sy = 0;
      if (!this.reducedMotion && this.shakeIntensity > 0.002) {
        sx = (Math.random() - 0.5) * this.shakeIntensity;
        sy = (Math.random() - 0.5) * this.shakeIntensity;
        this.shakeIntensity *= Math.pow(0.02, safeDt);
      } else {
        this.shakeIntensity = 0;
      }
      this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
      this.camera.lookAt(this.camLook);
    }

    // Update shader pillars & Bagua rotation
    for (const cap of this.capsuleVisuals) {
      cap.pillarMat.uniforms.uTime.value = this.elapsed;
      cap.pillarMat.uniforms.uOpacity.value = cap.pillarState.opacity;
      cap.pillarMesh.scale.y = cap.pillarState.heightScale;
      if (cap.group.visible && this.phase === 'fountain') {
        cap.group.rotation.y = Math.sin(this.elapsed * 3.0 + cap.slot.index) * 0.15;
      }
    }

    if ((this.stage.baguaMesh.material as THREE.MeshBasicMaterial).opacity > 0.01) {
      this.stage.baguaMesh.rotation.z += safeDt * 0.85;
    }

    // Update sky color
    const bg = this.scene.background as THREE.Color;
    bg.setRGB(this.skyColorProxy.r, this.skyColorProxy.g, this.skyColorProxy.b);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(bg);
    }
    // Gradient sky tint: afternoon -> white, SR -> twilight plum, SSR -> warm lacquer
    this.stage.skyMat.color.setRGB(
      Math.min(1, this.skyColorProxy.r / 0.918),
      Math.min(1, this.skyColorProxy.g / 0.847),
      Math.min(1, this.skyColorProxy.b / 0.753),
    );

    this.stage.confetti.update(safeDt);

    renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.container.classList.remove('gacha-impact-negative');
    this.container.style.cursor = '';

    this.timeline?.kill();
    this.timeline = null;

    gachaSfx.endTheater();

    for (const tex of this.rarityTextures.values()) {
      tex.dispose();
    }
    this.rarityTextures.clear();
    this.preloadedImages = [];

    disposeObject3D(this.scene);
  }
}
