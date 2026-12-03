// 回歸測試：拿一份已經做好的行程網頁，和它匯出成的 Excel，確認轉換器從 Excel 重建的資料與原網頁一致
// 用法：node test.mjs <行程資料.xlsx> <原本的行程網頁.html>
import { readFileSync, writeFileSync } from "node:fs";
import { readUpload } from "./readers.js";
import { toPayload, buildHtml } from "./core.js";
import { SCAN_KR, SCAN_KR_INFO } from "./scan-data.js";

const [xlsxPath, htmlPath] = process.argv.slice(2);
const buf = readFileSync(xlsxPath);
const sheets = await readUpload(xlsxPath, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const { payload: P, warnings } = toPayload(sheets);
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
// 禁帶規則庫是內建的（不從 Excel 來），會比原網頁新；這裡確認轉換器附上的是目前內建的版本與狀態，
// 原網頁的規則庫只拿來提示新舊差了幾項，不算失敗
eq("查詢工具規則庫（內建版本）", [P.scan, P.scanInfo], [SCAN_KR, SCAN_KR_INFO]);
if (D.scan && canon(D.scan) !== canon(SCAN_KR)) {
  const old = new Map((D.scan.items || []).map((it) => [it.name, canon(it)]));
  const changed = SCAN_KR.items.filter((it) => old.get(it.name) !== canon(it)).length;
  console.log(`  （提示）原網頁用的是較舊的規則庫，${changed} 項物品的內容和內建版本 ${SCAN_KR_INFO.asOf} 不同`);
}

// 產生網頁，給瀏覽器測試用
const tpl = readFileSync(new URL("../template/trip-template.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../template/scanner.js", import.meta.url), "utf8");
writeFileSync(new URL("./out-test.html", import.meta.url), buildHtml(tpl, P, js));
console.log(fails ? `\n${fails} 項不一致` : "\n全部一致");
process.exit(fails ? 1 : 0);
