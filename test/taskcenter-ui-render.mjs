// 渲染 client.js 里的 TaskCenterPanel，回归两条用户反馈：
//  1) 已完成任务不再出现可点的「领取奖励」（抽奖类显示「去抽奖」，REWARD_CLAIM 未领才显示「领取奖励」）
//  2) 浏览器可直接完成的任务主按钮是「在浏览器发起」，只有允许 desktop 的任务才出现「在客户端发起」
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientPath = path.resolve(here, '..', 'client.js');
const client = fs.readFileSync(clientPath, 'utf8');

// 提取 TaskCenterPanel 函数源码（snippet 以 var name 收尾）
const start = client.indexOf('function TaskCenterPanel({ t }) {');
const nameAt = client.indexOf('var name = "dsh-qwenwork";');
if (start < 0 || nameAt < 0) {
  console.log('UI-RENDER FAIL: TaskCenterPanel not found');
  process.exit(1);
}
const source = client.slice(start, nameAt).trimEnd();

// 从 zh 词典提取 tc* 文案
const zhStart = client.indexOf('  tabTaskCenter: "任务中心",');
const enStart = client.indexOf('var en = {');
const zhBlock = client.slice(zhStart, enStart);
const dict = {};
for (const m of zhBlock.matchAll(/^\s+(tc\w+):\s+"([^"]*)",\s*$/gm)) dict[m[1]] = m[2];
const t = (key) => (dict[key] !== undefined ? dict[key] : key);

// ——— 迷你 hook 运行时 ———
const hookStore = new Map();
let pendingUpdate = false;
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
  useCallback(fn) {
    return take(() => fn);
  },
  useEffect(fn, deps) {
    // 依赖变化时重跑，并先执行上一次的清理，贴近真实 effect 语义
    // （账号被移除后的回退 effect 依赖这个）。
    const cell = take(() => ({ deps: undefined, cleanup: undefined, pending: null }));
    const sameDeps =
      Array.isArray(deps) && Array.isArray(cell.deps) &&
      deps.length === cell.deps.length && deps.every((d, i) => d === cell.deps[i]);
    if (sameDeps) return;
    cell.deps = deps;
    if (typeof cell.cleanup === 'function') {
      try { cell.cleanup(); } catch { /* ignore */ }
      cell.cleanup = undefined;
    }
    cell.pending = () => {
      try {
        const cleanup = fn();
        cell.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
      } catch (e) {
        cell.error = e;
      }
    };
    queueMicrotask(cell.pending);
  },
  useRef(init) {
    return take(() => ({ current: init }));
  },
};
function fakeRequire(id) {
  if (id === 'react') return React;
  throw new Error('unexpected require: ' + id);
}

function Button(props) {
  return React.createElement('button', { disabled: props.disabled === true }, props.children);
}
function Tag(props) {
  return React.createElement('span', null, props.children);
}
function Notice(props) {
  return React.createElement('div', null, props.children);
}

// eslint-disable-next-line no-new-func
const factory = new Function('Button', 'Notice', 'Tag', 'require', source + '\nreturn TaskCenterPanel;');
const TaskCenterPanel = factory(Button, Notice, Tag, fakeRequire);

// ——— 渲染与断言工具 ———
function walk(node, visit) {
  if (node === null || node === undefined || node === false) return;
  if (Array.isArray(node)) {
    for (const n of node) walk(n, visit);
    return;
  }
  if (typeof node !== 'object') return;
  const { type, props, children } = node;
  if (typeof type === 'function') {
    walk(type(Object.assign({}, props, { children })), visit);
    return;
  }
  visit(node);
  walk(children && children.length ? children : props?.children, visit);
}

function findSelect(node) {
  let hit = null;
  walk(node, (n) => {
    if (!hit && n.type === 'select' && n.props && n.props['aria-label'] === '账号') hit = n;
  });
  return hit;
}

function optionLabels(select) {
  if (!select) return [];
  const out = [];
  walk(select, (n) => {
    if (n.type === 'option') out.push({ value: n.props.value, text: renderText(n).join('') });
  });
  return out;
}

/** 找到 Button 组件节点本身（保留 props.onClick，不展开成内部 button）。 */
function findButton(node, text) {
  let hit = null;
  const visit = (n) => {
    if (hit || n === null || n === undefined || n === false) return;
    if (Array.isArray(n)) {
      for (const item of n) visit(item);
      return;
    }
    if (typeof n !== 'object') return;
    if (n.type === Button && renderText(n).join('').includes(text)) {
      hit = n;
      return;
    }
    visit(n.children && n.children.length ? n.children : n.props?.children);
  };
  visit(node);
  return hit;
}

function renderText(node, out = []) {
  if (node === null || node === undefined || node === false) return out;
  if (Array.isArray(node)) {
    for (const n of node) renderText(n, out);
    return out;
  }
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (typeof node !== 'object') return out;
  const { type, props, children } = node;
  if (typeof type === 'function') {
    renderText(type(Object.assign({}, props, { children })), out);
    return out;
  }
  if (typeof type === 'string') {
    renderText(children && children.length ? children : props?.children, out);
  }
  return out;
}

function findRow(node, id) {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findRow(n, id);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof node !== 'object') return null;
  if (node.props && node.props.key === id) return node;
  const kids = node.children && node.children.length ? node.children : node.props?.children;
  return findRow(kids, id);
}

function rowText(tree, id) {
  const row = findRow(tree, id);
  if (!row) return null;
  return renderText(row).join(' ');
}

async function renderPanel(payload, accountsPayload = { ok: true, accounts: [] }) {
  hookStore.clear();
  pendingUpdate = false;
  const prevFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    requests.push({ url: target, method: init?.method ?? 'GET', body: init?.body ? String(init.body) : null });
    if (target.includes('/accounts')) return new Response(JSON.stringify(accountsPayload), { status: 200 });
    return new Response(JSON.stringify(payload), { status: 200 });
  };
  try {
    const tree = await settle();
    return { tree, text: renderText(tree).join(' | '), requests };
  } finally {
    globalThis.fetch = prevFetch;
  }
}

/** 反复渲染到没有新的状态更新为止，返回最终稳定树。 */
async function settle(limit = 12) {
  let tree = null;
  let guard = 0;
  do {
    pendingUpdate = false;
    tree = withPath('root', () => TaskCenterPanel({ t }));
    await new Promise((r) => setTimeout(r, 5));
    guard += 1;
  } while (pendingUpdate && guard < limit);
  pendingUpdate = false;
  return withPath('root', () => TaskCenterPanel({ t }));
}

// —— 新的按账号视图：广告 + 自动完成状态条 + 账号卡片（含骨架屏）——
// 任务列表 / 筛选 / 账号下拉 均已移除，这里验证它们不再出现、且核心区块正常。
const results = [];
const check = (name, cond, extra = '') => {
  results.push([name, !!cond]);
  if (!cond) console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
};

// 进度 payload（按账号）
const progressPayload = {
  ok: true,
  dailyLimit: 3,
  accounts: [
    {
      accountId: 'a', name: '87745bk', today: 3, todayPoints: 90, pending: 26, total: 33, completed: 7,
      dailyLimit: 3, error: null,
      todayTasks: [
        { id: 't1', name: '把想说的话写得清楚得体', points: 30, lotteryChances: 0, coupons: 0, completionMessage: '已获得 30 积分' },
        { id: 't2', name: '把一场会议准备得更有效', points: 30, lotteryChances: 0, coupons: 0, completionMessage: '已获得 30 积分' },
      ],
    },
    { accountId: 'b', name: '2025x52', today: 0, todayPoints: 0, pending: 29, total: 33, completed: 4, dailyLimit: 3, error: null, todayTasks: [] },
  ],
};

// 任务中心接口返回（已不再渲染任务列表，给最小可用结构）
const listPayload = { ok: true, siteId: 'cn', campaign: { name: '任务中心' }, tasks: [], summary: { total: 0 }, account: { id: 'a', name: 'A' } };

function makeFetch(progress) {
  const requests = [];
  const impl = async (url) => {
    const u = String(url);
    requests.push(u);
    if (u.includes('/accounts-progress')) return new Response(JSON.stringify(progress), { status: 200 });
    if (u.includes('/auto-status')) return new Response(JSON.stringify({ ok: true, enabled: true, hour: 9, running: false, lastResult: { totalCompleted: 3 } }), { status: 200 });
    if (u.includes('/progress')) return new Response(JSON.stringify({ ok: true, today: 3, dailyLimit: 3 }), { status: 200 });
    if (u.includes('/accounts')) return new Response(JSON.stringify({ ok: true, accounts: [] }), { status: 200 });
    return new Response(JSON.stringify(listPayload), { status: 200 });
  };
  return { impl, requests };
}

async function render(progress) {
  const { impl, requests } = makeFetch(progress);
  const prev = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    const tree = await settle();
    return { tree, text: renderText(tree).join(' | '), requests };
  } finally {
    globalThis.fetch = prev;
  }
}

function findAll(node, pred, out = []) {
  if (!node) return out;
  if (Array.isArray(node)) { for (const n of node) findAll(n, pred, out); return out; }
  if (typeof node !== 'object') return out;
  if (pred(node)) out.push(node);
  const kids = node.children && node.children.length ? node.children : node.props?.children;
  findAll(kids, pred, out);
  return out;
}

// 1) 载入完成后的正常视图
const ready = await render(progressPayload);
check('广告置顶显示', ready.text.startsWith('千问办公 × 古茗 · 抽咖啡'), ready.text.slice(0, 60));
check('广告含「去客户端抽奖」', ready.text.includes('去客户端抽奖'));
check('自动完成状态条 + 手动执行', ready.text.includes('每天 9:00 自动完成') && ready.text.includes('手动执行'));
check('账号卡片显示账号名', ready.text.includes('87745bk') && ready.text.includes('2025x52'));
check('卡片指标：今日已完成/获得积分/待完成/总进度',
  ready.text.includes('今日已完成') && ready.text.includes('获得积分') && ready.text.includes('待完成') && ready.text.includes('总进度'));
check('默认折叠显示「展开明细」', ready.text.includes('展开明细'));
// 已移除：任务列表 / 筛选 / 账号下拉 / 汇总卡
check('已移除任务筛选（全部/可发起/已完成）', !ready.text.includes('可发起 29') && !ready.text.includes('已完成 3'));
check('已移除账号下拉', !ready.requests.some((u) => u.includes('accountId=')));
check('已移除「当前显示账号」汇总', !ready.text.includes('当前显示账号'));

// 2) 展开明细
const expandBtn = findAll(ready.tree, (n) => (n.type === 'button' || n.type === Button) && renderText(n).join('').includes('展开明细'))[0];
check('找到展开按钮', !!expandBtn);
if (expandBtn) {
  expandBtn.props.onClick();
  const tree2 = withPath('root', () => TaskCenterPanel({ t }));
  const text2 = renderText(tree2).join(' | ');
  check('展开后显示今日已完成明细', text2.includes('把想说的话写得清楚得体') && text2.includes('+30'), text2.slice(0, 200));
  check('展开后变「收起明细」', text2.includes('收起明细'));
}

// 3) 载入中：账号区块显示骨架屏（不空白），且不渲染真实账号名
{
  let release;
  const gate = new Promise((r) => { release = r; });
  const prev = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/accounts-progress')) { await gate; return new Response(JSON.stringify(progressPayload), { status: 200 }); }
    if (u.includes('/auto-status')) return new Response(JSON.stringify({ ok: true, enabled: true, hour: 9, running: false, lastResult: null }), { status: 200 });
    if (u.includes('/progress')) return new Response(JSON.stringify({ ok: true, today: 0, dailyLimit: 3 }), { status: 200 });
    if (u.includes('/accounts')) return new Response(JSON.stringify({ ok: true, accounts: [] }), { status: 200 });
    return new Response(JSON.stringify(listPayload), { status: 200 });
  };
  try {
    // 渲染一次但不放行 accounts-progress，模拟载入中
    hookStore.clear(); pendingUpdate = false;
    withPath('root', () => TaskCenterPanel({ t }));
    await new Promise((r) => setTimeout(r, 10));
    const loadingTree = withPath('root', () => TaskCenterPanel({ t }));
    const skeletons = findAll(loadingTree, (n) => n && n.props && (n.props['aria-busy'] === 'true' || n.props['aria-label'] === t('tcAccountProgressLoading')));
    const loadingText = renderText(loadingTree).join(' | ');
    check('载入中账号区块渲染骨架屏', skeletons.length >= 1, 'skeletons=' + skeletons.length);
    check('载入中不显示真实账号名', !loadingText.includes('87745bk'));
    release();
  } finally {
    globalThis.fetch = prev;
  }
}

let pass = true;
for (const [name, ok] of results) { console.log((ok ? '  ✓ ' : '  ✗ ') + name); if (!ok) pass = false; }
console.log(pass ? 'UI-RENDER PASS' : 'UI-RENDER FAIL');
process.exit(pass ? 0 : 1);
