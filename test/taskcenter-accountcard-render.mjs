// 渲染 TaskCenterPanel 并检查「按账号卡片 + 展开明细 + 广告按钮」是否真正可见。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const client = fs.readFileSync(path.resolve(here, '..', 'client.js'), 'utf8');
const start = client.indexOf('function TaskCenterPanel({ t }) {');
const nameAt = client.indexOf('var name = "dsh-qwenwork";');
const source = client.slice(start, nameAt).trimEnd();

const zhStart = client.indexOf('  tabTaskCenter: "任务中心",');
const enStart = client.indexOf('var en = {');
const dict = {};
for (const m of client.slice(zhStart, enStart).matchAll(/^\s+(tc\w+):\s+"([^"]*)",\s*$/gm)) dict[m[1]] = m[2];
const t = (k) => (dict[k] !== undefined ? dict[k] : k);

const hookStore = new Map();
let pendingUpdate = false, currentPath = '', slot = 0;
function withPath(p, fn) { const pp = currentPath, ps = slot; currentPath = p; slot = 0; try { return fn(); } finally { currentPath = pp; slot = ps; } }
function take(f) { const k = currentPath + '#' + slot; slot++; if (!hookStore.has(k)) hookStore.set(k, f()); return hookStore.get(k); }
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
  useState(init) { const c = take(() => ({ v: typeof init === 'function' ? init() : init })); return [c.v, (n) => { const v = typeof n === 'function' ? n(c.v) : n; if (v !== c.v) { c.v = v; pendingUpdate = true; } }]; },
  useCallback(fn) { return take(() => fn); },
  useEffect(fn, deps) { const c = take(() => ({ deps: undefined })); const same = Array.isArray(deps) && Array.isArray(c.deps) && deps.length === c.deps.length && deps.every((d, i) => d === c.deps[i]); if (same) return; c.deps = deps; queueMicrotask(() => { try { fn(); } catch (e) {} }); },
  useRef(init) { return take(() => ({ current: init })); },
};
const fakeRequire = (id) => { if (id === 'react') return React; throw new Error('unexpected require: ' + id); };
function Button(props) { return React.createElement('button', { disabled: props.disabled === true, onClick: props.onClick }, props.children); }
function Tag(props) { return React.createElement('span', null, props.children); }
function Notice(props) { return React.createElement('div', null, props.children); }

const factory = new Function('Button', 'Notice', 'Tag', 'require', source + '\nreturn TaskCenterPanel;');
const TaskCenterPanel = factory(Button, Notice, Tag, fakeRequire);

function renderText(node, out = []) {
  if (node === null || node === undefined || node === false) return out;
  if (Array.isArray(node)) { for (const n of node) renderText(n, out); return out; }
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out; }
  if (typeof node !== 'object') return out;
  const { type, props, children } = node;
  if (typeof type === 'function') { renderText(type(Object.assign({}, props, { children })), out); return out; }
  if (typeof type === 'string') renderText(children && children.length ? children : props?.children, out);
  return out;
}
function findAllButtons(node, out = []) {
  if (!node) return out;
  if (Array.isArray(node)) { for (const n of node) findAllButtons(n, out); return out; }
  if (typeof node !== 'object') return out;
  // Button 组件 或 原生 button（带 aria-expanded / onClick）
  if (node.type === Button || node.type === 'button') out.push(node);
  const kids = node.children && node.children.length ? node.children : node.props?.children;
  findAllButtons(kids, out);
  return out;
}

async function settlePanel(fetchImpl) {
  hookStore.clear(); pendingUpdate = false;
  const prev = globalThis.fetch; globalThis.fetch = fetchImpl;
  try {
    let tree = null, guard = 0;
    do { pendingUpdate = false; tree = withPath('root', () => TaskCenterPanel({ t })); await new Promise((r) => setTimeout(r, 5)); guard++; } while (pendingUpdate && guard < 15);
    return tree;
  } finally { globalThis.fetch = prev; }
}

const emptyList = { ok: true, siteId: 'cn', campaign: { name: '任务中心' }, tasks: [], summary: { total: 0 }, account: { id: 'a', name: 'A' } };
const progressPayload = {
  ok: true, dailyLimit: 3,
  accounts: [
    { accountId: 'a', name: '87745bk', today: 3, todayPoints: 90, pending: 26, total: 33, completed: 7, todayTasks: [
      { id: 't1', name: '把想说的话写得清楚得体', points: 30, lotteryChances: 0, coupons: 0, completionMessage: '已获得 30 积分' },
      { id: 't2', name: '把一场会议准备得更有效', points: 30, lotteryChances: 0, coupons: 0, completionMessage: '已获得 30 积分' },
    ], dailyLimit: 3, error: null },
    { accountId: 'b', name: '2025x52', today: 0, todayPoints: 0, pending: 29, total: 33, completed: 4, todayTasks: [], dailyLimit: 3, error: null },
  ],
};
const fetchImpl = async (url) => {
  const u = String(url);
  if (u.includes('/accounts-progress')) return new Response(JSON.stringify(progressPayload), { status: 200 });
  if (u.includes('/auto-status')) return new Response(JSON.stringify({ ok: true, enabled: true, hour: 9, running: false, lastResult: { totalCompleted: 3 } }), { status: 200 });
  if (u.includes('/progress')) return new Response(JSON.stringify({ ok: true, today: 3, dailyLimit: 3 }), { status: 200 });
  if (u.includes('/accounts')) return new Response(JSON.stringify({ ok: true, accounts: [] }), { status: 200 });
  return new Response(JSON.stringify(emptyList), { status: 200 });
};

const results = [];
const check = (n, c, e = '') => { results.push([n, !!c]); if (!c) console.log('  ✗ ' + n + (e ? ' — ' + e : '')); };

const tree = await settlePanel(fetchImpl);
const text = renderText(tree).join(' | ');
check('显示账号卡片：账号名', text.includes('87745bk') && text.includes('2025x52'), text.slice(0, 200));
check('卡片含今日已完成/获得积分/待完成指标', text.includes('今日已完成') && text.includes('获得积分') && text.includes('待完成'), text.slice(0, 300));
check('卡片含总进度', text.includes('总进度'), text.slice(0, 300));
check('默认折叠显示「展开明细」', text.includes('展开明细'));
check('广告含「去客户端抽奖」', text.includes('去客户端抽奖'));
check('显示自动完成徽标与手动执行', text.includes('每天 9:00 自动完成') && text.includes('手动执行'));

// 展开第一个账号的明细
const expandBtn = findAllButtons(tree).find((b) => renderText(b).join('').includes('展开明细'));
check('找到展开按钮', !!expandBtn);
if (expandBtn) {
  expandBtn.props.onClick();
  const tree2 = withPath('root', () => TaskCenterPanel({ t }));
  const text2 = renderText(tree2).join(' | ');
  check('展开后显示已完成任务明细', text2.includes('把想说的话写得清楚得体') && text2.includes('+30'), text2.slice(0, 300));
  check('展开后按钮变「收起明细」', text2.includes('收起明细'));
}

let pass = true;
for (const [n, ok] of results) { console.log((ok ? '  ✓ ' : '  ✗ ') + n); if (!ok) pass = false; }
console.log(pass ? 'ACCOUNT-CARD-RENDER PASS' : 'ACCOUNT-CARD-RENDER FAIL');
process.exit(pass ? 0 : 1);
