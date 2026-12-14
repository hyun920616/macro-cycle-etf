#!/usr/bin/env python3
"""라이브 배포 화면 캡처 — 매뉴얼 PDF용.

GitHub Pages 에 실제로 올라간 주소를 열어
  screenshots/live-mobile-today.png   (390 · 오늘의 판단 히어로)
  screenshots/live-mobile-contrib.png (390 · 다음 적립금 배분)
  screenshots/live-mobile-sim.png     (390 · 간이 전략 시뮬레이션 첫 화면)
  screenshots/live-pc-today.png       (1280 · 오늘의 판단 히어로)
  screenshots/live-pc-sim.png         (1280 · 간이 전략 시뮬레이션 첫 화면)
  screenshots/live-cycle-mobile.png   (390 · 한·미 경기 사이클 히어로)
  screenshots/live-cycle-pc.png       (1280 · 한·미 경기 사이클 전체)
를 남기고, HTTP 상태·JS 오류·가로 스크롤을 함께 검사한다.

사용: python3 tools/capture_live.py [URL]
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
URL = sys.argv[1] if len(sys.argv) > 1 else "https://hyun920616.github.io/macro-cycle-etf/"


def overscroll(page):
    return page.evaluate(
        "() => ({ width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth,"
        " hscroll: document.documentElement.scrollWidth > window.innerWidth + 1 })"
    )


def main():
    report = {"url": URL, "screens": [], "errors": [], "console_errors": []}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, w, h, dpr in [("mobile", 390, 844, 2), ("pc", 1280, 900, 1)]:
            page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=dpr)
            errors, console = [], []
            page.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
            page.on("console", lambda m, console=console: console.append(m.text) if m.type == "error" else None)
            resp = page.goto(URL, wait_until="load")
            page.wait_for_selector("#hero .verdict-line", timeout=30000)
            page.wait_for_timeout(600)

            asof = page.inner_text("#asof")
            hero = page.inner_text("#hero .verdict-line")
            page.screenshot(path=str(OUT / f"live-{name}-today.png"))
            page.locator("#hero").screenshot(path=str(OUT / f"live-{name}-today-hero.png"))
            m_today = overscroll(page)

            contrib = page.locator("#sections section.sec-contrib")
            contrib.scroll_into_view_if_needed()
            page.wait_for_timeout(200)
            contrib.screenshot(path=str(OUT / f"live-{name}-contrib.png"))
            contrib_text = contrib.inner_text()
            m_contrib = overscroll(page)

            page.click('#views button[data-view="backtest"]')
            page.wait_for_selector("#bt-results .bt-tiles", timeout=60000)
            page.wait_for_timeout(900)
            sim_text = page.inner_text("#bt-results")
            page.screenshot(path=str(OUT / f"live-{name}-sim.png"))
            # 18라운드 ①~④ — 규칙 블록·목표 게이트를 따로도 남긴다
            rules_text = page.inner_text("#backtest .bt-rules")
            gate_text = page.inner_text("#bt-results .bt-gate")
            page.locator("#backtest .bt-rules").screenshot(path=str(OUT / f"live-v10-{name}-rules.png"))
            page.locator("#bt-results .bt-gate").screenshot(path=str(OUT / f"live-v10-{name}-gate.png"))
            page.screenshot(path=str(OUT / f"live-v10-{name}-backtest.png"), full_page=True)
            m_sim = overscroll(page)

            # 새 카테고리 — 한·미 경기 사이클
            page.click('#views button[data-view="cycle"]')
            page.wait_for_selector("#cycle .cy-verdict", timeout=30000)
            page.wait_for_timeout(500)
            cycle_text = page.inner_text("#cycle")
            page.screenshot(path=str(OUT / f"live-cycle-{name}.png"), full_page=name == "pc")
            ref = page.locator("#cycle .cy-ref")
            ref_text = ref.inner_text() if ref.count() else ""
            page.screenshot(path=str(OUT / f"live-v10-{name}-cycle.png"), full_page=True)
            if name == "mobile":
                page.locator("#cycle .cy-hero:not(.cy-hero-kr)").screenshot(path=str(OUT / "live-cycle-mobile-hero.png"))
                page.locator("#cycle .cy-hero-kr").screenshot(path=str(OUT / "live-cycle-mobile-hero-kr.png"))
            m_cycle = overscroll(page)

            report["screens"].append(
                {
                    "viewport": f"{name}-{w}",
                    "http_status": resp.status if resp else None,
                    "asof": asof,
                    "verdict": hero,
                    "contrib": contrib_text[:160].replace("\n", " "),
                    "sim_tiles": "지금 평가금액" in sim_text,
                    "cycle": cycle_text[:180].replace("\n", " "),
                    "rules_ok": all(k in rules_text for k in ["18라운드 합의 규칙", "기본 ON 규칙", "실전 비중 적용은 별도 승인 전", "실험 · 기본 OFF", "C6 단독 대비 수익률 저하", "자동 매수는 넣지 않았습니다"]),
                    "gate_ok": all(k in gate_text for k in ["목표 게이트 — 4단 표기", "① 통과(Pass)", "② 목표(Target)", "③ 도전(15%)", "④ 이중 게이트", "USD·KRW 동시 통과"]),
                    "d11_ok": ("참고 지표 — 한국 경기 모멘텀" in ref_text and "선행지수 3개월 모멘텀" in ref_text and "국고3Y−기준금리" in ref_text),
                    "horizontal": {"today": m_today["hscroll"], "contrib": m_contrib["hscroll"], "sim": m_sim["hscroll"], "cycle": m_cycle["hscroll"]},
                    "page_errors": errors,
                    "console_errors": console[:5],
                }
            )
            report["errors"].extend(errors)
            report["console_errors"].extend(console)
            page.close()
        browser.close()

    report["summary"] = {
        "screens": len(report["screens"]),
        "page_errors": len(report["errors"]),
        "console_errors": len(report["console_errors"]),
        "horizontal_scroll": any(any(s["horizontal"].values()) for s in report["screens"]),
        "all_tiles_rendered": all(s["sim_tiles"] for s in report["screens"]),
        "round18_ui": all(s["rules_ok"] and s["gate_ok"] and s["d11_ok"] for s in report["screens"]),
    }
    (OUT / "live-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    bad = (
        report["summary"]["page_errors"]
        or report["summary"]["horizontal_scroll"]
        or not report["summary"]["all_tiles_rendered"]
        or not report["summary"]["round18_ui"]
    )
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
