import * as THREE from 'three';
import { getAssetEntry, shouldRenderRealAsset } from '../data/assetsManifest';

const textureCache = new Map<string, THREE.Texture>();
const silhouetteCache = new Map<string, THREE.CanvasTexture>();
const pendingLoads = new Map<string, Promise<THREE.Texture | null>>();
const textureLoader = new THREE.TextureLoader();

export function loadAssetTexture(
  assetKey: string,
  onLoad?: (tex: THREE.Texture) => void
): THREE.Texture | null {
  const entry = getAssetEntry(assetKey);
  if (!shouldRenderRealAsset(entry)) {
    return null;
  }

  const cached = textureCache.get(entry.path);
  if (cached) {
    if (onLoad) onLoad(cached);
    return cached;
  }

  if (!pendingLoads.has(entry.path)) {
    const promise = new Promise<THREE.Texture | null>((resolve) => {
      textureLoader.load(
        entry.path,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          tex.needsUpdate = true;
          textureCache.set(entry.path, tex);
          resolve(tex);
        },
        undefined,
        () => {
          resolve(null);
        }
      );
    });
    pendingLoads.set(entry.path, promise);
  }

  if (onLoad) {
    pendingLoads.get(entry.path)?.then((tex) => {
      if (tex) onLoad(tex);
    });
  }

  return null;
}

export function loadPathTexture(
  path: string,
  onLoad?: (tex: THREE.Texture) => void
): THREE.Texture | null {
  const cached = textureCache.get(path);
  if (cached) {
    if (onLoad) onLoad(cached);
    return cached;
  }
  if (!pendingLoads.has(path)) {
    const promise = new Promise<THREE.Texture | null>((resolve) => {
      textureLoader.load(
        path,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          tex.needsUpdate = true;
          textureCache.set(path, tex);
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    });
    pendingLoads.set(path, promise);
  }
  if (onLoad) {
    pendingLoads.get(path)?.then((tex) => {
      if (tex) onLoad(tex);
    });
  }
  return null;
}

/**
 * Procedural warm pale stone-tile / alley flagstone papercraft floor texture
 * so the dark walnut tea stall and wooden merge board pop with high contrast.
 */
export function createStoneFlagstoneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm cream-stone base grout
    ctx.fillStyle = '#C9BCA8';
    ctx.fillRect(0, 0, 512, 512);

    const rows = 4;
    const cols = 4;
    const tileH = 512 / rows;
    const tileW = 512 / cols;
    const shades = ['#E4DAC9', '#DDD2BF', '#E8DFCF', '#D7CBB7', '#E0D5C3'];

    for (let r = 0; r < rows; r++) {
      const offsetX = r % 2 === 1 ? tileW * 0.5 : 0;
      for (let c = -1; c <= cols; c++) {
        const x = c * tileW + offsetX;
        const y = r * tileH;
        const shade = shades[(r * 5 + c + 7) % shades.length];
        ctx.fillStyle = shade;
        roundRect(ctx, x + 4, y + 4, tileW - 8, tileH - 8, 8);
        ctx.fill();

        // Subtle inner highlight along top-left edge
        ctx.strokeStyle = 'rgba(255, 250, 240, 0.45)';
        ctx.lineWidth = 2;
        roundRect(ctx, x + 6, y + 6, tileW - 12, tileH - 12, 6);
        ctx.stroke();

        // Subtle warm taupe stone bevel bottom-right
        ctx.strokeStyle = 'rgba(96, 78, 60, 0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 10, y + tileH - 6);
        ctx.lineTo(x + tileW - 6, y + tileH - 6);
        ctx.lineTo(x + tileW - 6, y + 10);
        ctx.stroke();
      }
    }

    // Subtle paper-stone grain speckles
    for (let i = 0; i < 900; i++) {
      const x = (i * 131) % 512;
      const y = (i * 211) % 512;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 252, 244, 0.14)' : 'rgba(92, 74, 58, 0.08)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 8);
  return tex;
}

/**
 * Procedural crimson & cream striped cloth awning texture.
 */
export function createAwningStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const stripeCount = 14;
    const stripeW = 512 / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#B94332' : '#F8EFE0';
      ctx.fillRect(i * stripeW, 0, stripeW + 1, 128);
    }
    // Subtle woven fabric horizontal threads
    ctx.fillStyle = 'rgba(74, 53, 37, 0.06)';
    for (let y = 0; y < 128; y += 6) {
      ctx.fillRect(0, y, 512, 2);
    }
    // Bottom stitched hem
    ctx.fillStyle = 'rgba(74, 53, 37, 0.22)';
    ctx.fillRect(0, 118, 512, 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural wooden hanging signboard texture: 巷口靈茶舖.
 */
export function createShopSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const drawSign = () => {
    if (!ctx) return;
    // Warm cream-parchment plaque
    ctx.fillStyle = '#FBF1DF';
    ctx.fillRect(0, 0, 512, 160);

    // Double ink border
    ctx.strokeStyle = '#4A3525';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.strokeStyle = '#B94332';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, 476, 124);

    // Title calligraphy
    ctx.fillStyle = '#4A3525';
    ctx.font = '900 62px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('巷口靈茶舖', 256, 82);
  };

  drawSign();
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    document.fonts.ready.then(() => {
      drawSign();
      tex.needsUpdate = true;
    });
  }
  return tex;
}

/**
 * Soft warm afternoon-twilight sky gradient for the 3D papercraft alley horizon.
 */
export function createSkyGradientTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#7E6A7C');
    grad.addColorStop(0.38, '#C89982');
    grad.addColorStop(0.72, '#F2C799');
    grad.addColorStop(1.0, '#F8DEC0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let cachedContactShadowTexture: THREE.CanvasTexture | null = null;

/**
 * Soft elliptical contact shadow texture for standees and board items (shared cached instance).
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTexture) {
    return cachedContactShadowTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(54, 37, 25, 0.58)');
    grad.addColorStop(0.55, 'rgba(54, 37, 25, 0.28)');
    grad.addColorStop(1, 'rgba(54, 37, 25, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.__sharedCache = true;
  cachedContactShadowTexture = tex;
  return tex;
}

/**
 * Builds a dilated, gap-free silhouette CanvasTexture from a loaded sprite texture
 * so PCFSoftShadowMap casts a single continuous character/item shadow with zero neck/head gaps.
 */
function getOrCreateDilatedSilhouetteTexture(
  assetKey: string,
  sourceTex: THREE.Texture
): THREE.CanvasTexture | null {
  const cached = silhouetteCache.get(assetKey);
  if (cached) return cached;

  const img = sourceTex.image as HTMLImageElement | HTMLCanvasElement | undefined;
  if (!img) return null;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);

  const imgData = ctx.getImageData(0, 0, size, size);
  const src = imgData.data;
  const mask = new Uint8Array(size * size);

  // Threshold low alpha so anti-aliased thin necks/edges are captured
  for (let i = 0; i < size * size; i++) {
    mask[i] = src[i * 4 + 3] > 24 ? 1 : 0;
  }

  // Morphological dilation (radius 3px) to bridge any thin neck/collar transparent gaps
  const dilated = new Uint8Array(size * size);
  const radius = 3;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let dy = -radius; dy <= radius && !hit; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= size) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= size) continue;
          if (dx * dx + dy * dy <= radius * radius + 1 && mask[ny * size + nx]) {
            hit = 1;
            break;
          }
        }
      }
      dilated[y * size + x] = hit;
    }
  }

  const outData = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const a = dilated[i] ? 255 : 0;
    outData.data[i * 4] = 255;
    outData.data[i * 4 + 1] = 255;
    outData.data[i * 4 + 2] = 255;
    outData.data[i * 4 + 3] = a;
  }
  ctx.putImageData(outData, 0, 0);

  const silTex = new THREE.CanvasTexture(canvas);
  silTex.userData.__sharedCache = true;
  silTex.needsUpdate = true;
  silhouetteCache.set(assetKey, silTex);
  return silTex;
}
export function createWoodTableTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#8F6240';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle plank bands
    const plankHeight = 128;
    for (let y = 0; y < 512; y += plankHeight) {
      const shade = (y / plankHeight) % 2 === 0 ? '#976946' : '#895D3C';
      ctx.fillStyle = shade;
      ctx.fillRect(0, y, 512, plankHeight);

      // Plank seam
      ctx.fillStyle = 'rgba(74, 53, 37, 0.35)';
      ctx.fillRect(0, y, 512, 3);

      // Wood grain lines
      for (let g = 0; g < 18; g++) {
        const gy = y + 8 + (g * (plankHeight - 14)) / 18;
        ctx.strokeStyle =
          g % 3 === 0 ? 'rgba(74, 53, 37, 0.14)' : 'rgba(255, 238, 214, 0.08)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        for (let x = 0; x <= 512; x += 64) {
          const wave = Math.sin((x + g * 37) * 0.022) * 3.5;
          ctx.lineTo(x, gy + wave);
        }
        ctx.stroke();
      }
    }

    // Subtle craft paper grain speckles
    for (let i = 0; i < 650; i++) {
      const x = (i * 97) % 512;
      const y = (i * 193) % 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,248,238,0.04)' : 'rgba(74,53,37,0.06)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 5);
  return tex;
}

/**
 * Procedural fallback token texture (cream die-cut badge + emoji) while WebP loads or for placeholders.
 */
export function createDieCutFallbackTexture(
  emoji: string,
  bgColor: string,
  label?: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);

    // Cream cardboard die-cut backing
    ctx.fillStyle = '#FFF8EE';
    roundRect(ctx, 18, 18, 220, 220, 44);
    ctx.fill();

    // Ink outline (#4A3525)
    ctx.strokeStyle = '#4A3525';
    ctx.lineWidth = 8;
    roundRect(ctx, 18, 18, 220, 220, 44);
    ctx.stroke();

    // Inner color circle
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.arc(128, 122, 78, 0, Math.PI * 2);
    ctx.fill();

    // Emoji
    ctx.font = '102px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 128, 124);

    if (label) {
      ctx.fillStyle = '#4A3525';
      ctx.font = 'bold 24px "Noto Sans TC", sans-serif';
      ctx.fillText(label.slice(0, 6), 128, 212);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSoftDustTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 244, 214, 0.95)');
    grad.addColorStop(0.45, 'rgba(255, 220, 150, 0.45)');
    grad.addColorStop(1, 'rgba(255, 220, 150, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createVignetteFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 80, 256, 256, 256);
    grad.addColorStop(0, 'rgba(255, 232, 195, 0.0)');
    grad.addColorStop(0.65, 'rgba(74, 53, 37, 0.14)');
    grad.addColorStop(1, 'rgba(54, 37, 25, 0.65)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export interface DieCutMeshOptions {
  assetKey: string;
  width: number;
  height: number;
  tiltX?: number;
  backingColor?: number;
  outlineColor?: number;
  label?: string;
  castShadow?: boolean;
  contactShadow?: boolean;
}

/**
 * Builds a 2.5D die-cut papercraft upright token/standee:
 * - Front textured art plane (with alphaTest for crisp die-cut silhouette)
 * - Cream cardboard backing layer slightly offset behind it
 * - Fine cardboard thickness rim
 * - Real-time shadow casting
 */
export function createDieCutPapercraftMesh(opts: DieCutMeshOptions): THREE.Group {
  const {
    assetKey,
    width,
    height,
    tiltX = -0.38,
    backingColor = 0xfff8ee,
    label,
    castShadow = true,
    contactShadow = false,
  } = opts;

  const group = new THREE.Group();
  group.userData.__disposed = false;
  const pivot = new THREE.Group();
  pivot.rotation.x = tiltX;
  group.add(pivot);

  if (contactShadow) {
    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(width * 0.86, width * 0.48);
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
  }

  const entry = getAssetEntry(assetKey);
  const fallbackTex = createDieCutFallbackTexture(
    entry.fallbackEmoji,
    entry.fallbackColor,
    label
  );

  const frontGeo = new THREE.PlaneGeometry(width, height);
  const frontMat = new THREE.MeshStandardMaterial({
    map: fallbackTex,
    transparent: true,
    alphaTest: 0.28,
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const frontMesh = new THREE.Mesh(frontGeo, frontMat);
  frontMesh.position.set(0, height * 0.5, 0.024);
  frontMesh.castShadow = false;
  frontMesh.receiveShadow = false;
  pivot.add(frontMesh);

  // Cream cardboard backing thickness layer (single unified shadow caster)
  const backGeo = new THREE.PlaneGeometry(width * 1.03, height * 1.03);
  const backMat = new THREE.MeshStandardMaterial({
    map: fallbackTex,
    color: backingColor,
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.9,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const backMesh = new THREE.Mesh(backGeo, backMat);
  backMesh.position.set(0, height * 0.5, -0.014);
  backMesh.castShadow = castShadow;
  pivot.add(backMesh);

  // Mid cardboard core layer for 2.5D thickness
  const coreMat = new THREE.MeshStandardMaterial({
    map: fallbackTex,
    color: 0xd8b892,
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const coreMesh = new THREE.Mesh(backGeo, coreMat);
  coreMesh.position.set(0, height * 0.5, 0.004);
  coreMesh.castShadow = false;
  pivot.add(coreMesh);

  // Load real WebP texture asynchronously and hot-swap onto front/back/core + dilated shadow depth
  loadAssetTexture(assetKey, (tex) => {
    if (group.userData.__disposed) {
      return;
    }
    frontMat.map = tex;
    frontMat.needsUpdate = true;
    backMat.map = tex;
    backMat.needsUpdate = true;
    coreMat.map = tex;
    coreMat.needsUpdate = true;

    if (castShadow) {
      const silTex = getOrCreateDilatedSilhouetteTexture(assetKey, tex);
      if (silTex) {
        backMesh.customDepthMaterial = new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking,
          map: silTex,
          alphaTest: 0.5,
        });
      }
    }

    fallbackTex.dispose();
  });

  return group;
}

/**
 * Recursively disposes geometries, materials, and per-instance CanvasTextures
 * (while preserving shared WebP & silhouette textures in cache).
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    obj.userData.__disposed = true;
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
      obj.geometry.dispose();
      if (obj instanceof THREE.Mesh && obj.customDepthMaterial) {
        obj.customDepthMaterial.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        const mappedMat = mat as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.PointsMaterial;
        if (
          mappedMat.map &&
          mappedMat.map instanceof THREE.CanvasTexture &&
          !mappedMat.map.userData?.__sharedCache
        ) {
          mappedMat.map.dispose();
        }
        mat.dispose();
      }
    }
  });
}

/**
 * Disposes all children of a Three.js Group and clears it.
 */
export function clearAndDisposeGroup(group: THREE.Group): void {
  for (const child of group.children) {
    disposeObject3D(child);
  }
  group.clear();
}

/**
 * Creates a small wooden base stand for standees / jokers so they sit naturally on surfaces.
 */
export function createWoodenStandBase(width: number, depth: number): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(width * 0.45, width * 0.5, 0.07, 16);
  geo.scale(1, 1, depth / Math.max(0.01, width));
  const mat = new THREE.MeshStandardMaterial({
    color: 0xb68150,
    roughness: 0.78,
    metalness: 0.05,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.035;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
