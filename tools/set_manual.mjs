#!/usr/bin/env node
/**
 * tools/set_manual.mjs — 손으로 넣는 지표 4개(미국 ISM 3종 · 한국 수출)를 한 줄로 갱신한다 (2026-12-28)
 *
 *  node tools/set_manual.mjs us-1=48.9 us-2=47 --month=2026-12 --released=2027-01-05 --next=2027-02-01 --source=https://…
 *    --dry-run  결과만 보여 주고 파일은 쓰지 않는다
 *    --note="…" 근거 한 줄(없으면 숫자로 만든다)
 *
 *  하는 일: 세 값 밀기(현재 → 전월 → 2개월 전), 날짜, 증감, 엑셀 점수행 재계산, 번들 재생성.
 *  예전에는 점수행을 따로 계산해 붙여야 했다. 빠뜨리면 시험이 실패하고 자료 수집까지 멈춘다.
 *  같은 달을 다시 넣으면 정정으로 보고 현재 값만 바꾼다. 커밋·푸시는 하지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { legacyRegimeTable } from '../engine/scoring.js';
import { toJsonText } from './build_manual_kr.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
export const FILES = { us: 'fixtures/macro-us.json', kr: 'fixtures/macro-kr.json' };
/** 허용 범위 — 소수점이나 부호를 잘못 넣은 것을 걸러 내려고 넉넉하게 잡았다. */
export const MANUAL = {
  'us-1': { min: 25, max: 75 },
  'us-2': { min: 20, max: 80 },
  'us-3': { min: 25, max: 75 },
  'kr-4': { min: -60, max: 200 },
};
const REGIMES = ['winter', 'spring', 'summer', 'autumn'];
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const monthEnd = (mk) => new Date(Date.UTC(+mk.slice(0, 4), +mk.slice(5, 7), 0)).toISOString().slice(0, 10);
const nextMonth = (mk) => new Date(Date.UTC(+mk.slice(0, 4), +mk.slice(5, 7), 1)).toISOString().slice(0, 7);
const round = (v) => Math.round(v * 100) / 100;

/** 순수 함수 — data 는 { us, kr } 이고 바꾼 사본과 한 줄 요약을 돌려준다. 잘못된 입력이면 멈춘다. */
export function applyManual(data, values, { month, released, next = null, source = null, note = null, today }) {
  const ids = Object.keys(values);
  if (!ids.length) throw new Error('바꿀 지표가 없다. 예: us-1=48.9');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')) throw new Error('--month=YYYY-MM (자료가 가리키는 달)이 필요하다');
  if (!isDay(released)) throw new Error('--released=YYYY-MM-DD (발표일)이 필요하다');
  const obsDate = monthEnd(month);
  if (released <= obsDate) throw new Error(`발표일 ${released} 이 ${month} 이 끝나기 전이다`);
  if (released > today) throw new Error(`발표일 ${released} 이 아직 오지 않았다(오늘 ${today})`);
  if (next != null && (!isDay(next) || next <= released)) throw new Error(`--next=${next} 는 발표일보다 뒤여야 한다`);
  if (source != null && !/^https?:\/\//.test(source)) throw new Error('--source 는 http 로 시작하는 주소여야 한다');
  const out = structuredClone(data);
  const lines = [];
  for (const id of ids) {
    const lim = MANUAL[id];
    if (!lim) throw new Error(`${id} 는 손으로 넣는 지표가 아니다(${Object.keys(MANUAL).join(' · ')})`);
    const v = values[id];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${id} 값이 숫자가 아니다`);
    if (v < lim.min || v > lim.max) throw new Error(`${id} 값 ${v} 이 있을 법한 범위(${lim.min}~${lim.max})를 벗어난다`);
    const ind = out[id.slice(0, 2)].indicators.find((i) => i.id === id);
    const had = ind.obsDate.slice(0, 7);
    const fixing = month === had;
    if (!fixing && month !== nextMonth(had)) throw new Error(`${id} 는 지금 ${had} 까지 들어 있다. ${nextMonth(had)} 부터 차례로 넣는다`);
    if (!fixing && !source) throw new Error('--source=발표 자료 주소 가 필요하다');
    if (!fixing) Object.assign(ind, { prior2: ind.prior, prior: ind.current });
    Object.assign(ind, { current: v, change: round(v - ind.prior), obsDate, releaseDate: released, nextRelease: next ?? (fixing ? ind.nextRelease : null), stale: 'FRESH' });
    if (source) ind.source = source;
    ind.note = note ?? `${month} ${ind.label} ${v} (전월 ${ind.prior}, 증감 ${ind.change > 0 ? '+' : ''}${ind.change}). ${released} 발표.`;
    lines.push(`${id} ${ind.label}: ${ind.prior2} → ${ind.prior} → ${v} (${month}${fixing ? ' 정정' : ''}, 발표 ${released}, 다음 ${ind.nextRelease ?? '미정'})`);
  }
  const touched = [...new Set(ids.map((id) => id.slice(0, 2)))];
  for (const mk of touched) {
    const table = legacyRegimeTable(mk, out[mk].indicators);
    out[mk].indicators.forEach((ind, n) => {
      if (!ind.excelScoreRows) return;
      for (const r of REGIMES) {
        ind.excelScoreRows[r] = [table.rows[n].current[r]];
        ind.excelScoreRows[`prior${r[0].toUpperCase()}${r.slice(1)}`] = [table.rows[n].prior[r]];
      }
    });
  }
  if (touched.includes('us')) {
    const ism = ['us-1', 'us-2', 'us-3'].map((id) => out.us.indicators.find((i) => i.id === id)).map((i) => `${i.label} ${i.current}(${i.obsDate.slice(0, 7)})`).join(' · ');
    out.us.snapshot.collectedAt = today;
    out.us.snapshot.note = `${out.us.snapshot.note.replace(/\s*ISM 3종.*$/s, '')} ISM 3종 마지막 갱신 ${today}: ${ism}.`;
  }
  return { data: out, touched, lines };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const opt = {};
  const values = {};
  for (const a of process.argv.slice(2)) {
    const flag = /^--([a-z-]+)(?:=(.*))?$/s.exec(a);
    const pair = /^([a-z]{2}-\d+)=(.+)$/.exec(a);
    if (flag) opt[flag[1]] = flag[2] ?? true;
    else if (pair) values[pair[1]] = Number(pair[2]);
    else { console.error(`모르는 인자: ${a}`); process.exit(2); }
  }
  try {
    const data = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'))]));
    const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10); /* 한국 날짜 */
    const r = applyManual(data, values, { ...opt, today });
    for (const l of r.lines) console.log(l);
    if (opt['dry-run']) { console.log('--dry-run — 파일을 쓰지 않았습니다.'); process.exit(0); }
    for (const k of r.touched) fs.writeFileSync(path.join(ROOT, FILES[k]), toJsonText(r.data[k]));
    const b = spawnSync(process.execPath, [path.join(ROOT, 'tools/build-bundle.mjs')], { cwd: ROOT, encoding: 'utf8' });
    if (b.status !== 0) throw new Error(`번들을 만들지 못했다: ${b.stderr.trim().split('\n').at(-1)}`);
    console.log(`바꾼 파일: ${r.touched.map((k) => FILES[k]).join(' · ')} · app/fixtures.js. npm test 로 확인한 뒤 커밋하세요.`);
  } catch (e) {
    console.error(`넣지 않았습니다 — ${e.message}`);
    process.exit(1);
  }
}
