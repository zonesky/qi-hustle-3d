import * as THREE from 'three';
import { audioManager } from '../audio';
import { ICE_TUNING, ITEMS_BY_ID, SPAWNERS_BY_ID } from '../data';
import type { FeedbackTier } from '../data/uiTokens';
import { resolveCharacterStandeeAsset } from '../data/gacha';
import { canFulfillOrder } from '../engine';
import type { BoardCell, StarterId } from '../types/board';
import {
  applyMountRiderTransformToStandee,
  clearAndDisposeGroup,
  createContactShadowTexture,
  createCosmeticsOverlayGroup,
  createDieCutPapercraftMesh,
  disposeObject3D,
  loadAssetTexture,
  setTextureMaxAnisotropy,
  updateDieCutStandeeTexturePath,
} from './papercraftFactory';
import {
  positionSideProps,
  rebuildBoardFrame,
  rebuildJokerShelf,
} from './diorama/boardAndShelfBuilder';
import { DioramaDragController } from './diorama/dragInteraction';
import {
  STAGE_METRICS,
  buildEnvironmentStage,
  buildRecycleBin,
  updateStageAmbience,
  type StageAmbienceRig,
} from './diorama/stageBuilder';
import { resetSharedGlbPropLoader } from './diorama/glbPropLoader';
import {
  DioramaPostFx,
  detectRecommendedPostFxQuality,
} from './diorama/dioramaPostFx';
import {
  DisposalRegistry,
  getRendererMemorySnapshot,
  type RendererMemorySnapshot,
} from './core/disposalRegistry';
import { DioramaCameraRig } from './diorama/cameraRig';
import { GameFeelCoordinator } from './diorama/gameFeel';
import { DioramaLightingRig } from './diorama/lightingRig';
import {
  BOARD_Z_OFFSET,
  CELL_SIZE,
  CELL_STEP,
  mapCustomerToCharacterId,
  mapCustomerToStandeeKey,
  type CameraFocusMode,
  type CellVisualState,
  type ComboHeatState,
  type CustomerVisualState,
  type DioramaCallbacks,
  type DioramaPostFxOptions,
  type DioramaSyncParams,
  type DragMagnetPreview,
  type DragRecycleUiState,
  type JokerSlotVisualState,
  type JuiceFlyEvent,
  type LayoutDebugSnapshot,
  type OrderDeliveryFlightEvent,
  type SceneAnchorsSnapshot,
  type ScreenAnchor,
} from './diorama/types';
import {
  DioramaVfxManager,
  type OrderDeliveryFlightLaunchOptions,
} from './diorama/vfxAndAnimation';
import type {
  GachaTheaterCallbacks,
  GachaTheaterController,
} from './gachaTheater/GachaTheaterController';
import type { GachaTheaterPlan } from './gachaTheater/director';

export type {
  CameraFocusMode,
  ComboHeatState,
  DioramaCallbacks,
  DioramaPostFxOptions,
  DragMagnetPreview,
  DragRecycleUiState,
  JuiceFlyEvent,
  LayoutDebugSnapshot,
  OrderDeliveryFlightEvent,
  SceneAnchorsSnapshot,
  ScreenAnchor,
};

export class DioramaGameController {
  private container: HTMLElement;
  private callbacks: DioramaCallbacks;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  private rootGroup = new THREE.Group();
  private boardGroup = new THREE.Group();
  private boardFrameGroup = new THREE.Group();
  private jokerShelfGroup = new THREE.Group();
  private recycleBinGroup = new THREE.Group();
  private shopStageGroup = new THREE.Group();
  private customersGroup = new THREE.Group();
  private effectsGroup = new THREE.Group();

  private boboGroup: THREE.Group | null = null;
  private boboStepCrate: THREE.Group | null = null;
  private boboCosmeticsGroup: THREE.Group | null = null;
  private raceOpponentGroup = new THREE.Group();
  private raceOpponentCharId: string | null = null;
  private gachaMachineGroup: THREE.Group | null = null;
  private raceBoardGroup: THREE.Group | null = null;
  private lanternGroups: THREE.Group[] = [];
  private dustPoints: THREE.Points | null = null;
  private stageAmbienceRig: StageAmbienceRig | null = null;
  private lightingRig: DioramaLightingRig | null = null;
  private postFx: DioramaPostFx | null = null;
  private cameraRig: DioramaCameraRig;
  private disposals = new DisposalRegistry();
  private reducedMotion = false;
  private isSoftwareRenderer = false;
  private lastSoftwareRenderMs = 0;
  private backgroundThrottled = false;
  private throttledSceneDirty = false;
  private deliveryFlightSeq = 0;
  private lastOrderReward: {
    orderId: string;
    spiritStones: number;
    gold: number;
    at: number;
  } | null = null;

  private cellVisuals = new Map<string, CellVisualState>();
  private customerMeshes = new Map<string, CustomerVisualState>();
  private jokerSlotVisuals: JokerSlotVisualState[] = [];

  private recycleLidPivot: THREE.Group | null = null;
  private recycleGlowRing: THREE.Mesh | null = null;
  private recycleBinWorldPos = new THREE.Vector3(3.6, 0.4, 2.4);
  private boboWorldPos = new THREE.Vector3(
    STAGE_METRICS.boboWorldXDesktop,
    STAGE_METRICS.boboBaseY + STAGE_METRICS.boboStandeeHeight * STAGE_METRICS.boboCrownFrac,
    STAGE_METRICS.boboWorldZ
  );
  private raceOpponentWorldPos = new THREE.Vector3(2.45, 2.22, STAGE_METRICS.boboWorldZ);
  private gachaMachineWorldPos = new THREE.Vector3(3.22, 2.38, -3.50);
  private raceBoardWorldPos = new THREE.Vector3(-4.12, 2.28, -3.38);
  private loadoutsSignature = '';
  private isPortraitLayout = false;
  private cameraFocus: CameraFocusMode = 'default';

  private dragController: DioramaDragController;
  private vfxManager: DioramaVfxManager;
  private gameFeel: GameFeelCoordinator;
  private unsubscribeAudioSettings: (() => void) | null = null;
  private simElapsed = 0;
  private gachaTheater: GachaTheaterController | null = null;
  private gachaTheaterActive = false;
  private gachaTheaterLoadToken = 0;
  private pendingGachaCrank = false;
  private pendingGachaSkip = false;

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
  private isInputLocked = false;
  private lastMergeFxId = 0;
  private lastIceSpreadAnimId = 0;

  private timer = new THREE.Timer();
  private disposed = false;
  private anchorsDirty = true;

  constructor(container: HTMLElement, callbacks: DioramaCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x3c4557);
    this.scene.fog = new THREE.Fog(0x4b434b, 26, 54);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(30, width / height, 0.5, 80);
    const initialAudio = audioManager.getSettings();
    const initialReduced = reducedMotion || initialAudio.reduceCameraMotion;
    this.reducedMotion = initialReduced;
    this.cameraRig = new DioramaCameraRig(this.camera, initialReduced);
    this.gameFeel = new GameFeelCoordinator({
      shakeStrength: reducedMotion ? 0 : initialAudio.shakeStrength,
      reduceFlashing: reducedMotion || initialAudio.reduceFlashing,
      reduceCameraMotion: initialReduced,
    });
    this.unsubscribeAudioSettings = audioManager.subscribeSettings((settings) => {
      const reduced = reducedMotion || settings.reduceCameraMotion;
      this.reducedMotion = reduced;
      this.cameraRig.setReducedMotion(reduced);
      this.vfxManager.setReducedMotion(reduced);
      this.postFx?.setOptions({
        reducedMotion: reduced || settings.reduceFlashing,
      });
      this.gameFeel.updateSettings({
        shakeStrength: reducedMotion ? 0 : settings.shakeStrength,
        reduceFlashing: reducedMotion || settings.reduceFlashing,
        reduceCameraMotion: reduced,
      });
    });

    this.vfxManager = new DioramaVfxManager(
      this.effectsGroup,
      initialReduced,
      (tier) => this.gameFeel.triggerFeedback(tier, this.timer.getElapsed()),
      {
        onJuiceFlyEvent: this.callbacks.onJuiceFlyEvent,
        projectToScreen: (p) => this.projectToScreen(p),
      }
    );
    this.dragController = new DioramaDragController({
      container: this.container,
      camera: this.camera,
      callbacks: this.callbacks,
      boardGroup: this.boardGroup,
      jokerShelfGroup: this.jokerShelfGroup,
      customersGroup: this.customersGroup,
      recycleBinGroup: this.recycleBinGroup,
      gachaMachineGroup: () => this.gachaMachineGroup,
      raceBoardGroup: () => this.raceBoardGroup,
      effectsGroup: this.effectsGroup,
      cellVisuals: this.cellVisuals,
      customerMeshes: this.customerMeshes,
      getBoardState: () => ({
        board: this.currentBoard,
        rows: this.rows,
        cols: this.cols,
        jokers: this.currentJokers,
        isPortraitLayout: this.isPortraitLayout,
        disposed: this.disposed,
        isInputLocked: this.isInputLocked,
      }),
      markAnchorsDirty: () => {
        this.anchorsDirty = true;
      },
      triggerOrderDeliveryFx: (orderId) => this.triggerOrderDeliveryFx(orderId),
      projectToScreen: (p) => this.projectToScreen(p),
      launchOrderDeliveryFlight: (ev) => this.launchOrderDeliveryFlight(ev),
    });

    let isCoarsePointer = false;
    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
      isCoarsePointer =
        typeof window !== 'undefined' &&
        (window.matchMedia?.('(pointer: coarse)').matches || width / height < 0.8);
      try {
        const gl = this.renderer.getContext();
        const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
        const glRenderer = String(
          debugExt
            ? gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)
            : gl.getParameter(gl.RENDERER)
        ).toLowerCase();
        this.isSoftwareRenderer =
          /swiftshader|llvmpipe|softpipe|software|basic render driver/.test(glRenderer);
      } catch {
        this.isSoftwareRenderer = false;
      }
      // Portrait mobile hides the heavy 3D architecture (~70% fewer draw calls), safely unlocking 2.0x Retina clarity!
      const maxDpr = this.isSoftwareRenderer ? 1.0 : 2.0;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      setTextureMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());
      this.renderer.setSize(width, height);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.06;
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
    this.rootGroup.add(this.raceOpponentGroup);
    this.rootGroup.add(this.effectsGroup);

    this.lightingRig = this.disposals.track(
      new DioramaLightingRig(this.scene, this.renderer, this.disposals, {
        enableEnvironment: !this.isSoftwareRenderer,
        shadowMapSize: this.isSoftwareRenderer ? 1024 : 2048,
      })
    );
    const recommendedPostFx = detectRecommendedPostFxQuality({
      isCoarsePointer,
      isSoftwareRenderer: this.isSoftwareRenderer,
      viewportWidth: width,
      viewportHeight: height,
      reducedMotion: initialReduced || initialAudio.reduceFlashing,
    });
    this.postFx = this.disposals.track(
      new DioramaPostFx(this.renderer, this.scene, this.camera, {
        enabled: recommendedPostFx !== 'off',
        quality: recommendedPostFx,
        reducedMotion: initialReduced || initialAudio.reduceFlashing,
      })
    );
    if (typeof document !== 'undefined') {
      this.timer.connect(document);
    }
    this.disposals.track(this.timer);

    const stage = buildEnvironmentStage(this.shopStageGroup, this.disposals);
    this.boboGroup = stage.boboGroup;
    this.boboStepCrate = stage.boboStepCrate;
    this.boboWorldPos.copy(stage.boboWorldPos);
    this.gachaMachineGroup = stage.gachaMachineGroup;
    this.gachaMachineWorldPos.copy(stage.gachaMachineWorldPos);
    this.raceBoardGroup = stage.raceBoardGroup;
    this.raceBoardWorldPos.copy(stage.raceBoardWorldPos);
    this.lanternGroups = stage.lanternGroups;
    this.dustPoints = stage.dustPoints;
    this.stageAmbienceRig = stage.ambienceRig;

    const bin = buildRecycleBin(this.recycleBinGroup, this.disposals);
    this.recycleLidPivot = bin.lidPivot;
    this.recycleGlowRing = bin.glowRing;
    this.vfxManager.resetRecycleLid();
    this.updateCameraFraming(true);
    this.positionSideProps();
    this.bindEvents();
    this.startLoop();
  }

  private positionSideProps(): void {
    const viewportWidth = Math.max(1, this.container.clientWidth);
    positionSideProps({
      cols: this.cols,
      rows: this.rows,
      isPortraitLayout: this.isPortraitLayout,
      viewportWidth,
      currentBoard: this.currentBoard,
      recycleBinGroup: this.recycleBinGroup,
      recycleBinWorldPos: this.recycleBinWorldPos,
    });

    // On portrait mobile:
    // - Hide blurry distant 3D buildings, roof awning, fences, side props, 3D Bobo, 3D customers, and bulky 3D joker shelf.
    // - Keep ONLY the warm matte clay stone countertop (`courtyard_clay_floor`, `floor_vignette`), floating dust motes,
    //   huge crisp 6x6 board, and tucked recycle bin so 2D crisp Bobo + 1-to-1 Customer Order Counter owns the upper band.
    const showFullDioramaArchitecture = !this.isPortraitLayout;
    this.jokerShelfGroup.visible = showFullDioramaArchitecture;
    this.customersGroup.visible = showFullDioramaArchitecture;
    for (const child of this.shopStageGroup.children) {
      const keepOnMobile =
        child.name === 'courtyard_clay_floor' ||
        child.name === 'floor_vignette' ||
        child === this.dustPoints;
      child.visible = showFullDioramaArchitecture || keepOnMobile;
    }
    if (this.boboGroup) this.boboGroup.visible = showFullDioramaArchitecture;
    if (this.boboStepCrate) this.boboStepCrate.visible = showFullDioramaArchitecture;
    if (this.gachaMachineGroup) this.gachaMachineGroup.visible = showFullDioramaArchitecture;
    if (this.raceBoardGroup) this.raceBoardGroup.visible = showFullDioramaArchitecture;

    const boboX = this.isPortraitLayout
      ? STAGE_METRICS.boboWorldXMobile
      : STAGE_METRICS.boboWorldXDesktop;
    if (this.boboGroup) {
      this.boboGroup.position.set(boboX, STAGE_METRICS.boboBaseY, STAGE_METRICS.boboWorldZ);
    }
    if (this.boboStepCrate) {
      this.boboStepCrate.position.set(boboX, 0.0, STAGE_METRICS.boboWorldZ);
    }
    this.boboWorldPos.set(
      boboX,
      STAGE_METRICS.boboBaseY + STAGE_METRICS.boboStandeeHeight * STAGE_METRICS.boboCrownFrac,
      STAGE_METRICS.boboWorldZ
    );

    if (this.gachaMachineGroup) {
      if (this.isPortraitLayout) {
        this.gachaMachineGroup.position.set(2.74, 0.0, -3.12);
        this.gachaMachineGroup.scale.setScalar(0.66);
        this.gachaMachineGroup.rotation.y = -0.20;
        this.gachaMachineWorldPos.set(2.74, 3.26, -3.12);
      } else {
        this.gachaMachineGroup.position.set(3.38, 0.0, -3.14);
        this.gachaMachineGroup.scale.setScalar(0.92);
        this.gachaMachineGroup.rotation.y = -0.18;
        this.gachaMachineWorldPos.set(3.38, 2.02, -3.14);
      }
    }
    if (this.raceBoardGroup) {
      if (this.isPortraitLayout) {
        this.raceBoardGroup.position.set(-2.86, 0.0, -3.12);
        this.raceBoardGroup.scale.setScalar(0.58);
        this.raceBoardGroup.rotation.y = 0.22;
        this.raceBoardWorldPos.set(-2.86, 3.26, -3.12);
      } else {
        this.raceBoardGroup.position.set(-4.06, 0.0, -3.14);
        this.raceBoardGroup.scale.setScalar(0.86);
        this.raceBoardGroup.rotation.y = 0.22;
        this.raceBoardWorldPos.set(-4.06, 1.88, -3.14);
      }
    }
    this.anchorsDirty = true;
  }

  private rebuildBoardAndShelf(): void {
    rebuildBoardFrame({
      boardFrameGroup: this.boardFrameGroup,
      boardGroup: this.boardGroup,
      cellVisuals: this.cellVisuals,
      rows: this.rows,
      cols: this.cols,
      starterId: this.starterId,
      currentBoard: this.currentBoard,
    });
    this.jokerSlotVisuals = rebuildJokerShelf({
      jokerShelfGroup: this.jokerShelfGroup,
      maxJokerSlots: this.maxJokerSlots,
      rows: this.rows,
      starterId: this.starterId,
    });
    this.jokersSignature = '';
    this.positionSideProps();
  }

  public setBackgroundThrottled(throttled: boolean): void {
    if (this.backgroundThrottled === throttled) return;
    this.backgroundThrottled = throttled;
    if (!throttled) {
      this.throttledSceneDirty = true;
    }
  }

  public syncState(params: DioramaSyncParams): void {
    if (this.disposed || !this.renderer) return;
    this.throttledSceneDirty = true;

    const {
      board,
      rows,
      cols,
      starterId,
      orders,
      jokers,
      maxJokerSlots,
      isFeverActive,
      comboCount = 0,
      lastMergeFxId,
      lastMergeCoord,
      inspectedCoord,
      hintPair,
      previewCells,
      iceSpreadAnim,
      characterLoadouts,
      raceOpponentCharId = null,
      isInputLocked,
      cameraFocus = 'default',
    } = params;

    const wasFeverActive = this.isFeverActive;
    this.currentBoard = board;
    this.currentJokers = jokers;
    this.isFeverActive = isFeverActive;
    this.isInputLocked = Boolean(isInputLocked);
    this.dragController.setPreviewCells(previewCells ?? null);

    if (!wasFeverActive && isFeverActive) {
      this.vfxManager.triggerFeverStartFx(new THREE.Vector3(0, 0.35, BOARD_Z_OFFSET));
    }

    const nextFocus: CameraFocusMode = cameraFocus ?? 'default';
    if (nextFocus !== this.cameraFocus) {
      this.cameraFocus = nextFocus;
      this.applyCameraFocusTarget(false);
    }
    this.lightingRig?.setMood(isFeverActive ? 'fever' : 'day');
    this.postFx?.setFeverBoost(isFeverActive);

    const heatRes = this.gameFeel.setComboHeat(comboCount, isFeverActive, this.timer.getElapsed());
    if (heatRes.changed) {
      this.callbacks.onComboHeatChange?.(heatRes.state);
    }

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
      this.rebuildBoardAndShelf();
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

        // Item standee (grounded on a miniature wooden coaster puck, angle matched to camera pitch)
        const iSig = cell.itemId ? `${cell.itemId}:${this.isPortraitLayout ? 'P' : 'D'}` : '';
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
              const itemSize = this.isPortraitLayout
                ? isSpawner
                  ? 0.94
                  : 0.90
                : isSpawner
                  ? 0.84
                  : 0.78;
              // Match portrait 74° camera pitch head-on (-1.29 rad) so 1024px clay artwork renders with zero oblique blur
              const itemTiltX = this.isPortraitLayout ? -1.29 : -0.58;
              const baseZ = this.isPortraitLayout ? 0.44 : 0.30;
              const itemHolder = new THREE.Group();
              itemHolder.userData = { cellCoord: { row: r, col: c } };

              // Subtle warm coaster shadow grounding the sculpted clay item on the wooden tile
              const puckGeo = new THREE.CylinderGeometry(
                isSpawner ? 0.27 : 0.23,
                isSpawner ? 0.29 : 0.25,
                0.012,
                16
              );
              const puckMat = new THREE.MeshStandardMaterial({
                color: isSpawner ? 0xc89a6a : 0xdcc29a,
                roughness: 0.84,
                metalness: 0.02,
              });
              const puckMesh = new THREE.Mesh(puckGeo, puckMat);
              puckMesh.position.set(0, 0.006, this.isPortraitLayout ? 0.08 : baseZ - 0.14);
              puckMesh.receiveShadow = true;
              itemHolder.add(puckMesh);

              const itemMesh = createDieCutPapercraftMesh({
                assetKey: def.assetKey,
                width: itemSize,
                height: itemSize,
                tiltX: itemTiltX,
                label: def.name,
                castShadow: false,
                contactShadow: true,
                crispUnlit: true,
              });
              itemMesh.position.set(0, 0.018, baseZ);
              itemHolder.add(itemMesh);

              itemHolder.position.set(0, 0.022, 0);
              vis.cellGroup.add(itemHolder);
              vis.itemGroup = itemHolder;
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
            const obsSize = CELL_SIZE * 0.90;
            const obsMesh = createDieCutPapercraftMesh({
              assetKey: obsKey,
              width: obsSize,
              height: obsSize,
              tiltX: this.isPortraitLayout ? -1.35 : -1.45,
              castShadow: false,
              crispUnlit: true,
            });
            obsMesh.position.set(0, 0.028, obsSize * 0.496);
            vis.cellGroup.add(obsMesh);
            vis.obstacleGroup = obsMesh;
          }
        }

        // Ice countdown warning ring (<= iceWarningSteps)
        const iceCd =
          cell.obstacle === 'ICE'
            ? (cell.iceCountdown ?? ICE_TUNING.iceSpreadSteps)
            : null;
        vis.iceCountdown = iceCd;
        const shouldWarnIce = iceCd !== null && iceCd <= ICE_TUNING.iceWarningSteps;
        if (shouldWarnIce && !vis.iceWarningRing) {
          const ringGeo = new THREE.RingGeometry(CELL_SIZE * 0.42, CELL_SIZE * 0.51, 4);
          ringGeo.rotateZ(Math.PI / 4);
          const ringMat = new THREE.MeshBasicMaterial({
            color: iceCd === 1 ? 0xe85d4a : 0x6ec6f5,
            transparent: true,
            opacity: 0.75,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const ringMesh = new THREE.Mesh(ringGeo, ringMat);
          ringMesh.rotation.x = -Math.PI / 2;
          ringMesh.position.y = 0.032;
          vis.cellGroup.add(ringMesh);
          vis.iceWarningRing = ringMesh;
        } else if (shouldWarnIce && vis.iceWarningRing) {
          (vis.iceWarningRing.material as THREE.MeshBasicMaterial).color.setHex(
            iceCd === 1 ? 0xe85d4a : 0x6ec6f5
          );
        } else if (!shouldWarnIce && vis.iceWarningRing) {
          disposeObject3D(vis.iceWarningRing);
          vis.cellGroup.remove(vis.iceWarningRing);
          vis.iceWarningRing = null;
        }

        this.dragController.updateCellHighlightVisual(r, c, vis, inspectedCoord, hintPair);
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
          fig.position.y = slot.slotMesh.position.y + 0.012;
          const card = createDieCutPapercraftMesh({
            assetKey: jId,
            width: 0.56,
            height: 0.56,
            tiltX: -0.22,
            contactShadow: false,
          });
          card.position.y = 0.0;
          fig.add(card);
          fig.userData = { jokerIndex: i };
          this.jokerShelfGroup.add(fig);
          slot.figGroup = fig;
        }
      }
    }

    // Sync Bobo's equipped cosmetics & native Kontext standee variants onto her 3D standee (§4.9, §9-5)
    const lSig = characterLoadouts ? JSON.stringify(characterLoadouts) : '';
    const loadoutsChanged = lSig !== this.loadoutsSignature;
    if (loadoutsChanged && this.boboGroup) {
      this.loadoutsSignature = lSig;
      const boboStandeePath = resolveCharacterStandeeAsset('bobo', characterLoadouts?.bobo);
      updateDieCutStandeeTexturePath(this.boboGroup, boboStandeePath);
      const boboStandeeMesh = this.boboGroup.children.find(
        (c) => typeof c.userData?.__applyStandeeTexture === 'function'
      );
      if (boboStandeeMesh) {
        applyMountRiderTransformToStandee(boboStandeeMesh, {
          characterId: 'bobo',
          loadout: characterLoadouts?.bobo,
          standeeWidth: STAGE_METRICS.boboStandeeWidth,
          standeeHeight: STAGE_METRICS.boboStandeeHeight,
          baseY: 0,
        });
      }
      if (this.boboCosmeticsGroup) {
        this.boboGroup.remove(this.boboCosmeticsGroup);
        disposeObject3D(this.boboCosmeticsGroup);
        this.boboCosmeticsGroup = null;
      }
      if (characterLoadouts?.bobo) {
        this.boboCosmeticsGroup = createCosmeticsOverlayGroup({
          characterId: 'bobo',
          loadout: characterLoadouts.bobo,
          standeeWidth: STAGE_METRICS.boboStandeeWidth,
          standeeHeight: STAGE_METRICS.boboStandeeHeight,
          tiltX: -0.06,
          suppressExpression: false,
        });
        this.boboGroup.add(this.boboCosmeticsGroup);
      }
    }

    // Sync 3D Race Opponent standee behind the right side of the counter during Race Versus (§7.1, V-14)
    if (raceOpponentCharId !== this.raceOpponentCharId) {
      this.raceOpponentCharId = raceOpponentCharId;
      clearAndDisposeGroup(this.raceOpponentGroup);
      if (raceOpponentCharId) {
        const oppStandee = createDieCutPapercraftMesh({
          assetKey: `standee_${raceOpponentCharId}`,
          texturePathOverride: resolveCharacterStandeeAsset(
            raceOpponentCharId,
            characterLoadouts?.[raceOpponentCharId]
          ),
          width: 1.56,
          height: 1.82,
          tiltX: -0.08,
          contactShadow: false,
        });
        this.raceOpponentGroup.position.set(2.45, STAGE_METRICS.boboBaseY, STAGE_METRICS.boboWorldZ);
        this.raceOpponentGroup.add(oppStandee);
      }
      this.anchorsDirty = true;
    }

    // Sync Customer Standees in front of the counter
    const oSig =
      orders
        .map(
          (o) =>
            `${o.id}:${o.customerId}:${canFulfillOrder(board, o).canFulfill ? 1 : 0}:${
              o.errand ? `${o.errand.kind}:${o.errand.progress}` : ''
            }`
        )
        .join('|') + `::${lSig}`;
    if (oSig !== this.ordersSignature) {
      this.ordersSignature = oSig;
      clearAndDisposeGroup(this.customersGroup);
      this.customerMeshes.clear();
      this.anchorsDirty = true;

      orders.slice(0, 3).forEach((order) => {
        const group = new THREE.Group();
        const customerSize = this.isPortraitLayout ? 1.24 : 1.48;

        // Grounded contact shadow stays locked flat on the stone floor at y = 0.006
        const shadowTex = createContactShadowTexture();
        const shadowGeo = new THREE.PlaneGeometry(customerSize * 0.86, customerSize * 0.48);
        const shadowMat = new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.72,
        });
        const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
        shadowPlane.rotation.x = -Math.PI / 2;
        shadowPlane.position.set(0, 0.006, 0.02);
        group.add(shadowPlane);

        const bodyGroup = new THREE.Group();
        group.add(bodyGroup);

        const charId = mapCustomerToCharacterId(order.customerId);
        const standeeKey = mapCustomerToStandeeKey(order.customerId);
        const standeeOverride = charId
          ? resolveCharacterStandeeAsset(charId, characterLoadouts?.[charId])
          : undefined;
        const customerTiltX = this.isPortraitLayout ? -0.22 : -0.16;
        const standee = createDieCutPapercraftMesh({
          assetKey: standeeKey,
          texturePathOverride: standeeOverride,
          width: customerSize,
          height: customerSize,
          tiltX: customerTiltX,
          label: order.customerName,
          contactShadow: false,
          feetOffsetFrac: charId ? 0 : 0.02,
        });
        standee.position.y = 0.0;
        if (charId && characterLoadouts?.[charId]) {
          applyMountRiderTransformToStandee(standee, {
            characterId: charId,
            loadout: characterLoadouts[charId],
            standeeWidth: customerSize,
            standeeHeight: customerSize,
            baseY: 0,
          });
        }
        bodyGroup.add(standee);

        if (charId && characterLoadouts?.[charId]) {
          const cosmeticsOverlay = createCosmeticsOverlayGroup({
            characterId: charId,
            loadout: characterLoadouts[charId],
            standeeWidth: customerSize,
            standeeHeight: customerSize,
            tiltX: customerTiltX,
            suppressExpression: false,
          });
          cosmeticsOverlay.position.y = 0.0;
          bodyGroup.add(cosmeticsOverlay);
        }

        group.userData = { orderId: order.id };

        this.customersGroup.add(group);
        const ready = canFulfillOrder(board, order).canFulfill;
        this.customerMeshes.set(order.id, {
          group,
          bodyGroup,
          anchorWorld: new THREE.Vector3(0, this.isPortraitLayout ? 1.04 : 1.52, 0),
          ready,
          order,
        });
      });
      this.layoutCustomers();
    }

    // Trigger merge particle burst, hit-stop & trauma proportional to combo/item tier
    if (lastMergeFxId > 0 && lastMergeFxId !== this.lastMergeFxId) {
      this.lastMergeFxId = lastMergeFxId;
      const mergeVis = lastMergeCoord
        ? this.cellVisuals.get(`${lastMergeCoord.row},${lastMergeCoord.col}`) ?? null
        : null;
      const mergedCell = lastMergeCoord
        ? board[lastMergeCoord.row]?.[lastMergeCoord.col]
        : undefined;
      const mergedItem = mergedCell?.itemId ? ITEMS_BY_ID[mergedCell.itemId] : undefined;
      const mergeTier: FeedbackTier =
        (mergedItem?.level ?? 0) >= 5 || comboCount >= 5
          ? 'large'
          : (mergedItem?.level ?? 0) >= 4 || comboCount >= 2 || isFeverActive
            ? 'medium'
            : 'small';
      this.vfxManager.triggerMergeFx(mergeVis, mergeTier);
    }

    // Trigger creeping frost animation on ice spread
    if (iceSpreadAnim && iceSpreadAnim.id !== this.lastIceSpreadAnimId) {
      this.lastIceSpreadAnimId = iceSpreadAnim.id;
      this.vfxManager.triggerIceSpreadFx(
        iceSpreadAnim.events,
        this.cellVisuals,
        ICE_TUNING.spreadAnimDurationMs / 1000
      );
    }
  }

  private layoutCustomers(): void {
    // Fixed spatial anchor: 3 customers stand in front of the tea counter on the same ground line (y = 0.01).
    // On desktop, shift customer slots right of Bobo (-2.58) so Customer 1's order bubble never overlaps Bobo's face/body.
    // On portrait mobile, distribute evenly across the 3 horizontal bubble lanes while Bobo stands cleanly visible above.
    const counterFrontSlots: Array<{ x: number; z: number; rotY: number }> = this.isPortraitLayout
      ? [
          { x: -1.72, z: -2.84, rotY: 0.14 },
          { x: 0.0, z: -2.88, rotY: 0.0 },
          { x: 1.72, z: -2.84, rotY: -0.14 },
        ]
      : [
          { x: -1.24, z: -2.92, rotY: 0.12 },
          { x: 0.34, z: -2.96, rotY: 0.0 },
          { x: 1.94, z: -2.92, rotY: -0.12 },
        ];

    let idx = 0;
    this.customerMeshes.forEach((cust) => {
      const slot = counterFrontSlots[idx] ?? counterFrontSlots[counterFrontSlots.length - 1];
      cust.group.position.set(slot.x, 0.0, slot.z);
      cust.group.rotation.y = slot.rotY;
      // Anchor order bubble cleanly above each customer's head crown without touching Bobo on narrow 360px portrait screens
      cust.anchorWorld.set(slot.x, this.isPortraitLayout ? 1.12 : 1.38, slot.z);
      idx++;
    });
    this.anchorsDirty = true;
  }

  public recordLastOrderReward(orderId: string, spiritStones: number, gold: number): void {
    this.lastOrderReward = {
      orderId,
      spiritStones: Math.max(0, Math.round(spiritStones)),
      gold: Math.max(0, Math.round(gold)),
      at: Date.now(),
    };
  }

  public launchOrderDeliveryFlight(
    event: OrderDeliveryFlightEvent,
    options: OrderDeliveryFlightLaunchOptions = {}
  ): void {
    const cust = this.customerMeshes.get(event.orderId);
    const recentReward =
      this.lastOrderReward &&
      this.lastOrderReward.orderId === event.orderId &&
      Date.now() - this.lastOrderReward.at < 1500
        ? this.lastOrderReward
        : null;
    if (recentReward) {
      this.lastOrderReward = null;
    }

    const fallbackChips = cust?.order.bonusChips ?? 0;
    const rewardAmount =
      options.rewardAmount ??
      (recentReward && recentReward.spiritStones > 0
        ? recentReward.spiritStones
        : fallbackChips > 0
          ? fallbackChips
          : undefined);
    const bonusGold =
      options.bonusGold ??
      (recentReward && recentReward.gold > 0 ? recentReward.gold : undefined);

    this.vfxManager.launchOrderDeliveryFlight(event, {
      projectToScreen: (p) => this.projectToScreen(p),
      onJuiceFlyEvent: this.callbacks.onJuiceFlyEvent,
      comboHeat: this.gameFeel.getComboHeat(),
      rewardKind: 'spirit_stone',
      rewardAmount,
      bonusGold,
      ...options,
    });
  }

  public triggerOrderDeliveryFx(
    orderId: string,
    options: { rewardAmount?: number; bonusGold?: number } = {}
  ): void {
    const cust = this.customerMeshes.get(orderId);
    if (!cust) {
      this.vfxManager.triggerOrderDeliveryFx(null, orderId);
      return;
    }

    // For click-to-deliver orders, launch a full 3D parabolic cup flight from the matched board cell
    const check = canFulfillOrder(this.currentBoard, cust.order);
    const matchedCell = check.matchedCells[0];
    const fromVis = matchedCell
      ? this.cellVisuals.get(`${matchedCell.row},${matchedCell.col}`)
      : undefined;
    const itemId = matchedCell
      ? this.currentBoard[matchedCell.row]?.[matchedCell.col]?.itemId ?? null
      : null;
    const itemDef = itemId ? ITEMS_BY_ID[itemId] ?? SPAWNERS_BY_ID[itemId] : undefined;

    if (fromVis && itemDef) {
      const fromWorldVec = fromVis.worldPos.clone().add(new THREE.Vector3(0, 0.34, 0));
      const toWorldVec = cust.anchorWorld.clone().add(new THREE.Vector3(0, -0.32, 0.24));
      this.deliveryFlightSeq += 1;
      const flightEvent: OrderDeliveryFlightEvent = {
        id: `click-delivery-${Date.now()}-${this.deliveryFlightSeq}`,
        orderId,
        customerId: cust.order.customerId,
        sourceCoord: { row: matchedCell.row, col: matchedCell.col },
        fromWorld: { x: fromWorldVec.x, y: fromWorldVec.y, z: fromWorldVec.z },
        toWorld: { x: toWorldVec.x, y: toWorldVec.y, z: toWorldVec.z },
        fromScreen: this.projectToScreen(fromWorldVec),
        toScreen: this.projectToScreen(toWorldVec),
        itemVisual: {
          itemId: itemDef.id,
          assetKey: itemDef.assetKey,
          label: itemDef.name,
        },
        durationMs: 460,
        createdAt: Date.now(),
      };
      this.callbacks.onOrderDeliveryFlight?.(flightEvent);
      this.launchOrderDeliveryFlight(flightEvent, {
        rewardAmount: options.rewardAmount,
        bonusGold: options.bonusGold,
      });
      return;
    }

    this.vfxManager.triggerOrderDeliveryFx(cust.anchorWorld, orderId);
  }

  private applyCameraFocusTarget(immediate: boolean): void {
    this.cameraRig.setFocusMode(this.cameraFocus, immediate);
    this.anchorsDirty = true;
  }

  private updateCameraFraming(immediate = false): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const result = this.cameraRig.updateFraming(
      w,
      h,
      this.rows,
      this.cols,
      this.scene.fog,
      immediate
    );
    this.isPortraitLayout = result.isPortrait;
    if (result.layoutChanged) {
      this.positionSideProps();
      this.layoutCustomers();
    }
    this.anchorsDirty = true;
  }

  public getRendererStats(): RendererMemorySnapshot {
    return getRendererMemorySnapshot(this.renderer);
  }

  private bindEvents(): void {
    const el = this.renderer?.domElement;
    if (!el) return;
    this.dragController.attach(el);
    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    if (this.disposed || !this.renderer) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.postFx?.resize(w, h);
    this.updateCameraFraming(true);
    this.gachaTheater?.resize(w, h);
  };

  private onTheaterPointerMove = (e: PointerEvent): void => {
    this.gachaTheater?.handlePointerMove(e.clientX, e.clientY);
  };

  private onTheaterPointerDown = (e: PointerEvent): void => {
    this.gachaTheater?.handlePointerDown(e.clientX, e.clientY);
  };

  private onTheaterPointerUp = (): void => {
    this.gachaTheater?.handlePointerUp();
  };

  public startGachaTheater(
    plan: GachaTheaterPlan,
    callbacks: GachaTheaterCallbacks = {},
    options: { startSettled?: boolean } = {},
  ): void {
    if (this.disposed) return;
    this.gameFeel.reset();
    this.endGachaTheater();

    this.gachaTheaterActive = true;
    const loadToken = ++this.gachaTheaterLoadToken;

    const el = this.renderer?.domElement;
    if (el) {
      this.dragController.detach(el);
      el.addEventListener('pointerdown', this.onTheaterPointerDown);
      window.addEventListener('pointermove', this.onTheaterPointerMove);
      window.addEventListener('pointerup', this.onTheaterPointerUp);
      window.addEventListener('pointercancel', this.onTheaterPointerUp);
    }

    void import('./gachaTheater/GachaTheaterController')
      .then(({ GachaTheaterController: TheaterCtor }) => {
        if (this.disposed || loadToken !== this.gachaTheaterLoadToken) return;
        const theater = new TheaterCtor(this.container, plan, callbacks, options);
        theater.resize(this.container.clientWidth, this.container.clientHeight);
        this.gachaTheater = theater;
        if (this.pendingGachaSkip) {
          this.pendingGachaSkip = false;
          this.pendingGachaCrank = false;
          theater.skip();
        } else if (this.pendingGachaCrank) {
          this.pendingGachaCrank = false;
          theater.triggerCrank();
        }
      })
      .catch((err) => {
        console.error('[DioramaGameController] Failed to load GachaTheaterController:', err);
        if (loadToken === this.gachaTheaterLoadToken) {
          this.endGachaTheater();
        }
      });
  }

  public beginGachaPull(clientY = 0): void {
    this.gachaTheater?.beginPull(clientY);
  }

  public updateGachaPull(clientY: number): void {
    this.gachaTheater?.updatePull(clientY);
  }

  public releaseGachaPull(): void {
    this.gachaTheater?.releasePull();
  }

  public triggerGachaCrank(): void {
    if (this.gachaTheater) {
      this.gachaTheater.triggerCrank();
    } else if (this.gachaTheaterActive) {
      this.pendingGachaCrank = true;
    }
  }

  public skipGachaTheater(): void {
    if (this.gachaTheater) {
      this.gachaTheater.skip();
    } else if (this.gachaTheaterActive) {
      this.pendingGachaSkip = true;
    }
  }

  public focusGachaShowcaseSlot(index: number | null): void {
    this.gachaTheater?.focusShowcaseSlot(index);
  }

  public isGachaTheaterActive(): boolean {
    return this.gachaTheaterActive || this.gachaTheater !== null;
  }

  public endGachaTheater(): void {
    this.gachaTheaterLoadToken += 1;
    this.pendingGachaCrank = false;
    this.pendingGachaSkip = false;
    const wasActive = this.gachaTheaterActive || this.gachaTheater !== null;
    this.gachaTheaterActive = false;
    const el = this.renderer?.domElement;
    if (el) {
      el.removeEventListener('pointerdown', this.onTheaterPointerDown);
      window.removeEventListener('pointermove', this.onTheaterPointerMove);
      window.removeEventListener('pointerup', this.onTheaterPointerUp);
      window.removeEventListener('pointercancel', this.onTheaterPointerUp);
      if (wasActive) {
        this.dragController.attach(el);
      }
    }
    if (this.gachaTheater) {
      this.gachaTheater.dispose();
      this.gachaTheater = null;
    }
    this.container.classList.remove('gacha-impact-negative');
    this.anchorsDirty = true;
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

  private emitAnchorsSnapshot(): void {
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

    const hoveredCell = this.dragController.getHoveredCell();
    let blockedHint: ScreenAnchor | null = null;
    if (
      this.dragController.isDraggingCell() &&
      hoveredCell &&
      this.dragController.getDragTargetKind(hoveredCell.row, hoveredCell.col) === 'blocked'
    ) {
      const hoveredVis = this.cellVisuals.get(`${hoveredCell.row},${hoveredCell.col}`);
      if (hoveredVis) {
        blockedHint = this.projectToScreen(
          hoveredVis.worldPos.clone().add(new THREE.Vector3(0, 0.58, 0))
        );
      }
    }

    const boardTopWorld = new THREE.Vector3(
      0,
      0.32,
      BOARD_Z_OFFSET - (this.rows / 2) * CELL_STEP - 0.36
    );

    const layoutDebug = this.computeLayoutDebugSnapshot();

    this.callbacks.onAnchorsUpdate({
      cells,
      orders,
      jokers,
      recycleBin: this.projectToScreen(
        this.recycleBinWorldPos.clone().add(
          this.isPortraitLayout
            ? new THREE.Vector3(0, 0.04, 0.44)
            : new THREE.Vector3(0, 0.02, 0.50)
        )
      ),
      bobo: this.projectToScreen(this.boboWorldPos),
      gachaMachine: this.projectToScreen(this.gachaMachineWorldPos),
      raceBoard: this.projectToScreen(this.raceBoardWorldPos),
      boardTopCenter: this.projectToScreen(boardTopWorld),
      raceOpponent: this.projectToScreen(this.raceOpponentWorldPos),
      isPortrait: this.isPortraitLayout,
      blockedHint,
      cellPx: layoutDebug.cellPx,
      layoutDebug,
    });
  }

  private computeLayoutDebugSnapshot(): LayoutDebugSnapshot {
    const vw = Math.max(1, this.container.clientWidth);
    const vh = Math.max(1, this.container.clientHeight);
    const aspect = vw / vh;
    const breakpoint: 'desktop' | 'tablet' | 'mobile' =
      vw < 768 ? 'mobile' : vw < 1024 ? 'tablet' : 'desktop';

    const bounds = this.cameraRig.computeBoardOuterBounds(this.rows, this.cols);
    const tl = this.projectToScreen(new THREE.Vector3(bounds.leftX, bounds.y, bounds.topZ));
    const tr = this.projectToScreen(new THREE.Vector3(bounds.rightX, bounds.y, bounds.topZ));
    const br = this.projectToScreen(new THREE.Vector3(bounds.rightX, bounds.y, bounds.bottomZ));
    const bl = this.projectToScreen(new THREE.Vector3(bounds.leftX, bounds.y, bounds.bottomZ));
    const midL = this.projectToScreen(
      new THREE.Vector3(bounds.leftX, bounds.y, bounds.bottomZ - CELL_STEP)
    );
    const midR = this.projectToScreen(
      new THREE.Vector3(bounds.rightX, bounds.y, bounds.bottomZ - CELL_STEP)
    );

    const boardMinX = Math.min(tl.x, bl.x, midL.x);
    const boardMaxX = Math.max(tr.x, br.x, midR.x);
    const boardMinY = Math.min(tl.y, tr.y);
    const boardMaxY = Math.max(bl.y, br.y);

    const boardRectVw = Number((((boardMaxX - boardMinX) / vw) * 100).toFixed(2));
    const boardHeightDvh = Number((((boardMaxY - boardMinY) / vh) * 100).toFixed(2));
    const boardLeftMarginVw = Number(((boardMinX / vw) * 100).toFixed(2));
    const boardRightMarginVw = Number((((vw - boardMaxX) / vw) * 100).toFixed(2));
    const boardBottomDvh = Number((((vh - boardMaxY) / vh) * 100).toFixed(2));

    // Average projected cell width across central row
    const midRow = Math.floor(this.rows / 2);
    const cLeft = this.projectToScreen(
      new THREE.Vector3(-((this.cols - 1) * CELL_STEP) / 2, 0.24, BOARD_Z_OFFSET + (midRow - (this.rows - 1) / 2) * CELL_STEP)
    );
    const cRight = this.projectToScreen(
      new THREE.Vector3(((this.cols - 1) * CELL_STEP) / 2, 0.24, BOARD_Z_OFFSET + (midRow - (this.rows - 1) / 2) * CELL_STEP)
    );
    const cellPx =
      this.cols > 1 ? Number(((cRight.x - cLeft.x) / (this.cols - 1)).toFixed(1)) : 0;

    // Storefront band: signboard/awning top down to counter front floor line (y=0, z=-3.44)
    const signboardTop = this.projectToScreen(
      new THREE.Vector3(0, STAGE_METRICS.signboardTopY, STAGE_METRICS.signboardZ)
    );
    const awningTop = this.projectToScreen(
      new THREE.Vector3(0, 2.92, -4.05)
    );
    const awningBottom = this.projectToScreen(
      new THREE.Vector3(
        this.boboWorldPos.x,
        STAGE_METRICS.awningFrontY,
        STAGE_METRICS.awningFrontZ
      )
    );
    const storefrontTopY = Math.max(0, Math.min(signboardTop.y, awningTop.y));
    const counterBaseBottom = this.projectToScreen(
      new THREE.Vector3(0, 0.0, STAGE_METRICS.counterFrontZ)
    );
    const shopLeft = this.projectToScreen(
      new THREE.Vector3(STAGE_METRICS.shopLeftX, 0.84, STAGE_METRICS.counterFrontZ)
    );
    const shopRight = this.projectToScreen(
      new THREE.Vector3(STAGE_METRICS.shopRightX, 0.84, STAGE_METRICS.counterFrontZ)
    );
    const storefrontDvh = Number(
      (((counterBaseBottom.y - storefrontTopY) / vh) * 100).toFixed(2)
    );
    const storefrontWidthVw = Number(
      (((Math.min(vw, shopRight.x) - Math.max(0, shopLeft.x)) / vw) * 100).toFixed(2)
    );
    const signboardTopDvh = Number(((signboardTop.y / vh) * 100).toFixed(2));

    // Bobo visibility landmarks (from actual standee geometry)
    const boboX = this.boboWorldPos.x;
    const boboZ = STAGE_METRICS.boboWorldZ;
    const boboBase = STAGE_METRICS.boboBaseY;
    const boboH = STAGE_METRICS.boboStandeeHeight;
    const boboHead = this.projectToScreen(
      new THREE.Vector3(boboX, boboBase + boboH * STAGE_METRICS.boboCrownFrac, boboZ)
    );
    const boboChin = this.projectToScreen(
      new THREE.Vector3(boboX, boboBase + boboH * STAGE_METRICS.boboChinFrac, boboZ)
    );
    const boboWaist = this.projectToScreen(
      new THREE.Vector3(boboX, boboBase + boboH * STAGE_METRICS.boboWaistFrac, boboZ)
    );
    const boboFeet = this.projectToScreen(
      new THREE.Vector3(boboX, boboBase + boboH * STAGE_METRICS.boboFeetFrac, boboZ)
    );
    const counterTop = this.projectToScreen(
      new THREE.Vector3(boboX, STAGE_METRICS.counterTopY, STAGE_METRICS.counterBackZ)
    );

    const boboTotalPx = Math.max(1, boboFeet.y - boboHead.y);
    const visibleTopY = Math.max(boboHead.y, Math.max(0, awningBottom.y));
    const visibleBottomY = Math.min(boboFeet.y, counterTop.y);
    const boboVisibleRatio = Number(
      Math.max(0, Math.min(1, (visibleBottomY - visibleTopY) / boboTotalPx)).toFixed(3)
    );
    const boboChinAboveCounterPx = Number((counterTop.y - boboChin.y).toFixed(1));
    const boboHeadBelowAwningPx = Number((boboHead.y - awningBottom.y).toFixed(1));

    // Joker rack gap to board top edge
    const boardTopZ = BOARD_Z_OFFSET - (this.rows * CELL_STEP) / 2;
    const jokerRackBottom = this.projectToScreen(
      new THREE.Vector3(0, 0.16, boardTopZ - 0.48 + 0.58 / 2 + 0.12)
    );
    const jokerGapToBoardPx = Number((boardMinY - jokerRackBottom.y).toFixed(1));

    // Recycle bin gap to board right edge
    const binRadiusWorld = 0.42 * this.recycleBinGroup.scale.x;
    const recycleBinCenter = this.projectToScreen(this.recycleBinWorldPos);
    const recycleBinLeft = this.projectToScreen(
      new THREE.Vector3(
        this.recycleBinWorldPos.x - binRadiusWorld,
        0.2,
        this.recycleBinWorldPos.z
      )
    );
    const recycleGapToBoardPx = Number((recycleBinLeft.x - boardMaxX).toFixed(1));

    const customerFeet: ScreenAnchor[] = [];
    this.customerMeshes.forEach((cust) => {
      customerFeet.push(
        this.projectToScreen(new THREE.Vector3(cust.group.position.x, 0.01, cust.group.position.z))
      );
    });

    return {
      viewport: {
        width: vw,
        height: vh,
        aspect: Number(aspect.toFixed(3)),
        breakpoint,
      },
      boardRectVw,
      boardHeightDvh,
      boardLeftMarginVw,
      boardRightMarginVw,
      boardBottomDvh,
      cellPx,
      storefrontDvh,
      storefrontWidthVw,
      signboardTopDvh,
      boardAreaPct: Number((boardRectVw * boardHeightDvh).toFixed(1)),
      storefrontAreaPct: Number((storefrontWidthVw * storefrontDvh).toFixed(1)),
      boboVisibleRatio,
      boboChinAboveCounterPx,
      boboHeadBelowAwningPx,
      jokerGapToBoardPx,
      recycleGapToBoardPx,
      cameraFocus: this.cameraFocus,
      anchors: {
        boardCorners: [tl, tr, br, bl],
        boboHead,
        boboChin,
        boboWaist,
        boboFeet,
        counterTop,
        awningBottom,
        signboardTop,
        jokerRackBottom,
        recycleBinCenter,
        recycleBinLeft,
        customerFeet,
      },
    };
  }

  private startLoop(): void {
    if (!this.renderer) return;
    this.renderer.setAnimationLoop(() => {
      if (this.disposed || !this.renderer) return;
      this.timer.update();
      const realDt = Math.min(0.05, Math.max(0, this.timer.getDelta()));

      if (this.gachaTheater) {
        this.gachaTheater.updateAndRender(this.renderer, realDt);
        return;
      }

      // While a full-screen UI modal (圖鑑/衣櫃/夜市/排行榜) covers the stage, pause idle
      // background 3D + HDR post-processing frames and render strictly on demand (e.g. when
      // syncState updates a wardrobe outfit, resize happens, or the modal closes) so UI
      // scrolling and tab switching get 100% of GPU & main-thread headroom with zero spikes.
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (this.backgroundThrottled) {
        if (!this.throttledSceneDirty && !this.anchorsDirty) {
          return;
        }
        this.throttledSceneDirty = false;
      }

      const feelStep = this.gameFeel.step(realDt);
      this.simElapsed += feelStep.simDt;

      this.lightingRig?.update(this.simElapsed, this.isFeverActive, this.reducedMotion);
      updateStageAmbience(
        this.stageAmbienceRig,
        feelStep.simDt,
        this.simElapsed,
        this.reducedMotion,
        this.isFeverActive
      );

      this.vfxManager.updateFrame({
        dt: feelStep.simDt,
        elapsed: this.simElapsed,
        isFeverActive: this.isFeverActive,
        lanternGroups: this.lanternGroups,
        lanternLight: this.lightingRig?.lanternLight ?? null,
        boboGroup: this.boboGroup,
        customerMeshes: this.customerMeshes,
        recycleLidPivot: this.recycleLidPivot,
        recycleGlowRing: this.recycleGlowRing,
        isDraggingOverRecycle: this.dragController.isDraggingOverRecycle(),
        dustPoints: this.dustPoints,
        cellVisuals: this.cellVisuals,
        isDraggingCell: this.dragController.isDraggingCell(),
        hoveredCell: this.dragController.getHoveredCell(),
        getDragTargetKind: (r, c) => this.dragController.getDragTargetKind(r, c),
        boboBaseY: STAGE_METRICS.boboBaseY,
        dragMagnetPreview: this.dragController.getMagnetPreview(),
        dragPointerWorld: this.dragController.getDragPointerWorld(),
        comboHeat: this.gameFeel.getComboHeat(),
        boardBounds: {
          width: this.cols * CELL_STEP + 0.3,
          depth: this.rows * CELL_STEP + 0.3,
          centerZ: BOARD_Z_OFFSET,
        },
        flashLimiter: this.gameFeel.flashLimiter,
        nowSec: this.timer.getElapsed(),
      });

      if (this.cameraRig.update(realDt, feelStep.shake)) {
        this.anchorsDirty = true;
      }

      // On CPU software WebGL (SwiftShader/llvmpipe), pace full-frame rasterization (~15 FPS)
      // unless camera/anchors changed so the browser compositor & screenshots never starve.
      // Hardware GPUs always render every frame at full 60+ FPS.
      const shouldRender =
        !this.isSoftwareRenderer ||
        this.lastSoftwareRenderMs === 0 ||
        this.anchorsDirty ||
        nowMs - this.lastSoftwareRenderMs >= 66;

      if (shouldRender) {
        if (this.isSoftwareRenderer) {
          this.lastSoftwareRenderMs = nowMs;
        }
        if (this.postFx) {
          this.postFx.render(realDt);
        } else {
          this.renderer.render(this.scene, this.camera);
        }
      }

      // Project 2D screen anchors for React overlay only when dirty (camera moved/resized/scene changed)
      if (this.anchorsDirty) {
        this.anchorsDirty = false;
        this.emitAnchorsSnapshot();
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.renderer?.setAnimationLoop(null);
    this.gameFeel.reset();
    this.unsubscribeAudioSettings?.();
    this.unsubscribeAudioSettings = null;

    this.endGachaTheater();
    this.dragController.detach(this.renderer?.domElement);
    this.dragController.dispose();
    window.removeEventListener('resize', this.handleResize);

    this.vfxManager.dispose();
    this.disposals.disposeAll();
    resetSharedGlbPropLoader();
    this.postFx = null;
    this.stageAmbienceRig = null;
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
