#!/usr/bin/env python3
"""로드맵 90 · 4단계 — 2번 탭 '검증 등급' 표시를 로컬 정적 서버 + 실제 브라우저로 확인한다.

확인 항목(390 모바일 / 768 태블릿 / 1280 데스크톱)
  - 로컬 HTTP 서버(python http.server)로 app/ 을 띄워 연다(file:// 아님 — 서비스워커·상대경로 조건 포함)
  - 콘솔 오류 0 · 페이지 예외 0
  - 검증 등급 카드가 2번 탭에 보이고, 미국 G0·관문 미달·미인증 / 한국 Track K-Rev 참고 등급 문구가 실제로 렌더된다
  - 미달성 표현('90/100 인증'·'인증 완료' 등)이 화면 어디에도 없다
  - 1번·3번 탭에서는 등급 카드가 보이지 않는다(탭 역할 분리)
  - 가로 스크롤 0 · 카드 안 텍스트 잘림 0 · 본문 글자 크기 12px 이상 · 고정 경고문 대비 4.5:1 이상
  - 스크린샷: screenshots/step4-<viewport>-cycle.png (전체) · step4-<viewport>-grade.png (카드)

사용: python3 tools/check_roadmap90_step4.py
"""
import functools
import http.server
import json
import math
import os
import pathlib
import re
import sys
import threading

_SYSROOT = pathlib.Path("/workspace/.tools/sysroot")
if _SYSROOT.exists():
    _lib = ":".join([str(_SYSROOT / "usr/lib/x86_64-linux-gnu"), str(_SYSROOT / "lib/x86_64-linux-gnu")])
    os.environ["LD_LIBRARY_PATH"] = _lib + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = ROOT / "app"
OUT = ROOT / "screenshots"
OUT.mkdir(exist_ok=True)
PORT = 8791
BASE = f"http://127.0.0.1:{PORT}/index.html"

VIEWPORTS = [("mobile-390", 390, 844), ("tablet-768", 768, 1024), ("pc-1280", 1280, 900)]

REQUIRED = [
    "검증 등급",
    "G0",
    "개발 완료 · 점수 미산정",
    "관문 미달 · 미인증",
    "개정치 참고",
    "12회 전진 스냅숏",
    "§7 필수 관문 최선",
    "Track K-Rev",
    "참고 등급",
    "과거 시점 복원",
    "K-Live 축적 대기",
    "K-Live 스냅숏",
    "배지 제거 조건",
    "90점 인증은 2027-01 발표분부터의 전진 스냅숏으로만 합니다",
]
FORBIDDEN = [r"90\s*/\s*100\s*인증", r"인증\s*(완료|획득|달성)", r"90점\s*인증\s*(완료|달성|취득)"]

fails = []


def check(name, ok, detail=""):
    mark = "PASS" if ok else "FAIL"
    print(f"[{mark}] {name}" + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        fails.append(name)


def luminance(rgb):
    def ch(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = rgb
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def parse_rgb(s):
    m = re.match(r"rgba?\(([^)]+)\)", s or "")
    if not m:
        return None
    parts = [float(x) for x in re.split(r"[,\s/]+", m.group(1).strip()) if x]
    return parts[:3]


def contrast(fg, bg):
    a, b = luminance(fg), luminance(bg)
    hi, lo = max(a, b), min(a, b)
    return (hi + 0.05) / (lo + 0.05)


class quiet_server(http.server.ThreadingHTTPServer):
    """접속 로그를 남기지 않는 정적 서버(검사 로그만 보이게)."""


class quiet_handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args, **kwargs):  # noqa: D401 - 접속 로그 suppress
        return


def serve():
    handler = functools.partial(quiet_handler, directory=str(APP))
    httpd = quiet_server(("127.0.0.1", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def run():
    httpd = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, w, h in VIEWPORTS:
            ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2)
            page = ctx.new_page()
            errors = []
            page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.goto(BASE, wait_until="load")
            page.wait_for_timeout(400)

            # 1번 탭에서는 등급 카드가 없다
            today_has = page.eval_on_selector_all(".cy-grade", "els => els.filter(e => e.offsetParent !== null).length")
            check(f"{name}: 1번 탭에 등급 카드 없음", today_has == 0, f"{today_has}개 보임")

            page.click('#views button[data-view="cycle"]')
            page.wait_for_selector("#cycle .cy-grade", timeout=5000)
            page.wait_for_timeout(350)

            grade = page.inner_text(".cy-grade")
            grade_flat = re.sub(r"\s+", " ", grade)
            missing = [s for s in REQUIRED if s not in grade_flat]
            check(f"{name}: 등급 카드 필수 문구 14개", not missing, f"빠짐={missing}")

            body_text = page.inner_text("body")
            hits = [pat for pat in FORBIDDEN if re.search(pat, body_text)]
            check(f"{name}: 미달성·인증 완료 표현 없음", not hits, f"발견={hits}")

            us_badge = page.inner_text("#cycle .cy-hero:not(.cy-hero-kr) .cy-statusline")
            check(
                f"{name}: 미국 히어로 배지(G0 · 관문 미달 · 미인증)",
                "G0 · 관문 미달 · 미인증" in us_badge,
                us_badge.replace("\n", " "),
            )
            kr_badge = re.sub(r"\s+", " ", page.inner_text("#cycle .cy-hero-kr .cy-grade-warn"))
            check(
                f"{name}: 한국 히어로 고정 경고(Track K-Rev · 참고 등급 · 과거 시점 복원 0% · K-Live 스냅숏 0/12)",
                all(
                    s in kr_badge
                    for s in ["Track K-Rev", "참고 등급", "과거 시점 복원 0%", "전진 12회 K-Live 축적 대기", "K-Live 스냅숏 0/12", "지우지 않습니다"]
                ),
                kr_badge,
            )
            check(f"{name}: 한국 히어로 상태줄은 배지 3개 이하", len(page.query_selector_all("#cycle .cy-hero-kr .cy-statusline > *")) <= 3, "")

            # 3번 탭에서는 등급 카드가 없다
            page.click('#views button[data-view="backtest"]')
            page.wait_for_timeout(250)
            bt_has = page.eval_on_selector_all(".cy-grade", "els => els.filter(e => e.offsetParent !== null).length")
            check(f"{name}: 3번 탭에 등급 카드 없음", bt_has == 0, f"{bt_has}개 보임")
            page.click('#views button[data-view="cycle"]')
            page.wait_for_selector("#cycle .cy-grade")
            page.wait_for_timeout(250)

            metrics = page.evaluate(
                """() => {
                const card = document.querySelector('.cy-grade');
                const line = card.querySelector('.cy-grade-line');
                const fixed = card.querySelector('.cy-grade-fixed');
                const cs = getComputedStyle(line), fs = getComputedStyle(fixed);
                const clip = [...card.querySelectorAll('p')].filter(e => e.scrollWidth > e.clientWidth + 1).length;
                const cardRect = card.getBoundingClientRect();
                return {
                  docScroll: document.documentElement.scrollWidth, win: window.innerWidth,
                  lineSize: parseFloat(cs.fontSize), lineHeight: parseFloat(cs.lineHeight) / parseFloat(cs.fontSize),
                  fixedSize: parseFloat(fs.fontSize), fixedColor: fs.color, fixedBg: fs.backgroundColor,
                  clip, cardLeft: cardRect.left, cardRight: cardRect.right,
                };
              }"""
            )
            check(f"{name}: 가로 스크롤 0", metrics["docScroll"] <= metrics["win"] + 1, f"{metrics['docScroll']} > {metrics['win']}")
            check(f"{name}: 카드 텍스트 잘림 0", metrics["clip"] == 0, f"{metrics['clip']}개")
            check(f"{name}: 카드가 화면 안", metrics["cardLeft"] >= -1 and metrics["cardRight"] <= metrics["win"] + 1, metrics)
            check(f"{name}: 본문 글자 12px 이상", metrics["lineSize"] >= 11.9, f"{metrics['lineSize']}px")
            check(f"{name}: 줄간격 1.4 이상", metrics["lineHeight"] >= 1.4, f"{metrics['lineHeight']:.2f}")
            check(f"{name}: 고정 경고문 11.5px 이상", metrics["fixedSize"] >= 11.4, f"{metrics['fixedSize']}px")
            fg, bg = parse_rgb(metrics["fixedColor"]), parse_rgb(metrics["fixedBg"])
            ratio = contrast(fg, bg) if fg and bg else 0
            check(f"{name}: 고정 경고문 대비 4.5:1 이상", ratio >= 4.5, f"{ratio:.2f}:1")

            check(f"{name}: 콘솔 오류 0", not errors, "; ".join(errors[:4]))

            cycle_png = OUT / f"step4-{name}-cycle.png"
            grade_png = OUT / f"step4-{name}-grade.png"
            page.screenshot(path=str(cycle_png), full_page=False)
            page.locator(".cy-grade").screenshot(path=str(grade_png))
            page.locator("#cycle .cy-hero:not(.cy-hero-kr) .cy-statusline").screenshot(
                path=str(OUT / f"step4-{name}-hero-us.png")
            )
            page.locator("#cycle .cy-hero-kr .cy-statusline").screenshot(path=str(OUT / f"step4-{name}-hero-kr.png"))
            page.locator("#cycle .cy-hero-kr .cy-grade-warn").screenshot(path=str(OUT / f"step4-{name}-kr-warn.png"))
            print(f"       스크린샷 {cycle_png.relative_to(ROOT)} · {grade_png.relative_to(ROOT)} (+ 히어로 배지 2장)")
            ctx.close()
        browser.close()
    httpd.shutdown()
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(run())
