#!/usr/bin/env python3
"""2단계 검증 — 390 / 768 / 1280 뷰포트에서
   (1) 첫 화면(보유 미입력 / 입력 후 '그대로 두세요')
   (2) 다음 적립금 배분 계산기
   (3) 백테스트 탭
   의 스크린샷을 남기고, 가로 스크롤 0 · JS 오류 0 을 확인한다.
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

VIEWPORTS = [("mobile-390", 390, 844), ("tablet-768", 768, 1024), ("pc-1280", 1280, 900)]


def measure(page):
    return page.evaluate(
        """() => {
        const de = document.documentElement;
        const overflow = [...document.querySelectorAll('body *')]
          .filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.right > window.innerWidth + 1;
          })
          .slice(0, 6)
          .map(el => el.tagName + '.' + (typeof el.className === 'string' ? el.className : '') + ' right=' + Math.round(el.getBoundingClientRect().right));
        return {
          innerWidth: window.innerWidth,
          scrollWidth: de.scrollWidth,
          horizontalScroll: de.scrollWidth > window.innerWidth + 1,
          overflow,
        };
      }"""
    )


def seed_holdings(page):
    """목표 비중과 똑같은 보유 상태를 만들어 '오늘은 그대로 두세요'를 확인한다."""
    return page.evaluate(
        """() => {
        const m = window.MCPWA.model();
        const total = 100000;
        const qty = {}, price = {};
        for (const o of m.orders.orders) {
          if (!(o.price > 0)) continue;
          qty[o.etf] = Math.round((total * o.execPct / 100) / o.price * 10000) / 10000;
          price[o.etf] = o.price;
        }
        const raw = localStorage.getItem('mcpwa.v1');
        const st = raw ? JSON.parse(raw) : {};
        st.account = 'us-direct';
        st.accounts = Object.assign({}, st.accounts, { 'us-direct': { qty, price, cash: 0, addCash: 0 } });
        st.view = 'today';
        localStorage.setItem('mcpwa.v1', JSON.stringify(st));
        return Object.keys(qty).length;
      }"""
    )


def main():
    report = {"viewports": {}, "errors": []}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, w, h in VIEWPORTS:
            page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=2 if w < 800 else 1)
            errors = []
            page.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
            page.goto(APP.as_uri())
            page.wait_for_selector("#hero .verdict-line")
            page.wait_for_timeout(400)
            first = page.inner_text("#hero .verdict-line")
            m1 = measure(page)
            page.screenshot(path=str(OUT / f"step2-{name}-1-today-input.png"), full_page=True)

            # 적립금 계산기 결과가 계산되는지
            page.fill("#contrib-amount", "100")
            page.wait_for_timeout(300)
            contrib = page.inner_text("#contrib-result")
            m2 = measure(page)
            page.screenshot(path=str(OUT / f"step2-{name}-2-contrib.png"), full_page=True)

            # 보유 입력 후 판단 — Gate CAUTION 은 격차를 절반씩 줄이므로, 주문이 0이 될 때까지 몇 번 맞춘다.
            count = 0
            settled = False
            for _ in range(10):
                count = seed_holdings(page)
                page.reload()
                page.wait_for_selector("#hero .verdict-line")
                page.wait_for_timeout(350)
                settled = page.evaluate("() => window.MCPWA.model().orders.orders.every(o => o.qty === 0)")
                if settled:
                    break
            ready = page.inner_text("#hero .verdict-line")
            m3 = measure(page)
            page.screenshot(path=str(OUT / f"step2-{name}-3-today-ready.png"), full_page=True)

            # 백테스트 탭
            page.click('#views button[data-view="backtest"]')
            page.wait_for_selector("#bt-results .bt-tiles", timeout=20000)
            page.wait_for_timeout(600)
            bt_text = page.inner_text("#bt-results")
            has_chart = page.locator("#bt-results svg.bt-chart").count()
            m4 = measure(page)
            page.screenshot(path=str(OUT / f"step2-{name}-4-backtest.png"), full_page=True)

            # 납입중단 토글
            page.check("#bt-pause")
            page.wait_for_timeout(1800)
            bt_pause = page.inner_text("#bt-results")
            m5 = measure(page)
            page.screenshot(path=str(OUT / f"step2-{name}-5-backtest-pause.png"), full_page=True)

            report["viewports"][name] = {
                "first_verdict": first,
                "seeded": count,
                "settled": settled,
                "ready_verdict": ready,
                "contrib_has_plan": ("넣은 돈" in contrib),
                "backtest_has_numbers": ("총 납입" in bt_text and "IRR" in bt_text),
                "backtest_has_chart": has_chart == 1,
                "pause_block": ("1년 납입을 멈췄다면" in bt_pause),
                "horizontal": {
                    "today": m1["horizontalScroll"],
                    "contrib": m2["horizontalScroll"],
                    "ready": m3["horizontalScroll"],
                    "backtest": m4["horizontalScroll"],
                    "pause": m5["horizontalScroll"],
                },
                "overflow": m1["overflow"] + m4["overflow"],
                "page_errors": errors,
            }
            report["errors"].extend(errors)
            page.close()
        browser.close()

    print(json.dumps(report, ensure_ascii=False, indent=2))
    bad = (
        report["errors"]
        or any(v["horizontal"]["today"] or v["horizontal"]["backtest"] for v in report["viewports"].values())
        or any(not v["backtest_has_chart"] or not v["backtest_has_numbers"] for v in report["viewports"].values())
        or any("그대로 두세요" not in v["ready_verdict"] for v in report["viewports"].values())
    )
    (OUT / "step2-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
