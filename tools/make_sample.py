# -*- coding: utf-8 -*-
"""
產生兩份 Excel：
  samples/範例-首爾兩日遊.xlsx  示範用的小行程（地點是真實景點，人物與預訂皆為虛構）
  samples/空白範本.xlsx          只有欄名與基本資訊項目，直接開始填
用法：python3 tools/make_sample.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from export_xlsx import write_workbook  # noqa: E402
from schema import INFO_KEYS  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..", "samples")

INFO = {
    "title": "首爾兩日遊（範例）", "dest": "首爾", "travelers": 2, "home_cur": "TWD", "cur": "KRW", "rate": 42,
    "lang": "ko-KR", "map": "naver", "baggage": "每人托運 23kg × 1 件", "emergency": "報警 112　救護車 119　旅遊熱線 1330",
    "entry": "電子入境卡：抵達前 3 天內填寫\n護照效期建議 6 個月以上",
    "packing_notes": "行動電源只能手提\n液體每瓶 100ml 以下", "rules_note": "",
    "country": "韓國", "home_name": "新台幣", "home_sym": "NT$", "cur_name": "韓元", "cur_sym": "₩",
    "lang_name": "韓語", "local_name": "韓文", "pass_name": "",
    "sheet_place": "Seoul, Republic of Korea", "sheet_arrival": "1 March 2027 (Mon)", "sheet_departure": "2 March 2027 (Tue)",
    "sheet_duration": "2 days, 1 night", "sheet_purpose": "Tourism 觀光", "store_key": "", "map_sea": "", "scan_api": "",
}

R = {
    "基本資訊": [{"key": zh, "value": INFO.get(k, ""), "help": h} for zh, k, h in INFO_KEYS],
    "航班": [
        {"dir": "去程", "no": "範例航空 XX101", "date": "3/1（一）", "dep": "08:00 臺灣桃園 TPE", "arr": "11:30 首爾仁川 ICN",
         "date_en": "1 Mar 2027 (Mon)", "no_en": "XX101", "dep_en": "Taipei TPE 08:00", "arr_en": "Seoul ICN 11:30"},
        {"dir": "回程", "no": "範例航空 XX102", "date": "3/2（二）", "dep": "19:00 首爾仁川 ICN", "arr": "20:40 臺灣桃園 TPE",
         "date_en": "2 Mar 2027 (Tue)", "no_en": "XX102", "dep_en": "Seoul ICN 19:00", "arr_en": "Taipei TPE 20:40"},
    ],
    "住宿": [{"id": "h1", "area": "明洞", "zh": "範例飯店 明洞", "ko": "예시 호텔 명동", "en": "Sample Hotel Myeongdong",
              "addr_ko": "서울 중구 명동길 1", "addr_en": "1 Myeongdong-gil, Jung-gu, Seoul", "nights": "3/1（一）到 3/2（二），1 晚",
              "checkin": "15:00 後", "checkout": "11:00 前", "price": 3000, "link": "", "tip": "範例資料，請換成你的飯店。",
              "map_area": "myeongdong", "nights_en": "1–2 Mar, 1 night"}],
    "區域": [
        {"id": "icn", "zh": "仁川機場", "x": 30, "y": 120},
        {"id": "myeongdong", "zh": "明洞", "x": 170, "y": 140},
        {"id": "jongno", "zh": "景福宮・北村", "x": 160, "y": 80},
        {"id": "hongdae", "zh": "弘大", "x": 100, "y": 130},
    ],
    "地點": [
        {"id": "gbg", "zh": "景福宮", "ko": "경복궁", "area": "jongno", "cat": "景點", "src": "範例", "note": "穿韓服免門票。週二休館。"},
        {"id": "bukchon", "zh": "北村韓屋村", "ko": "북촌한옥마을", "area": "jongno", "cat": "景點", "src": "範例", "note": "住宅區，請小聲。"},
        {"id": "tosokchon", "zh": "土俗村蔘雞湯", "ko": "토속촌 삼계탕", "area": "jongno", "cat": "正餐", "src": "範例", "note": "排隊名店。"},
        {"id": "mdmarket", "zh": "明洞街頭小吃", "ko": "명동 길거리 음식", "area": "myeongdong", "cat": "點心", "src": "範例", "note": "傍晚後攤位最多。"},
        {"id": "hongdae_st", "zh": "弘大商圈", "ko": "홍대 걷고싶은거리", "area": "hongdae", "cat": "景點", "src": "範例", "note": "晚上有街頭表演。"},
        {"id": "museum", "zh": "國立中央博物館", "ko": "국립중앙박물관", "area": "myeongdong", "cat": "景點", "src": "範例", "note": "免費，雨天好去處。"},
    ],
    "每日": [
        {"id": 1, "date": "3/1（一）", "title": "抵達、景福宮、明洞", "stay": "明洞", "route": "icn、myeongdong、jongno、myeongdong",
         "tip": "範例：第一天別排太滿。", "date_en": "1 Mar", "plan_en": "Arrive, Gyeongbokgung Palace, Myeongdong"},
        {"id": 2, "date": "3/2（二）", "title": "弘大、回程", "stay": "回程", "route": "myeongdong、hongdae、icn",
         "tip": "範例：景福宮週二休館，所以排在第一天。", "date_en": "2 Mar", "plan_en": "Hongdae, depart from Incheon"},
    ],
    "行程": [
        {"day": 1, "t": "11:30", "k": "移動", "title": "抵達仁川機場，搭機場快線到首爾站", "main": "", "alt": ""},
        {"day": 1, "t": "13:00", "k": "午餐", "title": "午餐", "main": "tosokchon", "alt": ""},
        {"day": 1, "t": "14:30", "k": "景點", "title": "景福宮、北村", "main": "gbg", "alt": "bukchon",
         "rain_title": "雨天：國立中央博物館", "rain_main": "museum", "rain_note": "戶外宮殿改成室內博物館。"},
        {"day": 1, "t": "18:30", "k": "晚餐", "title": "明洞小吃當晚餐", "main": "mdmarket", "alt": ""},
        {"day": 2, "t": "10:00", "k": "景點", "title": "弘大逛街", "main": "hongdae_st", "alt": ""},
        {"day": 2, "t": "16:00", "k": "移動", "title": "前往機場", "main": "", "alt": ""},
    ],
    "預訂": [{"id": "b_arrival", "when": "出發前 3 天", "title": "填電子入境卡", "text": "每人一份。",
              "links": "電子入境卡｜https://www.e-arrivalcard.go.kr/"}],
    "攜帶": [{"cat": "證件", "item": "護照"}, {"cat": "電子", "item": "行動電源（只能手提）"}, {"cat": "衣物", "item": "外套"}],
    "費用": [{"name": "機票", "price": 10000, "cur": "TWD", "qty": 2, "note": "範例"},
             {"name": "景福宮門票", "price": 3000, "cur": "KRW", "qty": 2, "note": "穿韓服免費"}],
    "常用語": [{"cat": "打招呼", "ko": "안녕하세요", "ro": "annyeonghaseyo", "zh": "你好"},
              {"cat": "打招呼", "ko": "감사합니다", "ro": "gamsahamnida", "zh": "謝謝"}],
    "禁帶規則": [],
}

if __name__ == "__main__":
    os.makedirs(ROOT, exist_ok=True)
    write_workbook(R, os.path.join(ROOT, "範例-首爾兩日遊.xlsx"))
    blank = {k: [] for k in R}
    blank["基本資訊"] = [{"key": zh, "value": "", "help": h} for zh, k, h in INFO_KEYS]
    write_workbook(blank, os.path.join(ROOT, "空白範本.xlsx"))
    print("已產生 samples/範例-首爾兩日遊.xlsx、samples/空白範本.xlsx")
