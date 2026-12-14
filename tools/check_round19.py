#!/usr/bin/env python3
"""19라운드 합의안 A(P0/P1 핫픽스) 실제 화면 검증.

한국 ISA 탭에서
  P0-1 미국 문구('자동 7 + 수동 3' · FRED · ISM 3종)가 나오지 않고 '자동 0 + 수동 10' 이 나오는지
  P0-2 5문항 3번에 VOO/QQQ 대신 KODEX 200 등 국내 지수 ETF 문구가 나오는지
  P1-1 지표 수정 모달에 빈 괄호 () 가 없는지(단위가 있으면 '(지수)'·'(%)')
  P1-2 배분 예시 안내가 KRW 정수 주 문구인지('소수점 매수 가정' 아님)
미국 직투 탭은 반대로 동작하는지(대조군)를 확인한다.
390 / 1280 뷰포트에서 가로 스크롤 0 · JS 오류 0. 스크린샷은 screenshots/r19-*.png.
"""
import json
import os
import pathlib
import sys

_SYSROOT = pathlib.Path("/workspace/.tools/sysroot")
if _SYSROOT.exists():
    _lib = ":".join([str(_SYSROOT / "usr/lib/x86_64-linux-gnu"), str(_SYSROOT / "lib/x86_64-linux-gnu")])
    os.environ["LD_LIBRARY_PATH"] = _lib + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "app" / "index.html").resolve()
OUT = ROOT / "screenshots"
OUT.mkdir(exist_ok=True)

VIEWPORTS = [("mobile-390", 390, 844), ("pc-1280", 1280, 900)]

US_PHRASES = ["자동 7", "ISM", "FRED", "VOO", "QQQ", "소수점 매수"]


def main():
    report = {"viewports": {}, "checks": [], "errors": []}

    def check(name, ok, detail=""):
        report["checks"].append({"name": name, "ok": bool(ok), "detail": str(detail)[:400]})

    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, w, h in VIEWPORTS:
            page = browser.new_page(viewport={"width": w, "height": h})
            errors = []
            page.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
            page.goto(APP.as_uri())
            page.wait_for_selector("#hero .verdict-line")
            page.wait_for_timeout(300)

            # ---------------- 한국 ISA ----------------
            page.click('#tabs button[data-account="kospi-isa"]')
            page.wait_for_timeout(400)
            hero = page.inner_text("#hero")
            today = page.inner_text("#sections")
            page.screenshot(path=str(OUT / f"r19-{name}-kr-today.png"), full_page=True)

            check(f"{name} KR: hero 자동 0 + 수동 10", "자동 0 + 수동 10" in hero, hero.replace("\n", " ")[:160])
            leaked = [s for s in US_PHRASES if s in hero]
            check(f"{name} KR: hero 에 미국 문구 없음", not leaked, leaked)
            leaked = [s for s in ["자동 7", "ISM", "VOO", "QQQ"] if s in today]
            check(f"{name} KR: 오늘 화면에 미국 문구 없음", not leaked, leaked)
            check(f"{name} KR: 지표 표 헤더 자동 0 / 수동 10", "자동 0 / 수동 10" in today, "")
            check(
                f"{name} KR: 한국 지표 각주",
                "자동 0 — 한국 10지표는 자동 수집 대상이 아니라" in today and "FRED" not in today,
                "",
            )
            check(f"{name} KR: 배분 예시 정수 주 문구", "1주 단위 정수 매수 기준" in today and "소수점 매수" not in today, "")

            # 5문항 모달
            page.click('#sections button[data-act="stoplist"]')
            page.wait_for_selector("#modal.open")
            sheet = page.inner_text("#sheet")
            page.screenshot(path=str(OUT / f"r19-{name}-kr-stoplist.png"))
            check(
                f"{name} KR: 5문항 3번 국내 지수 ETF 문구",
                "KODEX 200" in sheet and "반도체" in sheet and "VOO" not in sheet and "QQQ" not in sheet,
                [ln for ln in sheet.split("\n") if "KODEX" in ln][:1],
            )
            page.click('#sheet button[data-x="close"]')
            page.wait_for_timeout(200)

            # 지표 수정 모달
            page.click('#sections button[data-act="macro"]')
            page.wait_for_selector("#modal.open")
            sheet = page.inner_text("#sheet")
            page.screenshot(path=str(OUT / f"r19-{name}-kr-macro-modal.png"))
            check(f"{name} KR: 빈 괄호 () 없음", "()" not in sheet, sheet[:200].replace("\n", " "))
            check(f"{name} KR: 단위 표시", "(지수)" in sheet and "(%)" in sheet and "(천명)" in sheet, "")
            check(f"{name} KR: 모달에 ISM·FRED 안내 없음", "ISM" not in sheet and "FRED" not in sheet, "")
            check(f"{name} KR: 모달에 한국 직접 입력 안내", "모두 이 화면에서 직접 넣는 것이 정상 경로입니다" in sheet, "")
            page.click('#sheet button[data-x="close"]')
            page.wait_for_timeout(200)

            # ---------------- 대조군: 미국 직투 ----------------
            page.click('#tabs button[data-account="us-direct"]')
            page.wait_for_timeout(400)
            hero = page.inner_text("#hero")
            today = page.inner_text("#sections")
            check(f"{name} US: hero 자동 7 + 수동 3", "자동 7 + 수동 3" in hero, hero.replace("\n", " ")[:160])
            check(f"{name} US: 지표 각주 FRED·ISM", "FRED" in today and "ISM" in today, "")
            check(f"{name} US: 배분 예시 소수점 문구", "소수점 매수 가정" in today and "1주 단위 정수 매수 기준" not in today, "")
            page.click('#sections button[data-act="stoplist"]')
            page.wait_for_selector("#modal.open")
            sheet = page.inner_text("#sheet")
            check(f"{name} US: 5문항 3번 VOO/QQQ 유지", "VOO/QQQ" in sheet, "")
            page.click('#sheet button[data-x="close"]')
            page.wait_for_timeout(200)

            # 가로 스크롤·오류
            m = page.evaluate(
                """() => ({
                    innerWidth: window.innerWidth,
                    scrollWidth: document.documentElement.scrollWidth,
                })"""
            )
            check(f"{name}: 가로 스크롤 0", m["scrollWidth"] <= m["innerWidth"] + 1, m)
            check(f"{name}: JS 오류 0", not errors, errors[:3])
            report["viewports"][name] = {"overflow": m, "errors": errors}
            page.close()
        browser.close()

    ok = all(c["ok"] for c in report["checks"])
    (OUT / "r19-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    bad = [c for c in report["checks"] if not c["ok"]]
    for c in report["checks"]:
        print(("PASS " if c["ok"] else "FAIL ") + c["name"] + ("" if c["ok"] else f"  ← {c['detail']}"))
    print(f"\n{len(report['checks']) - len(bad)}/{len(report['checks'])} 통과")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
