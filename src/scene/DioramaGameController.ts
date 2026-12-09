import * as THREE from 'three';
import {
  ITEMS_BY_ID,
  SPAWNERS_BY_ID,
  STARTERS_BY_ID,
  getTuning,
} from '../data';
import {
  canFulfillOrder,
  canMergeItems,
  doesPathTouchSpiritVein,
  findCorridorPath,
} from '../engine';
import type { BoardCell, CustomerOrder, GridCoord, StarterId } from '../types/board';
import {
  clearAndDisposeGroup,
  createAwningStripeTexture,
  createBlockedRouteVisual,
  createCorridorPathVisual,
  createDieCutPapercraftMesh,
  createPapercraftCashRegister,
  createPapercraftTrashCan,
  createShopSignTexture,
  createSkyGradientTexture,
  createSoftDustTexture,
  createStoneFlagstoneTexture,
  createVignetteFloorTexture,
  createWoodenStandBase,
  disposeObject3D,
  loadAssetTexture,
} from './papercraftFactory';

export interface ScreenAnchor {
  x: number;
  y: number;
  visible: boolean;
}

export interface SceneAnchorsSnapshot {
  cells: Record<string, ScreenAnchor>;
  orders: Record<string, ScreenAnchor>;
  jokers: Record<number, ScreenAnchor>;
  recycleBin: ScreenAnchor;
  bobo: ScreenAnchor;
  isPortrait: boolean;
  blockedHint: ScreenAnchor | null;
}

export interface DioramaCallbacks {
  onTapCell: (row: number, col: number) => void;
  onDropCell: (fromRow: number, fromCol: number, toRow: number, toCol: number) => void;
  onRecycleCell: (row: number, col: number) => void;
  onSubmitOrder: (orderId: string, preferredCell?: GridCoord | null) => void;
  onSelectOrder: (orderId: string | null) => void;
  onStartDragging: (row: number, col: number) => void;
  onEndDragging: () => void;
  onHoverOrder: (orderId: string | null) => void;
  onReorderJokers: (fromIndex: number, toIndex: number) => void;
  onHoverJoker: (index: number | null) => void;
  onAnchorsUpdate: (anchors: SceneAnchorsSnapshot) => void;
  onWebGLFailed: () => void;
}

interface CellVisualState {
  cellGroup: THREE.Group;
  slotMesh: THREE.Mesh;
  terrainOverlay: THREE.Mesh | null;
  itemGroup: THREE.Group | null;
  obstacleGroup: THREE.Group | null;
  highlightPad: THREE.Mesh;
  highlightRing: THREE.Mesh;
  bouncePhase: number;
  itemSignature: string;
  obstacleSignature: string;
  terrainSignature: string;
  worldPos: THREE.Vector3;
}

interface ParticleBurst {
  points: THREE.Points;
  velocities: Float32Array;
  age: number;
  maxAge: number;
}

const CELL_STEP = 0.94;
const CELL_SIZE = 0.85;
const BOARD_Z_OFFSET = 0.92;

function mapCustomerToStandeeKey(customerId: string): string {
  switch (customerId) {
    case 'cust_sword_immortal':
      return 'standee_sword';
    case 'cust_landlady':
      return 'standee_landlady';
    case 'cust_dandan':
      return 'standee_dandan';
    case 'cust_mimi':
      return 'standee_mimi';
    case 'cust_danny':
      return 'standee_danny';
    default:
      return 'standee_dandan';
  }
}

function getStarterTrayColors(starterId: StarterId): {
  frame: number;
  slot: number;
  trim: number;
} {
  switch (starterId) {
    case 'starter_dark_alchemy':
      return { frame: 0x4a4e54, slot: 0x35393f, trim: 0x9b7bb8 };
    case 'starter_thunder_gambler':
      return { frame: 0x7c4e29, slot: 0x5d391c, trim: 0xe3a83b };
    case 'starter_chill_mart':
      return { frame: 0x8ea885, slot: 0xb7c9aa, trim: 0xf4e3c1 };
    case 'starter_boba_king':
    default:
      return { frame: 0xc28f5c, slot: 0xa87747, trim: 0xf6d594 };
  }
}

export class DioramaGameController {
  private container: HTMLElement;
  private callbacks: DioramaCallbacks;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raycaster = new THREE.Raycaster();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.45);

  private rootGroup = new THREE.Group();
  private boardGroup = new THREE.Group();
  private boardFrameGroup = new THREE.Group();
  private jokerShelfGroup = new THREE.Group();
  private recycleBinGroup = new THREE.Group();
  private shopStageGroup = new THREE.Group();
  private customersGroup = new THREE.Group();
  private effectsGroup = new THREE.Group();

  private boboGroup: THREE.Group | null = null;
  private lanternGroups: THREE.Group[] = [];
  private dustPoints: THREE.Points | null = null;
  private lanternLight: THREE.PointLight | null = null;

  private cellVisuals = new Map<string, CellVisualState>();
  private customerMeshes = new Map<
    string,
    { group: THREE.Group; anchorWorld: THREE.Vector3; ready: boolean; order: CustomerOrder }
  >();
  private jokerSlotVisuals: Array<{
    slotMesh: THREE.Mesh;
    figGroup: THREE.Group | null;
    worldPos: THREE.Vector3;
    jokerId: string | null;
  }> = [];

  private dragProxyGroup: THREE.Group | null = null;
  private dragShadowMesh: THREE.Mesh | null = null;
  private dragBeamMesh: THREE.Mesh | null = null;
  private dragPathGroup = new THREE.Group();
  private dragCorridorPaths = new Map<string, GridCoord[] | null>();
  private lastPathHoverKey = '';
  private recycleLidPivot: THREE.Group | null = null;
  private recycleGlowRing: THREE.Mesh | null = null;
  private recycleLidOpenProgress = 0;
  private recycleBinWorldPos = new THREE.Vector3(3.6, 0.4, 2.4);
  private boboWorldPos = new THREE.Vector3(-3.1, 2.08, -4.52);
  private isPortraitLayout = false;

  private particleBursts: ParticleBurst[] = [];
  private shakeIntensity = 0;
  private boboExcitedTimer = 0;

  private rows = 6;
  private cols = 6;
  private starterId: StarterId = 'starter_boba_king';
  private boardSignature = '';
  private ordersSignature = '';
  private jokersSignature = '';
  private currentBoard: BoardCell[][] = [];
  private currentJokers: string[] = [];
  private maxJokerSlots = 4;
  private isFeverActive = false;
  private lastMergeFxId = 0;
  private reducedMotion = false;

  // Pointer & Drag State
  private activePointerId: number | null = null;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerDownKind: 'cell' | 'joker' | 'customer' | null = null;
  private pointerDownCell: GridCoord | null = null;
  private pointerDownJokerIndex: number | null = null;
  private pointerDownOrderId: string | null = null;
  private isDragging = false;
  private hoveredCell: GridCoord | null = null;
  private hoveredRecycle = false;
  private hoveredOrderId: string | null = null;
  private hoveredJokerIndex: number | null = null;

  private rafId: number | null = null;
  private clock = new THREE.Clock();
  private disposed = false;
  private anchorsDirty = true;
  private baseCamPos = new THREE.Vector3(0, 10.5, 11.2);
  private baseCamLookAt = new THREE.Vector3(0, 0.25, -0.75);

  constructor(container: HTMLElement, callbacks: DioramaCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc8b39e);
    this.scene.fog = new THREE.Fog(0xc8b39e, 26, 54);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(30, width / height, 0.5, 80);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.5));
      this.renderer.setSize(width, height);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.04;
      this.renderer.domElement.style.display = 'block';
      this.renderer.domElement.style.width = '100%';
      this.renderer.domElement.style.height = '100%';
      this.renderer.domElement.style.touchAction = 'none';
      container.appendChild(this.renderer.domElement);
    } catch {
      this.callbacks.onWebGLFailed();
      return;
    }

    this.scene.add(this.rootGroup);
    this.rootGroup.add(this.shopStageGroup);
    this.rootGroup.add(this.boardFrameGroup);
    this.rootGroup.add(this.boardGroup);
    this.rootGroup.add(this.jokerShelfGroup);
    this.rootGroup.add(this.recycleBinGroup);
    this.rootGroup.add(this.customersGroup);
    this.rootGroup.add(this.effectsGroup);
    this.effectsGroup.add(this.dragPathGroup);

    this.setupLighting();
    this.buildEnvironmentStage();
    this.buildRecycleBin();
    this.updateCameraFraming();
    this.bindEvents();
    this.startLoop();
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xfff8ec, 0x6b5344, 0.88);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1dc, 1.72);
    sun.position.set(5.5, 11.5, 6.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 32;
    sun.shadow.camera.left = -8.5;
    sun.shadow.camera.right = 8.5;
    sun.shadow.camera.top = 8.5;
    sun.shadow.camera.bottom = -8.5;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun);

    const rimLight = new THREE.DirectionalLight(0xffcda0, 0.5);
    rimLight.position.set(-6, 5, -7);
    this.scene.add(rimLight);

    const lanternLight = new THREE.PointLight(0xffb454, 2.3, 14, 1.6);
    lanternLight.position.set(0, 2.7, -3.2);
    this.scene.add(lanternLight);
    this.lanternLight = lanternLight;
  }

  private buildEnvironmentStage(): void {
    // 1. Warm pale stone-tile / alley flagstone papercraft floor (high contrast vs stall & board)
    const stoneTex = createStoneFlagstoneTexture();
    const floorGeo = new THREE.PlaneGeometry(58, 46);
    const floorMat = new THREE.MeshStandardMaterial({
      map: stoneTex,
      roughness: 0.9,
      metalness: 0.02,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(0, 0, -2);
    floorMesh.receiveShadow = true;
    this.shopStageGroup.add(floorMesh);

    // Subtle warm vignette around edges
    const vigTex = createVignetteFloorTexture();
    const vigGeo = new THREE.PlaneGeometry(24, 18);
    const vigMat = new THREE.MeshBasicMaterial({
      map: vigTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const vigMesh = new THREE.Mesh(vigGeo, vigMat);
    vigMesh.rotation.x = -Math.PI / 2;
    vigMesh.position.set(0, 0.004, -0.5);
    this.shopStageGroup.add(vigMesh);

    // 2. Pure 3D Twilight-Afternoon Sky Gradient Backdrop (zero 2D old bitmap!)
    const skyTex = createSkyGradientTexture();
    const skyGeo = new THREE.PlaneGeometry(46, 18);
    const skyMat = new THREE.MeshBasicMaterial({
      map: skyTex,
      fog: false,
    });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.position.set(0, 6.2, -13.5);
    this.shopStageGroup.add(skyMesh);

    // Shared papercraft architectural materials
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: 0x4a3525,
      roughness: 0.85,
    });
    const creamPlasterMat = new THREE.MeshStandardMaterial({
      color: 0xf4e6d2,
      roughness: 0.88,
    });
    const alleyWallMat = new THREE.MeshStandardMaterial({
      color: 0xd9c2a8,
      roughness: 0.9,
    });
    const roofTileMat = new THREE.MeshStandardMaterial({
      color: 0x524542,
      roughness: 0.82,
    });
    const terracottaTileMat = new THREE.MeshStandardMaterial({
      color: 0x9c4b39,
      roughness: 0.8,
    });
    const warmWindowGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffe4a8,
      emissive: 0xffb84d,
      emissiveIntensity: 0.55,
      roughness: 0.6,
    });

    // 3. Distant 3D Papercraft Alley Courtyard Walls & Tiled Roof Silhouettes
    for (const side of [-1, 1]) {
      const wingWall = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.6, 0.55), alleyWallMat);
      wingWall.position.set(side * 7.8, 1.8, -5.4);
      wingWall.receiveShadow = true;
      wingWall.castShadow = true;
      this.shopStageGroup.add(wingWall);

      const wingCap = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.22, 0.85), roofTileMat);
      wingCap.position.set(side * 7.8, 3.68, -5.4);
      wingCap.castShadow = true;
      this.shopStageGroup.add(wingCap);

      // Distant background courtyard buildings
      const bgHouse = new THREE.Mesh(new THREE.BoxGeometry(7.2, 5.4, 1.2), alleyWallMat);
      bgHouse.position.set(side * 7.2, 2.7, -9.2);
      this.shopStageGroup.add(bgHouse);

      const bgRoof = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.45, 2.2), roofTileMat);
      bgRoof.position.set(side * 7.2, 5.5, -9.0);
      bgRoof.rotation.x = 0.22;
      this.shopStageGroup.add(bgRoof);
    }

    // Distant center-back alley ridge wall
    const farWall = new THREE.Mesh(new THREE.BoxGeometry(10.5, 4.6, 0.6), alleyWallMat);
    farWall.position.set(0, 2.3, -9.8);
    this.shopStageGroup.add(farWall);
    const farRoof = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.42, 2.0), terracottaTileMat);
    farRoof.position.set(0, 4.75, -9.5);
    farRoof.rotation.x = 0.2;
    this.shopStageGroup.add(farRoof);

    // 4. 3D Tea Shop Back Wall behind Bobo & Counter (z = -5.15)
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 4.0, 0.28), creamPlasterMat);
    backWall.position.set(0, 2.0, -5.15);
    backWall.receiveShadow = true;
    this.shopStageGroup.add(backWall);

    // Wainscoting dark timber dado along lower back wall
    const dado = new THREE.Mesh(new THREE.BoxGeometry(9.65, 1.15, 0.34), darkTrimMat);
    dado.position.set(0, 0.58, -5.12);
    dado.receiveShadow = true;
    this.shopStageGroup.add(dado);

    // Glowing craft wood lattice windows on left & right of back wall
    for (const wx of [-2.85, 2.85]) {
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.55, 0.14), darkTrimMat);
      winFrame.position.set(wx, 2.25, -4.98);
      this.shopStageGroup.add(winFrame);

      const winGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.86, 1.32), warmWindowGlowMat);
      winGlass.position.set(wx, 2.25, -4.90);
      this.shopStageGroup.add(winGlass);

      // Lattice mullions
      for (const mx of [-0.46, 0, 0.46]) {
        const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.34, 0.06), darkTrimMat);
        mullionV.position.set(wx + mx, 2.25, -4.88);
        this.shopStageGroup.add(mullionV);
      }
      for (const my of [-0.32, 0.32]) {
        const mullionH = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.05, 0.06), darkTrimMat);
        mullionH.position.set(wx, 2.25 + my, -4.88);
        this.shopStageGroup.add(mullionH);
      }
    }

    // Center-back miniature tea canister shelves
    const tinColors = [0x3c8d7a, 0xc84b38, 0xe2a83c, 0x6f8f5c, 0xc84b38, 0x3c8d7a];
    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const sy = 1.72 + sIdx * 0.72;
      const shelfBoard = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.34), darkTrimMat);
      shelfBoard.position.set(0, sy, -4.92);
      shelfBoard.castShadow = true;
      this.shopStageGroup.add(shelfBoard);

      for (let t = 0; t < 4; t++) {
        const tin = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.28, 12),
          new THREE.MeshStandardMaterial({
            color: tinColors[(sIdx * 4 + t) % tinColors.length],
            roughness: 0.55,
          })
        );
        tin.position.set(-0.78 + t * 0.52, sy + 0.18, -4.90);
        tin.castShadow = true;
        this.shopStageGroup.add(tin);
      }
    }

    // 5. High-Contrast Two-Tone Miniature Tea Stall Counter (z = -3.65)
    // Rich deep lacquered terracotta / dark walnut front paneling
    const counterBaseMat = new THREE.MeshStandardMaterial({
      color: 0x6b3222,
      roughness: 0.72,
    });
    // Bright warm cream/honey birch tabletop edge
    const counterTopMat = new THREE.MeshStandardMaterial({
      color: 0xecd5b1,
      roughness: 0.65,
    });

    const counterBase = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.82, 1.05), counterBaseMat);
    counterBase.position.set(0, 0.41, -3.65);
    counterBase.castShadow = true;
    counterBase.receiveShadow = true;
    this.shopStageGroup.add(counterBase);

    // Vertical dark-walnut slat trim along front of counter
    for (let sx = -4.9; sx <= 4.9; sx += 0.7) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.06), darkTrimMat);
      slat.position.set(sx, 0.41, -3.11);
      this.shopStageGroup.add(slat);
    }

    // Cream/honey birch counter tabletop
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(10.9, 0.14, 1.24), counterTopMat);
    counterTop.position.set(0, 0.89, -3.64);
    counterTop.castShadow = true;
    counterTop.receiveShadow = true;
    this.shopStageGroup.add(counterTop);

    // Subtle dark trim lip under tabletop overhang
    const counterLip = new THREE.Mesh(new THREE.BoxGeometry(10.94, 0.05, 1.28), darkTrimMat);
    counterLip.position.set(0, 0.81, -3.64);
    this.shopStageGroup.add(counterLip);

    // Wooden shopfront side posts
    for (const x of [-4.55, 4.55]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.65, 0.24), darkTrimMat);
      post.position.set(x, 1.82, -3.85);
      post.castShadow = true;
      this.shopStageGroup.add(post);
    }

    // 6. Overhead Shop Beam, Signboard (巷口靈茶舖), Striped Awning & Layered 3D Roof Tiles
    const beam = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.32, 0.36), darkTrimMat);
    beam.position.set(0, 3.68, -3.85);
    beam.castShadow = true;
    this.shopStageGroup.add(beam);

    // Hanging wooden signboard reading 巷口靈茶舖 (mounted cleanly on front fascia so it's 100% visible)
    const signFrame = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.76, 0.1), darkTrimMat);
    signFrame.position.set(0, 3.12, -2.78);
    signFrame.castShadow = true;
    this.shopStageGroup.add(signFrame);

    const signFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.42, 0.62),
      new THREE.MeshBasicMaterial({ map: createShopSignTexture() })
    );
    signFace.position.set(0, 3.12, -2.72);
    this.shopStageGroup.add(signFace);

    // Crimson & cream striped cloth awning
    const awningTex = createAwningStripeTexture();
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 0.1, 1.25),
      new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.8 })
    );
    awning.position.set(0, 3.55, -3.35);
    awning.rotation.x = 0.28;
    awning.castShadow = true;
    this.shopStageGroup.add(awning);

    // Layered 3D papercraft roof tiles above the shopfront beam
    for (let tier = 0; tier < 3; tier++) {
      const tileRow = new THREE.Mesh(
        new THREE.BoxGeometry(9.9 + tier * 0.15, 0.14, 0.62),
        tier % 2 === 0 ? roofTileMat : terracottaTileMat
      );
      tileRow.position.set(0, 3.86 + tier * 0.16, -3.96 - tier * 0.42);
      tileRow.rotation.x = 0.24;
      tileRow.castShadow = true;
      this.shopStageGroup.add(tileRow);
    }

    // Hanging swaying miniature lanterns
    this.lanternGroups = [];
    for (const lx of [-3.85, 3.85]) {
      const lPivot = new THREE.Group();
      lPivot.position.set(lx, 3.38, -2.92);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 6), darkTrimMat);
      cord.position.y = -0.15;
      lPivot.add(cord);

      const lanternSprite = createDieCutPapercraftMesh({
        assetKey: 'diorama_lantern',
        width: 0.56,
        height: 0.66,
        tiltX: 0,
      });
      lanternSprite.position.y = -0.86;
      lPivot.add(lanternSprite);
      this.shopStageGroup.add(lPivot);
      this.lanternGroups.push(lPivot);
    }

    // 7. Bobo standing BEHIND the counter on the stone floor (lower body naturally occluded by counter!)
    const bobo = new THREE.Group();
    bobo.position.set(-3.1, 0.0, -4.52);
    const boboStandee = createDieCutPapercraftMesh({
      assetKey: 'standee_bobo',
      width: 1.72,
      height: 1.98,
      tiltX: -0.10,
      contactShadow: true,
    });
    bobo.add(boboStandee);
    this.shopStageGroup.add(bobo);
    this.boboGroup = bobo;
    this.boboWorldPos.set(-3.1, 2.08, -4.52);

    // 7b. 3D Miniature Vintage Cash Register on the counter next to Bobo
    const cashRegister = createPapercraftCashRegister();
    cashRegister.position.set(-2.02, 0.965, -3.55);
    cashRegister.rotation.y = 0.16;
    this.shopStageGroup.add(cashRegister);

    // Warm floating bokeh dust motes
    const dustCount = 48;
    const dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 12;
      dustPositions[i * 3 + 1] = 0.4 + Math.random() * 3.8;
      dustPositions[i * 3 + 2] = -6 + Math.random() * 9;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      map: createSoftDustTexture(),
      size: 0.24,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.shopStageGroup.add(this.dustPoints);
  }

  private buildRecycleBin(): void {
    clearAndDisposeGroup(this.recycleBinGroup);
    const { group, lidPivot, glowRing } = createPapercraftTrashCan();
    this.recycleLidPivot = lidPivot;
    this.recycleGlowRing = glowRing;
    this.recycleLidOpenProgress = 0;
    this.recycleBinGroup.add(group);
    this.positionSideProps();
  }

  private positionSideProps(): void {
    const halfW = (this.cols * CELL_STEP) / 2;
    const halfH = (this.rows * CELL_STEP) / 2;
    if (this.isPortraitLayout) {
      // Portrait mobile: tuck trash can into the open upper-right alley between counter and board
      // so the merge board can expand edge-to-edge (~95% screen width) for thumb comfort
      this.recycleBinWorldPos.set(halfW - 0.55, 0.0, BOARD_Z_OFFSET - halfH - 0.72);
      this.recycleBinGroup.scale.setScalar(0.86);
    } else {
      this.recycleBinWorldPos.set(halfW + 0.68, 0.0, BOARD_Z_OFFSET + halfH - 0.52);
      this.recycleBinGroup.scale.setScalar(1.0);
    }
    this.recycleBinGroup.position.copy(this.recycleBinWorldPos);
    this.anchorsDirty = true;
  }

  private rebuildBoardFrame(): void {
    clearAndDisposeGroup(this.boardFrameGroup);
    this.cellVisuals.clear();
    clearAndDisposeGroup(this.boardGroup);

    const colors = getStarterTrayColors(this.starterId);
    const frameMat = new THREE.MeshStandardMaterial({
      color: colors.frame,
      roughness: 0.78,
      metalness: 0.04,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x4a3525,
      roughness: 0.85,
    });
    const rivetGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.06, 12);
    const rivetMat = new THREE.MeshStandardMaterial({
      color: 0xe6b84c,
      roughness: 0.3,
      metalness: 0.75,
    });

    // Starter skin cell texture
    const skinKey = STARTERS_BY_ID[this.starterId]?.boardSkinId ?? 'skin_boba_king';
    const cellSkinKey = `${skinKey}_cell`;

    const startX = -((this.cols - 1) * CELL_STEP) / 2;
    const startZ = BOARD_Z_OFFSET - ((this.rows - 1) * CELL_STEP) / 2;

    const tileTrayGeo = new THREE.BoxGeometry(CELL_STEP + 0.24, 0.2, CELL_STEP + 0.24);
    const tileTrimGeo = new THREE.BoxGeometry(CELL_STEP + 0.32, 0.07, CELL_STEP + 0.32);

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.currentBoard[r]?.[c];
        const x = startX + c * CELL_STEP;
        const z = startZ + r * CELL_STEP;

        if (!cell || cell.terrain === 'VOID') {
          // Crisp VOID cutout: tabletop shows through!
          if (cell?.terrain === 'VOID' && (r + c) % 3 === 0) {
            const propKey =
              r === 0 ? 'board_ornament_lantern' : 'board_ornament_leaf';
            const prop = createDieCutPapercraftMesh({
              assetKey: propKey,
              width: 0.56,
              height: 0.56,
              tiltX: -0.25,
            });
            prop.position.set(x, 0.01, z);
            this.boardFrameGroup.add(prop);
          }
          continue;
        }

        // Per-cell beveled wooden tray segment so VOID corners form real cutouts
        const traySeg = new THREE.Mesh(tileTrayGeo, frameMat);
        traySeg.position.set(x, 0.1, z);
        traySeg.castShadow = true;
        traySeg.receiveShadow = true;
        this.boardFrameGroup.add(traySeg);

        const trimSeg = new THREE.Mesh(tileTrimGeo, trimMat);
        trimSeg.position.set(x, 0.035, z);
        trimSeg.receiveShadow = true;
        this.boardFrameGroup.add(trimSeg);

        // Brass corner rivets on outer corners
        if ((r === 0 || r === this.rows - 1) && (c === 0 || c === this.cols - 1)) {
          const rivet = new THREE.Mesh(rivetGeo, rivetMat);
          rivet.position.set(
            x + (c === 0 ? -0.44 : 0.44),
            0.22,
            z + (r === 0 ? -0.44 : 0.44)
          );
          this.boardFrameGroup.add(rivet);
        }

        const cellGroup = new THREE.Group();
        cellGroup.position.set(x, 0.21, z);
        this.boardGroup.add(cellGroup);

        const slotMat = new THREE.MeshStandardMaterial({
          color: colors.slot,
          roughness: 0.85,
          metalness: 0.02,
        });
        loadAssetTexture(cellSkinKey, (tex) => {
          slotMat.map = tex;
          slotMat.color.setHex(0xffffff);
          slotMat.needsUpdate = true;
        });

        const slotMesh = new THREE.Mesh(
          new THREE.BoxGeometry(CELL_SIZE, 0.04, CELL_SIZE),
          slotMat
        );
        slotMesh.receiveShadow = true;
        slotMesh.userData = { cellCoord: { row: r, col: c } };
        cellGroup.add(slotMesh);

        // Glowing target pad + crisp square border frame for drag target / inspection
        const padGeo = new THREE.PlaneGeometry(CELL_SIZE * 0.92, CELL_SIZE * 0.92);
        const padMat = new THREE.MeshBasicMaterial({
          color: 0xffe047,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const highlightPad = new THREE.Mesh(padGeo, padMat);
        highlightPad.rotation.x = -Math.PI / 2;
        highlightPad.position.y = 0.025;
        cellGroup.add(highlightPad);

        const ringGeo = new THREE.RingGeometry(0.45, 0.56, 4);
        ringGeo.rotateZ(Math.PI / 4);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xffb800,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const highlightRing = new THREE.Mesh(ringGeo, ringMat);
        highlightRing.rotation.x = -Math.PI / 2;
        highlightRing.position.y = 0.028;
        cellGroup.add(highlightRing);

        this.cellVisuals.set(`${r},${c}`, {
          cellGroup,
          slotMesh,
          terrainOverlay: null,
          itemGroup: null,
          obstacleGroup: null,
          highlightPad,
          highlightRing,
          bouncePhase: 0,
          itemSignature: '',
          obstacleSignature: '',
          terrainSignature: '',
          worldPos: new THREE.Vector3(x, 0.24, z),
        });
      }
    }

    this.rebuildJokerShelf();
    this.positionSideProps();
  }

  private rebuildJokerShelf(): void {
    clearAndDisposeGroup(this.jokerShelfGroup);
    this.jokerSlotVisuals = [];

    // Place 5 Joker coaster slots directly on the tea stall counter surface (no separate shelf!)
    const counterTopY = 0.965;
    const counterSlotZ = -3.72;
    const slotCount = 5;
    const slotStep = 0.93;
    const startX = -0.25;

    for (let i = 0; i < slotCount; i++) {
      const sx = startX + i * slotStep;
      const isLocked = i >= this.maxJokerSlots;

      const coasterRim = new THREE.Mesh(
        new THREE.BoxGeometry(0.78, 0.026, 0.62),
        new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.85 })
      );
      coasterRim.position.set(sx, counterTopY, counterSlotZ);
      coasterRim.receiveShadow = true;
      this.jokerShelfGroup.add(coasterRim);

      const slotMat = new THREE.MeshStandardMaterial({
        color: isLocked ? 0x8b6e55 : 0xc69460,
        roughness: 0.78,
      });
      const slotMesh = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.032, 0.54), slotMat);
      slotMesh.position.set(sx, counterTopY + 0.012, counterSlotZ);
      slotMesh.receiveShadow = true;
      slotMesh.userData = { jokerIndex: i };
      this.jokerShelfGroup.add(slotMesh);

      if (isLocked) {
        const lockFig = createDieCutPapercraftMesh({
          assetKey: 'ui_lock',
          width: 0.42,
          height: 0.42,
          tiltX: -0.28,
        });
        lockFig.position.set(sx, counterTopY + 0.03, counterSlotZ);
        this.jokerShelfGroup.add(lockFig);
      }

      this.jokerSlotVisuals.push({
        slotMesh,
        figGroup: null,
        worldPos: new THREE.Vector3(sx, counterTopY + 0.52, counterSlotZ),
        jokerId: null,
      });
    }
    this.jokersSignature = '';
  }

  public syncState(params: {
    board: BoardCell[][];
    rows: number;
    cols: number;
    starterId: StarterId;
    orders: CustomerOrder[];
    jokers: string[];
    maxJokerSlots: number;
    isFeverActive: boolean;
    lastMergeFxId: number;
    lastMergeCoord?: GridCoord | null;
    inspectedCoord?: GridCoord | null;
    hintPair?: GridCoord[] | null;
  }): void {
    if (this.disposed || !this.renderer) return;

    const {
      board,
      rows,
      cols,
      starterId,
      orders,
      jokers,
      maxJokerSlots,
      isFeverActive,
      lastMergeFxId,
      lastMergeCoord,
      inspectedCoord,
      hintPair,
    } = params;

    this.currentBoard = board;
    this.currentJokers = jokers;
    this.isFeverActive = isFeverActive;

    // Check if layout structure changed
    const layoutSig =
      `${rows}x${cols}:${starterId}:` +
      board
        .map((r) => r.map((c) => (c.terrain === 'VOID' ? '_' : '.')).join(''))
        .join('|');

    if (layoutSig !== this.boardSignature || maxJokerSlots !== this.maxJokerSlots) {
      this.rows = rows;
      this.cols = cols;
      this.starterId = starterId;
      this.maxJokerSlots = maxJokerSlots;
      this.boardSignature = layoutSig;
      this.rebuildBoardFrame();
      this.updateCameraFraming();
      this.anchorsDirty = true;
    }

    // Sync cell contents
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = board[r]?.[c];
        const vis = this.cellVisuals.get(`${r},${c}`);
        if (!cell || !vis) continue;

        // Terrain overlay
        const tSig = `${cell.terrain}:${cell.terrainCooldown ?? 0}`;
        if (tSig !== vis.terrainSignature) {
          vis.terrainSignature = tSig;
          if (vis.terrainOverlay) {
            disposeObject3D(vis.terrainOverlay);
            vis.cellGroup.remove(vis.terrainOverlay);
            vis.terrainOverlay = null;
          }
          if (
            cell.terrain === 'SPIRIT_VEIN' ||
            cell.terrain === 'SCORCHED' ||
            cell.terrain === 'TOXIC_MIST'
          ) {
            const key =
              cell.terrain === 'SPIRIT_VEIN'
                ? 'terrain_spirit_vein'
                : cell.terrain === 'SCORCHED'
                ? 'terrain_scorched'
                : 'terrain_toxic_mist';
            const mat = new THREE.MeshBasicMaterial({
              color:
                cell.terrain === 'SPIRIT_VEIN'
                  ? 0xfff3c4
                  : cell.terrain === 'SCORCHED'
                  ? 0xf7a072
                  : 0xc7a4e0,
              transparent: true,
              opacity: cell.terrainCooldown && cell.terrainCooldown > 0 ? 0.35 : 0.78,
              depthWrite: false,
            });
            loadAssetTexture(key, (tex) => {
              mat.map = tex;
              mat.color.setHex(0xffffff);
              mat.needsUpdate = true;
            });
            const overlay = new THREE.Mesh(
              new THREE.PlaneGeometry(CELL_SIZE * 0.94, CELL_SIZE * 0.94),
              mat
            );
            overlay.rotation.x = -Math.PI / 2;
            overlay.position.y = 0.023;
            vis.cellGroup.add(overlay);
            vis.terrainOverlay = overlay;
          }
        }

        // Item standee (grounded inside its own cell with contact shadow)
        const iSig = cell.itemId ?? '';
        if (iSig !== vis.itemSignature) {
          vis.itemSignature = iSig;
          if (vis.itemGroup) {
            disposeObject3D(vis.itemGroup);
            vis.cellGroup.remove(vis.itemGroup);
            vis.itemGroup = null;
          }
          if (cell.itemId) {
            const def = SPAWNERS_BY_ID[cell.itemId] ?? ITEMS_BY_ID[cell.itemId];
            if (def) {
              const isSpawner = Boolean(SPAWNERS_BY_ID[cell.itemId]);
              const itemSize = isSpawner ? 0.72 : 0.66;
              const itemMesh = createDieCutPapercraftMesh({
                assetKey: def.assetKey,
                width: itemSize,
                height: itemSize,
                tiltX: -0.42,
                label: def.name,
                contactShadow: true,
              });
              itemMesh.position.set(0, 0.025, CELL_SIZE * 0.16);
              itemMesh.userData = { cellCoord: { row: r, col: c } };
              vis.cellGroup.add(itemMesh);
              vis.itemGroup = itemMesh;
              vis.bouncePhase = 1.0;
            }
          }
        }

        // Obstacle overlay (laid nearly flat & centered strictly inside its own cell)
        const oSig = cell.obstacle;
        if (oSig !== vis.obstacleSignature) {
          vis.obstacleSignature = oSig;
          if (vis.obstacleGroup) {
            disposeObject3D(vis.obstacleGroup);
            vis.cellGroup.remove(vis.obstacleGroup);
            vis.obstacleGroup = null;
          }
          if (cell.obstacle !== 'NONE') {
            const obsKey =
              cell.obstacle === 'ICE'
                ? 'obstacle_ice'
                : cell.obstacle === 'WEB'
                ? 'obstacle_web'
                : 'obstacle_rubble';
            const obsSize = CELL_SIZE * 0.84;
            const obsMesh = createDieCutPapercraftMesh({
              assetKey: obsKey,
              width: obsSize,
              height: obsSize,
              tiltX: -1.45,
              castShadow: false,
            });
            obsMesh.position.set(0, 0.028, obsSize * 0.496);
            vis.cellGroup.add(obsMesh);
            vis.obstacleGroup = obsMesh;
          }
        }

        this.updateCellHighlightVisual(r, c, vis, inspectedCoord, hintPair);
      }
    }

    // Sync Jokers directly on the tea stall counter
    const jSig = `${maxJokerSlots}:${jokers.join(',')}`;
    if (jSig !== this.jokersSignature) {
      this.jokersSignature = jSig;
      for (let i = 0; i < this.jokerSlotVisuals.length; i++) {
        const slot = this.jokerSlotVisuals[i];
        const jId = jokers[i] ?? null;
        if (slot.figGroup) {
          disposeObject3D(slot.figGroup);
          this.jokerShelfGroup.remove(slot.figGroup);
          slot.figGroup = null;
        }
        slot.jokerId = jId;
        if (jId && i < maxJokerSlots) {
          const fig = new THREE.Group();
          fig.position.copy(slot.slotMesh.position);
          fig.position.y = slot.slotMesh.position.y + 0.016;
          const base = createWoodenStandBase(0.46, 0.32);
          fig.add(base);
          const card = createDieCutPapercraftMesh({
            assetKey: jId,
            width: 0.64,
            height: 0.78,
            tiltX: -0.22,
            contactShadow: true,
          });
          card.position.y = 0.05;
          fig.add(card);
          fig.userData = { jokerIndex: i };
          this.jokerShelfGroup.add(fig);
          slot.figGroup = fig;
        }
      }
    }

    // Sync Customer Standees in front of the counter
    const oSig = orders
      .map((o) => `${o.id}:${o.customerId}:${canFulfillOrder(board, o).canFulfill ? 1 : 0}`)
      .join('|');
    if (oSig !== this.ordersSignature) {
      this.ordersSignature = oSig;
      clearAndDisposeGroup(this.customersGroup);
      this.customerMeshes.clear();
      this.anchorsDirty = true;

      orders.slice(0, 3).forEach((order) => {
        const group = new THREE.Group();
        const standBase = createWoodenStandBase(0.84, 0.50);
        group.add(standBase);

        const standeeKey = mapCustomerToStandeeKey(order.customerId);
        const standee = createDieCutPapercraftMesh({
          assetKey: standeeKey,
          width: 1.24,
          height: 1.48,
          tiltX: -0.16,
          label: order.customerName,
          contactShadow: true,
        });
        standee.position.y = 0.06;
        group.add(standee);
        group.userData = { orderId: order.id };

        this.customersGroup.add(group);
        const ready = canFulfillOrder(board, order).canFulfill;
        this.customerMeshes.set(order.id, {
          group,
          anchorWorld: new THREE.Vector3(0, 1.54, 0),
          ready,
          order,
        });
      });
      this.layoutCustomers();
    }

    // Trigger merge particle burst & micro-shake on new merge
    if (lastMergeFxId > 0 && lastMergeFxId !== this.lastMergeFxId) {
      this.lastMergeFxId = lastMergeFxId;
      if (lastMergeCoord) {
        const vis = this.cellVisuals.get(`${lastMergeCoord.row},${lastMergeCoord.col}`);
        if (vis) {
          this.spawnBurst(vis.worldPos.clone().add(new THREE.Vector3(0, 0.35, 0)), 0xffe066, 16);
          vis.bouncePhase = 1.0;
        }
      }
      if (!this.reducedMotion) {
        this.shakeIntensity = Math.min(0.08, this.shakeIntensity + 0.035);
      }
    }
  }

  private layoutCustomers(): void {
    const desktopQueue: Array<{ x: number; z: number; rotY: number }> = [
      { x: -2.75, z: -2.45, rotY: 0.22 },
      { x: -3.95, z: -0.75, rotY: 0.34 },
      { x: -4.35, z: 1.15, rotY: 0.34 },
    ];
    const mobileCompact: Array<{ x: number; z: number; rotY: number }> = [
      { x: -1.86, z: 4.82, rotY: 0.1 },
      { x: 0.0, z: 4.92, rotY: 0.0 },
      { x: 1.86, z: 4.82, rotY: -0.1 },
    ];

    const slots = this.isPortraitLayout ? mobileCompact : desktopQueue;
    let idx = 0;
    this.customerMeshes.forEach((cust) => {
      const slot = slots[idx] ?? slots[slots.length - 1];
      cust.group.position.set(slot.x, 0.01, slot.z);
      cust.group.rotation.y = slot.rotY;
      if (this.isPortraitLayout) {
        // Anchor order bubbles cleanly below each customer's standee base so board & Jokers are 100% unobstructed
        cust.anchorWorld.set(slot.x, 0.0, slot.z + 0.5);
      } else {
        // Anchor to the LEFT of each queued customer so order bubbles stack cleanly down the left lane
        cust.anchorWorld.set(slot.x - 0.68, 1.24, slot.z);
      }
      idx++;
    });
    this.anchorsDirty = true;
  }

  public triggerOrderDeliveryFx(orderId: string): void {
    const cust = this.customerMeshes.get(orderId);
    if (cust) {
      this.spawnBurst(cust.anchorWorld.clone().add(new THREE.Vector3(0, -0.35, 0.2)), 0xff8c5a, 24);
    }
    this.boboExcitedTimer = 1.1;
    if (!this.reducedMotion) {
      this.shakeIntensity = Math.min(0.09, this.shakeIntensity + 0.045);
    }
  }

  private spawnBurst(origin: THREE.Vector3, colorHex: number, count: number): void {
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

  private updateCameraFraming(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    const isPortrait = aspect < 0.85;
    const portraitChanged = isPortrait !== this.isPortraitLayout;
    this.isPortraitLayout = isPortrait;

    this.camera.aspect = aspect;
    this.camera.fov = isPortrait ? 32 : 28.5;
    this.camera.updateProjectionMatrix();

    if (isPortrait) {
      // Zoomed-in steeper portrait framing: board fills ~95% screen width for ~1.5x larger touch cells
      const safeAspect = Math.max(0.36, aspect);
      const halfFovRad = THREE.MathUtils.degToRad(this.camera.fov / 2);
      const boardHalfSpan = (this.cols * CELL_STEP) / 2 + 0.48;
      const dist = Math.max(15.5, boardHalfSpan / (Math.tan(halfFovRad) * safeAspect));
      const pitchRad = THREE.MathUtils.degToRad(54);
      const lookZ = 0.42;
      this.baseCamPos.set(0.0, dist * Math.sin(pitchRad), lookZ + dist * Math.cos(pitchRad));
      this.baseCamLookAt.set(0.0, 0.15, lookZ);
    } else {
      // Desktop cozy 39° tilt-shift tabletop perspective (shows board, stall, roof tiles & alley horizon)
      const distScale = Math.max(1.0, 1.38 / Math.max(0.95, aspect));
      this.baseCamPos.set(0.18, 10.5 * distScale, 12.4 * distScale);
      this.baseCamLookAt.set(0.18, 0.82, -1.05);
    }

    // Keep fog strictly behind the diorama stage regardless of portrait/desktop camera distance
    if (this.scene.fog instanceof THREE.Fog) {
      const camDist = this.baseCamPos.distanceTo(this.baseCamLookAt);
      this.scene.fog.near = camDist + 10;
      this.scene.fog.far = camDist + 34;
    }

    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(this.baseCamLookAt);
    if (portraitChanged) {
      this.positionSideProps();
      this.layoutCustomers();
    }
    this.anchorsDirty = true;
  }

  private bindEvents(): void {
    const el = this.renderer?.domElement;
    if (!el) return;

    el.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    if (this.disposed || !this.renderer) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.updateCameraFraming();
  };

  private getNDC(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.container.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    );
  }

  private pickCellFromRay(): GridCoord | null {
    const hits = this.raycaster.intersectObjects(this.boardGroup.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (obj.userData?.cellCoord) {
          return obj.userData.cellCoord as GridCoord;
        }
        obj = obj.parent;
      }
    }
    return null;
  }

  private pickJokerFromRay(): number | null {
    const hits = this.raycaster.intersectObjects(this.jokerShelfGroup.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (typeof obj.userData?.jokerIndex === 'number') {
          return obj.userData.jokerIndex as number;
        }
        obj = obj.parent;
      }
    }
    return null;
  }

  private pickCustomerFromRay(): string | null {
    const hits = this.raycaster.intersectObjects(this.customersGroup.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (typeof obj.userData?.orderId === 'string') {
          return obj.userData.orderId as string;
        }
        obj = obj.parent;
      }
    }
    return null;
  }

  private isRayOverRecycleBin(): boolean {
    const hits = this.raycaster.intersectObjects(this.recycleBinGroup.children, true);
    return hits.length > 0;
  }

  private getDraggedItemId(): string | null {
    if (!this.isDragging || this.pointerDownKind !== 'cell' || !this.pointerDownCell) {
      return null;
    }
    return this.currentBoard[this.pointerDownCell.row]?.[this.pointerDownCell.col]?.itemId ?? null;
  }

  private getDragTargetKind(r: number, c: number): 'none' | 'merge' | 'move' | 'blocked' {
    if (!this.isDragging || this.pointerDownKind !== 'cell' || !this.pointerDownCell) {
      return 'none';
    }
    if (this.pointerDownCell.row === r && this.pointerDownCell.col === c) {
      return 'none';
    }
    const draggedId = this.getDraggedItemId();
    const targetCell = this.currentBoard[r]?.[c];
    if (!draggedId || !targetCell || targetCell.terrain === 'VOID' || targetCell.isLocked) {
      return 'blocked';
    }
    if (targetCell.obstacle !== 'NONE') {
      return 'blocked';
    }
    const path = this.getCachedCorridorPath(r, c);
    if (!path) {
      return 'blocked';
    }
    if (targetCell.itemId) {
      const mergeCheck = canMergeItems(draggedId, targetCell.itemId);
      if (mergeCheck.canMerge) return 'merge';
      if (!SPAWNERS_BY_ID[targetCell.itemId]) return 'move';
      return 'blocked';
    }
    return 'move';
  }

  private getCachedCorridorPath(r: number, c: number): GridCoord[] | null {
    const key = `${r},${c}`;
    if (this.dragCorridorPaths.has(key)) {
      return this.dragCorridorPaths.get(key) ?? null;
    }
    if (!this.pointerDownCell) return null;
    const p = findCorridorPath(this.currentBoard, this.pointerDownCell, { row: r, col: c });
    this.dragCorridorPaths.set(key, p);
    return p;
  }

  private computeDragReachability(): void {
    this.dragCorridorPaths.clear();
    if (!this.pointerDownCell) return;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (r === this.pointerDownCell.row && c === this.pointerDownCell.col) continue;
        const p = findCorridorPath(this.currentBoard, this.pointerDownCell, { row: r, col: c });
        this.dragCorridorPaths.set(`${r},${c}`, p);
      }
    }
  }

  private rebuildDragPathVisual(): void {
    const hoverKey =
      this.isDragging && this.hoveredCell ? `${this.hoveredCell.row},${this.hoveredCell.col}` : '';
    if (hoverKey === this.lastPathHoverKey) return;
    this.lastPathHoverKey = hoverKey;
    clearAndDisposeGroup(this.dragPathGroup);
    this.anchorsDirty = true;

    if (!this.isDragging || this.pointerDownKind !== 'cell' || !this.pointerDownCell || !this.hoveredCell) {
      return;
    }
    const { row: hr, col: hc } = this.hoveredCell;
    if (hr === this.pointerDownCell.row && hc === this.pointerDownCell.col) {
      return;
    }

    const fromVis = this.cellVisuals.get(`${this.pointerDownCell.row},${this.pointerDownCell.col}`);
    const toVis = this.cellVisuals.get(`${hr},${hc}`);
    if (!fromVis || !toVis) return;

    const kind = this.getDragTargetKind(hr, hc);
    if (kind === 'blocked' || kind === 'none') {
      const blockedMesh = createBlockedRouteVisual(fromVis.worldPos, toVis.worldPos);
      this.dragPathGroup.add(blockedMesh);
      return;
    }

    const path = this.getCachedCorridorPath(hr, hc);
    if (!path || path.length < 2) return;

    const points: THREE.Vector3[] = [];
    const spiritVeinIndices: number[] = [];
    const touchesVein = doesPathTouchSpiritVein(this.currentBoard, path);

    path.forEach((coord) => {
      const vis = this.cellVisuals.get(`${coord.row},${coord.col}`);
      if (vis) {
        points.push(vis.worldPos);
        if (touchesVein && this.currentBoard[coord.row]?.[coord.col]?.terrain === 'SPIRIT_VEIN') {
          spiritVeinIndices.push(points.length - 1);
        }
      }
    });

    if (points.length >= 2) {
      const colorHex = kind === 'merge' ? 0xffd24c : 0x4de896;
      const pathVisual = createCorridorPathVisual({
        points,
        colorHex,
        spiritVeinIndices,
      });
      this.dragPathGroup.add(pathVisual);
    }
  }

  private updateCellHighlightVisual(
    r: number,
    c: number,
    vis: CellVisualState,
    inspectedCoord?: GridCoord | null,
    hintPair?: GridCoord[] | null
  ): void {
    const isHovered = this.hoveredCell?.row === r && this.hoveredCell?.col === c;
    const isInspected = inspectedCoord?.row === r && inspectedCoord?.col === c;
    const isHinted = hintPair?.some((p) => p.row === r && p.col === c);
    const padMat = vis.highlightPad.material as THREE.MeshBasicMaterial;
    const ringMat = vis.highlightRing.material as THREE.MeshBasicMaterial;

    if (isHovered && this.isDragging) {
      const kind = this.getDragTargetKind(r, c);
      if (kind === 'merge') {
        padMat.color.setHex(0xffe047);
        padMat.opacity = 0.52;
        ringMat.color.setHex(0xffb800);
        ringMat.opacity = 0.96;
        return;
      }
      if (kind === 'move') {
        padMat.color.setHex(0x5ee890);
        padMat.opacity = 0.42;
        ringMat.color.setHex(0x26b85e);
        ringMat.opacity = 0.95;
        return;
      }
      if (kind === 'blocked') {
        padMat.color.setHex(0xe8483c);
        padMat.opacity = 0.42;
        ringMat.color.setHex(0xd62828);
        ringMat.opacity = 0.96;
        return;
      }
      padMat.opacity = 0;
      ringMat.opacity = 0;
      return;
    }

    if (this.isDragging && this.pointerDownKind === 'cell' && this.pointerDownCell) {
      const isSource = this.pointerDownCell.row === r && this.pointerDownCell.col === c;
      if (!isSource) {
        const kind = this.getDragTargetKind(r, c);
        if (kind === 'merge') {
          padMat.color.setHex(0xffd24c);
          padMat.opacity = 0.24;
          ringMat.color.setHex(0xf4b942);
          ringMat.opacity = 0.58;
          return;
        }
        if (kind === 'blocked') {
          const cell = this.currentBoard[r]?.[c];
          if (cell && cell.terrain !== 'VOID' && !cell.isLocked && cell.obstacle === 'NONE') {
            padMat.color.setHex(0x2a1d15);
            padMat.opacity = 0.24;
            ringMat.opacity = 0;
            return;
          }
        }
      }
    }

    if (isHovered) {
      padMat.color.setHex(0xffd24c);
      padMat.opacity = 0.25;
      ringMat.color.setHex(0xffd24c);
      ringMat.opacity = 0.85;
    } else if (isInspected) {
      padMat.color.setHex(0x88e08d);
      padMat.opacity = 0.25;
      ringMat.color.setHex(0x88e08d);
      ringMat.opacity = 0.85;
    } else if (isHinted) {
      padMat.color.setHex(0xfff0a5);
      padMat.opacity = 0.2;
      ringMat.color.setHex(0xfff0a5);
      ringMat.opacity = 0.6;
    } else {
      padMat.opacity = 0;
      ringMat.opacity = 0;
    }
  }

  private refreshDragHighlights(): void {
    this.cellVisuals.forEach((vis, key) => {
      const [rStr, cStr] = key.split(',');
      this.updateCellHighlightVisual(Number(rStr), Number(cStr), vis);
    });
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.disposed || this.activePointerId !== null) return;
    this.activePointerId = e.pointerId;
    this.pointerStartX = e.clientX;
    this.pointerStartY = e.clientY;
    this.isDragging = false;
    this.pointerDownKind = null;
    this.pointerDownCell = null;
    this.pointerDownJokerIndex = null;
    this.pointerDownOrderId = null;

    const ndc = this.getNDC(e.clientX, e.clientY);
    this.raycaster.setFromCamera(ndc, this.camera);

    const cellCoord = this.pickCellFromRay();
    if (cellCoord) {
      this.pointerDownKind = 'cell';
      this.pointerDownCell = cellCoord;
      return;
    }

    const jokerIdx = this.pickJokerFromRay();
    if (jokerIdx !== null) {
      this.pointerDownKind = 'joker';
      this.pointerDownJokerIndex = jokerIdx;
      this.callbacks.onHoverJoker(jokerIdx);
      return;
    }

    const orderId = this.pickCustomerFromRay();
    if (orderId) {
      this.pointerDownKind = 'customer';
      this.pointerDownOrderId = orderId;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.disposed) return;

    const ndc = this.getNDC(e.clientX, e.clientY);
    this.raycaster.setFromCamera(ndc, this.camera);

    if (this.activePointerId !== e.pointerId) {
      // Hover detection when not dragging
      const jIdx = this.pickJokerFromRay();
      if (jIdx !== this.hoveredJokerIndex) {
        this.hoveredJokerIndex = jIdx;
        this.callbacks.onHoverJoker(jIdx);
      }
      return;
    }

    const dx = e.clientX - this.pointerStartX;
    const dy = e.clientY - this.pointerStartY;
    const dist = Math.hypot(dx, dy);
    const baseThreshold = getTuning().dragThresholdPx;
    // Slightly firmer deadzone on touch to prevent accidental drags during quick spawner taps
    const threshold = e.pointerType === 'touch' ? Math.max(baseThreshold, 12) : baseThreshold;

    if (!this.isDragging && dist >= threshold) {
      if (this.pointerDownKind === 'cell' && this.pointerDownCell) {
        const cell = this.currentBoard[this.pointerDownCell.row]?.[this.pointerDownCell.col];
        if (
          cell &&
          cell.itemId &&
          !SPAWNERS_BY_ID[cell.itemId] &&
          !cell.isLocked &&
          cell.obstacle === 'NONE'
        ) {
          this.isDragging = true;
          this.computeDragReachability();
          this.callbacks.onStartDragging(this.pointerDownCell.row, this.pointerDownCell.col);
          this.createDragProxy(cell.itemId);
          this.refreshDragHighlights();
        }
      } else if (
        this.pointerDownKind === 'joker' &&
        this.pointerDownJokerIndex !== null &&
        this.currentJokers[this.pointerDownJokerIndex]
      ) {
        this.isDragging = true;
      }
    }

    if (this.isDragging && this.pointerDownKind === 'cell') {
      // On touch drag, offset raycast upward by 32px so the player's finger never occludes the item or target cell
      const isTouch = e.pointerType === 'touch';
      if (isTouch) {
        const liftNdc = this.getNDC(e.clientX, e.clientY - 32);
        this.raycaster.setFromCamera(liftNdc, this.camera);
      }

      this.hoveredCell = this.pickCellFromRay();
      this.hoveredRecycle = this.isRayOverRecycleBin();
      const custId = this.pickCustomerFromRay();
      if (custId !== this.hoveredOrderId) {
        this.hoveredOrderId = custId;
        this.callbacks.onHoverOrder(custId);
      }

      const hitPt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.dragPlane, hitPt)) {
        if (this.dragProxyGroup) {
          this.dragProxyGroup.position.set(hitPt.x, isTouch ? 0.96 : 0.78, hitPt.z);
        }

        // Snap drop guide footprint + vertical drop beam onto exact hoveredCell center to eliminate parallax guesswork
        const hoveredVis = this.hoveredCell
          ? this.cellVisuals.get(`${this.hoveredCell.row},${this.hoveredCell.col}`)
          : null;
        const guideX = hoveredVis ? hoveredVis.worldPos.x : hitPt.x;
        const guideZ = hoveredVis ? hoveredVis.worldPos.z : hitPt.z;

        if (this.dragShadowMesh) {
          this.dragShadowMesh.position.set(guideX, 0.25, guideZ);
          const kind = this.hoveredCell
            ? this.getDragTargetKind(this.hoveredCell.row, this.hoveredCell.col)
            : 'none';
          const sMat = this.dragShadowMesh.material as THREE.MeshBasicMaterial;
          sMat.color.setHex(
            kind === 'merge'
              ? 0xffc400
              : kind === 'move'
              ? 0x2ecc71
              : kind === 'blocked'
              ? 0xe8483c
              : 0x362519
          );
          sMat.opacity = kind !== 'none' ? 0.65 : 0.35;
        }
        if (this.dragBeamMesh) {
          this.dragBeamMesh.position.set(guideX, 0.52, guideZ);
          this.dragBeamMesh.visible = Boolean(hoveredVis);
          const kind = this.hoveredCell
            ? this.getDragTargetKind(this.hoveredCell.row, this.hoveredCell.col)
            : 'none';
          const bMat = this.dragBeamMesh.material as THREE.MeshBasicMaterial;
          bMat.color.setHex(
            kind === 'merge'
              ? 0xffe047
              : kind === 'move'
              ? 0x5ee890
              : kind === 'blocked'
              ? 0xff5a4f
              : 0xfff8ee
          );
          bMat.opacity = kind !== 'none' ? 0.42 : 0.18;
        }
      }

      this.rebuildDragPathVisual();
      this.refreshDragHighlights();

      // Highlight hovered customer standee & recycle bin
      this.customerMeshes.forEach((cust, id) => {
        const isTarget = id === this.hoveredOrderId;
        cust.group.scale.setScalar(isTarget ? 1.07 : 1.0);
      });
      const baseBinScale = this.isPortraitLayout ? 0.86 : 1.0;
      this.recycleBinGroup.scale.setScalar(this.hoveredRecycle ? baseBinScale * 1.08 : baseBinScale);
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.disposed || this.activePointerId !== e.pointerId) return;

    const dragLiftY =
      this.isDragging && this.pointerDownKind === 'cell' && e.pointerType === 'touch' ? 32 : 0;
    const ndc = this.getNDC(e.clientX, e.clientY - dragLiftY);
    this.raycaster.setFromCamera(ndc, this.camera);

    if (this.isDragging) {
      if (this.pointerDownKind === 'cell' && this.pointerDownCell) {
        const from = this.pointerDownCell;
        const targetOrder = this.pickCustomerFromRay();
        if (targetOrder) {
          const cust = this.customerMeshes.get(targetOrder);
          const canDeliver = Boolean(
            cust && canFulfillOrder(this.currentBoard, cust.order, from).canFulfill
          );
          this.callbacks.onSubmitOrder(targetOrder, from);
          if (canDeliver) {
            this.triggerOrderDeliveryFx(targetOrder);
          }
        } else if (this.isRayOverRecycleBin()) {
          this.callbacks.onRecycleCell(from.row, from.col);
        } else {
          const toCell = this.pickCellFromRay();
          if (toCell && (toCell.row !== from.row || toCell.col !== from.col)) {
            this.callbacks.onDropCell(from.row, from.col, toCell.row, toCell.col);
          }
        }
        this.callbacks.onEndDragging();
      } else if (this.pointerDownKind === 'joker' && this.pointerDownJokerIndex !== null) {
        const toJoker = this.pickJokerFromRay();
        if (
          toJoker !== null &&
          toJoker !== this.pointerDownJokerIndex &&
          toJoker < this.currentJokers.length
        ) {
          this.callbacks.onReorderJokers(this.pointerDownJokerIndex, toJoker);
        }
      }
    } else {
      // Tap interaction
      if (this.pointerDownKind === 'cell' && this.pointerDownCell) {
        this.callbacks.onTapCell(this.pointerDownCell.row, this.pointerDownCell.col);
      } else if (this.pointerDownKind === 'customer' && this.pointerDownOrderId) {
        const cust = this.customerMeshes.get(this.pointerDownOrderId);
        if (cust?.ready) {
          this.callbacks.onSubmitOrder(this.pointerDownOrderId);
          this.triggerOrderDeliveryFx(this.pointerDownOrderId);
        } else {
          this.callbacks.onSelectOrder(this.pointerDownOrderId);
        }
      } else if (this.pointerDownKind === 'joker' && this.pointerDownJokerIndex !== null) {
        this.callbacks.onHoverJoker(this.pointerDownJokerIndex);
      } else {
        this.callbacks.onHoverJoker(null);
      }
    }

    this.cleanupPointerState();
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    if (this.activePointerId !== e.pointerId) return;
    if (this.isDragging && this.pointerDownKind === 'cell') {
      this.callbacks.onEndDragging();
    }
    this.cleanupPointerState();
  };

  private cleanupPointerState(): void {
    this.activePointerId = null;
    this.isDragging = false;
    this.pointerDownKind = null;
    this.pointerDownCell = null;
    this.pointerDownJokerIndex = null;
    this.pointerDownOrderId = null;
    this.hoveredCell = null;
    this.hoveredRecycle = false;
    this.recycleBinGroup.scale.setScalar(this.isPortraitLayout ? 0.86 : 1.0);
    this.dragCorridorPaths.clear();
    this.lastPathHoverKey = '';
    clearAndDisposeGroup(this.dragPathGroup);
    this.anchorsDirty = true;
    this.customerMeshes.forEach((cust) => {
      cust.group.scale.setScalar(1.0);
    });
    if (this.hoveredOrderId !== null) {
      this.hoveredOrderId = null;
      this.callbacks.onHoverOrder(null);
    }
    this.refreshDragHighlights();
    this.clearDragProxy();
  }

  private createDragProxy(itemId: string): void {
    this.clearDragProxy();
    const def = ITEMS_BY_ID[itemId];
    if (!def) return;

    const proxy = createDieCutPapercraftMesh({
      assetKey: def.assetKey,
      width: 0.92,
      height: 0.92,
      tiltX: -0.35,
      label: def.name,
    });
    proxy.position.set(0, 0.72, 0);
    this.effectsGroup.add(proxy);
    this.dragProxyGroup = proxy;

    const shadowGeo = new THREE.CircleGeometry(0.36, 20);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x362519,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.15, 0.9, 1);
    this.effectsGroup.add(shadow);
    this.dragShadowMesh = shadow;

    const beamGeo = new THREE.CylinderGeometry(0.055, 0.12, 0.56, 12, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffe047,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.visible = false;
    this.effectsGroup.add(beam);
    this.dragBeamMesh = beam;
  }

  private clearDragProxy(): void {
    if (this.dragProxyGroup) {
      disposeObject3D(this.dragProxyGroup);
      this.effectsGroup.remove(this.dragProxyGroup);
      this.dragProxyGroup = null;
    }
    if (this.dragShadowMesh) {
      disposeObject3D(this.dragShadowMesh);
      this.effectsGroup.remove(this.dragShadowMesh);
      this.dragShadowMesh = null;
    }
    if (this.dragBeamMesh) {
      disposeObject3D(this.dragBeamMesh);
      this.effectsGroup.remove(this.dragBeamMesh);
      this.dragBeamMesh = null;
    }
  }

  private projectToScreen(worldPos: THREE.Vector3): ScreenAnchor {
    const v = worldPos.clone().project(this.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      visible: v.z < 1 && v.z > -1,
    };
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      // Lantern gentle sway & warm light flicker
      if (!this.reducedMotion) {
        this.lanternGroups.forEach((l, idx) => {
          l.rotation.z = Math.sin(elapsed * 1.4 + idx * 1.8) * 0.06;
        });
        if (this.lanternLight) {
          this.lanternLight.intensity =
            (this.isFeverActive ? 3.2 : 2.3) + Math.sin(elapsed * 4.5) * 0.14;
        }
      }

      // Bobo breathing & Fever/delivery excitement
      if (this.boboGroup && !this.reducedMotion) {
        if (this.boboExcitedTimer > 0) {
          this.boboExcitedTimer = Math.max(0, this.boboExcitedTimer - dt);
        }
        const excited = this.isFeverActive || this.boboExcitedTimer > 0;
        const freq = excited ? 8.5 : 2.3;
        const amp = excited ? 0.12 : 0.03;
        const sY = 1 + Math.sin(elapsed * freq) * amp;
        const sX = 1 - Math.sin(elapsed * freq) * (amp * 0.6);
        this.boboGroup.scale.set(sX, sY, 1);
        this.boboGroup.position.y = 0.0 + (excited ? Math.abs(Math.sin(elapsed * freq)) * 0.16 : 0);
      }

      // Customer standees subtle breathing / ready bounce
      if (!this.reducedMotion) {
        let cIdx = 0;
        this.customerMeshes.forEach((cust) => {
          const phase = elapsed * (cust.ready ? 5.2 : 2.0) + cIdx * 1.3;
          const lift = cust.ready ? Math.abs(Math.sin(phase)) * 0.09 : Math.sin(phase) * 0.015;
          cust.group.position.y = 0.01 + lift;
          cIdx++;
        });
      }

      // Trash can flip-top lid & warm floor glow animation
      if (this.recycleLidPivot) {
        const openTarget = this.isDragging && this.hoveredRecycle ? 1 : 0;
        if (this.reducedMotion) {
          this.recycleLidOpenProgress = openTarget;
        } else {
          this.recycleLidOpenProgress += (openTarget - this.recycleLidOpenProgress) * Math.min(1, dt * 14);
        }
        this.recycleLidPivot.rotation.x = -0.78 * this.recycleLidOpenProgress;
      }
      if (this.recycleGlowRing) {
        const gMat = this.recycleGlowRing.material as THREE.MeshBasicMaterial;
        const glowTarget = this.isDragging && this.hoveredRecycle ? 0.68 : 0;
        if (this.reducedMotion) {
          gMat.opacity = glowTarget;
        } else {
          gMat.opacity += (glowTarget - gMat.opacity) * Math.min(1, dt * 14);
        }
        const pulse = this.isDragging && this.hoveredRecycle && !this.reducedMotion
          ? 1.04 + Math.sin(elapsed * 7) * 0.05
          : 1.0;
        this.recycleGlowRing.scale.setScalar(pulse);
      }

      // Dust motes drift
      if (this.dustPoints && !this.reducedMotion) {
        this.dustPoints.rotation.y = Math.sin(elapsed * 0.08) * 0.06;
      }

      // Cell squash-and-stretch bounce & merge-target preview bob
      this.cellVisuals.forEach((vis, key) => {
        if (!vis.itemGroup) return;
        const [rStr, cStr] = key.split(',');
        const isMergeTarget =
          this.isDragging &&
          this.hoveredCell?.row === Number(rStr) &&
          this.hoveredCell?.col === Number(cStr) &&
          this.getDragTargetKind(Number(rStr), Number(cStr)) === 'merge';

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
      const isShaking = this.shakeIntensity > 0.001 && !this.reducedMotion;
      if (isShaking) {
        this.camera.position.set(
          this.baseCamPos.x + (Math.random() - 0.5) * this.shakeIntensity,
          this.baseCamPos.y + (Math.random() - 0.5) * this.shakeIntensity,
          this.baseCamPos.z
        );
        this.shakeIntensity *= Math.pow(0.08, dt);
        this.anchorsDirty = true;
      } else {
        this.camera.position.copy(this.baseCamPos);
      }
      this.camera.lookAt(this.baseCamLookAt);

      this.renderer?.render(this.scene, this.camera);

      // Project 2D screen anchors for React overlay only when dirty (camera moved/resized/scene changed)
      if (this.anchorsDirty) {
        this.anchorsDirty = false;
        const cells: Record<string, ScreenAnchor> = {};
        this.cellVisuals.forEach((vis, key) => {
          cells[key] = this.projectToScreen(vis.worldPos);
        });
        const orders: Record<string, ScreenAnchor> = {};
        this.customerMeshes.forEach((cust, id) => {
          orders[id] = this.projectToScreen(cust.anchorWorld);
        });
        const jokers: Record<number, ScreenAnchor> = {};
        this.jokerSlotVisuals.forEach((slot, idx) => {
          jokers[idx] = this.projectToScreen(slot.worldPos);
        });

        let blockedHint: ScreenAnchor | null = null;
        if (
          this.isDragging &&
          this.pointerDownKind === 'cell' &&
          this.hoveredCell &&
          this.getDragTargetKind(this.hoveredCell.row, this.hoveredCell.col) === 'blocked'
        ) {
          const hoveredVis = this.cellVisuals.get(`${this.hoveredCell.row},${this.hoveredCell.col}`);
          if (hoveredVis) {
            blockedHint = this.projectToScreen(
              hoveredVis.worldPos.clone().add(new THREE.Vector3(0, 0.58, 0))
            );
          }
        }

        this.callbacks.onAnchorsUpdate({
          cells,
          orders,
          jokers,
          recycleBin: this.projectToScreen(
            this.recycleBinWorldPos.clone().add(
              this.isPortraitLayout
                ? new THREE.Vector3(-0.96, 0.45, -0.22)
                : new THREE.Vector3(0, 0.02, 0.56)
            )
          ),
          bobo: this.projectToScreen(this.boboWorldPos),
          isPortrait: this.isPortraitLayout,
          blockedHint,
        });
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    const el = this.renderer?.domElement;
    if (el) {
      el.removeEventListener('pointerdown', this.handlePointerDown);
    }
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
    window.removeEventListener('resize', this.handleResize);

    disposeObject3D(this.scene);

    if (this.renderer) {
      this.renderer.dispose();
      if (this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
      this.renderer = null;
    }
  }
}
