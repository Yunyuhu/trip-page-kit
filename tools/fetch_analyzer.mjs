// 取得並驗證禁帶物品分析器的打包檔。轉換器的禁帶查詢只從這裡來，不在這個 repo 保存任何複本。
//
// 設定在 analyzer.json：
//   version  分析器的版本號（日期格式，例如 2026.12.03.1）
//   repo     分析器的 GitHub 專案網址（網頁上的「版本紀錄」連結用它組出來）
//   url      那一版 GitHub Release 的打包檔網址
//   sha256   打包檔的檢查碼
//   home     出發國代碼；轉換器目前以台灣為出發國
//
// 流程：先看暫存資料夾 .cache/analyzer/（不進 git），檢查碼相符就直接用；
//       沒有暫存或不相符，就從 url 下載，檢查碼相符才寫進暫存。不相符一律停下來，不會嵌入來路不明的程式。
// 升級版本：改 analyzer.json 的 version、url、sha256 三個值，再建置與測試。
//
// 用法：
//   node tools/fetch_analyzer.mjs                         下載（或用暫存）並驗證，印出版本與收錄國家
//   import { loadAnalyzer } from "./fetch_analyzer.mjs"   給建置腳本與測試使用
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const DIRS = ["enter", "return", "carry", "check"];

/** 讀 analyzer.json 並檢查每個欄位的格式 */
export function readConfig() {
  const c = JSON.parse(readFileSync(new URL("analyzer.json", root), "utf8"));
  const bad = (msg) => { throw new Error("analyzer.json 設定有誤：" + msg); };
  if (!/^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/.test(c.version || "")) bad("version 要是日期版本號，例如 2026.12.03.1");
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(c.repo || "")) bad("repo 要是 GitHub 專案的 https 網址");
  if (!(c.url || "").startsWith(c.repo + "/releases/download/" + c.version + "/")) bad("url 要是 repo 底下、同一個版本號的 Release 檔案");
  if (!/^[0-9a-f]{64}$/.test(c.sha256 || "")) bad("sha256 要是 64 個小寫十六進位字元");
  if (!/^[A-Z]{2}$/.test(c.home || "")) bad("home 要是兩個大寫字母的國家代碼");
  return c;
}

/** 取得打包檔的位元組：暫存相符就用暫存，否則下載並驗證 */
async function getBytes(c) {
  const dir = new URL(".cache/analyzer/", root);
  const file = new URL(c.url.split("/").pop(), dir);
  if (existsSync(file)) {
    const buf = readFileSync(file);
    if (sha256(buf) === c.sha256) return buf;
    console.warn("暫存的分析器檢查碼不符，重新下載");
  }
  let res;
  try { res = await fetch(c.url, { redirect: "follow" }); }
  catch (e) { throw new Error(`下載分析器失敗：${e.message}\n  網址：${c.url}\n  建置需要能連上 GitHub。`); }
  if (!res.ok) throw new Error(`下載分析器失敗：HTTP ${res.status}\n  網址：${c.url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256(buf);
  if (got !== c.sha256) throw new Error(`分析器打包檔的檢查碼不符，停止建置。\n  設定：${c.sha256}\n  下載：${got}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, buf);
  return buf;
}

/**
 * 載入分析器：驗證檢查碼，在隔離的 vm 裡執行一次（不給 require、檔案、網路），讀出版本與收錄國家，
 * 並算出每個目的國的查證統計。回傳：
 *   { version, repo, sha256, home, js, countries: [{ code, name }], pairs: { 目的國代碼: 統計 } }
 *   統計：{ asOf, total, verified, withSource, withOfficial }
 *     withSource   附了任何出處（官方、航空公司或新聞）的條數
 *     withOfficial 至少有一個官方出處的條數；網頁寫「官方」一律用這個數字
 */
export async function loadAnalyzer() {
  const c = readConfig();
  const js = (await getBytes(c)).toString("utf8");
  // 打包檔要整段放進 <script>，不能有會提早結束 script 的字串
  if (/<\/script|<!--/i.test(js)) throw new Error("分析器打包檔含有 </script 或 <!--，不能直接內嵌");

  const ctx = vm.createContext({});
  vm.runInContext(js, ctx, { filename: c.url.split("/").pop() });
  const P = ctx.ProhibitedItems;
  if (!P || typeof P.compose !== "function" || typeof P.mount !== "function") throw new Error("分析器打包檔沒有提供 ProhibitedItems.compose／mount");
  if (P.version !== c.version) throw new Error(`分析器打包檔的版本是 ${P.version}，和 analyzer.json 的 ${c.version} 不同`);

  // vm 裡的物件轉成一般物件，避免帶著另一個執行環境的原型
  const countries = JSON.parse(JSON.stringify(P.countries()));
  if (!countries.some((x) => x.code === c.home)) throw new Error(`分析器沒有收錄出發國 ${c.home}`);
  const pairs = {};
  for (const { code } of countries) {
    if (code === c.home) continue;
    const d = JSON.parse(JSON.stringify(P.compose(c.home, code)));
    let withOfficial = 0;
    for (const it of d.items || []) for (const dir of DIRS) {
      const r = it[dir];
      if (r && (r.sources || []).some((id) => d.sources?.[id]?.type === "official")) withOfficial++;
    }
    const info = d.info || {};
    pairs[code] = { asOf: info.asOf, total: info.total, verified: info.verified, withSource: info.withSource, withOfficial };
  }
  return { version: c.version, repo: c.repo, sha256: c.sha256, home: c.home, js, countries, pairs };
}

// 直接執行時：下載（或用暫存）並驗證，印出結果
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const a = await loadAnalyzer();
    console.log(`分析器 ${a.version} 檢查碼相符（${a.sha256.slice(0, 12)}…），出發國 ${a.home}`);
    for (const { code, name } of a.countries) {
      if (code === a.home) continue;
      const s = a.pairs[code];
      console.log(`  ${name}（${code}）：規則庫 ${s.asOf}，已查證 ${s.verified} / ${s.total} 條，附出處 ${s.withSource} 條，其中官方 ${s.withOfficial} 條`);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
