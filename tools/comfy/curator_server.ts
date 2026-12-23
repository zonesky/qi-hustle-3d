#!/usr/bin/env npx tsx
/**
 * Local LAN Curation & Paper-Doll Rig Alignment Studio for qi-hustle-3d
 *
 * Usage:
 *   npx tsx tools/comfy/curator_server.ts [--port 4179] [--check]
 */

import { execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { CHARACTER_DISPLAY_NAMES, CHARACTER_RIGS, COSMETIC_ITEMS, COSMETIC_SLOT_LABELS, COSMETIC_SLOT_ORDER } from '../../src/data/gacha';

const REPO_ROOT = process.cwd();
const COMFY_DIR = path.join(REPO_ROOT, 'tools', 'comfy');
const STYLE_BIBLE_PATH = path.join(COMFY_DIR, 'style_bible.json');
const LOCKED_SEEDS_PATH = path.join(COMFY_DIR, 'locked_seeds.json');
const STAGING_CANDIDATES_DIR = path.join(REPO_ROOT, '.comfy-staging', 'candidates');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');

interface BibleEntry {
  key: string;
  targetPath: string;
  width: number;
  height: number;
  mode: string;
  batch: number;
  pilot?: boolean;
  prompt: string;
}

interface StyleBible {
  assets: Record<string, BibleEntry>;
}

interface LockedSeedRecord {
  key: string;
  seed: number;
  approvedAt: string;
  targetPath: string;
}

function parseArgs(argv: string[]): { port: number; check: boolean } {
  let port = 4179;
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port') {
      port = Number(argv[++i] ?? 4179);
    } else if (argv[i] === '--check') {
      check = true;
    }
  }
  return { port, check };
}

function detectLanIp(): string | null {
  // Prefer Windows host LAN IP when running inside WSL2
  try {
    if (fs.existsSync('/proc/version') && fs.readFileSync('/proc/version', 'utf8').toLowerCase().includes('microsoft')) {
      const out = execFileSync('/mnt/c/Windows/System32/ipconfig.exe', [], {
        stdio: ['ignore', 'pipe', 'ignore'],
        encoding: 'latin1',
        timeout: 2000,
      });
      const lines = out.split(/\r?\n/);
      let lastIp = '';
      let inGw = false;
      for (const line of lines) {
        if (/IPv4/i.test(line)) {
          const m = line.match(/(\d+\.\d+\.\d+\.\d+)/);
          if (m) lastIp = m[1];
        }
        if (/Default Gateway|預設閘道/i.test(line)) {
          inGw = true;
        }
        if (inGw && /\d+\.\d+\.\d+\.\d+/.test(line)) {
          if (lastIp && !/^172\.(1[6-9]|2\d|3[01])\./.test(lastIp)) {
            return lastIp;
          }
          inGw = false;
        }
        if (!line.trim()) inGw = false;
      }
    }
  } catch {
    // ignore and fall back to os.networkInterfaces()
  }

  const nets = os.networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    for (const iface of ifaces ?? []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return null;
}

function loadLockedSeeds(): Record<string, LockedSeedRecord> {
  if (!fs.existsSync(LOCKED_SEEDS_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(LOCKED_SEEDS_PATH, 'utf8')) as Record<string, LockedSeedRecord>;
  } catch {
    return {};
  }
}

function saveLockedSeeds(records: Record<string, LockedSeedRecord>): void {
  fs.writeFileSync(LOCKED_SEEDS_PATH, JSON.stringify(records, null, 2) + '\n', 'utf8');
}

function getAssetsPayload() {
  const bible = JSON.parse(fs.readFileSync(STYLE_BIBLE_PATH, 'utf8')) as StyleBible;
  const locked = loadLockedSeeds();

  const items = Object.values(bible.assets).map((entry) => {
    const candDir = path.join(STAGING_CANDIDATES_DIR, entry.key);
    const candidates: Array<{ seed: number; file: string; url: string }> = [];
    if (fs.existsSync(candDir)) {
      const files = fs
        .readdirSync(candDir)
        .filter((f) => f.endsWith('.webp') && !f.endsWith('_faceless.webp'))
        .sort();
      for (const file of files) {
        const seedMatch = file.match(/cand_(\d+)\.webp/);
        const seed = seedMatch ? Number(seedMatch[1]) : 0;
        candidates.push({
          seed,
          file,
          url: `/staged/${encodeURIComponent(entry.key)}/${encodeURIComponent(file)}`,
        });
      }
    }
    const pubPath = path.join(PUBLIC_DIR, entry.targetPath.replace(/^\/+/, ''));
    const hasPublic = fs.existsSync(pubPath);
    return {
      ...entry,
      candidates,
      locked: locked[entry.key] ?? null,
      publicUrl: hasPublic ? `/public-assets/${entry.targetPath.replace(/^\/+/, '')}` : null,
    };
  });

  return { items };
}

function readWebpDimensions(filePath: string): { width: number; height: number } | null {
  try {
    const buf = fs.readFileSync(filePath);
    if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
      return null;
    }
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    }
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8 ') {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    return null;
  } catch {
    return null;
  }
}

function getRigsPayload() {
  const bible = JSON.parse(fs.readFileSync(STYLE_BIBLE_PATH, 'utf8')) as StyleBible;
  const cosmetics = COSMETIC_ITEMS.map((c) => {
    const entry = bible.assets[c.id];
    const stagedDir = path.join(STAGING_CANDIDATES_DIR, c.id);
    let previewUrl = `/public-assets/${c.assetPath.replace(/^\/+/, '')}`;
    let source = 'public';
    let isFullCanvas = false;

    if (fs.existsSync(stagedDir)) {
      const files = fs
        .readdirSync(stagedDir)
        .filter((f) => f.endsWith('.webp') && !f.endsWith('_faceless.webp'))
        .sort();
      if (files.length > 0) {
        const files1024 = files.filter((f) => {
          const d = readWebpDimensions(path.join(stagedDir, f));
          return d !== null && d.width === 1024 && d.height === 1024;
        });
        const chosenFile = files1024.length > 0 ? files1024[files1024.length - 1] : files[files.length - 1];
        const chosenDims = readWebpDimensions(path.join(stagedDir, chosenFile));
        previewUrl = `/staged/${encodeURIComponent(c.id)}/${encodeURIComponent(chosenFile)}`;
        source = 'staged';
        isFullCanvas = Boolean(chosenDims && chosenDims.width === 1024 && chosenDims.height === 1024);
      }
    }

    if (source === 'public' && entry) {
      const webpPub = path.join(PUBLIC_DIR, entry.targetPath.replace(/^\/+/, ''));
      if (fs.existsSync(webpPub)) {
        const pubDims = readWebpDimensions(webpPub);
        previewUrl = `/public-assets/${entry.targetPath.replace(/^\/+/, '')}`;
        isFullCanvas = Boolean(pubDims && pubDims.width === 1024 && pubDims.height === 1024);
      }
    }

    if (source === 'public' && !isFullCanvas && c.fullCanvas && c.assetPath.endsWith('.webp')) {
      const itemPub = path.join(PUBLIC_DIR, c.assetPath.replace(/^\/+/, ''));
      const itemDims = fs.existsSync(itemPub) ? readWebpDimensions(itemPub) : null;
      isFullCanvas = Boolean(itemDims && itemDims.width === 1024 && itemDims.height === 1024);
    }

    const resolvedPerChar: Record<string, string> = {};
    if (c.perCharacterAssets) {
      for (const [cid, assetRel] of Object.entries(c.perCharacterAssets)) {
        const variantKey = `standee_${cid}__${c.id}`;
        const vStaged = path.join(STAGING_CANDIDATES_DIR, variantKey);
        if (fs.existsSync(vStaged)) {
          const files = fs.readdirSync(vStaged).filter((f) => f.endsWith('.webp')).sort();
          if (files.length > 0) {
            resolvedPerChar[cid] = `/staged/${encodeURIComponent(variantKey)}/${encodeURIComponent(files[files.length - 1])}`;
            continue;
          }
        }
        const pubRel = assetRel.replace(/^\/+/, '');
        if (fs.existsSync(path.join(PUBLIC_DIR, pubRel))) {
          resolvedPerChar[cid] = `/public-assets/${pubRel}`;
        }
      }
    }

    return {
      id: c.id,
      name: c.name,
      slot: c.slot,
      rarity: c.rarity,
      compatibility: c.compatibility,
      renderMode: c.renderMode ?? 'attached_prop',
      attachPoint: c.attachPoint ?? { x: 0.5, y: 0.5 },
      physicalScale: c.physicalScale ?? 1.0,
      contactShadow: Boolean(c.contactShadow),
      perCharacterAssets: resolvedPerChar,
      previewUrl,
      source,
      isFullCanvas,
    };
  });

  const standeeUrls: Record<string, string> = {};
  const facelessStandeeUrls: Record<string, string> = {};
  const standeeCandidates: Record<string, Array<{ file: string; url: string; facelessUrl: string | null }>> = {};

  for (const cid of Object.keys(CHARACTER_RIGS)) {
    const key = `standee_${cid}`;
    const entry = bible.assets[key];
    const stagedDir = path.join(STAGING_CANDIDATES_DIR, key);
    let url = `/public-assets/${CHARACTER_RIGS[cid].baseBodyAsset.replace(/^\/+/, '')}`;
    let facelessUrl = '';
    const candList: Array<{ file: string; url: string; facelessUrl: string | null }> = [];

    if (fs.existsSync(stagedDir)) {
      const files = fs
        .readdirSync(stagedDir)
        .filter((f) => f.endsWith('.webp') && !f.endsWith('_faceless.webp'))
        .sort();
      for (const f of files) {
        const fName = f.replace(/\.webp$/, '_faceless.webp');
        const hasFaceless = fs.existsSync(path.join(stagedDir, fName));
        candList.push({
          file: f,
          url: `/staged/${encodeURIComponent(key)}/${encodeURIComponent(f)}`,
          facelessUrl: hasFaceless
            ? `/staged/${encodeURIComponent(key)}/${encodeURIComponent(fName)}`
            : null,
        });
      }
      if (candList.length > 0) {
        const latest = candList[candList.length - 1];
        url = latest.url;
        if (latest.facelessUrl) facelessUrl = latest.facelessUrl;
      }
    } else if (entry) {
      const webpPub = path.join(PUBLIC_DIR, entry.targetPath.replace(/^\/+/, ''));
      if (fs.existsSync(webpPub)) {
        url = `/public-assets/${entry.targetPath.replace(/^\/+/, '')}`;
      }
    }

    if (!facelessUrl) {
      const pubFacelessRel = CHARACTER_RIGS[cid].facelessBodyAsset?.replace(/^\/+/, '');
      if (pubFacelessRel && fs.existsSync(path.join(PUBLIC_DIR, pubFacelessRel))) {
        facelessUrl = `/public-assets/${pubFacelessRel}`;
      }
    }

    standeeUrls[cid] = url;
    if (facelessUrl) {
      facelessStandeeUrls[cid] = facelessUrl;
    }
    if (candList.length > 0) {
      standeeCandidates[cid] = candList;
    }
  }

  let motherAnchorUrl = '';
  const anchorStagedDir = path.join(STAGING_CANDIDATES_DIR, 'standee_bobo');
  if (fs.existsSync(anchorStagedDir)) {
    const files = fs.readdirSync(anchorStagedDir).filter((f) => f.endsWith('.webp')).sort();
    if (files.length > 0) {
      motherAnchorUrl = `/staged/standee_bobo/${encodeURIComponent(files[files.length - 1])}`;
    }
  } else if (fs.existsSync(path.join(PUBLIC_DIR, 'assets', 'papercraft', 'standees', 'standee_bobo.webp'))) {
    motherAnchorUrl = '/public-assets/assets/papercraft/standees/standee_bobo.webp';
  }

  return {
    rigs: CHARACTER_RIGS,
    standeeUrls,
    facelessStandeeUrls,
    standeeCandidates,
    motherAnchorUrl,
    characterNames: CHARACTER_DISPLAY_NAMES,
    slotOrder: COSMETIC_SLOT_ORDER,
    slotLabels: COSMETIC_SLOT_LABELS,
    cosmetics,
  };
}

function renderStudioHtml(): string {
  return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>qi-hustle-3d 紙雕資產策展＆紙娃娃對位室</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;600;700&display=swap" rel="stylesheet" />
  <style>
    :root {
      --ink: #4A3525;
      --paper: #FFF8EE;
      --desk: #F5E6D3;
      --accent: #C86D3B;
      --accent-soft: #F3D299;
      --border: #D9C3A8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Noto Sans TC', system-ui, sans-serif;
      background: var(--desk);
      color: var(--ink);
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 20px;
      background: var(--paper);
      border-bottom: 2px solid var(--ink);
    }
    h1 { margin: 0; font-size: 18px; }
    .tabs { display: flex; gap: 8px; }
    .tab-btn {
      padding: 8px 14px;
      border: 2px solid var(--ink);
      border-radius: 10px;
      background: var(--paper);
      color: var(--ink);
      font-weight: 700;
      cursor: pointer;
    }
    .tab-btn.active { background: var(--accent-soft); }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      padding: 12px 20px;
      background: #EFE2CF;
      border-bottom: 1px solid var(--border);
      align-items: center;
    }
    select, input[type="text"], input[type="number"] {
      padding: 6px 10px;
      border: 1.5px solid var(--ink);
      border-radius: 8px;
      background: var(--paper);
      color: var(--ink);
      font-family: inherit;
    }
    button.action {
      padding: 6px 12px;
      border: 1.5px solid var(--ink);
      border-radius: 8px;
      background: var(--paper);
      color: var(--ink);
      font-weight: 600;
      cursor: pointer;
    }
    button.action.primary { background: var(--accent); color: #FFF8EE; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 14px;
      padding: 16px 20px;
    }
    .card {
      background: var(--paper);
      border: 2px solid var(--ink);
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 13px;
    }
    .badge {
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--ink);
      font-size: 12px;
      background: var(--accent-soft);
    }
    .cand-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .cand-box {
      border: 1.5px solid var(--border);
      border-radius: 10px;
      padding: 6px;
      width: 136px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
    }
    .cand-box.dark-bg .preview-wrap { background: #2D221A; }
    .preview-wrap {
      width: 120px;
      height: 120px;
      border-radius: 8px;
      background: #F7F1E8;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .preview-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .thumb-48 {
      width: 48px;
      height: 48px;
      border: 1px dashed var(--border);
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .thumb-48 img { max-width: 44px; max-height: 44px; object-fit: contain; }
    .rig-studio {
      display: none;
      padding: 16px 20px;
      gap: 20px;
      grid-template-columns: 540px 1fr;
    }
    .rig-studio.active { display: grid; }
    .curator-view.hidden { display: none; }
    .stage {
      position: relative;
      width: 512px;
      height: 512px;
      background: #FFF8EE;
      border: 2px solid var(--ink);
      border-radius: 16px;
      overflow: hidden;
      user-select: none;
    }
    .stage img.base {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      pointer-events: none;
      z-index: 3;
    }
    .cosmetic-layer {
      position: absolute;
      width: 160px;
      height: 160px;
      transform: translate(-50%, -50%);
      pointer-events: none;
      object-fit: contain;
    }
    .cosmetic-layer.full-canvas {
      width: 512px;
      height: 512px;
    }
    .handle {
      position: absolute;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: rgba(200, 109, 59, 0.9);
      border: 2px solid #FFF8EE;
      transform: translate(-50%, -50%);
      cursor: grab;
      z-index: 20;
    }
    .handle-label {
      position: absolute;
      left: 22px;
      top: -2px;
      font-size: 12px;
      background: #FFF8EE;
      border: 1px solid #4A3525;
      border-radius: 4px;
      padding: 0 4px;
      white-space: nowrap;
    }
    textarea.export-box {
      width: 100%;
      height: 200px;
      font-family: ui-monospace, monospace;
      font-size: 12px;
      padding: 10px;
      border: 1.5px solid var(--ink);
      border-radius: 8px;
      background: #FFF8EE;
      color: var(--ink);
    }
  </style>
</head>
<body>
  <header>
    <h1>qi-hustle-3d 紙雕資產策展＆紙娃娃對位室</h1>
    <div class="tabs">
      <button class="tab-btn active" onclick="switchTab('curator')">資產策展</button>
      <button class="tab-btn" onclick="switchTab('rig')">紙娃娃試穿＆掛點對位器</button>
    </div>
  </header>

  <section id="curatorView" class="curator-view">
    <div class="toolbar">
      <label>批次：
        <select id="batchFilter" onchange="renderCurator()">
          <option value="all">全部</option>
          <option value="pilot">僅 Gate 1 Pilot (5)</option>
          <option value="1">Batch 1 (角色立牌)</option>
          <option value="2">Batch 2 (場景/皮膚/地形)</option>
          <option value="3">Batch 3 (物品/工作台)</option>
          <option value="4">Batch 4 (法寶/UI/表情)</option>
          <option value="5">Batch 5 (紙娃娃配件 32)</option>
        </select>
      </label>
      <input id="searchInput" type="text" placeholder="搜尋 key 或 prompt..." oninput="renderCurator()" />
      <button class="action" onclick="toggleBg()">切換淺/深底色預覽</button>
      <span id="statusSummary">載入中...</span>
    </div>
    <div id="assetGrid" class="grid"></div>
  </section>

  <section id="rigView" class="rig-studio">
    <div>
      <div style="margin-bottom: 10px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
        <label>角色：<select id="charSelect" onchange="selectCharacter()"></select></label>
        <label id="charCandWrap" style="display:none;">立牌候選：<select id="charCandSelect" onchange="selectCharCandidate()"></select></label>
        <button class="action primary" onclick="equipAllNewPapercraft()">一鍵穿戴新紙雕套裝</button>
        <span style="font-size: 12px;">拖曳圓點調整掛點 (0..256 座標)</span>
      </div>
      <div id="rigStage" class="stage"></div>
    </div>
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div style="background:#FFF8EE; border:2px solid #4A3525; border-radius:12px; padding:10px;">
        <strong>8 槽位掛點與試穿配件</strong>
        <div id="slotControls" style="margin-top:8px; display:flex; flex-direction:column; gap:6px;"></div>
      </div>
      <div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
          <strong>匯出 TypeScript CHARACTER_RIGS 片段</strong>
          <button class="action primary" onclick="copyRigTs()">複製程式碼</button>
        </div>
        <textarea id="rigExport" class="export-box" readonly></textarea>
      </div>
    </div>
  </section>

  <script>
    let allAssets = [];
    let darkPreview = false;
    let rigData = null;
    let activeChar = 'bobo';
    let equipped = {};

    function switchTab(tab) {
      document.querySelectorAll('.tab-btn').forEach((b, i) => {
        b.classList.toggle('active', (tab === 'curator' && i === 0) || (tab === 'rig' && i === 1));
      });
      document.getElementById('curatorView').classList.toggle('hidden', tab !== 'curator');
      document.getElementById('rigView').classList.toggle('active', tab === 'rig');
    }

    function toggleBg() {
      darkPreview = !darkPreview;
      renderCurator();
    }

    async function loadData() {
      const [aRes, rRes] = await Promise.all([fetch('/api/assets'), fetch('/api/rigs')]);
      const aJson = await aRes.json();
      allAssets = aJson.items || [];
      rigData = await rRes.json();
      initRigStudio();
      renderCurator();
    }

    function renderCurator() {
      const batch = document.getElementById('batchFilter').value;
      const q = document.getElementById('searchInput').value.trim().toLowerCase();
      const filtered = allAssets.filter((item) => {
        if (batch === 'pilot' && !item.pilot) return false;
        if (['1','2','3','4','5'].includes(batch) && String(item.batch) !== batch) return false;
        if (q && !item.key.toLowerCase().includes(q) && !item.prompt.toLowerCase().includes(q)) return false;
        return true;
      });
      const stagedCount = filtered.filter((i) => i.candidates.length > 0).length;
      document.getElementById('statusSummary').textContent =
        '顯示 ' + filtered.length + ' 項（已產出候選：' + stagedCount + '）';

      const grid = document.getElementById('assetGrid');
      grid.innerHTML = filtered.map((item) => {
        const candsHtml = item.candidates.map((c) => \`
          <div class="cand-box \${darkPreview ? 'dark-bg' : ''}">
            <div class="preview-wrap"><img src="\${c.url}" alt="\${item.key}" /></div>
            <div class="thumb-48"><img src="\${c.url}" alt="48px" /></div>
            <div style="font-size:12px;">seed: \${c.seed}</div>
            <button class="action primary" onclick="approveCandidate('\${item.key}', \${c.seed}, '\${c.file}')">選用入庫</button>
          </div>
        \`).join('') || '<span style="font-size:12px; opacity:0.7;">尚無候選圖，請執行 generate_assets.ts 或按重抽</span>';

        return \`
          <div class="card">
            <div class="card-head">
              <strong>\${item.key}</strong>
              <div>
                \${item.pilot ? '<span class="badge">PILOT</span>' : ''}
                <span class="badge">B\${item.batch} · \${item.width}x\${item.height}</span>
              </div>
            </div>
            <div style="font-size:12px; opacity:0.8;">\${item.targetPath}</div>
            <div class="cand-row">\${candsHtml}</div>
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size:12px;">\${item.locked ? '已鎖定 seed ' + item.locked.seed : '未鎖定'}</span>
              <button class="action" onclick="regenerateAsset('\${item.key}')">重抽</button>
            </div>
          </div>
        \`;
      }).join('');
    }

    async function approveCandidate(key, seed, file) {
      const res = await fetch('/api/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, seed, file }),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error || '入庫失敗'); return; }
      await loadData();
    }

    async function regenerateAsset(key) {
      const res = await fetch('/api/regenerate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error || '重抽失敗'); return; }
      alert('已排程重抽 ' + key + '，完成後請重新整理');
    }

    const SLOT_PREVIEW_Z = {
      mount: 1,
      aura_back: 2,
      outfit: 4,
      expression: 5,
      face_acc: 6,
      headgear: 7,
      held_prop: 8,
      pet_follower: 9,
    };
    let fullCanvasAnchors = {};

    function initRigStudio() {
      fullCanvasAnchors = {};
      for (const cid of Object.keys(rigData.rigs)) {
        fullCanvasAnchors[cid] = {};
        for (const slot of rigData.slotOrder) {
          fullCanvasAnchors[cid][slot] = { x: 128, y: 128, scale: 1.0, rotation: 0 };
        }
      }
      const sel = document.getElementById('charSelect');
      sel.innerHTML = Object.keys(rigData.rigs).map((cid) =>
        \`<option value="\${cid}">\${rigData.characterNames[cid] || cid} (\${cid})</option>\`
      ).join('');
      sel.value = activeChar;
      updateCharCandidateSelector();
      renderRigStage();
    }

    function isSlotFullCanvas(slot) {
      const eqId = equipped[slot];
      if (!eqId) return false;
      const item = rigData.cosmetics.find((c) => c.id === eqId);
      return Boolean(item && item.isFullCanvas);
    }

    function getActiveAnchor(cid, slot) {
      if (isSlotFullCanvas(slot) && fullCanvasAnchors[cid] && fullCanvasAnchors[cid][slot]) {
        return fullCanvasAnchors[cid][slot];
      }
      return rigData.rigs[cid].anchors[slot];
    }

    function updateCharCandidateSelector() {
      const wrap = document.getElementById('charCandWrap');
      const candSel = document.getElementById('charCandSelect');
      const list = (rigData.standeeCandidates && rigData.standeeCandidates[activeChar]) || [];
      if (list.length > 1) {
        wrap.style.display = 'inline-block';
        candSel.innerHTML = list.map((c, idx) =>
          \`<option value="\${idx}" \${idx === list.length - 1 ? 'selected' : ''}>\${c.file}</option>\`
        ).join('');
      } else {
        wrap.style.display = 'none';
        candSel.innerHTML = '';
      }
    }

    function selectCharCandidate() {
      const list = (rigData.standeeCandidates && rigData.standeeCandidates[activeChar]) || [];
      const idx = Number(document.getElementById('charCandSelect').value);
      const chosen = list[idx];
      if (chosen) {
        rigData.standeeUrls[activeChar] = chosen.url;
        if (chosen.facelessUrl) {
          rigData.facelessStandeeUrls[activeChar] = chosen.facelessUrl;
        } else if (rigData.facelessStandeeUrls) {
          delete rigData.facelessStandeeUrls[activeChar];
        }
      }
      renderRigStage();
    }

    function selectCharacter() {
      activeChar = document.getElementById('charSelect').value;
      updateCharCandidateSelector();
      renderRigStage();
    }

    function equipCosmeticSlot(slot, itemId) {
      equipped[slot] = itemId;
      renderRigStage();
    }

    function equipAllNewPapercraft() {
      for (const slot of rigData.slotOrder) {
        const candidates = rigData.cosmetics.filter((c) => c.slot === slot && c.isFullCanvas);
        if (candidates.length > 0) {
          equipped[slot] = candidates[0].id;
        }
      }
      renderRigStage();
    }

    function renderRigStage() {
      const stage = document.getElementById('rigStage');
      const rig = rigData.rigs[activeChar];
      let baseUrl = rigData.standeeUrls[activeChar];
      let activeVariantId = null;

      const outfitItem = equipped.outfit ? rigData.cosmetics.find((c) => c.id === equipped.outfit) : null;
      const exprItem = equipped.expression ? rigData.cosmetics.find((c) => c.id === equipped.expression) : null;
      if (outfitItem && outfitItem.renderMode === 'character_variant' && outfitItem.perCharacterAssets && outfitItem.perCharacterAssets[activeChar]) {
        baseUrl = outfitItem.perCharacterAssets[activeChar];
        activeVariantId = outfitItem.id;
      } else if (exprItem && exprItem.renderMode === 'character_variant' && exprItem.perCharacterAssets && exprItem.perCharacterAssets[activeChar]) {
        baseUrl = exprItem.perCharacterAssets[activeChar];
        activeVariantId = exprItem.id;
      }

      stage.innerHTML = '<img class="base" src="' + baseUrl + '" alt="' + activeChar + '" />';

      for (const slot of rigData.slotOrder) {
        const anchor = getActiveAnchor(activeChar, slot);
        const eqId = equipped[slot];
        if (eqId) {
          const item = rigData.cosmetics.find((c) => c.id === eqId);
          if (item && !(item.renderMode === 'character_variant' && item.id === activeVariantId)) {
            const ax = (item.attachPoint && typeof item.attachPoint.x === 'number') ? item.attachPoint.x : 0.5;
            const ay = (item.attachPoint && typeof item.attachPoint.y === 'number') ? item.attachPoint.y : 0.5;
            const pScale = typeof item.physicalScale === 'number' ? item.physicalScale : 1.0;
            const img = document.createElement('img');
            img.className = item.isFullCanvas ? 'cosmetic-layer full-canvas' : 'cosmetic-layer';
            img.src = item.previewUrl;
            img.style.left = (anchor.x * 2) + 'px';
            img.style.top = (anchor.y * 2) + 'px';
            img.style.zIndex = String(SLOT_PREVIEW_Z[slot] || 5);
            img.style.transform = \`translate(-\${ax * 100}%, -\${ay * 100}%) scale(\${anchor.scale * pScale}) rotate(\${anchor.rotation}deg)\`;
            stage.appendChild(img);
          }
        }
        const handle = document.createElement('div');
        handle.className = 'handle';
        handle.style.left = (anchor.x * 2) + 'px';
        handle.style.top = (anchor.y * 2) + 'px';
        handle.innerHTML = '<span class="handle-label">' + (rigData.slotLabels[slot] || slot) + '</span>';
        handle.onpointerdown = (ev) => startDrag(ev, slot);
        stage.appendChild(handle);
      }

      const controls = document.getElementById('slotControls');
      controls.innerHTML = rigData.slotOrder.map((slot) => {
        const a = getActiveAnchor(activeChar, slot);
        const options = rigData.cosmetics.filter((c) => c.slot === slot);
        return \`
          <div style="display:flex; gap:6px; align-items:center; font-size:12px;">
            <span style="width:68px; font-weight:700;">\${rigData.slotLabels[slot]}</span>
            <select onchange="equipCosmeticSlot('\${slot}', this.value);" style="width:150px;">
              <option value="">（未穿戴）</option>
              \${options.map((o) => \`<option value="\${o.id}" \${equipped[slot]===o.id?'selected':''}>\${o.name}\${o.isFullCanvas?' [1024]':''}</option>\`).join('')}
            </select>
            x:<input type="number" min="0" max="256" value="\${a.x}" style="width:56px;" onchange="updateAnchor('\${slot}','x',this.value)" />
            y:<input type="number" min="0" max="256" value="\${a.y}" style="width:56px;" onchange="updateAnchor('\${slot}','y',this.value)" />
            s:<input type="number" step="0.05" value="\${a.scale}" style="width:58px;" onchange="updateAnchor('\${slot}','scale',this.value)" />
            r:<input type="number" value="\${a.rotation}" style="width:52px;" onchange="updateAnchor('\${slot}','rotation',this.value)" />
          </div>
        \`;
      }).join('');

      const exportedAnchors = {};
      for (const slot of rigData.slotOrder) {
        exportedAnchors[slot] = getActiveAnchor(activeChar, slot);
      }
      document.getElementById('rigExport').value =
        \`\${activeChar}: \${JSON.stringify({ ...rig, anchors: exportedAnchors }, null, 2)},\`;
    }

    function updateAnchor(slot, field, val) {
      getActiveAnchor(activeChar, slot)[field] = Number(val);
      renderRigStage();
    }

    function startDrag(ev, slot) {
      ev.preventDefault();
      const stage = document.getElementById('rigStage');
      const rect = stage.getBoundingClientRect();
      const onMove = (m) => {
        const x = Math.max(0, Math.min(256, Math.round((m.clientX - rect.left) / 2)));
        const y = Math.max(0, Math.min(256, Math.round((m.clientY - rect.top) / 2)));
        const a = getActiveAnchor(activeChar, slot);
        a.x = x;
        a.y = y;
        renderRigStage();
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    }

    function copyRigTs() {
      const box = document.getElementById('rigExport');
      box.select();
      navigator.clipboard?.writeText(box.value);
    }

    loadData();
  </script>
</body>
</html>`;
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      try {
        const txt = Buffer.concat(chunks).toString('utf8');
        resolve(txt ? (JSON.parse(txt) as Record<string, unknown>) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(res: http.ServerResponse, filePath: string): void {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime =
    ext === '.webp'
      ? 'image/webp'
      : ext === '.png'
        ? 'image/png'
        : ext === '.svg'
          ? 'image/svg+xml'
          : 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(filePath).pipe(res);
}

async function main(): Promise<void> {
  const { port, check } = parseArgs(process.argv.slice(2));

  if (check) {
    const html = renderStudioHtml();
    const assets = getAssetsPayload();
    const rigs = getRigsPayload();
    if (!html.includes('資產策展') || !html.includes('紙娃娃試穿＆掛點對位器')) {
      throw new Error('Studio HTML missing expected tabs');
    }
    console.log(
      `curator_server.ts --check PASSED: HTML OK, ${assets.items.length} assets indexed, ${Object.keys(rigs.rigs).length} character rigs & ${rigs.cosmetics.length} cosmetics loaded.`
    );
    return;
  }

  const stagingBase = path.resolve(STAGING_CANDIDATES_DIR);
  const publicBase = path.resolve(PUBLIC_DIR);

  const server = http.createServer(async (req, res) => {
    try {
      const urlPath = (req.url ?? '/').split('?')[0];

      if (req.method === 'GET' && urlPath === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderStudioHtml());
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/assets') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(getAssetsPayload()));
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/rigs') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(getRigsPayload()));
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/approve') {
        const body = await readJsonBody(req);
        const key = String(body.key ?? '');
        const seed = Number(body.seed ?? 0);
        const file = String(body.file ?? '');
        const bible = JSON.parse(fs.readFileSync(STYLE_BIBLE_PATH, 'utf8')) as StyleBible;
        if (!Object.hasOwn(bible.assets, key)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Unknown key: ${key}` }));
          return;
        }
        if (!file.endsWith('.webp')) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Invalid candidate file: ${file}` }));
          return;
        }
        const entry = bible.assets[key];
        const srcFile = path.resolve(stagingBase, key, path.basename(file));
        if (!srcFile.startsWith(stagingBase + path.sep) || !fs.existsSync(srcFile) || !fs.statSync(srcFile).isFile()) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Candidate file not found: ${file}` }));
          return;
        }
        const destFile = path.resolve(publicBase, entry.targetPath.replace(/^\/+/, ''));
        if (!destFile.startsWith(publicBase + path.sep)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid targetPath' }));
          return;
        }
        fs.mkdirSync(path.dirname(destFile), { recursive: true });
        fs.copyFileSync(srcFile, destFile);

        // Also copy companion *_faceless.webp for dressable character standees if present
        const facelessSrc = srcFile.replace(/\.webp$/, '_faceless.webp');
        if (fs.existsSync(facelessSrc)) {
          const charMatch = key.match(/^(?:standee|char)_([a-z]+?)(?:_base)?$/);
          if (charMatch) {
            const facelessDest = path.resolve(
              publicBase,
              'assets/papercraft/standees',
              `standee_${charMatch[1]}_faceless.webp`
            );
            if (facelessDest.startsWith(publicBase + path.sep)) {
              fs.mkdirSync(path.dirname(facelessDest), { recursive: true });
              fs.copyFileSync(facelessSrc, facelessDest);
            }
          }
        }

        const locked = loadLockedSeeds();
        locked[key] = {
          key,
          seed,
          approvedAt: new Date().toISOString(),
          targetPath: entry.targetPath,
        };
        saveLockedSeeds(locked);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, locked: locked[key] }));
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/regenerate') {
        const body = await readJsonBody(req);
        const key = String(body.key ?? '');
        const bible = JSON.parse(fs.readFileSync(STYLE_BIBLE_PATH, 'utf8')) as StyleBible;
        if (!Object.hasOwn(bible.assets, key)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Unknown key: ${key}` }));
          return;
        }
        const child = spawn(
          'npx',
          ['tsx', path.join(COMFY_DIR, 'generate_assets.ts'), '--key', key, '--candidates', '1', '--force'],
          { cwd: REPO_ROOT, stdio: 'ignore', detached: true }
        );
        child.on('error', (spawnErr) => {
          console.error(`Failed to spawn regenerate for ${key}:`, spawnErr.message);
        });
        child.unref();
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, key }));
        return;
      }

      if (req.method === 'GET' && urlPath.startsWith('/staged/')) {
        const rel = decodeURIComponent(urlPath.slice('/staged/'.length));
        const resolved = path.resolve(stagingBase, rel);
        if (!resolved.startsWith(stagingBase + path.sep)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        serveStaticFile(res, resolved);
        return;
      }

      if (req.method === 'GET' && urlPath.startsWith('/public-assets/')) {
        const rel = decodeURIComponent(urlPath.slice('/public-assets/'.length));
        const resolved = path.resolve(publicBase, rel);
        if (!resolved.startsWith(publicBase + path.sep)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        serveStaticFile(res, resolved);
        return;
      }

      res.writeHead(404);
      res.end('Not Found');
    } catch (err) {
      if (!res.headersSent) {
        if (err instanceof URIError) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Bad Request');
        } else {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
        }
      }
    }
  });

  server.listen(port, '0.0.0.0', () => {
    const lanIp = detectLanIp();
    console.log('qi-hustle-3d Curator Studio running:');
    console.log(`  Desktop Local: http://localhost:${port}/`);
    if (lanIp) {
      console.log(`  Mobile LAN IP: http://${lanIp}:${port}/`);
    }
  });
}

main().catch((err) => {
  console.error('curator_server.ts error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
