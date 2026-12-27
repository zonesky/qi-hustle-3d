/**
 * tools/test_v2_phase2b2_e2e.ts
 * Phase 2B-2 端對端自動化驗收（Playwright + SwiftShader WebGL）：
 * 1. v1 → v2 存檔無損遷移與追溯補發首通碎片／自動合券
 * 2. 桌機（1280×720）3D 扭蛋機實機點擊入口、先落盤後演出、十連齊飛與 20 抽 SSR 硬保底
 * 3. 反覆進出 3D 扭蛋劇場 6 次以上：零 webglcontextlost、單一 <canvas>、零記憶體階梯攀升
 * 4. 衣櫃換裝即時同步 3D 櫃台立牌與 HUD 頭像＋重整持久化
 * 5. 手機直屏（390×844）與短高橫屏（844×390）：全通道入口、雙欄防裁切、十連結算不溢位與零錯誤
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';

const PORT = 5185;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

let passed = 0;
let failed = 0;

function log(msg: string) {
  console.log(`[v2-2b2-e2e] ${msg}`);
}

function check(label: string, cond: boolean, detail?: string) {
  if (cond) {
    passed += 1;
    log(`PASS ${label}${detail ? ` (${detail})` : ''}`);
  } else {
    failed += 1;
    log(`FAIL ${label}${detail ? ` (${detail})` : ''}`);
  }
}

async function waitForServer(url: string, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Vite preview failed to start at ${url}`);
}

interface DebugSnap {
  state: {
    stageId: string;
    captainId: string;
    outcome: 'PLAYING' | 'VICTORY' | 'DEFEAT';
    turnsLeft: number;
    board: {
      rows: number;
      cols: number;
      grid: Array<Array<{ id: string; kind: string; tier: number } | null>>;
    };
    preview: { totalEstimatedScore: number } | null;
  };
  layoutInfo: {
    layoutMode: 'portrait' | 'landscape-compact' | 'desktop';
    boardScreenRect: { left: number; right: number; top: number; bottom: number };
  } | null;
  isAnimating: boolean;
  rendererStats: { geometries: number; textures: number } | null;
  progress: {
    schemaVersion: number;
    clearedStages: string[];
    devUnlockAll: boolean;
    gacha: {
      tickets: number;
      shards: number;
      pullCounter: number;
      pity: { sinceSrPlus: number; sinceSsr: number };
      pullHistory: Array<{ rarity: string; isDuplicate: boolean; shardsGained: number }>;
    };
    wardrobe: {
      ownedCosmeticIds: string[];
      loadouts: Record<string, { characterId: string; equipped: Record<string, string> }>;
    };
  };
  gachaTheaterOpen: boolean;
  appliedCaptainCosmeticSig: string;
}

async function getSnap(page: Page): Promise<DebugSnap> {
  return page.evaluate(() => {
    const dbg = (window as unknown as { __V2_3D_DEBUG__?: { getSnapshot: () => DebugSnap } })
      .__V2_3D_DEBUG__;
    if (!dbg) throw new Error('Missing __V2_3D_DEBUG__');
    return dbg.getSnapshot();
  });
}

async function waitForReady(page: Page) {
  await page.waitForSelector('canvas', { state: 'visible', timeout: 20000 });
  await page.waitForFunction(
    () =>
      Boolean(
        (window as unknown as { __V2_3D_DEBUG__?: { getSnapshot: () => DebugSnap } })
          .__V2_3D_DEBUG__?.getSnapshot().layoutInfo,
      ),
    { timeout: 15000 },
  );
  await page.waitForTimeout(350);
}

async function verifyBoxInsideViewport(
  page: Page,
  selector: string,
  vpW: number,
  vpH: number,
): Promise<{ ok: boolean; detail: string }> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) return { ok: false, detail: `missing ${selector}` };
  const ok =
    box.width > 0 &&
    box.height > 0 &&
    box.x >= -2 &&
    box.y >= -2 &&
    box.x + box.width <= vpW + 2 &&
    box.y + box.height <= vpH + 2;
  return {
    ok,
    detail: `x=${Math.round(box.x)},y=${Math.round(box.y)},w=${Math.round(box.width)},h=${Math.round(box.height)} in ${vpW}x${vpH}`,
  };
}

async function runDesktopPhase2B2Suite(page: Page, errors: string[]) {
  // 1. Seed Phase 2B-1 (schemaVersion: 1) save in localStorage to verify lossless migration + retroactive shards
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem('__seeded_v1_once__')) {
      window.sessionStorage.setItem('__seeded_v1_once__', '1');
      window.localStorage.setItem(
        'qi_hustle_v2_progress_v1',
        JSON.stringify({
          schemaVersion: 1,
          clearedStages: ['stage_1_order'],
          bestScores: { stage_1_order: 2400 },
          bestStars: { stage_1_order: 3 },
          unlockedCaptains: ['bobo', 'danny', 'ahong'],
          unlockedJokers: ['joker_bobo_smile', 'joker_dandan_cheercup'],
          lastLoadout: {
            stageId: 'stage_1_order',
            captainId: 'bobo',
            assistantId: 'danny',
            equippedJokers: ['joker_bobo_smile'],
          },
          devUnlockAll: false,
        }),
      );
    }
  });

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);

  // Track webglcontextlost events on the single shared canvas
  await page.evaluate(() => {
    const win = window as unknown as { __webglLostCount__?: number };
    win.__webglLostCount__ = 0;
    const canvas = document.querySelector('canvas');
    canvas?.addEventListener('webglcontextlost', () => {
      win.__webglLostCount__ = (win.__webglLostCount__ ?? 0) + 1;
    });
  });

  const snap1 = await getSnap(page);
  check(
    'desktop v1→v2 save migration preserves Stage 1 clear & grants retroactive 1 ticket (10 shards)',
    snap1.progress.schemaVersion === 2 &&
      snap1.progress.clearedStages.includes('stage_1_order') &&
      snap1.progress.gacha.tickets === 1 &&
      snap1.progress.gacha.shards === 0 &&
      snap1.progress.wardrobe.ownedCosmeticIds.length >= 4,
    `ver=${snap1.progress.schemaVersion}, tickets=${snap1.progress.gacha.tickets}, owned=${snap1.progress.wardrobe.ownedCosmeticIds.length}`,
  );

  // 2. Desktop 3D gacha machine visible, inside viewport, non-overlapping board, and clickable
  const machineRect = await page.evaluate(() => {
    const dbg = (
      window as unknown as {
        __V2_3D_DEBUG__: {
          getGachaMachineScreenRect: () => {
            left: number;
            right: number;
            top: number;
            bottom: number;
            width: number;
            height: number;
          } | null;
        };
      }
    ).__V2_3D_DEBUG__;
    return dbg.getGachaMachineScreenRect();
  });

  const boardRect = snap1.layoutInfo!.boardScreenRect;
  const machineInside = Boolean(
    machineRect &&
      machineRect.width > 20 &&
      machineRect.height > 20 &&
      machineRect.left >= 0 &&
      machineRect.right <= 1280 &&
      machineRect.top >= 0 &&
      machineRect.bottom <= 720,
  );
  check(
    'desktop 3D gachaMachineGroup visible inside 1280x720 viewport',
    machineInside,
    machineRect
      ? `rect=[${Math.round(machineRect.left)},${Math.round(machineRect.top)}..${Math.round(machineRect.right)},${Math.round(machineRect.bottom)}] board=[${Math.round(boardRect.left)},${Math.round(boardRect.top)}..${Math.round(boardRect.right)},${Math.round(boardRect.bottom)}]`
      : 'null',
  );

  // Click directly on the 3D gacha machine to open Gacha lobby
  if (machineRect) {
    const cx = Math.round((machineRect.left + machineRect.right) / 2);
    const cy = Math.round((machineRect.top + machineRect.bottom) / 2);
    await page.mouse.move(cx, cy);
    await page.waitForTimeout(120);
    await page.mouse.click(cx, cy);
  }
  await page.waitForSelector('[data-testid="v2-gacha-lobby"]', { state: 'visible', timeout: 8000 });
  check('desktop clicking 3D gachaMachineGroup opens Gacha Lobby', true);

  // 3. Single pull: commit-before-play persists BEFORE theater settles, single <canvas>, skip -> settled -> close
  await page.click('[data-v2-action="gacha-pull-1"]');
  await page.waitForSelector('[data-v2-modal="gacha-theater"]', { state: 'visible', timeout: 8000 });

  const midTheaterSnap = await getSnap(page);
  const canvasCountDuringTheater = await page.locator('canvas').count();
  const diskPullCounterBeforeSkip = await page.evaluate(() => {
    const raw = window.localStorage.getItem('qi_hustle_v2_progress_v1');
    return raw ? JSON.parse(raw).gacha?.pullCounter : -1;
  });

  check(
    'commit-before-play writes pull result to localStorage before animation settles & uses single canvas',
    midTheaterSnap.gachaTheaterOpen === true &&
      canvasCountDuringTheater === 1 &&
      diskPullCounterBeforeSkip === 1,
    `open=${midTheaterSnap.gachaTheaterOpen}, canvases=${canvasCountDuringTheater}, diskPulls=${diskPullCounterBeforeSkip}`,
  );

  await page.click('[data-v2-action="gacha-theater-crank"]');
  await page.waitForTimeout(120);
  await page.click('[data-v2-action="gacha-theater-skip"]');
  await page.waitForSelector('[data-v2-gacha-settlement="ready"]', { state: 'visible', timeout: 8000 });
  const cardVisible = await page.locator('[data-v2-pull-card="0"]').isVisible();
  check('single pull 3D theater skip transitions cleanly to settlement card', cardVisible);

  await page.click('[data-v2-action="gacha-theater-close"]');
  await page.waitForTimeout(200);
  const afterClose1 = await getSnap(page);
  check('closing 3D gacha theater restores tea shop cleanly', afterClose1.gachaTheaterOpen === false);

  // 4. Enable devUnlockAll -> grant +10 tickets x2 -> verify 10-pull & 20-pull SSR hard pity + duplicate refund
  await page.click('[data-v2-action="open-loadout"]');
  await page.waitForSelector('[data-testid="v2-loadout-drawer"]', { state: 'visible' });
  await page.click('[data-v2-action="toggle-dev-unlock"]');
  await page.click('[data-v2-action="loadout-open-gacha"]');
  await page.waitForSelector('[data-testid="v2-gacha-lobby"]', { state: 'visible' });

  // Grant 20 dev tickets for 2x 10-pull
  await page.click('[data-v2-action="gacha-dev-grant-10"]');
  await page.click('[data-v2-action="gacha-dev-grant-10"]');
  await page.click('[data-v2-action="gacha-pull-10"]');
  await page.waitForSelector('[data-v2-modal="gacha-theater"]', { state: 'visible' });
  await page.click('[data-v2-action="gacha-theater-skip"]');
  await page.waitForSelector('[data-v2-gacha-settlement="ready"]', { state: 'visible' });

  const tenCardsCount = await page.locator('[data-v2-pull-card]').count();
  const tenBoxCheck = await verifyBoxInsideViewport(page, '[data-v2-gacha-settlement="ready"]', 1280, 720);
  check(
    'desktop 10-pull settlement displays all 10 cards inside viewport',
    tenCardsCount === 10 && tenBoxCheck.ok,
    `cards=${tenCardsCount}, ${tenBoxCheck.detail}`,
  );

  // Second 10-pull (total 21 pulls >= 20 hard pity -> must contain >=1 SSR in pullHistory)
  await page.click('[data-v2-action="gacha-again-10"]');
  await page.waitForSelector('[data-v2-action="gacha-theater-skip"]', { state: 'visible' });
  await page.click('[data-v2-action="gacha-theater-skip"]');
  await page.waitForSelector('[data-v2-gacha-settlement="ready"]', { state: 'visible' });
  await page.click('[data-v2-action="gacha-theater-close"]');
  await page.waitForTimeout(250);

  const after21Pulls = await getSnap(page);
  const ssrInHistory = after21Pulls.progress.gacha.pullHistory.filter((r) => r.rarity === 'SSR').length;
  const dupsInHistory = after21Pulls.progress.gacha.pullHistory.filter((r) => r.isDuplicate).length;
  check(
    '21 total pulls guarantees >=1 SSR (20-pull hard pity) & tracks duplicate refunds',
    ssrInHistory >= 1 && dupsInHistory >= 1,
    `pulls=${after21Pulls.progress.gacha.pullCounter}, SSRs=${ssrInHistory}, dups=${dupsInHistory}`,
  );

  // 5. 6x consecutive open/skip/close 3D Gacha Theater zero WebGL leak stress test
  await page.click('[data-v2-action="open-gacha"]');
  await page.waitForSelector('[data-testid="v2-gacha-lobby"]', { state: 'visible' });
  await page.click('[data-v2-action="gacha-dev-grant-10"]');
  await page.click('[data-testid="v2-gacha-lobby-close"]');
  await page.waitForTimeout(200);

  const memBaseline = (await getSnap(page)).rendererStats!;
  for (let i = 0; i < 6; i += 1) {
    await page.click('[data-v2-action="open-gacha"]');
    await page.waitForSelector('[data-testid="v2-gacha-lobby"]', { state: 'visible' });
    await page.click('[data-v2-action="gacha-pull-1"]');
    await page.waitForSelector('[data-v2-modal="gacha-theater"]', { state: 'visible' });
    await page.click('[data-v2-action="gacha-theater-crank"]');
    await page.waitForTimeout(80);
    await page.click('[data-v2-action="gacha-theater-skip"]');
    await page.waitForSelector('[data-v2-gacha-settlement="ready"]', { state: 'visible' });
    await page.click('[data-v2-action="gacha-theater-close"]');
    await page.waitForTimeout(120);
  }
  const memAfter6 = (await getSnap(page)).rendererStats!;
  const webglLostCount = await page.evaluate(
    () => (window as unknown as { __webglLostCount__?: number }).__webglLostCount__ ?? 0,
  );
  const canvasCountAfter6 = await page.locator('canvas').count();
  const geoDelta = memAfter6.geometries - memBaseline.geometries;
  const texDelta = memAfter6.textures - memBaseline.textures;

  check(
    '6x consecutive 3D Gacha Theater open/close has 0 webglcontextlost, 1 canvas & bounded GPU memory',
    webglLostCount === 0 && canvasCountAfter6 === 1 && geoDelta <= 4 && texDelta <= 12,
    `lost=${webglLostCount}, canvases=${canvasCountAfter6}, geo:${memBaseline.geometries}->${memAfter6.geometries} (Δ${geoDelta}), tex:${memBaseline.textures}->${memAfter6.textures} (Δ${texDelta})`,
  );

  // 6. Wardrobe equip -> immediate 3D standee sync + reload persistence
  const beforeCosmeticSig = (await getSnap(page)).appliedCaptainCosmeticSig;
  await page.click('[data-v2-action="open-wardrobe"]');
  await page.waitForSelector('[data-testid="v2-wardrobe-modal"]', { state: 'visible' });
  await page.click('[data-v2-wardrobe-char="bobo"]');
  // Toggle mount slot (owned mount_diamond_sword is always owned via DEFAULT_OWNED_COSMETIC_IDS)
  await page.click('[data-v2-wardrobe-slot="mount"]');
  await page.click('[data-v2-wardrobe-item="mount_diamond_sword"]');
  await page.click('[data-v2-action="wardrobe-confirm"]');
  await page.waitForTimeout(200);

  const afterEquipSnap = await getSnap(page);
  const hudAvatarVisible = await page.locator('[data-testid="v2-hud-captain-avatar"]').isVisible();
  check(
    'wardrobe equip immediately updates 3D counter standee signature & HUD captain avatar',
    afterEquipSnap.appliedCaptainCosmeticSig !== beforeCosmeticSig &&
      afterEquipSnap.appliedCaptainCosmeticSig.includes('mount:mount_diamond_sword') &&
      hudAvatarVisible,
    `sig=${afterEquipSnap.appliedCaptainCosmeticSig}`,
  );

  // Reload and verify wardrobe outfit persisted on 3D standee
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  const afterReloadSnap = await getSnap(page);
  check(
    'wardrobe cosmetic loadout persists across page reload and syncs 3D standee',
    afterReloadSnap.progress.wardrobe.loadouts.bobo.equipped.mount === 'mount_diamond_sword' &&
      afterReloadSnap.appliedCaptainCosmeticSig.includes('mount:mount_diamond_sword'),
    `sig=${afterReloadSnap.appliedCaptainCosmeticSig}`,
  );

  check('desktop Phase 2B-2 zero console/page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
}

async function runMobilePhase2B2Suite(
  page: Page,
  tag: string,
  vpW: number,
  vpH: number,
  errors: string[],
) {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'qi_hustle_v2_progress_v1',
      JSON.stringify({
        schemaVersion: 2,
        clearedStages: ['stage_1_order'],
        bestScores: { stage_1_order: 2400 },
        bestStars: { stage_1_order: 3 },
        unlockedCaptains: ['bobo', 'danny', 'ahong'],
        unlockedJokers: ['joker_bobo_smile', 'joker_dandan_cheercup'],
        lastLoadout: {
          stageId: 'stage_1_order',
          captainId: 'bobo',
          assistantId: 'danny',
          equippedJokers: ['joker_bobo_smile'],
        },
        devUnlockAll: true,
        gacha: {
          tickets: 10,
          shards: 4,
          pity: { sinceSrPlus: 0, sinceSsr: 0, featuredGuaranteed: false },
          pullCounter: 0,
          claimedFirstClearStages: ['stage_1_order'],
          pullHistory: [],
        },
        wardrobe: {
          ownedCosmeticIds: [
            'headgear_sprout_hood',
            'held_chicken_bento',
            'mount_diamond_sword',
            'pet_lazy_cat',
          ],
          loadouts: {
            bobo: { characterId: 'bobo', equipped: { headgear: 'headgear_sprout_hood' } },
            ahong: { characterId: 'ahong', equipped: { held_prop: 'held_chicken_bento' } },
            dandan: { characterId: 'dandan', equipped: { mount: 'mount_diamond_sword' } },
            mimi: { characterId: 'mimi', equipped: {} },
            danny: { characterId: 'danny', equipped: { pet_follower: 'pet_lazy_cat' } },
          },
        },
      }),
    );
  });

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);

  // 1. Mobile viewports hide 3D gacha machine to preserve board size
  const machineRect = await page.evaluate(() => {
    const dbg = (
      window as unknown as {
        __V2_3D_DEBUG__: { getGachaMachineScreenRect: () => unknown };
      }
    ).__V2_3D_DEBUG__;
    return dbg.getGachaMachineScreenRect();
  });
  check(`${tag} hides 3D shop facade gachaMachineGroup`, machineRect === null);

  // 2. Open Wardrobe via Loadout Drawer and verify PaperDoll & Confirm button zero clipping
  await page.click('[data-v2-action="open-loadout"]');
  await page.waitForSelector('[data-testid="v2-loadout-drawer"]', { state: 'visible' });
  await page.click('[data-v2-action="loadout-open-wardrobe"]');
  await page.waitForSelector('[data-testid="v2-wardrobe-modal"]', { state: 'visible' });

  const dollBox = await page.locator('[data-testid="v2-wardrobe-doll-preview"]').boundingBox();
  const confirmCheck = await verifyBoxInsideViewport(page, '[data-v2-action="wardrobe-confirm"]', vpW, vpH);
  check(
    `${tag} wardrobe PaperDoll not squashed & confirm button inside viewport`,
    Boolean(dollBox && dollBox.height >= 120 && confirmCheck.ok),
    `dollH=${dollBox ? Math.round(dollBox.height) : 0}, ${confirmCheck.detail}`,
  );

  // Jump from Wardrobe -> Gacha Lobby -> 10-pull theater -> verify Skip & Settlement fit cleanly
  await page.click('[data-v2-action="wardrobe-open-gacha"]');
  await page.waitForSelector('[data-testid="v2-gacha-lobby"]', { state: 'visible' });
  const pull10Check = await verifyBoxInsideViewport(page, '[data-v2-action="gacha-pull-10"]', vpW, vpH);
  check(`${tag} gacha lobby 10-pull button inside viewport`, pull10Check.ok, pull10Check.detail);

  await page.click('[data-v2-action="gacha-pull-10"]');
  await page.waitForSelector('[data-v2-modal="gacha-theater"]', { state: 'visible' });
  const skipCheck = await verifyBoxInsideViewport(page, '[data-v2-action="gacha-theater-skip"]', vpW, vpH);
  check(`${tag} 3D gacha theater skip button inside viewport`, skipCheck.ok, skipCheck.detail);

  await page.click('[data-v2-action="gacha-theater-skip"]');
  await page.waitForSelector('[data-v2-gacha-settlement="ready"]', { state: 'visible' });
  const settleCheck = await verifyBoxInsideViewport(page, '[data-v2-gacha-settlement="ready"]', vpW, vpH);
  const closeCheck = await verifyBoxInsideViewport(page, '[data-v2-action="gacha-theater-close"]', vpW, vpH);
  check(
    `${tag} 10-pull settlement panel & close button fit cleanly without overflow`,
    settleCheck.ok && closeCheck.ok,
    `settle=(${settleCheck.detail}) close=(${closeCheck.detail})`,
  );

  await page.click('[data-v2-action="gacha-theater-close"]');
  await page.waitForTimeout(200);
  check(`${tag} zero console/page errors`, errors.length === 0, errors.slice(0, 5).join(' | '));
}

async function main() {
  mkdirSync('qa_output', { recursive: true });
  const t0 = Date.now();
  const vite: ChildProcess = spawn(
    './node_modules/.bin/vite',
    ['preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  vite.stderr?.on('data', (chunk) => {
    const s = String(chunk).trim();
    if (s) log(`vite stderr: ${s}`);
  });

  try {
    await waitForServer(BASE_URL);
    log('vite ready');

    const depsLibDir = '/home/zonesky/.local/lib/playwright-deps/usr/lib/x86_64-linux-gnu';
    const env = { ...process.env };
    if (existsSync(depsLibDir)) {
      env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH ? `${depsLibDir}:${env.LD_LIBRARY_PATH}` : depsLibDir;
    }

    const browser = await chromium.launch({
      headless: true,
      env,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });

    try {
      // 1. Desktop 1280×720
      {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        page.on('pageerror', (e) => errors.push(e.message));
        await runDesktopPhase2B2Suite(page, errors);
        await ctx.close();
      }

      // 2. Mobile Portrait 390×844
      {
        const ctx = await browser.newContext({
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
        });
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        page.on('pageerror', (e) => errors.push(e.message));
        await runMobilePhase2B2Suite(page, 'portrait-390x844', 390, 844, errors);
        await ctx.close();
      }

      // 3. Mobile Short Landscape 844×390
      {
        const ctx = await browser.newContext({
          viewport: { width: 844, height: 390 },
          isMobile: true,
          hasTouch: true,
        });
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        page.on('pageerror', (e) => errors.push(e.message));
        await runMobilePhase2B2Suite(page, 'landscape-844x390', 844, 390, errors);
        await ctx.close();
      }
    } finally {
      await browser.close();
    }
  } finally {
    vite.kill();
  }

  log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s — ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
