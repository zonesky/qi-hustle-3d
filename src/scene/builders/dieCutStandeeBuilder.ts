import * as THREE from 'three';
import {
  CHARACTER_RIGS,
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SLOT_SIZE_RATIO,
  getAssetEntry,
} from '../../data';
import type { CharacterLoadout, CosmeticSlot } from '../../types/cosmetics';
import {
  cosmeticTextureCache,
  getOrCreateDilatedSilhouetteTexture,
  getTextureMaxAnisotropy,
  loadAssetTexture,
  loadPathTexture,
} from '../textures/textureCache';
import {
  createContactShadowTexture,
  createDieCutFallbackTexture,
} from '../textures/proceduralTextures';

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
  feetOffsetFrac?: number;
  /**
   * Renders pre-shaded sculpted-clay item artwork as a single razor-sharp unlit sRGB plane
   * (no double-lighting muddiness, no ACES desaturation, no triple-cardboard edge fringing).
   */
  crispUnlit?: boolean;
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
    feetOffsetFrac = 0,
    crispUnlit = false,
  } = opts;

  const group = new THREE.Group();
  group.userData.__disposed = false;
  const pivot = new THREE.Group();
  pivot.rotation.x = tiltX;
  if (feetOffsetFrac !== 0) {
    pivot.position.y = -height * feetOffsetFrac;
  }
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
  const frontMat = crispUnlit
    ? new THREE.MeshBasicMaterial({
        map: fallbackTex,
        transparent: true,
        alphaTest: 0.08,
        toneMapped: false,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshStandardMaterial({
        map: fallbackTex,
        transparent: true,
        alphaTest: 0.28,
        roughness: 0.72,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });

  const frontMesh = new THREE.Mesh(frontGeo, frontMat);
  frontMesh.position.set(0, height * 0.5, crispUnlit ? 0.01 : 0.024);
  frontMesh.castShadow = false;
  frontMesh.receiveShadow = false;
  pivot.add(frontMesh);

  let backMesh: THREE.Mesh | null = null;
  let backMat: THREE.MeshStandardMaterial | null = null;
  let coreMat: THREE.MeshStandardMaterial | null = null;

  if (!crispUnlit) {
    // Cream cardboard backing thickness layer (single unified shadow caster)
    const backGeo = new THREE.PlaneGeometry(width * 1.03, height * 1.03);
    backMat = new THREE.MeshStandardMaterial({
      map: fallbackTex,
      color: backingColor,
      transparent: true,
      alphaTest: 0.25,
      roughness: 0.9,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.position.set(0, height * 0.5, -0.014);
    backMesh.castShadow = castShadow;
    pivot.add(backMesh);

    // Mid cardboard core layer for 2.5D thickness
    coreMat = new THREE.MeshStandardMaterial({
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
  }

  const applyTexture = (tex: THREE.Texture, silKey: string) => {
    if (group.userData.__disposed) {
      return;
    }
    frontMat.map = tex;
    frontMat.needsUpdate = true;
    if (backMat) {
      backMat.map = tex;
      backMat.needsUpdate = true;
    }
    if (coreMat) {
      coreMat.map = tex;
      coreMat.needsUpdate = true;
    }

    if (castShadow && backMesh) {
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
  // Always dispatch via group.userData.__applyStandeeTexture so caller overrides (e.g. oolong tint)
  // are never overwritten by a late-arriving async texture callback.
  const dispatchApply = (tex: THREE.Texture, silKey: string) => {
    const fn = group.userData.__applyStandeeTexture;
    if (typeof fn === 'function') {
      (fn as (t: THREE.Texture, k: string) => void)(tex, silKey);
    } else {
      applyTexture(tex, silKey);
    }
  };
  if (texturePathOverride) {
    loadPathTexture(texturePathOverride, (tex) => dispatchApply(tex, texturePathOverride));
  } else {
    loadAssetTexture(assetKey, (tex) => dispatchApply(tex, assetKey));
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

const cosmeticTextureLoader = new THREE.TextureLoader();

function getCosmeticTexture(assetPath: string): THREE.Texture {
  const existing = cosmeticTextureCache.get(assetPath);
  if (existing) return existing;
  const tex = cosmeticTextureLoader.load(assetPath);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = getTextureMaxAnisotropy();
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

const MOUNT_FG_Z_OFFSET = 0.036;

/**
 * Applies the active mount's unified `riderTransform` (elevation + horizontal seat shift + scale
 * around the character's foot pivot) to a 3D die-cut standee mesh so 3D matches 2D 1:1.
 */
export function applyMountRiderTransformToStandee(
  standee: THREE.Object3D,
  params: {
    characterId: string;
    loadout: CharacterLoadout | undefined;
    standeeWidth: number;
    standeeHeight: number;
    baseY?: number;
  }
): void {
  const { characterId, loadout, standeeWidth, standeeHeight, baseY = 0 } = params;
  const rig = CHARACTER_RIGS[characterId];
  const mountId = loadout?.equipped.mount;
  const mountItem = mountId ? COSMETIC_ITEMS_BY_ID[mountId] : undefined;
  const rScale = mountItem?.riderTransform?.scale ?? 1.0;
  const rOffX = mountItem?.riderTransform?.offsetX ?? 0;
  const rOffY = mountItem?.riderTransform?.offsetY ?? 0;

  // Pivot in 3D standee local coordinates: bottom of plane is y=0, top is y=standeeHeight
  const pivotYFrac = rig ? (256 - rig.pivot.y) / 256 : 0.125;
  const pivotWorldY = pivotYFrac * standeeHeight;

  const worldDx = (rOffX / 256) * standeeWidth;
  const worldDy = (-rOffY / 256) * standeeHeight;

  // Scaling around pivotWorldY: y' = pivotWorldY + (y - pivotWorldY) * rScale + worldDy
  standee.scale.set(rScale, rScale, 1);
  standee.position.x = worldDx;
  standee.position.y = baseY + pivotWorldY * (1 - rScale) + worldDy;
}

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

  const mountItem = loadout.equipped.mount
    ? COSMETIC_ITEMS_BY_ID[loadout.equipped.mount]
    : undefined;
  const rOffX = mountItem?.riderTransform?.offsetX ?? 0;
  const rOffY = mountItem?.riderTransform?.offsetY ?? 0;
  const rScale = mountItem?.riderTransform?.scale ?? 1.0;

  for (const [slotKey, itemId] of Object.entries(loadout.equipped)) {
    if (!itemId) continue;
    const slot = slotKey as CosmeticSlot;
    if (suppressExpression && slot === 'expression') continue;
    const item = COSMETIC_ITEMS_BY_ID[itemId];
    if (!item) continue;
    // Never paste a character_variant full standee as a floating attached prop overlay
    if (item.renderMode === 'character_variant') {
      continue;
    }
    const anchor = rig.anchors[slot];
    if (!anchor) continue;

    const resolvedPath = item.perCharacterAssets?.[characterId] ?? item.assetPath;
    const tex = getCosmeticTexture(resolvedPath);
    const followsRider = slot !== 'mount' && slot !== 'pet_follower';
    const riderScale = followsRider ? rScale : 1.0;
    const scale = item.fullCanvas
      ? (item.physicalScale ?? 1.0) * riderScale
      : (anchor.scale ?? 1.0) * (item.physicalScale ?? 1.0) * riderScale;
    const ax = item.attachPoint?.x ?? 0.5;
    const ay = item.attachPoint?.y ?? 0.5;
    const layerZ = item.renderBehind ? -0.026 : SLOT_Z_OFFSET[slot];

    const rawEffX = item.fullCanvas
      ? 128 + (item.anchorOffset?.x ?? 0)
      : anchor.x + (item.anchorOffset?.x ?? 0);
    const rawEffY = item.fullCanvas
      ? 128 + (item.anchorOffset?.y ?? 0)
      : anchor.y + (item.anchorOffset?.y ?? 0);
    const effX = followsRider
      ? rig.pivot.x + (rawEffX - rig.pivot.x) * rScale + rOffX
      : rawEffX;
    const effY = followsRider
      ? rig.pivot.y + (rawEffY - rig.pivot.y) * rScale + rOffY
      : rawEffY;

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
    if (!item.fullCanvas && anchor.rotation) {
      mesh.rotation.z = -(anchor.rotation * Math.PI) / 180;
    }
    pivot.add(mesh);

    // Optional 2.5D mount foreground occlusion layer crossing in front of the character standee
    if (slot === 'mount' && item.foregroundAssetPath) {
      const fgTex = getCosmeticTexture(item.foregroundAssetPath);
      const fgMat = new THREE.MeshBasicMaterial({
        map: fgTex,
        transparent: true,
        alphaTest: 0.05,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const fgMesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), fgMat);
      fgMesh.position.set(posX, posY, MOUNT_FG_Z_OFFSET);
      if (anchor.rotation) {
        fgMesh.rotation.z = -(anchor.rotation * Math.PI) / 180;
      }
      pivot.add(fgMesh);
    }

    if (slot === 'mount' && item.contactShadow) {
      const shadowGeo = new THREE.CircleGeometry(standeeWidth * 0.24 * rScale, 24);
      const shadowMat = new THREE.MeshBasicMaterial({
        color: 0x4a3525,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.scale.set(1.0, 0.35, 1.0);
      const shadowX = ((anchor.x + rOffX - 128) / 256) * standeeWidth;
      const shadowY256 = rig.pivot.y + (item.contactShadowOffsetY ?? rOffY);
      const shadowWorldY = ((256 - shadowY256) / 256) * standeeHeight;
      shadowMesh.position.set(shadowX, Math.max(0.04, shadowWorldY), SLOT_Z_OFFSET.mount + 0.008);
      pivot.add(shadowMesh);
    }
  }

  return group;
}

/**
 * Physical 3D handcrafted papercraft Gacha Machine ("機緣販賣機") standing beside the tea counter (§7.1, §9-1).
 */
