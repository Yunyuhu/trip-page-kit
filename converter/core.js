// 轉換核心：工作表資料 → 網頁要的 DATA → 完整的 HTML
// 瀏覽器與 Node 共用（不碰 DOM）。
import { SCHEMA } from "./schema.js";

// 地圖服務：搜尋網址與按鈕顏色
const MAPS = {
  naver: { name: "NAVER Map", color: "#03c75a", url: (q) => "https://map.naver.com/p/search/" + encodeURIComponent(q) },
  google: { name: "Google 地圖", color: "#1a73e8", url: (q) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q) },
  kakao: { name: "Kakao Map", color: "#e0a800", url: (q) => "https://map.kakao.com/?q=" + encodeURIComponent(q) },
};

const str = (v) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v, d = 0) => { const n = Number(String(v ?? "").replace(/[,，\s]/g, "")); return Number.isFinite(n) ? n : d; };
// 代號清單：「、」「,」「，」或換行都能分隔
const list = (v) => str(v).split(/[、,，\n]+/).map((x) => x.trim()).filter(Boolean);
// 連結欄：每行「名稱｜網址」，只收 http(s)
const links = (v) => str(v).split(/\n+/).map((line) => {
  const [t, u] = line.split(/[｜|]/).map((x) => (x || "").trim());
  return /^https?:\/\//i.test(u || "") ? { t: t || u, u } : null;
}).filter(Boolean);
// Excel 把 09:30 存成一天的小數（0.395…），轉回 HH:MM
const timeText = (v) => {
  if (typeof v === "number" && v >= 0 && v < 1) {
    const m = Math.round(v * 24 * 60);
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  }
  const s = str(v); const m = /^(\d{1,2}):(\d{2})/.exec(s);
  // 不是時間格式的文字照留，但拿掉會被瀏覽器當成 HTML 的字元（模板會把時間直接放進畫面）
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : s.replace(/[<>"'&`]/g, "");
};

// ---------- 安全：Excel 的內容會被放進產生的網頁 ----------
// 代號（地點、區域、住宿、待辦）會出現在 HTML 屬性裡，所以只留文字、數字、底線、連字號。
// 中文代號也能用；空白、引號、角括號、& 這類字元會被拿掉，避免有人在 Excel 裡塞進可執行的程式碼。
const ID_BAD = /[^\p{L}\p{N}_-]/gu;

// 示意地圖的海岸線是直接插進頁面的 SVG，只接受畫圖用的元素與屬性。
// 只要出現其他東西（script、onload 這類事件屬性、外部連結、文字內容），整段都不採用。
const SVG_TAGS = new Set(["path", "polygon", "polyline", "ellipse", "circle", "rect", "line", "g"]);
const SVG_ATTRS = new Set(["d", "points", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height",
  "class", "transform", "fill", "stroke", "stroke-width", "opacity", "fill-opacity"]);
function isSafeSvg(s) {
  if (s.replace(/<[^<>]*>/g, "").trim() !== "") return false;          // 標籤以外不能有文字
  for (const m of s.matchAll(/<([^<>]*)>/g)) {
    const inner = m[1].trim();
    const close = /^\/\s*([a-zA-Z]+)$/.exec(inner);                       // 結束標籤，例如 </g>
    if (close) { if (!SVG_TAGS.has(close[1].toLowerCase())) return false; continue; }
    const tag = /^([a-zA-Z]+)([\s\S]*?)\/?$/.exec(inner);
    if (!tag || !SVG_TAGS.has(tag[1].toLowerCase())) return false;
    // 屬性只能是「允許的名稱="數字、字母、空白、. , - # % ( )"」，而且值裡不能有 url(
    const rest = tag[2].replace(/\s+([a-zA-Z-]+)\s*=\s*"([^"]*)"/g, (_, name, val) =>
      SVG_ATTRS.has(name.toLowerCase()) && /^[\w\s.,#%()-]*$/.test(val) && !/url\s*\(/i.test(val) ? "" : "\u0000");
    if (rest.trim() !== "") return false;                                 // 還有認不出來的東西就不收
  }
  return true;
}

// 二維陣列或 CSV 列 → 物件陣列（以中文欄名或內部鍵對應）
function records(sheetName, grid, warnings) {
  const cols = SCHEMA.sheets[sheetName];
  if (!grid || !grid.length) return [];
  const header = (grid[0] || []).map(str);
  const map = {};
  for (const [zh, key] of cols) {
    let i = header.indexOf(zh);
    if (i < 0) i = header.indexOf(key);
    // Notion 的標題欄常被改名成「名稱」或「Name」，第一欄找不到時就退而用它
    if (i >= 0) map[key] = i;
  }
  const missing = cols.filter(([zh, key]) => map[key] === undefined && key !== "subtotal").map(([zh]) => zh);
  if (missing.length && missing.length < cols.length) warnings.push(`「${sheetName}」缺少欄位：${missing.join("、")}（會當成空白）`);
  const out = [];
  for (let r = 1; r < grid.length; r++) {
    const row = grid[r] || [];
    if (!row.some((c) => str(c) !== "")) continue;
    const o = {};
    for (const [, key] of cols) o[key] = map[key] === undefined ? "" : row[map[key]];
    out.push(o);
  }
  return out;
}

// 產生不重複的儲存代號（同一個標題＋出發日會得到同一個代號）
function slugKey(s) {
  let h = 2166136261;
  for (const ch of s) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return "trip-" + (h >>> 0).toString(36);
}

// analyzer：禁帶物品分析器的資訊（由 tools/fetch_analyzer.mjs 的 loadAnalyzer() 產生，轉換器網頁則是建置時嵌入的同一份）
//   { version, repo, home, countries: [{ code, name }], pairs: { 目的國代碼: { asOf, total, verified, withSource, withOfficial } } }
//   沒給就不附禁帶查詢。
export function toPayload(sheets, analyzer) {
  const warnings = [];
  const get = (name) => {
    // 工作表名稱容許前後空白、大小寫不同
    const key = Object.keys(sheets).find((k) => k.trim() === name);
    return records(name, key ? sheets[key] : null, warnings);
  };
  const required = ["基本資訊", "地點", "每日", "行程"];
  for (const n of required) if (!Object.keys(sheets).some((k) => k.trim() === n)) warnings.push(`找不到「${n}」工作表`);

  // 基本資訊：項目名稱 → 值
  const infoRows = get("基本資訊");
  const info = {};
  for (const [zh, key] of SCHEMA.infoKeys) {
    const row = infoRows.find((r) => str(r.key) === zh || str(r.key) === key);
    info[key] = row ? row.value : "";
  }
  const mapKind = MAPS[str(info.map).toLowerCase()] ? str(info.map).toLowerCase() : "google";
  const MAP = MAPS[mapKind];

  // 代號一律經過這裡：拿掉不允許的字元，有改動就提醒使用者（定義與引用兩邊用同一套規則，才對得起來）
  const cleanId = (v) => {
    const s = str(v), c = s.replace(ID_BAD, "");
    if (c !== s) warnings.push(`代號「${s}」含有不能用的字元（空白、引號、符號），已改成「${c}」`);
    return c;
  };
  const idList = (v) => list(v).map(cleanId).filter(Boolean);

  // 區域
  const areas = {};
  // 座標空白表示「位置待確認」，不畫在地圖上
  const coord = (v) => (str(v) === "" ? null : num(v, null));
  for (const a of get("區域")) { const id = cleanId(a.id); if (id) areas[id] = { zh: str(a.zh), x: coord(a.x), y: coord(a.y) }; }

  // 地點
  const kindOfCat = SCHEMA.cat, passOf = SCHEMA.pass;
  // 類型只收已知的代碼（中文選項或內部代碼），其他一律當景點
  const catOf = (v) => kindOfCat[str(v)] || (Object.values(kindOfCat).includes(str(v)) ? str(v) : "sight");
  const places = get("地點").filter((p) => cleanId(p.id)).map((p) => {
    const q = str(p.q) || str(p.ko) || str(p.zh);
    const o = {
      id: cleanId(p.id), ko: str(p.ko), zh: str(p.zh), area: cleanId(p.area), cat: catOf(p.cat),
      src: str(p.src), note: str(p.note), q, url: /^https?:\/\//.test(str(p.url)) ? str(p.url) : MAP.url(q),
      hours: str(p.hours), price: str(p.price), ref: str(p.ref),
    };
    const ps = passOf[str(p.pass)] || "";
    if (ps) o.pass = ps;
    return o;
  });

  // 住宿：同時加成地點，行程裡可以用代號指到飯店
  const hotels = get("住宿").filter((h) => cleanId(h.id)).map((h) => ({
    id: cleanId(h.id), nights: str(h.nights), area: str(h.area), zh: str(h.zh), ko: str(h.ko), en: str(h.en),
    addr_ko: str(h.addr_ko), addr_en: str(h.addr_en), checkin: str(h.checkin), checkout: str(h.checkout),
    price: num(h.price, 0), link: /^https?:\/\//.test(str(h.link)) ? str(h.link) : "", tip: str(h.tip),
    nights_en: str(h.nights_en), map_area: cleanId(h.map_area), url: /^https?:\/\//.test(str(h.url)) ? str(h.url) : "",
  }));
  for (const h of hotels) {
    const q = h.ko || h.en || h.zh;
    places.push({ id: h.id, ko: h.ko, zh: h.zh, area: h.map_area, cat: "stay", src: "住", note: h.tip, q,
      url: /^https?:\/\//.test(h.url) ? h.url : MAP.url(q), hours: `入住 ${h.checkin}，退房 ${h.checkout}`, price: "", ref: h.addr_ko });
  }

  // 每日＋行程
  const kindOf = SCHEMA.kind;
  const items = get("行程");
  const ids = new Set(places.map((p) => p.id));
  const days = get("每日").filter((d) => str(d.id)).map((d) => {
    const id = num(d.id);
    const its = items.filter((it) => num(it.day) === id).map((it) => {
      const o = { t: timeText(it.t), k: kindOf[str(it.k)] || "visit", title: str(it.title), main: idList(it.main), alt: idList(it.alt), note: str(it.note) };
      const rain = {};
      if (str(it.rain_title)) rain.title = str(it.rain_title);
      if (idList(it.rain_main).length) rain.main = idList(it.rain_main);
      if (idList(it.rain_alt).length) rain.alt = idList(it.rain_alt);
      if (str(it.rain_note)) rain.note = str(it.rain_note);
      if (Object.keys(rain).length) o.rain = rain;
      for (const pid of [...o.main, ...o.alt, ...(rain.main || []), ...(rain.alt || [])])
        if (!ids.has(pid)) warnings.push(`第 ${id} 天 ${o.t}「${o.title}」用到不存在的地點代號：${pid}`);
      return o;
    });
    const route = idList(d.route);
    for (const a of route) if (!areas[a]) warnings.push(`第 ${id} 天的路線用到不存在的區域代號：${a}`);
    return { id, date: str(d.date), title: str(d.title), stay: str(d.stay), route, tip: str(d.tip),
      date_en: str(d.date_en), plan_en: str(d.plan_en), items: its };
  });
  for (const p of places) if (p.area && !areas[p.area]) warnings.push(`地點「${p.zh}」的區域代號不存在：${p.area}`);

  // 預訂、攜帶、費用、常用語、禁帶規則
  const bookings = get("預訂").filter((b) => str(b.title)).map((b, i) => {
    const o = { id: cleanId(b.id) || "b" + i, when: str(b.when), title: str(b.title), text: str(b.text) };
    const l = links(b.links); if (l.length) o.links = l;
    const opts = str(b.opts).split(/\n+/).map((x) => x.split(/[｜|]/)).filter((x) => str(x[0])).map(([t, d]) => ({ t: str(t), d: str(d) }));
    if (opts.length) o.opts = opts;
    if (str(b.card)) o.card = str(b.card);
    return o;
  });
  const packing = [];
  for (const r of get("攜帶")) {
    if (!str(r.item)) continue;
    const cat = str(r.cat) || "其他";
    let g = packing.find((x) => x.cat === cat);
    if (!g) packing.push((g = { cat, items: [] }));
    g.items.push(str(r.item));
  }
  const homeCur = str(info.home_cur) || "TWD", cur = str(info.cur) || "KRW";
  const costItems = get("費用").filter((c) => str(c.name) && !/^(總計|每人)/.test(str(c.name)) && str(c.cur)).map((c, i) => ({
    name: str(c.name), price: num(c.price), cur: str(c.cur) === cur ? cur : homeCur, qty: num(c.qty, 1), note: str(c.note), id: "c" + i,
  }));
  const phrases = [];
  for (const r of get("常用語")) {
    if (!str(r.ko)) continue;
    const cat = str(r.cat) || "常用";
    let g = phrases.find((x) => x.cat === cat);
    if (!g) phrases.push((g = { cat, items: [] }));
    g.items.push({ ko: str(r.ko), ro: str(r.ro), zh: str(r.zh) });
  }
  const rules = [];
  for (const r of get("禁帶規則")) {
    if (!str(r.rule)) continue;
    const title = str(r.title) || "注意事項";
    let g = rules.find((x) => x.title === title);
    if (!g) rules.push((g = { title, rules: [], links: [] }));
    g.rules.push(str(r.rule));
    g.links.push(...links(r.links));
  }
  const lines = (v) => str(v).split(/\n+/).map((x) => x.trim()).filter(Boolean);

  const title = str(info.title) || `${str(info.dest)}行程`;
  const country = str(info.country);
  const cfg = {
    title, dest: str(info.dest), country,
    homeCur, cur, homeSym: str(info.home_sym) || homeCur, curSym: str(info.cur_sym) || cur,
    homeName: str(info.home_name) || homeCur, curName: str(info.cur_name) || cur,
    lang: str(info.lang) || "en-US", langName: str(info.lang_name) || "常用語", localName: str(info.local_name) || "當地文字",
    mapName: MAP.name, mapColor: MAP.color, passName: str(info.pass_name),
    storeKey: str(info.store_key) || slugKey(title + (days[0] ? days[0].date : "")),
    mapSea: isSafeSvg(str(info.map_sea)) ? str(info.map_sea)
      : (warnings.push("「地圖海岸線」含有不允許的內容（只能用 path、polygon 這類畫圖元素），已略過不畫"), ""),
    scanApi: /^https:\/\//.test(str(info.scan_api)) ? str(info.scan_api) : "",
    sheet: { place: str(info.sheet_place), purpose: str(info.sheet_purpose), arrival: str(info.sheet_arrival),
      departure: str(info.sheet_departure), duration: str(info.sheet_duration) },
  };
  const payload = {
    cfg, areas, places, days,
    flights: get("航班").filter((f) => str(f.no)).map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, str(v)]))),
    baggage: str(info.baggage), hotels, bookings,
    entry: lines(info.entry), packing, packingNotes: lines(info.packing_notes),
    costRate: num(info.rate, 1) || 1, costItems, phrases, emergency: str(info.emergency),
    rules, rulesNote: str(info.rules_note), travelers: Math.max(1, num(info.travelers, 1)),
  };
  // 目的地是分析器收錄的國家，就附上禁帶查詢（以後分析器加了國家，升級版本就自動支援）
  const to = scanTarget(country, analyzer);
  if (to) {
    const from = analyzer.countries.find((x) => x.code === analyzer.home);
    payload.scan = {
      version: analyzer.version,                                     // 分析器版本號，網頁會顯示
      release: `${analyzer.repo}/releases/tag/${analyzer.version}`,  // 這一版的發布頁（版本紀錄）
      from: analyzer.home, to: to.code, fromName: from.name, toName: to.name,
      info: analyzer.pairs[to.code],                                  // 查證統計，給轉換器摘要用
    };
  }
  if (!days.length) warnings.push("沒有任何一天的行程");
  return { payload, warnings: [...new Set(warnings)] };
}

// 依「國家」欄找分析器收錄的目的國：名稱完全相同（韓國）或代碼相同（KR，不分大小寫）；出發國本身不算
export function scanTarget(country, analyzer) {
  const c = String(country || "").trim();
  if (!c || !analyzer || !Array.isArray(analyzer.countries)) return null;
  return analyzer.countries.find((x) => x.code !== analyzer.home && analyzer.pairs && analyzer.pairs[x.code]
    && (x.name === c || x.code.toLowerCase() === c.toLowerCase())) || null;
}

// 把資料與禁帶物品分析器嵌進模板，得到可以直接開啟、離線也能用的單一 HTML 檔
// analyzerJs 是分析器打包檔的全文（含 MIT 授權聲明），原封不動放進去；沒有附禁帶查詢的行程就不放，網頁比較小
export function buildHtml(template, payload, analyzerJs) {
  const blob = JSON.stringify(payload).replace(/</g, "\\u003c");
  return template
    .replace("/*__DATA__*/null", () => blob)
    .replace("/*__SCANNER__*/", () => (payload.scan ? analyzerJs : ""));
}
