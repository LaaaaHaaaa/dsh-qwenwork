// 多账号池（account-pool.js）与账号路由（account-routes.js）的离线单测：
// 覆盖旧单账号迁移、多账号写入、自动选号排序、手动指定、保活续期与轮换、续期被拒的降级/回退、移除账号。
import './_peer-resolve.mjs';
import { EventEmitter } from 'node:events';
import { repoBase as base } from './_paths.mjs';

const poolMod = await import(`${base}/src/account-pool.js`);
const routesMod = await import(`${base}/src/account-routes.js`);

const results = [];
const check = (name, cond, extra = '') => {
  results.push([name, !!cond]);
  if (!cond) console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
};

const DAY = 24 * 3600_000;

function makeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

let tokenSeq = 0;
function makeToken(userId, name, expOffsetMs, iatOffsetMs = -3600_000) {
  tokenSeq += 1;
  const now = Date.now();
  return makeJwt({
    user_id: userId,
    sub: userId,
    username: name,
    email: `${userId}@example.com`,
    iat: Math.floor((now + iatOffsetMs) / 1000),
    exp: Math.floor((now + expOffsetMs) / 1000),
    n: tokenSeq,
  });
}

function makeCred({
  userId,
  name,
  expOffsetMs = 7 * DAY,
  iatOffsetMs = -3600_000,
  refreshToken,
  loginMethod = 'device-flow',
}) {
  const token = makeToken(userId, name, expOffsetMs, iatOffsetMs);
  const now = Date.now();
  return {
    schemaVersion: 3,
    siteId: 'cn',
    token,
    refreshToken: refreshToken ?? `refresh-${userId}-1`,
    expiresAt: new Date(now + expOffsetMs).toISOString(),
    refreshTokenExpiresAt: null,
    loginDeviceId: 'dev1',
    loginMethod,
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

// —— 内存版 DSH credentials 服务 ——
function makeCredService() {
  const records = new Map();
  return {
    records,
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
}

// —— 可编程的假上游（钱包 + 令牌续期） ——
const wallets = new Map(); // userId -> { daily, monthly, longterm, wallets:[{balance, validTo}] }
const tokenToUser = new Map();
const refreshTokens = new Map(); // refreshToken -> { userId, seq }
const refreshCalls = [];
const tokensRevoked = new Set();

function registerCred(cred) {
  const userId = cred.user.id;
  tokenToUser.set(cred.token, userId);
  refreshTokens.set(cred.refreshToken, { userId, seq: Number(String(cred.refreshToken).split('-').pop()) || 1 });
}

const fetchImpl = async (url, init) => {
  const u = String(url);
  const headers = (init && init.headers) || {};
  const auth = headers.Authorization || headers.authorization || '';
  if (u.endsWith('/api/v1/adapter/user/wallets')) {
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const userId = tokenToUser.get(token);
    if (tokensRevoked.has(token) || userId === undefined) {
      return new Response(JSON.stringify({ errorCode: 'INVALID_TOKEN' }), { status: 401 });
    }
    const w = wallets.get(userId) || { daily: 0, monthly: 0, longterm: 0, wallets: [] };
    const body = {
      code: 'ok',
      data: {
        daily_credits: { total_balance: w.daily || 0 },
        monthly_credits: { total_balance: w.monthly || 0 },
        longterm_credits: { total_balance: w.longterm || 0 },
        expiring_soon: { total_balance: 0 },
        active_wallets: { wallets: w.wallets || [], total: (w.wallets || []).length },
      },
    };
    return new Response(JSON.stringify(body), { status: 200 });
  }
  if (u.endsWith('/api/v1/deviceToken/refresh')) {
    const body = JSON.parse(String(init.body || '{}'));
    refreshCalls.push(body);
    const rec = refreshTokens.get(body.refresh_token);
    if (!rec || rec.reject === true) {
      return new Response(JSON.stringify({ errorCode: 'INVALID_REFRESH_TOKEN' }), { status: 401 });
    }
    const oldTokenUser = rec.userId;
    const nextSeq = rec.seq + 1;
const newCred = makeCred({
      userId: oldTokenUser,
      name: oldTokenUser,
      expOffsetMs: 7 * DAY,
      iatOffsetMs: -3600_000,
      refreshToken: `refresh-${oldTokenUser}-${nextSeq}`,
    });
    // 旧 access token 作废，新 token 绑定同一用户
    for (const [tok, uid] of [...tokenToUser.entries()]) {
      if (uid === oldTokenUser) tokenToUser.delete(tok);
    }
    tokenToUser.set(newCred.token, oldTokenUser);
    refreshTokens.set(newCred.refreshToken, { userId: oldTokenUser, seq: nextSeq });
    rec.seq = nextSeq;
    return new Response(
      JSON.stringify({
        token: newCred.token,
        refresh_token: newCred.refreshToken,
        expires_at: newCred.expiresAt,
      }),
      { status: 200 },
    );
  }
  throw new Error('unexpected fetch: ' + u);
};

const credSvc = makeCredService();
const makePool = () =>
  poolMod.createAccountPool({
    getDshCredentials: () => credSvc,
    fetchImpl,
    logger: { warn() {}, info() {} },
    now: () => Date.now(),
  });

const grant = (payload) => ({ kind: 'grant', payload });

// ——— 1) 旧单账号迁移 + 余额读取 ———
const credA = makeCred({ userId: 'alice', name: 'Alice' });
registerCred(credA);
wallets.set('alice', { daily: 0, monthly: 100, longterm: 20, wallets: [{ balance: 120, validTo: new Date(Date.now() + 20 * DAY).toISOString() }] });
credSvc.records.set('llm-qwenwork/cn', grant(credA));

const pool = makePool();
let list = await pool.listAccounts('cn', {});
check('旧记录迁移为 1 个账号', list.accounts.length === 1, JSON.stringify(list.accounts));
const aliceId = list.accounts[0]?.id;
check('账号名/余额/选中', list.accounts[0]?.name === 'Alice' && list.accounts[0]?.balance?.total === 120 && list.accounts[0]?.selected === true);
check('旧记录仍用 llm-qwenwork/cn 存储', pool._internal.state.accounts[aliceId]?.recordKey === 'llm-qwenwork/cn');
check('令牌显示可自动续期', list.accounts[0]?.token?.hasRefreshToken === true && list.accounts[0]?.token?.needsRefresh === false);
check('默认自动选号且保活开启', list.mode === 'auto' && list.keepAlive.enabled === true);

// ——— 2) 多账号写入（store.write）＋自动选号（余额多者优先） ———
const credB = makeCred({ userId: 'bob', name: 'Bob' });
registerCred(credB);
wallets.set('bob', { daily: 0, monthly: 900, longterm: 0, wallets: [{ balance: 900, validTo: new Date(Date.now() + 30 * DAY).toISOString() }] });
await pool.store.write('cn', credB);

list = await pool.listAccounts('cn', { refresh: true });
check('写入后共 2 个账号', list.accounts.length === 2, JSON.stringify(list.accounts.map((a) => a.name)));
const bobId = list.accounts.find((a) => a.name === 'Bob')?.id;
check('第二个账号使用独立凭据记录', typeof bobId === 'string' && pool._internal.state.accounts[bobId]?.recordKey.startsWith('llm-qwenwork/cn-'));
let picked = await pool.store.read('cn');
check('自动选号选余额更多的 Bob', picked && picked.token === credB.token);

// ——— 3) 临期积分优先 / 零余额跳过 ———
wallets.set('alice', { daily: 0, monthly: 550, longterm: 0, wallets: [{ balance: 50, validTo: new Date(Date.now() + 10 * DAY).toISOString() }] });
wallets.set('bob', {
  daily: 0,
  monthly: 60,
  longterm: 20,
  wallets: [{ balance: 60, validTo: new Date(Date.now() + 12 * 3600_000).toISOString() }],
});
list = await pool.listAccounts('cn', { refresh: true });
check('72 小时内到期的积分优先', list.selectedAccountId === bobId, JSON.stringify(list.accounts.map((a) => [a.name, a.excludedBy, a.balance?.atRiskAmount])));
picked = await pool.store.read('cn');
check('实际请求也选中 Bob（临期优先）', picked && picked.token === credB.token);

// Bob 不再有临期积分 → 回到余额更多的 Alice
wallets.set('bob', { daily: 0, monthly: 80, longterm: 0, wallets: [{ balance: 80, validTo: new Date(Date.now() + 30 * DAY).toISOString() }] });
list = await pool.listAccounts('cn', { refresh: true });
check('无临期积分时选余额最多的 Alice', list.selectedAccountId === aliceId);
picked = await pool.store.read('cn');
check('实际请求选中 Alice', picked && picked.token === credA.token);

// 零余额账号被跳过
wallets.set('bob', { daily: 0, monthly: 0, longterm: 0, wallets: [] });
list = await pool.listAccounts('cn', { refresh: true });
const bobRow = list.accounts.find((a) => a.id === bobId);
check('零余额账号标记 out-of-credit', bobRow?.excludedBy === 'out-of-credit');
check('零余额时不选中 Bob', list.selectedAccountId === aliceId);

// 恢复 Bob 金额，供后续测试使用
wallets.set('bob', { daily: 0, monthly: 900, longterm: 0, wallets: [{ balance: 900, validTo: new Date(Date.now() + 30 * DAY).toISOString() }] });
await pool.refreshAllBalances({ force: true });

// ——— 4) 手动指定 / 恢复自动 ———
let res = await pool.useAccount('cn', aliceId);
check('useAccount 设为手动', res.ok === true && res.mode === 'manual' && res.activeAccountId === aliceId);
picked = await pool.store.read('cn');
check('手动指定时固定使用 Alice', picked && picked.token === credA.token);
res = await pool.useAccount('cn', null);
check('恢复自动选号', res.mode === 'auto' && res.activeAccountId === null);
picked = await pool.store.read('cn');
check('恢复自动后选回余额最多的 Bob', picked && picked.token === credB.token);

// ——— 5) 保活续期（refresh token 轮换并写回） ———
const credAExpiring = makeCred({
  userId: 'alice',
  name: 'Alice',
  expOffsetMs: 3600_000,
  iatOffsetMs: -7 * DAY,
  refreshToken: 'refresh-alice-1',
});
registerCred(credAExpiring);
wallets.set('alice', { daily: 0, monthly: 100, longterm: 20, wallets: [] });
await pool.store.write('cn', credAExpiring);
const callsBefore = refreshCalls.length;
const keep = await pool.runKeepAlive({ force: true });
const newCalls = refreshCalls.slice(callsBefore);
check('保活只续期临近过期的 Alice 令牌', newCalls.length === 1 && newCalls[0].refresh_token === 'refresh-alice-1' && newCalls[0].target === 'c', JSON.stringify(newCalls));
const storedA = credSvc.records.get('llm-qwenwork/cn').payload;
check('续期后新 token 写回记录', storedA.token !== credAExpiring.token);
check('refresh token 已轮换并持久化', storedA.refreshToken === 'refresh-alice-2');
check('新令牌有效期延长', Date.parse(storedA.expiresAt) - Date.now() > 6 * DAY);
check('保活状态记录成功', keep.lastRunRefreshed === 1 && keep.lastRunFailed === 0, JSON.stringify(keep));
const aliceRow = (await pool.listAccounts('cn', { refresh: false })).accounts.find((a) => a.id === aliceId);
check('账号状态记录上次续期时间', typeof aliceRow?.lastRefreshAt === 'number' && aliceRow?.lastRefreshError === null);
check('旧记录仍是同一条 llm-qwenwork/cn（未损坏索引）', pool._internal.state.accounts[aliceId]?.recordKey === 'llm-qwenwork/cn');

// ——— 6) 续期被拒 → 标记需重新登录 + 自动回退到其他账号 ———
const credBBad = makeCred({
  userId: 'bob',
  name: 'Bob',
  expOffsetMs: 3600_000,
  iatOffsetMs: -7 * DAY,
  refreshToken: 'refresh-bob-bad',
});
registerCred(credBBad);
refreshTokens.get('refresh-bob-bad').reject = true;
// Bob 余额最多且令牌临近过期：正常情况下会被选中，但续期被拒后应自动回退到 Alice
wallets.set('bob', { daily: 0, monthly: 900, longterm: 0, wallets: [] });
wallets.set('alice', { daily: 0, monthly: 100, longterm: 20, wallets: [] });
await pool.store.write('cn', credBBad);
await pool.refreshAllBalances({ force: true }).catch(() => undefined);
// 强制下一次选中 Bob 需要清掉 Alice 的缓存影响：直接调用 read 即可（Bob 余额 900 > 120）
pool._internal.lastSelected.delete('cn');
picked = await pool.store.read('cn');
check('Bob 续期被拒后自动回退到 Alice', picked && picked.token === credSvc.records.get('llm-qwenwork/cn').payload.token);
list = await pool.listAccounts('cn', { refresh: false });
const bobAfter = list.accounts.find((a) => a.id === bobId);
check('被拒账号标记需重新登录', bobAfter && bobAfter.reauthRequired === true && !!bobAfter.lastRefreshError);
check('后续选号跳过被拒账号', list.selectedAccountId === aliceId);

// 重新登录同一账号：清除需重新登录标记且不重复建号
const credBFresh = makeCred({ userId: 'bob', name: 'Bob', expOffsetMs: 7 * DAY });
registerCred(credBFresh);
wallets.set('bob', { daily: 0, monthly: 300, longterm: 0, wallets: [] });
await pool.store.write('cn', credBFresh);
list = await pool.listAccounts('cn', { refresh: true });
const bobFreshRow = list.accounts.find((a) => a.id === bobId);
check('重新登录后账号数不增加', list.accounts.length === 2, JSON.stringify(list.accounts.map((a) => a.id)));
check('重新登录清除 reauthRequired', bobFreshRow && bobFreshRow.reauthRequired === false);
picked = await pool.store.read('cn');
check('重新登录后可再次被自动选中', picked && picked.token === credBFresh.token);

// 手动「立即刷新余额并续期」：即使未临近过期也强制轮换所有账号令牌
const tokensBeforeForce = [
  credSvc.records.get('llm-qwenwork/cn').payload.token,
  credSvc.records.get(pool._internal.state.accounts[bobId].recordKey).payload.token,
];
const forceCallsBefore = refreshCalls.length;
const forceRes = await pool.refreshAll({ siteId: 'cn' });
const forceCalls = refreshCalls.slice(forceCallsBefore);
const tokensAfterForce = [
  credSvc.records.get('llm-qwenwork/cn').payload.token,
  credSvc.records.get(pool._internal.state.accounts[bobId].recordKey).payload.token,
];
check(
  'refreshAll 强制续期全部账号令牌',
  forceCalls.length === 2 && forceRes.lastRunRefreshed === 2 && forceRes.lastRunFailed === 0,
  JSON.stringify({ calls: forceCalls.length, res: forceRes }),
);
check('强制续期后两条凭据 token 均已轮换', tokensAfterForce[0] !== tokensBeforeForce[0] && tokensAfterForce[1] !== tokensBeforeForce[1]);

// ——— 6b) 按账号读取凭据（任务中心按账号看进度用，不改自动选号）———
const aliceRecordKey = pool._internal.state.accounts[aliceId].recordKey;
const bobRecordKey = pool._internal.state.accounts[bobId].recordKey;
const aliceTokenNow = credSvc.records.get(aliceRecordKey).payload.token;
const bobTokenNow = credSvc.records.get(bobRecordKey).payload.token;
const incumbentBefore = pool.currentRequestAccountId('cn');
const modeBefore = pool._internal.state.preferences.mode;
const aliceCred = await pool.getCredentialForAccount('cn', aliceId);
check(
  '按账号读取返回该账号自己的凭据',
  aliceCred.ok === true && aliceCred.accountId === aliceId && aliceCred.credential.token === aliceTokenNow && aliceCred.name === 'Alice',
  JSON.stringify({ ok: aliceCred.ok, name: aliceCred.name }),
);
const bobCred = await pool.getCredentialForAccount('cn', bobId);
check('另一个账号拿到自己的凭据而不是余额更多的那个', bobCred.ok === true && bobCred.accountId === bobId && bobCred.credential.token === bobTokenNow && bobCred.credential.token !== aliceTokenNow);
check('按账号读取不改变自动选号结果', pool.currentRequestAccountId('cn') === incumbentBefore && pool._internal.state.preferences.mode === modeBefore);
const missingCred = await pool.getCredentialForAccount('cn', 'cn-does-not-exist');
check('未知账号返回 account-not-found', missingCred.ok === false && missingCred.error === 'account-not-found');
const wrongSite = await pool.getCredentialForAccount('intl', aliceId);
check('站点不匹配返回 account-not-found', wrongSite.ok === false && wrongSite.error === 'account-not-found');
const blankId = await pool.getCredentialForAccount('cn', '');
check('空账号 ID 返回 account-not-found', blankId.ok === false && blankId.error === 'account-not-found');

// ——— 7) 排序函数纯逻辑：同到期时间时保持当前账号（incumbent） ———
const nowMs = Date.now();
const deadline = nowMs + 12 * 3600_000;
const mkMember = (id, total, atRisk, tokenExpMs) => ({
  account: { id },
  balance: { ok: true, total, atRiskAmount: atRisk, earliestExpiryMs: atRisk > 0 ? deadline : null },
  tokenExpiresAtMs: tokenExpMs,
});
const ranked = poolMod.rankPool(
  [mkMember('cn-a', 100, 50, nowMs + 1000), mkMember('cn-b', 100, 50, nowMs + 5000)],
  nowMs,
  { incumbentId: 'cn-a' },
);
check('rankPool 同临期同时间保持 incumbent', ranked[0].account.id === 'cn-a', JSON.stringify(ranked));
const ranked2 = poolMod.rankPool(
  [mkMember('cn-a', 100, 0, nowMs + 1000), mkMember('cn-b', 300, 0, nowMs + 100)],
  nowMs,
  { incumbentId: 'cn-a' },
);
check('rankPool 无临期时余额多者优先', ranked2[0].account.id === 'cn-b');

// ——— 8) 路由 handler ———
const handler = routesMod.createAccountRoutesHandler({ accountPool: pool, logger: { warn() {} } });
function mockRes() {
  return {
    statusCode: 0,
    body: '',
    writableEnded: false,
    writeHead(c) {
      this.statusCode = c;
    },
    end(c) {
      this.body = c === undefined ? '' : String(c);
      this.writableEnded = true;
    },
    on() {},
    off() {},
  };
}
function postReq(url, payload) {
  const req = new EventEmitter();
  req.url = url;
  req.method = 'POST';
  req.destroy = () => {};
  setImmediate(() => {
    req.emit('data', Buffer.from(JSON.stringify(payload || {})));
    req.emit('end');
  });
  return req;
}
async function handle(req, peer = { principal: { kind: 'owner' } }) {
  const res = mockRes();
  const handled = await handler(req, res, peer);
  let json = null;
  try {
    json = JSON.parse(res.body);
  } catch {
    /* ignore */
  }
  return { handled, status: res.statusCode, json };
}

const getReq = { url: '/plugins/dsh-qwenwork/accounts?site=cn', method: 'GET', on() {}, destroy() {} };
const getRes = await handle(getReq);
check('GET /accounts 返回 200 与账号列表', getRes.handled && getRes.status === 200 && getRes.json.ok === true && getRes.json.accounts.length === 2, getRes.status + ' ' + (getRes.json && JSON.stringify(getRes.json).slice(0, 120)));
const useRes = await handle(postReq('/plugins/dsh-qwenwork/accounts/use', { site: 'cn', accountId: aliceId }));
check('POST /accounts/use 切换手动', useRes.status === 200 && useRes.json.mode === 'manual' && useRes.json.activeAccountId === aliceId);
const autoRes = await handle(postReq('/plugins/dsh-qwenwork/accounts/use', { site: 'cn', accountId: null }));
check('POST /accounts/use 恢复自动', autoRes.status === 200 && autoRes.json.mode === 'auto');
const kaRes = await handle(postReq('/plugins/dsh-qwenwork/accounts/keepalive', { site: 'cn', enabled: false }));
check('POST /accounts/keepalive 关闭', kaRes.status === 200 && kaRes.json.keepAlive.enabled === false, JSON.stringify(kaRes));
const kaOn = await handle(postReq('/plugins/dsh-qwenwork/accounts/keepalive', { site: 'cn', enabled: true }));
check('POST /accounts/keepalive 开启', kaOn.status === 200 && kaOn.json.keepAlive.enabled === true);
const forbRes = await handle(getReq, { principal: { kind: 'client' } });
check('非 owner 返回 403', forbRes.handled && forbRes.status === 403);
const rmRes = await handle(postReq('/plugins/dsh-qwenwork/accounts/remove', { site: 'cn', accountId: aliceId }));
check('POST /accounts/remove 删除成功', rmRes.status === 200 && rmRes.json.accounts.length === 1);

// ——— 9) store.clear 只清除当前选中的账号 ———
const cleared = await pool.store.clear('cn');
check('store.clear 清除最后一个账号', cleared === true && pool._internal.state.accounts && Object.keys(pool._internal.state.accounts).length === 0);
const nonePicked = await pool.store.read('cn');
check('无账号时 store.read 返回 undefined', nonePicked === undefined);

// ——— 10) 无 credentials 服务时的文件兜底 ———
const fsp = await import('node:fs/promises');
const tmpDir = `${process.cwd()}/test/.tmp-account-pool-${process.pid}`;
await fsp.rm(tmpDir, { recursive: true, force: true });
await fsp.mkdir(tmpDir, { recursive: true });
const filePool = poolMod.createAccountPool({
  getDshCredentials: () => undefined,
  fetchImpl,
  logger: { warn() {}, info() {} },
  fallbackStorePath: tmpDir + '/store.json',
});
const credC = makeCred({ userId: 'carol', name: 'Carol' });
registerCred(credC);
wallets.set('carol', { daily: 0, monthly: 40, longterm: 0, wallets: [] });
await filePool.store.write('cn', credC);
const filePicked = await filePool.store.read('cn');
check('文件兜底后端可读写账号', filePicked && filePicked.token === credC.token);
filePool.stop();
await fsp.rm(tmpDir, { recursive: true, force: true });

let pass = true;
for (const [name, ok] of results) {
  console.log((ok ? '  ✓ ' : '  ✗ ') + name);
  if (!ok) pass = false;
}
console.log(pass ? 'ACCOUNT-POOL PASS' : 'ACCOUNT-POOL FAIL');
process.exit(pass ? 0 : 1);
