import './_peer-resolve.mjs';

const mod = await import('../src/index.js');

const routes = [];
const webServer = { register(route) { routes.push(route); return () => {}; } };
const llm = {
  registerAdapter() { const r = () => {}; r.replace = () => {}; return r; },
  registerConfigurableProviders() { const r = () => {}; r.replace = () => {}; return r; },
};
const ctx = {
  llm,
  logger: { info() {}, warn() {}, error() {} },
  fiber: { entry: { options: { id: 'llm-qwenwork' } } },
  get(name) { return name === 'webServer' ? webServer : undefined; },
  emit() {},
  on() { return () => {}; },
  effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {}; },
  inject(_deps, cb) { cb(ctx); },
};
mod.apply(ctx, {});

const panel = routes.find((r) => r.path === '/plugins/dsh-qwenwork');
if (!panel) throw new Error('panel route missing');

function mockRes() {
  return {
    statusCode: 0, headers: {}, body: '', writableEnded: false, destroyed: false,
    writeHead(c, h) { this.statusCode = c; this.headers = h || {}; },
    end(c) { this.body = c === undefined ? '' : String(c); this.writableEnded = true; },
    on() {}, off() {},
  };
}
function mockReq(url, method) { return { url, method, on() {}, destroy() {} }; }
async function call(path, method = 'GET', peer = { principal: { kind: 'owner' } }) {
  const res = mockRes();
  await panel.handler(mockReq(path, method), res, peer);
  let json = null;
  try { json = res.body ? JSON.parse(res.body) : null; } catch { json = null; }
  return { status: res.statusCode, json };
}

const results = [];
const settings = await call('/plugins/dsh-qwenwork/fingerprint');
console.log('GET /fingerprint =>', settings.status, '| ok:', settings.json && settings.json.ok,
  '| ua:', settings.json && settings.json.settings && settings.json.settings.effective && settings.json.settings.effective.userAgent);
results.push(settings.status === 200 && settings.json && settings.json.ok === true);
results.push(settings.json && settings.json.settings.effective && settings.json.settings.effective.userAgent === 'qwenwork/2.8.0');
results.push(String((settings.json && settings.json.settings.effective && settings.json.settings.effective.deviceId) || '').length === 32);

const logsResp = await call('/plugins/dsh-qwenwork/fingerprint/log');
console.log('GET /fingerprint/log =>', logsResp.status, '| array:', Array.isArray(logsResp.json && logsResp.json.records));
results.push(logsResp.status === 200 && Array.isArray(logsResp.json.records));

const forbidden = await call('/plugins/dsh-qwenwork/fingerprint', 'GET', { principal: { kind: 'client' } });
console.log('non-owner =>', forbidden.status);
results.push(forbidden.status === 403);

// 面板路由（base）仍接管非法/未认证请求：/status 非 owner 应 403（vendor 行为），owner 应到达并返回 JSON
const panelReq = await call('/plugins/dsh-qwenwork/settings', 'GET', { principal: { kind: 'owner' } });
console.log('/plugins/dsh-qwenwork/settings (owner) =>', panelReq.status, '| has settings field:', !!(panelReq.json && panelReq.json.settings));
results.push(panelReq.status === 200 && !!(panelReq.json && panelReq.json.settings));

const pass = results.every(Boolean);
console.log(pass ? 'ROUTES PASS' : 'ROUTES FAIL', JSON.stringify(results));
setTimeout(() => process.exit(pass ? 0 : 1), 50);
