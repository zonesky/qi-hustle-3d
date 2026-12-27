/**
 * Unified Headless Unit & Integrity Test Runner for qi-hustle-3d.
 *
 * Runs:
 *  1. Asset manifest & cosmetics file-existence integrity check (guards against 404/broken images)
 *  2. All active V2 engine, game-feel, paper-doll, gacha theater, and GLB loader suites in isolated tsx child processes
 *
 * Usage:
 *   npm run test:unit
 *   npx tsx tools/run_unit_tests.ts
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSET_MANIFEST } from '../src/data/assetsManifest';
import { AUDIO_MANIFEST } from '../src/data/audioManifest';
import { COSMETIC_ITEMS, STANDEE_COMBO_ASSETS, getCosmeticThumbPath } from '../src/data/gacha';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const TSX_CLI = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');

interface TestSuite {
  name: string;
  script: string;
}

const SUITES: TestSuite[] = [
  { name: 'V2 核心無頭引擎確定性單元測試', script: 'tools/test_engine_v2.ts' },
  { name: 'Phase 2B-2 扭蛋碎片經濟、保底與存檔遷移單元測試', script: 'tools/test_gacha_economy.ts' },
  { name: '紙娃娃與全衣櫃多層合成診斷測試', script: 'tools/test_paperdoll_debug.ts' },
  { name: '扭蛋劇場時間軸與演出導演測試', script: 'tools/test_gacha_theater.ts' },
  { name: '手感 Hit-Stop、震動、無障礙與音效語音系統測試', script: 'tools/test_game_feel.ts' },
  { name: 'P2 低模 GLB 載入管線、材質校準與零洩漏測試', script: 'tools/test_glb_loader.ts' },
];

function verifyAssetIntegrity(): void {
  const missing: string[] = [];

  for (const [key, entry] of Object.entries(ASSET_MANIFEST)) {
    if (!entry.path) continue;
    const rel = entry.path.replace(/^\/+/, '');
    const full = path.join(PUBLIC_DIR, rel);
    if (!fs.existsSync(full)) {
      missing.push(`ASSET_MANIFEST.${key} -> ${entry.path}`);
    }
  }

  let verifiedThumbs = 0;
  for (const item of COSMETIC_ITEMS) {
    if (item.assetPath) {
      const rel = item.assetPath.replace(/^\/+/, '');
      const full = path.join(PUBLIC_DIR, rel);
      if (!fs.existsSync(full)) {
        missing.push(`COSMETIC_ITEMS.${item.id}.assetPath -> ${item.assetPath}`);
      }
      const thumbPath = getCosmeticThumbPath(item.assetPath);
      if (thumbPath !== item.assetPath) {
        const thumbFull = path.join(PUBLIC_DIR, thumbPath.replace(/^\/+/, ''));
        if (!fs.existsSync(thumbFull)) {
          missing.push(
            `COSMETIC_ITEMS.${item.id}.thumb -> ${thumbPath} (run: npm run assets:thumbs)`
          );
        } else {
          verifiedThumbs += 1;
        }
      }
    }
    if (item.foregroundAssetPath) {
      const fgRel = item.foregroundAssetPath.replace(/^\/+/, '');
      const fgFull = path.join(PUBLIC_DIR, fgRel);
      if (!fs.existsSync(fgFull)) {
        missing.push(`COSMETIC_ITEMS.${item.id}.foregroundAssetPath -> ${item.foregroundAssetPath}`);
      }
    }
    if (item.perCharacterAssets) {
      for (const [charId, charPath] of Object.entries(item.perCharacterAssets)) {
        if (!charPath) continue;
        const rel = charPath.replace(/^\/+/, '');
        const full = path.join(PUBLIC_DIR, rel);
        if (!fs.existsSync(full)) {
          missing.push(`COSMETIC_ITEMS.${item.id}.perCharacterAssets.${charId} -> ${charPath}`);
        }
      }
    }
  }

  for (const [comboKey, comboPath] of Object.entries(STANDEE_COMBO_ASSETS)) {
    const rel = comboPath.replace(/^\/+/, '');
    const full = path.join(PUBLIC_DIR, rel);
    if (!fs.existsSync(full)) {
      missing.push(`STANDEE_COMBO_ASSETS[${comboKey}] -> ${comboPath}`);
    }
  }

  if (!AUDIO_MANIFEST.useSynthFallback) {
    for (const group of ['bgm', 'sfx', 'voice'] as const) {
      for (const [id, meta] of Object.entries(AUDIO_MANIFEST[group])) {
        for (const srcPath of meta.src) {
          const rel = srcPath.replace(/^\/+/, '');
          const full = path.join(PUBLIC_DIR, rel);
          if (!fs.existsSync(full)) {
            missing.push(`AUDIO_MANIFEST.${group}.${id} -> ${srcPath}`);
          }
        }
      }
    }
  }

  if (missing.length > 0) {
    console.error('❌ Asset integrity check failed! Missing files:');
    for (const m of missing) console.error(`   - ${m}`);
    process.exit(1);
  }
  console.log(
    `✅ Asset integrity check passed (${Object.keys(ASSET_MANIFEST).length} manifest entries + ${COSMETIC_ITEMS.length} cosmetics + ${verifiedThumbs} thumbs verified)`
  );
}

function main(): void {
  const startAll = Date.now();
  console.log('============================================================');
  console.log('🧪 qi-hustle-3d Unified Headless Unit & Integrity Suite');
  console.log('============================================================');

  verifyAssetIntegrity();

  const useDirectTsx = fs.existsSync(TSX_CLI);
  let passed = 0;

  for (let i = 0; i < SUITES.length; i += 1) {
    const suite = SUITES[i];
    const t0 = Date.now();
    const label = `[${i + 1}/${SUITES.length}] ${suite.name} (${suite.script})`;
    process.stdout.write(`▶ ${label} ... `);

    const res = useDirectTsx
      ? spawnSync(process.execPath, [TSX_CLI, path.join(REPO_ROOT, suite.script)], {
          cwd: REPO_ROOT,
          encoding: 'utf-8',
        })
      : spawnSync('npx', ['tsx', path.join(REPO_ROOT, suite.script)], {
          cwd: REPO_ROOT,
          encoding: 'utf-8',
        });

    const elapsedMs = Date.now() - t0;
    if (res.status !== 0) {
      console.log(`❌ FAILED (${elapsedMs}ms)`);
      if (res.stdout) console.log(res.stdout);
      if (res.stderr) console.error(res.stderr);
      process.exit(res.status ?? 1);
    }

    passed += 1;
    console.log(`✅ OK (${elapsedMs}ms)`);
  }

  const totalSec = ((Date.now() - startAll) / 1000).toFixed(2);
  console.log('------------------------------------------------------------');
  console.log(`✅ All ${passed}/${SUITES.length} headless test suites + asset integrity passed in ${totalSec}s`);
}

main();
