# AGENTS.md — qi-hustle-3d（全螢幕 2.5D 立體紙雕微縮模型箱遊戲）

本專案從 `qi-hustle` 移植純底層遊戲機制（`src/types/*`, `src/data/*`, `src/engine/*`, `src/store/*`, `src/audio/*`）與手作紙雕素材（`public/assets/*`, `public/audio/*`），**徹底捨棄舊版多欄 HTML 網頁排版**，打造 100% 全螢幕（`100vw × 100dvh`）的 Three.js 2.5D 立體紙雕遊戲世界。

## 核心設計紅線
1. **零網頁感（Game-First, Not Web Page）**：
   - 全螢幕由單一滿版 Three.js Canvas 鋪滿 `100vw × 100dvh`；嚴禁左右雙欄網頁卡片版面、嚴禁整條頂部網頁 Header Bar、嚴禁把 3D 畫面關在圓角矩形框裡、嚴禁 HTML 虛線「空槽」表格框。
   - 所有世界物件皆為 3D 實體化或直接掛載於 3D 錨點：主合併棋盤（最大面積核心操作區）、波波與 3 位顧客立牌站於多層景深茶舖櫃台前後、顧客點單直接掛在顧客 3D 頭頂／身旁、法寶（Jokers）站立於棋盤上緣 3D 木槽架、回收區為盤側 3D 紅木回收盆。
   - 僅保留極簡透明懸浮遊戲角標（左上木牌：天數／步數／靈石進度／金幣；右上圓形立體紙雕鈕：衣櫃／圖鑑／設定）與手作紙板質感之遊戲彈窗。
2. **無頭引擎保護**：`src/engine/*` 與 `src/data/*` 為已平衡驗證的遊戲核心，非必要不改核心規則數值。
3. **視覺與字體**：全局字體 `Noto Sans TC`，數字 `tabular-nums`，描邊墨色 `#4A3525`（禁純黑 `#000000`），所有互動與數字字級 `>= 12px`。
4. **世界觀稱呼**：女性（`她`）=`bobo`（波波）、`dandan`（旦旦）、`mimi`（米米）；男性（`他`）=`ahong`（阿宏）、`danny`（丹尼）。對話每句 `<= 35` 字、禁文言文。
5. **3D 美術與電影級 VFX 質感硬性規範（嚴禁小畫家幾何 / AI Slop）**：
   - **禁止素色幾何拼湊**：嚴禁使用無貼圖純色基本幾何（如多面體球當樹、純色圓當湖、白底方塊 Canvas2D 貼圖當核心演出物件）來充當場景或特效；所有背景與主要物件必須優先使用專案精繪微縮美術資產（`public/assets/papercraft/*`、`public/assets/diorama/*`）或自訂 GLSL 質感著色器。
   - **標準電影級 WebGL VFX 管線**：凡涉及高潮演出、扭蛋、大招、開箱與重要場景氛圍，一律採用 **`pmndrs/postprocessing`**（Half-Float HDR ＋ Selective Mipmap Bloom ＋ ACES Filmic 色調映射 ＋ 衝擊色散 Chromatic Aberration）搭配 **`three.quarks`**（GPU 批處理粒子／星塵／爆炸旋渦）與自訂 HDR Ribbon／水面折射 Shader；禁止為追求「零外部套件」而降級視覺品質。
   - **生圖協作策略（分級使用，禁依賴免費層 429 MCP）**：
     - **少量關鍵場景／主視覺（1–3 張）**：優先採「**網頁版 Gemini ＋ `Downloads` 自動接手流**」——Agent 提供可直接複製的 Prompt、比例與風格參考圖，使用者於網頁版 Gemini 生圖下載至 `C:\Users\User\Downloads\`，Agent 自 `/mnt/c/Users/User/Downloads/` 讀取、目視品檢並轉 `.webp` 接進 `public/assets/`。
     - **多張批次素材（4 張以上）**：改採內建 **`image-generator`（Nano Banana）單張序列生圖**（嚴禁同時併發多支生圖子代理以免觸發 `503`），逐張目視驗收後再放入 `public/assets/`。
   - **電影級音效／配樂生成規範（ElevenLabs MCP 免費共享佇列限制）**：
     - 遊戲高潮音效與配樂優先透過已連接的 **`elevenlabs` MCP**（`eleven_text_to_sound_v3`／`eleven_music_v2_5`）生成並轉碼存入 `public/audio/`，禁止回退為乾癟的純 Web Audio 蜂鳴器合成音。
     - **免費共享佇列（`free_shared`）硬性紀律**：一律指定 `generations_count: 1`、**嚴格單條序列生成（每次只跑 1 條）**，必須等 `creative_get_flow_run_status` 回傳 `all_completed: true` 才啟動下一條；嚴禁併發多條或使用預設 4 takes；若遇 `free_shared` 暫時忙碌，絕不在同回合連撞，間隔 `>= 15s` 再續跑。

## 主架構
- 完整世界觀與系統藍圖見 `docs/ARCHITECTURE.md`（母文件：GitHub Issue #9）。
- 所有新系統、新內容、新任務包必須先引用 `docs/ARCHITECTURE.md` 並通過**世界觀檢核**（它在世界裡是什麼、為什麼在茶舖出現、與哪個角色或故事有關），再談數值與機制。
- 所有文案嚴格遵守 `src/data/narrative/worldview_rules.json`：單句 `<= 35` 字、禁文言文、四拍結構（底層痛點起手 → 修仙荒誕反差 → 顏藝崩壞吐槽 → 溫馨／好笑收尾）、代名詞鎖定（波波／旦旦／米米為「她」，阿宏／丹尼為「他」）。

## 開發執行與測試規範（節省 Token）
- 開發完成後要啟動伺服器（含手機區網測試）或執行自動化測試時，**一律直接執行專案內建腳本**，避免重複手動查 IP／`portproxy`／拼湊指令：
  - 啟動電腦＋手機區網伺服器：`npm run dev:lan`（或 `./tools/dev_lan.sh`）
  - 建置＋Playwright 桌面／手機測試後自動啟動：`npm run dev:lan:test`
  - 只執行建置＋Playwright 測試：`npm run test:e2e`
  - 僅檢查區網網址與 WSL2 `portproxy` 狀態：`./tools/dev_lan.sh --check`
