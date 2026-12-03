/*
 * 禁帶物品查詢工具（台灣 ⇄ 韓國，搭機）
 * 用法：TripScanner.mount(容器元素, {
 *   items, fallback,          // 規則庫（converter/scan-data.js，由 tools/import_scan_rules.mjs 從分析器匯入）
 *   ai: async (blob) => 結果 | null,   // 拍照辨識；沒有就不顯示拍照按鈕
 *   barcode: true             // 條碼查成分（需要能連外網，Claude 版關閉）
 * })
 * 三種查法共用同一種結果格式：{ name, kr:[結論,說明], tw, carry, check, src }
 * 結論代碼：ok 可以、no 不行、limit 有條件、ask 不確定請申報
 */
(function () {
  "use strict";

  const LABEL = { ok: "可以", no: "不行", limit: "有條件", ask: "請申報／查詢" };
  // 四個方向的欄名；帶進哪個國家由 mount 的 country 參數決定
  let COLS = [["kr", "帶進當地"], ["tw", "帶回台灣"], ["carry", "手提上機"], ["check", "托運"]];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, "");

  // 關鍵字搜尋：查詢字包含關鍵字，或關鍵字包含查詢字，就算命中；名稱完全命中排最前面
  function search(items, q) {
    const n = norm(q);
    if (!n) return [];
    const scored = [];
    for (const it of items) {
      let score = 0;
      if (norm(it.name).includes(n)) score = 3;
      for (const k of it.kw) {
        const kk = norm(k);
        if (kk === n) score = Math.max(score, 4);
        else if (n.includes(kk) && kk.length >= 1) score = Math.max(score, 2 + kk.length / 10);
        else if (kk.includes(n) && n.length >= 2) score = Math.max(score, 1);
      }
      if (score) scored.push([score, it]);
    }
    return scored.sort((a, b) => b[0] - a[0]).slice(0, 5).map((x) => x[1]);
  }

  // 一筆結果的卡片
  function card(r) {
    const cells = COLS.map(([k, label]) => {
      const v = r[k] || ["ask", ""];
      const code = LABEL[v[0]] ? v[0] : "ask";
      return `<div class="sc-cell sc-${code}"><span class="sc-dir">${label}</span><b>${LABEL[code]}</b>${v[1] ? `<span class="sc-why">${esc(v[1])}</span>` : ""}</div>`;
    }).join("");
    return `<div class="sc-card"><div class="sc-name">${esc(r.name)}${r.src ? `<span class="sc-src">${esc(r.src)}</span>` : ""}</div><div class="sc-grid">${cells}</div>${r.tip ? `<p class="sc-tip">${esc(r.tip)}</p>` : ""}</div>`;
  }

  // 條碼：用 Open Food Facts 查成分，判斷有沒有肉、蛋、新鮮蔬果
  async function lookupBarcode(code, items) {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,ingredients_text,ingredients_tags,categories_tags`);
    const j = await res.json();
    if (j.status !== 1) return null;
    const p = j.product || {};
    const tags = [...(p.ingredients_tags || []), ...(p.categories_tags || [])].join(" ");
    const text = (p.ingredients_text || "") + " " + tags;
    const meat = /(meat|pork|beef|chicken|ham|bacon|sausage|lard|豬|牛肉|雞肉|肉)/i.test(text);
    const egg = /(en:egg|whole-egg|雞蛋|蛋)/i.test(text);
    const name = p.product_name || `條碼 ${code}`;
    if (meat || egg) {
      return { name, src: "條碼成分", kr: ["no", `成分含${meat ? "肉" : "蛋"}`], tw: ["no", `成分含${meat ? "肉" : "蛋"}`], carry: ["ok", ""], check: ["ok", ""],
        tip: "依資料庫成分判斷；以包裝上的實際成分為準。" };
    }
    const hit = search(items, name)[0];
    if (hit) return { ...hit, name: `${name}（近似：${hit.name}）`, src: "條碼＋規則庫" };
    return { name, src: "條碼成分", kr: ["ok", "成分沒看到肉或蛋"], tw: ["ok", "成分沒看到肉或蛋"], carry: ["limit", "液體超過 100ml 要托運"], check: ["ok", ""],
      tip: "資料庫的成分不一定完整，買之前再看一下包裝。" };
  }

  function mount(root, opts) {
    const items = opts.items || [];
    COLS = [["kr", `帶進${opts.country || "當地"}`], ["tw", "帶回台灣"], ["carry", "手提上機"], ["check", "托運"]];
    root.innerHTML = `
      <div class="sc-bar">
        <input type="search" class="sc-q" placeholder="輸入物品，例如：泡麵、行動電源、草莓" aria-label="查詢物品">
        ${opts.ai ? `<label class="btn sc-photo">📷 拍照問 AI<input type="file" accept="image/*" capture="environment" hidden></label>` : ""}
        ${opts.barcode && "BarcodeDetector" in window ? `<label class="btn sc-bc">條碼<input type="file" accept="image/*" capture="environment" hidden></label>` : ""}
      </div>
      <p class="sc-msg small muted" aria-live="polite"></p>
      <div class="sc-out"></div>`;
    const $q = root.querySelector(".sc-q"), $out = root.querySelector(".sc-out"), $msg = root.querySelector(".sc-msg");
    const show = (list, msg) => { $msg.textContent = msg || ""; $out.innerHTML = list.map(card).join(""); };

    $q.addEventListener("input", () => {
      const q = $q.value.trim();
      if (!q) return show([]);
      const hits = search(items, q);
      show(hits, hits.length ? "" : opts.fallback);
    });

    const photo = root.querySelector(".sc-photo input");
    if (photo) photo.addEventListener("change", async () => {
      const f = photo.files && photo.files[0];
      photo.value = "";
      if (!f) return;
      show([], "AI 辨識中，第一次使用會先詢問是否允許……");
      try {
        const r = await opts.ai(f);
        if (!r) return show([], "這裡沒辦法使用拍照辨識，請改用文字查詢。");
        show([{ ...r, src: "AI 辨識" }], "AI 的判斷僅供參考，以海關現場為準。");
      } catch (e) {
        show([], e && e.userMessage ? e.userMessage : "辨識失敗，請換一張清楚一點的照片，或改用文字查詢。");
      }
    });

    const bc = root.querySelector(".sc-bc input");
    if (bc) bc.addEventListener("change", async () => {
      const f = bc.files && bc.files[0];
      bc.value = "";
      if (!f) return;
      show([], "讀取條碼中……");
      try {
        const codes = await new window.BarcodeDetector().detect(await createImageBitmap(f));
        if (!codes.length) return show([], "照片裡找不到條碼，請拍近一點。");
        const r = await lookupBarcode(codes[0].rawValue, items);
        show(r ? [r] : [], r ? "" : `資料庫查不到這個條碼（${codes[0].rawValue}），請改用文字查詢或拍照問 AI。`);
      } catch (e) {
        show([], "條碼查詢失敗，請改用文字查詢。");
      }
    });
  }

  // 給 AI 的指示：附上規則庫摘要，要求回傳固定格式的 JSON
  function aiPrompt(items) {
    const brief = items.map((it) => `${it.name}：韓國 ${it.kr[0]}，台灣 ${it.tw[0]}，手提 ${it.carry[0]}，托運 ${it.check[0]}`).join("\n");
    return [
      "你是出國行李檢查小幫手。使用者從台灣搭飛機去韓國，回程再帶東西回台灣。",
      "請看照片，認出照片裡的物品（若是食品包裝，請讀成分表找肉、蛋、乳製品）。",
      "參考下面的規則庫做判斷；規則庫沒有的，依常識判斷，拿不準就給 ask。",
      "結論代碼只能用：ok（可以）、no（不行）、limit（有條件）、ask（不確定，請申報或查詢）。說明用繁體中文，每格 30 字內。",
      "只回一個 JSON 物件，格式：",
      '{"name":"物品名稱","kr":["代碼","說明"],"tw":["代碼","說明"],"carry":["代碼","說明"],"check":["代碼","說明"],"tip":"一句提醒"}',
      "規則庫：", brief,
    ].join("\n");
  }

  window.TripScanner = { mount, search, aiPrompt };
})();
