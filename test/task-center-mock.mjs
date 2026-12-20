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

let pass = true;
for (const [name, ok] of results) { console.log((ok ? '  ✓ ' : '  ✗ ') + name); if (!ok) pass = false; }
console.log(pass ? 'TASK-CENTER PASS' : 'TASK-CENTER FAIL');
process.exit(pass ? 0 : 1);
