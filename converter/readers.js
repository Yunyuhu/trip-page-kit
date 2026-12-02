// 讀檔工具：xlsx（Excel）、csv（Notion 匯出）、zip（Notion 一次匯出多個資料庫）
// 不依賴任何外部套件：解壓縮用瀏覽器與 Node 18+ 內建的 DecompressionStream。
// 回傳格式統一為 { 工作表名稱: [ { 欄名: 值, ... }, ... ] }

const td = new TextDecoder("utf-8");

// ---------- ZIP ----------
// 讀中央目錄，取得每個檔案的名稱、壓縮方式與位置
function zipEntries(buf) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("不是有效的 zip／xlsx 檔");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), cmtLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = td.decode(new Uint8Array(buf, p + 46, nameLen));
    out.push({ name, method, csize, local });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

async function inflate(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// 解出 zip 裡所有檔案：{ 路徑: Uint8Array }
export async function unzip(buf) {
  const dv = new DataView(buf), files = {};
  for (const e of zipEntries(buf)) {
    const nameLen = dv.getUint16(e.local + 26, true), extraLen = dv.getUint16(e.local + 28, true);
    const data = new Uint8Array(buf, e.local + 30 + nameLen + extraLen, e.csize);
    if (e.name.endsWith("/")) continue;
    files[e.name] = e.method === 0 ? data : e.method === 8 ? await inflate(data) : null;
  }
  return files;
}

// ---------- XML 小工具（xlsx 的結構固定，用正規表示式就夠）----------
const unescapeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, "&");
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? unescapeXml(m[1]) : null; };
// 取出一段 XML 裡所有 <t> 的文字（共用字串可能分成多段格式）
const allText = (xml) => { let s = ""; for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) s += unescapeXml(m[1]); return s; };
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

// ---------- XLSX ----------
export async function readXlsx(buf) {
  const files = await unzip(buf);
  const text = (p) => (files[p] ? td.decode(files[p]) : "");
  // 共用字串表
  const shared = [];
  for (const m of text("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(allText(m[1]));
  // 工作表名稱 → 檔案路徑
  const rels = {};
  for (const m of text("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)) rels[attr(m[0], "Id")] = attr(m[0], "Target");
  const sheets = {};
  for (const m of text("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], "name"), target = rels[attr(m[0], "r:id")];
    if (!target) continue;
    const path = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
    sheets[name] = parseSheet(text(path), shared);
  }
  return sheets;
}

// 一張工作表 → 二維陣列（列 × 欄）
function parseSheet(xml, shared) {
  const grid = [];
  for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const r = +attr(rm[0].slice(0, rm[0].indexOf(">") + 1), "r") - 1;
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const head = "<c" + cm[1] + ">", body = cm[2] || "";
      const ref = attr(head, "r"), type = attr(head, "t");
      let v = null;
      if (type === "inlineStr") v = allText(body);
      else {
        const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
        if (vm) {
          const raw = unescapeXml(vm[1]);
          v = type === "s" ? shared[+raw] : type === "str" || type === "e" ? raw : type === "b" ? raw === "1" : Number(raw);
        }
      }
      if (ref) row[colIndex(ref)] = v;
    }
    grid[r] = row;
  }
  return grid;
}

// ---------- CSV（Notion 匯出：UTF-8，可能有 BOM、欄位內換行）----------
export function readCsv(text) {
  text = text.replace(/^﻿/, "");
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

// Notion 匯出的檔名像「行程 1a2b3c….csv」或「行程_all.csv」：去掉後面的 id，只留資料庫名稱
export function sheetNameFromFile(path) {
  const base = path.split("/").pop().replace(/\.csv$/i, "");
  return base.replace(/_all$/, "").replace(/\s+[0-9a-f]{32}$/i, "").trim();
}

// 讀使用者上傳的檔案：xlsx、單一 csv、或 Notion 的 zip（裡面多個 csv，可能還包一層 zip）
export async function readUpload(name, buf) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xlsx")) return readXlsx(buf);
  if (lower.endsWith(".csv")) return { [sheetNameFromFile(name)]: readCsv(td.decode(new Uint8Array(buf))) };
  if (lower.endsWith(".zip")) {
    const files = await unzip(buf), out = {};
    for (const [p, data] of Object.entries(files)) {
      if (!data) continue;
      if (/\.csv$/i.test(p)) {
        const sheet = sheetNameFromFile(p);
        // 同名資料庫只取一份（Notion 會同時匯出「名稱.csv」與「名稱_all.csv」，_all 比較完整）
        if (!out[sheet] || /_all\.csv$/i.test(p)) out[sheet] = readCsv(td.decode(data));
      } else if (/\.zip$/i.test(p)) Object.assign(out, await readUpload(p, data.slice().buffer));
    }
    return out;
  }
  throw new Error("只支援 .xlsx、.csv、.zip 檔");
}
