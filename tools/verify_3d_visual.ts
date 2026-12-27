import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 4177;
const BASE_URL = `http://localhost:${PORT}`;
const STAGE_T0 = Date.now();
const stage = (name: string) =>
  console.log(`[verify_3d_visual +${((Date.now() - STAGE_T0) / 1000).toFixed(1)}s] ${name}`);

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
      stage('desktop 1920x1080 title/season/license');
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

      // Check Title Shutter -> Season Band Select (3 wooden plaques + lock notice + recommended stamp) -> 2nd confirm -> License Select
      await page.goto(`${BASE_URL}/?debug=1`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="title-open-btn"]');
      await page.click('[data-testid="title-open-btn"]');
      await page.waitForSelector('[data-testid="season-select-modal"]');
      await page.waitForSelector('[data-testid="band-card-novice"]');
      await page.waitForSelector('[data-testid="band-card-normal"]');
      await page.waitForSelector('[data-testid="band-card-expert"]');
      await page.waitForTimeout(350);
      await page.screenshot({ path: 'qa_output/season_select_desktop.png' });

      // Click Normal wooden plaque -> secondary confirm dialog -> confirm lock -> License Select modal
      await page.click('[data-testid="band-card-normal"]');
      await page.waitForSelector('[data-testid="season-confirm-dialog"]');
      await page.click('[data-testid="season-confirm-btn"]');
      await page.waitForSelector('[data-testid="license-select-modal"]');
      await page.waitForSelector('[data-testid="license-card-license_shaker"]');
      await page.waitForSelector('[data-testid="license-card-license_blackmarket"]');
      await page.waitForSelector('[data-testid="license-card-license_emptytable"]');
      await page.waitForTimeout(350);
      await page.screenshot({ path: 'qa_output/license_select_desktop.png' });

      const desktopLicenseCheck = await page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('[data-testid^="license-card-"]'));
        const axes = new Set(cards.map((el) => el.getAttribute('data-axis')));
        return {
          cardCount: cards.length,
          distinctAxes: axes.size,
          hasSaveBeforePick: Boolean(window.localStorage.getItem('qi_hustle_active_run_v1')),
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        };
      });

      // Verify free reroll works once and disables button
      await page.click('[data-testid="license-reroll-btn"]');
      await page.waitForTimeout(150);
      const rerollDisabledAfterOnce = await page
        .locator('[data-testid="license-reroll-btn"]')
        .isDisabled();
      await page.locator('[data-testid^="license-card-"]').first().click();
      await page.waitForTimeout(250);

      // Capture Desktop Season Summary Ledger modal (§8)
      await page.goto(`${BASE_URL}/?debug=1&jump=season_summary`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="season-summary-modal"]');
      await page.waitForTimeout(350);
      await page.screenshot({ path: 'qa_output/season_summary_desktop.png' });

      stage('desktop day_1 board');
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
        // Tap spawner until at least one mergeable pair of tea_1 or tea_2 exists
        let pairToMerge: [{ row: number; col: number }, { row: number; col: number }] | null = null;
        if (spawnerCoord) {
          for (let attempt = 0; attempt < 6; attempt++) {
            const cur = g.store.getState();
            cur.tapCell(spawnerCoord.row, spawnerCoord.col);
            const after = g.store.getState();
            const byId = new Map<string, Array<{ row: number; col: number }>>();
            for (const row of after.board) {
              for (const cell of row) {
                if (
                  cell.obstacle === 'NONE' &&
                  !cell.isLocked &&
                  (cell.itemId === 'tea_1' || cell.itemId === 'tea_2')
                ) {
                  const list = byId.get(cell.itemId) ?? [];
                  list.push({ row: cell.row, col: cell.col });
                  byId.set(cell.itemId, list);
                }
              }
            }
            for (const list of byId.values()) {
              if (list.length >= 2) {
                pairToMerge = [list[0], list[1]];
                break;
              }
            }
            if (pairToMerge) break;
          }
        }
        const stAfterTap = g.store.getState();
        if (pairToMerge) {
          stAfterTap.dropItem(
            pairToMerge[0].row,
            pairToMerge[0].col,
            pairToMerge[1].row,
            pairToMerge[1].col
          );
        }
        const stAfterMerge = g.store.getState();
        return {
          spawnerFound: Boolean(spawnerCoord),
          stepsBefore,
          stepsAfterTap: stAfterTap.stepsLeft,
          mergedPairFound: Boolean(pairToMerge),
          stageScoreAfterMerge: stAfterMerge.stageScore,
        };
      });

      await page.waitForTimeout(350);
      const mergePopupVisibleInitially = await page
        .locator('[data-testid="merge-score-popup"]')
        .isVisible();
      await page.screenshot({ path: 'qa_output/desktop_1080p.png' });
      await page.waitForTimeout(1250);
      const mergePopupDismissed = !(await page
        .locator('[data-testid="merge-score-popup"]')
        .isVisible());

      // Verify a subsequent non-merge drag/cancel (IDLE -> DRAGGING -> IDLE) does NOT resurrect the dismissed popup
      await page.evaluate(() => {
        const g = (window as unknown as {
          __qiGame: {
            store: {
              getState: () => {
                startDragging: () => void;
                endDragging: () => void;
              };
            };
          };
        }).__qiGame;
        g.store.getState().startDragging();
        g.store.getState().endDragging();
      });
      await page.waitForTimeout(200);
      const mergePopupNotResurrected = !(await page
        .locator('[data-testid="merge-score-popup"]')
        .isVisible());

      stage('desktop ice countdown');
      // Ice countdown & <=3 warning visual QA on Desktop (1920x1080)
      await page.evaluate(() => {
        const g = (window as unknown as {
          __qiGame: {
            jumpDay: (day: number) => void;
            store: {
              getState: () => {
                debugSetObstacle: (r: number, c: number, obs: string, cd?: number) => void;
              };
              setState: (patch: Record<string, unknown>) => void;
            };
          };
        }).__qiGame;
        g.jumpDay(3);
        g.store.setState({ activeDayGuideDay: null, activeEpisode: null, phase: 'IDLE' });
        // Day 3 (layout_scorched_rain) has ICE at (2,2) and (2,3); add a third ICE so 8, 3, 1 are all visible
        g.store.getState().debugSetObstacle(2, 2, 'ICE', 8);
        g.store.getState().debugSetObstacle(2, 3, 'ICE', 3);
        g.store.getState().debugSetObstacle(1, 3, 'ICE', 1);
      });
      await page.waitForTimeout(450);
      const desktopIceCheck = await page.evaluate(() => {
        const tags = Array.from(document.querySelectorAll('[data-testid^="ice-countdown-tag-"]'));
        const anchors = (window as unknown as {
          __qiAnchors?: { cells: Record<string, { x: number; y: number; visible: boolean }> };
        }).__qiAnchors;
        let minFontPx = 999;
        let hasPureBlack = false;
        let noAdjacentCenterOverlap = true;
        let warningCount = 0;
        let normalCount = 0;
        for (const tag of tags) {
          const id = tag.getAttribute('data-testid') ?? '';
          const m = id.match(/ice-countdown-tag-(\d+)-(\d+)/);
          const span = tag.querySelector('span');
          const cs = span ? getComputedStyle(span) : getComputedStyle(tag);
          const fs = parseFloat(cs.fontSize || '0');
          if (fs < minFontPx) minFontPx = fs;
          if (cs.color === 'rgb(0, 0, 0)' || cs.borderColor === 'rgb(0, 0, 0)') {
            hasPureBlack = true;
          }
          if (tag.getAttribute('data-warning') === 'true') warningCount++;
          else normalCount++;
          if (m && anchors?.cells) {
            const r = Number(m[1]);
            const c = Number(m[2]);
            const rect = tag.getBoundingClientRect();
            const neighbors = [
              `${r - 1},${c}`,
              `${r + 1},${c}`,
              `${r},${c - 1}`,
              `${r},${c + 1}`,
            ];
            for (const nKey of neighbors) {
              const nPos = anchors.cells[nKey];
              if (
                nPos?.visible &&
                nPos.x >= rect.left &&
                nPos.x <= rect.right &&
                nPos.y >= rect.top &&
                nPos.y <= rect.bottom
              ) {
                noAdjacentCenterOverlap = false;
              }
            }
          }
        }
        return {
          tagCount: tags.length,
          normalCount,
          warningCount,
          minFontPx,
          hasPureBlack,
          noAdjacentCenterOverlap,
        };
      });
      await page.screenshot({ path: 'qa_output/ice_countdown_desktop.png' });

      stage('desktop drag previews');
      // Spawn items and capture:
      // (a) MID-DRAG reachable multi-tile path preview -> qa_output/desktop_drag_path.png
      // (b) MID-DRAG blocked target preview -> qa_output/desktop_drag_blocked.png
      const dragScenarios = await page.evaluate(() => {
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

        type CellLite = { row: number; col: number; itemId: string | null; isLocked: boolean; obstacle: string; terrain: string };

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
          for (let i = 0; i < 6; i++) {
            st.tapCell(spawnerCoord.row, spawnerCoord.col);
          }
        }

        const st2 = w.__qiGame.store.getState();
        const movables: CellLite[] = [];
        const validTargets: CellLite[] = [];
        for (const row of st2.board) {
          for (const cell of row) {
            if (cell.terrain === 'VOID' || cell.isLocked || cell.obstacle !== 'NONE') continue;
            validTargets.push(cell);
            if (cell.itemId && !cell.itemId.startsWith('spawner_')) {
              movables.push(cell);
            }
          }
        }

        let reachPair: { from: CellLite; to: CellLite } | null = null;
        let blockedPair: { from: CellLite; to: CellLite } | null = null;

        const rows = st2.board.length;
        const cols = st2.board[0]?.length ?? 0;
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

        for (const src of movables) {
          // BFS reachability from src
          const vis = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
          const q: Array<[number, number]> = [[src.row, src.col]];
          vis[src.row][src.col] = true;
          const reachableSet = new Set<string>();
          while (q.length > 0) {
            const [r, c] = q.shift()!;
            for (const [dr, dc] of dirs) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || vis[nr][nc]) continue;
              const ncCell = st2.board[nr][nc];
              if (ncCell.terrain !== 'VOID' && !ncCell.isLocked && ncCell.obstacle === 'NONE') {
                reachableSet.add(`${nr},${nc}`);
                if (ncCell.itemId === null) {
                  vis[nr][nc] = true;
                  q.push([nr, nc]);
                }
              }
            }
          }

          for (const dst of validTargets) {
            if (src.row === dst.row && src.col === dst.col) continue;
            const dist = Math.abs(src.row - dst.row) + Math.abs(src.col - dst.col);
            const reachable = reachableSet.has(`${dst.row},${dst.col}`);
            if (reachable && dist >= 2) {
              if (!reachPair || dst.itemId === src.itemId) {
                reachPair = { from: src, to: dst };
              }
            } else if (!reachable && !blockedPair && dist >= 2) {
              blockedPair = { from: src, to: dst };
            }
          }
        }

        // Fallback for blocked pair: any locked/obstacle cell
        if (!blockedPair && movables.length > 0) {
          for (const row of st2.board) {
            for (const cell of row) {
              if (cell.terrain !== 'VOID' && (cell.isLocked || cell.obstacle !== 'NONE')) {
                blockedPair = { from: movables[0], to: cell };
                break;
              }
            }
            if (blockedPair) break;
          }
        }

        const anchors = w.__qiAnchors?.cells ?? {};
        return {
          reachable: reachPair
            ? {
                from: anchors[`${reachPair.from.row},${reachPair.from.col}`] ?? null,
                to: anchors[`${reachPair.to.row},${reachPair.to.col}`] ?? null,
              }
            : null,
          blocked: blockedPair
            ? {
                from: anchors[`${blockedPair.from.row},${blockedPair.from.col}`] ?? null,
                to: anchors[`${blockedPair.to.row},${blockedPair.to.col}`] ?? null,
              }
            : null,
        };
      });

      await page.waitForTimeout(300);
      if (dragScenarios.reachable?.from && dragScenarios.reachable?.to) {
        await page.mouse.move(dragScenarios.reachable.from.x, dragScenarios.reachable.from.y);
        await page.mouse.down();
        await page.mouse.move(dragScenarios.reachable.to.x, dragScenarios.reachable.to.y, { steps: 12 });
        await page.waitForTimeout(250);
        await page.screenshot({ path: 'qa_output/desktop_drag_path.png' });
        await page.mouse.up();
      } else {
        await page.screenshot({ path: 'qa_output/desktop_drag_path.png' });
      }

      await page.waitForTimeout(200);
      let blockedPillVisible = false;
      if (dragScenarios.blocked?.from && dragScenarios.blocked?.to) {
        await page.mouse.move(dragScenarios.blocked.from.x, dragScenarios.blocked.from.y);
        await page.mouse.down();
        await page.mouse.move(dragScenarios.blocked.to.x, dragScenarios.blocked.to.y, { steps: 12 });
        await page.waitForTimeout(250);
        blockedPillVisible = await page.locator('[data-testid="blocked-corridor-pill"]').isVisible();
        await page.screenshot({ path: 'qa_output/desktop_drag_blocked.png' });
        await page.mouse.up();
      } else {
        await page.screenshot({ path: 'qa_output/desktop_drag_blocked.png' });
      }

      // Deterministic desktop merge-preview mid-drag capture -> qa_output/desktop_drag_merge.png
      const mergeDragCoords = await page.evaluate(() => {
        const w = window as unknown as {
          __qiGame: {
            store: {
              getState: () => {
                board: Array<Array<{ row: number; col: number; itemId: string | null; isLocked: boolean; obstacle: string; terrain: string }>>;
              };
              setState: (patch: Record<string, unknown>) => void;
            };
          };
          __qiAnchors?: { cells: Record<string, { x: number; y: number; visible: boolean }> };
        };
        const st = w.__qiGame.store.getState();
        const nextBoard = st.board.map((row) => row.map((c) => ({ ...c })));
        // Place two matching tea_2 items with clear corridor (row 3, col 1 -> row 3, col 4)
        for (const col of [1, 2, 3, 4]) {
          if (nextBoard[3]?.[col] && nextBoard[3][col].terrain !== 'VOID') {
            nextBoard[3][col].obstacle = 'NONE';
            nextBoard[3][col].isLocked = false;
            nextBoard[3][col].itemId = col === 1 || col === 4 ? 'tea_2' : null;
          }
        }
        w.__qiGame.store.setState({ board: nextBoard });
        const anchors = w.__qiAnchors?.cells ?? {};
        return {
          from: anchors['3,1'] ?? null,
          to: anchors['3,4'] ?? null,
        };
      });
      await page.waitForTimeout(350);
      if (mergeDragCoords.from && mergeDragCoords.to) {
        await page.mouse.move(mergeDragCoords.from.x, mergeDragCoords.from.y);
        await page.mouse.down();
        await page.mouse.move(mergeDragCoords.to.x, mergeDragCoords.to.y, { steps: 14 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: 'qa_output/desktop_drag_merge.png' });
        await page.mouse.up();
      }

      stage('desktop bounty errand');
      // Bounty Errand Wooden Plaque + Order Delivery Preview QA on Desktop (1920x1080)
      await page.evaluate(() => {
        const g = (window as unknown as {
          __qiGame: {
            jumpDay: (day: number) => void;
            store: {
              getState: () => {
                board: Array<Array<{ row: number; col: number; itemId: string | null; obstacle: string; isLocked: boolean; toppings?: string[] }>>;
                orders: Array<{ id: string; slotType: string; customerId: string; customerName: string; requirements: Array<{ itemId: string; count: number }>; bonusChips: number; fulfilled: boolean; rushStepsLeft?: number; rushMult?: number; preferredTopping?: string; errand?: Record<string, unknown> }>;
                setSelectedOrderId: (id: string | null) => void;
              };
              setState: (patch: Record<string, unknown>) => void;
            };
          };
        }).__qiGame;
        g.jumpDay(2);
        const s = g.store.getState();
        const nextBoard = s.board.map((row) => row.map((c) => ({ ...c })));
        nextBoard[2][1].itemId = 'tea_2';
        nextBoard[2][1].obstacle = 'NONE';
        nextBoard[2][1].isLocked = false;
        nextBoard[2][1].toppings = ['boba'];
        nextBoard[2][2].itemId = 'tea_2';
        nextBoard[2][2].obstacle = 'NONE';
        nextBoard[2][2].isLocked = false;
        const nextOrders = s.orders.map((o) => {
          if (o.slotType === 'quick') {
            return {
              ...o,
              id: 'order_qa_preview_quick',
              requirements: [{ itemId: 'tea_2', count: 1 }],
              rushStepsLeft: 4,
              rushMult: 1.5,
              preferredTopping: 'boba',
            };
          }
          if (o.slotType === 'bounty') {
            return {
              ...o,
              id: 'errand_qa_bounty_no_recycle',
              requirements: [],
              bonusChips: 0,
              errand: {
                kind: 'no_recycle',
                title: '惜物不丟',
                prompt: '連點工作台 8 次不回收',
                icon: '🪵',
                progress: 3,
                target: 8,
                rewardGold: 0,
                rewardScore: 80,
                completed: false,
                rewarded: false,
              },
            };
          }
          return o;
        });
        g.store.setState({
          phase: 'IDLE',
          activeEpisode: null,
          activeDayGuideDay: null,
          board: nextBoard,
          orders: nextOrders,
          bountyRefreshCount: 1,
          comboCount: 2,
          stepsLeft: 18,
          selectedOrderId: null,
          lastActionToast: null,
        });
      });
      await page.waitForTimeout(350);
      await page.click('[data-testid="order-bubble-order_qa_preview_quick"]', { force: true });
      await page.waitForSelector('[data-testid="order-preview-panel"]');
      await page.waitForTimeout(250);
      const desktopErrandPreviewCheck = await page.evaluate(() => {
        const plaque = document.querySelector('[data-errand-kind="no_recycle"]');
        const progressEl = document.querySelector('[data-testid="errand-progress-no_recycle"]');
        const panel = document.querySelector('[data-testid="order-preview-panel"]');
        const breakdownText = document.querySelector('[data-testid="order-preview-breakdown"]')?.textContent ?? '';
        const previewCellBadge = document.querySelector('[data-testid="order-preview-cell-2-1"]');
        const panelRect = panel?.getBoundingClientRect();
        const vh = window.innerHeight;
        return {
          plaqueVisible: Boolean(plaque),
          progressText: progressEl?.textContent?.trim() ?? '',
          panelVisible: Boolean(panel),
          hasBreakdownFields:
            breakdownText.includes('基礎') &&
            breakdownText.includes('配料') &&
            breakdownText.includes('急單') &&
            breakdownText.includes('連擊'),
          previewCellBadgeVisible: Boolean(previewCellBadge),
          panelDoesNotBlockCenter: Boolean(panelRect && panelRect.top > vh * 0.65),
        };
      });
      await page.screenshot({ path: 'qa_output/desktop_errand_preview.png' });
      // Verify cancel preview does not consume steps or items
      await page.click('[data-testid="order-preview-cancel"]');
      await page.waitForTimeout(150);
      const desktopCancelSafe = await page.evaluate(() => {
        const g = (window as unknown as {
          __qiGame: { store: { getState: () => { stepsLeft: number; selectedOrderId: string | null; board: Array<Array<{ itemId: string | null }>> } } };
        }).__qiGame;
        const s = g.store.getState();
        return s.selectedOrderId === null && s.stepsLeft === 18 && s.board[2][1].itemId === 'tea_2';
      });

      stage('desktop shop & settle');
      // Check Shop & Stage Settle Win
      await page.goto(`${BASE_URL}/?debug=1&jump=shop`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="shop-modal"]');

      await page.goto(`${BASE_URL}/?debug=1&jump=stage_settle_win`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="stage-settle-modal"]');

      await desktopCtx.close();

      stage('mobile 390x844');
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

      // Capture Mobile 390x844 Season Band Select -> 2nd confirm -> License Select (clean first-run context)
      await mPage.goto(`${BASE_URL}/?debug=1`, { waitUntil: 'networkidle' });
      await mPage.waitForSelector('[data-testid="title-open-btn"]');
      await mPage.click('[data-testid="title-open-btn"]');
      await mPage.waitForSelector('[data-testid="season-select-modal"]');
      await mPage.waitForTimeout(350);
      await mPage.screenshot({ path: 'qa_output/season_select_mobile.png' });

      await mPage.click('[data-testid="band-card-normal"]');
      await mPage.waitForSelector('[data-testid="season-confirm-dialog"]');
      await mPage.click('[data-testid="season-confirm-btn"]');
      await mPage.waitForSelector('[data-testid="license-select-modal"]');
      await mPage.waitForTimeout(350);
      const mobileLicenseCheck = await mPage.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('[data-testid^="license-card-"]'));
        const rerollBtn = document.querySelector('[data-testid="license-reroll-btn"]');
        const vh = window.innerHeight;
        const allCardsInView =
          cards.length === 3 &&
          cards.every((el) => {
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.bottom <= vh;
          });
        const rerollRect = rerollBtn?.getBoundingClientRect();
        const rerollInView = Boolean(rerollRect && rerollRect.top >= 0 && rerollRect.bottom <= vh);
        return {
          cardCount: cards.length,
          allCardsAndRerollInViewport: allCardsInView && rerollInView,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        };
      });
      await mPage.screenshot({ path: 'qa_output/license_select_mobile.png' });

      await mPage.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
      await mPage.waitForSelector('canvas');
      await mPage.waitForTimeout(900);

      const mobileLayout = await mPage.evaluate(() => {
        const canvas = document.querySelector('canvas');
        const rect = canvas?.getBoundingClientRect();
        const hudBar = document.querySelector('[data-testid="top-hud-bar"]');
        const hudRect = hudBar?.getBoundingClientRect();
        const dockBtns = Array.from(document.querySelectorAll('[data-testid="mobile-bottom-dock"] > button'));
        const dockBtnCount = dockBtns.length;
        const dockBtnsAllMin48 = dockBtns.every((el) => {
          const r = el.getBoundingClientRect();
          return r.width >= 48 && r.height >= 48;
        });
        const bubbleEls = Array.from(document.querySelectorAll('[data-testid^="order-bubble-"]'));
        const bubbleRects = bubbleEls.map((el) => el.getBoundingClientRect());
        let orderBubblesNoOverlap = true;
        for (let i = 0; i < bubbleRects.length; i++) {
          for (let j = i + 1; j < bubbleRects.length; j++) {
            const a = bubbleRects[i];
            const b = bubbleRects[j];
            const overlaps = !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
            if (overlaps) orderBubblesNoOverlap = false;
          }
        }
        return {
          canvasWidth: rect?.width ?? 0,
          canvasHeight: rect?.height ?? 0,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          orderBubbles: bubbleEls.length,
          orderBubblesNoOverlap,
          hudHeightPx: hudRect ? Math.round(hudRect.bottom) : 0,
          dockBtnCount,
          dockBtnsAllMin48,
        };
      });

      await mPage.screenshot({ path: 'qa_output/mobile_gameplay.png' });

      stage('mobile ice countdown');
      // Ice countdown & <=3 warning visual QA on Mobile (390x844)
      await mPage.evaluate(() => {
        const g = (window as unknown as {
          __qiGame: {
            jumpDay: (day: number) => void;
            store: {
              getState: () => {
                debugSetObstacle: (r: number, c: number, obs: string, cd?: number) => void;
              };
              setState: (patch: Record<string, unknown>) => void;
            };
          };
        }).__qiGame;
        g.jumpDay(3);
        g.store.setState({ activeDayGuideDay: null, activeEpisode: null, phase: 'IDLE' });
        g.store.getState().debugSetObstacle(2, 2, 'ICE', 8);
        g.store.getState().debugSetObstacle(2, 3, 'ICE', 3);
        g.store.getState().debugSetObstacle(1, 3, 'ICE', 1);
      });
      await mPage.waitForTimeout(450);
      const mobileIceCheck = await mPage.evaluate(() => {
        const tags = Array.from(document.querySelectorAll('[data-testid^="ice-countdown-tag-"]'));
        const anchors = (window as unknown as {
          __qiAnchors?: { cells: Record<string, { x: number; y: number; visible: boolean }> };
        }).__qiAnchors;
        let minFontPx = 999;
        let hasPureBlack = false;
        let noAdjacentCenterOverlap = true;
        let warningCount = 0;
        let normalCount = 0;
        for (const tag of tags) {
          const id = tag.getAttribute('data-testid') ?? '';
          const m = id.match(/ice-countdown-tag-(\d+)-(\d+)/);
          const span = tag.querySelector('span');
          const cs = span ? getComputedStyle(span) : getComputedStyle(tag);
          const fs = parseFloat(cs.fontSize || '0');
          if (fs < minFontPx) minFontPx = fs;
          if (cs.color === 'rgb(0, 0, 0)' || cs.borderColor === 'rgb(0, 0, 0)') {
            hasPureBlack = true;
          }
          if (tag.getAttribute('data-warning') === 'true') warningCount++;
          else normalCount++;
          if (m && anchors?.cells) {
            const r = Number(m[1]);
            const c = Number(m[2]);
            const rect = tag.getBoundingClientRect();
            const neighbors = [
              `${r - 1},${c}`,
              `${r + 1},${c}`,
              `${r},${c - 1}`,
              `${r},${c + 1}`,
            ];
            for (const nKey of neighbors) {
              const nPos = anchors.cells[nKey];
              if (
                nPos?.visible &&
                nPos.x >= rect.left &&
                nPos.x <= rect.right &&
                nPos.y >= rect.top &&
                nPos.y <= rect.bottom
              ) {
                noAdjacentCenterOverlap = false;
              }
            }
          }
        }
        return {
          tagCount: tags.length,
          normalCount,
          warningCount,
          minFontPx,
          hasPureBlack,
          noAdjacentCenterOverlap,
        };
      });
      await mPage.screenshot({ path: 'qa_output/ice_countdown_mobile.png' });

      stage('mobile bounty errand');
      // Bounty Errand Wooden Plaque + Order Delivery Preview QA on Mobile (390x844)
      await mPage.evaluate(() => {
        const g = (window as unknown as {
          __qiGame: {
            jumpDay: (day: number) => void;
            store: {
              getState: () => {
                board: Array<Array<{ row: number; col: number; itemId: string | null; obstacle: string; isLocked: boolean; toppings?: string[] }>>;
                orders: Array<{ id: string; slotType: string; customerId: string; customerName: string; requirements: Array<{ itemId: string; count: number }>; bonusChips: number; fulfilled: boolean; rushStepsLeft?: number; rushMult?: number; preferredTopping?: string; errand?: Record<string, unknown> }>;
              };
              setState: (patch: Record<string, unknown>) => void;
            };
          };
        }).__qiGame;
        g.jumpDay(2);
        const s = g.store.getState();
        const nextBoard = s.board.map((row) => row.map((c) => ({ ...c })));
        nextBoard[2][1].itemId = 'tea_2';
        nextBoard[2][1].obstacle = 'NONE';
        nextBoard[2][1].isLocked = false;
        nextBoard[2][1].toppings = ['boba'];
        const nextOrders = s.orders.map((o) => {
          if (o.slotType === 'quick') {
            return {
              ...o,
              id: 'order_qa_preview_quick_m',
              requirements: [{ itemId: 'tea_2', count: 1 }],
              rushStepsLeft: 4,
              rushMult: 1.5,
              preferredTopping: 'boba',
            };
          }
          if (o.slotType === 'bounty') {
            return {
              ...o,
              id: 'errand_qa_bounty_no_recycle_m',
              requirements: [],
              bonusChips: 0,
              errand: {
                kind: 'no_recycle',
                title: '惜物不丟',
                prompt: '連點工作台 8 次不回收',
                icon: '🪵',
                progress: 3,
                target: 8,
                rewardGold: 0,
                rewardScore: 80,
                completed: false,
                rewarded: false,
              },
            };
          }
          return o;
        });
        g.store.setState({
          phase: 'IDLE',
          activeEpisode: null,
          activeDayGuideDay: null,
          board: nextBoard,
          orders: nextOrders,
          bountyRefreshCount: 1,
          comboCount: 2,
          stepsLeft: 18,
          selectedOrderId: null,
          lastActionToast: null,
        });
      });
      await mPage.waitForTimeout(350);
      await mPage.click('[data-testid="order-bubble-order_qa_preview_quick_m"]', { force: true });
      await mPage.waitForSelector('[data-testid="order-preview-panel"]');
      await mPage.waitForTimeout(250);
      const mobileErrandPreviewCheck = await mPage.evaluate(() => {
        const plaque = document.querySelector('[data-errand-kind="no_recycle"]');
        const progressEl = document.querySelector('[data-testid="errand-progress-no_recycle"]');
        const panel = document.querySelector('[data-testid="order-preview-panel"]');
        const previewCellBadge = document.querySelector('[data-testid="order-preview-cell-2-1"]');
        const panelRect = panel?.getBoundingClientRect();
        const bubbleEls = Array.from(document.querySelectorAll('[data-testid^="order-bubble-"]'));
        const bubbleRects = bubbleEls.map((el) => el.getBoundingClientRect());
        let orderBubblesNoOverlap = true;
        for (let i = 0; i < bubbleRects.length; i++) {
          for (let j = i + 1; j < bubbleRects.length; j++) {
            const a = bubbleRects[i];
            const b = bubbleRects[j];
            const overlaps = !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
            if (overlaps) orderBubblesNoOverlap = false;
          }
        }
        return {
          plaqueVisible: Boolean(plaque),
          progressText: progressEl?.textContent?.trim() ?? '',
          panelVisible: Boolean(panel),
          previewCellBadgeVisible: Boolean(previewCellBadge),
          panelDoesNotBlockCenter: Boolean(panelRect && panelRect.top > window.innerHeight * 0.65),
          orderBubblesNoOverlap,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        };
      });
      await mPage.screenshot({ path: 'qa_output/mobile_errand_preview.png' });
      await mobileCtx.close();

      stage('small mobile 360x800');
      // Small Android portrait viewport check (360x800)
      const smallMobileCtx = await browser.newContext({
        viewport: { width: 360, height: 800 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const smPage = await smallMobileCtx.newPage();
      smPage.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(`[mobile-360] ${msg.text()}`);
        }
      });
      smPage.on('pageerror', (err) => {
        pageErrors.push(`[mobile-360] ${err.message}`);
      });
      // Check 360x800 season select -> 2nd confirm -> license modal fits one screen as well
      await smPage.goto(`${BASE_URL}/?debug=1`, { waitUntil: 'networkidle' });
      await smPage.waitForSelector('[data-testid="title-open-btn"]');
      await smPage.click('[data-testid="title-open-btn"]');
      await smPage.waitForSelector('[data-testid="season-select-modal"]');
      await smPage.click('[data-testid="band-card-normal"]');
      await smPage.waitForSelector('[data-testid="season-confirm-dialog"]');
      await smPage.click('[data-testid="season-confirm-btn"]');
      await smPage.waitForSelector('[data-testid="license-select-modal"]');
      await smPage.waitForTimeout(300);
      const mobile360LicenseCheck = await smPage.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('[data-testid^="license-card-"]'));
        const rerollBtn = document.querySelector('[data-testid="license-reroll-btn"]');
        const vh = window.innerHeight;
        const allCardsInView =
          cards.length === 3 &&
          cards.every((el) => {
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.bottom <= vh;
          });
        const rerollRect = rerollBtn?.getBoundingClientRect();
        const rerollInView = Boolean(rerollRect && rerollRect.top >= 0 && rerollRect.bottom <= vh);
        return {
          cardCount: cards.length,
          allCardsAndRerollInViewport: allCardsInView && rerollInView,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        };
      });

      await smPage.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
      await smPage.waitForSelector('canvas');
      await smPage.waitForTimeout(900);

      const mobile360Layout = await smPage.evaluate(() => {
        const canvas = document.querySelector('canvas');
        const rect = canvas?.getBoundingClientRect();
        const hudBar = document.querySelector('[data-testid="top-hud-bar"]');
        const hudRect = hudBar?.getBoundingClientRect();
        const dockBtns = Array.from(document.querySelectorAll('[data-testid="mobile-bottom-dock"] > button'));
        const dockBtnCount = dockBtns.length;
        const dockBtnsAllMin48 = dockBtns.every((el) => {
          const r = el.getBoundingClientRect();
          return r.width >= 48 && r.height >= 48;
        });
        const bubbleEls = Array.from(document.querySelectorAll('[data-testid^="order-bubble-"]'));
        const bubbleRects = bubbleEls.map((el) => el.getBoundingClientRect());
        let orderBubblesNoOverlap = true;
        for (let i = 0; i < bubbleRects.length; i++) {
          for (let j = i + 1; j < bubbleRects.length; j++) {
            const a = bubbleRects[i];
            const b = bubbleRects[j];
            const overlaps = !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
            if (overlaps) orderBubblesNoOverlap = false;
          }
        }
        return {
          canvasWidth: rect?.width ?? 0,
          canvasHeight: rect?.height ?? 0,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          orderBubbles: bubbleEls.length,
          orderBubblesNoOverlap,
          hudHeightPx: hudRect ? Math.round(hudRect.bottom) : 0,
          dockBtnCount,
          dockBtnsAllMin48,
        };
      });

      await smPage.screenshot({ path: 'qa_output/mobile_360x800.png' });
      await smallMobileCtx.close();

      // --- Race Versus Full E2E (Desktop 1920x1080 + Mobile 390x844) ---
      const runRaceE2E = async (width: number, height: number, label: string) => {
        stage('viewport matrix');
        const ctx = await browser.newContext({ viewport: { width, height } });
        const page = await ctx.newPage();
        page.on('console', (m) => {
          if (m.type() === 'error') consoleErrors.push(`[race:${label}] ${m.text()}`);
        });
        page.on('pageerror', (e) => pageErrors.push(`[race:${label}] ${e.message}`));

        await page.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
        await page.waitForSelector('canvas');
        await page.waitForTimeout(700);

        const isMobileVp = width < 768;

        // Lock normal band so ranked race + weekend cup are enabled, keeping playable board unobstructed
        await page.evaluate(() => {
          window.__qiGame?.store.getState().selectSeasonBand('normal');
          window.__qiGame?.store.setState({ showStarterSelect: false, showSeasonSelect: false });
          window.__qiGame?.setMockDate('2026-12-16T12:00:00+08:00'); // Wednesday (weekday closed)
        });
        await page.waitForTimeout(250);
        let weekdayBadgeText: string | null = null;
        if (isMobileVp) {
          await page.locator('[data-testid="mobile-dock-alley"]').click({ timeout: 25000 });
          await page.waitForSelector('[data-testid="mobile-alley-hub-modal"]', { timeout: 25000 });
          weekdayBadgeText = await page
            .locator('[data-testid="mobile-alley-weekend-cup"]')
            .textContent({ timeout: 10000 });
          await page.keyboard.press('Escape');
          await page.waitForTimeout(150);
        } else {
          weekdayBadgeText = await page
            .locator('[data-testid="race-weekend-cup-anchor"]')
            .textContent({ timeout: 10000 });
        }

        await page.evaluate(() => {
          window.__qiGame?.setMockDate('2026-12-19T12:00:00+08:00'); // Saturday (weekend open)
        });
        await page.waitForTimeout(250);
        let weekendBadgeText: string | null = null;
        if (isMobileVp) {
          await page.locator('[data-testid="mobile-dock-alley"]').click({ timeout: 25000 });
          await page.waitForSelector('[data-testid="mobile-alley-hub-modal"]', { timeout: 25000 });
          weekendBadgeText = await page
            .locator('[data-testid="mobile-alley-weekend-cup"]')
            .textContent({ timeout: 10000 });
          await page.keyboard.press('Escape');
          await page.waitForTimeout(150);
        } else {
          weekendBadgeText = await page
            .locator('[data-testid="race-weekend-cup-anchor"]')
            .textContent({ timeout: 10000 });
        }

        // Reset clock & snapshot main game state for isolation check
        const mainBefore = await page.evaluate(() => {
          window.__qiGame?.setMockDate(null);
          const s = window.__qiGame!.store.getState();
          return { stepsLeft: s.stepsLeft, stageScore: s.stageScore, shopGold: s.shopGold };
        });

        // 1. Open race match modal from 3D notice board anchor (desktop) or Bottom Dock Alley Hub (mobile)
        if (isMobileVp) {
          await page.locator('[data-testid="mobile-dock-alley"]').click({ timeout: 25000 });
          await page.locator('[data-testid="mobile-alley-race"]').click({ timeout: 25000 });
        } else {
          await page.locator('[data-testid="race-board-anchor"]').click({ timeout: 25000 });
        }
        await page.waitForSelector('[data-testid="race-match-modal"]', { timeout: 25000 });
        const hasSeedCommitment = await page.locator('[data-testid="race-seed-commitment"]').isVisible();

        // 2. Confirm match -> license pick -> test defer-and-resume ('續打檢定') -> select first offer
        await page.locator('[data-testid="race-confirm-match-btn"]').click({ timeout: 25000 });
        await page.waitForSelector('[data-testid="race-license-pick-modal"]', { timeout: 25000 });
        await page.locator('[data-testid="race-license-defer-btn"]').click({ timeout: 25000 });
        await page.waitForTimeout(200);
        let resumeLabelText: string | null = null;
        if (isMobileVp) {
          await page.locator('[data-testid="mobile-dock-alley"]').click({ timeout: 25000 });
          await page.waitForSelector('[data-testid="mobile-alley-hub-modal"]', { timeout: 25000 });
          resumeLabelText = await page
            .locator('[data-testid="mobile-alley-race"]')
            .textContent({ timeout: 25000 });
          await page.locator('[data-testid="mobile-alley-race"]').click({ timeout: 25000 });
        } else {
          resumeLabelText = await page
            .locator('[data-testid="race-board-anchor"]')
            .textContent({ timeout: 25000 });
          await page.locator('[data-testid="race-board-anchor"]').click({ timeout: 25000 });
        }
        await page.waitForSelector('[data-testid="race-license-pick-modal"]', { timeout: 25000 });
        const licenseBtns = page.locator('[data-testid^="race-license-option-"]');
        const licenseOfferCount = await licenseBtns.count();
        await licenseBtns.first().click({ timeout: 25000 });

        // 3. In-race HUD visible on fullscreen 3D board
        await page.waitForSelector('[data-testid="race-milestone-tag"]', { timeout: 25000 });
        const opponentStripVisible = await page.locator('[data-testid="race-opponent-strip"]').isVisible();
        const playerStripVisible = await page.locator('[data-testid="race-player-strip"]').isVisible();

        // 4. Perform real multi-step gameplay: spawner taps + real merge until merge succeeds, then settle
        const racePlayStats = await page.evaluate(() => {
          const store = window.__qiGame!.store;
          let mergesDone = 0;
          for (let attempt = 0; attempt < 8 && mergesDone === 0; attempt++) {
            const s = store.getState();
            const sess = s.race.activeSession;
            if (!sess || sess.phase !== 'racing') break;
            // Try finding a mergeable pair first
            const byItem = new Map<string, Array<{ r: number; c: number }>>();
            for (let r = 0; r < sess.rows; r++) {
              for (let c = 0; c < sess.cols; c++) {
                const id = sess.board[r][c].itemId;
                if (id && !id.startsWith('spawner_') && sess.board[r][c].obstacle === 'NONE') {
                  const arr = byItem.get(id) ?? [];
                  arr.push({ r, c });
                  byItem.set(id, arr);
                }
              }
            }
            let merged = false;
            for (const arr of byItem.values()) {
              if (arr.length >= 2) {
                const beforeAct = store.getState().race.activeSession?.actionCount ?? 0;
                s.raceDropItem(arr[0].r, arr[0].c, arr[1].r, arr[1].c);
                const afterAct = store.getState().race.activeSession?.actionCount ?? 0;
                if (afterAct > beforeAct) {
                  mergesDone += 1;
                  merged = true;
                  break;
                }
              }
            }
            if (!merged) {
              // Tap spawner_tea
              outer: for (let r = 0; r < sess.rows; r++) {
                for (let c = 0; c < sess.cols; c++) {
                  if (sess.board[r][c].itemId === 'spawner_tea') {
                    s.raceTapCell(r, c);
                    break outer;
                  }
                }
              }
            }
          }
          const finalSess = store.getState().race.activeSession;
          return {
            steps: finalSess?.stepTickCount ?? 0,
            actions: finalSess?.actionCount ?? 0,
            mergesDone,
          };
        });

        await page.evaluate(() => {
          window.__qiGame?.store.getState().settleActiveRaceNow();
        });
        await page.waitForSelector('[data-testid="race-settle-modal"]');
        const settleLayout = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        await page.locator('[data-testid="race-settle-close-btn"]').click();
        await page.waitForTimeout(200);

        // 5. Actually enter Weekend Timed Cup on Saturday mock and verify countdown ticks
        await page.evaluate(() => {
          window.__qiGame?.setMockDate('2026-12-19T12:00:00+08:00');
        });
        await page.waitForTimeout(200);
        if (isMobileVp) {
          await page.locator('[data-testid="mobile-dock-alley"]').click({ timeout: 25000 });
          await page.locator('[data-testid="mobile-alley-weekend-cup"]').click({ timeout: 25000 });
        } else {
          await page.locator('[data-testid="race-weekend-cup-anchor"]').click({ timeout: 25000 });
        }
        await page.waitForSelector('[data-testid="race-match-modal"]', { timeout: 25000 });
        await page.locator('[data-testid="race-confirm-match-btn"]').click({ timeout: 25000 });
        await page.waitForSelector('[data-testid="race-license-pick-modal"]', { timeout: 25000 });
        await page.locator('[data-testid^="race-license-option-"]').first().click({ timeout: 25000 });
        await page.waitForSelector('[data-testid="race-milestone-tag"]', { timeout: 25000 });
        await page
          .waitForFunction(
            () => (window.__qiGame?.store.getState().race.activeSession?.elapsedMs ?? 0) > 0,
            { timeout: 5000 }
          )
          .catch(() => undefined);
        const weekendTimedCheck = await page.evaluate(() => {
          const sess = window.__qiGame?.store.getState().race.activeSession;
          return {
            isTimed: sess?.config.matchMode === 'timed',
            elapsedTicked: (sess?.elapsedMs ?? 0) > 0,
          };
        });
        await page.locator('[data-testid="race-abandon-btn"]').click({ timeout: 25000 });
        await page.waitForSelector('[data-testid="race-settle-modal"]', { timeout: 25000 });
        await page.locator('[data-testid="race-settle-close-btn"]').click({ timeout: 25000 });
        await page.evaluate(() => {
          window.__qiGame?.setMockDate(null);
        });
        await page.waitForTimeout(150);

        const mainAfter = await page.evaluate(() => {
          const s = window.__qiGame!.store.getState();
          return { stepsLeft: s.stepsLeft, stageScore: s.stageScore, shopGold: s.shopGold };
        });

        await ctx.close();
        return {
          weekdayClosed: Boolean(weekdayBadgeText?.includes('公休')),
          weekendOpen: Boolean(weekendBadgeText?.includes('開放')),
          resumeLabelVisible: Boolean(resumeLabelText?.includes('續打檢定')),
          hasSeedCommitment,
          licenseOfferCount,
          opponentStripVisible,
          playerStripVisible,
          raceStepAfterTap: racePlayStats.steps,
          raceMergesDone: racePlayStats.mergesDone,
          weekendTimedEntered: weekendTimedCheck.isTimed && weekendTimedCheck.elapsedTicked,
          noOverflow: settleLayout.scrollWidth <= settleLayout.clientWidth,
          mainIsolated:
            mainBefore.stepsLeft === mainAfter.stepsLeft &&
            mainBefore.stageScore === mainAfter.stageScore &&
            mainBefore.shopGold === mainAfter.shopGold,
        };
      };

      const desktopRaceCheck = await runRaceE2E(1920, 1080, 'desktop');
      const mobileRaceCheck = await runRaceE2E(390, 844, 'mobile');

      // ===== Leaderboard E2E (Issue #17: Notice Board, 3 Bands, Settle Slip, Monthly Claim) =====
      const runLeaderboardE2E = async (width: number, height: number, label: string) => {
        stage('extra contexts');
        const ctx = await browser.newContext({
          viewport: { width, height },
          hasTouch: width < 640,
          isMobile: width < 640,
        });
        const page = await ctx.newPage();
        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(`[lb-${label}] ${msg.text()}`);
        });
        page.on('pageerror', (err) => pageErrors.push(`[lb-${label}] ${err.message}`));

        await page.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
        if (width < 768) {
          await page.waitForSelector('[data-testid="mobile-dock-alley"]', { timeout: 25000 });
          await page.locator('[data-testid="mobile-dock-alley"]').click({ timeout: 25000 });
          await page.locator('[data-testid="mobile-alley-leaderboard"]').click({ timeout: 25000 });
        } else {
          await page.waitForSelector('[data-testid="leaderboard-board-anchor"]', { timeout: 25000 });
          await page.locator('[data-testid="leaderboard-board-anchor"]').click({ timeout: 25000 });
        }
        await page.waitForSelector('[data-testid="leaderboard-modal"]', { timeout: 25000 });
        await page.waitForSelector('[data-testid="lb-self-pinned-slip"]', { timeout: 25000 });

        // Locked band (normal, rank 31/31 before any run): verify self slip & rank 31 beaten 0%
        const lockedBandStats = await page.evaluate(() => ({
          rankStatsText:
            document.querySelector('[data-testid="lb-self-rank-stats"]')?.textContent ?? '',
          totalPlayersText:
            document.querySelector('[data-testid="lb-total-players"]')?.textContent ?? '',
        }));

        // Switch to non-locked bands (novice, expert): must NOT show self row or pinned slip, total = 30
        await page.locator('[data-testid="lb-band-tab-novice"]').click();
        await page.waitForTimeout(150);
        const noviceNonLocked = await page.evaluate(() => ({
          selfRowCount: document.querySelectorAll('[data-testid="lb-row-self"]').length,
          pinnedCount: document.querySelectorAll('[data-testid="lb-self-pinned-slip"]').length,
          spectatorVisible: Boolean(document.querySelector('[data-testid="lb-spectator-notice"]')),
          totalPlayersText:
            document.querySelector('[data-testid="lb-total-players"]')?.textContent ?? '',
        }));

        await page.locator('[data-testid="lb-band-tab-expert"]').click();
        await page.waitForTimeout(150);
        const expertNonLocked = await page.evaluate(() => ({
          selfRowCount: document.querySelectorAll('[data-testid="lb-row-self"]').length,
          pinnedCount: document.querySelectorAll('[data-testid="lb-self-pinned-slip"]').length,
          spectatorVisible: Boolean(document.querySelector('[data-testid="lb-spectator-notice"]')),
          totalPlayersText:
            document.querySelector('[data-testid="lb-total-players"]')?.textContent ?? '',
        }));

        // Return to locked normal band
        await page.locator('[data-testid="lb-band-tab-normal"]').click();
        await page.waitForTimeout(150);

        const boardCheck = await page.evaluate(() => {
          const modal = document.querySelector('[data-testid="leaderboard-modal"]');
          const npcTags = document.querySelectorAll('[data-testid="lb-npc-tag"]').length;
          const honestText =
            document.querySelector('[data-testid="lb-honest-local-notice"]')?.textContent ?? '';
          const pinnedVisible = Boolean(
            document.querySelector('[data-testid="lb-self-pinned-slip"]')
          );
          let minFontPx = 999;
          let hasPureBlack = false;
          if (modal) {
            modal.querySelectorAll('span, div, p, button, h2').forEach((el) => {
              const txt = (el.textContent ?? '').trim();
              if (!txt) return;
              const cs = window.getComputedStyle(el);
              const fs = parseFloat(cs.fontSize);
              if (Number.isFinite(fs) && fs > 0 && fs < minFontPx) minFontPx = fs;
              if (cs.color === 'rgb(0, 0, 0)') hasPureBlack = true;
            });
          }
          return {
            npcTags,
            honestNoticeOk: honestText.includes('街坊榜') && honestText.includes('籌備中'),
            pinnedVisible,
            minFontPx,
            hasPureBlack,
            noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          };
        });

        await page.locator('[data-testid="leaderboard-close-btn"]').click();
        await page.waitForTimeout(150);

        // Daily settlement slip check
        await page.evaluate(() => {
          window.__qiGame?.jumpSection('stage_settle_win');
        });
        await page.waitForSelector('[data-testid="leaderboard-settle-slip"]', { timeout: 25000 });
        const settleSlipText =
          (await page.locator('[data-testid="leaderboard-settle-slip"]').textContent()) ?? '';
        const settleSlipOk =
          settleSlipText.includes('本局榜分 +') &&
          (settleSlipText.includes('已入最佳') || settleSlipText.includes('未進本季最佳'));

        // Monthly settlement modal & idempotent reward claim check
        await page.evaluate(() => {
          window.__qiGame?.store.getState().debugInjectPreviousSeasonLeaderboard();
        });
        await page.waitForSelector('[data-testid="leaderboard-settle-modal"]', { timeout: 25000 });
        const settleModalCheck = await page.evaluate(() => ({
          noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          rankText: document.querySelector('[data-testid="lb-settle-rank"]')?.textContent ?? '',
          beatenText: document.querySelector('[data-testid="lb-settle-beaten"]')?.textContent ?? '',
        }));
        await page.locator('[data-testid="lb-claim-reward-btn"]').click({ timeout: 25000 });
        await page.waitForSelector('[data-testid="lb-claimed-badge"]', { timeout: 25000 });
        const ownedLbCosmetic = await page.evaluate(() => {
          const ids = window.__qiGame?.store.getState().ownedCosmeticIds ?? [];
          return ids.some((id: string) => id.startsWith('lb_'));
        });
        await page.locator('[data-testid="lb-settle-close-btn"]').click();
        await page.waitForTimeout(120);

        await ctx.close();
        return {
          ...boardCheck,
          rank31DisplayOk:
            lockedBandStats.rankStatsText.includes('前 100%') &&
            lockedBandStats.rankStatsText.includes('勝過 0% 街坊') &&
            lockedBandStats.totalPlayersText.includes('共 31 攤'),
          nonLockedBandsClean:
            noviceNonLocked.selfRowCount === 0 &&
            noviceNonLocked.pinnedCount === 0 &&
            noviceNonLocked.spectatorVisible &&
            noviceNonLocked.totalPlayersText.includes('共 30 攤') &&
            expertNonLocked.selfRowCount === 0 &&
            expertNonLocked.pinnedCount === 0 &&
            expertNonLocked.spectatorVisible &&
            expertNonLocked.totalPlayersText.includes('共 30 攤'),
          settleSlipOk,
          settleModalNoOverflow: settleModalCheck.noOverflow,
          rank1SettleDisplayOk:
            settleModalCheck.rankText.includes('第 1 名') &&
            settleModalCheck.beatenText.includes('勝過 100% 街坊') &&
            settleModalCheck.beatenText.includes('前 4%'),
          ownedLbCosmetic,
        };
      };

      const desktopLeaderboardCheck = await runLeaderboardE2E(1920, 1080, 'desktop');
      const mobileLeaderboardCheck = await runLeaderboardE2E(390, 844, 'mobile');
      const mobile360LeaderboardCheck = await runLeaderboardE2E(360, 800, 'mobile360');

      stage('weekend special');
      // 8. Weekend Special Gameplay & Event Rerun Visual + Non-Overlap E2E (Issue #18, V1/V2/N7)
      const runWeekendE2E = async (width: number, height: number, label: string) => {
        const ctx = await browser.newContext({
          viewport: { width, height },
          deviceScaleFactor: width >= 1200 ? 1 : 2,
        });
        const p = await ctx.newPage();
        p.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(`[weekend-${label}] ${msg.text()}`);
        });
        p.on('pageerror', (err) => {
          pageErrors.push(`[weekend-${label}] ${err.message}`);
        });

        await p.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
        await p.waitForSelector('canvas', { timeout: 25000 });
        await p.waitForTimeout(450);

        // 8a. Weekday forecast plaque check (desktop signpost / mobile Alley Hub drawer) (2026-12-16 Wed)
        await p.evaluate(() => {
          const st = window.__qiGame?.store;
          st?.getState().setMockClockIso('2026-12-16T12:00:00+08:00');
          st?.setState({
            activeRunMode: 'main',
            showWeekendMarket: false,
            showEventCodex: false,
            highestClearDay: 3,
            hasCompletedFirstLicensePick: true,
          });
        });
        let forecastCheck: { inViewport: boolean; noOverlapWithRace: boolean; noOverflow: boolean };
        if (width < 768) {
          await p.waitForSelector('[data-testid="mobile-dock-alley"]', { timeout: 15000 });
          await p.locator('[data-testid="mobile-dock-alley"]').click({ timeout: 15000 });
          await p.waitForSelector('[data-testid="mobile-alley-codex"]', { timeout: 15000 });
          await p.waitForTimeout(150);
          forecastCheck = await p.evaluate(() => {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const f = document.querySelector('[data-testid="mobile-alley-codex"]')?.getBoundingClientRect();
            return {
              inViewport: Boolean(f && f.left >= 0 && f.top >= 0 && f.right <= vw + 1 && f.bottom <= vh + 1),
              noOverlapWithRace: true,
              noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
            };
          });
          await p.keyboard.press('Escape');
          await p.waitForTimeout(150);
        } else {
          await p.waitForSelector('[data-testid="weekday-forecast-plaque"]', { timeout: 15000 });
          await p.waitForTimeout(200);
          forecastCheck = await p.evaluate(() => {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const f = document.querySelector('[data-testid="weekday-forecast-plaque"]')?.getBoundingClientRect();
            const r = document.querySelector('[data-testid="race-board-anchor"]')?.getBoundingClientRect();
            const l = document.querySelector('[data-testid="leaderboard-board-anchor"]')?.getBoundingClientRect();
            const hitR = Boolean(f && r && f.left < r.right && f.right > r.left && f.top < r.bottom && f.bottom > r.top);
            const hitL = Boolean(f && l && f.left < l.right && f.right > l.left && f.top < l.bottom && f.bottom > l.top);
            return {
              inViewport: Boolean(f && f.left >= 0 && f.top >= 0 && f.right <= vw + 1 && f.bottom <= vh + 1),
              noOverlapWithRace: !hitR && !hitL,
              noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
            };
          });
        }

        // 8b. Weekend Market scene-anchored stall tags check (2026-12-19 Sat)
        await p.evaluate(() => {
          const st = window.__qiGame?.store;
          st?.getState().setMockClockIso('2026-12-19T12:00:00+08:00');
          st?.getState().openWeekendMarket();
        });
        await p.waitForSelector('[data-testid="weekend-closed-plaque"]', { timeout: 15000 });
        await p.waitForSelector('[data-testid="weekend-stall-cup"]', { timeout: 15000 });
        await p.waitForTimeout(200);
        const marketCheck = await p.evaluate(() => {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const ids = [
            'weekend-closed-plaque',
            'weekend-stall-cup',
            'weekend-stall-orders',
            'weekend-stall-gacha',
            'weekend-stall-gossip',
          ];
          const rects = ids.map((id) => ({
            id,
            rect: document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect() ?? null,
          }));
          const allInViewport = rects.every(
            ({ rect }) =>
              rect &&
              rect.width > 0 &&
              rect.height > 0 &&
              rect.left >= 0 &&
              rect.top >= 0 &&
              rect.right <= vw + 1 &&
              rect.bottom <= vh + 1
          );
          let noOverlap = true;
          for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
              const a = rects[i].rect;
              const b = rects[j].rect;
              if (a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
                noOverlap = false;
              }
            }
          }
          const orderBubblesHidden =
            document.querySelectorAll('[data-testid^="order-bubble-"]').length === 0;
          return {
            allInViewport,
            noOverlap,
            orderBubblesHidden,
            noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          };
        });

        // 8c. Open Event Codex modal & verify header + close button stay inside viewport & single-line
        await p.locator('[data-testid="weekend-open-codex-btn"]').click();
        await p.waitForSelector('[data-testid="event-codex-modal"]', { timeout: 15000 });
        await p.waitForTimeout(200);
        const codexCheck = await p.evaluate(() => {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const m = document.querySelector('[data-testid="event-codex-modal"]')?.getBoundingClientRect();
          const c = document.querySelector('[data-testid="event-codex-close-btn"]')?.getBoundingClientRect();
          return {
            modalInViewport: Boolean(m && m.top >= 0 && m.bottom <= vh + 1 && m.left >= 0 && m.right <= vw + 1),
            closeBtnInViewport: Boolean(c && c.top >= 0 && c.right <= vw + 1 && c.height <= 56),
            noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          };
        });
        await p.locator('[data-testid="event-codex-close-btn"]').click();
        await p.waitForTimeout(150);

        // 8d. Click Cup stall tag -> open detail modal -> start Weekend Cup -> verify Cup HUD & Recycle Bin inside viewport
        await p.locator('[data-testid="weekend-stall-cup"]').click();
        await p.waitForSelector('[data-testid="weekend-stall-detail-modal"]', { timeout: 15000 });
        await p.locator('[data-testid="weekend-start-cup-btn"]').click();
        await p.waitForSelector('[data-testid="weekend-cup-hud"]', { timeout: 15000 });
        await p.waitForTimeout(250);
        const cupHudCheck = await p.evaluate(() => {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const hud = document.querySelector('[data-testid="weekend-cup-hud"]')?.getBoundingClientRect();
          const bin = document.querySelector('[data-testid="recycle-bin-label"]')?.getBoundingClientRect();
          return {
            hudInViewport: Boolean(hud && hud.left >= 0 && hud.right <= vw + 1 && hud.top >= 0 && hud.bottom <= vh + 1),
            recycleBinInViewport: !bin || (bin.left >= 0 && bin.right <= vw + 1 && bin.bottom <= vh + 1),
            noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          };
        });

        await ctx.close();
        return {
          forecastCheck,
          marketCheck,
          codexCheck,
          cupHudCheck,
        };
      };

      const desktopWeekendCheck = await runWeekendE2E(1920, 1080, 'desktop');
      const mobileWeekendCheck = await runWeekendE2E(390, 844, 'mobile');
      const mobile360WeekendCheck = await runWeekendE2E(360, 800, 'mobile360');

      // --- Visual Polish 5-Breakpoint Layout Debug, cameraFocus & 100dvh Stability (Issue #20) ---
      const runVisualPolishCheck = async () => {
        const bpSpecs = [
          { name: '2519x1307', width: 2519, height: 1307, dpr: 1, mobile: false },
          { name: '1920x1080', width: 1920, height: 1080, dpr: 1, mobile: false },
          { name: '1440x900', width: 1440, height: 900, dpr: 1, mobile: false },
          { name: '1024x768', width: 1024, height: 768, dpr: 1, mobile: false },
          { name: '390x844', width: 390, height: 844, dpr: 2, mobile: true },
          { name: '360x800', width: 360, height: 800, dpr: 2, mobile: true },
        ] as const;

        type BpResult = {
          boardRectVw: number;
          boardBottomDvh: number;
          cellPx: number;
          storefrontDvh: number;
          signboardTopDvh: number;
          boardAreaPct: number;
          storefrontAreaPct: number;
          boboVisibleRatio: number;
          boboChinAboveCounterPx: number;
          boboHeadBelowAwningPx: number;
          jokerGapToBoardPx: number;
          recycleGapToBoardPx: number;
          plaqueWidthVw: number;
          plaqueHeightDvh: number;
          hudBarBottomPx: number;
          rightBtnSizesOk: boolean;
          rightBtnGapsOk: boolean;
          bubblesOverlap: boolean;
          boboOverlapByBubble: boolean;
          noScrollbars: boolean;
        };

        const breakpoints: Record<string, BpResult> = {};
        let cameraFocusCheck = {
          counterOk: false,
          streetOk: false,
          boardOk: false,
        };
        let mobileDvhDiff = 99;
        let boundaryNoScrollOrJump = true;

        for (const bp of bpSpecs) {
          stage('weekend contexts');
          const ctx = await browser.newContext({
            viewport: { width: bp.width, height: bp.height },
            deviceScaleFactor: bp.dpr,
            isMobile: bp.mobile,
          });
          const p = await ctx.newPage();
          p.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(`[vp-${bp.name}] ${msg.text()}`);
          });
          p.on('pageerror', (err) => pageErrors.push(`[vp-${bp.name}] ${err.message}`));

          await p.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
          await p.waitForSelector('canvas');
          await p.waitForTimeout(900);

          const res = await p.evaluate((isMobile) => {
            const ld = (window as unknown as {
              __QI_LAYOUT_DEBUG__?: {
                boardRectVw: number;
                boardBottomDvh: number;
                cellPx: number;
                storefrontDvh: number;
                signboardTopDvh: number;
                boardAreaPct: number;
                storefrontAreaPct: number;
                boboVisibleRatio: number;
                boboChinAboveCounterPx: number;
                boboHeadBelowAwningPx: number;
                jokerGapToBoardPx: number;
                recycleGapToBoardPx: number;
                anchors: {
                  boboHead: { x: number; y: number };
                  boboWaist: { x: number; y: number };
                };
              };
            }).__QI_LAYOUT_DEBUG__;
            const plaque = document.querySelector('[data-testid="hud-wooden-plaque"]')?.getBoundingClientRect();
            const hudBar = document.querySelector('[data-testid="top-hud-bar"]')?.getBoundingClientRect();
            const rightBtns = Array.from(document.querySelectorAll('[data-testid="hud-right-buttons"] > button')).map((el) =>
              el.getBoundingClientRect()
            );
            const mobileDockBtns = Array.from(document.querySelectorAll('[data-testid="mobile-bottom-dock"] > button')).map((el) =>
              el.getBoundingClientRect()
            );
            const rightBtnSizesOk = isMobile
              ? mobileDockBtns.length === 5 &&
                mobileDockBtns.every((r) => r.width >= 48 && r.height >= 48)
              : rightBtns.length === 3 &&
                rightBtns.every((r) => r.width >= 47.5 && r.width <= 56.5 && r.height >= 47.5 && r.height <= 56.5);
            const rightBtnGapsOk =
              isMobile ||
              rightBtns.slice(1).every((r, i) => r.left - rightBtns[i].right >= 9.5);
            const bubbles = Array.from(document.querySelectorAll('[data-testid^="order-bubble-"]')).map((el) =>
              el.getBoundingClientRect()
            );
            let bubblesOverlap = false;
            for (let i = 0; i < bubbles.length; i++) {
              for (let j = i + 1; j < bubbles.length; j++) {
                const a = bubbles[i];
                const b = bubbles[j];
                if (!(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)) {
                  bubblesOverlap = true;
                }
              }
            }
            let boboOverlapByBubble = false;
            if (isMobile) {
              const boboEl = document.querySelector('[data-testid="mobile-bobo-portrait"]')?.getBoundingClientRect();
              if (boboEl) {
                for (const b of bubbles) {
                  if (!(b.right <= boboEl.left || boboEl.right <= b.left || b.bottom <= boboEl.top || boboEl.bottom <= b.top)) {
                    boboOverlapByBubble = true;
                  }
                }
              }
            } else if (ld?.anchors) {
              const bRect = {
                left: ld.anchors.boboHead.x - 24,
                right: ld.anchors.boboHead.x + 24,
                top: ld.anchors.boboHead.y,
                bottom: ld.anchors.boboWaist.y,
              };
              for (const b of bubbles) {
                if (!(b.right <= bRect.left || bRect.right <= b.left || b.bottom <= bRect.top || bRect.bottom <= b.top)) {
                  boboOverlapByBubble = true;
                }
              }
            }
            const mobileBoboEl = isMobile
              ? document.querySelector('[data-testid="mobile-bobo-portrait"]')?.getBoundingClientRect()
              : null;
            const mobileBoboRatio =
              mobileBoboEl &&
              mobileBoboEl.width >= 60 &&
              mobileBoboEl.height >= 90 &&
              mobileBoboEl.top >= 0 &&
              mobileBoboEl.bottom <= window.innerHeight
                ? 1.0
                : 0;
            return {
              boardRectVw: ld?.boardRectVw ?? 0,
              boardBottomDvh: ld?.boardBottomDvh ?? 0,
              cellPx: ld?.cellPx ?? 0,
              storefrontDvh: ld?.storefrontDvh ?? 0,
              signboardTopDvh: ld?.signboardTopDvh ?? 0,
              boardAreaPct: ld?.boardAreaPct ?? 0,
              storefrontAreaPct: ld?.storefrontAreaPct ?? 0,
              boboVisibleRatio: isMobile ? mobileBoboRatio : (ld?.boboVisibleRatio ?? 0),
              boboChinAboveCounterPx: ld?.boboChinAboveCounterPx ?? 0,
              boboHeadBelowAwningPx: ld?.boboHeadBelowAwningPx ?? 0,
              jokerGapToBoardPx: ld?.jokerGapToBoardPx ?? 999,
              recycleGapToBoardPx: ld?.recycleGapToBoardPx ?? 0,
              plaqueWidthVw: plaque ? Number(((plaque.width / window.innerWidth) * 100).toFixed(2)) : 0,
              plaqueHeightDvh: plaque ? Number(((plaque.height / window.innerHeight) * 100).toFixed(2)) : 0,
              hudBarBottomPx: hudBar ? Math.round(hudBar.bottom) : 0,
              rightBtnSizesOk,
              rightBtnGapsOk,
              bubblesOverlap,
              boboOverlapByBubble,
              noScrollbars:
                document.documentElement.scrollWidth <= document.documentElement.clientWidth &&
                document.documentElement.scrollHeight <= document.documentElement.clientHeight,
            };
          }, bp.mobile);

          breakpoints[bp.name] = res;
            await p.screenshot({ path: `qa_output/vp_${bp.name}.png` });

            if (bp.name === '1920x1080') {
              await p.goto(`${BASE_URL}/?debug=1&jump=day_1&layoutOverlay=1`, { waitUntil: 'networkidle' });
              await p.waitForSelector('[data-testid="layout-debug-overlay"]');
              await p.waitForTimeout(500);
              await p.screenshot({ path: 'qa_output/layout_debug_1920x1080.png' });
              await p.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
              await p.waitForSelector('canvas');
              await p.waitForTimeout(700);
            }

          if (bp.name === '1920x1080') {
            // Verify cameraFocus smooth transitions across counter / street / board
            const fStates: Record<string, { focus: string; boardRectVw: number; boboVisibleRatio: number; signboardTopDvh: number; cardTopY: number; boardMidY: number }> = {};
            for (const mode of ['counter', 'street', 'board'] as const) {
              await p.evaluate((m) => {
                const g = (window as unknown as { __qiGame: { store: { setState: (patch: Record<string, unknown>) => void } } }).__qiGame;
                g.store.setState({
                  phase: 'DIALOGUE_LOCK',
                  dialogueLineIndex: 0,
                  activeEpisode: {
                    id: `e2e_focus_${m}`,
                    title: `鏡頭檢核：${m}`,
                    trigger: 'manual',
                    lines: [
                      {
                        speakerId: 'bobo',
                        text: `茶舖鏡頭焦點測試（${m}）：構圖清晰、字卡不遮中央盤面！`,
                        cameraFocus: m,
                      },
                    ],
                  },
                });
              }, mode);
              if (mode === 'board') {
                await p
                  .waitForFunction(
                    () => {
                      const ld = (window as unknown as {
                        __QI_LAYOUT_DEBUG__?: { boardRectVw: number; boardBottomDvh: number; cameraFocus: string };
                      }).__QI_LAYOUT_DEBUG__;
                      return Boolean(
                        ld &&
                          ld.cameraFocus === 'board' &&
                          ld.boardRectVw >= 57.5 &&
                          ld.boardRectVw <= 61.5 &&
                          ld.boardBottomDvh >= 2.2 &&
                          ld.boardBottomDvh <= 6.5
                      );
                    },
                    { timeout: 12000 }
                  )
                  .catch(() => {});
                await p.waitForTimeout(250);
              } else {
                await p
                  .waitForFunction(
                    (expectedMode) => {
                      const ld = (window as unknown as {
                        __QI_LAYOUT_DEBUG__?: {
                          cameraFocus?: string;
                          boboVisibleRatio?: number;
                          signboardTopDvh?: number;
                        };
                      }).__QI_LAYOUT_DEBUG__;
                      if (!ld || ld.cameraFocus !== expectedMode) return false;
                      return expectedMode === 'counter'
                        ? (ld.boboVisibleRatio ?? 0) >= 0.6
                        : (ld.signboardTopDvh ?? 0) >= 1.5;
                    },
                    mode,
                    { timeout: 8000 }
                  )
                  .catch(() => {});
                await p.waitForTimeout(450);
              }
              fStates[mode] = await p.evaluate(() => {
                const ld = (window as unknown as {
                  __QI_LAYOUT_DEBUG__?: {
                    cameraFocus: string;
                    boardRectVw: number;
                    boboVisibleRatio: number;
                    signboardTopDvh: number;
                    anchors: { boardCorners: Array<{ y: number }> };
                  };
                }).__QI_LAYOUT_DEBUG__;
                const card = document.querySelector('[data-testid="dialogue-card"]')?.getBoundingClientRect();
                const corners = ld?.anchors.boardCorners ?? [];
                const bTop = corners[0]?.y ?? 0;
                const bBot = corners[2]?.y ?? 1080;
                return {
                  focus: ld?.cameraFocus ?? '',
                  boardRectVw: ld?.boardRectVw ?? 0,
                  boboVisibleRatio: ld?.boboVisibleRatio ?? 0,
                  signboardTopDvh: ld?.signboardTopDvh ?? 0,
                  cardTopY: card ? card.top : 0,
                  boardMidY: bTop + (bBot - bTop) * 0.75,
                };
              });
              if (mode === 'counter') {
                await p.screenshot({ path: 'qa_output/dialogue_counter_desktop.png' });
              }
            }
            cameraFocusCheck = {
              counterOk: fStates.counter.focus === 'counter' && fStates.counter.boboVisibleRatio >= 0.6,
              streetOk: fStates.street.focus === 'street' && fStates.street.signboardTopDvh >= 1.5,
              boardOk:
                fStates.board.focus === 'board' &&
                fStates.board.boardRectVw >= 56.5 &&
                fStates.board.cardTopY >= fStates.board.boardMidY,
            };
          }

          if (bp.name === '390x844') {
            await p.setViewportSize({ width: 390, height: 764 });
            await p.waitForTimeout(350);
            const afterVw = await p.evaluate(
              () => (window as unknown as { __QI_LAYOUT_DEBUG__?: { boardRectVw: number } }).__QI_LAYOUT_DEBUG__?.boardRectVw ?? 0
            );
            mobileDvhDiff = Number(Math.abs(afterVw - res.boardRectVw).toFixed(2));
          }

          await ctx.close();
        }

        // Desktop window boundary resize check: 1024 -> 768 -> 767px (zero scrollbars, no ratio jump)
        stage('1024x768 context');
        const bCtx = await browser.newContext({ viewport: { width: 1024, height: 768 } });
        const bPage = await bCtx.newPage();
        await bPage.goto(`${BASE_URL}/?debug=1&jump=day_1`, { waitUntil: 'networkidle' });
        await bPage.waitForSelector('canvas');
        await bPage.waitForTimeout(600);
        const widthsSeen: number[] = [];
        for (const w of [1024, 768, 767]) {
          await bPage.setViewportSize({ width: w, height: 768 });
          await bPage.waitForTimeout(300);
          const bCheck = await bPage.evaluate(() => ({
            vw: (window as unknown as { __QI_LAYOUT_DEBUG__?: { boardRectVw: number } }).__QI_LAYOUT_DEBUG__?.boardRectVw ?? 0,
            noScroll:
              document.documentElement.scrollWidth <= document.documentElement.clientWidth &&
              document.documentElement.scrollHeight <= document.documentElement.clientHeight,
          }));
          if (!bCheck.noScroll) boundaryNoScrollOrJump = false;
          widthsSeen.push(bCheck.vw);
        }
        if (Math.abs(widthsSeen[1] - widthsSeen[2]) > 2) {
          boundaryNoScrollOrJump = false;
        }
        await bCtx.close();

        return {
          breakpoints,
          cameraFocusCheck,
          mobileDvhDiff,
          boundaryNoScrollOrJump,
        };
      };

      const visualPolishCheck = await runVisualPolishCheck();

      const report = {
        consoleErrors,
        pageErrors,
        desktopLicenseCheck,
        rerollDisabledAfterOnce,
        mobileLicenseCheck,
        mobile360LicenseCheck,
        desktopLayout,
        mobileLayout,
        mobile360Layout,
        gameplayResult,
        blockedPillVisible,
        mergePopupVisibleInitially,
        mergePopupDismissed,
        mergePopupNotResurrected,
        desktopIceCheck,
        mobileIceCheck,
        desktopErrandPreviewCheck,
        desktopCancelSafe,
        mobileErrandPreviewCheck,
        desktopRaceCheck,
        mobileRaceCheck,
        desktopLeaderboardCheck,
        mobileLeaderboardCheck,
        mobile360LeaderboardCheck,
        desktopWeekendCheck,
        mobileWeekendCheck,
        mobile360WeekendCheck,
        visualPolishCheck,
      };
      console.log(JSON.stringify(report, null, 2));

      if (
        consoleErrors.length > 0 ||
        pageErrors.length > 0 ||
        desktopLicenseCheck.cardCount !== 3 ||
        desktopLicenseCheck.distinctAxes !== 3 ||
        desktopLicenseCheck.hasSaveBeforePick ||
        desktopLicenseCheck.scrollWidth > desktopLicenseCheck.clientWidth ||
        !rerollDisabledAfterOnce ||
        mobileLicenseCheck.cardCount !== 3 ||
        !mobileLicenseCheck.allCardsAndRerollInViewport ||
        mobileLicenseCheck.scrollWidth > mobileLicenseCheck.clientWidth ||
        mobile360LicenseCheck.cardCount !== 3 ||
        !mobile360LicenseCheck.allCardsAndRerollInViewport ||
        mobile360LicenseCheck.scrollWidth > mobile360LicenseCheck.clientWidth ||
        desktopLayout.canvasWidth !== 1920 ||
        desktopLayout.canvasHeight !== 1080 ||
        mobileLayout.canvasWidth !== 390 ||
        mobileLayout.canvasHeight !== 844 ||
        mobileLayout.scrollWidth > mobileLayout.clientWidth ||
        !mobileLayout.orderBubblesNoOverlap ||
        mobileLayout.hudHeightPx > 56 ||
        mobileLayout.dockBtnCount !== 5 ||
        !mobileLayout.dockBtnsAllMin48 ||
        mobile360Layout.canvasWidth !== 360 ||
        mobile360Layout.canvasHeight !== 800 ||
        mobile360Layout.scrollWidth > mobile360Layout.clientWidth ||
        !mobile360Layout.orderBubblesNoOverlap ||
        mobile360Layout.hudHeightPx > 56 ||
        mobile360Layout.dockBtnCount !== 5 ||
        !mobile360Layout.dockBtnsAllMin48 ||
        desktopLayout.orderBubbles < 1 ||
        mobileLayout.orderBubbles < 1 ||
        gameplayResult.stageScoreAfterMerge <= 0 ||
        !mergePopupVisibleInitially ||
        !mergePopupDismissed ||
        !mergePopupNotResurrected ||
        desktopIceCheck.tagCount < 3 ||
        desktopIceCheck.normalCount < 1 ||
        desktopIceCheck.warningCount < 2 ||
        desktopIceCheck.minFontPx < 12 ||
        desktopIceCheck.hasPureBlack ||
        !desktopIceCheck.noAdjacentCenterOverlap ||
        mobileIceCheck.tagCount < 3 ||
        mobileIceCheck.normalCount < 1 ||
        mobileIceCheck.warningCount < 2 ||
        mobileIceCheck.minFontPx < 12 ||
        mobileIceCheck.hasPureBlack ||
        !mobileIceCheck.noAdjacentCenterOverlap ||
        !desktopErrandPreviewCheck.plaqueVisible ||
        desktopErrandPreviewCheck.progressText !== '3/8' ||
        !desktopErrandPreviewCheck.panelVisible ||
        !desktopErrandPreviewCheck.hasBreakdownFields ||
        !desktopErrandPreviewCheck.previewCellBadgeVisible ||
        !desktopErrandPreviewCheck.panelDoesNotBlockCenter ||
        !desktopCancelSafe ||
        !mobileErrandPreviewCheck.plaqueVisible ||
        mobileErrandPreviewCheck.progressText !== '3/8' ||
        !mobileErrandPreviewCheck.panelVisible ||
        !mobileErrandPreviewCheck.previewCellBadgeVisible ||
        !mobileErrandPreviewCheck.panelDoesNotBlockCenter ||
        !mobileErrandPreviewCheck.orderBubblesNoOverlap ||
        mobileErrandPreviewCheck.scrollWidth > mobileErrandPreviewCheck.clientWidth ||
        !desktopRaceCheck.weekdayClosed ||
        !desktopRaceCheck.weekendOpen ||
        !desktopRaceCheck.hasSeedCommitment ||
        desktopRaceCheck.licenseOfferCount !== 3 ||
        !desktopRaceCheck.opponentStripVisible ||
        !desktopRaceCheck.playerStripVisible ||
        desktopRaceCheck.raceStepAfterTap < 2 ||
        desktopRaceCheck.raceMergesDone < 1 ||
        !desktopRaceCheck.resumeLabelVisible ||
        !desktopRaceCheck.weekendTimedEntered ||
        !desktopRaceCheck.noOverflow ||
        !desktopRaceCheck.mainIsolated ||
        !mobileRaceCheck.weekdayClosed ||
        !mobileRaceCheck.weekendOpen ||
        !mobileRaceCheck.hasSeedCommitment ||
        mobileRaceCheck.licenseOfferCount !== 3 ||
        !mobileRaceCheck.opponentStripVisible ||
        !mobileRaceCheck.playerStripVisible ||
        mobileRaceCheck.raceStepAfterTap < 2 ||
        mobileRaceCheck.raceMergesDone < 1 ||
        !mobileRaceCheck.resumeLabelVisible ||
        !mobileRaceCheck.weekendTimedEntered ||
        !mobileRaceCheck.noOverflow ||
        !mobileRaceCheck.mainIsolated ||
        desktopLeaderboardCheck.npcTags < 10 ||
        !desktopLeaderboardCheck.honestNoticeOk ||
        !desktopLeaderboardCheck.pinnedVisible ||
        !desktopLeaderboardCheck.rank31DisplayOk ||
        !desktopLeaderboardCheck.nonLockedBandsClean ||
        !desktopLeaderboardCheck.rank1SettleDisplayOk ||
        desktopLeaderboardCheck.minFontPx < 12 ||
        desktopLeaderboardCheck.hasPureBlack ||
        !desktopLeaderboardCheck.noOverflow ||
        !desktopLeaderboardCheck.settleSlipOk ||
        !desktopLeaderboardCheck.settleModalNoOverflow ||
        !desktopLeaderboardCheck.ownedLbCosmetic ||
        mobileLeaderboardCheck.npcTags < 10 ||
        !mobileLeaderboardCheck.honestNoticeOk ||
        !mobileLeaderboardCheck.pinnedVisible ||
        !mobileLeaderboardCheck.rank31DisplayOk ||
        !mobileLeaderboardCheck.nonLockedBandsClean ||
        !mobileLeaderboardCheck.rank1SettleDisplayOk ||
        mobileLeaderboardCheck.minFontPx < 12 ||
        mobileLeaderboardCheck.hasPureBlack ||
        !mobileLeaderboardCheck.noOverflow ||
        !mobileLeaderboardCheck.settleSlipOk ||
        !mobileLeaderboardCheck.settleModalNoOverflow ||
        !mobileLeaderboardCheck.ownedLbCosmetic ||
        mobile360LeaderboardCheck.npcTags < 10 ||
        !mobile360LeaderboardCheck.honestNoticeOk ||
        !mobile360LeaderboardCheck.pinnedVisible ||
        !mobile360LeaderboardCheck.rank31DisplayOk ||
        !mobile360LeaderboardCheck.nonLockedBandsClean ||
        !mobile360LeaderboardCheck.rank1SettleDisplayOk ||
        mobile360LeaderboardCheck.minFontPx < 12 ||
        mobile360LeaderboardCheck.hasPureBlack ||
        !mobile360LeaderboardCheck.noOverflow ||
        !mobile360LeaderboardCheck.settleSlipOk ||
        !mobile360LeaderboardCheck.settleModalNoOverflow ||
        !mobile360LeaderboardCheck.ownedLbCosmetic ||
        ![desktopWeekendCheck, mobileWeekendCheck, mobile360WeekendCheck].every(
          (w) =>
            w.forecastCheck.inViewport &&
            w.forecastCheck.noOverlapWithRace &&
            w.forecastCheck.noOverflow &&
            w.marketCheck.allInViewport &&
            w.marketCheck.noOverlap &&
            w.marketCheck.orderBubblesHidden &&
            w.marketCheck.noOverflow &&
            w.codexCheck.modalInViewport &&
            w.codexCheck.closeBtnInViewport &&
            w.codexCheck.noOverflow &&
            w.cupHudCheck.hudInViewport &&
            w.cupHudCheck.recycleBinInViewport &&
            w.cupHudCheck.noOverflow
        ) ||
        // Visual Polish §5/§6/§8 quantitative assertions (with ±1.5pt tolerance per §3, incl. ultrawide 2519x1307)
        !(['2519x1307', '1920x1080', '1440x900', '1024x768'] as const).every((k) => {
          const b = visualPolishCheck.breakpoints[k];
          const sfMin = k === '1024x768' ? 24.5 : 28.5;
          return (
            b.boardRectVw >= 56.5 &&
            b.boardRectVw <= 65.5 &&
            b.boardBottomDvh >= 0.5 &&
            b.boardBottomDvh <= 6.5 &&
            b.storefrontDvh >= sfMin &&
            b.storefrontDvh <= 35.5 &&
            b.signboardTopDvh >= 1.5 &&
            b.boardAreaPct > b.storefrontAreaPct &&
            b.boboVisibleRatio >= 0.6 &&
            b.boboChinAboveCounterPx >= 24 &&
            b.boboHeadBelowAwningPx >= 12 &&
            b.jokerGapToBoardPx <= 10 &&
            b.recycleGapToBoardPx >= 16 &&
            b.plaqueWidthVw <= 23.5 &&
            b.plaqueHeightDvh <= 14 &&
            b.rightBtnSizesOk &&
            b.rightBtnGapsOk &&
            !b.bubblesOverlap &&
            !b.boboOverlapByBubble &&
            b.noScrollbars
          );
        }) ||
        !(['390x844', '360x800'] as const).every((k) => {
          const b = visualPolishCheck.breakpoints[k];
          return (
            b.boardRectVw >= 95.0 &&
            b.boardRectVw <= 99.8 &&
            b.cellPx >= 50 &&
            b.boardBottomDvh >= 10.0 &&
            b.boardBottomDvh <= 25.0 &&
            b.boboVisibleRatio >= 0.9 &&
            b.hudBarBottomPx <= 56 &&
            b.rightBtnSizesOk &&
            !b.bubblesOverlap &&
            !b.boboOverlapByBubble &&
            b.noScrollbars
          );
        }) ||
        !visualPolishCheck.cameraFocusCheck.counterOk ||
        !visualPolishCheck.cameraFocusCheck.streetOk ||
        !visualPolishCheck.cameraFocusCheck.boardOk ||
        visualPolishCheck.mobileDvhDiff > 2 ||
        !visualPolishCheck.boundaryNoScrollOrJump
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
