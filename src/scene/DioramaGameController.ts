import * as THREE from 'three';
import { ICE_TUNING, ITEMS_BY_ID, SPAWNERS_BY_ID } from '../data';
import { resolveCharacterStandeeAsset } from '../data/gacha';
import { canFulfillOrder } from '../engine';
import type { BoardCell, StarterId } from '../types/board';
import {
  clearAndDisposeGroup,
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
  setupDioramaLighting,
} from './diorama/stageBuilder';
import {
  BOARD_Z_OFFSET,
  CELL_SIZE,
  CELL_STEP,
  mapCustomerToCharacterId,
  mapCustomerToStandeeKey,
  type CameraFocusMode,
  type CellVisualState,
  type CustomerVisualState,
  type DioramaCallbacks,
  type DioramaSyncParams,
  type JokerSlotVisualState,
  type LayoutDebugSnapshot,
  type SceneAnchorsSnapshot,
  type ScreenAnchor,
} from './diorama/types';
import { DioramaVfxManager } from './diorama/vfxAndAnimation';
import {
  GachaTheaterController,
  type GachaTheaterCallbacks,
} from './gachaTheater/GachaTheaterController';
import type { GachaTheaterPlan } from './gachaTheater/director';

export type { CameraFocusMode, DioramaCallbacks, LayoutDebugSnapshot, SceneAnchorsSnapshot, ScreenAnchor };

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
  private lanternLight: THREE.PointLight | null = null;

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
  private lastViewportWidth = 1280;
  private cameraFocus: CameraFocusMode = 'default';

  private dragController: DioramaDragController;
  private vfxManager: DioramaVfxManager;
  private gachaTheater: GachaTheaterController | null = null;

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

  private rafId: number | null = null;
  private clock = new THREE.Clock();
  private disposed = false;
  private anchorsDirty = true;
  private baseCamPos = new THREE.Vector3(0, 10.5, 11.2);
  private baseCamLookAt = new THREE.Vector3(0, 0.25, -0.75);
  private targetCamPos = new THREE.Vector3(0, 10.5, 11.2);
  private targetCamLookAt = new THREE.Vector3(0, 0.25, -0.75);

  constructor(container: HTMLElement, callbacks: DioramaCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc8b39e);
    this.scene.fog = new THREE.Fog(0xc8b39e, 26, 54);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(30, width / height, 0.5, 80);

    this.vfxManager = new DioramaVfxManager(this.effectsGroup, reducedMotion);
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
    });

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.5));
      setTextureMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());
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
    this.rootGroup.add(this.raceOpponentGroup);
    this.rootGroup.add(this.effectsGroup);

    const { lanternLight } = setupDioramaLighting(this.scene);
    this.lanternLight = lanternLight;

    const stage = buildEnvironmentStage(this.shopStageGroup);
    this.boboGroup = stage.boboGroup;
    this.boboStepCrate = stage.boboStepCrate;
    this.boboWorldPos.copy(stage.boboWorldPos);
    this.gachaMachineGroup = stage.gachaMachineGroup;
    this.gachaMachineWorldPos.copy(stage.gachaMachineWorldPos);
    this.raceBoardGroup = stage.raceBoardGroup;
    this.raceBoardWorldPos.copy(stage.raceBoardWorldPos);
    this.lanternGroups = stage.lanternGroups;
    this.dustPoints = stage.dustPoints;

    const bin = buildRecycleBin(this.recycleBinGroup);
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
        this.gachaMachineGroup.position.set(2.92, 0.0, -3.02);
        this.gachaMachineGroup.scale.setScalar(0.68);
        this.gachaMachineGroup.rotation.y = -0.22;
        this.gachaMachineWorldPos.set(2.92, 3.32, -3.02);
      } else {
        this.gachaMachineGroup.position.set(3.36, 0.0, -2.98);
        this.gachaMachineGroup.scale.setScalar(0.92);
        this.gachaMachineGroup.rotation.y = -0.18;
        this.gachaMachineWorldPos.set(3.36, 2.02, -2.98);
      }
    }
    if (this.raceBoardGroup) {
      if (this.isPortraitLayout) {
        this.raceBoardGroup.position.set(-3.36, 0.0, -3.00);
        this.raceBoardGroup.scale.setScalar(0.58);
        this.raceBoardGroup.rotation.y = 0.28;
        this.raceBoardWorldPos.set(-3.36, 3.32, -3.00);
      } else {
        this.raceBoardGroup.position.set(-4.06, 0.0, -2.98);
        this.raceBoardGroup.scale.setScalar(0.84);
        this.raceBoardGroup.rotation.y = 0.24;
        this.raceBoardWorldPos.set(-4.06, 1.88, -2.98);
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

  public syncState(params: DioramaSyncParams): void {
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
      previewCells,
      iceSpreadAnim,
      characterLoadouts,
      raceOpponentCharId = null,
      isInputLocked,
      cameraFocus = 'default',
    } = params;

    this.currentBoard = board;
    this.currentJokers = jokers;
    this.isFeverActive = isFeverActive;
    this.isInputLocked = Boolean(isInputLocked);
    this.dragController.setPreviewCells(previewCells ?? null);

    const nextFocus: CameraFocusMode = cameraFocus ?? 'default';
    if (nextFocus !== this.cameraFocus) {
      this.cameraFocus = nextFocus;
      this.applyCameraFocusTarget(false);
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
              const itemSize = isSpawner ? 0.78 : 0.72;
              const itemMesh = createDieCutPapercraftMesh({
                assetKey: def.assetKey,
                width: itemSize,
                height: itemSize,
                tiltX: -1.12,
                label: def.name,
                contactShadow: false,
              });
              // Compensate 2.5D upright parallax so the item's visual center projects dead-center in its wooden cell
              itemMesh.position.set(0, 0.024, CELL_SIZE * 0.49);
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

        const charId = mapCustomerToCharacterId(order.customerId);
        const standeeKey = mapCustomerToStandeeKey(order.customerId);
        const standeeOverride = charId
          ? resolveCharacterStandeeAsset(charId, characterLoadouts?.[charId])
          : undefined;
        const customerSize = this.isPortraitLayout ? 1.24 : 1.48;
        const standee = createDieCutPapercraftMesh({
          assetKey: standeeKey,
          texturePathOverride: standeeOverride,
          width: customerSize,
          height: customerSize,
          tiltX: -0.14,
          label: order.customerName,
          contactShadow: true,
        });
        standee.position.y = 0.0;
        group.add(standee);

        if (charId && characterLoadouts?.[charId]) {
          const cosmeticsOverlay = createCosmeticsOverlayGroup({
            characterId: charId,
            loadout: characterLoadouts[charId],
            standeeWidth: customerSize,
            standeeHeight: customerSize,
            tiltX: -0.14,
            suppressExpression: false,
          });
          cosmeticsOverlay.position.y = 0.0;
          group.add(cosmeticsOverlay);
        }

        group.userData = { orderId: order.id };

        this.customersGroup.add(group);
        const ready = canFulfillOrder(board, order).canFulfill;
        this.customerMeshes.set(order.id, {
          group,
          anchorWorld: new THREE.Vector3(0, this.isPortraitLayout ? 1.04 : 1.52, 0),
          ready,
          order,
        });
      });
      this.layoutCustomers();
    }

    // Trigger merge particle burst & micro-shake on new merge
    if (lastMergeFxId > 0 && lastMergeFxId !== this.lastMergeFxId) {
      this.lastMergeFxId = lastMergeFxId;
      const mergeVis = lastMergeCoord
        ? this.cellVisuals.get(`${lastMergeCoord.row},${lastMergeCoord.col}`) ?? null
        : null;
      this.vfxManager.triggerMergeFx(mergeVis);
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
      cust.group.position.set(slot.x, 0.01, slot.z);
      cust.group.rotation.y = slot.rotY;
      // Anchor order bubble cleanly above each customer's head crown without touching Bobo on narrow 360px portrait screens
      cust.anchorWorld.set(slot.x, this.isPortraitLayout ? 1.12 : 1.38, slot.z);
      idx++;
    });
    this.anchorsDirty = true;
  }

  public triggerOrderDeliveryFx(orderId: string): void {
    const cust = this.customerMeshes.get(orderId);
    this.vfxManager.triggerOrderDeliveryFx(cust?.anchorWorld ?? null);
  }

  private getBoardOuterWorldBounds(): {
    leftX: number;
    rightX: number;
    topZ: number;
    bottomZ: number;
    y: number;
  } {
    const halfColsSpan = ((this.cols - 1) * CELL_STEP) / 2;
    const halfRowsSpan = ((this.rows - 1) * CELL_STEP) / 2;
    const outerHalfCell = (CELL_STEP + 0.32) / 2;
    return {
      leftX: -(halfColsSpan + outerHalfCell),
      rightX: halfColsSpan + outerHalfCell,
      topZ: BOARD_Z_OFFSET - (halfRowsSpan + outerHalfCell),
      bottomZ: BOARD_Z_OFFSET + (halfRowsSpan + outerHalfCell),
      y: 0.22,
    };
  }

  private applyCameraFocusTarget(immediate: boolean): void {
    const mode = this.cameraFocus;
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
      // 'default' and 'board' keep the calibrated gameplay framing (board >= 58vw desktop / 94vw mobile)
      this.targetCamPos.copy(this.baseCamPos);
      this.targetCamLookAt.copy(this.baseCamLookAt);
    }

    if (immediate) {
      this.camera.position.copy(this.targetCamPos);
      this.camera.lookAt(this.targetCamLookAt);
      this.camera.updateMatrixWorld();
      this.vfxManager.snapCameraImmediate(this.targetCamPos, this.targetCamLookAt);
    }
    this.anchorsDirty = true;
  }

  private updateCameraFraming(immediate = false): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    // Portrait phone layout when aspect < 0.80 (390x844=0.46, 360x800=0.45);
    // landscape / desktop / tablet / resized desktop window (>=0.80) stays continuous across 1024/768/767px with zero jump!
    const isPortrait = aspect < 0.80;
    const layoutChanged = isPortrait !== this.isPortraitLayout || Math.abs(w - this.lastViewportWidth) > 1;
    this.isPortraitLayout = isPortrait;
    this.lastViewportWidth = w;

    this.camera.aspect = aspect;
    this.camera.fov = isPortrait ? 32.0 : 30.5;
    this.camera.updateProjectionMatrix();

    const bounds = this.getBoardOuterWorldBounds();
    const targetBottomDvh = isPortrait ? 4.2 : 3.0;
    let targetBoardVw = isPortrait
      ? 94.0
      : aspect > 1.82
      ? THREE.MathUtils.lerp(60.0, 58.2, THREE.MathUtils.clamp((aspect - 1.82) / 0.45, 0, 1))
      : 60.0;

    let pitchDeg: number;
    if (isPortrait) {
      pitchDeg = 42.5;
    } else if (aspect <= 1.78) {
      // Smoothly adapt pitch by aspect ratio so desktop storefront lands cleanly in 30-34dvh with roof/awning unclipped
      const tAspect = THREE.MathUtils.clamp((aspect - 1.0) / (1.78 - 1.0), 0, 1);
      pitchDeg = THREE.MathUtils.lerp(38.0, 33.4, tAspect);
    } else {
      // Ultrawide / wide-browser windows (>16:9, e.g. 2519x1307 or 1080p with Chrome toolbars):
      // gently lower pitch so the full shopfront roof & striped awning stay 100% unclipped at the top edge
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

      // Monotonic nested binary search (zero oscillation, exact convergence to ±0.05vw / ±0.05dvh)
      let distLo = 6.0;
      let distHi = 40.0;
      let bDist = 14.0;
      let bLookZ = -0.5;

      for (let dIter = 0; dIter < 14; dIter++) {
        const midDist = (distLo + distHi) / 2;
        let lzLo = -6.0;
        let lzHi = 4.5;
        let curLz = 0.0;
        let curM = measureBoardAt(midDist, curLz);
        for (let zIter = 0; zIter < 12; zIter++) {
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

      // Evaluate roof-top NDC Y at solved pose
      this.camera.position.set(0, lookY + bDist * Math.sin(pRad), bLookZ + bDist * Math.cos(pRad));
      this.camera.lookAt(0, lookY, bLookZ);
      this.camera.updateMatrixWorld(true);
      this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
      const roofNdcY = projTmp.copy(roofCheckPt).project(this.camera).y;
      return { bestDist: bDist, bestLookZ: bLookZ, pitchRad: pRad, roofNdcY };
    };

    let solved = solveForPitch(pitchDeg, targetBoardVw);

    // Roof-Top Visibility Guard on desktop/ultrawide: prevent roof & striped awning from clipping off the top edge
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

    // Keep fog strictly behind the diorama stage regardless of portrait/desktop camera distance
    if (this.scene.fog instanceof THREE.Fog) {
      const camDist = this.baseCamPos.distanceTo(this.baseCamLookAt);
      this.scene.fog.near = camDist + 12;
      this.scene.fog.far = camDist + 38;
    }

    this.applyCameraFocusTarget(immediate);
    if (layoutChanged) {
      this.positionSideProps();
      this.layoutCustomers();
    }
    this.anchorsDirty = true;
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
    this.endGachaTheater();

    const el = this.renderer?.domElement;
    if (el) {
      this.dragController.detach(el);
      el.addEventListener('pointerdown', this.onTheaterPointerDown);
      window.addEventListener('pointermove', this.onTheaterPointerMove);
      window.addEventListener('pointerup', this.onTheaterPointerUp);
      window.addEventListener('pointercancel', this.onTheaterPointerUp);
    }

    this.gachaTheater = new GachaTheaterController(this.container, plan, callbacks, options);
    this.gachaTheater.resize(this.container.clientWidth, this.container.clientHeight);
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
    this.gachaTheater?.triggerCrank();
  }

  public skipGachaTheater(): void {
    this.gachaTheater?.skip();
  }

  public focusGachaShowcaseSlot(index: number | null): void {
    this.gachaTheater?.focusShowcaseSlot(index);
  }

  public isGachaTheaterActive(): boolean {
    return this.gachaTheater !== null;
  }

  public endGachaTheater(): void {
    const el = this.renderer?.domElement;
    if (el) {
      el.removeEventListener('pointerdown', this.onTheaterPointerDown);
      window.removeEventListener('pointermove', this.onTheaterPointerMove);
      window.removeEventListener('pointerup', this.onTheaterPointerUp);
      window.removeEventListener('pointercancel', this.onTheaterPointerUp);
      if (this.gachaTheater) {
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

    const bounds = this.getBoardOuterWorldBounds();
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
    const tick = () => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      if (this.gachaTheater && this.renderer) {
        this.gachaTheater.updateAndRender(this.renderer, dt);
        return;
      }

      const frameResult = this.vfxManager.updateFrame({
        dt,
        elapsed,
        isFeverActive: this.isFeverActive,
        lanternGroups: this.lanternGroups,
        lanternLight: this.lanternLight,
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
        camera: this.camera,
        baseCamPos: this.baseCamPos,
        baseCamLookAt: this.baseCamLookAt,
        targetCamPos: this.targetCamPos,
        targetCamLookAt: this.targetCamLookAt,
        boboBaseY: STAGE_METRICS.boboBaseY,
      });

      if (frameResult.anchorsDirty) {
        this.anchorsDirty = true;
      }

      this.renderer?.render(this.scene, this.camera);

      // Project 2D screen anchors for React overlay only when dirty (camera moved/resized/scene changed)
      if (this.anchorsDirty) {
        this.anchorsDirty = false;
        this.emitAnchorsSnapshot();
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

    this.endGachaTheater();
    this.dragController.detach(this.renderer?.domElement);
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
