#!/usr/bin/env node
/**
 * tools/check_data_contract_1b.mjs — 1B 데이터 계약 검사기(읽기 전용).
 *
 * 검사 4종
 *  1) 계약 정합성 — 시리즈 id·트랙·필수 필드·근원/헤드라인 분리·채점 금지
 *  2) 1A 실측 대조 — 계약 시리즈 ↔ data/macro-vintage-coverage.json, 95% 관문, SLA 일관성
 *  3) 증거 해시 — evidenceRefs 의 sha256 이 실제 파일과 같은지(계약이 낡지 않았는지)
 *  4) 스냅숏 점검 — 최신(K-Live) 스냅숏에 필수 한국 원천이 있는지, 관측 지연이 SLA 안인지
 *
 * 쓰지 않는 것
 *  - 파일을 쓰지 않는다. `--out` 을 주면 그 경로에만 쓴다(기본 없음).
 *  - data/cycle.json·backtest.json·원장·app/* 는 읽지도 쓰지도 않는다.
 *
 * 사용
 *   node tools/check_data_contract_1b.mjs
 *   node tools/check_data_contract_1b.mjs --json
 *   node tools/check_data_contract_1b.mjs --snapshot=data/macro-snapshots/2026-12.json
 *   node tools/check_data_contract_1b.mjs --print-contract
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  COVERAGE_REL_PATH,
  CONTRACT_REL_PATH,
  formatFindings,
  loadContract,
  readJson,
  reconcileCoverage,
  summarize,
  validateContractSelf,
  validateCoverage,
  validateSnapshot,
  verifyEvidenceHashes,
} from './lib/data-contract-1b.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

const argOf = (name, fallback = null) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

export function runContractCheck({ root = ROOT, snapshotPath = null } = {}) {
  const contract = loadContract(root);
  const coverage = readJson(root, COVERAGE_REL_PATH);
  const findings = [];
  findings.push(...validateContractSelf(contract));
  findings.push(...reconcileCoverage(contract, coverage));
  findings.push(...validateCoverage(contract, coverage));
  findings.push(...verifyEvidenceHashes(contract, root));

  let snapshotRel = snapshotPath;
  if (!snapshotRel) {
    const dir = path.join(root, 'data', 'macro-snapshots');
    if (fs.existsSync(dir)) {
      const months = fs
        .readdirSync(dir)
        .filter((f) => /^\d{4}-\d{2}(\.r\d+)?\.json$/.test(f))
        .sort();
      if (months.length) snapshotRel = `data/macro-snapshots/${months[months.length - 1]}`;
    }
  }
  let snapshot = null;
  if (snapshotRel) {
    const abs = path.join(root, snapshotRel);
    if (fs.existsSync(abs)) {
      snapshot = JSON.parse(fs.readFileSync(abs, 'utf8'));
      findings.push(...validateSnapshot(contract, snapshot));
    } else {
      findings.push({
        code: 'CONTRACT_SNAPSHOT_MISSING_SERIES',
        severity: 'warn',
        message: `스냅숏 파일을 찾지 못했다: ${snapshotRel}`,
      });
    }
  }
  return { contract, coverage, snapshot, snapshotRel, findings, summary: summarize(findings) };
}

function main() {
  if (process.argv.includes('--print-contract')) {
    const contract = loadContract(ROOT);
    console.log(JSON.stringify(contract, null, 2));
    return 0;
  }
  const res = runContractCheck({ snapshotPath: argOf('snapshot') });
  const out = argOf('out');
  if (process.argv.includes('--json')) {
    const payload = {
      schema: 'macro-data-contract-check/v1',
      checkedAt: new Date().toISOString(),
      contract: { path: CONTRACT_REL_PATH, version: res.contract.version },
      snapshot: res.snapshotRel,
      summary: res.summary,
      findings: res.findings,
    };
    const text = JSON.stringify(payload, null, 2) + '\n';
    if (out) {
      fs.writeFileSync(path.resolve(out), text);
      console.log(`결과 저장: ${out}`);
    } else {
      process.stdout.write(text);
    }
  } else {
    console.log(`계약 ${CONTRACT_REL_PATH} (${res.contract.version}, 잠금 ${res.contract.lockedAt})`);
    console.log(`시리즈: 미국 ${res.contract.series.us.length} · 한국 ${res.contract.series.kr.length} · 수동 ${res.contract.series.manual.us.length + res.contract.series.manual.kr.length}`);
    console.log(`스냅숏: ${res.snapshotRel || '없음'}`);
    console.log('');
    if (res.findings.length) {
      console.log(formatFindings(res.findings));
      console.log('');
    }
    console.log(`결과: 오류 ${res.summary.errors}건 · 경고 ${res.summary.warnings}건 — ${res.summary.ok ? '통과' : '실패'}`);
    if (out) fs.writeFileSync(path.resolve(out), JSON.stringify({ summary: res.summary, findings: res.findings }, null, 2) + '\n');
  }
  return res.summary.ok ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main();
}
