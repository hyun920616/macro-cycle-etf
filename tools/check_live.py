#!/usr/bin/env python3
"""40R 라이브 배포 검증 — HTTP 200 · 콘솔 오류 0 · 새 표기 실제 렌더 확인.

목적
  - GitHub Pages 에 실제로 올라간 앱에서 2번 탭(한·미 경기 사이클)이
    40R 표기(기준월 / 확정 국면 / 이번 달 후보 / 유사도, 침체·Recession 없음)로 그려지는지,
    콘솔 오류·JS 예외가 0인지, 가로 스크롤이 없는지 확인한다.

사용: python3 tools/check_live.py [URL]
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
OUT = ROOT / "screenshots"
OUT.mkdir(exist_ok=True)
URL = sys.argv[1] if len(sys.argv) > 1 else "https://hyun920616.github.io/macro-cycle-etf/app/"

REQUIRED = [
    "기준월",
    "확정 국면",
    "이번 달 후보",
    "확인 남은 개월",
    "유사도",
    "공식 경기침체(NBER) 판정이 아닙니다",
]
FORBIDDEN = ["겨울(Recession)", "Recession (침체)", "겨울 (침체)", "현재 사분면"]

result = {"url": URL, "status": None, "console_errors": [], "page_errors": [], "checks": []}


def check(name, ok, detail=""):
    result["checks"].append({"name": name, "ok": bool(ok), "detail": str(detail)[:300]})


with sync_playwright() as p:
    browser = p.chromium.launch()
    for name, w, h in [("mobile-390", 390, 844), ("pc-1280", 1280, 900)]:
        page = browser.new_page(viewport={"width": w, "height": h})
        page.on("console", lambda m, n=name: result["console_errors"].append({"viewport": n, "type": m.type, "text": m.text}) if m.type == "error" else None)
        page.on("pageerror", lambda e, n=name: result["page_errors"].append({"viewport": n, "error": str(e)[:300]}))
        resp = page.goto(URL, wait_until="networkidle", timeout=60000)
        if result["status"] is None:
            result["status"] = resp.status if resp else None
        page.wait_for_timeout(1200)
        page.click('button[data-view="cycle"], [data-view="cycle"]')
        page.wait_for_timeout(1200)
        body = page.inner_text("body")
        verdict = page.inner_text(".cy-verdict") if page.query_selector(".cy-verdict") else ""
        split = page.inner_text(".cy-split") if page.query_selector(".cy-split") else ""
        check(f"{name}: 기준월·확정·후보·유사도 표기", all(k in split for k in REQUIRED[:5]), split.replace("\n", " ")[:200])
        check(f"{name}: 4계절은 공식 침체 판정 아님 고지", REQUIRED[5] in body)
        check(f"{name}: 침체·Recession 표기 없음", not any(f in body for f in FORBIDDEN), [f for f in FORBIDDEN if f in body])
        check(f"{name}: 확정과 이번 달 후보를 따로", "이번 달 후보" in split and "확정 국면" in split)
        check(f"{name}: 히어로 판정 문구", len(verdict) > 0, verdict.replace("\n", " ")[:120])
        over = page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 1")
        check(f"{name}: 가로 스크롤 0", over is False, over)
        page.screenshot(path=str(OUT / f"live-40r-{name}-cycle.png"), full_page=False)
        page.close()
    browser.close()

result["ok"] = (
    result["status"] == 200
    and not result["console_errors"]
    and not result["page_errors"]
    and all(c["ok"] for c in result["checks"])
)
print(json.dumps(result, ensure_ascii=False, indent=2))
sys.exit(0 if result["ok"] else 1)
