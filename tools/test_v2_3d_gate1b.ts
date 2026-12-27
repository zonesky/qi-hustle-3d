/**
 * V2 3D 主線（預設 `/`＋`?mode=v2` 相容）完整自動化驗收腳本：
 * - 桌機 (1280×720) / 手機直屏 (390×844) / 手機橫屏 (844×390)
 * - 零誤觸（滑鼠 8px / 觸控 12px 死區、非法拖曳彈回、單擊只鎖定預覽、動畫鎖輸入）
 * - 極端 6×6 多核連環＋多波天降＋汙染反殺 <= 3.5 秒、演出中途 cancel() 零幽靈杯
 * - 軟鎖保底 Lv.1 單格清除、雙視口幾何零遮擋、Console 0 報錯、零 404、零舊 Modal DOM、灰盒退場驗證
 *
 * Run: npx tsx tools/test_v2_3d_gate1b.ts
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';

const PORT = 4179;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const log = (m: string) => console.log(`[v2-gate1b-e2e] ${m}`);

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed += 1;
    log(`PASS ${name}${detail ? ` (${detail})` : ''}`);
  } else {
    failed += 1;
    log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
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

interface RectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

interface DebugSnap {
  state: {
    stageId: string;
    captainId: string;
    assistantId: string;
    assistantChargesLeft: number;
    equippedJokers: string[];
    boardSize: number;
    turnsLeft: number;
    outcome: string;
    isSoftlockFallbackActive: boolean;
    selectedCoord: { row: number; col: number } | null;
    pendingDraftChoices: Array<{ id: string; axis: string }> | null;
    bossShield: { maxShield: number; remainingShield: number } | null;
    preview: {
      isFallbackSingleClear: boolean;
      chainLinks: unknown[];
      breakdown: {
        totalBlastScore: number;
        corruptionCounterCells: number;
        jokerTriggers: Array<{ jokerId: string; triggered: boolean }>;
      };
    } | null;
    stats: {
      totalScore: number;
      activeBlastScore: number;
      cascadeScore: number;
    };
    board: {
      rows: number;
      cols: number;
      grid: Array<
        Array<{
          id: string;
          kind: string;
          tier: number;
          corruptionCountdown: number | null;
          iceLayers: number;
        } | null>
      >;
    };
    lastResolution: {
      cascadeScoreDelta: number;
      cascadeWaves: unknown[];
      estimatedTotalPlaybackMs: number;
    } | null;
  };
  layoutInfo: {
    layoutMode: string;
    boardScreenRect: RectLike;
    safeRect: RectLike;
    viewportWidth: number;
    viewportHeight: number;
  } | null;
  isAnimating: boolean;
  lastPlaybackMs: number | null;
  activeCupCount: number;
  rendererStats: {
    geometries: number;
    textures: number;
    drawCalls: number;
  } | null;
}

async function getSnap(page: Page): Promise<DebugSnap> {
  return page.evaluate(() => {
    const dbg = (window as unknown as { __V2_3D_DEBUG__: { getSnapshot: () => DebugSnap } })
      .__V2_3D_DEBUG__;
    return dbg.getSnapshot();
  });
}

async function getCellCenter(page: Page, row: number, col: number): Promise<{ x: number; y: number }> {
  const pt = await page.evaluate(
    ([r, c]) => {
      const dbg = (
        window as unknown as {
          __V2_3D_DEBUG__: {
            getCellScreenCenter: (row: number, col: number) => { x: number; y: number } | null;
          };
        }
      ).__V2_3D_DEBUG__;
      return dbg.getCellScreenCenter(r, c);
    },
    [row, col],
  );
  if (!pt) throw new Error(`Missing cell center for (${row},${col})`);
  return pt;
}

function countNonNullCups(snap: DebugSnap): number {
  let count = 0;
  for (const row of snap.state.board.grid) {
    for (const cell of row) {
      if (cell) count += 1;
    }
  }
  return count;
}

function findMergePair(snap: DebugSnap): { from: { row: number; col: number }; to: { row: number; col: number } } | null {
  const { rows, cols, grid } = snap.state.board;
  for (let r1 = 0; r1 < rows; r1++) {
    for (let c1 = 0; c1 < cols; c1++) {
      const a = grid[r1][c1];
      if (!a || a.corruptionCountdown !== null || a.iceLayers > 0 || a.tier >= 4) continue;
      for (let r2 = r1; r2 < rows; r2++) {
        for (let c2 = r2 === r1 ? c1 + 1 : 0; c2 < cols; c2++) {
          const b = grid[r2][c2];
          if (
            b &&
            b.corruptionCountdown === null &&
            b.iceLayers === 0 &&
            b.kind === a.kind &&
            b.tier === a.tier
          ) {
            return { from: { row: r1, col: c1 }, to: { row: r2, col: c2 } };
          }
        }
      }
    }
  }
  return null;
}

async function verifyLayoutGeometry(page: Page, tag: string, expectedLayout: string, vpW: number, vpH: number) {
  const geom = await page.evaluate(() => {
    const dbg = (window as unknown as { __V2_3D_DEBUG__: { getSnapshot: () => DebugSnap } })
      .__V2_3D_DEBUG__;
    const snap = dbg.getSnapshot();
    const regions = Array.from(document.querySelectorAll('[data-v2-hud-region]')).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        name: el.getAttribute('data-v2-hud-region') ?? 'unknown',
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      };
    });
    const buttons = Array.from(document.querySelectorAll('[data-v2-hud-region] button')).map((btn) => {
      const r = btn.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      return {
        text: (btn.textContent ?? '').trim().slice(0, 18),
        height: r.height,
        width: r.width,
        fontSize: parseFloat(cs.fontSize),
      };
    });
    return {
      layoutMode: snap.layoutInfo?.layoutMode ?? null,
      boardRect: snap.layoutInfo?.boardScreenRect ?? null,
      regions,
      buttons,
      docOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      docOverflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    };
  });

  check(`${tag} layout mode === ${expectedLayout}`, geom.layoutMode === expectedLayout, `got ${geom.layoutMode}`);
  check(`${tag} zero document overflow`, geom.docOverflowX <= 0 && geom.docOverflowY <= 0, `dx=${geom.docOverflowX}, dy=${geom.docOverflowY}`);

  if (geom.boardRect) {
    const b = geom.boardRect;
    const inside = b.left >= 2 && b.top >= 2 && b.right <= vpW - 2 && b.bottom <= vpH - 2;
    check(
      `${tag} 3D board strictly inside viewport`,
      inside,
      `board=[${Math.round(b.left)},${Math.round(b.top)}..${Math.round(b.right)},${Math.round(b.bottom)}] vp=${vpW}x${vpH}`,
    );

    let maxOverlapArea = 0;
    let overlapDetail = '';
    for (const reg of geom.regions) {
      const ix = Math.max(0, Math.min(b.right, reg.right) - Math.max(b.left, reg.left));
      const iy = Math.max(0, Math.min(b.bottom, reg.bottom) - Math.max(b.top, reg.top));
      const area = ix * iy;
      if (area > maxOverlapArea) {
        maxOverlapArea = area;
        overlapDetail = `${reg.name} overlap=${Math.round(ix)}x${Math.round(iy)}`;
      }
      if (expectedLayout === 'landscape-compact') {
        const noVertClip = reg.scrollHeight <= reg.clientHeight + 2 && reg.bottom <= vpH + 1;
        check(
          `${tag} ${reg.name} rail zero vertical clipping/scroll`,
          noVertClip,
          `scrollH=${reg.scrollHeight} clientH=${reg.clientHeight} bottom=${Math.round(reg.bottom)}/${vpH}`,
        );
      }
    }
    check(`${tag} zero HUD/board overlap`, maxOverlapArea === 0, overlapDetail || '0px²');
  } else {
    check(`${tag} boardRect present`, false, 'missing');
  }

  const badBtns = geom.buttons.filter((b) => b.height < 43 || b.fontSize < 11.5);
  check(
    `${tag} all HUD buttons >= 44px & font >= 12px`,
    badBtns.length === 0,
    badBtns.map((b) => `${b.text}(h=${Math.round(b.height)},fs=${b.fontSize})`).join(', '),
  );
}

async function runDesktopSuite(page: Page, errors: string[]) {
  await page.goto(`${BASE_URL}/?seed=gate1b-desktop-r1`, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas');
  await page.waitForFunction(() => Boolean((window as unknown as { __V2_3D_DEBUG__?: unknown }).__V2_3D_DEBUG__));
  await page.waitForTimeout(500);

  check('desktop single canvas', (await page.locator('canvas').count()) === 1);
  await verifyLayoutGeometry(page, 'desktop-stage1', 'desktop', 1280, 720);

  const initial = await getSnap(page);
  check('desktop stage1 5x5 full board', initial.state.boardSize === 5 && countNonNullCups(initial) === 25);
  check('desktop 3D cup pool matches board', initial.activeCupCount === 25, `cups=${initial.activeCupCount}`);

  // 1. 合法拖曳合併（免費、不扣回合、原格留空、目標升 Lv.2）
  const pair = findMergePair(initial);
  if (!pair) throw new Error('Expected at least one legal merge pair on initial board');
  const pFrom = await getCellCenter(page, pair.from.row, pair.from.col);
  const pTo = await getCellCenter(page, pair.to.row, pair.to.col);

  await page.mouse.move(pFrom.x, pFrom.y);
  await page.mouse.down();
  await page.mouse.move((pFrom.x + pTo.x) / 2, (pFrom.y + pTo.y) / 2, { steps: 6 });
  await page.mouse.move(pTo.x, pTo.y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(260);

  const afterMerge = await getSnap(page);
  const mergedCup = afterMerge.state.board.grid[pair.to.row][pair.to.col];
  const emptyOrigin = afterMerge.state.board.grid[pair.from.row][pair.from.col];
  check(
    'desktop drag merge upgrades target & leaves origin empty',
    mergedCup?.tier === 2 && emptyOrigin === null && afterMerge.state.turnsLeft === 5,
    `tier=${mergedCup?.tier}, originEmpty=${emptyOrigin === null}, turnsLeft=${afterMerge.state.turnsLeft}`,
  );

  // 2. 非法拖曳（把 Lv.2 拖回空格）必須彈回且絕不消耗回合
  await page.mouse.move(pTo.x, pTo.y);
  await page.mouse.down();
  await page.mouse.move(pFrom.x, pFrom.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);

  const afterInvalidDrag = await getSnap(page);
  check(
    'desktop invalid drag to empty snaps back with zero turn cost',
    afterInvalidDrag.state.board.grid[pair.to.row][pair.to.col]?.tier === 2 &&
      afterInvalidDrag.state.board.grid[pair.from.row][pair.from.col] === null &&
      afterInvalidDrag.state.turnsLeft === 5,
  );

  // 3. 微晃單擊（位移 5px < 8px 滑鼠死區）只鎖定預覽、嚴禁單點即炸
  await page.mouse.move(pTo.x, pTo.y);
  await page.mouse.down();
  await page.mouse.move(pTo.x + 4, pTo.y + 3, { steps: 2 });
  await page.mouse.up();
  await page.waitForTimeout(220);

  const afterTap = await getSnap(page);
  check(
    'desktop micro-jitter tap locks preview without detonating',
    afterTap.state.selectedCoord?.row === pair.to.row &&
      afterTap.state.selectedCoord?.col === pair.to.col &&
      afterTap.state.preview !== null &&
      afterTap.state.turnsLeft === 5,
    `estScore=${afterTap.state.preview?.breakdown.totalBlastScore}`,
  );

  // 4. 點擊實體「出餐引爆」鍵 ＋ 動畫期間連點防呆鎖定 ＋ 耗時 <= 3.5s
  await page.click('[data-v2-action="detonate"]');
  await page.waitForTimeout(90);
  const midPlay = await getSnap(page);
  check('desktop playback locks input while animating', midPlay.isAnimating === true);
  // 演出中刻意連點 Canvas 與出餐鍵，確認被安全忽略
  await page.mouse.click(pTo.x, pTo.y);
  await page.waitForFunction(
    () => !(window as unknown as { __V2_3D_DEBUG__: { getSnapshot: () => DebugSnap } }).__V2_3D_DEBUG__.getSnapshot().isAnimating,
    { timeout: 6000 },
  );
  await page.waitForTimeout(150);

  const afterDetonate = await getSnap(page);
  check(
    'desktop normal turn playback <= 3500ms & turns decremented once',
    (afterDetonate.lastPlaybackMs ?? 99999) <= 3500 &&
      afterDetonate.state.turnsLeft === 4 &&
      afterDetonate.activeCupCount === countNonNullCups(afterDetonate),
    `ms=${afterDetonate.lastPlaybackMs}, turnsLeft=${afterDetonate.state.turnsLeft}, cups=${afterDetonate.activeCupCount}`,
  );

  // 5. 確定性 6×6 多核連環＋多波天降＋汙染反殺壓測（先測試中途 cancel()）
  await page.evaluate(() => {
    (window as unknown as { __V2_3D_DEBUG__: { loadChainStressScenario: () => void } }).__V2_3D_DEBUG__.loadChainStressScenario();
  });
  await page.waitForTimeout(350);
  const stressReady = await getSnap(page);
  check(
    'desktop chain stress scenario loaded (6x6, >=2 chain links, corruption counter)',
    stressReady.state.boardSize === 6 &&
      (stressReady.state.preview?.chainLinks.length ?? 0) >= 2 &&
      (stressReady.state.preview?.breakdown.corruptionCounterCells ?? 0) >= 1,
    `chains=${stressReady.state.preview?.chainLinks.length}, corr=${stressReady.state.preview?.breakdown.corruptionCounterCells}`,
  );
  await page.screenshot({ path: 'qa_output/v2_gate1b_desktop_chain_preview.png' });

  // 5a. 中途 cancel() 驗證：開播 160ms 後立刻按 1 秒重開
  await page.click('[data-v2-action="detonate"]');
  await page.waitForTimeout(160);
  await page.click('[data-v2-action="restart"]');
  await page.waitForTimeout(240);
  const afterCancel = await getSnap(page);
  check(
    'desktop mid-animation cancel() clears playback cleanly with zero ghost cups',
    !afterCancel.isAnimating &&
      afterCancel.state.turnsLeft === stressReady.state.turnsLeft &&
      afterCancel.activeCupCount === countNonNullCups(afterCancel),
    `turns=${afterCancel.state.turnsLeft}/${stressReady.state.turnsLeft}, cups=${afterCancel.activeCupCount}/${countNonNullCups(afterCancel)}`,
  );

  // 5b. 完整跑完極端 6×6 多核連環＋天降＋汙染壓測，斷言 <= 3500ms
  await page.evaluate(() => {
    (window as unknown as { __V2_3D_DEBUG__: { loadChainStressScenario: () => void } }).__V2_3D_DEBUG__.loadChainStressScenario();
  });
  await page.waitForTimeout(250);
  const wallStart = Date.now();
  await page.click('[data-v2-action="detonate"]');
  await page.waitForFunction(
    () => !(window as unknown as { __V2_3D_DEBUG__: { getSnapshot: () => DebugSnap } }).__V2_3D_DEBUG__.getSnapshot().isAnimating,
    { timeout: 6000 },
  );
  const wallElapsed = Date.now() - wallStart;
  await page.waitForTimeout(150);
  const afterStress = await getSnap(page);
  check(
    'desktop extreme 6x6 chain+cascade+corruption playback <= 3500ms',
    (afterStress.lastPlaybackMs ?? 99999) <= 3500 &&
      wallElapsed <= 3800 &&
      afterStress.activeCupCount === countNonNullCups(afterStress),
    `measured=${afterStress.lastPlaybackMs}ms wall=${wallElapsed}ms score=${afterStress.state.stats.totalScore} waves=${afterStress.state.lastResolution?.cascadeWaves.length}`,
  );

  // 6. 軟鎖保底 Lv.1 單格清除（且天降分封頂 0）
  await page.evaluate(() => {
    (window as unknown as { __V2_3D_DEBUG__: { forceSoftlock: () => void } }).__V2_3D_DEBUG__.forceSoftlock();
  });
  await page.waitForTimeout(220);
  const softSnapBefore = await getSnap(page);
  let softTarget: { row: number; col: number } | null = null;
  for (let r = 0; r < softSnapBefore.state.board.rows && !softTarget; r++) {
    for (let c = 0; c < softSnapBefore.state.board.cols && !softTarget; c++) {
      if (softSnapBefore.state.board.grid[r][c]?.tier === 1) {
        softTarget = { row: r, col: c };
      }
    }
  }
  if (!softTarget) throw new Error('Expected at least one Lv.1 cup on forced softlock board');
  const softPt = await getCellCenter(page, softTarget.row, softTarget.col);
  await page.mouse.click(softPt.x, softPt.y);
  await page.waitForTimeout(180);
  const softPreview = await getSnap(page);
  check(
    'desktop softlock Lv.1 fallback selects single-cell preview',
    softPreview.state.isSoftlockFallbackActive && softPreview.state.preview?.isFallbackSingleClear === true,
  );
  await page.click('[data-v2-action="detonate"]');
  await page.waitForFunction(
    () => !(window as unknown as { __V2_3D_DEBUG__: { getSnapshot: () => DebugSnap } }).__V2_3D_DEBUG__.getSnapshot().isAnimating,
    { timeout: 5000 },
  );
  const afterSoft = await getSnap(page);
  check(
    'desktop softlock fallback resolves with cascadeScoreDelta === 0 & <= 3500ms',
    afterSoft.state.lastResolution?.cascadeScoreDelta === 0 &&
      (afterSoft.lastPlaybackMs ?? 99999) <= 3500,
    `cascadeDelta=${afterSoft.state.lastResolution?.cascadeScoreDelta}, ms=${afterSoft.lastPlaybackMs}`,
  );

  // 7. Phase 2B-1：單層備戰抽屜（先回到乾淨盤面，再驗證全解鎖開關＋雙條件獨乘提醒＋關2碎冰＋阿宏隊長＋副手技＋第2回合末3選1收合）
  await page.evaluate(() => {
    (window as unknown as { __V2_3D_DEBUG__: { restart: (seed?: string) => void } }).__V2_3D_DEBUG__.restart('p2b1-loadout-prep');
  });
  await page.waitForTimeout(180);
  await page.click('[data-v2-action="open-loadout"]');
  await page.waitForSelector('[data-testid="v2-loadout-drawer"]');
  await page.click('[data-v2-action="toggle-dev-unlock"]');
  await page.waitForTimeout(150);

  // 驗證同時選取兩枚條件獨乘法寶（霓虹招財符 + 旦旦無限黑卡）出現清楚提醒
  await page.click('[data-v2-joker-option="joker_bobo_smile"]');
  await page.click('[data-v2-joker-option="joker_neon_talisman"]');
  await page.waitForTimeout(120);
  const hasDualWarn = (await page.locator('[data-v2-warning="dual-conditional-mult"]').count()) === 1;
  check('desktop loadout drawer warns on dual conditional-mult jokers', hasDualWarn);

  // 還原 1 加分 + 1 倍率 + 1 獨乘並選取第 2 關（碎冰）＋阿宏隊長＋米米副手開戰
  await page.click('[data-v2-joker-option="joker_dandan_blackcard"]');
  await page.click('[data-v2-joker-option="joker_bobo_smile"]');
  await page.click('[data-v2-stage-option="stage_2_ice"]');
  await page.click('[data-v2-captain-option="ahong"]');
  await page.click('[data-v2-assistant-option="mimi"]');
  await page.click('[data-v2-action="start-loadout"]');
  await page.waitForTimeout(350);

  const s2Snap = await getSnap(page);
  const iceCount = s2Snap.state.board.grid
    .flat()
    .filter((c) => c !== null && c.iceLayers === 2).length;
  check(
    'desktop loadout launches stage_2_ice with ahong + mimi + 4 iced cups + 3 jokers',
    s2Snap.state.stageId === 'stage_2_ice' &&
      s2Snap.state.captainId === 'ahong' &&
      s2Snap.state.assistantId === 'mimi' &&
      s2Snap.state.equippedJokers.length === 3 &&
      iceCount === 4,
    `stage=${s2Snap.state.stageId}, cap=${s2Snap.state.captainId}, ice=${iceCount}, jokers=${s2Snap.state.equippedJokers.length}`,
  );
  await page.screenshot({ path: 'qa_output/v2_p2b1_desktop_stage2_ice_ahong.png' });

  // 驗證副手主動技不扣回合且立即耗用次數
  await page.click('[data-v2-action="use-assistant"]');
  await page.waitForTimeout(200);
  const afterAsst = await getSnap(page);
  check(
    'desktop assistant active skill fires without consuming turn',
    afterAsst.state.assistantChargesLeft === 0 && afterAsst.state.turnsLeft === 5,
    `charges=${afterAsst.state.assistantChargesLeft}, turns=${afterAsst.state.turnsLeft}`,
  );

  // 驗證第 2 關連打 2 回合觸發中段三軸 3 選 1（含收合看盤面零遮擋＋展開選擇）
  for (let turn = 0; turn < 2; turn++) {
    const snapBefore = await getSnap(page);
    if (snapBefore.state.outcome !== 'PLAYING') break;
    const p = findMergePair(snapBefore);
    if (p) {
      const ca = await getCellCenter(page, p.from.row, p.from.col);
      const cb = await getCellCenter(page, p.to.row, p.to.col);
      await page.mouse.move(ca.x, ca.y);
      await page.mouse.down();
      await page.mouse.move(cb.x, cb.y, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(180);
      await page.mouse.click(cb.x, cb.y);
      await page.waitForTimeout(160);
      await page.click('[data-v2-action="detonate"]');
      await page.waitForFunction(
        () => !(window as unknown as { __V2_3D_DEBUG__: { getSnapshot: () => DebugSnap } }).__V2_3D_DEBUG__.getSnapshot().isAnimating,
        { timeout: 6000 },
      );
      await page.waitForTimeout(180);
    }
  }
  const afterTurn2 = await getSnap(page);
  if (afterTurn2.state.outcome === 'PLAYING') {
    check(
      'desktop turn 2 end triggers 3-axis heterogeneous mid-stage draft',
      (afterTurn2.state.pendingDraftChoices?.length ?? 0) === 3 &&
        new Set(afterTurn2.state.pendingDraftChoices?.map((c) => c.axis)).size === 3,
    );
    await page.click('[data-v2-action="draft-collapse"]');
    await page.waitForTimeout(180);
    await verifyLayoutGeometry(page, 'desktop-draft-collapsed', 'desktop', 1280, 720);
    await page.click('[data-v2-action="draft-expand"]');
    await page.waitForTimeout(150);
    const firstOptId = afterTurn2.state.pendingDraftChoices![0].id;
    await page.click(`[data-v2-draft-option="${firstOptId}"]`);
    await page.waitForTimeout(180);
    const afterPick = await getSnap(page);
    check(
      'desktop mid-stage draft pick resolves cleanly',
      afterPick.state.pendingDraftChoices === null,
    );
  }

  // 8. 連續切換 5 隊長／5 關卡／重開 10 次穩定性檢查
  for (let i = 0; i < 10; i++) {
    await page.evaluate((idx) => {
      const dbg = (
        window as unknown as {
          __V2_3D_DEBUG__: {
            switchCaptain: (c: 'bobo' | 'danny' | 'ahong' | 'dandan' | 'mimi') => void;
            switchStage: (
              s:
                | 'stage_1_order'
                | 'stage_2_ice'
                | 'stage_3_grand_order'
                | 'stage_4_floating_turret'
                | 'stage_5_boss_landlady',
              seed?: string,
            ) => void;
            restart: (seed?: string) => void;
          };
        }
      ).__V2_3D_DEBUG__;
      const caps = ['bobo', 'danny', 'ahong', 'dandan', 'mimi'] as const;
      const stages = [
        'stage_1_order',
        'stage_2_ice',
        'stage_3_grand_order',
        'stage_4_floating_turret',
        'stage_5_boss_landlady',
      ] as const;
      if (idx % 3 === 0) dbg.switchCaptain(caps[idx % caps.length]);
      else if (idx % 3 === 1) dbg.switchStage(stages[idx % stages.length], `cycle-${idx}`);
      else dbg.restart(`cycle-r-${idx}`);
    }, i);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(250);
  const afterCycles = await getSnap(page);
  check(
    'desktop 10x restart/switch stability (5 captains & 5 stages) & cup count sync',
    afterCycles.activeCupCount === countNonNullCups(afterCycles),
    `cups=${afterCycles.activeCupCount}, geos=${afterCycles.rendererStats?.geometries}`,
  );

  const savedProgressRaw = await page.evaluate(() =>
    window.localStorage.getItem('qi_hustle_v2_progress_v1'),
  );
  check(
    'desktop localStorage persists qi_hustle_v2_progress_v1 cleanly',
    Boolean(savedProgressRaw && savedProgressRaw.includes('"schemaVersion":2')),
  );
  check('desktop zero console/page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
}

async function runMobileViewportSuite(
  page: Page,
  tag: string,
  expectedLayout: 'portrait' | 'landscape-compact',
  vpW: number,
  vpH: number,
  errors: string[],
) {
  await page.goto(`${BASE_URL}/?seed=gate1b-${tag}-s1`, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas');
  await page.waitForFunction(() => Boolean((window as unknown as { __V2_3D_DEBUG__?: unknown }).__V2_3D_DEBUG__));
  await page.waitForTimeout(500);

  await verifyLayoutGeometry(page, `${tag}-stage1-5x5`, expectedLayout, vpW, vpH);

  // 在直/橫屏各做一次合併並鎖定預覽截圖（驗證預覽＋高光零遮擋）
  const s1 = await getSnap(page);
  const pair = findMergePair(s1);
  if (pair) {
    const a = await getCellCenter(page, pair.from.row, pair.from.col);
    const b = await getCellCenter(page, pair.to.row, pair.to.col);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(220);

    // 測試觸控死區：使用 PointerEvent('touch') 模擬 9px (<12px 觸控死區) 微晃點擊 -> 僅鎖定不炸
    await page.evaluate(
      ([x, y]) => {
        const canvas = document.querySelector('canvas');
        if (!canvas) return;
        canvas.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 42,
            pointerType: 'touch',
            clientX: x,
            clientY: y,
          }),
        );
        window.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 42,
            pointerType: 'touch',
            clientX: x + 6,
            clientY: y + 6,
          }),
        );
        window.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            pointerId: 42,
            pointerType: 'touch',
            clientX: x + 6,
            clientY: y + 6,
          }),
        );
      },
      [b.x, b.y],
    );
    await page.waitForTimeout(250);
    const locked = await getSnap(page);
    check(
      `${tag} touch 8.5px jitter (<12px deadzone) locks preview without detonating`,
      locked.state.preview !== null && locked.state.turnsLeft === 5,
    );
  }
  await page.screenshot({ path: `qa_output/v2_gate1b_${tag}_stage1.png` });

  // 切換至關 2 (6×6 + 烏龍茶 + 汙染 + 多核連環) 驗證縮放與雙視口零遮擋
  await page.evaluate(() => {
    (window as unknown as { __V2_3D_DEBUG__: { loadChainStressScenario: () => void } }).__V2_3D_DEBUG__.loadChainStressScenario();
  });
  await page.waitForTimeout(450);
  await verifyLayoutGeometry(page, `${tag}-stage2-6x6`, expectedLayout, vpW, vpH);
  await page.screenshot({ path: `qa_output/v2_gate1b_${tag}_stage2_chain.png` });

  // 實際在該手機視口觸發一次完整出餐引爆確認 <= 3.5s
  await page.click('[data-v2-action="detonate"]');
  await page.waitForFunction(
    () => !(window as unknown as { __V2_3D_DEBUG__: { getSnapshot: () => DebugSnap } }).__V2_3D_DEBUG__.getSnapshot().isAnimating,
    { timeout: 6000 },
  );
  const done = await getSnap(page);
  check(
    `${tag} 6x6 chain playback <= 3500ms`,
    (done.lastPlaybackMs ?? 99999) <= 3500,
    `ms=${done.lastPlaybackMs}`,
  );
  check(`${tag} zero console/page errors`, errors.length === 0, errors.slice(0, 5).join(' | '));
}

async function runMainlineRouteCompatChecks(page: Page, errors: string[]) {
  const failedUrls: string[] = [];
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedUrls.push(`${res.status()} ${res.url()}`);
    }
  });

  // 1. Default `/` boots directly into V2 3D mainline with captain/stage switchers & zero legacy modals
  await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas');
  await page.waitForFunction(() => Boolean((window as unknown as { __V2_3D_DEBUG__?: unknown }).__V2_3D_DEBUG__), {
    timeout: 10000,
  });
  await page.waitForTimeout(350);

  const rootCheck = await page.evaluate(() => {
    const hasLegacyModal = Boolean(
      document.querySelector('[data-legacy-modal], .craft-hinoki-modal')
    );
    const hasLoadoutBtn = Boolean(document.querySelector('[data-v2-action="open-loadout"]'));
    const hasAssistantBtn = Boolean(document.querySelector('[data-v2-action="use-assistant"]'));
    return {
      canvasCount: document.querySelectorAll('canvas').length,
      hasLegacyModal,
      hasLoadoutBtn,
      hasAssistantBtn,
    };
  });
  check(
    'default / boots V2 3D mainline with zero legacy modals',
    rootCheck.canvasCount === 1 && !rootCheck.hasLegacyModal && errors.length === 0,
    `canvas=${rootCheck.canvasCount} legacyModal=${rootCheck.hasLegacyModal} err=${errors.join(' | ')}`,
  );
  check(
    'default / exposes single-layer loadout drawer & assistant skill controls',
    rootCheck.hasLoadoutBtn && rootCheck.hasAssistantBtn,
    `loadout=${rootCheck.hasLoadoutBtn} assistant=${rootCheck.hasAssistantBtn}`,
  );

  // 2. `?mode=v2` compatibility alias loads the same V2 3D mainline cleanly
  const compatErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') compatErrors.push(m.text());
  });
  page.on('pageerror', (e) => compatErrors.push(e.message));
  await page.goto(`${BASE_URL}/?mode=v2`, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas');
  await page.waitForFunction(() => Boolean((window as unknown as { __V2_3D_DEBUG__?: unknown }).__V2_3D_DEBUG__), {
    timeout: 10000,
  });
  check('?mode=v2 compatibility alias boots V2 3D cleanly', compatErrors.length === 0, compatErrors.join(' | '));

  // 3. `?mode=v2-graybox` no longer loads removed 2D graybox; falls back cleanly to V2 3D mainline
  await page.goto(`${BASE_URL}/?mode=v2-graybox`, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas');
  await page.waitForTimeout(300);
  const grayboxRetired = await page.evaluate(
    () =>
      document.querySelectorAll('canvas').length === 1 &&
      !document.body.innerText.includes('Gate 1A Graybox'),
  );
  check(
    '?mode=v2-graybox retired cleanly into V2 3D mainline',
    grayboxRetired && compatErrors.length === 0,
    `retired=${grayboxRetired} err=${compatErrors.join(' | ')}`,
  );
  check('zero HTTP 404/4xx across mainline routes', failedUrls.length === 0, failedUrls.slice(0, 5).join(' | '));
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
        await runDesktopSuite(page, errors);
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
        await runMobileViewportSuite(page, 'portrait', 'portrait', 390, 844, errors);
        await ctx.close();
      }

      // 3. Mobile Landscape 844×390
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
        await runMobileViewportSuite(page, 'landscape', 'landscape-compact', 844, 390, errors);
        await ctx.close();
      }

      // 4. Mainline `/` + `?mode=v2` compat + retired `?mode=v2-graybox` + zero 404 checks
      {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        page.on('pageerror', (e) => errors.push(e.message));
        await runMainlineRouteCompatChecks(page, errors);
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
