// 建置轉換器網頁：把 converter/ 的模組、行程模板、禁帶物品分析器、範例 Excel 全部塞進一個 HTML 檔。
// 用法（在 trip-page-kit/ 底下執行）：node app/build.mjs
// 輸出：public/index.html
//
// 為什麼要做成單一檔案：
// - 連點兩下就能開，也能離線使用（瀏覽器用 file:// 開啟時不允許載入另一個 JS 模組）。
// - 可以直接發布成 Claude 頁面（Claude 頁面不能載入外部 script）。
// 為什麼不用 esbuild 這類打包工具：只有四個模組、寫法單純，自己改寫就夠，也不用安裝套件。
//
// 原始碼仍然以 converter/、template/ 為準；public/index.html 是產物，不要直接改它。
// 禁帶物品分析器不在這個 repo 裡：依 analyzer.json 的版本從 GitHub Release 下載，檢查碼相符才嵌入（見 tools/fetch_analyzer.mjs）。
// 同一個 commit 不管在哪台電腦、哪一天建置，輸出都一模一樣。

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadAnalyzer } from "../tools/fetch_analyzer.mjs";

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

// ---------- 1. 把 ES 模組改寫成一般 script ----------
// 依相依順序排列：被別人 import 的模組要放前面。
const MODULES = ["converter/schema.js", "converter/readers.js", "converter/core.js"];

// 一個模組 → 一段「立即執行函式」，回傳它 export 的名稱。
// import { A } from "./x.js";  改成  const { A } = __mods["./x.js"];
// export function f / export const C  去掉 export，並記下名稱放進回傳值。
function wrapModule(path, src) {
  const key = "./" + path.split("/").pop();
  const names = [];
  let code = src.replace(/^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?[ \t]*$/gm, (_, list, from) => {
    if (!MODULES.some((m) => "./" + m.split("/").pop() === from)) throw new Error(`${path} 引用了沒有列在 MODULES 的檔案：${from}`);
    return `const {${list}} = __mods[${JSON.stringify(from)}];`;
  });
  code = code.replace(/^export\s+(async\s+function|function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kind, id) => {
    names.push(id);
    return `${kind} ${id}`;
  });
  // 還有其他寫法（export default、多行 import…）就停下來，避免產出壞掉的網頁卻沒發現
  if (/^\s*(import|export)\b/m.test(code)) throw new Error(`${path} 有建置腳本不支援的 import／export 寫法`);
  // 程式碼直接放在 <script> 裡，不能出現會提早結束 script 的字串
  if (/<\/script|<!--/i.test(code)) throw new Error(`${path} 含有 </script 或 <!--，不能直接內嵌`);
  return `__mods[${JSON.stringify(key)}] = (() => {\n${code}\nreturn { ${names.join(", ")} };\n})();`;
}

// ---------- 2. 要內嵌的文字與檔案 ----------
// 文字用 JSON 編碼成字串常數，再把 < 換成 <：模板本身含有 </script>，不換掉會提早結束外層 script。
const jsString = (s) => JSON.stringify(s).replace(/</g, "\\u003c");
const base64 = (p) => readFileSync(new URL(p, root)).toString("base64");

// 下載用的範本（範例資料必須是虛構或公開資訊）
const SAMPLES = [
  { id: "blank", label: "空白範本", file: "空白範本.xlsx" },
  { id: "seoul", label: "範例：首爾兩日遊", file: "範例-首爾兩日遊.xlsx" },
];

// 轉換器版本日期：用最後一個 commit 的日期，不用建置當天，換一天重建結果才會相同
let builtAt = "";
try { builtAt = execFileSync("git", ["log", "-1", "--format=%cs"], { cwd: fileURLToPath(root), encoding: "utf8" }).trim(); } catch (e) { /* 下面統一報錯 */ }
if (!/^\d{4}-\d{2}-\d{2}$/.test(builtAt)) throw new Error("讀不到最後一個 commit 的日期，請在 git repo 裡建置");

// 禁帶物品分析器：下載（或用暫存）並驗證檢查碼；js 是打包檔全文，含 MIT 授權聲明，原封不動嵌入
const A = await loadAnalyzer();
const analyzerInfo = { version: A.version, repo: A.repo, sha256: A.sha256, home: A.home, countries: A.countries, pairs: A.pairs };
const kit = `(() => {
"use strict";
// ======== 以下由 app/build.mjs 自動產生：要修改請改 converter/ 與 template/ 的原始檔，再重新建置 ========
const __mods = {};
${MODULES.map((m) => wrapModule(m, read(m))).join("\n\n")}

// 對畫面程式公開的介面
window.TripKit = {
  readUpload: __mods["./readers.js"].readUpload,
  toPayload: __mods["./core.js"].toPayload,
  buildHtml: __mods["./core.js"].buildHtml,
  template: ${jsString(read("template/trip-template.html"))},
  analyzer: Object.assign(${JSON.stringify(analyzerInfo)}, { js: ${jsString(A.js)} }),
  samples: [
${SAMPLES.map((s) => `    { id: ${JSON.stringify(s.id)}, label: ${JSON.stringify(s.label)}, file: ${JSON.stringify(s.file)}, b64: "${base64("samples/" + s.file)}" }`).join(",\n")}
  ],
  builtAt: ${JSON.stringify(builtAt)},
};
})();`;

// ---------- 3. 組進畫面外殼 ----------
const shell = read("app/shell.html");
const ui = read("app/ui.js");
if (/<\/script|<!--/i.test(ui)) throw new Error("app/ui.js 含有 </script 或 <!--，不能直接內嵌");
for (const mark of ["/*__KIT__*/", "/*__UI__*/"]) if (!shell.includes(mark)) throw new Error(`app/shell.html 少了 ${mark}`);
// 用函式當取代值：避免內容裡的 $& $' 這類字樣被 replace 當成特殊符號
const html = shell.replace("/*__KIT__*/", () => kit).replace("/*__UI__*/", () => ui);

mkdirSync(new URL("public/", root), { recursive: true });
writeFileSync(new URL("public/index.html", root), html);
console.log(`已輸出 public/index.html，約 ${Math.round(Buffer.byteLength(html) / 1024)} KB（轉換器 ${builtAt}，分析器 ${A.version}）`);
