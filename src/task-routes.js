/**
 * 任务中心 HTTP 路由（与面板路由同一前缀 /plugins/dsh-qwenwork，由 index.js 统一派发）：
 *   GET  /task-center              ?site=cn           读取任务列表与汇总
 *   POST /task-center/pending      {site, taskId}      登记发起（pending，库存校验）
 *   POST /task-center/claim        {site, taskId}      领取已完成任务奖励
 *   POST /task-center/claim-all    {site}              一键领取所有已完成任务奖励
 * 仅允许 owner principal。
 */

import { CLIENT_DOWNLOAD_URL, TaskCenterError } from './tasks.js';
import { pathnameOf, sendJson } from './routes.js';

export const TASK_ROUTE_PREFIX = '/plugins/dsh-qwenwork/task-center';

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

function siteOfBody(body) {
  return typeof body.site === 'string' && body.site !== '' ? body.site : 'cn';
}

function errorPayload(error) {
  if (error instanceof TaskCenterError) {
    return { status: error.status === 0 ? 502 : error.status, body: { error: error.code, message: error.message } };
  }
  return { status: 500, body: { error: 'internal-error', message: String(error && error.message ? error.message : error) } };
}

/**
 * @param {object} deps
 * @param {object} deps.rootCtx
 * @param {any} deps.taskCenter
 * @param {any} [deps.logger]
 * @returns {(req: any, res: any, peer: any) => Promise<boolean>}
 */
export function createTaskCenterRoutesHandler(deps) {
  return async function handleTaskCenterRoute(req, res, peer) {
    const pathname = pathnameOf(req.url);
    const isTaskPath = pathname === TASK_ROUTE_PREFIX || pathname.startsWith(TASK_ROUTE_PREFIX + '/');
    if (!isTaskPath) return false;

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
      if (pathname === TASK_ROUTE_PREFIX && method === 'GET') {
        let site = 'cn';
        try {
          const q = req.url ? new URL(req.url, 'http://localhost').searchParams.get('site') : null;
          if (q) site = q;
        } catch {
          /* 保持默认 */
        }
        const data = await deps.taskCenter.listTasks(site);
        sendJson(res, 200, { ok: true, siteId: site, ...data });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/pending` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        if (typeof body.taskId !== 'string' || body.taskId === '') {
          sendJson(res, 400, { error: 'invalid-request', message: '缺少 taskId' });
          return true;
        }
        const result = await deps.taskCenter.pendingTask(siteOfBody(body), body.taskId);
        sendJson(res, 200, { ok: true, soldOut: result.soldOut });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/claim` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        if (typeof body.taskId !== 'string' || body.taskId === '') {
          sendJson(res, 400, { error: 'invalid-request', message: '缺少 taskId' });
          return true;
        }
        const result = await deps.taskCenter.claimReward(siteOfBody(body), body.taskId);
        sendJson(res, 200, { ok: true, status: result.status });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/claim-all` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        const result = await deps.taskCenter.claimAll(siteOfBody(body));
        sendJson(res, 200, { ok: true, ...result });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/launch` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        if (typeof body.taskId !== 'string' || body.taskId === '') {
          sendJson(res, 400, { error: 'invalid-request', message: '缺少 taskId' });
          return true;
        }
        const autoSend = body.autoSend === true;
        const installed = deps.detectClient === undefined ? true : deps.detectClient() === true;
        if (!installed) {
          // 未安装客户端：不登记 pending，直接返回下载页
          sendJson(res, 200, {
            ok: true,
            launched: false,
            reason: 'client-not-installed',
            autoSend,
            downloadUrl: CLIENT_DOWNLOAD_URL,
          });
          return true;
        }
        const prepared = await deps.taskCenter.prepareLaunch(siteOfBody(body), body.taskId, { autoSend });
        const launched = await deps.openUri(prepared.autoStartUri);
        sendJson(res, 200, {
          ok: true,
          launched,
          task: { id: prepared.task.id, name: prepared.task.name },
          autoSend,
          uri: prepared.autoStartUri,
          taskCenterUri: prepared.taskCenterUri,
          webUrl: prepared.launch.web,
        });
        return true;
      }

      sendJson(res, 404, { error: 'not-found', path: pathname });
      return true;
    } catch (error) {
      if (controller.signal.aborted) return true;
      const { status, body } = errorPayload(error);
      deps.logger?.warn?.('dsh-qwenwork: task-center route failed', pathname, error);
      sendJson(res, status, body);
      return true;
    } finally {
      res.off('close', onClose);
    }
  };
}
