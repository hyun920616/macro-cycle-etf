#!/usr/bin/env node
/**
 * tools/rebuild_cycle_seasons.mjs — data/cycle.json 의 국면(season)만 새 계약으로 다시 잡는다.
 *
 * 왜 필요한가
 *  - 40R 합의 B-1 ⑤·⑥(P0-2·P0-3)은 `confirmSeasons` 의 확정 계약을 바꾼다(유효·강한 2개월 연속만 확정,
 *    선행 단독은 제한적 참고). `data/cycle.json` 의 행에는 판정에 필요한 입력(g·i·pivot·nfci·
 *    inflationConflict·exportAxisExcluded)이 이미 다 들어 있으므로, **원천을 다시 받지 않고**
 *    저장된 입력에 같은 규칙을 다시 적용해 산출물만 맞춘다(계산·데이터 수집 없음).
 *  - 새로 수집하지 않으므로 관측값·기준월·경보는 그대로이고, 바뀌는 것은 계절/후보/상태와
 *    그에서 파생되는 요약(current·phase·recent)뿐이다.
 *
 * 사용: node tools/rebuild_cycle_seasons.mjs [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifySides, confirmSeasons, summarize, phasePoint } from '../engine/cycle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CYCLE_PATH = path.join(ROOT, 'data', 'cycle.json');
const dry = process.argv.includes('--dry-run');

const stripRow = (r) => ({
  m: r.m,
  g: r.g ?? null,
  dG: r.dG ?? null,
  i: r.i ?? null,
  r: r.r ?? null,
  nfci: r.nfci ?? null,
  pivot: Boolean(r.pivot),
  alerts: Array.isArray(r.alerts) ? r.alerts : [],
  exportAxisExcluded: Boolean(r.exportAxisExcluded),
  exportExcludedMonths: Number(r.exportExcludedMonths) || 0,
  exportAppliedWeights: r.exportAppliedWeights || null,
  creditState: r.creditState || null,
  ref: r.ref || null,
  sideSince: r.sideSince || null,
  gSide: r.gSide || null,
  iSide: r.iSide || null,
  rawSeason: r.rawSeason || null,
  season: r.season || null,
  status: r.status || null,
  candidate: r.candidate || null,
  streak: r.streak || 0,
  inflationConflict: Boolean(r.inflationConflict),
  limitedReference: Boolean(r.limitedReference),
  confirmable: r.confirmable !== false,
  why: r.why ?? null,
  parts: r.parts || {},
});

function recount(rows) {
  let n = 0;
  let prev = null;
  for (const r of rows) {
    if (r.season && prev && r.season !== prev) n += 1;
    if (r.season) prev = r.season;
  }
  return n;
}

const data = JSON.parse(fs.readFileSync(CYCLE_PATH, 'utf8'));
const before = { us: recount(data.us.rows || []), kr: recount((data.kr && data.kr.rows) || []) };

for (const key of ['us', 'kr']) {
  const block = data[key];
  if (!block || !Array.isArray(block.rows)) continue;
  /* 창 시작(60개월 전)의 확정 국면은 저장된 값을 이어받는다 — 그 이전 이력은 파일에 없다. */
  const seed = block.rows[0]?.season ?? null;
  const recomputed = confirmSeasons(classifySides(block.rows.map((r) => ({ ...r }))), { initialSeason: seed });
  const summary = summarize(recomputed, { label: key === 'us' ? '미국' : '한국' });
  /* 경보 이력은 규칙 변경과 무관하고 **전체 기간**에서 세야 한다 — 파일에는 60개월만 남으므로
   * 저장된 이력(전체 기간)을 그대로 이어받는다(경보는 판정·비중에 쓰이지 않는 표시 전용). */
  summary.alertHistory = block.current?.alertHistory ?? summary.alertHistory;
  summary.alerts = block.current?.alerts ?? summary.alerts;
  block.rows = recomputed.slice(-60).map(stripRow);
  block.current = summary;
  block.phase = phasePoint(summary);
  if (key === 'us') {
    block.recent = recomputed.slice(-13).map((r) => ({ m: r.m, season: r.season, raw: r.rawSeason, status: r.status }));
  }
}

data.meta = {
  ...data.meta,
  seasonRule:
    '40R B-1 ⑤⑥ — 확정은 유효·강한 신호 2개월 연속만(약함·CPI/PCE 충돌·결측은 확정 유지·연속 초기화), ' +
    '한국 선행 단독(수출 축 제외)은 제한적 참고로 강등해 신규 확정 보류. 원천 재수집 없이 저장된 입력에 같은 규칙을 다시 적용했다.',
  reconfirmedAt: new Date().toISOString(),
};

const after = { us: recount(data.us.rows || []), kr: recount((data.kr && data.kr.rows) || []) };
console.log(`미국 확정 국면 전환: ${before.us}회 → ${after.us}회`);
console.log(`한국 확정 국면 전환: ${before.kr}회 → ${after.kr}회`);
console.log(`미국 현재: 확정=${data.us.current.display.confirmedLabel ?? '미확정'} · 이번 달 후보=${data.us.current.display.candidateLabel} · 기준월=${data.us.current.display.baseMonth}`);
if (data.kr && data.kr.current) {
  console.log(`한국 현재: 확정=${data.kr.current.display.confirmedLabel ?? '미확정'} · 이번 달 후보=${data.kr.current.display.candidateLabel} · 기준월=${data.kr.current.display.baseMonth} · 제한적 참고=${data.kr.current.limitedReference}`);
}
if (dry) {
  console.log('(--dry-run — 파일을 쓰지 않았습니다)');
} else {
  fs.writeFileSync(CYCLE_PATH, `${JSON.stringify(data, null, 1)}\n`);
  console.log(`wrote ${path.relative(ROOT, CYCLE_PATH)}`);
}
