// 渲染 base 账号面板（signed-out 态），验证新增的「下载桌面客户端」行与链接。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientPath = path.resolve(here, '..', 'client.js');

const hookStore = new Map();
let pendingUpdate = false;
function createHookRuntime() {
  let currentPath = '';
  let slot = 0;
  function withPath(k, fn) { const p = currentPath, s = slot; currentPath = k; slot = 0; try { return fn(); } finally { currentPath = p; slot = s; } }
  function take(f) { const k = currentPath + '#' + slot; slot += 1; if (!hookStore.has(k)) hookStore.set(k, f()); return hookStore.get(k); }
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
    cloneElement: (el) => el, Fragment: '__frag__', memo: (c) => c, forwardRef: (c) => c,
    createContext: (d) => ({ _def: d }), useContext: (c) => (c ? c._def : undefined),
    useState(init) { const cell = take(() => ({ v: typeof init === 'function' ? init() : init })); const set = (n) => { const v = typeof n === 'function' ? n(cell.v) : n; if (v !== cell.v) { cell.v = v; pendingUpdate = true; } }; return [cell.v, set]; },
    useRef: (init) => take(() => ({ current: init })),
    useEffect(fn) { const c = take(() => ({ ran: false })); if (!c.ran) { c.ran = true; queueMicrotask(() => { try { const cl = fn(); if (typeof cl === 'function') c.cleanup = cl; } catch (e) { c.error = e; } }); } },
    useLayoutEffect() {}, useCallback: (fn) => take(() => fn), useMemo: (fn) => take(() => fn()),
    useReducer(r, init) { const c = take(() => ({ v: init })); return [c.v, (a) => { c.v = r(c.v, a); pendingUpdate = true; }]; },
    useSyncExternalStore: (_s, g) => g(), useId: () => 'id',
    Children: { map: (c) => c, toArray: (c) => (Array.isArray(c) ? c : [c]), only: (c) => c }, isValidElement: () => false,
  };
  return { React, withPath };
}
const rt = createHookRuntime();
const React = rt.React;
const jsxRuntime = { jsx: (t, p, k) => React.createElement(t, Object.assign({ key: k }, p)), jsxs: (t, p, k) => React.createElement(t, Object.assign({ key: k }, p)), Fragment: '__frag__' };
function fakeRequire(id) { if (id === 'react') return React; if (id === 'react/jsx-runtime') return jsxRuntime; if (id === 'react-dom') return { createPortal: (c) => c }; throw new Error('require ' + id); }

const sandbox = {
  window: {}, document: { head: { append() {}, appendChild() {}, querySelector: () => null }, body: { append() {}, appendChild() {} }, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }), querySelector: () => null, addEventListener() {}, removeEventListener() {} },
  navigator: { userAgent: 'node', language: 'zh-CN', platform: 'Win32', clipboard: { writeText: async () => {} } },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  requestAnimationFrame: (cb) => setTimeout(cb, 0), cancelAnimationFrame: () => {},
  setTimeout, clearTimeout, queueMicrotask, console, URL, URLSearchParams, TextDecoder, TextEncoder, AbortController, fetch: null,
};
Object.assign(sandbox.window, { document: sandbox.document, navigator: sandbox.navigator, matchMedia: sandbox.matchMedia, getComputedStyle: sandbox.getComputedStyle, requestAnimationFrame: sandbox.requestAnimationFrame, setTimeout, clearTimeout, console });
sandbox.window.__ModuleLoader__ = { load(def) { sandbox.__captured = def; } };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(clientPath, 'utf8'), sandbox, { filename: 'client.js' });
const mod = sandbox.__captured.factory(fakeRequire);

let captured = null;
const localeDict = {};
const locale = { register(_n, d) { if (d && d.zh) Object.assign(localeDict, d.zh); }, bind: () => (k) => (localeDict[k] !== undefined ? localeDict[k] : k) };
const slots = { inject(n, cb) { cb(); return () => {}; }, register(o, c) { if (o && o.id === 'qwenwork') captured = c; return () => {}; } };
const ctx = { slots, locale, theme: {}, uiResponsive: {}, effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {}; }, on() { return () => {}; }, inject(_d, cb) { cb({ slots, theme: {}, uiResponsive: {}, locale }); return () => {}; }, get() { return undefined; } };
mod.apply(ctx);
if (typeof captured !== 'function') { console.log('ACCOUNT PANEL FAIL: not captured'); process.exit(1); }

// 打开 signed-out 账号面板时的状态接口
const state = { status: 'signed-out', provider: 'qwenwork', siteId: 'cn', siteLabel: 'QwenWork', gateway: 'https://gateway.qwenwork.cn', models: [] };
const fetchImpl = async (url) => {
  const u = String(url);
  if (u.includes('/status')) return new Response(JSON.stringify(state), { status: 200 });
  if (u.includes('/login/status')) return new Response(JSON.stringify({ phase: 'idle', url: null, error: null, account: null, siteId: 'cn', siteLabel: 'QwenWork' }), { status: 200 });
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
};
sandbox.fetch = fetchImpl; sandbox.window.fetch = fetchImpl; globalThis.fetch = fetchImpl;

function renderTree(node, key, out, links) {
  if (node === null || node === undefined || node === false) return;
  if (Array.isArray(node)) { node.forEach((n, i) => renderTree(n, key + '.' + i, out, links)); return; }
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return; }
  if (typeof node !== 'object') return;
  const { type, props, children } = node;
  if (type === 'a' && props && typeof props.href === 'string') links.push(props.href);
  if (typeof type === 'function') {
    let r;
    rt.withPath(key + '<' + (type.name || 'C') + '>', () => { r = type(Object.assign({}, props, { children })); });
    renderTree(r, key + '/' + (type.name || 'C'), out, links);
    return;
  }
  if (typeof type === 'string') {
    if (typeof props?.title === 'string') out.push(props.title);
    if (typeof props?.['aria-label'] === 'string') out.push(props['aria-label']);
    const kids = children && children.length ? children : props?.children;
    renderTree(kids, key + '/' + type, out, links);
  }
}

(async () => {
  const links = [];
  let out = [];
  renderTree(React.createElement(captured), 'root', out, links);
  let guard = 0;
  do {
    await new Promise((r) => setTimeout(r, 6));
    pendingUpdate = false; out = []; links.length = 0;
    renderTree(React.createElement(captured), 'root', out, links);
    guard += 1;
  } while (pendingUpdate && guard < 12);

  const text = out.join(' | ');
  const results = [];
  results.push(['渲染无异常', true]);
  results.push(['出现「下载千问办公客户端」', text.includes('下载千问办公客户端')]);
  results.push(['出现下载链接', links.some((l) => l.includes('qwenwork.cn/download?utm_source=rentuibang'))]);
  results.push(['保留「浏览器登录」', text.includes('浏览器登录')]);
  results.push(['保留「PAT 登录」', text.includes('PAT')]);
  console.log('LINKS:', JSON.stringify(links));
  console.log('TEXT:', text.slice(0, 300));
  let all = true;
  for (const [n, p] of results) { console.log((p ? '  ✓ ' : '  ✗ ') + n); if (!p) all = false; }
  console.log(all ? 'ACCOUNT PANEL PASS' : 'ACCOUNT PANEL FAIL');
  process.exit(all ? 0 : 1);
})();
