/**
 * 多账号池 HTTP 路由（与面板路由同一前缀 /plugins/dsh-qwenwork，由 index.js 统一派发）：
 *   GET  /accounts                 ?site=cn[&refresh=1]      列出账号、余额、保活状态与自动选号结果
 *   POST /accounts/use             {site?, accountId|null}   手动指定账号 / 恢复自动选号
 *   POST /accounts/remove          {accountId}               移除账号
 *   POST /accounts/refresh         {site?}                   立即续期+刷新余额
 *   POST /accounts/keepalive       {enabled}                 开关后台保活
 *   POST /accounts/run-keepalive   {}                        立即执行一轮保活续期
 * 仅允许 owner principal。
 */

import { SITE_IDS, normalizeSiteId } from '../vendor/dsh-qwenwork-connect/dist/core/index.js';
import { pathnameOf, sendJson } from './routes.js';

export const ACCOUNT_ROUTE_PREFIX = '/plugins/dsh-qwenwork/accounts';

const MAX_BODY_BYTES = 16 * 1024;
const READ_BODY_TIMEOUT_MS = 10_000;

function isOwnerPeer(peer) {
  return peer?.principal?.kind === 'owner';
}

function readJsonBody(req, signal) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const succeed = (value) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const onAbort = () => {
      req.destroy();
      fail(new DOMException('request aborted', 'AbortError'));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      req.destroy();
      fail(new Error('request body timeout'));
    }, READ_BODY_TIMEOUT_MS);
    req.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        fail(new Error('request body too large'));
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (text === '') {
        succeed({});
        return;
      }
      try {
        const parsed = JSON.parse(text);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          fail(new Error('body must be a JSON object'));
          return;
        }
        succeed(parsed);
      } catch {
        fail(new Error('invalid JSON body'));
      }
    });
    req.on('error', (error) => fail(error instanceof Error ? error : new Error(String(error))));
  });
}

function siteOfValue(value, fallback = 'cn') {
  // 设置页右上角沿用原插件的 intl，而账号池内部使用 cn / intl；把 ai / intl 统一归一化。
  return normalizeSiteId(value, fallback);
}

/**
 * @param {object} deps
 * @param {any} deps.accountPool
 * @param {any} [deps.logger]
 * @returns {(req: any, res: any, peer: any) => Promise<boolean>}
 */
export function createAccountRoutesHandler(deps) {
  return async function handleAccountRoute(req, res, peer) {
    const pathname = pathnameOf(req.url);
    const isPath =
      pathname === ACCOUNT_ROUTE_PREFIX || pathname.startsWith(ACCOUNT_ROUTE_PREFIX + '/');
    if (!isPath) return false;

    if (!isOwnerPeer(peer)) {
      sendJson(res, 403, { error: 'forbidden' });
      return true;
    }
    const method = (req.method ?? 'GET').toUpperCase();
    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', onClose);
    const pool = deps.accountPool;

    try {
      if (pathname === ACCOUNT_ROUTE_PREFIX && method === 'GET') {
        let site = 'cn';
        let refresh = false;
        let force = false;
        try {
          const params = req.url ? new URL(req.url, 'http://localhost').searchParams : null;
          if (params) {
            site = siteOfValue(params.get('site'), 'cn');
            refresh = params.get('refresh') === '1';
            force = params.get('force') === '1';
          }
        } catch {
          /* 保持默认 */
        }
        const data = await pool.listAccounts(site, { refresh: refresh || force, force });
        sendJson(res, 200, data);
        return true;
      }

      if (pathname === `${ACCOUNT_ROUTE_PREFIX}/use` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        const site = siteOfValue(body.site, 'cn');
        const accountId =
          body.accountId === null || body.accountId === undefined || body.accountId === ''
            ? null
            : body.accountId;
        if (accountId !== null && typeof accountId !== 'string') {
          sendJson(res, 400, { error: 'invalid-request', message: 'accountId 必须是字符串或 null' });
          return true;
        }
        const result = await pool.useAccount(site, accountId);
        if (result.ok !== true) {
          sendJson(res, 404, { error: result.error || 'account-not-found', message: '未找到该账号' });
          return true;
        }
        const data = await pool.listAccounts(site, {});
        sendJson(res, 200, { ...data, mode: result.mode, activeAccountId: result.activeAccountId });
        return true;
      }

      if (pathname === `${ACCOUNT_ROUTE_PREFIX}/remove` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        if (typeof body.accountId !== 'string' || body.accountId === '') {
          sendJson(res, 400, { error: 'invalid-request', message: '缺少 accountId' });
          return true;
        }
        const removed = await pool.removeAccount(body.accountId);
        if (!removed) {
          sendJson(res, 404, { error: 'account-not-found', message: '未找到该账号' });
          return true;
        }
        const site = siteOfValue(body.site, 'cn');
        const data = await pool.listAccounts(site, {});
        sendJson(res, 200, { ...data, removed: true });
        return true;
      }

      if (pathname === `${ACCOUNT_ROUTE_PREFIX}/refresh` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        const site = siteOfValue(body.site, 'cn');
        await pool.refreshAll({ siteId: site });
        const data = await pool.listAccounts(site, { refresh: true, force: true });
        sendJson(res, 200, data);
        return true;
      }

      if (pathname === `${ACCOUNT_ROUTE_PREFIX}/keepalive` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        if (typeof body.enabled !== 'boolean') {
          sendJson(res, 400, { error: 'invalid-request', message: 'enabled 必须是布尔值' });
          return true;
        }
        await pool.setKeepAlive(body.enabled);
        const site = siteOfValue(body.site, 'cn');
        const data = await pool.listAccounts(site, {});
        sendJson(res, 200, data);
        return true;
      }

      if (pathname === `${ACCOUNT_ROUTE_PREFIX}/run-keepalive` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        const site = siteOfValue(body.site, 'cn');
        await pool.runKeepAlive({ force: true });
        const data = await pool.listAccounts(site, {});
        sendJson(res, 200, data);
        return true;
      }

      sendJson(res, 404, { error: 'not-found', path: pathname });
      return true;
    } catch (error) {
      if (controller.signal.aborted) return true;
      deps.logger?.warn?.('dsh-qwenwork: account route failed', pathname, error);
      sendJson(res, 500, {
        error: 'internal-error',
        message: String(error && error.message ? error.message : error),
      });
      return true;
    } finally {
      res.off('close', onClose);
    }
  };
}
