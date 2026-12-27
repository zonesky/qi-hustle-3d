import * as THREE from 'three';
import { audioManager } from '../../audio';
import { ITEMS_BY_ID, SPAWNERS_BY_ID, getTuning } from '../../data';
import {
  canFulfillOrder,
  canMergeItems,
  doesPathTouchSpiritVein,
  findCorridorPath,
} from '../../engine';
import type { BoardCell, GridCoord } from '../../types/board';
import {
  clearAndDisposeGroup,
  createBlockedRouteVisual,
  createCorridorPathVisual,
  createDieCutPapercraftMesh,
  disposeObject3D,
} from '../papercraftFactory';
import {
  MagnetHoverStateController,
  computeMagnetPullStrength,
} from './gameFeel';
import type {
  CellVisualState,
  CustomerVisualState,
  DioramaCallbacks,
  DragMagnetPreview,
  DragTargetKind,
  OrderDeliveryFlightEvent,
  ScreenAnchor,
  WorldPoint3D,
} from './types';

export interface DragInteractionHost {
  container: HTMLElement;
  camera: THREE.PerspectiveCamera;
  callbacks: DioramaCallbacks;
  boardGroup: THREE.Group;
  jokerShelfGroup: THREE.Group;
  customersGroup: THREE.Group;
  recycleBinGroup: THREE.Group;
  gachaMachineGroup: () => THREE.Group | null;
  raceBoardGroup: () => THREE.Group | null;
  effectsGroup: THREE.Group;
  cellVisuals: Map<string, CellVisualState>;
  customerMeshes: Map<string, CustomerVisualState>;
  getBoardState: () => {
    board: BoardCell[][];
    rows: number;
    cols: number;
    jokers: string[];
    isPortraitLayout: boolean;
    disposed: boolean;
    isInputLocked: boolean;
  };
  markAnchorsDirty: () => void;
  triggerOrderDeliveryFx: (orderId: string) => void;
  projectToScreen?: (worldPos: THREE.Vector3) => ScreenAnchor;
  launchOrderDeliveryFlight?: (event: OrderDeliveryFlightEvent) => void;
  onMergeDropHandoff?: (targetCoord: GridCoord) => void;
}

export class DioramaDragController {
  private host: DragInteractionHost;
  private raycaster = new THREE.Raycaster();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.45);

  private dragProxyGroup: THREE.Group | null = null;
  private dragShadowMesh: THREE.Mesh | null = null;
  private dragBeamMesh: THREE.Mesh | null = null;
  private dragPathGroup = new THREE.Group();
  private dragCorridorPaths = new Map<string, GridCoord[] | null>();
  private lastPathHoverKey = '';

  private activePointerId: number | null = null;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerDownKind: 'cell' | 'joker' | 'customer' | 'gacha' | 'race_board' | null = null;
  private pointerDownCell: GridCoord | null = null;
  private pointerDownJokerIndex: number | null = null;
  private pointerDownOrderId: string | null = null;
  private isDragging = false;
  private hoveredCell: GridCoord | null = null;
  private hoveredRecycle = false;
  private hoveredOrderId: string | null = null;
  private hoveredJokerIndex: number | null = null;
  private previewCells: GridCoord[] = [];
  private magnetController = new MagnetHoverStateController();
  private dragPointerWorld: WorldPoint3D | null = null;
  private flightSeq = 0;
  private lastDragRecycleSig = '';
  private lastMergeHapticKey = '';
  private lastValidMergeSnap: { coord: GridCoord; atMs: number } | null = null;

  constructor(host: DragInteractionHost) {
    this.host = host;
    this.host.effectsGroup.add(this.dragPathGroup);
  }

  public attach(domElement: HTMLElement): void {
    domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
  }

  public detach(domElement?: HTMLElement | null): void {
    if (domElement) {
      domElement.removeEventListener('pointerdown', this.handlePointerDown);
    }
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
  }

  public dispose(): void {
    this.cleanupPointerState();
    clearAndDisposeGroup(this.dragPathGroup);
  }

  public isDraggingCell(): boolean {
    return this.isDragging && this.pointerDownKind === 'cell';
  }

  public isDraggingOverRecycle(): boolean {
    return this.isDragging && this.hoveredRecycle;
  }

  public getHoveredCell(): GridCoord | null {
    return this.hoveredCell;
  }

  public getMagnetPreview(): DragMagnetPreview | null {
    return this.magnetController.getPreview();
  }

  public getDragPointerWorld(): WorldPoint3D | null {
    return this.dragPointerWorld ? { ...this.dragPointerWorld } : null;
  }

  public resetMagnetState(): void {
    const res = this.magnetController.reset();
    if (res.clearedCellKey) {
      this.resetCellTransformByKey(res.clearedCellKey);
    }
    this.resetAllCellMagnetTransforms();
    this.dragPointerWorld = null;
    if (res.changed) {
      this.host.callbacks.onDragMagnetPreview?.(null);
    }
  }

  public setPreviewCells(cells: GridCoord[] | null): void {
    this.previewCells = cells ? [...cells] : [];
  }

  private projectWorldPoint(worldPos: THREE.Vector3): ScreenAnchor {
    if (this.host.projectToScreen) {
      return this.host.projectToScreen(worldPos);
    }
    const v = worldPos.clone().project(this.host.camera);
    const w = Math.max(1, this.host.container.clientWidth);
    const h = Math.max(1, this.host.container.clientHeight);
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      visible: v.z < 1 && v.z > -1,
    };
  }

  private resetCellTransformByKey(cellKey: string): void {
    const vis = this.host.cellVisuals.get(cellKey);
    if (!vis?.itemGroup) return;
    vis.itemGroup.rotation.x = 0;
    vis.itemGroup.rotation.z = 0;
    if (vis.bouncePhase <= 0) {
      vis.itemGroup.scale.set(1, 1, 1);
      vis.itemGroup.position.y = 0.025;
    }
  }

  private resetAllCellMagnetTransforms(): void {
    this.host.cellVisuals.forEach((vis) => {
      if (!vis.itemGroup) return;
      vis.itemGroup.rotation.x = 0;
      vis.itemGroup.rotation.z = 0;
      if (vis.bouncePhase <= 0) {
        vis.itemGroup.scale.set(1, 1, 1);
        vis.itemGroup.position.y = 0.025;
      }
    });
  }

  private updateDragMagnetState(pointerWorld: WorldPoint3D | null): void {
    if (!this.isDragging || this.pointerDownKind !== 'cell' || !this.pointerDownCell) {
      this.resetMagnetState();
      return;
    }

    const { board } = this.host.getBoardState();
    let nextPreview: DragMagnetPreview | null = null;

    if (this.hoveredCell) {
      const kind = this.getDragTargetKind(this.hoveredCell.row, this.hoveredCell.col);
      if (kind === 'merge') {
        const targetVis = this.host.cellVisuals.get(
          `${this.hoveredCell.row},${this.hoveredCell.col}`
        );
        if (targetVis) {
          const pullStrength = pointerWorld
            ? computeMagnetPullStrength(pointerWorld, targetVis.worldPos, 1.15)
            : 0.72;
          if (pullStrength > 0) {
            nextPreview = {
              active: true,
              targetType: 'cell',
              sourceCoord: { ...this.pointerDownCell },
              targetCoord: { ...this.hoveredCell },
              targetOrderId: null,
              targetJokerIndex: null,
              targetKind: 'merge',
              pullStrength,
              snapWorldPos: {
                x: targetVis.worldPos.x,
                y: targetVis.worldPos.y,
                z: targetVis.worldPos.z,
              },
              screenAnchor: this.projectWorldPoint(targetVis.worldPos),
            };
          }
        }
      }
    }

    if (!nextPreview && this.hoveredOrderId) {
      const cust = this.host.customerMeshes.get(this.hoveredOrderId);
      if (cust && canFulfillOrder(board, cust.order, this.pointerDownCell).canFulfill) {
        const handPos = new THREE.Vector3(
          cust.group.position.x,
          0.74,
          cust.group.position.z + 0.22
        );
        nextPreview = {
          active: true,
          targetType: 'order',
          sourceCoord: { ...this.pointerDownCell },
          targetCoord: null,
          targetOrderId: this.hoveredOrderId,
          targetJokerIndex: null,
          targetKind: 'none',
          pullStrength: 0.85,
          snapWorldPos: { x: handPos.x, y: handPos.y, z: handPos.z },
          screenAnchor: this.projectWorldPoint(handPos),
        };
      }
    }

    if (!nextPreview && this.hoveredRecycle) {
      const binPos = this.host.recycleBinGroup.position;
      nextPreview = {
        active: true,
        targetType: 'recycle',
        sourceCoord: { ...this.pointerDownCell },
        targetCoord: null,
        targetOrderId: null,
        targetJokerIndex: null,
        targetKind: 'none',
        pullStrength: 0.8,
        snapWorldPos: { x: binPos.x, y: binPos.y + 0.35, z: binPos.z },
        screenAnchor: this.projectWorldPoint(
          new THREE.Vector3(binPos.x, binPos.y + 0.35, binPos.z)
        ),
      };
    }

    const res = this.magnetController.update(nextPreview, pointerWorld);
    if (res.clearedCellKey) {
      this.resetCellTransformByKey(res.clearedCellKey);
    }
    if (res.changed) {
      this.host.callbacks.onDragMagnetPreview?.(res.preview);
    }
  }

  private getNDC(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.host.container.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    );
  }

  private pickCellFromRay(): GridCoord | null {
    // Raycast strictly against flat cell floor hitboxes (`vis.slotMesh`) so upright 2.5D/3D item
    // standees in row r+1 never steal pointer hits intended for empty cells in row r behind them.
    const slotMeshes: THREE.Object3D[] = [];
    this.host.cellVisuals.forEach((vis) => {
      slotMeshes.push(vis.slotMesh);
    });
    if (slotMeshes.length === 0) return null;
    const hits = this.raycaster.intersectObjects(slotMeshes, false);
    for (const hit of hits) {
      const coord = hit.object.userData?.cellCoord as GridCoord | undefined;
      if (coord) {
        return coord;
      }
    }
    return null;
  }

  private pickJokerFromRay(): number | null {
    if (!this.host.jokerShelfGroup.visible) return null;
    const hits = this.raycaster.intersectObjects(this.host.jokerShelfGroup.children, true);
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
    if (!this.host.customersGroup.visible) return null;
    const hits = this.raycaster.intersectObjects(this.host.customersGroup.children, true);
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

  /**
   * Cross-layer portrait mobile hit-test: allows dragging a 3D board item straight up
   * onto the crisp 2D Customer + Order Card (`[data-order-id]`) for seamless delivery.
   */
  private pickOrderFromDomRects(
    clientX: number,
    clientY: number,
    isPortraitLayout: boolean
  ): string | null {
    if (typeof document === 'undefined') return null;
    const isMobileWidth = isPortraitLayout || this.host.container.clientWidth < 768;
    if (!isMobileWidth) return null;
    const targetY = clientY - 22;
    const pad = 10;
    const cards = document.querySelectorAll<HTMLElement>('[data-order-id]');
    for (const card of cards) {
      const r = card.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (
        clientX >= r.left - pad &&
        clientX <= r.right + pad &&
        targetY >= r.top - pad &&
        targetY <= r.bottom + pad
      ) {
        return card.dataset.orderId ?? null;
      }
    }
    return null;
  }

  private isRayOverRecycleBin(): boolean {
    const hits = this.raycaster.intersectObjects(this.host.recycleBinGroup.children, true);
    return hits.length > 0;
  }

  private isClientOverMobileRecycleZone(clientY: number, isPortraitLayout: boolean): boolean {
    const rect = this.host.container.getBoundingClientRect();
    const isMobileWidth = isPortraitLayout || rect.width < 768;
    if (!isMobileWidth) return false;
    return clientY >= rect.bottom - 92;
  }

  private emitDragRecycleState(isDragging: boolean, isOverRecycle: boolean, itemId: string | null): void {
    const sig = `${isDragging ? 1 : 0}:${isOverRecycle ? 1 : 0}:${itemId ?? ''}`;
    if (sig === this.lastDragRecycleSig) return;
    this.lastDragRecycleSig = sig;
    this.host.callbacks.onDragRecycleStateChange?.({
      isDragging,
      isOverRecycle,
      itemId,
    });
  }

  private pickGachaMachineFromRay(): boolean {
    const group = this.host.gachaMachineGroup();
    if (!group) return false;
    const hits = this.raycaster.intersectObjects(group.children, true);
    return hits.length > 0;
  }

  private pickRaceBoardFromRay(): boolean {
    const group = this.host.raceBoardGroup();
    if (!group) return false;
    const hits = this.raycaster.intersectObjects(group.children, true);
    return hits.length > 0;
  }

  private getDraggedItemId(): string | null {
    if (!this.isDragging || this.pointerDownKind !== 'cell' || !this.pointerDownCell) {
      return null;
    }
    const { board } = this.host.getBoardState();
    return board[this.pointerDownCell.row]?.[this.pointerDownCell.col]?.itemId ?? null;
  }

  public getDragTargetKind(r: number, c: number): DragTargetKind {
    if (!this.isDragging || this.pointerDownKind !== 'cell' || !this.pointerDownCell) {
      return 'none';
    }
    if (this.pointerDownCell.row === r && this.pointerDownCell.col === c) {
      return 'none';
    }
    const { board } = this.host.getBoardState();
    const draggedId = this.getDraggedItemId();
    const targetCell = board[r]?.[c];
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
    const { board } = this.host.getBoardState();
    const p = findCorridorPath(board, this.pointerDownCell, { row: r, col: c });
    this.dragCorridorPaths.set(key, p);
    return p;
  }

  private computeDragReachability(): void {
    this.dragCorridorPaths.clear();
    if (!this.pointerDownCell) return;
    const { board, rows, cols } = this.host.getBoardState();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r === this.pointerDownCell.row && c === this.pointerDownCell.col) continue;
        const p = findCorridorPath(board, this.pointerDownCell, { row: r, col: c });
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
    this.host.markAnchorsDirty();

    if (!this.isDragging || this.pointerDownKind !== 'cell' || !this.pointerDownCell || !this.hoveredCell) {
      return;
    }
    const { row: hr, col: hc } = this.hoveredCell;
    if (hr === this.pointerDownCell.row && hc === this.pointerDownCell.col) {
      return;
    }

    const fromVis = this.host.cellVisuals.get(`${this.pointerDownCell.row},${this.pointerDownCell.col}`);
    const toVis = this.host.cellVisuals.get(`${hr},${hc}`);
    if (!fromVis || !toVis) return;

    const kind = this.getDragTargetKind(hr, hc);
    if (kind === 'blocked' || kind === 'none') {
      const blockedMesh = createBlockedRouteVisual(fromVis.worldPos, toVis.worldPos);
      this.dragPathGroup.add(blockedMesh);
      return;
    }

    const path = this.getCachedCorridorPath(hr, hc);
    if (!path || path.length < 2) return;

    const { board } = this.host.getBoardState();
    const points: THREE.Vector3[] = [];
    const spiritVeinIndices: number[] = [];
    const touchesVein = doesPathTouchSpiritVein(board, path);

    path.forEach((coord) => {
      const vis = this.host.cellVisuals.get(`${coord.row},${coord.col}`);
      if (vis) {
        points.push(vis.worldPos);
        if (touchesVein && board[coord.row]?.[coord.col]?.terrain === 'SPIRIT_VEIN') {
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

  public updateCellHighlightVisual(
    r: number,
    c: number,
    vis: CellVisualState,
    inspectedCoord?: GridCoord | null,
    hintPair?: GridCoord[] | null
  ): void {
    const isHovered = this.hoveredCell?.row === r && this.hoveredCell?.col === c;
    const isInspected = inspectedCoord?.row === r && inspectedCoord?.col === c;
    const isHinted = hintPair?.some((p) => p.row === r && p.col === c);
    const isPreviewed = this.previewCells.some((p) => p.row === r && p.col === c);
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
          const { board } = this.host.getBoardState();
          const cell = board[r]?.[c];
          if (cell && cell.terrain !== 'VOID' && !cell.isLocked && cell.obstacle === 'NONE') {
            padMat.color.setHex(0x2a1d15);
            padMat.opacity = 0.24;
            ringMat.opacity = 0;
            return;
          }
        }
      }
    }

    if (isPreviewed) {
      padMat.color.setHex(0xffc966);
      padMat.opacity = 0.45;
      ringMat.color.setHex(0xe85d4a);
      ringMat.opacity = 0.96;
    } else if (isHovered) {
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
    this.host.cellVisuals.forEach((vis, key) => {
      const [rStr, cStr] = key.split(',');
      this.updateCellHighlightVisual(Number(rStr), Number(cStr), vis);
    });
  }

  private handlePointerDown = (e: PointerEvent): void => {
    const { disposed, isInputLocked } = this.host.getBoardState();
    if (disposed || isInputLocked || this.activePointerId !== null) return;
    this.activePointerId = e.pointerId;
    this.pointerStartX = e.clientX;
    this.pointerStartY = e.clientY;
    this.isDragging = false;
    this.pointerDownKind = null;
    this.pointerDownCell = null;
    this.pointerDownJokerIndex = null;
    this.pointerDownOrderId = null;

    const ndc = this.getNDC(e.clientX, e.clientY);
    this.raycaster.setFromCamera(ndc, this.host.camera);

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
      this.host.callbacks.onHoverJoker(jokerIdx);
      return;
    }

    const orderId = this.pickCustomerFromRay();
    if (orderId) {
      this.pointerDownKind = 'customer';
      this.pointerDownOrderId = orderId;
      return;
    }

    if (this.pickGachaMachineFromRay()) {
      this.pointerDownKind = 'gacha';
      return;
    }

    if (this.pickRaceBoardFromRay()) {
      this.pointerDownKind = 'race_board';
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const { board, jokers, isPortraitLayout, disposed } = this.host.getBoardState();
    if (disposed) return;

    const ndc = this.getNDC(e.clientX, e.clientY);
    this.raycaster.setFromCamera(ndc, this.host.camera);

    if (this.activePointerId !== e.pointerId) {
      // Hover detection when not dragging
      const jIdx = this.pickJokerFromRay();
      if (jIdx !== this.hoveredJokerIndex) {
        this.hoveredJokerIndex = jIdx;
        this.host.callbacks.onHoverJoker(jIdx);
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
        const cell = board[this.pointerDownCell.row]?.[this.pointerDownCell.col];
        if (
          cell &&
          cell.itemId &&
          !SPAWNERS_BY_ID[cell.itemId] &&
          !cell.isLocked &&
          cell.obstacle === 'NONE'
        ) {
          this.isDragging = true;
          this.lastMergeHapticKey = '';
          this.lastValidMergeSnap = null;
          this.computeDragReachability();
          this.host.callbacks.onStartDragging(this.pointerDownCell.row, this.pointerDownCell.col);
          this.emitDragRecycleState(true, false, cell.itemId);
          if (e.pointerType === 'touch') {
            audioManager.triggerHaptic(8);
          }
          this.createDragProxy(cell.itemId);
          this.refreshDragHighlights();
        }
      } else if (
        this.pointerDownKind === 'joker' &&
        this.pointerDownJokerIndex !== null &&
        jokers[this.pointerDownJokerIndex]
      ) {
        this.isDragging = true;
      }
    }

    if (this.isDragging && this.pointerDownKind === 'cell') {
      // Lift drag proxy cleanly above pointer (+18px desktop §5.4, +32px touch) while keeping cell hit-test accurate
      const isTouch = e.pointerType === 'touch';
      if (isTouch) {
        const liftNdc = this.getNDC(e.clientX, e.clientY - 32);
        this.raycaster.setFromCamera(liftNdc, this.host.camera);
      }

      const prevRecycle = this.hoveredRecycle;
      this.hoveredCell = this.pickCellFromRay();
      this.hoveredRecycle =
        this.isRayOverRecycleBin() ||
        this.isClientOverMobileRecycleZone(e.clientY, isPortraitLayout);
      const draggedItemId = this.getDraggedItemId();
      this.emitDragRecycleState(true, this.hoveredRecycle, draggedItemId);
      if (this.hoveredRecycle && !prevRecycle && isTouch) {
        audioManager.triggerHaptic(12);
      }
      if (this.hoveredCell && !this.hoveredRecycle) {
        const hoverKind = this.getDragTargetKind(this.hoveredCell.row, this.hoveredCell.col);
        if (hoverKind === 'merge') {
          const mKey = `${this.hoveredCell.row},${this.hoveredCell.col}`;
          this.lastValidMergeSnap = {
            coord: { ...this.hoveredCell },
            atMs: performance.now(),
          };
          if (isTouch && mKey !== this.lastMergeHapticKey) {
            this.lastMergeHapticKey = mKey;
            audioManager.triggerHaptic(10);
          }
        }
      }
      const custId =
        this.pickCustomerFromRay() ??
        this.pickOrderFromDomRects(e.clientX, e.clientY, isPortraitLayout);
      if (custId !== this.hoveredOrderId) {
        this.hoveredOrderId = custId;
        this.host.callbacks.onHoverOrder(custId);
        if (custId && isTouch) {
          audioManager.triggerHaptic(10);
        }
      }

      const proxyRayNdc = this.getNDC(e.clientX, e.clientY - (isTouch ? 32 : 18));
      this.raycaster.setFromCamera(proxyRayNdc, this.host.camera);
      const hitPt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.dragPlane, hitPt)) {
        this.dragPointerWorld = { x: hitPt.x, y: hitPt.y, z: hitPt.z };
        this.updateDragMagnetState(this.dragPointerWorld);

        const magnetPreview = this.magnetController.getPreview();
        const hoveredVis = this.hoveredCell
          ? this.host.cellVisuals.get(`${this.hoveredCell.row},${this.hoveredCell.col}`)
          : null;

        if (this.dragProxyGroup) {
          let proxyX = hitPt.x;
          let proxyZ = hitPt.z;
          // Subtle magnetic pull of dragged standee toward merge target center
          if (
            magnetPreview?.active &&
            magnetPreview.targetType === 'cell' &&
            magnetPreview.targetKind === 'merge' &&
            magnetPreview.snapWorldPos
          ) {
            const blend = magnetPreview.pullStrength * 0.22;
            proxyX += (magnetPreview.snapWorldPos.x - proxyX) * blend;
            proxyZ += (magnetPreview.snapWorldPos.z - proxyZ) * blend;
          }
          this.dragProxyGroup.position.set(proxyX, isTouch ? 0.92 : 0.72, proxyZ);
        }

        // Snap drop guide footprint + vertical drop beam onto exact hoveredCell center to eliminate parallax guesswork
        const guideX = hoveredVis ? hoveredVis.worldPos.x : hitPt.x;
        const guideZ = hoveredVis ? hoveredVis.worldPos.z : hitPt.z;

        if (this.dragShadowMesh) {
          this.dragShadowMesh.position.set(guideX, 0.25, guideZ);
          const kind = this.hoveredCell
            ? this.getDragTargetKind(this.hoveredCell.row, this.hoveredCell.col)
            : 'none';
          this.dragShadowMesh.visible = kind !== 'none';
          const sMat = this.dragShadowMesh.material as THREE.MeshBasicMaterial;
          sMat.color.setHex(
            kind === 'merge'
              ? 0xffc400
              : kind === 'move'
              ? 0x2ecc71
              : 0xe8483c
          );
          sMat.opacity = 0.65;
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
      this.host.customerMeshes.forEach((cust, id) => {
        const isTarget = id === this.hoveredOrderId;
        cust.group.scale.setScalar(isTarget ? 1.07 : 1.0);
      });
      const baseBinScale = isPortraitLayout ? 0.8 : 0.96;
      this.host.recycleBinGroup.scale.setScalar(this.hoveredRecycle ? baseBinScale * 1.08 : baseBinScale);
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const { board, jokers, disposed } = this.host.getBoardState();
    if (disposed || this.activePointerId !== e.pointerId) return;

    const dragLiftY =
      this.isDragging && this.pointerDownKind === 'cell' && e.pointerType === 'touch' ? 32 : 0;
    const ndc = this.getNDC(e.clientX, e.clientY - dragLiftY);
    this.raycaster.setFromCamera(ndc, this.host.camera);

    if (this.isDragging) {
      if (this.pointerDownKind === 'cell' && this.pointerDownCell) {
        const from = this.pointerDownCell;
        const { isPortraitLayout } = this.host.getBoardState();
        const targetOrder =
          this.pickCustomerFromRay() ??
          this.pickOrderFromDomRects(e.clientX, e.clientY, isPortraitLayout);
        if (targetOrder) {
          const cust = this.host.customerMeshes.get(targetOrder);
          const canDeliver = Boolean(
            cust && canFulfillOrder(board, cust.order, from).canFulfill
          );
          const fromVis = this.host.cellVisuals.get(`${from.row},${from.col}`);
          const draggedItemId = board[from.row]?.[from.col]?.itemId ?? null;
          const draggedDef = draggedItemId ? ITEMS_BY_ID[draggedItemId] : undefined;

          this.host.callbacks.onSubmitOrder(targetOrder, from);
          if (canDeliver && cust) {
            if (fromVis && draggedDef) {
              const fromWorld = {
                x: fromVis.worldPos.x,
                y: fromVis.worldPos.y + 0.32,
                z: fromVis.worldPos.z,
              };
              const handWorldVec = new THREE.Vector3(
                cust.group.position.x,
                0.76,
                cust.group.position.z + 0.22
              );
              const toWorld = {
                x: handWorldVec.x,
                y: handWorldVec.y,
                z: handWorldVec.z,
              };
              this.flightSeq += 1;
              const flightEvent: OrderDeliveryFlightEvent = {
                id: `delivery-flight-${Date.now()}-${this.flightSeq}`,
                orderId: targetOrder,
                customerId: cust.order.customerId,
                sourceCoord: { ...from },
                fromWorld,
                toWorld,
                fromScreen: this.projectWorldPoint(
                  new THREE.Vector3(fromWorld.x, fromWorld.y, fromWorld.z)
                ),
                toScreen: this.projectWorldPoint(handWorldVec),
                itemVisual: {
                  itemId: draggedDef.id,
                  assetKey: draggedDef.assetKey,
                  label: draggedDef.name,
                },
                durationMs: 460,
                createdAt: Date.now(),
              };
              this.host.callbacks.onOrderDeliveryFlight?.(flightEvent);
              if (this.host.launchOrderDeliveryFlight) {
                this.host.launchOrderDeliveryFlight(flightEvent);
              } else {
                this.host.triggerOrderDeliveryFx(targetOrder);
              }
            } else {
              this.host.triggerOrderDeliveryFx(targetOrder);
            }
          }
        } else if (
          this.isRayOverRecycleBin() ||
          this.isClientOverMobileRecycleZone(e.clientY, this.host.getBoardState().isPortraitLayout)
        ) {
          audioManager.triggerHaptic([12, 22, 16]);
          this.host.callbacks.onRecycleCell(from.row, from.col);
        } else {
          let toCell = this.pickCellFromRay();
          // Touch finger-lift drift protection: preserve a valid merge snap from the last 85ms if thumb shifted on release.
          if (
            e.pointerType === 'touch' &&
            this.lastValidMergeSnap &&
            performance.now() - this.lastValidMergeSnap.atMs <= 85
          ) {
            const pickedIsMerge =
              toCell !== null &&
              (toCell.row !== from.row || toCell.col !== from.col) &&
              this.getDragTargetKind(toCell.row, toCell.col) === 'merge';
            if (!pickedIsMerge) {
              const snapCoord = this.lastValidMergeSnap.coord;
              if (this.getDragTargetKind(snapCoord.row, snapCoord.col) === 'merge') {
                toCell = { ...snapCoord };
              }
            }
          }
          if (toCell && (toCell.row !== from.row || toCell.col !== from.col)) {
            const isValidMerge = this.getDragTargetKind(toCell.row, toCell.col) === 'merge';
            if (isValidMerge) {
              const handoff = this.magnetController.commitMergeHandoff();
              if (handoff.clearedCellKey) {
                this.resetCellTransformByKey(handoff.clearedCellKey);
              }
              const toVis = this.host.cellVisuals.get(`${toCell.row},${toCell.col}`);
              if (toVis) {
                if (toVis.itemGroup) {
                  toVis.itemGroup.rotation.x = 0;
                  toVis.itemGroup.rotation.z = 0;
                }
                toVis.bouncePhase = 1.0;
              }
              if (handoff.wasActive) {
                this.host.callbacks.onDragMagnetPreview?.(null);
              }
              this.host.onMergeDropHandoff?.(toCell);
            }
            this.host.callbacks.onDropCell(from.row, from.col, toCell.row, toCell.col);
          }
        }
        this.host.callbacks.onEndDragging();
      } else if (this.pointerDownKind === 'joker' && this.pointerDownJokerIndex !== null) {
        const toJoker = this.pickJokerFromRay();
        if (
          toJoker !== null &&
          toJoker !== this.pointerDownJokerIndex &&
          toJoker < jokers.length
        ) {
          this.host.callbacks.onReorderJokers(this.pointerDownJokerIndex, toJoker);
        }
      }
    } else {
      // Tap interaction
      if (this.pointerDownKind === 'cell' && this.pointerDownCell) {
        this.host.callbacks.onTapCell(this.pointerDownCell.row, this.pointerDownCell.col);
      } else if (this.pointerDownKind === 'customer' && this.pointerDownOrderId) {
        this.host.callbacks.onSelectOrder(this.pointerDownOrderId);
      } else if (this.pointerDownKind === 'joker' && this.pointerDownJokerIndex !== null) {
        this.host.callbacks.onHoverJoker(this.pointerDownJokerIndex);
      } else if (this.pointerDownKind === 'gacha') {
        this.host.callbacks.onOpenGacha();
      } else if (this.pointerDownKind === 'race_board') {
        this.host.callbacks.onOpenRace();
      } else {
        this.host.callbacks.onHoverJoker(null);
        this.host.callbacks.onSelectOrder(null);
      }
    }

    this.cleanupPointerState();
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    if (this.activePointerId !== e.pointerId) return;
    if (this.isDragging && this.pointerDownKind === 'cell') {
      this.host.callbacks.onEndDragging();
    }
    this.cleanupPointerState();
  };

  private cleanupPointerState(): void {
    const { isPortraitLayout } = this.host.getBoardState();
    this.activePointerId = null;
    this.isDragging = false;
    this.pointerDownKind = null;
    this.pointerDownCell = null;
    this.pointerDownJokerIndex = null;
    this.pointerDownOrderId = null;
    this.hoveredCell = null;
    this.hoveredRecycle = false;
    this.lastMergeHapticKey = '';
    this.lastValidMergeSnap = null;
    this.emitDragRecycleState(false, false, null);
    this.resetMagnetState();
    this.host.recycleBinGroup.scale.setScalar(isPortraitLayout ? 0.8 : 0.96);
    this.dragCorridorPaths.clear();
    this.lastPathHoverKey = '';
    clearAndDisposeGroup(this.dragPathGroup);
    this.host.markAnchorsDirty();
    this.host.customerMeshes.forEach((cust) => {
      cust.group.scale.setScalar(1.0);
    });
    if (this.hoveredOrderId !== null) {
      this.hoveredOrderId = null;
      this.host.callbacks.onHoverOrder(null);
    }
    this.refreshDragHighlights();
    this.clearDragProxy();
  }

  private createDragProxy(itemId: string): void {
    this.clearDragProxy();
    const def = ITEMS_BY_ID[itemId];
    if (!def) return;
    const { isPortraitLayout } = this.host.getBoardState();

    const proxySize = isPortraitLayout ? 0.90 : 0.78;
    const proxy = createDieCutPapercraftMesh({
      assetKey: def.assetKey,
      width: proxySize,
      height: proxySize,
      tiltX: isPortraitLayout ? -1.29 : -0.58,
      label: def.name,
      castShadow: false,
      crispUnlit: true,
    });
    proxy.position.set(0, 0.72, 0);
    this.host.effectsGroup.add(proxy);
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
    shadow.visible = false;
    this.host.effectsGroup.add(shadow);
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
    this.host.effectsGroup.add(beam);
    this.dragBeamMesh = beam;
  }

  private clearDragProxy(): void {
    if (this.dragProxyGroup) {
      disposeObject3D(this.dragProxyGroup);
      this.host.effectsGroup.remove(this.dragProxyGroup);
      this.dragProxyGroup = null;
    }
    if (this.dragShadowMesh) {
      disposeObject3D(this.dragShadowMesh);
      this.host.effectsGroup.remove(this.dragShadowMesh);
      this.dragShadowMesh = null;
    }
    if (this.dragBeamMesh) {
      disposeObject3D(this.dragBeamMesh);
      this.host.effectsGroup.remove(this.dragBeamMesh);
      this.dragBeamMesh = null;
    }
  }
}
