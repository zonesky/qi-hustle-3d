import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DisposalRegistry } from '../core/disposalRegistry';
import { disposeObject3D } from '../papercraftFactory';
import { MATERIAL_PBR_TIERS } from './lightingRig';
import {
  ALL_GLB_PROP_MANIFEST,
  GLB_MANIFEST_URL,
  resolveMaterialTierForName,
  type GlbPropId,
  type GlbPropSpec,
  type GlbRuntimeManifest,
} from './glbPropManifest';

/** Minimum warm ink albedo floor (#4A3525 in linear space proxy) to forbid pure #000000. */
const WARM_INK_FLOOR = new THREE.Color('#4A3525');

/**
 * Enhances a `.glb` `MeshStandardMaterial` with a lightweight handcrafted miniature clay/wood shader:
 * - Soft warm golden rim-light along silhouette edges (studio tabletop diorama photography glow)
 * - Warm tea-brown shadow fill lifting cold neutral grays toward the `#4A3525` ink art bible
 * - Subtle world-space matte micro-grain eliminating sterile CG plastic flatness
 */
export function applyMiniatureCraftShader(mat: THREE.MeshStandardMaterial): void {
  if (mat.userData?.__miniatureCraftShader) return;
  mat.userData = { ...(mat.userData ?? {}), __miniatureCraftShader: true };

  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () =>
    `${prevKey ? prevKey() : ''}|miniature_craft_v1`;

  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile(shader, renderer);
    }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCraftWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 craftWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  craftWp = instanceMatrix * craftWp;
#endif
craftWp = modelMatrix * craftWp;
vCraftWorldPos = craftWp.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCraftWorldPos;
float craftHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}`
      )
      .replace(
        '#include <dithering_fragment>',
        `// Handcrafted miniature clay/wood finish: warm rim glow + warm tea-brown shadow lift + micro-grain
vec3 craftViewDir = normalize( vViewPosition );
float craftNdotV = clamp( dot( normalize( normal ), craftViewDir ), 0.0, 1.0 );
float craftRim = pow( 1.0 - craftNdotV, 2.75 );
vec3 craftWarmRim = vec3( 1.0, 0.86, 0.64 ) * ( craftRim * 0.16 );
float craftLuma = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
float craftShadowMask = smoothstep( 0.32, 0.04, craftLuma );
vec3 craftWarmShadowLift = vec3( 0.042, 0.024, 0.014 ) * craftShadowMask;
float craftGrain = ( craftHash31( floor( vCraftWorldPos * 96.0 ) ) - 0.5 ) * 0.022;
gl_FragColor.rgb = max( vec3( 0.0 ), gl_FragColor.rgb + craftWarmRim + craftWarmShadowLift + craftGrain );
#include <dithering_fragment>`
      );
  };
}

export interface GlbNormalizationReport {
  scale: number;
  boundsSize: THREE.Vector3;
  triangleCount: number;
  drawCallCount: number;
}

export interface GlbMountOptions {
  id: GlbPropId;
  hostGroup: THREE.Group;
  fallbackGroup: THREE.Object3D;
  disposals?: DisposalRegistry;
  /** Optional explicit URL (e.g. unit test / debug preview), bypassing manifest lookup. */
  overrideUrl?: string;
  /** Optional callback after the GLB model has replaced the procedural fallback. */
  onMounted?: (model: THREE.Group, report: GlbNormalizationReport) => void;
}

export interface GlbInstanceTransform {
  position: THREE.Vector3;
  rotationY?: number;
  scale?: number | THREE.Vector3;
}

export interface GlbInstancedMountOptions {
  id: GlbPropId;
  hostGroup: THREE.Group;
  fallbackGroup: THREE.Object3D;
  instances: GlbInstanceTransform[];
  disposals?: DisposalRegistry;
  /** Optional explicit URL (e.g. unit test / debug preview), bypassing manifest lookup. */
  overrideUrl?: string;
  /** Optional callback after the instanced GLB meshes have replaced the procedural fallback. */
  onMounted?: (group: THREE.Group, report: GlbNormalizationReport) => void;
}

export interface GlbMountHandle {
  cancel(): void;
  readonly promise: Promise<boolean>;
}

/**
 * Accurately count rendered triangles and mesh draw calls inside an Object3D subtree.
 */
export function countObject3DStats(root: THREE.Object3D): {
  triangleCount: number;
  drawCallCount: number;
} {
  let triangleCount = 0;
  let drawCallCount = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    if (!mesh.visible) return;
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    if (!pos) return;
    const tris = geo.index ? geo.index.count / 3 : pos.count / 3;
    const instanceMult = (mesh as THREE.InstancedMesh).isInstancedMesh
      ? Math.max(0, (mesh as THREE.InstancedMesh).count)
      : 1;
    if (instanceMult === 0) return;
    triangleCount += Math.round(tris) * instanceMult;
    drawCallCount += 1;
  });
  return { triangleCount, drawCallCount };
}

/**
 * Calibrate imported `.glb` materials to the project's single art bible:
 * - Color & emissive maps enforced as `THREE.SRGBColorSpace`
 * - Matte/satin roughness & `envMapIntensity` aligned with `MATERIAL_PBR_TIERS` (no glossy plastic)
 * - Pure `#000000` diffuse albedo lifted to warm ink `#4A3525`
 */
export function calibrateGlbMaterials(root: THREE.Object3D, spec: GlbPropSpec): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = spec.castShadow;
    mesh.receiveShadow = spec.receiveShadow;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map) {
        std.map.colorSpace = THREE.SRGBColorSpace;
        std.map.needsUpdate = true;
      }
      if (std.emissiveMap) {
        std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        std.emissiveMap.needsUpdate = true;
      }

      if (std.isMeshStandardMaterial) {
        const tierKey = resolveMaterialTierForName(std.name || mesh.name, spec.defaultMaterialTier);
        const tier = MATERIAL_PBR_TIERS[tierKey];
        // Enforce matte floor so external AI/Blender exports never render as glossy plastic
        std.roughness = Math.max(std.roughness ?? tier.roughness, tier.roughness);
        std.metalness = Math.min(std.metalness ?? tier.metalness, Math.max(tier.metalness, 0.08));
        std.envMapIntensity = tier.envMapIntensity;

        // Guard against pure #000000 albedo (forbidden by UI_ART_DIRECTION.md)
        if (std.color) {
          const luminance =
            std.color.r * 0.2126 + std.color.g * 0.7152 + std.color.b * 0.0722;
          if (luminance < 0.015) {
            std.color.copy(WARM_INK_FLOOR);
          }
        }
        applyMiniatureCraftShader(std);
        std.needsUpdate = true;
      }
    }
  });
}

/**
 * Uniformly scale an imported `.glb` subtree to `targetHeight`, center X/Z on `(0, 0)`,
 * and seat its bounding-box bottom cleanly at `y = 0` (+ optional `yOffset`/`rotationY`).
 */
export function normalizeGlbToGroundAndHeight(
  root: THREE.Object3D,
  targetHeight: number,
  yOffset = 0,
  rotationY = 0
): GlbNormalizationReport {
  root.position.set(0, 0, 0);
  root.rotation.set(0, rotationY, 0);
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(root);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  const scale =
    rawSize.y > 1e-4 && Number.isFinite(targetHeight) && targetHeight > 0
      ? targetHeight / rawSize.y
      : 1;

  root.scale.setScalar(scale);
  root.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3();
  const boundsSize = new THREE.Vector3();
  scaledBox.getCenter(center);
  scaledBox.getSize(boundsSize);

  root.position.set(-center.x, -scaledBox.min.y + yOffset, -center.z);
  root.updateMatrixWorld(true);

  const { triangleCount, drawCallCount } = countObject3DStats(root);
  return { scale, boundsSize, triangleCount, drawCallCount };
}

/**
 * Clone a cached `.glb` template with independent Transform nodes while sharing immutable
 * Geometry/Material/Texture references until explicitly released via `disposeCache()`.
 */
function cloneSharedGlbTemplate(template: THREE.Group): THREE.Group {
  const clone = template.clone(true);
  clone.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) {
      mesh.geometry.userData = { ...(mesh.geometry.userData ?? {}), __sharedCache: true };
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.userData = { ...(mat.userData ?? {}), __sharedCache: true };
      const std = mat as THREE.MeshStandardMaterial;
      for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap, std.emissiveMap]) {
        if (tex) {
          tex.userData = { ...(tex.userData ?? {}), __sharedCache: true };
        }
      }
    }
  });
  return clone;
}

export interface GlbPropLoaderDeps {
  fetchManifest?: () => Promise<GlbRuntimeManifest>;
  loadGltfScene?: (url: string) => Promise<THREE.Group>;
}

/**
 * Zero-404, zero-GPU-leak GLB prop loader with runtime manifest gating and procedural fallback.
 * - Fetches `/models/manifest.json` once (HTTP 200) so un-authored `.glb` files never emit 404s.
 * - Calibrates materials to `MATERIAL_PBR_TIERS` and normalizes ground origin & target height.
 * - Cleans up in-flight requests and GPU templates cleanly on `disposeCache()`.
 */
export class GlbPropLoader {
  private manifestPromise: Promise<GlbRuntimeManifest> | null = null;
  private templateCache = new Map<string, THREE.Group>();
  private inflightLoads = new Map<string, Promise<THREE.Group | null>>();
  private loaderInstance: GLTFLoader | null = null;
  private deps: GlbPropLoaderDeps;

  constructor(deps: GlbPropLoaderDeps = {}) {
    this.deps = deps;
  }

  public async getManifest(): Promise<GlbRuntimeManifest> {
    if (this.manifestPromise) return this.manifestPromise;

    this.manifestPromise = (async () => {
      if (this.deps.fetchManifest) {
        try {
          return await this.deps.fetchManifest();
        } catch {
          return { version: 1, props: {} };
        }
      }

      if (typeof fetch !== 'function' || typeof window === 'undefined') {
        return { version: 1, props: {} };
      }

      try {
        const res = await fetch(GLB_MANIFEST_URL, { cache: 'no-cache' });
        if (!res.ok) return { version: 1, props: {} };
        const parsed = (await res.json()) as Partial<GlbRuntimeManifest>;
        if (!parsed || typeof parsed !== 'object' || !parsed.props || typeof parsed.props !== 'object') {
          return { version: 1, props: {} };
        }
        return {
          version: typeof parsed.version === 'number' ? parsed.version : 1,
          props: parsed.props,
        };
      } catch {
        return { version: 1, props: {} };
      }
    })();

    return this.manifestPromise;
  }

  public async resolvePropUrl(id: GlbPropId, overrideUrl?: string): Promise<string | null> {
    if (overrideUrl) return overrideUrl;
    const manifest = await this.getManifest();
    const entry = manifest.props?.[id];
    if (!entry || typeof entry.url !== 'string' || !entry.url.trim()) {
      return null;
    }
    return entry.url;
  }

  private async loadRawScene(url: string): Promise<THREE.Group> {
    if (this.deps.loadGltfScene) {
      return this.deps.loadGltfScene(url);
    }

    if (!this.loaderInstance) {
      this.loaderInstance = new GLTFLoader();
      // Lazily wire MeshoptDecoder if bundled (zero hard failure if unused)
      try {
        const mod = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
        if (mod?.MeshoptDecoder) {
          this.loaderInstance.setMeshoptDecoder(mod.MeshoptDecoder);
        }
      } catch {
        // Uncompressed GLB works without MeshoptDecoder
      }
    }

    const gltf = await this.loaderInstance.loadAsync(url);
    const wrapper = new THREE.Group();
    wrapper.name = `glb_root_${url}`;
    wrapper.add(gltf.scene);
    return wrapper;
  }

  public async loadPreparedTemplate(id: GlbPropId, url: string): Promise<THREE.Group | null> {
    const cacheKey = `${id}::${url}`;
    const cached = this.templateCache.get(cacheKey);
    if (cached) return cached;

    const existing = this.inflightLoads.get(cacheKey);
    if (existing) return existing;

    const spec = ALL_GLB_PROP_MANIFEST[id];
    const promise = (async (): Promise<THREE.Group | null> => {
      try {
        const raw = await this.loadRawScene(url);
        calibrateGlbMaterials(raw, spec);
        normalizeGlbToGroundAndHeight(raw, spec.targetHeight, spec.yOffset, spec.rotationY);
        this.templateCache.set(cacheKey, raw);
        return raw;
      } catch {
        return null;
      } finally {
        this.inflightLoads.delete(cacheKey);
      }
    })();

    this.inflightLoads.set(cacheKey, promise);
    return promise;
  }

  /**
   * Mounts a Tier 1 `.glb` prop into `hostGroup` when present in `manifest.json` (or `overrideUrl`),
   * silently keeping `fallbackGroup` visible with zero 404s or flash when un-authored.
   */
  public mountPropWithFallback(options: GlbMountOptions): GlbMountHandle {
    const { id, hostGroup, fallbackGroup, disposals, overrideUrl, onMounted } = options;
    let cancelled = false;

    const cancel = () => {
      cancelled = true;
    };
    disposals?.onDispose(cancel);

    const promise = (async (): Promise<boolean> => {
      const url = await this.resolvePropUrl(id, overrideUrl);
      if (cancelled || !url) return false;

      const template = await this.loadPreparedTemplate(id, url);
      if (cancelled || !template) return false;

      const mounted = cloneSharedGlbTemplate(template);
      mounted.name = `${id}_glb_instance`;
      mounted.userData = {
        ...mounted.userData,
        glbPropId: id,
        glbSourceUrl: url,
      };

      const { triangleCount, drawCallCount } = countObject3DStats(mounted);
      const box = new THREE.Box3().setFromObject(mounted);
      const boundsSize = new THREE.Vector3();
      box.getSize(boundsSize);

      // Atomic visual swap: hide & dispose procedural fallback, mount GLB in same host group
      fallbackGroup.visible = false;
      if (fallbackGroup.parent === hostGroup) {
        hostGroup.remove(fallbackGroup);
      }
      disposeObject3D(fallbackGroup);

      hostGroup.add(mounted);
      onMounted?.(mounted, {
        scale: mounted.scale.y,
        boundsSize,
        triangleCount,
        drawCallCount,
      });
      return true;
    })();

    return { cancel, promise };
  }

  /**
   * Mounts a `.glb` prop across multiple world transforms using `THREE.InstancedMesh`
   * (1 draw call per GLB primitive across all instances), keeping `fallbackGroup` visible
   * with zero 404s when un-authored and cleanly disposing instance buffers on teardown.
   */
  public mountInstancedPropWithFallback(options: GlbInstancedMountOptions): GlbMountHandle {
    const { id, hostGroup, fallbackGroup, instances, disposals, overrideUrl, onMounted } = options;
    let cancelled = false;

    const cancel = () => {
      cancelled = true;
    };
    disposals?.onDispose(cancel);

    const promise = (async (): Promise<boolean> => {
      if (instances.length === 0) return false;
      const url = await this.resolvePropUrl(id, overrideUrl);
      if (cancelled || !url) return false;

      const template = await this.loadPreparedTemplate(id, url);
      if (cancelled || !template) return false;

      template.updateMatrixWorld(true);
      const spec = ALL_GLB_PROP_MANIFEST[id];
      const instancedGroup = new THREE.Group();
      instancedGroup.name = `${id}_glb_instanced_group`;
      instancedGroup.userData = {
        glbPropId: id,
        glbSourceUrl: url,
        instanceCount: instances.length,
      };

      const dummy = new THREE.Object3D();
      const instanceMat = new THREE.Matrix4();
      const createdInstancedMeshes: THREE.InstancedMesh[] = [];

      template.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;

        // Mark template geometry/material/textures as shared cache references
        mesh.geometry.userData = { ...(mesh.geometry.userData ?? {}), __sharedCache: true };
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat) continue;
          mat.userData = { ...(mat.userData ?? {}), __sharedCache: true };
          const std = mat as THREE.MeshStandardMaterial;
          for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap, std.emissiveMap]) {
            if (tex) {
              tex.userData = { ...(tex.userData ?? {}), __sharedCache: true };
            }
          }
        }

        const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, instances.length);
        im.name = `${id}_inst_${mesh.name || createdInstancedMeshes.length}`;
        im.castShadow = spec.castShadow;
        im.receiveShadow = spec.receiveShadow;

        for (let i = 0; i < instances.length; i++) {
          const t = instances[i];
          dummy.position.copy(t.position);
          dummy.rotation.set(0, t.rotationY ?? 0, 0);
          if (typeof t.scale === 'number') {
            dummy.scale.setScalar(t.scale);
          } else if (t.scale instanceof THREE.Vector3) {
            dummy.scale.copy(t.scale);
          } else {
            dummy.scale.set(1, 1, 1);
          }
          dummy.updateMatrix();
          instanceMat.multiplyMatrices(dummy.matrix, mesh.matrixWorld);
          im.setMatrixAt(i, instanceMat);
        }
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();

        createdInstancedMeshes.push(im);
        instancedGroup.add(im);
      });

      if (createdInstancedMeshes.length === 0) return false;

      disposals?.onDispose(() => {
        for (const im of createdInstancedMeshes) {
          im.dispose();
        }
      });

      const { triangleCount, drawCallCount } = countObject3DStats(instancedGroup);
      const box = new THREE.Box3().setFromObject(template);
      const boundsSize = new THREE.Vector3();
      box.getSize(boundsSize);

      // Atomic visual swap: hide & dispose procedural fallback, mount instanced group
      fallbackGroup.visible = false;
      if (fallbackGroup.parent === hostGroup) {
        hostGroup.remove(fallbackGroup);
      }
      disposeObject3D(fallbackGroup);

      hostGroup.add(instancedGroup);
      onMounted?.(instancedGroup, {
        scale: 1,
        boundsSize,
        triangleCount,
        drawCallCount,
      });
      return true;
    })();

    return { cancel, promise };
  }

  public getCachedTemplateCount(): number {
    return this.templateCache.size;
  }

  /**
   * Disposes all cached template GPU resources cleanly (zero geometry/texture delta).
   */
  public disposeCache(): void {
    for (const template of this.templateCache.values()) {
      template.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.geometry) {
          delete mesh.geometry.userData.__sharedCache;
          mesh.geometry.dispose();
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat) continue;
          delete mat.userData.__sharedCache;
          const std = mat as THREE.MeshStandardMaterial;
          for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap, std.emissiveMap]) {
            if (tex) {
              delete tex.userData.__sharedCache;
              tex.dispose();
            }
          }
          mat.dispose();
        }
      });
    }
    this.templateCache.clear();
    this.inflightLoads.clear();
    this.manifestPromise = null;
  }
}

let sharedLoader: GlbPropLoader | null = null;

export function getSharedGlbPropLoader(): GlbPropLoader {
  if (!sharedLoader) {
    sharedLoader = new GlbPropLoader();
  }
  return sharedLoader;
}

export function resetSharedGlbPropLoader(): void {
  if (sharedLoader) {
    sharedLoader.disposeCache();
    sharedLoader = null;
  }
}
