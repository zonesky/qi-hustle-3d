import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 4177;
const BASE_URL = `http://localhost:${PORT}`;

async function waitForServer(url: string, timeoutMs = 15000): Promise<void> {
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
  throw new Error(`Server did not respond at ${url} within ${timeoutMs}ms`);
}

async function main() {
  mkdirSync('qa_output', { recursive: true });

  const viteProc: ChildProcess = spawn(
    'npx',
    ['vite', '--port', String(PORT), '--strictPort', '--bypass-lock'],
    {
      stdio: 'ignore',
      detached: false,
    }
  );

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  try {
    await waitForServer(BASE_URL);

    const depsLibDir = '/home/zonesky/.local/lib/playwright-deps/usr/lib/x86_64-linux-gnu';
    const launchEnv = { ...process.env };
    if (existsSync(depsLibDir)) {
      launchEnv.LD_LIBRARY_PATH = launchEnv.LD_LIBRARY_PATH
        ? `${depsLibDir}:${launchEnv.LD_LIBRARY_PATH}`
        : depsLibDir;
    }

    const browser = await chromium.launch({
      headless: true,
      env: launchEnv,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });

    try {
      // 1. Desktop 1920x1080 @1x
      const desktopCtx = await browser.newContext({
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1,
      });
      const page = await desktopCtx.newPage();
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(`[desktop] ${msg.text()}`);
        }
      });
      page.on('pageerror', (err) => {
        pageErrors.push(`[desktop] ${err.message}`);
      });

      // Check Title Shutter -> Dialogue -> Starter Select
      await page.goto(`${BASE_URL}/?debug=1`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="title-open-btn"]');
      await page.click('[data-testid="title-open-btn"]');
      await page.goto(`${BASE_URL}/?debug=1&jump=starter_select`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="starter-starter_boba_king"]');
      await page.click('[data-testid="starter-starter_boba_king"]');

      // Boot directly into playable Day 1 board via ?debug=1&jump=day_1
      await page.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
      await page.waitForSelector('canvas');
      await page.waitForTimeout(900);

      const desktopLayout = await page.evaluate(() => {
        const canvas = document.querySelector('canvas');
        const rect = canvas?.getBoundingClientRect();
        const orderBubbles = document.querySelectorAll('[data-testid^="order-bubble-"]').length;
        return {
          canvasWidth: rect?.width ?? 0,
          canvasHeight: rect?.height ?? 0,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          orderBubbles,
          phase: (window as unknown as { __qiGame?: { store: { getState: () => { phase: string; day: number } } } }).__qiGame?.store.getState().phase,
          day: (window as unknown as { __qiGame?: { store: { getState: () => { day: number } } } }).__qiGame?.store.getState().day,
        };
      });

      // Test spawning & merging via store + visual sync
      const gameplayResult = await page.evaluate(() => {
        const g = (window as unknown as {
          __qiGame: {
            store: {
              getState: () => {
                stepsLeft: number;
                board: Array<Array<{ row: number; col: number; itemId: string | null }>>;
                tapCell: (r: number, c: number) => void;
                dropItem: (fr: number, fc: number, tr: number, tc: number) => void;
              };
            };
          };
        }).__qiGame;
        const stBefore = g.store.getState();
        const stepsBefore = stBefore.stepsLeft;
        // Find spawner_tea and tap it
        let spawnerCoord: { row: number; col: number } | null = null;
        for (const row of stBefore.board) {
          for (const cell of row) {
            if (cell.itemId === 'spawner_tea') {
              spawnerCoord = { row: cell.row, col: cell.col };
            }
          }
        }
        if (spawnerCoord) {
          stBefore.tapCell(spawnerCoord.row, spawnerCoord.col);
          stBefore.tapCell(spawnerCoord.row, spawnerCoord.col);
        }
        const stAfterTap = g.store.getState();
        // Find two matching tea_1 items to merge
        const tea1s: Array<{ row: number; col: number }> = [];
        for (const row of stAfterTap.board) {
          for (const cell of row) {
            if (cell.itemId === 'tea_1') {
              tea1s.push({ row: cell.row, col: cell.col });
            }
          }
        }
        if (tea1s.length >= 2) {
          stAfterTap.dropItem(tea1s[0].row, tea1s[0].col, tea1s[1].row, tea1s[1].col);
        }
        const stAfterMerge = g.store.getState();
        return {
          spawnerFound: Boolean(spawnerCoord),
          stepsBefore,
          stepsAfterTap: stAfterTap.stepsLeft,
          tea1CountBeforeMerge: tea1s.length,
          stageScoreAfterMerge: stAfterMerge.stageScore,
        };
      });

      await page.waitForTimeout(450);
      await page.screenshot({ path: 'qa_output/desktop_1080p.png' });

      // Spawn two items and capture MID-DRAG preview over a mergeable target cell
      const dragCoords = await page.evaluate(() => {
        const w = window as unknown as {
          __qiGame: {
            store: {
              getState: () => {
                board: Array<Array<{ row: number; col: number; itemId: string | null; isLocked: boolean; obstacle: string; terrain: string }>>;
                tapCell: (r: number, c: number) => void;
              };
            };
          };
          __qiAnchors?: { cells: Record<string, { x: number; y: number; visible: boolean }> };
        };
        const st = w.__qiGame.store.getState();
        let spawnerCoord: { row: number; col: number } | null = null;
        for (const row of st.board) {
          for (const cell of row) {
            if (cell.itemId === 'spawner_tea') {
              spawnerCoord = { row: cell.row, col: cell.col };
            }
          }
        }
        if (spawnerCoord) {
          st.tapCell(spawnerCoord.row, spawnerCoord.col);
          st.tapCell(spawnerCoord.row, spawnerCoord.col);
          st.tapCell(spawnerCoord.row, spawnerCoord.col);
        }
        const st2 = w.__qiGame.store.getState();
        const movableByItem = new Map<string, Array<{ row: number; col: number }>>();
        let emptyTarget: { row: number; col: number } | null = null;
        for (const row of st2.board) {
          for (const cell of row) {
            if (cell.terrain === 'VOID' || cell.isLocked || cell.obstacle !== 'NONE') continue;
            if (!cell.itemId && !emptyTarget) {
              emptyTarget = { row: cell.row, col: cell.col };
            } else if (cell.itemId && !cell.itemId.startsWith('spawner_')) {
              const list = movableByItem.get(cell.itemId) ?? [];
              list.push({ row: cell.row, col: cell.col });
              movableByItem.set(cell.itemId, list);
            }
          }
        }
        let from: { row: number; col: number } | null = null;
        let to: { row: number; col: number } | null = null;
        for (const list of movableByItem.values()) {
          if (list.length >= 2) {
            from = list[0];
            to = list[1];
            break;
          }
        }
        if (!from) {
          const firstList = movableByItem.values().next().value;
          if (firstList && firstList.length > 0 && emptyTarget) {
            from = firstList[0];
            to = emptyTarget;
          }
        }
        const anchors = w.__qiAnchors?.cells ?? {};
        return {
          from: from ? anchors[`${from.row},${from.col}`] ?? null : null,
          to: to ? anchors[`${to.row},${to.col}`] ?? null : null,
        };
      });

      await page.waitForTimeout(300);
      if (dragCoords.from && dragCoords.to) {
        await page.mouse.move(dragCoords.from.x, dragCoords.from.y);
        await page.mouse.down();
        await page.mouse.move(dragCoords.to.x, dragCoords.to.y, { steps: 12 });
        await page.waitForTimeout(250);
        await page.screenshot({ path: 'qa_output/desktop_drag_preview.png' });
        await page.mouse.up();
      } else {
        await page.screenshot({ path: 'qa_output/desktop_drag_preview.png' });
      }

      // Check Shop & Stage Settle Win
      await page.goto(`${BASE_URL}/?debug=1&jump=shop`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="shop-modal"]');

      await page.goto(`${BASE_URL}/?debug=1&jump=stage_settle_win`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="stage-settle-modal"]');

      await desktopCtx.close();

      // 2. Mobile 390x844 @2x
      const mobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const mPage = await mobileCtx.newPage();
      mPage.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(`[mobile] ${msg.text()}`);
        }
      });
      mPage.on('pageerror', (err) => {
        pageErrors.push(`[mobile] ${err.message}`);
      });

      await mPage.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
      await mPage.waitForSelector('canvas');
      await mPage.waitForTimeout(900);

      const mobileLayout = await mPage.evaluate(() => {
        const canvas = document.querySelector('canvas');
        const rect = canvas?.getBoundingClientRect();
        const orderBubbles = document.querySelectorAll('[data-testid^="order-bubble-"]').length;
        return {
          canvasWidth: rect?.width ?? 0,
          canvasHeight: rect?.height ?? 0,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          orderBubbles,
        };
      });

      await mPage.screenshot({ path: 'qa_output/mobile_gameplay.png' });
      await mobileCtx.close();

      const report = {
        consoleErrors,
        pageErrors,
        desktopLayout,
        mobileLayout,
        gameplayResult,
      };
      console.log(JSON.stringify(report, null, 2));

      if (
        consoleErrors.length > 0 ||
        pageErrors.length > 0 ||
        desktopLayout.canvasWidth !== 1920 ||
        desktopLayout.canvasHeight !== 1080 ||
        mobileLayout.canvasWidth !== 390 ||
        mobileLayout.canvasHeight !== 844 ||
        mobileLayout.scrollWidth > mobileLayout.clientWidth ||
        desktopLayout.orderBubbles < 1 ||
        mobileLayout.orderBubbles < 1
      ) {
        process.exitCode = 1;
      }
    } finally {
      await browser.close();
    }
  } finally {
    viteProc.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
