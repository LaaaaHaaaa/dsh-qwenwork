// 渲染 client.js 里的「账号与额度」面板，验证额度、账号、余额、保活与需重新登录状态。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientPath = path.resolve(here, '..', 'client.js');
const client = fs.readFileSync(clientPath, 'utf8');

const start = client.indexOf('function AccountPoolPanel({ t, siteId = "cn", runtimeState = null, onRefreshRuntime }) {');
const nameAt = client.indexOf('var name = "dsh-qwenwork";');
if (start < 0 || nameAt < 0) {
  console.log('ACCOUNTS-UI FAIL: AccountPoolPanel not found');
  process.exit(1);
}
const source = client.slice(start, nameAt).trimEnd();

const zhStart = client.indexOf('  tabAccounts: "账号与额度",');
const enStart = client.indexOf('var en = {');
const zhBlock = client.slice(zhStart, enStart);
const dict = {};
for (const m of zhBlock.matchAll(/^\s+(ap\w+):\s+"([^"]*)",\s*$/gm)) dict[m[1]] = m[2];
const t = (key) => (dict[key] !== undefined ? dict[key] : key);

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
const factory = new Function('Button', 'Notice', 'Tag', 'require', source + '\nreturn AccountPoolPanel;');
const AccountPoolPanel = factory(Button, Notice, Tag, fakeRequire);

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

const now = Date.now();
const DAY = 24 * 3600_000;
const payload = {
  ok: true,
  siteId: 'cn',
  mode: 'auto',
  activeAccountId: null,
  selectedAccountId: 'cn-a',
  incumbentId: 'cn-a',
  keepAlive: { enabled: true, intervalMs: 900000, lastRunAt: now - 60_000, lastRunRefreshed: 1, lastRunFailed: 0 },
  accounts: [
    {
      id: 'cn-a',
      siteId: 'cn',
      name: 'Alice',
      username: 'alice',
      email: 'alice@example.com',
      selected: true,
      manualActive: false,
      reauthRequired: false,
      excludedBy: null,
      lastRefreshAt: now - 3600_000,
      lastRefreshError: null,
      balance: { ok: true, total: 120, daily: 10, monthly: 90, longterm: 20, atRiskAmount: 10, error: null },
      token: { expiresAt: new Date(now + 5 * DAY).toISOString(), hasRefreshToken: true, needsRefresh: false },
    },
    {
      id: 'cn-b',
      siteId: 'cn',
      name: 'Bob',
      username: 'bob',
      email: 'bob@example.com',
      selected: false,
      manualActive: false,
      reauthRequired: true,
      excludedBy: 'credential-rejected',
      lastRefreshAt: null,
      lastRefreshError: '续期被拒绝',
      balance: { ok: false, error: '需要重新登录' },
      token: { expiresAt: new Date(now - 1000).toISOString(), hasRefreshToken: false, needsRefresh: true },
    },
  ],
};

const quota = {
  status: 'signed-in',
  nickname: 'Alice',
  tierName: '基础版',
  remaining: 107.8,
  total: 122.5,
  usedPercentage: 12,
  wallets: { dailyBalance: 10, monthlyBalance: 80, longtermBalance: 17.8 },
  nextResetAt: '2026-12-24T08:00:00.000Z',
};

async function renderPanel(data, runtimeState = quota) {
  hookStore.clear();
  pendingUpdate = false;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(data), { status: 200 });
  try {
    let tree = null;
    let guard = 0;
    do {
      pendingUpdate = false;
      tree = withPath('root', () => AccountPoolPanel({ t, runtimeState }));
      await new Promise((r) => setTimeout(r, 5));
      guard += 1;
    } while (pendingUpdate && guard < 12);
    pendingUpdate = false;
    tree = withPath('root', () => AccountPoolPanel({ t, runtimeState }));
    return { tree, text: renderText(tree).join(' | ') };
  } finally {
    globalThis.fetch = prevFetch;
  }
}

const { text } = await renderPanel(payload);
const results = [];
const check = (name, cond, extra = '') => {
  results.push([name, !!cond]);
  if (!cond) console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
};
check('渲染账号池总额度', text.includes('账号池总额度') && text.includes('120'));
check('账号与额度合并在同一 tab', text.includes('账号与自动选号') && !text.includes('多身份'));
check('显示自动选号模式', text.includes('自动选号') && text.includes('优先使用有 72 小时内到期积分的账号'));
check('显示后台保活状态', text.includes('后台保活已开启'));
check('显示账号名与当前使用标签', text.includes('Alice') && text.includes('当前使用'));
check('显示余额明细', text.includes('总积分 120') && text.includes('每日 10') && text.includes('每月 90') && text.includes('长期 20'));
check('显示令牌到期与自动续期信息', text.includes('登录令牌到期：') && text.includes('支持自动续期') && text.includes('上次续期：'));
check('被拒账号显示需重新登录与错误', text.includes('Bob') && text.includes('需重新登录') && text.includes('上次续期失败'));
check('无 refresh token 时提示无法自动续期', text.includes('缺少 refresh token，无法自动续期'));
check('存在使用/移除操作按钮', text.includes('使用此账号') && text.includes('移除'));
check('额度汇总来自账号池余额', text.includes('每日 10') && text.includes('每月 90') && text.includes('长期 20'));
const empty = await renderPanel({ ...payload, accounts: [] }, { status: 'signed-out' });
check('空账号池显示添加指引', empty.text.includes('账号池为空') && empty.text.includes('还没有账号'));
const allUnhealthy = { ...payload, accounts: payload.accounts.map((a) => ({ ...a, balance: { ok: false, error: 'timeout' } })) };
const unavailable = await renderPanel(allUnhealthy, { status: 'unavailable', error: { message: 'timeout' } });
check('额度拉取失败不显示伪造余额', unavailable.text.includes('暂无法读取账号余额') && !unavailable.text.includes('120'));

let pass = true;
for (const [name, ok] of results) {
  console.log((ok ? '  ✓ ' : '  ✗ ') + name);
  if (!ok) pass = false;
}
console.log(pass ? 'ACCOUNTS-UI PASS' : 'ACCOUNTS-UI FAIL');
process.exit(pass ? 0 : 1);
