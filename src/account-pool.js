/**
 * 千问办公多账号池（宿主侧）。
 *
 * 目标：
 *  1. 多账号登录：每个站点（cn / ai）可以保存多个账号的凭据；
 *     凭据存进 DSH credentials 服务的独立记录（兼容旧的 `llm-qwenwork/<site>` 记录）。
 *  2. 自动选号：每次请求前按「可用性 → 即将过期积分优先 → 手动指定 → 到期时间 →
 *     余额大小 → 凭据新鲜度 → 账号 id」排序选出一个账号（参考 dsh-connect-workbuddy
 *     的 rankPool 规则，并按千问办公的钱包结构落地成本地纯函数）。
 *  3. 保活：后台定时检查所有账号的 access token，临近过期/已过期时用 refresh_token
 *     走 `/api/v1/deviceToken/refresh` 续期并原子写回（含 refresh token 轮换）。
 *
 * 该模块同时提供一个与 DshCredentialStore 相同接口的 `store`（read/write/update/clear），
 * 供 vendor 的 SiteRuntime / SiteCredentials 直接使用。
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  SITE_IDS,
  buildGatewayClientHeaders,
  computeRefreshSkewMs,
  decodeJwtPayload,
  isQwenError,
  isRecord,
  isTokenExpired,
  normalizeCredential,
  redactSecrets,
  refreshDeviceToken,
  resolveGatewayOrigin,
  siteOf,
} from '../vendor/dsh-qwenwork-connect/dist/core/index.js';

const SCOPE = 'llm-qwenwork';
const INDEX_KEY = `${SCOPE}/pool`;

export const BALANCE_TTL_MS = 60_000;
export const KEEPALIVE_INTERVAL_MS = 15 * 60_000;
export const BALANCE_TIMER_INTERVAL_MS = 60_000;
export const AT_RISK_WINDOW_MS = 72 * 3600_000;
export const TRANSIENT_COOLDOWN_MS = 60_000;
export const QUOTA_COOLDOWN_MS = 10 * 60_000;
export const PROACTIVE_REFRESH_RETRY_COOLDOWN_MS = 5 * 60_000;
const TOKEN_REFRESH_TIMEOUT_MS = 15_000;
const WALLET_TIMEOUT_MS = 8_000;
const WALLETS_PATH = '/api/v1/adapter/user/wallets';

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function asFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function roundCredit(value) {
  return Math.round(value * 10000) / 10000;
}

function isAuthFailure(error) {
  if (!isQwenError(error)) return false;
  return (
    error.code === 'REFRESH_REJECTED' ||
    error.code === 'API_UNAUTHORIZED' ||
    error.code === 'TOKEN_EXPIRED_NO_REFRESH' ||
    error.status === 400 ||
    error.status === 401 ||
    error.status === 403
  );
}

function errorText(error, max = 160) {
  try {
    return redactSecrets(error && error.message ? error.message : String(error), max);
  } catch {
    return String(error).slice(0, max);
  }
}

/** 下一个北京时间 00:00 对应的时间戳（每日积分到期时间估算）。 */
export function nextShanghaiMidnight(nowMs) {
  const shifted = new Date(nowMs + 8 * 3600_000);
  return (
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1) - 8 * 3600_000
  );
}

export function accountIdFor(siteId, credential) {
  const user = credential && credential.user ? credential.user : {};
  const id = user.id || user.email || user.username || (credential && credential.token) || '';
  return `${siteId}-${sha256(`${siteId}:${id}`).slice(0, 12)}`;
}

/** 解析 `/api/v1/adapter/user/wallets` 返回，得到可用于自动选号的余额与到期信息。 */
export function parseWalletSnapshot(json, nowMs = Date.now()) {
  const root = isRecord(json) ? json : {};
  const data = isRecord(root.data) ? root.data : root;
  const readBucket = (key) => {
    const bucket = data[key];
    if (!isRecord(bucket)) return null;
    return asFiniteNumber(bucket.total_balance ?? bucket.totalBalance);
  };
  const daily = readBucket('daily_credits') ?? 0;
  const monthly = readBucket('monthly_credits') ?? 0;
  const longterm = readBucket('longterm_credits') ?? 0;
  const total = roundCredit(daily + monthly + longterm);
  const walletsRaw = isRecord(data.active_wallets) && Array.isArray(data.active_wallets.wallets)
    ? data.active_wallets.wallets
    : [];
  const wallets = walletsRaw
    .filter(isRecord)
    .map((w) => ({
      balance: asFiniteNumber(w.balance) ?? 0,
      validTo:
        typeof w.valid_to === 'string'
          ? w.valid_to
          : typeof w.validTo === 'string'
            ? w.validTo
            : null,
    }));
  let atRiskAmount = 0;
  let earliestExpiryMs = Number.POSITIVE_INFINITY;
  for (const wallet of wallets) {
    if (wallet.validTo === null || wallet.balance <= 0) continue;
    const ts = Date.parse(wallet.validTo);
    if (!Number.isFinite(ts) || ts <= nowMs) continue;
    if (ts <= nowMs + AT_RISK_WINDOW_MS) {
      atRiskAmount += wallet.balance;
      if (ts < earliestExpiryMs) earliestExpiryMs = ts;
    }
  }
  // 每日积分按日失效，视为「即将过期」优先消耗。
  if (daily > 0) {
    atRiskAmount += daily;
    const midnight = nextShanghaiMidnight(nowMs);
    if (midnight < earliestExpiryMs) earliestExpiryMs = midnight;
  }
  const expiringSoonTotal = asFiniteNumber(data.expiring_soon?.total_balance) ?? 0;
  return {
    ok: true,
    total,
    daily,
    monthly,
    longterm,
    expiringSoon: roundCredit(Math.max(expiringSoonTotal, atRiskAmount)),
    atRiskAmount: roundCredit(atRiskAmount),
    earliestExpiryMs: Number.isFinite(earliestExpiryMs) ? earliestExpiryMs : null,
    wallets,
    fetchedAt: nowMs,
  };
}

/** 单个账号在某一时刻的排除判定（对应 workbuddy 的 exclusionOf）。 */
export function exclusionOf(member, nowMs) {
  if (member.reauthRequired === true) return 'credential-rejected';
  if (member.cooldownUntil !== undefined && member.cooldownUntil > nowMs) {
    // 上游 QUOTA 失败后的冷却在界面/排序上都按「积分不足」处理。
    if (member.cooldownReason === 'quota') return 'out-of-credit';
    return member.cooldownReason ?? 'unavailable';
  }
  if (member.balance !== undefined && member.balance !== null && member.balance.ok === true) {
    if (member.balance.total <= 0) return 'out-of-credit';
  }
  return undefined;
}

function recoverAtOf(member, nowMs) {
  if (member.reauthRequired === true) return Number.POSITIVE_INFINITY;
  if (member.cooldownUntil !== undefined && member.cooldownUntil > nowMs) return member.cooldownUntil;
  return Number.POSITIVE_INFINITY;
}

/**
 * 纯函数排序：与 dsh-connect-workbuddy 的 rankPool 同一套优先级，并按千问办公的
 * 钱包字段（即将过期积分 / 余额 / token 到期）落地。
 *
 * 1. 可用性（被排除的账号排在可用账号之后；都不可用时按恢复时间早的在前）
 * 2. 有即将过期（72 小时内）的积分先用
 * 3. 同时过期时，先过期截止时间更早的；截止时间相同则保持当前正在用的账号
 * 4. 即将过期金额更大的优先
 * 5. 总余额更大的优先（花余额多的，保留快见底的）
 * 6. token 更晚到期的优先
 * 7. 账号 id 字典序（保证结果确定）
 */
export function rankPool(members, nowMs, options = {}) {
  const incumbentId = options.incumbentId;
  const rows = members.map((member) => {
    const balance = member.balance && member.balance.ok === true ? member.balance : null;
    const excludedBy = exclusionOf(member, nowMs);
    const atRiskAmount = balance ? balance.atRiskAmount ?? 0 : 0;
    const atRisk = atRiskAmount > 0;
    const deadline = balance && balance.earliestExpiryMs !== null && balance.earliestExpiryMs !== undefined
      ? balance.earliestExpiryMs
      : Number.POSITIVE_INFINITY;
    const tokenExpiresMs = member.tokenExpiresAtMs ?? 0;
    return {
      account: member.account,
      excludedBy,
      usable: excludedBy === undefined,
      total: balance ? balance.total : 0,
      atRisk,
      deadline,
      atRiskAmount,
      incumbent: incumbentId !== undefined && member.account.id === incumbentId,
      tokenExpiresMs,
      recoverAt: recoverAtOf(member, nowMs),
    };
  });
  rows.sort((left, right) => {
    if (left.usable !== right.usable) return left.usable ? -1 : 1;
    if (!left.usable && !right.usable) {
      if (left.recoverAt !== right.recoverAt) return left.recoverAt - right.recoverAt;
      if (left.total !== right.total) return right.total - left.total;
      return left.account.id < right.account.id ? -1 : left.account.id > right.account.id ? 1 : 0;
    }
    if (left.atRisk !== right.atRisk) return left.atRisk ? -1 : 1;
    if (left.atRisk && right.atRisk && left.deadline !== right.deadline) {
      return left.deadline - right.deadline;
    }
    if (left.atRisk && right.atRisk && left.incumbent !== right.incumbent) {
      return left.incumbent ? -1 : 1;
    }
    if (left.atRiskAmount !== right.atRiskAmount) return right.atRiskAmount - left.atRiskAmount;
    if (left.total !== right.total) return right.total - left.total;
    if (left.tokenExpiresMs !== right.tokenExpiresMs) return right.tokenExpiresMs - left.tokenExpiresMs;
    return left.account.id < right.account.id ? -1 : left.account.id > right.account.id ? 1 : 0;
  });
  return rows;
}

function defaultState() {
  return {
    version: 1,
    accounts: {},
    preferences: {
      mode: 'auto',
      activeAccountId: null,
      keepAliveEnabled: true,
    },
  };
}

function normalizeState(raw) {
  const state = defaultState();
  if (isRecord(raw)) {
    if (isRecord(raw.accounts)) {
      for (const [id, account] of Object.entries(raw.accounts)) {
        if (!isRecord(account)) continue;
        if (typeof account.siteId !== 'string' || typeof account.recordKey !== 'string') continue;
        state.accounts[id] = {
          id: typeof account.id === 'string' ? account.id : id,
          siteId: account.siteId,
          recordKey: account.recordKey,
          userId: typeof account.userId === 'string' ? account.userId : null,
          name: typeof account.name === 'string' ? account.name : '',
          username: typeof account.username === 'string' ? account.username : '',
          email: typeof account.email === 'string' ? account.email : '',
          loginMethod: typeof account.loginMethod === 'string' ? account.loginMethod : 'device-flow',
          addedAt: typeof account.addedAt === 'number' ? account.addedAt : 0,
          lastUsedAt: typeof account.lastUsedAt === 'number' ? account.lastUsedAt : null,
          lastRefreshAt: typeof account.lastRefreshAt === 'number' ? account.lastRefreshAt : null,
          lastRefreshError: typeof account.lastRefreshError === 'string' ? account.lastRefreshError : null,
          reauthRequired: account.reauthRequired === true,
          disabled: account.disabled === true,
        };
      }
    }
    if (isRecord(raw.preferences)) {
      state.preferences.mode = raw.preferences.mode === 'manual' ? 'manual' : 'auto';
      state.preferences.activeAccountId =
        typeof raw.preferences.activeAccountId === 'string' && raw.preferences.activeAccountId !== ''
          ? raw.preferences.activeAccountId
          : null;
      state.preferences.keepAliveEnabled = raw.preferences.keepAliveEnabled !== false;
    }
  }
  if (
    state.preferences.mode === 'manual' &&
    (state.preferences.activeAccountId === null || !state.accounts[state.preferences.activeAccountId])
  ) {
    state.preferences.mode = 'auto';
    state.preferences.activeAccountId = null;
  }
  return state;
}

function legacyKey(siteId) {
  return `${SCOPE}/${siteId}`;
}

function accountKey(accountId) {
  return `${SCOPE}/${accountId}`;
}

function parseRecordKeySiteId(key) {
  if (typeof key !== 'string' || !key.startsWith(`${SCOPE}/`)) return null;
  const id = key.slice(SCOPE.length + 1);
  if (SITE_IDS.includes(id)) return { siteId: id, legacy: true, id };
  for (const siteId of SITE_IDS) {
    if (id.startsWith(`${siteId}-`) && id.length > siteId.length + 1) {
      return { siteId, legacy: false, id };
    }
  }
  return null;
}

/** DSH credentials 服务上的记录后端（每条账号凭据为一条 grant 记录）。 */
class DshRecordBackend {
  constructor(getDshCredentials) {
    this.getDshCredentials = getDshCredentials;
  }

  service() {
    const svc = this.getDshCredentials();
    if (svc === undefined || svc === null) return null;
    return svc;
  }

  async read(key) {
    const svc = this.service();
    if (svc === null) return undefined;
    const record = await svc.readRecord(key);
    if (record === undefined || record === null || record.kind !== 'grant') return undefined;
    return record.payload;
  }

  async write(key, payload) {
    const svc = this.service();
    if (svc === null) throw new Error('credentials service unavailable');
    await svc.modifyRecord(key, async () => ({ kind: 'grant', payload }));
  }

  async update(key, mutate) {
    const svc = this.service();
    if (svc === null) throw new Error('credentials service unavailable');
    let result;
    await svc.modifyRecord(key, async (existing) => {
      const current =
        existing !== undefined && existing !== null && existing.kind === 'grant'
          ? existing.payload
          : undefined;
      const next = await mutate(current);
      if (next === undefined) {
        result = current;
        return undefined;
      }
      result = next;
      return { kind: 'grant', payload: next };
    });
    return result;
  }

  async delete(key) {
    const svc = this.service();
    if (svc === null) return;
    await svc.deleteRecord(key);
  }

  async listKeys() {
    const svc = this.service();
    if (svc === null) return [];
    const entries = await svc.listRecords();
    if (!Array.isArray(entries)) return [];
    return entries
      .map((entry) => (isRecord(entry) && typeof entry.key === 'string' ? entry.key : ''))
      .filter((key) => key.startsWith(`${SCOPE}/`));
  }
}

/** 无 DSH credentials 服务时的文件兜底后端（独立运行/测试）。 */
class FileRecordBackend {
  constructor(filePath) {
    this.filePath = filePath;
    this.queue = Promise.resolve();
  }

  async readAll() {
    try {
      const text = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(text);
      return isRecord(parsed) && isRecord(parsed.records) ? parsed.records : {};
    } catch {
      return {};
    }
  }

  async writeAll(records) {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ records }, null, 2), { mode: 0o600 });
    await fs.rename(tmp, this.filePath);
  }

  serialized(task) {
    const run = this.queue.catch(() => undefined).then(task);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async read(key) {
    return this.serialized(async () => {
      const records = await this.readAll();
      return records[key];
    });
  }

  async write(key, payload) {
    return this.serialized(async () => {
      const records = await this.readAll();
      records[key] = payload;
      await this.writeAll(records);
    });
  }

  async update(key, mutate) {
    return this.serialized(async () => {
      const records = await this.readAll();
      const current = records[key];
      const next = await mutate(current);
      if (next === undefined) return current;
      records[key] = next;
      await this.writeAll(records);
      return next;
    });
  }

  async delete(key) {
    return this.serialized(async () => {
      const records = await this.readAll();
      delete records[key];
      await this.writeAll(records);
    });
  }

  async listKeys() {
    return this.serialized(async () => Object.keys(await this.readAll()));
  }
}

/**
 * @param {object} options
 * @param {() => any} options.getDshCredentials 取 DSH credentials 服务
 * @param {(url: string, init?: object) => Promise<Response>} options.fetchImpl 带指纹的 fetch
 * @param {any} [options.logger]
 * @param {(siteId: string) => void} [options.onAccountChanged] 账号变化通知（驱动运行时重置缓存）
 * @param {() => number} [options.now]
 * @param {string} [options.fallbackStorePath] 无 credentials 服务时的文件兜底路径
 * @param {string} [options.machineIdPath]
 */
export function createAccountPool(options) {
  const getDshCredentials = options.getDshCredentials;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const logger = options.logger;
  const onAccountChanged = options.onAccountChanged ?? (() => {});
  const now = options.now ?? (() => Date.now());
  const fallbackPath =
    options.fallbackStorePath ?? path.join(os.homedir(), '.dsh', 'qwenwork-account-store.json');

  const dshBackend = new DshRecordBackend(getDshCredentials);
  const fileBackend = new FileRecordBackend(fallbackPath);

  let backendKind = null;
  let backend = null;
  function resolveBackend() {
    const kind = dshBackend.service() !== null ? 'dsh' : 'file';
    if (kind !== backendKind) {
      backendKind = kind;
      backend = kind === 'dsh' ? dshBackend : fileBackend;
      loaded = false;
      state = defaultState();
      loadedFrom = null;
    }
    return backend;
  }

  let loaded = false;
  let loadPromise = null;
  let loadedFrom = null;
  let state = defaultState();

  const balances = new Map(); // accountId -> snapshot
  const balanceInflight = new Map(); // accountId -> Promise
  const refreshInflight = new Map(); // accountId -> Promise
  const cooldowns = new Map(); // accountId -> { until, reason }
  const lastSelected = new Map(); // siteId -> accountId
  const lastAccountForRequest = new Map(); // siteId -> accountId（最近一次实际拿到凭据的账号）
  const balRefreshAt = new Map(); // siteId -> last attempt timestamp
  const balRefreshInflight = new Map(); // siteId -> Promise

  let keepAliveTimer = null;
  let balanceTimer = null;
  let startupTimers = [];
  let keepAliveRunning = null;
  let keepAliveStatus = {
    enabled: true,
    lastRunAt: null,
    lastRunRefreshed: 0,
    lastRunFailed: 0,
    lastError: null,
  };

  let stateQueue = Promise.resolve();
  function withState(task) {
    const run = stateQueue.catch(() => undefined).then(task);
    stateQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  async function readIndex() {
    const b = resolveBackend();
    const raw = await b.read(INDEX_KEY);
    return normalizeState(raw);
  }

  async function persistState(next) {
    const b = resolveBackend();
    await b.write(INDEX_KEY, next);
  }

  function updateMetadataFromCredential(account, cred) {
    const user = cred && cred.user ? cred.user : {};
    if (typeof user.id === 'string' && user.id !== '') account.userId = user.id;
    if (typeof user.name === 'string') account.name = user.name;
    else if (typeof user.username === 'string') account.name = user.username;
    if (typeof user.username === 'string') account.username = user.username;
    if (typeof user.email === 'string') account.email = user.email;
    if (typeof cred.loginMethod === 'string') account.loginMethod = cred.loginMethod;
    account.reauthRequired = false;
    account.lastRefreshError = null;
  }

  /** 从凭据记录重建状态：迁移旧单账号记录 + 收录没有被索引的账号记录。 */
  async function reconcile() {
    const b = resolveBackend();
    const fresh = await readIndex();
    const keys = await b.listKeys();
    const keySet = new Set(keys);
    const referenced = new Set();
    for (const account of Object.values(fresh.accounts)) referenced.add(account.recordKey);

    // 丢弃记录已不存在的账号
    for (const account of Object.values(fresh.accounts)) {
      if (!keySet.has(account.recordKey)) {
        delete fresh.accounts[account.id];
      }
    }

    let changed = false;
    for (const key of keys) {
      const parsed = parseRecordKeySiteId(key);
      if (parsed === null) continue;
      if (referenced.has(key)) continue;
      let payload;
      try {
        payload = await b.read(key);
      } catch {
        continue;
      }
      if (payload === undefined || payload === null) continue;
      let cred;
      try {
        cred = normalizeCredential(payload, parsed.siteId);
      } catch {
        continue;
      }
      let accountId = accountIdFor(parsed.siteId, cred);
      if (fresh.accounts[accountId] !== undefined) {
        // 同一用户的旧记录/孤儿记录：保留已有条目，跳过孤儿
        continue;
      }
      if (fresh.accounts[accountId] === undefined) {
        fresh.accounts[accountId] = {
          id: accountId,
          siteId: parsed.siteId,
          recordKey: key,
          userId: cred.user.id ?? null,
          name: cred.user.name ?? cred.user.username ?? '',
          username: cred.user.username ?? '',
          email: cred.user.email ?? '',
          loginMethod: cred.loginMethod ?? 'device-flow',
          addedAt: now(),
          lastUsedAt: null,
          lastRefreshAt: null,
          lastRefreshError: null,
          reauthRequired: false,
          disabled: false,
        };
        referenced.add(key);
        changed = true;
      }
    }
    if (changed) {
      await persistState(fresh);
    }
    return fresh;
  }

  async function ensureLoaded() {
    const wantKind = dshBackend.service() !== null ? 'dsh' : 'file';
    if (loaded && loadedFrom === wantKind) return state;
    if (loadPromise !== null && loadedFrom === wantKind) return loadPromise;
    const load = (async () => {
      const fresh = await reconcile();
      state = fresh;
      loaded = true;
      loadedFrom = wantKind;
      return state;
    })();
    loadPromise = load;
    try {
      return await load;
    } finally {
      if (loadPromise === load) loadPromise = null;
    }
  }

  async function mutateState(mutator) {
    return withState(async () => {
      const fresh = await reconcile();
      const result = await mutator(fresh);
      state = fresh;
      if (result && result.changed === true) {
        await persistState(fresh);
      }
      return result || { changed: true };
    });
  }

  function accountForSite(siteId) {
    return Object.values(state.accounts).filter((account) => account.siteId === siteId);
  }

  function balanceOf(accountId) {
    return balances.get(accountId) ?? null;
  }

  function cooldownOf(accountId) {
    return cooldowns.get(accountId) ?? null;
  }

  function memberOf(account, credential) {
    const balance = balanceOf(account.id);
    const cooldown = cooldownOf(account.id);
    let tokenExpiresAtMs = 0;
    if (credential && credential.expiresAt) {
      const ts = Date.parse(credential.expiresAt);
      if (Number.isFinite(ts)) tokenExpiresAtMs = ts;
    }
    return {
      account,
      balance,
      reauthRequired: account.reauthRequired === true || account.disabled === true,
      cooldownUntil: cooldown ? cooldown.until : undefined,
      cooldownReason: cooldown ? cooldown.reason : undefined,
      tokenExpiresAtMs,
    };
  }

  async function readCredentialFor(account) {
    const b = resolveBackend();
    const payload = await b.read(account.recordKey);
    if (payload === undefined || payload === null) return null;
    try {
      return normalizeCredential(payload, account.siteId);
    } catch {
      return null;
    }
  }

  async function buildMembers(siteId) {
    const accounts = accountForSite(siteId);
    const members = [];
    for (const account of accounts) {
      const cred = await readCredentialFor(account).catch(() => null);
      if (cred === null) {
        // 记录缺失：标记为需要重新登录（下一次自动选号跳过）
        if (!account.reauthRequired) {
          await mutateState((fresh) => {
            const target = fresh.accounts[account.id];
            if (target && target.reauthRequired !== true) {
              target.reauthRequired = true;
              target.lastRefreshError = '账号凭据记录缺失';
              return { changed: true };
            }
            return { changed: false };
          }).catch(() => undefined);
        }
        members.push(memberOf({ ...account, reauthRequired: true }, null));
        continue;
      }
      members.push(memberOf(account, cred));
    }
    return members;
  }

  function rankForSite(siteId, members) {
    const incumbentId = lastSelected.get(siteId);
    const rows = rankPool(members, now(), { incumbentId });
    const prefs = state.preferences;
    if (prefs.mode === 'manual' && prefs.activeAccountId) {
      const index = rows.findIndex((row) => row.account.id === prefs.activeAccountId);
      if (index > 0) {
        const pinned = rows[index];
        if (pinned.usable) {
          rows.splice(index, 1);
          rows.unshift(pinned);
        }
      }
    }
    return rows;
  }

  function pickFromRows(rows) {
    // 只从可用账号里选：负余额、额度冷却、需重新登录、令牌刷新退避中的账号都不应
    // 被兜底选中继续扣费。全部不可用时返回 null，不发出请求。
    return rows.find((row) => row.usable) ?? null;
  }

  // ——— 余额 ———
  function walletsUrlFor(siteId, credential) {
    const endpoint = resolveGatewayOrigin(credential, siteId);
    return `${endpoint}${WALLETS_PATH}`;
  }

  async function fetchWalletSnapshot(account, credential) {
    const site = siteOf(account.siteId);
    const headers = {
      Accept: 'application/json',
      ...buildGatewayClientHeaders(site, { token: credential.token }),
      'X-QwenWork-Language': 'zh-CN',
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WALLET_TIMEOUT_MS);
    try {
      const response = await fetchImpl(walletsUrlFor(account.siteId, credential), {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      const text = await response.text().catch(() => '');
      if (!response.ok) {
        const error = new Error(`wallets HTTP ${response.status}`);
        error.status = response.status;
        error.code = response.status === 401 || response.status === 403 ? 'API_UNAUTHORIZED' : 'HTTP';
        throw error;
      }
      if (text.trim() === '') return parseWalletSnapshot({}, now());
      return parseWalletSnapshot(JSON.parse(text), now());
    } finally {
      clearTimeout(timer);
    }
  }

  function refreshAccountBalance(account, opts = {}) {
    const existing = balanceInflight.get(account.id);
    if (existing !== undefined && opts.force !== true) return existing;
    const run = (async () => {
      if (account.reauthRequired === true) {
        balances.set(account.id, {
          ok: false,
          error: account.lastRefreshError || '需要重新登录',
          errorCode: 'credential-rejected',
          fetchedAt: now(),
        });
        return balances.get(account.id);
      }
      let credential;
      try {
        credential = await ensureFreshCredential(account);
      } catch (error) {
        balances.set(account.id, {
          ok: false,
          error: errorText(error),
          errorCode: isQwenError(error) ? error.code : 'NETWORK',
          fetchedAt: now(),
        });
        return balances.get(account.id);
      }
      if (credential === null || credential === undefined) {
        balances.set(account.id, {
          ok: false,
          error: '登录凭据不可用',
          errorCode: 'credential-rejected',
          fetchedAt: now(),
        });
        return balances.get(account.id);
      }
      try {
        const snapshot = await fetchWalletSnapshot(account, credential);
        balances.set(account.id, snapshot);
        return snapshot;
      } catch (error) {
        // token 可能刚被服务端吊销/过期：强制续期一次再重试
        if (error && (error.status === 401 || error.code === 'API_UNAUTHORIZED')) {
          try {
            const refreshed = await ensureFreshCredential(account, { forceRefresh: true });
            if (refreshed !== null && refreshed !== undefined) {
              const snapshot = await fetchWalletSnapshot(account, refreshed);
              balances.set(account.id, snapshot);
              return snapshot;
            }
          } catch {
            /* 落到下面的错误记录 */
          }
        }
        balances.set(account.id, {
          ok: false,
          error: errorText(error),
          errorCode: error && error.code ? error.code : 'NETWORK',
          fetchedAt: now(),
        });
        return balances.get(account.id);
      }
    })();
    balanceInflight.set(account.id, run);
    run.finally(() => {
      if (balanceInflight.get(account.id) === run) balanceInflight.delete(account.id);
    });
    return run;
  }

  async function refreshBalancesForSite(siteId, opts = {}) {
    await ensureLoaded();
    const accounts = accountForSite(siteId);
    await Promise.all(accounts.map((account) => refreshAccountBalance(account, opts)));
    balRefreshAt.set(siteId, now());
  }

  async function refreshAllBalances(opts = {}) {
    await ensureLoaded();
    const sites = [...new Set(Object.values(state.accounts).map((a) => a.siteId))];
    for (const siteId of sites) {
      const existing = balRefreshInflight.get(siteId);
      if (existing !== undefined && opts.force !== true) {
        await existing.catch(() => undefined);
        continue;
      }
      const run = refreshBalancesForSite(siteId, opts).catch((error) => {
        logger?.warn?.(`dsh-qwenwork: 刷新账号余额失败（${siteId}）：${errorText(error)}`);
      });
      balRefreshInflight.set(siteId, run);
      try {
        await run;
      } finally {
        if (balRefreshInflight.get(siteId) === run) balRefreshInflight.delete(siteId);
      }
    }
  }

  async function ensureBalancesReady(siteId, opts = {}) {
    const members = accountForSite(siteId);
    if (members.length === 0) return;
    const anyKnown = members.some((account) => {
      const b = balances.get(account.id);
      return b !== undefined && b.fetchedAt !== undefined;
    });
    const lastAt = balRefreshAt.get(siteId) ?? 0;
    const stale = now() - lastAt > BALANCE_TTL_MS;
    if ((!anyKnown || opts.force === true) && !balRefreshInflight.has(siteId)) {
      const run = refreshBalancesForSite(siteId, { force: opts.force === true }).catch(() => undefined);
      balRefreshInflight.set(siteId, run);
      try {
        await run;
      } finally {
        if (balRefreshInflight.get(siteId) === run) balRefreshInflight.delete(siteId);
      }
    } else if (stale && !balRefreshInflight.has(siteId)) {
      const run = refreshBalancesForSite(siteId).catch(() => undefined);
      balRefreshInflight.set(siteId, run);
      run.finally(() => {
        if (balRefreshInflight.get(siteId) === run) balRefreshInflight.delete(siteId);
      });
    }
  }

  // ——— 令牌保活 ———
  function refreshSkewFor(credential) {
    const base = computeRefreshSkewMs(credential);
    if (credential.refreshTokenExpiresAt) {
      const rt = Date.parse(credential.refreshTokenExpiresAt);
      if (Number.isFinite(rt)) {
        const lifetime = rt - now();
        if (lifetime > 0) return Math.max(base, Math.min(lifetime * 0.3, AT_RISK_WINDOW_MS));
      }
    }
    return base;
  }

  function needsRefresh(credential, minSkewMs) {
    const t = now();
    if (isTokenExpired(credential, minSkewMs, t)) return true;
    if (credential.refreshTokenExpiresAt) {
      const rt = Date.parse(credential.refreshTokenExpiresAt);
      if (Number.isFinite(rt) && rt - minSkewMs <= t) return true;
    }
    return false;
  }

  async function persistAccountMeta(accountId, patch) {
    await mutateState((fresh) => {
      const target = fresh.accounts[accountId];
      if (!target) return { changed: false };
      Object.assign(target, patch);
      return { changed: true };
    }).catch((error) => {
      logger?.warn?.(`dsh-qwenwork: 保存账号状态失败：${errorText(error)}`);
    });
  }

  /** 令牌续期失败/退避只覆盖普通冷却，不覆盖仍在生效的上游 QUOTA 冷却。 */
  function setTransientCooldown(accountId, until, reason = 'unavailable') {
    const prior = cooldowns.get(accountId);
    if (prior && prior.reason === 'quota' && prior.until > now()) return;
    cooldowns.set(accountId, { until, reason });
  }

  /** 续期成功清掉普通冷却，但保留仍在生效的 QUOTA 冷却（避免续期顺带解除额度冷却）。 */
  function clearTransientCooldown(accountId) {
    const prior = cooldowns.get(accountId);
    if (prior && prior.reason === 'quota' && prior.until > now()) return;
    cooldowns.delete(accountId);
  }

  async function markRefreshFailure(account, error) {
    const authFailure = isAuthFailure(error);
    const message = errorText(error);
    if (authFailure) {
      account.reauthRequired = true;
      account.lastRefreshError = message;
      cooldowns.delete(account.id);
      await persistAccountMeta(account.id, {
        reauthRequired: true,
        lastRefreshError: message,
      });
      logger?.warn?.(`dsh-qwenwork: 账号 ${account.name || account.id} 续期被拒绝，需要重新登录：${message}`);
    } else {
      setTransientCooldown(account.id, now() + PROACTIVE_REFRESH_RETRY_COOLDOWN_MS);
      account.lastRefreshError = message;
      await persistAccountMeta(account.id, { lastRefreshError: message });
    }
  }

  async function markRefreshSuccess(account, credential) {
    clearTransientCooldown(account.id);
    account.reauthRequired = false;
    account.lastRefreshError = null;
    account.lastRefreshAt = now();
    updateMetadataFromCredential(account, credential);
    await persistAccountMeta(account.id, {
      name: account.name,
      username: account.username,
      email: account.email,
      userId: account.userId,
      loginMethod: account.loginMethod,
      lastRefreshAt: account.lastRefreshAt,
      lastRefreshError: null,
      reauthRequired: false,
    });
  }

  function ensureFreshCredential(account, opts = {}) {
    const existing = refreshInflight.get(account.id);
    if (existing !== undefined && opts.forceRefresh !== true) return existing;
    const run = (async () => {
      const b = resolveBackend();
      let credential;
      try {
        credential = await readCredentialFor(account);
      } catch {
        credential = null;
      }
      if (credential === null) {
        await persistAccountMeta(account.id, {
          reauthRequired: true,
          lastRefreshError: '账号凭据记录缺失或损坏',
        }).catch(() => undefined);
        account.reauthRequired = true;
        return null;
      }
      updateMetadataFromCredential(account, credential);
      const skew = refreshSkewFor(credential);
      const force = opts.forceRefresh === true;
      if (!force && !needsRefresh(credential, skew)) return credential;
      // 提前续期刚失败过（临时网络错误）且当前 token 仍有效：先用着，不每个请求都撞一次
      const cd = cooldowns.get(account.id);
      if (!force && cd && cd.until > now() && !isTokenExpired(credential, 60_000, now())) {
        return credential;
      }
      if (!credential.refreshToken) {
        if (isTokenExpired(credential, 60_000, now())) {
          await persistAccountMeta(account.id, {
            reauthRequired: true,
            lastRefreshError: '登录已过期且缺少 refresh token',
          });
          account.reauthRequired = true;
          return null;
        }
        return credential;
      }
      let outcome = null;
      let failure = null;
      try {
        await b
          .update(account.recordKey, async (payload) => {
            if (payload === undefined || payload === null) {
              failure = new Error('账号凭据记录缺失');
              return undefined;
            }
            let current;
            try {
              current = normalizeCredential(payload, account.siteId);
            } catch (error) {
              failure = error;
              return undefined;
            }
            // 别的进程/并发请求可能刚刚刷新过：再次检查避免重复轮换 refresh token
            if (!force && !needsRefresh(current, refreshSkewFor(current))) {
              outcome = { credential: current, skipped: true };
              return undefined;
            }
            if (!current.refreshToken) {
              const error = new Error('登录已过期且缺少 refresh token');
              error.code = 'TOKEN_EXPIRED_NO_REFRESH';
              failure = error;
              return undefined;
            }
            const refreshed = await refreshDeviceToken({
              siteId: account.siteId,
              endpoint: resolveGatewayOrigin(current, account.siteId),
              credential: current,
              fetchImpl,
              timeoutMs: TOKEN_REFRESH_TIMEOUT_MS,
              now: now(),
            });
            const rotated =
              refreshed.refreshToken !== null && refreshed.refreshToken !== current.refreshToken;
            const nextRefreshExpiresAt =
              refreshed.refreshTokenExpiresAt !== null
                ? refreshed.refreshTokenExpiresAt
                : rotated
                  ? null
                  : current.refreshTokenExpiresAt;
            const next = normalizeCredential(
              {
                ...current,
                token: refreshed.token,
                refreshToken: refreshed.refreshToken ?? current.refreshToken,
                expiresAt: refreshed.expiresAt,
                refreshTokenExpiresAt: nextRefreshExpiresAt,
              },
              account.siteId,
            );
            outcome = { credential: next };
            return next;
          })
          .catch((error) => {
            failure = error;
          });
      } catch (error) {
        failure = error;
      }
      if (failure !== null) {
        const currentValid = !isTokenExpired(credential, 60_000, now());
        if (!isAuthFailure(failure) && currentValid) {
          // 提前续期遇到临时网络错误：先用仍在有效期内的凭据，并退避一段时间再试
          setTransientCooldown(account.id, now() + PROACTIVE_REFRESH_RETRY_COOLDOWN_MS);
          account.lastRefreshError = errorText(failure);
          await persistAccountMeta(account.id, { lastRefreshError: account.lastRefreshError });
          logger?.warn?.(
            `dsh-qwenwork: 账号 ${account.name || account.id} 提前续期失败，暂用未过期凭据：${errorText(failure)}`,
          );
          return credential;
        }
        await markRefreshFailure(account, failure);
        if (!isAuthFailure(failure) && currentValid) return credential;
        return null;
      }
      if (outcome === null) {
        // 更新回调未产出结果：重新读取一次凭据
        return readCredentialFor(account).catch(() => null);
      }
      const next = outcome.credential;
      if (outcome.skipped === true) {
        clearTransientCooldown(account.id);
        return next;
      }
      await markRefreshSuccess(account, next);
      logger?.info?.(
        `dsh-qwenwork: 账号 ${account.name || account.id} 令牌已保活续期，新到期时间 ${next.expiresAt ?? '未知'}`,
      );
      return next;
    })();
    refreshInflight.set(account.id, run);
    run.finally(() => {
      if (refreshInflight.get(account.id) === run) refreshInflight.delete(account.id);
    });
    return run;
  }

  async function runKeepAlive(opts = {}) {
    if (keepAliveRunning !== null && opts.force !== true) return keepAliveRunning;
    const run = (async () => {
      await ensureLoaded();
      if (state.preferences.keepAliveEnabled === false) {
        keepAliveStatus = { ...keepAliveStatus, enabled: false, lastRunAt: now() };
        return keepAliveStatus;
      }
      const accounts = Object.values(state.accounts);
      let refreshed = 0;
      let failed = 0;
      let lastError = null;
      for (const account of accounts) {
        if (account.disabled === true) continue;
        const before = await readCredentialFor(account).catch(() => null);
        const tokenBefore = before ? before.token : '';
        try {
          const next = await ensureFreshCredential(account);
          if (next === null) {
            failed += 1;
          } else if (next.token !== tokenBefore) {
            refreshed += 1;
          }
        } catch (error) {
          failed += 1;
          lastError = errorText(error);
        }
      }
      keepAliveStatus = {
        enabled: true,
        lastRunAt: now(),
        lastRunRefreshed: refreshed,
        lastRunFailed: failed,
        lastError,
      };
      return keepAliveStatus;
    })();
    keepAliveRunning = run;
    try {
      return await run;
    } finally {
      if (keepAliveRunning === run) keepAliveRunning = null;
    }
  }

  function startTimers() {
    if (keepAliveTimer !== null) return;
    keepAliveTimer = setInterval(() => {
      void runKeepAlive().catch(() => undefined);
    }, KEEPALIVE_INTERVAL_MS);
    keepAliveTimer.unref?.();
    balanceTimer = setInterval(() => {
      void refreshAllBalances().catch(() => undefined);
    }, BALANCE_TIMER_INTERVAL_MS);
    balanceTimer.unref?.();
    const kickKeepAlive = setTimeout(() => {
      void runKeepAlive().catch(() => undefined);
    }, 2_500);
    kickKeepAlive.unref?.();
    const kickBalances = setTimeout(() => {
      void refreshAllBalances().catch(() => undefined);
    }, 2_000);
    kickBalances.unref?.();
    startupTimers = [kickKeepAlive, kickBalances];
  }

  function stopTimers() {
    if (keepAliveTimer !== null) clearInterval(keepAliveTimer);
    if (balanceTimer !== null) clearInterval(balanceTimer);
    for (const timer of startupTimers) clearTimeout(timer);
    keepAliveTimer = null;
    balanceTimer = null;
    startupTimers = [];
  }

  // ——— 账号选择（供 store.read 与 UI 共用） ———
  async function selectCandidate(siteId, excludeIds) {
    await ensureLoaded();
    const members = await buildMembers(siteId);
    if (members.length === 0) return null;
    await ensureBalancesReady(siteId);
    const refreshedMembers = await buildMembers(siteId);
    const rows = rankForSite(siteId, refreshedMembers);
    const filtered =
      excludeIds && excludeIds.size > 0
        ? rows.filter((row) => !excludeIds.has(row.account.id))
        : rows;
    return pickFromRows(filtered);
  }

  /**
   * 选号并返回本次实际拿到的凭据与账号 id（供适配器按请求归因额度失败）。
   * 没有可用账号时返回 { credential: undefined, accountId: null }，不抛错。
   */
  async function readRequestCredential(siteId, excludeIds) {
    const excluded = new Set(excludeIds ?? []);
    const accounts = accountForSite(siteId);
    const maxAttempts = Math.max(1, accounts.length);
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const row = await selectCandidate(siteId, excluded);
      if (row === null) return { credential: undefined, accountId: null };
      const account = state.accounts[row.account.id] ?? row.account;
      try {
        const credential = await ensureFreshCredential(account);
        if (credential !== null && credential !== undefined) {
          lastSelected.set(siteId, account.id);
          lastAccountForRequest.set(siteId, account.id);
          return { credential, accountId: account.id };
        }
        excluded.add(account.id);
      } catch (error) {
        await markRefreshFailure(account, error).catch(() => undefined);
        excluded.add(account.id);
      }
    }
    return { credential: undefined, accountId: null };
  }

  async function getSelectedCredential(siteId, excludeIds) {
    return (await readRequestCredential(siteId, excludeIds)).credential;
  }

  // ——— 对外 store 接口（与 DshCredentialStore 同形） ———
  const store = {
    async read(siteId) {
      return getSelectedCredential(siteId);
    },

    async write(siteId, credential) {
      await ensureLoaded();
      const normalized = normalizeCredential(credential, siteId);
      const account = await withState(async () => {
        const fresh = await reconcile();
        const existing = Object.values(fresh.accounts).find((a) => {
          if (a.siteId !== siteId) return false;
          if (normalized.user.id !== null && a.userId === normalized.user.id) return true;
          if (normalized.user.email !== null && a.email === normalized.user.email) return true;
          return false;
        });
        let target = existing;
        if (target === undefined) {
          let id = accountIdFor(siteId, normalized);
          let suffix = 2;
          const usedKeys = new Set(Object.values(fresh.accounts).map((a) => a.recordKey));
          while (fresh.accounts[id] !== undefined) {
            id = `${accountIdFor(siteId, normalized)}-${suffix}`;
            suffix += 1;
          }
          let recordKey = legacyKey(siteId);
          if (usedKeys.has(recordKey)) recordKey = accountKey(id);
          while (usedKeys.has(recordKey)) {
            recordKey = `${accountKey(id)}-${suffix}`;
            suffix += 1;
          }
          target = {
            id,
            siteId,
            recordKey,
            userId: normalized.user.id ?? null,
            name: normalized.user.name ?? normalized.user.username ?? '',
            username: normalized.user.username ?? '',
            email: normalized.user.email ?? '',
            loginMethod: normalized.loginMethod ?? 'device-flow',
            addedAt: now(),
            lastUsedAt: null,
            lastRefreshAt: null,
            lastRefreshError: null,
            reauthRequired: false,
            disabled: false,
          };
          fresh.accounts[id] = target;
        }
        updateMetadataFromCredential(target, normalized);
        if (fresh.preferences.mode === 'manual' && fresh.preferences.activeAccountId === null) {
          fresh.preferences.mode = 'auto';
        }
        state = fresh;
        await persistState(fresh);
        return target;
      });
      const b = resolveBackend();
      await b.write(account.recordKey, normalized);
      cooldowns.delete(account.id);
      return account;
    },

    async update(siteId, mutate) {
      await ensureLoaded();
      let targetId = lastSelected.get(siteId);
      if (state.preferences.mode === 'manual' && state.preferences.activeAccountId) {
        targetId = state.preferences.activeAccountId;
      }
      if (targetId === undefined || state.accounts[targetId] === undefined) {
        const row = await selectCandidate(siteId);
        if (row === null) return undefined;
        targetId = row.account.id;
      }
      const account = state.accounts[targetId];
      const b = resolveBackend();
      let result;
      try {
        await b.update(account.recordKey, async (payload) => {
          const current =
            payload === undefined || payload === null
              ? undefined
              : normalizeCredential(payload, siteId);
          const next = await mutate(current);
          if (next === undefined) {
            result = current;
            return undefined;
          }
          const normalized = normalizeCredential(next, siteId);
          result = normalized;
          updateMetadataFromCredential(account, normalized);
          return normalized;
        });
      } catch (error) {
        // 刷新失败：标记账号状态；若还有别的可用账号则改用另一个，避免一次请求直接失败
        await markRefreshFailure(account, error).catch(() => undefined);
        const alt = await getSelectedCredential(siteId, new Set([account.id])).catch(() => undefined);
        if (alt !== undefined) {
          lastSelected.set(siteId, lastAccountForRequest.get(siteId) ?? targetId);
          return alt;
        }
        throw error;
      }
      if (result !== undefined && result !== null) {
        await persistAccountMeta(account.id, { reauthRequired: false, lastRefreshError: null }).catch(
          () => undefined,
        );
      }
      return result;
    },

    async clear(siteId) {
      await ensureLoaded();
      let targetId = lastSelected.get(siteId);
      if (state.preferences.mode === 'manual' && state.preferences.activeAccountId) {
        targetId = state.preferences.activeAccountId;
      }
      if (targetId === undefined || state.accounts[targetId] === undefined) {
        const row = await selectCandidate(siteId);
        if (row === null) return false;
        targetId = row.account.id;
      }
      const removed = await removeAccount(targetId, { notify: false });
      return removed;
    },
  };

  // ——— 账号管理 API ———
  async function listAccounts(siteId, opts = {}) {
    await ensureLoaded();
    if (opts.refresh === true) {
      await refreshBalancesForSite(siteId, { force: opts.force === true }).catch(() => undefined);
    } else {
      await ensureBalancesReady(siteId).catch(() => undefined);
    }
    const members = await buildMembers(siteId);
    const rows = rankForSite(siteId, members);
    const rankIndex = new Map(rows.map((row, index) => [row.account.id, index]));
    const selectedRow = pickFromRows(rows);
    const out = [];
    for (const member of members) {
      const account = member.account;
      const cred = await readCredentialFor(account).catch(() => null);
      const balance = balanceOf(account.id);
      const tokenInfo = cred === null
        ? null
        : {
            expiresAt: cred.expiresAt ?? null,
            refreshTokenExpiresAt: cred.refreshTokenExpiresAt ?? null,
            hasRefreshToken: typeof cred.refreshToken === 'string' && cred.refreshToken !== '',
            needsRefresh: needsRefresh(cred, refreshSkewFor(cred)),
            issuedAt: (() => {
              const claims = decodeJwtPayload(cred.token);
              return claims && typeof claims.iat === 'number'
                ? new Date(claims.iat * 1000).toISOString()
                : null;
            })(),
          };
      const row = rows.find((r) => r.account.id === account.id);
      out.push({
        id: account.id,
        siteId: account.siteId,
        name: account.name || account.username || account.email || account.id,
        username: account.username,
        email: account.email,
        userId: account.userId,
        loginMethod: account.loginMethod,
        addedAt: account.addedAt || null,
        lastUsedAt: account.lastUsedAt || null,
        lastRefreshAt: account.lastRefreshAt || null,
        lastRefreshError: account.lastRefreshError || null,
        reauthRequired: account.reauthRequired === true,
        disabled: account.disabled === true,
        manualActive: state.preferences.mode === 'manual' && state.preferences.activeAccountId === account.id,
        selected: selectedRow !== null && selectedRow.account.id === account.id,
        excludedBy: row ? row.excludedBy ?? null : null,
        rank: rankIndex.get(account.id) ?? null,
        balance: balance
          ? {
              ok: balance.ok === true,
              total: balance.total ?? null,
              daily: balance.daily ?? null,
              monthly: balance.monthly ?? null,
              longterm: balance.longterm ?? null,
              expiringSoon: balance.expiringSoon ?? null,
              atRiskAmount: balance.atRiskAmount ?? null,
              earliestExpiryMs: balance.earliestExpiryMs ?? null,
              fetchedAt: balance.fetchedAt ?? null,
              error: balance.error ?? null,
            }
          : null,
        token: tokenInfo,
      });
    }
    out.sort((a, b) => {
      if (a.siteId !== b.siteId) return a.siteId < b.siteId ? -1 : 1;
      const ra = rankIndex.get(a.id) ?? 999;
      const rb = rankIndex.get(b.id) ?? 999;
      return ra - rb;
    });
    return {
      ok: true,
      siteId,
      mode: state.preferences.mode,
      activeAccountId: state.preferences.activeAccountId,
      selectedAccountId: selectedRow ? selectedRow.account.id : null,
      incumbentId: lastSelected.get(siteId) ?? null,
      keepAlive: {
        intervalMs: KEEPALIVE_INTERVAL_MS,
        ...keepAliveStatus,
        enabled: state.preferences.keepAliveEnabled !== false,
      },
      accounts: out,
    };
  }

  async function useAccount(siteId, accountId) {
    await ensureLoaded();
    if (accountId === null || accountId === undefined || accountId === '') {
      await mutateState((fresh) => {
        fresh.preferences.mode = 'auto';
        fresh.preferences.activeAccountId = null;
        return { changed: true };
      });
      lastSelected.delete(siteId);
      onAccountChanged(siteId);
      return { ok: true, mode: 'auto', activeAccountId: null };
    }
    const target = state.accounts[accountId];
    if (target === undefined || target.siteId !== siteId) {
      return { ok: false, error: 'account-not-found' };
    }
    await mutateState((fresh) => {
      fresh.preferences.mode = 'manual';
      fresh.preferences.activeAccountId = accountId;
      return { changed: true };
    });
    lastSelected.set(siteId, accountId);
    onAccountChanged(siteId);
    return { ok: true, mode: 'manual', activeAccountId: accountId };
  }

  async function removeAccount(accountId, opts = {}) {
    await ensureLoaded();
    const account = state.accounts[accountId];
    if (account === undefined) return false;
    const b = resolveBackend();
    await b.delete(account.recordKey).catch(() => undefined);
    await mutateState((fresh) => {
      delete fresh.accounts[accountId];
      if (fresh.preferences.activeAccountId === accountId) {
        fresh.preferences.activeAccountId = null;
        fresh.preferences.mode = 'auto';
      }
      return { changed: true };
    });
    balances.delete(accountId);
    cooldowns.delete(accountId);
    if (lastSelected.get(account.siteId) === accountId) lastSelected.delete(account.siteId);
    if (lastAccountForRequest.get(account.siteId) === accountId) {
      lastAccountForRequest.delete(account.siteId);
    }
    if (opts.notify !== false) onAccountChanged(account.siteId);
    return true;
  }

  async function setKeepAlive(enabled) {
    await ensureLoaded();
    await mutateState((fresh) => {
      fresh.preferences.keepAliveEnabled = enabled === true;
      return { changed: true };
    });
    return { ok: true, enabled: enabled === true };
  }

  async function refreshAll(opts = {}) {
    await ensureLoaded();
    // 手动「立即刷新余额并续期」：不论是否临近过期都强制走一次 refresh 接口，
    // 让用户能主动轮换令牌、也可用来验证续期能力（自动定时器仍只在临近过期时续期）。
    const accounts = Object.values(state.accounts).filter((account) => {
      if (account.disabled === true) return false;
      return opts.siteId === undefined ? true : account.siteId === opts.siteId;
    });
    let refreshed = 0;
    let failed = 0;
    let lastError = null;
    for (const account of accounts) {
      try {
        const before = await readCredentialFor(account).catch(() => null);
        const tokenBefore = before ? before.token : '';
        const next = await ensureFreshCredential(account, { forceRefresh: true });
        if (next === null) failed += 1;
        else if (next.token !== tokenBefore) refreshed += 1;
      } catch (error) {
        failed += 1;
        lastError = errorText(error);
      }
    }
    keepAliveStatus = {
      ...keepAliveStatus,
      enabled: state.preferences.keepAliveEnabled !== false,
      lastRunAt: now(),
      lastRunRefreshed: refreshed,
      lastRunFailed: failed,
      lastError,
    };
    await refreshAllBalances({ force: true }).catch(() => undefined);
    if (opts.siteId) {
      await refreshBalancesForSite(opts.siteId, { force: true }).catch(() => undefined);
    }
    return keepAliveStatus;
  }

  async function reload() {
    loaded = false;
    loadedFrom = null;
    state = defaultState();
    balances.clear();
    cooldowns.clear();
    lastSelected.clear();
    lastAccountForRequest.clear();
    balRefreshAt.clear();
    return ensureLoaded();
  }

  // ——— 路由需要的辅助信息 ———
  function sitesWithAccounts() {
    return [...new Set(Object.values(state.accounts).map((a) => a.siteId))];
  }

  /**
   * 读取指定账号的可用凭据。不改选号偏好（preferences）与 lastSelected，也不触碰
   * 其它账号；但与自动选号共用同一套续期与失败标记：续期成功会清掉该账号的冷却与
   * 「需重新登录」，续期被拒会标记该账号需重新登录，从而影响后续自动选号。
   * 账号已不存在、凭据失效或站点不匹配时返回 {ok:false,...}，由调用方决定如何提示。
   * @param {string} siteId
   * @param {string} accountId
   * @returns {Promise<{ok: true, accountId: string, name: string, credential: any} | {ok: false, error: string, message: string, accountId: string}>}
   */
  async function getCredentialForAccount(siteId, accountId) {
    await ensureLoaded();
    if (typeof accountId !== 'string' || accountId === '') {
      return { ok: false, error: 'account-not-found', message: '缺少账号 ID', accountId: '' };
    }
    const account = state.accounts[accountId];
    if (account === undefined || account.siteId !== siteId) {
      return { ok: false, error: 'account-not-found', message: '未找到该账号', accountId };
    }
    try {
      const credential = await ensureFreshCredential(account);
      if (credential === null || credential === undefined) {
        return {
          ok: false,
          error: 'account-unavailable',
          message: account.lastRefreshError || '该账号登录已失效，请重新登录',
          accountId,
        };
      }
      return {
        ok: true,
        accountId,
        name: account.name || account.username || account.email || account.id,
        credential,
      };
    } catch (error) {
      await markRefreshFailure(account, error).catch(() => undefined);
      return { ok: false, error: 'account-unavailable', message: errorText(error), accountId };
    }
  }

  function currentRequestAccountId(siteId) {
    return lastAccountForRequest.get(siteId) ?? lastSelected.get(siteId) ?? null;
  }

  function markRequestFailure(
    siteId,
    accountId,
    kind = 'unavailable',
    cooldownMs = kind === 'quota' ? QUOTA_COOLDOWN_MS : TRANSIENT_COOLDOWN_MS,
  ) {
    if (typeof accountId !== 'string' || accountId === '') return;
    const account = state.accounts[accountId];
    if (account === undefined || account.siteId !== siteId) return;
    const duration = Number.isFinite(cooldownMs) && cooldownMs > 0 ? cooldownMs : TRANSIENT_COOLDOWN_MS;
    cooldowns.set(accountId, { until: now() + duration, reason: kind });
  }

  /**
   * 同步判断「排除某个账号后是否还有别的可用账号」。
   *
   * 用于 429 / RATE_LIMIT 的换号决策：只有一个可用账号时绝不能把它冷却，
   * 否则下一次请求会拿不到凭据（反而变成致命的 MISSING_CREDENTIAL）。
   * 只看内存里的余额快照与冷却状态，不触发任何网络请求。
   */
  function hasUsableAlternate(siteId, excludeId) {
    for (const account of accountForSite(siteId)) {
      if (account.id === excludeId) continue;
      if (account.disabled === true || account.reauthRequired === true) continue;
      const cooldown = cooldowns.get(account.id);
      if (cooldown !== undefined && cooldown.until > now()) continue;
      const balance = balances.get(account.id);
      if (balance !== undefined && balance !== null && balance.ok === true && balance.total <= 0) continue;
      return true;
    }
    return false;
  }

  return {
    store,
    // 生命周期
    ensureLoaded,
    start: startTimers,
    stop: stopTimers,
    reload,
    // 查询/管理
    listAccounts,
    sitesWithAccounts,
    getCredentialForAccount,
    useAccount,
    removeAccount,
    setKeepAlive,
    refreshAll,
    runKeepAlive,
    refreshAllBalances,
    // 供适配层诊断/测试
    getCurrentCredential: getSelectedCredential,
    readRequestCredential,
    currentRequestAccountId,
    markRequestFailure,
    hasUsableAlternate,
    _internal: {
      get state() {
        return state;
      },
      balances,
      cooldowns,
      lastSelected,
      rankPool,
    },
  };
}

export { INDEX_KEY as ACCOUNT_POOL_INDEX_KEY, SCOPE as ACCOUNT_SCOPE };
