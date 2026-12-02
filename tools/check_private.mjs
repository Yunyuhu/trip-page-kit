// 發布前的個資檢查：掃描這個資料夾裡「會被公開」的檔案，找出不該出現的字。
//
// 用法（在 trip-page-kit/ 底下執行）：
//   node tools/check_private.mjs                 用預設的禁用字清單 ../private-denylist.txt
//   PRIVATE_DENYLIST=/路徑/清單.txt node tools/check_private.mjs
//
// 設計重點：
// - 禁用字清單本身就是個資（姓名、航班、地址），所以清單放在這個資料夾外面，永遠不進 repo。
//   這支程式只負責讀清單、掃檔案，裡面沒有任何個人資料。
// - 有 git 時，只掃「會被 commit 的檔案」（已追蹤＋未被 .gitignore 排除的新檔）；沒有 git 時掃整個資料夾。
// - Excel（.xlsx）與 zip 會解開來掃裡面的文字，因為範本 Excel 的欄名註解也可能夾帶個資。
// - 圖片、PDF 這類二進位檔沒辦法掃文字，會列出來請人工確認。
// - 結束代碼：0 沒問題；1 找到禁用字；2 找不到清單或其他錯誤。git 的 pre-commit hook 可以直接用這個代碼擋下 commit。

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, relative, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unzip } from "../converter/readers.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const listPath = resolve(process.env.PRIVATE_DENYLIST || join(root, "..", "private-denylist.txt"));

// ---------- 1. 讀禁用字清單 ----------
// 格式：一行一個字串，# 開頭是註解；比對時不分大小寫
if (!existsSync(listPath)) {
  console.error(`找不到禁用字清單：${listPath}\n請建立這個檔案（一行一個不能公開的字串），或用 PRIVATE_DENYLIST 指定位置。`);
  process.exit(2);
}
const terms = readFileSync(listPath, "utf8").split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));
if (!terms.length) { console.error(`禁用字清單是空的：${listPath}`); process.exit(2); }
// 清單不能放在要公開的資料夾裡，不然清單自己就會被公開
if (!relative(root, listPath).startsWith("..")) {
  console.error(`禁用字清單放在要公開的資料夾裡（${listPath}），請移到 trip-page-kit/ 外面。`);
  process.exit(2);
}

// 不需要清單也該擋的東西：任何電子郵件地址。
// 其他跟個人有關的規則（私人分享連結、署名格式等）一律寫在清單裡，這支程式保持通用。
const PATTERNS = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "電子郵件"],
];
// 這些是程式或標準格式本身需要的字，不算個資
const ALLOW = [/^noreply@/i, /@[\d.]+$/];

// ---------- 2. 決定要掃哪些檔案 ----------
function filesToScan() {
  try {
    const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] });
    return out.toString("utf8").split("\0").filter(Boolean);
  } catch {
    // 還沒 git init：掃整個資料夾（略過 .git 與 node_modules）
    const out = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        if (name === ".git" || name === "node_modules") continue;
        const p = join(dir, name);
        statSync(p).isDirectory() ? walk(p) : out.push(relative(root, p));
      }
    };
    walk(root);
    return out;
  }
}

const TEXT = new Set([".js", ".mjs", ".cjs", ".py", ".html", ".htm", ".css", ".md", ".txt", ".json", ".yml", ".yaml", ".csv", ".svg", ".xml", ".toml", ""]);
const ZIPS = new Set([".xlsx", ".zip", ".docx", ".pptx"]);

// ---------- 3. 掃描 ----------
const hits = [], unscanned = [];
const lower = terms.map((t) => t.toLowerCase());

// 掃一段文字，記下每個命中的行號與字串
function scanText(label, text) {
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const l = line.toLowerCase();
    lower.forEach((t, j) => { if (l.includes(t)) hits.push(`${label}:${i + 1}  禁用字「${terms[j]}」`); });
    for (const [re, kind] of PATTERNS) {
      for (const m of line.matchAll(re)) if (!ALLOW.some((a) => a.test(m[0]))) hits.push(`${label}:${i + 1}  ${kind}「${m[0]}」`);
    }
  });
}

const td = new TextDecoder("utf-8");
for (const f of filesToScan()) {
  const ext = extname(f).toLowerCase();
  const buf = readFileSync(join(root, f));
  if (TEXT.has(ext)) scanText(f, td.decode(buf));
  else if (ZIPS.has(ext)) {
    try {
      const entries = await unzip(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      for (const [name, data] of Object.entries(entries)) {
        if (data && /\.(xml|rels|txt|csv|json)$/i.test(name)) scanText(`${f} → ${name}`, td.decode(data));
      }
    } catch (e) { unscanned.push(`${f}（解壓縮失敗：${e.message}）`); }
  } else unscanned.push(f);
}

// ---------- 4. 報告 ----------
console.log(`禁用字 ${terms.length} 個，清單：${listPath}`);
if (unscanned.length) console.log(`\n無法自動掃描、請人工確認的檔案：\n  ${unscanned.join("\n  ")}`);
if (hits.length) {
  console.log(`\n找到 ${hits.length} 處不該公開的內容：\n  ${hits.join("\n  ")}`);
  process.exit(1);
}
console.log("\n沒有找到禁用字。");
