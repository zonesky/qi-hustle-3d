/**
 * Fast Playwright E2E for the 3D Gacha Theater (desktop 1280x800 + mobile 390x844).
 * Run: npx tsx tools/test_gacha_theater_e2e.ts
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';

const PORT = 4178;
const BASE_URL = `http://localhost:${PORT}`;
const log = (m: string) => console.log(`[gacha-theater-e2e] ${m}`);

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++;
    log(`PASS ${name}`);
  } else {
    failed++;
    log(`FAIL ${name} ${detail}`);
  }
}

async function waitForServer(url: string, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server did not respond at ${url}`);
}

type Snap = { tokens: unknown; gacha: string; cosmetics: string; save: string | null };

async function snapshot(page: Page): Promise<Snap> {
  return page.evaluate(() => {
    const g = (window as unknown as { __qiGame: { store: { getState: () => Record<string, unknown> } } }).__qiGame;
    const s = g.store.getState();
    const saveKeys = Object.keys(localStorage).sort();
    return {
      tokens: JSON.stringify((s as { gacha?: unknown }).gacha ?? null),
      gacha: JSON.stringify((s as { gacha?: unknown }).gacha ?? null),
      cosmetics: JSON.stringify((s as { ownedCosmetics?: unknown; wardrobe?: unknown }).ownedCosmetics ?? (s as { wardrobe?: unknown }).wardrobe ?? null),
      save: JSON.stringify(saveKeys.map((k) => [k, localStorage.getItem(k)])),
    };
  });
}

async function startPreview(page: Page, preset: string) {
  await page.evaluate((p) => {
    const g = (window as unknown as { __qiGame: { store: { getState: () => { startGachaTheaterPreview: (x: string) => void } } } }).__qiGame;
    g.store.getState().startGachaTheaterPreview(p);
  }, preset);
}

async function theaterActive(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const g = (window as unknown as { __qiGame: { store: { getState: () => { activeGachaTheater: unknown } } } }).__qiGame;
    return g.store.getState().activeGachaTheater != null;
  });
}

async function runViewport(page: Page, tag: string, errors: string[]) {
  await page.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas');
  await page.waitForFunction(() => Boolean((window as unknown as { __qiGame?: unknown }).__qiGame));
  await page.waitForTimeout(600);

  check(`${tag} single canvas`, (await page.locator('canvas').count()) === 1);

  const before = await snapshot(page);

  // Flow A: single SSR preview — verify hold does NOT prematurely launch before release!
  await startPreview(page, 'single_ssr_fakeout');
  await page.waitForSelector('[data-testid="gacha-crank-btn"]', { timeout: 10000 });
  check(`${tag} single canvas during theater`, (await page.locator('canvas').count()) === 1);
  await page.waitForTimeout(350);
  await page.screenshot({ path: `qa_output/gacha_theater_${tag}_idle.png` });

  // Tactile drag-and-release test: press down + drag down -> MUST remain charging until mouse up!
  const crankBox = await page.locator('[data-testid="gacha-crank-btn"]').boundingBox();
  check(`${tag} crank lever box valid`, Boolean(crankBox && crankBox.height >= 48));
  if (crankBox) {
    const cx = crankBox.x + crankBox.width / 2;
    const cy = crankBox.y + crankBox.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy + 85, { steps: 6 });
    await page.waitForTimeout(420);
    const stillCharging = await page.locator('[data-testid="gacha-crank-btn"]').isVisible();
    check(`${tag} does NOT launch before pointerup release`, stillCharging);
    await page.screenshot({ path: `qa_output/gacha_theater_${tag}_charging.png` });
    await page.mouse.up();
  } else {
    await page.click('[data-testid="gacha-crank-btn"]');
  }

  // Verify crank launches cleanly after release -> capture Act 1C bird's-eye dive & Act 2B underwater lakebed brew!
  await page.waitForSelector('[data-testid="gacha-crank-btn"]', { state: 'detached', timeout: 4000 });
  await page.waitForTimeout(2050);
  await page.screenshot({ path: `qa_output/gacha_theater_${tag}_act1c_dive.png` });
  await page.waitForTimeout(1650);
  await page.screenshot({ path: `qa_output/gacha_theater_${tag}_act2b_submerge.png` });
  await page.click('[data-testid="gacha-skip-anim"]');
  await page.waitForSelector('[data-testid="gacha-result-overlay"]', { timeout: 10000 });
  check(`${tag} 1x settled card-0`, (await page.locator('[data-testid="gacha-result-card-0"]').count()) >= 1);
  const pullAgainBtn = page.locator('[data-testid="gacha-pull-again"]');
  const pullAgainBox = await pullAgainBtn.boundingBox();
  check(
    `${tag} pull-again button visible & touch-safe (>=48px)`,
    Boolean(pullAgainBox && pullAgainBox.height >= 48 && (await pullAgainBtn.isEnabled())),
  );
  await page.screenshot({ path: `qa_output/gacha_theater_${tag}_single_result.png` });

  // Click "再抽一次" directly from reveal screen -> must seamlessly restart theater without leaving!
  await pullAgainBtn.click();
  await page.waitForSelector('[data-testid="gacha-crank-btn"]', { timeout: 10000 });
  check(`${tag} pull-again seamlessly restarts theater`, await page.locator('[data-testid="gacha-crank-btn"]').isVisible());
  await page.click('[data-testid="gacha-skip-anim"]');
  await page.waitForSelector('[data-testid="gacha-result-overlay"]', { timeout: 10000 });
  await page.click('[data-testid="gacha-result-close"]');
  await page.waitForTimeout(400);
  check(`${tag} close restores diorama`, !(await theaterActive(page)) && (await page.locator('canvas').count()) === 1);

  // Flow B: 10x previews — capture full multi-act cinema shots on ten_ssr_double + verify flip-all
  for (const preset of ['ten_ssr_double', 'ten_sr', 'ten_common']) {
    await startPreview(page, preset);
    await page.waitForSelector('[data-testid="gacha-crank-btn"]', { timeout: 10000 });
    await page.click('[data-testid="gacha-crank-btn"]');
    if (preset === 'ten_ssr_double' && tag === 'desktop') {
      // Wait for 0.72s auto wind-up + Act 1 sky + Act 2 pond pillars (~4.2s)
      await page.waitForTimeout(4300);
      await page.screenshot({ path: `qa_output/gacha_theater_${tag}_act2_pond.png` });
      // Wait into Act 3 SSR Fakeout Cut-In (~5.8s total from click)
      await page.waitForTimeout(1600);
      await page.screenshot({ path: `qa_output/gacha_theater_${tag}_act3_cutin.png` });
      // Wait past 0.18s Hitstop into Golden Supernova Smash (~7.3s total)
      await page.waitForTimeout(1650);
      await page.screenshot({ path: `qa_output/gacha_theater_${tag}_act3_smash.png` });
    } else if (preset === 'ten_ssr_double') {
      await page.waitForTimeout(4200);
      await page.screenshot({ path: `qa_output/gacha_theater_${tag}_act2_pond.png` });
    }
    const skipBtn = page.locator('[data-testid="gacha-skip-anim"]');
    if ((await skipBtn.count()) > 0 && (await skipBtn.isVisible())) {
      await skipBtn.click();
    }
    await page.waitForSelector('[data-testid="gacha-result-grid"]', { timeout: 10000 });
    await page.waitForTimeout(450);

    // Verify Diegetic 3D Floating Item Reveal (ZERO opaque popout modal box!)
    const floatingCheck = await page.evaluate(() => {
      const overlay = document.querySelector('[data-testid="gacha-result-overlay"]') as HTMLElement | null;
      const card0 = document.querySelector('[data-testid="gacha-result-card-0"]') as HTMLElement | null;
      const rect = card0?.getBoundingClientRect();
      const bg = overlay ? getComputedStyle(overlay).backgroundColor : '';
      return {
        overlayTransparent: bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent',
        width: rect?.width ?? 0,
        height: rect?.height ?? 0,
        inViewport: Boolean(rect && rect.left >= -40 && rect.top >= -40 && rect.right <= window.innerWidth + 40 && rect.bottom <= window.innerHeight + 40),
      };
    });
    check(
      `${tag} ${preset} diegetic 3D floating reveal (no popout box)`,
      floatingCheck.overlayTransparent && floatingCheck.width >= 70 && floatingCheck.height >= 70 && floatingCheck.inViewport,
      JSON.stringify(floatingCheck),
    );

    // Click floating item 0 to verify interactive spotlight focus works
    await page.click('[data-testid="gacha-result-card-0"]');
    await page.waitForTimeout(180);

    let cards = 0;
    for (let i = 0; i < 10; i++) {
      if ((await page.locator(`[data-testid="gacha-result-card-${i}"]`).count()) > 0) cards++;
    }
    check(`${tag} ${preset} 10 floating items`, cards === 10, `got ${cards}`);
    if (preset === 'ten_ssr_double') {
      await page.screenshot({ path: `qa_output/gacha_theater_${tag}_ten_grid.png` });
    }
    await page.click('[data-testid="gacha-result-close"]');
    await page.waitForTimeout(300);
    check(`${tag} ${preset} closed`, !(await theaterActive(page)));
  }

  const after = await snapshot(page);
  check(`${tag} lossless gacha state`, before.gacha === after.gacha);
  check(`${tag} lossless cosmetics`, before.cosmetics === after.cosmetics);
  check(`${tag} lossless save`, before.save === after.save);
  check(`${tag} zero console/page errors`, errors.length === 0, errors.slice(0, 5).join(' | '));
  await page.screenshot({ path: `qa_output/gacha_theater_${tag}_restored.png` });
}

async function main() {
  mkdirSync('qa_output', { recursive: true });
  const t0 = Date.now();
  const vite: ChildProcess = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--bypass-lock'], {
    stdio: 'ignore',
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
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
    });
    try {
      for (const vp of [
        { tag: 'desktop', width: 1280, height: 800, mobile: false },
        { tag: 'mobile', width: 390, height: 844, mobile: true },
      ]) {
        const ctx = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: 1,
          isMobile: vp.mobile,
          hasTouch: vp.mobile,
        });
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        page.on('pageerror', (e) => errors.push(e.message));
        log(`${vp.tag} start`);
        await runViewport(page, vp.tag, errors);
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

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
