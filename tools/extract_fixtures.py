#!/usr/bin/env python3
"""엑셀 3종(V3/V3.1)에서 실제 셀 값·수식·검증 픽스처를 추출한다.

입력
  0-us_direct.xlsx   직투용 V3
  1-us_isa.xlsx      미국 ETF ISA V3
  2-kospi_isa.xlsx   대한민국 KOSPI ISA V3

출력 (fixtures/)
  workbook-formulas.json : 시트별 셀 값 + 수식 원문 (증거 자료)
  macro-us.json          : 미국 Macro_Input 10지표 (값·관측일·허용경과일·출처)
  macro-kr.json          : 한국 Macro_Input 10지표
  accounts.json          : 계좌 3종 ETF 유니버스·역할·국면별 배분·한도·상품매핑·환정책
  momentum.json          : 모멘텀 가격체크 원본 값과 엑셀의 추세판정
  fundamental.json       : Fundamental_Gates 입력값과 자동판정 값
  golden-excel.json      : 엑셀이 계산한 결과(패리티 기준값)와 State_Log 이전월 스냅샷

실행: python3 tools/extract_fixtures.py
"""
import json
import os
import datetime
import openpyxl
from openpyxl.worksheet.formula import ArrayFormula

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "fixtures")
RECEIVED = os.path.join(
    ROOT, "..", "..", "memory", "clones", "dd518ca6-yoonhyeonung9", "pickle", "2026-12-14-0947", "received"
)
FILES = {
    "us-direct": "0-us_direct.xlsx",
    "us-isa": "1-us_isa.xlsx",
    "kospi-isa": "2-kospi_isa.xlsx",
}


def cell_value(v):
    if isinstance(v, ArrayFormula):
        return v.text
    if isinstance(v, (datetime.datetime, datetime.date)):
        return v.strftime("%Y-%m-%d")
    return v


def load(account):
    path = os.path.join(RECEIVED, FILES[account])
    return (
        openpyxl.load_workbook(path, data_only=False),
        openpyxl.load_workbook(path, data_only=True),
    )


def dump_formulas():
    out = {}
    for account, filename in FILES.items():
        wbf, wbv = load(account)
        book = {"file": filename, "sheets": {}}
        for ws in wbf.worksheets:
            wsv = wbv[ws.title]
            rows = []
            for row in ws.iter_rows():
                for c in row:
                    if c.value is None:
                        continue
                    raw = c.value
                    is_formula = isinstance(raw, str) and raw.startswith("=") or isinstance(raw, ArrayFormula)
                    rows.append(
                        {
                            "cell": c.coordinate,
                            "formula": cell_value(raw) if is_formula else None,
                            "value": cell_value(wsv[c.coordinate].value),
                        }
                    )
            book["sheets"][ws.title] = rows
        out[account] = book
    return out


def macro(account):
    """Macro_Input 10지표. 미국은 A=지표/B=가중치, 한국은 B=지표/C=가중치."""
    wbf, wbv = load(account)
    ws = wbf["Macro_Input"]
    wsv = wbv["Macro_Input"]
    korean = account == "kospi-isa"
    label_col = "B" if korean else "A"
    weight_col = "C" if korean else "B"
    unit_col = "D" if korean else "C"
    cur_col, prev_col, prev2_col = "D", "E", "F"
    rows = []
    for r in range(3, 13):
        rows.append(
            {
                "id": f"{'kr' if korean else 'us'}-{r - 2}",
                "label": ws[f"{label_col}{r}"].value,
                "category": ws[f"A{r}"].value if korean else None,
                "weight": wsv[f"{weight_col}{r}"].value,
                "unit": ws[f"{unit_col}{r}"].value if not korean else None,
                "current": wsv[f"{cur_col}{r}"].value,
                "prior": wsv[f"{prev_col}{r}"].value,
                "prior2": wsv[f"{prev2_col}{r}"].value,
                "change": wsv[f"G{r}"].value,
                "source": ws[f"H{r}"].value,
                "note": ws[f"I{r}"].value,
                "obsDate": cell_value(wsv[f"J{r}"].value),
                "allowDays": wsv[f"K{r}"].value,
                "stale": wsv[f"M{r}"].value,
                "excelScoreRows": {
                    "winter": [wbv["Scoring_Model"][f"{col}{r}"].value for col in "C"],
                    "spring": [wbv["Scoring_Model"][f"D{r}"].value],
                    "summer": [wbv["Scoring_Model"][f"E{r}"].value],
                    "autumn": [wbv["Scoring_Model"][f"F{r}"].value],
                    "priorWinter": [wbv["Scoring_Model"][f"G{r}"].value],
                    "priorSpring": [wbv["Scoring_Model"][f"H{r}"].value],
                    "priorSummer": [wbv["Scoring_Model"][f"I{r}"].value],
                    "priorAutumn": [wbv["Scoring_Model"][f"J{r}"].value],
                },
            }
        )
    total = sum(x["weight"] for x in rows)
    return {
        "market": "kr" if korean else "us",
        "source": FILES[account],
        "sheet": "Macro_Input",
        "weightTotal": total,
        "indicators": rows,
    }


US_ETF_ROLES = [
    ("VOO/VTI", "CORE", "미국시장 CORE"),
    ("XLK", "CYCLE", "기술 CYCLE"),
    ("XLY", "CYCLE", "경기소비재 CYCLE"),
    ("XLI", "CYCLE", "산업재 CYCLE"),
    ("XLF", "CYCLE", "금융 CYCLE"),
    ("XLV", "DEFENSE", "헬스케어 DEFENSE"),
    ("XLP", "DEFENSE", "필수소비재 DEFENSE"),
    ("XLU", "DEFENSE", "유틸리티 DEFENSE"),
    ("SGOV", "DEFENSE", "달러 현금·초단기 국채 DEFENSE"),
    ("IEF", "DEFENSE", "중기 미국국채 DEFENSE"),
    ("TLT", "TACTICAL", "장기 미국국채 TACTICAL"),
    ("GLD", "OVERLAY", "금 OVERLAY"),
]

REGIMES = [
    ("winter", "겨울(침체)"),
    ("spring", "봄(회복)"),
    ("summer", "여름(확장)"),
    ("autumn", "가을(둔화)"),
]


def allocation_matrix(account):
    """Allocation_Model 4~7행, B열부터 ETF 순서대로 국면별 기본 배분.

    미국 파일의 CORE 헤더는 줄바꿈('Core\nVOO/VTI')이므로 첫 줄 기준으로 정규화한다.
    """
    wbf, wbv = load(account)
    ws = wbv["Allocation_Model"]
    labels = []
    for c in range(2, 14):
        raw = ws.cell(row=3, column=c).value
        label = str(raw).replace("\n", " ").strip() if raw else None
        if label and label.startswith("Core"):
            label = "VOO/VTI"
        labels.append(label)
    out = {}
    for row_offset, (key, _label) in enumerate(REGIMES):
        r = 4 + row_offset
        out[key] = {labels[c - 2]: ws.cell(row=r, column=c).value for c in range(2, 14)}
    return out, labels


def accounts():
    # 직투/미국ISA: Allocation_Model B~M열이 12개 ETF 순서와 동일
    alloc_us, _ = allocation_matrix("us-direct")
    alloc_kospi, _ = allocation_matrix("kospi-isa")

    # 미국 ISA 상품 매핑 (ISA_상품매핑)
    _, wbv = load("us-isa")
    mapping_ws = wbv["ISA_상품매핑"]
    isa_map = {}
    for r in range(3, 14):
        key = mapping_ws.cell(row=r, column=2).value
        if not key:
            continue
        isa_map[key] = {
            "krName": mapping_ws.cell(row=r, column=3).value,
            "krCode": mapping_ws.cell(row=r, column=4).value,
            "index": mapping_ws.cell(row=r, column=5).value,
            "fx": mapping_ws.cell(row=r, column=6).value,
            "isa": mapping_ws.cell(row=r, column=7).value,
            "pension": mapping_ws.cell(row=r, column=8).value,
            "note": mapping_ws.cell(row=r, column=9).value,
            "source": mapping_ws.cell(row=r, column=10).value,
        }

    _, wbk = load("kospi-isa")
    kospi_ws = wbk["ISA_상품매핑"]
    kospi_map = {}
    for r in range(3, 15):
        name = kospi_ws.cell(row=r, column=2).value
        if not name:
            continue
        kospi_map[name] = {
            "krCode": kospi_ws.cell(row=r, column=3).value,
            "index": kospi_ws.cell(row=r, column=4).value,
            "assetClass": kospi_ws.cell(row=r, column=5).value,
            "isa": kospi_ws.cell(row=r, column=6).value,
            "pension": kospi_ws.cell(row=r, column=7).value,
            "cycleUse": kospi_ws.cell(row=r, column=8).value,
            "note": kospi_ws.cell(row=r, column=9).value,
            "source": kospi_ws.cell(row=r, column=10).value,
        }

    KOSPI_ETFS = [        ("069500", "KODEX 200", "CORE"),
        ("091160", "KODEX 반도체", "CYCLE"),
        ("266390", "KODEX 경기소비재", "CYCLE"),
        ("091180", "KODEX 자동차", "CYCLE"),
        ("091170", "KODEX 은행", "CYCLE"),
        ("102970", "KODEX 증권", "CYCLE"),
        ("117680", "KODEX 철강", "CYCLE"),
        ("266420", "KODEX 헬스케어", "DEFENSE"),
        ("266410", "KODEX 필수소비재", "DEFENSE"),
        ("279530", "KODEX 고배당주", "DEFENSE"),
        ("423160", "KODEX KOFR금리액티브(합성)", "DEFENSE"),
        ("114260", "KODEX 국고채3년", "DEFENSE"),
    ]

    # ISA_운용계산(16~27행)이 실제 운용 상품의 코드·이름·환정책을 담고 있고,
    # ISA_상품매핑은 상품 설명·출처를 보강한다(금 GLD 행은 매핑 시트에 비어 있음).
    _, wbr = load("us-isa")
    isa_run = wbr["ISA_운용계산"]
    isa_rows = {}
    for r in range(16, 28):
        underlying = isa_run.cell(row=r, column=4).value
        if not underlying:
            continue
        # 'GLD/IAU' 처럼 대체 티커가 함께 적힌 행은 첫 티커로 정규화한다.
        underlying = str(underlying).split("/")[0].strip()
        if underlying == "VOO":
            underlying = "VOO/VTI"
        isa_rows[underlying] = {
            "krCode": isa_run.cell(row=r, column=2).value,
            "krName": isa_run.cell(row=r, column=3).value,
            "note": isa_run.cell(row=r, column=23).value,
        }

    # ISA_상품매핑에 비어 있는 행(금 GLD)은 ISA_운용계산 값으로 보강한다.
    for underlying, run in isa_rows.items():
        if underlying not in isa_map and run.get("krCode"):
            isa_map[underlying] = {
                "krName": run["krName"],
                "krCode": run["krCode"],
                "index": None,
                "fx": run["note"].split("|")[0].strip(),
                "isa": None,
                "pension": None,
                "note": run["note"],
                "source": "ISA_운용계산",
            }

    us_direct_etfs = []
    for key, role, name in US_ETF_ROLES:
        us_direct_etfs.append(
            {
                "key": key,
                "name": name,
                "role": role,
                "currency": "USD",
                "fx": "환노출" if key not in ("IEF", "TLT") else None,
                "alloc": {regime: alloc_us[regime][key] for regime, _ in REGIMES},
            }
        )

    us_isa_etfs = []
    for key, role, name in US_ETF_ROLES:
        run = isa_rows[key]
        code = run["krCode"]
        m = isa_map.get(key, {})
        us_isa_etfs.append(
            {
                "key": code,
                "name": f"{code} {run['krName']}",
                "underlying": key,
                "role": role,
                "currency": "KRW",
                "fx": (m.get("fx") or run["note"].split("|")[0].strip()),
                "fxNote": (m.get("note") or run["note"]),
                "alloc": {regime: alloc_us[regime][key] for regime, _ in REGIMES},
            }
        )

    kospi_etfs = []
    for idx, (code, name, role) in enumerate(KOSPI_ETFS):
        label = list(alloc_kospi["summer"].keys())[idx]
        kospi_etfs.append(
            {
                "key": code,
                "name": name,
                "role": role,
                "currency": "KRW",
                "fx": "국내자산",
                "alloc": {regime: alloc_kospi[regime][label] for regime, _ in REGIMES},
            }
        )
        # ISA_상품매핑에 행이 비어 있는 상품(예: KODEX 국고채3년)은 배분표 정보로 보완한다.
        if name not in kospi_map:
            kospi_map[name] = {
                "krCode": code,
                "index": label,
                "assetClass": None,
                "isa": None,
                "pension": None,
                "cycleUse": role,
                "note": "ISA_상품매핑 시트에 빈 행 → Allocation_Model 국면배분표의 상품명·코드로 보완",
                "source": "Allocation_Model",
            }

    def limits(account):
        _, wb = load(account)
        ws = wb["V3_Control"]
        return {
            "coreFloor": ws["B17"].value,
            "cycleCap": ws["B15"].value,
            "singleNonCoreCap": ws["B16"].value,
            "bandPp": ws["B13"].value,
            "confirmRate": ws["B12"].value,
            "watchGapPp": ws["B14"].value,
            "modelVersion": ws["B18"].value,
        }

    return {
        "regimes": [{"key": k, "label": label} for k, label in REGIMES],
        "accounts": [
            {
                "id": "us-direct",
                "name": "미국 직투",
                "subtitle": "미국 상장 ETF 직접투자 · USD",
                "market": "us",
                "currency": "USD",
                "limits": limits("us-direct"),
                "cashPark": "SGOV",
                "etfs": us_direct_etfs,
            },
            {
                "id": "us-isa",
                "name": "미국 ISA",
                "subtitle": "국내상장 미국자산 ETF · 원",
                "market": "us",
                "currency": "KRW",
                "limits": limits("us-isa"),
                "cashPark": "0048J0",
                "etfs": us_isa_etfs,
            },
            {
                "id": "kospi-isa",
                "name": "한국 ISA",
                "subtitle": "KOSPI/KRX ETF · 원",
                "market": "kr",
                "currency": "KRW",
                "limits": limits("kospi-isa"),
                "cashPark": "423160",
                "etfs": kospi_etfs,
            },
        ],
        "productMapping": {"us-isa": isa_map, "kospi-isa": kospi_map},
    }


def momentum(account, sheet):
    _, wbv = load(account)
    ws = wbv[sheet]
    rows = []
    for r in range(4, 16):
        symbol = ws.cell(row=r, column=1).value
        if not symbol:
            continue
        rows.append(
            {
                "symbol": symbol,
                "role": ws.cell(row=r, column=2).value,
                "price": ws.cell(row=r, column=3).value,
                "high52": ws.cell(row=r, column=4).value,
                "low52": ws.cell(row=r, column=5).value,
                "fromHigh": ws.cell(row=r, column=6).value,
                "rangePosition": ws.cell(row=r, column=7).value,
                "ma50": ws.cell(row=r, column=8).value,
                "ma200": ws.cell(row=r, column=9).value,
                "verdict": ws.cell(row=r, column=10).value,
                "asOf": cell_value(ws.cell(row=r, column=14).value),
                "source": ws.cell(row=r, column=15).value,
            }
        )
    return rows


def fundamental(account):
    _, wbv = load(account)
    ws = wbv["Fundamental_Gates"]
    rows = []
    for r in range(4, 16):
        symbol = ws.cell(row=r, column=1).value
        if not symbol:
            continue
        rows.append(
            {
                "symbol": symbol,
                "role": ws.cell(row=r, column=2).value,
                "gateType": ws.cell(row=r, column=3).value,
                "epsRevision3m": ws.cell(row=r, column=4).value,
                "fwdEpsGrowth": ws.cell(row=r, column=5).value,
                "earningsAuto": ws.cell(row=r, column=6).value,
                "earningsFinal": ws.cell(row=r, column=8).value,
                "fwdPE": ws.cell(row=r, column=9).value,
                "medianPE5y": ws.cell(row=r, column=10).value,
                "valuationRatio": ws.cell(row=r, column=11).value,
                "valuationAuto": ws.cell(row=r, column=12).value,
                "valuationFinal": ws.cell(row=r, column=14).value,
                "updateDate": cell_value(ws.cell(row=r, column=15).value),
                "note": ws.cell(row=r, column=16).value,
            }
        )
    return rows


def golden():
    out = {"asOf": "2026-11-30", "note": "엑셀 캐시값. TODAY() 의존 셀은 2026-11-30 기준으로 계산됨."}
    for account in FILES:
        _, wb = load(account)
        sm = wb["Scoring_Model"]
        vc = wb["V3_Control"]
        sg = wb["Signal_Gates"]
        sl = wb["State_Log"]
        fd = wb["Dashboard"]
        vt = wb["Validation_Test_V3"]
        book = {
            "scoring": {
                "weightTotal": sm["B15"].value,
                "weighted": {col: sm[f"{col}15"].value for col in "CDEFGHIJ"},
                "fitness": {col: sm[f"{col}16"].value for col in "CDEFGHIJ"},
                "share": {col: sm[f"{col}17"].value for col in "CDEFGHIJ"},
                "currentRegime": sm["B19"].value,
                "priorRegime": sm["B20"].value,
                "best": sm["B21"].value,
                "second": sm["B22"].value,
                "transition": sm["B23"].value,
            },
            "v3Control": {
                "dataQuality": vc["B6"].value,
                "rawSignal": vc["B7"].value,
                "priorStage": vc["B8"].value,
                "autoStage": vc["B9"].value,
                "finalStage": vc["B11"].value,
                "limits": {
                    "confirmRate": vc["B12"].value,
                    "bandPp": vc["B13"].value,
                    "watchGapPp": vc["B14"].value,
                    "cycleCap": vc["B15"].value,
                    "singleNonCoreCap": vc["B16"].value,
                    "coreFloor": vc["B17"].value,
                },
                "targets": [
                    {
                        "etf": vc.cell(row=r, column=1).value,
                        "role": vc.cell(row=r, column=2).value,
                        "currentPct": vc.cell(row=r, column=3).value,
                        "strategyPct": vc.cell(row=r, column=4).value,
                        "gatePct": vc.cell(row=r, column=5).value,
                        "execPct": vc.cell(row=r, column=6).value,
                        "diffPp": vc.cell(row=r, column=7).value,
                        "band": vc.cell(row=r, column=8).value,
                        "action": vc.cell(row=r, column=9).value,
                        "riskFlag": vc.cell(row=r, column=10).value,
                    }
                    for r in range(21, 33)
                ],
                "risk": {
                    "coreExec": vc["B36"].value,
                    "coreLimit": vc["C36"].value,
                    "coreVerdict": vc["D36"].value,
                    "cycleExec": vc["B37"].value,
                    "cycleLimit": vc["C37"].value,
                    "cycleVerdict": vc["D37"].value,
                    "maxSingle": vc["B38"].value,
                    "singleLimit": vc["C38"].value,
                    "singleVerdict": vc["D38"].value,
                    "turnover": vc["B39"].value,
                    "overall": vc["B41"].value,
                },
            },
            "signalGates": {
                "rows": [
                    {
                        "etf": sg.cell(row=r, column=1).value,
                        "role": sg.cell(row=r, column=2).value,
                        "currentPct": sg.cell(row=r, column=3).value,
                        "strategyPct": sg.cell(row=r, column=4).value,
                        "earnings": sg.cell(row=r, column=5).value,
                        "momentum": sg.cell(row=r, column=6).value,
                        "valuation": sg.cell(row=r, column=7).value,
                        "gateScore": sg.cell(row=r, column=8).value,
                        "verdict": sg.cell(row=r, column=9).value,
                        "primaryPct": sg.cell(row=r, column=10).value,
                        "finalPct": sg.cell(row=r, column=11).value,
                    }
                    for r in range(4, 16)
                ],
                "totals": {
                    "current": sg["C17"].value,
                    "strategy": sg["D17"].value,
                    "primary": sg["J17"].value,
                    "final": sg["K17"].value,
                },
            },
            "stateLog": {
                "asOf": cell_value(sl["B4"].value),
                "stage": sl["B5"].value,
                "regime": sl["B6"].value,
                "second": sl["B7"].value,
                "gap": sl["B8"].value,
                "dataQuality": sl["B9"].value,
            },
            "dashboard": {
                "regime": fd["A6"].value,
                "bestText": fd["D6"].value,
                "second": fd["G6"].value,
                "transition": fd["J6"].value,
                "stage": fd["M6"].value,
                "freshness": fd["N7"].value,
            },
            "validation": [
                {
                    "test": vt.cell(row=r, column=1).value,
                    "expected": vt.cell(row=r, column=2).value,
                    "actual": vt.cell(row=r, column=3).value,
                    "result": vt.cell(row=r, column=4).value,
                }
                for r in range(4, 12)
            ],
        }
        out[account] = book
    return out


def write(name, payload):
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print("wrote", path, os.path.getsize(path), "bytes")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    write("workbook-formulas.json", dump_formulas())
    write("macro-us.json", macro("us-direct"))
    write("macro-kr.json", macro("kospi-isa"))
    write("accounts.json", accounts())
    write(
        "momentum.json",
        {
            "us-direct": momentum("us-direct", "Momentum_가격체크"),
            "us-isa": momentum("us-isa", "모멘텀_가격체크"),
            "kospi-isa": momentum("kospi-isa", "모멘텀_가격체크"),
        },
    )
    write(
        "fundamental.json",
        {
            "us-direct": fundamental("us-direct"),
            "us-isa": fundamental("us-isa"),
            "kospi-isa": fundamental("kospi-isa"),
        },
    )
    write("golden-excel.json", golden())
