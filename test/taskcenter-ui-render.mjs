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

// —— 多账号：账号下拉只改变「看哪个账号」，读写都带所选账号 ——
const accountList = {
  ok: true,
  accounts: [
    { id: 'acc-a', name: 'Alice', selected: true, reauthRequired: false },
    { id: 'acc-b', name: 'Bob', selected: false, reauthRequired: false },
    { id: 'acc-dead', name: 'Carol', selected: false, reauthRequired: true },
  ],
};
const single = await renderPanel(payload, { ok: true, accounts: [accountList.accounts[0]] });
check('单账号时不显示账号下拉', findSelect(single.tree) === null);

const multi = await renderPanel(payload, accountList);
const select = findSelect(multi.tree);
check('多账号时显示账号下拉', select !== null);
const labels = optionLabels(select);
check('下拉含自动选号与全部账号', labels.map((o) => o.value).join(',') === ',acc-a,acc-b,acc-dead', JSON.stringify(labels));
check('下拉标注当前使用与需重新登录', labels[1].text.includes('Alice') && labels[1].text.includes('当前使用') && labels[3].text.includes('Carol') && labels[3].text.includes('需重新登录'), JSON.stringify(labels));
check('默认按自动选号读取（不带 accountId）', multi.requests.some((r) => r.url === '/plugins/dsh-qwenwork/task-center') && !multi.requests.some((r) => r.url.includes('accountId=')));
check('面板同时读取账号列表', multi.requests.some((r) => r.url.includes('/accounts?site=cn')));

// 切换到 Bob 后重新读取该账号的进度；随后领取也带上所选账号。
// 整个交互期间保持 mock fetch 挂载，避免打到真实网络。
hookStore.clear();
pendingUpdate = false;
const prevFetch = globalThis.fetch;
const switchedRequests = [];
globalThis.fetch = async (url, init) => {
  const target = String(url);
  switchedRequests.push({ url: target, method: init?.method ?? 'GET', body: init?.body ? String(init.body) : null });
  if (target.includes('/accounts')) return new Response(JSON.stringify(accountList), { status: 200 });
  const account = target.includes('accountId=acc-b')
    ? { id: 'acc-b', name: 'Bob', explicit: true }
    : { id: 'acc-a', name: 'Alice', explicit: false };
  return new Response(JSON.stringify({ ...payload, account }), { status: 200 });
};
try {
  const initial = await settle();
  const firstSelect = findSelect(initial);
  check('交互前已有多账号下拉', firstSelect !== null);
  firstSelect.props.onChange({ target: { value: 'acc-b' } });
  const afterSwitch = await settle();
  const afterSelect = findSelect(afterSwitch);
  check('切换后下拉停在所选账号', afterSelect !== null && afterSelect.props.value === 'acc-b');
  check('切换后按 accountId 重新读取', switchedRequests.some((r) => r.url === '/plugins/dsh-qwenwork/task-center?accountId=acc-b'), JSON.stringify(switchedRequests.map((r) => r.url)));
  const claimButton = findButton(findRow(afterSwitch, 't_claim'), '领取奖励');
  check('找到可领取任务的按钮', claimButton !== null);
  if (claimButton !== null) {
    claimButton.props.onClick();
    await settle();
  }
  const claimPost = switchedRequests.find((r) => r.method === 'POST' && r.url.endsWith('/claim'));
  check('领取请求带所选账号', claimPost !== undefined && JSON.parse(claimPost.body).accountId === 'acc-b', JSON.stringify(claimPost));
  check('领取后仍按所选账号刷新', switchedRequests.filter((r) => r.url.includes('accountId=acc-b')).length >= 2, JSON.stringify(switchedRequests.map((r) => r.url)));
  check('进度区标明当前显示的账号', renderText(afterSwitch).join(' ').includes('当前显示账号：Bob'), renderText(afterSwitch).join(' ').slice(0, 160));

  // 快速连切：新账号响应先到、旧账号响应后到时，只保留最后一次选择
  const release = [];
  globalThis.fetch = (url) => {
    const target = String(url);
    if (target.includes('/accounts')) return Promise.resolve(new Response(JSON.stringify(accountList), { status: 200 }));
    const id = target.includes('acc-a') ? 'acc-a' : 'acc-dead';
    const name = id === 'acc-a' ? 'Alice' : 'Carol';
    return new Promise((resolve) => {
      release.push({ id, name, resolve: () => resolve(new Response(JSON.stringify({ ...payload, account: { id, name, explicit: true } }), { status: 200 })) });
    });
  };
  findSelect(withPath('root', () => TaskCenterPanel({ t }))).props.onChange({ target: { value: 'acc-a' } });
  findSelect(withPath('root', () => TaskCenterPanel({ t }))).props.onChange({ target: { value: 'acc-dead' } });
  check('连切产生两个未完成的任务请求', release.length === 2 && release.map((r) => r.id).join(',') === 'acc-a,acc-dead', JSON.stringify(release.map((r) => r.id)));
  // 先到的是新账号（Carol），后到的是已被放弃的旧账号（Alice）
  release[1].resolve();
  await new Promise((r) => setTimeout(r, 10));
  release[0].resolve();
  const raced = await settle();
  const racedText = renderText(raced).join(' ');
  check('快速连切后只保留最后一次选择的账号', racedText.includes('当前显示账号：Carol') && !racedText.includes('当前显示账号：Alice'), racedText.slice(0, 200));
} finally {
  globalThis.fetch = prevFetch;
}

// 所选账号被移除（账号列表变空）后自动回到自动选号，不卡在 404 错误页
hookStore.clear();
pendingUpdate = false;
const removedRequests = [];
globalThis.fetch = async (url) => {
  const target = String(url);
  removedRequests.push(target);
  if (target.includes('/accounts')) {
    // 第一次读到完整列表，切换账号后的重读返回空列表（账号已被移除）
    return new Response(JSON.stringify(removedRequests.filter((u) => u.includes('/accounts')).length === 1 ? accountList : { ok: true, accounts: [] }), { status: 200 });
  }
  if (target.includes('accountId=acc-b')) {
    return new Response(JSON.stringify({ ok: false, error: 'ACCOUNT_NOT_FOUND', message: '未找到该账号' }), { status: 404 });
  }
  return new Response(JSON.stringify(payload), { status: 200 });
};
try {
  findSelect(await settle()).props.onChange({ target: { value: 'acc-b' } });
  const recovered = await settle();
  const recoveredText = renderText(recovered).join(' ');
  const lastStale = removedRequests.lastIndexOf('/plugins/dsh-qwenwork/task-center?accountId=acc-b');
  const lastAuto = removedRequests.lastIndexOf('/plugins/dsh-qwenwork/task-center');
  check('账号被移除后不再请求已删除的账号', lastStale >= 0 && lastAuto > lastStale && !recoveredText.includes('读取任务中心失败'), JSON.stringify(removedRequests));
  check('回退后仍显示任务列表而不是错误页', recoveredText.includes('网页可做任务') && !recoveredText.includes('读取任务中心失败'), recoveredText.slice(0, 200));
} finally {
  globalThis.fetch = prevFetch;
}

// 账号列表读取失败：提示但不阻断任务列表
const acctFail = await renderPanel(payload, { ok: false, message: 'boom' });
check('账号列表失败时给出提示且任务仍显示', acctFail.text.includes('读取账号列表失败') && acctFail.text.includes('网页可做任务'));

let pass = true;
for (const [name, ok] of results) {
  console.log((ok ? '  ✓ ' : '  ✗ ') + name);
  if (!ok) pass = false;
}
console.log(pass ? 'UI-RENDER PASS' : 'UI-RENDER FAIL');
process.exit(pass ? 0 : 1);
