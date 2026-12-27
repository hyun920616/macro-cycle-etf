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
  backValue,
  quadrantSeason,
  classifySides,
  confirmSeasons,
  buildUsRows,
  buildKrRows,
  summarize,
  phasePoint,
  seasonWeights,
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
  assert.equal(z[58], null, '직전 관측 59개까지는 null');
  assert.equal(z[59], null, 'D5: 현재값을 빼므로 60번째에서도 직전은 59개 → null');
  assert.equal(z[60], 0, '61번째(직전 60개)부터 계산 · 분산 0이면 0');
  assert.equal(z[79], 0);

  // 직전 값에 변동이 있어야 표준편차가 0 이 아니므로, 이상치 절단을 볼 수 있다.
  const series = Array.from({ length: 130 }, (_, i) => (i === 129 ? 1e6 : i % 2 ? 2 : 1));
  assert.equal(rollingZ(series)[129], 3, '이상치는 +3 으로 절단');
  const down = Array.from({ length: 130 }, (_, i) => (i === 129 ? -1e6 : i % 2 ? 2 : 1));
  assert.equal(rollingZ(down)[129], -3);
});

test('cycle: D5 — rollingZ 는 현재값을 창에 넣지 않는다(직전 120개월만)', () => {
  // 앞 60개는 0·2 교대(평균 1, 표준편차 1), 마지막 값 3 → Z = (3-1)/1 = 2
  const vals = Array.from({ length: 61 }, (_, i) => (i === 60 ? 3 : i % 2 ? 2 : 0));
  const z = rollingZ(vals);
  assert.equal(z[60], 2, `현재값을 빼고 계산해야 Z=2 (현재값 포함이면 ${((3 - 1.0328) / 1.0).toFixed(2)} 근처)`);

  // 창은 '직전' 120개로 제한된다 — 121개째가 밀려나도 현재값 기준 Z 는 직전 120개만 본다
  const long = Array.from({ length: 200 }, (_, i) => (i % 2 ? 2 : 0));
  long.push(0);
  const z2 = rollingZ(long);
  assert.ok(Number.isFinite(z2[200]));
  assert.equal(z2[200], -1, '직전 120개(0·2 교대) 평균 1, 표준편차 1 → 0 은 -1');
});

test('cycle: D6 — backValue 는 정확한 시차만 쓰고 이웃 달로 대신 채우지 않는다', () => {
  const arr = [10, null, 30, 40];
  assert.equal(backValue(arr, 3, 1), 30, '정확한 1개월 전');
  assert.equal(backValue(arr, 3, 2), null, '2개월 전이 결측이면 null(±1개월 대체 금지)');
  assert.equal(backValue(arr, 3, 0), 40, '현재값');
  assert.equal(backValue(arr, 0, 1), null, '배열 밖은 null');
});

test('cycle: 결측 시차 때문에 그 달 판정은 보류된다(D6 연동)', () => {
  const ms = months(80);
  const cpi = new Map(ms.map((m, i) => [m, i === 70 ? null : 300 * 1.003 ** i]));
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
  assert.equal(rows[70].i, null, '물가 수준이 없는 달은 I 계산 불가');
  assert.equal(rows[70].rawSeason, null, '국면 판정 보류');
  assert.equal(rows[73].i, null, '3개월 전(결측 달)이 필요한 pi3 도 null — 이웃 달로 대신 채우지 않는다');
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

test('cycle: D1 — 4분면은 서로 배타적이고 빠짐없이 4계절을 덮는다', () => {
  const sides = ['up', 'down'];
  const seen = new Map();
  for (const g of sides) {
    for (const i of sides) {
      const s = quadrantSeason(g, i);
      assert.ok(s, `${g}×${i} 가 빈 칸이면 안 된다`);
      assert.ok(!seen.has(s), `${s} 가 두 조합에 중복 배정됐다`);
      seen.set(s, `${g}×${i}`);
    }
  }
  assert.deepEqual([...seen.keys()].sort(), ['autumn', 'spring', 'summer', 'winter']);
  // 봄 = 경기 상승 ∧ 물가 하강(재가속 아님) 임을 문서와 같이 고정한다
  assert.equal(seen.get('spring'), 'up×down');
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

test('cycle: 약한 신호는 국면을 확정하지 않는다 — 후보만 보여 주고 미확정 (40R B-1 ⑤)', () => {
  /* 39R까지는 후보 2개월이면 국면을 먼저 바꾸고 status 만 weak 로 달았다.
   * 40R 합의(P0-2)는 '유효·강한 신호 2개월 연속'만 확정으로 바꿨다 — 약함·충돌·결측은 확정을 못 바꾼다. */
  const rows = [
    { m: '2025-01', rawSeason: 'summer', strength: 'weak' },
    { m: '2025-02', rawSeason: 'summer', strength: 'weak' },
  ];
  const out = confirmSeasons(rows);
  assert.equal(out[1].season, null, '약한 신호 2개월로 확정하지 않는다');
  assert.equal(out[1].status, 'weak');
  assert.equal(out[1].candidate, 'summer', '후보는 표시한다');
  assert.equal(out[1].streak, 0, '약함은 연속 기록을 끊는다');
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
  /* 23라운드 ① — '위험예산 −5%p' 단정 문구 삭제. 경보이고 비중에는 반영하지 않는다. */
  assert.ok(out.why.includes('경보 — 비중 미반영'));
  assert.equal(out.why.includes('위험예산'), false);
});

test('cycle: 금리 역전 후 재상승이면 겨울 경계 문구', () => {
  const rows = [{ m: '2025-01', g: -0.5, i: 0.1, r: -0.2, nfci: -0.3, pivot: true }];
  const out = classifySides(rows)[0];
  assert.equal(out.rawSeason, 'winter');
  assert.ok(out.why.includes('겨울 경계'));
});

test('cycle: D10 — 겨울 게이트는 역전에서 막 플러스로 넘어온 달 하나뿐', () => {
  const ms = months(80);
  const t = new Map(ms.map((m, i) => [m, i < 76 ? -0.5 : i === 76 ? 0.2 : 0.3]));
  const flat = new Map(ms.map((m) => [m, 0]));
  const rows = buildUsRows({
    months: ms,
    cfnai: flat,
    claims: new Map(ms.map((m) => [m, 200000])),
    coreCpi: new Map(ms.map((m, i) => [m, 300 * 1.002 ** i])),
    dfii5: flat,
    dff: flat,
    nfci: flat,
    t10y3m: t,
  });
  assert.equal(rows[76].pivot, true, '역전(−) → 플러스로 넘어온 달은 게이트');
  assert.equal(rows[77].pivot, false, '역전 뒤 계속 플러스인 달은 게이트가 아니다(완만한 재상승 제외)');
  assert.equal(rows[75].pivot, false, '아직 역전 중인 달은 게이트가 아니다');
});

/* ---------------- 한국 3축 ---------------- */

test('cycle: 한국도 같은 매트릭스로 3축을 만든다', () => {  const ms = months(160, '2005-01');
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

test('cycle: D3 — 수출 YoY 이상치 달은 수출 가중 0, 선행지수 단독(g = leadZ)', () => {
  const ms = months(160, '2005-01');
  const leading = new Map(ms.map((m, i) => [m, 100 + Math.sin(i / 12) * 1.5]));
  // 마지막 3개월만 전년 대비 2배로 점프 = 계열 개편 의심(3개월 평균 YoY 가 +100%)
  const exportsV = new Map(ms.map((m, i) => [m, 5e7 * 1.003 ** i * (i >= 157 ? 2 : 1)]));
  const rows = buildKrRows({
    months: ms,
    leading,
    exports: exportsV,
    coreCpi: new Map(ms.map((m, i) => [m, 100 * 1.002 ** i])),
    baseRate: new Map(ms.map((m) => [m, 2.5])),
    longRate: new Map(ms.map((m) => [m, 3.2])),
  });
  const last = rows[rows.length - 1];
  assert.ok(Math.abs(last.parts.expYoY) > 40, `수출 YoY ${last.parts.expYoY}`);
  assert.equal(last.exportAxisExcluded, true, '이상치 달은 수출 축 제외');
  assert.ok(Math.abs(last.g - last.parts.leadingZ) < 0.002, `G ${last.g} = leadZ ${last.parts.leadingZ} 여야 한다`);
  assert.equal(rows[100].exportAxisExcluded, false, '정상 구간은 수출 축을 그대로 쓴다');
});

test('cycle: D8 — R·NFCI·T10Y3M 의 기준월을 따로 기록하고 결측을 알린다', () => {
  const ms = months(80);
  const nfci = new Map(ms.map((m, i) => [m, i === 79 ? null : 0.1 * (i % 5) - 0.2]));
  const flat = new Map(ms.map((m) => [m, 0]));
  const rows = buildUsRows({
    months: ms,
    cfnai: flat,
    claims: new Map(ms.map((m) => [m, 200000])),
    coreCpi: new Map(ms.map((m, i) => [m, 300 * 1.002 ** i])),
    dfii5: flat,
    dff: flat,
    nfci,
    t10y3m: flat,
  });
  const last = rows[rows.length - 1];
  assert.equal(last.nfci, null, '마지막 달 NFCI 결측');
  assert.equal(last.ref.nfci.gap, 1, '기준월은 한 달 전');
  assert.equal(last.ref.dfii5.gap, 0);
  const s = summarize(rows, { label: '미국' });
  assert.ok(s.refMonths.nfci && s.refMonths.nfci.m < s.asOf, '기준월 개별 표기');
  assert.ok(s.staleAxes.some((a) => a.key === 'nfci'), '결측 축을 따로 알린다');
});

test('cycle: D2 — G 가 중립(±0.15 안)인데 가을이면 그 이유를 문장에 적는다', () => {
  const rows = [
    { m: '2025-10', g: -0.3, i: 0.5 },
    { m: '2025-11', g: -0.2, i: 0.6 },
    { m: '2025-12', g: 0.05, i: 0.6 },
  ];
  const last = classifySides(rows)[2];
  assert.equal(last.rawSeason, 'autumn');
  assert.ok(last.why.includes('경기 G 중립(±0.15 안)'), last.why);
  assert.ok(last.why.includes('2025-11 이후 하강 방향 유지'), last.why);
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

test('cycle: 시계 방향 사분면 — 가로=물가, 세로=경기 (봄 135° → 여름 45° → 가을 −45° → 겨울 −135°)', () => {
  // 물가 높음 = 오른쪽(0°), 경기 강함 = 위(+90°)
  const right = phasePoint({ g: 0, i: 1 });
  assert.ok(Math.abs(right.angleDeg - 0) < 1, String(right.angleDeg));
  const up = phasePoint({ g: 1, i: 0 });
  assert.ok(Math.abs(up.angleDeg - 90) < 1, String(up.angleDeg));
  const spring = phasePoint({ g: 0.5, i: -0.5 }); // 경기 강함·물가 낮음 = 왼쪽 위
  assert.ok(Math.abs(spring.angleDeg - 135) < 1, String(spring.angleDeg));
  const summer = phasePoint({ g: 0.5, i: 0.5 }); // 오른쪽 위
  assert.ok(Math.abs(summer.angleDeg - 45) < 1, String(summer.angleDeg));
  const autumn = phasePoint({ g: -0.5, i: 0.5 }); // 오른쪽 아래
  assert.ok(Math.abs(autumn.angleDeg + 45) < 1, String(autumn.angleDeg));
  const winter = phasePoint({ g: -0.5, i: -0.5 }); // 왼쪽 아래
  assert.ok(Math.abs(Math.abs(winter.angleDeg) - 135) < 1, String(winter.angleDeg));
  // 시계방향 순서: 봄 → 여름 → 가을 → 겨울 로 각도가 줄어든다
  assert.ok(spring.angleDeg > summer.angleDeg && summer.angleDeg > autumn.angleDeg && autumn.angleDeg > winter.angleDeg);
  assert.equal(phasePoint({ g: null, i: 1 }), null);
});

test('cycle: 계절별 비중은 합계 100 — 경계(미국)는 여름·가을이 비슷, 확장(한국)은 여름이 최대', () => {
  /* 지금 자료는 합계만 본다. 어느 계절이 큰지는 새 발표가 나올 때마다 바뀌는 것이 정상이다. */
  const now = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cycle.json'), 'utf8'));
  for (const c of [now.us, now.kr]) {
    if (c?.current?.g == null || c.current.i == null) continue;
    const total = Object.values(seasonWeights(c.current)).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - 100) < 0.05, String(total));
  }
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/2026-12/cycle-current.json'), 'utf8'));
  const us = seasonWeights(d.us);
  const kr = seasonWeights(d.kr);
  const usSorted = Object.entries(us).sort((a, b) => b[1] - a[1]);
  assert.deepEqual(usSorted.slice(0, 2).map(([k]) => k).sort(), ['autumn', 'summer'], JSON.stringify(us));
  assert.ok(Math.abs(us.summer - us.autumn) <= 20, JSON.stringify(us));
  assert.equal(Object.entries(kr).sort((a, b) => b[1] - a[1])[0][0], 'summer', JSON.stringify(kr));
  // 중심에 가까우면 그 계절이 압도적
  const strong = seasonWeights({ g: 1, i: 1 });
  assert.equal(Object.entries(strong).sort((a, b) => b[1] - a[1])[0][0], 'summer');
  assert.ok(strong.summer > 55, JSON.stringify(strong));
  assert.equal(seasonWeights({ g: null, i: 1 }), null);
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
  assert.ok(d.us.rows.slice(-12).filter((r) => r.g == null || r.i == null).length <= 3, '최근 12개월 결측은 발표 공백 수준(3개월 이내)');
  assert.ok(d.us.current.g != null && d.us.current.i != null, '현재 달은 세 축이 계산된다');
  assert.ok(d.us.current.refMonths && d.us.current.refMonths.dfii5, 'D8: 기준월 개별 표기');
  assert.ok(typeof d.meta.vintage === 'string' && d.meta.vintage.includes('빈티지'), 'D7: 빈티지 미재현 고지');
  assert.equal(d.meta.params.exportAnomalyPct, 40, 'D3: 수출 이상치 문턱');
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
  assert.match(sw, /macro-cycle-v\d+/, '캐시 버전 표기');
  assert.ok(!/macro-cycle-v(?:[1-9]|1[0-4])'/.test(sw), '캐시 버전이 이전 배포에 머물러 있지 않다(18라운드에서 v15 로 올림)');
  assert.ok(sw.includes('./cycle-data.js'), '캐시 목록에 사이클 데이터');
  const app = fs.readFileSync(path.join(ROOT, 'app/app.js'), 'utf8');
  assert.ok(app.includes('function renderCycle'));
  assert.ok(app.includes("view === 'cycle'"));
  assert.ok(!/function renderToday\(\)[\s\S]{0,400}renderCycle/.test(app), '오늘의 판단 계산에 섞이지 않는다');
});

test('cycle: 완전 독립 — 오늘의 판단·백테스트 계산은 cycle 모듈을 쓰지 않는다', () => {  for (const f of ['engine/index.js', 'engine/scoring.js', 'engine/gates.js', 'engine/portfolio.js', 'engine/backtest.js', 'engine/model.js', 'engine/state-machine.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/from '\.\/cycle\.js'/.test(src), `${f} 가 cycle 을 import 하면 안 된다`);
  }
});

/* ---------------- 화면 회전·2열 독립 스택(사용자 추가 요청) ---------------- */

test('회전: PWA 매니페스트는 orientation any 로 열어 둔다', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/manifest.webmanifest'), 'utf8'));
  assert.equal(m.orientation, 'any', 'portrait 로 잠그면 폰을 돌려도 가로로 서지 않는다');
});

test('회전: 가로(낮은 높이) 화면용 레이아웃 규칙이 있다', () => {
  const css = fs.readFileSync(path.join(ROOT, 'app/styles.css'), 'utf8');
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: \d+px\)/);
  assert.ok(css.includes('.cy-cols') && css.includes('flex-direction: column'), '좌·우 독립 세로 스택');
  assert.ok(css.includes('.sec-cols'), '오늘의 판단도 같은 스택');
});

test('회전: resize·orientationchange 에서 다시 그린다', () => {
  const app = fs.readFileSync(path.join(ROOT, 'app/app.js'), 'utf8');
  assert.ok(app.includes("addEventListener('resize'"), 'resize');
  assert.ok(app.includes("addEventListener('orientationchange'"), 'orientationchange');
  assert.ok(app.includes('function relayout'), '배치 재계산');
  assert.ok(app.includes("matchMedia('(min-width: 768px)')"), '2열 전환점');
});

test('레이아웃: 768px 이상은 좌·우 독립 스택으로 카드를 나눈다', () => {
  const app = fs.readFileSync(path.join(ROOT, 'app/app.js'), 'utf8');
  assert.ok(app.includes('function sectionsHtml'), '오늘의 판단 2열 스택');
  assert.ok(app.includes('function cyColumns'), '사이클 2열 스택');
  assert.ok(app.includes('sec-col') && app.includes('cy-col'));
});
