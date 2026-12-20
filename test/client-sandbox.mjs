// 在浏览器式沙箱里真正执行 client.js，并调用 apply(ctx)：
// 验证派生后的客户端 bundle 能注册 base 面板（settings.section / 额度胶囊）与新增的特征分区。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientPath = path.resolve(here, '..', 'client.js');

function makeReact() {
  const cache = new Map();
  const hook = (v) => v;
  const React = {
    createElement: (...args) => ({ __el: true, args }),
    cloneElement: (el) => el,
    Fragment: 'Fragment',
    createContext: (def) => ({
      __ctx: true,
      _currentValue: def,
      Provider: (props) => props.children,
      Consumer: (props) => props.children,
    }),
    useContext: (ctx) => (ctx && ctx._currentValue),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useRef: (init) => ({ current: init }),
    useReducer: (r, init) => [init, () => {}],
    forwardRef: (fn) => fn,
    memo: (fn) => fn,
    useSyncExternalStore: (_s, get) => get(),
    useId: () => 'id',
    Children: { map: (c) => c, toArray: (c) => (Array.isArray(c) ? c : [c]), only: (c) => c },
    isValidElement: () => false,
    version: '19.0.0',
  };
  void hook;
  void cache;
  return React;
}

const jsxRuntime = {
  jsx: (...args) => ({ __el: true, args }),
  jsxs: (...args) => ({ __el: true, args }),
  Fragment: 'Fragment',
};

const react = makeReact();
function fakeRequire(id) {
  if (id === 'react') return react;
  if (id === 'react/jsx-runtime') return jsxRuntime;
  if (id === 'react-dom') return { createPortal: (c) => c };
  throw new Error('unexpected require: ' + id);
}

const registered = [];
const injected = [];
const effectDisposers = [];

const slots = {
  inject(name, cb) {
    injected.push(name);
    const release = cb();
    return typeof release === 'function' ? release : () => {};
  },
  register(options, component) {
    registered.push({ name: options && options.name, id: options && options.id, hasComponent: typeof component === 'function' });
    return () => {};
  },
};

const locale = {
  register() {},
  bind() { return (key) => key; },
};

const ctx = {
  slots,
  locale,
  theme: {},
  uiResponsive: {},
  effect(fn) {
    const d = fn();
    effectDisposers.push(typeof d === 'function' ? d : () => {});
    return () => {};
  },
  on() { return () => {}; },
  inject(deps, cb) {
    cb({ slots, theme: {}, uiResponsive: {}, locale });
    return () => {};
  },
  get() { return undefined; },
};

const sandbox = {
  window: {},
  document: {
    head: { append() {}, appendChild() {} },
    body: { append() {}, appendChild() {} },
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }),
    createTextNode: () => ({}),
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  },
  navigator: { userAgent: 'node', language: 'zh-CN', platform: 'Win32' },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  requestAnimationFrame: (cb) => setTimeout(cb, 0),
  cancelAnimationFrame: () => {},
  setTimeout,
  clearTimeout,
  console,
  URL,
  URLSearchParams,
  TextDecoder,
  TextEncoder,
  AbortController,
  fetch: async () => new Response('{}', { status: 200 }),
};
sandbox.window.document = sandbox.document;
sandbox.window.navigator = sandbox.navigator;
sandbox.window.matchMedia = sandbox.matchMedia;
sandbox.window.getComputedStyle = sandbox.getComputedStyle;
sandbox.window.requestAnimationFrame = sandbox.requestAnimationFrame;
sandbox.window.setTimeout = setTimeout;
sandbox.window.clearTimeout = clearTimeout;
sandbox.window.console = console;
sandbox.window.__ModuleLoader__ = {
  load(def) {
    sandbox.__captured = def;
  },
};

const code = fs.readFileSync(clientPath, 'utf8');
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'client.js' });

const def = sandbox.__captured;
console.log('MODULE LOADED, id =', def && def.id);
const mod = def.factory(fakeRequire);
console.log('FACTORY EXPORTS: name =', mod.name, '| inject =', JSON.stringify(mod.inject), '| apply =', typeof mod.apply);

let failed = false;
try {
  mod.apply(ctx);
  console.log('CLIENT APPLY OK');
  console.log('  injected slots:', [...new Set(injected)].join(', '));
  console.log('  registered entries:');
  for (const r of registered) console.log('    -', r.name, '/', r.id, '| component:', r.hasComponent);
  const hasSettings = registered.some((r) => r.id === 'qwenwork-fingerprint');
  const hasBaseSettings = registered.some((r) => r.name === 'settings.section' && r.id !== 'qwenwork-fingerprint');
  const hasComposer = registered.some((r) => r.name === 'conversation.input.right');
  console.log('  fingerprint section:', hasSettings, '| base settings section:', hasBaseSettings, '| composer quota:', hasComposer);
  const pass = hasSettings && hasBaseSettings && hasComposer;
  console.log(pass ? 'CLIENT PASS' : 'CLIENT FAIL');
  failed = !pass;
} catch (error) {
  console.log('CLIENT APPLY FAILED:', error && error.stack ? error.stack : error);
  failed = true;
}
for (const d of effectDisposers) {
  try { d(); } catch { /* ignore */ }
}
setTimeout(() => process.exit(failed ? 1 : 0), 50);
