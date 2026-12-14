#!/usr/bin/env python3
"""3단계 검증 — 11라운드 7개안 반영 확인.

390 / 768 / 1280 뷰포트에서
  (1) 오늘의 판단 화면
  (2) '간이 전략 시뮬레이션(가정 결과)' 백테스트 화면 (상단 고정 고지 · 기준 공개 · 균형 설명)
  (3) 한국 ISA (IRR/TWR 격차 문구 · 진행형 낙폭 · 기준일 분리)
  (4) 입력 오류 처리(금액 0)
스크린샷을 screenshots/step3-* 로 남기고, 가로 스크롤 0 · JS 오류 0 · 필수 문구 존재를 확인한다.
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
            page.wait_for_timeout(400)

            first_verdict = page.inner_text("#hero .verdict-line")
            m_today = measure(page)
            page.screenshot(path=str(OUT / f"step3-{name}-1-today.png"), full_page=True)
            check(f"{name}: 단정 표현 없음", "확정돼요" not in first_verdict, first_verdict)

            # 탭 라벨
            tab_labels = page.eval_on_selector_all("#views button", "els => els.map(e => e.textContent.trim())")
            check(f"{name}: 백테스트 탭 이름", any("간이 전략 시뮬레이션" in t and "가정 결과" in t for t in tab_labels), tab_labels)
            isa_tags = page.eval_on_selector_all("#tabs button .as", "els => els.map(e => e.textContent.trim())")
            check(f"{name}: ISA '가정' 표기", len(isa_tags) == 2 and all(t == "가정" for t in isa_tags), isa_tags)

            # 백테스트 화면
            page.click('#views button[data-view="backtest"]')
            page.wait_for_selector("#bt-results .bt-tiles", timeout=30000)
            page.wait_for_timeout(700)
            title = page.inner_text("#backtest .bt-view-title")
            notice = page.inner_text("#backtest .bt-notice")
            results = page.inner_text("#bt-results")
            controls = page.inner_text("#backtest .bt-controls")
            sticky = page.evaluate("() => getComputedStyle(document.querySelector('#backtest .bt-notice')).position")
            m_bt = measure(page)
            page.screenshot(path=str(OUT / f"step3-{name}-2-backtest.png"), full_page=True)

            check(f"{name}: 화면 제목", "간이 전략 시뮬레이션" in title and "가정 결과" in title, title)
            check(f"{name}: 상단 고정 고지", sticky == "sticky", sticky)
            check(
                f"{name}: 고지 3요소",
                all(k in notice for k in ["3지표", "사후 수정", "한국 계좌도 미국 신호"]),
                notice.replace("\n", " "),
            )
            check(f"{name}: 3지표 간이 규칙 문구", "10지표 4축 판단이 아니라" in notice, notice.replace("\n", " "))
            check(
                f"{name}: 헤드라인 기간·IRR·MDD 병기",
                all(k in results for k in ["기간", "연평균(IRR)", "최악(MDD)"]),
                results[:200].replace("\n", " "),
            )
            check(
                f"{name}: 기준·정의 공개",
                all(k in results for k in ["이 숫자가 계산된 기준", "IRR", "TWR", "배당", "비용", "세금", "환율", "혼합 벤치마크"]),
                "",
            )
            check(f"{name}: 계좌별 기준일 분리", "미국 계좌 2026-12-11" in controls and "한국 ISA 2026-12-14" in controls, "")
            check(f"{name}: 국면표 모순 문구 삭제", "덜 빠졌는지" not in results, "")
            check(f"{name}: 국면표 개월·MDD 안내", "그 국면이었던 개월 수" in results and "최대 낙폭(일별" in results, "")
            check(f"{name}: 균형 설명", "균형해서 읽기" in results and "S&P 500 100%" in results, "")

            # 한국 ISA
            page.click('#tabs button[data-account="kospi-isa"]')
            page.wait_for_selector("#bt-results .bt-tiles", timeout=30000)
            page.wait_for_timeout(900)
            kr = page.inner_text("#bt-results")
            m_kr = measure(page)
            page.screenshot(path=str(OUT / f"step3-{name}-3-kospi-isa.png"), full_page=True)

            check(f"{name}: IRR/TWR 격차 문구", "납입 시점 효과로 IRR(" in kr and "TWR 10.2" in kr, "")
            check(f"{name}: 진행형 낙폭 설명", "진행형 낙폭" in kr and "2026-06-18" in kr, "")
            check(f"{name}: 한국 계좌 미국 신호 가정", "미국 신호를 그대로" in kr, "")
            check(f"{name}: 한국 기준일", "2026-12-14" in kr, "")

            # 입력 오류 처리
            page.fill("#bt-amount", "0")
            page.wait_for_timeout(600)
            err = page.inner_text("#bt-results")
            m_err = measure(page)
            page.screenshot(path=str(OUT / f"step3-{name}-4-input-error.png"), full_page=True)
            check(f"{name}: 금액 0 오류 안내", "이상으로 입력해 주세요" in err, err.replace("\n", " "))
            page.fill("#bt-amount", "100")
            page.wait_for_timeout(800)
            restored = page.evaluate("() => !!document.querySelector('#bt-results .bt-tiles')")
            check(f"{name}: 오류 뒤 복구", restored, "")

            report["viewports"][name] = {
                "first_verdict": first_verdict,
                "tabs": tab_labels,
                "horizontal": {
                    "today": m_today["horizontalScroll"],
                    "backtest": m_bt["horizontalScroll"],
                    "kospi": m_kr["horizontalScroll"],
                    "error": m_err["horizontalScroll"],
                },
                "overflow": m_today["overflow"] + m_bt["overflow"] + m_kr["overflow"],
                "page_errors": errors,
            }
            report["errors"].extend(errors)
            page.close()
        browser.close()

    bad_checks = [c for c in report["checks"] if not c["ok"]]
    bad_hscroll = any(any(v["horizontal"].values()) for v in report["viewports"].values())
    report["summary"] = {
        "checks_total": len(report["checks"]),
        "checks_failed": len(bad_checks),
        "failed": [c["name"] for c in bad_checks],
        "horizontal_scroll": bad_hscroll,
        "page_errors": len(report["errors"]),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    (OUT / "step3-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    sys.exit(1 if (bad_checks or bad_hscroll or report["errors"]) else 0)


if __name__ == "__main__":
    main()
