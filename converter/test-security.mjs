// 資安測試：做一份「每個欄位都塞了惡意程式碼」的行程，確認轉換器會把危險內容拿掉。
// 用法（在 trip-page-kit/ 底下執行）：node converter/test-security.mjs
// 會另外輸出 converter/out-security.html，可以用瀏覽器打開，確認頁面沒有執行任何塞進去的程式碼
// （塞進去的程式碼如果真的執行了，會把 window.__pwned 設成 1，頁面標題也會被改掉）。
import { readFileSync, writeFileSync } from "node:fs";
import { toPayload, buildHtml, scanTarget } from "./core.js";
import { loadAnalyzer } from "../tools/fetch_analyzer.mjs";

// 禁帶物品分析器（依 analyzer.json 下載或用暫存，驗證檢查碼）
const A = await loadAnalyzer();

// 各種常見的攻擊寫法：跳出屬性、插入標籤、事件屬性、javascript: 網址
const X = `"><img src=x onerror="window.__pwned=1;document.title='PWNED'">`;
const XA = `bad" onmouseover="window.__pwned=1`;
const JS = "javascript:window.__pwned=1";

// 直接用二維陣列組工作表（第一列是欄名），不必真的做一份 Excel
const sheets = {
  "基本資訊": [["項目", "內容"],
    ["行程名稱", "測試" + X], ["目的地", "測試"], ["人數", "2"], ["本國貨幣", "TWD"], ["外幣代碼", "KRW"], ["匯率", "40"],
    ["語音語言", "ko-KR"], ["地圖", "google"], ["目的地國家", "韓國"],
    ["地圖海岸線", `<path d="M0 0"/><script>window.__pwned=1</script>`],
    ["儲存代號", `x";window.__pwned=1;//`], ["AI 辨識網址", JS]],
  "區域": [["代號", "名稱", "X", "Y"], [XA, "區域" + X, "10", "10"], ["ok", "正常", "50", "50"]],
  "地點": [["代號", "名稱", "當地名稱", "區域", "類型", "說明", "地圖連結"],
    ["p1" + X, "地點" + X, "장소", XA, `"><img onerror=alert(1)>`, "說明" + X, JS]],
  "住宿": [["代號", "中文名稱", "當地名稱", "訂單連結", "地圖連結", "地圖區域代號", "價格"],
    [`h1' onfocus='window.__pwned=1`, "飯店" + X, "호텔", JS, JS, XA, "100"]],
  "每日": [["天", "日期", "標題", "路線", "提示"], ["1", "1/1" + X, "第一天" + X, `${XA}、ok`, "提示" + X]],
  "行程": [["天", "時間", "類型", "標題", "主選", "備選", "說明", "雨天標題", "雨天主選"],
    ["1", `<img src=x onerror="window.__pwned=1">`, "景點", "標題" + X, "p1" + X, `h1' onfocus='window.__pwned=1`, "說明" + X, "雨天" + X, "p1" + X]],
  "預訂": [["代號", "時機", "標題", "說明", "連結", "方案"],
    [`b"><svg onload="window.__pwned=1">`, "現在" + X, "預訂" + X, "說明" + X, `壞連結｜${JS}\n好連結｜https://example.com/`, `A｜${X}`]],
  "攜帶": [["分類", "物品"], ["分類" + X, "物品" + X]],
  "費用": [["項目", "單價", "幣別", "數量", "備註"], ["費用" + X, "100", "TWD", "1", "備註" + X]],
  "常用語": [["分類", "外語", "拼音", "中文"], ["分類" + X, `안녕"하세요` + X, "an" + X, "你好" + X]],
  "禁帶規則": [["情境", "規則", "連結"], ["情境" + X, "規則" + X, `官方｜${JS}`]],
};

const { payload: P, warnings } = toPayload(sheets, A);
let fails = 0;
const check = (label, ok, detail = "") => {
  if (ok) console.log("✓", label);
  else { fails++; console.log("✗", label, detail); }
};

// 1. 代號只剩文字、數字、底線、連字號
const SAFE_ID = /^[\p{L}\p{N}_-]*$/u;
const allIds = [
  ...Object.keys(P.areas), ...P.places.flatMap((p) => [p.id, p.area]), ...P.hotels.flatMap((h) => [h.id, h.map_area]),
  ...P.days.flatMap((d) => [...d.route, ...d.items.flatMap((it) => [...it.main, ...it.alt, ...((it.rain && it.rain.main) || []), ...((it.rain && it.rain.alt) || [])])]),
  ...P.bookings.map((b) => b.id),
];
const badIds = allIds.filter((id) => !SAFE_ID.test(id));
check(`所有代號都只剩安全字元（共 ${allIds.length} 個）`, !badIds.length, JSON.stringify(badIds));
check("代號被改動時有提醒使用者", warnings.some((w) => w.includes("含有不能用的字元")));

// 2. 時間欄沒有 HTML 字元
const times = P.days.flatMap((d) => d.items.map((it) => it.t));
check("時間欄沒有 < > \" ' & ` 字元", times.every((t) => !/[<>"'&`]/.test(t)), JSON.stringify(times));

// 3. 海岸線 SVG：含 script 就整段不收，並提醒
check("含 script 的海岸線被略過", P.cfg.mapSea === "");
check("海岸線被略過時有提醒", warnings.some((w) => w.includes("地圖海岸線")));

// 4. 網址只收 http(s)，javascript: 一律擋掉
const urls = [
  ...P.places.map((p) => p.url), ...P.hotels.flatMap((h) => [h.link, h.url].filter(Boolean)),
  ...P.bookings.flatMap((b) => (b.links || []).map((l) => l.u)), ...P.rules.flatMap((r) => r.links.map((l) => l.u)),
  P.cfg.scanApi,
].filter(Boolean);
check(`所有網址都是 http(s)（共 ${urls.length} 個）`, urls.every((u) => /^https?:\/\//i.test(u)), JSON.stringify(urls));
check("javascript: 網址一個都沒留下", !JSON.stringify(P).toLowerCase().includes('"javascript:'));

// 5. 地點類型只收已知代碼
check("地點類型只收已知代碼", P.places.every((p) => ["food", "snack", "sight", "move", "stay"].includes(p.cat)));

// 6. 嵌進網頁的資料區塊裡不能有原始的 <（否則可能提早結束 <script>）
const tpl = readFileSync(new URL("../template/trip-template.html", import.meta.url), "utf8");
const html = buildHtml(tpl, P, A.js);
const blob = /const DATA = (\{.*?\});\n/s.exec(html)[1];
check("嵌入的資料裡沒有原始的 < 字元", !blob.includes("<"));
// 分析器的註解裡有「<script src=…>」這類說明文字，不算標籤；它只要沒有 </script 或 <!--，就不會提早結束外層 script
check("分析器打包檔沒有會提早結束 script 的字串", !/<\/script|<!--/i.test(A.js));
check("頁面裡的 <script> 數量跟模板相同（扣掉分析器全文後計算）", (html.replace(A.js, "").match(/<script\b/gi) || []).length === (tpl.match(/<script\b/gi) || []).length);

// 6-1. 禁帶查詢：國家欄只認分析器收錄的名稱或代碼，塞了攻擊字串就不對應；正常對應時欄位格式固定
check("國家欄塞了攻擊字串就不附禁帶查詢", scanTarget("韓國" + X, A) === null && scanTarget(`<img src=x onerror=1>`, A) === null);
check("禁帶查詢的國家代碼與發布頁網址格式正確", !!P.scan && /^[A-Z]{2}$/.test(P.scan.to) && /^https:\/\/github\.com\//.test(P.scan.release));
check("分析器打包檔原封不動嵌進網頁", html.includes(A.js));

// 7. 正常的海岸線 SVG 要照常保留（不能為了安全把正常功能也擋掉）
const good = `<polygon class="sea" points="0,250 0,228 98,228"/><ellipse class="land" cx="178" cy="228" rx="27" ry="17"/><path class="sea" d="M52,0 C60,80 54,160 62,232 L70,232 Z"/>`;
const okSheets = { "基本資訊": [["項目", "內容"], ["地圖海岸線", good]], "每日": [["天"], ["1"]] };
check("正常的海岸線 SVG 照常保留", toPayload(okSheets).payload.cfg.mapSea === good);
for (const bad of [`<path d="M0 0" onload="x()"/>`, `<path d="url(https://evil.example/)"/>`, `<image href="https://evil.example/x.png"/>`, `<path d='M0 0'/>`, `<path d="M0 0"/>文字`]) {
  check(`擋下不安全的海岸線：${bad.slice(0, 40)}`, toPayload({ "基本資訊": [["項目", "內容"], ["地圖海岸線", bad]], "每日": [["天"], ["1"]] }).payload.cfg.mapSea === "");
}

writeFileSync(new URL("./out-security.html", import.meta.url), html);
console.log(fails ? `\n${fails} 項不通過` : "\n全部通過（瀏覽器檢查：打開 converter/out-security.html，window.__pwned 應該是 undefined）");
process.exit(fails ? 1 : 0);
