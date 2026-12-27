/**
 * tests/data-refresh-guard.mjs — 매일 자동 수집(update-data.yml)으로 정상 갱신되는 데이터 파일의 무결성 검사.
 *
 * 배경(2026-12-18):
 *  - `.github/workflows/update-data.yml` 은 매 실행마다 새 종가·발표치로
 *    `data/backtest.json`·`data/cycle.json`·`app/backtest-data.js`·`app/cycle-data.js`·
 *    (한국 지표가 바뀌면) `app/fixtures.js` 를 다시 만든다.
 *  - v36~v39 고정 테스트가 이 파일들을 '과거 고정 SHA-256'과 비교해 두어, 자동 수집이 실제로 돌면
 *    테스트가 실패해 커밋이 막혔다(run 50255870432: V36-13·V36P02-7·V36P03-9·V38-9).
 *
 * 완화 규칙(이 목록의 파일에만 적용):
 *   (a) 기준선 스냅숏 해시와 그대로 같거나(변하지 않음), 또는
 *   (b) 기준선 시각 이후에 새로 만든 파일(meta.builtAt >= baseline)이고 구조 무결성 검사를 통과.
 *  - `app/*-data.js` 는 원본 JSON(`data/*.json`)과 본문이 정확히 같은지까지 확인한다.
 *  - `app/fixtures.js` 는 `fixtures/*.json` 8종을 그대로 담고 있는지 확인한다.
 *  - builtAt 이 날짜만 있는 경우(YYYY-MM-DD)는 날짜 단위로 비교한다.
 *
 * 이 모듈이 다루지 않는 파일(동결 원장 `data/r36-shadow-log.json`·`data/r39-kr-c1-shadow-log.json`,
 * 계약 `data/data-contract-1b.json`, 달력 `data/market-calendars.json`, `app/app.js`·`app/index.html` 등
 * 앱 코드, `audit/v36~v39` 감사 산출물)은 기존처럼 엄격한 SHA-256 일치 검증을 그대로 유지한다.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/** 매일 자동 수집으로 정상 갱신될 수 있는 파일 목록(이 목록에만 완화 규칙을 적용한다). */
export const REFRESHABLE_FILES = Object.freeze([
  'data/backtest.json',
  'data/cycle.json',
  'app/backtest-data.js',
  'app/cycle-data.js',
  'app/fixtures.js',
  /* v45 3-2 — 매일 자동 수집이 다시 만드는 새 번들(비수정 종가 · 거래소 달력+39R 결정). */
  'app/quotes-data.js',
  'app/ref-data.js',
  /* v46 3-3 — 기존 로그 파일만 읽어 만든 SLA 읽기 전용 요약 번들(새 로그·새 기록 없음). */
  'app/sla-data.js',
]);

/** app/quotes-data.js(window.MCQ) 구조 검사 — data/quotes.json 과 같은 모양. */
export function checkQuotesPayload(q) {
  const e = [];
  if (!q || typeof q !== 'object') return ['객체가 아니다'];
  if (q.kind !== 'unadjusted-close-quotes') e.push('kind 손상');
  if (q.schemaVersion !== 1) e.push('schemaVersion 1 아님');
  if (typeof q.asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(q.asOf)) e.push('asOf 손상');
  if (!q.builtAt || !Number.isFinite(Date.parse(q.builtAt))) e.push('builtAt 손상');
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const a = q.accounts?.[id];
    if (!a) { e.push(`accounts.${id} 없음`); continue; }
    if (!['XNYS', 'XKRX', 'us', 'kr'].includes(a.market)) e.push(`${id}.market 손상`);
    if (!['USD', 'KRW'].includes(a.currency)) e.push(`${id}.currency 손상`);
    if (typeof a.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(a.date)) e.push(`${id}.date 손상`);
    const prices = a.prices || {};
    const keys = Object.keys(prices);
    if (!keys.length) e.push(`${id}.prices 비었음`);
    for (const k of keys) if (!(Number.isFinite(prices[k]) && prices[k] > 0)) { e.push(`${id}.prices.${k} 값 이상`); break; }
    if (id === 'us-direct') {
      const ct = a.coreTickers || {};
      for (const t of ['VOO', 'VTI']) if (!(Number.isFinite(ct[t]) && ct[t] > 0)) e.push(`us-direct.coreTickers.${t} 이상`);
    }
  }
  return e;
}

/** app/ref-data.js(window.MCR) 구조 검사 — 원본 JSON(market-calendars·r39-fx)과 같은 달력·결정을 담고 있는지. */
export function checkRefPayload(root, ref) {
  const e = [];
  if (!ref || typeof ref !== 'object') return ['객체가 아니다'];
  const calPath = path.join(root, 'data', 'market-calendars.json');
  if (!fs.existsSync(calPath)) e.push('data/market-calendars.json 없음');
  else if (JSON.stringify(ref.marketCalendars) !== JSON.stringify(JSON.parse(fs.readFileSync(calPath, 'utf8')))) e.push('marketCalendars 가 data/market-calendars.json 과 다르다');
  const fx = ref.r39fx;
  if (!fx || typeof fx !== 'object') e.push('r39fx 없음');
  else {
    if (!fx.decision || typeof fx.decision.pick !== 'string') e.push('r39fx.decision.pick 손상');
    if (!fx.builtAt || !Number.isFinite(Date.parse(fx.builtAt))) e.push('r39fx.builtAt 손상');
  }
  const ex = ref.marketCalendars?.exchanges;
  for (const k of ['XNYS', 'XKRX']) {
    if (!ex?.[k]?.years || !Object.keys(ex[k].years).length) e.push(`달력 ${k} 없음`);
  }
  return e;
}

/** app/sla-data.js(window.MCS) 구조 검사 — v46 3-3 판정 이력 · 운영 무결성(SLA) 읽기 전용 요약 번들. */
export function checkSlaPayload(s) {
  const e = [];
  if (!s || typeof s !== 'object') return ['객체가 아니다'];
  if (s.kind !== 'sla-view/v1') e.push('kind 손상');
  if (!Number.isFinite(Date.parse(s.generatedAt))) e.push('generatedAt 없음/형식 오류');
  if (!s.sample || s.sample.maskMonths !== 12) e.push('sample.maskMonths 12 아님');
  if (!s.sample?.gate || s.sample.gate.interimMonths !== 36 || s.sample.gate.maxMonths !== 60) e.push('승격 게이트 36/60 손상');
  if (!Array.isArray(s.sample?.ledgers) || s.sample.ledgers.length < 2) e.push('전진 섀도우 원장 2개 아님');
  if (!s.hash || !['match', 'mismatch', 'pending', 'none'].includes(s.hash.status)) e.push('hash.status 손상');
  if (!s.anchors?.XNYS?.lastSession || !s.anchors?.XKRX?.lastSession) e.push('시장별 앵커 없음');
  if (!s.engine || typeof s.engine !== 'object') e.push('engine 메타 없음');
  /* 수익률·성과 숫자 키(CAGR·XIRR·MDD)는 번들에 담지 않는다 — 12개월 미만 완전 마스킹을 구조로 보장. */
  const text = JSON.stringify(s);
  for (const k of ['"cagr"', '"xirr"', '"mdd"']) if (text.includes(k)) e.push(`성과 숫자 키 ${k} 포함`);
  return e;
}

const REFRESHABLE_SET = new Set(REFRESHABLE_FILES);
export const isRefreshable = (rel) => REFRESHABLE_SET.has(rel);

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** 저장소 루트 기준 파일 SHA-256. */
export function sha256Rel(root, rel) {
  return sha256(fs.readFileSync(path.join(root, rel)));
}

/** git 커밋 시각(ISO 8601, 커밋 작성자 시간대 포함). */
export function gitCommitDate(root, rev) {
  return execFileSync('git', ['show', '-s', '--format=%cI', rev], { cwd: root, encoding: 'utf8' }).trim();
}

/** git 커밋 `rev` 에 저장된 파일 `rel` 의 SHA-256(없으면 null). v36 P0-2/P0-3 의 기준 커밋 diff 검사용. */
export function gitBlobSha256(root, rev, rel) {
  try {
    const buf = execFileSync('git', ['show', `${rev}:${rel}`], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 128 * 1024 * 1024,
    });
    return sha256(buf);
  } catch {
    return null;
  }
}

/** `window.XXX = <json>;` 형태의 앱 데이터 스크립트에서 본문 텍스트와 JSON 을 꺼낸다. */
function readClientScript(root, rel, globalName) {
  const text = fs.readFileSync(path.join(root, rel), 'utf8');
  const marker = `window.${globalName} = `;
  const at = text.indexOf(marker);
  if (at < 0) return { body: null, json: null, error: `${rel}: '${marker}' 머리말이 없다` };
  const tail = text.slice(at + marker.length).trim();
  if (!tail.endsWith(';')) return { body: null, json: null, error: `${rel}: 끝이 ';' 가 아니다` };
  const body = tail.slice(0, -1);
  try {
    return { body, json: JSON.parse(body), error: null };
  } catch (err) {
    return { body, json: null, error: `${rel}: JSON 파싱 실패 — ${err.message}` };
  }
}

const SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);

/** data/backtest.json 구조 검사(기존 tests/backtest.test.js 의 '구조만' 검사와 같은 기준). */
export function checkBacktestPayload(bt) {
  const e = [];
  if (!bt || typeof bt !== 'object') return ['객체가 아니다'];
  if (!bt.meta || !Number.isFinite(Date.parse(bt.meta.builtAt))) e.push('meta.builtAt 없음/형식 오류');
  if (typeof bt.meta?.disclaimer !== 'string' || !bt.meta.disclaimer.includes('모의실험')) e.push('meta.disclaimer 손상');
  if (!Array.isArray(bt.meta?.limitations) || bt.meta.limitations.length < 4) e.push('meta.limitations 손상');
  for (const id of ['us-direct', 'us-isa', 'kospi-isa']) {
    const a = bt.accounts?.[id];
    if (!a) { e.push(`accounts.${id} 없음`); continue; }
    if (!Array.isArray(a.dates) || a.dates.length <= 1000) { e.push(`${id}.dates 손상`); continue; }
    if (a.dates[0] !== a.start || a.dates[a.dates.length - 1] !== a.end) e.push(`${id} start/end 불일치`);
    for (let i = 1; i < a.dates.length; i += 1) {
      if (!(a.dates[i] > a.dates[i - 1])) { e.push(`${id}.dates 순서 손상`); break; }
    }
    if (!Array.isArray(a.keys) || a.keys.length === 0) { e.push(`${id}.keys 손상`); continue; }
    for (const k of a.keys) {
      const arr = a.prices?.[k];
      if (!Array.isArray(arr) || arr.length !== a.dates.length) { e.push(`${id}/${k} prices 길이 불일치`); break; }
      if (!arr.every((v) => Number.isFinite(v) && v > 0)) { e.push(`${id}/${k} 가격 값 이상`); break; }
    }
    if (!a.indexKey || !Array.isArray(a.prices?.[a.indexKey])) e.push(`${id} indexKey 손상`);
  }
  if (!Array.isArray(bt.macro?.months) || bt.macro.months.length <= 200) e.push('macro.months 손상');
  if (!bt.macro?.seasons || typeof bt.macro.seasons !== 'object' || Object.keys(bt.macro.seasons).length <= 200) e.push('macro.seasons 손상');
  return e;
}

/** data/cycle.json 구조 검사(기존 tests/cycle.test.js '구조와 최신성' 검사의 핵심 항목). */
export function checkCyclePayload(cy) {
  const e = [];
  if (!cy || typeof cy !== 'object') return ['객체가 아니다'];
  if (!cy.meta || !Number.isFinite(Date.parse(cy.meta.builtAt))) e.push('meta.builtAt 없음/형식 오류');
  if (typeof cy.meta?.model !== 'string' || !cy.meta.model.includes('15라운드')) e.push('meta.model 손상');
  if (cy.meta?.params?.exportAnomalyPct !== 40) e.push('meta.params.exportAnomalyPct 손상');
  if (!cy.us || !cy.us.current || !Array.isArray(cy.us.rows) || cy.us.rows.length < 24) e.push('us 구조 손상');
  if (!SEASONS.has(cy.us?.current?.season)) e.push('us.current.season 손상');
  if (cy.us?.current?.g == null || cy.us?.current?.i == null) e.push('us.current g/i 결손');
  if (!Number.isFinite(cy.us?.phase?.angleDeg)) e.push('us.phase 손상');
  if (!cy.us?.current?.refMonths?.dfii5) e.push('us.current.refMonths 손상');
  if (!Array.isArray(cy.guide?.autumn?.rows) || cy.guide.autumn.rows.length !== 4) e.push('guide.autumn 손상');
  if (!Array.isArray(cy.guide?.winter?.rows) || cy.guide.winter.rows.length !== 4) e.push('guide.winter 손상');
  if (!cy.kr || !cy.kr.current || !cy.kr.current.parts) e.push('kr 구조 손상');
  else {
    for (const k of ['leading', 'baseRate', 'pi3']) {
      if (cy.kr.current.parts[k] == null) e.push(`kr.current.parts.${k} 결손`);
    }
  }
  if (cy.v26 && (cy.v26.mode !== 'shadow-only' || cy.v26.appliedToTrading !== false)) e.push('v26 섀도우 계약 손상');
  return e;
}

const FIXTURE_EMBEDS = [
  ['accounts', 'accounts.json'],
  ['accountsV26', 'accounts-v26.json'],
  ['macroUS', 'macro-us.json'],
  ['macroKR', 'macro-kr.json'],
  ['momentum', 'momentum.json'],
  ['fundamental', 'fundamental.json'],
  ['coreOptions', 'core-options.json'],
  ['golden', 'golden-excel.json'],
];

/** app/fixtures.js 구조·원본 대조 검사. */
export function checkFixturesPayload(root, payload) {
  const e = [];
  if (!payload || typeof payload !== 'object') return ['객체가 아니다'];
  if (!payload.meta || typeof payload.meta.builtAt !== 'string' || payload.meta.builtAt.length < 10) e.push('meta.builtAt 손상');
  for (const [key, file] of FIXTURE_EMBEDS) {
    if (!payload[key]) { e.push(`fixtures.js 에 ${key} 없음`); continue; }
    const abs = path.join(root, 'fixtures', file);
    if (!fs.existsSync(abs)) { e.push(`fixtures/${file} 없음`); continue; }
    const src = JSON.parse(fs.readFileSync(abs, 'utf8'));
    if (JSON.stringify(payload[key]) !== JSON.stringify(src)) e.push(`fixtures.js 의 ${key} 가 fixtures/${file} 와 다르다`);
  }
  for (const [market, key] of [['us', 'macroUS'], ['kr', 'macroKR']]) {
    const ind = payload[key]?.indicators;
    if (!Array.isArray(ind) || ind.length !== 10) e.push(`${key}.indicators 10개 아님`);
    else if (payload[key].weightTotal !== 100) e.push(`${key}.weightTotal 100 아님`);
    void market;
  }
  if (!Array.isArray(payload.accounts?.accounts) || payload.accounts.accounts.length !== 3) e.push('accounts 3계좌 아님');
  return e;
}

/** builtAt >= baseline. 날짜만(YYYY-MM-DD) 있으면 날짜 단위로 비교한다. */
export function builtAtAtOrAfter(builtAt, baselineAt) {
  if (!builtAt || !baselineAt) return false;
  const b = String(builtAt);
  const base = String(baselineAt);
  if (!/T/.test(b)) return b.slice(0, 10) >= base.slice(0, 10);
  const bm = Date.parse(b);
  const baseM = Date.parse(base);
  return Number.isFinite(bm) && Number.isFinite(baseM) && bm >= baseM;
}

/**
 * 자동 갱신 파일 1개 검사.
 * @param {string} root 저장소 루트
 * @param {string} rel REFRESHABLE_FILES 중 하나
 * @param {{baselineHash?: string|null, baselineAt?: string|null}} opts
 *        baselineHash: 고정 해시 스냅숏(같으면 그대로 통과)
 *        baselineAt: 기준선 시각(다르면 builtAt >= 이 시각이어야 통과)
 * @returns {{ok:boolean, mode?:string, sha256?:string, builtAt?:string|null, reason?:string}}
 */
export function checkRefreshable(root, rel, opts = {}) {
  const { baselineHash = null, baselineAt = null } = opts;
  if (!isRefreshable(rel)) return { ok: false, reason: `${rel} 은 자동 갱신 완화 대상이 아니다` };
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return { ok: false, reason: `${rel} 파일 없음` };

  const hash = sha256(fs.readFileSync(abs));
  let errors = [];
  let builtAt = null;

  if (rel === 'data/backtest.json') {
    let obj;
    try { obj = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (err) { return { ok: false, reason: `${rel} JSON 파싱 실패: ${err.message}` }; }
    builtAt = obj?.meta?.builtAt ?? null;
    errors = checkBacktestPayload(obj);
  } else if (rel === 'data/cycle.json') {
    let obj;
    try { obj = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (err) { return { ok: false, reason: `${rel} JSON 파싱 실패: ${err.message}` }; }
    builtAt = obj?.meta?.builtAt ?? null;
    errors = checkCyclePayload(obj);
  } else if (rel === 'app/backtest-data.js') {
    const s = readClientScript(root, rel, 'MCB');
    if (s.error) return { ok: false, reason: s.error };
    builtAt = s.json?.meta?.builtAt ?? null;
    errors = checkBacktestPayload(s.json);
    const srcPath = path.join(root, 'data/backtest.json');
    if (!fs.existsSync(srcPath)) errors.push('data/backtest.json 없음');
    else if (s.body.trim() !== fs.readFileSync(srcPath, 'utf8').trim()) errors.push('본문이 data/backtest.json 과 다르다');
  } else if (rel === 'app/cycle-data.js') {
    const s = readClientScript(root, rel, 'MCC');
    if (s.error) return { ok: false, reason: s.error };
    builtAt = s.json?.meta?.builtAt ?? null;
    errors = checkCyclePayload(s.json);
    const srcPath = path.join(root, 'data/cycle.json');
    if (!fs.existsSync(srcPath)) errors.push('data/cycle.json 없음');
    else if (s.body.trim() !== fs.readFileSync(srcPath, 'utf8').trim()) errors.push('본문이 data/cycle.json 과 다르다');
  } else if (rel === 'app/fixtures.js') {
    const s = readClientScript(root, rel, 'MCF');
    if (s.error) return { ok: false, reason: s.error };
    builtAt = s.json?.meta?.builtAt ?? null;
    errors = checkFixturesPayload(root, s.json);
  } else if (rel === 'app/quotes-data.js') {
    const s = readClientScript(root, rel, 'MCQ');
    if (s.error) return { ok: false, reason: s.error };
    builtAt = s.json?.builtAt ?? s.json?.asOf ?? null;
    errors = checkQuotesPayload(s.json);
    const srcPath = path.join(root, 'data', 'quotes.json');
    if (!fs.existsSync(srcPath)) errors.push('data/quotes.json 없음');
    else if (s.body.trim() !== fs.readFileSync(srcPath, 'utf8').trim()) errors.push('본문이 data/quotes.json 과 다르다');
  } else if (rel === 'app/ref-data.js') {
    const s = readClientScript(root, rel, 'MCR');
    if (s.error) return { ok: false, reason: s.error };
    builtAt = s.json?.marketCalendars?.updatedAt ?? s.json?.r39fx?.builtAt ?? null;
    errors = checkRefPayload(root, s.json);
  } else if (rel === 'app/sla-data.js') {
    const s = readClientScript(root, rel, 'MCS');
    if (s.error) return { ok: false, reason: s.error };
    builtAt = s.json?.generatedAt ?? null;
    errors = checkSlaPayload(s.json);
  }

  if (errors.length) return { ok: false, sha256: hash, builtAt, reason: `구조 무결성 실패 — ${errors.join(' / ')}` };

  if (baselineHash && hash === baselineHash) return { ok: true, mode: 'baseline', sha256: hash, builtAt };
  if (baselineAt && builtAtAtOrAfter(builtAt, baselineAt)) return { ok: true, mode: 'refreshed', sha256: hash, builtAt };

  return {
    ok: false,
    sha256: hash,
    builtAt,
    reason: baselineHash
      ? `기준선 해시(${baselineHash.slice(0, 12)}…)와 다르고 builtAt(${builtAt})이 기준선 시각(${baselineAt})보다 이전이다`
      : `builtAt(${builtAt})이 기준선 시각(${baselineAt})보다 이전이다`,
  };
}
