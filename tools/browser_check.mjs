#!/usr/bin/env node
/**
 * tools/browser_check.mjs — 실제 브라우저로 화면을 열어 오류·가로 넘침·접근성·창 초점을 본다
 *  단위 시험은 글자와 계산만 본다. 배치와 키보드 동작은 브라우저가 있어야 알 수 있다.
 *
 *  준비: npm i --no-save --no-package-lock playwright@1.63.0 axe-core@4.14.1 && npx playwright install chromium
 *  사용: node tools/browser_check.mjs [--chrome=/usr/bin/google-chrome]
 *  종료코드: 0 문제 없음 · 1 문제 있음
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const chrome = (process.argv.find((a) => a.startsWith('--chrome=')) ?? '').slice(9);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(ROOT, path.normalize(rel));
  if (!file.startsWith(path.join(ROOT, 'app')) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/app/`;
const browser = await chromium.launch({ args: ['--no-sandbox'], ...(chrome ? { executablePath: chrome } : {}) });

const HOLD = { 'us-direct': { qty: { 'VOO/VTI': 10, XLK: 5, SGOV: 10, IEF: 5, GLD: 3 }, price: {}, avgCost: { 'VOO/VTI': 400 }, avgFxAll: 1100, ytdRealizedGainKrw: 500000, ticker: {}, cash: 5000, addCash: 0 } };
const problems = [];
const bad = (where, what) => { problems.push(`${where}: ${what}`); };
async function open(state, viewport) {
  const ctx = await browser.newContext({ viewport, locale: 'ko-KR', timezoneId: 'Asia/Seoul', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript((s) => localStorage.setItem('mcpwa.v1', JSON.stringify(s)), state);
  await page.goto(url, { waitUntil: 'load' });
  return { ctx, page, errors };
}
const axe = async (page, scope) => {
  /* CSP 를 끄지 않고 넣는다 — 화면이 허용하지 않는 inline 스크립트 대신 개발자 도구 경로로 평가한다. */
  await page.evaluate(AXE);
  const r = await page.evaluate((s) => window.axe.run(s ?? document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }), scope);
  return r.violations.map((v) => `${v.id} ${v.nodes.length}곳 (${v.nodes[0].target[0]})`);
};

let screens = 0;
for (const [width, height] of [[360, 740], [390, 844], [1280, 900]]) {
  for (const account of ['us-direct', 'us-isa', 'kospi-isa']) for (const view of ['today', 'cycle', 'backtest']) {
    if (view !== 'today' && account !== 'us-direct') continue;
    const where = `${width}px ${view} ${account}`;
    const { ctx, page, errors } = await open({ account, view, accounts: HOLD }, { width, height });
    await page.waitForTimeout(200);
    screens += 1;
    if (errors.length) bad(where, `오류 ${errors.slice(0, 3).join(' | ')}`);
    const m = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      small: [...document.querySelectorAll('body *')].filter((e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && e.getBoundingClientRect().width && parseFloat(getComputedStyle(e).fontSize) < 12).length,
      empty: !document.getElementById('quick30').textContent.trim(),
    }));
    if (m.over > 0) bad(where, `가로로 ${m.over}px 넘친다`);
    if (m.small) bad(where, `12px 보다 작은 글자 ${m.small}곳`);
    if (view === 'today' && m.empty) bad(where, '30초 판단이 비어 있다');
    if (width === 390) for (const v of await axe(page)) bad(where, `접근성 ${v}`);
    await ctx.close();
  }
}

/* 창 — 열면 안으로, Tab 이 밖으로 새지 않고, 닫으면 눌렀던 단추로 */
{
  const { ctx, page } = await open({ account: 'us-direct', view: 'today', accounts: HOLD }, { width: 390, height: 844 });
  for (const act of ['holdings', 'macro', 'decision', 'stoplist', 'backup']) {
    const button = page.locator(`.wrap [data-act="${act}"]`).first();
    await button.focus();
    await page.keyboard.press('Enter');
    const inside = () => page.evaluate(() => document.getElementById('sheet').contains(document.activeElement));
    if (!await inside()) bad(`창 ${act}`, '열어도 초점이 밖에 있다');
    let leaks = 0;
    for (let i = 0; i < 60; i += 1) { await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab'); if (!await inside()) leaks += 1; }
    if (leaks) bad(`창 ${act}`, `Tab 이 ${leaks}번 밖으로 샜다`);
    for (const v of await axe(page, '#modal')) bad(`창 ${act}`, `접근성 ${v}`);
    await page.keyboard.press('Escape');
    if (await page.evaluate(() => document.activeElement?.dataset?.act) !== act) bad(`창 ${act}`, '닫은 뒤 초점이 돌아오지 않는다');
  }
  await ctx.close();
}

await browser.close();
server.close();
for (const p of problems) console.log(`✕ ${p}`);
console.log(problems.length ? `문제 ${problems.length}건` : `화면 ${screens}개 · 창 5개 — 문제 없음`);
process.exit(problems.length ? 1 : 0);
