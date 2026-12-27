// Per-model input-type behavior: persisted overrides, effective entries, and
// the vendor adapter's real request path (no network), plus atomic config route.
import './_peer-resolve.mjs';
import { repoBase as base } from './_paths.mjs';
import assert from 'node:assert/strict';

const m = await import(`${base}/src/model-modalities.js`);
const routesMod = await import(`${base}/src/model-routes.js`);
const { Config, withImageBudgetDefaults, IMAGE_BUDGET_DEFAULTS } = await import(`${base}/src/config.js`);
const { QwenWorkLlmAdapter, readPluginConfig } = await import(`${base}/vendor/dsh-qwenwork-connect/dist/host/index.js`);
const dshLlm = await import('@deepseek-ai/dsh-llm');
let checks = 0;
function check(name, cond, extra = '') {
  if (cond) checks++;
  else console.log('  FAIL ' + name + (extra ? ' ' + extra : ''));
  assert.ok(cond, name + (extra ? ' ' + extra : ''));
}

// ——— schema and pure reads ———
let cfg;
for (const bad of [{ cn: { m: [] } }, { cn: { m: ['text', 'video'] } }]) {
  let threw = false;
  try { Config({ inputModalities: bad }); } catch { threw = true; }
  check('Config rejects invalid input types', threw, JSON.stringify(bad));
}
cfg = Config({ inputModalities: { cn: { m: ['image'] }, intl: { n: ['text', 'image'] } } });
check('Config accepts partial image-only / both', JSON.stringify(m.readModalitiesConfig(cfg)) === JSON.stringify({ cn: { m: ['image'] }, intl: { n: ['text', 'image'] } }));

// ——— default image budget overrides vendor's tight 12 MiB / 10-image defaults ———
const cfgImageDefaults = Config({}).images.get();
check('Config defaults to 32 images and 32 MiB total', cfgImageDefaults.maxImages === 32 && cfgImageDefaults.maxTotalBytes === 32 * 1024 * 1024);
check('runtime vendor readPluginConfig sees new defaults when raw is empty', (() => { const b = readPluginConfig(withImageBudgetDefaults({})).images; return b.maxImages === 32 && b.maxTotalBytes === IMAGE_BUDGET_DEFAULTS.maxTotalBytes; })());
check('runtime vendor readPluginConfig sees new defaults when config is undefined', (() => { const b = readPluginConfig(withImageBudgetDefaults(undefined)).images; return b.maxImages === 32 && b.maxTotalBytes === IMAGE_BUDGET_DEFAULTS.maxTotalBytes; })());
check('explicit image budget fields are kept and invalid ones fall back', (() => { const b = readPluginConfig(withImageBudgetDefaults({ images: { maxImages: 5, maxTotalBytes: 8 * 1024 * 1024 } })).images; return b.maxImages === 5 && b.maxTotalBytes === 8 * 1024 * 1024; })());
check('explicit values are still clamped to vendor bounds (64)', readPluginConfig(withImageBudgetDefaults({ images: { maxImages: 100 } })).images.maxImages === 64);
check('volatile images group {get()} is unwrapped', (() => { const b = readPluginConfig(withImageBudgetDefaults({ images: { get: () => ({ maxImages: 12 }) } })).images; return b.maxImages === 12 && b.maxTotalBytes === 32 * 1024 * 1024; })());
check('unrelated config keys survive image default injection', withImageBudgetDefaults({ enabledSites: ['cn'], custom: { keep: 1 } }).custom.keep === 1);
const raw0 = { other: 42, inputModalities: { cn: { m: ['image'], kept: ['text'] }, intl: {} } };
check('read ignores unknown/bad without mutating', m.readModalitiesConfig({ inputModalities: { xx: { m: ['image'] }, cn: { bad: [], good: ['text'] } } }).cn.good[0] === 'text');
check('unknown site does not inherit cn override', m.effectiveModalities(raw0, 'spanish', { id: 'm', supportsImages: true }).join(',') === 'text,image');
check('null site does not inherit cn override', m.effectiveModalities(raw0, null, { id: 'm', supportsImages: true }).join(',') === 'text,image');
check('effective explicit override wins over upstream VL', m.effectiveModalities(raw0, 'cn', { id: 'm', supportsImages: true }).join(',') === 'image');
check('effective other model inherits non-VL', m.effectiveModalities(raw0, 'cn', { id: 'other', supportsImages: false }).join(',') === 'text');
const saved = m.withModelModalities(raw0, 'cn', 'm', ['text', 'image']);
check('immutable config patch preserves unrelated fields and both sites', saved.ok && saved.patch.other === 42 && saved.patch.inputModalities.cn.kept[0] === 'text' && saved.patch.inputModalities.cn.m.join(',') === 'text,image' && raw0.inputModalities.cn.m.join(',') === 'image');
check('null removes override and restores upstream inheritance', (() => { const r = m.withModelModalities(saved.patch, 'cn', 'm', null); return r.ok && !('m' in r.patch.inputModalities.cn) && m.effectiveModalities(r.patch, 'cn', { id: 'm', supportsImages: true }).join(',') === 'text,image'; })());
check('remove last override deletes empty site', (() => { const r = m.withModelModalities({ inputModalities: { cn: { only: ['text'] } } }, 'cn', 'only', null); return r.ok && Object.keys(r.patch.inputModalities).length === 0; })());
check('reject empty, duplicate and unknown modalities', ['', null, ['text', 'text'], ['video'], 'text'].every((v) => v === null || !m.withModelModalities({}, 'cn', 'm', v).ok));
check('reject blank model', m.withModelModalities({}, 'cn', '  ', ['text']).ok === false);
check('effective entry toggles supportsImages both ways', (() => { const e = m.effectiveEntry({ inputModalities: { cn: { m: ['text'] } } }, 'cn', { id: 'm', supportsImages: true, format: 'x', other: 1 }); const e2 = m.effectiveEntry({ inputModalities: { cn: { n: ['image'] } } }, 'cn', { id: 'n', supportsImages: false }); return e.supportsImages === false && e.inputModalities.join(',') === 'text' && e.other === 1 && e2.supportsImages === true && e2.inputModalities.join(',') === 'image'; })());
check('unchanged entry retains identity', (() => { const entry = { id: 'm', supportsImages: true }; return m.effectiveEntry({ inputModalities: { cn: { m: ['text', 'image'] } } }, 'cn', entry) === entry; })());

// ——— adapter with real method implementations and stubbed request boundary ———
let current = { inputModalities: { cn: { 'vl-model': ['text'], 'txt-model': ['image'] } } };
const entries = [
  { id: 'vl-model', shortName: 'VL', supportsImages: true, format: 'openai-chat', contextWindow: 1000, maxTokens: 100 },
  { id: 'txt-model', shortName: 'TXT', supportsImages: false, format: 'openai-chat', contextWindow: 1000, maxTokens: 100 },
  { id: 'untouched', shortName: 'UNTOUCHED', supportsImages: true, format: 'openai-chat', contextWindow: 1000, maxTokens: 100 },
];
let lastStreamInput;
const runtime = {
  siteId: 'cn',
  site: { label: 'QwenWork', provider: 'qwenwork' },
  hasCatalogLoaded: () => true,
  hasCredential: async () => true,
  findModel: (id) => entries.find((e) => e.id === id),
  visibleModels: () => entries,
  allModels: () => entries,
  config: () => ({ generation: { contextWindowTier: 0, maxOutputTokens: 0 }, images: { pixelBudget: 1e6, maxImageBytes: 100000, maxTotalBytes: 1000000, maxImages: 4 }, timeouts: { headerMs: 1000, firstContentMs: 1000, idleMs: 1000 }, pacing: {} }),
  refreshCatalog: async () => {},
  recordPerf() {},
  openModelStream: async ({ input }) => { lastStreamInput = input; return { response: { ok: true, headers: new Headers({ 'content-type': 'text/event-stream' }), body: null }, requestId: 'r', events: (async function* () { yield { kind: 'text-delta', text: 'ok' }; yield { kind: 'finish', reason: { kind: 'stop' } }; })() }; },
};
const runtimes = new Map([['cn', runtime]]);
const reads = [];
const readsAttachments = [];
const attachments = {
  async readImageRequest(ref) { readsAttachments.push(ref.attachmentId); return { data: Buffer.from([1, 2, 3]), mimeType: 'image/png', width: 100, height: 100 }; },
  fileHostPath: () => undefined,
};
const adapter = new QwenWorkLlmAdapter({ runtimes, getAttachments: () => attachments, getFs: () => undefined });
m.withModelModalitiesAdapter(adapter, { runtimes, readConfig: () => (reads.push(1), current) });
const list = await adapter.listModels('qwenwork');
check('listModels reflects saved types', list.find((x) => x.id === 'vl-model').inputModalities.join(',') === 'text' && list.find((x) => x.id === 'txt-model').inputModalities.join(',') === 'image' && list.find((x) => x.id === 'untouched').inputModalities.join(',') === 'text,image');
const resolved = await adapter.resolveModel('qwenwork', 'vl-model');
check('resolveModel reflects overridden image off', resolved.inputModalities.join(',') === 'text');
const resolvedOn = await adapter.resolveModel('qwenwork', 'txt-model');
check('resolveModel reflects user-enabled image on non-VL', resolvedOn.inputModalities.join(',') === 'image');
const prepared = await adapter.prepareCall('qwenwork', 'txt-model');
check('prepareCall returns live resolved model and bound stream', prepared && prepared.model.inputModalities.includes('image') && typeof prepared.stream === 'function');
const imageBlock = { type: 'image', attachment: { attachmentId: 'sha256:1234567890abcdef', width: 100, height: 100 } };
const pricedOn = adapter.imageRequestPricing('qwenwork', 'txt-model');
const p = pricedOn.priceImages([imageBlock])[0];
check('pricing image on non-VL after override values image (nonzero visualTokens)', p && p.visualTokens === 85 && p.text === dshLlm.requestImageHandleText(imageBlock.attachment, { width: 100, height: 100 }, undefined));
const pOffloaded = pricedOn.priceImages([{ ...imageBlock, offloaded: true }])[0];
check('offloaded image keeps placeholder pricing with zero tokens', pOffloaded.visualTokens === 0 && pOffloaded.text === dshLlm.offloadedImageText(imageBlock.attachment, undefined));
const pricedOff = adapter.imageRequestPricing('qwenwork', 'vl-model');
const q = pricedOff.priceImages([imageBlock])[0];
check('pricing image off VL returns zero tokens and DSH text-only marker', q.visualTokens === 0 && q.text === dshLlm.textOnlyImageText(imageBlock.attachment), JSON.stringify(q));
const qOffloaded = pricedOff.priceImages([{ ...imageBlock, offloaded: true }])[0];
check('text-only override still gives offloaded blocks a recovery path (matches vendor)', qOffloaded.visualTokens === 0 && qOffloaded.text === dshLlm.offloadedImageText(imageBlock.attachment, undefined));
const pUntouched = adapter.imageRequestPricing('qwenwork', 'untouched').priceImages([imageBlock])[0];
check('pricing untouched VL still visual', pUntouched.visualTokens > 0);

async function consumeStream(s) { let chunks = 0; for await (const chunk of s) chunks++; return chunks; }
await consumeStream(prepared.stream({ provider: 'qwenwork', model: 'txt-model', messages: [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'sha256:1234567890abcdef', mediaType: 'image/png', bytes: 1, width: 100, height: 100 } }] }] }));
check('protocol receives image part for user-enabled non-VL', Array.isArray(lastStreamInput.messages[0].parts) && lastStreamInput.messages[0].parts.some((part) => part.type === 'image') && readsAttachments.length === 1);
lastStreamInput = undefined;
await consumeStream(adapter.stream({ provider: 'qwenwork', model: 'vl-model', messages: [{ role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'sha256:1234567890abcdef', mediaType: 'image/png', bytes: 1, width: 100, height: 100 } }] }] }));
check('protocol receives text placeholder without reading attachment for text-only', lastStreamInput.messages[0].parts.every((part) => part.type === 'text') && lastStreamInput.messages[0].parts[0].text.includes('image omitted') && readsAttachments.length === 1);
current = {};
check('removing overrides updates existing adapter live', (await adapter.resolveModel('qwenwork', 'vl-model')).inputModalities.join(',') === 'text,image' && adapter.imageRequestPricing('qwenwork', 'vl-model').priceImages([imageBlock])[0].visualTokens > 0);

// ——— HTTP routes and config editor concurrency ———
function makeRes() { return { statusCode: 0, headers: {}, body: '', writableEnded: false, on() {}, writeHead(code, headers) { this.statusCode = code; this.headers = headers; }, end(body) { this.body = body ?? ''; this.writableEnded = true; } }; }
function makeReq(method, url, body) {
  const listeners = {};
  return { method, url, on(name, fn) { (listeners[name] ||= []).push(fn); }, destroy() {}, async send() { for (const fn of listeners.data || []) fn(Buffer.from(body === undefined ? '' : JSON.stringify(body))); for (const fn of listeners.end || []) fn(); } };
}
let liveConfig = { other: 'keep', inputModalities: { intl: { 'txt-model': ['text'] } }, disabledModels: { cn: ['txt-model'] } };
const models = [{ id: 'vl-model', supportsImages: true }, { id: 'txt-model', supportsImages: false }, { id: 'untouched', supportsImages: true }];
let edits = 0;
const handler = routesMod.createModelInputRoutes({
  getConfig: () => liveConfig,
  getModels: (site) => models,
  saveConfig: async (change) => {
    edits++;
    // Simulate a concurrent writer between request snapshot and save: must be preserved by computing from current.
    liveConfig = { ...liveConfig, fingerprint: { appVersion: 'just-edited' } };
    const next = change(liveConfig);
    assert.ok(next && typeof next === 'object');
    liveConfig = next;
  },
});
async function call(method, url, body, peer = { principal: { kind: 'owner' } }) {
  const req = makeReq(method, url, body);
  const res = makeRes();
  // Start the handler first so body listeners are attached before data arrives.
  const handling = handler(req, res, peer);
  await req.send();
  const handled = await handling;
  const json = res.body ? JSON.parse(res.body) : null;
  return { handled, status: res.statusCode, json };
}
check('GET is not handled by other paths', (await handler(makeReq('GET', '/other', undefined), makeRes(), { principal: { kind: 'owner' } })) === false);
check('non-owner forbidden', (await call('GET', routesMod.MODEL_INPUTS_PATH, undefined, { principal: { kind: 'client' } })).status === 403);
check('invalid site rejected', (await call('GET', `${routesMod.MODEL_INPUTS_PATH}?site=fr`, undefined)).status === 400);
let r = await call('GET', `${routesMod.MODEL_INPUTS_PATH}?site=intl`);
check('GET returns saved overrides for site', r.status === 200 && r.json.inputModalities['txt-model'].join(',') === 'text' && !('vl-model' in r.json.inputModalities));
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', updates: [{ model: 'vl-model', inputModalities: ['text'] }, { model: 'txt-model', inputModalities: ['image'] }] });
check('batch save preserves concurrent unrelated field', r.status === 200 && liveConfig.fingerprint.appVersion === 'just-edited' && liveConfig.other === 'keep' && JSON.stringify(liveConfig.disabledModels) === '{"cn":["txt-model"]}');
check('batch response reflects both canonical values', r.json.inputModalities['vl-model'].join(',') === 'text' && r.json.inputModalities['txt-model'].join(',') === 'image');
const beforeBad = JSON.stringify(liveConfig);
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', updates: [{ model: 'untouched', inputModalities: ['text'] }, { model: 'txt-model', inputModalities: [] }] });
check('invalid batch rejected atomically without write', r.status === 400 && JSON.stringify(liveConfig) === beforeBad && edits === 1);
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', updates: [{ model: 'other', inputModalities: ['text'] }] });
check('unknown model rejected 404 without write', r.status === 404 && liveConfig === liveConfig && edits === 1);
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', updates: [{ model: 'untouched', inputModalities: ['text'] }, { model: 'untouched', inputModalities: ['image'] }] });
check('duplicate model in batch rejected', r.status === 400 && edits === 1);
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', model: 'vl-model', inputType: 'image', enabled: false });
check('toggling an already-off type is an idempotent no-op', r.status === 200 && liveConfig.inputModalities.cn['vl-model'].join(',') === 'text' && r.json.inputModalities['vl-model'].join(',') === 'text');
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', model: 'vl-model', inputType: 'image', enabled: false });
check('disabling an already-off type still succeeds without writing', r.status === 200 && edits === 1);
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', model: 'vl-model', inputType: 'text', enabled: false });
check('cannot turn off final remaining input type', r.status === 400 && r.json.error === 'keep-one-input-type' && edits === 1);
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', model: 'untouched', inputModalities: null });
check('explicit null clears override (inherits upstream)', r.status === 200 && !('untouched' in (liveConfig.inputModalities.cn ?? {})));
const beforeNoop = edits;
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', model: 'untouched', inputType: 'image', enabled: true });
check('toggling already-enabled inherited type writes nothing and freezes no override', r.status === 200 && !('untouched' in (liveConfig.inputModalities.cn ?? {})) && edits === beforeNoop && !('untouched' in r.json.overrides) && r.json.inputModalities['untouched'].join(',') === 'text,image');
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', model: 'untouched', inputModalities: ['text', 'image'] });
check('a choice equal to upstream stays inheritance, not a frozen override', r.status === 200 && !('untouched' in (liveConfig.inputModalities.cn ?? {})) && edits === beforeNoop);
r = await call('POST', routesMod.MODEL_INPUTS_PATH, { site: 'cn', model: 'untouched', inputModalities: ['text'] });
check('a real change is persisted and reported', r.status === 200 && liveConfig.inputModalities.cn.untouched.join(',') === 'text' && r.json.overrides.untouched.join(',') === 'text');
console.log(`MODEL-MODALITIES PASS（${checks} 项断言）`);
process.exit(0);
