import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DisposalRegistry } from '../core/disposalRegistry';
import {
  clearAndDisposeGroup,
  createCedarSlatTexture,
  createContactShadowTexture,
  createDieCutPapercraftMesh,
  createHorizonMistTexture,
  createLanternPoolTexture,
  createMiniatureFoliageTexture,
  createPapercraftCashRegister,
  createPapercraftGachaMachine,
  createPapercraftRaceBoard,
  createPapercraftTrashCan,
  createRectContactAOTexture,
  createShopSignTexture,
  createSkyGradientTexture,
  createSoftDustTexture,
  createSteamWispTexture,
  createStoneFlagstoneTexture,
  createTerracottaPotTexture,
  createVerandaDeckTexture,
  createVignetteFloorTexture,
  createWeatheredStoneCurbTexture,
  loadAssetTexture,
} from '../papercraftFactory';
import { MATERIAL_PBR_TIERS } from './lightingRig';
import { applyMiniatureCraftShader, getSharedGlbPropLoader } from './glbPropLoader';

/**
 * Low-poly procedural miniature Tea Alchemy Cauldron (2 draw calls, ~260 tris)
 * seated on the right-center of the tea counter directly beneath the primary steam plume.
 * Serves as the zero-flash fallback until `public/models/prop_tea_cauldron.glb` is authored.
 */
function createProceduralTeaCauldron(): THREE.Group {
  const fallback = new THREE.Group();
  fallback.name = 'tea_cauldron_procedural_fallback';

  const bronzeParts: THREE.BufferGeometry[] = [];

  // 1. Tripod cauldron belly (LatheGeometry, 10 radial segments, seated above tripod feet)
  const bellyProfile = [
    new THREE.Vector2(0.0, 0.08),
    new THREE.Vector2(0.11, 0.09),
    new THREE.Vector2(0.19, 0.16),
    new THREE.Vector2(0.20, 0.27),
    new THREE.Vector2(0.155, 0.35),
    new THREE.Vector2(0.185, 0.39),
    new THREE.Vector2(0.15, 0.40),
    new THREE.Vector2(0.13, 0.34),
  ];
  const bellyGeo = new THREE.LatheGeometry(bellyProfile, 10);
  bronzeParts.push(bellyGeo);

  // 2. Three stout tripod legs grounding cauldron cleanly to y = 0
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3 + Math.PI / 6;
    const legGeo = new THREE.CylinderGeometry(0.024, 0.032, 0.12, 6);
    legGeo.translate(Math.cos(angle) * 0.125, 0.06, Math.sin(angle) * 0.125);
    bronzeParts.push(legGeo);
  }

  // 3. Two small flanking alchemy ears on the upper rim
  for (const side of [-1, 1]) {
    const earGeo = new THREE.TorusGeometry(0.042, 0.013, 5, 8);
    earGeo.rotateY(Math.PI / 2);
    earGeo.translate(side * 0.195, 0.34, 0);
    bronzeParts.push(earGeo);
  }

  const normalizedParts = bronzeParts.map((g) => {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (nonIdx !== g) g.dispose();
    if (!nonIdx.getAttribute('normal')) nonIdx.computeVertexNormals();
    if (!nonIdx.getAttribute('uv')) {
      const count = nonIdx.getAttribute('position').count;
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return nonIdx;
  });

  const mergedBronze = mergeGeometries(normalizedParts, false);
  for (const g of normalizedParts) g.dispose();

  if (mergedBronze) {
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0x6f5137,
      roughness: Math.max(0.44, MATERIAL_PBR_TIERS.antiqueBrass.roughness),
      metalness: 0.56,
      envMapIntensity: MATERIAL_PBR_TIERS.antiqueBrass.envMapIntensity,
    });
    const cauldronMesh = new THREE.Mesh(mergedBronze, bronzeMat);
    cauldronMesh.name = 'tea_cauldron_bronze_merged';
    cauldronMesh.castShadow = false;
    cauldronMesh.receiveShadow = true;
    fallback.add(cauldronMesh);
  }

  // 4. Warm glowing amber tea/ember surface inside the cauldron opening (1 draw call)
  const emberGeo = new THREE.CircleGeometry(0.138, 10);
  emberGeo.rotateX(-Math.PI / 2);
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xe8a838,
    emissive: 0xc86b28,
    emissiveIntensity: 0.48,
    roughness: 0.56,
    metalness: 0.06,
    envMapIntensity: 0.35,
  });
  const emberMesh = new THREE.Mesh(emberGeo, emberMat);
  emberMesh.name = 'tea_cauldron_ember_surface';
  emberMesh.position.y = 0.355;
  emberMesh.castShadow = false;
  emberMesh.receiveShadow = false;
  fallback.add(emberMesh);

  return fallback;
}

export function setupDioramaLighting(scene: THREE.Scene): {
  lanternLight: THREE.PointLight;
} {
  const hemi = new THREE.HemisphereLight(0xfff8ec, 0x6b5344, 0.88);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1dc, 1.72);
  sun.position.set(5.5, 11.5, 6.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 32;
  sun.shadow.camera.left = -8.5;
  sun.shadow.camera.right = 8.5;
  sun.shadow.camera.top = 8.5;
  sun.shadow.camera.bottom = -8.5;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.025;
  scene.add(sun);

  const rimLight = new THREE.DirectionalLight(0xffcda0, 0.5);
  rimLight.position.set(-6, 5, -7);
  scene.add(rimLight);

  const lanternLight = new THREE.PointLight(0xffb454, 2.3, 14, 1.6);
  lanternLight.position.set(0, 2.7, -3.2);
  scene.add(lanternLight);

  return { lanternLight };
}

// Shared stage geometry landmarks (exported for accurate layout-debug projection)
export const STAGE_METRICS = {
  counterTopY: 0.84,
  counterFrontZ: -3.44,
  counterBackZ: -4.22,
  boboBaseY: 0.28,
  boboWorldXDesktop: -2.54,
  boboWorldXMobile: -1.96,
  boboWorldZ: -4.26,
  boboStandeeWidth: 2.02,
  boboStandeeHeight: 2.06,
  // standee_bobo.webp (1024x1024 diecut_standee): feet ~12.5% from bottom, waist ~44%, chin ~56%, crown ~86.5%
  boboFeetFrac: 0.125,
  boboWaistFrac: 0.44,
  boboChinFrac: 0.56,
  boboCrownFrac: 0.865,
  awningFrontY: 2.74,
  awningFrontZ: -3.50,
  signboardCenterY: 2.46,
  signboardTopY: 2.77,
  signboardZ: -3.14,
  roofTopY: 3.38,
  shopLeftX: -4.65,
  shopRightX: 4.65,
} as const;

interface SteamWispSeed {
  originX: number;
  originY: number;
  originZ: number;
  riseHeight: number;
  driftAmp: number;
  speed: number;
  phase: number;
  baseScale: number;
  rotBias: number;
}

export interface StageAmbienceRig {
  steamMesh: THREE.InstancedMesh;
  steamMat: THREE.MeshBasicMaterial;
  steamSeeds: SteamWispSeed[];
  lanternGlowMeshes: THREE.Mesh[];
  lanternLights: THREE.PointLight[];
  lanternPoolMeshes: THREE.Mesh[];
  scratchDummy: THREE.Object3D;
}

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
 * Reusable soft warm-umber Contact AO shadow decal plane for character standees' feet.
 */
export function createStandeeContactShadow(
  width: number,
  opacity = 0.68
): THREE.Mesh {
  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(width * 0.86, width * 0.46);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.006, 0.02);
  return shadowPlane;
}

/**
 * Builds the seamless courtyard rear edge:
 * - Weathered sandstone curb & stepped lane threshold along z ≈ -5.05..-5.32
 * - Low handcrafted hinoki/cedar wooden lane fence flanking the tea shop left & right
 * - Miniature glazed terracotta/stoneware planters with hand-painted matte sculpted tea-bush foliage
 * - Merged Contact AO shadow decals & twilight mist falloff dissolving into the evening alley backdrop
 */
function buildSeamlessHorizonBorder(
  shopStageGroup: THREE.Group,
  disposals?: DisposalRegistry
): void {
  // A. Rear-edge atmospheric twilight mist strip on stone floor + low vertical alley veil
  const mistTex = createHorizonMistTexture();
  const floorMistMat = new THREE.MeshBasicMaterial({
    map: mistTex,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
  });
  const floorMistMesh = new THREE.Mesh(new THREE.PlaneGeometry(34, 4.4), floorMistMat);
  floorMistMesh.name = 'horizon_floor_mist';
  floorMistMesh.rotation.x = -Math.PI / 2;
  floorMistMesh.position.set(0, 0.012, -5.55);
  shopStageGroup.add(floorMistMesh);

  const veilMistMat = new THREE.MeshBasicMaterial({
    map: mistTex,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    fog: false,
  });
  const veilMistMesh = new THREE.Mesh(new THREE.PlaneGeometry(30, 3.0), veilMistMat);
  veilMistMesh.name = 'horizon_alley_veil';
  veilMistMesh.rotation.z = Math.PI; // Dense mist near ground, fades smoothly upward into skyline
  veilMistMesh.position.set(0, 1.25, -5.72);
  shopStageGroup.add(veilMistMesh);

  // B. Merged weathered sandstone edge curb & stepped lane threshold (1 draw call)
  const curbParts: THREE.BufferGeometry[] = [];
  const mainCurb = new THREE.BoxGeometry(24.0, 0.22, 0.46);
  mainCurb.translate(0, 0.11, -5.12);
  curbParts.push(mainCurb);

  // Stepped low stone terrace edge slightly forward on the left & right flanks
  for (const side of [-1, 1]) {
    const stepBase = new THREE.BoxGeometry(7.8, 0.11, 0.56);
    stepBase.translate(side * 7.65, 0.055, -4.86);
    curbParts.push(stepBase);

    // Corner carved stone bollards framing the tea-shop alley entrance
    const bollard = new THREE.BoxGeometry(0.36, 0.42, 0.36);
    bollard.translate(side * 3.88, 0.21, -4.94);
    curbParts.push(bollard);

    const bollardCap = new THREE.BoxGeometry(0.42, 0.07, 0.42);
    bollardCap.translate(side * 3.88, 0.44, -4.94);
    curbParts.push(bollardCap);
  }

  const mergedCurbGeo = mergeAndDisposeGeometries(curbParts);
  if (mergedCurbGeo) {
    const curbMat = new THREE.MeshStandardMaterial({
      map: createWeatheredStoneCurbTexture(),
      color: 0xebdcca,
      roughness: MATERIAL_PBR_TIERS.matteStone.roughness,
      metalness: MATERIAL_PBR_TIERS.matteStone.metalness,
      envMapIntensity: MATERIAL_PBR_TIERS.matteStone.envMapIntensity,
    });
    applyMiniatureCraftShader(curbMat);
    const curbMesh = new THREE.Mesh(mergedCurbGeo, curbMat);
    curbMesh.name = 'horizon_stone_curb_merged';
    curbMesh.receiveShadow = true;
    shopStageGroup.add(curbMesh);
  }

  // C. Low handcrafted cedar lane fence flanking left & right of the storefront (1 merged mesh)
  const fenceParts: THREE.BufferGeometry[] = [];
  const fenceZ = -5.14;
  const wingStarts = [
    { startX: -10.8, endX: -3.92 },
    { startX: 3.92, endX: 10.8 },
  ];

  for (const wing of wingStarts) {
    const span = wing.endX - wing.startX;
    const midX = (wing.startX + wing.endX) * 0.5;

    // Upper & lower horizontal cedar rails
    const topRail = new THREE.BoxGeometry(span, 0.075, 0.09);
    topRail.translate(midX, 0.96, fenceZ);
    fenceParts.push(topRail);

    const lowRail = new THREE.BoxGeometry(span, 0.07, 0.085);
    lowRail.translate(midX, 0.44, fenceZ);
    fenceParts.push(lowRail);

    // Timber posts with chamfered cap blocks every ~1.35 units
    const postCount = 6;
    for (let p = 0; p < postCount; p++) {
      const px = wing.startX + (p / (postCount - 1)) * span;
      const post = new THREE.BoxGeometry(0.14, 1.06, 0.14);
      post.translate(px, 0.62, fenceZ);
      fenceParts.push(post);

      const cap = new THREE.BoxGeometry(0.19, 0.06, 0.19);
      cap.translate(px, 1.18, fenceZ);
      fenceParts.push(cap);
    }

    // Chunkier Q-style vertical cedar fence boards matching the notice board & tea shop aesthetic
    const slatCount = 16;
    for (let s = 0; s < slatCount; s++) {
      const t = (s + 0.5) / slatCount;
      const sx = wing.startX + t * span;
      const slatH = 0.84 + ((s * 37) % 4) * 0.022;
      const slat = new THREE.BoxGeometry(0.24, slatH, 0.06);
      slat.translate(sx, 0.22 + slatH * 0.5, fenceZ + 0.04);
      fenceParts.push(slat);
    }
  }

  const mergedFenceGeo = mergeAndDisposeGeometries(fenceParts);
  if (mergedFenceGeo) {
    const fenceMat = new THREE.MeshStandardMaterial({
      map: createCedarSlatTexture(),
      color: 0xe6c8a8,
      roughness: MATERIAL_PBR_TIERS.matteWood.roughness,
      metalness: MATERIAL_PBR_TIERS.matteWood.metalness,
      envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity,
    });
    applyMiniatureCraftShader(fenceMat);
    const fenceMesh = new THREE.Mesh(mergedFenceGeo, fenceMat);
    fenceMesh.name = 'horizon_wooden_fence_merged';
    fenceMesh.castShadow = true;
    fenceMesh.receiveShadow = true;
    shopStageGroup.add(fenceMesh);
  }

  // D. Handcrafted miniature potted tea-shop greenery / stoneware planters on left & right flanks
  // Placed at |x| >= 4.35, z <= -4.64 so Bobo, customers, notice board, and gacha machine stay 100% clear.
  const planterSpecs: Array<{
    x: number;
    z: number;
    potR: number;
    potH: number;
    bushScale: number;
    seed: number;
  }> = [
    { x: -4.42, z: -4.68, potR: 0.30, potH: 0.42, bushScale: 1.02, seed: 1 },
    { x: -5.55, z: -4.80, potR: 0.36, potH: 0.50, bushScale: 1.24, seed: 2 },
    { x: -6.92, z: -4.74, potR: 0.30, potH: 0.42, bushScale: 1.04, seed: 3 },
    { x: 4.36, z: -4.68, potR: 0.30, potH: 0.42, bushScale: 1.04, seed: 5 },
    { x: 5.48, z: -4.80, potR: 0.36, potH: 0.48, bushScale: 1.22, seed: 6 },
    { x: 6.86, z: -4.74, potR: 0.30, potH: 0.42, bushScale: 1.06, seed: 7 },
  ];

  const potParts: THREE.BufferGeometry[] = [];
  const foliageParts: THREE.BufferGeometry[] = [];
  const planterAoParts: THREE.BufferGeometry[] = [];

  for (const spec of planterSpecs) {
    const r = spec.potR;
    const h = spec.potH;
    const baseY = 0.08; // Sits naturally on the rear stone step terrace

    // Hand-thrown curved stoneware pot silhouette with rolled collar lip
    const potProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(r * 0.72, 0.0),
      new THREE.Vector2(r * 0.88, h * 0.36),
      new THREE.Vector2(r * 0.96, h * 0.76),
      new THREE.Vector2(r * 1.06, h * 0.86),
      new THREE.Vector2(r * 1.05, h * 1.0),
      new THREE.Vector2(r * 0.86, h * 1.0),
      new THREE.Vector2(r * 0.82, h * 0.85),
      new THREE.Vector2(0.0, h * 0.85),
    ];
    const potGeo = new THREE.LatheGeometry(potProfile, 10);
    potGeo.translate(spec.x, baseY, spec.z);
    potParts.push(potGeo);

    // Sculpted overlapping clay-matte foliage puffs (textured with hand-painted leaf clusters)
    const bushBaseY = baseY + h * 0.88;
    const s = spec.bushScale;
    const tufts: Array<[number, number, number, number, number]> = [
      [0.0, 0.24 * s, 0.0, 0.34 * s, 0.88],
      [-0.20 * s, 0.16 * s, 0.10 * s, 0.24 * s, 0.86],
      [0.21 * s, 0.18 * s, -0.06 * s, 0.25 * s, 0.90],
      [0.04 * s, 0.44 * s, -0.04 * s, 0.23 * s, 0.94],
      [(spec.seed % 2 === 0 ? -0.10 : 0.12) * s, 0.28 * s, 0.15 * s, 0.20 * s, 0.84],
    ];
    for (let tIdx = 0; tIdx < tufts.length; tIdx++) {
      const [ox, oy, oz, rad, squashY] = tufts[tIdx];
      const puff = new THREE.SphereGeometry(rad, 8, 6);
      puff.scale(1.06, squashY, 0.96);
      puff.rotateY((spec.seed * 1.1 + tIdx * 0.9) % (Math.PI * 2));
      puff.translate(spec.x + ox, bushBaseY + oy, spec.z + oz);
      foliageParts.push(puff);
    }

    // Soft radial Contact AO shadow under each planter pot (all 8 merged into 1 draw call!)
    const aoGeo = new THREE.PlaneGeometry(r * 3.1, r * 2.5);
    aoGeo.rotateX(-Math.PI / 2);
    aoGeo.translate(spec.x, baseY + 0.008, spec.z + 0.04);
    planterAoParts.push(aoGeo);
  }

  const planterHostGroup = new THREE.Group();
  planterHostGroup.name = 'horizon_planter_bonsai_host';
  const planterFallbackGroup = new THREE.Group();
  planterFallbackGroup.name = 'horizon_planter_bonsai_fallback';
  planterHostGroup.add(planterFallbackGroup);
  shopStageGroup.add(planterHostGroup);

  const mergedPotsGeo = mergeAndDisposeGeometries(potParts);
  if (mergedPotsGeo) {
    const potMat = new THREE.MeshStandardMaterial({
      map: createTerracottaPotTexture(),
      color: 0xf7eadc,
      roughness: MATERIAL_PBR_TIERS.satinCeramic.roughness,
      metalness: MATERIAL_PBR_TIERS.satinCeramic.metalness,
      envMapIntensity: MATERIAL_PBR_TIERS.satinCeramic.envMapIntensity,
    });
    const potsMesh = new THREE.Mesh(mergedPotsGeo, potMat);
    potsMesh.name = 'horizon_planter_pots_merged';
    // Soft radial Contact AO decals ground every planter cleanly without doubling shadow-pass triangles
    potsMesh.castShadow = false;
    potsMesh.receiveShadow = true;
    planterFallbackGroup.add(potsMesh);
  }

  const mergedFoliageGeo = mergeAndDisposeGeometries(foliageParts);
  if (mergedFoliageGeo) {
    const foliageMat = new THREE.MeshStandardMaterial({
      map: createMiniatureFoliageTexture(),
      color: 0xf2f0e4,
      roughness: MATERIAL_PBR_TIERS.matteFoliage.roughness,
      metalness: MATERIAL_PBR_TIERS.matteFoliage.metalness,
      envMapIntensity: MATERIAL_PBR_TIERS.matteFoliage.envMapIntensity,
    });
    const foliageMesh = new THREE.Mesh(mergedFoliageGeo, foliageMat);
    foliageMesh.name = 'horizon_planter_foliage_merged';
    foliageMesh.castShadow = false;
    foliageMesh.receiveShadow = true;
    planterFallbackGroup.add(foliageMesh);
  }

  // Tier 2 InstancedMesh GLB swap for all 8 stoneware tea-bonsai planters (2 draw calls total, saves ~1,900 tris)
  getSharedGlbPropLoader().mountInstancedPropWithFallback({
    id: 'prop_planter_bonsai',
    hostGroup: planterHostGroup,
    fallbackGroup: planterFallbackGroup,
    instances: planterSpecs.map((spec) => ({
      position: new THREE.Vector3(spec.x, 0.08, spec.z),
      rotationY: (spec.seed * 1.15) % (Math.PI * 2),
      scale: spec.bushScale * 0.92,
    })),
    disposals,
  });

  const mergedPlanterAoGeo = mergeAndDisposeGeometries(planterAoParts);
  if (mergedPlanterAoGeo) {
    const planterAoMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const planterAoMesh = new THREE.Mesh(mergedPlanterAoGeo, planterAoMat);
    planterAoMesh.name = 'horizon_planter_ao_merged';
    shopStageGroup.add(planterAoMesh);
  }
}

/**
 * Updates miniature world breathing ambience:
 * - Gentle rising steam wisps from the tea cauldron / brewing kettle behind the counter
 * - Subtle breathing lantern glow halos, warm side point lights, and golden light pools on stone pavers
 * Respects `reducedMotion` cleanly (freezes motion into a calm warm static pose).
 */
export function updateStageAmbience(
  rig: StageAmbienceRig | null | undefined,
  _dt: number,
  elapsed: number,
  reducedMotion: boolean,
  isFeverActive = false
): void {
  if (!rig) return;

  const {
    steamMesh,
    steamMat,
    steamSeeds,
    lanternGlowMeshes,
    lanternLights,
    lanternPoolMeshes,
    scratchDummy,
  } = rig;

  // 1. Rising tea-cauldron steam wisps (single InstancedMesh draw call)
  steamMat.opacity = reducedMotion ? 0.16 : isFeverActive ? 0.40 : 0.32;
  const speedMult = isFeverActive ? 1.25 : 1.0;

  for (let i = 0; i < steamSeeds.length; i++) {
    const seed = steamSeeds[i];
    const t = reducedMotion
      ? (seed.phase + 0.25) % 1
      : (((elapsed * seed.speed * speedMult + seed.phase) % 1) + 1) % 1;
    const envelope = Math.sin(t * Math.PI);
    const sway = reducedMotion
      ? 0
      : Math.sin(elapsed * 1.25 + seed.phase * Math.PI * 2) * seed.driftAmp * t;

    const scale = Math.max(
      0.001,
      seed.baseScale * (0.42 + 0.78 * envelope) * (isFeverActive ? 1.08 : 1.0)
    );
    scratchDummy.position.set(
      seed.originX + sway,
      seed.originY + t * seed.riseHeight,
      seed.originZ + t * 0.08
    );
    scratchDummy.rotation.set(
      -0.34,
      0,
      seed.rotBias + (reducedMotion ? 0 : Math.sin(elapsed * 0.7 + i) * 0.16)
    );
    scratchDummy.scale.set(scale * (1 + t * 0.22), scale, 1);
    scratchDummy.updateMatrix();
    steamMesh.setMatrixAt(i, scratchDummy.matrix);
  }
  steamMesh.instanceMatrix.needsUpdate = true;

  // 2. Breathing lantern glow halos & side warm PointLights
  const feverBoost = isFeverActive ? 1.22 : 1.0;
  for (let i = 0; i < lanternGlowMeshes.length; i++) {
    const wave = reducedMotion
      ? 0
      : Math.sin(elapsed * 2.1 + i * 1.9) * 0.09 + Math.sin(elapsed * 4.3 + i) * 0.03;
    const glowMesh = lanternGlowMeshes[i];
    const glowMat = glowMesh.material as THREE.MeshBasicMaterial;
    glowMat.opacity = (0.40 + wave) * feverBoost;
    const s = 1.0 + wave * 0.45;
    glowMesh.scale.set(s, s, 1);

    const ptLight = lanternLights[i];
    if (ptLight) {
      ptLight.intensity = (1.15 + wave * 1.35) * feverBoost;
    }
  }

  // 3. Warm golden lantern light pools cast onto the sandstone pavers
  for (let i = 0; i < lanternPoolMeshes.length; i++) {
    const pool = lanternPoolMeshes[i];
    const poolMat = pool.material as THREE.MeshBasicMaterial;
    const baseOpacity = i === 2 ? 0.24 : 0.34;
    const wave = reducedMotion ? 0 : Math.sin(elapsed * 2.1 + i * 1.7) * 0.05;
    poolMat.opacity = (baseOpacity + wave) * (isFeverActive ? 1.24 : 1.0);
    const scalePulse = 1.0 + wave * 0.35;
    pool.scale.set(scalePulse, scalePulse, 1);
  }
}

export function buildEnvironmentStage(
  shopStageGroup: THREE.Group,
  disposals?: DisposalRegistry
): {
  boboGroup: THREE.Group;
  boboStepCrate: THREE.Group;
  boboWorldPos: THREE.Vector3;
  gachaMachineGroup: THREE.Group;
  gachaMachineWorldPos: THREE.Vector3;
  raceBoardGroup: THREE.Group;
  raceBoardWorldPos: THREE.Vector3;
  lanternGroups: THREE.Group[];
  dustPoints: THREE.Points;
  ambienceRig: StageAmbienceRig;
} {
  // 1. Handcrafted Q-style matte clay sandstone courtyard pavers (clean miniature scale matching notice board & gacha)
  const stoneTex = createStoneFlagstoneTexture();
  const floorGeo = new THREE.PlaneGeometry(58, 60);
  const floorMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    color: 0xf4eadc,
    roughness: MATERIAL_PBR_TIERS.matteStone.roughness,
    metalness: MATERIAL_PBR_TIERS.matteStone.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.matteStone.envMapIntensity,
  });
  applyMiniatureCraftShader(floorMat);
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.name = 'courtyard_clay_floor';
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, 0, -2);
  floorMesh.receiveShadow = true;
  shopStageGroup.add(floorMesh);

  // 1b. Grounded Tea-Shop Veranda Apron & Sandstone Step Border (separates shopfront stage from merge courtyard)
  const verandaTex = createVerandaDeckTexture();
  const verandaMat = new THREE.MeshStandardMaterial({
    map: verandaTex,
    color: 0xf7ebdc,
    roughness: MATERIAL_PBR_TIERS.matteStone.roughness - 0.04,
    metalness: MATERIAL_PBR_TIERS.matteStone.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.matteStone.envMapIntensity,
  });
  applyMiniatureCraftShader(verandaMat);
  const verandaMesh = new THREE.Mesh(new THREE.PlaneGeometry(24.0, 2.86), verandaMat);
  verandaMesh.name = 'shop_veranda_apron';
  verandaMesh.rotation.x = -Math.PI / 2;
  verandaMesh.position.set(0, 0.003, -3.90);
  verandaMesh.receiveShadow = true;
  shopStageGroup.add(verandaMesh);

  // Clean beveled sandstone threshold curb framing the front edge of the tea-shop veranda
  const verandaCurbGeo = new THREE.BoxGeometry(24.0, 0.052, 0.16);
  const verandaCurbMat = new THREE.MeshStandardMaterial({
    color: 0xcca886,
    roughness: MATERIAL_PBR_TIERS.matteStone.roughness,
    metalness: MATERIAL_PBR_TIERS.matteStone.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.matteStone.envMapIntensity,
  });
  applyMiniatureCraftShader(verandaCurbMat);
  const verandaCurbMesh = new THREE.Mesh(verandaCurbGeo, verandaCurbMat);
  verandaCurbMesh.name = 'shop_veranda_front_curb';
  verandaCurbMesh.position.set(0, 0.024, -2.47);
  verandaCurbMesh.receiveShadow = true;
  shopStageGroup.add(verandaCurbMesh);

  // Warm edge vignette grounding focus on center board & shop counter
  const vigTex = createVignetteFloorTexture();
  const vigGeo = new THREE.PlaneGeometry(26, 20);
  const vigMat = new THREE.MeshBasicMaterial({
    map: vigTex,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const vigMesh = new THREE.Mesh(vigGeo, vigMat);
  vigMesh.name = 'floor_vignette';
  vigMesh.rotation.x = -Math.PI / 2;
  vigMesh.position.set(0, 0.005, -0.4);
  shopStageGroup.add(vigMesh);

  // 2. Soft Painterly Twilight Sky Backdrop + True 3D Q-Style Miniature Alley Village Horizon
  // Eliminates the clashing 2D photorealistic alley wallpaper so foreground & horizon share 100% 3D clay perspective.
  const skyTex = createSkyGradientTexture();
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    fog: false,
  });
  const skyGeo = new THREE.PlaneGeometry(38.0, 22.0);
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'twilight_sky_gradient';
  skyMesh.position.set(0, 6.4, -11.4);
  skyMesh.rotation.x = -0.10;
  shopStageGroup.add(skyMesh);

  const glbLoader = getSharedGlbPropLoader();

  const alleyHost = new THREE.Group();
  alleyHost.name = 'alley_village_backdrop_host';
  alleyHost.position.set(0, -0.05, -8.75);
  const alleyFallback = new THREE.Group();
  alleyHost.add(alleyFallback);
  shopStageGroup.add(alleyHost);
  glbLoader.mountPropWithFallback({
    id: 'prop_alley_backdrop',
    hostGroup: alleyHost,
    fallbackGroup: alleyFallback,
    disposals,
  });

  // 2b. Seamless courtyard rear horizon border (stone curb, cedar lane fence, stoneware planters & twilight mist)
  buildSeamlessHorizonBorder(shopStageGroup, disposals);

  // 3. True 3D Q-Style Sculpted Clay & Hinoki Taiwanese Tea Shop Pavilion (`prop_teashop_pavilion.glb`)
  // Replaces the flat 2D `teashop_facade_v3.webp` billboard so roof tiles, awning, shelves & lanterns share true 3D perspective.
  const teashopPavilionHost = new THREE.Group();
  teashopPavilionHost.name = 'teashop_pavilion_host';
  teashopPavilionHost.position.set(0, 0.0, -4.52);
  const teashopPavilionFallback = new THREE.Group();
  teashopPavilionFallback.name = 'teashop_pavilion_fallback';
  const fallbackBackWall = new THREE.Mesh(
    new THREE.BoxGeometry(6.6, 2.7, 0.16),
    new THREE.MeshStandardMaterial({
      color: 0xf0e1c4,
      roughness: MATERIAL_PBR_TIERS.matteWood.roughness,
      metalness: 0.0,
    })
  );
  fallbackBackWall.position.set(0, 1.35, -0.55);
  teashopPavilionFallback.add(fallbackBackWall);
  teashopPavilionHost.add(teashopPavilionFallback);
  shopStageGroup.add(teashopPavilionHost);

  glbLoader.mountPropWithFallback({
    id: 'prop_teashop_pavilion',
    hostGroup: teashopPavilionHost,
    fallbackGroup: teashopPavilionFallback,
    disposals,
  });

  // Subtle warm lantern glow lights hung cleanly from the 3D pavilion's left & right wooden eave arms (ZERO double lanterns!)
  // + warm golden light pools cast down onto the stone pavers
  const lanternGroups: THREE.Group[] = [];
  const lanternGlowMeshes: THREE.Mesh[] = [];
  const lanternLights: THREE.PointLight[] = [];
  const lanternPoolMeshes: THREE.Mesh[] = [];
  const lanternGlowTex = createSoftDustTexture();
  const lanternPoolTex = createLanternPoolTexture();

  for (const lx of [-3.36, 3.36]) {
    const lPivot = new THREE.Group();
    lPivot.position.set(lx, 2.66, -3.72);

    const glowSpriteMat = new THREE.MeshBasicMaterial({
      map: lanternGlowTex,
      color: 0xffa84c,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.02), glowSpriteMat);
    glowPlane.position.set(0, -0.02, 0.24);
    lPivot.add(glowPlane);
    lanternGlowMeshes.push(glowPlane);

    // Tier 2 physical 3D bamboo-ribbed red paper lantern body swaying with lPivot
    const lanternBodyHost = new THREE.Group();
    lanternBodyHost.name = lx < 0 ? 'lantern_body_host_left' : 'lantern_body_host_right';
    const lanternBodyFallback = new THREE.Group();
    lanternBodyHost.add(lanternBodyFallback);
    lPivot.add(lanternBodyHost);
    glbLoader.mountPropWithFallback({
      id: 'prop_lantern_pair',
      hostGroup: lanternBodyHost,
      fallbackGroup: lanternBodyFallback,
      disposals,
    });

    const sideLanternLight = new THREE.PointLight(0xffa94d, 1.15, 6.5, 1.8);
    sideLanternLight.position.set(0, 0, 0.35);
    lPivot.add(sideLanternLight);
    lanternLights.push(sideLanternLight);

    shopStageGroup.add(lPivot);
    lanternGroups.push(lPivot);

    // Warm golden light pool cast onto the courtyard stone pavers beneath each hanging lantern
    const poolMat = new THREE.MeshBasicMaterial({
      map: lanternPoolTex,
      color: 0xffbe6b,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const poolMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 2.05), poolMat);
    poolMesh.name = lx < 0 ? 'lantern_pool_left' : 'lantern_pool_right';
    poolMesh.rotation.x = -Math.PI / 2;
    poolMesh.position.set(lx * 0.94, 0.011, -4.08);
    shopStageGroup.add(poolMesh);
    lanternPoolMeshes.push(poolMesh);
  }

  // Soft warm counter-eave spill light pool on stone pavers in front of the counter
  const centerPoolMat = new THREE.MeshBasicMaterial({
    map: lanternPoolTex,
    color: 0xffc67d,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const centerPoolMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 1.9), centerPoolMat);
  centerPoolMesh.name = 'lantern_pool_counter_spill';
  centerPoolMesh.rotation.x = -Math.PI / 2;
  centerPoolMesh.position.set(0, 0.011, -3.22);
  shopStageGroup.add(centerPoolMesh);
  lanternPoolMeshes.push(centerPoolMesh);

  // 4. Handcrafted Hinoki Foreground Tea Stall Counter (z = -3.92, tabletop y = 0.84)
  // Occludes Bobo's lower body cleanly behind the counter while harmonizing with the facade's hinoki timber.
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x3e2a1c,
    roughness: 0.84,
    metalness: 0.01,
    envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity * 0.85,
  });
  const counterBaseMat = new THREE.MeshStandardMaterial({
    color: 0x8a5230,
    roughness: MATERIAL_PBR_TIERS.matteWood.roughness - 0.06,
    metalness: MATERIAL_PBR_TIERS.matteWood.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity,
  });
  const counterTopMat = new THREE.MeshStandardMaterial({
    color: 0xebd0ae,
    roughness: MATERIAL_PBR_TIERS.satinWood.roughness,
    metalness: MATERIAL_PBR_TIERS.satinWood.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.satinWood.envMapIntensity,
  });

  const teaCounterHost = new THREE.Group();
  teaCounterHost.name = 'tea_counter_prop_host';
  teaCounterHost.position.set(0, 0, -3.86);
  const counterFallbackGroup = new THREE.Group();
  counterFallbackGroup.name = 'tea_counter_procedural_fallback';
  counterFallbackGroup.position.set(0, 0, 3.86);
  teaCounterHost.add(counterFallbackGroup);
  shopStageGroup.add(teaCounterHost);

  const counterBase = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.72, 0.84), counterBaseMat);
  counterBase.position.set(0, 0.36, -3.92);
  counterBase.castShadow = true;
  counterBase.receiveShadow = true;
  counterFallbackGroup.add(counterBase);

  loadAssetTexture('tex_shop_counter_wood', (tex) => {
    if (counterBase.userData.__disposed) return;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3.5, 1);
    counterBaseMat.map = tex;
    counterBaseMat.color.setHex(0xfff5e8);
    counterBaseMat.needsUpdate = true;
  });

  // Merge counter tabletop slab + rounded front bullnose roll into 1 draw call
  const counterTopParts: THREE.BufferGeometry[] = [];
  const topSlabGeo = new THREE.BoxGeometry(6.8, 0.12, 0.76);
  topSlabGeo.translate(0, 0.78, -3.83);
  counterTopParts.push(topSlabGeo);

  const frontRollGeo = new THREE.CylinderGeometry(0.062, 0.062, 6.8, 12);
  frontRollGeo.rotateZ(Math.PI / 2);
  frontRollGeo.translate(0, 0.78, -3.44);
  counterTopParts.push(frontRollGeo);

  const mergedCounterTopGeo = mergeAndDisposeGeometries(counterTopParts);
  if (mergedCounterTopGeo) {
    const counterTop = new THREE.Mesh(mergedCounterTopGeo, counterTopMat);
    counterTop.name = 'counter_top_merged';
    counterTop.castShadow = true;
    counterTop.receiveShadow = true;
    counterFallbackGroup.add(counterTop);

    loadAssetTexture('tex_hinoki_carved_wood', (tex) => {
      if (counterTop.userData.__disposed) return;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(4, 1);
      counterTopMat.map = tex;
      counterTopMat.color.setHex(0xfff6ea);
      counterTopMat.needsUpdate = true;
    });
  } else {
    counterTopMat.dispose();
  }

  const counterLip = new THREE.Mesh(new THREE.BoxGeometry(6.84, 0.045, 0.80), darkTrimMat);
  counterLip.position.set(0, 0.71, -3.83);
  counterFallbackGroup.add(counterLip);

  // Tier 2 handcrafted hinoki counter GLB (strictly seated at y = 0..0.84, z ≈ -3.86; saves 1 draw call)
  glbLoader.mountPropWithFallback({
    id: 'prop_tea_counter',
    hostGroup: teaCounterHost,
    fallbackGroup: counterFallbackGroup,
    disposals,
  });

  // Soft Contact AO shadow grounding the foreground tea counter onto the stone flagstones
  const counterAoGeo = new THREE.PlaneGeometry(7.35, 1.48);
  const counterAoMat = new THREE.MeshBasicMaterial({
    map: createRectContactAOTexture(),
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const counterAoMesh = new THREE.Mesh(counterAoGeo, counterAoMat);
  counterAoMesh.name = 'counter_contact_ao';
  counterAoMesh.rotation.x = -Math.PI / 2;
  counterAoMesh.position.set(0, 0.007, -3.88);
  shopStageGroup.add(counterAoMesh);

  // 4b. Gentle rising tea-cauldron / stove steam wisps behind the counter (1 InstancedMesh draw call)
  const steamSeeds: SteamWispSeed[] = [];
  // Primary tea cauldron brew plume (right-center behind counter)
  for (let i = 0; i < 8; i++) {
    steamSeeds.push({
      originX: 0.86 + ((i % 3) - 1) * 0.10,
      originY: 0.94,
      originZ: -4.08 + ((i % 2) - 0.5) * 0.08,
      riseHeight: 1.15 + (i % 3) * 0.18,
      driftAmp: 0.14 + (i % 2) * 0.05,
      speed: 0.22 + (i % 4) * 0.028,
      phase: i / 8,
      baseScale: 0.44 + (i % 3) * 0.08,
      rotBias: (i - 3.5) * 0.12,
    });
  }
  // Secondary tea kettle plume (left-center behind counter, clear of Bobo)
  for (let i = 0; i < 6; i++) {
    steamSeeds.push({
      originX: -0.78 + ((i % 3) - 1) * 0.08,
      originY: 0.96,
      originZ: -4.16 + ((i % 2) - 0.5) * 0.06,
      riseHeight: 0.95 + (i % 3) * 0.14,
      driftAmp: 0.12 + (i % 2) * 0.04,
      speed: 0.20 + (i % 3) * 0.025,
      phase: (i + 0.35) / 6,
      baseScale: 0.36 + (i % 3) * 0.07,
      rotBias: (i - 2.5) * 0.14,
    });
  }

  const steamGeo = new THREE.PlaneGeometry(0.68, 0.78);
  const steamMat = new THREE.MeshBasicMaterial({
    map: createSteamWispTexture(),
    color: 0xfff6e8,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, steamSeeds.length);
  steamMesh.name = 'tea_cauldron_steam_wisps';
  steamMesh.frustumCulled = false;
  shopStageGroup.add(steamMesh);
  disposals?.track(steamMesh);

  const ambienceRig: StageAmbienceRig = {
    steamMesh,
    steamMat,
    steamSeeds,
    lanternGlowMeshes,
    lanternLights,
    lanternPoolMeshes,
    scratchDummy: new THREE.Object3D(),
  };

  // Seed initial calm matrices so steam wisps render at proper height even before first ambience tick
  updateStageAmbience(ambienceRig, 0, 0, true, false);

  // 5. Handcrafted Carved Mahogany Wood Signboard Plaque (巷口靈茶舖) mounted cleanly on the 3D pavilion fascia
  const signFrameMat = new THREE.MeshStandardMaterial({
    color: 0x7c5032,
    roughness: MATERIAL_PBR_TIERS.matteWood.roughness - 0.06,
    metalness: MATERIAL_PBR_TIERS.matteWood.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity,
  });
  applyMiniatureCraftShader(signFrameMat);
  const signFrame = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.62, 0.14), signFrameMat);
  signFrame.position.set(0, STAGE_METRICS.signboardCenterY, STAGE_METRICS.signboardZ);
  signFrame.castShadow = true;
  shopStageGroup.add(signFrame);

  loadAssetTexture('tex_joker_rack_wood', (tex) => {
    if (signFrame.userData.__disposed) return;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    signFrameMat.map = tex;
    signFrameMat.color.setHex(0xfff0dc);
    signFrameMat.needsUpdate = true;
  });

  const signFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.28, 0.48),
    new THREE.MeshBasicMaterial({ map: createShopSignTexture() })
  );
  signFace.position.set(0, STAGE_METRICS.signboardCenterY, STAGE_METRICS.signboardZ + 0.075);
  shopStageGroup.add(signFace);

  // 7. Bobo standing BEHIND the counter on her wooden tea-shop step-crate (墊腳木箱)
  // Worldview: Bobo is petite and stands on a cedar step-crate behind the counter so customers can see her shaking tea (>=60% visible desktop, >=50% mobile)
  const boboStepCrate = new THREE.Group();
  boboStepCrate.position.set(STAGE_METRICS.boboWorldXDesktop, 0.0, STAGE_METRICS.boboWorldZ);
  const crateMat = new THREE.MeshStandardMaterial({
    color: 0x8c5a34,
    roughness: MATERIAL_PBR_TIERS.matteWood.roughness,
    metalness: MATERIAL_PBR_TIERS.matteWood.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity,
  });
  applyMiniatureCraftShader(crateMat);
  const crateBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, STAGE_METRICS.boboBaseY, 0.54),
    crateMat
  );
  crateBody.position.y = STAGE_METRICS.boboBaseY / 2;
  crateBody.receiveShadow = true;
  crateBody.castShadow = true;
  boboStepCrate.add(crateBody);
  const crateTrim = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.04, 0.58), darkTrimMat);
  crateTrim.position.y = STAGE_METRICS.boboBaseY;
  boboStepCrate.add(crateTrim);

  // Contact AO shadow beneath Bobo's wooden step-crate on the courtyard flagstones
  const crateAoMesh = createStandeeContactShadow(1.32, 0.52);
  crateAoMesh.name = 'bobo_crate_contact_ao';
  boboStepCrate.add(crateAoMesh);

  // Soft radial Contact AO beneath Bobo's standee feet planted on top of her step-crate
  // (attached to boboStepCrate so it stays grounded on the crate when Bobo jumps during Fever)
  const boboFeetAo = createStandeeContactShadow(1.04, 0.54);
  boboFeetAo.name = 'bobo_feet_contact_ao';
  boboFeetAo.position.set(0, STAGE_METRICS.boboBaseY + 0.023, 0.01);
  boboStepCrate.add(boboFeetAo);
  shopStageGroup.add(boboStepCrate);

  const boboGroup = new THREE.Group();
  boboGroup.position.set(
    STAGE_METRICS.boboWorldXDesktop,
    STAGE_METRICS.boboBaseY,
    STAGE_METRICS.boboWorldZ
  );
  const boboStandee = createDieCutPapercraftMesh({
    assetKey: 'standee_bobo',
    width: STAGE_METRICS.boboStandeeWidth,
    height: STAGE_METRICS.boboStandeeHeight,
    tiltX: -0.06,
    contactShadow: false,
  });
  boboGroup.add(boboStandee);

  shopStageGroup.add(boboGroup);
  const boboWorldPos = new THREE.Vector3(
    STAGE_METRICS.boboWorldXDesktop,
    STAGE_METRICS.boboBaseY + STAGE_METRICS.boboStandeeHeight * STAGE_METRICS.boboCrownFrac,
    STAGE_METRICS.boboWorldZ
  );

  // 7a. 3D Miniature Tea Alchemy Cauldron beneath primary steam plume (GLB-ready Tier 1 prop)
  const teaCauldronGroup = new THREE.Group();
  teaCauldronGroup.name = 'tea_cauldron_prop_host';
  teaCauldronGroup.position.set(0.96, STAGE_METRICS.counterTopY + 0.004, -4.02);
  const teaCauldronAo = createStandeeContactShadow(0.62, 0.45);
  teaCauldronGroup.add(teaCauldronAo);
  const teaCauldronFallback = createProceduralTeaCauldron();
  teaCauldronGroup.add(teaCauldronFallback);
  shopStageGroup.add(teaCauldronGroup);
  glbLoader.mountPropWithFallback({
    id: 'prop_tea_cauldron',
    hostGroup: teaCauldronGroup,
    fallbackGroup: teaCauldronFallback,
    disposals,
  });

  // 7b. 3D Miniature Vintage Cash Register on the right side of the counter (GLB-ready Tier 1 prop)
  const cashRegisterHost = new THREE.Group();
  cashRegisterHost.name = 'cash_register_prop_host';
  cashRegisterHost.position.set(2.48, STAGE_METRICS.counterTopY + 0.005, -3.86);
  cashRegisterHost.rotation.y = -0.18;
  const cashRegisterAo = createStandeeContactShadow(0.84, 0.46);
  cashRegisterHost.add(cashRegisterAo);
  const cashRegisterFallback = createPapercraftCashRegister();
  cashRegisterHost.add(cashRegisterFallback);
  shopStageGroup.add(cashRegisterHost);
  glbLoader.mountPropWithFallback({
    id: 'prop_cash_register',
    hostGroup: cashRegisterHost,
    fallbackGroup: cashRegisterFallback,
    disposals,
  });

  // 7c. 3D Physical Sculpted Clay Gacha Machine ("機緣販賣機") grounded on the right veranda apron (§7.1, §9-1)
  const gachaMachineGroup = new THREE.Group();
  gachaMachineGroup.name = 'gacha_machine';
  gachaMachineGroup.userData = { interactiveKind: 'gacha_machine' };
  gachaMachineGroup.position.set(3.22, 0.0, -3.50);
  gachaMachineGroup.rotation.y = -0.20;
  // Persistent soft Contact AO shadow stays grounded under the GLB base after fallback swap
  const gachaAo = createStandeeContactShadow(1.56, 0.62);
  gachaAo.name = 'gacha_machine_contact_ao';
  gachaMachineGroup.add(gachaAo);
  const gachaMachineFallback = createPapercraftGachaMachine();
  gachaMachineGroup.add(gachaMachineFallback);
  shopStageGroup.add(gachaMachineGroup);
  glbLoader.mountPropWithFallback({
    id: 'prop_gacha_machine',
    hostGroup: gachaMachineGroup,
    fallbackGroup: gachaMachineFallback,
    disposals,
    onMounted: (model) => {
      model.traverse((obj) => {
        obj.userData = { ...(obj.userData ?? {}), interactiveKind: 'gacha_machine' };
      });
    },
  });
  const gachaMachineWorldPos = new THREE.Vector3(3.22, 2.38, -3.50);

  // 7d. 3D Physical Sculpted Clay Race Notice Board ("檢定公告欄") grounded on the left veranda apron (V-13)
  const raceBoardGroup = new THREE.Group();
  raceBoardGroup.name = 'race_board';
  raceBoardGroup.userData = { interactiveKind: 'race_board' };
  raceBoardGroup.position.set(-4.12, 0.0, -3.38);
  raceBoardGroup.scale.setScalar(0.86);
  raceBoardGroup.rotation.y = 0.26;
  // Persistent soft Contact AO shadow stays grounded under the GLB legs after fallback swap
  const noticeAo = createStandeeContactShadow(1.68, 0.58);
  noticeAo.name = 'race_board_contact_ao';
  raceBoardGroup.add(noticeAo);
  const raceBoardFallback = createPapercraftRaceBoard();
  raceBoardGroup.add(raceBoardFallback);
  shopStageGroup.add(raceBoardGroup);
  glbLoader.mountPropWithFallback({
    id: 'prop_notice_board',
    hostGroup: raceBoardGroup,
    fallbackGroup: raceBoardFallback,
    disposals,
    onMounted: (model) => {
      model.traverse((obj) => {
        obj.userData = { ...(obj.userData ?? {}), interactiveKind: 'race_board' };
      });
    },
  });
  const raceBoardWorldPos = new THREE.Vector3(-4.12, 2.28, -3.38);

  // Warm floating bokeh dust motes
  const dustCount = 48;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * 12;
    dustPositions[i * 3 + 1] = 0.4 + Math.random() * 3.8;
    dustPositions[i * 3 + 2] = -6 + Math.random() * 9;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = new THREE.PointsMaterial({
    map: createSoftDustTexture(),
    size: 0.24,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  shopStageGroup.add(dustPoints);

  return {
    boboGroup,
    boboStepCrate,
    boboWorldPos,
    gachaMachineGroup,
    gachaMachineWorldPos,
    raceBoardGroup,
    raceBoardWorldPos,
    lanternGroups,
    dustPoints,
    ambienceRig,
  };
}

export function buildRecycleBin(
  recycleBinGroup: THREE.Group,
  disposals?: DisposalRegistry
): {
  lidPivot: THREE.Group;
  glowRing: THREE.Mesh;
} {
  clearAndDisposeGroup(recycleBinGroup);
  const { group, lidPivot, glowRing } = createPapercraftTrashCan();

  // Grounded cedar coaster plinth + soft Contact AO directly under the vermilion recycle basin
  const basinPlinthMat = new THREE.MeshStandardMaterial({
    color: 0x8f5d38,
    roughness: MATERIAL_PBR_TIERS.matteWood.roughness,
    metalness: MATERIAL_PBR_TIERS.matteWood.metalness,
    envMapIntensity: MATERIAL_PBR_TIERS.matteWood.envMapIntensity,
  });
  applyMiniatureCraftShader(basinPlinthMat);
  const basinPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.50, 0.045, 14), basinPlinthMat);
  basinPlinth.name = 'recycle_basin_cedar_coaster';
  basinPlinth.position.y = 0.0225;
  basinPlinth.receiveShadow = true;
  recycleBinGroup.add(basinPlinth);

  const basinAo = createStandeeContactShadow(1.38, 0.58);
  basinAo.name = 'recycle_basin_contact_ao';
  recycleBinGroup.add(basinAo);

  // Wrap procedural tub meshes inside lidPivot so GLB replacement preserves lid tilt & glowRing cleanly
  const proceduralTubVisuals = new THREE.Group();
  proceduralTubVisuals.name = 'recycle_basin_procedural_fallback';
  for (const child of [...lidPivot.children]) {
    lidPivot.remove(child);
    proceduralTubVisuals.add(child);
  }
  lidPivot.add(proceduralTubVisuals);
  lidPivot.position.y = 0.04;

  recycleBinGroup.add(group);
  getSharedGlbPropLoader().mountPropWithFallback({
    id: 'prop_recycle_basin',
    hostGroup: lidPivot,
    fallbackGroup: proceduralTubVisuals,
    disposals,
  });

  return { lidPivot, glowRing };
}
