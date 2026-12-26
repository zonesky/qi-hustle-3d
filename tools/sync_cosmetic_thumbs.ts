/**
 * Sync lightweight 160x160 WebP UI thumbnails for all cosmetic assets.
 *
 * Keeps Wardrobe, Cosmetic Codex, and Leaderboard Honor Wall smooth (41x fewer
 * decoded RGBA pixels than 1024x1024 full-res textures) while preserving full-res
 * assets for 3D standees and Gacha Theater.
 *
 * Usage:
 *   npm run assets:thumbs            # incremental sync (missing or stale only)
 *   npm run assets:thumbs -- --force # regenerate all thumbnails
 *   npm run assets:thumbs:check      # check-only mode (no browser launch)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { COSMETIC_ITEMS, getCosmeticThumbPath } from '../src/data/gacha';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const COSMETICS_DIR = path.join(PUBLIC_DIR, 'assets', 'cosmetics');
const THUMBS_DIR = path.join(COSMETICS_DIR, 'thumbs');

const THUMB_SIZE = 160;
const WEBP_QUALITY = 0.86;

interface ThumbPair {
  name: string;
  srcFull: string;
  dstFull: string;
}

function collectCosmeticPairs(): ThumbPair[] {
  const byName = new Map<string, ThumbPair>();

  // 1. All manifest cosmetic assetPaths under /assets/cosmetics/
  for (const item of COSMETIC_ITEMS) {
    if (!item.assetPath) continue;
    const thumbWebPath = getCosmeticThumbPath(item.assetPath);
    if (thumbWebPath === item.assetPath) continue;
    const srcFull = path.join(PUBLIC_DIR, item.assetPath.replace(/^\/+/, ''));
    const dstFull = path.join(PUBLIC_DIR, thumbWebPath.replace(/^\/+/, ''));
    const name = path.basename(srcFull);
    byName.set(name, { name, srcFull, dstFull });
  }

  // 2. Any extra .webp files sitting directly in public/assets/cosmetics/
  if (fs.existsSync(COSMETICS_DIR)) {
    for (const entry of fs.readdirSync(COSMETICS_DIR)) {
      if (!entry.endsWith('.webp')) continue;
      if (byName.has(entry)) continue;
      const srcFull = path.join(COSMETICS_DIR, entry);
      if (!fs.statSync(srcFull).isFile()) continue;
      const dstFull = path.join(THUMBS_DIR, entry);
      byName.set(entry, { name: entry, srcFull, dstFull });
    }
  }

  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function needsRebuild(pair: ThumbPair, force: boolean): boolean {
  if (force) return true;
  if (!fs.existsSync(pair.dstFull)) return true;
  const srcStat = fs.statSync(pair.srcFull);
  const dstStat = fs.statSync(pair.dstFull);
  return dstStat.size === 0 || dstStat.mtimeMs < srcStat.mtimeMs;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const checkOnly = args.has('--check');
  const force = args.has('--force');

  const pairs = collectCosmeticPairs();
  const missingSources = pairs.filter((p) => !fs.existsSync(p.srcFull));
  if (missingSources.length > 0) {
    console.error('❌ Missing source cosmetic WebP files:');
    for (const p of missingSources) console.error(`   - ${path.relative(REPO_ROOT, p.srcFull)}`);
    process.exit(1);
  }

  const pending = pairs.filter((p) => needsRebuild(p, force));

  if (checkOnly) {
    if (pending.length > 0) {
      console.error(
        `❌ ${pending.length}/${pairs.length} cosmetic thumbnails are missing or stale:`
      );
      for (const p of pending) console.error(`   - ${path.relative(REPO_ROOT, p.dstFull)}`);
      console.error('   Run: npm run assets:thumbs');
      process.exit(1);
    }
    console.log(`✅ All ${pairs.length} cosmetic thumbnails are up to date (${THUMB_SIZE}x${THUMB_SIZE} WebP)`);
    return;
  }

  if (pending.length === 0) {
    console.log(`✅ All ${pairs.length} cosmetic thumbnails are already up to date.`);
    return;
  }

  fs.mkdirSync(THUMBS_DIR, { recursive: true });

  const depsLibDir = '/home/zonesky/.local/lib/playwright-deps/usr/lib/x86_64-linux-gnu';
  const env = { ...process.env };
  if (fs.existsSync(depsLibDir)) {
    env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH
      ? `${depsLibDir}:${env.LD_LIBRARY_PATH}`
      : depsLibDir;
  }

  const browser = await chromium.launch({ headless: true, env });
  try {
    const page = await browser.newPage();
    let totalSrc = 0;
    let totalDst = 0;

    for (const pair of pending) {
      const buf = fs.readFileSync(pair.srcFull);
      totalSrc += buf.length;
      const dataUrl = `data:image/webp;base64,${buf.toString('base64')}`;

      const outB64 = await page.evaluate(
        async ({ url, size, quality }) => {
          const img = new Image();
          img.src = url;
          await img.decode();
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('2D canvas unavailable');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
          const drawW = Math.max(1, Math.round(img.naturalWidth * scale));
          const drawH = Math.max(1, Math.round(img.naturalHeight * scale));
          const offsetX = Math.floor((size - drawW) / 2);
          const offsetY = Math.floor((size - drawH) / 2);
          ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
          return canvas.toDataURL('image/webp', quality).split(',')[1];
        },
        { url: dataUrl, size: THUMB_SIZE, quality: WEBP_QUALITY }
      );

      const outBuf = Buffer.from(outB64, 'base64');
      fs.writeFileSync(pair.dstFull, outBuf);
      totalDst += outBuf.length;
    }

    console.log(
      `✅ Synced ${pending.length}/${pairs.length} cosmetic thumbnails (${THUMB_SIZE}x${THUMB_SIZE} WebP): ${(totalSrc / 1024).toFixed(0)}KB -> ${(totalDst / 1024).toFixed(0)}KB`
    );
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
