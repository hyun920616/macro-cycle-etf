#!/usr/bin/env node
/**
 * tools/r40_cycle_impact.mjs — 경기 P0-2·P0-3 전후 비교 수치(60개월 전환 빈도·탐지 시차).
 *
 * 저장된 `data/cycle.json` 입력에 (a) 수정 전 규칙과 (b) 수정 후 규칙을 각각 적용해
 *  - 확정 국면 전환 횟수
 *  - 약한 신호·CPI/PCE 충돌·결측(연속 초기화) 달 수
 *  - 원신호(사분면) 전환 대비 확정 국면이 따라간 시차(개월)
 * 를 비교한다. 파일은 쓰지 않는다.
 *
 * 사용: node tools/r40_cycle_impact.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifySides, confirmSeasons, CYCLE_PARAMS } from '../engine/cycle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cycle.json'), 'utf8'));

/** 수정 전 규칙(39R까지의 코드) — 후보 2개월이면 국면을 먼저 바꾸고 status만 weak 로 표시. */
function legacyConfirm(rows, initialSeason = null) {
  const p = CYCLE_PARAMS;
  let confirmed = initialSeason ?? null;
  let candidate = null;
  let streak = 0;
  const out = [];
  for (const row of rows) {
    const raw = row.rawSeason;
    if (raw && raw === candidate) streak += 1;
    else if (raw) {
      candidate = raw;
      streak = 1;
    } else {
      candidate = null;
      streak = 0;
    }
    let status;
    if (raw == null) status = confirmed ? 'hold' : 'none';
    else if (raw !== candidate) status = 'hold';
    else if (streak >= p.confirmMonths) {
      confirmed = raw;
      status = row.strength === 'weak' || row.inflationConflict ? 'weak' : 'confirmed';
    } else if (raw === confirmed) {
      status = row.strength === 'weak' || row.inflationConflict ? 'weak' : 'confirmed';
    } else status = 'pending';
    out.push({ ...row, candidate, streak, season: confirmed, status });
  }
  return out;
}

const countTransitions = (rows) => {
  let n = 0;
  let prev = null;
  const at = [];
  for (const r of rows) {
    if (r.season && prev && r.season !== prev) {
      n += 1;
      at.push(r.m);
    }
    if (r.season) prev = r.season;
  }
  return { n, at };
};

/** 원신호(사분면) 전환이 확정 국면으로 반영되기까지 걸린 개월(같은 값으로 확정된 경우만). */
const lagStats = (rows) => {
  const lags = [];
  for (let i = 0; i < rows.length; i += 1) {
    const raw = rows[i].rawSeason;
    if (!raw || (i > 0 && rows[i - 1].rawSeason === raw)) continue; // 원신호 전환 시점만
    for (let j = i; j < rows.length; j += 1) {
      if (rows[j].season === raw) {
        lags.push(j - i);
        break;
      }
    }
  }
  if (!lags.length) return { n: 0, avg: null, max: null, never: 0 };
  const never = rows.filter((r) => r.rawSeason && !rows.some((x) => x.season === r.rawSeason)).length;
  return {
    n: lags.length,
    avg: Math.round((lags.reduce((a, b) => a + b, 0) / lags.length) * 10) / 10,
    max: Math.max(...lags),
    never,
  };
};

const report = [];
for (const key of ['us', 'kr']) {
  const block = data[key];
  if (!block || !Array.isArray(block.rows)) continue;
  const rows = classifySides(block.rows.map((r) => ({ ...r })));
  /* 두 규칙 모두 같은 시작 상태(저장된 60개월 창 첫 달의 확정 국면)에서 출발한다. */
  const seed = block.rows[0]?.season ?? null;
  const oldRows = legacyConfirm(rows, seed);
  const newRows = confirmSeasons(rows, { initialSeason: seed });
  const oldT = countTransitions(oldRows);
  const newT = countTransitions(newRows);
  const weak = rows.filter((r) => r.strength === 'weak').length;
  const conflict = rows.filter((r) => r.inflationConflict).length;
  const missing = rows.filter((r) => r.rawSeason == null).length;
  const limited = rows.filter((r) => r.limitedReference).length;
  report.push({
    market: key === 'us' ? '미국' : '한국',
    months: rows.length,
    oldTransitions: oldT.n,
    newTransitions: newT.n,
    oldAt: oldT.at.join(', '),
    newAt: newT.at.join(', '),
    weak,
    conflict,
    missing,
    limited,
    oldLag: lagStats(oldRows),
    newLag: lagStats(newRows),
    oldLast: oldRows.at(-1)?.season ?? null,
    newLast: newRows.at(-1)?.season ?? null,
  });
}

for (const r of report) {
  console.log(`\n=== ${r.market} (${r.months}개월) ===`);
  console.log(`확정 국면 전환: 수정 전 ${r.oldTransitions}회 → 수정 후 ${r.newTransitions}회`);
  console.log(`  수정 전 전환월: ${r.oldAt || '없음'}`);
  console.log(`  수정 후 전환월: ${r.newAt || '없음'}`);
  console.log(`약한 신호 ${r.weak}개월 · CPI/PCE 충돌 ${r.conflict}개월 · 결측 ${r.missing}개월 · 제한적 참고(선행 단독) ${r.limited}개월`);
  console.log(`원신호→확정 탐지 시차: 수정 전 평균 ${r.oldLag.avg ?? '—'}개월(최대 ${r.oldLag.max ?? '—'}, 표본 ${r.oldLag.n}) → 수정 후 평균 ${r.newLag.avg ?? '—'}개월(최대 ${r.newLag.max ?? '—'}, 표본 ${r.newLag.n})`);
  console.log(`마지막 확정 국면: 수정 전 ${r.oldLast ?? '미확정'} → 수정 후 ${r.newLast ?? '미확정'}`);
}
console.log('\n※ 전환이 줄어든 것은 약함·충돌·결측이 국면을 바꾸지 못하게 했기 때문이다(40R 합의 B-1 ⑤).');
console.log('※ 확정이 늦어지는 대신 화면은 「확정 국면 / 이번 달 후보」를 따로 보여 준다(B-1 ⑥).');
