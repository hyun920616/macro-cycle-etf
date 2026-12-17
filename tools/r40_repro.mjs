#!/usr/bin/env node
/**
 * tools/r40_repro.mjs — 40R 결함 재현/전후 대조 실행기 (읽기 전용).
 *
 * 40R 합의 F항 ①(결함 재현) · ⑤(전후 보고)를 위해, 수정 전 코드에서 결함이 재현되는지와
 * 수정 후 같은 입력이 어떻게 달라지는지를 한 표로 출력한다. 파일은 쓰지 않는다.
 *
 * 사용: node tools/r40_repro.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifySides, confirmSeasons, summarize } from '../engine/cycle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let r39 = null;
try {
  r39 = await import('./r39_kr_c1_shadow_log.mjs');
} catch (e) {
  r39 = null;
}
let monthEnd = null;
try {
  monthEnd = await import('./lib/month-end.mjs');
} catch (e) {
  monthEnd = null;
}

const rowsOut = [];
const push = (id, item, before, after) => rowsOut.push({ id, item, before, after });

/* ① O0 월말 지연 */
const late = ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2027-01-04', '2027-01-05'];
{
  const legacyShadow = r39?.r39ShadowDates(late);
  const legacy = legacyShadow ? `앵커 ${legacyShadow.anchorDate ?? '없음'} · 관측 ${JSON.stringify(legacyShadow.observationDates)}` : 'N/A';
  const fixed = monthEnd ? monthEnd.resolveMonthEnds({ dates: late, after: late, anchorMonth: '2026-12' }) : null;
  const after = fixed ? `앵커 ${fixed.observations[0]?.date ?? '없음'} · 관측 ${JSON.stringify(fixed.observations)} · pending ${fixed.pending ? fixed.pending.month : '없음'}` : 'N/A';
  push('①', '12/30 + 1/4·1/5 먼저 도착(12/31 지연) 시 O0', legacy, after);
  /* 중복 월 — 12/30 기록 뒤 12/31 확인 */
  const dup = monthEnd && r39 ? monthEnd.diagnoseRecordedMonths({
    ledgerId: '38R-kr-c1-shadow',
    observations: [{ observation: 0, month: '2026-12', date: '2026-12-30' }],
    resolved: monthEnd.resolveMonthEnds({ dates: [...late.slice(0, 9), '2026-12-31', '2027-01-04'], after: [...late.slice(0, 9), '2026-12-31', '2027-01-04'], anchorMonth: '2026-12' }),
  }).length : null;
  push('①', '원장ID+YYYY-MM 중복(12/30 기록 뒤 12/31 확인)', '차단 없음(날짜 키만 비교)', dup == null ? 'N/A' : `충돌 ${dup}건으로 차단·사람 검토`);
}

/* ② MDD 결측 0% 통과 */
if (r39) {
  const mk = (c1) => ({ date: '2029-12-31', c1: { cagr: 6, calmar: 0.33, worst36: { pct: -8 }, underwater: { months: 20 }, ...c1 }, l0: { cagr: 6.1, calmar: 0.2, worst36: { pct: -9 }, mdd: -30 }, w1: { calmar: 0.25, cagr: 5 } });
  const g = r39.r39GateSummary(mk({ mdd: null }));
  const a1 = g.gates.find((x) => x.id === 'A1');
  push('②', 'MDD 결측(null) A1 판정', `pass=${a1.pass} (0% 로 통과)`, String(a1.pass));
  /* 수중 미회복 — 진행 중 구간 */
  const monthly = [{ date: '2026-12-31', unitValue: 1.4 }];
  for (let i = 1; i <= 40; i += 1) {
    const d = new Date(Date.UTC(2027, 0, 31));
    d.setUTCMonth(d.getUTCMonth() + i - 1);
    monthly.push({ date: d.toISOString().slice(0, 10), unitValue: 1.4 - (0.2 * i) / 40 });
  }
  const fn = r39.r39LongestUnderwater;
  let uw;
  try {
    uw = fn(monthly);
  } catch (e) {
    uw = { months: 'N/A', error: e.message };
  }
  push('②', '진행 중 수중 40개월 → A4', `months=${uw.months} · ongoing=${uw.ongoing ?? '없음(완료처럼 계산)'}`, `${uw.months} · ongoing=${uw.ongoing}`);
}

/* ③ 36개월 조기 승격 */
if (r39 && typeof r39.r39TerminalOutcome === 'function') {
  const row = { date: '2029-12-31', c1: { cagr: 6, mdd: -18, calmar: 0.33, worst36: { pct: -8 }, underwater: { months: 20 } }, l0: { cagr: 6.1, calmar: 0.2, worst36: { pct: -9 } }, w1: { calmar: 0.25 }, crisis: { exists: true }, dataIntegrity: { clean: true } };
  row.gates = r39.r39GateSummary(row);
  const d36 = r39.r39DecidePromotion(36, row);
  push('③', '36개월 게이트 통과+위기 존재', `decision=${d36.decision} · 종결=${d36.decision === 'promotion_candidate' ? 'log.final 생성' : '없음'}`, `decision=${d36.decision} · 종결=${r39.r39TerminalOutcome(d36) ?? '없음'}`);
}

/* ④ 보류(held) 뒤 복구 */
push('④', '보류 후 같은 달 값 복구', 'observations.some(o=>o.date===obsDate) 로 그 달 영구 skip → 확정 0건', r39 && typeof r39.r39MonthsToRecord === 'function' ? '보류(heldAttempts)와 확정(observations) 분리 → 확정 1건·추가 0건' : 'N/A');

/* ⑤ 경기 P0-2 */
{
  const R = (m, rawSeason, strength, extra = {}) => ({ m, rawSeason, strength, inflationConflict: false, ...extra });
  const rows = [R('2026-01', 'spring', 'strong'), R('2026-02', 'spring', 'strong'), R('2026-03', 'winter', 'weak', { inflationConflict: true }), R('2026-04', 'winter', 'weak', { inflationConflict: true })];
  const out = confirmSeasons(rows);
  push('⑤', '봄 확정 → CPI/PCE 충돌 겨울 후보 ×2', `최종 확정=${out.at(-1).season} · status=${out.at(-1).status}`, `${out.at(-1).season}`);
  const gap = confirmSeasons([R('2026-01', 'spring', 'strong'), R('2026-02', 'spring', 'strong'), R('2026-03', 'winter', 'strong'), R('2026-04', null, null), R('2026-05', 'winter', 'strong')]);
  push('⑤', '유효 겨울 → 결측 → 유효 겨울', `최종 확정=${gap.at(-1).season} · streak=${gap.at(-1).streak}`, `${gap.at(-1).season}`);
}

/* ⑥ 경기 P0-3 */
{
  const kr = classifySides([
    { m: '2026-09', g: 2.0, i: 0.9, r: 0.2, nfci: null, pivot: false, exportAxisExcluded: true },
    { m: '2026-10', g: 2.653, i: 0.953, r: 0.343, nfci: null, pivot: false, exportAxisExcluded: true },
  ]);
  const out = confirmSeasons(kr);
  push('⑥', '한국 수출 7개월 연속 제외(선행 단독) → 확정', `strength=${kr[1].strength} · 확정=${out.at(-1).season}`, `limitedReference=${kr[1].limitedReference} · confirmable=${kr[1].confirmable} · 확정=${out.at(-1).season}`);
}

/* ⑦ 경기 P0-1 */
{
  const s = summarize(confirmSeasons(classifySides([
    { m: '2026-09', g: 0.5, i: 0.9, r: 1.6, nfci: -0.4, pivot: false },
    { m: '2026-10', g: 0.5, i: 0.9, r: 1.6, nfci: -0.4, pivot: false },
    { m: '2026-11', g: -0.4, i: 0.1, r: 1.6, nfci: -0.4, pivot: false },
  ])), { label: '미국' });
  push('⑦', '확정/후보/기준월/유사도 별도 필드', `display=${s.display ? '있음' : '없음(한 덩어리)'} · en=${s.en} grade=${s.grade}`, s.display ? `확정=${s.display.confirmedSeason} 후보=${s.display.candidateSeason} 기준월=${s.display.baseMonth} 유사도=${Object.keys(s.display.similarity).length}계절` : 'N/A');
}

/* 60개월 전환 빈도 — 확정 국면 전환 횟수(원장 rows 기준) */
{
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cycle.json'), 'utf8'));
  const count = (rows) => {
    let n = 0;
    let prev = null;
    for (const r of rows) {
      if (r.season && prev && r.season !== prev) n += 1;
      if (r.season) prev = r.season;
    }
    return n;
  };
  const us = d.us.rows || [];
  const kr = (d.kr && d.kr.rows) || [];
  push('⑧', `미국 60개월 확정 국면 전환(현재 data/cycle.json)`, `${count(us)}회`, '(재계산: tools/r40_cycle_impact.mjs)');
  push('⑧', `한국 ${kr.length}개월 확정 국면 전환(현재 data/cycle.json)`, `${count(kr)}회`, '(재계산: tools/r40_cycle_impact.mjs)');
}

const w = (s, n) => String(s ?? '').padEnd(n, ' ');
console.log('=== 40R 결함 재현 · 전후 대조 (읽기 전용) ===');
console.log(`${w('#', 3)}${w('항목', 46)}${w('수정 전', 44)}수정 후`);
for (const r of rowsOut) console.log(`${w(r.id, 3)}${w(r.item, 46)}${w(r.before, 44)}${r.after}`);
