#!/usr/bin/env node
/**
 * tools/record_default_strategy.mjs — 기본 전략(AllStatic-Def10-K75)의 전진 기록
 *
 *  36R·39R 원장은 다른 전략의 섀도우다. 화면이 권하는 기본 전략이 '앞으로' 어땠는지는 어디에도 남지 않았다.
 *  매달 마지막 거래일 종가가 들어오면 매도 규칙별(하이브리드 · 하이브리드+75% 상한 · 전 계좌 매도 · 무매도) 그달 결과를 한 줄씩 더한다.
 *  계산은 화면의 주문표 함수를 그대로 집행한다(tools/verify_hybrid_sell.mjs · engine/execution.js).
 *
 *  - 2027년 1월 첫 거래일에 빈 계좌로 시작해 매달 같은 돈을 넣는다. 수량이 아니라 그달 수익률을 적고 이어 곱한다.
 *    수정종가는 배당 때마다 과거 전체가 다시 계산되지만 수익률은 그대로다.
 *  - 정의(비중·밴드·상한·금액)는 이 파일을 만들 때(2026-12-28) 얼렸다. 바꾸려면 새 파일로 새로 시작한다.
 *  - 줄마다 주문표 함수의 지문(planSha256)을 적는다. 규칙 코드가 바뀌면 그 달부터 지문이 달라져 드러난다.
 *  - 이미 적은 줄은 고치지 않는다. 나중 자료로 다시 계산해 0.05%p 넘게 달라지면 새 줄에 그 사실을 적는다.
 *
 *  사용: node tools/record_default_strategy.mjs [--dry-run]
 *  종료코드: 0 기록했거나 아직 때가 아님 · 2 기록이 손상됐거나 달력과 자료가 어긋남
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { ACCOUNTS, AMOUNT, PLAN_MODES, STOCK_CAP, appPlanSource, buildMixes, integrate, loadAppPlanFns, planWeights, simulatePlanMonthly } from './verify_hybrid_sell.mjs';
import { addMonths } from './lib/season-table.mjs';
import { verifyMonthEnd } from './lib/month-end.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
export const LOG_REL = 'data/r47-default-log.json';
export const ANCHOR = '2026-12';
const MARKET = { 'us-direct': 'XNYS', 'us-isa': 'XNYS', 'kospi-isa': 'XKRX' };
const REVISION_PP = 0.05;

const sha = (x) => crypto.createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex');
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/** 지금 기본 전략의 정의 — 기록을 새로 시작할 때 이것을 얼린다. */
export function currentDefinition(bt, { frozenAt = '2026-12-28' } = {}) {
  const MIX = buildMixes(bt);
  return {
    id: 'allstatic-def10-k75', frozenAt, timing: '매달 첫 거래일 종가에 한 번 주문',
    accounts: Object.fromEntries(ACCOUNTS.map((id) => [id, { weights: planWeights(MIX, id), bandPp: 5, monthly: AMOUNT[id] }])),
    stockCap: STOCK_CAP,
    modes: Object.fromEntries(Object.entries(PLAN_MODES).map(([k, m]) => [k, m.label])),
  };
}

export function newLog(definition, { anchorMonth = ANCHOR } = {}) {
  return {
    kind: 'r47-default-log', version: 2, anchorMonth,
    note: '기본 전략의 전진 기록. ret 은 그달 수익률(%), unit 은 앵커 다음 달 첫 거래일을 1 로 둔 단위가치, mdd 는 시작부터의 최대낙폭(%). 표본이 12개월보다 짧으면 성과로 읽지 않는다.',
    definition, definitionSha256: sha(definition), entries: [],
  };
}

export function verifyLog(log) {
  const errors = [];
  if (sha(log.definition) !== log.definitionSha256) errors.push('정의가 얼린 값과 다르다');
  let prev = log.definitionSha256;
  let month = log.anchorMonth;
  for (const e of log.entries) {
    month = addMonths(month, 1);
    const { hash, ...body } = e;
    if (e.month !== month) errors.push(`${e.month}: 달이 이어지지 않는다(기대 ${month})`);
    if (e.prevHash !== prev) errors.push(`${e.month}: 사슬이 끊겼다`);
    if (sha(body) !== hash) errors.push(`${e.month}: 내용이 바뀌었다`);
    prev = hash;
  }
  return errors;
}

/** 얼린 정의대로 한 규칙을 돌린 경로 — { integrated, 'us-direct', … } 각각 { dates, unit, mdd, sales } */
export function runMode(def, mode, { bt, fns, start, end }) {
  const sims = Object.fromEntries(ACCOUNTS.map((id) => {
    const a = def.accounts[id];
    return [id, simulatePlanMonthly(bt, null, fns, id, mode, { start, end, weights: a.weights, bandPp: a.bandPp, amount: a.monthly, stockCap: def.stockCap })];
  }));
  const all = integrate(bt, sims);
  return {
    integrated: { dates: all.dates, unit: all.dailyUV, mdd: all.mdd.precise },
    ...Object.fromEntries(ACCOUNTS.map((id) => [id, { dates: sims[id]._dates, unit: sims[id].dailyUnit, mdd: sims[id].mdd.pct, sales: sims[id].saleCount }])),
  };
}

/** 경로에서 그달 수익률(%) — 첫 달은 시작 단위가치 1 이 기준이다. */
function monthReturn({ dates, unit }, month) {
  let end = -1;
  let before = -1;
  dates.forEach((d, i) => { if (d.slice(0, 7) === month) end = i; else if (d.slice(0, 7) < month) before = i; });
  return (unit[end] / (before >= 0 ? unit[before] : 1) - 1) * 100;
}

/** 다음에 적을 달. 종가가 아직 없으면 { month, pending }. */
export function nextEntry(log, { bt, calendar, fns = loadAppPlanFns(), planSha256 = sha(appPlanSource()), now = new Date() }) {
  const def = log.definition;
  const last = log.entries.at(-1);
  const month = addMonths(last?.month ?? log.anchorMonth, 1);
  const ends = {};
  for (const id of Object.keys(def.accounts)) {
    const dates = bt.accounts[id].dates.filter((d) => d.startsWith(month));
    const v = verifyMonthEnd({ monthKey: month, lastDate: dates.at(-1) ?? null, dates, market: MARKET[id], calendar });
    if (!v.verified) return { month, pending: `${id} — ${v.reason}`, blocked: v.blocked };
    ends[id] = v.date;
  }
  const start = `${addMonths(log.anchorMonth, 1)}-01`;
  const end = Object.values(ends).sort().at(-1);
  const modes = {};
  const revisions = [];
  for (const mode of Object.keys(def.modes)) {
    const run = runMode(def, mode, { bt, fns, start, end });
    modes[mode] = Object.fromEntries(Object.entries(run).map(([id, p]) => {
      const ret = monthReturn(p, month);
      return [id, { ret: r6(ret), unit: r6((last?.modes[mode][id].unit ?? 1) * (1 + ret / 100)), mdd: p.mdd, ...(p.sales == null ? {} : { sales: p.sales }) }];
    }));
    for (const e of log.entries) {
      const again = monthReturn(run.integrated, e.month);
      const recorded = e.modes[mode].integrated.ret;
      if (Math.abs(again - recorded) > REVISION_PP) revisions.push({ month: e.month, mode, recorded, now: r6(again) });
    }
  }
  const body = { month, observation: log.entries.length + 1, ends, recordedAt: now.toISOString(), dataBuiltAt: bt.meta?.builtAt ?? null, planSha256, modes, revisions, prevHash: last?.hash ?? log.definitionSha256 };
  return { month, entry: { ...body, hash: sha(body) } };
}

/** 적을 수 있는 달을 모두 더한다(놓친 달이 있으면 차례로). */
export function appendDue(log, ctx) {
  const added = [];
  for (;;) {
    const r = nextEntry(log, ctx);
    if (!r.entry) return { added, waiting: r };
    log.entries.push(r.entry);
    added.push(r.entry);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = path.join(ROOT, LOG_REL);
  const bt = readJson('data/backtest.json');
  const isNew = !fs.existsSync(file);
  const log = isNew ? newLog(currentDefinition(bt)) : JSON.parse(fs.readFileSync(file, 'utf8'));
  const errors = verifyLog(log);
  if (errors.length) { console.error(`기록이 손상됐습니다 — ${errors.join(' / ')}`); process.exit(2); }
  const { added, waiting } = appendDue(log, { bt, calendar: readJson('data/market-calendars.json') });
  if (waiting.blocked) { console.error(`${waiting.month} — ${waiting.pending}`); process.exit(2); }
  for (const e of added) console.log(`${e.month} 기록 — ${Object.entries(e.modes).map(([m, x]) => `${PLAN_MODES[m].short} ${x.integrated.ret.toFixed(2)}%`).join(' · ')}${e.revisions.length ? ` · 과거 달 재계산 차이 ${e.revisions.length}건` : ''}`);
  console.log(`기본 전략 전진 기록 ${log.entries.length}개월 · 다음 ${waiting.month} 대기`);
  if (!process.argv.includes('--dry-run') && (added.length || isNew)) fs.writeFileSync(file, `${JSON.stringify(log, null, 1)}\n`);
}
