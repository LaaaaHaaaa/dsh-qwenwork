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
  useEffect(fn) {
    const cell = take(() => ({ ran: false }));
    if (!cell.ran) {
      cell.ran = true;
      queueMicrotask(() => {
        try {
          fn();
        } catch (e) {
          cell.error = e;
        }
      });
    }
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

async function renderPanel(payload) {
  hookStore.clear();
  pendingUpdate = false;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(payload), { status: 200 });
  try {
    let tree = null;
    let guard = 0;
    do {
      pendingUpdate = false;
      tree = withPath('root', () => TaskCenterPanel({ t }));
      await new Promise((r) => setTimeout(r, 5));
      guard += 1;
    } while (pendingUpdate && guard < 12);
    // 最后一次稳定渲染（把异步 load 的结果反映到树里）
    pendingUpdate = false;
    tree = withPath('root', () => TaskCenterPanel({ t }));
    return { tree, text: renderText(tree).join(' | ') };
  } finally {
    globalThis.fetch = prevFetch;
  }
}

const baseTask = {
  description: '',
  benefits: [{ type: 'POINTS', quantity: 30, name: '积分奖励' }],
  launch: { web: 'https://qwenwork.cn/app?task_id=x', desktop: '' },
  lotteryUrl: '',
  shareUrl: '',
  claimed: false,
  claimable: false,
};

const tasks = [
  { ...baseTask, id: 't_web', name: '网页可做任务', state: 'available', action: 'start', platform: [] },
  { ...baseTask, id: 't_desktop', name: '仅客户端任务', state: 'available', action: 'start', platform: ['desktop'] },
  {
    ...baseTask,
    id: 't_lottery',
    name: '抽奖任务',
    state: 'completed',
    action: 'goDraw',
    platform: ['desktop'],
    benefits: [{ type: 'LOTTERY_CHANCE', quantity: 1, name: '抽奖券' }],
    lotteryUrl: 'https://qwenwork.cn/marketing-pages/task-center/lottery?campaignAlias=task-center&lottery_id=cj_1',
    lottery: { id: 'cj_1', chances: 1 },
  },
  { ...baseTask, id: 't_done', name: '已完成任务', state: 'completed', action: 'completed', platform: [] },
  { ...baseTask, id: 't_claim', name: '待领取任务', state: 'available', action: 'claim', platform: [], claimable: true },
  { ...baseTask, id: 't_claimed', name: '已领取任务', state: 'completed', action: 'claimed', platform: [], claimed: true },
];
const payload = {
  ok: true,
  siteId: 'cn',
  campaign: { name: '任务中心', description: 'desc' },
  tasks,
  summary: { total: tasks.length, completed: 3, available: 3, claimable: 1, soldOut: 0, pointsEarned: 30 },
};

const results = [];
const check = (name, cond, extra = '') => {
  results.push([name, !!cond]);
  if (!cond) console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
};

const { tree, text } = await renderPanel(payload);

check('抽咖啡活动广告置顶显示', text.startsWith('千问办公 × 古茗 · 抽咖啡'), text.slice(0, 80));
check('广告文案包含抽奖规则提示', text.includes('完成 3 个「抽咖啡」任务可获抽奖券') && text.includes('有机会抽中古茗爆款咖啡券'));

function collectTypes(node, out = []) {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const n of node) collectTypes(n, out);
    return out;
  }
  if (typeof node !== 'object') return out;
  out.push(node.type);
  const kids = node.children && node.children.length ? node.children : node.props?.children;
  collectTypes(kids, out);
  return out;
}
const promoTree = tree.children[0];
const promoNames = [];
for (const type of collectTypes(promoTree)) {
  if (typeof type === 'function') promoNames.push(type.name);
  else if (type === 'button') promoNames.push('button');
}
check('广告位不含按钮', promoNames.includes('Button') === false && promoNames.includes('button') === false, promoNames.join(','));

const web = rowText(tree, 't_web');
const desktop = rowText(tree, 't_desktop');
const lottery = rowText(tree, 't_lottery');
const done = rowText(tree, 't_done');
const claim = rowText(tree, 't_claim');
const claimed = rowText(tree, 't_claimed');

check('每行都渲染出来', [web, desktop, lottery, done, claim, claimed].every((x) => typeof x === 'string' && x.length > 0));
check('全平台任务：浏览器发起为主按钮', web.includes('在浏览器发起'), web);
check('全平台任务：不再显示客户端发起按钮', !web.includes('在客户端发起'), web);
check('仅客户端任务：只显示客户端发起', desktop.includes('在客户端发起') && !desktop.includes('在浏览器发起'), desktop);
check('仅客户端任务：带「仅客户端」标签', desktop.includes('仅客户端'), desktop);
check('抽奖型已完成：去抽奖而非领取奖励', lottery.includes('已完成') && lottery.includes('去抽奖') && !lottery.includes('领取奖励'), lottery);
check('普通已完成：无领取奖励按钮', done.includes('已完成') && !done.includes('领取奖励'), done);
check('REWARD_CLAIM 待领取：显示待领取 + 领取奖励', claim.includes('待领取') && claim.includes('领取奖励'), claim);
check('REWARD_CLAIM 已领取：显示已领取且不再有领取奖励', claimed.includes('已领取') && !claimed.includes('领取奖励'), claimed);
check('有可领取任务时才显示一键领取', text.includes('一键领取 (1)'), 'header');

// 没有可领取任务时不显示「一键领取」
const noClaim = await renderPanel({
  ...payload,
  tasks: tasks.filter((x) => x.id !== 't_claim'),
  summary: { total: 5, completed: 3, available: 2, claimable: 0, soldOut: 0, pointsEarned: 30 },
});
check('无可领取任务时不显示一键领取', !noClaim.text.includes('一键领取'));

let pass = true;
for (const [name, ok] of results) {
  console.log((ok ? '  ✓ ' : '  ✗ ') + name);
  if (!ok) pass = false;
}
console.log(pass ? 'UI-RENDER PASS' : 'UI-RENDER FAIL');
process.exit(pass ? 0 : 1);
