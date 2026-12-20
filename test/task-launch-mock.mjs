import './_peer-resolve.mjs';
import { EventEmitter } from 'node:events';
import { repoBase as base } from './_paths.mjs';

const tasksMod = await import(`${base}/src/tasks.js`);
const launcherMod = await import(`${base}/src/launcher.js`);
const routesMod = await import(`${base}/src/task-routes.js`);

const results = [];
const check = (name, cond, extra = '') => {
  results.push([name, !!cond]);
  if (!cond) console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
};

// —— 深链构造 ——
const task = {
  id: 'rw_abc-1',
  name: '测试任务',
  prompt: '把这份材料整理成表格',
  rewardPoints: 30,
  launch: { web: 'https://qwenwork.cn/app?task_id=rw_abc-1', desktop: '' },
  state: 'available',
};
const uriAuto = tasksMod.buildAutoStartUri(task, { autoSend: true });
check('深链 scheme', uriAuto.startsWith('qwenwork-cn-internal://client/action/open_new_task'));
check('深链含 prompt', decodeURIComponent(uriAuto).includes('把这份材料整理成表格'));
check('深链 autoSend=true', uriAuto.includes('autoSend=true'));
check('深链 autoSend=false', tasksMod.buildAutoStartUri(task, { autoSend: false }).includes('autoSend=false'));
check('深链不含 marketing_task_id', !uriAuto.includes('marketing_task_id'));
check('任务中心深链', tasksMod.buildTaskCenterUri() === 'qwenwork-task-center-internal://client/action/open_task_center');
check('超长 prompt 不注入', !tasksMod.buildAutoStartUri({ ...task, prompt: 'x'.repeat(2000) }, {}).includes('prompt='));
check('taskId 校验通过', tasksMod.isSafeTaskId('rw_abc-1'));
check('taskId 校验拒绝注入', !tasksMod.isSafeTaskId('a&b=c') && !tasksMod.isSafeTaskId('../x') && !tasksMod.isSafeTaskId(''));

// —— launcher 白名单 ——
check('允许内部协议', launcherMod.isAllowedInternalUri(uriAuto));
check('允许任务中心协议', launcherMod.isAllowedInternalUri(tasksMod.buildTaskCenterUri()));
check('拒绝 http', !launcherMod.isAllowedInternalUri('http://evil.com'));
check('拒绝 file', !launcherMod.isAllowedInternalUri('file:///C:/Windows/system32/calc.exe'));
check('拒绝注入回车', !launcherMod.isAllowedInternalUri('qwenwork-cn-internal://x\r\nstart calc'));

const spawned = [];
const openUri = launcherMod.createUriLauncher({
  platform: 'win32',
  spawnImpl: (cmd, args) => {
    spawned.push({ cmd, args });
    return { on() {}, unref() {} };
  },
});
const okLaunch = await openUri(uriAuto);
check('launcher 执行', okLaunch === true && spawned.length === 1);
check('cmd 参数形状', spawned[0].cmd === 'cmd.exe' && spawned[0].args[0] === '/c' && spawned[0].args[1] === 'start' && spawned[0].args[2] === '' && spawned[0].args[3] === uriAuto);
const blocked = await openUri('http://evil.com');
check('launcher 拦截非白名单', blocked === false && spawned.length === 1);

// —— launch 路由全链路 ——
const fetchCalls = [];
const fetchImpl = async (url, init) => {
  const u = String(url);
  fetchCalls.push({ url: u, method: init && init.method });
  if (u.includes('/tasks?')) {
    return new Response(JSON.stringify({
      campaign: { alias: 'task-center', name: '任务中心', display_config: { banners: [] } },
      tasks: [{ task_id: 'rw_abc-1', name: '测试任务', prompt: '整理成表格', task_type: 'EXECUTION', task_status: 'ENABLED', can_execute: true, sold_out: false, benefits: [{ benefit_type: 'POINTS', quantity: 30 }] }],
      next_offset: null,
    }), { status: 200 });
  }
  if (u.endsWith('/pending')) return new Response(JSON.stringify({ sold_out: false }), { status: 200 });
  return new Response('{}', { status: 200 });
};
const tc = tasksMod.createTaskCenter({ runtimes: new Map([['cn', { getValidCredential: async () => ({ token: 't' }) }]]), fetchImpl });
const opened = [];
const handler = routesMod.createTaskCenterRoutesHandler({
  rootCtx: {},
  taskCenter: tc,
  openUri: async (uri) => { opened.push(uri); return true; },
  logger: { warn() {} },
});

function mockRes() {
  return {
    statusCode: 0, body: '', writableEnded: false, destroyed: false,
    writeHead(c) { this.statusCode = c; },
    end(c) { this.body = c === undefined ? '' : String(c); this.writableEnded = true; },
    on() {}, off() {},
  };
}
const res = mockRes();
const req = new EventEmitter();
req.url = '/plugins/dsh-qwenwork/task-center/launch';
req.method = 'POST';
req.destroy = () => {};
const handledPromise = handler(req, res, { principal: { kind: 'owner' } });
setImmediate(() => {
  req.emit('data', Buffer.from(JSON.stringify({ site: 'cn', taskId: 'rw_abc-1', autoSend: true })));
  req.emit('end');
});
const handled = await handledPromise;
let body = null;
try { body = JSON.parse(res.body); } catch { /* ignore */ }
check('launch 路由被处理', handled === true);
check('launch 200', res.statusCode === 200 && body && body.ok === true, res.body);
check('launch 返回 launched', body && body.launched === true);
check('launch 调用 openUri', opened.length === 1 && opened[0].startsWith('qwenwork-cn-internal://'));
check('launch 带 autoSend', body && body.autoSend === true && opened[0].includes('autoSend=true'));

// —— 客户端检测 ——
check('检测到客户端', launcherMod.detectQwenWorkClient({ platform: 'win32', checkProtocol: (s) => s === 'qwenwork-cn' }) === true);
check('未检测到客户端', launcherMod.detectQwenWorkClient({ platform: 'win32', checkProtocol: () => false }) === false);

// —— 未安装客户端时：launch 返回下载页，不登记 pending、不调用 openUri ——
const pendingBefore = fetchCalls.filter((c) => c.url.endsWith('/pending')).length;
const opened2 = [];
const handlerNoClient = routesMod.createTaskCenterRoutesHandler({
  rootCtx: {},
  taskCenter: tc,
  openUri: async (uri) => { opened2.push(uri); return true; },
  detectClient: () => false,
  logger: { warn() {} },
});
function mockRes2() {
  return {
    statusCode: 0, body: '', writableEnded: false, destroyed: false,
    writeHead(c) { this.statusCode = c; },
    end(c) { this.body = c === undefined ? '' : String(c); this.writableEnded = true; },
    on() {}, off() {},
  };
}
const res2 = mockRes2();
const req2 = new EventEmitter();
req2.url = '/plugins/dsh-qwenwork/task-center/launch';
req2.method = 'POST';
req2.destroy = () => {};
const handled2Promise = handlerNoClient(req2, res2, { principal: { kind: 'owner' } });
setImmediate(() => {
  req2.emit('data', Buffer.from(JSON.stringify({ site: 'cn', taskId: 'rw_abc-1', autoSend: true })));
  req2.emit('end');
});
await handled2Promise;
let body2 = null;
try { body2 = JSON.parse(res2.body); } catch { /* ignore */ }
check('无客户端：200 且 launched=false', res2.statusCode === 200 && body2 && body2.ok === true && body2.launched === false, res2.body);
check('无客户端：reason=client-not-installed', body2 && body2.reason === 'client-not-installed');
check('无客户端：返回下载页 URL', body2 && body2.downloadUrl === tasksMod.CLIENT_DOWNLOAD_URL && body2.downloadUrl === 'https://qwenwork.cn/download?utm_source=rentuibang&utm_content=banner4560');
check('无客户端：不调用 openUri', opened2.length === 0);
check('无客户端：不调用 pending', fetchCalls.filter((c) => c.url.endsWith('/pending')).length === pendingBefore);

let pass = true;
for (const [name, ok] of results) { console.log((ok ? '  ✓ ' : '  ✗ ') + name); if (!ok) pass = false; }
console.log(pass ? 'LAUNCH PASS' : 'LAUNCH FAIL');
process.exit(pass ? 0 : 1);
