#!/usr/bin/env node
/**
 * tools/update_summary.mjs — update-data 실행 요약(GitHub 단계 요약용 마크다운)을 표준 출력으로 낸다
 *  예전에는 워크플로 YAML 안의 한 줄짜리 node -e 세 개였다. 시험할 수 없어서 한국 줄이 미국 값(u.g·u.i)을 찍는
 *  오타가 남아 있었다. 이제 파일로 옮기고 tests/update-workflow.test.js 로 확인한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

export function renderSummary({ backtest, cycle, macroKr, quotes, runs }) {
  const out = [];
  const last = runs?.runs?.at(-1);
  if (last) out.push('### 실행 결과', `- ${{ success: '성공 — 자료 갱신', no_change: '성공 — 새 자료 없음', failure: `실패 — ${last.failedStep}` }[last.outcome] ?? last.outcome}`, ...(last.notes ?? []).map((n) => `- ⚠ ${n}`), '');
  if (backtest) {
    out.push('### 시세', `- 생성 ${backtest.meta?.builtAt} · 버린 미완성 봉 ${backtest.meta?.freshness?.droppedBars?.length ?? 0}개`);
    for (const [k, a] of Object.entries(backtest.accounts ?? {})) out.push(`- ${k} ~ ${a.end} (${a.dates.length}일)`);
    const seasons = Object.keys(backtest.macro?.seasons ?? {}).sort();
    out.push(`- 국면 표 마지막 달 ${seasons.at(-1) ?? '없음'}`, '');
  }
  if (quotes) out.push('### 주문 기준가', ...Object.entries(quotes.accounts ?? {}).map(([k, a]) => `- ${k} ${a.date} (${a.market})`), '');
  const row = (name, c) => `- ${name} ${c.asOf} ${c.label}(${c.statusLabel}) G ${c.g} I ${c.i}${c.r == null ? '' : ` R ${c.r}`}`;
  if (cycle?.us?.current) {
    out.push('### 한·미 경기 사이클', row('미국', cycle.us.current));
    if (cycle.kr?.current) out.push(row('한국', cycle.kr.current));
    const s = cycle.meta?.krSource;
    out.push(`- 한국 물가 원천: ${cycle.kr?.inflation?.core?.source ?? '없음'} · ${s?.live ? '이번에 받음' : `이전 값 — ${s?.note ?? '사유 없음'}`}`, '');
  }
  if (macroKr) {
    const auto = macroKr.indicators.filter((i) => i.auto).length;
    out.push('### 한국 10지표', `- ${macroKr.snapshot?.label ?? ''} · 자동 ${auto} / 수동 ${macroKr.indicators.length - auto}`);
    for (const i of macroKr.indicators) out.push(`- ${i.id} ${i.label} ${i.current} (${i.obsDate})${i.auto ? '' : ' [수동]'}${i.autoBlocked ? ` [갱신 중단: ${i.autoBlocked.reason}]` : ''}`);
  }
  return `${out.join('\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (rel) => {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return null; }
  };
  process.stdout.write(renderSummary({
    backtest: read('data/backtest.json'), cycle: read('data/cycle.json'), macroKr: read('fixtures/macro-kr.json'),
    quotes: read('data/quotes.json'), runs: read('data/update-runs.json'),
  }));
}
