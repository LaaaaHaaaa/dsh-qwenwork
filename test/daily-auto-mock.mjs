// 每日 9 点自动完成调度器：到点判断、去重、启动补跑、手动强制、多账号聚合口径。
import './_peer-resolve.mjs';
import { repoBase as base } from './_paths.mjs';

const mod = await import(`${base}/src/daily-auto.js`);

const results = [];
const check = (name, cond, extra = '') => {
  results.push([name, !!cond, extra]);
  if (!cond) console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
};

// 固定时区无关：用本地时间构造 Date
function at(hour, minute = 0) {
  const d = new Date(2026, 11, 21, hour, minute, 0, 0); // 2026-12-21 本地时间
  return d.getTime();
}

// 1) shouldRun：9 点前不跑、9 点后未跑过才跑
{
  const store = {};
  const runner = mod.createDailyAutoRunner({
    taskCenter: { async completeAllAccounts() { return { accounts: [], totalCompleted: 0 }; } },
    sites: () => ['cn'],
    now: () => at(8, 59),
    getLastRun: (k) => store[k] ?? null,
    setLastRun: (k, v) => { store[k] = v; },
  });
  check('8:59 不跑', runner.shouldRun(at(8, 59)) === false);
  check('9:01 该跑', runner.shouldRun(at(9, 1)) === true);
  store['daily-auto'] = '2026-12-21';
  check('当天已跑则 9 点后也不再跑', runner.shouldRun(at(10, 0)) === false);
}

// 2) runOnce 到点执行并把当天记为已跑；同日再跑被跳过
{
  const store = {};
  let calls = 0;
  const runner = mod.createDailyAutoRunner({
    taskCenter: { async completeAllAccounts(site) { calls += 1; return { accounts: [{ accountId: 'a', name: 'A', completed: 2 }], totalCompleted: 2 }; } },
    sites: () => ['cn'],
    now: () => at(9, 30),
    getLastRun: (k) => store[k] ?? null,
    setLastRun: (k, v) => { store[k] = v; },
  });
  const r1 = await runner.runOnce('schedule');
  check('到点执行一次', calls === 1 && r1.totalCompleted === 2 && store['daily-auto'] === '2026-12-21', JSON.stringify(r1));
  const r2 = await runner.runOnce('schedule');
  check('同日第二次跳过', calls === 1 && r2.skipped === true, JSON.stringify(r2));
}

// 3) 启动补跑：9 点前启动不该跑（runOnce 内部判断）；9 点后启动补跑
{
  const store = {};
  let calls = 0;
  const mk = (nowFn) => mod.createDailyAutoRunner({
    taskCenter: { async completeAllAccounts() { calls += 1; return { accounts: [], totalCompleted: 1 }; } },
    sites: () => ['cn'],
    now: nowFn,
    getLastRun: (k) => store[k] ?? null,
    setLastRun: (k, v) => { store[k] = v; },
  });
  const early = mk(() => at(7, 0));
  await early.runOnce('startup');
  check('7 点启动不补跑', calls === 0);
  const late = mk(() => at(15, 0));
  const r = await late.runOnce('startup');
  check('15 点启动补跑（今天没跑过）', calls === 1 && r.totalCompleted === 1 && store['daily-auto'] === '2026-12-21', JSON.stringify(r));
}

// 4) 手动强制 runNow 忽略 9 点与去重
{
  const store = { 'daily-auto': '2026-12-21' };
  let calls = 0;
  const runner = mod.createDailyAutoRunner({
    taskCenter: { async completeAllAccounts() { calls += 1; return { accounts: [], totalCompleted: 3 }; } },
    sites: () => ['cn'],
    now: () => at(3, 0), // 凌晨也不管
    getLastRun: (k) => store[k] ?? null,
    setLastRun: (k, v) => { store[k] = v; },
  });
  const r = await runner.runNow();
  check('runNow 强制执行', calls === 1 && r.totalCompleted === 3, JSON.stringify(r));
}

// 5) 多站点聚合：totalCompleted 累加；某站点失败不影响其它站点
{
  const runner = mod.createDailyAutoRunner({
    taskCenter: {
      async completeAllAccounts(site) {
        if (site === 'intl') throw new Error('boom');
        return { accounts: [{ accountId: 'a', completed: 2 }], totalCompleted: 2 };
      },
    },
    sites: () => ['cn', 'intl'],
    now: () => at(9, 5),
    getLastRun: () => null,
    setLastRun: () => {},
  });
  const r = await runner.runOnce('schedule');
  check('多站点聚合且容错', r.totalCompleted === 2 && r.sites.length === 2 && r.sites.some((s) => s.ok === false), JSON.stringify(r));
}

let pass = true;
for (const [name, ok] of results) { console.log((ok ? '  ✓ ' : '  ✗ ') + name); if (!ok) pass = false; }
console.log(pass ? 'DAILY-AUTO PASS' : 'DAILY-AUTO FAIL');
process.exit(pass ? 0 : 1);
