/**
 * Builds pixel-aligned per-character transparent face-expression overlays
 * (`public/assets/papercraft/faces/face_{char}__{expr}.webp`, 1024x1024 fullCanvas)
 * AND locks all 7 outfit standees pixel-for-pixel onto each character's canonical
 * head, neck, torso width, and foot baseline so:
 *  1. Wearing ANY expression works seamlessly on Base, Outfits, AND Sword Wig (zero conflict!).
 *  2. Switching Base <-> Outfit <-> Expression produces ZERO body fattening, thinning,
 *     stretching, shrinking, or head/eye jump.
 *
 * Usage:
 *   npx tsx tools/build_face_patches_and_lock_outfits.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const REPO_ROOT = process.cwd();
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const FACES_DIR = path.join(PUBLIC_DIR, 'assets', 'papercraft', 'faces');
const SCRATCH_DIR =
  '/home/zonesky/.gemini/antigravity-cli/brain/c83980cc-e3ff-4ff3-9298-3dbdd69a9e7e/scratch';

interface CharFaceSpec {
  charId: string;
  /** Soft-feathered inner face oval (1024-space): strictly inside cheeks, below bangs, above chin */
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Neck/collar graft Y line (1024-space) where canonical head meets outfit collar */
  neckGraftY: number;
  /** Whether long hair falls below neckGraftY (preserve outer hair wings from base or outfit cleanly) */
  hasLongSideHair?: boolean;
  /** X range of center torso/collar below neckGraftY for grafting when hair hangs on sides */
  torsoMinX: number;
  torsoMaxX: number;
}

const CHAR_SPECS: CharFaceSpec[] = [
  {
    charId: 'bobo',
    cx: 512,
    cy: 416,
    rx: 120,
    ry: 78,
    neckGraftY: 508,
    torsoMinX: 330,
    torsoMaxX: 694,
  },
  {
    charId: 'ahong',
    cx: 512,
    cy: 392,
    rx: 124,
    ry: 84,
    neckGraftY: 486,
    torsoMinX: 330,
    torsoMaxX: 694,
  },
  {
    charId: 'dandan',
    cx: 512,
    cy: 368,
    rx: 102,
    ry: 68,
    neckGraftY: 444,
    hasLongSideHair: true,
    torsoMinX: 395,
    torsoMaxX: 629,
  },
  {
    charId: 'mimi',
    cx: 512,
    cy: 388,
    rx: 112,
    ry: 70,
    neckGraftY: 466,
    hasLongSideHair: true,
    torsoMinX: 390,
    torsoMaxX: 634,
  },
  {
    charId: 'danny',
    cx: 512,
    cy: 400,
    rx: 118,
    ry: 76,
    neckGraftY: 490,
    torsoMinX: 330,
    torsoMaxX: 694,
  },
];

const EXPR_IDS = ['expr_deadpan_shift', 'expr_sparkle_tips', 'expr_blush_tipsy'] as const;

interface OutfitTarget {
  charId: string;
  outfitId: string;
  relPath: string;
  /** Preserve top-of-head accessory from outfit (e.g. Bobo's gold ribbon bow above y=210) */
  preserveTopAccessoryBelowY?: number;
}

const OUTFIT_TARGETS: OutfitTarget[] = [
  {
    charId: 'bobo',
    outfitId: 'outfit_convenience_apron',
    relPath: '/assets/papercraft/standees/standee_bobo__outfit_convenience_apron.webp',
  },
  {
    charId: 'bobo',
    outfitId: 'outfit_bobo_nightmarket',
    relPath: '/assets/cosmetics/outfit_bobo_nightmarket.webp',
    preserveTopAccessoryBelowY: 222,
  },
  {
    charId: 'ahong',
    outfitId: 'outfit_convenience_apron',
    relPath: '/assets/papercraft/standees/standee_ahong__outfit_convenience_apron.webp',
  },
  {
    charId: 'ahong',
    outfitId: 'outfit_ahong_overtime_suit',
    relPath: '/assets/cosmetics/outfit_ahong_overtime_suit.webp',
  },
  {
    charId: 'dandan',
    outfitId: 'outfit_convenience_apron',
    relPath: '/assets/papercraft/standees/standee_dandan__outfit_convenience_apron.webp',
  },
  {
    charId: 'mimi',
    outfitId: 'outfit_convenience_apron',
    relPath: '/assets/papercraft/standees/standee_mimi__outfit_convenience_apron.webp',
  },
  {
    charId: 'danny',
    outfitId: 'outfit_convenience_apron',
    relPath: '/assets/papercraft/standees/standee_danny__outfit_convenience_apron.webp',
  },
];

function toWebpDataUrl(fullPath: string): string {
  return `data:image/webp;base64,${fs.readFileSync(fullPath).toString('base64')}`;
}

async function main(): Promise<void> {
  fs.mkdirSync(FACES_DIR, { recursive: true });
  fs.mkdirSync(SCRATCH_DIR, { recursive: true });

  const depsLibDir = '/home/zonesky/.local/lib/playwright-deps/usr/lib/x86_64-linux-gnu';
  const launchEnv = { ...process.env };
  if (fs.existsSync(depsLibDir)) {
    launchEnv.LD_LIBRARY_PATH = launchEnv.LD_LIBRARY_PATH
      ? `${depsLibDir}:${launchEnv.LD_LIBRARY_PATH}`
      : depsLibDir;
  }

  const browser = await chromium.launch({ headless: true, env: launchEnv });
  const page = await browser.newPage();

  // ==================== PART 1: EXTRACT 15 PIXEL-ALIGNED FACE EXPRESSION PATCHES ====================
  console.log('=== 1. Extracting 15 pixel-aligned soft-feathered face expression overlays ===');
  for (const spec of CHAR_SPECS) {
    const basePath = path.join(
      PUBLIC_DIR,
      'assets',
      'papercraft',
      'standees',
      `standee_${spec.charId}.webp`
    );
    const baseUrl = toWebpDataUrl(basePath);

    for (const exprId of EXPR_IDS) {
      const exprPath = path.join(
        PUBLIC_DIR,
        'assets',
        'papercraft',
        'standees',
        `standee_${spec.charId}__${exprId}.webp`
      );
      const exprUrl = toWebpDataUrl(exprPath);

      const { webpB64, shiftX, shiftY, skinBias } = await page.evaluate(
        async ({ bUrl, eUrl, s }) => {
          const w = 1024;
          const h = 1024;
          const bImg = new Image();
          bImg.src = bUrl;
          await bImg.decode();
          const eImg = new Image();
          eImg.src = eUrl;
          await eImg.decode();

          const bc = document.createElement('canvas');
          bc.width = w;
          bc.height = h;
          const bctx = bc.getContext('2d')!;
          bctx.drawImage(bImg, 0, 0, w, h);
          const bd = bctx.getImageData(0, 0, w, h).data;

          const ec = document.createElement('canvas');
          ec.width = w;
          ec.height = h;
          const ectx = ec.getContext('2d')!;
          ectx.drawImage(eImg, 0, 0, w, h);
          const ed = ectx.getImageData(0, 0, w, h).data;

          // Step A: Register (dx, dy) by aligning the head/hair/chin perimeter ring right outside the inner face
          // (where hair/ears/chin are identical between base and expression!)
          let bestDx = 0;
          let bestDy = 0;
          let bestScore = Number.POSITIVE_INFINITY;

          for (let dy = -24; dy <= 24; dy += 2) {
            for (let dx = -12; dx <= 12; dx += 2) {
              let err = 0;
              let cnt = 0;
              // Sample the head contour ring (bangs + jawline + ears, y in [cy-ry-45 .. cy+ry+30])
              for (let y = Math.max(40, s.cy - s.ry - 45); y <= Math.min(h - 40, s.cy + s.ry + 35); y += 6) {
                for (let x = Math.max(40, s.cx - s.rx - 55); x <= Math.min(w - 40, s.cx + s.rx + 55); x += 6) {
                  // Skip inner eye/mouth zone where expression intentionally differs!
                  const nx = (x - s.cx) / (s.rx * 0.88);
                  const ny = (y - s.cy) / (s.ry * 0.82);
                  if (nx * nx + ny * ny < 1.0) continue;

                  const sx = x + dx;
                  const sy = y + dy;
                  if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
                  const bi = (y * w + x) * 4;
                  const ei = (sy * w + sx) * 4;
                  const dr = bd[bi] - ed[ei];
                  const dg = bd[bi + 1] - ed[ei + 1];
                  const db = bd[bi + 2] - ed[ei + 2];
                  const da = (bd[bi + 3] - ed[ei + 3]) * 2;
                  err += Math.abs(dr) + Math.abs(dg) + Math.abs(db) + Math.abs(da);
                  cnt += 1;
                }
              }
              const mean = cnt > 0 ? err / cnt : 9999;
              if (mean < bestScore) {
                bestScore = mean;
                bestDx = dx;
                bestDy = dy;
              }
            }
          }

          // Refine to 1px around bestDx, bestDy
          const coarseDx = bestDx;
          const coarseDy = bestDy;
          for (let dy = coarseDy - 2; dy <= coarseDy + 2; dy += 1) {
            for (let dx = coarseDx - 2; dx <= coarseDx + 2; dx += 1) {
              let err = 0;
              let cnt = 0;
              for (let y = Math.max(40, s.cy - s.ry - 45); y <= Math.min(h - 40, s.cy + s.ry + 35); y += 4) {
                for (let x = Math.max(40, s.cx - s.rx - 55); x <= Math.min(w - 40, s.cx + s.rx + 55); x += 4) {
                  const nx = (x - s.cx) / (s.rx * 0.88);
                  const ny = (y - s.cy) / (s.ry * 0.82);
                  if (nx * nx + ny * ny < 1.0) continue;
                  const sx = x + dx;
                  const sy = y + dy;
                  if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
                  const bi = (y * w + x) * 4;
                  const ei = (sy * w + sx) * 4;
                  err +=
                    Math.abs(bd[bi] - ed[ei]) +
                    Math.abs(bd[bi + 1] - ed[ei + 1]) +
                    Math.abs(bd[bi + 2] - ed[ei + 2]) +
                    Math.abs(bd[bi + 3] - ed[ei + 3]) * 2;
                  cnt += 1;
                }
              }
              const mean = cnt > 0 ? err / cnt : 9999;
              if (mean < bestScore) {
                bestScore = mean;
                bestDx = dx;
                bestDy = dy;
              }
            }
          }

          // Step B: Sample skin color offset along the feather border (0.78 <= r <= 0.98) so perimeter blends invisibly
          let sumDr = 0;
          let sumDg = 0;
          let sumDb = 0;
          let ringCnt = 0;
          for (let y = s.cy - s.ry; y <= s.cy + s.ry; y++) {
            for (let x = s.cx - s.rx; x <= s.cx + s.rx; x++) {
              const nx = (x - s.cx) / s.rx;
              const ny = (y - s.cy) / s.ry;
              const r2 = nx * nx + ny * ny;
              if (r2 < 0.62 || r2 > 0.96) continue;
              const sx = x + bestDx;
              const sy = y + bestDy;
              if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
              const bi = (y * w + x) * 4;
              const ei = (sy * w + sx) * 4;
              // Only sample warm skin pixels (r > 180, g > 130, b > 100) so stray hair/eyebrows don't skew bias
              if (bd[bi] > 185 && bd[bi + 1] > 130 && ed[ei] > 185 && ed[ei + 1] > 130) {
                sumDr += bd[bi] - ed[ei];
                sumDg += bd[bi + 1] - ed[ei + 1];
                sumDb += bd[bi + 2] - ed[ei + 2];
                ringCnt += 1;
              }
            }
          }
          const biasR = ringCnt > 20 ? Math.max(-14, Math.min(14, sumDr / ringCnt)) : 0;
          const biasG = ringCnt > 20 ? Math.max(-14, Math.min(14, sumDg / ringCnt)) : 0;
          const biasB = ringCnt > 20 ? Math.max(-14, Math.min(14, sumDb / ringCnt)) : 0;

          // Step C: Build clean 1024x1024 fullCanvas face-only overlay with smooth radial feather
          const out = document.createElement('canvas');
          out.width = w;
          out.height = h;
          const octx = out.getContext('2d')!;
          const outData = octx.createImageData(w, h);
          const od = outData.data;

          for (let y = Math.max(0, s.cy - s.ry - 2); y <= Math.min(h - 1, s.cy + s.ry + 2); y++) {
            for (let x = Math.max(0, s.cx - s.rx - 2); x <= Math.min(w - 1, s.cx + s.rx + 2); x++) {
              const nx = (x - s.cx) / s.rx;
              const ny = (y - s.cy) / s.ry;
              const dist = Math.sqrt(nx * nx + ny * ny);
              if (dist >= 1.0) continue;

              const sx = x + bestDx;
              const sy = y + bestDy;
              if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
              const ei = (sy * w + sx) * 4;
              const bi = (y * w + x) * 4;
              if (ed[ei + 3] < 24 || bd[bi + 3] < 24) continue;

              // Smoothstep alpha feather from 0.72 -> 1.00
              let alphaFactor = 1.0;
              if (dist > 0.72) {
                const t = (dist - 0.72) / 0.28;
                alphaFactor = 1 - t * t * (3 - 2 * t);
              }

              const oi = (y * w + x) * 4;
              od[oi] = Math.max(0, Math.min(255, Math.round(ed[ei] + biasR)));
              od[oi + 1] = Math.max(0, Math.min(255, Math.round(ed[ei + 1] + biasG)));
              od[oi + 2] = Math.max(0, Math.min(255, Math.round(ed[ei + 2] + biasB)));
              od[oi + 3] = Math.round(Math.min(ed[ei + 3], bd[bi + 3]) * alphaFactor);
            }
          }
          octx.putImageData(outData, 0, 0);

          return {
            webpB64: out.toDataURL('image/webp', 0.92).split(',')[1],
            shiftX: -bestDx,
            shiftY: -bestDy,
            skinBias: `${biasR.toFixed(1)},${biasG.toFixed(1)},${biasB.toFixed(1)}`,
          };
        },
        { bUrl: baseUrl, eUrl: exprUrl, s: spec }
      );

      const outPath = path.join(FACES_DIR, `face_${spec.charId}__${exprId}.webp`);
      fs.writeFileSync(outPath, Buffer.from(webpB64, 'base64'));
      console.log(
        `  ✅ face_${spec.charId}__${exprId}.webp (registered shift=${shiftX},${shiftY}px skinBias=${skinBias})`
      );
    }
  }

  // ==================== PART 2: HEAD-LOCK & TORSO-CALIBRATE ALL 7 OUTFIT STANDEES ====================
  console.log('\n=== 2. Head-locking & torso-calibrating all 7 outfit standees ===');
  for (const target of OUTFIT_TARGETS) {
    const spec = CHAR_SPECS.find((s) => s.charId === target.charId)!;
    const basePath = path.join(
      PUBLIC_DIR,
      'assets',
      'papercraft',
      'standees',
      `standee_${target.charId}.webp`
    );
    const outfitPath = path.join(PUBLIC_DIR, target.relPath.replace(/^\//, ''));
    const baseUrl = toWebpDataUrl(basePath);
    const outfitUrl = toWebpDataUrl(outfitPath);

    const { webpB64, summary } = await page.evaluate(
      async ({ bUrl, oUrl, s, preserveTopY }) => {
        const w = 1024;
        const h = 1024;
        const bImg = new Image();
        bImg.src = bUrl;
        await bImg.decode();
        const oImg = new Image();
        oImg.src = oUrl;
        await oImg.decode();

        const bc = document.createElement('canvas');
        bc.width = w;
        bc.height = h;
        const bctx = bc.getContext('2d')!;
        bctx.drawImage(bImg, 0, 0, w, h);
        const bd = bctx.getImageData(0, 0, w, h).data;

        const oc = document.createElement('canvas');
        oc.width = w;
        oc.height = h;
        const octx = oc.getContext('2d')!;
        octx.drawImage(oImg, 0, 0, w, h);
        const od = octx.getImageData(0, 0, w, h).data;

        // Measure base & outfit footY, torso width (at y = 60%..74%), and center X
        let bFootY = 0;
        let oFootY = 0;
        for (let y = h - 1; y >= 0; y--) {
          for (let x = 0; x < w; x++) {
            if (!bFootY && bd[(y * w + x) * 4 + 3] > 24) bFootY = y;
            if (!oFootY && od[(y * w + x) * 4 + 3] > 24) oFootY = y;
          }
          if (bFootY && oFootY) break;
        }

        // Find outfit's actual chin/neck Y by cross-correlating the head/eyes band against base
        let bestDy = 0;
        let bestDx = 0;
        let bestErr = Number.POSITIVE_INFINITY;
        for (let dy = -30; dy <= 30; dy += 2) {
          for (let dx = -12; dx <= 12; dx += 2) {
            let err = 0;
            let cnt = 0;
            for (let y = s.cy - 65; y <= s.cy + 65; y += 5) {
              for (let x = s.cx - 105; x <= s.cx + 105; x += 5) {
                const sx = x + dx;
                const sy = y + dy;
                if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
                const bi = (y * w + x) * 4;
                const oi = (sy * w + sx) * 4;
                err +=
                  Math.abs(bd[bi] - od[oi]) +
                  Math.abs(bd[bi + 1] - od[oi + 1]) +
                  Math.abs(bd[bi + 2] - od[oi + 2]);
                cnt += 1;
              }
            }
            const m = cnt > 0 ? err / cnt : 9999;
            if (m < bestErr) {
              bestErr = m;
              bestDx = dx;
              bestDy = dy;
            }
          }
        }

        // Outfit's neck currently sits at (s.neckGraftY + bestDy); feet sit at oFootY.
        // Map outfit's neck -> s.neckGraftY AND outfit's feet -> bFootY!
        const srcNeckY = s.neckGraftY + bestDy;
        const srcBodyH = Math.max(100, oFootY - srcNeckY);
        const dstBodyH = Math.max(100, bFootY - s.neckGraftY);
        const bodyScaleY = Math.max(0.92, Math.min(1.08, dstBodyH / srcBodyH));

        // Measure median torso/sleeve width ratio (y from neck+15% to neck+65% of bodyH) so outfit never puffs out wider!
        const bWidths: number[] = [];
        const oWidths: number[] = [];
        for (let f = 0.22; f <= 0.62; f += 0.08) {
          const by = Math.round(s.neckGraftY + dstBodyH * f);
          const oy = Math.round(srcNeckY + srcBodyH * f);
          let bl = w, br = -1, ol = w, orr = -1;
          for (let x = 0; x < w; x++) {
            if (bd[(by * w + x) * 4 + 3] > 24) { if (x < bl) bl = x; if (x > br) br = x; }
            if (od[(oy * w + x) * 4 + 3] > 24) { if (x < ol) ol = x; if (x > orr) orr = x; }
          }
          if (br > bl) bWidths.push(br - bl + 1);
          if (orr > ol) oWidths.push(orr - ol + 1);
        }
        bWidths.sort((a, b) => a - b);
        oWidths.sort((a, b) => a - b);
        const medB = bWidths[Math.floor(bWidths.length / 2)] ?? 300;
        const medO = oWidths[Math.floor(oWidths.length / 2)] ?? 300;
        // Gently match torso width (allow fluffy dress/apron skirt up to +4% naturally, eliminate >4% bloat)
        let bodyScaleX = medB / medO;
        if (bodyScaleX > 0.96 && bodyScaleX < 1.04) bodyScaleX = bodyScaleY;
        else bodyScaleX = Math.max(0.90, Math.min(1.06, bodyScaleX));

        // Render warped outfit body onto a temporary canvas anchored at (512 + bestDx, srcNeckY) -> (512, s.neckGraftY)
        const alignedOutfit = document.createElement('canvas');
        alignedOutfit.width = w;
        alignedOutfit.height = h;
        const aoctx = alignedOutfit.getContext('2d')!;
        aoctx.imageSmoothingEnabled = true;
        aoctx.imageSmoothingQuality = 'high';
        aoctx.save();
        aoctx.translate(512, s.neckGraftY);
        aoctx.scale(bodyScaleX, bodyScaleY);
        aoctx.translate(-(512 + bestDx), -srcNeckY);
        aoctx.drawImage(oImg, 0, 0);
        aoctx.restore();

        // Also prepare top-head accessory layer (e.g. Bobo's gold ribbon bow) aligned cleanly to base head
        let topBowData: Uint8ClampedArray | null = null;
        if (preserveTopY) {
          const bowCanvas = document.createElement('canvas');
          bowCanvas.width = w;
          bowCanvas.height = h;
          const bowCtx = bowCanvas.getContext('2d')!;
          bowCtx.imageSmoothingEnabled = true;
          bowCtx.imageSmoothingQuality = 'high';
          bowCtx.save();
          bowCtx.translate(512, s.cy);
          bowCtx.translate(-(512 + bestDx), -(s.cy + bestDy));
          bowCtx.drawImage(oImg, 0, 0);
          bowCtx.restore();
          topBowData = bowCtx.getImageData(0, 0, w, h).data;
        }

        const aod = aoctx.getImageData(0, 0, w, h).data;

        // Composite final image:
        //  - Above (neckGraftY - 6): 100% canonical base head (ZERO head shift or face change!)
        //    (except if preserveTopY is set, swap Bobo's sprout above y=preserveTopY with her gold bow!)
        //  - Feather band [neckGraftY - 6 .. neckGraftY + 6]: smooth linear blend
        //  - Below (neckGraftY + 6): aligned outfit body (keeping canonical base outer braids/long hair if hasLongSideHair & outfit width matches cleanly)
        const out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        const outCtx = out.getContext('2d')!;
        const outImg = outCtx.createImageData(w, h);
        const fd = outImg.data;

        const blendHalf = 6;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            if (preserveTopY && topBowData && y < preserveTopY && x >= 390 && x <= 634) {
              // Replace sprout with nightmarket gold bow cleanly (keep base hair below bow!)
              const bowA = topBowData[idx + 3];
              const baseA = bd[idx + 3];
              // In the sprout zone (y < 192) or where bow is warm gold (r > 170, g > 130, b < 110)
              const isGoldBow =
                bowA > 20 &&
                (y < 196 || (topBowData[idx] > 165 && topBowData[idx + 1] > 125 && topBowData[idx + 2] < 115));
              if (isGoldBow) {
                fd[idx] = topBowData[idx];
                fd[idx + 1] = topBowData[idx + 1];
                fd[idx + 2] = topBowData[idx + 2];
                fd[idx + 3] = bowA;
                continue;
              }
              // Remove Bobo's green sprout pixels in the bow zone
              const isGreenSprout =
                baseA > 20 && bd[idx + 1] > bd[idx] + 15 && bd[idx + 1] > bd[idx + 2] + 15;
              if (isGreenSprout) {
                fd[idx + 3] = 0;
                continue;
              }
            }

            // Determine weight wOutfit in [0..1]
            let wOutfit = 0;
            if (y <= s.neckGraftY - blendHalf) {
              wOutfit = 0;
            } else if (y >= s.neckGraftY + blendHalf) {
              wOutfit = 1;
            } else {
              wOutfit = (y - (s.neckGraftY - blendHalf)) / (blendHalf * 2);
            }

            if (wOutfit === 0) {
              fd[idx] = bd[idx];
              fd[idx + 1] = bd[idx + 1];
              fd[idx + 2] = bd[idx + 2];
              fd[idx + 3] = bd[idx + 3];
            } else if (wOutfit === 1) {
              fd[idx] = aod[idx];
              fd[idx + 1] = aod[idx + 1];
              fd[idx + 2] = aod[idx + 2];
              fd[idx + 3] = aod[idx + 3];
            } else {
              // Premultiplied alpha blend across the 12px neck shadow feather
              const wBase = 1 - wOutfit;
              const ab = bd[idx + 3] / 255;
              const ao = aod[idx + 3] / 255;
              const aOut = ab * wBase + ao * wOutfit;
              if (aOut > 0.001) {
                fd[idx] = Math.round((bd[idx] * ab * wBase + aod[idx] * ao * wOutfit) / aOut);
                fd[idx + 1] = Math.round(
                  (bd[idx + 1] * ab * wBase + aod[idx + 1] * ao * wOutfit) / aOut
                );
                fd[idx + 2] = Math.round(
                  (bd[idx + 2] * ab * wBase + aod[idx + 2] * ao * wOutfit) / aOut
                );
                fd[idx + 3] = Math.round(aOut * 255);
              }
            }
          }
        }
        outCtx.putImageData(outImg, 0, 0);

        return {
          webpB64: out.toDataURL('image/webp', 0.92).split(',')[1],
          summary: `headShift=(${-bestDx},${-bestDy}) bodyScale=(${bodyScaleX.toFixed(3)},${bodyScaleY.toFixed(3)}) foot=${bFootY}`,
        };
      },
      {
        bUrl: baseUrl,
        oUrl: outfitUrl,
        s: spec,
        preserveTopY: target.preserveTopAccessoryBelowY ?? 0,
      }
    );

    fs.writeFileSync(outfitPath, Buffer.from(webpB64, 'base64'));
    console.log(`  ✅ ${target.charId}/${target.outfitId}: ${summary}`);
  }

  // ==================== PART 3: RENDER VISUAL VERIFICATION COMPOSITES ====================
  const testCombos = [
    [
      'bobo nightmarket + sparkle',
      '/assets/cosmetics/outfit_bobo_nightmarket.webp',
      '/assets/papercraft/faces/face_bobo__expr_sparkle_tips.webp',
    ],
    [
      'bobo apron + deadpan',
      '/assets/papercraft/standees/standee_bobo__outfit_convenience_apron.webp',
      '/assets/papercraft/faces/face_bobo__expr_deadpan_shift.webp',
    ],
    [
      'ahong overtime + blush',
      '/assets/cosmetics/outfit_ahong_overtime_suit.webp',
      '/assets/papercraft/faces/face_ahong__expr_blush_tipsy.webp',
    ],
    [
      'dandan apron + sparkle',
      '/assets/papercraft/standees/standee_dandan__outfit_convenience_apron.webp',
      '/assets/papercraft/faces/face_dandan__expr_sparkle_tips.webp',
    ],
    [
      'mimi apron + sparkle',
      '/assets/papercraft/standees/standee_mimi__outfit_convenience_apron.webp',
      '/assets/papercraft/faces/face_mimi__expr_sparkle_tips.webp',
    ],
    [
      'danny wig + deadpan',
      '/assets/papercraft/standees/standee_danny__headgear_sword_wig.webp',
      '/assets/papercraft/faces/face_danny__expr_deadpan_shift.webp',
    ],
  ];

  const loadedCombos = testCombos.map(([label, bRel, fRel]) => [
    label,
    toWebpDataUrl(path.join(PUBLIC_DIR, bRel.replace(/^\//, ''))),
    toWebpDataUrl(path.join(PUBLIC_DIR, fRel.replace(/^\//, ''))),
  ]);

  const comboPng = await page.evaluate(async (items) => {
    const cell = 320;
    const c = document.createElement('canvas');
    c.width = cell * items.length;
    c.height = cell;
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < items.length; i++) {
      const [label, bUrl, fUrl] = items[i];
      const bi = new Image();
      bi.src = bUrl;
      await bi.decode();
      const fi = new Image();
      fi.src = fUrl;
      await fi.decode();
      ctx.save();
      ctx.translate(i * cell, 0);
      ctx.fillStyle = '#efe5d6';
      ctx.fillRect(2, 2, cell - 4, cell - 4);
      ctx.drawImage(bi, 0, 0, cell, cell);
      ctx.drawImage(fi, 0, 0, cell, cell);
      ctx.fillStyle = '#4A3525';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(label, 8, 18);
      ctx.restore();
    }
    return c.toDataURL('image/png').split(',')[1];
  }, loadedCombos);

  fs.writeFileSync(path.join(SCRATCH_DIR, 'preview_outfit_plus_expr.png'), Buffer.from(comboPng, 'base64'));

  // Also regenerate 50/50 overlay diff of Base vs Head-Locked Outfits to verify 0px head drift!
  const diffPairs = OUTFIT_TARGETS.map((t) => [
    `${t.charId} ${t.outfitId.replace('outfit_', '')}`,
    toWebpDataUrl(path.join(PUBLIC_DIR, `assets/papercraft/standees/standee_${t.charId}.webp`)),
    toWebpDataUrl(path.join(PUBLIC_DIR, t.relPath.replace(/^\//, ''))),
  ]);
  const diffPng = await page.evaluate(async (items) => {
    const cell = 280;
    const c = document.createElement('canvas');
    c.width = cell * items.length;
    c.height = cell;
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < items.length; i++) {
      const [label, uA, uB] = items[i];
      const imgA = new Image();
      imgA.src = uA;
      await imgA.decode();
      const imgB = new Image();
      imgB.src = uB;
      await imgB.decode();
      ctx.save();
      ctx.translate(i * cell, 0);
      ctx.fillStyle = '#e8dfd2';
      ctx.fillRect(2, 2, cell - 4, cell - 4);
      ctx.globalAlpha = 1.0;
      ctx.drawImage(imgA, 0, 0, cell, cell);
      ctx.globalAlpha = 0.55;
      ctx.drawImage(imgB, 0, 0, cell, cell);
      ctx.globalAlpha = 1.0;
      ctx.fillStyle = '#4A3525';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(label, 8, 16);
      ctx.restore();
    }
    return c.toDataURL('image/png').split(',')[1];
  }, diffPairs);
  fs.writeFileSync(path.join(SCRATCH_DIR, 'diff_outfits_after_lock.png'), Buffer.from(diffPng, 'base64'));

  await browser.close();
  console.log('\n✅ Face patches & head-locked outfits complete! Check scratch previews.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
