/**
 * Builds 7 seamless pre-composited `outfit + headgear_sword_wig` standees so players can
 * freely stack ANY outfit + 高冷劍仙飄逸假髮 + ANY expression + ANY mount/prop simultaneously
 * with zero double-hair artifacts and zero body/head drift.
 *
 * Output files:
 *   public/assets/papercraft/standees/standee_{char}__{outfitId}__headgear_sword_wig.webp
 *
 * Usage:
 *   npx tsx tools/build_wig_outfit_combos.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const REPO_ROOT = process.cwd();
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const STANDEES_DIR = path.join(PUBLIC_DIR, 'assets', 'papercraft', 'standees');
const SCRATCH_DIR =
  '/home/zonesky/.gemini/antigravity-cli/brain/c83980cc-e3ff-4ff3-9298-3dbdd69a9e7e/scratch';

interface ComboSpec {
  charId: string;
  outfitId: string;
  outfitRelPath: string;
  neckY: number;
  sideHairFilter: 'none' | 'dandan_black' | 'mimi_blonde_braids';
}

const COMBO_SPECS: ComboSpec[] = [
  {
    charId: 'bobo',
    outfitId: 'outfit_convenience_apron',
    outfitRelPath: '/assets/papercraft/standees/standee_bobo__outfit_convenience_apron.webp',
    neckY: 508,
    sideHairFilter: 'none',
  },
  {
    charId: 'bobo',
    outfitId: 'outfit_bobo_nightmarket',
    outfitRelPath: '/assets/cosmetics/outfit_bobo_nightmarket.webp',
    neckY: 508,
    sideHairFilter: 'none',
  },
  {
    charId: 'ahong',
    outfitId: 'outfit_convenience_apron',
    outfitRelPath: '/assets/papercraft/standees/standee_ahong__outfit_convenience_apron.webp',
    neckY: 486,
    sideHairFilter: 'none',
  },
  {
    charId: 'ahong',
    outfitId: 'outfit_ahong_overtime_suit',
    outfitRelPath: '/assets/cosmetics/outfit_ahong_overtime_suit.webp',
    neckY: 486,
    sideHairFilter: 'none',
  },
  {
    charId: 'dandan',
    outfitId: 'outfit_convenience_apron',
    outfitRelPath: '/assets/papercraft/standees/standee_dandan__outfit_convenience_apron.webp',
    neckY: 438,
    sideHairFilter: 'dandan_black',
  },
  {
    charId: 'mimi',
    outfitId: 'outfit_convenience_apron',
    outfitRelPath: '/assets/papercraft/standees/standee_mimi__outfit_convenience_apron.webp',
    neckY: 466,
    sideHairFilter: 'mimi_blonde_braids',
  },
  {
    charId: 'danny',
    outfitId: 'outfit_convenience_apron',
    outfitRelPath: '/assets/papercraft/standees/standee_danny__outfit_convenience_apron.webp',
    neckY: 490,
    sideHairFilter: 'none',
  },
];

function toWebpDataUrl(fullPath: string): string {
  return `data:image/webp;base64,${fs.readFileSync(fullPath).toString('base64')}`;
}

async function main(): Promise<void> {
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

  const previewItems: Array<[string, string, string]> = [];

  for (const spec of COMBO_SPECS) {
    const wigFull = path.join(STANDEES_DIR, `standee_${spec.charId}__headgear_sword_wig.webp`);
    const outfitFull = path.join(PUBLIC_DIR, spec.outfitRelPath.replace(/^\//, ''));
    const outName = `standee_${spec.charId}__${spec.outfitId}__headgear_sword_wig.webp`;
    const outFull = path.join(STANDEES_DIR, outName);

    const wigUrl = toWebpDataUrl(wigFull);
    const outfitUrl = toWebpDataUrl(outfitFull);

    const webpB64 = await page.evaluate(
      async ({ wUrl, oUrl, neckY, filterMode }) => {
        const w = 1024;
        const h = 1024;
        const wImg = new Image();
        wImg.src = wUrl;
        await wImg.decode();
        const oImg = new Image();
        oImg.src = oUrl;
        await oImg.decode();

        const wc = document.createElement('canvas');
        wc.width = w;
        wc.height = h;
        const wctx = wc.getContext('2d')!;
        wctx.drawImage(wImg, 0, 0, w, h);
        const wd = wctx.getImageData(0, 0, w, h).data;

        const oc = document.createElement('canvas');
        oc.width = w;
        oc.height = h;
        const octx = oc.getContext('2d')!;
        octx.drawImage(oImg, 0, 0, w, h);
        const od = octx.getImageData(0, 0, w, h).data;

        // Build clean outfit body mask below neckY (excluding original hanging hair on Dandan/Mimi)
        const outfitMask = new Float32Array(w * h);
        const rawHairMask = new Uint8Array(w * h);

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            const i4 = idx * 4;
            const oa = od[i4 + 3];
            if (oa < 12 || y < neckY - 6) continue;

            const r = od[i4];
            const g = od[i4 + 1];
            const b = od[i4 + 2];

            if (filterMode === 'dandan_black') {
              // Exclude Dandan's long dark wavy hair hanging beside her arms/shoulders (keep center pants/shoes y >= 745 & x in [408, 616])
              const inPantsShoesZone = y >= 745 && x >= 408 && x <= 616;
              const isDarkHair = !inPantsShoesZone && r < 95 && g < 86 && b < 86 && (g - r < 12);
              const isFarSide = y < 740 && (x < 330 || x > 694);
              if (isDarkHair || isFarSide) {
                rawHairMask[idx] = 1;
                continue;
              }
            } else if (filterMode === 'mimi_blonde_braids') {
              // Exclude Mimi's blonde twin braids & purple bows hanging outside her sleeves
              const inSideBraidZone = y < 720 && (x < 416 || x > 608);
              const isBlondeBraid =
                inSideBraidZone && r > 125 && g > 85 && b < 130 && r - b > 30 && g - b > 10;
              const isPurpleBow =
                inSideBraidZone && b > g + 8 && r > g + 4 && y > 500 && y < 690;
              const isFarSide = y < 710 && (x < 342 || x > 682);
              if (isBlondeBraid || isPurpleBow || isFarSide) {
                rawHairMask[idx] = 1;
                continue;
              }
            }

            // Smooth vertical transition right across [neckY - 6 .. neckY + 6]
            let wy = 1.0;
            if (y < neckY + 6) {
              wy = Math.max(0, Math.min(1, (y - (neckY - 6)) / 12));
            }
            outfitMask[idx] = wy * (oa / 255);
          }
        }

        // For Dandan/Mimi, erode outfitMask by 2px around detected hair pixels to prevent any dark/blonde fringe halo
        if (filterMode !== 'none') {
          for (let y = 2; y < h - 2; y++) {
            for (let x = 2; x < w - 2; x++) {
              const idx = y * w + x;
              if (outfitMask[idx] <= 0) continue;
              let nearHair = false;
              for (let dy = -2; dy <= 2 && !nearHair; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                  if (rawHairMask[(y + dy) * w + (x + dx)]) {
                    nearHair = true;
                    break;
                  }
                }
              }
              if (nearHair) {
                outfitMask[idx] *= 0.15;
              }
            }
          }
        }

        // Detect front silver wig cheek-strands hugging the collar corners (in [neckY - 6 .. neckY + 55], near face cheeks)
        // On the wig image, silver hair is bright neutral grey/white (min > 165, sat < 22) around x in [335..430] & [594..689]
        // Letting those thin front silver strands pass cleanly in front of the collar makes the wig look 100% draped naturally!
        const out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        const outCtx = out.getContext('2d')!;
        const outImg = outCtx.createImageData(w, h);
        const fd = outImg.data;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            const i4 = idx * 4;

            const wr = wd[i4];
            const wg = wd[i4 + 1];
            const wb = wd[i4 + 2];
            const wa = wd[i4 + 3] / 255;

            const or = od[i4];
            const og = od[i4 + 1];
            const ob = od[i4 + 2];
            const om = outfitMask[idx];

            if (om <= 0.001) {
              // Pure wig standee pixel (head + flowing silver hair behind shoulders!)
              fd[i4] = wr;
              fd[i4 + 1] = wg;
              fd[i4 + 2] = wb;
              fd[i4 + 3] = wd[i4 + 3];
            } else {
              // Check if this pixel is part of the wig's front cheek-strands draping just below neckY
              const inCheekStrandZone =
                y >= neckY - 4 &&
                y <= neckY + 42 &&
                ((x >= 355 && x <= 428) || (x >= 596 && x <= 669));
              const isSilverStrand =
                inCheekStrandZone &&
                wa > 0.7 &&
                Math.min(wr, wg, wb) >= 165 &&
                Math.max(wr, wg, wb) - Math.min(wr, wg, wb) <= 22;

              if (isSilverStrand) {
                fd[i4] = wr;
                fd[i4 + 1] = wg;
                fd[i4 + 2] = wb;
                fd[i4 + 3] = wd[i4 + 3];
              } else {
                // Porter-Duff source-over: outfit torso ON TOP of flowing silver back-hair!
                const aOut = om + wa * (1 - om);
                if (aOut > 0.001) {
                  fd[i4] = Math.round((or * om + wr * wa * (1 - om)) / aOut);
                  fd[i4 + 1] = Math.round((og * om + wg * wa * (1 - om)) / aOut);
                  fd[i4 + 2] = Math.round((ob * om + wb * wa * (1 - om)) / aOut);
                  fd[i4 + 3] = Math.round(aOut * 255);
                }
              }
            }
          }
        }
        outCtx.putImageData(outImg, 0, 0);
        return out.toDataURL('image/webp', 0.92).split(',')[1];
      },
      { wUrl: wigUrl, oUrl: outfitUrl, neckY: spec.neckY, filterMode: spec.sideHairFilter }
    );

    fs.writeFileSync(outFull, Buffer.from(webpB64, 'base64'));
    console.log(`  ✅ ${outName}`);
    const faceExprUrl = toWebpDataUrl(
      path.join(PUBLIC_DIR, `assets/papercraft/faces/face_${spec.charId}__expr_sparkle_tips.webp`)
    );
    previewItems.push([
      `${spec.charId} ${spec.outfitId.replace('outfit_', '')}`,
      `data:image/webp;base64,${webpB64}`,
      faceExprUrl,
    ]);
  }

  // Render a 2-row high-res verification sheet: Row 1 = outfit+wig, Row 2 = outfit+wig+sparkle_expr!
  const sheetPng = await page.evaluate(async (items) => {
    const cell = 300;
    const c = document.createElement('canvas');
    c.width = cell * items.length;
    c.height = cell * 2;
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < items.length; i++) {
      const [label, comboUrl, faceUrl] = items[i];
      const ci = new Image();
      ci.src = comboUrl;
      await ci.decode();
      const fi = new Image();
      fi.src = faceUrl;
      await fi.decode();

      // Row 1: outfit + wig (on dark walnut bg to expose any halo/fringe!)
      ctx.fillStyle = '#2d2018';
      ctx.fillRect(i * cell + 2, 2, cell - 4, cell - 4);
      ctx.drawImage(ci, i * cell, 0, cell, cell);
      ctx.fillStyle = '#FFF7E8';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(`${label} + wig`, i * cell + 8, 18);

      // Row 2: outfit + wig + sparkle eyes (on warm paper bg)
      ctx.fillStyle = '#efe5d6';
      ctx.fillRect(i * cell + 2, cell + 2, cell - 4, cell - 4);
      ctx.drawImage(ci, i * cell, cell, cell, cell);
      ctx.drawImage(fi, i * cell, cell, cell, cell);
      ctx.fillStyle = '#4A3525';
      ctx.fillText(`+ sparkle expr`, i * cell + 8, cell + 18);
    }
    return c.toDataURL('image/png').split(',')[1];
  }, previewItems);

  fs.writeFileSync(path.join(SCRATCH_DIR, 'preview_7_wig_outfit_combos.png'), Buffer.from(sheetPng, 'base64'));
  await browser.close();
  console.log('\n✅ Built all 7 outfit+wig standees + preview sheet!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
