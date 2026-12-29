# 網路小說 AI 翻譯與加密靜態閱讀器

本專案整合 **通用網頁小說爬蟲**、**專有名稱術語表**、**本地 Ollama (`Sakura-7B-Qwen2.5`) 翻譯管線**，以及可部署至 **GitHub Pages** 且具備 **建置期 AES-256-GCM 靜態密碼保護** 的 **Next.js 閱讀器網站**。

## 目錄結構

```text
├── novels/                   # 小說原文、譯文、中繼資料與術語表
│   └── <novel_slug>/
│       ├── meta.json         # 小說標題、作者、章節狀態索引
│       ├── glossary.json     # 專有名稱術語表
│       ├── raw/              # 抓取的原文 .md
│       └── translated/       # 翻譯後的中文 .md
├── pipeline/                 # Python 抓取與翻譯管線
└── web/                      # Next.js 靜態閱讀器網站
```

---

## 1. 環境安裝

### Python 翻譯管線
```powershell
uv sync --dev
Copy-Item .env.example .env
```
請編輯 `.env`，設定您的 `OLLAMA_MODEL`（例如 `sakura-7b-qwen2.5`）與閱讀器加密密碼 `READER_PASSWORD`。

### Next.js 閱讀器網站
```powershell
cd web
npm install
```

---

## 2. 使用流程

### 互動式選單（推薦）
直接執行不帶參數的指令即可進入互動式選單，依序操作抓取、術語表、翻譯與網站建置：
```powershell
uv run ero-novel
```

### 指令列操作（進階／批次自動化）

### 步驟一：抓取小說章節
抓取單章：
```powershell
uv run ero-novel scrape "https://example.com/novel/1" --novel my-novel --title "我的小說" --chapter 1
```
從目錄頁批次抓取（支援斷點續抓）：
```powershell
uv run ero-novel scrape-toc "https://example.com/novel/" --novel my-novel --title "我的小說" --limit 10
```

### 步驟二：建立或更新專有名稱術語表
使用本地 Ollama（預設 `huihui_ai/qwen2.5-abliterate:14b`，可於 `.env` 的 `OLLAMA_GLOSSARY_MODEL` 設定）自動抽取專有名詞並寫入 `glossary.json`：
```powershell
uv run ero-novel glossary extract --novel my-novel
```
（若只想預覽不寫入可加 `--dry-run`，若要離線純片假名掃描可加 `--regex-only`。）
新增或更新術語（翻譯時將自動注入 Prompt，並在 OpenCC 繁簡轉換時鎖定不被改寫）：
```powershell
uv run ero-novel glossary add --novel my-novel --src "アリス" --dst "愛麗絲" --info "女主角"
```

### 步驟三：使用本地 Ollama (`Sakura-7B-Qwen2.5`) 翻譯
請先確認 Ollama 已啟動且已載入模型，接著執行：
```powershell
uv run ero-novel translate --novel my-novel
```
查看抓取與翻譯進度：
```powershell
uv run ero-novel status --novel my-novel
```

---

## 3. 本地預覽與 GitHub Pages 部署

### 本地建置與預覽
`npm run build` 會先讀取 `READER_PASSWORD` 將 `novels/` 內的索引與譯文加密至 `web/public/data/`，再匯出純靜態網站至 `web/out/`：
```powershell
cd web
npm run build
npm run start
```

### 部署至 GitHub Pages
1. 在 GitHub Repository 的 **Settings → Secrets and variables → Actions** 新增 Secret：`READER_PASSWORD`。
2. 在 **Settings → Pages** 將 Source 設為 **GitHub Actions**。
3. 推送至 `main` 分支後，`.github/workflows/deploy-pages.yml` 會自動加密小說資料並部署靜態網站。
