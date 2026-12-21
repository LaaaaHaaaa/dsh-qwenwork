/**
 * 任务中心 HTTP 路由（与面板路由同一前缀 /plugins/dsh-qwenwork，由 index.js 统一派发）：
 *   GET  /task-center              ?site=cn[&accountId=…]  读取指定账号的任务列表与汇总
 *   GET  /task-center/progress     ?site=cn[&accountId=…]  今日已完成数 / 每日上限（当前 3）
 *   GET  /task-center/accounts-progress ?site=cn            按账号聚合：今日完成/积分/待完成/明细
 *   GET  /task-center/auto-status                           每日 9 点自动完成：开关/上次结果
 *   POST /task-center/auto-run     {}                        立即执行一轮自动完成（全账号）
 *   POST /task-center/pending      {site, taskId, accountId?}   登记发起（pending，库存校验）
 *   POST /task-center/claim        {site, taskId, accountId?}   领取已完成任务奖励
 *   POST /task-center/claim-all    {site, accountId?}          一键领取该账号所有已完成任务奖励
 *   POST /task-center/complete     {site, taskId, accountId?}   一键完成（浏览器可直接完成的任务）
 *   POST /task-center/complete-all {site, accountId?}          一键完成全部浏览器任务（跳过仅客户端任务）
 *   POST /task-center/launch       {site, taskId, accountId?, autoSend?}  客户端发起
 * accountId 省略时沿用自动选号；带上后读写都固定用该账号，任务进度按账号独立。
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

/**
 * 解析请求里的 accountId：缺省/空串表示沿用自动选号；类型或长度不对一律拒绝，
 * 不能静默退回自动选号——那会把「看不到我要的账号」伪装成成功。
 */
function accountIdOf(value) {
  if (value === undefined || value === null || value === '') return { ok: true, accountId: undefined };
  if (typeof value !== 'string') return { ok: false, message: 'accountId 必须是字符串' };
  const trimmed = value.trim();
  if (trimmed === '') return { ok: true, accountId: undefined };
  if (trimmed.length > 200) return { ok: false, message: 'accountId 过长' };
  return { ok: true, accountId: trimmed };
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
        let accountId;
        let parsed = { ok: true, accountId: undefined };
        try {
          const params = req.url ? new URL(req.url, 'http://localhost').searchParams : null;
          const q = params ? params.get('site') : null;
          if (q) site = q;
          parsed = accountIdOf(params ? params.get('accountId') : null);
        } catch {
          /* 保持默认 */
        }
        if (!parsed.ok) {
          sendJson(res, 400, { error: 'invalid-request', message: parsed.message });
          return true;
        }
        accountId = parsed.accountId;
        const data = await deps.taskCenter.listTasks(site, { accountId });
        // 顶层 accountId 与实际使用的账号保持一致（自动选号时为实际选中的账号）。
        sendJson(res, 200, { ok: true, siteId: site, accountId: data.account?.id ?? accountId ?? null, ...data });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/progress` && method === 'GET') {
        let site = 'cn';
        let parsed = { ok: true, accountId: undefined };
        try {
          const params = req.url ? new URL(req.url, 'http://localhost').searchParams : null;
          const q = params ? params.get('site') : null;
          if (q) site = q;
          parsed = accountIdOf(params ? params.get('accountId') : null);
        } catch {
          /* 保持默认 */
        }
        if (!parsed.ok) {
          sendJson(res, 400, { error: 'invalid-request', message: parsed.message });
          return true;
        }
        const progress = await deps.taskCenter.countTodayCompleted(site, { accountId: parsed.accountId });
        sendJson(res, 200, { ok: true, siteId: site, dailyLimit: 3, ...progress });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/pending` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        if (typeof body.taskId !== 'string' || body.taskId === '') {
          sendJson(res, 400, { error: 'invalid-request', message: '缺少 taskId' });
          return true;
        }
        const parsed = accountIdOf(body.accountId);
        if (!parsed.ok) {
          sendJson(res, 400, { error: 'invalid-request', message: parsed.message });
          return true;
        }
        const result = await deps.taskCenter.pendingTask(siteOfBody(body), body.taskId, { accountId: parsed.accountId });
        sendJson(res, 200, { ok: true, soldOut: result.soldOut });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/claim` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        if (typeof body.taskId !== 'string' || body.taskId === '') {
          sendJson(res, 400, { error: 'invalid-request', message: '缺少 taskId' });
          return true;
        }
        const parsed = accountIdOf(body.accountId);
        if (!parsed.ok) {
          sendJson(res, 400, { error: 'invalid-request', message: parsed.message });
          return true;
        }
        const result = await deps.taskCenter.claimReward(siteOfBody(body), body.taskId, { accountId: parsed.accountId });
        sendJson(res, 200, { ok: true, status: result.status });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/claim-all` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        const parsed = accountIdOf(body.accountId);
        if (!parsed.ok) {
          sendJson(res, 400, { error: 'invalid-request', message: parsed.message });
          return true;
        }
        const result = await deps.taskCenter.claimAll(siteOfBody(body), { accountId: parsed.accountId });
        sendJson(res, 200, { ok: true, ...result });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/complete` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        if (typeof body.taskId !== 'string' || body.taskId === '') {
          sendJson(res, 400, { error: 'invalid-request', message: '缺少 taskId' });
          return true;
        }
        const parsed = accountIdOf(body.accountId);
        if (!parsed.ok) {
          sendJson(res, 400, { error: 'invalid-request', message: parsed.message });
          return true;
        }
        const result = await deps.taskCenter.completeBrowserTask(siteOfBody(body), body.taskId, {
          accountId: parsed.accountId,
        });
        sendJson(res, 200, { ok: true, ...result });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/complete-all` && method === 'POST') {
        const body = await readJsonBody(req, controller.signal);
        const parsed = accountIdOf(body.accountId);
        if (!parsed.ok) {
          sendJson(res, 400, { error: 'invalid-request', message: parsed.message });
          return true;
        }
        const result = await deps.taskCenter.completeAll(siteOfBody(body), { accountId: parsed.accountId });
        sendJson(res, 200, { ok: true, ...result });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/accounts-progress` && method === 'GET') {
        let site = 'cn';
        try {
          const params = req.url ? new URL(req.url, 'http://localhost').searchParams : null;
          const q = params ? params.get('site') : null;
          if (q) site = q;
        } catch {
          /* 保持默认 */
        }
        const data = await deps.taskCenter.allAccountsProgress(site);
        sendJson(res, 200, { ok: true, siteId: site, ...data });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/auto-status` && method === 'GET') {
        const runner = deps.dailyRunner;
        sendJson(res, 200, {
          ok: true,
          enabled: runner !== undefined && runner !== null,
          hour: 9,
          running: runner ? runner.isRunning() : false,
          lastResult: runner ? runner.getLastResult() : null,
        });
        return true;
      }

      if (pathname === `${TASK_ROUTE_PREFIX}/auto-run` && method === 'POST') {
        const runner = deps.dailyRunner;
        if (runner === undefined || runner === null) {
          sendJson(res, 409, { error: 'not-ready', message: '自动完成调度器尚未就绪' });
          return true;
        }
        // 手动触发一次「每日完成」，绕过 9 点判断（强制跑一轮当前所有账号）。
        const result = await runner.runNow();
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
        const parsed = accountIdOf(body.accountId);
        if (!parsed.ok) {
          sendJson(res, 400, { error: 'invalid-request', message: parsed.message });
          return true;
        }
        const prepared = await deps.taskCenter.prepareLaunch(siteOfBody(body), body.taskId, { autoSend, accountId: parsed.accountId });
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
