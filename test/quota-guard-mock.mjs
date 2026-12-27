// QUOTA 守卫 / 选号边界 / 账号面板负余额汇总 的离线单测。
// 覆盖：
//  1) 负余额账号不会被 store.read 选中；有正余额账号时切到另一个；全负时返回 undefined
//  2) 手动固定负余额账号不提升为可用（仍选可用账号）；冷却到期后自动恢复
//  3) 上游 QUOTA（抛错 / finish error chunk）只冷却本次请求真正使用的账号，重抛原错误
//  4) 非 QUOTA 失败不冷却账号
//  5) 账号面板：负余额账号不计入池总额度与健康账号数；全负时提示余额不足而非“无法读取”
import './_peer-resolve.mjs';
import assert from 'node:assert/strict';
import { repoBase as base } from './_paths.mjs';

const poolMod = await import(`${base}/src/account-pool.js`);
const routesMod = await import(`${base}/src/account-routes.js`);
const { QwenWorkLlmAdapter } = await import(`${base}/vendor/dsh-qwenwork-connect/dist/host/index.js`);
const { withQuotaGuardAdapter, isQuotaFailure } = await import(`${base}/src/quota-guard.js`);
const { LlmError } = await import('@deepseek-ai/dsh-llm');

const results = [];
const check = (name, cond, extra = '') => {
  results.push([name, !!cond]);
  if (!cond) console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
};

const DAY = 24 * 3600_000;
let tokenSeq = 0;
function makeToken(userId, name) {
  tokenSeq += 1;
  const now = Date.now();
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({
      user_id: userId,
      sub: userId,
      username: name,
      email: `${userId}@example.com`,
      iat: Math.floor((now - 3600_000) / 1000),
      exp: Math.floor((now + 7 * DAY) / 1000),
      n: tokenSeq,
    }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}
function makeCred(userId, name) {
  const token = makeToken(userId, name);
  return {
    schemaVersion: 3,
    siteId: 'cn',
    token,
    refreshToken: `refresh-${userId}-1`,
    expiresAt: new Date(Date.now() + 7 * DAY).toISOString(),
    refreshTokenExpiresAt: null,
    loginDeviceId: 'dev1',
    loginMethod: 'device-flow',
    accountTarget: 'c',
    user: {
      id: userId,
      name,
      username: name,
      email: `${userId}@example.com`,
      organizationId: null,
      teamId: null,
      dataPolicyAgreed: true,
    },
  };
}

// —— 内存 credentials 服务 ——
const records = new Map();
const credSvc = {
  async readRecord(key) {
    return records.get(key);
  },
  async describeRecord(key) {
    return { configured: records.has(key), kind: records.get(key)?.kind, writable: true };
  },
  async listRecords() {
    return [...records.entries()].map(([key, rec]) => ({ key, kind: rec.kind }));
  },
  async modifyRecord(key, mutate) {
    const current = records.get(key);
    const next = await mutate(current);
    if (next === undefined) return current;
    records.set(key, next);
    return next;
  },
  async deleteRecord(key) {
    records.delete(key);
  },
};

// —— 钱包假上游 ——
const wallets = new Map();
const tokenToUser = new Map();
// 直接用自定义 fetch 捕获请求头里的 token
const walletFetch = async (url, init) => {
  const u = String(url);
  if (u.endsWith('/api/v1/adapter/user/wallets')) {
    const headers = (init && init.headers) || {};
    const auth = headers.Authorization || headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const userId = tokenToUser.get(token);
    const w = wallets.get(userId) || { daily: 0, monthly: 0, longterm: 0 };
    return new Response(
      JSON.stringify({
        code: 'ok',
        data: {
          daily_credits: { total_balance: w.daily ?? 0 },
          monthly_credits: { total_balance: w.monthly ?? 0 },
          longterm_credits: { total_balance: w.longterm ?? 0 },
          expiring_soon: { total_balance: 0 },
          active_wallets: { wallets: [], total: 0 },
        },
      }),
      { status: 200 },
    );
  }
  throw new Error('unexpected fetch ' + u);
};
function registerCred(cred) {
  tokenToUser.set(cred.token, cred.user.id);
  records.set(`llm-qwenwork/cn:${cred.user.id}`, { kind: 'grant', payload: cred });
}
function setWallet(userId, total, daily = 0, monthly = total, longterm = 0) {
  wallets.set(userId, { daily, monthly, longterm });
}

let clock = Date.now();
const pool = poolMod.createAccountPool({
  getDshCredentials: () => credSvc,
  fetchImpl: walletFetch,
  logger: { warn() {}, info() {} },
  now: () => clock,
});
const grant = (cred) => ({ kind: 'grant', payload: cred });

// 账号 A：正余额 120；账号 B：负余额 -43.12
const credA = makeCred('alice', 'Alice');
const credB = makeCred('bob', 'Bob');
registerCred(credA);
registerCred(credB);
setWallet('alice', 120);
setWallet('bob', -43.12, -43.12, 0, 0);
records.set('llm-qwenwork/cn', grant(credA));
await pool.store.write('cn', credB);

let list = await pool.listAccounts('cn', { refresh: true });
const alice = list.accounts.find((a) => a.name === 'Alice');
const bob = list.accounts.find((a) => a.name === 'Bob');
check('负余额账号被标记 out-of-credit', bob?.excludedBy === 'out-of-credit' && bob?.balance?.total === -43.12);
check('自动选号选正余额账号', list.selectedAccountId === alice.id, JSON.stringify(list.accounts.map((a) => [a.name, a.excludedBy, a.balance?.total])));
let picked = await pool.store.read('cn');
check('store.read 不返回负余额账号凭据', picked && picked.token === credA.token && picked.token !== credB.token);

// 手动指定负余额账号：不应被提升为可用
clock += 1000;
await pool.listAccounts('cn', { refresh: true });
// 重新设置时间基准：让负余额余额快照保持在 TTL 内
await pool.useAccount('cn', bob.id);
list = await pool.listAccounts('cn', { refresh: true });
check('手动指定负余额账号不会把它标为已选中', list.activeAccountId === bob.id && list.selectedAccountId === alice.id, JSON.stringify({ active: list.activeAccountId, selected: list.selectedAccountId }));
picked = await pool.store.read('cn');
check('手动指定负余额时仍回退到可用账号', picked && picked.token === credA.token);
await pool.useAccount('cn', null);

// 两个账号都负余额：store.read 返回 undefined
setWallet('alice', -5, 0, 0, -5);
await pool.refreshAllBalances({ force: true });
const both = await pool.store.read('cn');
check('全部账号负余额时 store.read 返回 undefined', both === undefined, JSON.stringify(both));
list = await pool.listAccounts('cn', { refresh: false });
const aliceRow = list.accounts.find((a) => a.id === alice.id);
check('正余额账号变负后也被排除', aliceRow?.excludedBy === 'out-of-credit' && list.selectedAccountId === null);

// 恢复 Alice 正余额，测试 QUOTA 冷却：complete 之后自动切号
setWallet('alice', 120);
setWallet('bob', 50, 0, 50, 0);
await pool.refreshAllBalances({ force: true });
picked = await pool.store.read('cn');
check('恢复正余额后自动选中余额更多的 Alice', picked && picked.token === credA.token);

const coldMs = poolMod.QUOTA_COOLDOWN_MS;
const coldStart = clock;
pool.markRequestFailure('cn', alice.id, 'quota');
check('QUOTA 默认冷却 10 分钟', coldMs === 10 * 60_000, String(coldMs));
let rows = await pool.listAccounts('cn', {});
check('QUOTA 冷却中的账号按积分不足展示并不再选中', rows.accounts.find((a) => a.id === alice.id)?.excludedBy === 'out-of-credit' && rows.selectedAccountId === bob.id, JSON.stringify(rows.accounts.map((a) => [a.name, a.excludedBy])));
picked = await pool.store.read('cn');
check('冷却后请求切到另一个账号', picked && picked.token === credB.token);
// 冷却期内不会因为余额刷新或续期成功而被清掉
setWallet('alice', 200);
await pool.refreshAllBalances({ force: true });
clock = coldStart + coldMs - 1;
picked = await pool.store.read('cn');
check('冷却未到期前即使余额恢复也不选 Alice', picked && picked.token === credB.token);
clock = coldStart + coldMs + 1;
picked = await pool.store.read('cn');
check('冷却到期后恢复参与自动选号', picked && picked.token === credA.token);

// 无效账号 id 不产生冷却
const beforeCooldownKeys = [...pool._internal.cooldowns.keys()];
pool.markRequestFailure('cn', 'no-such-account', 'quota');
check('不存在的账号 id 不写入冷却', pool._internal.cooldowns.size === beforeCooldownKeys.length);
pool.markRequestFailure('cn', alice.id, 'quota', 1234);
check('支持自定义冷却时长', pool._internal.cooldowns.get(alice.id)?.reason === 'quota');
pool._internal.cooldowns.delete(alice.id);

// —— QUOTA 守卫：真实 QwenWorkLlmAdapter + 假上游 ——
const entries = [{ id: 'm', shortName: 'M', supportsImages: false, format: 'openai-chat', contextWindow: 1000, maxTokens: 100 }];
let currentUser = 'alice';
const runtime = {
  siteId: 'cn',
  site: { label: 'QwenWork', provider: 'qwenwork' },
  hasCatalogLoaded: () => true,
  hasCredential: async () => true,
  findModel: (id) => entries.find((e) => e.id === id),
  visibleModels: () => entries,
  allModels: () => entries,
  config: () => ({
    generation: { contextWindowTier: 0, maxOutputTokens: 0 },
    images: { pixelBudget: 1e6, maxImageBytes: 100000, maxTotalBytes: 1000000, maxImages: 4 },
    timeouts: { headerMs: 1000, firstContentMs: 1000, idleMs: 1000 },
    pacing: { enabled: false },
    retry: { maxDelayMs: 1000 },
  }),
  refreshCatalog: async () => {},
  recordPerf() {},
  async openModelStream(options) {
    // 每次请求前通过 store 重新选号拿到 hostToken（这里模拟 vendor 内部调用）。
    currentUser = options.input.sessionId;
    if (currentUser === 'bob') return okStream();
    return {
      response: new Response(JSON.stringify({ error: { code: 'insufficient_balance', message: '余额不足 insufficient balance' } }), {
        status: 402,
        headers: { 'content-type': 'application/json' },
      }),
      requestId: 'r1',
      events: (async function* () {})(),
    };
  },
};
function okStream() {
  return {
    response: new Response('', { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    requestId: 'r2',
    events: (async function* () {
      yield { kind: 'text-delta', text: 'hi' };
      yield { kind: 'finish', reason: { kind: 'stop' } };
    })(),
  };
}
const runtimes = new Map([['cn', runtime]]);
const adapter = new QwenWorkLlmAdapter({ runtimes, getAttachments: () => undefined, getFs: () => undefined });
const marks = [];
const fakePool = {
  store: pool.store,
  readRequestCredential: (...args) => pool.readRequestCredential(...args),
  currentRequestAccountId: (...args) => pool.currentRequestAccountId(...args),
  markRequestFailure: (...args) => {
    marks.push(args);
    return pool.markRequestFailure(...args);
  },
};
withQuotaGuardAdapter(adapter, { accountPool: fakePool, logger: { warn() {} } });
// 二次 decorate 应幂等
withQuotaGuardAdapter(adapter, { accountPool: fakePool, logger: { warn() {} } });

const beforeMarks = marks.length;
pool._internal.cooldowns.delete(alice.id);
pool._internal.cooldowns.delete(bob.id);
// 让 store.read 选中 Alice（余额更多），再由 runtime 模拟返回 402
setWallet('alice', 300);
setWallet('bob', 50, 0, 50, 0);
await pool.refreshAllBalances({ force: true });
let thrown = null;
try {
  for await (const chunk of adapter.stream({ provider: 'qwenwork', model: 'm', sessionId: 'alice', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] })) {
    void chunk;
  }
} catch (error) {
  thrown = error;
}
check('上游余额不足抛出 QUOTA 失败', thrown instanceof LlmError && thrown.code === 'QUOTA' && thrown.failure?.status === 402, String(thrown && thrown.code));
check('QUOTA 失败写入对应账号冷却', marks.length === beforeMarks + 1 && marks.at(-1)[0] === 'cn' && marks.at(-1)[1] === alice.id && marks.at(-1)[2] === 'quota', JSON.stringify(marks.at(-1)));
picked = await pool.store.read('cn');
check('QUOTA 后下一次请求切到另一账号', picked && picked.token === credB.token);
check('原错误对象原样抛出', thrown && thrown.code === 'QUOTA');

// 非 QUOTA 失败不冷却账号
pool._internal.cooldowns.delete(alice.id);
pool._internal.cooldowns.delete(bob.id);
let nonQuotaThrown = null;
const origOpen = runtime.openModelStream;
runtime.openModelStream = async () => ({
  response: new Response(JSON.stringify({ error: { code: 'invalid_request', message: 'bad request' } }), { status: 400, headers: { 'content-type': 'application/json' } }),
  requestId: 'r3',
  events: (async function* () {})(),
});
const marksBeforeNonQuota = marks.length;
try {
  for await (const chunk of adapter.stream({ provider: 'qwenwork', model: 'm', sessionId: 'alice', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] })) void chunk;
} catch (error) {
  nonQuotaThrown = error;
}
check('非 QUOTA 失败照常抛出且不冷却', nonQuotaThrown && nonQuotaThrown.code === 'INVALID_REQUEST' && marks.length === marksBeforeNonQuota);
runtime.openModelStream = origOpen;

// finish error chunk 形态：直接包裹 streamWithContext，模拟终态 error chunk 里带 QUOTA
const rawAdapter = {
  async *streamWithContext(options, ctx) {
    yield {
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'insufficient quota', code: 'QUOTA', status: 402 } },
    };
    void options;
    void ctx;
  },
};
const finishMarks = [];
const finishPool = {
  store: { read: async () => ({ token: 't' }) },
  readRequestCredential: async () => ({ credential: { token: 't' }, accountId: 'acc-x' }),
  currentRequestAccountId: () => 'acc-x',
  markRequestFailure: (...args) => finishMarks.push(args),
};
withQuotaGuardAdapter(rawAdapter, { accountPool: finishPool });
const seen = [];
for await (const chunk of rawAdapter.streamWithContext({ provider: 'qwenwork' }, { runtime: { siteId: 'cn' } })) seen.push(chunk);
check('finish error chunk 也触发冷却并原样透传', seen.length === 1 && seen[0].reason?.failure?.code === 'QUOTA' && finishMarks.length === 1 && finishMarks[0][0] === 'cn' && finishMarks[0][1] === 'acc-x' && finishMarks[0][2] === 'quota', JSON.stringify(finishMarks));
check('isQuotaFailure 识别 LlmError 与嵌套 failure', isQuotaFailure(new LlmError('x', 'QUOTA', { status: 402 })) && isQuotaFailure({ failure: { code: 'ACCOUNT_QUOTA' } }) && !isQuotaFailure(new LlmError('x', 'RATE_LIMIT', { status: 429 })));
// 未经过 store.read 时回退到 currentRequestAccountId
const fallbackAdapters = {
  async *streamWithContext() {
    throw new LlmError('余额不足', 'QUOTA', { status: 429 });
  },
};
const fallbackMarks = [];
withQuotaGuardAdapter(fallbackAdapters, {
  accountPool: {
    store: { read: async () => undefined },
    currentRequestAccountId: () => 'last-used',
    markRequestFailure: (...args) => fallbackMarks.push(args),
  },
});
let fallbackErr = null;
try {
  for await (const chunk of fallbackAdapters.streamWithContext({ provider: 'qwenwork-intl' }, {})) void chunk;
} catch (error) {
  fallbackErr = error;
}
check('未记录到读号时回退 currentRequestAccountId', fallbackErr && fallbackMarks.length === 1 && fallbackMarks[0][0] === 'intl' && fallbackMarks[0][1] === 'last-used');

// —— 账号面板：负余额不计入池总额度与健康计数 ——
const fs = await import('node:fs');
const path = await import('node:path');
const { fileURLToPath } = await import('node:url');
const here = path.dirname(fileURLToPath(import.meta.url));
const client = fs.readFileSync(path.resolve(here, '..', 'client.js'), 'utf8');
const start = client.indexOf('function AccountPoolPanel({ t, siteId = "cn", runtimeState = null, onRefreshRuntime }) {');
const nameAt = client.indexOf('var name = "dsh-qwenwork";');
const source = client.slice(start, nameAt).trimEnd();
const zhStart = client.indexOf('  tabAccounts: "账号与额度",');
const enStart = client.indexOf('var en = {');
const dict = {};
for (const m of client.slice(zhStart, enStart).matchAll(/^\s+(ap\w+):\s+"([^"]*)",\s*$/gm)) dict[m[1]] = m[2];
const t = (key) => (dict[key] !== undefined ? dict[key] : key);

const hookStore = new Map();
let pendingUpdate = false;
let slot = 0;
let currentPath = '';
function withPath(p, fn) {
  const pp = currentPath;
  const ps = slot;
  currentPath = p;
  slot = 0;
  try {
    return fn();
  } finally {
    currentPath = pp;
    slot = ps;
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
    return [cell.v, (next) => {
      const value = typeof next === 'function' ? next(cell.v) : next;
      if (value !== cell.v) {
        cell.v = value;
        pendingUpdate = true;
      }
    }];
  },
  useCallback: (fn) => take(() => fn),
  useEffect(fn) {
    const cell = take(() => ({ ran: false }));
    if (!cell.ran) {
      cell.ran = true;
      queueMicrotask(() => {
        try {
          fn();
        } catch {
          /* ignore */
        }
      });
    }
  },
  useRef: (init) => take(() => ({ current: init })),
};
function fakeRequire(id) {
  if (id === 'react') return React;
  throw new Error('unexpected require: ' + id);
}
const factory = new Function('Button', 'Notice', 'Tag', 'require', source + '\nreturn AccountPoolPanel;');
const AccountPoolPanel = factory(
  (props) => React.createElement('button', { disabled: props.disabled === true }, props.children),
  (props) => React.createElement('div', null, props.children),
  (props) => React.createElement('span', null, props.children),
  fakeRequire,
);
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
  if (typeof type === 'string') renderText(children && children.length ? children : props?.children, out);
  return out;
}
const now = Date.now();
const baseAccount = (id, name, total, ok = true) => ({
  id,
  siteId: 'cn',
  name,
  username: name.toLowerCase(),
  email: `${name.toLowerCase()}@example.com`,
  selected: false,
  manualActive: false,
  reauthRequired: false,
  excludedBy: ok && total > 0 ? null : 'out-of-credit',
  lastRefreshAt: now,
  lastRefreshError: null,
  balance: ok ? { ok: true, total, daily: 0, monthly: total, longterm: 0, atRiskAmount: 0, error: null } : { ok: false, error: 'timeout' },
  token: { expiresAt: new Date(now + 5 * DAY).toISOString(), hasRefreshToken: true, needsRefresh: false },
});
const healthy = baseAccount('cn-a', 'Alice', 120);
const debt = baseAccount('cn-b', 'Bob', -43.12);
async function render(accounts) {
  hookStore.clear();
  pendingUpdate = false;
  const prev = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    ok: true,
    siteId: 'cn',
    mode: 'auto',
    activeAccountId: null,
    selectedAccountId: 'cn-a',
    keepAlive: { enabled: true, intervalMs: 900000, lastRunAt: null },
    accounts,
  }), { status: 200 });
  try {
    let tree = null;
    let guard = 0;
    do {
      pendingUpdate = false;
      tree = withPath('root', () => AccountPoolPanel({ t, runtimeState: null }));
      await new Promise((r) => setTimeout(r, 5));
      guard += 1;
    } while (pendingUpdate && guard < 12);
    pendingUpdate = false;
    tree = withPath('root', () => AccountPoolPanel({ t, runtimeState: null }));
    return renderText(tree).join(' | ');
  } finally {
    globalThis.fetch = prev;
  }
}
let text = await render([healthy, debt]);
const quotaSection = text.slice(text.indexOf('账号池总额度'), text.indexOf('账号与自动选号'));
check('负余额账号不计入池总额度（仍显示 120）', quotaSection.includes('账号池总额度') && quotaSection.includes('120') && !quotaSection.includes('-43') && !quotaSection.includes('77'), quotaSection);
check('健康账号数只统计正余额（1/2）', text.includes('1/2 个账号余额正常'), text.match(/\d+\/\d+ 个账号余额正常/)?.[0] ?? 'missing');
check('负余额账号本身仍展示明细（总积分 -43.12）', text.includes('Bob') && text.includes('总积分 -43.12'));

text = await render([debt]);
check('全部负余额时提示余额不足', text.includes('所有账号余额不足') && !text.includes('暂无法读取账号余额'));
text = await render([baseAccount('cn-a', 'Alice', 120, false)]);
check('余额读取失败时仍提示暂无法读取', text.includes('暂无法读取账号余额'));

let pass = true;
for (const [name, ok] of results) {
  console.log((ok ? '  ✓ ' : '  ✗ ') + name);
  if (!ok) pass = false;
}
console.log(pass ? 'QUOTA-GUARD PASS' : 'QUOTA-GUARD FAIL');
process.exit(pass ? 0 : 1);
