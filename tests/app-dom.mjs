/**
 * tests/app-dom.mjs — 실제 app/*.js 를 가벼운 가짜 DOM 위에서 통째로 실행한다(외부 패키지 없음)
 *  소스 문자열을 찾는 시험은 '문구가 있는지'만 본다. 여기서는 화면이 그린 HTML 과 저장된 값을 직접 본다.
 *  레이아웃·스타일은 확인하지 못한다 — 그것은 tools/browser_check.mjs(실제 브라우저)가 맡는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, 'app', f), 'utf8');
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export const STORE = 'mcpwa.v1';

class El {
  constructor(id = '') {
    Object.assign(this, { id, _html: '', _kids: null, dataset: {}, style: {}, on: {}, attrs: {}, value: '', defaultValue: '', checked: false, hidden: false, disabled: false, offsetWidth: 390, clientWidth: 390, scrollLeft: 0 });
    const set = new Set();
    this.classList = { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), contains: (c) => set.has(c), toggle: (c, f) => ((f ?? !set.has(c)) ? set.add(c) : set.delete(c)) };
  }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); this._kids = null; }
  get textContent() { return unesc(this._html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(); }
  set textContent(v) { this.innerHTML = v; }
  /** 안에 있는 태그를 납작하게 펼쳐 요소로 만든다(같은 HTML 이면 같은 객체). */
  kids() {
    if (this._kids) return this._kids;
    this._kids = [...this._html.matchAll(/<(input|select|button|textarea|option|label|details|div|a)\b([^>]*)>/g)].map(([, tag, raw]) => {
      const e = new El();
      e.tagName = tag.toUpperCase();
      for (const [, k, , v] of raw.matchAll(/([\w-]+)(="([^"]*)")?/g)) {
        const val = v === undefined ? '' : unesc(v);
        e.attrs[k] = val;
        if (k.startsWith('data-')) e.dataset[k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = val;
      }
      e.id = e.attrs.id ?? '';
      e.type = e.attrs.type ?? (tag === 'select' ? 'select-one' : '');
      e.name = e.attrs.name;
      e.value = e.defaultValue = e.attrs.value ?? '';
      e.checked = 'checked' in e.attrs;
      (e.attrs.class ?? '').split(/\s+/).filter(Boolean).forEach((c) => e.classList.add(c));
      e.parent = this;
      return e;
    });
    const opts = [...this._html.matchAll(/<select\b[^>]*>([\s\S]*?)<\/select>/g)].map((m) => /<option value="([^"]*)" selected/.exec(m[1]) ?? /<option value="([^"]*)"/.exec(m[1]));
    this._kids.filter((k) => k.tagName === 'SELECT').forEach((s, i) => { s.value = s.defaultValue = opts[i] ? unesc(opts[i][1]) : ''; });
    return this._kids;
  }
  matches(sel) {
    const m = /^([a-z]+)?(?:#([\w-]+))?((?:\.[\w-]+)*)((?:\[[^\]]+\])*)(:checked)?$/i.exec(sel.trim());
    if (!m) return false;
    if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && this.id !== m[2]) return false;
    if (m[5] && !this.checked) return false;
    if (m[3] && !m[3].split('.').filter(Boolean).every((c) => this.classList.contains(c))) return false;
    return [...m[4].matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].every(([, k, v]) => k in this.attrs && (v === undefined || this.attrs[k] === v));
  }
  querySelectorAll(sel) { return this.kids().filter((k) => sel.split(',').some((s) => k.matches(s))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  closest(sel) { return sel.split(',').some((s) => this.matches(s)) ? this : null; }
  contains(x) { return x === this || x?.parent === this; }
  addEventListener(k, f) { (this.on[k] ??= []).push(f); }
  removeEventListener() {}
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  appendChild(x) { return x; }
  remove() {}
  focus() { this.focused = true; }
  click() {}
  scrollIntoView() {}
  getBoundingClientRect() { return { top: 0, left: 0, width: 390, height: 0, bottom: 0, right: 390 }; }
}

/**
 * 자료의 날짜를 시험 시각(2026-12-27)에 맞춰 고정한다.
 *  실제 자료를 그대로 쓰면 자동 수집이 하루 돌 때마다 시험의 전제가 바뀐다. 시험이 깨지면 자료 갱신까지 멈춘다.
 */
function pinDates(w) {
  for (const a of Object.values(w.MCQ?.accounts ?? {})) a.date = '2026-12-24';
  for (const a of Object.values(w.MCB?.accounts ?? {})) {
    a.end = '2026-12-24';
    /* 2027-01-02 P0-1 — 환율 관측일(fxDates)도 시험 시각의 마지막 확정 거래일로 고정한다.
     * 실제 자료가 아직 fxDates 를 담기 전에는 날짜 배열로 같은 자리를 만든다. */
    if (Array.isArray(a.fxDates) && a.fxDates.length) a.fxDates[a.fxDates.length - 1] = '2026-12-24';
    else if (Array.isArray(a.fx) && Array.isArray(a.dates) && a.dates.length) a.fxDates = a.dates.map((d, i) => (i === a.dates.length - 1 ? '2026-12-24' : d));
  }
  if (w.MCB?.meta) w.MCB.meta.builtAt = '2026-12-27T08:27:26.083Z';
  if (w.MCS?.live) w.MCS.live.runs = null;
  for (const m of [w.MCF?.macroUS, w.MCF?.macroKR]) for (const i of m?.indicators ?? []) if (!i.auto) i.obsDate = '2026-11-30';
  for (const rows of Object.values(w.MCF?.fundamental ?? {})) for (const r of rows) if (r.updateDate) r.updateDate = '2026-11-30';
}

/**
 * 시험이 전제로 삼는 결정값. fixtures/decisions.json 의 값이 바뀌어도 시험의 전제는 바뀌지 않는다.
 *  예전에는 시험이 그 파일을 그대로 읽어서, 75% 상한을 켜는 것만으로 시험이 깨지고 자료 갱신까지 멈췄다(2026-12-28).
 */
export function pinDecisions(d) {
  d.executionRule.value = 'hybrid';
  d.stockCapRule.value = 'target-only';
  d.krCoreCpi.value = 'legacy-headline';
  d.mddLimitPct = { integrated: 25, 'kospi-isa': 35 };
  return d;
}

/**
 * 앱을 띄운다. 자료 날짜와 결정값은 고정한다(pinDates · pinDecisions).
 *  now   — 화면이 보는 현재 시각(ISO)
 *  store — localStorage 초기값 { 키: 객체 또는 문자열 }
 *  patch — 자료 번들을 읽은 뒤, app.js 전에 실행할 함수(window)
 *  skip  — 못 읽은 것으로 칠 파일 목록
 *  liveDecisions — true 면 fixtures/decisions.json 의 지금 값을 그대로 쓴다
 */
export function bootApp({ now = '2026-12-27T12:00:00Z', store = {}, patch = null, skip = [], liveDecisions = false } = {}) {
  const html = read('index.html');
  const els = new Map([...html.matchAll(/id="([\w-]+)"/g)].map((m) => [m[1], new El(m[1])]));
  const local = new Map(Object.entries(store).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  const T0 = Date.parse(now);
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(T0); }
    static now() { return T0; }
  }
  const dyn = (id) => {
    if (els.has(id)) return els.get(id);
    for (const e of els.values()) { const k = e.kids().find((x) => x.id === id); if (k) return k; }
    return null;
  };
  const document = Object.assign(new El('document'), {
    getElementById: dyn,
    querySelector: (s) => [...els.values()].map((e) => (e.matches(s) ? e : e.querySelector(s))).find(Boolean) ?? null,
    querySelectorAll: (s) => [...els.values()].flatMap((e) => e.querySelectorAll(s)),
    createElement: () => new El(),
    body: new El('body'), documentElement: new El('html'), activeElement: null, visibilityState: 'visible',
  });
  const saved = [];
  const timers = []; /* 저절로 돌지 않는다 — flush() 를 불러야 실행한다 */
  const win = {
    document, Date: FakeDate, console, Intl, Math, JSON, URLSearchParams, Blob: class { constructor(p) { this.text = p.join(''); } },
    URL: Object.assign(function U(...a) { return new URL(...a); }, { createObjectURL: (b) => { saved.push(b.text); return 'blob:x'; }, revokeObjectURL: () => {} }),
    localStorage: { getItem: (k) => (local.has(k) ? local.get(k) : null), setItem: (k, v) => local.set(k, String(v)), removeItem: (k) => local.delete(k) },
    navigator: { userAgent: 'test' }, location: { protocol: 'http:', hash: '', search: '', href: 'http://localhost/' }, history: { replaceState() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    addEventListener() {}, scrollTo() {}, scrollY: 0, innerWidth: 390, innerHeight: 844,
    setTimeout: (f) => timers.push(f), clearTimeout: (i) => { timers[i - 1] = null; }, requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }), TextEncoder,
  };
  win.window = win.self = win.globalThis = win;
  vm.createContext(win);
  for (const f of [...html.matchAll(/<script src="([\w.-]+)"/g)].map((m) => m[1])) {
    if (skip.includes(f)) continue;
    if (f === 'app.js') {
      pinDates(win);
      if (win.MCF?.decisions && !liveDecisions) pinDecisions(win.MCF.decisions);
      if (patch) patch(win);
    }
    vm.runInContext(read(f), win, { filename: `app/${f}` });
  }
  const fire = (host, kind, target) => (els.get(host).on[kind] ?? []).forEach((h) => h({ target, preventDefault() {}, stopPropagation() {} }));
  return {
    win,
    el: dyn,
    text: (id) => dyn(id).textContent,
    html: (id) => dyn(id).innerHTML,
    state: () => JSON.parse(local.get(STORE) ?? 'null'),
    local,
    downloads: saved,
    /** 예약된 일(setTimeout)을 지금 모두 실행한다. */
    flush: () => { for (let i = 0; i < timers.length; i += 1) { const f = timers[i]; timers[i] = null; if (f) f(); } },
    fire,
    /** 열린 창(sheet)의 단추를 누른다. */
    press: (sel, host = 'sheet') => { const b = els.get(host).querySelector(sel); if (!b) throw new Error(`단추 없음: ${sel}`); fire(host, 'click', b); },
    input: (sel, value, host = 'sheet') => { const e = els.get(host).querySelector(sel); if (!e) throw new Error(`입력칸 없음: ${sel}`); if (typeof value === 'boolean') e.checked = value; else e.value = String(value); return e; },
  };
}
