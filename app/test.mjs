// 檢查建置出來的 public/index.html：
// 1. 內嵌的模板、範例 Excel 跟原始檔一字不差；內嵌的禁帶物品分析器跟 analyzer.json 指定的版本、檢查碼相同。
// 2. 內嵌的轉換核心跑出來的網頁，跟直接用 converter/ 原始模組跑的結果完全相同。
// 3. 首爾範例產生的網頁裡沒有殘留釜山專屬的文字。
// 用法（在 trip-page-kit/ 底下執行）：node app/build.mjs && node app/test.mjs [其他要一起比對的 xlsx…]
import { readFileSync, existsSync } from "node:fs";
import { readUpload } from "../converter/readers.js";
import { toPayload, buildHtml } from "../converter/core.js";
import { createHash } from "node:crypto";
import { loadAnalyzer } from "../tools/fetch_analyzer.mjs";

// 依 analyzer.json 下載（或用暫存）並驗證的分析器，當作比對標準
const A = await loadAnalyzer();

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const bytes = (p) => { const b = readFileSync(new URL(p, root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

let fails = 0;
const check = (label, ok, detail = "") => {
  if (ok) console.log("✓", label);
  else { fails++; console.log("✗", label, detail); }
};

// 取出第一段 <script>（轉換核心），放在假的 window 上執行
const page = read("public/index.html");
const m = /<script>\n([\s\S]*?)\n<\/script>/.exec(page);
check("找到內嵌的轉換核心", !!m);
const win = {};
new Function("window", m[1])(win);
const K = win.TripKit;

check("模板與原始檔相同", K.template === read("template/trip-template.html"));
check("內嵌的分析器是 analyzer.json 指定的版本，檢查碼相符",
  K.analyzer.version === A.version && createHash("sha256").update(K.analyzer.js, "utf8").digest("hex") === A.sha256);
check("內嵌的分析器國家與統計跟驗證結果相同",
  JSON.stringify([K.analyzer.home, K.analyzer.repo, K.analyzer.countries, K.analyzer.pairs]) === JSON.stringify([A.home, A.repo, A.countries, A.pairs]));
for (const s of K.samples) {
  const orig = Buffer.from(bytes("samples/" + s.file));
  check(`範本檔「${s.file}」與原始檔相同`, Buffer.from(s.b64, "base64").equals(orig));
}

// 用同一份 Excel，分別跑內嵌版與原始模組，比對產出的網頁
// 命令列可以多給幾份 xlsx 一起比對（路徑以 trip-page-kit/ 為基準）
const cases = ["samples/範例-首爾兩日遊.xlsx", "samples/空白範本.xlsx", ...process.argv.slice(2)];
for (const p of cases) {
  if (!existsSync(new URL(p, root))) { console.log("－ 略過（找不到檔案）", p); continue; }
  const a = K.toPayload(await K.readUpload(p, bytes(p)), K.analyzer);
  const b = toPayload(await readUpload(p, bytes(p)), A);
  check(`「${p.split("/").pop()}」警告相同`, JSON.stringify(a.warnings) === JSON.stringify(b.warnings), JSON.stringify(a.warnings));
  const ha = K.buildHtml(K.template, a.payload, K.analyzer.js);
  const hb = buildHtml(read("template/trip-template.html"), b.payload, A.js);
  check(`「${p.split("/").pop()}」產出的網頁相同`, ha === hb);
  // 只比對資料抓不到模板的語法錯誤，所以把產出網頁的每段程式拿出來剖析一次（new Function 只剖析，不會執行）
  const syntax = [...ha.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map((s) => { try { new Function(s[1]); return ""; } catch (e) { return e.message; } }).filter(Boolean);
  check(`「${p.split("/").pop()}」產出網頁的程式沒有語法錯誤`, !syntax.length, syntax.join("；"));
  // 首爾範例不應該出現釜山行程專屬的內容
  if (p.includes("首爾")) {
    const left = ["老花眼鏡", "42.8", "busan-day", "總計（新台幣）"].filter((w) => ha.includes(w));
    check("首爾範例沒有殘留釜山文字", !left.length, left.join("、"));
  }
}

console.log(fails ? `\n${fails} 項不通過` : "\n全部通過");
process.exit(fails ? 1 : 0);
