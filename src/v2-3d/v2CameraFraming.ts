import * as THREE from 'three';
import { BOARD_Z_OFFSET, CELL_STEP } from '../scene/diorama/types';
import { STAGE_METRICS } from '../scene/diorama/stageBuilder';

export type V2LayoutMode = 'portrait' | 'landscape-compact' | 'desktop';

export interface V2SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface V2ScreenRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface V2FramingResult {
  layoutMode: V2LayoutMode;
  showFullDioramaArchitecture: boolean;
  safeRect: V2ScreenRect;
  boardScreenRect: V2ScreenRect;
  boardScale: number;
  baseCamPos: THREE.Vector3;
  baseCamLookAt: THREE.Vector3;
  fov: number;
  pitchDeg: number;
}

/**
 * 等比縮放係數 s = 5 / N：
 * 5×5 -> 1.000；6×6 -> 0.8333，維持石板桌面內固定外框不裁切且不撞上茶舖台階。
 */
export function getV2BoardScale(boardSize: number): number {
  return 5 / Math.max(1, boardSize);
}

/**
 * rebuildBoardFrame 以 BOARD_Z_OFFSET 為中心建立格子；
 * 對外層 boardRootGroup 套用 uniform scale s 時，需補償 Z 偏移 BOARD_Z_OFFSET * (1 - s)，
 * 使縮放後的棋盤中心仍精準對齊世界座標 (0, 0, BOARD_Z_OFFSET)。
 */
export function getV2BoardRootZOffset(boardSize: number): number {
  const s = getV2BoardScale(boardSize);
  return BOARD_Z_OFFSET * (1 - s);
}

/**
 * 格子中心在 boardRootGroup 區域座標系中的位置（與 rebuildBoardFrame 完全對齊）。
 */
export function getCellLocalPos(
  row: number,
  col: number,
  rows: number,
  cols: number,
  y = 0.24,
): THREE.Vector3 {
  const startX = -((cols - 1) * CELL_STEP) / 2;
  const startZ = BOARD_Z_OFFSET - ((rows - 1) * CELL_STEP) / 2;
  return new THREE.Vector3(startX + col * CELL_STEP, y, startZ + row * CELL_STEP);
}

/**
 * 格子中心在世界座標系中的位置（已套用 s = 5 / N 縮放與原點補償）。
 */
export function getCellWorldPos(
  row: number,
  col: number,
  rows: number,
  cols: number,
  localY = 0.24,
): THREE.Vector3 {
  const s = getV2BoardScale(Math.max(rows, cols));
  const localX = (col - (cols - 1) / 2) * CELL_STEP;
  const localZ = (row - (rows - 1) / 2) * CELL_STEP;
  return new THREE.Vector3(localX * s, localY * s, BOARD_Z_OFFSET + localZ * s);
}

export function detectV2LayoutMode(viewportWidth: number, viewportHeight: number): V2LayoutMode {
  const w = Math.max(1, viewportWidth);
  const h = Math.max(1, viewportHeight);
  const aspect = w / h;
  if (aspect < 0.80) return 'portrait';
  if (h <= 500) return 'landscape-compact';
  return 'desktop';
}

export function computeV2SafePlayfield(
  viewportWidth: number,
  viewportHeight: number,
  mode: V2LayoutMode,
  insets: V2SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 },
): V2ScreenRect {
  const w = Math.max(1, viewportWidth);
  const h = Math.max(1, viewportHeight);

  let left: number;
  let right: number;
  let top: number;
  let bottom: number;

  if (mode === 'portrait') {
    // 390×844 手機直屏：頂部雙列狀態/訂單帶 + 底部預覽與副手／出餐雙實體鍵帶
    left = insets.left + 10;
    right = w - insets.right - 10;
    top = insets.top + 150;
    bottom = h - insets.bottom - 142;
  } else if (mode === 'landscape-compact') {
    // 844×390 短高橫屏：左右雙欄 HUD，上下零橫條，棋盤獨享 100% 垂直高度
    const railW = Math.min(198, Math.max(172, Math.round(w * 0.23)));
    left = insets.left + railW + 8;
    right = w - insets.right - railW - 8;
    top = insets.top + 8;
    bottom = h - insets.bottom - 8;
  } else {
    // 桌機寬螢幕：保留茶舖遠景與屋簷，左右兩側留給精簡木牌與出餐面板
    const sideW = Math.min(282, Math.max(220, Math.round(w * 0.22)));
    left = insets.left + sideW + 10;
    right = w - insets.right - sideW - 10;
    top = insets.top + Math.max(92, Math.round(h * 0.22));
    bottom = h - insets.bottom - 16;
  }

  // 防呆夾限，確保安全盒永遠正面積
  const safeLeft = Math.max(4, Math.min(left, w - 120));
  const safeRight = Math.max(safeLeft + 112, Math.min(right, w - 4));
  const safeTop = Math.max(4, Math.min(top, h - 120));
  const safeBottom = Math.max(safeTop + 112, Math.min(bottom, h - 4));

  return {
    left: safeLeft,
    right: safeRight,
    top: safeTop,
    bottom: safeBottom,
    width: safeRight - safeLeft,
    height: safeBottom - safeTop,
  };
}

function getBoardWorldTestPoints(rows: number, cols: number): THREE.Vector3[] {
  const s = getV2BoardScale(Math.max(rows, cols));
  const halfColsSpan = ((cols - 1) * CELL_STEP) / 2;
  const halfRowsSpan = ((rows - 1) * CELL_STEP) / 2;
  const outerHalfCell = (CELL_STEP + 0.34) / 2;

  const leftX = -(halfColsSpan + outerHalfCell) * s;
  const rightX = (halfColsSpan + outerHalfCell) * s;
  const topZ = BOARD_Z_OFFSET - (halfRowsSpan + outerHalfCell) * s;
  const bottomZ = BOARD_Z_OFFSET + (halfRowsSpan + outerHalfCell) * s;
  const trayY = 0.22 * s;
  // 包含後排杯體頂部安全高度，避免斜視角下高階杯頂端超進頂部 HUD 區
  const cupCrownY = (0.24 + 0.66) * s;

  // 納入棋盤上緣 3 格法寶木架（slotCount = 3, totalWidth = 2.88, shelfZ = boardTopZ - 0.48）與立牌頂端
  const boardTopLocalZ = BOARD_Z_OFFSET - (rows * CELL_STEP) / 2;
  const shelfBackLocalZ = boardTopLocalZ - 0.48 - 0.42;
  const shelfHalfW = 1.48 * s;
  const shelfBackWorldZ = BOARD_Z_OFFSET + (shelfBackLocalZ - BOARD_Z_OFFSET) * s;
  const shelfCrownY = 0.96 * s;

  return [
    new THREE.Vector3(leftX, trayY, topZ),
    new THREE.Vector3(rightX, trayY, topZ),
    new THREE.Vector3(rightX, trayY, bottomZ),
    new THREE.Vector3(leftX, trayY, bottomZ),
    new THREE.Vector3(leftX, cupCrownY, topZ + outerHalfCell * 0.45 * s),
    new THREE.Vector3(rightX, cupCrownY, topZ + outerHalfCell * 0.45 * s),
    new THREE.Vector3(-shelfHalfW, trayY, shelfBackWorldZ),
    new THREE.Vector3(shelfHalfW, trayY, shelfBackWorldZ),
    new THREE.Vector3(-shelfHalfW, shelfCrownY, shelfBackWorldZ + 0.18 * s),
    new THREE.Vector3(shelfHalfW, shelfCrownY, shelfBackWorldZ + 0.18 * s),
  ];
}

export function measureBoardScreenRect(
  camera: THREE.PerspectiveCamera,
  rows: number,
  cols: number,
  viewportWidth: number,
  viewportHeight: number,
): V2ScreenRect {
  const w = Math.max(1, viewportWidth);
  const h = Math.max(1, viewportHeight);
  const pts = getBoardWorldTestPoints(rows, cols);
  const proj = new THREE.Vector3();

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const pt of pts) {
    proj.copy(pt).project(camera);
    const sx = (proj.x * 0.5 + 0.5) * w;
    const sy = (-proj.y * 0.5 + 0.5) * h;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }

  return {
    left: minX,
    right: maxX,
    top: minY,
    bottom: maxY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

/**
 * 安全盒鏡頭求解器：
 * 在直屏 (390×844)、短高橫屏 (844×390) 與桌機視口下，以二分法同步滿足寬高約束，
 * 確保 5×5 與 6×6 棋盤（含杯頂與爆炸高亮）100% 落在安全盒內且與 HUD 交集面積 === 0。
 */
export function solveV2CameraFraming(params: {
  camera: THREE.PerspectiveCamera;
  viewportWidth: number;
  viewportHeight: number;
  rows: number;
  cols: number;
  insets?: V2SafeAreaInsets;
  fog?: THREE.Fog | THREE.FogExp2 | null;
}): V2FramingResult {
  const { camera, rows, cols, fog } = params;
  const w = Math.max(1, params.viewportWidth);
  const h = Math.max(1, params.viewportHeight);
  const aspect = w / h;
  const layoutMode = detectV2LayoutMode(w, h);
  const showFullDioramaArchitecture = layoutMode === 'desktop';
  const safeRect = computeV2SafePlayfield(w, h, layoutMode, params.insets);
  const boardScale = getV2BoardScale(Math.max(rows, cols));

  const fov =
    layoutMode === 'portrait' ? 24.0 : layoutMode === 'landscape-compact' ? 26.0 : 30.5;
  let pitchDeg =
    layoutMode === 'portrait'
      ? 72.0
      : layoutMode === 'landscape-compact'
      ? 58.0
      : aspect > 1.82
      ? 33.5
      : 37.5;

  camera.aspect = aspect;
  camera.fov = fov;
  camera.updateProjectionMatrix();

  const lookY = layoutMode === 'desktop' ? 0.42 : 0.30;
  // 留 6px 內縮安全邊界，避免 1px 子像素抗鋸齒碰觸 HUD 邊緣
  const insetMargin = 6;
  const targetLeft = safeRect.left + insetMargin;
  const targetRight = safeRect.right - insetMargin;
  const targetTop = safeRect.top + insetMargin;
  const targetBottom = safeRect.bottom - insetMargin;
  const maxAllowedW = Math.max(80, targetRight - targetLeft);
  const maxAllowedH = Math.max(80, targetBottom - targetTop);
  const targetCenterX = (targetLeft + targetRight) * 0.5;
  const targetCenterY = (targetTop + targetBottom) * 0.5;

  const testPts = getBoardWorldTestPoints(rows, cols);
  const roofCheckPt = new THREE.Vector3(0, STAGE_METRICS.roofTopY, -4.45);
  const projTmp = new THREE.Vector3();

  const measureAt = (dist: number, lx: number, lz: number, pRad: number) => {
    camera.position.set(lx, lookY + dist * Math.sin(pRad), lz + dist * Math.cos(pRad));
    camera.lookAt(lx, lookY, lz);
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of testPts) {
      projTmp.copy(pt).project(camera);
      const sx = (projTmp.x * 0.5 + 0.5) * w;
      const sy = (-projTmp.y * 0.5 + 0.5) * h;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    return {
      left: minX,
      right: maxX,
      top: minY,
      bottom: maxY,
      width: maxX - minX,
      height: maxY - minY,
      centerX: (minX + maxX) * 0.5,
      centerY: (minY + maxY) * 0.5,
    };
  };

  const solveForPitch = (pDeg: number) => {
    const pRad = THREE.MathUtils.degToRad(pDeg);
    let distLo = 6.0;
    let distHi = 46.0;
    let bestDist = 14.0;
    let bestLookX = 0;
    let bestLookZ = BOARD_Z_OFFSET;

    for (let dIter = 0; dIter < 18; dIter++) {
      const midDist = (distLo + distHi) * 0.5;

      // 內層二分求解 lookZ，使投影中心對齊安全盒垂直中心（桌機則貼齊底部安全緣讓上方茶舖完整展示）
      let lzLo = -6.5;
      let lzHi = 6.5;
      let curLz = BOARD_Z_OFFSET;
      for (let zIter = 0; zIter < 14; zIter++) {
        curLz = (lzLo + lzHi) * 0.5;
        const m = measureAt(midDist, 0, curLz, pRad);
        if (layoutMode === 'desktop') {
          if (m.bottom > targetBottom) {
            lzLo = curLz;
          } else {
            lzHi = curLz;
          }
        } else {
          if (m.centerY > targetCenterY) {
            lzLo = curLz;
          } else {
            lzHi = curLz;
          }
        }
      }
      if (layoutMode === 'desktop') {
        // 桌機取上界 lzHi，保證 m.bottom <= targetBottom，避免 14 步二分尾差導致 6×6 誤判 fitsHeight=false 而大幅拉遠鏡頭
        curLz = lzHi;
      }

      // 內層二分求解 lookX（處理左右不對稱 safe-area insets）
      let lxLo = -3.5;
      let lxHi = 3.5;
      let curLx = 0;
      for (let xIter = 0; xIter < 12; xIter++) {
        curLx = (lxLo + lxHi) * 0.5;
        const m = measureAt(midDist, curLx, curLz, pRad);
        if (m.centerX > targetCenterX) {
          lxLo = curLx;
        } else {
          lxHi = curLx;
        }
      }

      const finalM = measureAt(midDist, curLx, curLz, pRad);
      const fitsWidth = finalM.width <= maxAllowedW && finalM.left >= targetLeft && finalM.right <= targetRight;
      const fitsHeight = finalM.height <= maxAllowedH && finalM.top >= targetTop && finalM.bottom <= targetBottom;

      if (fitsWidth && fitsHeight) {
        bestDist = midDist;
        bestLookX = curLx;
        bestLookZ = curLz;
        distHi = midDist;
      } else {
        distLo = midDist;
      }
    }

    const rect = measureAt(bestDist, bestLookX, bestLookZ, pRad);
    const roofNdcY = projTmp.copy(roofCheckPt).project(camera).y;
    return { bestDist, bestLookX, bestLookZ, pRad, rect, roofNdcY };
  };

  let solved = solveForPitch(pitchDeg);
  // 桌機模式避免屋簷切頂
  if (layoutMode === 'desktop' && solved.roofNdcY > 0.96) {
    for (let i = 0; i < 6 && solved.roofNdcY > 0.96; i++) {
      pitchDeg = Math.max(25.5, pitchDeg - 1.5);
      solved = solveForPitch(pitchDeg);
    }
  }

  const baseCamPos = new THREE.Vector3(
    solved.bestLookX,
    lookY + solved.bestDist * Math.sin(solved.pRad),
    solved.bestLookZ + solved.bestDist * Math.cos(solved.pRad),
  );
  const baseCamLookAt = new THREE.Vector3(solved.bestLookX, lookY, solved.bestLookZ);

  camera.position.copy(baseCamPos);
  camera.lookAt(baseCamLookAt);
  camera.updateMatrixWorld(true);

  if (fog instanceof THREE.Fog) {
    const camDist = baseCamPos.distanceTo(baseCamLookAt);
    fog.near = camDist + 12;
    fog.far = camDist + 38;
  }

  const boardScreenRect = measureBoardScreenRect(camera, rows, cols, w, h);

  return {
    layoutMode,
    showFullDioramaArchitecture,
    safeRect,
    boardScreenRect,
    boardScale,
    baseCamPos,
    baseCamLookAt,
    fov,
    pitchDeg,
  };
}
