#!/usr/bin/env npx tsx
/**
 * Local ComfyUI Live-3D LoRA + FLUX.1-Kontext-dev Asset Generator
 *
 * Usage:
 *   npx tsx tools/comfy/generate_assets.ts --cast --dry-run
 *   npx tsx tools/comfy/generate_assets.ts --gate0 --dry-run
 *   npx tsx tools/comfy/generate_assets.ts --batch 1 --resume --dry-run
 *   npx tsx tools/comfy/generate_assets.ts --key standee_bobo --anchor-raw /path/to/bobo.png
 */

import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import {
  compileKontextCastPrompt,
  compileKontextExpressionPrompt,
  compileKontextIsolatePrompt,
  compileKontextOutfitPrompt,
  compileKontextWearPrompt,
  compileLive3dPrompt,
  type CraftCategory,
  type PrimaryMaterial,
} from './prompt_compiler';

const execFileAsync = promisify(execFile);

const REPO_ROOT = process.cwd();
const COMFY_DIR = path.join(REPO_ROOT, 'tools', 'comfy');
const STYLE_BIBLE_PATH = path.join(COMFY_DIR, 'style_bible.json');
const WORKFLOW_LIVE3D_PATH = path.join(COMFY_DIR, 'workflow_flux_live3d_txt2img_api.json');
const WORKFLOW_KONTEXT_PATH = path.join(COMFY_DIR, 'workflow_flux_kontext_edit_api.json');
const POSTPROCESS_SCRIPT = path.join(COMFY_DIR, 'postprocess_diecut.py');

const STAGING_DIR = path.join(REPO_ROOT, '.comfy-staging');
const RAW_DIR = path.join(STAGING_DIR, 'raw');
const CANDIDATES_DIR = path.join(STAGING_DIR, 'candidates');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');

const COMFYUI_URL = (process.env.COMFYUI_URL ?? 'http://127.0.0.1:8188').replace(/\/+$/, '');
const COMFY_PYTHON = process.env.COMFY_PYTHON ?? 'python3';
const WIN_CURL_EXE = '/mnt/c/Windows/System32/curl.exe';
const PROMPT_WATCHDOG_MS = 300_000; // 300s per-prompt watchdog

const CAST_KEYS = [
  'standee_bobo',
  'standee_ahong',
  'standee_dandan',
  'standee_mimi',
  'standee_danny',
  'standee_master',
] as const;

const GATE0_KEYS = [
  'standee_bobo',
  'standee_ahong',
  'standee_bobo__expr_sparkle_tips',
  'standee_ahong__expr_deadpan_shift',
  'headgear_sprout_hood',
  'mount_blue_white_slipper',
  'item_tea_4',
] as const;

type AssetMode = 'diecut_standee' | 'diecut_token' | 'scene_bg' | 'tile_texture';
type RouteKind =
  | 'live3d_txt2img'
  | 'kontext_cast'
  | 'kontext_expression'
  | 'kontext_outfit'
  | 'kontext_wear_isolate';

type UnetFamily = 'flux1-dev' | 'flux1-kontext-dev';

interface BibleEntry {
  key: string;
  targetPath: string;
  width: number;
  height: number;
  mode: AssetMode;
  batch: number;
  route: RouteKind;
  refKey?: string;
  slot?: string;
  baseKey?: string;
  pilot?: boolean;
  primaryMaterial?: PrimaryMaterial;
  borderStyle?: 'none' | 'slim' | 'classic';
  singleComponent?: boolean;
  attachPoint?: { x: number; y: number };
  physicalScale?: number;
  prompt: string;
}

interface StyleBible {
  version: string;
  fluxSettings: {
    unet: string;
    kontextUnet: string;
    clipL: string;
    t5xxl: string;
    vae: string;
    lora: string;
    loraStrength: number;
    steps: number;
    kontextSteps: number;
    guidance: number;
    kontextGuidance: number;
    sampler: string;
    scheduler: string;
  };
  assets: Record<string, BibleEntry>;
}

interface CandidateMeta {
  key: string;
  targetPath: string;
  mode: AssetMode;
  route: RouteKind;
  width: number;
  height: number;
  prompt: string;
  candidates: Array<{
    seed: number;
    file: string;
    generatedAt: string;
  }>;
}

interface CliArgs {
  cast: boolean;
  gate0: boolean;
  pilot: boolean;
  batch: string | null;
  key: string | null;
  anchorRaw: string | null;
  candidates: number;
  resume: boolean;
  force: boolean;
  dryRun: boolean;
}

type WorkflowNode = { class_type: string; inputs: Record<string, unknown> };
type WorkflowGraph = Record<string, WorkflowNode>;

function parseArgs(argv: string[]): CliArgs {
  let cast = false;
  let gate0 = false;
  let pilot = false;
  let batch: string | null = null;
  let key: string | null = null;
  let anchorRaw: string | null = null;
  let candidatesExplicit: number | null = null;
  let resume = false;
  let force = false;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--cast') cast = true;
    else if (arg === '--gate0') gate0 = true;
    else if (arg === '--pilot') pilot = true;
    else if (arg === '--batch') batch = argv[++i] ?? null;
    else if (arg === '--key') key = argv[++i] ?? null;
    else if (arg === '--anchor-raw') anchorRaw = argv[++i] ?? null;
    else if (arg === '--candidates') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1) {
        throw new Error(`Invalid --candidates value: ${argv[i]}`);
      }
      candidatesExplicit = n;
    } else if (arg === '--resume') resume = true;
    else if (arg === '--force') force = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '-h' || arg === '--help') {
      console.log(
        'Usage: npx tsx tools/comfy/generate_assets.ts [--cast] [--gate0] [--batch 0..5|all] [--key <key>] [--anchor-raw <path>] [--candidates <n>] [--resume] [--force] [--dry-run]'
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  const candidates = candidatesExplicit ?? (cast || gate0 || pilot ? 1 : 3);
  return { cast, gate0, pilot, batch, key, anchorRaw, candidates, resume, force, dryRun };
}

function getUnetFamily(route: RouteKind): UnetFamily {
  return route === 'live3d_txt2img' ? 'flux1-dev' : 'flux1-kontext-dev';
}

function resolveGenerationSize(entry: BibleEntry): { genW: number; genH: number } {
  if (entry.route !== 'live3d_txt2img') {
    return { genW: 1024, genH: 1024 };
  }
  if (entry.mode === 'scene_bg') {
    return { genW: entry.width, genH: entry.height };
  }
  if (entry.width <= 512 && entry.height <= 512) {
    return { genW: 768, genH: 768 };
  }
  return { genW: 1024, genH: 1024 };
}

function inferCategory(entry: BibleEntry): CraftCategory {
  if (entry.slot === 'expression') return 'character_expression';
  if (entry.slot === 'outfit') return 'character_outfit';
  if (entry.slot) return 'cosmetic_prop';
  if (entry.mode === 'diecut_standee') return 'character_standee';
  if (entry.mode === 'scene_bg') return 'scene_bg';
  if (entry.mode === 'tile_texture') return 'tile_texture';
  return 'board_token';
}

function compilePromptsForEntry(entry: BibleEntry): { primary: string; isolate?: string } {
  switch (entry.route) {
    case 'live3d_txt2img':
      return {
        primary: compileLive3dPrompt({
          category: inferCategory(entry),
          primaryMaterial: entry.primaryMaterial ?? 'mixed_craft',
          subject: entry.prompt,
          slot: entry.slot,
        }),
      };
    case 'kontext_cast':
      return { primary: compileKontextCastPrompt(entry.prompt) };
    case 'kontext_expression':
      return { primary: compileKontextExpressionPrompt(entry.prompt) };
    case 'kontext_outfit':
      return { primary: compileKontextOutfitPrompt(entry.prompt) };
    case 'kontext_wear_isolate': {
      const slot = entry.slot === 'face_acc' ? 'face_acc' : 'headgear';
      return {
        primary: compileKontextWearPrompt(entry.prompt, slot),
        isolate: compileKontextIsolatePrompt(entry.prompt),
      };
    }
  }
}

function orderEntriesByUnetAndTopology(bible: StyleBible, entries: BibleEntry[]): BibleEntry[] {
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const depthMemo = new Map<string, number>();

  const getDepth = (key: string, visiting = new Set<string>()): number => {
    if (depthMemo.has(key)) return depthMemo.get(key)!;
    if (visiting.has(key)) {
      throw new Error(`Cyclic refKey detected at ${key}`);
    }
    const entry = bible.assets[key];
    if (!entry || !entry.refKey) {
      depthMemo.set(key, 0);
      return 0;
    }
    visiting.add(key);
    const d = 1 + getDepth(entry.refKey, visiting);
    visiting.delete(key);
    depthMemo.set(key, d);
    return d;
  };

  // Group 1: live3d_txt2img (flux1-dev)
  // Group 2: kontext_* (flux1-kontext-dev), sorted by topological refKey depth
  const live3d = entries.filter((e) => e.route === 'live3d_txt2img');
  const kontext = entries
    .filter((e) => e.route !== 'live3d_txt2img')
    .sort((a, b) => {
      const da = getDepth(a.key);
      const db = getDepth(b.key);
      if (da !== db) return da - db;
      // Within same depth, keep cast before expression/outfit/wear_isolate
      const routeOrder: Record<RouteKind, number> = {
        live3d_txt2img: 0,
        kontext_cast: 1,
        kontext_expression: 2,
        kontext_outfit: 3,
        kontext_wear_isolate: 4,
      };
      return routeOrder[a.route] - routeOrder[b.route];
    });

  // Ensure any refKey in selection appears in valid order
  for (const e of kontext) {
    if (e.refKey && byKey.has(e.refKey)) {
      const refDepth = getDepth(e.refKey);
      const myDepth = getDepth(e.key);
      if (refDepth >= myDepth) {
        throw new Error(`Invalid topological order for ${e.key} -> ${e.refKey}`);
      }
    }
  }

  return [...live3d, ...kontext];
}

function hasExistingCandidates(key: string): boolean {
  const dir = path.join(CANDIDATES_DIR, key);
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir).some((f) => f.endsWith('.webp'));
}

async function spawnCurl(args: string[]): Promise<Buffer> {
  const { spawn } = await import('node:child_process');
  return new Promise((resolve, reject) => {
    const child = spawn(WIN_CURL_EXE, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.stderr.on('data', (c: Buffer) => errChunks.push(c));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`curl.exe exited ${code}: ${Buffer.concat(errChunks).toString('utf8')}`));
        return;
      }
      resolve(Buffer.concat(chunks));
    });
  });
}

async function comfyFetchBuffer(
  urlPath: string,
  options?: { method?: 'GET' | 'POST'; jsonBody?: unknown }
): Promise<Buffer> {
  const url = `${COMFYUI_URL}${urlPath}`;
  const method = options?.method ?? 'GET';
  const bodyStr = options?.jsonBody !== undefined ? JSON.stringify(options.jsonBody) : undefined;

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: bodyStr ? { 'Content-Type': 'application/json' } : undefined,
      body: bodyStr,
    });
  } catch (err) {
    if (!fs.existsSync(WIN_CURL_EXE)) throw err;
    if (bodyStr !== undefined) {
      const tmpPayload = path.join(
        STAGING_DIR,
        `tmp_payload_${Date.now()}_${Math.random().toString(36).slice(2)}.json`
      );
      fs.mkdirSync(STAGING_DIR, { recursive: true });
      fs.writeFileSync(tmpPayload, bodyStr, 'utf8');
      try {
        const winPayload = (await execFileAsync('wslpath', ['-w', tmpPayload])).stdout.trim();
        return await spawnCurl([
          '-sS',
          '-f',
          '-X',
          method,
          '-H',
          'Content-Type: application/json',
          '--data-binary',
          `@${winPayload}`,
          url,
        ]);
      } finally {
        if (fs.existsSync(tmpPayload)) fs.unlinkSync(tmpPayload);
      }
    }
    return await spawnCurl(['-sS', '-f', '-X', method, url]);
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}${errBody ? `: ${errBody}` : ''}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function comfyFetchJson<T>(
  urlPath: string,
  options?: { method?: 'GET' | 'POST'; jsonBody?: unknown }
): Promise<T> {
  const buf = await comfyFetchBuffer(urlPath, options);
  const txt = buf.toString('utf8').trim();
  return (txt ? JSON.parse(txt) : {}) as T;
}

async function comfyUploadImage(localPath: string, uploadName: string): Promise<string> {
  const url = `${COMFYUI_URL}/upload/image`;
  const fileBuf = fs.readFileSync(localPath);
  try {
    const form = new FormData();
    form.append('image', new Blob([fileBuf], { type: 'image/png' }), uploadName);
    form.append('overwrite', 'true');
    const res = await fetch(url, { method: 'POST', body: form });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Upload HTTP ${res.status} ${res.statusText}${errBody ? `: ${errBody}` : ''}`);
    }
    const json = (await res.json()) as { name?: string };
    return json.name ?? uploadName;
  } catch (err) {
    if (!fs.existsSync(WIN_CURL_EXE)) throw err;
    const winFile = (await execFileAsync('wslpath', ['-w', localPath])).stdout.trim();
    const outBuf = await spawnCurl([
      '-sS',
      '-f',
      '-X',
      'POST',
      '-F',
      `image=@${winFile};filename=${uploadName}`,
      '-F',
      'overwrite=true',
      url,
    ]);
    const json = JSON.parse(outBuf.toString('utf8')) as { name?: string };
    return json.name ?? uploadName;
  }
}

async function comfyFreeVram(unloadModels: boolean): Promise<void> {
  await comfyFetchBuffer('/free', {
    method: 'POST',
    jsonBody: { unload_models: unloadModels, free_memory: true },
  }).catch(() => undefined);
}

async function toPythonPath(filePath: string): Promise<string> {
  if (COMFY_PYTHON.toLowerCase().endsWith('.exe')) {
    const { stdout } = await execFileAsync('wslpath', ['-w', filePath]);
    return stdout.trim();
  }
  return filePath;
}

function validateWorkflow(wf: WorkflowGraph, extraRequired: string[]): void {
  const requiredTypes = [
    'UnetLoaderGGUF',
    'DualCLIPLoader',
    'VAELoader',
    'CLIPTextEncode',
    'FluxGuidance',
    'KSampler',
    'VAEDecode',
    'SaveImage',
    ...extraRequired,
  ];
  const present = new Set(Object.values(wf).map((n) => n.class_type));
  for (const t of requiredTypes) {
    if (!present.has(t)) {
      throw new Error(`Workflow template missing required node class_type: ${t}`);
    }
  }
  for (const node of Object.values(wf)) {
    if (node.class_type === 'DualCLIPLoader' && node.inputs?.device !== 'cpu') {
      throw new Error('DualCLIPLoader must set device="cpu"');
    }
  }
}

function resolveLoraStrength(bible: StyleBible, entry: BibleEntry): number {
  const isCharacterOrCreature =
    entry.mode === 'diecut_standee' ||
    entry.key.startsWith('npc_') ||
    entry.key.startsWith('cust_') ||
    (entry.slot === 'pet_follower' && entry.key !== 'pet_paper_crane');
  if (isCharacterOrCreature) {
    return bible.fluxSettings.loraStrength;
  }
  // Inanimate objects, mounts, held props, board tokens, scenes, and tiles use 0.0
  // (pure FLUX.1-dev with stylized 3D matte-vinyl prompting) so character-LoRA
  // blind-box animal/humanoid biases can never intrude on props, frames, or icons.
  return 0;
}

function buildLive3dWorkflow(
  template: WorkflowGraph,
  bible: StyleBible,
  entry: BibleEntry,
  promptText: string,
  seed: number
): WorkflowGraph {
  const wf = JSON.parse(JSON.stringify(template)) as WorkflowGraph;
  const { genW, genH } = resolveGenerationSize(entry);
  const loraStrength = resolveLoraStrength(bible, entry);

  for (const node of Object.values(wf)) {
    if (!node.inputs) continue;
    if (node.class_type === 'UnetLoaderGGUF') {
      node.inputs.unet_name = bible.fluxSettings.unet;
    } else if (node.class_type === 'DualCLIPLoader') {
      node.inputs.clip_name1 = bible.fluxSettings.clipL;
      node.inputs.clip_name2 = bible.fluxSettings.t5xxl;
      node.inputs.device = 'cpu';
    } else if (node.class_type === 'VAELoader') {
      node.inputs.vae_name = bible.fluxSettings.vae;
    } else if (node.class_type === 'LoraLoaderModelOnly') {
      node.inputs.lora_name = bible.fluxSettings.lora;
      node.inputs.strength_model = loraStrength;
    } else if (node.class_type === 'CLIPTextEncode' && node.inputs.text === '__PROMPT__') {
      node.inputs.text = promptText;
    } else if (node.class_type === 'FluxGuidance') {
      node.inputs.guidance = bible.fluxSettings.guidance;
    } else if (node.class_type === 'EmptySD3LatentImage') {
      node.inputs.width = genW;
      node.inputs.height = genH;
    } else if (node.class_type === 'KSampler') {
      if (loraStrength <= 0) {
        // Bypass LoraLoaderModelOnly completely for inanimate icons/objects so
        // character-LoRA weights cannot bias the diffusion graph.
        node.inputs.model = ['1', 0];
      }
      node.inputs.seed = seed;
      node.inputs.steps = bible.fluxSettings.steps;
      node.inputs.sampler_name = bible.fluxSettings.sampler;
      node.inputs.scheduler = bible.fluxSettings.scheduler;
    } else if (node.class_type === 'SaveImage') {
      node.inputs.filename_prefix = `qi_hustle_3d/${entry.key}`;
    }
  }
  return wf;
}

function buildKontextWorkflow(
  template: WorkflowGraph,
  bible: StyleBible,
  entry: BibleEntry,
  promptText: string,
  refImageName: string,
  seed: number,
  suffix = ''
): WorkflowGraph {
  const wf = JSON.parse(JSON.stringify(template)) as WorkflowGraph;

  for (const node of Object.values(wf)) {
    if (!node.inputs) continue;
    if (node.class_type === 'UnetLoaderGGUF') {
      node.inputs.unet_name = bible.fluxSettings.kontextUnet;
    } else if (node.class_type === 'DualCLIPLoader') {
      node.inputs.clip_name1 = bible.fluxSettings.clipL;
      node.inputs.clip_name2 = bible.fluxSettings.t5xxl;
      node.inputs.device = 'cpu';
    } else if (node.class_type === 'VAELoader') {
      node.inputs.vae_name = bible.fluxSettings.vae;
    } else if (node.class_type === 'LoadImage') {
      node.inputs.image = refImageName;
    } else if (node.class_type === 'CLIPTextEncode' && node.inputs.text === '__PROMPT__') {
      node.inputs.text = promptText;
    } else if (node.class_type === 'FluxGuidance') {
      node.inputs.guidance = bible.fluxSettings.kontextGuidance;
    } else if (node.class_type === 'KSampler') {
      node.inputs.seed = seed;
      node.inputs.steps = bible.fluxSettings.kontextSteps;
      node.inputs.sampler_name = bible.fluxSettings.sampler;
      node.inputs.scheduler = bible.fluxSettings.scheduler;
    } else if (node.class_type === 'SaveImage') {
      node.inputs.filename_prefix = `qi_hustle_3d/${entry.key}${suffix}`;
    }
  }
  return wf;
}

function selectEntries(bible: StyleBible, args: CliArgs): BibleEntry[] {
  const all = Object.values(bible.assets);
  if (args.key) {
    const found = bible.assets[args.key];
    if (!found) throw new Error(`Unknown asset key: ${args.key}`);
    return [found];
  }
  if (args.cast) {
    return CAST_KEYS.map((k) => {
      const found = bible.assets[k];
      if (!found) throw new Error(`Missing --cast key in style_bible.json: ${k}`);
      return found;
    });
  }
  if (args.gate0) {
    return GATE0_KEYS.map((k) => {
      const found = bible.assets[k];
      if (!found) throw new Error(`Missing --gate0 key in style_bible.json: ${k}`);
      return found;
    });
  }
  if (args.pilot) {
    return all.filter((e) => e.pilot === true);
  }
  if (args.batch) {
    if (args.batch === 'all') return all;
    const b = Number(args.batch);
    if (!Number.isInteger(b) || b < 0 || b > 5) {
      throw new Error(`Invalid --batch value "${args.batch}". Expected 0..5 or all.`);
    }
    return all.filter((e) => e.batch === b);
  }
  throw new Error('Specify one of --cast, --gate0, --pilot, --batch <0..5|all>, or --key <key>.');
}

async function resolveRawReferencePng(bible: StyleBible, refKey: string): Promise<string> {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const latestRaw = path.join(RAW_DIR, `${refKey}_latest.png`);
  if (fs.existsSync(latestRaw)) {
    return latestRaw;
  }

  // Fallback: flatten existing .webp onto #F2EFE9 so Kontext never receives black transparent alpha
  let sourceWebp: string | null = null;
  const candDir = path.join(CANDIDATES_DIR, refKey);
  if (fs.existsSync(candDir)) {
    const files = fs.readdirSync(candDir).filter((f) => f.endsWith('.webp')).sort();
    if (files.length > 0) sourceWebp = path.join(candDir, files[files.length - 1]);
  }
  if (!sourceWebp) {
    const refEntry = bible.assets[refKey];
    if (refEntry) {
      const pubPath = path.join(PUBLIC_DIR, refEntry.targetPath.replace(/^\/+/, ''));
      if (fs.existsSync(pubPath)) sourceWebp = pubPath;
    }
  }

  if (!sourceWebp) {
    throw new Error(
      `Reference image not found for refKey="${refKey}". Generate ${refKey} first or pass --anchor-raw <path>.`
    );
  }

  const pySrc = await toPythonPath(sourceWebp);
  const pyOut = await toPythonPath(latestRaw);
  const pyCode = [
    'from PIL import Image',
    `im = Image.open(r'''${pySrc}''').convert('RGBA')`,
    "bg = Image.new('RGBA', im.size, (242, 239, 233, 255))",
    'bg.paste(im, (0, 0), im)',
    `bg.convert('RGB').save(r'''${pyOut}''', format='PNG')`,
  ].join('; ');
  await execFileAsync(COMFY_PYTHON, ['-c', pyCode]);
  return latestRaw;
}

async function ingestAnchorRaw(bible: StyleBible, anchorRawPath: string): Promise<void> {
  if (!fs.existsSync(anchorRawPath)) {
    throw new Error(`--anchor-raw file not found: ${anchorRawPath}`);
  }
  const bobo = bible.assets['standee_bobo'];
  if (!bobo) throw new Error('Missing standee_bobo in style_bible.json');

  fs.mkdirSync(RAW_DIR, { recursive: true });
  const latestRaw = path.join(RAW_DIR, 'standee_bobo_latest.png');
  fs.copyFileSync(anchorRawPath, latestRaw);

  const candDir = path.join(CANDIDATES_DIR, 'standee_bobo');
  fs.mkdirSync(candDir, { recursive: true });
  const candFile = 'cand_anchor.webp';
  const candPath = path.join(candDir, candFile);

  const ppArgs = [
    await toPythonPath(POSTPROCESS_SCRIPT),
    '--input',
    await toPythonPath(latestRaw),
    '--output',
    await toPythonPath(candPath),
    '--mode',
    bobo.mode,
    '--width',
    String(bobo.width),
    '--height',
    String(bobo.height),
    '--border-style',
    bobo.borderStyle ?? 'none',
  ];
  if (bobo.singleComponent) ppArgs.push('--single-component');
  await execFileAsync(COMFY_PYTHON, ppArgs);

  const meta: CandidateMeta = {
    key: bobo.key,
    targetPath: bobo.targetPath,
    mode: bobo.mode,
    route: bobo.route,
    width: bobo.width,
    height: bobo.height,
    prompt: compilePromptsForEntry(bobo).primary,
    candidates: [
      {
        seed: 0,
        file: candFile,
        generatedAt: new Date().toISOString(),
      },
    ],
  };
  fs.writeFileSync(path.join(candDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');
  console.log(`[anchor] Locked standee_bobo raw reference from ${anchorRawPath} -> ${candPath}`);
}

async function submitAndWait(
  wf: WorkflowGraph,
  entryKey: string
): Promise<{ filename: string; subfolder: string; type: string }> {
  const submitted = await comfyFetchJson<{ prompt_id: string }>('/prompt', {
    method: 'POST',
    jsonBody: { prompt: wf },
  });
  const promptId = submitted.prompt_id;
  if (!promptId) {
    throw new Error(`ComfyUI /prompt did not return prompt_id for ${entryKey}`);
  }

  const deadline = Date.now() + PROMPT_WATCHDOG_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const history = await comfyFetchJson<
      Record<string, { outputs?: Record<string, { images?: Array<{ filename: string; subfolder: string; type: string }> }> }>
    >(`/history/${encodeURIComponent(promptId)}`);
    const record = history[promptId];
    if (record?.outputs) {
      for (const out of Object.values(record.outputs)) {
        if (out.images && out.images.length > 0) {
          return out.images[0];
        }
      }
    }
  }

  await comfyFetchBuffer('/interrupt', { method: 'POST', jsonBody: {} }).catch(() => undefined);
  throw new Error(`Watchdog timeout (${PROMPT_WATCHDOG_MS / 1000}s) waiting for ComfyUI prompt ${promptId} (${entryKey})`);
}

async function executeWorkflowWithRetry(wf: WorkflowGraph, label: string): Promise<Buffer> {
  let imageInfo: { filename: string; subfolder: string; type: string };
  try {
    imageInfo = await submitAndWait(wf, label);
  } catch (firstErr) {
    console.warn(
      `[retry] ${label} failed (${firstErr instanceof Error ? firstErr.message : String(firstErr)}), retrying once...`
    );
    await comfyFreeVram(false);
    imageInfo = await submitAndWait(wf, label);
  }
  await comfyFreeVram(false);
  const query = new URLSearchParams({
    filename: imageInfo.filename,
    subfolder: imageInfo.subfolder ?? '',
    type: imageInfo.type ?? 'output',
  });
  return comfyFetchBuffer(`/view?${query.toString()}`);
}

async function generateOneCandidate(
  bible: StyleBible,
  workflows: { live3d: WorkflowGraph; kontext: WorkflowGraph },
  entry: BibleEntry,
  seed: number
): Promise<{ seed: number; file: string; generatedAt: string }> {
  const prompts = compilePromptsForEntry(entry);
  fs.mkdirSync(RAW_DIR, { recursive: true });

  let finalRawPng: Buffer;

  if (entry.route === 'live3d_txt2img') {
    const wf = buildLive3dWorkflow(workflows.live3d, bible, entry, prompts.primary, seed);
    finalRawPng = await executeWorkflowWithRetry(wf, entry.key);
  } else if (entry.route === 'kontext_wear_isolate') {
    const refKey = entry.refKey ?? 'standee_bobo';
    const refLocalPath = await resolveRawReferencePng(bible, refKey);
    const pass1Upload = await comfyUploadImage(refLocalPath, `qh_${refKey}.png`);
    const wf1 = buildKontextWorkflow(
      workflows.kontext,
      bible,
      entry,
      prompts.primary,
      pass1Upload,
      seed,
      '_wear'
    );
    const wearPng = await executeWorkflowWithRetry(wf1, `${entry.key}:wear`);
    const wearPath = path.join(RAW_DIR, `${entry.key}_wear_${seed}.png`);
    fs.writeFileSync(wearPath, wearPng);

    const pass2Upload = await comfyUploadImage(wearPath, `qh_${entry.key}_wear.png`);
    const wf2 = buildKontextWorkflow(
      workflows.kontext,
      bible,
      entry,
      prompts.isolate!,
      pass2Upload,
      seed + 1,
      '_isolate'
    );
    finalRawPng = await executeWorkflowWithRetry(wf2, `${entry.key}:isolate`);
  } else {
    const refKey = entry.refKey ?? 'standee_bobo';
    const refLocalPath = await resolveRawReferencePng(bible, refKey);
    const refUpload = await comfyUploadImage(refLocalPath, `qh_${refKey}.png`);
    const wf = buildKontextWorkflow(workflows.kontext, bible, entry, prompts.primary, refUpload, seed);
    finalRawPng = await executeWorkflowWithRetry(wf, entry.key);
  }

  const rawPath = path.join(RAW_DIR, `${entry.key}_${seed}.png`);
  const latestRawPath = path.join(RAW_DIR, `${entry.key}_latest.png`);
  fs.writeFileSync(rawPath, finalRawPng);
  fs.writeFileSync(latestRawPath, finalRawPng);

  const candDir = path.join(CANDIDATES_DIR, entry.key);
  fs.mkdirSync(candDir, { recursive: true });
  const candFile = `cand_${seed}.webp`;
  const candPath = path.join(candDir, candFile);

  const ppArgs = [
    await toPythonPath(POSTPROCESS_SCRIPT),
    '--input',
    await toPythonPath(rawPath),
    '--output',
    await toPythonPath(candPath),
    '--mode',
    entry.mode,
    '--width',
    String(entry.width),
    '--height',
    String(entry.height),
    '--border-style',
    entry.borderStyle ?? 'none',
  ];
  if (entry.singleComponent) {
    ppArgs.push('--single-component');
  }
  await execFileAsync(COMFY_PYTHON, ppArgs);

  return {
    seed,
    file: candFile,
    generatedAt: new Date().toISOString(),
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const bible = JSON.parse(fs.readFileSync(STYLE_BIBLE_PATH, 'utf8')) as StyleBible;
  const live3d = JSON.parse(fs.readFileSync(WORKFLOW_LIVE3D_PATH, 'utf8')) as WorkflowGraph;
  const kontext = JSON.parse(fs.readFileSync(WORKFLOW_KONTEXT_PATH, 'utf8')) as WorkflowGraph;

  validateWorkflow(live3d, ['LoraLoaderModelOnly', 'EmptySD3LatentImage']);
  validateWorkflow(kontext, ['LoadImage', 'FluxKontextImageScale', 'VAEEncode', 'ReferenceLatent']);

  const rawSelected = selectEntries(bible, args);
  const ordered = orderEntriesByUnetAndTopology(bible, rawSelected);

  if (args.dryRun) {
    console.log(
      `[dry-run] Validated style_bible.json (${Object.keys(bible.assets).length} total assets) and 2 production FLUX workflows (live3d_txt2img, kontext_edit).`
    );
    console.log(
      `[dry-run] Selected ${ordered.length} asset(s) (topologically & UNET grouped), ${args.candidates} candidate(s) each, resume=${args.resume}, anchorRaw=${args.anchorRaw ?? 'none'}.`
    );
    let prevUnet: UnetFamily | null = null;
    for (const entry of ordered) {
      const unet = getUnetFamily(entry.route);
      if (prevUnet && prevUnet !== unet) {
        console.log(`  [vram-switch] ${prevUnet} -> ${unet}: POST /free { unload_models: true, free_memory: true }`);
      }
      prevUnet = unet;
      const { genW, genH } = resolveGenerationSize(entry);
      const prompts = compilePromptsForEntry(entry);
      const skipNote = args.resume && !args.force && hasExistingCandidates(entry.key) ? ' [SKIP: resume]' : '';
      console.log(
        `  - ${entry.key}: route=${entry.route}, unet=${unet}, refKey=${entry.refKey ?? 'none'}, genSize=${genW}x${genH}, outSize=${entry.width}x${entry.height}${skipNote}`
      );
      console.log(`    prompt: ${prompts.primary.slice(0, 140)}...`);
      if (prompts.isolate) {
        console.log(`    pass2 : ${prompts.isolate.slice(0, 140)}...`);
      }
    }
    console.log(`[dry-run] COMFYUI_URL=${COMFYUI_URL}, COMFY_PYTHON=${COMFY_PYTHON}`);
    return;
  }

  if (args.anchorRaw) {
    await ingestAnchorRaw(bible, args.anchorRaw);
  }

  console.log(`Starting Live-3D + Kontext generation for ${ordered.length} asset(s) (${args.candidates} candidates each)...`);
  let activeUnet: UnetFamily | null = null;

  for (const entry of ordered) {
    if (args.anchorRaw && entry.key === 'standee_bobo' && !args.force) {
      console.log('[skip] standee_bobo already populated via --anchor-raw.');
      continue;
    }
    if (args.resume && !args.force && hasExistingCandidates(entry.key)) {
      console.log(`[resume] Skipping ${entry.key} (candidates already exist).`);
      continue;
    }

    const neededUnet = getUnetFamily(entry.route);
    if (activeUnet && activeUnet !== neededUnet) {
      console.log(`[vram] Switching UNET ${activeUnet} -> ${neededUnet}, unloading previous models...`);
      await comfyFreeVram(true);
    }
    activeUnet = neededUnet;

    const candDir = path.join(CANDIDATES_DIR, entry.key);
    const metaPath = path.join(candDir, 'meta.json');
    const prompts = compilePromptsForEntry(entry);
    const meta: CandidateMeta = {
      key: entry.key,
      targetPath: entry.targetPath,
      mode: entry.mode,
      route: entry.route,
      width: entry.width,
      height: entry.height,
      prompt: prompts.primary,
      candidates: [],
    };

    for (let i = 0; i < args.candidates; i++) {
      const seed = Math.floor(100000 + Math.random() * 899999999);
      console.log(`[gen] ${entry.key} (route=${entry.route}, unet=${neededUnet}) seed=${seed}...`);
      const cand = await generateOneCandidate(bible, { live3d, kontext }, entry, seed);
      meta.candidates.push(cand);
      fs.mkdirSync(candDir, { recursive: true });
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');
    }
  }
  console.log('Done.');
}

main().catch((err) => {
  console.error('generate_assets.ts error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
