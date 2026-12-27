/**
 * Upstream QUOTA / RATE_LIMIT guard for the QwenWork adapter.
 *
 * Balance snapshots can be stale between refresh ticks (60s), so a request may
 * still hit the upstream with an account whose credits are exhausted. The
 * vendor adapter classifies that response as an LlmError with code `QUOTA`
 * (status 402 or quota wording). This decorator observes the stream and writes
 * a per-account cooldown back into the account pool so the next request picks
 * the next healthy account instead of hammering the same overdrawn one.
 *
 * 千问办公个人基础版还有「每账号、每模型 4 次/分钟」的硬配额，超了返回
 * 429 / RATE_LIMIT。这一类失败也应让出问题账号：仅在池里还有别的可用账号时
 * 才冷却当前账号，避免单账号场景把唯一的账号锁死。
 *
 * The account actually used is attributed per request via AsyncLocalStorage:
 * `store.read` is wrapped to record which account id that read selected for
 * the currently executing model stream. The request error itself is always
 * re-thrown unchanged.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { siteIdOfProvider } from '../vendor/dsh-qwenwork-connect/dist/core/index.js';

const QUOTA_CODES = new Set(['QUOTA', 'ACCOUNT_QUOTA']);
const RATE_LIMIT_CODES = new Set(['RATE_LIMIT', 'RATE_LIMITED', 'TOO_MANY_REQUESTS']);

function failureCodeOf(value) {
  if (value === null || typeof value !== 'object') return '';
  const direct = value.code;
  if (typeof direct === 'string' && direct !== '') return direct;
  const nested = value.failure;
  if (nested !== null && typeof nested === 'object' && typeof nested.code === 'string') {
    return nested.code;
  }
  return '';
}

/** True when an LlmError or stream failure payload means the account is out of quota. */
export function isQuotaFailure(value) {
  const code = failureCodeOf(value);
  if (QUOTA_CODES.has(code)) return true;
  const status = value?.status ?? value?.failure?.status;
  return status === 402;
}

/** True when an LlmError or stream failure payload means upstream rate-limited us. */
export function isRateLimitFailure(value) {
  const code = failureCodeOf(value);
  if (RATE_LIMIT_CODES.has(code)) return true;
  const status = value?.status ?? value?.failure?.status;
  return status === 429;
}

function isQuotaFinishChunk(chunk) {
  return (
    chunk !== null &&
    typeof chunk === 'object' &&
    chunk.type === 'finish' &&
    chunk.reason?.kind === 'error' &&
    isQuotaFailure(chunk.reason.failure)
  );
}

function isRateLimitFinishChunk(chunk) {
  return (
    chunk !== null &&
    typeof chunk === 'object' &&
    chunk.type === 'finish' &&
    chunk.reason?.kind === 'error' &&
    isRateLimitFailure(chunk.reason.failure)
  );
}

/**
 * Decorate the QwenWork adapter so upstream QUOTA failures cool the account
 * that served the request. Returns the same adapter for chaining.
 */
export function withQuotaGuardAdapter(adapter, { accountPool, logger } = {}) {
  if (!adapter || typeof adapter.streamWithContext !== 'function' || !accountPool) return adapter;
  if (adapter.__dshQwenworkQuotaGuarded === true) return adapter;
  adapter.__dshQwenworkQuotaGuarded = true;

  const requestFailure = new AsyncLocalStorage();

  // Attribute store.read selections to the model stream currently executing on
  // this async context. The original return value is passed through untouched.
  const store = accountPool.store;
  if (store && typeof store.read === 'function' && typeof accountPool.readRequestCredential === 'function') {
    if (store.read.__dshQwenworkQuotaGuarded !== true) {
      const originalRead = store.read.bind(store);
      const guardedRead = async function (siteId) {
        const scope = requestFailure.getStore();
        if (!scope || scope.siteId !== siteId) return originalRead(siteId);
        const picked = await accountPool.readRequestCredential(siteId);
        if (picked && typeof picked.accountId === 'string' && picked.accountId !== '') {
          scope.accountId = picked.accountId;
        }
        return picked ? picked.credential : undefined;
      };
      guardedRead.__dshQwenworkQuotaGuarded = true;
      guardedRead.__dshQwenworkOriginal = originalRead;
      store.read = guardedRead;
    }
  }

  const recordFailure = (scope, kind) => {
    if (scope.recorded === true) return;
    const siteId = scope.siteId;
    if (typeof siteId !== 'string' || siteId === '') return;
    const accountId =
      scope.accountId ??
      (typeof accountPool.currentRequestAccountId === 'function'
        ? accountPool.currentRequestAccountId(siteId)
        : null);
    if (typeof accountId !== 'string' || accountId === '') return;
    if (typeof accountPool.markRequestFailure !== 'function') return;
    if (kind === 'rate-limit') {
      // 单账号时冷却等于自杀：下一次请求拿不到凭据会变成致命错误。
      if (
        typeof accountPool.hasUsableAlternate === 'function' &&
        accountPool.hasUsableAlternate(siteId, accountId) !== true
      ) {
        logger?.warn?.(
          `dsh-qwenwork: 账号 ${accountId} 被上游限流（RATE_LIMIT），但池中没有其它可用账号，暂不冷却，按节流间隔重试`,
        );
        return;
      }
    }
    scope.recorded = true;
    try {
      if (kind === 'rate-limit') {
        accountPool.markRequestFailure(siteId, accountId, 'rate-limit');
        logger?.warn?.(
          `dsh-qwenwork: 账号 ${accountId} 被上游限流（RATE_LIMIT），已暂停该账号参与自动选号`,
        );
      } else {
        accountPool.markRequestFailure(siteId, accountId, 'quota');
        logger?.warn?.(
          `dsh-qwenwork: 账号 ${accountId} 上游返回额度不足（QUOTA），已暂停该账号参与自动选号`,
        );
      }
    } catch (markError) {
      logger?.warn?.(`dsh-qwenwork: 记录账号额度冷却失败：${markError?.message ?? markError}`);
    }
  };

  const originalStreamWithContext = adapter.streamWithContext;

  adapter.streamWithContext = function (options, ctx) {
    const siteId = ctx?.runtime?.siteId ?? siteIdOfProvider(options?.provider);
    const scope = { siteId, accountId: null, recorded: false };
    const source = originalStreamWithContext.call(this, options, ctx);
    return (async function* guarded() {
      const iterator = source[Symbol.asyncIterator]();
      let completed = false;
      try {
        while (true) {
          let step;
          try {
            step = await requestFailure.run(scope, () => iterator.next());
          } catch (error) {
            if (isQuotaFailure(error)) recordFailure(scope, 'quota');
            else if (isRateLimitFailure(error)) recordFailure(scope, 'rate-limit');
            completed = true;
            throw error;
          }
          if (step.done) {
            completed = true;
            return;
          }
          const chunk = step.value;
          if (isQuotaFinishChunk(chunk)) recordFailure(scope, 'quota');
          else if (isRateLimitFinishChunk(chunk)) recordFailure(scope, 'rate-limit');
          yield chunk;
        }
      } finally {
        if (!completed && typeof iterator.return === 'function') {
          await requestFailure.run(scope, () => iterator.return()).catch(() => undefined);
        }
      }
    })();
  };

  return adapter;
}
