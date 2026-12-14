#!/usr/bin/env python3
"""최종 캡처 — 390 / 768 / 1280 레이아웃 + 모달 + Stop List 잠금 + 한국 ISA.
   각 캡처에서 가로 스크롤·JS 오류가 없는지도 함께 확인한다."""
import json
import os
import pathlib

_SYSROOT = pathlib.Path("/workspace/.tools/sysroot")
if _SYSROOT.exists():
    _lib = ":".join([str(_SYSROOT / "usr/lib/x86_64-linux-gnu"), str(_SYSROOT / "lib/x86_64-linux-gnu")])
    os.environ["LD_LIBRARY_PATH"] = _lib + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "app" / "index.html").resolve()
OUT = ROOT / "screenshots"
OUT.mkdir(exist_ok=True)

HOLD = {"VOO/VTI": 100, "XLK": 90, "XLY": 60, "XLI": 30, "XLF": 110, "XLV": 12, "XLP": 0, "XLU": 0, "SGOV": 0, "IEF": 90, "TLT": 0, "GLD": 20}
AVG = {"VOO/VTI": 610.5, "XLK": 150.0, "XLY": 108.0, "XLI": 158.0, "XLF": 50.0, "XLV": 160.0, "XLP": 84.0, "XLU": 40.0, "SGOV": 100.0, "IEF": 96.0, "TLT": 78.0, "GLD": 300.0}


def check(page):
    return page.evaluate(
        """() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hscroll: document.documentElement.scrollWidth > window.innerWidth + 1,
        cards: [...document.querySelectorAll('#sections > section')].map(e => Math.round(e.getBoundingClientRect().left)),
      })"""
    )


def main():
    report = {"screens": [], "errors": []}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, w, h, dpr in [("mobile-390", 390, 844, 2), ("tablet-768", 768, 1024, 2), ("pc-1280", 1280, 900, 1)]:
            page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=dpr)
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.goto(APP.as_uri())
            page.wait_for_selector("#hero .regime")
            page.wait_for_timeout(250)
            page.screenshot(path=str(OUT / f"{name}-1-hero.png"))
            page.screenshot(path=str(OUT / f"{name}-2-full.png"), full_page=True)
            empty = check(page)

            # 보유·평단 입력
            page.click('#sections button[data-act="holdings"]')
            page.wait_for_selector("#modal.open")
            page.fill('#sheet input[data-h="cash"]', "2500")
            for k, v in HOLD.items():
                page.fill(f'#sheet input[data-h="qty"][data-k="{k}"]', str(v))
                page.fill(f'#sheet input[data-h="avgCost"][data-k="{k}"]', str(AVG[k]))
            page.screenshot(path=str(OUT / f"{name}-3-holdings-modal.png"))
            page.click('#sheet button[data-x="holdings-save"]')
            page.wait_for_timeout(300)
            filled = check(page)
            page.screenshot(path=str(OUT / f"{name}-4-with-holdings.png"), full_page=(w == 390))

            # Stop List 잠금
            page.click('#sections button[data-act="stoplist"]')
            page.wait_for_selector("#modal.open")
            page.check("#sheet input#q3")
            page.click('#sheet button[data-x="stoplist-save"]')
            page.wait_for_timeout(250)
            page.screenshot(path=str(OUT / f"{name}-5-stoplist-locked.png"))

            # 예외 단계 모달
            page.evaluate("localStorage.removeItem('mcpwa.v1')")
            page.reload()
            page.wait_for_selector("#hero .regime")
            page.click('#sections button[data-act="decision"]')
            page.wait_for_selector("#modal.open")
            page.screenshot(path=str(OUT / f"{name}-6-decision-modal.png"))

            # 지표 수정 모달 + 즉시 재계산
            page.evaluate("localStorage.removeItem('mcpwa.v1')")
            page.reload()
            page.wait_for_selector("#hero .regime")
            page.click('#sections button[data-act="macro"]')
            page.wait_for_selector("#modal.open")
            page.screenshot(path=str(OUT / f"{name}-7-macro-modal.png"))
            page.fill('#sheet input[data-m="us-1"][data-f="current"]', "46")
            page.click('#sheet button[data-x="macro-save"]')
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT / f"{name}-8-macro-recalc.png"))

            # 한국 ISA
            page.evaluate("localStorage.removeItem('mcpwa.v1')")
            page.reload()
            page.wait_for_selector("#hero .regime")
            page.click('#tabs button[data-account="kospi-isa"]')
            page.wait_for_timeout(250)
            page.screenshot(path=str(OUT / f"{name}-9-kospi.png"))
            page.screenshot(path=str(OUT / f"{name}-10-kospi-full.png"), full_page=True)

            report["screens"].append({"viewport": name, "empty": empty, "filled": filled, "errors": errs})
            report["errors"].extend(errs)
            page.close()
        browser.close()
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
