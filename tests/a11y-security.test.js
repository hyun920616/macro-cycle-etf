/**
 * 접근성·보안 정적 검사 — 브라우저 없이 볼 수 있는 것만 (배치·초점은 tools/browser_check.mjs) (2026-12-27)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { bootApp } from './app-dom.mjs';
import { read } from './v45-helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const html = read('app/index.html');
const app = read('app/app.js');
const css = read('app/styles.css');

/* ---------------- 보안 ---------------- */
test('콘텐츠 보안 정책 — 자기 주소의 스크립트만 실행하고 밖으로 연결하지 않는다', () => {
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const d = Object.fromEntries(csp.split(';').map((x) => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]));
  assert.equal(d['default-src'], "'none'");
  assert.equal(d['script-src'], "'self'");
  assert.equal(d['connect-src'], "'self'");
  assert.equal(d['base-uri'], "'none'");
  assert.equal(d['form-action'], "'none'");
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<link rel="stylesheet"'), '다른 자원보다 먼저 적는다');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, '문서 안에 직접 쓴 스크립트가 없다');
  assert.doesNotMatch(html + app, /\son(click|change|input|load|error|submit|focus)\s*=\s*["']/i, '태그 속성 이벤트가 없다');
  assert.doesNotMatch(app, /\beval\(|new Function\(|document\.write\(/);
});

test('비밀값 — 추적 파일에 인증키·토큰 모양의 글자가 없다', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter((f) => /\.(js|mjs|py|json|md|yml|yaml|html|css|csv|txt|sh)$/.test(f));
  const rules = [
    /\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bgithub_pat_[A-Za-z0-9_]{30,}/, /\bAKIA[0-9A-Z]{16}\b/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /\bsk-[A-Za-z0-9_-]{24,}/, /apiKey=(?!\*|\$|<|SECRET|\[)[A-Za-z0-9+/=%]{16,}/, /ecos\.bok\.or\.kr\/api\/[A-Za-z]+\/(?!\*|\$|<|\[|sample|ECOSKEY)[A-Z0-9]{16,}\//,
    /(?:ECOS|KOSIS|FRED)_API_KEY\s*[:=]\s*['"][A-Za-z0-9+/=]{16,}['"]/,
  ];
  const hits = [];
  for (const f of files) {
    const abs = path.join(ROOT, f);
    if (!fs.existsSync(abs)) continue;
    const text = fs.readFileSync(abs, 'utf8');
    for (const r of rules) if (r.test(text)) hits.push(`${f} ${r}`);
  }
  assert.ok(files.length > 300);
  assert.deepEqual(hits, []);
});

test('워크플로 — 권한은 작업 단위로 최소, 외부 액션은 커밋으로 고정', () => {
  for (const f of ['update-data', 'test', 'record-shadow']) {
    const y = read(`docs/${f}.workflow.yml`);
    assert.match(y, /\npermissions: \{\}\n/, `${f}: 기본 권한 없음`);
    for (const [, ref] of y.matchAll(/uses:\s*[\w./-]+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/, `${f}: ${ref}`);
    assert.doesNotMatch(y, /pull_request_target/, f);
    assert.match(y, /timeout-minutes:/, f);
    const live = path.join(ROOT, `.github/workflows/${f}.yml`);
    /* 설치했다면 문서 사본과 같아야 한다(update-data 는 tests/update-workflow.test.js 가 본다) */
    if (f !== 'update-data' && fs.existsSync(live)) assert.equal(fs.readFileSync(live, 'utf8'), y, `${f}: 설치본과 문서 사본이 다르다`);
  }
  assert.doesNotMatch(read('docs/test.workflow.yml'), /contents: write|secrets\./, '시험은 읽기 권한만, 비밀값 없이');
});

/* ---------------- 접근성 ---------------- */
test('글자 — 12px 보다 작은 글자를 쓰지 않는다', () => {
  const small = [...(css + app).matchAll(/font-size[:=]\s*"?(\d+(?:\.\d+)?)(?:px)?/g)].map((m) => Number(m[1])).filter((v) => v < 12 && v > 2);
  assert.deepEqual(small, []);
});

const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
test('대비 — 옅은 글자색도 모든 바탕에서 4.5:1 이상', () => {
  const last = (name) => [...css.matchAll(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'g'))].at(-1)[1];
  for (const ink of ['ink', 'ink-2', 'ink-3', 'faint']) for (const bg of ['#fbfbf8', '#f3f4f0', '#eaede6', '#e9eae4', '#f6ebe5', '#e1ede5']) {
    assert.ok(contrast(last(ink), bg) >= 4.5, `--${ink} ${last(ink)} on ${bg} = ${contrast(last(ink), bg).toFixed(2)}`);
  }
});

test('초점·탭 — 지금 고른 탭에만 Tab 이 멈추고, 설명은 누르는 단추다', () => {
  const a = bootApp({ store: { 'mcpwa.v1': { account: 'us-isa', view: 'today' } } });
  const stops = a.win.document.querySelectorAll('#tabs button');
  assert.ok(Array.isArray(stops));
  assert.match(app, /b\.tabIndex = b\.dataset\.account === tab \? 0 : -1;/);
  assert.match(a.html('buy-sheet'), /<button type="button" class="tip" aria-expanded="false"/);
  assert.doesNotMatch(a.html('buy-sheet') + a.html('sections'), /<span class="tip"/);
  assert.match(html, /<a class="skip" href="#main">/);
  assert.doesNotMatch(html, /id="(quick30|hero|sections|cycle|backtest)"[^>]*aria-live/, '큰 구역을 통째로 읽게 하지 않는다');
  assert.match(css, /prefers-reduced-motion: reduce/);
});
