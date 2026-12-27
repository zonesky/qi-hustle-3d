/**
 * Precision Standee Variant Proportion Normalizer.
 *
 * Aligns every `character_variant` standee (`expr_*`, `outfit_*`, `headgear_sword_wig`)
 * to its character's canonical base standee (`standee_{char}.webp`) using robust
 * head-width + body-height + foot-baseline matching so equipping expressions, outfits,
 * or wigs NEVER causes the character to visibly fatten, slim, stretch, or shrink.
 *
 * Usage:
 *   npx tsx tools/normalize_standee_variants.ts [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { CHARACTER_RIGS, COSMETIC_ITEMS } from '../src/data/gacha';

const REPO_ROOT = process.cwd();
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const DRY_RUN = process.argv.includes('--dry-run');

interface StandeeMetrics {
  w: number;
  h: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  /** Median horizontal width across the head/face zone (y = 26%..42% of canvas) */
  headWidth: number;
  /** Narrowest neck Y coordinate between y = 44%..56% of canvas */
  neckY: number;
  /** Foot baseline Y (maxY) */
  footY: number;
  /** Distance from neck to feet */
  bodyHeight: number;
}

async function main(): Promise<void> {
  const depsLibDir = '/home/zonesky/.local/lib/playwright-deps/usr/lib/x86_64-linux-gnu';
  const launchEnv = { ...process.env };
  if (fs.existsSync(depsLibDir)) {
    launchEnv.LD_LIBRARY_PATH = launchEnv.LD_LIBRARY_PATH
      ? `${depsLibDir}:${launchEnv.LD_LIBRARY_PATH}`
      : depsLibDir;
  }

  const browser = await chromium.launch({ headless: true, env: launchEnv });
  const page = await browser.newPage();

  const measureDataUrl = async (dataUrl: string): Promise<StandeeMetrics> => {
    return await page.evaluate(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, w, h).data;

      let minX = w;
      let maxX = -1;
      let minY = h;
      let maxY = -1;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (d[(y * w + x) * 4 + 3] > 24) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      const headSpans: number[] = [];
      for (let frac = 0.28; frac <= 0.42; frac += 0.02) {
        const y = Math.round(h * frac);
        let lx = w;
        let rx = -1;
        for (let x = 0; x < w; x++) {
          if (d[(y * w + x) * 4 + 3] > 24) {
            if (x < lx) lx = x;
            if (x > rx) rx = x;
          }
        }
        const sp = rx >= lx ? rx - lx + 1 : 0;
        if (sp > 0) headSpans.push(sp);
      }
      headSpans.sort((a, b) => a - b);
      const headWidth = headSpans[Math.floor(headSpans.length / 2)] ?? maxX - minX + 1;

      let neckY = Math.round(h * 0.49);
      let neckW = w + 1;
      for (let y = Math.round(h * 0.43); y <= Math.round(h * 0.56); y++) {
        let lx = w;
        let rx = -1;
        for (let x = 0; x < w; x++) {
          if (d[(y * w + x) * 4 + 3] > 24) {
            if (x < lx) lx = x;
            if (x > rx) rx = x;
          }
        }
        const sp = rx >= lx ? rx - lx + 1 : 0;
        if (sp > 0 && sp < neckW) {
          neckW = sp;
          neckY = y;
        }
      }

      // Compute center X of the head+torso region (ignore asymmetric accessories if any)
      let cxSum = 0;
      let cxCount = 0;
      for (let frac = 0.30; frac <= 0.80; frac += 0.05) {
        const y = Math.round(h * frac);
        let lx = w;
        let rx = -1;
        for (let x = 0; x < w; x++) {
          if (d[(y * w + x) * 4 + 3] > 24) {
            if (x < lx) lx = x;
            if (x > rx) rx = x;
          }
        }
        if (rx >= lx) {
          cxSum += (lx + rx) / 2;
          cxCount += 1;
        }
      }
      const cx = cxCount > 0 ? cxSum / cxCount : (minX + maxX) / 2;

      return {
        w,
        h,
        minX,
        maxX,
        minY,
        maxY,
        cx,
        headWidth,
        neckY,
        footY: maxY,
        bodyHeight: Math.max(1, maxY - neckY),
      };
    }, dataUrl);
  };

  const toDataUrl = (fullPath: string): string => {
    const b64 = fs.readFileSync(fullPath).toString('base64');
    return `data:image/webp;base64,${b64}`;
  };

  let adjusted = 0;

  for (const [charId, rig] of Object.entries(CHARACTER_RIGS)) {
    const baseFull = path.join(PUBLIC_DIR, rig.baseBodyAsset.replace(/^\//, ''));
    const baseM = await measureDataUrl(toDataUrl(baseFull));
    console.log(
      `\n[${charId}] BASE canonical: headW=${baseM.headWidth}px bodyH=${baseM.bodyHeight}px neckY=${baseM.neckY} footY=${baseM.footY} cx=${baseM.cx.toFixed(1)}`
    );

    const seenPaths = new Set<string>();
    for (const item of COSMETIC_ITEMS) {
      const vp = item.perCharacterAssets?.[charId];
      if (!vp || vp === rig.baseBodyAsset || seenPaths.has(vp)) continue;
      seenPaths.add(vp);
      const varFull = path.join(PUBLIC_DIR, vp.replace(/^\//, ''));
      if (!fs.existsSync(varFull)) continue;

      const dataUrl = toDataUrl(varFull);
      const varM = await measureDataUrl(dataUrl);

      // For hair/wig variants (long hair covers neck), align uniformly by total figure height (with +3.5% headroom for topknot).
      // For expressions & outfits, match both headWidth (scaleX) and bodyHeight (scaleY) within safe natural bounds.
      const isWigVariant = item.slot === 'headgear';
      const baseTotalH = Math.max(1, baseM.maxY - baseM.minY);
      const varTotalH = Math.max(1, varM.maxY - varM.minY);
      const rawScaleY = isWigVariant
        ? Math.min(810, baseTotalH * 1.035) / varTotalH
        : baseM.bodyHeight / varM.bodyHeight;
      const rawScaleX = isWigVariant ? rawScaleY : baseM.headWidth / varM.headWidth;

      // Clamp conservatively to preserve natural proportions and avoid distortion
      const scaleY = Math.max(0.90, Math.min(1.10, rawScaleY));
      const scaleX = isWigVariant
        ? scaleY
        : Math.max(0.88, Math.min(1.10, rawScaleX));

      const needsFix =
        Math.abs(scaleX - 1) > 0.015 ||
        Math.abs(scaleY - 1) > 0.015 ||
        Math.abs(varM.footY - baseM.footY) > 3 ||
        Math.abs(varM.cx - baseM.cx) > 3;

      console.log(
        `  - ${item.id.padEnd(26)} headW=${varM.headWidth} bodyH=${varM.bodyHeight} -> scaleX=${scaleX.toFixed(3)} scaleY=${scaleY.toFixed(3)} ${needsFix ? 'FIX' : 'OK'}`
      );

      if (!needsFix || DRY_RUN) continue;

      const outWebpB64 = await page.evaluate(
        async ({ url, sx, sy, srcCx, srcFootY, dstCx, dstFootY }) => {
          const img = new Image();
          img.src = url;
          await img.decode();
          const w = img.naturalWidth;
          const h = img.naturalHeight;
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d')!;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';

          // Map (srcCx, srcFootY) -> (dstCx, dstFootY) while scaling by (sx, sy)
          ctx.save();
          ctx.translate(dstCx, dstFootY);
          ctx.scale(sx, sy);
          ctx.translate(-srcCx, -srcFootY);
          ctx.drawImage(img, 0, 0);
          ctx.restore();

          return c.toDataURL('image/webp', 0.92).split(',')[1];
        },
        {
          url: dataUrl,
          sx: scaleX,
          sy: scaleY,
          srcCx: varM.cx,
          srcFootY: varM.footY,
          dstCx: baseM.cx,
          dstFootY: baseM.footY,
        }
      );

      fs.writeFileSync(varFull, Buffer.from(outWebpB64, 'base64'));
      adjusted += 1;
    }
  }

  await browser.close();
  console.log(`\n✅ Standee normalization complete (${adjusted} variant files calibrated).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
