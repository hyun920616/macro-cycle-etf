#!/usr/bin/env python3
"""'한·미 경기 사이클' 카테고리 검증.

390 / 768 / 1280 뷰포트에서 새 탭(한·미 경기 사이클)을 열어
  - 가로 스크롤 0 · JS 오류 0
  - 독립 고지 · 4단계 사이클 SVG · 미국/한국 3축 카드 · 방어자산 가이드 존재
  - 23라운드 — 미국 히어로 바로 아래 같은 구성의 한국 히어로(비중·국면·배지·3축 칩·트리거·12개월 막대)
  - 기존 두 화면(오늘의 판단 · 간이 전략 시뮬레이션)이 그대로 동작
스크린샷은 screenshots/cycle-<viewport>-*.png 로 남긴다.
"""
import json
import math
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

# 21라운드 — 히어로 제목 기대값(엔진 displayVerdict 와 같은 규칙을 독립 계산해 화면과 맞춰 본다).
SEASON_CENTERS = {"spring": (-0.5, 0.5), "summer": (0.5, 0.5), "autumn": (0.5, -0.5), "winter": (-0.5, -0.5)}
SEASON_CLOCK = ["spring", "summer", "autumn", "winter"]
SEASON_KO = {"spring": "봄", "summer": "여름", "autumn": "가을", "winter": "겨울"}
SEASON_HEX = {"spring": "rgb(74, 157, 107)", "summer": "rgb(217, 155, 30)", "autumn": "rgb(200, 85, 46)", "winter": "rgb(59, 110, 156)"}


def season_weights(c):
    x = max(-1.0, min(1.0, (c.get("i") or 0) / 0.6))
    y = max(-1.0, min(1.0, (c.get("g") or 0) / 0.6))
    raw = {k: math.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / (2 * 0.8 * 0.8))) for k, (cx, cy) in SEASON_CENTERS.items()}
    total = sum(raw.values())
    return {k: round(v / total * 100, 1) for k, v in raw.items()}


def expected_title(c):
    w = season_weights(c)
    order = sorted(w, key=lambda k: -w[k])
    top, second = order[0], order[1]
    gap = round(w[top] - w[second], 1)
    weak = abs(c.get("g") or 0) < 0.15 or abs(c.get("i") or 0) < 0.3
    i = SEASON_CLOCK.index(top)
    nxt, prev = SEASON_CLOCK[(i + 1) % 4], SEASON_CLOCK[(i - 1) % 4]
    pair = weak and gap < 15 and second in (nxt, prev)
    label = (("늦" if second == nxt else "초") + SEASON_KO[top]) if pair else SEASON_KO[top]
    return {"top": top, "second": second, "label": label, "pair": pair, "weights": w, "topKo": SEASON_KO[top], "secondKo": SEASON_KO[second]}


TITLE = expected_title(US)
# 23라운드 — 미국 히어로 아래에 같은 구성의 한국 히어로. 기대값도 같은 규칙으로 따로 계산한다.
KR_TITLE = expected_title(KR) if KR else None

US_HERO = "#cycle .cy-hero:not(.cy-hero-kr)"
KR_HERO = "#cycle .cy-hero-kr"


def hist_geometry(page, scope):
    """12개월 막대 12칸 — 칸마다 막대·년월 라벨이 1:1 로 붙었는지 잰다(히어로별)."""
    return page.evaluate(
        """(scope) => {
        const root = document.querySelector(scope);
        if (!root) return null;
        const cols = [...root.querySelectorAll('.cy-hist-col')];
        const cells = [...root.querySelectorAll('.cy-hist-cell')];
        const labs = [...root.querySelectorAll('.cy-hist-d')];
        const years = [...root.querySelectorAll('.cy-hist-y')].map(e => e.textContent.trim());
        const boxes = labs.map(e => e.getBoundingClientRect());
        let overlap = 0, misalign = 0;
        for (let i = 1; i < boxes.length; i++) if (boxes[i].left < boxes[i - 1].right - 0.5) overlap++;
        cells.forEach((c, i) => {
          const a = c.getBoundingClientRect(), b = boxes[i];
          if (!b) return;
          if (Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2) > 0.6) misalign++;
        });
        const tops = new Set(boxes.map(b => Math.round(b.top)));
        const clip = labs.filter((e, i) => {
          const c = cols[i].getBoundingClientRect(), b = boxes[i];
          return b.left < c.left - 0.5 || b.right > c.right + 0.5;
        }).length;
        return { cols: cols.length, bars: cells.length, labels: labs.length, years, overlap, misalign,
                 rows: tops.size, clip, em: root.querySelectorAll('.cy-hist em').length };
      }""",
        scope,
    )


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

def kr_hero_checks(page, check, name):
    """23R — 미국 히어로 바로 아래의 한국 히어로: 위치·구성·숫자·12개월 막대·상태 배지."""
    if not KR or not KR_TITLE:
        check(f"{name}: 23R 한국 히어로(데이터 없음)", page.eval_on_selector_all(KR_HERO, "e => e.length") == 0, "")
        return
    geom = page.evaluate(
        """(scope) => {
        const us = document.querySelector('#cycle .cy-hero:not(.cy-hero-kr)');
        const kr = document.querySelector(scope);
        if (!us || !kr) return null;
        const a = us.getBoundingClientRect(), b = kr.getBoundingClientRect();
        return { below: b.top >= a.bottom - 1, aligned: Math.abs(a.left - b.left) <= 1 && Math.abs(a.width - b.width) <= 1,
                 gap: Math.round(b.top - a.bottom), usH: Math.round(a.height), krH: Math.round(b.height) };
      }""",
        KR_HERO,
    )
    check(f"{name}: 23R 한국 히어로가 미국 바로 아래·같은 폭", bool(geom) and geom["below"] and geom["aligned"], geom)

    eyebrow = page.inner_text(f"{KR_HERO} .cy-eyebrow")
    check(f"{name}: 23R 한국 히어로 기준줄", "한국 기준" in eyebrow and KR["asOf"] in eyebrow, eyebrow)

    parts = page.evaluate(
        """(scope) => {
        const h = document.querySelector(scope);
        if (!h) return null;
        const g = h.querySelector('.cy-seasons'), v = h.querySelector('.cy-verdict');
        return {
          seasons: g ? g.querySelectorAll('.cy-season').length : 0,
          gridBeforeVerdict: !!(g && v && (g.compareDocumentPosition(v) & Node.DOCUMENT_POSITION_FOLLOWING)),
          verdict: !!v,
          status: !!h.querySelector('.cy-statusline'),
          cause: !!h.querySelector('.cy-cause'),
          chips: h.querySelectorAll('.cy-chips .pill').length,
          trigger: !!h.querySelector('.cy-trigger'),
          hist: !!h.querySelector('.cy-hist'),
          leftRight: !!h.querySelector('.cy-hero-left') && !!h.querySelector('.cy-hero-right'),
        };
      }""",
        KR_HERO,
    )
    check(
        f"{name}: 23R 한국 히어로 구성(비중→국면·상태·원인·3칩→트리거·12개월)",
        bool(parts)
        and parts["seasons"] == 4
        and parts["gridBeforeVerdict"]
        and all(parts[k] for k in ("verdict", "status", "cause", "trigger", "hist", "leftRight"))
        and parts["chips"] == 3,
        parts,
    )

    kverdict = page.inner_text(f"{KR_HERO} .cy-verdict")
    check(
        f"{name}: 23R 한국 제목 = 1등 비중 계절",
        "지금 국면" in kverdict and KR_TITLE["label"] in kverdict,
        f"기대={KR_TITLE['label']} / 화면={kverdict}",
    )
    kstatus = page.inner_text(f"{KR_HERO} .cy-statusline")
    check(
        f"{name}: 23R 한국 상태 배지(참고·ECOS·KOSIS)",
        KR["statusLabel"] in kstatus and "참고 · ECOS·KOSIS 실시간" in kstatus,
        kstatus.replace("\n", " "),
    )
    if KR.get("exportAxisExcluded"):
        # 27라운드 C — 3개월 이상 연속이면 '수출 축 3개월 이상 연속 제외(N개월)' 강조 배지로 바뀐다(같은 사실의 강한 표기).
        streak = int(KR.get("exportExcludedMonths") or 0)
        ok_badge = ("수출 축 제외(이상치)" in kstatus) or (streak >= 3 and f"수출 축 3개월 이상 연속 제외({streak}개월)" in kstatus)
        check(f"{name}: 23R 한국 수출 축 제외 배지", ok_badge, kstatus.replace("\n", " "))
    kchips = page.eval_on_selector_all(
        f"{KR_HERO} .cy-chips .pill", "els => els.map(e => e.innerText.replace(/\\s+/g, ' ').trim())"
    )
    check(
        f"{name}: 23R 한국 3축 칩(경기 G·물가 I·금리 R)",
        len(kchips) == 3
        and kchips[0].startswith("경기 G ")
        and kchips[1].startswith("물가 I ")
        and "%p" in kchips[1]
        and kchips[2].startswith("금리 R "),
        kchips,
    )
    kcause = page.inner_text(f"{KR_HERO} .cy-cause")
    check(f"{name}: 23R 한국 원인 줄", "경기" in kcause and "물가" in kcause, kcause)
    ktrigger = page.inner_text(f"{KR_HERO} .cy-trigger")
    check(
        f"{name}: 23R 한국 다음 트리거",
        "다음 트리거" in ktrigger and ("'봄'" in ktrigger or "봄" in ktrigger),
        ktrigger[:160],
    )

    kpcts = page.eval_on_selector_all(f"{KR_HERO} .cy-seasons .cy-season-pct", "els => els.map(e => parseFloat(e.textContent))")
    check(f"{name}: 23R 한국 비중 합계 100%", len(kpcts) == 4 and abs(sum(kpcts) - 100) <= 0.4, kpcts)
    klegend = page.eval_on_selector_all(f"{KR_HERO} .cy-hist-legend span", "els => els.map(e => e.innerText.trim())")
    check(
        f"{name}: 23R 한국 12개월 색 범례 4개",
        len(klegend) == 4 and all(any(e in item for item in klegend) for e in ("🟢", "🟡", "🟠", "🔵")),
        klegend,
    )
    kmonths = page.eval_on_selector_all(
        f"{KR_HERO} .cy-hist-col .cy-hist-m", "els => els.map(e => e.innerText.replace(/\\s+/g, ' ').trim())"
    )
    khist = hist_geometry(page, KR_HERO)
    check(f"{name}: 23R 한국 12칸 년월 라벨", len(kmonths) == 12 and all(kmonths), kmonths)
    check(
        f"{name}: 23R 한국 라벨 1:1 정렬·겹침·잘림 없음",
        bool(khist)
        and khist["cols"] == 12
        and khist["bars"] == 12
        and khist["labels"] == 12
        and khist["overlap"] == 0
        and khist["misalign"] == 0
        and khist["rows"] == 1
        and khist["clip"] == 0,
        khist,
    )
    check(f"{name}: 23R 한국 연도는 첫 달·1월에만", bool(khist) and len(khist["years"]) == 2, khist and khist["years"])
    klast = page.evaluate(
        "(scope) => { const h = document.querySelector(scope); if (!h) return null;"
        " const c = h.querySelectorAll('.cy-hist-cell'); return c.length ? getComputedStyle(c[c.length - 1]).backgroundColor : null; }",
        KR_HERO,
    )
    check(
        f"{name}: 23R 한국 최신 막대 색 = 1등 비중 계절",
        klast == SEASON_HEX[KR_TITLE["top"]],
        f"{klast} != {SEASON_HEX[KR_TITLE['top']]}",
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
            verdict = page.inner_text(f"{US_HERO} .cy-verdict")
            status = page.inner_text(f"{US_HERO} .cy-statusline")
            body = page.inner_text("#cycle")

            check(f"{name}: 화면 제목", "한·미 경기 사이클" in title and "15라운드" in title, title)
            check(f"{name}: 독립 고지", all(k in notice for k in ["오늘의 판단", "별개", "15라운드", "피델리티", "섞지 않았"]), notice.replace("\n", " "))
            check(
                f"{name}: 지금 국면 제목 = 1등 비중 계절",
                "지금 국면" in verdict and TITLE["label"] in verdict,
                f"기대={TITLE['label']} / 화면={verdict}",
            )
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
                f"{US_HERO} .cy-seasons .cy-season",
                "els => els.map(e => e.innerText.replace(/\\s+/g, ' ').trim())",
            )
            check(f"{name}: 20R 4계절 비중 카드", len(seasons) == 4 and all("%" in s for s in seasons), seasons)
            pcts = page.eval_on_selector_all(f"{US_HERO} .cy-seasons .cy-season-pct", "els => els.map(e => parseFloat(e.textContent))")
            check(f"{name}: 20R 비중 합계 100%", len(pcts) == 4 and abs(sum(pcts) - 100) <= 0.4, pcts)
            first_card = page.evaluate("(scope) => { const h = document.querySelector(scope); return h ? h.innerText.indexOf('지금 국면') : -1; }", US_HERO)
            grid_before = page.evaluate(
                "(scope) => { const h = document.querySelector(scope); if (!h) return false;"
                " const g = h.querySelector('.cy-seasons'); const v = h.querySelector('.cy-verdict');"
                " return !!(g && v && (g.compareDocumentPosition(v) & Node.DOCUMENT_POSITION_FOLLOWING)); }",
                US_HERO,
            )
            check(f"{name}: 20R 비중이 지금 국면보다 먼저", grid_before and first_card > 0, f"idx={first_card}")
            check(f"{name}: 21R 불일치 해명 문구 없음", "달라도 정상" not in body and "확정 국면" not in verdict, verdict[:120])
            if TITLE["pair"]:
                badge = f"{TITLE['topKo']}↔{TITLE['secondKo']} 경계 · 신호 약함" if TITLE["second"] == SEASON_CLOCK[(SEASON_CLOCK.index(TITLE["top"]) + 1) % 4] else f"{TITLE['secondKo']}↔{TITLE['topKo']} 경계 · 신호 약함"
                check(f"{name}: 21R 경계 배지", badge in body, badge)
            else:
                check(f"{name}: 21R 확실한 구간은 계절명만", not any(p in verdict for p in ("초" + TITLE["topKo"], "늦" + TITLE["topKo"])), verdict[:120])
            legend = page.eval_on_selector_all(f"{US_HERO} .cy-hist-legend span", "els => els.map(e => e.innerText.trim())")
            check(f"{name}: 21R 12개월 색 범례 4개", len(legend) == 4 and all(any(e in item for item in legend) for e in ("🟢", "🟡", "🟠", "🔵")), legend)
            # 22R — 막대 12칸 각각 아래에 년월 라벨이 1:1 로 붙고, 390px 에서도 겹치지 않는다
            months = page.eval_on_selector_all(f"{US_HERO} .cy-hist-col .cy-hist-m", "els => els.map(e => e.innerText.replace(/\\s+/g, ' ').trim())")
            hist_geom = hist_geometry(page, US_HERO)
            check(f"{name}: 22R 12칸 년월 라벨", len(months) == 12 and all(m for m in months), months)
            check(
                f"{name}: 22R 라벨 1:1 정렬·겹침·잘림 없음",
                bool(hist_geom)
                and hist_geom["cols"] == 12
                and hist_geom["bars"] == 12
                and hist_geom["labels"] == 12
                and hist_geom["overlap"] == 0
                and hist_geom["misalign"] == 0
                and hist_geom["rows"] == 1
                and hist_geom["clip"] == 0,
                hist_geom,
            )
            check(f"{name}: 22R 연도는 첫 달·1월에만", len(hist_geom["years"]) == 2, hist_geom["years"])
            check(f"{name}: 22R 중복 요약(25-11 → 26-10) 제거", hist_geom["em"] == 0, hist_geom["em"])
            last_color = page.evaluate(
                "(scope) => { const root = document.querySelector(scope); if (!root) return null;"
                " const c = root.querySelectorAll('.cy-hist-cell'); if (!c.length) return null; return getComputedStyle(c[c.length - 1]).backgroundColor; }",
                US_HERO,
            )
            check(f"{name}: 21R 최신 막대 색 = 1등 비중 계절", last_color == SEASON_HEX[TITLE["top"]], f"{last_color} != {SEASON_HEX[TITLE['top']]}")
            hero_cols = page.evaluate(
                "(scope) => { const root = document.querySelector(scope); if (!root) return null;"
                " const l = root.querySelector('.cy-hero-left'), r = root.querySelector('.cy-hero-right');"
                " if (!l || !r) return null; const a = l.getBoundingClientRect(), b = r.getBoundingClientRect();"
                " return { sideBySide: a.right <= b.left + 1, gap: Math.round(b.left - a.right), leftH: Math.round(a.height), rightH: Math.round(b.height) }; }",
                US_HERO,
            )
            if w >= 768:
                check(f"{name}: 21R 히어로 좌·우 독립 컬럼", bool(hero_cols) and hero_cols["sideBySide"] and hero_cols["gap"] >= 8, hero_cols)
                check(f"{name}: 21R 히어로 컬럼 겹침 없음", bool(hero_cols) and hero_cols["gap"] >= 8, hero_cols)
            else:
                check(f"{name}: 모바일 히어로 1열", hero_cols is None or not hero_cols["sideBySide"], hero_cols)
            # 23R — 미국 히어로 안의 작은 '한국(참고)' 칩 줄은 한국 히어로로 옮겼다(중복 없음)
            check(
                f"{name}: 23R 미국 히어로의 한국(참고) 칩 줄 제거",
                page.eval_on_selector_all("#cycle .cy-season-kr, #cycle .cy-season-kr-chip", "e => e.length") == 0,
                "",
            )
            kr_hero_checks(page, check, name)
            check(
                f"{name}: 20R 중복 계절별 비중 표 제거",
                page.eval_on_selector_all("#cycle .cy-weight, #cycle .cy-weight-tbl", "e => e.length") == 0
                and "계절별 비중" not in body,
                "",
            )
            check(f"{name}: 20R 4단계 카드 설명 유지", "피델리티 4단계 사이클" in body and "시계방향" in body, "")

            # 16라운드 D2·D3·D7·D8·D9·D12·D13·D14 — 문구와 산식이 어긋나지 않는지 화면에서 확인
            if abs(US.get("g") or 0) < 0.15:
                check(f"{name}: D2 경기 중립 표기", "경기 중립" in body, US.get("g"))
            check(f"{name}: D7 빈티지 미재현 고지", "빈티지" in body and "재현하지 않았" in body, "")
            check(f"{name}: D8 기준월 개별 표기", all(k in body for k in ["기준월", "DFII5", "NFCI", "10Y−3M"]), "")
            # 23라운드 ① — NFCI·R 은 '경보'(권한 0). '위험예산 −5%p' 단정 문구는 사라졌다.
            check(
                f"{name}: D9 NFCI 참고 규칙 범위",
                "국면 판정과 목표비중에 쓰지 않으며" in body and "위험예산" not in body,
                "",
            )
            check(
                f"{name}: D12 게이트 배지 분리",
                "신용 경색 경보" in body and "실질금리 긴축 경" in body and ("미발동" in body or "발동" in body),
                "",
            )
            check(
                f"{name}: 23R ① 경보 권한 0 표기",
                "판정·비중 미반영" in body and "경보 이력" in body,
                "",
            )
            check(
                f"{name}: 23R ④ / 40R ⑥ 확정 국면·이번 달 후보·기준월 분리",
                "확정 국면" in body and "이번 달 후보" in body and "확인 남은 개월" in body and "기준월" in body,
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
