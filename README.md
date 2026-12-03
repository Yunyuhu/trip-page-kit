# trip-page-kit

把 Excel 或 Notion 整理好的行程，轉成手機用的互動行程網頁。產出的是單一 HTML 檔，不需要伺服器，傳給同行的人用瀏覽器打開就能用。

**線上使用：** https://yunyuhu.github.io/trip-page-kit/

## 產出的行程網頁

| 分頁 | 內容 |
|---|---|
| 行程 | 每天的行程與示意地圖；可以勾選完成、在主選與備選之間切換、一鍵換成雨天版 |
| 預訂 | 航班、住宿、入境須知、出發前待辦清單 |
| 攜帶 | 攜帶清單、禁帶物品整理；目的地是韓國時附上台韓禁帶物品查詢 |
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
- 不使用任何第三方套件。

禁帶物品資料整理自公開的官方公告與新聞報導，僅供出發前參考，實際規定請以各國官方的最新公告為準。目前的台韓規則庫是 2026-12-03 版本：140 條結論都查證過，137 條附出處，其中 131 條是官方出處；6 條只有航空公司或新聞出處，3 條找不到出處。網頁上會標示規則庫日期與查證數量，出處連結之後會加到網頁上。

## 開發

需要 Node.js 22 以上；Python 工具需要 openpyxl。

```
trip-page-kit/
├─ app/          轉換器網頁：shell.html（畫面）、ui.js（操作）、build.mjs（打包成單一檔案）、test.mjs
├─ converter/    轉換核心：readers.js（讀 xlsx、csv、zip）、core.js（轉成網頁資料）、資安測試
├─ template/     行程網頁模板與禁帶物品查詢元件
├─ tools/        欄位定義 schema.py、範本產生、網頁轉回 Excel、發布前個資檢查
└─ samples/      空白範本與虛構的範例行程
```

```bash
npm run build   # 產生 public/index.html（單一檔案，可直接打開）
npm test        # 打包結果比對與資安測試
```

改了 `tools/schema.py` 之後，要重新產生 `converter/schema.js` 與範本：

```bash
cd tools
python3 -c "from schema import export_schema_js; export_schema_js('../converter/schema.js')"
python3 make_sample.py
```

禁帶物品規則庫來自另一個專案（禁帶物品分析器）。規則更新後執行 `node tools/import_scan_rules.mjs <分析器資料夾>`，會重新產生 `converter/scan-data.js`，規則庫日期與查證數量也一起更新。

`tools/check_private.mjs` 會依照一份放在專案外的禁用字清單（預設是 `../private-denylist.txt`），掃描所有會被提交的檔案，包含 Excel 裡的文字與註解。可以設成 git 的 pre-commit hook，在每次提交前自動檢查。

推送到 main 之後，GitHub Actions 會建置並跑測試，全部通過才發布到 GitHub Pages。

## 已知限制

- 示意地圖的座標要手動填寫（X 0 到 300、Y 0 到 260）。
- 地圖的交通路線、標籤位置與住宿記號目前使用預設樣式。
- 禁帶物品查詢目前只有台灣與韓國之間的規則。
- 行程勾選以「當天第幾列」記錄；重新產生時如果調整了列的順序，舊的勾選會對不上。

## 程式碼授權

© 2026 Yunyu Hu。本儲存庫由 Yunyu Hu 持有著作權的原創程式碼採雙重授權（`Apache-2.0 OR MIT`）。使用時可擇一遵循 [Apache License 2.0](LICENSE) 或 [MIT License](LICENSE-MIT)。第三方內容與服務適用各自的授權或使用條款。
