// 用一个「每模型 4 次/60 秒」的假上游 + 虚拟时钟，验证：
//  A) 无节流时连续请求会很快撞 429（复现线上现象）
//  B) 16s 节流下同一模型的所有请求都不会撞 429（修复后的行为）
// 虚拟时钟让整个仿真瞬间跑完，不发真实网络请求。
import './_peer-resolve.mjs';
import assert from 'node:assert/strict';
import { repoBase as base } from './_paths.mjs';

// ——— 虚拟时钟：setTimeout 只推进虚拟时间，不真的等待 ———
const realNow = Date.now;
let vnow = 1_700_000_000_000;
Date.now = () => vnow;
let timerSeq = 0;
globalThis.setTimeout = (fn, ms = 0) => {
  vnow += Math.max(0, Number(ms) || 0);
  const id = ++timerSeq;
  queueMicrotask(() => {
    try {
      fn();
    } catch {
      /* 测试内定时器里抛错忽略 */
    }
  });
  return id;
};
globalThis.clearTimeout = () => {};

const { QwenWorkLlmAdapter } = await import(`${base}/vendor/dsh-qwenwork-connect/dist/host/index.js`);

const entry = {
  id: 'flash',
  shortName: 'Flash',
  format: 'openai-chat',
  contextWindow: 128_000,
  maxTokens: 1024,
  supportsImages: false,
};
const WINDOW_MS = 60_000;
const LIMIT = 4;
const rateBody = JSON.stringify({
  error: {
    code: 'quota_exceeded',
    details: { dimension: 'target', limit: LIMIT, resource: 'llm', scope: 'user' },
    message: 'llm requests_per_minute quota exceeded at user scope',
  },
});

function makeRuntime(pacing) {
  const window = [];
  return {
    siteId: 'cn',
    site: { label: 'QwenWork', provider: 'qwenwork' },
    hasCatalogLoaded: () => true,
    hasCredential: async () => true,
    findModel: (id) => (id === 'flash' ? entry : undefined),
    visibleModels: () => [entry],
    allModels: () => [entry],
    subtaskRoute: () => undefined,
    config: () => ({
      generation: { contextWindowTier: 0, maxOutputTokens: 0 },
      images: { pixelBudget: 1e6, maxImageBytes: 1e6, maxTotalBytes: 4e6, maxImages: 4 },
      timeouts: { headerMs: 1000, firstContentMs: 1000, idleMs: 1000 },
      pacing,
      retry: { maxDelayMs: 60_000 },
    }),
    refreshCatalog: async () => {},
    recordPerf() {},
    async openModelStream() {
      const t = Date.now();
      while (window.length > 0 && t - window[0] >= WINDOW_MS) window.shift();
      if (window.length >= LIMIT) {
        return {
          response: new Response(rateBody, { status: 429, headers: { 'content-type': 'application/json' } }),
          requestId: 'r-429',
          events: (async function* () {})(),
        };
      }
      window.push(t);
      return {
        response: new Response(null, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
        requestId: 'r-ok',
        events: (async function* () {
          yield { kind: 'text-delta', text: 'ok' };
          yield { kind: 'finish', reason: { kind: 'stop' } };
        })(),
      };
    },
  };
}

const userMsg = (text) => [{ role: 'user', content: [{ type: 'text', text }] }];

async function runBurst(count, pacing) {
  const runtime = makeRuntime(pacing);
  const adapter = new QwenWorkLlmAdapter({ runtimes: new Map([['cn', runtime]]) });
  let ok = 0;
  let limited = 0;
  for (let i = 0; i < count; i += 1) {
    try {
      for await (const _ of adapter.stream({ provider: 'qwenwork', model: 'flash', messages: userMsg(`m${i}`) })) {
        /* noop */
      }
      ok += 1;
    } catch (error) {
      if (error?.code === 'RATE_LIMIT') limited += 1;
      else throw error;
    }
  }
  return { ok, limited };
}

// A) 无节流：20 次连发，只有前 4 次能过
const burst = await runBurst(20, { enabled: false, minIntervalMs: 0, cooldownBufferMs: 0, targetIntervalsMs: {}, targetAliases: {} });
console.log(`  无节流：成功 ${burst.ok} / 限流 ${burst.limited}`);
assert.ok(burst.ok <= LIMIT && burst.limited >= 16, `无节流应当大面积 429，实际 ${JSON.stringify(burst)}`);

// B) 16s 节流：30 次请求全部通过（任意 60s 窗口最多 4 次）
const paced = await runBurst(30, {
  enabled: true,
  minIntervalMs: 16_000,
  cooldownBufferMs: 1_000,
  targetIntervalsMs: {},
  targetAliases: {},
});
console.log(`  16s 节流：成功 ${paced.ok} / 限流 ${paced.limited}`);
assert.equal(paced.ok, 30, `16s 节流下不应出现 429，实际 ${JSON.stringify(paced)}`);
assert.equal(paced.limited, 0);

Date.now = realNow;
console.log('PACING-QUOTA-SIM PASS');
