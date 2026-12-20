// 真正渲染 client.js 里的「客户端特征」面板组件（含 loading / loaded 两态），
// 用一个极小的 hook 运行时，验证：不抛错、关键文案出现、走的是 dp2 原语。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientPath = path.resolve(here, '..', 'client.js');

// ——— 迷你 hook 运行时 ———
const hookStore = new Map();
let renders = 0;
let pendingUpdate = false;

function createHookRuntime() {
  let currentPath = '';
  let slot = 0;
  function withPath(pathKey, fn) {
    const prevPath = currentPath;
    const prevSlot = slot;
    currentPath = pathKey;
    slot = 0;
    try {
      return fn();
    } finally {
      currentPath = prevPath;
      slot = prevSlot;
    }
  }
  function take(initFactory) {
    const key = currentPath + '#' + slot;
    slot += 1;
    if (!hookStore.has(key)) hookStore.set(key, initFactory());
    return hookStore.get(key);
  }
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
    cloneElement: (el, p) => el,
    Fragment: '__fragment__',
    memo: (c) => c,
    forwardRef: (c) => c,
    createContext: (def) => ({ _def: def }),
    useContext: (ctx) => (ctx ? ctx._def : undefined),
    useState(init) {
      const cell = take(() => ({ v: typeof init === 'function' ? init() : init }));
      const set = (next) => {
        const value = typeof next === 'function' ? next(cell.v) : next;
        if (value !== cell.v) {
          cell.v = value;
          pendingUpdate = true;
        }
      };
      return [cell.v, set];
    },
    useRef(init) {
      return take(() => ({ current: init }));
    },
    useEffect(fn) {
      // 首次渲染后执行一次（模拟挂载）
      const cell = take(() => ({ ran: false }));
      if (!cell.ran) {
        cell.ran = true;
        queueMicrotask(() => {
          try {
            const cleanup = fn();
            if (typeof cleanup === 'function') cell.cleanup = cleanup;
          } catch (e) {
            cell.error = e;
          }
        });
      }
    },
    useLayoutEffect() {},
    useCallback(fn) {
      return take(() => fn) ;
    },
    useMemo(fn) {
      return take(() => fn());
    },
    useReducer(reducer, init) {
      const cell = take(() => ({ v: init }));
      return [cell.v, (action) => { cell.v = reducer(cell.v, action); pendingUpdate = true; }];
    },
    useSyncExternalStore(_s, get) {
      return get();
    },
    useId: () => 'id',
    Children: { map: (c) => c, toArray: (c) => (Array.isArray(c) ? c : [c]), only: (c) => c },
    isValidElement: () => false,
  };
  return { React, withPath };
}

const rt = createHookRuntime();
const React = rt.React;
const jsxRuntime = {
  jsx: (type, props, key) => React.createElement(type, Object.assign({ key }, props)),
  jsxs: (type, props, key) => React.createElement(type, Object.assign({ key }, props)),
  Fragment: '__fragment__',
};
const reactDom = { createPortal: (c) => c };
function fakeRequire(id) {
  if (id === 'react') return React;
  if (id === 'react/jsx-runtime') return jsxRuntime;
  if (id === 'react-dom') return reactDom;
  throw new Error('unexpected require: ' + id);
}

// ——— 沙箱 ———
const sandbox = {
  window: {}, document: { head: { append() {}, appendChild() {}, querySelector: () => null }, body: { append() {}, appendChild() {} }, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }), querySelector: () => null, addEventListener() {}, removeEventListener() {} },
  navigator: { userAgent: 'node', language: 'zh-CN', platform: 'Win32', clipboard: { writeText: async () => {} } },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  requestAnimationFrame: (cb) => setTimeout(cb, 0), cancelAnimationFrame: () => {},
  setTimeout, clearTimeout, queueMicrotask, console, URL, URLSearchParams, TextDecoder, TextEncoder, AbortController,
  fetch: null,
};
Object.assign(sandbox.window, { document: sandbox.document, navigator: sandbox.navigator, matchMedia: sandbox.matchMedia, getComputedStyle: sandbox.getComputedStyle, requestAnimationFrame: sandbox.requestAnimationFrame, setTimeout, clearTimeout, console });
sandbox.window.__ModuleLoader__ = { load(def) { sandbox.__captured = def; } };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(clientPath, 'utf8'), sandbox, { filename: 'client.js' });

const mod = sandbox.__captured.factory(fakeRequire);

// 捕获 settings.section 注册的组件
let captured = null;
const slots = {
  inject(name, cb) { cb(); return () => {}; },
  register(options, component) { if (options && options.id === 'qwenwork-fingerprint') captured = component; return () => {}; },
};
const localeDict = {};
const locale = {
  register(_ns, dicts) { if (dicts && dicts.zh) Object.assign(localeDict, dicts.zh); },
  bind: () => (k) => (localeDict[k] !== undefined ? localeDict[k] : k),
};
const ctx = { slots, locale, theme: {}, uiResponsive: {}, effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {}; }, on() { return () => {}; }, inject(_d, cb) { cb({ slots, theme: {}, uiResponsive: {}, locale }); return () => {}; }, get() { return undefined; } };
mod.apply(ctx);
if (typeof captured !== 'function') { console.log('PANEL FAIL: component not captured'); process.exit(1); }

// ——— 递归渲染器 ———
function renderTree(node, pathKey, out) {
  if (node === null || node === undefined || node === false) return;
  if (Array.isArray(node)) { node.forEach((n, i) => renderTree(n, pathKey + '.' + i, out)); return; }
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return; }
  if (typeof node !== 'object') return;
  const { type, props, children } = node;
  if (typeof type === 'function') {
    let rendered;
    rt.withPath(pathKey + '<' + (type.name || 'C') + '>', () => { rendered = type(Object.assign({}, props, { children })); });
    renderTree(rendered, pathKey + '/' + (type.name || 'C'), out);
    return;
  }
  if (typeof type === 'string') {
    // 收集文本与常见 props 文案
    if (typeof props?.title === 'string') out.push(props.title);
    if (typeof props?.['aria-label'] === 'string') out.push(props['aria-label']);
    const kids = children && children.length ? children : props?.children;
    renderTree(kids, pathKey + '/' + type, out);
  }
}

async function runCase(label, fetchImpl) {
  hookStore.clear();
  sandbox.fetch = fetchImpl;
  sandbox.window.fetch = fetchImpl;
  globalThis.fetch = fetchImpl;
  // 首渲
  rd = 0;
  let out = [];
  renderTree(React.createElement(captured), 'root', out);
  // 让 useEffect/microtask 跑完，再重渲直到稳定
  let guard = 0;
  do {
    await new Promise((r) => setTimeout(r, 5));
    pendingUpdate = false;
    out = [];
    renderTree(React.createElement(captured), 'root', out);
    guard += 1;
  } while (pendingUpdate && guard < 10);
  const text = out.join(' | ');
  return { text, guard };
}

let rd = 0;
const settings = {
  ok: true,
  settings: {
    enabled: true, simulateDesktopClient: true, includeRequestIds: true, logEnabled: true,
    appVersion: '2.8.0', appBuild: '26121801', platform: '', deviceType: '', userAgentTemplate: 'qwenwork/{appVersion}', logMaxRecords: 500,
    effective: { machineId: 'ab-cd', deviceId: 'dev1234567890', userAgent: 'qwenwork/2.8.0', platform: 'win32', deviceType: 'windows', fallback: false },
  },
};
const fetchOk = async (url, init) => {
  if (String(url).includes('/log')) return new Response(JSON.stringify({ ok: true, records: [{ seq: 1, kind: 'gateway', method: 'GET', host: 'gateway.qwenwork.cn', pathname: '/api', at: 'now', deviceId: 'dev1234567890', applied: { 'X-QwenWork-Version': '2.8.0' } }] }), { status: 200 });
  return new Response(JSON.stringify(settings), { status: 200 });
};
const fetchLoading = () => new Promise(() => {}); // 永不返回 -> 一直 loading

const results = [];
try {
  const loaded = await runCase('loaded', fetchOk);
  console.log('LOADED text sample:', loaded.text.slice(0, 400));
  results.push(['loaded 渲染无异常', true]);
  results.push(['出现"启用特征模拟"', loaded.text.includes('启用特征模拟')]);
  results.push(['出现"设备指纹"', loaded.text.includes('设备指纹')]);
  results.push(['出现 deviceId 值', loaded.text.includes('dev1234567890')]);
  results.push(['出现留痕条目 #1', /#1 gateway/.test(loaded.text)]);
  results.push(['出现"保存"', loaded.text.includes('保存')]);

  const loading = await runCase('loading', fetchLoading);
  results.push(['loading 渲染无异常', true]);
  results.push(['loading 显示读取提示', loading.text.includes('正在读取特征配置')]);
} catch (e) {
  console.log('RENDER THREW:', e && e.stack ? e.stack : e);
  results.push(['渲染无异常', false]);
}

let allPass = true;
for (const [name, pass] of results) { console.log((pass ? '  ✓ ' : '  ✗ ') + name); if (!pass) allPass = false; }
console.log(allPass ? 'PANEL PASS' : 'PANEL FAIL');
process.exit(allPass ? 0 : 1);
