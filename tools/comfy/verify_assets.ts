#!/usr/bin/env npx tsx
/**
 * Verifies ComfyUI style_bible.json completeness, privacy/portability rules,
 * Live-3D + Kontext workflow node graph integrity, refKey DAG, attachPoint bounds,
 * and optional staged/public WebP checks.
 *
 * Usage:
 *   npx tsx tools/comfy/verify_assets.ts
 *   npx tsx tools/comfy/verify_assets.ts --verify-staged
 *   npx tsx tools/comfy/verify_assets.ts --verify-public
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { ASSET_MANIFEST } from '../../src/data/assetsManifest';
import { COSMETIC_ITEMS } from '../../src/data/gacha';

const REPO_ROOT = process.cwd();
const COMFY_DIR = path.join(REPO_ROOT, 'tools', 'comfy');
const STYLE_BIBLE_PATH = path.join(COMFY_DIR, 'style_bible.json');
const STAGING_CANDIDATES_DIR = path.join(REPO_ROOT, '.comfy-staging', 'candidates');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');

const DRESSABLE_CHARS = ['bobo', 'ahong', 'dandan', 'mimi', 'danny'] as const;
const NATIVE_EXPRESSIONS = ['expr_deadpan_shift', 'expr_sparkle_tips', 'expr_blush_tipsy'] as const;
const PRODUCTION_WORKFLOWS = new Set([
  'workflow_flux_live3d_txt2img_api.json',
  'workflow_flux_kontext_edit_api.json',
]);

const VALID_ROUTES = new Set([
  'live3d_txt2img',
  'kontext_cast',
  'kontext_expression',
  'kontext_outfit',
  'kontext_wear_isolate',
]);

const FORBIDDEN_PROMPT_WORDS = [
  'yoshi',
  'nintendo',
  'paper cutout style',
  'shallow depth of field',
  'macro',
] as const;

const FORBIDDEN_PATTERNS = [
  '/home/' + 'zonesky',
  'C:\\' + 'Users',
  '/mnt/c/' + 'Users',
  'Users/' + 'User',
];

interface BibleEntry {
  key: string;
  targetPath: string;
  width: number;
  height: number;
  mode: string;
  batch: number;
  route: string;
  refKey?: string;
  pilot?: boolean;
  attachPoint?: { x: number; y: number };
  physicalScale?: number;
  prompt: string;
}

interface StyleBible {
  fluxSettings: Record<string, unknown>;
  style: Record<string, string>;
  assets: Record<string, BibleEntry>;
}

function readWebpDimensions(filePath: string): { width: number; height: number; hasAlpha: boolean } {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error(`Not a valid RIFF/WEBP file: ${filePath}`);
  }
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    const flags = buf.readUInt8(20);
    const hasAlpha = (flags & 0x10) !== 0;
    const w = 1 + buf.readUIntLE(24, 3);
    const h = 1 + buf.readUIntLE(27, 3);
    return { width: w, height: h, hasAlpha };
  }
  if (chunk === 'VP8L') {
    const b0 = buf.readUInt8(21);
    const b1 = buf.readUInt8(22);
    const b2 = buf.readUInt8(23);
    const b3 = buf.readUInt8(24);
    const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
    const w = (bits & 0x3fff) + 1;
    const h = ((bits >> 14) & 0x3fff) + 1;
    const hasAlpha = ((bits >> 28) & 1) !== 0;
    return { width: w, height: h, hasAlpha };
  }
  if (chunk === 'VP8 ') {
    const w = buf.readUInt16LE(26) & 0x3fff;
    const h = buf.readUInt16LE(28) & 0x3fff;
    return { width: w, height: h, hasAlpha: false };
  }
  throw new Error(`Unsupported WEBP chunk "${chunk}" in ${filePath}`);
}

function validateWorkflowGraph(fileName: string, errors: string[]): void {
  const fullPath = path.join(COMFY_DIR, fileName);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing production workflow file: tools/comfy/${fileName}`);
    return;
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  if (raw.includes('Paper-Cutout-Style') || raw.includes('StyleModelApply') || raw.includes('ControlNetApplyAdvanced')) {
    errors.push(`Forbidden legacy node/LoRA reference in ${fileName}`);
  }
  const graph = JSON.parse(raw) as Record<string, { class_type?: string; inputs?: Record<string, unknown> }>;
  const nodeIds = new Set(Object.keys(graph));

  let hasDualClipCpu = false;
  for (const [id, node] of Object.entries(graph)) {
    if (!node.class_type || !node.inputs) {
      errors.push(`${fileName} node ${id} missing class_type or inputs`);
      continue;
    }
    if (node.class_type === 'DualCLIPLoader' && node.inputs.device === 'cpu') {
      hasDualClipCpu = true;
    }
    for (const [inpKey, inpVal] of Object.entries(node.inputs)) {
      if (Array.isArray(inpVal) && inpVal.length === 2 && typeof inpVal[0] === 'string') {
        if (!nodeIds.has(inpVal[0])) {
          errors.push(`${fileName} node ${id}.${inpKey} references dangling node ID "${inpVal[0]}"`);
        }
      }
    }
  }
  if (!hasDualClipCpu) {
    errors.push(`${fileName} must configure DualCLIPLoader with device: "cpu"`);
  }
}

function checkForbiddenWords(text: string, label: string, errors: string[]): void {
  const lower = text.toLowerCase();
  for (const word of FORBIDDEN_PROMPT_WORDS) {
    if (lower.includes(word)) {
      errors.push(`Forbidden prompt word "${word}" in ${label}`);
    }
  }
}

function main(): void {
  const args = new Set(process.argv.slice(2));
  const verifyStaged = args.has('--verify-staged');
  const verifyPublic = args.has('--verify-public');

  const errors: string[] = [];

  // 1. Privacy check across tools/comfy/* & ensure no obsolete workflows remain
  for (const file of fs.readdirSync(COMFY_DIR)) {
    const full = path.join(COMFY_DIR, file);
    if (!fs.statSync(full).isFile()) continue;
    if (file.startsWith('workflow_flux_') && file.endsWith('.json') && !PRODUCTION_WORKFLOWS.has(file)) {
      errors.push(`Obsolete workflow file must be removed: tools/comfy/${file}`);
    }
    const content = fs.readFileSync(full, 'utf8');
    for (const pat of FORBIDDEN_PATTERNS) {
      if (content.includes(pat)) {
        errors.push(`Forbidden private path "${pat}" found in tools/comfy/${file}`);
      }
    }
  }

  // 2. Style bible coverage & schema check
  const bible = JSON.parse(fs.readFileSync(STYLE_BIBLE_PATH, 'utf8')) as StyleBible;
  const assets = bible.assets ?? {};

  if (assets['master_style_anchor']) {
    errors.push('Obsolete master_style_anchor must be removed from style_bible.json (use standee_bobo)');
  }

  for (const [k, v] of Object.entries(bible.style ?? {})) {
    checkForbiddenWords(v, `style_bible.style.${k}`, errors);
  }

  for (const key of Object.keys(ASSET_MANIFEST)) {
    if (!assets[key]) {
      errors.push(`Missing ASSET_MANIFEST key in style_bible.json: ${key}`);
    }
  }

  for (const reqStandee of ['standee_bobo', 'standee_ahong', 'standee_master']) {
    if (!assets[reqStandee]) {
      errors.push(`Missing required standee in style_bible.json: ${reqStandee}`);
    }
  }

  for (const cid of DRESSABLE_CHARS) {
    for (const expr of NATIVE_EXPRESSIONS) {
      const k = `standee_${cid}__${expr}`;
      if (!assets[k]) {
        errors.push(`Missing native expression variant in style_bible.json: ${k}`);
      }
    }
    const apronK = `standee_${cid}__outfit_convenience_apron`;
    if (!assets[apronK]) {
      errors.push(`Missing universal apron variant in style_bible.json: ${apronK}`);
    }
  }

  for (const item of COSMETIC_ITEMS) {
    const entry = assets[item.id];
    if (!entry) {
      errors.push(`Missing COSMETIC_ITEMS id in style_bible.json: ${item.id}`);
    } else {
      if (!entry.targetPath.startsWith('/assets/cosmetics/') || !entry.targetPath.endsWith('.webp')) {
        errors.push(`Cosmetic ${item.id} has invalid targetPath: ${entry.targetPath}`);
      }
      if (entry.width !== 1024 || entry.height !== 1024) {
        errors.push(`Cosmetic ${item.id} must be 1024x1024, got ${entry.width}x${entry.height}`);
      }
    }
    if (item.attachPoint) {
      if (
        item.attachPoint.x < 0 ||
        item.attachPoint.x > 1 ||
        item.attachPoint.y < 0 ||
        item.attachPoint.y > 1
      ) {
        errors.push(`COSMETIC_ITEMS[${item.id}] attachPoint out of 0..1 bounds`);
      }
    }
  }

  const validModes = new Set(['diecut_standee', 'diecut_token', 'scene_bg', 'tile_texture']);
  for (const [key, entry] of Object.entries(assets)) {
    if (!entry.targetPath.endsWith('.webp')) {
      errors.push(`Asset ${key} targetPath must end with .webp: ${entry.targetPath}`);
    }
    if (!validModes.has(entry.mode)) {
      errors.push(`Asset ${key} has invalid mode: ${entry.mode}`);
    }
    if (!VALID_ROUTES.has(entry.route)) {
      errors.push(`Asset ${key} has invalid route: ${entry.route}`);
    }
    if (entry.route !== 'live3d_txt2img') {
      if (!entry.refKey || !assets[entry.refKey]) {
        errors.push(`Kontext asset ${key} has missing/invalid refKey: ${entry.refKey ?? '(none)'}`);
      }
    }
    if (entry.width <= 0 || entry.height <= 0) {
      errors.push(`Asset ${key} has invalid dimensions: ${entry.width}x${entry.height}`);
    }
    checkForbiddenWords(entry.prompt, `style_bible.assets.${key}.prompt`, errors);
    if (entry.attachPoint) {
      if (
        entry.attachPoint.x < 0 ||
        entry.attachPoint.x > 1 ||
        entry.attachPoint.y < 0 ||
        entry.attachPoint.y > 1
      ) {
        errors.push(`style_bible.json[${key}] attachPoint out of 0..1 bounds`);
      }
    }
  }

  // 2b. refKey DAG cycle check
  for (const key of Object.keys(assets)) {
    const visited = new Set<string>();
    let cur: string | undefined = key;
    while (cur) {
      if (visited.has(cur)) {
        errors.push(`Cyclic refKey chain detected involving ${cur}`);
        break;
      }
      visited.add(cur);
      cur = assets[cur]?.refKey;
    }
  }

  // 3. Production Workflow JSON graph validation
  for (const wfName of PRODUCTION_WORKFLOWS) {
    validateWorkflowGraph(wfName, errors);
  }

  // 4. Optional staged WebP verification
  let stagedChecked = 0;
  if (verifyStaged && fs.existsSync(STAGING_CANDIDATES_DIR)) {
    for (const key of fs.readdirSync(STAGING_CANDIDATES_DIR)) {
      const entry = assets[key];
      if (!entry) continue;
      const keyDir = path.join(STAGING_CANDIDATES_DIR, key);
      for (const file of fs.readdirSync(keyDir)) {
        if (!file.endsWith('.webp')) continue;
        const info = readWebpDimensions(path.join(keyDir, file));
        stagedChecked++;
        if (info.width !== entry.width || info.height !== entry.height) {
          errors.push(`Staged ${key}/${file} dimension mismatch: ${info.width}x${info.height} != ${entry.width}x${entry.height}`);
        }
        if ((entry.mode === 'diecut_standee' || entry.mode === 'diecut_token') && !info.hasAlpha) {
          errors.push(`Staged ${key}/${file} missing RGBA alpha channel`);
        }
      }
    }
  }

  // 5. Optional public WebP verification
  let publicChecked = 0;
  if (verifyPublic) {
    for (const entry of Object.values(assets)) {
      const pubFile = path.join(PUBLIC_DIR, entry.targetPath.replace(/^\/+/, ''));
      if (!fs.existsSync(pubFile)) continue;
      const info = readWebpDimensions(pubFile);
      publicChecked++;
      if (info.width !== entry.width || info.height !== entry.height) {
        errors.push(`Public ${entry.targetPath} dimension mismatch: ${info.width}x${info.height} != ${entry.width}x${entry.height}`);
      }
      if ((entry.mode === 'diecut_standee' || entry.mode === 'diecut_token') && !info.hasAlpha) {
        errors.push(`Public ${entry.targetPath} missing RGBA alpha channel`);
      }
    }
  }

  if (errors.length > 0) {
    console.error('verify_assets.ts FAILED:');
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log(
    `verify_assets.ts PASSED: ${Object.keys(assets).length} assets covered (${Object.keys(ASSET_MANIFEST).length} manifest + 2 standees + ${COSMETIC_ITEMS.length} cosmetics + 15 native expressions + 5 apron variants), valid refKey DAG, 2 Live-3D/Kontext workflows verified, 0 forbidden words, 0 privacy violations.` +
      (verifyStaged ? ` Staged WebPs checked: ${stagedChecked}.` : '') +
      (verifyPublic ? ` Public WebPs checked: ${publicChecked}.` : '')
  );
}

main();
