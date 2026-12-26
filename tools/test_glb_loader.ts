/**
 * Headless Unit Tests for P2 Low-Poly `.glb` Prop Pipeline (`glbPropManifest.ts` & `glbPropLoader.ts`).
 *
 * Verifies:
 *  1. Tier 1 manifest budgets fit within Phase 4 Gate headroom (tris & drawCalls)
 *  2. `public/models/manifest.json` exists and parses cleanly (zero 404 guarantee)
 *  3. Material tier resolution & `calibrateGlbMaterials` (sRGB colorSpace, matte floor, anti-pure-black)
 *  4. `normalizeGlbToGroundAndHeight` ground-origin & target-height normalization
 *  5. `GlbPropLoader.mountPropWithFallback`: silent fallback when absent, template caching + atomic swap
 *     when present, mid-flight cancellation via `DisposalRegistry`, and zero-leak `disposeCache()`
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { DisposalRegistry } from '../src/scene/core/disposalRegistry';
import {
  ALL_GLB_PROP_IDS,
  ALL_GLB_PROP_MANIFEST,
  TIER1_GLB_PROP_IDS,
  TIER1_GLB_PROP_MANIFEST,
  TIER2_GLB_PROP_IDS,
  TIER2_GLB_PROP_MANIFEST,
  resolveMaterialTierForName,
} from '../src/scene/diorama/glbPropManifest';
import {
  GlbPropLoader,
  calibrateGlbMaterials,
  countObject3DStats,
  normalizeGlbToGroundAndHeight,
} from '../src/scene/diorama/glbPropLoader';
import { MATERIAL_PBR_TIERS } from '../src/scene/diorama/lightingRig';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function makeSampleGlbGroup(): THREE.Group {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(2.0, 4.0, 2.0);
  const diffuseTex = new THREE.DataTexture(new Uint8Array([200, 160, 110, 255]), 1, 1);
  const emissiveTex = new THREE.DataTexture(new Uint8Array([240, 140, 60, 255]), 1, 1);
  const mat = new THREE.MeshStandardMaterial({
    name: 'hinoki_wood_frame',
    color: new THREE.Color('#000000'), // intentionally pure black to test warm-ink clamp
    roughness: 0.1, // intentionally glossy plastic to test matte floor clamp
    metalness: 0.9,
    map: diffuseTex,
    emissiveMap: emissiveTex,
  });
  const mesh = new THREE.Mesh(geo, mat);
  // Offset intentionally off-origin to test ground/center normalization
  mesh.position.set(3.5, 5.2, -1.7);
  root.add(mesh);
  return root;
}

async function runTests(): Promise<void> {
  // 1. Tier 1 & Tier 2 manifest budget checks
  assert.equal(TIER1_GLB_PROP_IDS.length, 4, 'Expected exactly 4 Tier 1 hero props');
  assert.equal(TIER2_GLB_PROP_IDS.length, 6, 'Expected exactly 6 Tier 2 structural/atmosphere props');
  assert.equal(ALL_GLB_PROP_IDS.length, 10, 'Expected 10 total P2 GLB prop slots');

  let totalMaxTris = 0;
  let totalMaxDrawCalls = 0;
  for (const id of TIER1_GLB_PROP_IDS) {
    const spec = TIER1_GLB_PROP_MANIFEST[id];
    assert.ok(spec.targetHeight > 0.2 && spec.targetHeight < 3.0, `${id} targetHeight reasonable`);
    assert.ok(spec.maxDrawCalls <= 2, `${id} maxDrawCalls must be <= 2`);
    assert.ok(spec.maxBytes <= 409_600, `${id} maxBytes must be <= 400KB`);
    totalMaxTris += spec.maxTris;
    totalMaxDrawCalls += spec.maxDrawCalls;
  }
  assert.ok(totalMaxTris <= 4400, `Combined Tier 1 maxTris (${totalMaxTris}) must fit comfortably in budget`);
  assert.ok(totalMaxDrawCalls <= 8, `Combined Tier 1 maxDrawCalls (${totalMaxDrawCalls}) must be <= 8`);

  let tier2MaxTris = 0;
  for (const id of TIER2_GLB_PROP_IDS) {
    const spec = TIER2_GLB_PROP_MANIFEST[id];
    assert.ok(spec.targetHeight > 0.2 && spec.targetHeight < 8.0, `${id} targetHeight reasonable`);
    assert.ok(spec.maxDrawCalls <= 2, `${id} maxDrawCalls must be <= 2`);
    assert.ok(spec.maxBytes <= 409_600, `${id} maxBytes must be <= 400KB`);
    assert.equal(ALL_GLB_PROP_MANIFEST[id].id, id, `${id} registered in ALL_GLB_PROP_MANIFEST`);
    tier2MaxTris += spec.maxTris;
  }
  assert.ok(tier2MaxTris <= 7000, `Combined Tier 2 single-template maxTris (${tier2MaxTris}) fits budget`);
  assert.equal(
    TIER2_GLB_PROP_MANIFEST.prop_planter_bonsai.castShadow,
    false,
    'Instanced planters must keep castShadow=false to protect shadow-pass draw calls'
  );
  assert.equal(
    TIER2_GLB_PROP_MANIFEST.prop_alley_backdrop.castShadow,
    false,
    'Distant alley backdrop must keep castShadow=false'
  );
  assert.equal(
    TIER2_GLB_PROP_MANIFEST.prop_tea_counter.targetHeight,
    0.84,
    'prop_tea_counter must match STAGE_METRICS.counterTopY (0.84)'
  );

  // 2. Runtime public/models/manifest.json integrity (guarantees HTTP 200 & zero 404s)
  const manifestPath = path.join(REPO_ROOT, 'public', 'models', 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'public/models/manifest.json must exist');
  const parsedManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(parsedManifest.version, 1, 'manifest version must be 1');
  assert.equal(typeof parsedManifest.props, 'object', 'manifest.props must be an object');

  // 3. Material tier mapping
  assert.equal(resolveMaterialTierForName('antique_brass_hoop', 'matteWood'), 'antiqueBrass');
  assert.equal(resolveMaterialTierForName('hinoki_timber', 'antiqueBrass'), 'matteWood');
  assert.equal(resolveMaterialTierForName('glazed_ceramic_pot', 'matteWood'), 'satinCeramic');
  assert.equal(resolveMaterialTierForName('celadon_bonsai_pot', 'matteWood'), 'satinCeramic');
  assert.equal(resolveMaterialTierForName('washi_paper_slip', 'matteWood'), 'mattePaper');
  assert.equal(resolveMaterialTierForName('red_lantern_paper', 'matteWood'), 'mattePaper');
  assert.equal(resolveMaterialTierForName('tea_bush_foliage', 'matteWood'), 'matteFoliage');
  assert.equal(resolveMaterialTierForName('unknown_slot', 'satinWood'), 'satinWood');

  // 4. Material calibration + ground/height normalization
  const sample = makeSampleGlbGroup();
  const cauldronSpec = TIER1_GLB_PROP_MANIFEST.prop_tea_cauldron;
  calibrateGlbMaterials(sample, cauldronSpec);

  const sampleMesh = sample.children[0] as THREE.Mesh;
  const sampleMat = sampleMesh.material as THREE.MeshStandardMaterial;
  assert.equal(sampleMat.map?.colorSpace, THREE.SRGBColorSpace, 'diffuse map must be SRGBColorSpace');
  assert.equal(sampleMat.emissiveMap?.colorSpace, THREE.SRGBColorSpace, 'emissive map must be SRGBColorSpace');
  assert.ok(
    sampleMat.roughness >= MATERIAL_PBR_TIERS.matteWood.roughness,
    'glossy roughness must be clamped up to matteWood floor'
  );
  const lum = sampleMat.color.r * 0.2126 + sampleMat.color.g * 0.7152 + sampleMat.color.b * 0.0722;
  assert.ok(lum >= 0.015, 'pure #000000 albedo must be lifted to warm ink floor');

  const norm = normalizeGlbToGroundAndHeight(sample, cauldronSpec.targetHeight, 0.05, 0);
  const box = new THREE.Box3().setFromObject(sample);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  assert.ok(Math.abs(size.y - cauldronSpec.targetHeight) < 1e-4, `height normalized to ${cauldronSpec.targetHeight}`);
  assert.ok(Math.abs(box.min.y - 0.05) < 1e-4, 'bottom grounded to y = yOffset');
  assert.ok(Math.abs(center.x) < 1e-4 && Math.abs(center.z) < 1e-4, 'centered on X/Z origin');
  assert.equal(norm.triangleCount, 12, 'BoxGeometry has 12 triangles');
  assert.equal(norm.drawCallCount, 1, 'single mesh = 1 draw call');

  // 5. GlbPropLoader: silent fallback when absent from manifest (0 network loads!)
  let loadCount = 0;
  const emptyLoader = new GlbPropLoader({
    fetchManifest: async () => ({ version: 1, props: {} }),
    loadGltfScene: async () => {
      loadCount += 1;
      return makeSampleGlbGroup();
    },
  });
  const host1 = new THREE.Group();
  const fb1 = new THREE.Group();
  fb1.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  host1.add(fb1);

  const handle1 = emptyLoader.mountPropWithFallback({
    id: 'prop_tea_cauldron',
    hostGroup: host1,
    fallbackGroup: fb1,
  });
  const mounted1 = await handle1.promise;
  assert.equal(mounted1, false, 'should not mount when absent from manifest');
  assert.equal(loadCount, 0, 'must NOT trigger GLTF fetch when absent from manifest (zero 404s)');
  assert.equal(fb1.visible, true, 'fallback stays visible');
  assert.equal(fb1.parent, host1, 'fallback remains attached');

  // 6. GlbPropLoader: manifest present -> load once, cache across mounts, atomic swap + dispose fallback
  let activeLoadCount = 0;
  const activeLoader = new GlbPropLoader({
    fetchManifest: async () => ({
      version: 1,
      props: {
        prop_gacha_machine: {
          url: '/models/prop_gacha_machine.glb',
          tris: 12,
          drawCalls: 1,
          bytes: 4096,
        },
      },
    }),
    loadGltfScene: async () => {
      activeLoadCount += 1;
      return makeSampleGlbGroup();
    },
  });

  const hostA = new THREE.Group();
  const fbA = new THREE.Group();
  fbA.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  hostA.add(fbA);
  let onMountedTagged = false;

  const mountedA = await activeLoader.mountPropWithFallback({
    id: 'prop_gacha_machine',
    hostGroup: hostA,
    fallbackGroup: fbA,
    onMounted: (model, report) => {
      assert.equal(report.triangleCount, 12);
      assert.equal(report.drawCallCount, 1);
      model.traverse((o) => {
        o.userData = { ...(o.userData ?? {}), interactiveKind: 'gacha_machine' };
      });
      onMountedTagged = true;
    },
  }).promise;

  assert.equal(mountedA, true, 'prop_gacha_machine should mount');
  assert.equal(onMountedTagged, true, 'onMounted callback should tag interactiveKind');
  assert.equal(fbA.visible, false, 'procedural fallback hidden after swap');
  assert.equal(fbA.parent, null, 'procedural fallback removed from host');
  assert.equal(hostA.children.length, 1, 'host contains only the mounted GLB instance');
  assert.equal(countObject3DStats(hostA).triangleCount, 12);

  // Second mount reuses cached template (no second network load)
  const hostB = new THREE.Group();
  const fbB = new THREE.Group();
  hostB.add(fbB);
  const mountedB = await activeLoader.mountPropWithFallback({
    id: 'prop_gacha_machine',
    hostGroup: hostB,
    fallbackGroup: fbB,
  }).promise;
  assert.equal(mountedB, true);
  assert.equal(activeLoadCount, 1, 'template cache must prevent duplicate GLTF loads');
  assert.equal(activeLoader.getCachedTemplateCount(), 1);

  // 7. Mid-flight cancellation via DisposalRegistry prevents mounting onto disposed host
  let resolveSlowLoad!: (g: THREE.Group) => void;
  let markSlowLoadStarted!: () => void;
  const slowLoadStarted = new Promise<void>((resolve) => {
    markSlowLoadStarted = resolve;
  });
  const slowLoader = new GlbPropLoader({
    fetchManifest: async () => ({
      version: 1,
      props: {
        prop_recycle_basin: {
          url: '/models/prop_recycle_basin.glb',
          tris: 12,
          drawCalls: 1,
          bytes: 2048,
        },
      },
    }),
    loadGltfScene: () =>
      new Promise<THREE.Group>((resolve) => {
        resolveSlowLoad = resolve;
        markSlowLoadStarted();
      }),
  });
  const disposals = new DisposalRegistry();
  const hostC = new THREE.Group();
  const fbC = new THREE.Group();
  hostC.add(fbC);
  const handleC = slowLoader.mountPropWithFallback({
    id: 'prop_recycle_basin',
    hostGroup: hostC,
    fallbackGroup: fbC,
    disposals,
  });
  // Wait deterministically until GLTF load is in flight, then dispose before load resolves
  await slowLoadStarted;
  disposals.disposeAll();
  resolveSlowLoad(makeSampleGlbGroup());
  const mountedC = await handleC.promise;
  assert.equal(mountedC, false, 'cancelled mount must abort cleanly after disposeAll()');
  assert.equal(fbC.parent, hostC, 'cancelled mount must not mutate host group');

  // 8. InstancedMesh mount (`mountInstancedPropWithFallback`) for Tier 2 bonsai planters
  const instLoader = new GlbPropLoader({
    fetchManifest: async () => ({
      version: 1,
      props: {
        prop_planter_bonsai: {
          url: '/models/prop_planter_bonsai.glb',
          tris: 12,
          drawCalls: 1,
          bytes: 3072,
        },
      },
    }),
    loadGltfScene: async () => makeSampleGlbGroup(),
  });
  const instDisposals = new DisposalRegistry();
  const hostInst = new THREE.Group();
  const fbInst = new THREE.Group();
  fbInst.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  hostInst.add(fbInst);

  const mountedInst = await instLoader.mountInstancedPropWithFallback({
    id: 'prop_planter_bonsai',
    hostGroup: hostInst,
    fallbackGroup: fbInst,
    disposals: instDisposals,
    instances: Array.from({ length: 8 }, (_, idx) => ({
      position: new THREE.Vector3(idx * 1.2, 0.08, -4.7),
      rotationY: idx * 0.7,
      scale: 0.9 + idx * 0.05,
    })),
  }).promise;

  assert.equal(mountedInst, true, 'prop_planter_bonsai instanced mount should succeed');
  assert.equal(fbInst.parent, null, 'procedural planter fallback removed after instanced swap');
  const instStats = countObject3DStats(hostInst);
  assert.equal(instStats.drawCallCount, 1, '8 instances of 1-primitive template = 1 draw call');
  assert.equal(instStats.triangleCount, 12 * 8, 'instanced triangle count = 12 * 8 = 96');
  instDisposals.disposeAll();

  // 9. disposeCache releases all cached templates cleanly
  activeLoader.disposeCache();
  slowLoader.disposeCache();
  instLoader.disposeCache();
  assert.equal(activeLoader.getCachedTemplateCount(), 0, 'cache emptied after disposeCache');
  assert.equal(slowLoader.getCachedTemplateCount(), 0, 'slowLoader cache emptied after disposeCache');
  assert.equal(instLoader.getCachedTemplateCount(), 0, 'instLoader cache emptied after disposeCache');

  console.log('✅ test_glb_loader.ts passed all 9 P2 GLB pipeline assertions (Tier 1 + Tier 2 + InstancedMesh)!');
}

runTests().catch((err) => {
  console.error('❌ test_glb_loader.ts failed:', err);
  process.exit(1);
});
