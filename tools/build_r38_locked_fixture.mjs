#!/usr/bin/env node
/**
 * tools/build_r38_locked_fixture.mjs — 38R 불변 픽스처 생성(39R 합의 A·B항 후속).
 *
 * data/r38-kr.json 의 핵심 판정 필드와, 38R 이 계산에 쓴 원천 스냅숏
 * (data/backtest.json, builtAt 2026-12-16T10:36:50.484Z)의 kospi-isa 계열을
 * `data/r38-kr-locked-fixture.json` 하나로 떼어 둔다.
 *
 * 왜: data/backtest.json 은 update-data 워크플로가 매일 새로 만드는 라이브 파일이라
 * 영구 고정할 수 없다(합의 B⑤ — 전체 파일 영구 고정 금지). 대신 38R 판정의 근거는
 * 이 불변 픽스처에 영구 잠그고, 라이브 파일은 지정 워크플로 갱신만 허용한다.
 *
 * 이 스크립트는 원천 스냅숏이 기록된 해시와 같은지 확인한 뒤에만 픽스처를 쓴다.
 * 사용:
 *   node tools/build_r38_locked_fixture.mjs           # 생성/갱신
 *   node tools/build_r38_locked_fixture.mjs --check   # 기존 픽스처와 같은지 확인(쓰지 않음)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const R38_PATH = path.join(ROOT, 'data', 'r38-kr.json');
const BT_PATH = path.join(ROOT, 'data', 'backtest.json');
const OUT_PATH = path.join(ROOT, 'data', 'r38-kr-locked-fixture.json');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

const METRIC_KEEP = [
  'start', 'end', 'months', 'cagr', 'cagrRaw', 'xirr', 'value', 'contributed',
  'mdd', 'mddPeak', 'mddTrough', 'recoveryMonths', 'calmar', 'calmarRaw',
  'sharpe', 'sortino', 'upi', 'volatility', 'worst3y', 'worst5y', 'underwater',
  'lossVsContrib', 'turnover', 'trades', 'cycleCapMonths',
];

function compactResults(results) {
  const out = {};
  for (const rk of Object.keys(results)) {
    out[rk] = {};
    for (const [w, ws] of Object.entries(results[rk])) {
      out[rk][w] = {};
      for (const [s, byCost] of Object.entries(ws)) {
        out[rk][w][s] = {};
        for (const [cost, m] of Object.entries(byCost)) {
          const pick = {};
          for (const k of METRIC_KEEP) if (k in m) pick[k] = m[k];
          out[rk][w][s][cost] = pick;
        }
      }
    }
  }
  return out;
}

function build() {
  const r38Raw = fs.readFileSync(R38_PATH, 'utf8');
  const r38 = JSON.parse(r38Raw);
  const btRaw = fs.readFileSync(BT_PATH);
  const bt = JSON.parse(btRaw.toString('utf8'));
  const btSha = sha256(btRaw);
  const ds = r38.conditions.dataSource;

  if (btSha !== ds.sha256) {
    throw new Error(`원천 data/backtest.json 해시가 38R 기록과 다릅니다(현재 ${btSha}, 기록 ${ds.sha256}). 라이브가 갱신된 뒤에는 이 픽스처를 다시 만들지 않습니다 — 원본 스냅숏을 복원하거나 기존 픽스처를 그대로 두세요.`);
  }
  if (bt.meta?.builtAt !== ds.builtAt) {
    throw new Error(`data/backtest.json builtAt 이 38R 기록(${ds.builtAt})과 다릅니다(현재 ${bt.meta?.builtAt}).`);
  }
  const acc = bt.accounts['kospi-isa'];
  const dates = acc.dates;
  const prices = {};
  for (const k of acc.keys) prices[k] = acc.prices[k];
  const fx = acc.fx ?? null;
  const seasons = bt.macro?.seasons ?? {};

  const datesSha256 = sha256(JSON.stringify(dates));
  const seriesSha256 = {};
  for (const k of acc.keys) seriesSha256[k] = sha256(JSON.stringify(prices[k]));
  const snapshotCore = { dates, prices, fx, seasons };
  const snapshotSha256 = sha256(JSON.stringify(snapshotCore));

  const fixture = {
    kind: 'r38-kr-locked-fixture',
    version: 1,
    note: '38R 핵심 판정 필드와 원천 스냅숏의 영구 잠금 픽스처(39R 합의 A·B항 후속, 2026-12-17). data/backtest.json 전체는 고정하지 않는다 — 이 파일만 영구 불변이다.',
    createdAt: '2026-12-17T00:00:00.000Z',
    round: '38R',
    sourceFile: 'data/r38-kr.json',
    r38BuiltAt: r38.builtAt,
    preregistration: r38.preregistration,
    operationalStatus: {
      label: '전진 검증 대상 · 실전 적용 미승인 · 실전 교체 미승인',
      performance: '검증 개시 전 — 성과 판정 불가',
      note: '사전 등록 등급표 문구(승격 후보(위험 한도 충족))는 변경하지 않고 운용 상태만 병기한다(39R 합의 A항).',
    },
    sourceSnapshot: {
      file: 'data/backtest.json',
      builtAt: ds.builtAt,
      sha256: ds.sha256,
      account: 'kospi-isa',
      keys: [...acc.keys],
      range: { start: dates[0], end: dates[dates.length - 1], tradingDays: dates.length },
      datesSha256,
      seriesSha256,
      snapshotSha256,
      snapshotNote: 'snapshotSha256 = SHA-256(JSON.stringify({dates, prices, fx, seasons})). dates·prices·fx·seasons 를 그대로 담아 38R 이 본 원천을 재현할 수 있게 한다.',
      accountRules: {
        id: acc.id,
        name: acc.name,
        currency: acc.currency,
        market: acc.market,
        keys: [...acc.keys],
        roles: acc.roles,
        targetsBySeason: acc.targetsBySeason,
        lotSize: acc.lotSize,
        costBps: acc.costBps,
        taxRate: acc.taxRate,
        annualCap: acc.annualCap,
        start: acc.start,
        end: acc.end,
      },
      dates,
      prices,
      fx,
      seasons,
    },
    verdictFields: {
      conditions: r38.conditions,
      parity: r38.parity,
      r37VsR38: r38.r37VsR38,
      alpha: {
        learn: r38.alpha.learn,
        picked: r38.alpha.picked,
        curve: r38.alpha.curve,
      },
      matchBench: r38.matchBench,
      gates: r38.gates,
      diagnostics: {
        hashes: r38.diagnostics.hashes,
        axis: r38.diagnostics.axis,
        nulls: r38.diagnostics.nulls,
        jumpCheck: r38.diagnostics.jumpCheck,
      },
      trVerify: {
        verdict: r38.trVerify.verdict,
        rule: r38.trVerify.rule,
        correctionVsR37: r38.trVerify.correctionVsR37,
      },
      results: compactResults(r38.results),
      bItems: {
        b4: r38.bItems.b4,
        b7: r38.bItems.b7,
      },
    },
    r38FileSha256: sha256(r38Raw),
    lockRule: '이 파일의 SHA-256 은 tests/round38.test.js 에 상수로 영구 고정된다. 어떤 필드도 결과를 본 뒤 바꾸지 않는다. 라이브 갱신분은 data/live-update-log.json 에만 기록한다.',
  };
  return fixture;
}

const fixture = build();
const text = `${JSON.stringify(fixture, null, 1)}\n`;
const check = process.argv.includes('--check');
if (check) {
  if (!fs.existsSync(OUT_PATH)) {
    console.error('픽스처 없음:', path.relative(ROOT, OUT_PATH));
    process.exit(1);
  }
  const cur = fs.readFileSync(OUT_PATH, 'utf8');
  if (cur !== text) {
    console.error('픽스처가 현재 생성 결과와 다릅니다(불변이어야 함).');
    process.exit(1);
  }
  console.log('픽스처 일치 · SHA-256', sha256(text));
} else {
  fs.writeFileSync(OUT_PATH, text);
  console.log('생성:', path.relative(ROOT, OUT_PATH), '·', text.length, 'bytes · SHA-256', sha256(text));
}
