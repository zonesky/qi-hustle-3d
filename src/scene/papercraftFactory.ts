import * as THREE from 'three';
import { getAssetEntry, shouldRenderRealAsset } from '../data/assetsManifest';

const textureCache = new Map<string, THREE.Texture>();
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
 * Procedural warm wood-grain tabletop texture so the workshop desk feels tactile and seamless.
 */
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
  } = opts;

  const group = new THREE.Group();
  group.userData.__disposed = false;
  const pivot = new THREE.Group();
  pivot.rotation.x = tiltX;
  group.add(pivot);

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
  frontMesh.castShadow = true;
  frontMesh.receiveShadow = false;
  pivot.add(frontMesh);

  // Cream cardboard backing thickness layer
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
  backMesh.castShadow = true;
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
  pivot.add(coreMesh);

  // Load real WebP texture asynchronously and hot-swap onto front/back/core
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
    fallbackTex.dispose();
  });

  return group;
}

/**
 * Recursively disposes geometries, materials, and per-instance CanvasTextures
 * (while preserving shared WebP textures in textureCache).
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    obj.userData.__disposed = true;
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        const mappedMat = mat as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.PointsMaterial;
        if (mappedMat.map && mappedMat.map instanceof THREE.CanvasTexture) {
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
