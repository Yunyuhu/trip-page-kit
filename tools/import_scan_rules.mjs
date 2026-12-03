// 從禁帶物品分析器匯入台灣 ⇄ 韓國規則庫，重新產生 converter/scan-data.js。
//
// 用法：node tools/import_scan_rules.mjs [分析器資料夾]
//   分析器資料夾預設是這個專案旁邊的 ../prohibited-items-analyzer。
//
// 產生兩個匯出：
//   SCAN_KR       查詢元件（template/scanner.js）讀的格式：{ items: [{ name, kw, kr, tw, carry, check }], fallback }
//   SCAN_KR_INFO  規則庫日期與查證數量，行程網頁用來顯示「規則庫版本」與查證狀態
//
// 每次分析器的規則有更新，就跑一次這支、再跑測試。日期與數量都從分析器讀出來，不要手改 scan-data.js。
import { execFileSync } from "node:child_process";
import { writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const dir = resolve(process.argv[2] || resolve(here, "../../prohibited-items-analyzer"));
const out = resolve(here, "../converter/scan-data.js");

if (!existsSync(resolve(dir, "tools/export_legacy.mjs"))) {
  console.error(`找不到分析器：${dir}\n請把分析器資料夾的路徑當參數傳進來。`);
  process.exit(2);
}

// 用分析器自己的指令輸出資料（出發國 TW、目的國 KR）
const run = (script) => execFileSync(process.execPath, [resolve(dir, script), "TW", "KR"], { cwd: dir, encoding: "utf8" });
const legacy = JSON.parse(run("tools/export_legacy.mjs"));
const composed = JSON.parse(run("tools/compose.mjs"));
const { info } = composed;
const commit = execFileSync("git", ["-C", dir, "log", "-1", "--format=%h"], { encoding: "utf8" }).trim();

// 檢查格式：分析器的輸出改了樣子時直接停下來，避免默默產生壞掉的資料
const fail = (msg) => { console.error("分析器輸出的格式不對：" + msg); process.exit(1); };
const VERDICTS = new Set(["ok", "no", "limit", "ask"]);
if (!Array.isArray(legacy.items) || !legacy.items.length) fail("items 是空的");
if (typeof legacy.fallback !== "string" || !legacy.fallback) fail("缺少 fallback");
for (const it of legacy.items) {
  if (typeof it.name !== "string" || !it.name) fail("有物品沒有名稱");
  if (!Array.isArray(it.kw)) fail(`「${it.name}」的關鍵字不是清單`);
  for (const d of ["kr", "tw", "carry", "check"]) {
    const v = it[d];
    if (!Array.isArray(v) || !VERDICTS.has(v[0]) || typeof v[1] !== "string") fail(`「${it.name}」的 ${d} 結論格式不對`);
  }
}
if (!/^\d{4}-\d{2}-\d{2}$/.test(info.asOf || "")) fail("info.asOf 不是日期");
for (const k of ["total", "verified", "withSource"]) if (!Number.isInteger(info[k])) fail(`info.${k} 不是整數`);
if (typeof info.sourced !== "boolean") fail("info.sourced 不是 true／false");

// 分出「至少一個官方出處」的條數：info.withSource 算的是附了任何出處（官方、航空公司或新聞都算），
// 網頁要分開寫，所以這裡從組合結果逐條數。出處類型只有 official、airline、news 三種，出現別的就停下來。
const SOURCE_TYPES = new Set(["official", "airline", "news"]);
const sources = composed.sources || {};
let total = 0, withOfficial = 0, withAny = 0;
for (const it of composed.items || []) {
  for (const d of ["enter", "return", "carry", "check"]) {
    const rule = it[d];
    if (!rule) fail(`「${it.name}」缺少 ${d} 方向的規則`);
    total++;
    const types = (rule.sources || []).map((id) => {
      const s = sources[id];
      if (!s) fail(`「${it.name}」的 ${d} 引用了不存在的出處 ${id}`);
      if (!SOURCE_TYPES.has(s.type)) fail(`出處 ${id} 的類型「${s.type}」不認得`);
      return s.type;
    });
    if (types.length) withAny++;
    if (types.includes("official")) withOfficial++;
  }
}
// 自己數的結果要和分析器的 info 一致，對不上就表示兩邊的算法不同，不能上線
if (total !== info.total || withAny !== info.withSource) fail(`條數對不上：自己數 ${total} 條、附出處 ${withAny} 條；info 是 ${info.total} 條、${info.withSource} 條`);

const meta = { asOf: info.asOf, total: info.total, verified: info.verified, withSource: info.withSource, withOfficial, sourced: info.sourced };
const js = `// 由 tools/import_scan_rules.mjs 自動產生，不要手改。
// 來源：禁帶物品分析器（commit ${commit}）的台灣 ⇄ 韓國規則庫，規則庫日期 ${info.asOf}。
// 規則的官方出處、查證日期與更新紀錄都在分析器裡；這裡只放查詢元件需要的欄位。
export const SCAN_KR = ${JSON.stringify(legacy)};
export const SCAN_KR_INFO = ${JSON.stringify(meta)};
`;
writeFileSync(out, js);
console.log(`已更新 converter/scan-data.js：${legacy.items.length} 項物品，規則庫日期 ${info.asOf}，`
  + `已查證 ${info.verified} / ${info.total} 條，附出處 ${info.withSource} 條，其中官方 ${withOfficial} 條（分析器 commit ${commit}）`);
