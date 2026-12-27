/**
 * 서비스워커 동작 — 실제 app/sw.js 를 가짜 캐시·네트워크 위에서 실행해 확인한다 (2026-12-27)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const SW = fs.readFileSync(path.join(ROOT, 'app/sw.js'), 'utf8');
const SCOPE = 'https://hyun920616.github.io/macro-cycle-etf/app/';

function boot(server) {
  const stores = new Map();
  const on = {};
  const calls = [];
  const url = (r) => new URL(typeof r === 'string' ? r : r.url, SCOPE).href;
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      put: async (r, res) => { m.set(url(r), res); },
      addAll: async (list) => {
        const got = await Promise.all(list.map((r) => fetchImpl(r)));
        if (got.some((r) => !r.ok)) throw new TypeError('addAll 실패');
        list.forEach((r, i) => m.set(url(r), got[i]));
      },
    };
  };
  const caches = {
    open,
    keys: async () => [...stores.keys()],
    delete: async (k) => stores.delete(k),
    match: async (r, o = {}) => {
      for (const m of stores.values()) {
        const key = url(r);
        if (m.has(key)) return m.get(key).clone();
        if (o.ignoreSearch) for (const [k, v] of m) if (k.split('?')[0] === key.split('?')[0]) return v.clone();
      }
      return undefined;
    },
  };
  const fetchImpl = async (r, init = {}) => {
    calls.push({ url: url(r), cache: init.cache ?? r.cache });
    const a = server(url(r).replace(SCOPE, ''), url(r));
    if (a === 'offline') throw new TypeError('Failed to fetch');
    const res = new Response(a.body, { status: a.status ?? 200 });
    Object.defineProperty(res, 'type', { value: a.type ?? 'basic' });
    const clone = res.clone.bind(res);
    res.clone = () => { const c = clone(); Object.defineProperty(c, 'type', { value: a.type ?? 'basic' }); return c; };
    return res;
  };
  class Req { constructor(u, i = {}) { this.url = new URL(u, SCOPE).href; this.cache = i.cache; this.method = 'GET'; } }
  const self = { addEventListener: (k, f) => { on[k] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} }, registration: { scope: SCOPE }, location: new URL(`${SCOPE}sw.js`) };
  vm.runInNewContext(SW, { self, caches, fetch: fetchImpl, Request: Req, Response, URL, AbortController, setTimeout, clearTimeout, Set, Promise });
  const run = async (kind, extra = {}) => {
    const waits = [];
    let out;
    on[kind]({ waitUntil: (p) => waits.push(p), respondWith: (p) => { out = p; }, ...extra });
    const res = await out;
    await Promise.all(waits);
    return res;
  };
  const get = (rel, o = {}) => run('fetch', { request: { url: new URL(rel, SCOPE).href, method: 'GET', mode: o.mode ?? 'no-cors' } });
  return { run, get, stores, calls };
}

const fine = (v) => (rel) => ({ body: `${v}:${rel}` });

test('오류 응답은 저장하지 않고, 서버가 오류를 주면 저장해 둔 정상 파일을 쓴다', async () => {
  let server = fine('v1');
  const w = boot((...a) => server(...a));
  await w.run('install');
  for (const status of [404, 500, 503]) {
    server = () => ({ body: '<html>오류</html>', status });
    for (const f of ['backtest-data.js', 'engine.bundle.js', 'app.js']) assert.equal(await (await w.get(f)).text(), `v1:${f}`, `${f} ${status}`);
  }
  server = () => 'offline';
  assert.equal(await (await w.get('backtest-data.js')).text(), 'v1:backtest-data.js', '오류를 받은 뒤 오프라인이어도 정상본이 남아 있다');
});

test('엔진과 화면 코드는 네트워크 우선 — 캐시 이름을 올리지 않아도 새 판을 받는다', async () => {
  let v = 'old';
  const w = boot((rel) => ({ body: `${v}:${rel}` }));
  await w.run('install');
  v = 'new';
  for (const f of ['engine.bundle.js', 'app.js', 'index.html', 'styles.css', 'quotes-data.js']) assert.equal(await (await w.get(f)).text(), `new:${f}`);
  assert.ok(w.calls.filter((c) => c.url.endsWith('engine.bundle.js')).every((c) => ['reload', 'no-cache'].includes(c.cache)), '브라우저의 10분 사본을 쓰지 않는다');
  assert.equal(await (await w.get('icons/icon-192.png')).text(), 'old:icons/icon-192.png', '아이콘은 캐시 우선');
});

test('오프라인 — 화면 이동만 index.html 로 대신하고, 스크립트 자리에는 HTML 을 주지 않는다', async () => {
  let server = fine('v1');
  const w = boot((...a) => server(...a));
  await w.run('install');
  server = () => 'offline';
  assert.equal(await (await w.get('?view=cycle', { mode: 'navigate' })).text(), 'v1:', '쿼리가 붙어도 저장한 화면을 연다');
  assert.equal(await (await w.get('deep/link', { mode: 'navigate' })).text(), 'v1:index.html');
  assert.equal((await w.get('unknown-data.js')).type, 'error');
});

test('활성화 — 옛 판만 지우고 같은 주소를 쓰는 다른 앱의 캐시는 남긴다', async () => {
  const w = boot(fine('v1'));
  w.stores.set('macro-cycle-v45', new Map());
  w.stores.set('etf-cycle-app-v3', new Map());
  await w.run('install');
  await w.run('activate');
  const now = /const CACHE = '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'app/sw.js'), 'utf8'))[1];
  assert.deepEqual([...w.stores.keys()].sort(), ['etf-cycle-app-v3', now]);
});

test('설치 — 파일이 하나라도 오류면 새 판으로 바꾸지 않는다', async () => {
  const w = boot((rel) => (rel === 'app.js' ? { body: 'x', status: 404 } : { body: rel }));
  await assert.rejects(w.run('install'), /addAll/);
});

test('화면이 부르는 파일이 모두 오프라인 목록에 있다', () => {
  const html = fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8');
  const used = [...html.matchAll(/(?:src|href)="(?:\.\/)?([\w./-]+\.(?:js|css|webmanifest|png))"/g)].map((m) => m[1]);
  assert.ok(used.length >= 8);
  for (const f of used) assert.ok(SW.includes(`'./${f}'`), f);
});
