// 回歸測試：拿一份已經做好的行程網頁，和它匯出成的 Excel，確認轉換器從 Excel 重建的資料與原網頁一致
// 用法：node test.mjs <行程資料.xlsx> <原本的行程網頁.html>
import { readFileSync, writeFileSync } from "node:fs";
import { readUpload } from "./readers.js";
import { toPayload, buildHtml } from "./core.js";
import { loadAnalyzer } from "../tools/fetch_analyzer.mjs";

// 禁帶物品分析器：依 analyzer.json 的版本下載（或用暫存）並驗證檢查碼
const A = await loadAnalyzer();

const [xlsxPath, htmlPath] = process.argv.slice(2);
const buf = readFileSync(xlsxPath);
const sheets = await readUpload(xlsxPath, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const { payload: P, warnings } = toPayload(sheets, A);
const html = readFileSync(htmlPath, "utf8");
const D = JSON.parse(/const DATA = (\{.*?\});\n/s.exec(html)[1].replace(/\\u003c/g, "<"));

let fails = 0;
// 比對時忽略物件鍵的順序
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((kk) => [kk, x[kk]])) : x));
const eq = (label, a, b) => {
  const ok = canon(a) === canon(b);
  if (!ok) { fails++; console.log("✗", label, "\n   轉換器：", JSON.stringify(a).slice(0, 220), "\n   原版　：", JSON.stringify(b).slice(0, 220)); }
  else console.log("✓", label);
};
const byT = (items) => [...items].sort((a, b) => a.t.localeCompare(b.t)).map(({ t, k, title, main, alt, note, rain }) => ({ t, k, title, main, alt, note: note || "", rain: rain || null }));

console.log("警告：", warnings.length ? warnings : "無");
eq("區域", P.areas, D.areas);
eq("天數", P.days.length, D.days.length);
for (const d of D.days) {
  const p = P.days.find((x) => x.id === d.id);
  eq(`第 ${d.id} 天 標題/路線/提示`, [p.title, p.route, p.tip, p.date, p.plan_en], [d.title, d.route, d.tip, d.date, d.plan_en]);
  eq(`第 ${d.id} 天 行程列`, byT(p.items), byT(d.items));
}
const pl = (arr) => arr.filter((x) => x.cat !== "stay").map(({ id, zh, ko, area, cat, note, url, hours, price, ref, pass }) => ({ id, zh, ko, area, cat, note, url, hours: hours || "", price: price || "", ref: ref || "", pass: pass || "" }));
eq("地點（不含飯店）", pl(P.places), pl(D.places));
eq("住宿", P.hotels.map((h) => [h.id, h.zh, h.addr_ko, h.price, h.nights_en]), D.hotels.map((h) => [h.id, h.zh, h.addr_ko, h.price, h.nights_en]));
eq("航班", P.flights.map((f) => [f.no, f.dep, f.arr_en]), D.flights.map((f) => [f.no, f.dep, f.arr_en]));
eq("預訂", P.bookings, D.bookings);
eq("攜帶", P.packing, D.packing);
eq("費用", P.costItems.map(({ id, ...c }) => c), D.costItems.map(({ id, ...c }) => c));
eq("常用語", P.phrases, D.phrases);
eq("禁帶規則", P.rules, D.rules);
eq("其他", [P.costRate, P.travelers, P.emergency, P.entry, P.packingNotes, P.baggage, P.rulesNote], [D.costRate, D.travelers, D.emergency, D.entry, D.packingNotes, D.baggage, D.rulesNote]);
const cfgKeys = ["title", "dest", "country", "homeCur", "cur", "homeSym", "curSym", "homeName", "curName", "lang", "langName", "localName", "mapName", "mapColor", "passName", "storeKey", "mapSea", "sheet"];
eq("設定", cfgKeys.map((k) => P.cfg[k]), cfgKeys.map((k) => D.cfg[k]));
// 禁帶查詢不從 Excel 來，改由分析器提供：這裡確認目的地對應到正確的國家與分析器版本。
// 原網頁內嵌的是舊格式的規則庫，只提示一聲，不算失敗。
eq("禁帶查詢（分析器）", P.scan && [P.scan.from, P.scan.to, P.scan.version], [A.home, "KR", A.version]);
if (D.scan) console.log(`  （提示）原網頁內嵌的是舊格式規則庫；轉換器改用分析器 ${A.version}`);

// 產生網頁，給瀏覽器測試用
const tpl = readFileSync(new URL("../template/trip-template.html", import.meta.url), "utf8");
writeFileSync(new URL("./out-test.html", import.meta.url), buildHtml(tpl, P, A.js));
console.log(fails ? `\n${fails} 項不一致` : "\n全部一致");
process.exit(fails ? 1 : 0);
