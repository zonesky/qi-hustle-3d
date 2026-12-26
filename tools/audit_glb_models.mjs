#!/usr/bin/env node
/**
 * P2 Low-Poly `.glb` Budget Auditor & Runtime Manifest Synchronizer.
 *
 * Inspects `public/models/prop_*.glb` against `p2_glb_props_plan.md` budgets:
 *  - Binary glTF 2.0 header validation
 *  - Per-prop triangle count <= maxTris
 *  - Per-prop draw calls (mesh primitives) <= maxDrawCalls
 *  - File size <= maxBytes (150 KB target)
 *  - Forbids pure black (#000000) PBR baseColorFactor
 *  - Checks non-degenerate geometry bounds
 *
 * Usage:
 *   node tools/audit_glb_models.mjs          # audit only
 *   node tools/audit_glb_models.mjs --sync   # audit & update public/models/manifest.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const MODELS_DIR = path.join(REPO_ROOT, 'public', 'models');
const MANIFEST_PATH = path.join(MODELS_DIR, 'manifest.json');

const GLB_PROP_BUDGETS = {
  // Tier 1: Hero Focal Props (Tripo Image-to-3D + Smooth Textured Blender Craft)
  prop_tea_cauldron: { tier: 1, fileName: 'prop_tea_cauldron.glb', maxTris: 900, maxDrawCalls: 2, maxBytes: 262_144 },
  prop_gacha_machine: { tier: 1, fileName: 'prop_gacha_machine.glb', maxTris: 1450, maxDrawCalls: 2, maxBytes: 409_600 },
  prop_recycle_basin: { tier: 1, fileName: 'prop_recycle_basin.glb', maxTris: 650, maxDrawCalls: 2, maxBytes: 262_144 },
  prop_cash_register: { tier: 1, fileName: 'prop_cash_register.glb', maxTris: 1150, maxDrawCalls: 2, maxBytes: 409_600 },
  // Tier 2: Structural & Atmosphere Props
  prop_notice_board: { tier: 2, fileName: 'prop_notice_board.glb', maxTris: 1250, maxDrawCalls: 2, maxBytes: 409_600 },
  prop_tea_counter: { tier: 2, fileName: 'prop_tea_counter.glb', maxTris: 950, maxDrawCalls: 2, maxBytes: 409_600 },
  prop_lantern_pair: { tier: 2, fileName: 'prop_lantern_pair.glb', maxTris: 450, maxDrawCalls: 2, maxBytes: 262_144 },
  prop_planter_bonsai: { tier: 2, fileName: 'prop_planter_bonsai.glb', maxTris: 450, maxDrawCalls: 2, maxBytes: 262_144 },
  prop_teashop_pavilion: { tier: 2, fileName: 'prop_teashop_pavilion.glb', maxTris: 1850, maxDrawCalls: 2, maxBytes: 409_600 },
  prop_alley_backdrop: { tier: 2, fileName: 'prop_alley_backdrop.glb', maxTris: 1750, maxDrawCalls: 2, maxBytes: 409_600 },
};

function parseGlbJson(buffer) {
  if (buffer.length < 20) {
    throw new Error('File too small to be a valid GLB');
  }
  const magic = buffer.readUInt32LE(0);
  const version = buffer.readUInt32LE(4);
  if (magic !== 0x46546c67 || version !== 2) {
    throw new Error(`Invalid GLB header (magic=0x${magic.toString(16)}, version=${version})`);
  }
  const chunkLen = buffer.readUInt32LE(12);
  const chunkType = buffer.readUInt32LE(16);
  if (chunkType !== 0x4e4f534a) {
    throw new Error('First GLB chunk is not JSON');
  }
  const jsonText = buffer.subarray(20, 20 + chunkLen).toString('utf8');
  return JSON.parse(jsonText);
}

function inspectGlbFile(filePath, spec) {
  const buf = fs.readFileSync(filePath);
  const gltf = parseGlbJson(buf);
  const accessors = Array.isArray(gltf.accessors) ? gltf.accessors : [];
  const meshes = Array.isArray(gltf.meshes) ? gltf.meshes : [];
  const nodes = Array.isArray(gltf.nodes) ? gltf.nodes : [];
  const materials = Array.isArray(gltf.materials) ? gltf.materials : [];

  // Count how many times each mesh is referenced by nodes (defaults to 1 if scene has no nodes)
  const meshUseCounts = new Map();
  for (const node of nodes) {
    if (typeof node.mesh === 'number') {
      meshUseCounts.set(node.mesh, (meshUseCounts.get(node.mesh) ?? 0) + 1);
    }
  }
  if (meshUseCounts.size === 0) {
    meshes.forEach((_, idx) => meshUseCounts.set(idx, 1));
  }

  let tris = 0;
  let drawCalls = 0;
  let hasBounds = false;

  for (const [meshIdx, count] of meshUseCounts.entries()) {
    const mesh = meshes[meshIdx];
    if (!mesh || !Array.isArray(mesh.primitives)) continue;
    for (const prim of mesh.primitives) {
      drawCalls += count;
      const mode = prim.mode ?? 4; // 4 = TRIANGLES
      const idxAcc = typeof prim.indices === 'number' ? accessors[prim.indices] : null;
      const posAcc =
        prim.attributes && typeof prim.attributes.POSITION === 'number'
          ? accessors[prim.attributes.POSITION]
          : null;
      if (posAcc && Array.isArray(posAcc.min) && Array.isArray(posAcc.max)) {
        hasBounds = true;
      }
      const vertexCount = idxAcc ? idxAcc.count : posAcc ? posAcc.count : 0;
      const primTris = mode === 4 ? Math.floor(vertexCount / 3) : Math.max(0, vertexCount - 2);
      tris += primTris * count;
    }
  }

  const errors = [];
  if (buf.length > spec.maxBytes) {
    errors.push(`size ${(buf.length / 1024).toFixed(1)}KB > ${(spec.maxBytes / 1024).toFixed(0)}KB`);
  }
  if (tris === 0) {
    errors.push('0 triangles found');
  } else if (tris > spec.maxTris) {
    errors.push(`tris ${tris} > max ${spec.maxTris}`);
  }
  if (drawCalls > spec.maxDrawCalls) {
    errors.push(`drawCalls ${drawCalls} > max ${spec.maxDrawCalls}`);
  }
  if (!hasBounds) {
    errors.push('missing POSITION accessor min/max bounds');
  }

  for (const mat of materials) {
    const c = mat?.pbrMetallicRoughness?.baseColorFactor;
    if (Array.isArray(c) && c.length >= 3) {
      const lum = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
      if (lum < 0.015 && !mat?.pbrMetallicRoughness?.baseColorTexture) {
        errors.push(`material "${mat.name ?? 'unnamed'}" uses forbidden pure black albedo`);
      }
    }
  }

  return { bytes: buf.length, tris, drawCalls, errors };
}

function main() {
  const syncMode = process.argv.includes('--sync');
  fs.mkdirSync(MODELS_DIR, { recursive: true });

  const nextProps = {};
  let failed = 0;
  let presentCount = 0;

  console.log('=== P2 Low-Poly GLB Props Audit (Tier 1 + Tier 2) ===');
  for (const [id, spec] of Object.entries(GLB_PROP_BUDGETS)) {
    const filePath = path.join(MODELS_DIR, spec.fileName);
    if (!fs.existsSync(filePath)) {
      console.log(`  [PENDING] T${spec.tier} ${id} (${spec.fileName}) -> using procedural fallback (budget <=${spec.maxTris} tris, <=${spec.maxDrawCalls} calls)`);
      continue;
    }

    presentCount += 1;
    try {
      const res = inspectGlbFile(filePath, spec);
      if (res.errors.length > 0) {
        failed += 1;
        console.error(`  [FAIL]    T${spec.tier} ${id}: ${res.errors.join('; ')}`);
      } else {
        console.log(
          `  [PASS]    T${spec.tier} ${id}: ${res.tris}/${spec.maxTris} tris | ${res.drawCalls}/${spec.maxDrawCalls} calls | ${(res.bytes / 1024).toFixed(1)}KB`
        );
        nextProps[id] = {
          url: `/models/${spec.fileName}`,
          tris: res.tris,
          drawCalls: res.drawCalls,
          bytes: res.bytes,
          updatedAt: new Date().toISOString(),
        };
      }
    } catch (err) {
      failed += 1;
      console.error(`  [FAIL]    ${id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (failed > 0) {
    console.error(`\n❌ GLB audit failed (${failed} error(s)). Manifest not updated.`);
    process.exit(1);
  }

  if (syncMode) {
    const payload = {
      version: 1,
      description:
        'Runtime registry of validated P2 low-poly .glb diorama props. Populated automatically via `node tools/audit_glb_models.mjs --sync`.',
      props: nextProps,
    };
    fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.log(`\n✅ Synced ${MANIFEST_PATH} (${Object.keys(nextProps).length} active GLB prop(s)).`);
  } else {
    console.log(`\n✅ GLB audit passed (${presentCount} authored / ${Object.keys(GLB_PROP_BUDGETS).length} Tier 1+2 slots).`);
  }
}

main();
