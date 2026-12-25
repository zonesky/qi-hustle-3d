# AGENTS.md — qi-hustle-3d（全螢幕 2.5D 微縮模型箱修仙茶舖遊戲）

本專案打造 100% 全螢幕（`100vw × 100dvh`）的 Three.js 2.5D 微縮模型箱修仙茶舖遊戲。所有視覺、架構與玩法改動必須同時遵守本檔、`docs/ARCHITECTURE.md`、`docs/UI_ART_DIRECTION.md` 與 `src/engine/AGENTS.md`。

## 1. 核心視覺與反 AI Slop 硬性紅線
1. **單一美術聖經（3D 消光微縮公仔 ＋ 手作台味和紙／檜木紙札 UI）**：
   - 3D 場景、角色立牌與道具一律對齊消光 3D 微縮公仔／模型箱質感（`docs/UI_ART_DIRECTION.md`、`src/data/art_tokens.json`、`tools/comfy/style_bible.json`），嚴禁混入無貼圖素色幾何（純色多面體當樹、白底方塊當演出物）或塑膠感高光。
   - **2D UI／HUD 反 AI Slop 禁令**：嚴禁裸寫通用 Tailwind SaaS 白底圓角卡（如 `rounded-3xl bg-white`）、嚴禁在主 HUD／主按鈕裸用細線 `lucide-react` 圖示替代手作圖示；所有彈窗與按鈕必須共用 `src/ui/kit/` 手作和紙／檜木／朱紅印章／點單紙條元件與 `ModalStack`（含 `Escape` 關閉、Focus Trap 與 `env(safe-area-inset-*)`）。
2. **零網頁感（Game-First, Not Web Page）**：
   - 單一滿版 Three.js Canvas 鋪滿全螢幕；嚴禁左右雙欄網頁排版、頂部整條 Header Bar 或把 3D 畫面框進圓角矩形盒。
   - 所有世界物件皆實體化或掛載於 3D 錨點：主合併棋盤、茶舖櫃台前後的波波與顧客立牌、顧客頭頂手搖點單紙條、棋盤上緣法寶木槽架、盤側紅漆木回收盆、以及可直接點擊的 3D 公告欄與機緣扭蛋機（**嚴禁在茶舖屋簷上方堆疊多顆白色懸浮膠囊按鈕**）。
   - 全局字體 `Noto Sans TC`，數字 `tabular-nums`，描邊墨色 `#4A3525`（禁純黑 `#000000`），所有互動與數字字級 `>= 12px`。
3. **電影級 WebGL VFX 管線**：
   - 高潮演出、扭蛋、大招與場景氛圍一律採用 `pmndrs/postprocessing`（Half-Float HDR ＋ Selective Mipmap Bloom ＋ ACES Filmic ＋ 衝擊色散）搭配 `three.quarks` GPU 粒子與自訂 GLSL Shader；禁止為省外部套件而降級視覺品質。

## 2. Three.js 與遊戲工程紀律（對齊 `awesome-gamedev-agent-skills`）
- 開發與重構時遵循已安裝的 9 個本機遊戲開發技能（`threejs-scene-setup`、`threejs-materials-lighting`、`web-game-playtest`、`game-ui-ux`、`game-visuals`、`game-feel`、`camera-systems`、`performance-optimization`、`create-game-assets`）：
  - **渲染迴圈與資源釋放**：使用 `THREE.Timer`（接 `document` visibility）＋ `renderer.setAnimationLoop`（禁用棄用的 `THREE.Clock`）；所有 Geometry／Material／Texture／RenderTarget 必須註冊於釋放清單並於 `dispose()` 徹底清零，嚴防 GPU 記憶體洩漏。
  - **PBR 色域與打光**：彩色貼圖標記 `THREE.SRGBColorSpace`、資料貼圖維持線性；陰影使用 `PCFShadowMap` 並緊貼遊戲區間設定 shadow camera；維持主光源聚光與粗糙度分層，避免整體米黃色糊一片。
  - **相機與構圖**：使用幀率無關阻尼 `1 - exp(-rate * dt)`，並夾限視口邊界（桌機與直向手機皆不得露出舞台外空白屋頂）。
  - **手感與效能預算**：回饋統一分 `small / medium / large` 三級並支援 `prefers-reduced-motion`；行動端 `devicePixelRatio` 上限 `1.5`（桌機 `2`），維持 60 FPS（16.67ms）預算。
  - **無頭引擎保護**：`src/engine/*` 與 `src/data/*` 為已驗證核心，非必要不改動平衡數值；引擎細則見 `src/engine/AGENTS.md`。

## 3. 世界觀與文案鎖定
- 所有新系統與內容須先引用 `docs/ARCHITECTURE.md` 通過**世界觀檢核**（在世界裡是什麼、為何出現在茶舖、與哪位角色有關）。
- 文案嚴格遵守 `src/data/narrative/worldview_rules.json`（v1.9.0）：每句 `<= 35` 字、禁文言文與龍傲天語氣、四拍結構（底層痛點 → 修仙荒誕反差 → 顏藝吐槽 → 溫馨／好笑收尾）。
- **8 位角色性別代名詞鎖定**：
  - 女性（`她`）：`bobo`（波波）、`dandan`（旦旦）、`mimi`（米米）、`landlady_turtle`（包租婆靈龜）
  - 男性（`他`）：`ahong`（阿宏）、`danny`（丹尼）、`sword_immortal`（劍仙）、`master`（師父）

## 4. 素材與音效協作規範
- **生圖分級策略（禁依賴免費層 429 MCP）**：
  - **少量主視覺／背景（1–3 張）**：採「網頁版 Gemini ＋ `Downloads` 接手流」——提供精準 Prompt 與比例，由使用者下載至 `C:\Users\User\Downloads\`，Agent 自 `/mnt/c/Users/User/Downloads/` 目視品檢並轉 `.webp` 整合。
  - **批次素材（4 張以上）**：採內建 `image-generator`（Nano Banana）**單張序列生圖**（嚴禁併發以免 503），逐張驗收後放入 `public/assets/`。
- **音效／配樂（ElevenLabs MCP）**：高潮音效與配樂優先以 `elevenlabs` MCP（`eleven_text_to_sound_v3`／`eleven_music_v2_5`）產製存入 `public/audio/`，禁回退為乾癟蜂鳴器；免費共享佇列（`free_shared`）硬性規定 `generations_count: 1`、**嚴格每次單條序列生成**，等 `all_completed: true` 再跑下一條，遇忙碌間隔 `>= 15s`。

## 5. 開發伺服器與自動化驗證指令
一律直接呼叫內建腳本，避免手動拼湊 IP／`portproxy`／測試串接：
- 啟動電腦＋手機區網伺服器：`npm run dev:lan`（或 `./tools/dev_lan.sh`）
- 檢查區網網址與 WSL2 `portproxy`：`./tools/dev_lan.sh --check`
- 僅跑全套無頭單元測試：`npm run test:unit`（執行 `npx tsx tools/run_unit_tests.ts`）
- 建置＋全套單元＋Playwright 桌機／手機 E2E：`npm run test:e2e`
- 建置＋測試通過後自動啟動區網伺服器：`npm run dev:lan:test`
- 扭蛋劇場專項 E2E：`npx tsx tools/test_gacha_theater_e2e.ts`
