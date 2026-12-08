import * as THREE from 'three';
import {
  ITEMS_BY_ID,
  SPAWNERS_BY_ID,
  STARTERS_BY_ID,
  getTuning,
} from '../data';
import { canFulfillOrder } from '../engine';
import type { BoardCell, CustomerOrder, GridCoord, StarterId } from '../types/board';
import {
  clearAndDisposeGroup,
  createDieCutPapercraftMesh,
  createSoftDustTexture,
  createVignetteFloorTexture,
  createWoodTableTexture,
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
const BOARD_Z_OFFSET = 0.85;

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
  private recycleBinWorldPos = new THREE.Vector3(3.6, 0.4, 2.4);
  private boboWorldPos = new THREE.Vector3(-3.05, 1.85, -3.85);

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
    this.scene.background = new THREE.Color(0x523724);
    this.scene.fog = new THREE.FogExp2(0x523724, 0.026);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(30, width / height, 0.5, 80);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(width, height);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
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

    this.setupLighting();
    this.buildEnvironmentStage();
    this.buildRecycleBin();
    this.updateCameraFraming();
    this.bindEvents();
    this.startLoop();
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xfff1dc, 0x6b472b, 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe6c2, 1.55);
    sun.position.set(5.5, 11.5, 6.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 32;
    sun.shadow.camera.left = -8.5;
    sun.shadow.camera.right = 8.5;
    sun.shadow.camera.top = 8.5;
    sun.shadow.camera.bottom = -8.5;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rimLight = new THREE.DirectionalLight(0xffcda0, 0.45);
    rimLight.position.set(-6, 5, -7);
    this.scene.add(rimLight);

    const lanternLight = new THREE.PointLight(0xffb454, 2.4, 14, 1.6);
    lanternLight.position.set(0, 2.7, -3.2);
    this.scene.add(lanternLight);
    this.lanternLight = lanternLight;
  }

  private buildEnvironmentStage(): void {
    // Seamless warm wood-grain studio tabletop
    const woodTex = createWoodTableTexture();
    const tableGeo = new THREE.PlaneGeometry(52, 40);
    const tableMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.85,
      metalness: 0.04,
    });
    const tableMesh = new THREE.Mesh(tableGeo, tableMat);
    tableMesh.rotation.x = -Math.PI / 2;
    tableMesh.position.set(0, 0, -2);
    tableMesh.receiveShadow = true;
    this.shopStageGroup.add(tableMesh);

    // Subtle warm vignette overlay on tabletop edges
    const vigTex = createVignetteFloorTexture();
    const vigGeo = new THREE.PlaneGeometry(24, 18);
    const vigMat = new THREE.MeshBasicMaterial({
      map: vigTex,
      transparent: true,
      depthWrite: false,
    });
    const vigMesh = new THREE.Mesh(vigGeo, vigMat);
    vigMesh.rotation.x = -Math.PI / 2;
    vigMesh.position.set(0, 0.004, -0.5);
    this.shopStageGroup.add(vigMesh);

    // Soft-focus Alley Backdrop behind the 3D shop
    const bgGeo = new THREE.PlaneGeometry(24, 11.5);
    const bgMat = new THREE.MeshBasicMaterial({
      color: 0xeed9be,
      fog: true,
    });
    const bgMesh = new THREE.Mesh(bgGeo, bgMat);
    bgMesh.position.set(0, 4.4, -8.8);
    this.shopStageGroup.add(bgMesh);
    loadAssetTexture('diorama_street_bg', (tex) => {
      bgMat.map = tex;
      bgMat.color.setHex(0xffffff);
      bgMat.needsUpdate = true;
    });

    // Midground 3D Tea Shop Counter & Alley Diorama Ledge (bridges tabletop & background)
    const counterBaseMat = new THREE.MeshStandardMaterial({
      color: 0x8b5a34,
      roughness: 0.8,
    });
    const counterTopMat = new THREE.MeshStandardMaterial({
      color: 0xc99663,
      roughness: 0.7,
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: 0x4a3525,
      roughness: 0.85,
    });

    const counterBase = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.82, 0.95), counterBaseMat);
    counterBase.position.set(0, 0.41, -3.55);
    counterBase.castShadow = true;
    counterBase.receiveShadow = true;
    this.shopStageGroup.add(counterBase);

    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(11.1, 0.14, 1.18), counterTopMat);
    counterTop.position.set(0, 0.88, -3.52);
    counterTop.castShadow = true;
    counterTop.receiveShadow = true;
    this.shopStageGroup.add(counterTop);

    // Wooden shopfront side posts
    for (const x of [-4.15, 4.15]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.2, 0.24), darkTrimMat);
      post.position.set(x, 1.6, -3.85);
      post.castShadow = true;
      this.shopStageGroup.add(post);
    }

    // Overhead shop beam & corrugated awning eaves (raised high so Bobo & standees are 100% unobstructed)
    const beam = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.34, 0.38), darkTrimMat);
    beam.position.set(0, 3.68, -3.85);
    beam.castShadow = true;
    this.shopStageGroup.add(beam);

    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(9.5, 0.12, 1.2),
      new THREE.MeshStandardMaterial({ color: 0xb84a39, roughness: 0.78 })
    );
    awning.position.set(0, 3.55, -3.42);
    awning.rotation.x = 0.26;
    awning.castShadow = true;
    this.shopStageGroup.add(awning);

    // Scalloped cream awning trim
    for (let i = -6; i <= 6; i++) {
      const scallop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12),
        new THREE.MeshStandardMaterial({ color: 0xfff8ee, roughness: 0.85 })
      );
      scallop.rotation.x = Math.PI / 2;
      scallop.position.set(i * 0.7, 3.38, -2.85);
      this.shopStageGroup.add(scallop);
    }

    // Hanging swaying miniature lanterns
    this.lanternGroups = [];
    for (const lx of [-3.65, 3.65]) {
      const lPivot = new THREE.Group();
      lPivot.position.set(lx, 3.38, -2.95);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.32, 6), darkTrimMat);
      cord.position.y = -0.16;
      lPivot.add(cord);

      const lanternSprite = createDieCutPapercraftMesh({
        assetKey: 'diorama_lantern',
        width: 0.56,
        height: 0.66,
        tiltX: 0,
      });
      lanternSprite.position.y = -0.88;
      lPivot.add(lanternSprite);
      this.shopStageGroup.add(lPivot);
      this.lanternGroups.push(lPivot);
    }

    // Bobo standing behind the left-side counter wing (100% visible!)
    const bobo = new THREE.Group();
    bobo.position.set(-3.1, 0.92, -3.65);
    const boboStandee = createDieCutPapercraftMesh({
      assetKey: 'standee_bobo',
      width: 1.32,
      height: 1.52,
      tiltX: -0.14,
    });
    bobo.add(boboStandee);
    this.shopStageGroup.add(bobo);
    this.boboGroup = bobo;
    this.boboWorldPos.set(-3.1, 2.32, -3.65);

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
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.shopStageGroup.add(this.dustPoints);
  }

  private buildRecycleBin(): void {
    clearAndDisposeGroup(this.recycleBinGroup);
    const binGroup = new THREE.Group();

    const trayBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.34, 0.95),
      new THREE.MeshStandardMaterial({ color: 0xa63429, roughness: 0.65 })
    );
    trayBase.position.y = 0.17;
    trayBase.castShadow = true;
    trayBase.receiveShadow = true;
    binGroup.add(trayBase);

    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(1.04, 0.08, 1.04),
      new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.75 })
    );
    rim.position.y = 0.34;
    rim.castShadow = true;
    binGroup.add(rim);

    const icon = createDieCutPapercraftMesh({
      assetKey: 'ui_recycle_tray',
      width: 0.84,
      height: 0.84,
      tiltX: -0.35,
    });
    icon.position.set(0, 0.35, 0);
    binGroup.add(icon);

    this.recycleBinGroup.add(binGroup);
    this.positionSideProps();
  }

  private positionSideProps(): void {
    const halfW = (this.cols * CELL_STEP) / 2;
    const halfH = (this.rows * CELL_STEP) / 2;
    this.recycleBinWorldPos.set(halfW + 0.68, 0.0, BOARD_Z_OFFSET + halfH - 0.52);
    this.recycleBinGroup.position.copy(this.recycleBinWorldPos);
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

        // Highlight ring for drag target / inspection
        const ringGeo = new THREE.RingGeometry(0.34, 0.42, 24);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xffe073,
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

    const halfH = (this.rows * CELL_STEP) / 2;
    const shelfZ = BOARD_Z_OFFSET - halfH - 0.62;
    const slotCount = 5;
    const slotStep = 1.04;
    const shelfWidth = slotCount * slotStep + 0.55;

    // 3D Wooden Joker shelf mounted directly along top rim of the board
    const shelfBase = new THREE.Mesh(
      new THREE.BoxGeometry(shelfWidth, 0.24, 0.82),
      new THREE.MeshStandardMaterial({ color: 0xa67446, roughness: 0.78 })
    );
    shelfBase.position.set(0, 0.14, shelfZ);
    shelfBase.castShadow = true;
    shelfBase.receiveShadow = true;
    this.jokerShelfGroup.add(shelfBase);

    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(shelfWidth + 0.06, 0.1, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.85 })
    );
    rail.position.set(0, 0.27, shelfZ + 0.35);
    this.jokerShelfGroup.add(rail);

    const startX = -((slotCount - 1) * slotStep) / 2;
    for (let i = 0; i < slotCount; i++) {
      const sx = startX + i * slotStep;
      const isLocked = i >= this.maxJokerSlots;
      const slotMat = new THREE.MeshStandardMaterial({
        color: isLocked ? 0x6e5038 : 0xdcb98a,
        roughness: 0.85,
      });
      const slotMesh = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 0.64), slotMat);
      slotMesh.position.set(sx, 0.27, shelfZ);
      slotMesh.receiveShadow = true;
      slotMesh.userData = { jokerIndex: i };
      this.jokerShelfGroup.add(slotMesh);

      if (isLocked) {
        const lockFig = createDieCutPapercraftMesh({
          assetKey: 'ui_lock',
          width: 0.45,
          height: 0.45,
          tiltX: -0.35,
        });
        lockFig.position.set(sx, 0.29, shelfZ);
        this.jokerShelfGroup.add(lockFig);
      }

      this.jokerSlotVisuals.push({
        slotMesh,
        figGroup: null,
        worldPos: new THREE.Vector3(sx, 0.72, shelfZ),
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

        // Item standee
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
              const itemMesh = createDieCutPapercraftMesh({
                assetKey: def.assetKey,
                width: SPAWNERS_BY_ID[cell.itemId] ? 0.88 : 0.78,
                height: SPAWNERS_BY_ID[cell.itemId] ? 0.88 : 0.78,
                tiltX: -0.45,
                label: def.name,
              });
              itemMesh.position.y = 0.02;
              itemMesh.userData = { cellCoord: { row: r, col: c } };
              vis.cellGroup.add(itemMesh);
              vis.itemGroup = itemMesh;
              vis.bouncePhase = 1.0;
            }
          }
        }

        // Obstacle overlay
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
            const obsMesh = createDieCutPapercraftMesh({
              assetKey: obsKey,
              width: 0.86,
              height: 0.86,
              tiltX: -0.42,
            });
            obsMesh.position.set(0, 0.04, 0.08);
            vis.cellGroup.add(obsMesh);
            vis.obstacleGroup = obsMesh;
          }
        }

        // Highlight ring state
        const isHovered =
          this.hoveredCell?.row === r && this.hoveredCell?.col === c;
        const isInspected =
          inspectedCoord?.row === r && inspectedCoord?.col === c;
        const isHinted = hintPair?.some((p) => p.row === r && p.col === c);
        const ringMat = vis.highlightRing.material as THREE.MeshBasicMaterial;
        if (isHovered) {
          ringMat.color.setHex(0xffd24c);
          ringMat.opacity = 0.92;
        } else if (isInspected) {
          ringMat.color.setHex(0x88e08d);
          ringMat.opacity = 0.8;
        } else if (isHinted) {
          ringMat.color.setHex(0xfff0a5);
          ringMat.opacity = 0.55;
        } else {
          ringMat.opacity = 0;
        }
      }
    }

    // Sync Jokers on 3D shelf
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
          fig.position.y = 0.29;
          const base = createWoodenStandBase(0.54, 0.36);
          fig.add(base);
          const card = createDieCutPapercraftMesh({
            assetKey: jId,
            width: 0.72,
            height: 0.88,
            tiltX: -0.25,
          });
          card.position.y = 0.06;
          fig.add(card);
          fig.userData = { jokerIndex: i };
          this.jokerShelfGroup.add(fig);
          slot.figGroup = fig;
        }
      }
    }

    // Sync Customer Standees
    const oSig = orders
      .map((o) => `${o.id}:${o.customerId}:${canFulfillOrder(board, o).canFulfill ? 1 : 0}`)
      .join('|');
    if (oSig !== this.ordersSignature) {
      this.ordersSignature = oSig;
      clearAndDisposeGroup(this.customersGroup);
      this.customerMeshes.clear();
      this.anchorsDirty = true;

      const positions = [-1.95, 0.0, 1.95];
      orders.slice(0, 3).forEach((order, idx) => {
        const x = positions[idx] ?? 0;
        const z = -2.72;
        const group = new THREE.Group();
        group.position.set(x, 0.01, z);

        const standBase = createWoodenStandBase(0.9, 0.55);
        group.add(standBase);

        const standeeKey = mapCustomerToStandeeKey(order.customerId);
        const standee = createDieCutPapercraftMesh({
          assetKey: standeeKey,
          width: 1.38,
          height: 1.68,
          tiltX: -0.18,
          label: order.customerName,
        });
        standee.position.y = 0.06;
        group.add(standee);
        group.userData = { orderId: order.id };

        this.customersGroup.add(group);
        const ready = canFulfillOrder(board, order).canFulfill;
        this.customerMeshes.set(order.id, {
          group,
          anchorWorld: new THREE.Vector3(x, 1.88, z),
          ready,
          order,
        });
      });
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

    this.camera.aspect = aspect;
    this.camera.fov = isPortrait ? 31 : 28.5;
    this.camera.updateProjectionMatrix();

    if (isPortrait) {
      // Slightly steeper tilt & pulled back so full board + side recycle bin + customers fit cleanly
      const distFactor = Math.max(1.0, 0.62 / Math.max(0.36, aspect));
      this.baseCamPos.set(0.32, 18.0 * distFactor, 15.2 * distFactor);
      this.baseCamLookAt.set(0.32, 0.25, -0.45);
    } else {
      // Desktop cozy 39° tilt-shift tabletop perspective
      const distScale = Math.max(1.0, 1.38 / Math.max(0.95, aspect));
      this.baseCamPos.set(0.18, 9.9 * distScale, 11.5 * distScale);
      this.baseCamLookAt.set(0.18, 0.55, -0.75);
    }

    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(this.baseCamLookAt);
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
    const threshold = getTuning().dragThresholdPx;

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
          this.callbacks.onStartDragging(this.pointerDownCell.row, this.pointerDownCell.col);
          this.createDragProxy(cell.itemId);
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
      const hitPt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.dragPlane, hitPt)) {
        if (this.dragProxyGroup) {
          this.dragProxyGroup.position.set(hitPt.x, 0.72, hitPt.z);
        }
        if (this.dragShadowMesh) {
          this.dragShadowMesh.position.set(hitPt.x, 0.25, hitPt.z);
        }
      }

      this.hoveredCell = this.pickCellFromRay();
      this.hoveredRecycle = this.isRayOverRecycleBin();
      const custId = this.pickCustomerFromRay();
      if (custId !== this.hoveredOrderId) {
        this.hoveredOrderId = custId;
        this.callbacks.onHoverOrder(custId);
      }

      // Scale recycle bin slightly on hover
      this.recycleBinGroup.scale.setScalar(this.hoveredRecycle ? 1.12 : 1.0);
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.disposed || this.activePointerId !== e.pointerId) return;

    const ndc = this.getNDC(e.clientX, e.clientY);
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
    this.recycleBinGroup.scale.setScalar(1.0);
    if (this.hoveredOrderId !== null) {
      this.hoveredOrderId = null;
      this.callbacks.onHoverOrder(null);
    }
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

    const shadowGeo = new THREE.CircleGeometry(0.38, 20);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x362519,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.15, 0.85, 1);
    this.effectsGroup.add(shadow);
    this.dragShadowMesh = shadow;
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
        this.boboGroup.position.y = 0.92 + (excited ? Math.abs(Math.sin(elapsed * freq)) * 0.18 : 0);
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

      // Dust motes drift
      if (this.dustPoints && !this.reducedMotion) {
        this.dustPoints.rotation.y = Math.sin(elapsed * 0.08) * 0.06;
      }

      // Cell squash-and-stretch bounce
      this.cellVisuals.forEach((vis) => {
        if (vis.bouncePhase > 0 && vis.itemGroup) {
          vis.bouncePhase = Math.max(0, vis.bouncePhase - dt * 3.8);
          const s = 1 + Math.sin(vis.bouncePhase * Math.PI) * 0.24;
          vis.itemGroup.scale.set(1 / Math.sqrt(s), s, 1);
        } else if (vis.itemGroup) {
          vis.itemGroup.scale.set(1, 1, 1);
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

        this.callbacks.onAnchorsUpdate({
          cells,
          orders,
          jokers,
          recycleBin: this.projectToScreen(
            this.recycleBinWorldPos.clone().add(new THREE.Vector3(0, 0.72, 0))
          ),
          bobo: this.projectToScreen(this.boboWorldPos),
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
