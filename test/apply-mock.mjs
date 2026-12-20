import './_peer-resolve.mjs';

const mod = await import('../src/index.js');

const registeredRoutes = [];
const logs = [];
const cleanups = [];

const webServer = { register(route) { registeredRoutes.push(route); return () => {}; } };
const llm = {
  registerAdapter() { const r = () => {}; r.replace = () => {}; return r; },
  registerConfigurableProviders() { const r = () => {}; r.replace = () => {}; return r; },
};
const ctx = {
  llm,
  logger: {
    info: (...a) => logs.push(['info', ...a]),
    warn: (...a) => logs.push(['warn', ...a]),
    error: (...a) => logs.push(['error', ...a]),
  },
  fiber: { entry: { options: { id: 'llm-qwenwork' } } },
  get(name) { return name === 'webServer' ? webServer : undefined; },
  emit() {},
  on() { return () => {}; },
  effect(fn) { const d = fn(); const f = typeof d === 'function' ? d : () => {}; cleanups.push(f); return f; },
  inject(_deps, cb) { cb(ctx); },
};

let failed = false;
try {
  mod.apply(ctx, {});
  const errs = logs.filter((l) => l[0] === 'error');
  console.log('APPLY OK');
  console.log('  name:', mod.name, '| inject:', JSON.stringify(mod.inject));
  console.log('  prefix:', mod.ROUTE_PREFIX);
  console.log('  routes:', registeredRoutes.map((r) => `${r.kind} ${r.path}`).join(' | '));
  console.log('  errors:', errs.length);
  for (const e of errs) console.log('    ERR:', String(e[1]));
  const onlyOne = registeredRoutes.length === 1 && registeredRoutes[0].path === '/plugins/dsh-qwenwork';
  const isFn = registeredRoutes.every((r) => typeof r.handler === 'function');
  const pass = errs.length === 0 && onlyOne && isFn && mod.name === 'llm-qwenwork';
  console.log(pass ? 'APPLY PASS' : 'APPLY FAIL');
  failed = !pass;
} catch (error) {
  console.log('APPLY FAILED:', error && error.stack ? error.stack : error);
  failed = true;
} finally {
  for (const d of cleanups) { try { d(); } catch { /* ignore */ } }
  setTimeout(() => process.exit(failed ? 1 : 0), 50);
}
