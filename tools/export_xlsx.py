# -*- coding: utf-8 -*-
"""
把目前的行程頁資料（index.html 內嵌的 DATA）匯出成符合範本格式的 Excel。
用法：python3 export_xlsx.py ../index.html 輸出檔.xlsx

匯出的檔案同時就是轉換器的範例：改內容、重新上傳到轉換器，就能產生新的網頁。
"""
import json
import re
import sys
import urllib.parse

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from schema import CAT_ZH, INFO_KEYS, KIND_ZH, PASS_ZH, SHEETS

FONT = "Arial"
HEAD_FILL = PatternFill("solid", fgColor="1F4E5F")
HELP_FILL = PatternFill("solid", fgColor="EEF3F5")
THIN = Side(style="thin", color="C9D3D8")


def load_data(html_path):
    """從 index.html 取出內嵌的 DATA JSON。"""
    s = open(html_path, encoding="utf-8").read()
    m = re.search(r"const DATA = (\{.*?\});\n", s, re.S)
    return json.loads(m.group(1).replace("\\u003c", "<"))


def ids(v):
    """代號清單 → 「、」分隔字串。"""
    return "、".join(v or [])


def links_text(links):
    """連結清單 → 每行一個「名稱｜網址」。"""
    return "\n".join(f"{l['t']}｜{l['u']}" for l in (links or []))


def naver_url(q):
    return "https://map.naver.com/p/search/" + urllib.parse.quote(q)


def build_rows(D):
    """依 SHEETS 的欄位順序，把 DATA 轉成各工作表的資料列（dict 以內部鍵為 key）。"""
    inv_kind = {v: k for k, v in KIND_ZH.items()}
    inv_cat = {v: k for k, v in CAT_ZH.items()}
    inv_pass = {v: k for k, v in PASS_ZH.items()}
    R = {}

    info = {
        "title": "行程地圖", "dest": "", "travelers": D["travelers"], "home_cur": "TWD",
        "cur": "KRW", "rate": D["costRate"], "lang": "ko-KR", "map": "naver",
        "baggage": D["baggage"], "emergency": D["emergency"], "entry": "\n".join(D["entry"]),
        "packing_notes": "\n".join(D["packingNotes"]), "rules_note": D["rulesNote"],
    }
    c, sh = D.get("cfg", {}), D.get("cfg", {}).get("sheet", {})
    info.update({
        "title": c.get("title", info["title"]), "dest": c.get("dest", info["dest"]), "country": c.get("country", ""),
        "home_name": c.get("homeName", ""), "home_sym": c.get("homeSym", ""), "cur_name": c.get("curName", ""), "cur_sym": c.get("curSym", ""),
        "lang_name": c.get("langName", ""), "local_name": c.get("localName", ""), "pass_name": c.get("passName", ""),
        "sheet_place": sh.get("place", ""), "sheet_arrival": sh.get("arrival", ""), "sheet_departure": sh.get("departure", ""),
        "sheet_duration": sh.get("duration", ""), "sheet_purpose": sh.get("purpose", ""),
        "store_key": c.get("storeKey", ""), "map_sea": c.get("mapSea", ""),
    })
    R["基本資訊"] = [{"key": zh, "value": info.get(k, ""), "help": h} for zh, k, h in INFO_KEYS]
    R["航班"] = D["flights"]
    # 住宿在地圖上的區域：用頁面資料裡的 map_area，沒有就留空讓使用者填
    R["住宿"] = [{**h, "map_area": h.get("map_area", ""), "url": ""} for h in D["hotels"]]
    R["區域"] = [{"id": k, **v} for k, v in D["areas"].items()]
    R["地點"] = [{
        **p, "cat": inv_cat.get(p["cat"], p["cat"]), "pass": inv_pass.get(p.get("pass", ""), ""),
        # 自動產生的 NAVER 連結不用存；只有手動指定的固定連結才寫進去
        "url": "" if p.get("url") == naver_url(p.get("q", "")) else p.get("url", ""),
        "q": "" if p.get("q") == p.get("ko") else p.get("q", ""),
    } for p in D["places"] if p["cat"] != "stay"]
    R["每日"] = [{**{k: v for k, v in d.items() if k != "items"}, "route": ids(d["route"])} for d in D["days"]]
    R["行程"] = []
    for d in D["days"]:
        for it in sorted(d["items"], key=lambda x: x["t"]):
            r = it.get("rain") or {}
            R["行程"].append({
                "day": d["id"], "t": it["t"], "k": inv_kind[it["k"]], "title": it["title"],
                "main": ids(it["main"]), "alt": ids(it["alt"]), "note": it.get("note", ""),
                "rain_title": r.get("title", ""),
                "rain_main": ids(r.get("main")), "rain_alt": ids(r.get("alt")), "rain_note": r.get("note", ""),
            })
    R["預訂"] = [{**b, "links": links_text(b.get("links")),
                 "opts": "\n".join(f"{o['t']}｜{o['d']}" for o in b.get("opts", []))} for b in D["bookings"]]
    R["攜帶"] = [{"cat": g["cat"], "item": x} for g in D["packing"] for x in g["items"]]
    R["費用"] = [{k: c.get(k, "") for k in ("name", "price", "cur", "qty", "note")} for c in D["costItems"]]
    R["常用語"] = [{"cat": g["cat"], **x} for g in D["phrases"] for x in g["items"]]
    R["禁帶規則"] = [{"title": g["title"], "rule": rule, "links": links_text(g.get("links")) if i == 0 else ""}
                  for g in D["rules"] for i, rule in enumerate(g["rules"])]
    return R


def style_sheet(ws, cols, widths):
    """表頭樣式、欄寬、凍結窗格、表頭註解（欄位說明）。"""
    for i, (name, key, help_) in enumerate(cols, 1):
        c = ws.cell(row=1, column=i, value=name)
        c.font = Font(name=FONT, bold=True, color="FFFFFF")
        c.fill = HEAD_FILL
        c.alignment = Alignment(vertical="center", wrap_text=True)
        if help_:
            c.comment = Comment(help_, "範本說明")
        ws.column_dimensions[get_column_letter(i)].width = widths.get(key, 14)
    ws.freeze_panes = "A2"
    ws.row_dimensions[1].height = 22


WIDTHS = {"note": 48, "tip": 48, "text": 48, "title": 30, "rule": 60, "links": 40, "zh": 24, "ko": 24,
          "en": 30, "addr_ko": 28, "addr_en": 34, "hours": 30, "price": 14, "ref": 30, "value": 50, "help": 40,
          "main": 22, "alt": 26, "rain_title": 28, "rain_note": 40, "item": 40, "name": 32, "dep": 30, "arr": 26,
          "route": 30, "stay": 28, "url": 30, "q": 20, "when": 24, "subtotal": 16, "ro": 24, "key": 14}


def write_workbook(R, out):
    wb = Workbook()
    # 第一張：使用說明
    ws = wb.active
    ws.title = "使用說明"
    lines = [
        ("行程網頁範本", True),
        ("這份 Excel 填好後，上傳到轉換器就會產生互動式行程網頁。", False),
        ("", False),
        ("怎麼填", True),
        ("1. 每個工作表第一列是欄名，請勿修改欄名；欄位順序可以調整。", False),
        ("2. 把滑鼠移到欄名上，會看到該欄的填寫說明。", False),
        ("3. 「地點」的代號是全檔的鑰匙：行程的主選、備選都寫地點代號，多個用「、」分隔。", False),
        ("4. 「區域」決定示意地圖上的位置，X 從左到右 0 到 300，Y 從上到下 0 到 260。", False),
        ("5. 雨天欄位空白表示下雨照常；只要填了任一雨天欄位，網頁上那天就能切換雨天版。", False),
        ("6. 「費用」的小計是公式，會依基本資訊的匯率自動換算，不用填。", False),
        ("", False),
        ("工作表一覽", True),
    ]
    for name in ["基本資訊", *[n for n in SHEETS if n != "基本資訊"]]:
        lines.append((f"・{name}：{len(R.get(name, []))} 列", False))
    for i, (t, bold) in enumerate(lines, 1):
        c = ws.cell(row=i, column=1, value=t)
        c.font = Font(name=FONT, bold=bold, size=13 if i == 1 else 11)
    ws.column_dimensions["A"].width = 90

    sheet_refs = {}
    for name, cols in SHEETS.items():
        ws = wb.create_sheet(name)
        style_sheet(ws, cols, WIDTHS)
        keys = [c[1] for c in cols]
        for r, row in enumerate(R.get(name, []), 2):
            for ci, k in enumerate(keys, 1):
                if k == "subtotal":
                    continue
                v = row.get(k, "")
                cell = ws.cell(row=r, column=ci, value=v if v != "" else None)
                cell.font = Font(name=FONT)
                cell.alignment = Alignment(vertical="top", wrap_text=k in WIDTHS and WIDTHS[k] >= 30)
                cell.border = Border(bottom=THIN)
        sheet_refs[name] = (keys, len(R.get(name, [])) + 1)

    # 基本資訊：說明欄底色淡一點，提示這欄是說明
    ws = wb["基本資訊"]
    for r in range(2, ws.max_row + 1):
        ws.cell(row=r, column=3).fill = HELP_FILL
        ws.cell(row=r, column=3).font = Font(name=FONT, color="5A6B73")

    # 費用：小計公式＋總計＋每人
    ws = wb["費用"]
    keys, last = sheet_refs["費用"]
    col = {k: get_column_letter(i + 1) for i, k in enumerate(keys)}
    info_rows = {k: i + 2 for i, (_, k, _) in enumerate(INFO_KEYS)}
    rate_ref = f"基本資訊!$B${info_rows['rate']}"
    home_ref = f"基本資訊!$B${info_rows['home_cur']}"
    pax_ref = f"基本資訊!$B${info_rows['travelers']}"
    for r in range(2, last + 1):
        p, q, cur = f"{col['price']}{r}", f"{col['qty']}{r}", f"{col['cur']}{r}"
        c = ws[f"{col['subtotal']}{r}"]
        # 幣別等於本國貨幣就直接相乘，否則除以匯率換回本國貨幣
        c.value = f'=IF({cur}={home_ref},{p}*{q},{p}*{q}/{rate_ref})'
        c.number_format = "#,##0"
        c.font = Font(name=FONT)
        ws[f"{col['price']}{r}"].number_format = "#,##0"
    tr = last + 2
    ws[f"{col['name']}{tr}"] = "總計（本國貨幣）"
    ws[f"{col['subtotal']}{tr}"] = f"=SUM({col['subtotal']}2:{col['subtotal']}{last})"
    ws[f"{col['name']}{tr + 1}"] = "每人"
    ws[f"{col['subtotal']}{tr + 1}"] = f"=IF({pax_ref}>0,{col['subtotal']}{tr}/{pax_ref},0)"
    for r in (tr, tr + 1):
        ws[f"{col['name']}{r}"].font = Font(name=FONT, bold=True)
        ws[f"{col['subtotal']}{r}"].font = Font(name=FONT, bold=True)
        ws[f"{col['subtotal']}{r}"].number_format = "#,##0"
    ws[f"{col['name']}{tr + 2}"] = "未填單價的項目（0）不會計入。匯率與人數改「基本資訊」就會自動重算。"
    ws[f"{col['name']}{tr + 2}"].font = Font(name=FONT, italic=True, color="5A6B73")

    # 下拉選單：行程類型、地點類型、通票
    def add_list(sheet, key, options):
        keys, last = sheet_refs[sheet]
        L = get_column_letter(keys.index(key) + 1)
        dv = DataValidation(type="list", formula1='"' + ",".join(options) + '"', allow_blank=True)
        wb[sheet].add_data_validation(dv)
        dv.add(f"{L}2:{L}{max(last, 2) + 200}")
    add_list("行程", "k", list(KIND_ZH))
    add_list("地點", "cat", list(CAT_ZH))
    add_list("地點", "pass", list(PASS_ZH))

    wb.save(out)


if __name__ == "__main__":
    D = load_data(sys.argv[1])
    write_workbook(build_rows(D), sys.argv[2])
    print("已輸出", sys.argv[2])
