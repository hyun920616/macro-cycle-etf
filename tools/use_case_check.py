#!/usr/bin/env python3
"""보유·현금을 입력한 '실사용' 상태의 화면을 3뷰포트로 캡처한다(주문 수량·차이 검증 포함)."""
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

# 엑셀 예시비중(55/12/7/5/6/2/0/0/0/8/0/5)에 가까운 실제 보유를 넣어 본다.
HOLDINGS = {
    "VOO/VTI": "100",
    "XLK": "90",
    "XLY": "60",
    "XLI": "30",
    "XLF": "110",
    "XLV": "12",
    "XLP": "0",
    "XLU": "0",
    "SGOV": "0",
    "IEF": "90",
    "TLT": "0",
    "GLD": "20",
}
CASH = "2500"


def seed(page):
    page.goto(APP.as_uri())
    page.wait_for_selector("#hero .regime")
    page.click('#sections button[data-act="holdings"]')
    page.wait_for_selector("#modal.open")
    page.fill('#sheet input[data-h="cash"]', CASH)
    for k, v in HOLDINGS.items():
        page.fill(f'#sheet input[data-h="qty"][data-k="{k}"]', v)
        # 평단(평가손익 계산 확인용): 현재가의 90% 근처
        page.fill(f'#sheet input[data-h="avgCost"][data-k="{k}"]', str(round(float(v) * 0 + 0.9 * 100)))
    page.screenshot(path=str(OUT / "seed-holdings-modal.png"))
    page.click('#sheet button[data-x="holdings-save"]')
    page.wait_for_timeout(300)


def main():
    report = {}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, w, h in [("mobile-390", 390, 844), ("tablet-768", 768, 1024), ("pc-1280", 1280, 900)]:
            page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=2 if w < 800 else 1)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            seed(page)
            report[name] = {
                "hero": page.inner_text("#hero"),
                "orders_note": page.inner_text("#sections section.sec-orders .note"),
                "order_rows": page.eval_on_selector_all(
                    "#sections section.sec-orders .list li", "els => els.slice(0,6).map(e => e.innerText.replace(/\\n/g,' '))"
                ),
                "risk_rows": page.eval_on_selector_all("#sections section.sec-checks .tbl tr", "els => els.map(e => e.innerText.replace(/\\n/g,' '))"),
                "horizontalScroll": page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"),
                "errors": errors,
            }
            page.screenshot(path=str(OUT / f"use-{name}-top.png"))
            page.screenshot(path=str(OUT / f"use-{name}-full.png"), full_page=True)
            page.close()
        browser.close()
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
