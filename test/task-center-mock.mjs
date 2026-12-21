import './_peer-resolve.mjs';
import { repoBase as base } from './_paths.mjs';

const tasksMod = await import(`${base}/src/tasks.js`);
const routesMod = await import(`${base}/src/task-routes.js`);

const results = [];
const check = (name, cond, extra = '') => {
  results.push([name, !!cond, extra]);
  if (!cond) console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
};

// —— 1) 客户端：normalize / action 状态机 / launch url ——
const rawTask = {
  task_id: 'rw_1',
  name: '测试任务',
  description: '描述',
  task_type: 'EXECUTION',
  can_execute: true,
  sold_out: false,
  task_status: 'ENABLED',
  benefits: [{ benefit_type: 'POINTS', name: '积分奖励', quantity: 30 }],
  prompt: '测试提示词',
};
const t = tasksMod.normalizeTask(rawTask);
check('normalize available', t.state === 'available' && t.rewardPoints === 30);
check('available EXECUTION action=start', t.action === 'start' && t.claimable === false);
const launch = tasksMod.buildLaunchUrls(t, 'cn');
check('launch web', launch.web.includes('task_id=rw_1') && launch.web.startsWith('https://qwenwork.cn/app'));
check('launch desktop', launch.desktop.startsWith('qwenwork-cn-internal://') && launch.desktop.includes('marketing_task_id=rw_1'));

// 已完成 EXECUTION（无抽奖）：官方动作是 completed，不可再点「领取奖励」
const donePlain = tasksMod.normalizeTask({
  ...rawTask,
  latest_execution_status: 'COMPLETED',
  status: 'COMPLETED',
  can_execute: false,
  completion_rewards: { points: 30 },
});
check('normalize completed', donePlain.state === 'completed');
check('completed EXECUTION 不可领取', donePlain.action === 'completed' && donePlain.claimable === false);
check('completed 记录实际到账积分', donePlain.completionRewards.points === 30);

// 已完成 EXECUTION（带抽奖券）：官方动作是 goDraw
const doneLottery = tasksMod.normalizeTask({
  ...rawTask,
  latest_execution_status: 'COMPLETED',
  status: 'COMPLETED',
  can_execute: false,
  benefits: [{ benefit_type: 'LOTTERY_CHANCE', name: '抽奖券', quantity: 1 }],
  completion_rewards: { lottery_chances: 1, lottery_id: 'cj_test-1' },
});
check('completed 抽奖任务 action=goDraw', doneLottery.action === 'goDraw' && doneLottery.lottery !== null);
check('completed 抽奖任务不可领取', doneLottery.claimable === false);
check('goDraw 链接', tasksMod.buildLotteryUrl(doneLottery, 'cn').startsWith('https://qwenwork.cn/marketing-pages/task-center/lottery?') && tasksMod.buildLotteryUrl(doneLottery, 'cn').includes('lottery_id=cj_test-1'));

// REWARD_CLAIM 待领取：只有这种任务才出「领取奖励」
const claimableRaw = {
  ...rawTask,
  task_id: 'rw_3',
  name: '待领取任务',
  task_type: 'REWARD_CLAIM',
  status: 'STARTED',
  can_execute: true,
};
const claimable = tasksMod.normalizeTask(claimableRaw);
check('REWARD_CLAIM 待领取 claimable+action=claim', claimable.claimable === true && claimable.action === 'claim');
const claimedTask = tasksMod.normalizeTask({ ...claimableRaw, status: 'COMPLETED', can_execute: false });
check('REWARD_CLAIM 已领取 action=claimed', claimedTask.action === 'claimed' && claimedTask.claimed === true && claimedTask.claimable === false);
const desktopOnly = tasksMod.normalizeTask({ ...rawTask, extra: { allowed_platforms: ['desktop'] } });
check('platform 透传 allowed_platforms', Array.isArray(desktopOnly.platform) && desktopOnly.platform.includes('desktop'));

// —— 2) createTaskCenter 请求形状 ——
const calls = [];
const rawCompleted = {
  ...rawTask,
  task_id: 'rw_2',
  name: '已完成任务',
  latest_execution_status: 'COMPLETED',
  status: 'COMPLETED',
  can_execute: false,
  completion_rewards: { points: 30 },
};
const rawClaimable = { ...claimableRaw, task_id: 'rw_3', name: '待领取任务' };
const fetchImpl = async (url, init) => {
  calls.push({ url: String(url), method: init?.method, headers: init?.headers || {} });
  if (String(url).includes('/tasks?')) {
    return new Response(JSON.stringify({
      campaign: { alias: 'task-center', name: '任务中心', description: 'desc', display_config: { banners: [] } },
      tasks: [rawTask, rawCompleted, rawClaimable],
      next_offset: null,
    }), { status: 200 });
  }
  if (String(url).endsWith('/pending')) return new Response(JSON.stringify({ sold_out: false }), { status: 200 });
  if (String(url).endsWith('/claim-reward')) return new Response(JSON.stringify({ status: 'COMPLETED' }), { status: 200 });
  return new Response('{}', { status: 200 });
};
const runtime = { getValidCredential: async () => ({ token: 'test-token' }) };
const tc = tasksMod.createTaskCenter({ runtimes: new Map([['cn', runtime]]), fetchImpl });

const listing = await tc.listTasks('cn');
check('list tasks count', listing.tasks.length === 3, JSON.stringify(listing.summary));
check('summary', listing.summary.total === 3 && listing.summary.completed === 1 && listing.summary.available === 2 && listing.summary.claimable === 1, JSON.stringify(listing.summary));
check('summary pointsEarned 用实际到账', listing.summary.pointsEarned === 30);
check('campaign name', listing.campaign.name === '任务中心');
check('auth header', calls[0].headers.Authorization === 'Bearer test-token');
check('language header', calls[0].headers['X-QwenWork-Language'] === 'zh-CN');

const pending = await tc.pendingTask('cn', 'rw_1');
check('pending result', pending.soldOut === false);
const pendingCall = calls.find((c) => c.url.endsWith('/pending'));
check('pending POST + csrf', pendingCall && pendingCall.method === 'POST' && pendingCall.headers['X-Marketing-CSRF'] === '1');

// 已完成 EXECUTION 不能领取：直接拒绝，且不调用 claim-reward 接口
const claimCallsBefore = calls.filter((c) => c.url.endsWith('/claim-reward')).length;
let rejected = null;
try {
  await tc.claimReward('cn', 'rw_2');
} catch (e) {
  rejected = e;
}
check('已完成任务领取被拒（NOT_CLAIMABLE）', rejected && rejected.code === 'NOT_CLAIMABLE' && rejected.status === 409);
check('被拒时不调用 claim-reward', calls.filter((c) => c.url.endsWith('/claim-reward')).length === claimCallsBefore);

// 真正待领取的 REWARD_CLAIM 任务可以领取
const claim = await tc.claimReward('cn', 'rw_3');
check('claim result', claim.status === 'COMPLETED');
const claimCalls = calls.filter((c) => c.url.endsWith('/claim-reward'));
check('claim POST + csrf', claimCalls.length === 1 && claimCalls[0].url.includes('/tasks/rw_3/claim-reward') && claimCalls[0].method === 'POST' && claimCalls[0].headers['X-Marketing-CSRF'] === '1');

// 一键领取只处理真正可领取的任务，不碰已完成的 EXECUTION
const all = await tc.claimAll('cn');
check('claimAll 只领 claimable', all.claimed === 1 && all.results.length === 1 && all.results[0].taskId === 'rw_3' && all.results[0].ok === true, JSON.stringify(all));

// —— 3) 路由 handler ——
const handler = routesMod.createTaskCenterRoutesHandler({ rootCtx: {}, taskCenter: tc, logger: { warn() {} } });
function mockRes() {
  return {
    statusCode: 0, headers: {}, body: '', writableEnded: false, destroyed: false,
    writeHead(c, h) { this.statusCode = c; this.headers = h || {}; },
    end(c) { this.body = c === undefined ? '' : String(c); this.writableEnded = true; },
    on() {}, off() {},
  };
}
const req = (url, method = 'GET') => ({ url, method, on() {}, destroy() {} });
async function call(url, method = 'GET', peer = { principal: { kind: 'owner' } }) {
  const res = mockRes();
  const handled = await handler(req(url, method), res, peer);
  return { handled, status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
}
const getRes = await call('/plugins/dsh-qwenwork/task-center?site=cn');
check('route GET tasks 200', getRes.handled && getRes.status === 200 && getRes.json.ok === true && getRes.json.tasks.length === 3);
check('route 返回 action/claimable', getRes.json.tasks[0].action === 'start' && getRes.json.tasks[1].action === 'completed' && getRes.json.tasks[2].claimable === true);
const forb = await call('/plugins/dsh-qwenwork/task-center', 'GET', { principal: { kind: 'client' } });
check('route non-owner 403', forb.handled && forb.status === 403);
const notMine = await call('/plugins/dsh-qwenwork/status');
check('route ignores other paths', notMine.handled === false);

// —— 4) 多账号：按 accountId 固定使用该账号的凭据，读写都不落到别的账号 ——
const perAccountCalls = [];
const multiFetch = async (url, init) => {
  const headers = init?.headers || {};
  perAccountCalls.push({ url: String(url), method: init?.method ?? 'GET', auth: headers.Authorization });
  const token = String(headers.Authorization || '').replace('Bearer ', '');
  if (String(url).includes('/tasks?')) {
    // 账号 A 已完成 rw_1；账号 B 一项都没完成（正是用户遇到的 bug 场景）
    const done = token === 'token-A';
    return new Response(JSON.stringify({
      campaign: { alias: 'task-center', name: '任务中心', display_config: { banners: [] } },
      tasks: [{ ...rawTask, ...(done ? { latest_execution_status: 'COMPLETED', status: 'COMPLETED', can_execute: false } : {}) }],
      next_offset: null,
    }), { status: 200 });
  }
  if (String(url).endsWith('/pending')) return new Response(JSON.stringify({ sold_out: false }), { status: 200 });
  if (String(url).endsWith('/claim-reward')) return new Response(JSON.stringify({ status: 'COMPLETED' }), { status: 200 });
  return new Response('{}', { status: 200 });
};
const poolCalls = [];
const accountPool = {
  async getCredentialForAccount(siteId, accountId) {
    poolCalls.push([siteId, accountId]);
    if (accountId === 'acc-a') return { ok: true, accountId, name: 'Alice', credential: { token: 'token-A' } };
    if (accountId === 'acc-b') return { ok: true, accountId, name: 'Bob', credential: { token: 'token-B' } };
    if (accountId === 'acc-dead') return { ok: false, error: 'account-unavailable', message: '该账号登录已失效', accountId };
    return { ok: false, error: 'account-not-found', message: '未找到该账号', accountId };
  },
  currentRequestAccountId: () => 'acc-a',
};
const multi = tasksMod.createTaskCenter({
  runtimes: new Map([['cn', { getValidCredential: async () => ({ token: 'token-AUTO' }) }]]),
  accountPool,
  fetchImpl: multiFetch,
});
const a = await multi.listTasks('cn', { accountId: 'acc-a' });
const b = await multi.listTasks('cn', { accountId: 'acc-b' });
check('账号 A 读到自己已完成的任务', a.tasks[0].state === 'completed' && a.summary.completed === 1 && a.account.id === 'acc-a' && a.account.name === 'Alice');
check('账号 B 读到同一个任务未完成', b.tasks[0].state === 'available' && b.summary.completed === 0 && b.account.id === 'acc-b' && b.account.name === 'Bob');
check('按账号读取用各自 token', perAccountCalls[0].auth === 'Bearer token-A' && perAccountCalls[1].auth === 'Bearer token-B');
check('不带 accountId 时仍走自动选号', (await multi.listTasks('cn')).account.explicit === false && perAccountCalls[2].auth === 'Bearer token-AUTO');
await multi.pendingTask('cn', 'rw_1', { accountId: 'acc-b' });
check('登记发起固定用所选账号', perAccountCalls.at(-1).auth === 'Bearer token-B' && perAccountCalls.at(-1).url.endsWith('/pending'));
await multi.claimAll('cn', { accountId: 'acc-b' });
check('一键领取先按所选账号读列表', perAccountCalls.filter((c) => c.url.includes('/tasks?')).at(-1).auth === 'Bearer token-B');
let unknown = null;
try { await multi.listTasks('cn', { accountId: 'nope' }); } catch (e) { unknown = e; }
check('未知账号返回 404 ACCOUNT_NOT_FOUND', unknown && unknown.status === 404 && unknown.code === 'ACCOUNT_NOT_FOUND');
let dead = null;
try { await multi.listTasks('cn', { accountId: 'acc-dead' }); } catch (e) { dead = e; }
check('失效账号返回 401 且带账号名提示', dead && dead.status === 401 && dead.code === 'ACCOUNT_UNAVAILABLE' && String(dead.message).includes('登录已失效'));

// 显式账号遇到上游 401：提示带账号名，错误码为 ACCOUNT_UNAVAILABLE；自动选号仍为 NOT_SIGNED_IN
const authFailFetch = async (url, init) => {
  const token = String(init?.headers?.Authorization || '').replace('Bearer ', '');
  return new Response(JSON.stringify({ code: 'unauthorized' }), { status: 401 });
};
const authFail = tasksMod.createTaskCenter({
  runtimes: new Map([['cn', { getValidCredential: async () => ({ token: 'token-AUTO' }) }]]),
  accountPool,
  fetchImpl: authFailFetch,
});
let up401 = null;
try { await authFail.listTasks('cn', { accountId: 'acc-b' }); } catch (e) { up401 = e; }
check('显式账号上游 401 指向该账号', up401 && up401.status === 401 && up401.code === 'ACCOUNT_UNAVAILABLE' && String(up401.message).includes('Bob'));
let auto401 = null;
try { await authFail.listTasks('cn'); } catch (e) { auto401 = e; }
check('自动选号上游 401 仍是 NOT_SIGNED_IN', auto401 && auto401.status === 401 && auto401.code === 'NOT_SIGNED_IN');

// 空响应体在新返回形状下仍然安全
const emptyFetch = async () => new Response('', { status: 200 });
const empty = tasksMod.createTaskCenter({
  runtimes: new Map([['cn', { getValidCredential: async () => ({ token: 'token-AUTO' }) }]]),
  accountPool,
  fetchImpl: emptyFetch,
});
const emptyListing = await empty.listTasks('cn');
check('空响应体：列表为空且仍带账号信息', emptyListing.tasks.length === 0 && emptyListing.summary.total === 0 && emptyListing.account.id === 'acc-a');
check('空响应体：pending 视为未售罄', (await empty.pendingTask('cn', 'rw_1', { accountId: 'acc-b' })).soldOut === false);
let emptyClaim = null;
try { await empty.requestClaim('cn', 'rw_1', { accountId: 'acc-b' }); } catch (e) { emptyClaim = e; }
check('空响应体：领取按完成处理', emptyClaim === null);

// —— 3b) 一键完成（浏览器任务）：pending → 会话上报带 marketing_task_id → 回合 completed → 回查 COMPLETED ——
const completeCalls = [];
const completeFetch = async (url, init) => {
  const u = String(url);
  const body = init?.body ? JSON.parse(init.body) : undefined;
  completeCalls.push({ url: u, method: init?.method ?? 'GET', body });
  if (u.includes('/tasks?')) {
    return new Response(JSON.stringify({
      campaign: { alias: 'task-center', name: '任务中心', display_config: { banners: [] } },
      tasks: [
        { ...rawTask, task_id: 'rw_web', name: '浏览器任务' }, // 无平台限制 → 浏览器可完成
        { ...rawTask, task_id: 'rw_pc', name: '仅客户端任务', extra: { allowed_platforms: ['desktop'] } },
        { ...rawTask, task_id: 'rw_ext', name: '外部任务', task_type: 'EXTERNAL' },
      ],
      next_offset: null,
    }), { status: 200 });
  }
  if (u.endsWith('/pending')) return new Response(JSON.stringify({ sold_out: false }), { status: 200 });
  if (u.endsWith('/api/desktop-sessions/report')) return new Response(JSON.stringify({ result: 'created' }), { status: 200 });
  if (u.endsWith('/api/desktop-sessions/turns/report')) return new Response(JSON.stringify({ result: 'created' }), { status: 200 });
  if (/\/api\/marketing\/tasks\/rw_web$/.test(u)) {
    return new Response(JSON.stringify({ task_id: 'rw_web', status: 'COMPLETED', latest_execution_status: 'COMPLETED', completion_message: '已获得 30 积分', completion_rewards: { points: 30 } }), { status: 200 });
  }
  return new Response('{}', { status: 200 });
};
const completeTc = tasksMod.createTaskCenter({
  runtimes: new Map([['cn', { getValidCredential: async () => ({ token: 'test-token' }) }]]),
  fetchImpl: completeFetch,
});
const done = await completeTc.completeBrowserTask('cn', 'rw_web', { pollOffsetsMs: [0] });
check('一键完成：回查为 COMPLETED', done.completed === true && done.status === 'COMPLETED' && done.completionRewards.points === 30);
const sessCall = completeCalls.find((c) => c.url.endsWith('/api/desktop-sessions/report'));
check('会话上报带 marketing_task_id', sessCall && sessCall.method === 'POST' && sessCall.body.marketing_task_id === 'rw_web' && typeof sessCall.body.session_id === 'string');
const turnCall = completeCalls.find((c) => c.url.endsWith('/api/desktop-sessions/turns/report'));
check('回合上报 status=completed', turnCall && turnCall.body.status === 'completed' && typeof turnCall.body.turn_id === 'string');
const pendIdx = completeCalls.findIndex((c) => c.url.endsWith('/pending'));
const sessIdx = completeCalls.findIndex((c) => c.url.endsWith('/api/desktop-sessions/report'));
check('先 pending 再会话上报', pendIdx >= 0 && sessIdx > pendIdx);

// 仅客户端任务不能一键完成
let pcErr = null;
try { await completeTc.completeBrowserTask('cn', 'rw_pc'); } catch (e) { pcErr = e; }
check('仅客户端任务被拒（CLIENT_ONLY）', pcErr && pcErr.code === 'CLIENT_ONLY' && pcErr.status === 409);
// 外部任务不能一键完成
let extErr = null;
try { await completeTc.completeBrowserTask('cn', 'rw_ext'); } catch (e) { extErr = e; }
check('外部任务被拒（NOT_BROWSER_TASK）', extErr && extErr.code === 'NOT_BROWSER_TASK');

// completeAll 只完成浏览器任务，跳过仅客户端/外部任务
const allDone = await completeTc.completeAll('cn');
check('completeAll 只完成浏览器任务', allDone.completed === 1 && allDone.results.length === 1 && allDone.results[0].taskId === 'rw_web', JSON.stringify(allDone));

// —— 3c) 命中每日上限：任务停在 STARTED → 识别为 limitReached，而不是静默失败 ——
const limitCalls = [];
const limitFetch = async (url, init) => {
  const u = String(url);
  limitCalls.push(u);
  if (u.includes('/tasks?')) {
    return new Response(JSON.stringify({
      campaign: { alias: 'task-center', name: '任务中心', display_config: { banners: [] } },
      tasks: [{ ...rawTask, task_id: 'rw_cap', name: '受限任务' }],
      next_offset: null,
    }), { status: 200 });
  }
  if (u.endsWith('/pending')) return new Response(JSON.stringify({ sold_out: false }), { status: 200 });
  if (u.endsWith('/api/desktop-sessions/report')) return new Response(JSON.stringify({ result: 'created' }), { status: 200 });
  if (u.endsWith('/api/desktop-sessions/turns/report')) return new Response(JSON.stringify({ result: 'created' }), { status: 200 });
  if (/\/api\/marketing\/tasks\/rw_cap$/.test(u)) {
    // 一直停在 STARTED（会话已绑定但未结算 = 命中上限）
    return new Response(JSON.stringify({ task_id: 'rw_cap', status: 'STARTED', latest_execution_status: 'STARTED', session_id: 's-1' }), { status: 200 });
  }
  if (/\/api\/chat-sessions\//.test(u)) {
    return new Response(JSON.stringify({ created_at: new Date().toISOString() }), { status: 200 });
  }
  return new Response('{}', { status: 200 });
};
const limitTc = tasksMod.createTaskCenter({
  runtimes: new Map([['cn', { getValidCredential: async () => ({ token: 'test-token' }) }]]),
  fetchImpl: limitFetch,
});
const capped = await limitTc.completeBrowserTask('cn', 'rw_cap', { pollOffsetsMs: [0] });
check('命中上限：completed=false 且 limitReached=true', capped.completed === false && capped.limitReached === true, JSON.stringify(capped));
check('命中上限：dailyLimit=3', capped.dailyLimit === 3);

// completeAll 遇上限即停（只尝试一个候选就 break）
const capAll = await limitTc.completeAll('cn');
check('completeAll 遇上限即停', capAll.completed === 0 && capAll.limitReached === true && capAll.attempted === 1, JSON.stringify(capAll));

// countTodayCompleted：按 chat-sessions.created_at 统计今天
const countFetch = async (url) => {
  const u = String(url);
  if (u.includes('/tasks?')) {
    return new Response(JSON.stringify({
      campaign: { alias: 'task-center', name: '任务中心', display_config: { banners: [] } },
      tasks: [
        { ...rawTask, task_id: 'rw_done1', latest_execution_status: 'COMPLETED', status: 'COMPLETED', can_execute: false, completion_rewards: { points: 30 } },
        { ...rawTask, task_id: 'rw_done2', latest_execution_status: 'COMPLETED', status: 'COMPLETED', can_execute: false, completion_rewards: { points: 30 } },
        { ...rawTask, task_id: 'rw_todo', name: '未完成' },
      ],
      next_offset: null,
    }), { status: 200 });
  }
  if (/\/api\/marketing\/tasks\/rw_done1$/.test(u)) return new Response(JSON.stringify({ task_id: 'rw_done1', status: 'COMPLETED', latest_execution_status: 'COMPLETED', session_id: 's-today' }), { status: 200 });
  if (/\/api\/marketing\/tasks\/rw_done2$/.test(u)) return new Response(JSON.stringify({ task_id: 'rw_done2', status: 'COMPLETED', latest_execution_status: 'COMPLETED', session_id: 's-yesterday' }), { status: 200 });
  if (u.endsWith('/api/chat-sessions/s-today')) return new Response(JSON.stringify({ created_at: new Date().toISOString() }), { status: 200 });
  if (u.endsWith('/api/chat-sessions/s-yesterday')) return new Response(JSON.stringify({ created_at: new Date(Date.now() - 2 * 86400000).toISOString() }), { status: 200 });
  return new Response('{}', { status: 200 });
};
const countTc = tasksMod.createTaskCenter({
  runtimes: new Map([['cn', { getValidCredential: async () => ({ token: 'test-token' }) }]]),
  fetchImpl: countFetch,
});
const count = await countTc.countTodayCompleted('cn');
check('countTodayCompleted 只数今天完成', count.today === 1 && count.totalCompleted === 2, JSON.stringify(count));

// 进度路由
const progHandler = routesMod.createTaskCenterRoutesHandler({
  rootCtx: {}, logger: { warn() {} },
  taskCenter: { async countTodayCompleted() { return { today: 2, totalCompleted: 5, checked: 5 }; } },
});
const progRes = mockRes();
const progHandled = await progHandler({ url: '/plugins/dsh-qwenwork/task-center/progress?site=cn', method: 'GET', on() {}, destroy() {} }, progRes, { principal: { kind: 'owner' } });
check('progress 路由返回 today/dailyLimit', progHandled && progRes.statusCode === 200 && JSON.parse(progRes.body).today === 2 && JSON.parse(progRes.body).dailyLimit === 3, progRes.body);

// 按账号聚合进展路由
const apHandler = routesMod.createTaskCenterRoutesHandler({
  rootCtx: {}, logger: { warn() {} },
  taskCenter: { async allAccountsProgress(site) { return { dailyLimit: 3, accounts: [{ accountId: 'a', name: 'A', today: 3, todayPoints: 90, pending: 26, total: 33, completed: 7, todayTasks: [] }] }; } },
});
const apRes = mockRes();
const apHandled = await apHandler({ url: '/plugins/dsh-qwenwork/task-center/accounts-progress?site=cn', method: 'GET', on() {}, destroy() {} }, apRes, { principal: { kind: 'owner' } });
{
  const j = JSON.parse(apRes.body);
  check('accounts-progress 路由', apHandled && apRes.statusCode === 200 && j.ok === true && j.accounts[0].today === 3 && j.accounts[0].todayPoints === 90 && j.dailyLimit === 3, apRes.body);
}

// auto-status / auto-run 路由
const autoRunner = {
  isRunning: () => false,
  getLastResult: () => ({ totalCompleted: 5 }),
  async runNow() { return { totalCompleted: 4, sites: [{ siteId: 'cn', ok: true, totalCompleted: 4 }] }; },
};
const autoHandler = routesMod.createTaskCenterRoutesHandler({ rootCtx: {}, logger: { warn() {} }, taskCenter: {}, dailyRunner: autoRunner });
{
  const res = mockRes();
  const handled = await autoHandler({ url: '/plugins/dsh-qwenwork/task-center/auto-status', method: 'GET', on() {}, destroy() {} }, res, { principal: { kind: 'owner' } });
  const j = JSON.parse(res.body);
  check('auto-status 路由', handled && res.statusCode === 200 && j.enabled === true && j.hour === 9 && j.lastResult.totalCompleted === 5, res.body);
}
{
  const res = mockRes();
  const handled = await autoHandler({ url: '/plugins/dsh-qwenwork/task-center/auto-run', method: 'POST', on() {}, destroy() {} }, res, { principal: { kind: 'owner' } });
  const j = JSON.parse(res.body);
  check('auto-run 路由', handled && res.statusCode === 200 && j.ok === true && j.totalCompleted === 4, res.body);
}

// allAccountsProgress：多账号聚合（真实数据形状）
{
  const multiFetch2 = async (url) => {
    const u = String(url);
    if (u.includes('/tasks?')) {
      return new Response(JSON.stringify({ campaign: { alias: 'task-center', name: 'x', display_config: { banners: [] } }, tasks: [{ ...rawTask, task_id: 'rw_1', latest_execution_status: 'COMPLETED', status: 'COMPLETED', can_execute: false, completion_rewards: { points: 30 } }], next_offset: null }), { status: 200 });
    }
    if (/\/api\/marketing\/tasks\//.test(u)) return new Response(JSON.stringify({ task_id: 'rw_1', status: 'COMPLETED', latest_execution_status: 'COMPLETED', session_id: 's1', completion_message: '已获得 30 积分' }), { status: 200 });
    if (/\/api\/chat-sessions\//.test(u)) return new Response(JSON.stringify({ created_at: new Date().toISOString() }), { status: 200 });
    return new Response('{}', { status: 200 });
  };
  const pool = {
    async listAccounts() { return { ok: true, accounts: [{ id: 'acc-1', name: '甲' }, { id: 'acc-2', name: '乙' }] }; },
    async getCredentialForAccount(siteId, id) { return { ok: true, accountId: id, name: id, credential: { token: 't-' + id } }; },
  };
  const multi2 = tasksMod.createTaskCenter({ runtimes: new Map([['cn', { getValidCredential: async () => ({ token: 't' }) }]]), accountPool: pool, fetchImpl: multiFetch2 });
  const prog2 = await multi2.allAccountsProgress('cn');
  check('allAccountsProgress 逐账号聚合', prog2.accounts.length === 2 && prog2.accounts[0].today === 1 && prog2.accounts[0].todayPoints === 30 && prog2.accounts[0].name === '甲' && prog2.dailyLimit === 3, JSON.stringify(prog2));
}

// 路由：query / body 里的 accountId 透传到 taskCenter
const seen = [];
const routeHandler = routesMod.createTaskCenterRoutesHandler({
  rootCtx: {},
  logger: { warn() {} },
  taskCenter: {
    async listTasks(site, opts) { seen.push(['list', site, opts?.accountId]); return { tasks: [], summary: {}, account: { id: opts?.accountId ?? null, name: null, explicit: Boolean(opts?.accountId) } }; },
    async pendingTask(site, id, opts) { seen.push(['pending', site, id, opts?.accountId]); return { soldOut: false }; },
    async claimReward(site, id, opts) { seen.push(['claim', site, id, opts?.accountId]); return { status: 'COMPLETED' }; },
    async claimAll(site, opts) { seen.push(['claimAll', site, opts?.accountId]); return { claimed: 0, results: [] }; },
    async completeBrowserTask(site, id, opts) { seen.push(['complete', site, id, opts?.accountId]); return { taskId: id, completed: true }; },
    async completeAll(site, opts) { seen.push(['completeAll', site, opts?.accountId]); return { completed: 0, results: [] }; },
    async prepareLaunch(site, id, opts) { seen.push(['launch', site, id, opts?.accountId, opts?.autoSend]); return { task: { id, name: 'n' }, autoStartUri: 'x://y', taskCenterUri: 'z://w', launch: { web: 'https://x' } }; },
  },
  detectClient: () => true,
  openUri: async () => true,
});
const postReq = (path, body) => {
  const listeners = {};
  return {
    url: TASK_PREFIX + path, method: 'POST',
    on(name, fn) { (listeners[name] ||= []).push(fn); },
    destroy() {},
    async send() { for (const fn of listeners.data || []) fn(Buffer.from(JSON.stringify(body))); for (const fn of listeners.end || []) fn(); },
  };
};
const TASK_PREFIX = '/plugins/dsh-qwenwork/task-center';
async function getRouteCall(url) {
  const res = mockRes();
  const handled = await routeHandler({ url, method: 'GET', on() {}, destroy() {} }, res, { principal: { kind: 'owner' } });
  return { handled, status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
}
async function postCall(path, body) {
  const req = postReq(path, body);
  const res = mockRes();
  const handling = routeHandler(req, res, { principal: { kind: 'owner' } });
  await req.send();
  await handling;
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
}
const withAcc = await getRouteCall(`${TASK_PREFIX}?site=cn&accountId=acc-b`);
check('GET 透传 accountId 并回显', withAcc.status === 200 && seen.at(-1).join('|') === 'list|cn|acc-b' && withAcc.json.accountId === 'acc-b');
const noAcc = await getRouteCall(`${TASK_PREFIX}?site=cn`);
const lastNoAcc = seen.at(-1);
check('GET 不带 accountId 时不固定账号', lastNoAcc[0] === 'list' && lastNoAcc[1] === 'cn' && lastNoAcc[2] === undefined && noAcc.json.accountId === null);
const tooLong = await getRouteCall(`${TASK_PREFIX}?site=cn&accountId=${'x'.repeat(201)}`);
check('超长 accountId 被拒绝而不是退回自动选号', tooLong.status === 400 && seen.at(-1)[0] === 'list' && seen.at(-1)[2] === undefined);
const wrongType = await postCall('/claim', { site: 'cn', taskId: 'rw_1', accountId: 42 });
check('非字符串 accountId 被拒绝', wrongType.status === 400 && seen.at(-1)[0] !== 'claim');
await postCall('/pending', { site: 'cn', taskId: 'rw_1', accountId: 'acc-b' });
await postCall('/claim', { site: 'cn', taskId: 'rw_1', accountId: 'acc-b' });
await postCall('/claim-all', { site: 'cn', accountId: 'acc-b' });
await postCall('/launch', { site: 'cn', taskId: 'rw_1', accountId: 'acc-b', autoSend: false });
check('POST 全部透传 accountId', seen.slice(-4).map((s) => s.join('|')).join(' ; ') === 'pending|cn|rw_1|acc-b ; claim|cn|rw_1|acc-b ; claimAll|cn|acc-b ; launch|cn|rw_1|acc-b|false', seen.slice(-4).map((s) => s.join('|')).join(' ; '));

// 一键完成路由透传 accountId
await postCall('/complete', { site: 'cn', taskId: 'rw_1', accountId: 'acc-b' });
await postCall('/complete-all', { site: 'cn', accountId: 'acc-b' });
check('complete 路由透传', seen.at(-2).join('|') === 'complete|cn|rw_1|acc-b', seen.at(-2).join('|'));
check('complete-all 路由透传', seen.at(-1).join('|') === 'completeAll|cn|acc-b', seen.at(-1).join('|'));

let pass = true;
for (const [name, ok] of results) { console.log((ok ? '  ✓ ' : '  ✗ ') + name); if (!ok) pass = false; }
console.log(pass ? 'TASK-CENTER PASS' : 'TASK-CENTER FAIL');
process.exit(pass ? 0 : 1);
