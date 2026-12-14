#!/usr/bin/env python3
"""'한·미 경기 사이클' 카테고리 검증.

390 / 768 / 1280 뷰포트에서 새 탭(한·미 경기 사이클)을 열어
  - 가로 스크롤 0 · JS 오류 0
  - 독립 고지 · 4단계 사이클 SVG · 미국/한국 3축 카드 · 방어자산 가이드 존재
  - 기존 두 화면(오늘의 판단 · 간이 전략 시뮬레이션)이 그대로 동작
스크린샷은 screenshots/cycle-<viewport>-*.png 로 남긴다.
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
CYCLE = json.loads((ROOT / "data" / "cycle.json").read_text(encoding="utf-8"))
US = CYCLE["us"]["current"]
KR = (CYCLE.get("kr") or {}).get("current")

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
          .slice(0, 8)
          .map(el => el.tagName + '.' + (typeof el.className === 'string' ? el.className : '') + ' right=' + Math.round(el.getBoundingClientRect().right));
        return {
          innerWidth: window.innerWidth,
          scrollWidth: de.scrollWidth,
          horizontalScroll: de.scrollWidth > window.innerWidth + 1,
          overflow,
        };
      }"""
    )


def main():
    report = {"viewports": {}, "checks": [], "errors": []}

    def check(name, ok, detail=""):
        report["checks"].append({"name": name, "ok": bool(ok), "detail": str(detail)[:400]})

    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, w, h in VIEWPORTS:
            page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=2 if w < 800 else 1)
            errors = []
            page.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
            page.goto(APP.as_uri())
            page.wait_for_selector("#hero .verdict-line")
            page.wait_for_timeout(300)

            labels = page.eval_on_selector_all("#views button", "els => els.map(e => e.textContent.trim())")
            check(f"{name}: 뷰 탭 3개", len(labels) == 3 and labels[1] == "한·미 경기 사이클", labels)

            page.click('#views button[data-view="cycle"]')
            page.wait_for_selector("#cycle .cy-verdict", timeout=15000)
            page.wait_for_timeout(400)
            m = measure(page)
            page.screenshot(path=str(OUT / f"cycle-{name}-1-hero.png"))
            page.screenshot(path=str(OUT / f"cycle-{name}-full.png"), full_page=True)

            title = page.inner_text("#cycle .cy-title")
            notice = page.inner_text("#cycle .cy-notice")
            verdict = page.inner_text("#cycle .cy-verdict")
            status = page.inner_text("#cycle .cy-statusline")
            body = page.inner_text("#cycle")

            check(f"{name}: 화면 제목", "한·미 경기 사이클" in title and "15라운드" in title, title)
            check(f"{name}: 독립 고지", all(k in notice for k in ["오늘의 판단", "별개", "15라운드", "피델리티", "섞지 않았"]), notice.replace("\n", " "))
            check(f"{name}: 판정 배지", US["label"] in verdict and US["en"] in verdict, verdict)
            check(f"{name}: 상태·경계 표시", US["statusLabel"] in status, status)
            check(f"{name}: 4단계 SVG", page.eval_on_selector_all("#cycle .cy-svg path", "e => e.length") >= 4, "")
            svg_html = page.inner_html("#cycle .cy-svg")
            check(f"{name}: 미국·한국 핀", ">US<" in svg_html and ">KR<" in svg_html, "")
            check(f"{name}: 미국 3축 카드", all(k in body for k in ["미국 3축", "경기흐름", "물가", "금리·신용"]), "")
            check(f"{name}: 한국 3축 카드", all(k in body for k in ["한국 3축", "ECOS·KOSIS"]), "")
            check(f"{name}: 방어자산·밴드", all(k in body for k in ["가을", "겨울", "clamp(0.25", "리밸런싱 밴드"]), "")
            check(f"{name}: 참고 표시", "참고" in body and "0%p" in body, "")
            check(f"{name}: 미국 기준월", US["asOf"] in body, US["asOf"])

            # 기존 화면이 그대로인지
            page.click('#views button[data-view="backtest"]')
            page.wait_for_selector("#bt-results .bt-tiles", timeout=30000)
            bt_ok = page.evaluate("() => !!document.querySelector('#bt-results td')")
            page.click('#views button[data-view="today"]')
            page.wait_for_selector("#hero .verdict-line")
            today_ok = page.evaluate("() => !!document.querySelector('#sections .card')")
            check(f"{name}: 기존 두 화면 유지", bt_ok and today_ok, f"backtest={bt_ok} today={today_ok}")

            page.click('#views button[data-view="cycle"]')
            page.wait_for_selector("#cycle .cy-verdict")
            m2 = measure(page)
            report["viewports"][name] = {
                "horizontal": {"cycle": m["horizontalScroll"], "again": m2["horizontalScroll"]},
                "overflow": (m["overflow"] + m2["overflow"])[:8],
                "verdict": verdict,
                "status": status.replace("\n", " "),
                "page_errors": errors,
            }
            report["errors"].extend(errors)
            page.close()
        browser.close()

    bad = [c for c in report["checks"] if not c["ok"]]
    bad_h = any(any(v["horizontal"].values()) for v in report["viewports"].values())
    report["summary"] = {
        "checks_total": len(report["checks"]),
        "checks_failed": len(bad),
        "failed": [c["name"] for c in bad],
        "horizontal_scroll": bad_h,
        "page_errors": len(report["errors"]),
    }
    (OUT / "cycle-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report["summary"], ensure_ascii=False, indent=2))
    if bad:
        for c in bad:
            print("FAIL:", c["name"], "|", c["detail"])
    if report["errors"]:
        print("JS errors:", report["errors"][:3])
    sys.exit(1 if (bad or bad_h or report["errors"]) else 0)


if __name__ == "__main__":
    main()
