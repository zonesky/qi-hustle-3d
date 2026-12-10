import * as THREE from 'three';
import { STARTERS_BY_ID } from '../../data';
import type { BoardCell, StarterId } from '../../types/board';
import {
  clearAndDisposeGroup,
  createDieCutPapercraftMesh,
  loadAssetTexture,
} from '../papercraftFactory';
import {
  BOARD_Z_OFFSET,
  CELL_SIZE,
  CELL_STEP,
  getStarterTrayColors,
  type CellVisualState,
  type JokerSlotVisualState,
} from './types';

export function positionSideProps(params: {
  cols: number;
  rows: number;
  isPortraitLayout: boolean;
  recycleBinGroup: THREE.Group;
  recycleBinWorldPos: THREE.Vector3;
}): void {
  const { cols, rows, isPortraitLayout, recycleBinGroup, recycleBinWorldPos } = params;
  const halfW = (cols * CELL_STEP) / 2;
  const halfH = (rows * CELL_STEP) / 2;
  if (isPortraitLayout) {
    // Portrait mobile: tuck trash can into the open upper-right alley between counter and board
    // so the merge board can expand edge-to-edge (~95% screen width) for thumb comfort
    recycleBinWorldPos.set(halfW - 0.55, 0.0, BOARD_Z_OFFSET - halfH - 0.72);
    recycleBinGroup.scale.setScalar(0.86);
  } else {
    recycleBinWorldPos.set(halfW + 0.68, 0.0, BOARD_Z_OFFSET + halfH - 0.52);
    recycleBinGroup.scale.setScalar(1.0);
  }
  recycleBinGroup.position.copy(recycleBinWorldPos);
}

export function rebuildBoardFrame(params: {
  boardFrameGroup: THREE.Group;
  boardGroup: THREE.Group;
  cellVisuals: Map<string, CellVisualState>;
  rows: number;
  cols: number;
  starterId: StarterId;
  currentBoard: BoardCell[][];
}): void {
  const {
    boardFrameGroup,
    boardGroup,
    cellVisuals,
    rows,
    cols,
    starterId,
    currentBoard,
  } = params;

  clearAndDisposeGroup(boardFrameGroup);
  cellVisuals.clear();
  clearAndDisposeGroup(boardGroup);

  const colors = getStarterTrayColors(starterId);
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
  const skinKey = STARTERS_BY_ID[starterId]?.boardSkinId ?? 'skin_boba_king';
  const cellSkinKey = `${skinKey}_cell`;

  const startX = -((cols - 1) * CELL_STEP) / 2;
  const startZ = BOARD_Z_OFFSET - ((rows - 1) * CELL_STEP) / 2;

  const tileTrayGeo = new THREE.BoxGeometry(CELL_STEP + 0.24, 0.2, CELL_STEP + 0.24);
  const tileTrimGeo = new THREE.BoxGeometry(CELL_STEP + 0.32, 0.07, CELL_STEP + 0.32);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = currentBoard[r]?.[c];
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
          boardFrameGroup.add(prop);
        }
        continue;
      }

      // Per-cell beveled wooden tray segment so VOID corners form real cutouts
      const traySeg = new THREE.Mesh(tileTrayGeo, frameMat);
      traySeg.position.set(x, 0.1, z);
      traySeg.castShadow = true;
      traySeg.receiveShadow = true;
      boardFrameGroup.add(traySeg);

      const trimSeg = new THREE.Mesh(tileTrimGeo, trimMat);
      trimSeg.position.set(x, 0.035, z);
      trimSeg.receiveShadow = true;
      boardFrameGroup.add(trimSeg);

      // Brass corner rivets on outer corners
      if ((r === 0 || r === rows - 1) && (c === 0 || c === cols - 1)) {
        const rivet = new THREE.Mesh(rivetGeo, rivetMat);
        rivet.position.set(
          x + (c === 0 ? -0.44 : 0.44),
          0.22,
          z + (r === 0 ? -0.44 : 0.44)
        );
        boardFrameGroup.add(rivet);
      }

      const cellGroup = new THREE.Group();
      cellGroup.position.set(x, 0.21, z);
      boardGroup.add(cellGroup);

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

      cellVisuals.set(`${r},${c}`, {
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
}

export function rebuildJokerShelf(params: {
  jokerShelfGroup: THREE.Group;
  maxJokerSlots: number;
}): JokerSlotVisualState[] {
  const { jokerShelfGroup, maxJokerSlots } = params;
  clearAndDisposeGroup(jokerShelfGroup);
  const jokerSlotVisuals: JokerSlotVisualState[] = [];

  // Place 5 Joker coaster slots directly on the tea stall counter surface (no separate shelf!)
  const counterTopY = 0.965;
  const counterSlotZ = -3.72;
  const slotCount = 5;
  const slotStep = 0.93;
  const startX = -0.25;

  for (let i = 0; i < slotCount; i++) {
    const sx = startX + i * slotStep;
    const isLocked = i >= maxJokerSlots;

    const coasterRim = new THREE.Mesh(
      new THREE.BoxGeometry(0.78, 0.026, 0.62),
      new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.85 })
    );
    coasterRim.position.set(sx, counterTopY, counterSlotZ);
    coasterRim.receiveShadow = true;
    jokerShelfGroup.add(coasterRim);

    const slotMat = new THREE.MeshStandardMaterial({
      color: isLocked ? 0x8b6e55 : 0xc69460,
      roughness: 0.78,
    });
    const slotMesh = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.032, 0.54), slotMat);
    slotMesh.position.set(sx, counterTopY + 0.012, counterSlotZ);
    slotMesh.receiveShadow = true;
    slotMesh.userData = { jokerIndex: i };
    jokerShelfGroup.add(slotMesh);

    if (isLocked) {
      const lockFig = createDieCutPapercraftMesh({
        assetKey: 'ui_lock',
        width: 0.42,
        height: 0.42,
        tiltX: -0.28,
      });
      lockFig.position.set(sx, counterTopY + 0.03, counterSlotZ);
      jokerShelfGroup.add(lockFig);
    }

    jokerSlotVisuals.push({
      slotMesh,
      figGroup: null,
      worldPos: new THREE.Vector3(sx, counterTopY + 0.52, counterSlotZ),
      jokerId: null,
    });
  }

  return jokerSlotVisuals;
}
