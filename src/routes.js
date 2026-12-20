/**
 * 本插件的 HTTP 路由（挂在统一前缀 `/plugins/dsh-qwenwork` 下）：
 *
 *   /fingerprint          GET  读取特征配置 + 实际生效值 + 设备标识
 *   /fingerprint          POST 保存特征配置（ctx.configEditor 持久化）
 *   /fingerprint/log      GET  读取最近请求留痕（内存环状缓冲）
 *   /fingerprint/test     POST 用伪装后的 fetch 真实探测一次网关并回读留痕
 *
 * 账号 / 额度 / 登录 / 身份 / 模型等面板路由由 vendor 实现处理，见 index.js。
 * 授权：仅允许 owner principal。
 */

import {
  isQwenError,
  redactSecrets,
  SITES,
  siteOf,
} from '../vendor/dsh-qwenwork-connect/dist/core/index.js';

/** 特征路由子前缀（面板请求用）。 */
export const FINGERPRINT_ROUTE_PREFIX = '/plugins/dsh-qwenwork/fingerprint';
export const FP_GET_PATH = FINGERPRINT_ROUTE_PREFIX;
export const FP_LOG_PATH = `${FINGERPRINT_ROUTE_PREFIX}/log`;
export const FP_TEST_PATH = `${FINGERPRINT_ROUTE_PREFIX}/test`;

const MAX_BODY_BYTES = 16 * 1024;
const READ_BODY_TIMEOUT_MS = 10_000;
const GATEWAY_PING_PATH = '/algo/api/v1/ping';

function isOwnerPeer(peer) {
  return peer?.principal?.kind === 'owner';
}

export function sendJson(res, status, payload) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

export function pathnameOf(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl === '') return '/';
  const q = rawUrl.indexOf('?');
  return q === -1 ? rawUrl : rawUrl.slice(0, q);
}

function queryParam(rawUrl, key) {
  if (typeof rawUrl !== 'string') return null;
  const q = rawUrl.indexOf('?');
  if (q === -1) return null;
  try {
    return new URLSearchParams(rawUrl.slice(q + 1)).get(key);
  } catch {
    return null;
  }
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

function gatewayForSite(siteId) {
  try {
    return siteOf(siteId).gateway;
  } catch {
    return SITES.cn.gateway;
  }
}

class InvalidFingerprintChange extends Error {
  constructor(hint) {
    super(hint);
    this.code = 'invalid-fingerprint';
  }
}

/**
 * 构造特征路由 handler。返回 null 表示该请求不属于特征路由（交给面板路由处理）。
 *
 * @param {object} deps
 * @param {object} deps.rootCtx
 * @param {(raw?: unknown) => Promise<object>} deps.getSnapshot
 * @param {(patch: object) => {ok: boolean, patch?: object, error?: string}} deps.validatePatch
 * @param {(current: object, patch: object) => object} deps.nextRawConfig
 * @param {(url: string, init?: object) => Promise<Response>} deps.fingerprintFetch
 * @param {{recent: (n: number) => any[]}} deps.log
 * @param {any} [deps.logger]
 */
export function createFingerprintRoutesHandler(deps) {
  const editConfig = async (change) => {
    const editor = deps.rootCtx.get?.('configEditor');
    const entry = deps.rootCtx.fiber?.entry;
    if (editor === undefined || entry === undefined) {
      throw new Error('DSH configEditor 服务不可用，无法持久化配置。');
    }
    await editor.edit(entry, change);
  };

  return async function handleFingerprintRoute(req, res, peer) {
    const pathname = pathnameOf(req.url);
    const isFingerprintPath =
      pathname === FP_GET_PATH || pathname === FP_LOG_PATH || pathname === FP_TEST_PATH;
    if (!isFingerprintPath) return false;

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

    try {
      if (pathname === FP_GET_PATH && method === 'GET') {
        sendJson(res, 200, { ok: true, settings: await deps.getSnapshot() });
        return true;
      }

      if (pathname === FP_LOG_PATH && method === 'GET') {
        const limit = Number(queryParam(req.url, 'limit') ?? 50);
        sendJson(res, 200, { ok: true, records: deps.log.recent(limit) });
        return true;
      }

      if (pathname === FP_GET_PATH && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        const rawPatch =
          typeof body.fingerprint === 'object' && body.fingerprint !== null
            ? body.fingerprint
            : body;
        let saved;
        await editConfig((current) => {
          const validated = deps.validatePatch(rawPatch);
          if (!validated.ok) throw new InvalidFingerprintChange(validated.error);
          const next = deps.nextRawConfig(current, validated.patch);
          saved = next;
          return next;
        });
        sendJson(res, 200, {
          ok: true,
          settings: saved !== undefined ? await deps.getSnapshot(saved) : await deps.getSnapshot(),
        });
        return true;
      }

      if (pathname === FP_TEST_PATH && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        const siteId = typeof body.site === 'string' && body.site !== '' ? body.site : 'cn';
        const url = `${gatewayForSite(siteId)}${GATEWAY_PING_PATH}`;
        const before = deps.log.recent(1)[0]?.seq ?? 0;
        const startedAt = Date.now();
        let status = 0;
        let ok = false;
        let error = null;
        try {
          const response = await deps.fingerprintFetch(url, { method: 'GET' });
          status = response.status;
          ok = response.ok;
          await response.body?.cancel?.().catch?.(() => undefined);
        } catch (cause) {
          error = isQwenError(cause) ? cause.toJSON() : { message: redactSecrets(cause, 200) };
        }
        const latest = deps.log.recent(1)[0];
        const record = latest !== undefined && latest.seq > before ? latest : null;
        sendJson(res, ok ? 200 : 502, {
          ok,
          status,
          url,
          latencyMs: Date.now() - startedAt,
          recorded: record !== null,
          record,
          ...(error !== null ? { error } : {}),
        });
        return true;
      }

      const allow = method === 'GET' ? 'GET, POST' : 'POST';
      res.writeHead(405, {
        allow,
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(JSON.stringify({ error: 'method-not-allowed' }));
      return true;
    } catch (error) {
      if (controller.signal.aborted) return true;
      if (error instanceof InvalidFingerprintChange) {
        sendJson(res, 400, { error: error.code, hint: error.message });
        return true;
      }
      deps.logger?.warn?.('dsh-qwenwork: fingerprint route failed', pathname, error);
      sendJson(res, 500, { error: 'internal-error', hint: redactSecrets(error, 200) });
      return true;
    } finally {
      res.off('close', onClose);
    }
  };
}
