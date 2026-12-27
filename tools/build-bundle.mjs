#!/usr/bin/env node
/**
 * engine/*.js (ESM) → app/engine.bundle.js (classic script, window.MCE)
 *
 * 왜 번들이 필요한가
 *  - index.html 을 file:// 로 더블클릭해도 동작해야 '로컬 실행 가능한 정적 PWA' 이기 때문.
 *    (ES 모듈은 file:// 에서 CORS 로 막힌다)
 *  - 테스트는 ESM 원본을 그대로 쓴다. 번들은 원본에서 기계적으로만 만들고,
 *    번들-원본 결과가 같은지 tests/bundle.test.js 가 대조한다.
 *
 * 변환 방식(단순·결정적)
 *  - 각 모듈을 IIFE 로 감싸고, import 는 구조분해 const 로 바꾼다
 *  - 'export ' 접두어를 떼고, 내보낼 이름 목록을 return 으로 붙인다
 */
import fs from 'node:fs';
import path from 'node:path';
import { decision, readDecisions } from './lib/decisions.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const ENGINE = path.join(ROOT, 'engine');
const OUT = path.join(ROOT, 'app', 'engine.bundle.js');

const ORDER = [
  ['model', 'model.js'],
  ['scoring', 'scoring.js'],
  ['gates', 'gates.js'],
  ['stateMachine', 'state-machine.js'],
  ['portfolio', 'portfolio.js'],
  ['cycle', 'cycle.js'],
  ['filters', 'filters.js'],
  ['backtest', 'backtest.js'],
  ['engine', 'index.js'],
];

const nameToVar = Object.fromEntries(ORDER.map(([v, f]) => [`./${f}`, v]));

function transform(file) {
  const source = fs.readFileSync(path.join(ENGINE, file), 'utf8');
  const exportsFound = new Set();
  const deps = [];

  let body = source.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*'([^']+)';?/gm, (m, names, spec) => {
    const target = nameToVar[spec];
    if (!target) throw new Error(`unknown import spec in ${file}: ${spec}`);
    deps.push(`  const {${names.replace(/\s+/g, ' ')}} = ${target};`);
    return '';
  });

  body = body.replace(/^export\s+(async\s+function|function|const|let|class)\s+([A-Za-z0-9_$]+)/gm, (m, kind, name) => {
    exportsFound.add(name);
    return `${kind} ${name}`;
  });
  body = body.replace(/^export\s*\{([^}]*)\};?/gm, (m, names) => {
    names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((n) => exportsFound.add(n.split(/\s+as\s+/).pop()));
    return '';
  });
  body = body.replace(/^export\s+default\s+/gm, '');
  if (/^export\s/m.test(body)) throw new Error(`unhandled export syntax in ${file}`);

  return {
    deps,
    exportsFound: [...exportsFound],
    body: body
      .split('\n')
      .filter((line) => !line.startsWith('import '))
      .join('\n'),
  };
}

const parts = [];
for (const [varName, file] of ORDER) {
  const t = transform(file);
  parts.push(
    `/* ---- ${file} ---- */\nconst ${varName} = (() => {\n${t.deps.join('\n')}\n${t.body}\nreturn { ${t.exportsFound.join(', ')} };\n})();`,
  );
}

const bundle = `/* 자동 생성 파일 — 고치지 마세요. 원본: engine/*.js  (node tools/build-bundle.mjs) */
(function (global) {
'use strict';
${parts.join('\n\n')}
const api = {
  model,
  scoring,
  gates,
  stateMachine,
  portfolio,
  cycle,
  filters,
  backtest,
  engine,
  runModel: engine.runModel,
  applyMacroOverrides: engine.applyMacroOverrides,
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
global.MCE = api;
})(typeof window !== 'undefined' ? window : globalThis);
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, bundle);
console.log(`wrote ${path.relative(ROOT, OUT)} (${bundle.length} bytes)`);

/* ---- fixtures/*.json → app/fixtures.js (file:// 에서도 fetch 없이 읽기 위해) ---- */
const readFixture = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', name), 'utf8'));
/* 허용되지 않은 결정값이면 번들을 만들지 않는다(오타가 전략을 바꾸지 않게). */
for (const name of ['executionRule', 'stockCapRule', 'krCoreCpi']) decision(name);
const data = {
  accounts: readFixture('accounts.json'),
  decisions: readDecisions(),
  /* 29라운드 — v26 배분표(실험). 1번 탭 기본 엔진은 여전히 accounts.json 이다. */
  accountsV26: readFixture('accounts-v26.json'),
  macroUS: readFixture('macro-us.json'),
  macroKR: readFixture('macro-kr.json'),
  momentum: readFixture('momentum.json'),
  fundamental: readFixture('fundamental.json'),
  coreOptions: readFixture('core-options.json'),
  golden: readFixture('golden-excel.json'),
  meta: {
    builtAt: new Date().toISOString().slice(0, 10),
    source: 'fixtures/*.json (엑셀 3종 V3/V3.1 원본에서 tools/extract_fixtures.py 로 추출)',
  },
};
const dataOut = path.join(ROOT, 'app', 'fixtures.js');
/* 같은 내용이면 builtAt(날짜)을 유지한다 — 픽스처가 그대로인데 날짜만 바뀌어 매일 커밋되는 일을 막는다. */
try {
  const prevText = fs.readFileSync(dataOut, 'utf8');
  const head = 'window.MCF = ';
  const prev = JSON.parse(prevText.slice(prevText.indexOf(head) + head.length).trim().replace(/;$/, ''));
  const strip = (o) => {
    const c = JSON.parse(JSON.stringify(o));
    delete c.meta.builtAt;
    return JSON.stringify(c);
  };
  if (prev.meta && prev.meta.builtAt && strip(prev) === strip(data)) data.meta.builtAt = prev.meta.builtAt;
} catch {
  /* 이전 파일이 없거나 깨졌으면 오늘 날짜로 쓴다 */
}
fs.writeFileSync(
  dataOut,
  `/* 자동 생성 파일 — 고치지 마세요. 원본: fixtures/*.json (node tools/build-bundle.mjs) */\nwindow.MCF = ${JSON.stringify(data)};\n`,
);
console.log(`wrote ${path.relative(ROOT, dataOut)} (${fs.statSync(dataOut).size} bytes)`);

/* ---- data/backtest.json → app/backtest-data.js (file:// 에서도 읽기 위해) ---- */
const backtestPath = path.join(ROOT, 'data', 'backtest.json');
const backtestOut = path.join(ROOT, 'app', 'backtest-data.js');
if (fs.existsSync(backtestPath)) {
  const raw = fs.readFileSync(backtestPath, 'utf8');
  fs.writeFileSync(
    backtestOut,
    `/* 자동 생성 파일 — 고치지 마세요. 원본: data/backtest.json (node tools/build_backtest.mjs) */\nwindow.MCB = ${raw};\n`,
  );
  console.log(`wrote ${path.relative(ROOT, backtestOut)} (${fs.statSync(backtestOut).size} bytes)`);
} else {
  console.warn('data/backtest.json 없음 — app/backtest-data.js 를 만들지 않았습니다.');
}

/* ---- data/cycle.json → app/cycle-data.js (한·미 경기 사이클 카테고리) ---- */
const cyclePath = path.join(ROOT, 'data', 'cycle.json');
const cycleOut = path.join(ROOT, 'app', 'cycle-data.js');
if (fs.existsSync(cyclePath)) {
  const raw = fs.readFileSync(cyclePath, 'utf8');
  fs.writeFileSync(
    cycleOut,
    `/* 자동 생성 파일 — 고치지 마세요. 원본: data/cycle.json (node tools/build_cycle.mjs) */\nwindow.MCC = ${raw};\n`,
  );
  console.log(`wrote ${path.relative(ROOT, cycleOut)} (${fs.statSync(cycleOut).size} bytes)`);
} else {
  console.warn('data/cycle.json 없음 — app/cycle-data.js 를 만들지 않았습니다.');
}

/* ---- data/quotes.json → app/quotes-data.js (v45 3-2 D-1 — 주문표 기준가용 비수정 종가, window.MCQ) ---- */
const quotesPath = path.join(ROOT, 'data', 'quotes.json');
const quotesOut = path.join(ROOT, 'app', 'quotes-data.js');
if (fs.existsSync(quotesPath)) {
  const raw = fs.readFileSync(quotesPath, 'utf8');
  fs.writeFileSync(
    quotesOut,
    `/* 자동 생성 파일 — 고치지 마세요. 원본: data/quotes.json (node tools/build_quotes.mjs) */\nwindow.MCQ = ${raw.trim()};\n`,
  );
  console.log(`wrote ${path.relative(ROOT, quotesOut)} (${fs.statSync(quotesOut).size} bytes)`);
} else {
  console.warn('data/quotes.json 없음 — app/quotes-data.js 를 만들지 않았습니다(앱은 픽스처 기준가로 폴백).');
}

/* ---- data/market-calendars.json + data/r39-fx.json(핵심) → app/ref-data.js (v45 3-2 — window.MCR) ---- */
const refOut = path.join(ROOT, 'app', 'ref-data.js');
{
  const calPath = path.join(ROOT, 'data', 'market-calendars.json');
  const fxPath = path.join(ROOT, 'data', 'r39-fx.json');
  const marketCalendars = fs.existsSync(calPath) ? JSON.parse(fs.readFileSync(calPath, 'utf8')) : null;
  let r39fx = null;
  if (fs.existsSync(fxPath)) {
    const fx = JSON.parse(fs.readFileSync(fxPath, 'utf8'));
    /* 전체 489KB 중 앱이 쓰는 핵심만 넣는다(39R 환노출 결정 U0·기간·티커). */
    r39fx = {
      round: fx.round ?? null,
      track: fx.track ?? null,
      title: fx.title ?? null,
      builtAt: fx.builtAt ?? null,
      decision: (fx.judgment && fx.judgment.decision) || null,
      u0Gates: (fx.judgment && fx.judgment.u0Gates) || null,
      basis: (fx.judgment && fx.judgment.basis) || null,
      windows: (fx.conditions && fx.conditions.windows) || null,
      tickers: (fx.conditions && fx.conditions.tickers) || null,
    };
  }
  if (marketCalendars || r39fx) {
    const payload = { marketCalendars, r39fx };
    fs.writeFileSync(
      refOut,
      `/* 자동 생성 파일 — 고치지 마세요. 원본: data/market-calendars.json · data/r39-fx.json (node tools/build-bundle.mjs) */\nwindow.MCR = ${JSON.stringify(payload)};\n`,
    );
    console.log(`wrote ${path.relative(ROOT, refOut)} (${fs.statSync(refOut).size} bytes)`);
  } else {
    console.warn('market-calendars.json · r39-fx.json 모두 없음 — app/ref-data.js 를 만들지 않았습니다.');
  }
}
