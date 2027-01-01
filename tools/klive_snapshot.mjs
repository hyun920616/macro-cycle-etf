#!/usr/bin/env node
/**
 * tools/klive_snapshot.mjs — K-Live 월별 스냅숏을 자동 수집(update-data) 안에서 한 달에 한 번 뜬다
 *
 * 왜 따로 있나
 *  - tools/capture_macro_snapshot.mjs 는 받아 둔 응답을 그대로 담기만 한다. 언제 떠도 되는지, 빠진 원천이 없는지는 보지 않는다.
 *  - 같은 달 스냅숏은 한 번 뜨면 바꿀 수 없고, 놓친 달은 나중에 채울 수 없다(사전등록 §4.3 · §8.3).
 *    그래서 매 실행마다 확인하되, 빠진 채로 뜨느니 다음 실행으로 미룬다.
 *
 * 순서
 *  1) 이번 달(KST) 파일이 이미 있으면 아무것도 하지 않는다.
 *  2) 받아 둔 응답이 이번 수집에서 받은 것인지 보고, 근원 CPI 원천을 더 받는다. krCoreCpi 가 legacy-headline 인 동안
 *     수집기는 총지수만 받는데 계약은 근원 원천을 요구한다. 받은 값은 스냅숏에만 들어가고 판정·화면은 읽지 않는다.
 *  3) 필수 원천이 다 있는지 본다. 모자라면 뜨지 않는다.
 *  4) 뜬 뒤 해시와 계약을 다시 확인하고, 어긋나면 이번에 만든 파일을 지운다.
 *

 * 종료 코드: 0 = 이미 있음·새로 뜸 · 3 = 이번에는 뜨지 않음(사유를 출력) · 1 = 오류
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { captureSnapshot, listSnapshots, listSourceFiles, monthKey, snapshotPaths, verifySnapshot } from './capture_macro_snapshot.mjs';
import { loadContract, validateSnapshot } from './lib/data-contract-1b.mjs';
import { pickEcos, pickKosis, redact } from './lib/kr-core-cpi.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE_REL = 'tools/.cache/cycle';
/** 이번 실행에서 받은 응답만 담는다. 며칠 전 캐시로 뜨면 '그 달에 알 수 있던 값'이 아니다. */
export const MAX_AGE_HOURS = 12;
/** 이날(KST)부터는 필수가 아닌 원천이 빠져도 뜬다 — 이 달을 통째로 잃는 것보다 낫다. 계약의 한국 필수 원천은 끝까지 필요하다. */
export const LAST_CHANCE_DAY = 25;


/** 근원 CPI 원천. 계약의 필수 원천은 KOSIS 이고(옛 표는 2026-12-18 폐지), ECOS 는 같은 지수의 두 번째 사본이다. */
export function coreCpiSources({ month, ecosKey, kosisKey, table = process.env.KOSIS_CORE_TBL || 'DT_1M25007' }) {
  const end = month.replace('-', '');
  return [
    {
      label: `KOSIS ${table}`, key: kosisKey, file: `kosis_core_cpi_${table}_200501_${end}.json`,
      url: `https://kosis.kr/openapi/Param/statisticsParameterData.do?method=getList&apiKey=${kosisKey}&itmId=ALL&objL1=ALL&format=json&jsonVD=Y&prdSe=M&startPrdDe=200501&endPrdDe=${end}&orgId=101&tblId=${table}`,
      check: (json) => pickKosis(json, { mode: 'core', table }),
    },
    {
      label: 'ECOS 901Y010/QB', key: ecosKey, file: `ecos_901Y010_QB_199001_${end}.json`,
      url: `https://ecos.bok.or.kr/api/StatisticSearch/${ecosKey}/json/kr/1/1000/901Y010/M/199001/${end}/QB/`,
      check: (json) => pickEcos(json, { mode: 'core' }),
    },
  ];

}

export function curlText(url) {
  return execFileSync('curl', ['-sS', '--fail', '--http1.1', '-m', '60', '--retry', '1', url], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** 근원 응답을 받아 이름을 확인한 것만 캐시에 둔다. 돌려주는 값은 실패 사유 목록. */
export function fetchCoreCpi({ root, month, ecosKey, kosisKey, fetchText = curlText }) {
  const problems = [];
  for (const s of coreCpiSources({ month, ecosKey, kosisKey })) {
    const file = path.join(root, CACHE_REL, s.file);
    if (fs.existsSync(file)) continue;
    try {
      if (!s.key) throw new Error('인증키 없음');
      const text = fetchText(s.url);
      s.check(JSON.parse(text));

      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    } catch (e) {
      const why = redact(e.message).replace(/\s+/g, ' ').slice(0, 160);
      problems.push(why.startsWith(s.label) ? why : `${s.label}: ${why}`);
    }
  }
  return problems;
}

/** 파일 이름의 끝 달은 매달 바뀌므로 떼고 비교한다: ecos:901Y067_I16E_199001_202612 → ecos:901Y067_I16E */
const seriesKey = (id) => id.replace(/(_\d{4,6}){1,2}$/, '');

/**
 * 빠진 원천 — required 는 계약의 한국 필수 원천, others 는 지금까지의 스냅숏에 있던 FRED·ECOS 계열.
 *  관측이 0 인 파일(오류 응답)은 '없음'으로 친다. 형식이 달라 전부터 0 으로 적히는 시장금리 요약만 파일이 있는지로 본다.

 */
export function missingSources(contract, manifest, earlier = []) {
  const filled = manifest.sources.filter((s) => s.observations > 0).map((s) => s.id);
  const withValues = new Set(filled.map(seriesKey));
  const present = new Set(manifest.sources.map((s) => seriesKey(s.id)));
  const before = earlier.flatMap((m) => m.sources).filter((s) => s.kind === 'fred_csv' || s.kind === 'ecos_json');
  const gone = before.filter((s) => !(s.observations > 0 ? withValues : present).has(seriesKey(s.id)));
  return {
    required: contract.series.kr.filter((s) => s.requiredInput && !filled.some((id) => id.startsWith(s.snapshotPrefix))).map((s) => s.snapshotPrefix),
    others: [...new Set(gone.map((s) => seriesKey(s.id)))].sort(),
  };
}

/**
 * @returns {{status:'exists'|'created'|'waiting', month:string, reason?:string, notes?:string[]}}
 *  waiting 이면 저장소에 아무것도 남기지 않는다.

 */
export function runKliveSnapshot({ root = ROOT, now = new Date(), ecosKey = '', kosisKey = '', fetchText = curlText } = {}) {
  const month = monthKey(now);
  const paths = snapshotPaths(root, month);
  if (fs.existsSync(paths.manifestAbs)) return { status: 'exists', month };

  const cached = () => listSourceFiles(root).filter((f) => f.sourcePath.startsWith(`${CACHE_REL}/`));
  let problems = [];
  const wait = (reason) => ({ status: 'waiting', month, reason: [reason, ...problems].join(' · ') });

  if (fs.existsSync(paths.rawAbs)) return wait(`${paths.rawRel} 이 목록 파일 없이 남아 있다 — 지우고 다시 돌린다`);
  const old = cached().filter((f) => now.getTime() - fs.statSync(f.abs).mtimeMs > MAX_AGE_HOURS * 3600 * 1000);
  if (old.length) return wait(`${MAX_AGE_HOURS}시간보다 오래된 캐시 ${old.length}개(${path.basename(old[0].sourcePath)} 등) — ${CACHE_REL} 을 비우고 build_cycle.mjs --refresh 를 먼저 돌린다`);
  problems = fetchCoreCpi({ root, month, ecosKey, kosisKey, fetchText });
  /* 스냅숏은 공개 저장소에 올라간다. 응답에 인증키가 섞여 있으면 남기지 않는다. */
  const leaked = cached().filter((f) => { const text = fs.readFileSync(f.abs, 'utf8'); return [ecosKey, kosisKey].some((k) => k && text.includes(k)); });

  if (leaked.length) return wait(`응답에 인증키가 들어 있다(${path.basename(leaked[0].sourcePath)})`);

  const dry = captureSnapshot({ root, month, now, dryRun: true });
  if (dry.status !== 'dry-run') return wait(dry.reason ?? dry.status);
  const contract = loadContract(root);
  const earlier = listSnapshots(root).filter((s) => s.month < month).map((s) => JSON.parse(fs.readFileSync(path.join(root, s.file), 'utf8')));
  const missing = missingSources(contract, dry.manifest, earlier);
  const day = new Date(now.getTime() + 9 * 3600 * 1000).getUTCDate();
  if (missing.required.length) return wait(`한국 필수 원천 없음: ${missing.required.join(', ')}`);
  if (missing.others.length && day < LAST_CHANCE_DAY) return wait(`지난 스냅숏에 있던 원천 없음: ${missing.others.join(', ')}`);

  const undo = () => {
    fs.rmSync(paths.manifestAbs, { force: true });
    fs.rmSync(paths.rawAbs, { recursive: true, force: true });
  };
  try {

    const res = captureSnapshot({ root, month, now });
    const bad = res.status !== 'created' ? [res.reason ?? res.status] : [
      ...verifySnapshot(root, res.manifestPath).problems,
      ...validateSnapshot(contract, res.manifest).filter((f) => f.severity === 'error').map((f) => f.message),
    ];
    if (bad.length) { undo(); return wait(`뜬 뒤 확인 실패: ${bad.join(', ')}`); }
    const late = validateSnapshot(contract, res.manifest).map((f) => f.message);
    return { status: 'created', month, sources: res.manifest.counts.sources, notes: [...late, ...missing.others.map((id) => `${id} 없이 떴다`), ...problems] };
  } catch (e) {
    undo();
    throw e;
  }
}

function main() {
  const r = runKliveSnapshot({ ecosKey: (process.env.ECOS_API_KEY || '').trim(), kosisKey: (process.env.KOSIS_API_KEY || '').trim() });

  if (r.status === 'exists') console.log(`K-Live ${r.month}: 이미 있다 — 아무것도 하지 않았다`);
  if (r.status === 'created') {
    console.log(`K-Live ${r.month}: 새로 떴다(원천 ${r.sources}개 · 해시와 계약 확인)`);
    for (const n of r.notes) console.log(`  참고 · ${n}`);
  }
  if (r.status === 'waiting') console.log(`K-Live ${r.month}: 이번에는 뜨지 않았다 — ${r.reason}`);
  return r.status === 'waiting' ? 3 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main();
  } catch (e) {
    console.error(`K-Live 스냅숏 오류: ${redact(e.message)}`);
    process.exitCode = 1;
  }

}
