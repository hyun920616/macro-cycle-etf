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
import re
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

# 기준일·TWR 같은 숫자는 data/backtest.json 에서 읽는다(자동 수집이 값을 바꾸므로 고정값을 박지 않는다).
BT = json.loads((ROOT / "data" / "backtest.json").read_text(encoding="utf-8"))
US_END = BT["accounts"]["us-direct"]["end"]
KR_END = BT["accounts"]["kospi-isa"]["end"]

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

            # G) 보유수량 0·잔여현금 0 을 그대로 저장해도 계산이 깨지지 않는다
            page.click('#sections button[data-act="holdings"]')
            page.wait_for_selector("#modal.open")
            page.click('#sheet button[data-x="holdings-save"]')
            page.wait_for_timeout(250)
            zero_verdict = page.inner_text("#hero .verdict-line")
            check(f"{name}: 빈 계좌(0·0) 정상 처리", "보유수량을 입력하면" in zero_verdict, zero_verdict)

            # E) 자동 수집이 실패해 builtAt 이 낡으면 기준일 옆에 '최신 확정 종가 확인 중'
            fresh = page.evaluate("() => window.MCPWA.freshNotice()")
            check(f"{name}: 최신 데이터에는 안내 없음", fresh is None, fresh)
            page.evaluate(
                """() => { window.MCB.meta._builtAt = window.MCB.meta.builtAt;
                   window.MCB.meta.builtAt = new Date(Date.now() - 72 * 3600 * 1000).toISOString(); }"""
            )
            page.click('#tabs button[data-account="kospi-isa"]')
            page.wait_for_timeout(250)
            stale_asof = page.inner_text("#asof")
            check(f"{name}: 수집 지연 시 기준일 옆 안내", "최신 확정 종가 확인 중" in stale_asof, stale_asof)
            page.evaluate("() => { window.MCB.meta.builtAt = window.MCB.meta._builtAt; }")
            page.click('#tabs button[data-account="us-direct"]')
            page.wait_for_timeout(250)
            check(f"{name}: 안내 복귀", "최신 확정 종가 확인 중" not in page.inner_text("#asof"), page.inner_text("#asof"))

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
            # F) 매수·납입 가정 문구(12라운드 F)
            check(
                f"{name}: 매월 첫 거래일·동일 종가 가정 문구",
                "매월 첫 거래일 종가 매수" in results and "납입금 단위 발행도 동일 종가 가정" in results,
                "",
            )
            check(f"{name}: 계좌별 기준일 분리", f"미국 계좌 {US_END}" in controls and f"한국 ISA {KR_END}" in controls, f"US {US_END} / KR {KR_END}")
            check(f"{name}: 국면표 모순 문구 삭제", "덜 빠졌는지" not in results, "")
            check(f"{name}: 국면표 개월·MDD 안내", "그 국면이었던 개월 수" in results and "최대 낙폭(일별" in results, "")
            check(
                f"{name}: 국면표 ‘지수 초과율’ 라벨·뜻풀이",
                "지수 초과율" in results and "지수 수익률보다 높았던 달의 비율" in results and "승률" not in results,
                "",
            )
            check(f"{name}: 균형 설명", "균형해서 읽기" in results and "S&P 500 100%" in results, "")

            # ---------------- 18라운드 ①~④ (시뮬레이션) ----------------
            rules_block = page.inner_text("#backtest .bt-rules")
            check(f"{name}: 18R 규칙 블록", "18라운드 합의 규칙" in rules_block and "시뮬레이션에만 적용" in rules_block, rules_block[:120].replace("\n", " "))
            check(
                f"{name}: C6 기본 ON·승인 전 병기·한계 병기",
                page.is_checked("#bt-c6")
                and "기본 ON 규칙" in rules_block
                and "실전 비중 적용은 별도 승인 전" in rules_block
                and "2008년 1회" in rules_block
                and "표본 외(2016년~) 개선 폭은 +0.1%p" in rules_block,
                "",
            )
            check(
                f"{name}: C7 기본 OFF·B안 기본값·수익률 저하 안내",
                (not page.is_checked("#bt-c7"))
                and "실험 · 기본 OFF" in rules_block
                and page.eval_on_selector("#bt-c7v", "el => el.value") == "B"
                and "B안 — −18% 단계 삭제·−20% 통합(기본값)" in rules_block
                and "C6 단독 대비 수익률 저하" in rules_block,
                "",
            )
            check(
                f"{name}: C8 표시용 트리거(자동 매수 없음·2022-07)",
                "금리인하·장기채 참고 트리거" in rules_block
                and "자동 매수는 넣지 않았습니다" in rules_block
                and "2022-07" in rules_block
                and "정책금리 인하 전환 또는 실질금리 하락" in rules_block,
                "",
            )
            check(f"{name}: 적용 규칙 요약", "적용한 규칙" in results and "위험자산 상한이 걸린 달" in results, "")
            gate = page.inner_text("#bt-results .bt-gate")
            check(
                f"{name}: C9 목표 게이트 4단 표기",
                all(k in gate for k in ["목표 게이트 — 4단 표기", "① 통과(Pass)", "② 목표(Target)", "③ 도전(15%)", "④ 이중 게이트", "USD·KRW 동시 통과"]),
                gate[:160].replace("\n", " "),
            )
            check(f"{name}: C9 이중 게이트 정직 표기", "동시 통과" in gate, "")
            check(
                f"{name}: C9 미국 ISA 원화 단독 별기",
                "어떤 변형도 USD·KRW 동시 통과가 없었습니다" in gate and "10.59%/−19.7%" in gate and "9.41%/−37.4%" in gate,
                "",
            )
            # C7을 켜면 결과가 달라지고 C7 줄이 생긴다
            pg_twr_before = page.inner_text("#bt-results .bt-rate")
            page.check("#bt-c7")
            page.wait_for_selector("#bt-results .bt-rules-on", timeout=40000)
            page.wait_for_timeout(1200)
            c7_text = page.inner_text("#bt-results .bt-rules-on")
            pg_twr_after = page.inner_text("#bt-results .bt-rate")
            check(f"{name}: C7 켜면 C7 줄 표시", "C7 B안" in c7_text, c7_text[:120].replace("\n", " "))
            check(f"{name}: C7 켜면 성과가 달라진다", pg_twr_before != pg_twr_after, f"{pg_twr_before} -> {pg_twr_after}")
            page.uncheck("#bt-c7")
            page.wait_for_selector("#bt-results .bt-tiles", timeout=40000)
            page.wait_for_timeout(900)
            check(f"{name}: C7 기본값 복원", pg_twr_before == page.inner_text("#bt-results .bt-rate"), "")

            # ④ C9 — 미국 ISA 는 원화 단독 기준을 별도로 적는다
            page.click('#tabs button[data-account="us-isa"]')
            page.wait_for_selector("#bt-results .bt-tiles", timeout=40000)
            page.wait_for_timeout(900)
            isa_gate = page.inner_text("#bt-results .bt-gate")
            check(f"{name}: C9 미국 ISA 원화 단독 별기", "이 계좌의 원화 단독 판정은" in isa_gate and "KRW" in isa_gate, isa_gate[:140].replace("\n", " "))

            # 한국 ISA
            page.click('#tabs button[data-account="kospi-isa"]')
            page.wait_for_selector("#bt-results .bt-tiles", timeout=30000)
            page.wait_for_timeout(900)
            kr = page.inner_text("#bt-results")
            m_kr = measure(page)
            page.screenshot(path=str(OUT / f"step3-{name}-3-kospi-isa.png"), full_page=True)

            check(f"{name}: IRR/TWR 격차 문구", "납입 시점 효과로 IRR(" in kr and re.search(r"TWR \d+\.\d+%", kr) is not None, "")
            check(
                f"{name}: 진행형 낙폭 설명",
                "진행형 낙폭" in kr and re.search(r"\d{4}-\d{2}-\d{2} 고점 대비", kr) is not None,
                "",
            )
            check(f"{name}: 한국 계좌 미국 신호 가정", "미국 신호를 그대로" in kr, "")
            check(f"{name}: 한국 기준일", KR_END in kr, KR_END)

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

            # 18라운드 ⑤ — '오늘의 판단' 지표 표에 as_of·자동/수동·수동 경과일 배지
            page.click('#tabs button[data-account="us-direct"]')
            page.wait_for_timeout(300)
            page.click('#views button[data-view="today"]')
            page.wait_for_selector("#sections .sec-data")
            page.wait_for_timeout(200)
            data_sec = page.inner_text("#sections .sec-data")
            check(
                f"{name}: ⑤ 지표 as_of·자동/수동 배지",
                "as_of" in data_sec and "자동" in data_sec and "수동" in data_sec and "자동 7 / 수동 3" in data_sec,
                data_sec[:160].replace("\n", " "),
            )
            check(f"{name}: ⑤ ISM 수동 경과일 배지", "최종 업데이트 D+" in data_sec, "")
            check(f"{name}: ⑤ 판정 기준월·자동 수집 표기", "판정 기준월" in page.inner_text("#hero"), page.inner_text("#hero")[:120].replace("\n", " "))
            m_data = measure(page)
            page.screenshot(path=str(OUT / f"step3-{name}-5-data.png"), full_page=True)
            report.setdefault("extra", {})[name] = {"data_hscroll": m_data["horizontalScroll"]}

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
    bad_hscroll = any(any(v["horizontal"].values()) for v in report["viewports"].values()) or any(
        v.get("data_hscroll") for v in report.get("extra", {}).values()
    )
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
