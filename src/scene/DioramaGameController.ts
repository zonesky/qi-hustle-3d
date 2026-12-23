import * as THREE from 'three';
import { ICE_TUNING, ITEMS_BY_ID, SPAWNERS_BY_ID } from '../data';
import { resolveCharacterStandeeAsset } from '../data/gacha';
import { canFulfillOrder } from '../engine';
import type { BoardCell, StarterId } from '../types/board';
import {
  clearAndDisposeGroup,
  createCosmeticsOverlayGroup,
  createDieCutPapercraftMesh,
  createWoodenStandBase,
  disposeObject3D,
  loadAssetTexture,
  updateDieCutStandeeTexturePath,
} from './papercraftFactory';
import {
  positionSideProps,
  rebuildBoardFrame,
  rebuildJokerShelf,
} from './diorama/boardAndShelfBuilder';
import { DioramaDragController } from './diorama/dragInteraction';
import {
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
  type CellVisualState,
  type CustomerVisualState,
  type DioramaCallbacks,
  type DioramaSyncParams,
  type JokerSlotVisualState,
  type SceneAnchorsSnapshot,
  type ScreenAnchor,
} from './diorama/types';
import { DioramaVfxManager } from './diorama/vfxAndAnimation';

export type { DioramaCallbacks, SceneAnchorsSnapshot, ScreenAnchor };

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
  private boboWorldPos = new THREE.Vector3(-2.38, 1.98, -4.68);
  private raceOpponentWorldPos = new THREE.Vector3(2.38, 1.98, -4.68);
  private gachaMachineWorldPos = new THREE.Vector3(2.96, 2.25, -3.52);
  private raceBoardWorldPos = new THREE.Vector3(-3.82, 2.08, -3.38);
  private loadoutsSignature = '';
  private isPortraitLayout = false;

  private dragController: DioramaDragController;
  private vfxManager: DioramaVfxManager;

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
    this.positionSideProps();

    this.updateCameraFraming();
    this.bindEvents();
    this.startLoop();
  }

  private positionSideProps(): void {
    positionSideProps({
      cols: this.cols,
      rows: this.rows,
      isPortraitLayout: this.isPortraitLayout,
      currentBoard: this.currentBoard,
      recycleBinGroup: this.recycleBinGroup,
      recycleBinWorldPos: this.recycleBinWorldPos,
    });
    if (this.gachaMachineGroup) {
      if (this.isPortraitLayout) {
        // Mobile portrait: tuck machine inward & scale slightly so full 3D cabinet stays unclipped
        // inside 390px viewport, and anchor tag floats cleanly above the 3rd customer's order bubble.
        this.gachaMachineGroup.position.set(2.66, 0.0, -3.48);
        this.gachaMachineGroup.scale.setScalar(0.74);
        this.gachaMachineGroup.rotation.y = -0.28;
        this.gachaMachineWorldPos.set(2.66, 2.62, -3.48);
      } else {
        this.gachaMachineGroup.position.set(2.96, 0.0, -3.52);
        this.gachaMachineGroup.scale.setScalar(1.0);
        this.gachaMachineGroup.rotation.y = -0.24;
        this.gachaMachineWorldPos.set(2.96, 2.25, -3.52);
      }
    }
    if (this.raceBoardGroup) {
      if (this.isPortraitLayout) {
        // Mobile portrait: tuck notice board left & compact so Bobo (-2.38, -4.68) head & upper body stay 100% clear (V-13),
        // and float anchor tag at y=2.62 cleanly above the 1st customer's order bubble (mirroring gachaMachineWorldPos).
        this.raceBoardGroup.position.set(-3.32, 0.0, -3.34);
        this.raceBoardGroup.scale.setScalar(0.62);
        this.raceBoardGroup.rotation.y = 0.36;
        this.raceBoardWorldPos.set(-3.32, 2.62, -3.34);
      } else {
        // Desktop: place left of Bobo beside the shopfront post so Bobo is never occluded (V-13)
        this.raceBoardGroup.position.set(-3.82, 0.0, -3.38);
        this.raceBoardGroup.scale.setScalar(0.88);
        this.raceBoardGroup.rotation.y = 0.34;
        this.raceBoardWorldPos.set(-3.82, 2.15, -3.38);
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
    } = params;

    this.currentBoard = board;
    this.currentJokers = jokers;
    this.isFeverActive = isFeverActive;
    this.isInputLocked = Boolean(isInputLocked);
    this.dragController.setPreviewCells(previewCells ?? null);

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
              const itemSize = isSpawner ? 0.72 : 0.66;
              const itemMesh = createDieCutPapercraftMesh({
                assetKey: def.assetKey,
                width: itemSize,
                height: itemSize,
                tiltX: -0.42,
                label: def.name,
                contactShadow: false,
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
          fig.position.y = slot.slotMesh.position.y + 0.016;
          const base = createWoodenStandBase(0.46, 0.32);
          fig.add(base);
          const card = createDieCutPapercraftMesh({
            assetKey: jId,
            width: 0.62,
            height: 0.74,
            tiltX: -0.22,
            contactShadow: false,
          });
          card.position.y = 0.05;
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
          standeeWidth: 1.62,
          standeeHeight: 1.88,
          tiltX: -0.08,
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
        this.raceOpponentGroup.position.set(2.38, 0.0, -4.68);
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
        const standBase = createWoodenStandBase(0.76, 0.44);
        group.add(standBase);

        const charId = mapCustomerToCharacterId(order.customerId);
        const standeeKey = mapCustomerToStandeeKey(order.customerId);
        const standeeOverride = charId
          ? resolveCharacterStandeeAsset(charId, characterLoadouts?.[charId])
          : undefined;
        const standee = createDieCutPapercraftMesh({
          assetKey: standeeKey,
          texturePathOverride: standeeOverride,
          width: 1.12,
          height: 1.32,
          tiltX: -0.14,
          label: order.customerName,
          contactShadow: false,
        });
        standee.position.y = 0.055;
        group.add(standee);

        if (charId && characterLoadouts?.[charId]) {
          const cosmeticsOverlay = createCosmeticsOverlayGroup({
            characterId: charId,
            loadout: characterLoadouts[charId],
            standeeWidth: 1.12,
            standeeHeight: 1.32,
            tiltX: -0.14,
            suppressExpression: false,
          });
          cosmeticsOverlay.position.y = 0.055;
          group.add(cosmeticsOverlay);
        }

        group.userData = { orderId: order.id };

        this.customersGroup.add(group);
        const ready = canFulfillOrder(board, order).canFulfill;
        this.customerMeshes.set(order.id, {
          group,
          anchorWorld: new THREE.Vector3(0, 1.44, 0),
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
    // Fixed spatial anchor: 3 customers ALWAYS stand in front of the tea counter
    // with order bubbles anchored directly above each customer's head on both desktop & mobile.
    const counterFrontSlots: Array<{ x: number; z: number; rotY: number }> = [
      { x: -1.78, z: -2.96, rotY: 0.14 },
      { x: 0.0, z: -3.02, rotY: 0.0 },
      { x: 1.78, z: -2.96, rotY: -0.14 },
    ];

    let idx = 0;
    this.customerMeshes.forEach((cust) => {
      const slot = counterFrontSlots[idx] ?? counterFrontSlots[counterFrontSlots.length - 1];
      cust.group.position.set(slot.x, 0.01, slot.z);
      cust.group.rotation.y = slot.rotY;
      // Anchor order bubble cleanly above each customer's head
      cust.anchorWorld.set(slot.x, 1.42, slot.z);
      idx++;
    });
    this.anchorsDirty = true;
  }

  public triggerOrderDeliveryFx(orderId: string): void {
    const cust = this.customerMeshes.get(orderId);
    this.vfxManager.triggerOrderDeliveryFx(cust?.anchorWorld ?? null);
  }

  private updateCameraFraming(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    const isPortrait = aspect < 0.85;
    const portraitChanged = isPortrait !== this.isPortraitLayout;
    this.isPortraitLayout = isPortrait;

    this.camera.aspect = aspect;
    this.camera.fov = isPortrait ? 33 : 32.5;
    this.camera.updateProjectionMatrix();

    if (isPortrait) {
      // Portrait mobile framing: 44° cozy 2.5D angle keeps signboard + Bobo clearly visible under the awning
      // above customer order bubbles, board fills ~94vw (>=48px/cell), shopfront <=18dvh, bottom floor <=6dvh.
      const safeAspect = Math.max(0.38, aspect);
      const halfFovRad = THREE.MathUtils.degToRad(this.camera.fov / 2);
      const boardHalfSpan = (this.cols * CELL_STEP) / 2 + 0.16;
      const dist = Math.max(21.0, (boardHalfSpan / (0.94 * Math.tan(halfFovRad) * safeAspect)) * 1.03);
      const pitchRad = THREE.MathUtils.degToRad(44);
      const lookZ = -1.05;
      this.baseCamPos.set(0.0, 0.45 + dist * Math.sin(pitchRad), lookZ + dist * Math.cos(pitchRad));
      this.baseCamLookAt.set(0.0, 0.45, lookZ);
    } else {
      // Desktop framing: push closer so board occupies ~58-64vw and shopfront ~30-34dvh
      // while keeping signboard, awning, Bobo, customers, joker rack & bottom-right recycle bin 100% unclipped
      const safeAspect = Math.max(1.0, aspect);
      const halfFovRad = THREE.MathUtils.degToRad(this.camera.fov / 2);
      const boardHalfSpan = (this.cols * CELL_STEP) / 2 + 0.16;
      const targetDist = boardHalfSpan / (0.58 * Math.tan(halfFovRad) * safeAspect);
      const dist = THREE.MathUtils.clamp(targetDist, 13.8, 16.2);
      const pitchRad = THREE.MathUtils.degToRad(38.5);
      const lookZ = -0.36;
      this.baseCamPos.set(0.0, 0.62 + dist * Math.sin(pitchRad), lookZ + dist * Math.cos(pitchRad));
      this.baseCamLookAt.set(0.0, 0.62, lookZ);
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
    this.dragController.attach(el);
    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    if (this.disposed || !this.renderer) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.updateCameraFraming();
  };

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

    this.callbacks.onAnchorsUpdate({
      cells,
      orders,
      jokers,
      recycleBin: this.projectToScreen(
        this.recycleBinWorldPos.clone().add(
          this.isPortraitLayout
            ? new THREE.Vector3(0, 0.04, 0.46)
            : new THREE.Vector3(0, 0.02, 0.52)
        )
      ),
      bobo: this.projectToScreen(this.boboWorldPos),
      gachaMachine: this.projectToScreen(this.gachaMachineWorldPos),
      raceBoard: this.projectToScreen(this.raceBoardWorldPos),
      boardTopCenter: this.projectToScreen(boardTopWorld),
      raceOpponent: this.projectToScreen(this.raceOpponentWorldPos),
      isPortrait: this.isPortraitLayout,
      blockedHint,
    });
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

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
