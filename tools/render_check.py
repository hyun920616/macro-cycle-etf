#!/usr/bin/env python3
"""app/index.html 을 실제 Chromium(390x844)으로 렌더해 스크린샷과 상호작용을 검증한다."""
import json
import os
import pathlib
import sys

# 이 실행 환경에는 Chromium 시스템 라이브러리가 없어, tools/../.tools/sysroot 에 deb를 풀어 두고 쓴다.
_SYSROOT = pathlib.Path("/workspace/.tools/sysroot")
if _SYSROOT.exists():
    _lib = ":".join([str(_SYSROOT / "usr/lib/x86_64-linux-gnu"), str(_SYSROOT / "lib/x86_64-linux-gnu")])
    os.environ["LD_LIBRARY_PATH"] = _lib + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
RUN_DIR = pathlib.Path(__file__).resolve().parent  # tools
sys.path.insert(0, str(RUN_DIR))

APP = (ROOT / "app" / "index.html").resolve()
OUT = ROOT / "screenshots"
OUT.mkdir(exist_ok=True)


def main():
    errors = []
    console = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        page.on("console", lambda m: console.append(f"{m.type}: {m.text}"))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(APP.as_uri())
        page.wait_for_selector("#hero .regime")
        page.wait_for_timeout(400)

        report = {}
        report["title"] = page.title()
        report["hero"] = page.inner_text("#hero")
        report["sections"] = page.eval_on_selector_all(
            "#sections > section > h2", "els => els.map(e => e.innerText)"
        )
        report["tabs"] = page.eval_on_selector_all(
            "#tabs button", "els => els.map(e => [e.innerText, e.getAttribute('aria-selected')])"
        )
        page.screenshot(path=str(OUT / "01-us-direct-hero-390.png"), full_page=False)
        page.screenshot(path=str(OUT / "02-us-direct-full-390.png"), full_page=True)

        # 계좌 전환
        for acc, name in [("us-isa", "us-isa"), ("kospi-isa", "kospi-isa")]:
            page.click(f'#tabs button[data-account="{acc}"]')
            page.wait_for_timeout(250)
            report[f"hero_{name}"] = page.inner_text("#hero")
            page.screenshot(path=str(OUT / f"03-{name}-hero-390.png"))
        page.screenshot(path=str(OUT / "04-kospi-full-390.png"), full_page=True)

        # 지표 수정 모달 → 즉시 재계산
        page.click(f'#tabs button[data-account="us-direct"]')
        page.wait_for_timeout(150)
        before = page.inner_text("#hero")
        page.click('#sections button[data-act="macro"]')
        page.wait_for_selector("#modal.open")
        report["macro_modal_fields"] = page.eval_on_selector_all("#sheet [data-m]", "els => els.length")
        page.fill('#sheet input[data-m="us-1"][data-f="current"]', "46")
        page.click('#sheet button[data-x="macro-save"]')
        page.wait_for_timeout(300)
        after = page.inner_text("#hero")
        report["macro_edit_changed"] = before != after
        report["hero_after_macro_edit"] = after
        page.screenshot(path=str(OUT / "05-macro-edit-recalc-390.png"))
        # 되돌리기: 저장값 삭제
        page.evaluate("localStorage.removeItem('mcpwa.v1')")
        page.reload()
        page.wait_for_selector("#hero .regime")

        # 보유 입력 모달
        page.click('#sections button[data-act="holdings"]')
        page.wait_for_selector("#modal.open")
        page.fill('#sheet input[data-h="cash"]', "10000")
        page.fill('#sheet input[data-h="qty"][data-k="VOO/VTI"]', "10")
        page.screenshot(path=str(OUT / "06-holdings-modal-390.png"))
        page.click('#sheet button[data-x="holdings-save"]')
        page.wait_for_timeout(300)
        report["cash_after_input"] = page.inner_text("#sections section:nth-child(2) .note")
        report["hero_after_holdings"] = page.inner_text("#hero")
        page.screenshot(path=str(OUT / "07-after-holdings-390.png"))
        page.evaluate("localStorage.removeItem('mcpwa.v1')")
        page.reload()
        page.wait_for_selector("#hero .regime")

        # Stop List → 매수 잠금
        page.click('#sections button[data-act="stoplist"]')
        page.wait_for_selector("#modal.open")
        page.check("#sheet input#q3")
        page.screenshot(path=str(OUT / "08-stoplist-modal-390.png"))
        page.click('#sheet button[data-x="stoplist-save"]')
        page.wait_for_timeout(300)
        report["hero_after_stoplist"] = page.inner_text("#hero")
        page.screenshot(path=str(OUT / "09-stoplist-locked-390.png"))
        page.evaluate("localStorage.removeItem('mcpwa.v1')")
        page.reload()
        page.wait_for_selector("#hero .regime")

        # 예외 단계 모달
        page.click('#sections button[data-act="decision"]')
        page.wait_for_selector("#modal.open")
        page.select_option("#sheet #ms-stage", "CONFIRM")
        page.fill("#sheet #ms-reason", "분할매수 시작")
        page.fill("#sheet #ms-expiry", "2026-12-31")
        page.screenshot(path=str(OUT / "10-decision-modal-390.png"))
        page.click('#sheet button[data-x="decision-save"]')
        page.wait_for_timeout(300)
        report["hero_after_manual_stage"] = page.inner_text("#hero")
        page.evaluate("localStorage.removeItem('mcpwa.v1')")

        # 데스크톱 폭에서도 확인
        page.set_viewport_size({"width": 900, "height": 900})
        page.reload()
        page.wait_for_selector("#hero .regime")
        page.wait_for_timeout(200)
        page.screenshot(path=str(OUT / "11-wide-900.png"))

        report["console"] = console
        report["page_errors"] = errors
        browser.close()

    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
