import * as THREE from 'three';
import { getAssetEntry, shouldRenderRealAsset } from '../../data';

export const cosmeticTextureCache = new Map<string, THREE.Texture>();

export function getTextureMaxAnisotropy(): number {
  return textureMaxAnisotropy;
}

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

export function getOrCreateDilatedSilhouetteTexture(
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

export function disposeCachedTextures(): void {
  for (const tex of textureCache.values()) {
    tex.dispose();
  }
  textureCache.clear();
  for (const tex of silhouetteCache.values()) {
    tex.dispose();
  }
  silhouetteCache.clear();
  for (const tex of cosmeticTextureCache.values()) {
    tex.dispose();
  }
  cosmeticTextureCache.clear();
  pendingLoads.clear();
}
