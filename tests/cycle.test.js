/**
 * 16) '한·미 경기 사이클' (15라운드 3축) 엔진·데이터·화면 파일 검증.
 *    - 계산 규칙(Z 창·절단, 조건부 매트릭스, 2개월 확인, 축별 히스테리시스)을 합성 데이터로 고정한다.
 *    - data/cycle.json 은 '구조'만 검사한다(값은 시장·발표에 따라 달라진다).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CYCLE_PARAMS,
  rollingZ,
  quadrantSeason,
  classifySides,
  confirmSeasons,
  buildUsRows,
  buildKrRows,
  summarize,
  phasePoint,
  nextTrigger,
  rebalanceBand,
  DEFENSIVE_GUIDE,
  SEASONS,
} from '../engine/cycle.js';

const ROOT = path.resolve(import.meta.dirname, '..');

/* ---------------- Z 점수 ---------------- */

test('cycle: rollingZ 는 120개 창·최소 60개·±3 절단을 지킨다', () => {
  assert.equal(CYCLE_PARAMS.zWindow, 120);
  assert.equal(CYCLE_PARAMS.zMin, 60);
  assert.equal(CYCLE_PARAMS.zClip, 3);

  const flat = Array.from({ length: 80 }, () => 5);
  const z = rollingZ(flat);
  assert.equal(z[58], null, '관측 59개까지는 null');
  assert.equal(z[59], 0, '60개째부터 계산 · 분산 0이면 0');
  assert.equal(z[79], 0);

  const series = Array.from({ length: 130 }, (_, i) => (i === 129 ? 1e6 : 1));
  assert.equal(rollingZ(series)[129], 3, '이상치는 +3 으로 절단');
  const down = Array.from({ length: 130 }, (_, i) => (i === 129 ? -1e6 : 1));
  assert.equal(rollingZ(down)[129], -3);
});

test('cycle: rollingZ 는 결측을 0으로 채우지 않고 창에서도 뺀다', () => {
  const vals = Array.from({ length: 70 }, (_, i) => (i === 65 ? null : 10 + (i % 3)));
  const z = rollingZ(vals);
  assert.equal(z[65], null);
  assert.ok(Number.isFinite(z[66]));
});

/* ---------------- 조건부 매트릭스 ---------------- */

test('cycle: 조건부 매트릭스 — 경기부호×물가재가속 = 4계절', () => {
  assert.equal(quadrantSeason('up', 'down'), 'spring');
  assert.equal(quadrantSeason('up', 'up'), 'summer');
  assert.equal(quadrantSeason('down', 'up'), 'autumn');
  assert.equal(quadrantSeason('down', 'down'), 'winter');
  assert.equal(quadrantSeason(null, 'up'), null);
});

test('cycle: 중립 구간에서는 직전 방향을 유지한다(축별 히스테리시스)', () => {
  const rows = [
    { m: '2025-01', g: -0.9, i: -1.2 },
    { m: '2025-02', g: 0.02, i: -0.1 }, // 둘 다 중립 → 직전 방향(down/down) 유지
    { m: '2025-03', g: 0.4, i: 0.05 }, // 경기만 확장, 물가는 중립 유지(down)
    { m: '2025-04', g: 0.4, i: 0.5 }, // 둘 다 확장 → 여름
  ];
  const out = classifySides(rows).map((r) => r.rawSeason);
  assert.deepEqual(out, ['winter', 'winter', 'spring', 'summer']);
});

test('cycle: 지표 결측 달은 국면을 바꾸지 않는다', () => {
  const rows = [
    { m: '2025-01', g: 0.5, i: 0.5 },
    { m: '2025-02', g: null, i: null },
    { m: '2025-03', g: 0.5, i: 0.5 },
  ];
  const out = classifySides(rows);
  assert.equal(out[1].rawSeason, null);
  assert.equal(out[1].why, '지표 결측 — 기존 국면 유지');
});

test('cycle: 신호 강도 — |G|≥0.15 이고 |I|≥0.3 일 때만 강함', () => {
  const rows = [
    { m: '2025-01', g: 0.5, i: 0.9 },
    { m: '2025-02', g: 0.05, i: 0.9 },
  ];
  const out = classifySides(rows);
  assert.equal(out[0].strength, 'strong');
  assert.equal(out[1].strength, 'weak');
});

/* ---------------- 2개월 확인 상태기계 ---------------- */

test('cycle: 같은 국면이 2개월 이어져야 확정, 1개월째는 유예', () => {
  const rows = [
    { m: '2025-01', rawSeason: 'summer', strength: 'strong' },
    { m: '2025-02', rawSeason: 'autumn', strength: 'strong' },
    { m: '2025-03', rawSeason: 'autumn', strength: 'strong' },
    { m: '2025-04', rawSeason: null, strength: null },
  ];
  const out = confirmSeasons(rows);
  assert.equal(out[0].season, null, '첫 달은 아직 확정 없음');
  assert.equal(out[0].status, 'pending');
  assert.equal(out[1].status, 'pending', '가을 1개월째 = 유예');
  assert.equal(out[1].season, null);
  assert.equal(out[2].strength, 'strong');
  assert.equal(out[2].status, 'confirmed', '2개월째에 확정');
  assert.equal(out[2].season, 'autumn');
  assert.equal(out[3].status, 'hold', '결측은 기존 국면 유지');
  assert.equal(out[3].season, 'autumn');
});

test('cycle: 확정됐어도 신호가 약하면 상태는 weak(확정 유보 표시)', () => {
  const rows = [
    { m: '2025-01', rawSeason: 'summer', strength: 'weak' },
    { m: '2025-02', rawSeason: 'summer', strength: 'weak' },
  ];
  const out = confirmSeasons(rows);
  assert.equal(out[1].season, 'summer');
  assert.equal(out[1].status, 'weak');
});

/* ---------------- 조립: 미국 3축 ---------------- */

function months(n, from = '2010-01') {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  for (let i = 0; i < n; i += 1) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

test('cycle: 미국 G = 0.60·Z(CFNAI) + 0.40·Z(−Δ₃ln청구)', () => {
  const ms = months(160);
  const mk = (f, start = 0) => new Map(ms.map((m, i) => [m, f(i + start)]));
  const rows = buildUsRows({
    months: ms,
    cfnai: mk((i) => Math.sin(i / 9) * 0.8 + i * 0.002),
    claims: mk((i) => 220000 - Math.sin(i / 9) * 20000),
    coreCpi: mk((i) => 250 * 1.002 ** i),
    dfii5: mk((i) => 1 + Math.sin(i / 15) * 0.4),
    dff: mk((i) => 2.5),
    nfci: mk((i) => Math.sin(i / 11) * 0.5),
    t10y3m: mk((i) => 0.5),
  });
  const last = rows[rows.length - 1];
  const expected = 0.6 * last.parts.cfnaiZ + 0.4 * last.parts.claimsZ;
  assert.ok(Math.abs(last.g - expected) < 0.01, `G ${last.g} vs ${expected.toFixed(3)}`);
  assert.ok(['spring', 'summer', 'autumn', 'winter'].includes(last.rawSeason));
});

test('cycle: 근원 CPI 3M·6M SAAR 과 I = π3 − π6', () => {
  const ms = months(40);
  const cpi = new Map(ms.map((m, i) => [m, 300 * 1.004 ** i])); // 연 4.9% 정도
  const flat = new Map(ms.map((m) => [m, 0]));
  const rows = buildUsRows({
    months: ms,
    cfnai: flat,
    claims: new Map(ms.map((m) => [m, 200000])),
    coreCpi: cpi,
    dfii5: flat,
    dff: flat,
    nfci: flat,
    t10y3m: flat,
  });
  const last = rows[rows.length - 1];
  assert.ok(last.parts.pi3 > 4 && last.parts.pi3 < 6, `pi3 ${last.parts.pi3}`);
  assert.ok(Math.abs(last.i) < 0.2, `일정한 상승률이면 I 는 0 근처: ${last.i}`);
});

test('cycle: NFCI>0 이면 여름 판정에 신용 경고가 붙는다', () => {
  const rows = [
    { m: '2025-01', g: 0.5, i: 0.9, r: 1, nfci: 1.4, pivot: false },
  ];
  const out = classifySides(rows)[0];
  assert.equal(out.rawSeason, 'summer');
  assert.ok(out.why.includes('NFCI'));
  assert.ok(out.why.includes('위험예산'));
});

test('cycle: 금리 역전 후 재상승이면 겨울 경계 문구', () => {
  const rows = [{ m: '2025-01', g: -0.5, i: 0.1, r: -0.2, nfci: -0.3, pivot: true }];
  const out = classifySides(rows)[0];
  assert.equal(out.rawSeason, 'winter');
  assert.ok(out.why.includes('겨울 경계'));
});

/* ---------------- 한국 3축 ---------------- */

test('cycle: 한국도 같은 매트릭스로 3축을 만든다', () => {
  const ms = months(160, '2005-01');
  const mk = (f) => new Map(ms.map((m, i) => [m, f(i)]));
  const rows = buildKrRows({
    months: ms,
    leading: mk((i) => 100 + Math.sin(i / 12) * 1.5),
    exports: mk((i) => 50000000 * (1 + i * 0.003)),
    coreCpi: mk((i) => 100 * 1.002 ** i),
    baseRate: mk((i) => 2.5 + Math.sin(i / 20) * 0.3),
    longRate: mk(() => 3.2),
  });
  const last = rows[rows.length - 1];
  assert.ok(last.g != null && last.i != null);
  assert.ok(['spring', 'summer', 'autumn', 'winter'].includes(last.rawSeason));
  assert.ok(last.parts.termSpread != null);
});

/* ---------------- 요약·핀·가이드 ---------------- */

test('cycle: 요약은 상태 문구와 경계 문구를 만든다', () => {
  const rows = confirmSeasons(
    classifySides([
      { m: '2025-01', g: 0.05, i: 1.1, r: 1.6, nfci: -0.4, pivot: false },
      { m: '2025-02', g: 0.06, i: 1.1, r: 1.6, nfci: -0.4, pivot: false },
    ]),
  );
  const s = summarize(rows, { label: '미국' });
  assert.equal(s.asOf, '2025-02');
  assert.equal(s.quadrant, 'summer', '첫 달은 경기 부호(+)와 물가 재가속 → 여름');
  assert.equal(s.status, 'weak');
  assert.equal(s.statusLabel, '확정 유보 — 신호 약함');
  assert.equal(s.boundary, '여름(Mid) ↔ 가을(Late) 경계');
  assert.ok(s.trigger.length > 10);
});

test('cycle: 핀 각도는 물가↑이면 위(+90°), 경기↓이면 왼쪽(−180° 근처)', () => {
  const up = phasePoint({ g: 0, i: 1 });
  assert.ok(Math.abs(up.angleDeg - 90) < 1, String(up.angleDeg));
  const left = phasePoint({ g: -1, i: 0 });
  assert.ok(Math.abs(Math.abs(left.angleDeg) - 180) < 1, String(left.angleDeg));
  assert.equal(phasePoint({ g: null, i: 1 }), null);
});

test('cycle: C안 밴드 clamp(0.25w, 2%p, 5%p)', () => {
  assert.equal(rebalanceBand(40), 5);
  assert.equal(rebalanceBand(30), 5);
  assert.equal(rebalanceBand(20), 5);
  assert.equal(rebalanceBand(10), 2.5);
  assert.equal(rebalanceBand(4), 2);
  assert.equal(rebalanceBand(0), 2);
});

test('cycle: 가을·겨울 방어자산 표는 각각 100%', () => {
  for (const key of ['autumn', 'winter']) {
    const sum = DEFENSIVE_GUIDE[key].rows.reduce((a, r) => a + r.pct, 0);
    assert.equal(sum, 100, `${key} 합계 ${sum}`);
  }
  assert.equal(DEFENSIVE_GUIDE.autumn.rows.find((r) => r.key.includes('중장기')).pct, 0);
  assert.equal(DEFENSIVE_GUIDE.winter.rows.find((r) => r.key.includes('중장기')).pct, 50);
});

test('cycle: 트리거 문장은 경기 중립일 때 양쪽 문을 알려 준다', () => {
  const t = nextTrigger({ g: 0.05, i: 0.9, r: 1.2 });
  assert.ok(t.includes('여름') && t.includes('가을'), t);
});

/* ---------------- 산출물 구조 ---------------- */

test('cycle: data/cycle.json 구조와 최신성', () => {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cycle.json'), 'utf8'));
  assert.ok(d.meta.builtAt);
  assert.ok(d.meta.model.includes('15라운드'));
  assert.ok(d.us.current && d.us.rows.length >= 24);
  assert.ok(Object.keys(SEASONS).includes(d.us.current.season));
  assert.ok(d.us.phase && Number.isFinite(d.us.phase.angleDeg));
  assert.ok(d.us.rows.slice(-12).filter((r) => r.g == null || r.i == null).length <= 1, '최근 12개월은 결측이 거의 없다(발표 공백 1개월 허용)');
  assert.ok(d.us.current.g != null && d.us.current.i != null, '현재 달은 세 축이 계산된다');
  assert.ok(d.guide.autumn.rows.length === 4 && d.guide.winter.rows.length === 4);
  assert.equal(d.guide.band, 'clamp(0.25 × 목표비중, 2%p, 5%p)');
  if (d.kr) {
    assert.ok(d.kr.current && d.kr.current.parts.leading != null, '한국 선행지수(ECOS)가 들어 있다');
    assert.ok(d.kr.current.parts.baseRate != null, '한국 기준금리(ECOS)가 들어 있다');
    assert.ok(d.kr.current.parts.pi3 != null, '한국 근원 CPI(KOSIS)가 들어 있다');
  }
});

test('cycle: 앱 파일이 새 카테고리를 싣고 있다', () => {
  const html = fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8');
  assert.ok(html.includes('data-view="cycle"'), '화면 선택 탭');
  assert.ok(html.includes('cycle-data.js'), '데이터 스크립트');
  assert.ok(html.includes('id="cycle"'), '섹션');
  const sw = fs.readFileSync(path.join(ROOT, 'app/sw.js'), 'utf8');
  assert.ok(sw.includes("macro-cycle-v6"), '캐시 버전 v6');
  assert.ok(sw.includes('./cycle-data.js'), '캐시 목록에 사이클 데이터');
  const app = fs.readFileSync(path.join(ROOT, 'app/app.js'), 'utf8');
  assert.ok(app.includes('function renderCycle'));
  assert.ok(app.includes("view === 'cycle'"));
  assert.ok(!/function renderToday\(\)[\s\S]{0,400}renderCycle/.test(app), '오늘의 판단 계산에 섞이지 않는다');
});

test('cycle: 완전 독립 — 오늘의 판단·백테스트 계산은 cycle 모듈을 쓰지 않는다', () => {
  for (const f of ['engine/index.js', 'engine/scoring.js', 'engine/gates.js', 'engine/portfolio.js', 'engine/backtest.js', 'engine/model.js', 'engine/state-machine.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/from '\.\/cycle\.js'/.test(src), `${f} 가 cycle 을 import 하면 안 된다`);
  }
});
