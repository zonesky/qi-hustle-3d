import * as THREE from 'three';
import { getAssetEntry, shouldRenderRealAsset } from '../data/assetsManifest';
import { CHARACTER_RIGS, COSMETIC_ITEMS_BY_ID, COSMETIC_SLOT_SIZE_RATIO } from '../data/gacha';
import type { CharacterLoadout, CosmeticSlot } from '../types/cosmetics';

const textureCache = new Map<string, THREE.Texture>();
const silhouetteCache = new Map<string, THREE.CanvasTexture>();
const pendingLoads = new Map<string, Promise<THREE.Texture | null>>();
const textureLoader = new THREE.TextureLoader();
let textureMaxAnisotropy = 8;

export function setTextureMaxAnisotropy(maxAniso: number): void {
  textureMaxAnisotropy = Math.max(1, Math.min(16, Math.floor(maxAniso)));
  for (const tex of textureCache.values()) {
    tex.anisotropy = textureMaxAnisotropy;
    tex.needsUpdate = true;
  }
  for (const tex of cosmeticTextureCache.values()) {
    tex.anisotropy = textureMaxAnisotropy;
    tex.needsUpdate = true;
  }
}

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
          tex.anisotropy = textureMaxAnisotropy;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = true;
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
          tex.anisotropy = textureMaxAnisotropy;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = true;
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
    // Warm handcrafted matte-vinyl wooden plaque background with soft top-to-bottom lighting
    const bgGrad = ctx.createLinearGradient(0, 0, 0, 160);
    bgGrad.addColorStop(0, '#FFF9EE');
    bgGrad.addColorStop(0.65, '#F8EBD4');
    bgGrad.addColorStop(1, '#EAD4B2');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 512, 160);

    // Soft carved rounded inner molding frame
    const drawRoundRect = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    };
    ctx.strokeStyle = '#5A3A26';
    ctx.lineWidth = 10;
    drawRoundRect(8, 8, 496, 144, 18);
    ctx.stroke();

    ctx.strokeStyle = '#C8553D';
    ctx.lineWidth = 3.5;
    drawRoundRect(20, 20, 472, 120, 12);
    ctx.stroke();

    // Brass corner studs matching miniature vinyl toy aesthetic
    for (const [cx, cy] of [[34, 34], [478, 34], [34, 126], [478, 126]]) {
      ctx.fillStyle = '#E6B24C';
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5A3A26';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Soft warm emboss + crisp calligraphy
    ctx.font = '900 62px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 250, 240, 0.85)';
    ctx.fillText('巷口靈茶舖', 256, 85);
    ctx.fillStyle = '#4A3525';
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
  texturePathOverride?: string;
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
    texturePathOverride,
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

  const applyTexture = (tex: THREE.Texture, silKey: string) => {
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
      const silTex = getOrCreateDilatedSilhouetteTexture(silKey, tex);
      if (silTex) {
        backMesh.customDepthMaterial = new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking,
          map: silTex,
          alphaTest: 0.5,
        });
      }
    }

    if (!group.userData.__fallbackDisposed) {
      group.userData.__fallbackDisposed = true;
      fallbackTex.dispose();
    }
  };

  group.userData.__applyStandeeTexture = applyTexture;

  // Load real WebP texture asynchronously and hot-swap onto front/back/core + dilated shadow depth
  if (texturePathOverride) {
    loadPathTexture(texturePathOverride, (tex) => applyTexture(tex, texturePathOverride));
  } else {
    loadAssetTexture(assetKey, (tex) => applyTexture(tex, assetKey));
  }

  return group;
}

/**
 * Hot-swaps the standee texture on an existing die-cut standee group (or its child standee)
 * so native Kontext expressions and outfits update live on the 3D diorama stage.
 */
export function updateDieCutStandeeTexturePath(root: THREE.Object3D, texturePath: string): void {
  if (!texturePath) return;
  const targets: Array<(tex: THREE.Texture, silKey: string) => void> = [];
  root.traverse((obj) => {
    const fn = obj.userData?.__applyStandeeTexture;
    if (typeof fn === 'function') {
      targets.push(fn as (tex: THREE.Texture, silKey: string) => void);
    }
  });
  if (targets.length === 0) return;
  loadPathTexture(texturePath, (tex) => {
    for (const apply of targets) {
      apply(tex, texturePath);
    }
  });
}

/**
 * Recursively disposes geometries, materials, and per-instance CanvasTextures
 * (while preserving shared WebP & silhouette textures in cache).
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    obj.userData.__disposed = true;
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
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

/**
 * Unified Live-3D Matte-Vinyl miniature recycle bucket (`ui_recycle_tray.webp`)
 * mounted on a warm wooden stand with animated hover-tilt pivot & golden floor glow ring.
 */
export function createPapercraftTrashCan(): {
  group: THREE.Group;
  lidPivot: THREE.Group;
  glowRing: THREE.Mesh;
} {
  const group = new THREE.Group();

  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.0, 0);

  const bucketStandee = createDieCutPapercraftMesh({
    assetKey: 'ui_recycle_tray',
    width: 1.12,
    height: 1.12,
    tiltX: -0.22,
    label: '回收盆',
    contactShadow: true,
  });
  lidPivot.add(bucketStandee);
  group.add(lidPivot);

  // Invisible generous hit-volume cylinder so dragging items onto the bucket feels effortless
  const hitProxy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.52, 0.48, 0.96, 12),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  hitProxy.position.y = 0.50;
  group.add(hitProxy);

  // Warm floor highlight glow ring (shown on drag hover)
  const glowRing = new THREE.Mesh(
    new THREE.RingGeometry(0.44, 0.64, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffd24c,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  glowRing.rotation.x = -Math.PI / 2;
  glowRing.position.y = 0.02;
  group.add(glowRing);

  return { group, lidPivot, glowRing };
}

/**
 * Unified Live-3D Matte-Vinyl vintage tea shop cash register (`prop_cash_register.webp`).
 */
export function createPapercraftCashRegister(): THREE.Group {
  const group = new THREE.Group();
  const standee = createDieCutPapercraftMesh({
    assetKey: 'prop_cash_register',
    width: 0.92,
    height: 0.86,
    tiltX: -0.14,
    label: '收銀機',
    contactShadow: true,
  });
  group.add(standee);
  return group;
}

/**
 * Builds a crisp 3D rounded-cap dashed corridor route (6-8px visual width) with dark cocoa (#4A3525) underlay,
 * stepping dots, and directional chevron along `points` (§5.4).
 */
export function createCorridorPathVisual(params: {
  points: THREE.Vector3[];
  colorHex: number;
  spiritVeinIndices?: number[];
}): THREE.Group {
  const { points, colorHex, spiritVeinIndices = [] } = params;
  const group = new THREE.Group();
  if (points.length < 2) return group;

  const underlayMat = new THREE.MeshBasicMaterial({
    color: 0x4a3525,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const lineMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const dotMat = new THREE.MeshBasicMaterial({
    color: 0xfff8ee,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const veinMat = new THREE.MeshBasicMaterial({
    color: 0x4ce8ff,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });

  const y = 0.256;
  const dashWidth = 0.088;
  const underlayWidth = 0.135;
  const capRadius = dashWidth / 2;
  const underlayCapRadius = underlayWidth / 2;
  const dashStep = 0.24;
  const dashLen = 0.12;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len > 0.02) {
      const angle = Math.atan2(dz, dx);
      const ux = dx / len;
      const uz = dz / len;
      // Continuous subtle dark cocoa underlay rail for crisp figure-ground separation
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(len, 0.016, underlayWidth),
        underlayMat
      );
      rail.position.set((a.x + b.x) / 2, y - 0.004, (a.z + b.z) / 2);
      rail.rotation.y = -angle;
      group.add(rail);

      // Rounded-cap bright dashes on top
      const count = Math.max(2, Math.floor(len / dashStep));
      for (let d = 0; d < count; d++) {
        const t = (d + 0.5) / count;
        const cx = a.x + dx * t;
        const cz = a.z + dz * t;
        const seg = new THREE.Mesh(
          new THREE.BoxGeometry(dashLen, 0.024, dashWidth),
          lineMat
        );
        seg.position.set(cx, y + 0.004, cz);
        seg.rotation.y = -angle;
        group.add(seg);

        // Rounded end-caps on each dash
        const halfD = dashLen / 2;
        for (const dir of [-1, 1]) {
          const cap = new THREE.Mesh(
            new THREE.CylinderGeometry(capRadius, capRadius, 0.024, 10),
            lineMat
          );
          cap.position.set(cx + ux * halfD * dir, y + 0.004, cz + uz * halfD * dir);
          group.add(cap);

          const uCap = new THREE.Mesh(
            new THREE.CylinderGeometry(underlayCapRadius, underlayCapRadius, 0.016, 10),
            underlayMat
          );
          uCap.position.set(cx + ux * halfD * dir, y - 0.004, cz + uz * halfD * dir);
          group.add(uCap);
        }
      }
    }
  }

  // Stepping dots at intermediate corridor cells
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const outerDot = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.03, 16), underlayMat);
    outerDot.position.set(p.x, y + 0.003, p.z);
    group.add(outerDot);

    const midDot = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.034, 14), lineMat);
    midDot.position.set(p.x, y + 0.006, p.z);
    group.add(midDot);

    const innerDot = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.038, 12), dotMat);
    innerDot.position.set(p.x, y + 0.009, p.z);
    group.add(innerDot);
  }

  // Spirit vein cyan sparkle rings on touched spirit-vein cells
  for (const idx of spiritVeinIndices) {
    const p = points[idx];
    if (!p) continue;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.25, 20), veinMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.x, y + 0.015, p.z);
    group.add(ring);
  }

  // Directional chevron pointing into the final target cell
  const prev = points[points.length - 2];
  const end = points[points.length - 1];
  const angle = Math.atan2(end.z - prev.z, end.x - prev.x);
  const chevronBack = new THREE.Mesh(new THREE.ConeGeometry(0.175, 0.29, 4), underlayMat);
  chevronBack.position.set(
    end.x - Math.cos(angle) * 0.24,
    y + 0.015,
    end.z - Math.sin(angle) * 0.24
  );
  chevronBack.rotation.z = -Math.PI / 2;
  chevronBack.rotation.y = -angle;
  group.add(chevronBack);

  const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.24, 4), lineMat);
  chevron.position.set(
    end.x - Math.cos(angle) * 0.24,
    y + 0.022,
    end.z - Math.sin(angle) * 0.24
  );
  chevron.rotation.z = -Math.PI / 2;
  chevron.rotation.y = -angle;
  group.add(chevron);

  return group;
}

/**
 * Builds a rounded-cap dashed crimson line with dark cocoa (#4A3525) underlay from `from` to `to`
 * plus a bold 3D `✕` marker at `to` (§5.4).
 */
export function createBlockedRouteVisual(from: THREE.Vector3, to: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  const underlayMat = new THREE.MeshBasicMaterial({
    color: 0x4a3525,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const redMat = new THREE.MeshBasicMaterial({
    color: 0xe8483c,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });

  const y = 0.265;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx);

  if (dist > 0.15) {
    const step = 0.26;
    const dashLen = 0.13;
    const count = Math.max(1, Math.floor((dist - 0.2) / step));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const cx = from.x + dx * t;
      const cz = from.z + dz * t;
      const uDash = new THREE.Mesh(new THREE.BoxGeometry(dashLen + 0.04, 0.022, 0.13), underlayMat);
      uDash.position.set(cx, y - 0.004, cz);
      uDash.rotation.y = -angle;
      group.add(uDash);

      const dash = new THREE.Mesh(new THREE.BoxGeometry(dashLen, 0.028, 0.085), redMat);
      dash.position.set(cx, y + 0.002, cz);
      dash.rotation.y = -angle;
      group.add(dash);
    }
  }

  // Bold 3D X cross marker with #4A3525 dark cocoa outline on the blocked target cell
  for (const rot of [Math.PI / 4, -Math.PI / 4]) {
    const uBar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.032, 0.16), underlayMat);
    uBar.position.set(to.x, y + 0.008, to.z);
    uBar.rotation.y = rot;
    group.add(uBar);

    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.105), redMat);
    bar.position.set(to.x, y + 0.016, to.z);
    bar.rotation.y = rot;
    group.add(bar);
  }

  return group;
}

const cosmeticTextureCache = new Map<string, THREE.Texture>();
const cosmeticTextureLoader = new THREE.TextureLoader();

function getCosmeticTexture(assetPath: string): THREE.Texture {
  const existing = cosmeticTextureCache.get(assetPath);
  if (existing) return existing;
  const tex = cosmeticTextureLoader.load(assetPath);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = textureMaxAnisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  cosmeticTextureCache.set(assetPath, tex);
  return tex;
}

const SLOT_Z_OFFSET: Record<CosmeticSlot, number> = {
  mount: -0.048,
  aura_back: -0.036,
  outfit: 0.038,
  expression: 0.042,
  face_acc: 0.046,
  headgear: 0.052,
  held_prop: 0.058,
  pet_follower: 0.064,
};

/**
 * Builds a 3D papercraft cosmetic layer group aligned strictly 1:1 to `CHARACTER_RIGS[charId]`
 * and sharing the exact same `pivot.rotation.x = tiltX` & `COSMETIC_SLOT_SIZE_RATIO` as the
 * 2D Wardrobe Preview so equipped items match identically with zero parallax drift (§4.9, §9-5).
 */
export function createCosmeticsOverlayGroup(params: {
  characterId: string;
  loadout: CharacterLoadout | undefined;
  standeeWidth: number;
  standeeHeight: number;
  tiltX?: number;
  suppressExpression?: boolean;
}): THREE.Group {
  const {
    characterId,
    loadout,
    standeeWidth,
    standeeHeight,
    tiltX = -0.08,
    suppressExpression = false,
  } = params;
  const group = new THREE.Group();
  group.name = 'cosmetics_overlay';
  const rig = CHARACTER_RIGS[characterId];
  if (!rig || !loadout) return group;

  const pivot = new THREE.Group();
  pivot.rotation.x = tiltX;
  group.add(pivot);

  for (const [slotKey, itemId] of Object.entries(loadout.equipped)) {
    if (!itemId) continue;
    const slot = slotKey as CosmeticSlot;
    if (suppressExpression && slot === 'expression') continue;
    const item = COSMETIC_ITEMS_BY_ID[itemId];
    if (!item) continue;
    if (item.renderMode === 'character_variant' && item.perCharacterAssets?.[characterId]) {
      continue;
    }
    const anchor = rig.anchors[slot];
    if (!anchor) continue;

    const tex = getCosmeticTexture(item.assetPath);
    const scale = (anchor.scale ?? 1.0) * (item.physicalScale ?? 1.0);
    const ax = item.attachPoint?.x ?? 0.5;
    const ay = item.attachPoint?.y ?? 0.5;
    const layerZ = item.renderBehind ? -0.026 : SLOT_Z_OFFSET[slot];

    const effX = anchor.x + (item.anchorOffset?.x ?? 0);
    const effY = anchor.y + (item.anchorOffset?.y ?? 0);
    const anchorWorldX = ((effX - 128) / 256) * standeeWidth;
    const anchorWorldY = ((256 - effY) / 256) * standeeHeight;

    const baseRatio = item.fullCanvas
      ? 1.0
      : item.replacesBaseBody
      ? 0.58
      : COSMETIC_SLOT_SIZE_RATIO[slot];
    const planeW = standeeWidth * baseRatio * scale;
    const planeH = standeeHeight * baseRatio * scale;

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      alphaTest: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), mat);
    const posX = anchorWorldX + (0.5 - ax) * planeW;
    const posY = anchorWorldY + (ay - 0.5) * planeH;
    mesh.position.set(posX, posY, layerZ);
    if (anchor.rotation) {
      mesh.rotation.z = -(anchor.rotation * Math.PI) / 180;
    }
    pivot.add(mesh);

    if (slot === 'mount' && item.contactShadow) {
      const shadowGeo = new THREE.CircleGeometry(standeeWidth * 0.28, 24);
      const shadowMat = new THREE.MeshBasicMaterial({
        color: 0x4a3525,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.scale.set(1.0, 0.35, 1.0);
      shadowMesh.position.set(anchorWorldX, Math.max(0.04, anchorWorldY), SLOT_Z_OFFSET.mount + 0.008);
      pivot.add(shadowMesh);
    }
  }

  return group;
}

/**
 * Physical 3D handcrafted papercraft Gacha Machine ("機緣販賣機") standing beside the tea counter (§7.1, §9-1).
 */
export function createPapercraftGachaMachine(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'gacha_machine';
  group.userData = { interactiveKind: 'gacha_machine' };

  const standee = createDieCutPapercraftMesh({
    assetKey: 'prop_gacha_machine',
    width: 1.72,
    height: 2.12,
    tiltX: -0.10,
    label: '機緣販賣機',
    contactShadow: true,
  });
  standee.position.y = 0.0;
  group.add(standee);

  // Invisible click hit-box for reliable pointer interaction
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(1.16, 2.05, 0.72),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  hitBox.position.y = 1.05;
  group.add(hitBox);

  group.traverse((obj) => {
    obj.userData.interactiveKind = 'gacha_machine';
  });

  return group;
}

/**
 * Unified Live-3D Matte-Vinyl street Race Notice Board ("檢定公告欄") standing beside the tea counter (§7.1, §9-1).
 */
export function createPapercraftRaceBoard(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'race_board';
  group.userData = { interactiveKind: 'race_board' };

  const standee = createDieCutPapercraftMesh({
    assetKey: 'prop_race_board',
    width: 1.74,
    height: 2.04,
    tiltX: -0.10,
    label: '檢定公告欄',
    contactShadow: true,
  });
  standee.position.y = 0.0;
  group.add(standee);

  // Invisible click hit-box for reliable pointer interaction
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(1.22, 1.98, 0.66),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  hitBox.position.y = 1.02;
  group.add(hitBox);

  group.traverse((obj) => {
    obj.userData.interactiveKind = 'race_board';
  });

  return group;
}
