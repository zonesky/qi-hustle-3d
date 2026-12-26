import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STARTERS_BY_ID } from '../../data';
import type { BoardCell, StarterId } from '../../types/board';
import type { DisposalRegistry } from '../core/disposalRegistry';
import {
  clearAndDisposeGroup,
  createDieCutPapercraftMesh,
  createRectContactAOTexture,
  loadAssetTexture,
} from '../papercraftFactory';
import { MATERIAL_PBR_TIERS } from './lightingRig';
import { applyMiniatureCraftShader } from './glbPropLoader';
import {
  BOARD_Z_OFFSET,
  CELL_SIZE,
  CELL_STEP,
  getStarterTrayColors,
  type CellVisualState,
  type JokerSlotVisualState,
} from './types';

function mergeAndDisposeGeometries(
  geometries: THREE.BufferGeometry[]
): THREE.BufferGeometry | null {
  if (geometries.length === 0) return null;
  try {
    return mergeGeometries(geometries, false);
  } finally {
    for (const g of geometries) {
      g.dispose();
    }
  }
}

/**
 * Links a highlight overlay material's `opacity` directly to `mesh.visible` so inactive
 * board highlight pads & rings submit 0 WebGL draw calls at steady state while staying
 * 100% compatible with callers that only mutate `mat.opacity`.
 */
function bindOpacityToVisibility(
  mat: THREE.MeshBasicMaterial,
  mesh: THREE.Mesh
): void {
  let currentOpacity = mat.opacity;
  mesh.visible = currentOpacity > 0.001;
  Object.defineProperty(mat, 'opacity', {
    configurable: true,
    enumerable: true,
    get() {
      return currentOpacity;
    },
    set(val: number) {
      currentOpacity = Number(val) || 0;
      mesh.visible = currentOpacity > 0.001;
    },
  });
}

export function positionSideProps(params: {
  cols: number;
  rows: number;
  isPortraitLayout: boolean;
  viewportWidth: number;
  currentBoard?: BoardCell[][];
  recycleBinGroup: THREE.Group;
  recycleBinWorldPos: THREE.Vector3;
}): void {
  const {
    cols,
    rows,
    isPortraitLayout,
    viewportWidth,
    currentBoard,
    recycleBinGroup,
    recycleBinWorldPos,
  } = params;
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
  disposals?: DisposalRegistry;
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
    roughness: MATERIAL_PBR_TIERS.matteWood.roughness - 0.06,
    metalness: MATERIAL_PBR_TIERS.matteWood.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity,
  });
  applyMiniatureCraftShader(frameMat);
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x5c3b24,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity * 0.9,
  });
  applyMiniatureCraftShader(trimMat);
  const rivetMat = new THREE.MeshStandardMaterial({
    color: 0xe6b450,
    roughness: MATERIAL_PBR_TIERS.antiqueBrass.roughness,
    metalness: MATERIAL_PBR_TIERS.antiqueBrass.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.antiqueBrass.envMapIntensity,
  });
  applyMiniatureCraftShader(rivetMat);
  const slotVisualMat = new THREE.MeshStandardMaterial({
    color: 0xf4e6ce,
    roughness: MATERIAL_PBR_TIERS.mattePaper.roughness - 0.04,
    metalness: 0.0,
    envMapIntensity: MATERIAL_PBR_TIERS.mattePaper.envMapIntensity,
  });
  applyMiniatureCraftShader(slotVisualMat);

  // Starter skin cell texture
  const skinKey = STARTERS_BY_ID[starterId]?.boardSkinId ?? 'skin_boba_king';
  const cellSkinKey = `${skinKey}_cell`;

  const startX = -((cols - 1) * CELL_STEP) / 2;
  const startZ = BOARD_Z_OFFSET - ((rows - 1) * CELL_STEP) / 2;

  const rimThickness = 0.055;
  const rimHeight = 0.048;
  const rimY = 0.224;
  const rimSpan = CELL_SIZE + rimThickness;
  const halfRim = CELL_SIZE / 2;

  const woodParts: THREE.BufferGeometry[] = [];
  const trimParts: THREE.BufferGeometry[] = [];
  const rivetParts: THREE.BufferGeometry[] = [];
  const slotVisualParts: THREE.BufferGeometry[] = [];

  // Shared per-rebuild hit-proxy & highlight geometries (disposed cleanly with boardGroup)
  // Full CELL_STEP footprint eliminates dead gaps on thin wooden divider rims during drag/click picking.
  const slotHitGeo = new THREE.BoxGeometry(CELL_STEP, 0.04, CELL_STEP);
  const slotHitMat = new THREE.MeshBasicMaterial({ visible: false });
  const sharedPadGeo = new THREE.PlaneGeometry(CELL_SIZE * 0.92, CELL_SIZE * 0.92);
  const sharedRingGeo = new THREE.RingGeometry(0.45, 0.56, 4);
  sharedRingGeo.rotateZ(Math.PI / 4);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let activeCellCount = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = currentBoard[r]?.[c];
      const x = startX + c * CELL_STEP;
      const z = startZ + r * CELL_STEP;

      if (!cell || cell.terrain === 'VOID') {
        // Crisp VOID cutout: tabletop shows through cleanly (no corner ornaments)
        continue;
      }

      activeCellCount += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;

      // Per-cell beveled wooden tray segment + 4 raised recessed compartment rim walls
      const traySeg = new THREE.BoxGeometry(CELL_STEP + 0.24, 0.2, CELL_STEP + 0.24);
      traySeg.translate(x, 0.1, z);
      woodParts.push(traySeg);

      const trimSeg = new THREE.BoxGeometry(CELL_STEP + 0.32, 0.07, CELL_STEP + 0.32);
      trimSeg.translate(x, 0.035, z);
      trimParts.push(trimSeg);

      const rimN = new THREE.BoxGeometry(rimSpan, rimHeight, rimThickness);
      rimN.translate(x, rimY, z - halfRim);
      woodParts.push(rimN);

      const rimS = new THREE.BoxGeometry(rimSpan, rimHeight, rimThickness);
      rimS.translate(x, rimY, z + halfRim);
      woodParts.push(rimS);

      const rimW = new THREE.BoxGeometry(rimThickness, rimHeight, CELL_SIZE - rimThickness);
      rimW.translate(x - halfRim, rimY, z);
      woodParts.push(rimW);

      const rimE = new THREE.BoxGeometry(rimThickness, rimHeight, CELL_SIZE - rimThickness);
      rimE.translate(x + halfRim, rimY, z);
      woodParts.push(rimE);

      // Visual cell surface slab (merged into a single 1-draw-call mesh below)
      const slotTop = new THREE.BoxGeometry(CELL_SIZE, 0.04, CELL_SIZE);
      slotTop.translate(x, 0.21, z);
      slotVisualParts.push(slotTop);

      // Brass corner rivets on outer corners
      if ((r === 0 || r === rows - 1) && (c === 0 || c === cols - 1)) {
        const rivet = new THREE.CylinderGeometry(0.055, 0.055, 0.06, 12);
        rivet.translate(
          x + (c === 0 ? -0.44 : 0.44),
          0.22,
          z + (r === 0 ? -0.44 : 0.44)
        );
        rivetParts.push(rivet);
      }

      const cellGroup = new THREE.Group();
      cellGroup.position.set(x, 0.21, z);
      boardGroup.add(cellGroup);

      // Invisible raycast proxy preserves exact per-cell pointer hit-testing with 0 draw calls
      const slotMesh = new THREE.Mesh(slotHitGeo, slotHitMat);
      slotMesh.visible = false;
      slotMesh.userData = { cellCoord: { row: r, col: c } };
      cellGroup.add(slotMesh);

      // Glowing target pad + crisp square border frame (auto-culled when opacity === 0)
      const padMat = new THREE.MeshBasicMaterial({
        color: 0xffe047,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const highlightPad = new THREE.Mesh(sharedPadGeo, padMat);
      highlightPad.rotation.x = -Math.PI / 2;
      highlightPad.position.y = 0.025;
      bindOpacityToVisibility(padMat, highlightPad);
      cellGroup.add(highlightPad);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffb800,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const highlightRing = new THREE.Mesh(sharedRingGeo, ringMat);
      highlightRing.rotation.x = -Math.PI / 2;
      highlightRing.position.y = 0.028;
      bindOpacityToVisibility(ringMat, highlightRing);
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

  // If no cells were active (defensive), dispose unused shared resources immediately
  if (activeCellCount === 0) {
    frameMat.dispose();
    trimMat.dispose();
    rivetMat.dispose();
    slotVisualMat.dispose();
    slotHitGeo.dispose();
    slotHitMat.dispose();
    sharedPadGeo.dispose();
    sharedRingGeo.dispose();
    return;
  }

  // 1. Single merged wooden board frame + recessed cell rims (replaces up to 180 individual meshes!)
  const mergedWoodGeo = mergeAndDisposeGeometries(woodParts);
  if (mergedWoodGeo) {
    const woodMesh = new THREE.Mesh(mergedWoodGeo, frameMat);
    woodMesh.name = 'board_frame_wood_merged';
    woodMesh.castShadow = true;
    woodMesh.receiveShadow = true;
    boardFrameGroup.add(woodMesh);

    loadAssetTexture('tex_hinoki_carved_wood', (tex) => {
      if (woodMesh.userData.__disposed) return;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1.5, 1.5);
      frameMat.map = tex;
      if (starterId === 'starter_boba_king') {
        frameMat.color.setHex(0xfff5e6);
      } else {
        frameMat.color.setHex(colors.frame).lerp(new THREE.Color(0xffffff), 0.35);
      }
      frameMat.needsUpdate = true;
    });
  } else {
    frameMat.dispose();
  }

  // 2. Single merged dark base trim (replaces up to 36 meshes)
  const mergedTrimGeo = mergeAndDisposeGeometries(trimParts);
  if (mergedTrimGeo) {
    const trimMesh = new THREE.Mesh(mergedTrimGeo, trimMat);
    trimMesh.name = 'board_frame_trim_merged';
    trimMesh.receiveShadow = true;
    boardFrameGroup.add(trimMesh);
  } else {
    trimMat.dispose();
  }

  // 3. Single merged antique brass corner rivets
  const mergedRivetGeo = mergeAndDisposeGeometries(rivetParts);
  if (mergedRivetGeo) {
    const rivetMesh = new THREE.Mesh(mergedRivetGeo, rivetMat);
    rivetMesh.name = 'board_frame_rivets_merged';
    boardFrameGroup.add(rivetMesh);
  } else {
    rivetMat.dispose();
  }

  // 4. Single merged visual cell slot surface (replaces up to 36 meshes!)
  const mergedSlotsGeo = mergeAndDisposeGeometries(slotVisualParts);
  if (mergedSlotsGeo) {
    const slotsMesh = new THREE.Mesh(mergedSlotsGeo, slotVisualMat);
    slotsMesh.name = 'board_cells_surface_merged';
    slotsMesh.receiveShadow = true;
    boardFrameGroup.add(slotsMesh);

    loadAssetTexture(cellSkinKey, (tex) => {
      if (slotsMesh.userData.__disposed) return;
      slotVisualMat.map = tex;
      slotVisualMat.color.setHex(0xfff8ee);
      slotVisualMat.needsUpdate = true;
    });
  } else {
    slotVisualMat.dispose();
  }

  // 5. Soft radial/rounded-rect Contact AO grounding shadow under the stepped merge board
  const spanW = maxX - minX + CELL_STEP + 0.32;
  const spanD = maxZ - minZ + CELL_STEP + 0.32;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;

  const boardAoGeo = new THREE.PlaneGeometry(spanW + 0.88, spanD + 0.86);
  const boardAoMat = new THREE.MeshBasicMaterial({
    map: createRectContactAOTexture(),
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const boardAoMesh = new THREE.Mesh(boardAoGeo, boardAoMat);
  boardAoMesh.name = 'board_contact_ao';
  boardAoMesh.rotation.x = -Math.PI / 2;
  boardAoMesh.position.set(centerX, 0.008, centerZ + 0.06);
  boardFrameGroup.add(boardAoMesh);
}

export function rebuildJokerShelf(params: {
  jokerShelfGroup: THREE.Group;
  maxJokerSlots: number;
  rows: number;
  starterId: StarterId;
  disposals?: DisposalRegistry;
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
    roughness: MATERIAL_PBR_TIERS.matteWood.roughness - 0.06,
    metalness: MATERIAL_PBR_TIERS.matteWood.metalness + 0.02,
    envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity,
  });
  applyMiniatureCraftShader(woodFrameMat);
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x563722,
    roughness: 0.80,
    metalness: 0.02,
    envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity * 0.9,
  });
  applyMiniatureCraftShader(darkTrimMat);
  const brassRimMat = new THREE.MeshStandardMaterial({
    color: 0xdca746,
    roughness: MATERIAL_PBR_TIERS.antiqueBrass.roughness + 0.04,
    metalness: MATERIAL_PBR_TIERS.antiqueBrass.metalness - 0.12,
    envMapIntensity: MATERIAL_PBR_TIERS.antiqueBrass.envMapIntensity,
  });
  applyMiniatureCraftShader(brassRimMat);

  // Merge wooden plinth, front/back lips, and all 6 vertical slot dividers into 1 static mesh
  const woodParts: THREE.BufferGeometry[] = [];
  const basePlinthGeo = new THREE.BoxGeometry(totalWidth, 0.16, slotD + 0.24);
  basePlinthGeo.translate(0, 0.08, shelfZ);
  woodParts.push(basePlinthGeo);

  const lipHeight = 0.08;
  const lipY = 0.16 + lipHeight / 2;
  const backLipGeo = new THREE.BoxGeometry(totalWidth, lipHeight, 0.08);
  backLipGeo.translate(0, lipY, shelfZ - slotD / 2 - 0.06);
  woodParts.push(backLipGeo);

  const frontLipGeo = new THREE.BoxGeometry(totalWidth, lipHeight * 0.85, 0.07);
  frontLipGeo.translate(0, 0.16 + (lipHeight * 0.85) / 2, shelfZ + slotD / 2 + 0.055);
  woodParts.push(frontLipGeo);

  for (let d = 0; d <= slotCount; d++) {
    const dx = -((slotCount * slotStep) / 2) + d * slotStep;
    const dividerGeo = new THREE.BoxGeometry(0.08, lipHeight, slotD + 0.12);
    dividerGeo.translate(dx, lipY, shelfZ);
    woodParts.push(dividerGeo);
  }

  const mergedWoodGeo = mergeAndDisposeGeometries(woodParts);
  if (mergedWoodGeo) {
    const woodMesh = new THREE.Mesh(mergedWoodGeo, woodFrameMat);
    woodMesh.name = 'joker_shelf_wood_merged';
    woodMesh.castShadow = true;
    woodMesh.receiveShadow = true;
    jokerShelfGroup.add(woodMesh);

    loadAssetTexture('tex_joker_rack_wood', (tex) => {
      if (woodMesh.userData.__disposed) return;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2.5, 1);
      woodFrameMat.map = tex;
      woodFrameMat.color.setHex(0xfff0dc);
      woodFrameMat.needsUpdate = true;
    });
  } else {
    woodFrameMat.dispose();
  }

  // Merge base trim + locked slot grooves (dark trim) & unlocked slot grooves (antique brass)
  const darkTrimParts: THREE.BufferGeometry[] = [];
  const baseTrimGeo = new THREE.BoxGeometry(totalWidth + 0.08, 0.05, slotD + 0.30);
  baseTrimGeo.translate(0, 0.025, shelfZ);
  darkTrimParts.push(baseTrimGeo);

  const brassRimParts: THREE.BufferGeometry[] = [];
  const unlockedSlotParts: THREE.BufferGeometry[] = [];
  const lockedSlotParts: THREE.BufferGeometry[] = [];

  const slotHitGeo = new THREE.BoxGeometry(slotW, 0.03, slotD);
  const slotHitMat = new THREE.MeshBasicMaterial({ visible: false });

  for (let i = 0; i < slotCount; i++) {
    const sx = startX + i * slotStep;
    const isLocked = i >= maxJokerSlots;

    const slotFloorGeo = new THREE.BoxGeometry(slotW, 0.03, slotD);
    slotFloorGeo.translate(sx, 0.165, shelfZ);
    if (isLocked) {
      lockedSlotParts.push(slotFloorGeo);
    } else {
      unlockedSlotParts.push(slotFloorGeo);
    }

    const grooveGeo = new THREE.BoxGeometry(slotW + 0.035, 0.018, slotD + 0.035);
    grooveGeo.translate(sx, 0.156, shelfZ);
    if (isLocked) {
      darkTrimParts.push(grooveGeo);
    } else {
      brassRimParts.push(grooveGeo);
    }

    // Invisible raycast proxy preserves exact per-slot hit testing & figurine anchor position
    const slotMesh = new THREE.Mesh(slotHitGeo, slotHitMat);
    slotMesh.position.set(sx, 0.165, shelfZ);
    slotMesh.visible = false;
    slotMesh.userData = { jokerIndex: i };
    jokerShelfGroup.add(slotMesh);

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

  const mergedDarkTrimGeo = mergeAndDisposeGeometries(darkTrimParts);
  if (mergedDarkTrimGeo) {
    const darkMesh = new THREE.Mesh(mergedDarkTrimGeo, darkTrimMat);
    darkMesh.name = 'joker_shelf_trim_merged';
    darkMesh.receiveShadow = true;
    jokerShelfGroup.add(darkMesh);
  } else {
    darkTrimMat.dispose();
  }

  const mergedBrassGeo = mergeAndDisposeGeometries(brassRimParts);
  if (mergedBrassGeo) {
    const brassMesh = new THREE.Mesh(mergedBrassGeo, brassRimMat);
    brassMesh.name = 'joker_shelf_brass_merged';
    jokerShelfGroup.add(brassMesh);
  } else {
    brassRimMat.dispose();
  }

  const mergedUnlockedSlotsGeo = mergeAndDisposeGeometries(unlockedSlotParts);
  if (mergedUnlockedSlotsGeo) {
    const unlockedSlotMat = new THREE.MeshStandardMaterial({
      color: 0x7e5432,
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity,
    });
    const unlockedSlotsMesh = new THREE.Mesh(mergedUnlockedSlotsGeo, unlockedSlotMat);
    unlockedSlotsMesh.name = 'joker_shelf_slots_unlocked';
    unlockedSlotsMesh.receiveShadow = true;
    jokerShelfGroup.add(unlockedSlotsMesh);

    loadAssetTexture('tex_joker_rack_wood', (tex) => {
      if (unlockedSlotsMesh.userData.__disposed) return;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      unlockedSlotMat.map = tex;
      unlockedSlotMat.color.setHex(0xc49c74);
      unlockedSlotMat.needsUpdate = true;
    });
  }

  const mergedLockedSlotsGeo = mergeAndDisposeGeometries(lockedSlotParts);
  if (mergedLockedSlotsGeo) {
    const lockedSlotMat = new THREE.MeshStandardMaterial({
      color: 0x5c4330,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity * 0.75,
    });
    const lockedSlotsMesh = new THREE.Mesh(mergedLockedSlotsGeo, lockedSlotMat);
    lockedSlotsMesh.name = 'joker_shelf_slots_locked';
    lockedSlotsMesh.receiveShadow = true;
    jokerShelfGroup.add(lockedSlotsMesh);

    loadAssetTexture('tex_joker_rack_wood', (tex) => {
      if (lockedSlotsMesh.userData.__disposed) return;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      lockedSlotMat.map = tex;
      lockedSlotMat.color.setHex(0x705848);
      lockedSlotMat.needsUpdate = true;
    });
  }

  // Soft Contact AO shadow plane grounding the joker rack directly on the stone courtyard
  const shelfAoGeo = new THREE.PlaneGeometry(totalWidth + 0.62, slotD + 0.68);
  const shelfAoMat = new THREE.MeshBasicMaterial({
    map: createRectContactAOTexture(),
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
  });
  const shelfAoMesh = new THREE.Mesh(shelfAoGeo, shelfAoMat);
  shelfAoMesh.name = 'joker_shelf_contact_ao';
  shelfAoMesh.rotation.x = -Math.PI / 2;
  shelfAoMesh.position.set(0, 0.007, shelfZ + 0.04);
  jokerShelfGroup.add(shelfAoMesh);

  return jokerSlotVisuals;
}
