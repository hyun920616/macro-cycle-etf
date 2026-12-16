#!/usr/bin/env node
/**
 * tools/r33_signal_check.mjs — 33라운드 G항: 18R 사전 계산 신호 ↔ 원천 데이터 동적 산출 대조
 *
 * 무엇을 하나
 *  - 데이터 파일(data/backtest.json)에 미리 계산해 박아 둔 C6·C8 월말 신호(filters.accounts.*.months)를,
 *    같은 원천(FRED 캐시 CSV + data/backtest.json 의 계좌별 날짜·지수 가격)에서 engine/filters.js 의
 *    buildMonthlySignals 로 **다시 계산해** 월별로 대조한다.
 *  - 차이가 나면 어느 달의 어느 필드(c 위험신호 개수 / cap 상한 / b 장기채 트리거 / n 정상화)가
 *    달라졌는지 남긴다. 목적은 '미리 계산한 값이 지금 규칙으로 재현되는가'를 확인하는 것이다.
 *
 * 주의
 *  - 이 대조는 **현재 개정된 FRED 값**과 **지금 캐시된 원자료**로 한다. data/backtest.json 은
 *    다른 시점(builtAt)에 만들어졌으므로, 마지막 달처럼 원자료가 더 새로우면 차이가 날 수 있다.
 *    그 차이는 '규칙이 재현되지 않는다'가 아니라 '원자료가 갱신됐다'는 뜻이므로 함께 기록한다.
 *  - 실전 엔진·비중은 건드리지 않는다(읽기 전용).
 *
 * 실행: node tools/r33_signal_check.mjs → data/r33-signal-check.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildMonthlySignals } from '../engine/filters.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'backtest');
const BT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backtest.json'), 'utf8'));
const OUT = path.join(ROOT, 'data', 'r33-signal-check.json');

function readFred(id) {
  const f = path.join(CACHE, `fred_${id}.csv`);
  if (!fs.existsSync(f)) throw new Error(`FRED 캐시 없음: ${id}`);
  const lines = fs.readFileSync(f, 'utf8').trim().split('\n');
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [d, v] = lines[i].split(',');
    if (!d || v == null || v === '' || v === '.') continue;
    const num = Number(v);
    if (Number.isFinite(num)) rows.push({ d: d.trim(), v: num });
  }
  return rows;
}
const stat = (f) => fs.statSync(f).mtime.toISOString();
const fred = {
  dgs10: readFred('DGS10'),
  ic4wsa: readFred('IC4WSA'),
  nfci: readFred('NFCI'),
  cfnai: readFred('CFNAIMA3'),
};

const FIELDS = ['c', 'cap', 'b', 'n', 't', 't3'];
const result = {
  generatedAt: new Date().toISOString(),
  dataBuiltAt: BT.meta?.builtAt || null,
  sources: Object.fromEntries(
    Object.entries(fred).map(([k, rows]) => [
      k,
      {
        file: `tools/.cache/backtest/fred_${k === 'dgs10' ? 'DGS10' : k === 'ic4wsa' ? 'IC4WSA' : k === 'nfci' ? 'NFCI' : 'CFNAIMA3'}.csv`,
        rows: rows.length,
        first: rows[0]?.d || null,
        last: rows.at(-1)?.d || null,
        modifiedAt: stat(path.join(CACHE, `fred_${k === 'dgs10' ? 'DGS10' : k === 'ic4wsa' ? 'IC4WSA' : k === 'nfci' ? 'NFCI' : 'CFNAIMA3'}.csv`)),
      },
    ]),
  ),
  note: '사전 계산값은 data/backtest.json 의 filters(18R build_backtest 시점), 동적 산출은 지금 캐시된 FRED 원자료 + 같은 buildMonthlySignals 규칙. 실전 비중·엔진은 건드리지 않는다.',
  accounts: {},
};

for (const [id, A] of Object.entries(BT.accounts)) {
  const shipped = BT.filters?.accounts?.[id]?.months || [];
  const index = A.indexPrices?.[A.indexKey];
  if (!index) {
    result.accounts[id] = { error: `indexPrices 없음 (${A.indexKey})` };
    continue;
  }
  const fresh = buildMonthlySignals({ dates: A.dates, index, fred });
  const freshByMonth = new Map(fresh.map((m) => [m.m, m]));
  const shippedByMonth = new Map(shipped.map((m) => [m.m, m]));

  const diffs = [];
  const onlyShipped = [];
  const onlyFresh = [];
  let compared = 0;
  for (const m of shipped.map((x) => x.m)) {
    const f = freshByMonth.get(m);
    const s = shippedByMonth.get(m);
    if (!f) {
      onlyShipped.push(m);
      continue;
    }
    compared += 1;
    const changed = {};
    for (const k of FIELDS) {
      if (s[k] !== f[k] && !(k === 't' || k === 't3' ? Math.abs((s[k] ?? 0) - (f[k] ?? 0)) < 0.011 : false)) changed[k] = { shipped: s[k], fresh: f[k] };
    }
    if (Object.keys(changed).length) diffs.push({ month: m, changed });
  }
  for (const m of fresh.map((x) => x.m)) if (!shippedByMonth.has(m)) onlyFresh.push(m);

  const activeShipped = shipped.filter((m) => m.cap < 100).length;
  const activeFresh = fresh.filter((m) => m.cap < 100);
  const activeFreshInShipped = activeFresh.filter((m) => shippedByMonth.has(m.m)).length;
  result.accounts[id] = {
    monthsShipped: shipped.length,
    monthsFresh: fresh.length,
    compared,
    identicalMonths: compared - diffs.length,
    diffCount: diffs.length,
    diffPct: compared ? Math.round((diffs.length / compared) * 1000) / 10 : null,
    c6ActiveShipped: activeShipped,
    c6ActiveFresh: activeFreshInShipped,
    onlyShipped,
    onlyFresh,
    diffs: diffs.slice(0, 40),
    diffFields: diffs.reduce((acc, d) => {
      for (const k of Object.keys(d.changed)) acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {}),
  };
}

fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
for (const [id, r] of Object.entries(result.accounts)) {
  if (r.error) {
    console.log(`${id}: ${r.error}`);
    continue;
  }
  console.log(
    `${id}: ${r.compared}개월 대조 · 완전 일치 ${r.identicalMonths} · 차이 ${r.diffCount}(${r.diffPct}%) · C6 발동 ${r.c6ActiveShipped}→${r.c6ActiveFresh} · 필드 ${JSON.stringify(r.diffFields)}`,
  );
  if (r.onlyFresh.length) console.log(`  새 원자료에만 있는 달: ${r.onlyFresh.join(',')}`);
  if (r.diffs.length) console.log(`  차이 예: ${JSON.stringify(r.diffs.slice(0, 5))}`);
}
console.log(`→ ${path.relative(ROOT, OUT)}`);
