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

  // Flow A: single SSR preview — idle -> crank -> SKIP -> settled grid -> close
  await startPreview(page, 'single_ssr_fakeout');
  await page.waitForSelector('[data-testid="gacha-crank-btn"]', { timeout: 10000 });
  check(`${tag} single canvas during theater`, (await page.locator('canvas').count()) === 1);
  await page.screenshot({ path: `qa_output/gacha_theater_${tag}_idle.png` });
  await page.click('[data-testid="gacha-crank-btn"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `qa_output/gacha_theater_${tag}_running.png` });
  await page.click('[data-testid="gacha-skip-anim"]');
  await page.waitForSelector('[data-testid="gacha-result-overlay"]', { timeout: 10000 });
  check(`${tag} 1x settled card-0`, (await page.locator('[data-testid="gacha-result-card-0"]').count()) >= 1);
  await page.screenshot({ path: `qa_output/gacha_theater_${tag}_single_result.png` });
  await page.click('[data-testid="gacha-result-close"]');
  await page.waitForTimeout(400);
  check(`${tag} close restores diorama`, !(await theaterActive(page)) && (await page.locator('canvas').count()) === 1);

  // Flow B: 10x previews — crank -> SKIP -> flip-all -> 10 cards -> close
  for (const preset of ['ten_ssr_double', 'ten_sr', 'ten_common']) {
    await startPreview(page, preset);
    await page.waitForSelector('[data-testid="gacha-crank-btn"]', { timeout: 10000 });
    await page.click('[data-testid="gacha-crank-btn"]');
    if (preset === 'ten_ssr_double') {
      await page.waitForTimeout(2200);
      await page.screenshot({ path: `qa_output/gacha_theater_${tag}_fountain.png` });
    }
    await page.click('[data-testid="gacha-skip-anim"]');
    await page.waitForSelector('[data-testid="gacha-result-grid"]', { timeout: 10000 });
    const flipAll = page.locator('[data-testid="gacha-flip-all"]');
    // Let the settled-state effect commit before deciding whether flip-all is needed
    await page.waitForTimeout(150);
    if ((await flipAll.count()) > 0 && (await flipAll.isVisible())) {
      await flipAll.click();
      await page.waitForSelector('[data-testid="gacha-flip-all"]', { state: 'detached', timeout: 3000 });
    }
    await page.waitForTimeout(450);
    // SwiftShader can lag CSS transitions; allow up to 2s for the flip to finish
    await page
      .waitForFunction(
        () => {
          const inner = document.querySelector(
            '[data-testid="gacha-result-card-0"] .gacha-flip-inner',
          ) as HTMLElement | null;
          return Boolean(inner && new DOMMatrix(getComputedStyle(inner).transform).m11 < -0.99);
        },
        undefined,
        { timeout: 2000 },
      )
      .catch(() => undefined);
    const front = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="gacha-result-card-0"]') as HTMLElement | null;
      const inner = card?.querySelector('.gacha-flip-inner') as HTMLElement | null;
      const img = card?.querySelector('.gacha-flip-front img') as HTMLImageElement | null;
      const m = inner ? new DOMMatrix(getComputedStyle(inner).transform) : null;
      return {
        height: card?.getBoundingClientRect().height ?? 0,
        innerHeight: inner?.getBoundingClientRect().height ?? 0,
        flipped: Boolean(m && m.m11 < -0.99),
        imgLoaded: Boolean(img && img.complete && img.naturalWidth > 0),
      };
    });
    check(
      `${tag} ${preset} card-0 front rendered`,
      front.height >= 70 && front.innerHeight >= 70 && front.flipped && front.imgLoaded,
      JSON.stringify(front),
    );
    let cards = 0;
    for (let i = 0; i < 10; i++) {
      if ((await page.locator(`[data-testid="gacha-result-card-${i}"]`).count()) > 0) cards++;
    }
    check(`${tag} ${preset} 10 cards`, cards === 10, `got ${cards}`);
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
