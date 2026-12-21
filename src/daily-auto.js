/**
 * 任务中心「每天 9 点自动完成」调度器（宿主侧）。
 *
 * 规则：
 *  - 每天 09:00（本机时区）自动对所有站点、所有账号执行一次「浏览器任务一键完成」；
 *  - 若当天 9 点因程序未运行而错过，则在下次启动后自动补跑一次（「若未执行则启动时自动完成」）；
 *  - 用 lastRunDate（YYYY-MM-DD，本机时区）判重，同一自然日只成功执行一次；
 *  - 后台静默执行，单账号失败不影响其它账号；结果保存在内存，供面板查询。
 *
 * 实现用一个 60 秒粒度的轻量 tick（而非精确 setTimeout 到 9 点），
 * 好处是休眠唤醒、系统时间调整、电脑睡眠后都能自然追上，不需要重排定时器。
 */

const CHECK_INTERVAL_MS = 60_000;
export const DAILY_AUTO_HOUR = 9; // 每天 9 点

function localDateKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * @param {object} deps
 * @param {any} deps.taskCenter createTaskCenter(...) 实例（需含 completeAllAccounts）
 * @param {() => string[]} deps.sites 返回启用的站点 id 列表
 * @param {any} [deps.logger]
 * @param {() => number} [deps.now]
 * @param {(key: string) => (string|null)} [deps.getLastRun] 读取已保存的最后运行日期
 * @param {(key: string, dateKey: string) => void} [deps.setLastRun] 持久化最后运行日期
 * @param {number} [deps.minIntervalMs] 覆盖 tick 间隔（测试用）
 */
export function createDailyAutoRunner(deps) {
  const logger = deps.logger;
  const now = deps.now ?? (() => Date.now());
  const getLastRun = deps.getLastRun ?? (() => null);
  const setLastRun = deps.setLastRun ?? (() => {});
  const intervalMs = deps.minIntervalMs ?? CHECK_INTERVAL_MS;

  let timer = null;
  let running = false;
  let lastResult = null;

  function sites() {
    try {
      const list = deps.sites ? deps.sites() : [];
      return Array.isArray(list) && list.length > 0 ? list : ['cn'];
    } catch {
      return ['cn'];
    }
  }

  /** 是否到点该跑：今天已过 9 点，且今天还没成功跑过。 */
  function shouldRun(ts) {
    const d = new Date(ts);
    if (d.getHours() < DAILY_AUTO_HOUR) return false;
    const todayKey = localDateKey(ts);
    return getLastRun('daily-auto') !== todayKey;
  }

  async function runOnce(reason) {
    if (running) return { skipped: true, reason: 'already-running' };
    if (!shouldRun(now())) {
      lastResult = { ...(lastResult || {}), skipped: true, reason: 'already-ran-today-or-before-9' };
      return lastResult;
    }
    return runForce(reason);
  }

  /** 强制跑一轮（忽略 9 点与去重判断），用于面板「立即执行」。 */
  async function runForce(reason) {
    if (running) return { skipped: true, reason: 'already-running' };
    running = true;
    const startedAt = new Date(now()).toISOString();
    const perSite = [];
    try {
      for (const siteId of sites()) {
        try {
          const r = await deps.taskCenter.completeAllAccounts(siteId);
          perSite.push({ siteId, ok: true, ...r });
        } catch (error) {
          perSite.push({ siteId, ok: false, error: error && error.message ? error.message : String(error) });
        }
      }
      const totalCompleted = perSite.reduce((sum, s) => sum + (s.totalCompleted || 0), 0);
      const anyOk = perSite.some((s) => s.ok === true);
      // 只有成功跑了（至少一个站点没抛错）才标记今天已完成，避免全失败后当天不再重试。
      if (anyOk) setLastRun('daily-auto', localDateKey(now()));
      lastResult = { reason, startedAt, finishedAt: new Date(now()).toISOString(), totalCompleted, sites: perSite };
      logger?.info?.(`dsh-qwenwork: 每日自动完成执行完成（${reason}），共完成 ${totalCompleted} 个任务`);
      return lastResult;
    } finally {
      running = false;
    }
  }

  function start() {
    if (timer !== null) return;
    // 启动即检查一次：覆盖「9 点没开机 → 启动时补跑」的需求。
    void runOnce('startup').catch((error) => logger?.warn?.('dsh-qwenwork: 启动补跑失败', error));
    timer = setInterval(() => {
      void runOnce('schedule').catch((error) => logger?.warn?.('dsh-qwenwork: 定时自动完成失败', error));
    }, intervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    start,
    stop,
    runOnce,
    runNow: () => runForce('manual'),
    getLastResult: () => lastResult,
    isRunning: () => running,
    shouldRun,
    _internal: { localDateKey },
  };
}

export { localDateKey, CHECK_INTERVAL_MS };
