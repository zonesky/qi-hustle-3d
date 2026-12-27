import * as THREE from 'three';
import {
  validateMerge,
  type Coord,
  type StageRunState,
} from '../engine-v2';
import { audioManager } from '../audio';
import {
  clearAndDisposeGroup,
  disposeObject3D,
} from '../scene/builders/dieCutStandeeBuilder';
import type { CellVisualState } from '../scene/diorama/types';
import {
  getCellLocalPos,
  getV2BoardScale,
  type V2LayoutMode,
} from './v2CameraFraming';
import { createV2CupVisual } from './v2CupFactory';

export interface V2DragHost {
  container: HTMLElement;
  camera: THREE.PerspectiveCamera;
  boardRootGroup: THREE.Group;
  boardGroup: THREE.Group;
  dragLayerGroup: THREE.Group;
  cellVisuals: Map<string, CellVisualState>;
  getState: () => StageRunState | null;
  getLayoutMode: () => V2LayoutMode;
  isInputLocked: () => boolean;
  setCupVisibleById: (cupId: string, visible: boolean) => void;
  onMerge: (from: Coord, to: Coord) => void;
  onSelectTarget: (target: Coord) => void;
  onClearSelection: () => void;
  onFeedbackHint?: (message: string) => void;
}

interface SnapBackAnim {
  group: THREE.Group;
  cupId: string;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  elapsed: number;
  duration: number;
}

const MOUSE_DRAG_THRESHOLD_PX = 8;
const TOUCH_DRAG_THRESHOLD_PX = 12;
const MERGE_SNAP_GRACE_MS = 120;

/**
 * 零誤觸 3D 射線拾取與拖曳控制器：
 * - 嚴禁單點即炸：位移低於門檻（滑鼠 8px／觸控 12px）放手永遠只鎖定/切換預覽或取消鎖定。
 * - 僅允許全盤同類同階合併：拖曳至空格、異類、異階或汙染格放手時，於 160ms 彈性回彈歸位。
 * - 拖曳懸浮代理掛載於 boardRootGroup 區域空間，6×6 (s=5/6) 抓起杯子尺寸零跳變。
 */
export class V2DragController {
  private host: V2DragHost;
  private raycaster = new THREE.Raycaster();

  private activePointerId: number | null = null;
  private startClientX = 0;
  private startClientY = 0;
  private pointerDownCell: Coord | null = null;
  private draggingCupId: string | null = null;
  private isDragging = false;
  private legalTargetKeys = new Set<string>();
  private hoveredCell: Coord | null = null;
  private lastValidMergeSnap: { coord: Coord; atMs: number } | null = null;
  private lastMergeHapticKey = '';

  private dragProxyGroup: THREE.Group | null = null;
  private snapBack: SnapBackAnim | null = null;

  constructor(host: V2DragHost) {
    this.host = host;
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

  public isActivelyDragging(): boolean {
    return this.isDragging;
  }

  /**
   * 立即中止任何進行中拖曳與回彈動畫（於開播、重開、切換隊長/關卡時呼叫）。
   */
  public cancelActiveDrag(): void {
    if (this.draggingCupId) {
      this.host.setCupVisibleById(this.draggingCupId, true);
      this.draggingCupId = null;
    }
    if (this.dragProxyGroup) {
      this.host.dragLayerGroup.remove(this.dragProxyGroup);
      disposeObject3D(this.dragProxyGroup);
      this.dragProxyGroup = null;
    }
    if (this.snapBack) {
      this.host.setCupVisibleById(this.snapBack.cupId, true);
      this.host.dragLayerGroup.remove(this.snapBack.group);
      disposeObject3D(this.snapBack.group);
      this.snapBack = null;
    }
    this.activePointerId = null;
    this.pointerDownCell = null;
    this.isDragging = false;
    this.hoveredCell = null;
    this.lastValidMergeSnap = null;
    this.lastMergeHapticKey = '';
    this.legalTargetKeys.clear();
    this.clearDragCellHighlights();
  }

  public update(dt: number): void {
    if (!this.snapBack) return;
    this.snapBack.elapsed += dt;
    const t = Math.min(1, this.snapBack.elapsed / this.snapBack.duration);
    // 平滑 easeOutCubic 回彈
    const ease = 1 - Math.pow(1 - t, 3);
    this.snapBack.group.position.lerpVectors(
      this.snapBack.startPos,
      this.snapBack.endPos,
      ease,
    );
    this.snapBack.group.position.y += Math.sin(t * Math.PI) * 0.16;

    if (t >= 1) {
      const done = this.snapBack;
      this.snapBack = null;
      this.host.dragLayerGroup.remove(done.group);
      disposeObject3D(done.group);
      this.host.setCupVisibleById(done.cupId, true);
    }
  }

  public dispose(): void {
    this.cancelActiveDrag();
    clearAndDisposeGroup(this.host.dragLayerGroup);
  }

  private getNDC(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.host.container.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    return new THREE.Vector2(
      ((clientX - rect.left) / w) * 2 - 1,
      -((clientY - rect.top) / h) * 2 + 1,
    );
  }

  private pickCellFromRay(): Coord | null {
    const slotMeshes: THREE.Object3D[] = [];
    for (const vis of this.host.cellVisuals.values()) {
      slotMeshes.push(vis.slotMesh);
    }
    if (slotMeshes.length === 0) return null;

    const hits = this.raycaster.intersectObjects(slotMeshes, false);
    if (hits.length === 0) return null;
    const coord = hits[0].object.userData?.cellCoord as Coord | undefined;
    return coord ? { row: coord.row, col: coord.col } : null;
  }

  private intersectBoardLocalPlane(clientX: number, clientY: number, liftPx: number): THREE.Vector3 | null {
    const state = this.host.getState();
    const size = state ? Math.max(state.board.rows, state.board.cols) : 5;
    const s = getV2BoardScale(size);

    const ndc = this.getNDC(clientX, clientY - liftPx);
    this.raycaster.setFromCamera(ndc, this.host.camera);
    const worldPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.44 * s);
    const hitWorld = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(worldPlane, hitWorld)) {
      return null;
    }
    this.host.boardRootGroup.updateMatrixWorld(true);
    return this.host.boardRootGroup.worldToLocal(hitWorld);
  }

  private clearDragCellHighlights(): void {
    for (const vis of this.host.cellVisuals.values()) {
      const padMat = vis.highlightPad.material as THREE.MeshBasicMaterial;
      const ringMat = vis.highlightRing.material as THREE.MeshBasicMaterial;
      padMat.opacity = 0;
      ringMat.opacity = 0;
    }
  }

  private refreshDragCellHighlights(): void {
    if (!this.isDragging || !this.pointerDownCell) {
      this.clearDragCellHighlights();
      return;
    }

    const fromKey = `${this.pointerDownCell.row},${this.pointerDownCell.col}`;
    const hoverKey = this.hoveredCell
      ? `${this.hoveredCell.row},${this.hoveredCell.col}`
      : '';

    for (const [key, vis] of this.host.cellVisuals) {
      const padMat = vis.highlightPad.material as THREE.MeshBasicMaterial;
      const ringMat = vis.highlightRing.material as THREE.MeshBasicMaterial;
      const isLegal = this.legalTargetKeys.has(key);
      const isHovered = key === hoverKey;

      if (key === fromKey) {
        padMat.color.setHex(0xffe9b5);
        padMat.opacity = 0.16;
        ringMat.color.setHex(0xd4a459);
        ringMat.opacity = 0.55;
      } else if (isLegal && isHovered) {
        padMat.color.setHex(0x4cd97b);
        padMat.opacity = 0.44;
        ringMat.color.setHex(0xffe047);
        ringMat.opacity = 0.98;
      } else if (isLegal) {
        padMat.color.setHex(0x7be89b);
        padMat.opacity = 0.24;
        ringMat.color.setHex(0x3ec97c);
        ringMat.opacity = 0.85;
      } else if (isHovered) {
        padMat.color.setHex(0xe8483c);
        padMat.opacity = 0.24;
        ringMat.color.setHex(0xe8483c);
        ringMat.opacity = 0.80;
      } else {
        padMat.opacity = 0;
        ringMat.opacity = 0;
      }
    }
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.host.isInputLocked() || this.activePointerId !== null) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const state = this.host.getState();
    if (!state || state.outcome !== 'PLAYING') return;

    this.activePointerId = e.pointerId;
    this.startClientX = e.clientX;
    this.startClientY = e.clientY;
    this.isDragging = false;
    this.hoveredCell = null;
    this.lastValidMergeSnap = null;
    this.lastMergeHapticKey = '';

    const ndc = this.getNDC(e.clientX, e.clientY);
    this.raycaster.setFromCamera(ndc, this.host.camera);
    this.pointerDownCell = this.pickCellFromRay();
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.activePointerId !== e.pointerId) return;
    if (this.host.isInputLocked()) {
      this.cancelActiveDrag();
      return;
    }

    const state = this.host.getState();
    if (!state || state.outcome !== 'PLAYING') return;

    const dx = e.clientX - this.startClientX;
    const dy = e.clientY - this.startClientY;
    const dist = Math.hypot(dx, dy);
    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const threshold = isTouch ? TOUCH_DRAG_THRESHOLD_PX : MOUSE_DRAG_THRESHOLD_PX;

    if (!this.isDragging && dist >= threshold) {
      if (!this.pointerDownCell) return;
      if (state.pendingDraftChoices !== null) {
        this.host.onFeedbackHint?.('請先完成中段 3 選 1，再進行拖曳合併');
        return;
      }
      const cup = state.board.grid[this.pointerDownCell.row]?.[this.pointerDownCell.col];
      if (!cup) return;
      if (cup.iceLayers > 0) {
        this.host.onFeedbackHint?.('冰封杯不可拖曳合併，請用炸彈波及破冰');
        return;
      }
      if (cup.corruptionCountdown !== null) {
        this.host.onFeedbackHint?.('汙染／焦糊杯不可拖曳，請用 Lv.2+ 炸彈杯捲入清除');
        return;
      }
      if (cup.tier >= 4) {
        this.host.onFeedbackHint?.('Lv.4 已達最高階，請點擊鎖定並按「出餐引爆」');
        return;
      }

      // 掃描全盤所有合法同類同階合併目標
      this.legalTargetKeys.clear();
      for (let r = 0; r < state.board.rows; r++) {
        for (let c = 0; c < state.board.cols; c++) {
          if (validateMerge(state.board, this.pointerDownCell, { row: r, col: c }).ok) {
            this.legalTargetKeys.add(`${r},${c}`);
          }
        }
      }

      this.isDragging = true;
      this.draggingCupId = cup.id;
      this.host.setCupVisibleById(cup.id, false);

      // 建立掛在 boardRootGroup 區域座標系中的懸浮代理（6×6 尺寸完全無跳變）
      const proxy = createV2CupVisual({
        cup,
        orders: state.orders,
        layoutMode: this.host.getLayoutMode(),
        isDragProxy: true,
      });
      proxy.scale.setScalar(1.08);
      const startLocal = getCellLocalPos(
        this.pointerDownCell.row,
        this.pointerDownCell.col,
        state.board.rows,
        state.board.cols,
        0.44,
      );
      proxy.position.copy(startLocal);
      this.host.dragLayerGroup.add(proxy);
      this.dragProxyGroup = proxy;

      audioManager.playSfx('sfx_item_pickup');
      if (isTouch) audioManager.triggerHaptic(8);
      this.refreshDragCellHighlights();
    }

    if (!this.isDragging || !this.pointerDownCell) return;

    const liftPx = isTouch ? 32 : 18;
    const pickNdc = this.getNDC(e.clientX, e.clientY - (isTouch ? 24 : 0));
    this.raycaster.setFromCamera(pickNdc, this.host.camera);
    this.hoveredCell = this.pickCellFromRay();

    if (this.hoveredCell) {
      const key = `${this.hoveredCell.row},${this.hoveredCell.col}`;
      if (this.legalTargetKeys.has(key)) {
        this.lastValidMergeSnap = {
          coord: { ...this.hoveredCell },
          atMs: performance.now(),
        };
        if (isTouch && key !== this.lastMergeHapticKey) {
          this.lastMergeHapticKey = key;
          audioManager.triggerHaptic(10);
        }
      }
    }

    const localPt = this.intersectBoardLocalPlane(e.clientX, e.clientY, liftPx);
    if (localPt && this.dragProxyGroup) {
      // 接近合法目標時略微磁吸靠攏中心
      if (this.hoveredCell && this.legalTargetKeys.has(`${this.hoveredCell.row},${this.hoveredCell.col}`)) {
        const snapLocal = getCellLocalPos(
          this.hoveredCell.row,
          this.hoveredCell.col,
          state.board.rows,
          state.board.cols,
          0.48,
        );
        this.dragProxyGroup.position.lerpVectors(localPt, snapLocal, 0.45);
      } else {
        this.dragProxyGroup.position.copy(localPt);
      }
    }

    this.refreshDragCellHighlights();
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.activePointerId !== e.pointerId) return;

    const state = this.host.getState();
    const downCell = this.pointerDownCell;
    const wasDragging = this.isDragging;
    const hovered = this.hoveredCell;
    const snap = this.lastValidMergeSnap;
    const proxy = this.dragProxyGroup;
    const cupId = this.draggingCupId;

    this.activePointerId = null;
    this.pointerDownCell = null;
    this.isDragging = false;
    this.hoveredCell = null;
    this.lastValidMergeSnap = null;
    this.lastMergeHapticKey = '';
    this.dragProxyGroup = null;
    this.draggingCupId = null;
    this.legalTargetKeys.clear();
    this.clearDragCellHighlights();

    if (!state || state.outcome !== 'PLAYING' || this.host.isInputLocked()) {
      if (proxy) {
        this.host.dragLayerGroup.remove(proxy);
        disposeObject3D(proxy);
      }
      if (cupId) this.host.setCupVisibleById(cupId, true);
      return;
    }

    if (wasDragging && downCell) {
      let target: Coord | null = null;
      if (hovered && validateMerge(state.board, downCell, hovered).ok) {
        target = hovered;
      } else if (
        snap &&
        performance.now() - snap.atMs <= MERGE_SNAP_GRACE_MS &&
        validateMerge(state.board, downCell, snap.coord).ok
      ) {
        target = snap.coord;
      }

      if (target) {
        if (proxy) {
          this.host.dragLayerGroup.remove(proxy);
          disposeObject3D(proxy);
        }
        if (cupId) this.host.setCupVisibleById(cupId, true);
        audioManager.playSfx('sfx_merge_pop', { comboStep: 1 });
        this.host.onMerge(downCell, target);
      } else {
        // 非法落點（空格、異階、異類或盤外）：160ms 彈性回彈歸位，絕不誤炸
        audioManager.playSfx('sfx_item_drop');
        if (proxy && cupId) {
          if (this.snapBack) {
            this.host.setCupVisibleById(this.snapBack.cupId, true);
            this.host.dragLayerGroup.remove(this.snapBack.group);
            disposeObject3D(this.snapBack.group);
          }
          const endPos = getCellLocalPos(
            downCell.row,
            downCell.col,
            state.board.rows,
            state.board.cols,
            0.235,
          );
          proxy.scale.setScalar(1.0);
          this.snapBack = {
            group: proxy,
            cupId,
            startPos: proxy.position.clone(),
            endPos,
            elapsed: 0,
            duration: 0.16,
          };
        } else if (cupId) {
          this.host.setCupVisibleById(cupId, true);
        }
      }
      return;
    }

    // 單擊判定（未跨越死區門檻）：嚴禁單點即炸，只鎖定／切換預覽或取消
    if (!downCell) {
      this.host.onClearSelection();
      return;
    }

    if (
      state.selectedCoord &&
      state.selectedCoord.row === downCell.row &&
      state.selectedCoord.col === downCell.col
    ) {
      audioManager.playSfx('sfx_ui_click');
      this.host.onClearSelection();
    } else {
      audioManager.playSfx('sfx_ui_click');
      this.host.onSelectTarget(downCell);
    }
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    if (this.activePointerId !== e.pointerId) return;
    this.cancelActiveDrag();
  };
}
