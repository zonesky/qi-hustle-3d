import * as THREE from 'three';
import type {
  BlastPreview,
  CupEntity,
  CupKind,
  CupTier,
  OrderProgressState,
} from '../engine-v2';
import { doesCupMatchUnfinishedOrder } from '../engine-v2';
import {
  clearAndDisposeGroup,
  createDieCutPapercraftMesh,
} from '../scene/builders/dieCutStandeeBuilder';
import { loadAssetTexture } from '../scene/textures/textureCache';
import { CELL_SIZE, CELL_STEP } from '../scene/diorama/types';
import { getCellLocalPos, type V2LayoutMode } from './v2CameraFraming';

export interface V2CupVisualStyle {
  assetKey: string;
  coasterHex: number;
  accentHex: number;
  label: string;
}

export const V2_CUP_STYLES: Readonly<Record<CupKind, V2CupVisualStyle>> = {
  qingcha: {
    assetKey: 'item_tea_2',
    coasterHex: 0x72b862,
    accentHex: 0x9fd48b,
    label: '青靈茶',
  },
  boba: {
    assetKey: 'item_tea_3',
    coasterHex: 0xe29d38,
    accentHex: 0xf4c453,
    label: '靈珠奶',
  },
  mint: {
    assetKey: 'item_alchemy_2',
    coasterHex: 0x5ab2d8,
    accentHex: 0x84cbe8,
    label: '薄荷露',
  },
  oolong: {
    // 複用淺奶油底色杯體 item_tea_3，經離屏去飽和＋亮紫重著色（不直接對綠貼圖做 RGB multiply）
    assetKey: 'item_tea_3',
    coasterHex: 0x9d5ee0,
    accentHex: 0xd9a7ff,
    label: '烏龍茶',
  },
};

const TIER_SCALE_TABLE: Readonly<Record<CupTier, number>> = {
  1: 0.84,
  2: 0.96,
  3: 1.07,
  4: 1.18,
};

const TIER_RING_HEX: Readonly<Record<CupTier, number>> = {
  1: 0xdcc29a,
  2: 0xf4c453,
  3: 0xff9f2e,
  4: 0xe85d4a,
};

// ============================================================================
// 1. 離屏 Canvas 烏龍茶亮紫重著色貼圖快取（單次建立、跨實例共享、零發灰）
// ============================================================================

let cachedOolongTexture: THREE.CanvasTexture | null = null;
let oolongLoading = false;
const oolongWaiters: Array<(tex: THREE.CanvasTexture) => void> = [];

function createDesaturatedPurpleTexture(sourceTex: THREE.Texture): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const img = sourceTex.image as
    | HTMLImageElement
    | HTMLCanvasElement
    | ImageBitmap
    | undefined;
  if (!img) return null;

  const srcW = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const srcH = 'naturalHeight' in img ? img.naturalHeight : img.height;
  if (!srcW || !srcH) return null;

  const size = Math.min(512, Math.max(128, Math.max(srcW, srcH)));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img as CanvasImageSource, 0, 0, size, size);

  try {
    const imgData = ctx.getImageData(0, 0, size, size);
    const data = imgData.data;

    // 3 段漸層亮紫色彩映射：暗墨輪廓保留深紫黑、中調轉鮮明蘭花紫、高光維持亮粉紫白
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 8) continue;

      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      // 感知亮度去飽和
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      let outR: number;
      let outG: number;
      let outB: number;

      if (lum < 0.35) {
        // 深色描邊 -> 深莓紫墨 (#3B1E4F)
        const t = lum / 0.35;
        outR = 0.23 + t * (0.48 - 0.23);
        outG = 0.12 + t * (0.24 - 0.12);
        outB = 0.31 + t * (0.64 - 0.31);
      } else if (lum < 0.78) {
        // 中間立體受光面 -> 明亮皇家薰衣草紫 (#C98BFF)
        const t = (lum - 0.35) / 0.43;
        outR = 0.48 + t * (0.85 - 0.48);
        outG = 0.24 + t * (0.58 - 0.24);
        outB = 0.64 + t * (0.98 - 0.64);
      } else {
        // 最亮高光與泡沫 -> 亮紫奶油白 (#FAF0FF)
        const t = Math.min(1, (lum - 0.78) / 0.22);
        outR = 0.85 + t * (0.98 - 0.85);
        outG = 0.58 + t * (0.93 - 0.58);
        outB = 0.98 + t * (1.0 - 0.98);
      }

      data[i] = Math.round(Math.min(1, outR) * 255);
      data[i + 1] = Math.round(Math.min(1, outG) * 255);
      data[i + 2] = Math.round(Math.min(1, outB) * 255);
    }

    ctx.putImageData(imgData, 0, 0);
  } catch {
    return null;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.userData.__sharedCache = true;
  tex.needsUpdate = true;
  return tex;
}

export function loadOolongTintedTexture(onReady: (tex: THREE.CanvasTexture) => void): void {
  if (cachedOolongTexture) {
    onReady(cachedOolongTexture);
    return;
  }
  oolongWaiters.push(onReady);
  if (oolongLoading) return;
  oolongLoading = true;

  loadAssetTexture(V2_CUP_STYLES.oolong.assetKey, (srcTex) => {
    const processed = createDesaturatedPurpleTexture(srcTex);
    oolongLoading = false;
    if (processed) {
      cachedOolongTexture = processed;
      const callbacks = oolongWaiters.splice(0, oolongWaiters.length);
      for (const cb of callbacks) cb(processed);
    } else {
      oolongWaiters.length = 0;
    }
  });
}

// ============================================================================
// 2. 快取 3D 紙札小標（階級 Lv.1~4 / 訂單 🎯 / 汙染 汙2·汙1·焦糊）
// ============================================================================

const BADGE_FONT_FAMILY =
  '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Noto Sans CJK TC", sans-serif';

const badgeTextureCache = new Map<string, THREE.CanvasTexture>();
const badgeTextureRedraws = new Map<string, () => void>();
let badgeFontReadyHooked = false;

function ensureBadgeFontReadyHook(): void {
  if (badgeFontReadyHooked || typeof document === 'undefined' || !document.fonts) {
    return;
  }
  badgeFontReadyHooked = true;
  const redrawAll = () => {
    for (const redraw of badgeTextureRedraws.values()) {
      redraw();
    }
  };
  void document.fonts.ready.then(redrawAll);
  document.fonts.addEventListener?.('loadingdone', redrawAll);
}

function getOrCreateBadgeTexture(
  key: string,
  text: string,
  bgHex: string,
  borderHex: string,
  textHex: string,
): THREE.CanvasTexture | null {
  const existing = badgeTextureCache.get(key);
  if (existing) return existing;
  if (typeof document === 'undefined') return null;

  ensureBadgeFontReadyHook();

  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__sharedCache = true;

  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 手作和紙圓角印章卡片
    const pad = 6;
    const w = canvas.width - pad * 2;
    const h = canvas.height - pad * 2;
    const r = 18;
    ctx.beginPath();
    ctx.roundRect(pad, pad, w, h, r);
    ctx.fillStyle = bgHex;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = borderHex;
    ctx.stroke();

    ctx.fillStyle = textHex;
    ctx.font = `800 34px ${BADGE_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
    tex.needsUpdate = true;
  };

  draw();
  badgeTextureCache.set(key, tex);
  badgeTextureRedraws.set(key, draw);

  // 主動觸發對應 CJK unicode-range 子集下載，完成後原地重繪消除冷啟動豆腐框
  if (document.fonts?.load) {
    void document.fonts.load(`800 34px "Noto Sans TC"`, text).then(draw);
  }
  return tex;
}

/**
 * 專為 Lv.2 / Lv.3 / Lv.4 高階炸彈杯繪製的高對比印章大號數字（2 / 3 / 4）：
 * 單次離屏快取共用，外圍含粗深墨描邊 #2A1A10，確保 390×844 與 844×390 小螢幕一眼可辨。
 */
function getOrCreateTierStampTexture(tier: 2 | 3 | 4): THREE.CanvasTexture | null {
  const key = `tier_stamp_v2_${tier}`;
  const existing = badgeTextureCache.get(key);
  if (existing) return existing;
  if (typeof document === 'undefined') return null;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);

  const palette =
    tier === 2
      ? {
          bg: '#FFFBF0', // 象牙白底
          frame: '#C89232', // 黃銅框
          doubleFrame: null,
          text: '#2A1A10', // 深墨字
          textStroke: '#FFFBF0',
        }
      : tier === 3
      ? {
          bg: '#FFA928', // 亮金橘底
          frame: '#FFE373', // 金框
          doubleFrame: null,
          text: '#2A1A10', // 深墨字
          textStroke: '#FFE8A0',
        }
      : {
          bg: '#D93B2B', // 朱紅底
          frame: '#FFE169', // 亮金外框
          doubleFrame: '#F4B942', // 亮金內框（雙框）
          text: '#FFFFFF', // 純白字
          textStroke: '#2A1A10', // 粗深墨描邊
        };

  // 外層深墨粗描邊印章外廓 (#2A1A10)
  ctx.beginPath();
  ctx.roundRect(6, 6, size - 12, size - 12, 26);
  ctx.fillStyle = '#2A1A10';
  ctx.fill();

  // 主色印章底板與金屬邊框
  ctx.beginPath();
  ctx.roundRect(13, 13, size - 26, size - 26, 20);
  ctx.fillStyle = palette.bg;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = palette.frame;
  ctx.stroke();

  // Lv.4 專屬亮金內雙框
  if (palette.doubleFrame) {
    ctx.beginPath();
    ctx.roundRect(22, 22, size - 44, size - 44, 13);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = palette.doubleFrame;
    ctx.stroke();
  }

  // 大號粗體印章數字（2 / 3 / 4）
  ctx.font = `900 76px ${BADGE_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = tier === 4 ? 10 : 6;
  ctx.strokeStyle = palette.textStroke;
  ctx.strokeText(String(tier), size / 2, size / 2 + 4);
  ctx.fillStyle = palette.text;
  ctx.fillText(String(tier), size / 2, size / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.userData.__sharedCache = true;
  tex.needsUpdate = true;
  badgeTextureCache.set(key, tex);
  return tex;
}

export function getCupTiltForLayout(layoutMode: V2LayoutMode): {
  tiltX: number;
  baseZ: number;
  baseSize: number;
} {
  if (layoutMode === 'portrait') {
    return { tiltX: -1.24, baseZ: 0.40, baseSize: 0.88 };
  }
  if (layoutMode === 'landscape-compact') {
    return { tiltX: -0.96, baseZ: 0.36, baseSize: 0.84 };
  }
  return { tiltX: -0.58, baseZ: 0.28, baseSize: 0.80 };
}

let cachedIceCrackTexture: THREE.CanvasTexture | null = null;
let cachedThickIceFrameTexture: THREE.CanvasTexture | null = null;

function getOrCreateThickIceFrameTexture(): THREE.CanvasTexture | null {
  if (cachedThickIceFrameTexture) return cachedThickIceFrameTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, 256, 256);
  // 中心保持通透讓飲料口味清晰辨認，僅在六邊形外框繪製結霜冰稜與高光角
  const cx = 128;
  const cy = 128;
  const drawHex = (radius: number) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const x = cx + Math.cos(a) * radius;
      const y = cy + Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  drawHex(112);
  ctx.strokeStyle = 'rgba(43, 135, 184, 0.92)';
  ctx.lineWidth = 18;
  ctx.lineJoin = 'round';
  ctx.stroke();

  drawHex(108);
  ctx.strokeStyle = 'rgba(218, 246, 255, 0.94)';
  ctx.lineWidth = 8;
  ctx.stroke();

  // 四角微冰稜高光（不遮擋中央杯體）
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(64, 52);
  ctx.lineTo(84, 70);
  ctx.moveTo(192, 52);
  ctx.lineTo(172, 70);
  ctx.moveTo(58, 196);
  ctx.lineTo(80, 178);
  ctx.moveTo(198, 196);
  ctx.lineTo(176, 178);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__sharedCache = true;
  tex.needsUpdate = true;
  cachedThickIceFrameTexture = tex;
  return tex;
}

function getOrCreateIceCrackTexture(): THREE.CanvasTexture | null {
  if (cachedIceCrackTexture) return cachedIceCrackTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, 256, 256);
  // 繪製鮮明裂冰線與微藍半透明冰片邊緣
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(46, 36);
  ctx.lineTo(116, 118);
  ctx.lineTo(192, 92);
  ctx.moveTo(116, 118);
  ctx.lineTo(92, 206);
  ctx.moveTo(116, 118);
  ctx.lineTo(188, 198);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(54, 152, 204, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedIceCrackTexture = tex;
  return tex;
}

export function getOrCreateFloatingBadgeTexture(
  cacheKey: string,
  text: string,
  bgHex: string,
  borderHex: string,
  textHex: string,
): THREE.CanvasTexture | null {
  return getOrCreateBadgeTexture(cacheKey, text, bgHex, borderHex, textHex);
}

export function buildCupVisualSignature(
  cup: CupEntity,
  matchesOrder: boolean,
  layoutMode: V2LayoutMode,
  options: { floatingBombs?: boolean; ripeOnlyForCounterBonus?: boolean } = {},
): string {
  const fl = options.floatingBombs && cup.tier >= 2 ? 'f' : 'g';
  const rp = options.ripeOnlyForCounterBonus ? 'r' : 'a';
  return `${cup.kind}:${cup.tier}:${cup.corruptionCountdown ?? 'n'}:i${cup.iceLayers}:${matchesOrder ? 'o' : 'x'}:${fl}:${rp}:${layoutMode}`;
}

/**
 * 在 boardRootGroup 區域座標系中建立單一 3D 杯體模型（零新美術資產）：
 * - 複用既有立牌幾何與貼圖（oolong 走離屏去飽和亮紫重著色）
 * - Lv.1~Lv.4 明確縮放階梯 ＋ 杯墊光環 ＋ 快取紙札階級標
 * - 訂單目標防誤合護環（◎）
 * - 碎冰 2 層厚冰／1 層裂冰（複用 obstacle_ice＋裂紋疊片）
 * - 第 4 關浮空炮台光環與「浮」角標
 * - Boss 汙染（汙2／汙1／焦糊；第 5 關臨界 汙1·3×! 區隔）
 */
export function createV2CupVisual(params: {
  cup: CupEntity;
  orders: readonly OrderProgressState[];
  layoutMode: V2LayoutMode;
  isDragProxy?: boolean;
  floatingBombs?: boolean;
  ripeOnlyForCounterBonus?: boolean;
}): THREE.Group {
  const {
    cup,
    orders,
    layoutMode,
    isDragProxy = false,
    floatingBombs = false,
    ripeOnlyForCounterBonus = false,
  } = params;
  const style = V2_CUP_STYLES[cup.kind];
  const { tiltX, baseZ, baseSize } = getCupTiltForLayout(layoutMode);
  const tierScale = TIER_SCALE_TABLE[cup.tier];
  const isCorrupted = cup.corruptionCountdown !== null;
  const isSludge = cup.corruptionCountdown === 0;
  const isIced = cup.iceLayers > 0;
  const isFloatingBomb = floatingBombs && cup.tier >= 2 && !isDragProxy;
  const matchesOrder = !isCorrupted && !isIced && doesCupMatchUnfinishedOrder(cup, orders);

  const root = new THREE.Group();
  root.userData = {
    cupId: cup.id,
    cupKind: cup.kind,
    cupTier: cup.tier,
    isBomb: cup.tier >= 2,
    isCorrupted,
    isSludge,
    iceLayers: cup.iceLayers,
    isFloatingBomb,
  };

  // 1. 底部木杯墊（帶口味專屬色緣）
  const puckRadius = 0.25 + (cup.tier - 1) * 0.032;
  const puckGeo = new THREE.CylinderGeometry(puckRadius, puckRadius + 0.02, 0.022, 18);
  const puckMat = new THREE.MeshStandardMaterial({
    color: isSludge ? 0x3b2c47 : isCorrupted ? 0x6b3f82 : style.coasterHex,
    roughness: 0.78,
    metalness: 0.04,
  });
  const puckMesh = new THREE.Mesh(puckGeo, puckMat);
  puckMesh.position.set(0, 0.011, layoutMode === 'portrait' ? 0.05 : baseZ - 0.14);
  puckMesh.receiveShadow = !isDragProxy;
  root.add(puckMesh);

  // 2. Lv.2+ 炸彈杯專屬杯墊光環 / 訂單護環 / 汙染警示環
  if (!isDragProxy && cup.tier >= 2) {
    const ringGeo = new THREE.RingGeometry(puckRadius + 0.02, puckRadius + 0.085, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: TIER_RING_HEX[cup.tier],
      transparent: true,
      opacity: cup.tier === 4 ? 0.94 : 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(0, 0.024, puckMesh.position.z);
    ringMesh.name = 'v2_tier_ring';
    root.add(ringMesh);
  }

  if (!isDragProxy && matchesOrder) {
    const orderRingGeo = new THREE.RingGeometry(0.36, 0.43, 24);
    const orderRingMat = new THREE.MeshBasicMaterial({
      color: 0x39c97a,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const orderRing = new THREE.Mesh(orderRingGeo, orderRingMat);
    orderRing.rotation.x = -Math.PI / 2;
    orderRing.position.set(0, 0.027, 0);
    orderRing.name = 'v2_order_ring';
    root.add(orderRing);
  }

  if (!isDragProxy && isCorrupted) {
    const corrRingGeo = new THREE.RingGeometry(0.33, 0.43, 20);
    const corrRingMat = new THREE.MeshBasicMaterial({
      color: isSludge ? 0x452b57 : cup.corruptionCountdown === 1 ? 0xe8487a : 0x9b5de5,
      transparent: true,
      opacity: isSludge ? 0.85 : 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const corrRing = new THREE.Mesh(corrRingGeo, corrRingMat);
    corrRing.rotation.x = -Math.PI / 2;
    corrRing.position.set(0, 0.029, 0);
    corrRing.name = 'v2_corruption_ring';
    corrRing.userData.countdown = cup.corruptionCountdown;
    root.add(corrRing);

    if (isSludge) {
      const mistMat = new THREE.MeshBasicMaterial({
        color: 0x3b264d,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      loadAssetTexture('terrain_toxic_mist', (tex) => {
        if (root.userData.__disposed) return;
        mistMat.map = tex;
        mistMat.needsUpdate = true;
      });
      const mistPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(CELL_SIZE * 0.92, CELL_SIZE * 0.92),
        mistMat,
      );
      mistPlane.rotation.x = -Math.PI / 2;
      mistPlane.position.set(0, 0.022, 0);
      root.add(mistPlane);
    }
  }

  if (!isDragProxy && isFloatingBomb) {
    const floatRingGeo = new THREE.RingGeometry(0.32, 0.42, 24);
    const floatRingMat = new THREE.MeshBasicMaterial({
      color: 0x52d6ff,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const floatRing = new THREE.Mesh(floatRingGeo, floatRingMat);
    floatRing.rotation.x = -Math.PI / 2;
    floatRing.position.set(0, -0.12, 0);
    floatRing.name = 'v2_float_ring';
    root.add(floatRing);
  }

  if (!isDragProxy && isIced) {
    const iceRingGeo = new THREE.RingGeometry(0.35, 0.44, 6);
    const iceRingMat = new THREE.MeshBasicMaterial({
      color: cup.iceLayers === 2 ? 0x3caae0 : 0x9ce2ff,
      transparent: true,
      opacity: cup.iceLayers === 2 ? 0.94 : 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const iceRing = new THREE.Mesh(iceRingGeo, iceRingMat);
    iceRing.rotation.x = -Math.PI / 2;
    iceRing.position.set(0, 0.028, 0);
    iceRing.name = 'v2_ice_ring';
    iceRing.userData.iceLayers = cup.iceLayers;
    root.add(iceRing);
  }

  // 3. 主杯體立牌（crispUnlit 保留清晰黏土筆觸與描邊）
  const cupSize = baseSize * tierScale;
  const cupStandee = createDieCutPapercraftMesh({
    assetKey: style.assetKey,
    width: cupSize,
    height: cupSize,
    tiltX,
    label: style.label,
    castShadow: false,
    contactShadow: !isDragProxy,
    crispUnlit: true,
  });
  cupStandee.position.set(0, 0.018, baseZ);
  if (isSludge) {
    cupStandee.scale.set(0.95, 0.76, 0.95);
  }
  root.add(cupStandee);

  // 若為烏龍茶（oolong），將離屏去飽和亮紫重著色貼圖掛回立牌前端材質
  if (cup.kind === 'oolong') {
    const origApply = cupStandee.userData.__applyStandeeTexture as
      | ((tex: THREE.Texture, silKey: string) => void)
      | undefined;
    const applyOolong = (tex: THREE.CanvasTexture) => {
      if (root.userData.__disposed || cupStandee.userData.__disposed) return;
      if (origApply) {
        origApply(tex, 'oolong_tinted');
        return;
      }
      cupStandee.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial) {
          // 僅替換杯體主立牌平面，不動底部 Contact Shadow 圓盤
          if (obj.rotation.x === 0) {
            obj.material.map = tex;
            obj.material.needsUpdate = true;
          }
        }
      });
    };
    // 攔截原本的 __applyStandeeTexture，避免非同步原始茶圖晚到覆蓋亮紫貼圖
    cupStandee.userData.__applyStandeeTexture = () => {
      loadOolongTintedTexture(applyOolong);
    };
    loadOolongTintedTexture(applyOolong);
  }

  // Boss 汙染暗紫染色覆蓋（在材質層柔和疊加）
  if (isCorrupted) {
    const tintHex = isSludge ? 0x564266 : cup.corruptionCountdown === 1 ? 0x9c6588 : 0x8a6da8;
    cupStandee.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh &&
        obj.material instanceof THREE.MeshBasicMaterial &&
        obj.rotation.x === 0
      ) {
        obj.material.color.setHex(tintHex);
      }
    });
  }

  // 4. 輕量 3D 紙札階級印章（僅 Lv.2+ 顯示大號 2/3/4，Lv.1 隱藏降噪）與狀態標（◎訂單 / 汙2·汙1·焦糊）
  const pivot = cupStandee.children.find((ch) => ch instanceof THREE.Group) as
    | THREE.Group
    | undefined;
  if (pivot) {
    if (cup.tier >= 2) {
      const tierTex = getOrCreateTierStampTexture(cup.tier as 2 | 3 | 4);
      if (tierTex) {
        // 放大至 0.34×0.34（較舊 0.36×0.165 面積近翻倍、字高提升 ~3 倍），略抬高前移避開杯墊陰影並設高 renderOrder 防鄰杯裁切
        const stampSize = cup.tier === 4 ? 0.37 : 0.34;
        const badgeMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(stampSize, stampSize),
          new THREE.MeshBasicMaterial({
            map: tierTex,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        badgeMesh.renderOrder = 10;
        badgeMesh.position.set(cupSize * 0.27, cupSize * 0.27, 0.068);
        pivot.add(badgeMesh);
      }
    }

    if (isIced) {
      // 複用核准貼圖 obstacle_ice：降低中心遮擋不透明度並下移底座，改由冰藍外框＋裂紋區辨厚冰2／裂冰1，確保杯內飲料口味一目了然
      const iceScale = cup.iceLayers === 2 ? 0.78 : 0.68;
      const iceMat = new THREE.MeshBasicMaterial({
        color: 0xe6f8ff,
        transparent: true,
        opacity: cup.iceLayers === 2 ? 0.52 : 0.34,
        depthWrite: false,
      });
      loadAssetTexture('obstacle_ice', (tex) => {
        if (root.userData.__disposed) return;
        iceMat.map = tex;
        iceMat.needsUpdate = true;
      });
      const icePlane = new THREE.Mesh(
        new THREE.PlaneGeometry(cupSize * iceScale, cupSize * iceScale),
        iceMat,
      );
      icePlane.position.set(0, cupSize * (cup.iceLayers === 2 ? 0.32 : 0.28), 0.044);
      icePlane.renderOrder = 8;
      pivot.add(icePlane);

      if (cup.iceLayers === 2) {
        const frameTex = getOrCreateThickIceFrameTexture();
        if (frameTex) {
          const framePlane = new THREE.Mesh(
            new THREE.PlaneGeometry(cupSize * 0.96, cupSize * 0.96),
            new THREE.MeshBasicMaterial({
              map: frameTex,
              transparent: true,
              opacity: 0.95,
              depthWrite: false,
              toneMapped: false,
            }),
          );
          framePlane.position.set(0, cupSize * 0.48, 0.05);
          framePlane.renderOrder = 9;
          pivot.add(framePlane);
        }
      } else if (cup.iceLayers === 1) {
        const crackTex = getOrCreateIceCrackTexture();
        if (crackTex) {
          const crackPlane = new THREE.Mesh(
            new THREE.PlaneGeometry(cupSize * 0.9, cupSize * 0.9),
            new THREE.MeshBasicMaterial({
              map: crackTex,
              transparent: true,
              opacity: 0.95,
              depthWrite: false,
              toneMapped: false,
            }),
          );
          crackPlane.position.set(0, cupSize * 0.48, 0.052);
          crackPlane.renderOrder = 9;
          pivot.add(crackPlane);
        }
      }

      const iceLabel = cup.iceLayers === 2 ? '冰2' : '冰1';
      const iceBg = cup.iceLayers === 2 ? '#2B87B8' : '#5EBCE6';
      const iceBadgeTex = getOrCreateBadgeTexture(
        `ice_${iceLabel}`,
        iceLabel,
        iceBg,
        '#FFFFFF',
        '#FFFFFF',
      );
      if (iceBadgeTex) {
        const iceBadge = new THREE.Mesh(
          new THREE.PlaneGeometry(0.38, 0.19),
          new THREE.MeshBasicMaterial({
            map: iceBadgeTex,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        iceBadge.renderOrder = 13;
        iceBadge.position.set(-cupSize * 0.22, cupSize * 0.78, 0.062);
        pivot.add(iceBadge);
      }
    }

    if (isFloatingBomb) {
      const flTex = getOrCreateBadgeTexture(
        'floating_turret_tag',
        '浮空',
        '#1D83C6',
        '#E2F6FF',
        '#FFFFFF',
      );
      if (flTex) {
        const flBadge = new THREE.Mesh(
          new THREE.PlaneGeometry(0.38, 0.175),
          new THREE.MeshBasicMaterial({
            map: flTex,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        flBadge.renderOrder = 12;
        flBadge.position.set(-cupSize * 0.22, cupSize * 0.82, 0.056);
        pivot.add(flBadge);
      }
    }

    if (isCorrupted) {
      const cLabel = isSludge
        ? '焦糊'
        : ripeOnlyForCounterBonus
        ? cup.corruptionCountdown === 1
          ? '汙1·3×!'
          : '汙2·等1'
        : `汙${cup.corruptionCountdown}`;
      const cBg = isSludge
        ? '#3A234A'
        : cup.corruptionCountdown === 1
        ? '#D63864'
        : ripeOnlyForCounterBonus
        ? '#5E447D'
        : '#7A42B5';
      const cTex = getOrCreateBadgeTexture(
        `corr_${cLabel}`,
        cLabel,
        cBg,
        cup.corruptionCountdown === 1 && ripeOnlyForCounterBonus ? '#FFE047' : '#FFF3D6',
        '#FFF8EE',
      );
      if (cTex) {
        const badgeW = ripeOnlyForCounterBonus && !isSludge ? 0.54 : 0.42;
        const cBadge = new THREE.Mesh(
          new THREE.PlaneGeometry(badgeW, 0.205),
          new THREE.MeshBasicMaterial({
            map: cTex,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        cBadge.renderOrder = 12;
        cBadge.position.set(-cupSize * 0.20, cupSize * 0.78, 0.052);
        pivot.add(cBadge);
      }
    } else if (matchesOrder && !isFloatingBomb) {
      const ordTex = getOrCreateBadgeTexture(
        'order_target',
        '◎訂單',
        '#2FB86E',
        '#4A3525',
        '#FFFDF7',
      );
      if (ordTex) {
        const ordBadge = new THREE.Mesh(
          new THREE.PlaneGeometry(0.42, 0.175),
          new THREE.MeshBasicMaterial({
            map: ordTex,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        ordBadge.position.set(-cupSize * 0.18, cupSize * 0.82, 0.046);
        pivot.add(ordBadge);
      }
    }
  }

  // 記錄所有子材質原始基礎色與透明度，供預覽聚光燈壓暗（0.55×）與高亮發光零分配快速切換／無損復原
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshStandardMaterial) {
          mat.userData.__v2BaseColorHex = mat.color.getHex();
          mat.userData.__v2BaseOpacity = mat.opacity;
        }
      }
    }
  });
  root.userData.__v2PreviewMode = 'normal';

  return root;
}

export type V2CupPreviewVisualMode = 'normal' | 'dimmed' | 'highlighted';

const _scratchColor = new THREE.Color();
const _highlightTintColor = new THREE.Color(0xfff4d4);
const _emissiveOrangeColor = new THREE.Color(0xff781f);

/**
 * 聚光燈明暗反差切換（零每幀記憶體分配）：
 * - 'dimmed'：非爆炸範圍杯體壓暗至 0.55×，讓爆炸區域像聚光燈般跳出
 * - 'highlighted'：範圍內實心杯提亮並加疊杯墊自發光脈動
 * - 'normal'：無損恢復所有材質原始色與透明度
 */
export function setCupPreviewHighlightState(
  cupGroup: THREE.Group,
  mode: V2CupPreviewVisualMode,
  pulse01 = 0,
): void {
  const prevMode = cupGroup.userData.__v2PreviewMode as V2CupPreviewVisualMode | undefined;
  // normal / dimmed 皆為靜態狀態，未變更模式時直接跳過遍歷
  if (mode !== 'highlighted' && prevMode === mode) return;
  cupGroup.userData.__v2PreviewMode = mode;

  cupGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshStandardMaterial)) {
        continue;
      }
      const baseHex =
        typeof mat.userData.__v2BaseColorHex === 'number'
          ? (mat.userData.__v2BaseColorHex as number)
          : mat.color.getHex();
      const baseOpacity =
        typeof mat.userData.__v2BaseOpacity === 'number'
          ? (mat.userData.__v2BaseOpacity as number)
          : mat.opacity;

      if (mode === 'normal') {
        mat.color.setHex(baseHex);
        mat.opacity = baseOpacity;
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
        }
      } else if (mode === 'dimmed') {
        _scratchColor.setHex(baseHex).multiplyScalar(0.55);
        mat.color.copy(_scratchColor);
        // 陰影與外環同步微降透明度，使暗場更乾淨不搶視覺
        mat.opacity = mat.transparent ? baseOpacity * 0.72 : baseOpacity;
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
        }
      } else {
        // highlighted：提亮杯體並為木杯墊疊加暖橘自發光脈動
        _scratchColor.setHex(baseHex).lerp(_highlightTintColor, 0.14 + pulse01 * 0.14);
        mat.color.copy(_scratchColor);
        mat.opacity = baseOpacity;
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.emissive.copy(_emissiveOrangeColor);
          mat.emissiveIntensity = 0.52 + pulse01 * 0.38;
        }
      }
    }
  });
}

// ============================================================================
// 3. 3D 爆炸範圍預覽投影（格面高亮 + 外輪廓發光粗框 + 懸浮瞄準環 + 空格高對比警示 + ⚡ 連環連線）
// ============================================================================

export function rebuildBlastPreviewVisuals(params: {
  previewGroup: THREE.Group;
  preview: BlastPreview | null;
  rows: number;
  cols: number;
}): void {
  const { previewGroup, preview, rows, cols } = params;
  clearAndDisposeGroup(previewGroup);
  if (!preview) return;

  const padGeo = new THREE.PlaneGeometry(CELL_SIZE * 0.90, CELL_SIZE * 0.90);
  const ringGeo = new THREE.RingGeometry(0.40, 0.49, 4);
  ringGeo.rotateZ(Math.PI / 4);

  const originKey = `${preview.origin.row},${preview.origin.col}`;
  const cellSet = new Set<string>();
  for (const c of preview.cells) {
    cellSet.add(`${c.coord.row},${c.coord.col}`);
  }

  for (const cell of preview.cells) {
    const pos = getCellLocalPos(cell.coord.row, cell.coord.col, rows, cols, 0.258);
    const key = `${cell.coord.row},${cell.coord.col}`;
    const isOrigin = key === originKey;

    if (cell.isEmpty) {
      // 4. 空格高對比警示：抬高至 y=0.285（與杯墊齊平避開陰影）＋ 飽和警示紅框 ＋ 高對比粗 ✕
      const emptyY = 0.285;
      const emptyPad = new THREE.Mesh(
        padGeo.clone(),
        new THREE.MeshBasicMaterial({
          color: 0xff3b30,
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      emptyPad.rotation.x = -Math.PI / 2;
      emptyPad.position.set(pos.x, emptyY, pos.z);
      emptyPad.renderOrder = 3;
      previewGroup.add(emptyPad);

      const emptyBorder = new THREE.Mesh(
        ringGeo.clone(),
        new THREE.MeshBasicMaterial({
          color: 0xff2d20,
          transparent: true,
          opacity: 0.98,
          side: THREE.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      emptyBorder.rotation.x = -Math.PI / 2;
      emptyBorder.position.set(pos.x, emptyY + 0.006, pos.z);
      emptyBorder.renderOrder = 4;
      previewGroup.add(emptyBorder);

      const xUnderMat = new THREE.MeshBasicMaterial({
        color: 0x2a1a10,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      const xBarMat = new THREE.MeshBasicMaterial({
        color: 0xff2e24,
        transparent: true,
        opacity: 1.0,
        depthWrite: false,
        toneMapped: false,
      });
      const xCoreMat = new THREE.MeshBasicMaterial({
        color: 0xfff0ec,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        toneMapped: false,
      });
      for (const rot of [Math.PI / 4, -Math.PI / 4]) {
        const uBar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.022, 0.14), xUnderMat);
        uBar.position.set(pos.x, emptyY + 0.010, pos.z);
        uBar.rotation.y = rot;
        uBar.renderOrder = 4;
        previewGroup.add(uBar);

        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.030, 0.095), xBarMat);
        bar.position.set(pos.x, emptyY + 0.018, pos.z);
        bar.rotation.y = rot;
        bar.renderOrder = 5;
        previewGroup.add(bar);

        const core = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.034, 0.032), xCoreMat);
        core.position.set(pos.x, emptyY + 0.022, pos.z);
        core.rotation.y = rot;
        core.renderOrder = 6;
        previewGroup.add(core);
      }
      continue;
    }

    const isOrderHit = cell.matchesOrderIds.length > 0;
    const padColor = isOrigin
      ? 0xff5a1f
      : cell.isCorruptionCounter
      ? 0xe84dff
      : isOrderHit
      ? 0x2ee07d
      : cell.isChainTrigger
      ? 0xff841f
      : 0xffcf33;
    const ringColor = isOrigin
      ? 0xff3b1f
      : cell.isCorruptionCounter
      ? 0xffe047
      : isOrderHit
      ? 0x22c46b
      : cell.isChainTrigger
      ? 0xff5e14
      : 0xff9d1a;

    const pad = new THREE.Mesh(
      padGeo.clone(),
      new THREE.MeshBasicMaterial({
        color: padColor,
        transparent: true,
        opacity: isOrigin ? 0.50 : 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(pos.x, pos.y, pos.z);
    pad.renderOrder = 2;
    previewGroup.add(pad);

    const ring = new THREE.Mesh(
      ringGeo.clone(),
      new THREE.MeshBasicMaterial({
        color: ringColor,
        transparent: true,
        opacity: isOrigin ? 0.98 : 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.008, pos.z);
    ring.renderOrder = 3;
    ring.name = isOrigin ? 'v2_preview_origin_ring' : 'v2_preview_ring';
    previewGroup.add(ring);

    if (isOrigin) {
      // 起爆底面光環 + 杯體上方懸浮瞄準光環（避開立牌杯身遮擋）
      const outerGeo = new THREE.RingGeometry(0.49, 0.57, 4);
      outerGeo.rotateZ(Math.PI / 4);
      const outerRing = new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({
          color: 0xfff4c2,
          transparent: true,
          opacity: 0.96,
          side: THREE.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      outerRing.rotation.x = -Math.PI / 2;
      outerRing.position.set(pos.x, pos.y + 0.014, pos.z);
      outerRing.renderOrder = 4;
      outerRing.name = 'v2_preview_origin_beacon';
      previewGroup.add(outerRing);

      // 懸浮於起爆杯體上方的立體瞄準光環（renderOrder = 11、depthTest = false 永不被杯身擋住）
      const reticleGroup = new THREE.Group();
      reticleGroup.name = 'v2_preview_origin_reticle';
      reticleGroup.position.set(pos.x, 0.96, pos.z);

      const retInk = new THREE.Mesh(
        new THREE.RingGeometry(0.24, 0.37, 28),
        new THREE.MeshBasicMaterial({
          color: 0x2a1a10,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthTest: false,
          depthWrite: false,
        }),
      );
      retInk.rotation.x = -Math.PI / 2;
      retInk.renderOrder = 11;
      reticleGroup.add(retInk);

      const retOuter = new THREE.Mesh(
        new THREE.RingGeometry(0.26, 0.34, 28),
        new THREE.MeshBasicMaterial({
          color: 0xff4d1f,
          transparent: true,
          opacity: 0.98,
          side: THREE.DoubleSide,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      retOuter.rotation.x = -Math.PI / 2;
      retOuter.position.y = 0.005;
      retOuter.renderOrder = 11;
      reticleGroup.add(retOuter);

      const retInner = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.22, 24),
        new THREE.MeshBasicMaterial({
          color: 0xfff8d6,
          transparent: true,
          opacity: 0.98,
          side: THREE.DoubleSide,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      retInner.rotation.x = -Math.PI / 2;
      retInner.position.y = 0.008;
      retInner.renderOrder = 11;
      reticleGroup.add(retInner);

      // 四向十字準星刻度
      const tickMat = new THREE.MeshBasicMaterial({
        color: 0xfff8d6,
        transparent: true,
        opacity: 0.98,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        const tick = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.02, 0.14), tickMat);
        tick.position.set(Math.sin(ang) * 0.34, 0.01, Math.cos(ang) * 0.34);
        tick.rotation.y = ang;
        tick.renderOrder = 11;
        reticleGroup.add(tick);
      }

      previewGroup.add(reticleGroup);
    }
  }

  // 3. 爆炸區聯集外輪廓發光粗框（杯墊上方高度 y=0.305，橫排／九宮／連環輪廓一眼清晰）
  const perimeterY = 0.305;
  const halfStep = CELL_STEP * 0.5;
  const edgeLen = CELL_STEP + 0.095;

  const perimInkMat = new THREE.MeshBasicMaterial({
    color: 0x2a1a10,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const perimGlowMat = new THREE.MeshBasicMaterial({
    color: 0xff5a1f,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
    toneMapped: false,
  });
  const perimCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfff6dc,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    toneMapped: false,
  });

  const addPerimeterEdge = (cx: number, cz: number, horizontal: boolean) => {
    const wInk = horizontal ? edgeLen : 0.13;
    const dInk = horizontal ? 0.13 : edgeLen;
    const wGlow = horizontal ? edgeLen - 0.02 : 0.082;
    const dGlow = horizontal ? 0.082 : edgeLen - 0.02;
    const wCore = horizontal ? edgeLen - 0.05 : 0.030;
    const dCore = horizontal ? 0.030 : edgeLen - 0.05;

    const ink = new THREE.Mesh(new THREE.BoxGeometry(wInk, 0.024, dInk), perimInkMat);
    ink.position.set(cx, perimeterY, cz);
    ink.renderOrder = 4;
    previewGroup.add(ink);

    const glow = new THREE.Mesh(new THREE.BoxGeometry(wGlow, 0.034, dGlow), perimGlowMat);
    glow.position.set(cx, perimeterY + 0.006, cz);
    glow.renderOrder = 5;
    glow.name = 'v2_preview_perimeter';
    previewGroup.add(glow);

    const core = new THREE.Mesh(new THREE.BoxGeometry(wCore, 0.040, dCore), perimCoreMat);
    core.position.set(cx, perimeterY + 0.010, cz);
    core.renderOrder = 6;
    previewGroup.add(core);
  };

  for (const cell of preview.cells) {
    const { row, col } = cell.coord;
    const pos = getCellLocalPos(row, col, rows, cols, perimeterY);
    if (!cellSet.has(`${row - 1},${col}`)) {
      addPerimeterEdge(pos.x, pos.z - halfStep, true);
    }
    if (!cellSet.has(`${row + 1},${col}`)) {
      addPerimeterEdge(pos.x, pos.z + halfStep, true);
    }
    if (!cellSet.has(`${row},${col - 1}`)) {
      addPerimeterEdge(pos.x - halfStep, pos.z, false);
    }
    if (!cellSet.has(`${row},${col + 1}`)) {
      addPerimeterEdge(pos.x + halfStep, pos.z, false);
    }
  }

  // 凌空 ⚡ 連環引爆弧線（掛載於 boardRootGroup，自動繼承 s = 5/N）
  for (const link of preview.chainLinks) {
    const start = getCellLocalPos(link.from.row, link.from.col, rows, cols, 0.42);
    const end = getCellLocalPos(link.to.row, link.to.col, rows, cols, 0.42);
    const dist = start.distanceTo(end);
    const mid = start.clone().lerp(end, 0.5);
    mid.y += Math.min(0.95, 0.36 + dist * 0.22);

    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const shadowCurve = new THREE.QuadraticBezierCurve3(
      start.clone().setY(start.y - 0.035),
      mid.clone().setY(mid.y - 0.035),
      end.clone().setY(end.y - 0.035),
    );

    const outlineTube = new THREE.Mesh(
      new THREE.TubeGeometry(shadowCurve, 18, 0.058, 8, false),
      new THREE.MeshBasicMaterial({
        color: 0x4a3525,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
    );
    outlineTube.renderOrder = 4;
    previewGroup.add(outlineTube);

    const boltTube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 18, 0.042, 8, false),
      new THREE.MeshBasicMaterial({
        color: link.waveDepth <= 1 ? 0xffe047 : 0xff7b24,
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    boltTube.renderOrder = 6;
    boltTube.name = 'v2_chain_arc';
    boltTube.userData.waveDepth = link.waveDepth;
    previewGroup.add(boltTube);

    // 終點方向箭頭，指明連環點火方向
    const tangent = curve.getTangent(0.92).normalize();
    const arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.125, 0.26, 6),
      new THREE.MeshBasicMaterial({
        color: 0xffe047,
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    arrow.renderOrder = 7;
    arrow.position.copy(curve.getPoint(0.90));
    arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    previewGroup.add(arrow);
  }

  padGeo.dispose();
  ringGeo.dispose();
}
