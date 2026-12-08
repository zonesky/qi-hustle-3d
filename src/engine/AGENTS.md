# src/engine/AGENTS.md — 無頭遊戲引擎規範

本目錄規則適用 `src/engine/*`（Agent B 專屬寫入邊界；跨型別契約需由 Agent A 修改 `src/types/*` 與 `src/data/*`）。必讀規格書：`docs/02_GAMEPLAY_ENGINE.md`，數值調參請載入 `qi-roguelike-balance` skill。

## 強制技術紅線

1. **無頭引擎完全隔離**
   - 嚴禁 `import` React、DOM API 或 `window`；必須可直接以 `npx tsx` 於 Node.js 獨立執行（含 `tools/balance_sim.ts` 模擬）。
   - **嚴禁使用 `Math.random()`**：所有隨機抽樣、掉落、生成與洗牌一律使用可序列化狀態的 `src/engine/prng.ts`。

2. **可變不規則盤面（`VOID` Mask）**
   - 嚴禁寫死 `6×7` 或任何固定矩形維度。
   - 一律採用 `Bounding Box + VOID Mask` 與 `asciiMap: string[]`（上限 `8×8`）。
   - 相鄰掃描、雷擊判定、重力掉落補位、`detectSoftlock()` 與 Joker 空格加成**必須剔除 `terrain === 'VOID'`**。

3. **步數消耗與防死局機制**
   - 點擊工作台（Spawner）消耗 `-1 步`。
   - 合併（Merge）、黑暗料理、交單（Order Submit）、交換、回收均為 `0 步`。
   - `stepsLeft === 0` 時必須保留「收割寬限」（允許場上可合併／可交單操作完成結算）。
   - 每次狀態回到 `IDLE` 必須執行 `detectSoftlock()`。

4. **計分公式與雙經濟分離**
   - 嚴格遵守：`(基礎靈石 + Σ加法靈石) × (基礎倍率 + Σ加法倍率) × Π乘法倍率`。
   - Joker（法寶）由左至右依序觸發，且資料結構必須支援左右拖曳排序。
   - 嚴格分離「營業業績（單局結算目標）」與「手頭零用錢（局外／商店貨幣）」。
