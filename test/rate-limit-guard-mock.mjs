// 429 / RATE_LIMIT 相关回归：
//  1) 插件与 vendor 的节流默认值都是 16s（4 次/分钟配额的安全间隔），显式 0 可关闭
//  2) 429 的 details.limit 会换算成 ≥16s 的 providerRetryAfterMs（不再沿用 10~14s）
//  3) 重试策略 maxRetries 收敛到 3（5 次重试本身就会超过 4 次/分钟额度）
//  4) RequestPacer 真的会把两次请求隔开
//  5) RATE_LIMIT 在有备选账号时冷却当前账号，单账号时不冷却（避免 MISSING_CREDENTIAL）
import './_peer-resolve.mjs';
import assert from 'node:assert/strict';
import { repoBase as base } from './_paths.mjs';

const { Config, PACING_DEFAULTS } = await import(`${base}/src/config.js`);
const { readPluginConfig, QwenWorkLlmAdapter } = await import(
  `${base}/vendor/dsh-qwenwork-connect/dist/host/index.js`
);
const { withQuotaGuardAdapter, isRateLimitFailure, isQuotaFailure } = await import(`${base}/src/quota-guard.js`);
const { LlmError } = await import('@deepseek-ai/dsh-llm');

let checks = 0;
function check(name, cond, extra = '') {
  if (cond) checks += 1;
  else console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
  assert.ok(cond, name + (extra ? ' ' + extra : ''));
}

// ——— 1) 默认节流值 ———
check('插件 Config 默认 16s 节流', Config({}).pacing.get().minIntervalMs === 16_000);
check('PACING_DEFAULTS 16s / 1s buffer', PACING_DEFAULTS.minIntervalMs === 16_000 && PACING_DEFAULTS.cooldownBufferMs === 1_000);
check('显式 0 仍可关闭节流', Config({ pacing: { minIntervalMs: 0 } }).pacing.get().minIntervalMs === 0);
check('vendor readPluginConfig 默认 16s', readPluginConfig({}).pacing.minIntervalMs === 16_000);
check('vendor readPluginConfig 尊重显式 0', readPluginConfig({ pacing: { minIntervalMs: 0 } }).pacing.minIntervalMs === 0);

// ——— 公共：最小 runtime ———
const entry = {
  id: 'flash',
  shortName: 'Flash',
  format: 'openai-chat',
  contextWindow: 128_000,
  maxTokens: 1024,
  supportsImages: false,
};
const generation = { contextWindowTier: 0, maxOutputTokens: 0 };
const images = { pixelBudget: 1e6, maxImageBytes: 1e6, maxTotalBytes: 4e6, maxImages: 4 };
const timeouts = { headerMs: 1000, firstContentMs: 1000, idleMs: 1000 };

function makeRuntime(openModelStream, pacing) {
  return {
    siteId: 'cn',
    site: { label: 'QwenWork', provider: 'qwenwork' },
    hasCatalogLoaded: () => true,
    hasCredential: async () => true,
    findModel: (id) => (id === 'flash' ? entry : undefined),
    visibleModels: () => [entry],
    allModels: () => [entry],
    subtaskRoute: () => undefined,
    config: () => ({ generation, images, timeouts, pacing, retry: { maxDelayMs: 60_000 } }),
    refreshCatalog: async () => {},
    recordPerf() {},
    openModelStream,
  };
}

async function consume(stream) {
  let n = 0;
  for await (const _ of stream) n += 1;
  return n;
}

const userMsg = (text) => [{ role: 'user', content: [{ type: 'text', text }] }];

const okStream = async () => ({
  response: new Response(null, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
  requestId: 'r-ok',
  events: (async function* () {
    yield { kind: 'text-delta', text: 'ok' };
    yield { kind: 'finish', reason: { kind: 'stop' } };
  })(),
});

function makeAdapter(runtime) {
  return new QwenWorkLlmAdapter({
    runtimes: new Map([['cn', runtime]]),
    getAttachments: () => undefined,
    getFs: () => undefined,
  });
}

// ——— 2) 429 details.limit → ≥16s retry-after ———
const rateLimitBody = JSON.stringify({
  error: {
    code: 'quota_exceeded',
    details: { dimension: 'target', limit: 4, resource: 'llm', scope: 'user', used: 4 },
    message: 'llm requests_per_minute quota exceeded at user scope',
  },
});
let capturedRetryAfter = null;
const rateRuntime = makeRuntime(
  async () => ({
    response: new Response(rateLimitBody, {
      status: 429,
      headers: { 'content-type': 'application/json' },
    }),
    requestId: 'r-429',
    events: (async function* () {})(),
  }),
  { enabled: false },
);
const rateAdapter = makeAdapter(rateRuntime);
let thrown429 = null;
try {
  await consume(rateAdapter.stream({ provider: 'qwenwork', model: 'flash', messages: userMsg('hi') }));
} catch (error) {
  thrown429 = error;
}
check('429 被归类为 RATE_LIMIT', thrown429 instanceof LlmError && thrown429.code === 'RATE_LIMIT', String(thrown429 && thrown429.code));
check('429 保留 status=429', thrown429?.failure?.status === 429);
capturedRetryAfter = thrown429?.failure?.providerRetryAfterMs;
check('details.limit=4 换算成 16000ms', capturedRetryAfter === 16_000, String(capturedRetryAfter));

// 上游 Retry-After 更长时取更大值
const slowRuntime = makeRuntime(
  async () => ({
    response: new Response(rateLimitBody, {
      status: 429,
      headers: { 'content-type': 'application/json', 'retry-after': '30' },
    }),
    requestId: 'r-429b',
    events: (async function* () {})(),
  }),
  { enabled: false },
);
let slowThrown = null;
try {
  await consume(makeAdapter(slowRuntime).stream({ provider: 'qwenwork', model: 'flash', messages: userMsg('hi') }));
} catch (error) {
  slowThrown = error;
}
check('Retry-After=30s 时取 30000ms', slowThrown?.failure?.providerRetryAfterMs === 30_000, String(slowThrown?.failure?.providerRetryAfterMs));

// ——— 3) 重试策略 maxRetries=3 ———
const policyRuntime = makeRuntime(okStream, { enabled: false });
const policy = makeAdapter(policyRuntime).providerRetryPolicy('qwenwork');
check('providerRetryPolicy maxRetries=3', policy.mode === 'normal' && policy.maxRetries === 3, JSON.stringify(policy));

// ——— 4) RequestPacer 真的会隔开请求 ———
const pacedRuntime = makeRuntime(okStream, {
  enabled: true,
  minIntervalMs: 80,
  cooldownBufferMs: 0,
  targetIntervalsMs: {},
  targetAliases: {},
});
const pacedAdapter = makeAdapter(pacedRuntime);
const firstStart = Date.now();
await consume(pacedAdapter.stream({ provider: 'qwenwork', model: 'flash', messages: userMsg('a') }));
const firstMs = Date.now() - firstStart;
const secondStart = Date.now();
await consume(pacedAdapter.stream({ provider: 'qwenwork', model: 'flash', messages: userMsg('b') }));
const secondMs = Date.now() - secondStart;
check('首次请求不额外等待', firstMs < 60, String(firstMs));
check('同桶第二次请求被节流到 ≥60ms', secondMs >= 60, String(secondMs));

// ——— 5) quota-guard：RATE_LIMIT 的换号决策 ———
function makeGuardedAdapter({ alternate, failCode = 'RATE_LIMIT', failStatus = 429 }) {
  const marks = [];
  const pool = {
    store: { read: async () => 'cred' },
    readRequestCredential: async () => ({ credential: 'cred', accountId: 'acc-a' }),
    currentRequestAccountId: () => 'acc-a',
    markRequestFailure: (...args) => marks.push(args),
    hasUsableAlternate: () => alternate,
  };
  const adapter = {
    async *streamWithContext() {
      await pool.store.read('cn');
      throw new LlmError('rate limited', failCode, { status: failStatus });
    },
  };
  withQuotaGuardAdapter(adapter, { accountPool: pool, logger: { warn() {} } });
  return { adapter, marks };
}

async function drain(adapter) {
  let thrown = null;
  try {
    for await (const _ of adapter.streamWithContext({ provider: 'qwenwork' }, { runtime: { siteId: 'cn' } })) {
      /* noop */
    }
  } catch (error) {
    thrown = error;
  }
  return thrown;
}

const withAlt = makeGuardedAdapter({ alternate: true });
const errAlt = await drain(withAlt.adapter);
check('RATE_LIMIT 有备选账号 → 冷却当前账号', withAlt.marks.length === 1 && withAlt.marks[0][2] === 'rate-limit', JSON.stringify(withAlt.marks));
check('RATE_LIMIT 原错误原样抛出', errAlt?.code === 'RATE_LIMIT');

const noAlt = makeGuardedAdapter({ alternate: false });
const errNoAlt = await drain(noAlt.adapter);
check('单账号 RATE_LIMIT 不冷却（避免拿不到凭据）', noAlt.marks.length === 0, JSON.stringify(noAlt.marks));
check('单账号 RATE_LIMIT 仍原样抛错', errNoAlt?.code === 'RATE_LIMIT');

const quotaNoAlt = makeGuardedAdapter({ alternate: false, failCode: 'QUOTA', failStatus: 402 });
await drain(quotaNoAlt.adapter);
check('QUOTA 仍无条件冷却（回归）', quotaNoAlt.marks.length === 1 && quotaNoAlt.marks[0][2] === 'quota');

check('isRateLimitFailure 识别 429', isRateLimitFailure({ code: 'RATE_LIMIT' }) && isRateLimitFailure({ status: 429 }));
check('isQuotaFailure 不把 429 当额度不足', isQuotaFailure({ code: 'RATE_LIMIT', status: 429 }) === false);

console.log(`RATE-LIMIT-GUARD PASS（${checks} 项断言）`);
