# trip-page-kit

把 Excel 或 Notion 整理好的行程，轉成手機用的互動行程網頁。產出的是單一 HTML 檔，不需要伺服器，傳給同行的人用瀏覽器打開就能用。

**線上使用：** https://yunyuhu.github.io/trip-page-kit/

## 產出的行程網頁

| 分頁 | 內容 |
|---|---|
| 行程 | 每天的行程與示意地圖；可以勾選完成、在主選與備選之間切換、一鍵換成雨天版 |
| 預訂 | 航班、住宿、入境須知、出發前待辦清單 |
| 攜帶 | 攜帶清單、禁帶物品整理；目的地是[禁帶物品分析器](https://github.com/Yunyuhu/prohibited-items-analyzer)收錄的國家時，附上禁帶物品查詢，每條結論附出處與查證日期 |
| 費用 | 依匯率換算總計與每人金額，金額可以直接修改 |
| 常用語 | 當地語言常用語與發音播放 |
| 入境表 | 給入境審查看的英文行程表，可以列印 |

勾選與修改會存在使用者自己裝置的瀏覽器裡。

## 怎麼用

1. 在轉換器頁面下載「空白範本」或「首爾兩日遊」範例。
2. 照工作表與欄名填好行程，每個欄名的註解裡有填寫說明。
3. 把 Excel 上傳到轉換器，檢查摘要與警告，在預覽裡確認畫面。
4. 下載行程網頁。

使用 Notion 的話，建立和工作表同名的資料庫（欄名也相同），匯出成 CSV 後上傳整個 zip，或一次選取多個 CSV。

## 隱私與安全

- 檔案只在瀏覽器裡讀取與轉換，不會上傳。轉換器頁面設有內容安全政策（CSP），禁止任何對外連線。
- Excel 的內容會先經過檢查才放進網頁：代號只保留文字與數字、網址只接受 http 與 https、地圖海岸線只接受畫圖用的 SVG 元素。
- 預覽在沙盒 iframe 中執行，無法存取轉換器頁面。
- 不使用第三方套件。禁帶物品查詢來自同作者的禁帶物品分析器，建置時依 `analyzer.json` 指定的版本下載，檢查碼相符才嵌入。

禁帶物品資料整理自公開的官方公告與新聞報導，僅供出發前參考，實際規定請以各國官方的最新公告為準。網頁上會顯示使用的規則版本、資料更新日期與查證數量（附出處與官方出處各幾條），每一版改了什麼記在分析器的版本紀錄。

## 開發

需要 Node.js 22 以上；Python 工具需要 openpyxl。

```
trip-page-kit/
├─ app/          轉換器網頁：shell.html（畫面）、ui.js（操作）、build.mjs（打包成單一檔案）、test.mjs
├─ converter/    轉換核心：readers.js（讀 xlsx、csv、zip）、core.js（轉成網頁資料）、資安測試
├─ template/     行程網頁模板
├─ tools/        欄位定義 schema.py、範本產生、網頁轉回 Excel、發布前個資檢查、分析器下載與驗證
├─ analyzer.json 引用的禁帶物品分析器版本、下載網址與檢查碼
└─ samples/      空白範本與虛構的範例行程
```

```bash
npm run fetch-analyzer   # 下載並驗證禁帶物品分析器（建置時也會自動做，下載後暫存在 .cache/）
npm run build   # 產生 public/index.html（單一檔案，可直接打開）
npm test        # 打包結果比對與資安測試
```

改了 `tools/schema.py` 之後，要重新產生 `converter/schema.js` 與範本：

```bash
cd tools
python3 -c "from schema import export_schema_js; export_schema_js('../converter/schema.js')"
python3 make_sample.py
```

禁帶物品查詢不在這個 repo 裡，引用[禁帶物品分析器](https://github.com/Yunyuhu/prohibited-items-analyzer)發布的固定版本。升級版本時，把 `analyzer.json` 的 `version`、`url`、`sha256` 換成新版 Release 的值（檢查碼在同一個網址加上 `.sha256`），再建置與測試。檢查碼不符時建置會停下來，不會嵌入。轉換器的版本日期取自最後一個 commit，同一個 commit 在任何電腦重建，結果都一模一樣。

`tools/check_private.mjs` 會依照一份放在專案外的禁用字清單（預設是 `../private-denylist.txt`），掃描所有會被提交的檔案，包含 Excel 裡的文字與註解。可以設成 git 的 pre-commit hook，在每次提交前自動檢查。

推送到 main 之後，GitHub Actions 會建置並跑測試，全部通過才發布到 GitHub Pages。

## 已知限制

- 示意地圖的座標要手動填寫（X 0 到 300、Y 0 到 260）。
- 地圖的交通路線、標籤位置與住宿記號目前使用預設樣式。
- 禁帶物品查詢的國家以分析器收錄的為準，目前是台灣與韓國；「目的地國家」要填分析器的國家名稱或代碼（例如「韓國」或 KR）。
- 建置需要能連上 GitHub 下載分析器；下載一次後會暫存，之後離線也能建置。
- 行程勾選以「當天第幾列」記錄；重新產生時如果調整了列的順序，舊的勾選會對不上。

## 程式碼授權

© 2026 Yunyu Hu。本儲存庫由 Yunyu Hu 持有著作權的原創程式碼採雙重授權（`Apache-2.0 OR MIT`）。使用時可擇一遵循 [Apache License 2.0](LICENSE) 或 [MIT License](LICENSE-MIT)。第三方內容與服務適用各自的授權或使用條款。產出的網頁內嵌的禁帶物品分析器採 MIT 授權，授權聲明保留在內嵌的程式開頭；出處連結指向的原文屬於原發布機關或媒體。
