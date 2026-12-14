#!/usr/bin/env python3
"""반응형 레이아웃 검증 — 390 / 768 / 1280 뷰포트에서
   (1) 가로 스크롤 없음 (2) 주요 요소 폭이 뷰포트 안 (3) 2단 배치 여부를 확인하고 스크린샷을 남긴다."""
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

VIEWPORTS = [
    ("mobile-390", 390, 844),
    ("tablet-768", 768, 1024),
    ("pc-1280", 1280, 900),
]


def main():
    report = {}
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, w, h in VIEWPORTS:
            page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=2 if w < 800 else 1)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(APP.as_uri())
            page.wait_for_selector("#hero .regime")
            page.wait_for_timeout(300)
            info = page.evaluate(
                """() => {
                const de = document.documentElement;
                const wide = [...document.querySelectorAll('body *')]
                  .filter(el => el.getBoundingClientRect().right > window.innerWidth + 0.5)
                  .slice(0, 5)
                  .map(el => el.tagName + '.' + (el.className || '') + ' right=' + Math.round(el.getBoundingClientRect().right));
                const cardTops = [...document.querySelectorAll('#sections > section, #sections .sec-col > section')]
                  .map(el => Math.round(el.getBoundingClientRect().top));
                const cardLefts = [...document.querySelectorAll('#sections > section, #sections .sec-col > section')]
                  .map(el => Math.round(el.getBoundingClientRect().left));
                const heroCols = getComputedStyle(document.getElementById('hero')).gridTemplateColumns;
                const cols = getComputedStyle(document.querySelector('#sections .sec-cols') || document.getElementById('sections')).gridTemplateColumns;
                const colCount = document.querySelectorAll('#sections .sec-col').length;
                return {
                  innerWidth: window.innerWidth,
                  scrollWidth: de.scrollWidth,
                  bodyScrollWidth: document.body.scrollWidth,
                  horizontalScroll: de.scrollWidth > window.innerWidth + 1,
                  overflowing: wide,
                  sectionsGridColumns: cols,
                  columnStacks: colCount,
                  heroGridColumns: heroCols,
                  firstRowCards: cardTops.filter(t => t === Math.min(...cardTops)).length,
                  cardLefts,
                  heroHeight: Math.round(document.getElementById('hero').getBoundingClientRect().height),
                };
              }"""
            )
            report[name] = info
            page.screenshot(path=str(OUT / f"resp-{name}-top.png"), full_page=False)
            page.screenshot(path=str(OUT / f"resp-{name}-full.png"), full_page=True)
            # 한국 ISA 탭도 확인
            page.click('#tabs button[data-account="kospi-isa"]')
            page.wait_for_timeout(250)
            page.screenshot(path=str(OUT / f"resp-{name}-kospi.png"), full_page=False)
            page.close()
        browser.close()

    report["page_errors"] = errors
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
