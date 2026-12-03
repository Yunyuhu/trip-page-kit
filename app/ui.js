// 轉換器網頁的畫面邏輯：選檔 → 讀檔 → 轉換 → 顯示摘要與警告 → 預覽 → 下載。
// 讀檔與轉換都用 window.TripKit（由 app/build.mjs 從 converter/ 內嵌進來），全部在使用者的瀏覽器裡完成。
(() => {
  "use strict";
  const K = window.TripKit;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // 最近一次成功轉換的結果，下載按鈕會用到
  let current = null;

  // ---------- 小工具 ----------
  // base64 → ArrayBuffer（內嵌的範例 Excel）
  function fromBase64(b64) {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  // 檔名去掉 Windows／macOS 不允許的字元
  const safeName = (s) => String(s || "行程").replace(/[\\/:*?"<>|\n\r]+/g, "").trim().slice(0, 60) || "行程";

  // 存檔：在 Claude 頁面裡要透過 downloads 能力（使用者會看到確認框），其他環境用一般的下載連結
  let claudeDownloads;
  async function saveFile(filename, blob) {
    if (claudeDownloads === undefined) {
      claudeDownloads = null;
      try { if (window.claude && window.claude.use) claudeDownloads = await window.claude.use("downloads"); } catch (e) {}
    }
    if (claudeDownloads) {
      await claudeDownloads.save({ filename, data: blob });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  // 存檔失敗時給使用者看得懂的說明
  function saveError(e) {
    if (e && e.code === "declined") return "";                 // 使用者自己按了取消
    if (e && e.code === "rate_limited") return "請稍後再試";
    return "這裡無法下載，請改用電腦上的瀏覽器開啟這個轉換器";
  }

  function setStatus(text, kind) {
    const el = $("status");
    el.textContent = text;
    el.className = "status" + (kind ? " " + kind : "");
  }

  // ---------- 轉換 ----------
  // sheets 是 { 工作表名稱: 二維陣列 }，source 是顯示用的檔名
  function convert(sheets, source) {
    const { payload: P, warnings } = K.toPayload(sheets);
    // 沒有任何一天就無法產生能用的網頁（模板一開始就要找第 1 天）
    const fatal = !P.days.length;
    current = fatal ? null : { html: K.buildHtml(K.template, P, K.scanner), title: P.cfg.title };
    showResult(P, warnings, source, fatal);
  }

  // 讀使用者選的檔案。多個檔案（例如 Notion 的幾個 CSV）會合併成同一份行程
  async function handleFiles(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    // 顯示用的來源名稱：Notion 一次會有十幾個 CSV，全部列出來太長，只寫檔案數
    const label = files.length > 2 ? `${files.length} 個檔案` : files.map((f) => f.name).join("、");
    $("result").hidden = false;
    setStatus("讀取中…");
    let reading = files[0].name;                              // 出錯時告訴使用者是哪個檔案
    try {
      const sheets = {};
      for (const f of files) {
        reading = f.name;
        Object.assign(sheets, await K.readUpload(f.name, await f.arrayBuffer()));
      }
      convert(sheets, label);
    } catch (e) {
      current = null;
      showResult(null, [], reading, true, e);
    }
    $("file").value = "";                                    // 同一個檔案改完再選一次也會觸發
  }

  async function trySample() {
    const s = K.samples.find((x) => x.id === "seoul");
    $("result").hidden = false;
    setStatus("讀取範例中…");
    try {
      convert(await K.readUpload(s.file, fromBase64(s.b64)), s.file);
    } catch (e) {
      showResult(null, [], s.file, true, e);
    }
  }

  // ---------- 顯示結果 ----------
  function showResult(P, warnings, source, fatal, error) {
    const dl = $("download"), frame = $("preview");
    dl.disabled = fatal;
    $("dlmsg").textContent = "";
    $("summary").innerHTML = "";
    frame.hidden = $("previewnote").hidden = fatal;

    if (error) {
      setStatus(`讀不到「${source}」：${error.message || error}`, "err");
    } else if (fatal) {
      setStatus(`「${source}」裡找不到任何一天的行程，請對照範本的工作表名稱與欄名。`, "err");
    } else {
      setStatus(`已轉換「${source}」${warnings.length ? `，有 ${warnings.length} 個地方要檢查` : "，沒有發現問題"}。`, warnings.length ? "" : "ok");
      const days = P.days, items = days.reduce((n, d) => n + d.items.length, 0);
      const rows = [
        ["標題", P.cfg.title],
        ["日期", days.length ? `${days[0].date} 到 ${days[days.length - 1].date}，共 ${days.length} 天` : ""],
        ["內容", `行程 ${items} 段、地點 ${P.places.filter((p) => p.cat !== "stay").length} 個、住宿 ${P.hotels.length} 間、待辦 ${P.bookings.length} 項`],
        // 摘要寫出規則庫日期與查證數量，轉換的人一眼就知道資料新不新、出處齊不齊
        ["禁帶查詢", P.scan ? `已附上（${P.cfg.country}${P.scanInfo ? `，規則庫 ${P.scanInfo.asOf} 版，已查證 ${P.scanInfo.verified} / ${P.scanInfo.total} 條，${P.scanInfo.withSource} 條附出處${Number.isInteger(P.scanInfo.withOfficial) ? `（官方 ${P.scanInfo.withOfficial} 條）` : ""}` : ""}）` : "未附上（目前只有韓國的規則庫）"],
        ["儲存代號", `${P.cfg.storeKey}（同一趟行程重新產生時保持不變，已勾選的項目才不會消失）`],
      ];
      $("summary").innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
      // 預覽：沙盒 iframe，不給 allow-same-origin，所以預覽頁讀寫不到轉換器自己的儲存空間
      frame.srcdoc = current.html;
    }

    $("warnings").innerHTML = (warnings || []).map((w) => `<li>${esc(w)}</li>`).join("");
    $("warnbox").hidden = !(warnings && warnings.length);
    $("result").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- 事件 ----------
  function init() {
    // 舊瀏覽器沒有內建解壓縮，讀不了 xlsx 與 zip
    if (!("DecompressionStream" in window)) $("oldbrowser").hidden = false;

    // 範本下載按鈕
    $("samplebtns").innerHTML = K.samples.map((s) => `<button type="button" class="btn" data-sample="${esc(s.id)}">下載${esc(s.label)}</button>`).join("");
    $("samplebtns").addEventListener("click", async (ev) => {
      const btn = ev.target.closest("[data-sample]");
      if (!btn) return;
      const s = K.samples.find((x) => x.id === btn.dataset.sample);
      try {
        await saveFile(s.file, new Blob([fromBase64(s.b64)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      } catch (e) { alert(saveError(e) || "已取消"); }
    });

    $("file").addEventListener("change", (ev) => handleFiles(ev.target.files));
    $("trysample").addEventListener("click", trySample);

    // 拖放：拖到整頁任何地方都可以放，避免瀏覽器直接把檔案打開
    const drop = $("drop");
    ["dragenter", "dragover"].forEach((t) => document.addEventListener(t, (ev) => { ev.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((t) => document.addEventListener(t, (ev) => { ev.preventDefault(); if (t === "drop" || !ev.relatedTarget) drop.classList.remove("over"); }));
    document.addEventListener("drop", (ev) => { if (ev.dataTransfer && ev.dataTransfer.files.length) handleFiles(ev.dataTransfer.files); });

    $("download").addEventListener("click", async () => {
      if (!current) return;
      $("dlmsg").textContent = "";
      try {
        await saveFile(safeName(current.title) + ".html", new Blob([current.html], { type: "text/html;charset=utf-8" }));
        $("dlmsg").textContent = "已下載。用手機瀏覽器打開，或傳到雲端硬碟分享給同行的人。";
      } catch (e) { $("dlmsg").textContent = saveError(e); }
    });

    $("version").textContent = `轉換器版本 ${K.builtAt}`;
  }

  init();
})();
