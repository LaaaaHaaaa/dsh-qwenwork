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
