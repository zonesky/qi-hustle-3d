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
  viewportWidth: number;
  currentBoard?: BoardCell[][];
  recycleBinGroup: THREE.Group;
  recycleBinWorldPos: THREE.Vector3;
}): void {
  const { cols, rows, isPortraitLayout, viewportWidth, currentBoard, recycleBinGroup, recycleBinWorldPos } = params;
  const halfW = (cols * CELL_STEP) / 2;
  const halfH = (rows * CELL_STEP) / 2;
  const bottomRightVoid = currentBoard?.[rows - 1]?.[cols - 1]?.terrain === 'VOID';

  // Fixed anchor: recycle bin is outside bottom-right on desktop (>=16px gap from board frame);
  // slides to mid-right on very narrow tablet (<960px) if needed; tucks into bottom-right VOID on mobile portrait.
  if (isPortraitLayout) {
    if (bottomRightVoid) {
      recycleBinWorldPos.set(halfW - 0.34, 0.0, BOARD_Z_OFFSET + halfH - 0.40);
    } else {
      recycleBinWorldPos.set(halfW - 0.34, 0.0, BOARD_Z_OFFSET + halfH + 0.44);
    }
    recycleBinGroup.scale.setScalar(0.78);
  } else if (viewportWidth < 960) {
    recycleBinWorldPos.set(halfW + 0.90, 0.0, BOARD_Z_OFFSET + 0.35);
    recycleBinGroup.scale.setScalar(0.82);
  } else {
    recycleBinWorldPos.set(halfW + 0.92, 0.0, BOARD_Z_OFFSET + halfH - 0.48);
    recycleBinGroup.scale.setScalar(0.90);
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
  loadAssetTexture('tex_hinoki_carved_wood', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1.5, 1.5);
    frameMat.map = tex;
    // Keep default hinoki warm natural grain; tint subtly for alternate starter themes
    if (starterId === 'starter_boba_king') {
      frameMat.color.setHex(0xfff5e6);
    } else {
      frameMat.color.setHex(colors.frame).lerp(new THREE.Color(0xffffff), 0.35);
    }
    frameMat.needsUpdate = true;
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x3e2a1c,
    roughness: 0.84,
  });
  const rivetGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.06, 12);
  const rivetMat = new THREE.MeshStandardMaterial({
    color: 0xd9a84e,
    roughness: 0.34,
    metalness: 0.72,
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
        // Crisp VOID cutout: tabletop shows through cleanly (no corner ornaments)
        continue;
      }

      // Per-cell beveled wooden tray segment with raised 3D recessed walls
      const traySeg = new THREE.Mesh(tileTrayGeo, frameMat);
      traySeg.position.set(x, 0.1, z);
      traySeg.castShadow = true;
      traySeg.receiveShadow = true;
      boardFrameGroup.add(traySeg);

      const trimSeg = new THREE.Mesh(tileTrimGeo, trimMat);
      trimSeg.position.set(x, 0.035, z);
      trimSeg.receiveShadow = true;
      boardFrameGroup.add(trimSeg);

      // 3D recessed wooden compartment rim walls around each cell
      const rimThickness = 0.055;
      const rimHeight = 0.048;
      const rimY = 0.224;
      const rimSpan = CELL_SIZE + rimThickness;
      const rimHorizGeo = new THREE.BoxGeometry(rimSpan, rimHeight, rimThickness);
      const rimVertGeo = new THREE.BoxGeometry(rimThickness, rimHeight, CELL_SIZE - rimThickness);
      const halfRim = CELL_SIZE / 2;

      const rimN = new THREE.Mesh(rimHorizGeo, frameMat);
      rimN.position.set(x, rimY, z - halfRim);
      rimN.castShadow = true;
      rimN.receiveShadow = true;
      boardFrameGroup.add(rimN);

      const rimS = new THREE.Mesh(rimHorizGeo, frameMat);
      rimS.position.set(x, rimY, z + halfRim);
      rimS.receiveShadow = true;
      boardFrameGroup.add(rimS);

      const rimW = new THREE.Mesh(rimVertGeo, frameMat);
      rimW.position.set(x - halfRim, rimY, z);
      rimW.castShadow = true;
      rimW.receiveShadow = true;
      boardFrameGroup.add(rimW);

      const rimE = new THREE.Mesh(rimVertGeo, frameMat);
      rimE.position.set(x + halfRim, rimY, z);
      rimE.receiveShadow = true;
      boardFrameGroup.add(rimE);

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
        roughness: 0.78,
        metalness: 0.02,
      });
      loadAssetTexture(cellSkinKey, (tex) => {
        slotMat.map = tex;
        slotMat.color.setHex(0xfff8ee);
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
        iceWarningRing: null,
        highlightPad,
        highlightRing,
        bouncePhase: 0,
        iceCountdown: null,
        iceSpreadGrowPhase: 0,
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
  rows: number;
  starterId: StarterId;
}): JokerSlotVisualState[] {
  const { jokerShelfGroup, maxJokerSlots, rows, starterId } = params;
  clearAndDisposeGroup(jokerShelfGroup);
  const jokerSlotVisuals: JokerSlotVisualState[] = [];

  // Fixed anchor: 3D recessed wooden Joker rack mounted directly along the upper edge of the merge board (gap <= 10px)
  const colors = getStarterTrayColors(starterId);
  const boardTopZ = BOARD_Z_OFFSET - (rows * CELL_STEP) / 2;
  const shelfZ = boardTopZ - 0.48;
  const slotCount = 5;
  const slotStep = 0.88;
  const slotW = 0.74;
  const slotD = 0.58;
  const totalWidth = slotCount * slotStep + 0.24;
  const startX = -((slotCount - 1) * slotStep) / 2;

  const woodFrameMat = new THREE.MeshStandardMaterial({
    color: colors.frame,
    roughness: 0.74,
    metalness: 0.05,
  });
  loadAssetTexture('tex_joker_rack_wood', (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2.5, 1);
    woodFrameMat.map = tex;
    woodFrameMat.color.setHex(0xfff0dc);
    woodFrameMat.needsUpdate = true;
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x3b2618,
    roughness: 0.84,
  });
  const brassRimMat = new THREE.MeshStandardMaterial({
    color: 0xc9963b,
    roughness: 0.42,
    metalness: 0.55,
  });

  // 3D wooden rack base plinth + dark trim
  const basePlinth = new THREE.Mesh(
    new THREE.BoxGeometry(totalWidth, 0.16, slotD + 0.24),
    woodFrameMat
  );
  basePlinth.position.set(0, 0.08, shelfZ);
  basePlinth.castShadow = true;
  basePlinth.receiveShadow = true;
  jokerShelfGroup.add(basePlinth);

  const baseTrim = new THREE.Mesh(
    new THREE.BoxGeometry(totalWidth + 0.08, 0.05, slotD + 0.30),
    darkTrimMat
  );
  baseTrim.position.set(0, 0.025, shelfZ);
  baseTrim.receiveShadow = true;
  jokerShelfGroup.add(baseTrim);

  // Raised back & front wooden lips to form true 3D recessed wells
  const lipHeight = 0.08;
  const lipY = 0.16 + lipHeight / 2;
  const backLip = new THREE.Mesh(
    new THREE.BoxGeometry(totalWidth, lipHeight, 0.08),
    woodFrameMat
  );
  backLip.position.set(0, lipY, shelfZ - slotD / 2 - 0.06);
  backLip.castShadow = true;
  jokerShelfGroup.add(backLip);

  const frontLip = new THREE.Mesh(
    new THREE.BoxGeometry(totalWidth, lipHeight * 0.85, 0.07),
    woodFrameMat
  );
  frontLip.position.set(0, 0.16 + (lipHeight * 0.85) / 2, shelfZ + slotD / 2 + 0.055);
  frontLip.receiveShadow = true;
  jokerShelfGroup.add(frontLip);

  // Vertical wooden dividers separating the 5 recessed slots
  for (let d = 0; d <= slotCount; d++) {
    const dx = -((slotCount * slotStep) / 2) + d * slotStep;
    const divider = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, lipHeight, slotD + 0.12),
      woodFrameMat
    );
    divider.position.set(dx, lipY, shelfZ);
    divider.castShadow = true;
    divider.receiveShadow = true;
    jokerShelfGroup.add(divider);
  }

  for (let i = 0; i < slotCount; i++) {
    const sx = startX + i * slotStep;
    const isLocked = i >= maxJokerSlots;

    // Recessed darker mahogany-wood floor inside each compartment
    const slotMat = new THREE.MeshStandardMaterial({
      color: isLocked ? 0x5c4330 : 0x7e5432,
      roughness: 0.82,
    });
    loadAssetTexture('tex_joker_rack_wood', (tex) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      slotMat.map = tex;
      slotMat.color.setHex(isLocked ? 0x705848 : 0xc49c74);
      slotMat.needsUpdate = true;
    });
    const slotMesh = new THREE.Mesh(new THREE.BoxGeometry(slotW, 0.03, slotD), slotMat);
    slotMesh.position.set(sx, 0.165, shelfZ);
    slotMesh.receiveShadow = true;
    slotMesh.userData = { jokerIndex: i };
    jokerShelfGroup.add(slotMesh);

    // Antique brass / dark-shadow inner rim frame for handcrafted treasure shelf depth
    const grooveRim = new THREE.Mesh(
      new THREE.BoxGeometry(slotW + 0.035, 0.018, slotD + 0.035),
      isLocked ? darkTrimMat : brassRimMat
    );
    grooveRim.position.set(sx, 0.156, shelfZ);
    jokerShelfGroup.add(grooveRim);

    if (isLocked) {
      const lockFig = createDieCutPapercraftMesh({
        assetKey: 'ui_lock',
        width: 0.38,
        height: 0.38,
        tiltX: -0.28,
      });
      lockFig.position.set(sx, 0.19, shelfZ);
      jokerShelfGroup.add(lockFig);
    }

    jokerSlotVisuals.push({
      slotMesh,
      figGroup: null,
      worldPos: new THREE.Vector3(sx, 0.68, shelfZ),
      jokerId: null,
    });
  }

  return jokerSlotVisuals;
}
