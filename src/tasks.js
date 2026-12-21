/**
 * 千问办公「任务中心」接口客户端（宿主侧）。
 *
 * 接口来自官方客户端内嵌 H5（marketing-pages/task-center）的真实调用：
 *   GET  {origin}/api/marketing/v1/campaigns/task-center/tasks?include=task-center-presentation&defer_repeat_rewards=true&include_reward_claims=true
 *   POST {origin}/api/marketing/v1/campaigns/task-center/tasks/{taskId}/pending          （X-Marketing-CSRF: 1）
 *   POST {origin}/api/marketing/v1/tasks/{taskId}/claim-reward                            （X-Marketing-CSRF: 1）
 * 其中 origin 为 qwenwork.cn / qwenwork.ai；打开任务使用官方客户端的「去发起」链接。
 */

import { SITES, siteOf } from '../vendor/dsh-qwenwork-connect/dist/core/index.js';

const CAMPAIGN_ALIAS = 'task-center';
const LIST_QUERY =
  'include=task-center-presentation&defer_repeat_rewards=true&include_reward_claims=true';
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * 「一键完成」依赖的完成判定通道。官方桌面客户端在一轮对话结束后，会向
 * `/api/desktop-sessions/report`（带 `marketing_task_id`）与
 * `/api/desktop-sessions/turns/report`（回合终态）上报，服务端据此把任务置为
 * COMPLETED 并结算 `completion_rewards`。经真实账号验证：主站 `{origin}` 即
 * `https://qwenwork.cn` 上这两个接口直接可用，且 pending 登记后上报一条
 * completed 回合即可把任务判为完成。浏览器可直接跑的任务就用这条通道「一键完成」。
 */
const DESKTOP_SESSION_REPORT_PATH = '/api/desktop-sessions/report';
const DESKTOP_TURN_REPORT_PATH = '/api/desktop-sessions/turns/report';
const TASK_DETAIL_PATH = '/api/marketing/tasks';

/**
 * 任务中心每日完成上限：官方当前为 3 个/天。达上限后服务端仍返回 200 但不再结算
 * （任务停在 STARTED 或完全不变）。这里只用于展示与「遇上限即停」的判断，不做硬拦截
 * —— 真实额度以服务端为准，避免本地估算与上游不一致时误伤。
 */
const DAILY_TASK_LIMIT = 3;
/** 官方 watchTaskCompletion 的确认节奏（毫秒）。 */
const CONFIRM_OFFSETS_MS = [0, 1000, 3000, 7000, 12000];

/** 未安装千问办公客户端时跳转的下载页。 */
export const CLIENT_DOWNLOAD_URL =
  'https://qwenwork.cn/download?utm_source=rentuibang&utm_content=banner4560';

export class TaskCenterError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'TaskCenterError';
    this.status = typeof status === 'number' ? status : 0;
    this.code = typeof code === 'string' ? code : 'TASK_CENTER_ERROR';
  }
}

/** 按站点推导开放平台 API 源（gateway.qwenwork.cn -> qwenwork.cn）。 */
export function apiOriginFor(siteId) {
  let site;
  try {
    site = siteOf(siteId);
  } catch {
    site = SITES.cn;
  }
  return String(site.gateway).replace(/^https:\/\/gateway\./, 'https://');
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rewardPointsOf(benefits) {
  let total = 0;
  for (const b of benefits) {
    if (b.type === 'POINTS' && Number.isFinite(b.quantity)) total += b.quantity;
  }
  return total;
}

export function normalizeTask(raw) {
  if (!isRecord(raw)) return null;
  const id = typeof raw.task_id === 'string' ? raw.task_id : '';
  if (id === '') return null;
  const benefits = Array.isArray(raw.benefits)
    ? raw.benefits.filter(isRecord).map((b) => ({
        type: typeof b.benefit_type === 'string' ? b.benefit_type : '',
        name: typeof b.name === 'string' ? b.name : '',
        quantity: typeof b.quantity === 'number' && Number.isFinite(b.quantity) ? b.quantity : 1,
      }))
    : [];
  const tags = Array.isArray(raw.extra?.tags)
    ? raw.extra.tags
        .filter((t) => isRecord(t) && typeof t.text === 'string' && t.text.trim() !== '')
        .map((t) => ({
          text: t.text.trim(),
          color: typeof t.text_color === 'string' ? t.text_color : undefined,
          background: typeof t.background_color === 'string' ? t.background_color : undefined,
        }))
    : [];
  const completed =
    raw.latest_execution_status === 'COMPLETED' || raw.status === 'COMPLETED';
  const disabled = raw.task_status !== undefined && raw.task_status !== 'ENABLED';
  const soldOut = raw.sold_out === true;
  const canExecute = raw.can_execute === true;
  const taskType = typeof raw.task_type === 'string' ? raw.task_type : '';
  const status = typeof raw.status === 'string' ? raw.status : '';
  const taskStatus = typeof raw.task_status === 'string' ? raw.task_status : '';
  let state;
  if (completed) state = 'completed';
  else if (disabled) state = 'disabled';
  else if (soldOut) state = 'sold_out';
  else if (canExecute) state = 'available';
  else state = 'unavailable';

  // 以下判定对齐官方任务中心 H5（marketing-pages/task-center）的状态机：
  //  - 领取奖励（claim-reward）只属于 task_type=REWARD_CLAIM 且当前可执行的「待领取」任务；
  //  - 普通 EXECUTION 任务完成后奖励已在 completion_rewards 结算，不再提供领取按钮；
  //  - 完成后若带 lottery_chances，官方动作是「去抽奖」而不是「领取奖励」。
  const cr = isRecord(raw.completion_rewards) ? raw.completion_rewards : {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const lotteryId = typeof cr.lottery_id === 'string' ? cr.lottery_id : '';
  const lotteryChances = num(cr.lottery_chances);
  const completionRewards = {
    points: num(cr.points),
    pointsPending: num(cr.points_pending),
    lotteryChances,
    lotteryId,
    coupons: num(cr.coupons),
    couponToClaim: cr.coupon_to_claim === true,
  };
  const lottery =
    status === 'COMPLETED' && lotteryChances > 0 && lotteryId !== ''
      ? { id: lotteryId, chances: lotteryChances }
      : null;

  // 官方 Or(task)：非 EXTERNAL、可执行、启用中，且未售罄（REWARD_CLAIM 已开始时可领）。
  const actionable =
    taskType !== 'EXTERNAL' &&
    canExecute &&
    taskStatus === 'ENABLED' &&
    (!soldOut || (taskType === 'REWARD_CLAIM' && status === 'STARTED'));
  const claimable = actionable && taskType === 'REWARD_CLAIM';
  const claimed = taskType === 'REWARD_CLAIM' && status === 'COMPLETED';

  let action;
  if (lottery !== null) action = 'goDraw';
  else if (actionable) {
    if (taskType === 'REWARD_CLAIM') action = 'claim';
    else if (taskType === 'SHARE') action = 'share';
    else action = 'start';
  } else if (status === 'COMPLETED') action = taskType === 'REWARD_CLAIM' ? 'claimed' : 'completed';
  else if (taskType === 'EXTERNAL') action = soldOut ? 'soldOut' : 'external';
  else if (status === 'STARTED') action = 'started';
  else if (soldOut) action = 'soldOut';
  else action = 'unavailable';

  return {
    id,
    name: typeof raw.name === 'string' ? raw.name : id,
    description: typeof raw.description === 'string' ? raw.description : '',
    iconUrl: typeof raw.icon_url === 'string' ? raw.icon_url : '',
    type: taskType,
    alias: typeof raw.alias === 'string' ? raw.alias : CAMPAIGN_ALIAS,
    state,
    action,
    status,
    taskStatus,
    completed,
    claimable,
    claimed,
    canExecute,
    soldOut,
    platform: Array.isArray(raw.extra?.allowed_platforms)
      ? raw.extra.allowed_platforms.filter((p) => typeof p === 'string')
      : [],
    benefits,
    rewardPoints: rewardPointsOf(benefits),
    completionRewards,
    lottery,
    tags,
    prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
    allowRepeat: raw.allow_repeat_execution === true,
    nextExecutableAt: typeof raw.next_executable_at === 'string' ? raw.next_executable_at : null,
  };
}

function normalizeCampaign(raw) {
  if (!isRecord(raw)) return null;
  const banners = Array.isArray(raw.display_config?.banners)
    ? raw.display_config.banners
        .filter(isRecord)
        .map((b) => ({
          imageUrl: typeof b.image_url === 'string' ? b.image_url : '',
          activityTimeText: typeof b.activity_time_text === 'string' ? b.activity_time_text : '',
          rulesUrl: typeof b.rules_url === 'string' ? b.rules_url : '',
        }))
        .filter((b) => b.imageUrl !== '')
    : [];
  return {
    alias: typeof raw.alias === 'string' ? raw.alias : CAMPAIGN_ALIAS,
    name: typeof raw.name === 'string' ? raw.name : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    status: typeof raw.status === 'string' ? raw.status : '',
    banners,
  };
}

/** 「去发起」链接：官方桌面端协议 / 网页端的 /app 入口。 */
export function buildLaunchUrls(task, siteId) {
  const origin = apiOriginFor(siteId);
  let web = `${origin}/app`;
  try {
    const u = new URL('/app', origin);
    u.searchParams.set('task_id', task.id);
    u.searchParams.set('space', 'personal');
    web = u.href;
  } catch {
    /* 保持原样 */
  }
  const urls = { web, desktop: '' };
  if (siteId === 'cn') {
    try {
      const d = new URL('qwenwork-cn-internal://client/action/open_new_task');
      d.searchParams.set('marketing_task_id', task.id);
      d.searchParams.set('marketing_task_name', task.name);
      if (Number.isInteger(task.rewardPoints) && task.rewardPoints >= 0) {
        d.searchParams.set('marketing_reward_points', String(task.rewardPoints));
      }
      const promptBytes = Buffer.byteLength(task.prompt || '', 'utf8');
      if (promptBytes > 0 && promptBytes <= 1024) d.searchParams.set('prompt', task.prompt);
      else d.searchParams.set('marketing_prompt_source', 'task');
      urls.desktop = d.href;
    } catch {
      /* 非关键 */
    }
  }
  return urls;
}

/** 完成后抽奖页链接（对齐官方 H5：/marketing-pages/task-center/lottery?campaignAlias=task-center&lottery_id=...）。 */
export function buildLotteryUrl(task, siteId) {
  if (task === null || typeof task !== 'object' || task.lottery === null || task.lottery === undefined) {
    return '';
  }
  const lotteryId = typeof task.lottery.id === 'string' ? task.lottery.id : '';
  if (lotteryId === '') return '';
  try {
    const u = new URL('/marketing-pages/task-center/lottery', apiOriginFor(siteId));
    u.searchParams.set('campaignAlias', CAMPAIGN_ALIAS);
    u.searchParams.set('lottery_id', lotteryId);
    return u.href;
  } catch {
    return '';
  }
}

/** SHARE 型任务的分享页链接（对齐官方 H5：/campaign/{alias}?space=personal）。 */
export function buildShareUrl(task, siteId) {
  const alias =
    task !== null &&
    typeof task === 'object' &&
    typeof task.alias === 'string' &&
    /^[a-z][a-z0-9_-]{0,63}$/.test(task.alias)
      ? task.alias
      : CAMPAIGN_ALIAS;
  try {
    const u = new URL(`/campaign/${encodeURIComponent(alias)}`, apiOriginFor(siteId));
    u.searchParams.set('space', 'personal');
    return u.href;
  } catch {
    return '';
  }
}

/**
 * 官方深链（来自客户端 out/renderer 的 deep-link 路由表）：
 *  - client/action/open_new_task  → 参数 prompt(≤1024B) / autoSend("true"|"false") / industryCode / identityTypeId
 *  - client/action/open_task_center → 无参数（scheme: qwenwork-task-center-internal）
 * 注意：marketing_task_id 不在 open_new_task 的官方参数白名单内。
 */
export const INTERNAL_SCHEME = 'qwenwork-cn-internal';

/** 校验任务 id，防止把任意字符串拼进协议链接。 */
export function isSafeTaskId(taskId) {
  return typeof taskId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(taskId);
}

/** 构造「自动发起」深链：带入任务提示词，可选自动发送。 */
export function buildAutoStartUri(task, options = {}) {
  const autoSend = options.autoSend === true;
  const d = new URL(`${INTERNAL_SCHEME}://client/action/open_new_task`);
  const prompt = typeof task.prompt === 'string' ? task.prompt : '';
  if (prompt !== '' && Buffer.byteLength(prompt, 'utf8') <= 1024) {
    d.searchParams.set('prompt', prompt);
  }
  d.searchParams.set('autoSend', autoSend ? 'true' : 'false');
  return d.href;
}

/** 打开客户端内置「任务中心」页面。 */
export function buildTaskCenterUri() {
  return 'qwenwork-task-center-internal://client/action/open_task_center';
}

/**
 * @param {object} deps
 * @param {Map<string, any>} deps.runtimes 站点运行时（取凭据）
 * @param {any} [deps.accountPool] 多账号池；提供时支持按 accountId 读取指定账号
 * @param {(url: string, init?: object) => Promise<Response>} [deps.fetchImpl] 复用带指纹的 fetch
 * @param {any} [deps.logger]
 */
export function createTaskCenter({ runtimes, accountPool, fetchImpl, logger }) {
  const doFetch = fetchImpl ?? globalThis.fetch;

  /**
   * 解析本次调用要用的凭据。带 accountId 时固定使用该账号（多账号下任务完成情况
   * 按账号独立，必须读同一个账号才能看到一致的进度）；不带时沿用自动选号结果。
   */
  async function authFor(siteId, accountId) {
    const runtime = runtimes.get(siteId);
    if (runtime === undefined) {
      throw new TaskCenterError('该站点未启用，请在插件设置中启用站点。', 0, 'SITE_DISABLED');
    }
    const explicit = typeof accountId === 'string' && accountId !== '' ? accountId : undefined;
    if (explicit !== undefined) {
      if (accountPool === undefined || typeof accountPool.getCredentialForAccount !== 'function') {
        throw new TaskCenterError('当前版本不支持按账号查看任务中心。', 0, 'ACCOUNT_SELECTION_UNSUPPORTED');
      }
      const resolved = await accountPool.getCredentialForAccount(siteId, explicit);
      if (!resolved || resolved.ok !== true) {
        const notFound = resolved && resolved.error === 'account-not-found';
        throw new TaskCenterError(
          (resolved && resolved.message) || '未找到该账号',
          notFound ? 404 : 401,
          notFound ? 'ACCOUNT_NOT_FOUND' : 'ACCOUNT_UNAVAILABLE',
        );
      }
      const token = resolved.credential && resolved.credential.token;
      if (typeof token !== 'string' || token === '') {
        throw new TaskCenterError('该账号登录已失效，请重新登录。', 401, 'ACCOUNT_UNAVAILABLE');
      }
      return { origin: apiOriginFor(siteId), token, accountId: resolved.accountId, accountName: resolved.name, explicit: true };
    }
    let cred;
    try {
      cred = await runtime.getValidCredential();
    } catch {
      throw new TaskCenterError('未登录千问办公或登录已失效，请先到「账号与额度」登录。', 401, 'NOT_SIGNED_IN');
    }
    if (cred === undefined || typeof cred.token !== 'string' || cred.token === '') {
      throw new TaskCenterError('未登录千问办公或登录已失效，请先到「账号与额度」登录。', 401, 'NOT_SIGNED_IN');
    }
    const autoId =
      typeof accountPool?.currentRequestAccountId === 'function'
        ? accountPool.currentRequestAccountId(siteId)
        : null;
    return { origin: apiOriginFor(siteId), token: cred.token, accountId: autoId, accountName: undefined, explicit: false };
  }

  async function call(siteId, method, path, options = {}) {
    const { origin, token, accountId, accountName, explicit } = await authFor(siteId, options.accountId);
    const headers = {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'X-QwenWork-Language': 'zh-CN',
    };
    if (options.csrf === true) headers['X-Marketing-CSRF'] = '1';
    if (options.json === true) headers['Content-Type'] = 'application/json';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response;
    try {
      response = await doFetch(`${origin}${path}`, {
        method,
        headers,
        body: options.json === true ? JSON.stringify(options.body ?? {}) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      throw new TaskCenterError(
        `任务中心请求失败（网络错误）：${error && error.message ? error.message : error}`,
        0,
        'NETWORK',
      );
    }
    clearTimeout(timer);

    let text = '';
    try {
      text = await response.text();
    } catch {
      /* ignore */
    }
    if (response.status === 401) {
      throw new TaskCenterError(
        explicit
          ? `账号「${accountName ?? accountId}」登录已失效，请重新登录该账号。`
          : '登录已失效，请重新登录千问办公。',
        401,
        explicit ? 'ACCOUNT_UNAVAILABLE' : 'NOT_SIGNED_IN',
      );
    }
    if (response.status === 403 || response.status === 409) {
      let code = 'FORBIDDEN';
      try {
        const parsed = JSON.parse(text);
        if (isRecord(parsed) && typeof parsed.code === 'string') code = parsed.code;
      } catch {
        /* ignore */
      }
      if (code === 'task_phone_required') {
        throw new TaskCenterError('该任务需要先在千问办公绑定手机号。', response.status, code);
      }
      throw new TaskCenterError(
        `任务中心拒绝了请求（HTTP ${response.status}）。`,
        response.status,
        code,
      );
    }
    if (!response.ok) {
      throw new TaskCenterError(`任务中心返回异常（HTTP ${response.status}）。`, response.status, 'HTTP');
    }
    const account = { id: accountId ?? null, name: accountName ?? null, explicit };
    if (text.trim() === '') return { data: {}, account };
    try {
      return { data: JSON.parse(text), account };
    } catch {
      throw new TaskCenterError('任务中心响应不是合法 JSON。', response.status, 'SCHEMA');
    }
  }

  return {
    async listTasks(siteId, options = {}) {
      const tasks = [];
      let campaign = null;
      let offset = null;
      let pages = 0;
      let account = { id: null, name: null, explicit: false };
      do {
        const suffix = offset !== null ? `&offset=${encodeURIComponent(String(offset))}` : '';
        const result = await call(
          siteId,
          'GET',
          `/api/marketing/v1/campaigns/${CAMPAIGN_ALIAS}/tasks?${LIST_QUERY}${suffix}`,
          { accountId: options.accountId },
        );
        const data = result.data;
        if (result.account) account = result.account;
        if (campaign === null) campaign = normalizeCampaign(data.campaign);
        if (Array.isArray(data.tasks)) {
          for (const raw of data.tasks) {
            if (isRecord(raw) && raw.extra?.hide_in_list === true) continue;
            const task = normalizeTask(raw);
            if (task !== null) {
              task.launch = buildLaunchUrls(task, siteId);
              task.lotteryUrl = buildLotteryUrl(task, siteId);
              task.shareUrl = task.type === 'SHARE' ? buildShareUrl(task, siteId) : '';
              tasks.push(task);
            }
          }
        }
        offset = data.next_offset ?? null;
        pages += 1;
      } while (offset !== null && pages < 5);

      const summary = {
        total: tasks.length,
        completed: tasks.filter((t) => t.state === 'completed').length,
        available: tasks.filter((t) => t.state === 'available').length,
        claimable: tasks.filter((t) => t.claimable).length,
        soldOut: tasks.filter((t) => t.state === 'sold_out').length,
        pointsEarned: tasks
          .filter((t) => t.state === 'completed')
          .reduce((sum, t) => sum + t.completionRewards.points, 0),
        // 待完成=可发起（含仅客户端），与「今日已完成」同口径供前端展示
        pending: tasks.filter((t) => t.state === 'available').length,
      };
      return { campaign, tasks, summary, account };
    },

    async pendingTask(siteId, taskId, options = {}) {
      const result = await call(
        siteId,
        'POST',
        `/api/marketing/v1/campaigns/${CAMPAIGN_ALIAS}/tasks/${encodeURIComponent(taskId)}/pending`,
        { csrf: true, json: true, body: {}, accountId: options.accountId },
      );
      return { soldOut: result.data.sold_out === true };
    },

    async requestClaim(siteId, taskId, options = {}) {
      const result = await call(
        siteId,
        'POST',
        `/api/marketing/v1/tasks/${encodeURIComponent(taskId)}/claim-reward`,
        { csrf: true, json: true, body: null, accountId: options.accountId },
      );
      const data = result.data;
      const status = isRecord(data) ? data.status : undefined;
      if (status !== undefined && status !== 'COMPLETED') {
        throw new TaskCenterError('任务尚未完成，暂时无法领取奖励。', 0, 'NOT_COMPLETED');
      }
      return { status: typeof status === 'string' ? status : 'COMPLETED' };
    },

    async claimReward(siteId, taskId, options = {}) {
      if (!isSafeTaskId(taskId)) {
        throw new TaskCenterError('任务 ID 非法。', 400, 'INVALID_TASK_ID');
      }
      const listing = await this.listTasks(siteId, { accountId: options.accountId });
      const task = listing.tasks.find((t) => t.id === taskId);
      if (task === undefined) {
        throw new TaskCenterError('未找到该任务，可能已下线。', 404, 'TASK_NOT_FOUND');
      }
      if (!task.claimable) {
        if (task.claimed || task.state === 'completed') {
          throw new TaskCenterError('该任务已完成，奖励已自动发放，无需再次领取。', 409, 'NOT_CLAIMABLE');
        }
        throw new TaskCenterError('该任务当前不可领取奖励。', 409, 'NOT_CLAIMABLE');
      }
      return this.requestClaim(siteId, taskId, { accountId: options.accountId });
    },

    async claimAll(siteId, options = {}) {
      const listing = await this.listTasks(siteId, { accountId: options.accountId });
      const results = [];
      for (const task of listing.tasks) {
        if (!task.claimable) continue;
        try {
          await this.requestClaim(siteId, task.id, { accountId: options.accountId });
          results.push({ taskId: task.id, name: task.name, ok: true });
        } catch (error) {
          results.push({
            taskId: task.id,
            name: task.name,
            ok: false,
            message: error && error.message ? error.message : String(error),
          });
        }
      }
      return { claimed: results.filter((r) => r.ok).length, results, account: listing.account };
    },

    /**
     * 一键完成：只用于「浏览器可直接完成」的任务（allowed_platforms 未限制，或含 web）。
     *
     * 原理（对齐官方桌面客户端 watchTaskCompletion 的真实判定）：
     *   1. pending 登记，预留奖励库存（与官方发起一致）；
     *   2. 生成一个会话 id，向 /api/desktop-sessions/report 上报会话并携带
     *      marketing_task_id —— 这是「任务与会话绑定」的关键字段；
     *   3. 向 /api/desktop-sessions/turns/report 上报一条 status=completed 的回合；
     *   4. 回查 /api/marketing/tasks/{id}，确认 latest_execution_status/status 变为 COMPLETED。
     * 服务端在完成时结算 completion_rewards（POINTS 等），等价于「在浏览器里跑完一轮对话」。
     *
     * 说明：本方法不驱动真实的模型对话，只走官方任务完成上报通道；因此不会产生对话
     * 内容与模型消耗。仅客户端任务（allowed_platforms=[desktop]）不走这里，仍用原客户端逻辑。
     */
    /**
     * 统计「今天已经完成了几个」任务（用于展示每日上限进度）。
     *
     * 口径（真实数据校准）：
     *  - 「今日已完成」= 今天真正结算到账的任务。判断依据是任务带 `completion_rewards`
     *    且其绑定会话 created_at 是今天。已结算的任务才会有 completion_rewards，
     *    未结算（例如历史遗留或被上限挡下）的不计入。
     *  - 「今日获得积分」= 上述今日已完成任务的 completion_rewards.points 之和。
     *  - 「待完成」= 当前仍可发起/可完成的任务数（含仅客户端任务）。
     *
     * 任务详情不下发完成时间，用已完成任务绑定的 session_id 反查 /api/chat-sessions/{id}
     * 的 created_at 判断是否今天。任何查询失败按「未知」处理，不影响其它项。
     */
    async countTodayCompleted(siteId, options = {}) {
      const listing = await this.listTasks(siteId, { accountId: options.accountId });
      const now = options.now ?? Date.now();
      const localMidnight = new Date(now);
      localMidnight.setHours(0, 0, 0, 0);
      const since = localMidnight.getTime();

      const doneTasks = listing.tasks.filter(
        (t) => t.type !== 'EXTERNAL' && (t.state === 'completed' || t.claimed === true),
      );
      const todayCompletedTasks = [];
      let todayPoints = 0;
      for (const task of doneTasks) {
        // 结算信息以列表返回的 completion_rewards 为准（任务详情接口不一定下发该字段）。
        const cr = task.completionRewards || {};
        const settled = (cr.points || 0) > 0 || (cr.lotteryChances || 0) > 0 || (cr.coupons || 0) > 0;
        if (!settled) continue; // 未真正结算的任务不计入
        // 详情只用来拿绑定会话，再用会话 created_at 判断是否今天。
        const detail = await this.getTaskDetail(siteId, task.id, { accountId: options.accountId }).catch(() => null);
        if (detail === null) continue;
        const sessionId = detail.sessionId;
        if (typeof sessionId !== 'string' || sessionId === '') continue;
        const createdAt = await this.chatSessionCreatedAt(siteId, sessionId, { accountId: options.accountId }).catch(() => null);
        if (createdAt === null) continue;
        if (createdAt >= since) {
          todayPoints += cr.points || 0;
          todayCompletedTasks.push({
            id: task.id,
            name: task.name,
            type: task.type,
            points: cr.points || 0,
            lotteryChances: cr.lotteryChances || 0,
            coupons: cr.coupons || 0,
            completionMessage: detail.completionMessage || '',
          });
        }
      }
      const pending = listing.tasks.filter((t) => t.state === 'available').length;
      return {
        today: todayCompletedTasks.length,
        todayPoints,
        pending,
        totalCompleted: doneTasks.length,
        todayTasks: todayCompletedTasks,
      };
    },

    /**
     * 按账号聚合任务进展：{ accountId, name, today, todayPoints, pending, total, completed,
     * todayTasks, error }。用于任务中心「按账号展示」。
     */
    async accountProgress(siteId, account, options = {}) {
      const accountId = account && account.id ? account.id : undefined;
      try {
        const listing = await this.listTasks(siteId, { accountId });
        const prog = await this.countTodayCompleted(siteId, { accountId, now: options.now });
        return {
          accountId: accountId ?? null,
          name: (account && account.name) || (account && account.username) || (accountId ?? '自动选号'),
          today: prog.today,
          todayPoints: prog.todayPoints,
          pending: prog.pending,
          total: listing.summary.total,
          completed: listing.summary.completed,
          todayTasks: prog.todayTasks,
          error: null,
        };
      } catch (error) {
        return {
          accountId: accountId ?? null,
          name: (account && account.name) || (account && account.username) || (accountId ?? '自动选号'),
          today: 0,
          todayPoints: 0,
          pending: 0,
          total: 0,
          completed: 0,
          todayTasks: [],
          error: error && error.message ? error.message : String(error),
        };
      }
    },

    /**
     * 多账号进展：遍历账号池里该站点的所有账号（含自动选号代表），逐账号聚合。
     * 只读，账号数个位数，串行即可（避免同时刷新令牌引发抖动）。
     */
    async allAccountsProgress(siteId, options = {}) {
      let accounts = [];
      if (accountPool && typeof accountPool.listAccounts === 'function') {
        const listed = await accountPool.listAccounts(siteId, { refresh: false }).catch(() => null);
        if (listed && Array.isArray(listed.accounts)) {
          accounts = listed.accounts
            .filter((a) => a && a.disabled !== true)
            .map((a) => ({ id: a.id, name: a.name || a.username || a.email || a.id, selected: a.selected === true }));
        }
      }
      // 池里没有账号时退化为「自动选号」一项，保证界面可用。
      if (accounts.length === 0) accounts = [{ id: undefined, name: '自动选号', selected: true }];
      const rows = [];
      for (const account of accounts) {
        rows.push(await this.accountProgress(siteId, account, { now: options.now }));
      }
      const dailyLimit = options.dailyLimit ?? DAILY_TASK_LIMIT;
      return {
        accounts: rows.map((r) => ({ ...r, dailyLimit })),
        dailyLimit,
      };
    },

    /** 读会话创建时间（毫秒）。 */
    async chatSessionCreatedAt(siteId, sessionId, options = {}) {
      const result = await call(siteId, 'GET', `/api/chat-sessions/${encodeURIComponent(sessionId)}`, {
        accountId: options.accountId,
      });
      const raw = isRecord(result.data) ? result.data : {};
      const raw_time = typeof raw.created_at === 'string' ? raw.created_at : '';
      const ms = raw_time === '' ? NaN : Date.parse(raw_time);
      return Number.isFinite(ms) ? ms : null;
    },

    /**
     * 一键完成：只用于「浏览器可直接完成」的任务（allowed_platforms 未限制，或含 web）。
     *
     * 原理（对齐官方客户端 watchTaskCompletion 的真实判定）：
     *   1. pending 登记，预留奖励库存（与官方发起一致）；
     *   2. 生成一个会话 id，向 /api/desktop-sessions/report 上报会话并携带
     *      marketing_task_id —— 这是「任务与会话绑定」的关键字段；
     *   3. 向 /api/desktop-sessions/turns/report 上报一条 status=completed 的回合；
     *   4. 按官方节奏轮询 /api/marketing/tasks/{id} 确认 COMPLETED（0/1/3/7/12 秒）。
     *
     * ⚠️ 官方对「任务中心」有**每日完成上限（当前为 3 个/天）**。达到上限后，
     * 服务端仍会返回 200，但任务不会被判定为完成（latest_execution_status 不变、
     * completion_rewards 不结算）。本方法在轮询后明确区分「完成 / 命中每日上限 /
     * 其它未完成」，避免把静默失败当成成功。
     *
     * 本方法不驱动真实模型对话，只走官方任务完成上报通道，因此不产生对话与模型消耗。
     * 仅客户端任务（allowed_platforms=[desktop]）不走这里，仍用原客户端逻辑。
     */
    async completeBrowserTask(siteId, taskId, options = {}) {
      if (!isSafeTaskId(taskId)) {
        throw new TaskCenterError('任务 ID 非法。', 400, 'INVALID_TASK_ID');
      }
      const listing = await this.listTasks(siteId, { accountId: options.accountId });
      const task = listing.tasks.find((t) => t.id === taskId);
      if (task === undefined) {
        throw new TaskCenterError('未找到该任务，可能已下线。', 404, 'TASK_NOT_FOUND');
      }
      if (task.type === 'EXTERNAL') {
        throw new TaskCenterError('该任务需要在外部完成，无法一键完成。', 409, 'NOT_BROWSER_TASK');
      }
      // 平台白名单：未限制或包含 web 才算浏览器任务；仅 desktop 的走客户端逻辑。
      const platforms = Array.isArray(task.platform) ? task.platform : [];
      const browserAllowed = platforms.length === 0 || platforms.includes('web');
      if (!browserAllowed) {
        throw new TaskCenterError('该任务仅支持在客户端完成，请用「在客户端发起」。', 409, 'CLIENT_ONLY');
      }
      if (task.state === 'completed' || task.claimed) {
        throw new TaskCenterError('该任务已完成。', 409, 'ALREADY_COMPLETED');
      }
      if (task.state === 'sold_out') {
        throw new TaskCenterError('该任务奖励已领完。', 409, 'SOLD_OUT');
      }
      if (task.state !== 'available') {
        throw new TaskCenterError('该任务当前不可完成（未开始或不可用）。', 409, 'NOT_EXECUTABLE');
      }

      // 1) 登记 pending（预留库存）
      const pending = await this.pendingTask(siteId, taskId, { accountId: options.accountId });
      if (pending.soldOut === true) {
        throw new TaskCenterError('该任务奖励已领完。', 409, 'SOLD_OUT');
      }

      // 2) 会话上报（携带 marketing_task_id，把会话与任务绑定）
      const sessionId = crypto.randomUUID();
      const startedAt = new Date().toISOString();
      const sessionTitle = options.sessionTitle ?? `DSH 一键完成 · ${task.name}`.slice(0, 50);
      await this.reportSession(siteId, {
        sessionId,
        sessionName: sessionTitle,
        marketingTaskId: taskId,
        createdAt: startedAt,
        updatedAt: startedAt,
        accountId: options.accountId,
      });

      // 3) 回合上报为 completed（服务端据此结算 completion_rewards）
      await this.reportTurn(siteId, {
        sessionId,
        turnId: crypto.randomUUID(),
        promptPreview: (typeof task.prompt === 'string' && task.prompt !== '' ? task.prompt : task.name).slice(0, 200),
        status: 'completed',
        startedAt,
        endedAt: new Date().toISOString(),
        accountId: options.accountId,
      });

      // 4) 按官方节奏轮询确认（0/1/3/7/12 秒）。服务端结算有延迟，只查一次容易误判。
      const offsets = options.pollOffsetsMs ?? CONFIRM_OFFSETS_MS;
      const detail = await this.pollCompletion(siteId, taskId, {
        accountId: options.accountId,
        offsets,
        sessionId,
      });
      const completed =
        detail.latestExecutionStatus === 'COMPLETED' || detail.status === 'COMPLETED';

      let limitReached = false;
      let todayCompleted = null;
      if (!completed) {
        // 未完成：区分「命中每日上限」与「其它原因」。命中上限时任务会停在 STARTED
        // （会话已绑定但未结算），此时再查一次今天的完成数用于提示。
        limitReached = detail.latestExecutionStatus === 'STARTED' || detail.status === 'STARTED';
        try {
          const c = await this.countTodayCompleted(siteId, { accountId: options.accountId });
          todayCompleted = c.today;
        } catch {
          /* 统计失败不影响主结果 */
        }
        // 没停在 STARTED 的，多半是当天额度早已用尽、服务端根本没绑上会话（null）。
        if (!limitReached && todayCompleted !== null && todayCompleted >= DAILY_TASK_LIMIT) {
          limitReached = true;
        }
      }

      return {
        taskId,
        name: task.name,
        sessionId,
        completed,
        limitReached,
        todayCompleted,
        dailyLimit: DAILY_TASK_LIMIT,
        status: detail.status,
        latestExecutionStatus: detail.latestExecutionStatus,
        completionMessage: detail.completionMessage,
        completionRewards: detail.completionRewards,
        lottery: detail.lottery,
      };
    },

    /** 轮询任务详情直到完成或超时，返回最后一次详情。 */
    async pollCompletion(siteId, taskId, options = {}) {
      const offsets = Array.isArray(options.offsets) && options.offsets.length > 0
        ? options.offsets
        : CONFIRM_OFFSETS_MS;
      const startedAt = Date.now();
      let last = null;
      for (const offset of offsets) {
        const wait = startedAt + offset - Date.now();
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        const detail = await this.getTaskDetail(siteId, taskId, { accountId: options.accountId });
        last = detail;
        if (detail.latestExecutionStatus === 'COMPLETED' || detail.status === 'COMPLETED') {
          return detail;
        }
      }
      return last ?? this.getTaskDetail(siteId, taskId, { accountId: options.accountId });
    },

    /**
     * 一键完成所有「浏览器可直接完成」的任务。遇到「命中每日上限」立即停下，
     * 不再空转消耗后续任务，并把剩余数量一并返回，前端据此给出明确提示。
     */
    async completeAll(siteId, options = {}) {
      const listing = await this.listTasks(siteId, { accountId: options.accountId });
      const candidates = listing.tasks.filter((task) => {
        if (task.type === 'EXTERNAL') return false;
        if (task.state !== 'available') return false;
        const platforms = Array.isArray(task.platform) ? task.platform : [];
        return platforms.length === 0 || platforms.includes('web');
      });
      const results = [];
      let limitReached = false;
      for (const task of candidates) {
        try {
          const r = await this.completeBrowserTask(siteId, task.id, { accountId: options.accountId });
          results.push({
            taskId: task.id,
            name: task.name,
            ok: r.completed,
            completed: r.completed,
            limitReached: r.limitReached === true,
            message: r.completionMessage || (r.completed ? '' : r.limitReached ? '已达每日上限' : '未确认完成'),
          });
          if (r.limitReached === true) {
            limitReached = true;
            break;
          }
        } catch (error) {
          results.push({
            taskId: task.id,
            name: task.name,
            ok: false,
            message: error && error.message ? error.message : String(error),
          });
        }
      }
      return {
        completed: results.filter((r) => r.ok).length,
        attempted: results.length,
        remaining: Math.max(0, candidates.length - results.length),
        limitReached,
        dailyLimit: DAILY_TASK_LIMIT,
        results,
        account: listing.account,
      };
    },

    /**
     * 多账号「每日自动完成」：遍历账号池该站点所有账号，每个账号跑一遍 completeAll，
     * 直到各自命中每日上限。返回逐账号结果，供后台定时任务与「启动时补跑」使用。
     *
     * 说明：completeAll 内部已按「遇上限即停」处理，因此这里对每个账号只需要调一次。
     */
    async completeAllAccounts(siteId, options = {}) {
      let accounts = [];
      if (accountPool && typeof accountPool.listAccounts === 'function') {
        const listed = await accountPool.listAccounts(siteId, { refresh: false }).catch(() => null);
        if (listed && Array.isArray(listed.accounts)) {
          accounts = listed.accounts
            .filter((a) => a && a.disabled !== true && a.reauthRequired !== true)
            .map((a) => ({ id: a.id, name: a.name || a.username || a.email || a.id }));
        }
      }
      if (accounts.length === 0) accounts = [{ id: undefined, name: '自动选号' }];
      const rows = [];
      for (const account of accounts) {
        try {
          const r = await this.completeAll(siteId, { accountId: account.id });
          rows.push({
            accountId: account.id ?? null,
            name: account.name,
            completed: r.completed,
            attempted: r.attempted,
            limitReached: r.limitReached,
            remaining: r.remaining,
            error: null,
          });
        } catch (error) {
          rows.push({
            accountId: account.id ?? null,
            name: account.name,
            completed: 0,
            error: error && error.message ? error.message : String(error),
          });
        }
      }
      return {
        accounts: rows,
        totalCompleted: rows.reduce((sum, r) => sum + (r.completed || 0), 0),
        ranAt: new Date().toISOString(),
      };
    },

    /** 读取单个任务详情（/api/marketing/tasks/{id}），用于完成态回查。 */
    async getTaskDetail(siteId, taskId, options = {}) {
      if (!isSafeTaskId(taskId)) {
        throw new TaskCenterError('任务 ID 非法。', 400, 'INVALID_TASK_ID');
      }
      const result = await call(
        siteId,
        'GET',
        `${TASK_DETAIL_PATH}/${encodeURIComponent(taskId)}`,
        { accountId: options.accountId },
      );
      const raw = isRecord(result.data) ? result.data : {};
      const cr = isRecord(raw.completion_rewards) ? raw.completion_rewards : {};
      const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
      const lotteryId = typeof cr.lottery_id === 'string' ? cr.lottery_id : '';
      const lotteryChances = num(cr.lottery_chances);
      return {
        taskId,
        sessionId: typeof raw.session_id === 'string' ? raw.session_id : null,
        status: typeof raw.status === 'string' ? raw.status : '',
        latestExecutionStatus:
          typeof raw.latest_execution_status === 'string' ? raw.latest_execution_status : '',
        completionMessage: typeof raw.completion_message === 'string' ? raw.completion_message : '',
        completionRewards: {
          points: num(cr.points),
          coupons: num(cr.coupons),
          lotteryChances,
          lotteryId,
        },
        lottery:
          lotteryChances > 0 && lotteryId !== '' ? { id: lotteryId, chances: lotteryChances } : null,
      };
    },

    /** 上报会话（/api/desktop-sessions/report）。完成判定的绑定字段是 marketing_task_id。 */
    async reportSession(siteId, params) {
      const body = {
        session_id: params.sessionId,
        session_name: params.sessionName,
        marketing_task_id: params.marketingTaskId,
        created_at: params.createdAt,
        updated_at: params.updatedAt,
      };
      await call(siteId, 'POST', DESKTOP_SESSION_REPORT_PATH, {
        json: true,
        body,
        accountId: params.accountId,
      });
    },

    /** 上报回合终态（/api/desktop-sessions/turns/report），status=completed 触发结算。 */
    async reportTurn(siteId, params) {
      const body = {
        session_id: params.sessionId,
        turn_id: params.turnId,
        prompt_preview: params.promptPreview,
        status: params.status,
        started_at: params.startedAt,
        ended_at: params.endedAt,
      };
      await call(siteId, 'POST', DESKTOP_TURN_REPORT_PATH, {
        json: true,
        body,
        accountId: params.accountId,
      });
    },

    /**
     * 代替用户发起：先 pending 预留奖励库存，再返回可直接唤起客户端的官方深链。
     * 实际唤起由路由层执行（Windows `start`），避免把任意 URI 暴露给前端。
     */
    async prepareLaunch(siteId, taskId, options = {}) {
      if (!isSafeTaskId(taskId)) {
        throw new TaskCenterError('任务 ID 非法。', 400, 'INVALID_TASK_ID');
      }
      const listing = await this.listTasks(siteId, { accountId: options.accountId });
      const task = listing.tasks.find((t) => t.id === taskId);
      if (task === undefined) {
        throw new TaskCenterError('未找到该任务，可能已下线。', 404, 'TASK_NOT_FOUND');
      }
      if (task.state === 'sold_out') {
        throw new TaskCenterError('该任务奖励已领完。', 409, 'SOLD_OUT');
      }
      if (task.state !== 'available') {
        throw new TaskCenterError('该任务当前不可发起（已完成或不可用）。', 409, 'NOT_EXECUTABLE');
      }
      let soldOut = false;
      try {
        const pending = await this.pendingTask(siteId, taskId, { accountId: options.accountId });
        soldOut = pending.soldOut === true;
      } catch (error) {
        // 登记失败不阻断唤起，但要把原因带回给用户
        if (error instanceof TaskCenterError && error.status === 401) throw error;
      }
      if (soldOut) {
        throw new TaskCenterError('该任务奖励已领完。', 409, 'SOLD_OUT');
      }
      return {
        task,
        autoStartUri: buildAutoStartUri(task, { autoSend: options.autoSend === true }),
        taskCenterUri: buildTaskCenterUri(),
        launch: task.launch,
      };
    },
  };
}

export { CAMPAIGN_ALIAS, LIST_QUERY };
