# src/engine-v2/AGENTS.md — V2 無頭遊戲引擎規範

本目錄規範適用 `src/engine-v2/*`（純無頭確定性遊戲邏輯核心）。設計規格見 `docs/overhaul-spec.md`；修改後必須執行 `npm run test:unit` 與 `npx tsx tools/sim_engine_v2.ts` 確認確定性單元測試與數值健康紅線全數通過。

## 強制技術紅線

1. **無頭引擎完全隔離**
   - 嚴禁 `import` React、Three.js、`src/scene/*`、`src/v2-3d/*`、DOM API 或 `window`；必須可直接以 `npx tsx` 於 Node.js 獨立執行。
   - **嚴禁使用 `Math.random()`**：所有隨機抽樣、生成與補料一律使用可序列化狀態的 `src/engine-v2/prng.ts`。

2. **盤面零誤觸與免費合併硬規則**
   - 僅暴露同類同階合併（`MERGE`）、鎖定目標（`SELECT_TARGET`）、取消鎖定（`CLEAR_SELECTION`）與確認出餐引爆（`CONFIRM_BLAST`），**嚴禁**提供空移（`MOVE`）與換位（`SWAP`）。
   - 合併留出空格不即時補料；高階炸彈杯（Lv.2+）免疫重力天降自動連消與自動升階。

3. **單格覆蓋率計分與天降收斂紅線**
   - 爆炸範圍覆蓋率倍率 `solidCoverageMult = 0.5 + 0.5 × (solidCount / totalFootprintCount)`；全實心零空格觸發可熱調滿格加權（`+25%`）。
   - Lv.1 天降連消上限 `maxCascadeWaves = 4`，天降只獎不罰；軟鎖保底（`!hasAnyBombCup && !hasAnyLegalMerge`）允許單格清除 Lv.1 且該回合天降得分封頂 `0`。

4. **分波確定性事件流**
   - 每次 `CONFIRM_BLAST` 必須輸出完整結構化事件流：`BlastWave` → `DropWave` → `CascadeWave[]`，供 3D 表現層（`src/v2-3d/v2PlaybackRunner.ts`）以 `<= 3.5 秒` 節奏逐波演出。
