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

VIEWPORTS = [("mobile-390", 390, 844), ("landscape-844", 844, 390), ("tablet-768", 768, 1024), ("pc-1280", 1280, 900)]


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
        // 2열 독립 스택 검사: 각 열 안에서 카드 사이에 큰 빈 공간이 생겼는지
        const cols = [...document.querySelectorAll('#sections .sec-col, #cycle .cy-col')].map((col) => {
          const kids = [...col.children].map((k) => k.getBoundingClientRect());
          let maxGap = 0;
          for (let i = 1; i < kids.length; i += 1) maxGap = Math.max(maxGap, Math.round(kids[i].top - kids[i - 1].bottom));
          return { h: Math.round(col.getBoundingClientRect().height), cards: kids.length, maxGap };
        });
        return {
          innerWidth: window.innerWidth,
          scrollWidth: de.scrollWidth,
          horizontalScroll: de.scrollWidth > window.innerWidth + 1,
          overflow,
          cols,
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
            m_today = measure(page)  # 오늘의 판단 화면(2열 독립 스택 검사용)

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

            # 20라운드 — 히어로 맨 앞 4계절 비중 카드 + 확정 국면 보조 줄, 4단계 카드의 중복 표 제거
            seasons = page.eval_on_selector_all(
                "#cycle .cy-seasons .cy-season",
                "els => els.map(e => e.innerText.replace(/\\s+/g, ' ').trim())",
            )
            check(f"{name}: 20R 4계절 비중 카드", len(seasons) == 4 and all("%" in s for s in seasons), seasons)
            pcts = page.eval_on_selector_all("#cycle .cy-seasons .cy-season-pct", "els => els.map(e => parseFloat(e.textContent))")
            check(f"{name}: 20R 비중 합계 100%", len(pcts) == 4 and abs(sum(pcts) - 100) <= 0.4, pcts)
            first_card = page.evaluate("() => { const h = document.querySelector('#cycle .cy-hero'); return h ? h.innerText.indexOf('확정 국면') : -1; }")
            grid_before = page.evaluate(
                "() => { const h = document.querySelector('#cycle .cy-hero'); if (!h) return false;"
                " const g = h.querySelector('.cy-seasons'); const v = h.querySelector('.cy-verdict');"
                " return !!(g && v && (g.compareDocumentPosition(v) & Node.DOCUMENT_POSITION_FOLLOWING)); }"
            )
            check(f"{name}: 20R 비중이 확정 국면보다 먼저", grid_before and first_card > 0, f"idx={first_card}")
            check(f"{name}: 20R 확정 국면 보조 줄", "확정 국면" in verdict and "2개월 연속 규칙" in body, verdict[:120])
            kr_chips = page.eval_on_selector_all(
                "#cycle .cy-season-kr .cy-season-kr-chip",
                "els => els.map(e => e.innerText.replace(/\\s+/g, ' ').trim())",
            )
            check(f"{name}: 20R 한국 4계절 보조 줄", len(kr_chips) == 4 and all("%" in c for c in kr_chips), kr_chips)
            if KR:
                kr_pcts = page.eval_on_selector_all(
                    "#cycle .cy-season-kr .cy-season-kr-chip",
                    "els => els.map(e => parseFloat((e.innerText.match(/([0-9.]+)%/) || [0, 'NaN'])[1]))",
                )
                check(
                    "%s: 20R 한국 비중 합계 100%%" % name,
                    abs(sum(kr_pcts) - 100) <= 0.4,
                    kr_pcts,
                )
            check(
                f"{name}: 20R 중복 계절별 비중 표 제거",
                page.eval_on_selector_all("#cycle .cy-weight, #cycle .cy-weight-tbl", "e => e.length") == 0
                and "계절별 비중" not in body,
                "",
            )
            check(f"{name}: 20R 4단계 카드 설명 유지", "피델리티 4단계 사이클" in body and "시계방향" in body, "")

            # 16라운드 D2·D3·D7·D8·D9·D12·D13·D14 — 문구와 산식이 어긋나지 않는지 화면에서 확인
            if "경기 G 중립" in US.get("why", ""):
                check(f"{name}: D2 경기 중립 이유 문장", "경기 G 중립(±0.15 안)" in body, US.get("why", ""))
            check(f"{name}: D7 빈티지 미재현 고지", "빈티지" in body and "재현하지 않았" in body, "")
            check(f"{name}: D8 기준월 개별 표기", all(k in body for k in ["기준월", "DFII5", "NFCI", "10Y−3M"]), "")
            check(f"{name}: D9 NFCI 참고 규칙 범위", "자동으로 적용하지 않습니다" in body, "")
            check(
                f"{name}: D12 게이트 배지 분리",
                "신용 경색 게이트" in body and "실질금리 긴축 경고" in body and ("미발동" in body or "발동" in body),
                "",
            )
            check(f"{name}: D13 두 화면 괴리 브릿지", ("두 화면의 판정이 왜 다른가" in notice) or ("두 화면은 같은 판정" in notice), notice.replace("\n", " ")[:200])
            if KR and KR.get("latest", {}).get("baseRate", {}) and KR["latest"]["baseRate"].get("m") != KR.get("asOf"):
                check(f"{name}: D14 기준금리 시차 1줄", "기준금리 — 판정 기준월" in body, KR["latest"]["baseRate"])
            # 18라운드 ⑥ D11 — 참고 표시만(판정 불변)
            ref = (CYCLE.get("kr") or {}).get("reference")
            if ref:
                check(
                    f"{name}: ⑥ D11 참고 카드",
                    "참고 지표 — 한국 경기 모멘텀" in body and "참고 · 판정 미반영" in body,
                    "",
                )
                check(
                    f"{name}: ⑥ D11 선행지수 3개월 모멘텀",
                    "선행지수 3개월 모멘텀" in body and ref["lead"]["m"] in body and "확장" in body,
                    ref["lead"],
                )
                check(
                    f"{name}: ⑥ D11 국고3Y 스프레드",
                    "국고3Y−기준금리" in body and "%p" in body,
                    ref.get("spread"),
                )
                check(
                    f"{name}: ⑥ D11 판정 불변·판정식 불변",
                    "기존 한국 판정식과 위 화면의 판정은 바꾸지 않았습니다" in body and "그대로 두었습니다" in body,
                    "",
                )
            if KR and KR.get("exportAxisExcluded"):
                check(f"{name}: D3 수출 축 제외 표시", "수출 축 제외" in body, "")

            # 화면 회전·2열 독립 스택: 열 안에 큰 빈 공간이 생기지 않는다
            if w >= 768:
                cols = m_today["cols"]
                check(f"{name}: 2열 독립 스택", len(cols) >= 2 and all(c["cards"] >= 1 for c in cols), cols)
                check(f"{name}: 열 안 빈 공간 없음", all(c["maxGap"] <= 24 for c in cols), cols)
                if len(cols) == 2 and all(c["cards"] >= 2 for c in cols):
                    check(f"{name}: 두 열 높이 균형", abs(cols[0]["h"] - cols[1]["h"]) < 340, cols)
            else:
                check(f"{name}: 모바일 1열 유지", len(m_today["cols"]) == 0, m_today["cols"])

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
            rc = page.evaluate("() => [...document.querySelectorAll('#cycle .cy-col')].map(c => ({h: Math.round(c.getBoundingClientRect().height), cards: c.children.length}))")
            if w >= 768 and len(rc) >= 2:
                check(f"{name}: 사이클 2열 균형", abs(rc[0]["h"] - rc[1]["h"]) < 340, rc)
            report["viewports"][name] = {
                "horizontal": {"cycle": m["horizontalScroll"], "again": m2["horizontalScroll"]},
                "overflow": (m["overflow"] + m2["overflow"])[:8],
                "verdict": verdict,
                "status": status.replace("\n", " "),
                "columns": {"sections": m_today["cols"], "cycle": rc},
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
