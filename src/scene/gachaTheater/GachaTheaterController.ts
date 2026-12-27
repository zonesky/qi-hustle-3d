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
  createContactShadowTexture,
  createQuarksVfxBank,
  createShowcaseSunburstMaterial,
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

export interface GachaShowcaseAnchor {
  index: number;
  x: number;
  y: number;
  sizePx: number;
  revealed: boolean;
}

export interface GachaTheaterCallbacks {
  onPhaseChange?: (phase: GachaTheaterPhase) => void;
  onSubtitleChange?: (subtitle: { speaker: string | null; text: string } | null) => void;
  onSmashChange?: (smash: { headline: string; seal: string } | null) => void;
  onFlashChange?: (opacity: number) => void;
  onChargeChange?: (info: { charge: number; isPulling: boolean; hint: string | null }) => void;
  onCameoCutIn?: (cutIn: GachaCameoCutIn | null) => void;
  onShowcaseAnchorsChange?: (anchors: GachaShowcaseAnchor[]) => void;
  onSettled?: (info: { skipped: boolean }) => void;
}

interface ShowcaseItemRuntime {
  index: number;
  rarity: Rarity;
  group: THREE.Group;
  sunburstMesh: THREE.Mesh;
  sunburstMat: THREE.ShaderMaterial;
  itemMesh: THREE.Mesh;
  itemMat: THREE.MeshBasicMaterial;
  basePos: THREE.Vector3;
  revealed: boolean;
  revealAnim: number; // 0 -> 1 spring scale pop
  revealDelay: number;
  burstFired: boolean;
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

  // 3 Real High-Craft Cinema Backdrop Acts + Permanent Seamless Sky Dome (zero black void!)
  private alleyGroup = new THREE.Group();
  private skyGroup = new THREE.Group();
  private pondGroup = new THREE.Group();
  private showcaseGroup = new THREE.Group();

  private skyDomeMat!: THREE.MeshBasicMaterial;
  private skyDomeMesh!: THREE.Mesh;
  private alleyBgMat!: THREE.MeshBasicMaterial;
  private skyBgMat!: THREE.MeshBasicMaterial;
  private pondBgMat!: THREE.MeshBasicMaterial;
  private machineGroup!: THREE.Group;
  private machineBaseY = -0.36;
  private boboBaseY = -0.44;
  private boboBaseScale = 1.0;
  private machineGlowMat!: THREE.MeshBasicMaterial;
  private dialHaloMesh!: THREE.Mesh;
  private boboGroup!: THREE.Group;
  private boboShadowMesh!: THREE.Mesh;
  private waterMat!: THREE.ShaderMaterial;
  private pondFloorGlowMat!: THREE.MeshBasicMaterial;
  private pondFloorGlowMesh!: THREE.Mesh;
  private pondShockRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; state: { scale: number; opacity: number } }> = [];
  private baguaRig!: BaguaMandalaRig;
  private lightningGroup!: THREE.Group;

  private orbRuntimes: OrbSlotRuntime[] = [];
  private showcaseRuntimes: ShowcaseItemRuntime[] = [];
  private focusedShowcaseIndex: number | null = null;
  private showcaseActive = false;
  private showcaseElapsed = 0;
  private lastAnchorEmitKey = '';
  private preloadedImages: HTMLImageElement[] = [];
  private pendingTimers = new Set<number>();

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
    this.prepareShowcaseRuntimes();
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
    bottomPadFrac = 0,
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
    mesh.position.y = height * (0.5 - bottomPadFrac);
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

    // ===== PERMANENT FULL-SPHERE STARRY SKY DOME (Zero black void at ANY pitch or aspect!) =====
    this.skyDomeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x9fb2d8),
      side: THREE.BackSide,
      depthWrite: false,
    });
    loadPathTexture('/assets/papercraft/diorama/gacha_sky_nebula.jpg', (tex) => {
      if (this.disposed) return;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      this.skyDomeMat.map = tex;
      this.skyDomeMat.needsUpdate = true;
    });
    this.skyDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(48, 36, 24), this.skyDomeMat);
    this.skyDomeMesh.rotation.y = Math.PI * 0.5;
    this.skyDomeMesh.renderOrder = -10;
    this.scene.add(this.skyDomeMesh);

    // ===== ACT 0: Grounded Twilight Miniature Taiwanese Alley (alley_bg_empty.webp) =====
    const alleyBg = this.createBackdropPlane(
      '/assets/papercraft/diorama/alley_bg_empty.webp',
      28,
      15.75,
      -5.5,
      1,
    );
    alleyBg.mesh.position.set(0, 1.55, -5.5);
    this.alleyBgMat = alleyBg.mat;
    this.alleyGroup.add(alleyBg.mesh);

    // Photographic Grounded Contact Shadows hugging the stone cobblestones directly under the machine base & Bobo's shoes
    // (angled at -0.45 rad so perspective renders a natural dark-cocoa cast shadow instead of an invisible edge-on sliver)
    const shadowTex = createContactShadowTexture();
    const machineShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    const machineShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.52), machineShadowMat);
    machineShadow.rotation.x = -0.48;
    machineShadow.position.set(0, this.machineBaseY + 0.03, 1.6);
    machineShadow.renderOrder = 2;
    this.alleyGroup.add(machineShadow);

    const boboShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.boboShadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.36), boboShadowMat);
    this.boboShadowMesh.rotation.x = -0.48;
    this.boboShadowMesh.position.set(-1.52, this.boboBaseY + 0.01, 1.9);
    this.boboShadowMesh.renderOrder = 2;
    this.alleyGroup.add(this.boboShadowMesh);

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
    const auraPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5), this.machineGlowMat);
    auraPlane.position.set(0, 0.92, 1.15);
    this.alleyGroup.add(auraPlane);

    // Hand-painted 3D Papercraft Gacha Machine standing directly on the cobblestone alley via its own rounded bronze base
    this.machineGroup = this.createIllustratedStandee(
      '/assets/papercraft/diorama/prop_gacha_machine.webp',
      2.34,
      2.86,
      0.1016,
    );
    this.machineGroup.name = 'gacha_machine_hit';
    this.machineGroup.position.set(0, this.machineBaseY, 1.65);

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
    this.dialHaloMesh.position.set(0, 0.61, 0.06);
    this.machineGroup.add(this.dialHaloMesh);
    this.alleyGroup.add(this.machineGroup);

    // Bobo standing firmly with both brown shoes planted on the foreground cobblestones beside the machine
    this.boboGroup = this.createIllustratedStandee(
      '/assets/papercraft/standees/standee_bobo.webp',
      1.56,
      1.98,
      0.125,
    );
    this.boboGroup.position.set(-1.52, this.boboBaseY, 1.95);
    this.alleyGroup.add(this.boboGroup);
    this.scene.add(this.alleyGroup);

    // ===== ACT 1: Shinkai x Genshin x Jiufen Starry Wish Sky (oversized hero backdrop over Sky Dome) =====
    const skyBg = this.createBackdropPlane(
      '/assets/papercraft/diorama/gacha_sky_nebula.jpg',
      38,
      21.4,
      -10.5,
      0,
    );
    skyBg.mesh.position.set(0, 1.6, -10.5);
    this.skyBgMat = skyBg.mat;
    this.skyGroup.add(skyBg.mesh);
    this.skyGroup.visible = false;
    this.scene.add(this.skyGroup);

    // ===== ACT 2 & 3: Starlit Spirit Tea Pond Sanctuary + Custom GLSL Reflective Water Pond =====
    const pondBg = this.createBackdropPlane(
      '/assets/papercraft/diorama/gacha_pond_sanctuary.webp',
      29,
      16.3,
      -9.5,
      0,
    );
    pondBg.mesh.position.set(0, 1.45, -9.5);
    this.pondBgMat = pondBg.mat;
    this.pondGroup.add(pondBg.mesh);

    // Custom GLSL Mirror Water Pond Surface (enlarged to 9.6 radius so bird's-eye dive view has zero hard edge!)
    this.waterMat = createSpiritWaterPondMaterial();
    const waterGeo = new THREE.CircleGeometry(9.6, 64);
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.set(0, -0.35, -3.2);
    this.pondGroup.add(waterMesh);

    // Submerged Glowing Lakebed Core (throbs & shifts color beneath the pond surface during underwater brew!)
    this.pondFloorGlowMat = new THREE.MeshBasicMaterial({
      map: auraTex,
      color: new THREE.Color(0.45, 1.35, 1.95),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.pondFloorGlowMesh = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), this.pondFloorGlowMat);
    this.pondFloorGlowMesh.rotation.x = -Math.PI / 2;
    this.pondFloorGlowMesh.position.set(0, -0.31, -3.2);
    this.pondGroup.add(this.pondFloorGlowMesh);

    // 3 Concentric Expanding HDR 3D Shockwave Rings radiating across the pond during lakebed trembling
    for (let r = 0; r < 3; r++) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.55, 1.45, 2.1),
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.88, 0.98, 56), ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.set(0, -0.29 + r * 0.004, -3.2);
      ringMesh.scale.setScalar(0.35);
      ringMesh.visible = false;
      this.pondGroup.add(ringMesh);
      this.pondShockRings.push({
        mesh: ringMesh,
        mat: ringMat,
        state: { scale: 0.35, opacity: 0 },
      });
    }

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

    this.showcaseGroup.visible = false;
    this.scene.add(this.showcaseGroup);
  }

  private prepareShowcaseRuntimes(): void {
    const count = this.plan.records.length;
    const isSingle = count === 1;

    for (let i = 0; i < count; i++) {
      const rec = this.plan.records[i];
      const item = COSMETIC_ITEMS_BY_ID[rec.itemId];
      const group = new THREE.Group();
      group.visible = false;

      // Rotating Volumetric HDR Sunburst Halo behind floating cosmetic
      const sunburstMat = createShowcaseSunburstMaterial(rec.rarity);
      const haloSize = isSingle ? 4.35 : 2.15;
      const sunburstMesh = new THREE.Mesh(new THREE.PlaneGeometry(haloSize, haloSize), sunburstMat);
      sunburstMesh.position.z = -0.08;
      group.add(sunburstMesh);

      // Full-Artwork Floating 3D Cosmetic Item (crisp sRGB, toneMapped so colors stay true!)
      const itemMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        alphaTest: 0.02,
        side: THREE.DoubleSide,
      });
      if (item?.assetPath) {
        loadPathTexture(item.assetPath, (tex) => {
          if (this.disposed) return;
          itemMat.map = tex;
          itemMat.needsUpdate = true;
        });
      }
      const itemSize = isSingle ? 2.25 : 1.08;
      const itemMesh = new THREE.Mesh(new THREE.PlaneGeometry(itemSize, itemSize), itemMat);
      itemMesh.position.z = 0.04;
      group.add(itemMesh);

      this.showcaseGroup.add(group);
      this.showcaseRuntimes.push({
        index: i,
        rarity: rec.rarity,
        group,
        sunburstMesh,
        sunburstMat,
        itemMesh,
        itemMat,
        basePos: new THREE.Vector3(),
        revealed: false,
        revealAnim: 0,
        revealDelay: isSingle ? 0 : i * 0.036,
        burstFired: false,
      });
    }
  }

  private layoutShowcasePositions(): void {
    const count = this.showcaseRuntimes.length;
    if (count === 0) return;
    const portrait = this.viewportW / this.viewportH < 0.85;
    const isSingle = count === 1;

    if (isSingle) {
      const rt = this.showcaseRuntimes[0];
      rt.basePos.set(0, portrait ? 1.72 : 1.65, -1.35);
      rt.group.position.copy(rt.basePos);
      return;
    }

    for (let i = 0; i < count; i++) {
      const rt = this.showcaseRuntimes[i];
      if (portrait) {
        // Mobile 5 rows x 2 columns floating cleanly in open pond night sky
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = col === 0 ? -0.94 : 0.94;
        const y = 3.12 - row * 0.84;
        rt.basePos.set(x, y, -1.35);
        rt.itemMesh.scale.setScalar(0.8);
        rt.sunburstMesh.scale.setScalar(0.75);
      } else {
        // Desktop 2 rows x 5 columns floating gracefully above the shimmering Starlit Pond
        const col = i % 5;
        const row = Math.floor(i / 5);
        const x = (col - 2) * 1.46;
        const y = row === 0 ? 2.48 : 0.94;
        const z = -1.35 + Math.abs(col - 2) * 0.08;
        rt.basePos.set(x, y, z);
        rt.itemMesh.scale.setScalar(1.0);
        rt.sunburstMesh.scale.setScalar(1.0);
      }
      rt.group.position.copy(rt.basePos);
    }
  }

  public focusShowcaseSlot(index: number | null): void {
    this.focusedShowcaseIndex = index;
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

    if (this.phase === 'idle' || this.phase === 'charging') {
      this.camFovProxy.fov = portrait ? 54 : 42;
      this.camera.fov = this.camFovProxy.fov;
      this.camera.updateProjectionMatrix();
      this.camPos.set(0, portrait ? 1.15 : 1.05, portrait ? 7.5 : 6.3);
      this.camLook.set(portrait ? -0.14 : 0, 0.82, 0.6);
      const boboX = portrait ? -0.98 : -1.52;
      const boboZ = portrait ? 1.95 : 1.95;
      this.boboBaseScale = portrait ? 0.84 : 1.0;
      this.boboGroup.position.set(boboX, this.boboBaseY, boboZ);
      this.boboGroup.scale.setScalar(this.boboBaseScale);
      if (this.boboShadowMesh) {
        this.boboShadowMesh.position.set(boboX, this.boboBaseY + 0.01, boboZ - 0.05);
        this.boboShadowMesh.scale.setScalar(this.boboBaseScale);
      }
    } else if (this.showcaseActive) {
      this.applyShowcaseFraming();
    } else {
      this.camera.updateProjectionMatrix();
    }
  }

  private applyShowcaseFraming(): void {
    const portrait = this.viewportW / this.viewportH < 0.85;
    const isSingle = this.showcaseRuntimes.length === 1;
    this.camFovProxy.fov = portrait ? 54 : 44;
    this.camera.fov = this.camFovProxy.fov;
    this.camera.updateProjectionMatrix();
    if (isSingle) {
      this.camPos.set(0, portrait ? 1.72 : 1.65, portrait ? 5.6 : 4.5);
      this.camLook.set(0, portrait ? 1.48 : 1.45, -1.35);
    } else {
      this.camPos.set(0, portrait ? 1.68 : 1.78, portrait ? 6.5 : 5.35);
      this.camLook.set(0, portrait ? 1.48 : 1.52, -1.35);
    }
    this.layoutShowcasePositions();
    this.lastAnchorEmitKey = '';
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

    // Machine jumps & recoils on its walnut pedestal, camera smoothly glides forward & tilts gently into the permanent Starry Sky Dome (ZERO black edge!)
    tl.to(this.machineGroup.position, 0.12, { y: this.machineBaseY + 0.22, ease: 'power2Out' }, 0);
    tl.to(this.machineGroup.position, 0.25, { y: this.machineBaseY, ease: 'backOut' }, 0.12);
    tl.to(this.boboGroup.position, 0.18, { y: this.boboBaseY + 0.42, ease: 'power2Out' }, 0.06);
    tl.to(this.boboGroup.position, 0.24, { y: this.boboBaseY, ease: 'power2Out' }, 0.24);
    tl.to(this.camPos, 0.5, { y: 1.55, z: 5.1, ease: 'power2Out' }, 0.06);
    tl.to(this.camLook, 0.5, { y: 2.35, z: -2.0, ease: 'power2Out' }, 0.06);
    tl.to(this.fxProxy, 0.42, { alleyOpacity: 0, ease: 'power2Out' }, 0.12);

    // =========================================================================
    // ACT 1B (0.46s – 1.62s): Starry Night Sky Milky Way Glide
    // =========================================================================
    const skyStart = 0.46;
    const skyDur = 1.16;
    tl.call(() => {
      this.alleyGroup.visible = false;
      this.skyGroup.visible = true;
      this.pondGroup.visible = false;
      this.camPos.set(-1.1, 0.9, 6.9);
      this.camLook.set(-1.2, 2.0, -4.0);
      this.camFovProxy.fov = portrait ? 54 : 44;

      for (const rt of this.orbRuntimes) {
        rt.orb.setMode('comet');
        rt.orb.setRarity('R', 1.2);
        rt.orb.group.position.copy(rt.arcStart);
        rt.orb.group.scale.setScalar(isTen ? 0.68 : 1.05);
        rt.orb.group.visible = true;
        rt.trail.reset(rt.arcStart);
        rt.trail.setColor(RARITY_HDR_PALETTE.R.trail);
        rt.trail.setOpacity(0.95);
        rt.trail.mesh.visible = true;
        rt.trailActive = true;
      }
      gachaSfx.playSkyAscent(this.plan.count);
    }, skyStart);

    tl.to(this.fxProxy, 0.28, { skyOpacity: 1, ease: 'power2Out' }, skyStart);
    tl.fromTo(this.camPos, skyDur, { x: -1.1, y: 0.9, z: 6.9 }, { x: 0.65, y: 1.85, z: 5.9, ease: 'sineInOut' }, skyStart);
    tl.fromTo(this.camLook, skyDur, { x: -1.2, y: 2.0, z: -4.0 }, { x: 0.45, y: 1.35, z: -4.0, ease: 'sineInOut' }, skyStart);

    // High-altitude Milky Way sweep rising to the sky apex before turning downward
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
            const stagger = isTen ? i * 0.028 : 0;
            const localP = Math.max(0, Math.min(1, (p - stagger) / Math.max(0.25, 1 - stagger * 0.7)));
            const inv = 1 - localP;
            const endPtX = rt.pondPos.x * 0.42;
            const endPtY = 1.6;
            const endPtZ = -3.1;
            const x = inv * inv * rt.arcStart.x + 2 * inv * localP * rt.arcPeak.x + localP * localP * endPtX;
            const y = inv * inv * rt.arcStart.y + 2 * inv * localP * rt.arcPeak.y + localP * localP * endPtY;
            const z = inv * inv * rt.arcStart.z + 2 * inv * localP * rt.arcPeak.z + localP * localP * endPtZ;
            rt.orb.group.position.set(x, y, z);
          }
        },
      },
      skyStart,
    );

    // =========================================================================
    // ACT 1C (1.60s – 2.84s): Bird's-Eye Top-Down Starfall Dive into the Spirit Pond!
    // Camera looks steeply DOWN from starry sky onto the glowing pond while comets roar downward!
    // =========================================================================
    const diveStart = skyStart + skyDur - 0.02;
    const diveDur = 1.24;
    tl.call(() => {
      this.skyGroup.visible = false;
      this.pondGroup.visible = true;
      this.fxProxy.skyOpacity = 0;
      this.fxProxy.pondOpacity = 0.55;
      this.fxProxy.waterGlow = 0.55;
      this.waterColorProxy.r = 0.35;
      this.waterColorProxy.g = 0.85;
      this.waterColorProxy.b = 1.25;

      // Reset comet positions high above the pond for steep downward plunge
      for (let i = 0; i < this.orbRuntimes.length; i++) {
        const rt = this.orbRuntimes[i];
        const spread = isTen ? (i - (this.orbRuntimes.length - 1) / 2) * 0.48 : 0;
        const startPos = new THREE.Vector3(spread, 9.6 + Math.abs(spread) * 0.5, -1.6 + Math.abs(spread) * 0.15);
        rt.orb.setMode('comet');
        rt.orb.setRarity(skyRevealRarity === 'SSR' ? 'SSR' : 'R', skyRevealRarity === 'SSR' ? 1.45 : 1.2);
        rt.orb.group.position.copy(startPos);
        rt.orb.group.scale.setScalar(isTen ? 0.64 : 1.08);
        rt.orb.group.visible = true;
        rt.trail.reset(startPos);
        rt.trail.setColor(RARITY_HDR_PALETTE[skyRevealRarity === 'SSR' ? 'SSR' : 'R'].trail);
        rt.trail.setOpacity(1.0);
        rt.trail.mesh.visible = true;
        rt.trailActive = true;
      }

      // Sync roaring atmospheric friction meteor dive 1:1 with the 1.24s plunge!
      gachaSfx.playCometDive(this.plan.count, diveDur);
      this.callbacks.onSubtitleChange?.({
        speaker: this.plan.openingSpeakerName,
        text: isTen ? '星光鎖定靈潭！十道流星俯衝墜落！' : '鎖定靈潭！穿破星空直墜潭心！',
      });
    }, diveStart);

    // Steep bird's-eye top-down swoop chasing the falling comet straight down into the pond!
    tl.fromTo(
      this.camPos,
      diveDur,
      { x: 0.35, y: portrait ? 7.6 : 6.9, z: portrait ? 2.4 : 1.85 },
      { x: 0, y: portrait ? 3.25 : 2.55, z: portrait ? 5.85 : 4.35, ease: 'sineInOut' },
      diveStart,
    );
    tl.fromTo(
      this.camLook,
      diveDur,
      { x: 0, y: -0.35, z: -3.2 },
      { x: 0, y: 0.32, z: -3.2, ease: 'sineInOut' },
      diveStart,
    );
    tl.fromTo(
      this.camFovProxy,
      diveDur * 0.72,
      { fov: portrait ? 56 : 46 },
      { fov: portrait ? 62 : 53, ease: 'power4In' },
      diveStart,
    );
    tl.to(this.camFovProxy, diveDur * 0.28, { fov: portrait ? 55 : 44, ease: 'power2Out' }, diveStart + diveDur * 0.72);
    tl.to(this.fxProxy, diveDur * 0.65, { pondOpacity: 1.0, ease: 'power2Out' }, diveStart);

    // Animate steep accelerating vertical plunge directly into the glowing pond water
    const diveProgress = { t: 0 };
    tl.fromTo(
      diveProgress,
      diveDur,
      { t: 0 },
      {
        t: 1,
        ease: 'power4In',
        onUpdate: () => {
          const p = diveProgress.t;
          for (let i = 0; i < this.orbRuntimes.length; i++) {
            const rt = this.orbRuntimes[i];
            const stagger = isTen ? i * 0.022 : 0;
            const localP = Math.max(0, Math.min(1, (p - stagger) / Math.max(0.28, 1 - stagger * 0.75)));
            const spread = isTen ? (i - (this.orbRuntimes.length - 1) / 2) * 0.48 : 0;
            const sx = spread;
            const sy = 9.6 + Math.abs(spread) * 0.5;
            const sz = -1.6 + Math.abs(spread) * 0.15;
            const ex = rt.pondPos.x * 0.5;
            const ey = -0.45;
            const ez = -3.2;
            const x = sx + (ex - sx) * localP;
            const y = sy + (ey - sy) * localP;
            const z = sz + (ez - sz) * localP;
            rt.orb.group.position.set(x, y, z);
          }
          // Subtle atmospheric wind-friction shimmer shake as speed builds
          if (p > 0.35) {
            this.shakeIntensity = Math.max(this.shakeIntensity, (p - 0.35) * 0.055);
          }
        },
      },
      diveStart,
    );

    // Mid-dive stardust friction flare halfway down
    tl.call(() => {
      this.quarksVfx.burstAt(
        new THREE.Vector3(0, 3.4, -2.5),
        skyRevealRarity === 'SSR' ? 'SSR' : 'R',
        skyRevealRarity === 'SSR' ? 64 : 36,
        5.8,
        0.75,
      );
    }, diveStart + diveDur * 0.52);

    // =========================================================================
    // ACT 2A (2.84s): Crisp Spirit-Pond Plunge Impact!
    // =========================================================================
    const pondStart = diveStart + diveDur;
    const isDirectSsr = this.plan.maxRarity === 'SSR' && !this.plan.hasFakeout;
    const isSrBrew = this.plan.maxRarity === 'SR' || this.plan.hasFakeout;
    const submergeDur = isDirectSsr ? 2.2 : isSrBrew ? 1.65 : 1.35;

    tl.addLabel('fountain', pondStart);
    tl.call(() => {
      this.emitPhase('fountain');
      this.skyGroup.visible = false;
      this.pondGroup.visible = true;
      this.fxProxy.pondOpacity = 1;
      this.shakeIntensity = 0.09;

      // Orbs plunge UNDER the water surface (hidden below while the lakebed glows & brews!)
      for (const rt of this.orbRuntimes) {
        rt.trailActive = false;
        rt.trail.setOpacity(0);
        rt.trail.mesh.visible = false;
        rt.orb.setMode('orb');
        rt.orb.setRarity(rt.slot.initialPillarRarity, 1.2);
        rt.orb.group.position.set(rt.pondPos.x, -0.95, rt.pondPos.z);
        rt.orb.group.scale.setScalar(isTen ? 0.72 : 1.18);
        rt.orb.group.visible = false;
      }

      // Crisp courtyard spirit-pond splash SFX synced 1:1 to water contact!
      gachaSfx.playPondSplash();
      // White-cyan splash droplets bursting up at the point of water entry
      this.quarksVfx.burstAt(new THREE.Vector3(0, -0.25, -3.2), 'R', isTen ? 56 : 42, 4.4, 0.72);
      this.pondFloorGlowMat.color.setRGB(0.32, 1.05, 1.55);
      this.pondFloorGlowMat.opacity = 0.36;
      this.callbacks.onSubtitleChange?.({
        speaker: this.plan.openingSpeakerName,
        text: '噗通！落進靈潭深處了…潭底正在劇烈震動！',
      });
    }, 'fountain');

    tl.fromTo(this.fxProxy, 0.75, { waterRipple: 0.02 }, { waterRipple: 0.92, ease: 'power2Out' }, pondStart);
    tl.to(this.fxProxy, 0.45, { waterGlow: 0.72, ease: 'power2Out' }, pondStart);

    // =========================================================================
    // ACT 2B (2.98s – eruptAt): Extended Underwater Submersion + Lakebed Trembling
    // + Expanding 3D Shockwaves + Dynamic Underwater Color-Shifting!
    // =========================================================================
    const submergeStart = pondStart + 0.16;
    const eruptAt = submergeStart + submergeDur;

    // Gentle suspenseful push-in watching the glowing submerged lakebed churn
    tl.to(
      this.camPos,
      submergeDur,
      { y: portrait ? 2.95 : 2.25, z: portrait ? 5.5 : 3.95, ease: 'sineInOut' },
      submergeStart,
    );
    tl.to(
      this.camLook,
      submergeDur,
      { y: 0.08, z: -3.2, ease: 'sineInOut' },
      submergeStart,
    );

    // Sync muffled underwater trembling riser 1:1 with the exact submersion duration!
    tl.call(() => {
      gachaSfx.playUnderwaterBrew(submergeDur, isDirectSsr);
    }, submergeStart);

    // Build rarity-specific underwater color-shifting & shockwave pulse choreography!
    interface BrewPulse {
      frac: number;
      color: [number, number, number];
      isGold: boolean;
      shake: number;
      glowScale: number;
      subtitle?: string;
    }
    const brewPulses: BrewPulse[] = isDirectSsr
      ? [
          { frac: 0.08, color: [0.35, 1.15, 1.85], isGold: false, shake: 0.045, glowScale: 1.0 },
          { frac: 0.30, color: [0.85, 0.42, 1.75], isGold: false, shake: 0.075, glowScale: 1.25, subtitle: '潭底靈氣轉紫了…不對、還在暴衝！' },
          { frac: 0.52, color: [1.95, 1.32, 0.32], isGold: true, shake: 0.125, glowScale: 1.55, subtitle: '金光裂潭！！整個靈潭都沸騰啦！！' },
          { frac: 0.72, color: [2.25, 1.58, 0.42], isGold: true, shake: 0.16, glowScale: 1.82 },
          { frac: 0.87, color: [2.5, 1.85, 0.55], isGold: true, shake: 0.2, glowScale: 2.05 },
        ]
      : isSrBrew
        ? [
            { frac: 0.10, color: [0.35, 1.15, 1.85], isGold: false, shake: 0.04, glowScale: 1.0 },
            { frac: 0.38, color: [0.58, 0.55, 1.85], isGold: false, shake: 0.065, glowScale: 1.25 },
            { frac: 0.66, color: [1.18, 0.46, 1.92], isGold: false, shake: 0.095, glowScale: 1.48, subtitle: '紫氣衝破水面了！要噴出來啦！' },
            { frac: 0.86, color: [1.35, 0.55, 2.05], isGold: false, shake: 0.12, glowScale: 1.62 },
          ]
        : [
            { frac: 0.12, color: [0.35, 1.12, 1.78], isGold: false, shake: 0.032, glowScale: 0.95 },
            { frac: 0.48, color: [0.52, 1.28, 1.65], isGold: false, shake: 0.052, glowScale: 1.15 },
            { frac: 0.80, color: [1.15, 0.92, 0.55], isGold: false, shake: 0.072, glowScale: 1.3 },
          ];

    brewPulses.forEach((pulse, idx) => {
      const pulseAt = submergeStart + pulse.frac * submergeDur;
      const ring = this.pondShockRings[idx % this.pondShockRings.length];
      tl.call(() => {
        this.waterColorProxy.r = pulse.color[0];
        this.waterColorProxy.g = pulse.color[1];
        this.waterColorProxy.b = pulse.color[2];
        this.pondFloorGlowMat.color.setRGB(pulse.color[0], pulse.color[1], pulse.color[2]);
        this.pondFloorGlowMesh.scale.setScalar(pulse.glowScale);
        this.shakeIntensity = Math.max(this.shakeIntensity, pulse.shake);

        ring.mat.color.setRGB(pulse.color[0], pulse.color[1], pulse.color[2]);
        ring.mesh.visible = true;
        gachaSfx.playUnderwaterPulse(pulse.frac, pulse.isGold);

        if (pulse.subtitle) {
          this.callbacks.onSubtitleChange?.({
            speaker: this.plan.openingSpeakerName,
            text: pulse.subtitle,
          });
        }

        // Bubbling spray particles bursting upward from the churning underwater core
        this.quarksVfx.burstAt(
          new THREE.Vector3(0, -0.24, -3.2),
          pulse.isGold ? 'SSR' : isSrBrew && pulse.frac > 0.5 ? 'SR' : 'R',
          pulse.isGold ? 48 : 24,
          pulse.isGold ? 5.2 : 3.2,
          0.62,
        );

        // EXTRA SPECIAL SSR UNDERWATER TREATMENT: Golden Bagua Seal & crackling pond lightning!
        if (isDirectSsr && pulse.isGold) {
          this.lightningGroup.position.set(0, -0.1, -3.2);
          this.lightningGroup.visible = true;
          this.scheduleTimer(() => {
            if (!this.disposed && this.phase === 'fountain') {
              this.lightningGroup.visible = false;
            }
          }, 130);
        }
      }, pulseAt);

      // Expand 3D HDR shockwave ring & GLSL water ripple across the pond surface
      tl.fromTo(ring.state, 0.55, { scale: 0.32, opacity: 0.88 }, { scale: pulse.isGold ? 6.8 : 5.4, opacity: 0, ease: 'power2Out' }, pulseAt);
      tl.fromTo(this.fxProxy, 0.55, { waterRipple: 0.04 }, { waterRipple: 0.96, ease: 'power2Out' }, pulseAt);
      tl.to(this.fxProxy, 0.35, { waterGlow: pulse.isGold ? 1.35 : 0.88, bloom: pulse.isGold ? 1.38 : 0.96, ease: 'power2Out' }, pulseAt);
    });

    // Direct SSR Special: Bagua Golden Seal rises & spins beneath the boiling water + crisp vacuum breath right before eruption!
    if (isDirectSsr) {
      tl.to(this.fxProxy, 0.85, { baguaOpacity: 0.96, vignette: 0.7, ease: 'power2Out' }, submergeStart + submergeDur * 0.48);
      tl.to(this.baguaRig.group.scale, 0.95, { x: 1.2, y: 1.2, z: 1.2, ease: 'backOut' }, submergeStart + submergeDur * 0.48);
      tl.call(() => {
        gachaSfx.playHitstopVacuum();
        this.fxProxy.bloom = 2.05;
        this.container.classList.add('gacha-impact-negative');
        this.hitstopRemaining = 0.13;
        tl.setFrozen(true);
      }, eruptAt - 0.14);
    }

    // =========================================================================
    // ACT 2C (eruptAt): EXPLOSIVE POND ERUPTION & VOLUMETRIC LIGHT PILLARS!
    // =========================================================================
    const pillarStagger = isTen ? 0.11 : 0;
    tl.call(() => {
      this.container.classList.remove('gacha-impact-negative');
      this.lightningGroup.visible = false;
      this.pondFloorGlowMat.opacity = 0.38;
      this.shakeIntensity = isDirectSsr ? 0.24 : isSrBrew ? 0.14 : 0.09;

      // Sync explosive pond water-geyser & rarity eruption audio 1:1 to visual eruption!
      gachaSfx.playPondEruption(isDirectSsr ? 'SSR' : isSrBrew ? 'SR' : 'R');

      if (isDirectSsr) {
        this.emitPhase('smash');
        // Colossal double golden supernova + water-geyser burst for Direct SSR!
        this.quarksVfx.burstAt(new THREE.Vector3(0, 0.4, -3.2), 'SSR', 150, 8.2);
        this.quarksVfx.burstAt(new THREE.Vector3(0, 0.9, -3.2), 'SSR', 75, 4.2);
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
      } else {
        this.callbacks.onSubtitleChange?.({
          speaker: this.plan.openingSpeakerName,
          text: isTen ? '靈潭炸光啦！快數有幾顆紫跟金！' : '靈珠破水衝天！看清楚是什麼機緣！',
        });
      }
    }, eruptAt);

    // Camera pulls back cleanly on eruption to frame all soaring pillars & orbs
    tl.to(
      this.camPos,
      0.85,
      { y: portrait ? 2.85 : 2.15, z: portrait ? 6.4 : 4.65, ease: 'power3Out' },
      eruptAt,
    );
    tl.to(
      this.camLook,
      0.85,
      { y: 1.05, z: -3.2, ease: 'power3Out' },
      eruptAt,
    );
    tl.fromTo(
      this.fxProxy,
      0.7,
      {
        chromatic: isDirectSsr ? 0.017 : isSrBrew ? 0.008 : 0.003,
        bloom: isDirectSsr ? 2.2 : isSrBrew ? 1.55 : 1.15,
        waterRipple: 0.02,
      },
      {
        chromatic: 0,
        bloom: isDirectSsr ? 1.05 : 0.88,
        waterRipple: 1.0,
        ease: 'power3Out',
      },
      eruptAt,
    );

    // Sequential volumetric light pillars & explosive Spirit Orbs rocketing UP out of the pond!
    for (let i = 0; i < this.orbRuntimes.length; i++) {
      const rt = this.orbRuntimes[i];
      const at = eruptAt + i * pillarStagger;
      tl.call(() => {
        rt.orb.group.visible = true;
        rt.pillarMesh.visible = true;
        if (isTen || i > 0) {
          gachaSfx.playPillarPop(rt.slot.initialPillarRarity, i);
        }
        this.quarksVfx.burstAt(
          new THREE.Vector3(rt.pondPos.x, -0.05, rt.pondPos.z),
          rt.slot.initialPillarRarity,
          isTen ? 26 : 62,
          4.8,
        );
      }, at);
      const pillarOpacity =
        rt.slot.initialPillarRarity === 'N'
          ? 0.45
          : rt.slot.initialPillarRarity === 'R'
            ? 0.74
            : 0.98;
      const pillarHeight =
        rt.slot.initialPillarRarity === 'N'
          ? 0.58
          : rt.slot.initialPillarRarity === 'R'
            ? 0.8
            : 1.05;
      tl.to(rt.pillarState, 0.26, { opacity: pillarOpacity, heightScale: pillarHeight, ease: 'power3Out' }, at);
      tl.to(
        rt.orb.group.position,
        0.54,
        {
          y: rt.pondPos.y + (rt.slot.initialPillarRarity === 'SSR' ? 0.52 : 0.08),
          ease: 'backOut',
        },
        at + 0.02,
      );
    }

    // Breathing hold to savor the erupted pillars before Act 3 Climax / Fakeout
    const climaxStart = eruptAt + this.orbRuntimes.length * pillarStagger + (isDirectSsr ? 0.75 : 0.9);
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
      // --- Direct SSR Euphoria Hold (Golden supernova already erupted from the pond in Act 2C!) ---
      tl.call(() => {
        this.quarksVfx.burstAt(new THREE.Vector3(0, 1.45, -3.2), 'SSR', 65, 5.4);
      }, climaxStart);
      tl.to(this.baguaRig.group.scale, 0.7, { x: 1.28, y: 1.28, z: 1.28, ease: 'power2Out' }, climaxStart);
      rushStart = climaxStart + 1.15;
    } else if (this.plan.maxRarity === 'SR') {
      // --- SR Imperial Amethyst Savor Hold ---
      tl.call(() => {
        this.emitPhase('climax');
        this.callbacks.onSubtitleChange?.({
          speaker: this.plan.openingSpeakerName,
          text: this.plan.climaxSubtitle,
        });
      }, climaxStart);
      rushStart = climaxStart + 0.72;
    } else {
      // --- N/R Warm Lantern Savor Hold ---
      tl.call(() => {
        this.emitPhase('climax');
        this.callbacks.onSubtitleChange?.({
          speaker: this.plan.openingSpeakerName,
          text: this.plan.climaxSubtitle,
        });
      }, climaxStart);
      rushStart = climaxStart + 0.55;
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

    // Activate live 3D Diegetic Burst-Open Floating Item Showcase right over the Starlit Spirit Pond!
    this.enterShowcaseStage(skipped);

    this.emitPhase('settled');
    this.callbacks.onSettled?.({ skipped });
  }

  private enterShowcaseStage(instant: boolean): void {
    this.showcaseActive = true;
    this.showcaseElapsed = 0;
    this.alleyGroup.visible = false;
    this.skyGroup.visible = false;
    this.pondGroup.visible = true;
    this.showcaseGroup.visible = true;
    this.lightningGroup.visible = false;
    this.pondFloorGlowMat.opacity = 0;
    for (const ring of this.pondShockRings) {
      ring.state.opacity = 0;
      ring.mat.opacity = 0;
      ring.mesh.visible = false;
    }

    this.fxProxy.alleyOpacity = 0;
    this.fxProxy.skyOpacity = 0;
    this.fxProxy.pondOpacity = 1;
    this.fxProxy.waterGlow = this.plan.maxRarity === 'SSR' ? 1.1 : 0.75;
    this.fxProxy.baguaOpacity = this.plan.maxRarity === 'SSR' ? 0.85 : this.plan.maxRarity === 'SR' ? 0.45 : 0.25;
    this.fxProxy.bloom = 0.78;
    this.fxProxy.chromatic = 0;
    this.fxProxy.vignette = 0.28;
    const maxPal = RARITY_HDR_PALETTE[this.plan.maxRarity];
    this.waterColorProxy.r = maxPal.rim.r;
    this.waterColorProxy.g = maxPal.rim.g;
    this.waterColorProxy.b = maxPal.rim.b;
    this.baguaRig.group.scale.setScalar(1.05);

    // Hide flying orbs, trails, and tall pillars so the burst-open floating items own the sky!
    for (const rt of this.orbRuntimes) {
      rt.orb.group.visible = false;
      rt.trailActive = false;
      rt.trail.setOpacity(0);
      rt.trail.mesh.visible = false;
      rt.pillarState.opacity = 0;
      rt.pillarMesh.visible = false;
    }

    this.applyShowcaseFraming();
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.camera.updateMatrixWorld();

    // Auto-focus the highest rarity item so its name/quote is immediately displayed cleanly
    let bestIdx = 0;
    const order: Record<Rarity, number> = { N: 0, R: 1, SR: 2, SSR: 3 };
    for (let i = 1; i < this.showcaseRuntimes.length; i++) {
      if (order[this.showcaseRuntimes[i].rarity] > order[this.showcaseRuntimes[bestIdx].rarity]) {
        bestIdx = i;
      }
    }
    this.focusedShowcaseIndex = bestIdx;

    for (const srt of this.showcaseRuntimes) {
      srt.group.visible = true;
      if (instant || this.reducedMotion) {
        srt.revealed = true;
        srt.revealAnim = 1;
        srt.burstFired = true;
        srt.group.scale.setScalar(1);
        srt.sunburstMat.uniforms.uOpacity.value = srt.rarity === 'SSR' ? 0.95 : srt.rarity === 'SR' ? 0.8 : 0.62;
      } else {
        srt.revealed = false;
        srt.revealAnim = 0;
        srt.burstFired = false;
        srt.group.scale.setScalar(0.01);
        srt.sunburstMat.uniforms.uOpacity.value = 0;
      }
    }

    if (instant || this.reducedMotion) {
      this.quarksVfx.burstAt(new THREE.Vector3(0, 1.55, -1.65), this.plan.maxRarity, 32, 3.8, 0.45);
    }

    this.emitShowcaseAnchors(true);
  }

  private emitShowcaseAnchors(force = false): void {
    if (!this.showcaseActive || !this.callbacks.onShowcaseAnchorsChange) return;
    const anchors: GachaShowcaseAnchor[] = [];
    const proj = new THREE.Vector3();
    const isSingle = this.showcaseRuntimes.length === 1;
    const portrait = this.viewportW / this.viewportH < 0.85;
    const approxPx = isSingle
      ? Math.round(Math.min(this.viewportW, this.viewportH) * (portrait ? 0.44 : 0.36))
      : Math.round(Math.min(this.viewportW, this.viewportH) * (portrait ? 0.24 : 0.19));

    for (const srt of this.showcaseRuntimes) {
      proj.copy(srt.basePos).project(this.camera);
      const sx = (proj.x * 0.5 + 0.5) * this.viewportW;
      const sy = (-proj.y * 0.5 + 0.5) * this.viewportH;
      anchors.push({
        index: srt.index,
        x: Math.round(sx),
        y: Math.round(sy),
        sizePx: approxPx,
        revealed: srt.revealed,
      });
    }

    const key = anchors.map((a) => `${a.x},${a.y},${a.sizePx},${a.revealed ? 1 : 0}`).join('|');
    if (force || key !== this.lastAnchorEmitKey) {
      this.lastAnchorEmitKey = key;
      this.callbacks.onShowcaseAnchorsChange(anchors);
    }
  }

  private scheduleTimer(fn: () => void, ms: number): void {
    if (this.disposed || typeof window === 'undefined') return;
    const id = window.setTimeout(() => {
      this.pendingTimers.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.pendingTimers.add(id);
  }

  private clearPendingTimers(): void {
    if (typeof window !== 'undefined') {
      for (const id of this.pendingTimers) {
        window.clearTimeout(id);
      }
    }
    this.pendingTimers.clear();
  }

  public skip(): void {
    if (this.disposed) return;
    this.launched = true;
    this.isPointerPulling = false;
    this.autoWindupActive = false;
    this.hitstopRemaining = 0;
    this.shakeIntensity = 0;
    this.clearPendingTimers();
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

    // ===== Per-frame visual polish (ZERO mouse camera drift!) =====
    if (this.phase === 'idle' || this.phase === 'charging') {
      const zoomIn = this.charge * 0.58;
      const rattleX = this.charge > 0.05 && !this.reducedMotion ? (Math.random() - 0.5) * 0.08 * this.charge : 0;
      const rattleY = this.charge > 0.05 && !this.reducedMotion ? (Math.random() - 0.5) * 0.05 * this.charge : 0;

      this.machineGroup.position.x = rattleX;
      this.machineGroup.position.y = this.machineBaseY + Math.abs(rattleY);
      this.machineGroup.rotation.z = rattleX * 1.05;

      // HDR aura & dial halo intensify smoothly with lever charge!
      this.machineGlowMat.opacity = 0.3 + this.charge * 0.7;
      this.machineGlowMat.color.setRGB(1.4 + this.charge * 1.5, 0.95 + this.charge * 0.95, 0.4 + this.charge * 0.35);
      const haloScale = 1 + Math.sin(this.elapsed * (4.0 + this.charge * 14.0)) * (0.06 + this.charge * 0.14);
      this.dialHaloMesh.scale.setScalar(haloScale);
      this.dialHaloMesh.rotation.z = -this.charge * Math.PI * 2.5;

      // Keep Bobo's shoes 100% locked flat on the cobblestones (squash-and-stretch breathing from sole pivot, ZERO midair floating!)
      this.boboGroup.position.y = this.boboBaseY;
      if (this.reducedMotion) {
        this.boboGroup.scale.setScalar(this.boboBaseScale);
      } else {
        const breath = Math.sin(this.elapsed * (2.6 + this.charge * 6.5)) * (0.018 + this.charge * 0.032);
        this.boboGroup.scale.set(
          this.boboBaseScale * (1 - breath * 0.45),
          this.boboBaseScale * (1 + breath),
          this.boboBaseScale,
        );
      }

      this.quarksVfx.setChargeIntensity(this.charge, new THREE.Vector3(0, 1.15, 1.7));

      // Rock-steady cinematic framing (no jarring mouse parallax!)
      this.camera.position.set(this.camPos.x, this.camPos.y, this.camPos.z - zoomIn);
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

    // Keep permanent sky dome softly twinkling with slow nebula rotation
    this.skyDomeMesh.rotation.y += safeDt * 0.008;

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

    // Update expanding 3D pond shockwave rings during underwater lakebed brew
    for (const ring of this.pondShockRings) {
      const visible = ring.state.opacity > 0.01;
      ring.mesh.visible = visible;
      if (visible) {
        ring.mesh.scale.setScalar(ring.state.scale);
        ring.mat.opacity = ring.state.opacity;
      }
    }

    // Update Cinema HDR Starfall Comets, curved HDR Trails, and Volumetric Pillars
    for (const rt of this.orbRuntimes) {
      rt.orb.update(this.elapsed, this.camera);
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

    // Update Live 3D Burst-Open Floating Item Showcase (ZERO popout modal!)
    if (this.showcaseActive) {
      this.showcaseElapsed += safeDt;
      let newlyRevealed = false;
      const isSingle = this.showcaseRuntimes.length === 1;
      for (const srt of this.showcaseRuntimes) {
        if (!srt.burstFired && this.showcaseElapsed >= srt.revealDelay) {
          srt.burstFired = true;
          srt.revealed = true;
          newlyRevealed = true;
          this.quarksVfx.burstAt(
            new THREE.Vector3(srt.basePos.x, srt.basePos.y, srt.basePos.z - 0.22),
            srt.rarity,
            isSingle ? 46 : srt.rarity === 'SSR' ? 24 : 12,
            isSingle ? 4.8 : 2.8,
            0.46,
          );
          if (isSingle || srt.index === 0 || srt.rarity === 'SSR') {
            gachaSfx.playOrbCrack(srt.rarity);
          }
        }
        if (srt.revealed) {
          if (srt.revealAnim < 1) {
            srt.revealAnim = Math.min(1, srt.revealAnim + safeDt * 3.4);
          }
          // Back-out spring pop scale on burst-open
          const t = srt.revealAnim;
          const backOut = 1 + 2.1 * Math.pow(t - 1, 3) + 1.1 * Math.pow(t - 1, 2);
          const isFocused = !isSingle && this.focusedShowcaseIndex === srt.index;
          const targetScale = isFocused ? 1.18 : 1.0;
          srt.group.scale.setScalar(Math.max(0.01, backOut * targetScale));

          // Gentle ethereal floating bob in 3D space over the Starlit Pond
          const bobAmp = isSingle ? 0.08 : 0.045;
          const bobY = this.reducedMotion ? 0 : Math.sin(this.elapsed * 2.2 + srt.index * 0.85) * bobAmp;
          const focusZ = isFocused ? 0.35 : 0;
          srt.group.position.set(srt.basePos.x, srt.basePos.y + bobY, srt.basePos.z + focusZ);
          srt.group.quaternion.copy(this.camera.quaternion);

          const baseHalo = srt.rarity === 'SSR' ? 0.96 : srt.rarity === 'SR' ? 0.82 : 0.62;
          srt.sunburstMat.uniforms.uTime.value = this.elapsed + srt.index * 0.7;
          srt.sunburstMat.uniforms.uOpacity.value = baseHalo * t;
          srt.sunburstMat.uniforms.uFocusBoost.value = isFocused ? 1.38 : 1.0;
        }
      }
      if (newlyRevealed) {
        this.emitShowcaseAnchors(false);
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
    this.clearPendingTimers();
    this.container.classList.remove('gacha-impact-negative');
    this.container.style.cursor = '';

    this.timeline?.kill();
    this.timeline = null;

    gachaSfx.stopAll();
    gachaSfx.endTheater();
    this.quarksVfx.dispose();
    this.postFx?.dispose();
    this.postFx = null;

    disposeObject3D(this.scene);
    this.orbRuntimes = [];
    this.showcaseRuntimes = [];
    this.pondShockRings = [];
    this.preloadedImages = [];
  }
}
