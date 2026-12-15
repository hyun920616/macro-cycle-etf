#!/usr/bin/env node
/**
 * verify_r26_manual.mjs — 26라운드(수동 데이터 갱신) 검증.
 *
 * 쓰는 법:  node tools/verify_r26_manual.mjs [--json]
 *
 * 확인하는 것
 *  ① 수동 10지표(미국 ISM 3종 · 한국 10종)의 기준월·경과일·허용일수와 D+경계 여부
 *  ② 미국 계좌 1번 탭 판정(국면·단계·축 점수·동방향 축)이 픽스처 그대로일 때 어떻게 나오는지
 *  ③ 소프트(ISM)-하드(CFNAI·고용) 괴리 경보 입력이 ISM 3종 기준월을 함께 옮겼는지
 *
 * 앱과 같은 방식으로 data/backtest.json 의 indicatorsAuto(자동 7개)를 픽스처 위에 덮은 뒤
 * engine.runModel 을 asOf 2026-12-15 로 돌린다(판정은 순수 계산이라 이 스크립트는 파일을 쓰지 않는다).
 */
import fs from 'node:fs';
import path from 'node:path';
import { runModel } from '../engine/index.js';
import { softHardDivergence } from '../engine/cycle.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const AS_OF = process.env.VERIFY_ASOF || '2026-12-15';
const accounts = read('fixtures/accounts.json');
const macroUS = read('fixtures/macro-us.json');
const macroKR = read('fixtures/macro-kr.json');
const momentum = read('fixtures/momentum.json');
const fundamental = read('fixtures/fundamental.json');
const backtest = read('data/backtest.json');
const auto = backtest.indicatorsAuto;

/** app/app.js 의 macroWithAuto 와 같은 규칙 — 자동 7개를 픽스처 위에 덮는다. */
function macroWithAuto(base) {
  if (!auto || !Array.isArray(auto.indicators) || !auto.indicators.length) return base;
  const byId = {};
  auto.indicators.forEach((i) => {
    if (i && !i.failed) byId[i.id] = i;
  });
  const indicators = base.indicators.map((ind) => {
    const a = byId[ind.id];
    if (!a) return { ...ind, auto: false };
    return {
      ...ind,
      current: a.current != null ? a.current : ind.current,
      prior: a.prior != null ? a.prior : ind.prior,
      prior2: a.prior2 != null ? a.prior2 : ind.prior2,
      obsDate: a.obsDate || ind.obsDate,
      allowDays: a.allowDays != null ? a.allowDays : ind.allowDays,
      releaseDate: null,
      nextRelease: null,
      auto: true,
    };
  });
  return { ...base, indicators };
}

const days = (a, b) => Math.round((new Date(`${a}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / 86400000);

const report = { asOf: AS_OF, manual: {}, accounts: {} };

/* ① 수동 지표 현황 */
for (const [market, src] of [
  ['us', macroUS],
  ['kr', macroKR],
]) {
  report.manual[market] = src.indicators.map((i) => ({
    id: i.id,
    label: i.label,
    current: i.current,
    prior: i.prior,
    prior2: i.prior2,
    obsDate: i.obsDate,
    allowDays: i.allowDays,
    elapsed: i.obsDate ? days(AS_OF, i.obsDate) : null,
    boundary: i.obsDate ? days(AS_OF, i.obsDate) === i.allowDays : false,
    releaseDate: i.releaseDate || null,
    nextRelease: i.nextRelease || null,
    manual: !i.auto,
  }));
}

/* ② 계좌별 1번 탭 판정 */
for (const account of accounts.accounts) {
  const isKR = account.market === 'kr';
  const model = runModel({
    accounts,
    accountId: account.id,
    asOf: AS_OF,
    macroUS: macroWithAuto(macroUS),
    macroKR,
    momentum,
    fundamental,
    holdings: {},
    priorState: null,
    stopListAnswers: {},
    manualStage: null,
    evacuation: null,
    macroOverrides: {},
    creditSpread: null,
    profitFallback: backtest.profitFallback || null,
  });
  const axes = {};
  (model.macro.axisTable || []).forEach((a) => {
    axes[a.axis] = { score: a.score == null ? null : Math.round(a.score * 10) / 10, available: a.available };
  });
  report.accounts[account.id] = {
    market: account.market,
    phase: model.regime ? model.regime.label : null,
    stage: model.decision.stage,
    stageLabel: model.decision.stageLabel || null,
    agreement: model.regime.agreement ? `${model.regime.agreement.count}/${model.regime.agreement.availableAxes}` : null,
    legacyTop: model.regime ? `${model.regime.label} ${(model.regime.fitness?.[model.regime.key] ?? 0).toFixed(2)}` : null,
    heroScore: model.regime ? Math.round(Number(model.regime.fitness?.[model.regime.key]) || 0) : null,
    levelHigh: model.regime ? model.regime.levelHigh : null,
    improving: model.regime ? model.regime.improving : null,
    basis: model.regime ? model.regime.basis || null : null,
    note: model.regime ? model.regime.note || null : null,
    axes,
    directions: model.regime.agreement ? model.regime.agreement.directions || null : null,
    boundary: (model.dataQuality.rows || [])
      .filter((r) => r.boundary)
      .map((r) => `${r.label} 기준월 ${r.obsMonth} D+${r.elapsed} (허용 ${r.allowDays})`),
    dataQuality: model.dataQuality.quality,
  };
  void isKR;
}

/* ③ 소프트-하드 괴리 입력(ISM 3종 기준월이 같은지) */
const ism = ['us-1', 'us-2', 'us-3'].map((id) => macroUS.indicators.find((i) => i.id === id));
report.ism = ism.map((i) => ({ id: i.id, current: i.current, prior: i.prior, obsDate: i.obsDate }));
const months = [...new Set(ism.map((i) => i.obsDate))];
report.ismSameMonth = months.length === 1;
report.ismMonthMismatch = months.length === 1 ? null : months;
if (report.ismSameMonth) {
  const toKey = (d) => d.slice(0, 7);
  const prevMonth = (() => {
    const [y, m] = toKey(ism[0].obsDate).split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 2, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  })();
  report.softHard = softHardDivergence({
    ismMonths: [
      { m: prevMonth, values: ism.map((i) => i.prior) },
      { m: toKey(ism[0].obsDate), values: ism.map((i) => i.current) },
    ],
    cfnai: [],
    payrolls: [],
  });
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`# 수동 데이터 점검 (asOf ${AS_OF})\n`);
  for (const market of ['us', 'kr']) {
    console.log(`## ${market.toUpperCase()} 수동 ${report.manual[market].length}종`);
    for (const r of report.manual[market]) {
      console.log(
        `  ${r.id} ${r.label}: ${r.current} / ${r.prior} / ${r.prior2} · 기준월 ${r.obsDate} D+${r.elapsed}` +
          ` / 허용 ${r.allowDays}${r.boundary ? '  ← 경계(D+45)' : ''}` +
          ` · 다음 발표 ${r.nextRelease || '미기재'}`,
      );
    }
    console.log('');
  }
  console.log('## 계좌별 판정');
  for (const [id, r] of Object.entries(report.accounts)) {
    console.log(`  ${id} (${r.market}) 단계 ${r.stage} · 국면 ${JSON.stringify(r.phase)} · 점수 ${r.heroScore}`);
    console.log(`    근거: ${r.basis || r.note} · 동방향 ${r.agreement}`);
    console.log(`    축: ${Object.entries(r.axes).map(([k, v]) => `${k}=${v.score == null ? '—' : v.score.toFixed(1)}`).join(' ')}`);
    console.log(`    방향: ${JSON.stringify(r.directions)}`);
    console.log(`    경계 경고: ${r.boundary.length ? r.boundary.join(' | ') : '없음'}`);
  }
  console.log('\n## ISM 3종');
  console.log(`  ${report.ism.map((i) => `${i.id}=${i.current}(${i.obsDate})`).join(' · ')}`);
  console.log(`  같은 기준월: ${report.ismSameMonth}`);
  if (report.softHard) console.log(`  소프트-하드 괴리: ${report.softHard.state} — ${report.softHard.note}`);
}
