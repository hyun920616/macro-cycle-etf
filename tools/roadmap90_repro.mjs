#!/usr/bin/env node
/**
 * tools/roadmap90_repro.mjs — 로드맵 90 0단계 P0 재현/대조표 (수정 전 v31 ↔ 수정 후).
 *
 * 같은 입력을 두 코드에 넣었을 때 **어떻게 달라지는지**를 한 화면에 남긴다.
 * 구버전(v31 14b5498)에서도 실행되도록 새 API 는 feature detection 으로 감싼다.
 *
 * 사용: node tools/roadmap90_repro.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const monthEnd = await import('./lib/month-end.mjs');
const cycle = await import('../engine/cycle.js');

const loadCalendar = monthEnd.loadCalendar ?? null;
const CAL = loadCalendar ? loadCalendar({ root: ROOT }).calendar : null;
const CAL_VERSION = CAL?.version ?? null;

const rows = [];
const push = (id, label, value) => rows.push({ id, label, value: String(value) });

/* (a) 12/31 정상 거래일인데 1월이 먼저 3일 이상 들어온 경우 */
const late = ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07'];
{
  const r = monthEnd.resolveMonthEnds({ dates: late, after: late, anchorMonth: '2026-12', market: 'XNYS', calendar: CAL, calendarVersion: CAL_VERSION });
  push('a', '12/31 지연·1월 4일 먼저 → 관측', JSON.stringify(r.observations.map((o) => `${o.date}(${o.verification})`)));
  push('a', '12/31 지연 → 대기 사유', r.pending ? `${r.pending.month} ${r.pending.verification ?? '-'} · ${r.pending.reason.slice(0, 70)}` : '없음');
}
/* (a-2) 12/31 도착 */
{
  const fixed = [...late.slice(0, 9), '2026-12-31', '2027-01-04'];
  const r = monthEnd.resolveMonthEnds({ dates: fixed, after: fixed, anchorMonth: '2026-12', market: 'XNYS', calendar: CAL, calendarVersion: CAL_VERSION });
  push('a2', '12/31 도착 → 관측', JSON.stringify(r.observations.map((o) => `${o.date}(${o.verification})`)));
}
/* (b) 국내 12월: 12/30 이 마지막 세션(12/31 연말 휴장) */
{
  const kr = ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2027-01-04', '2027-01-05', '2027-01-06'];
  const r = monthEnd.resolveMonthEnds({ dates: kr, after: kr, anchorMonth: '2026-12', market: 'XKRX', calendar: CAL, calendarVersion: CAL_VERSION });
  push('b', '국내 12월(12/30 까지, 12/31 휴장) → 관측', JSON.stringify(r.observations.map((o) => `${o.date}(${o.verification})`)));
}
/* (b-2) 원천에 달력 휴장일이 섞인 경우 */
{
  const dirty = ['2026-12-17', '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30'];
  const r = monthEnd.resolveMonthEnds({ dates: dirty, after: dirty, anchorMonth: '2026-12', market: 'XKRX', calendar: CAL, calendarVersion: CAL_VERSION });
  push('b2', '원천에 12/25(휴장) 포함 → 관측', JSON.stringify(r.observations.map((o) => o.date)));
  push('b2', '원천에 휴장일 포함 → 판정', r.pending ? `${r.pending.verification} · blocked=${Boolean(r.pending.blocked)}` : '통과');
}
/* (c) 같은 원장·같은 월 중복 */
{
  const dates = ['2026-12-17', '2026-12-31'];
  const resolved = monthEnd.resolveMonthEnds({ dates, after: dates, anchorMonth: '2026-12', market: 'XNYS', calendar: CAL, calendarVersion: CAL_VERSION });
  const c = monthEnd.diagnoseRecordedMonths({ ledgerId: 'r36-shadow-log', observations: [{ month: '2026-12', date: '2026-12-30' }], resolved });
  push('c', '이미 12/30 기록 + 12/31 확인 → 충돌', c.length ? `${c[0].code}` : '차단 없음');
}
/* (d) O번호 건너뛰기(2026-12 → 2027-02) */
{
  const rec = await import('./record_shadow_month.mjs');
  const v = rec.validateLedgerTransition({
    ledgerId: '38R-kr-c1-shadow',
    before: null,
    after: {
      anchor: { date: '2026-12-30' },
      observations: [
        { observation: 0, month: '2026-12', date: '2026-12-30', c1: { unitValueLast: 1 } },
        { observation: 2, month: '2027-02', date: '2027-02-26', c1: { unitValueLast: 1.01 } },
      ],
    },
    dueMonth: '2027-02',
  });
  push('d', '빠진 달(2027-01) 건너뛴 O2 기록', v.ok ? '허용' : `차단(${v.errors.length}건)`);
}
/* (g) 월 키 중복·누락에서 연속 확정 */
{
  const R = (m, s, strength) => ({ m, rawSeason: s, strength, inflationConflict: false });
  const dup = cycle.confirmSeasons([R('2026-01', 'summer', 'strong'), R('2026-01', 'summer', 'strong')]);
  push('g1', '같은 달 2번(중복) → 확정', dup.at(-1).season ?? '미확정');
  const gap = cycle.confirmSeasons([R('2026-01', 'summer', 'strong'), R('2026-03', 'summer', 'strong')]);
  push('g2', '1개월 누락(01→03) → 확정', gap.at(-1).season ?? '미확정');
}
/* (g-2) 근원 CPI 없이 물가축 */
{
  const months = [];
  for (let i = 0; i < 24; i += 1) {
    const y = 2025 + Math.floor(i / 12);
    months.push(`${y}-${String((i % 12) + 1).padStart(2, '0')}`);
  }
  const mk = (f) => new Map(months.map((m, i) => [m, f(i)]));
  const noCore = cycle.buildKrRows({
    months,
    leading: mk((i) => 100 + i),
    exports: mk((i) => 50000 + i * 100),
    coreCpi: new Map(),
    baseRate: mk(() => 3),
  });
  push('g3', '근원 CPI 결측 → 한국 I', noCore.at(-1).i == null ? 'null(계산 안 함)' : String(noCore.at(-1).i));
  const withCore = cycle.buildKrRows({
    months,
    leading: mk((i) => 100 + i),
    exports: mk((i) => 50000 + i * 100),
    coreCpi: mk((i) => 100 * 1.006 ** i * (1 + 0.0012 * Math.sin(i / 2))),
    baseRate: mk(() => 3),
  });
  push('g4', '근원 CPI 있음 → 한국 I', withCore.at(-1).i == null ? 'null' : String(withCore.at(-1).i));
}
/* 소스에 폴백 식이 남아 있는지 */
{
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'build_cycle.mjs'), 'utf8');
  const has = /krCore\s*\|\|\s*cpiTotal/.test(src);
  push('g5', 'build_cycle.mjs 의 "krCore || cpiTotal"', has ? '있음(헤드라인 CPI 대체)' : '없음');
}
/* 불변성 — 1번 탭 해시·동결 원장 */
{
  const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, p))).digest('hex');
  push('h', 'r36-shadow-log.json sha256(앞 16)', sha('data/r36-shadow-log.json').slice(0, 16));
  push('h', 'r39-kr-c1-shadow-log.json sha256(앞 16)', sha('data/r39-kr-c1-shadow-log.json').slice(0, 16));
}

const pad = (s, n) => {
  let w = 0;
  for (const ch of String(s)) w += /[가-힣]/.test(ch) ? 2 : 1;
  return `${s}${' '.repeat(Math.max(0, n - w))}`;
};
console.log('로드맵 90 0단계 P0 재현/대조');
console.log(`코드: ${fs.existsSync(path.join(ROOT, '.git')) ? 'working tree' : 'snapshot'} · 달력: ${CAL_VERSION ?? '없음'}`);
console.log(`${pad('#', 4)}${pad('확인', 44)}결과`);
for (const r of rows) console.log(`${pad(r.id, 4)}${pad(r.label, 44)}${r.value}`);
console.log('\n※ (a) 12/31 지연 시 구버전은 12/30 을 앵커로 잡았다(3거래일 휴장 추정). 신버전은 달력의 마지막 세션(12/31)까지 대기한다.');
console.log('※ (b) 12/31 은 미국은 거래일·한국은 휴장이다. 신버전은 시장별 달력으로 36R=12/31, C1=12/30 을 각각 확정한다.');
console.log('※ (g) 근원 CPI 결측 시 구버전은 헤드라인 CPI 를 근원 변수에 넣어 I 를 계산했다. 신버전은 I=null(새 확정 금지).');
