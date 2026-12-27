// src/protocol/auth/credentials.ts
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// src/shared/sites.ts
var SITE_CN = "cn";
var SITE_INTL = "intl";
var SITE_IDS = [SITE_CN, SITE_INTL];
var DEFAULT_CONTEXT_WINDOW = 1e6;
var DEFAULT_MAX_OUTPUT_TOKENS = 131072;
var HARD_MAX_OUTPUT_TOKENS = 393216;
var appVersion = "2.8.0";
var appBuild = "26121801";
var appDefaults = {
  appVersion,
  appBuild,
  appReleaseVersion: `${appVersion}-${appBuild}`,
  appMode: "general"
};
var SITES = Object.freeze({
  [SITE_CN]: Object.freeze({
    id: SITE_CN,
    label: "QwenWork",
    provider: "qwenwork",
    gateway: "https://gateway.qwenwork.cn",
    clientId: "e883ade2-e6e3-4d6d-adf7-f92ceff5fdcb",
    redirectUri: "qwenwork-cn://",
    ...appDefaults,
    credentialFile: "qwenwork-desktop.json",
    envCredentialFile: "QWENWORK_CREDENTIAL_FILE"
  }),
  [SITE_INTL]: Object.freeze({
    id: SITE_INTL,
    label: "QwenWork Global",
    provider: "qwenwork-intl",
    gateway: "https://gateway.qwenwork.ai",
    clientId: "cc65e5fc-05bd-4f5d-a4e8-0df19aa3d75a",
    redirectUri: "qwenwork://",
    ...appDefaults,
    credentialFile: "qwenwork-global.json",
    envCredentialFile: "QWENWORK_INTL_CREDENTIAL_FILE"
  })
});
var SITE_ALIASES = Object.freeze({
  cn: SITE_CN,
  china: SITE_CN,
  qwenwork: SITE_CN,
  "qwenwork-cn": SITE_CN,
  intl: SITE_INTL,
  global: SITE_INTL,
  ai: SITE_INTL,
  international: SITE_INTL,
  "qwenwork-intl": SITE_INTL,
  "qwenwork-global": SITE_INTL
});
function parseSiteId(value) {
  if (typeof value !== "string") return void 0;
  const raw = value.trim().toLowerCase();
  return Object.hasOwn(SITE_ALIASES, raw) ? SITE_ALIASES[raw] : void 0;
}
function normalizeSiteId(value, fallback = SITE_CN) {
  return parseSiteId(value) ?? fallback;
}
function siteOf(siteId) {
  return SITES[siteId];
}
function siteIdOfProvider(provider) {
  if (typeof provider !== "string") return void 0;
  return SITE_IDS.find((id) => SITES[id].provider === provider);
}

// src/protocol/errors.ts
var QwenErrorCode = Object.freeze({
  CREDENTIALS_MISSING: "CREDENTIALS_MISSING",
  TOKEN_EXPIRED_NO_REFRESH: "TOKEN_EXPIRED_NO_REFRESH",
  REFRESH_REJECTED: "REFRESH_REJECTED",
  REFRESH_NETWORK: "REFRESH_NETWORK",
  MAAS_MINT_FAILED: "MAAS_MINT_FAILED",
  MAAS_EXCHANGE_FAILED: "MAAS_EXCHANGE_FAILED",
  PAT_INVALID: "PAT_INVALID",
  API_UNAUTHORIZED: "API_UNAUTHORIZED",
  API_ERROR: "API_ERROR",
  CATALOG_SCHEMA_INVALID: "CATALOG_SCHEMA_INVALID",
  SCHEMA_INVALID: "SCHEMA_INVALID",
  TLS_CERTIFICATE: "TLS_CERTIFICATE",
  SSE_OVERFLOW: "SSE_OVERFLOW",
  LOGIN_TIMEOUT: "LOGIN_TIMEOUT"
});
var QwenError = class extends Error {
  code;
  status;
  retryable;
  recovery;
  constructor(code, message, options = {}) {
    super(message, options.cause !== void 0 ? { cause: options.cause } : void 0);
    this.name = "QwenError";
    this.code = code;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
    this.recovery = options.recovery ?? defaultRecovery(code);
  }
  toJSON() {
    return {
      code: this.code,
      message: this.message,
      recovery: this.recovery,
      retryable: this.retryable
    };
  }
};
function defaultRecovery(code) {
  switch (code) {
    case QwenErrorCode.CREDENTIALS_MISSING:
      return "\u8BF7\u5728 DSH\u300C\u8BBE\u7F6E \u2192 \u5343\u95EE\u529E\u516C\u300D\u4E2D\u70B9\u51FB\u767B\u5F55\uFF0C\u6216\u4F7F\u7528 PAT / CLI \u767B\u5F55\u3002";
    case QwenErrorCode.TOKEN_EXPIRED_NO_REFRESH:
    case QwenErrorCode.REFRESH_REJECTED:
    case QwenErrorCode.API_UNAUTHORIZED:
      return "\u767B\u5F55\u6001\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u3002";
    case QwenErrorCode.REFRESH_NETWORK:
      return "\u8BF7\u68C0\u67E5\u7F51\u7EDC\u8FDE\u63A5\u6216\u4EE3\u7406\u8BBE\u7F6E\u540E\u91CD\u8BD5\u3002";
    case QwenErrorCode.MAAS_MINT_FAILED:
      return "\u65E0\u6CD5\u4ECE /api/desktop-sessions \u7B7E\u53D1 MaaS \u4F1A\u8BDD\u4EE4\u724C\uFF0C\u8BF7\u786E\u8BA4\u8D26\u53F7\u6743\u9650\u4E0E\u7F51\u7EDC\u8FDE\u901A\u6027\u3002";
    case QwenErrorCode.MAAS_EXCHANGE_FAILED:
      return "MaaS \u4F1A\u8BDD\u4EE4\u724C\u7EED\u7B7E\u5931\u8D25\uFF0C\u7CFB\u7EDF\u5C06\u5728\u4E0B\u6B21\u8BF7\u6C42\u65F6\u91CD\u65B0\u7B7E\u53D1\u3002";
    case QwenErrorCode.PAT_INVALID:
      return "Personal Access Token \u65E0\u6548\u6216\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210\u540E\u518D\u8BD5\u3002";
    case QwenErrorCode.CATALOG_SCHEMA_INVALID:
      return "\u6A21\u578B\u76EE\u5F55\u54CD\u5E94\u4E0D\u7B26\u5408 chat-modes-v2 \u5951\u7EA6\uFF0C\u8BF7\u68C0\u67E5\u7F51\u5173\u7248\u672C\u6216\u7F51\u7EDC\u4EE3\u7406\u3002";
    case QwenErrorCode.TLS_CERTIFICATE:
      return "\u8BF7\u914D\u7F6E vpc.caCertPath \u6307\u5B9A\u4F01\u4E1A\u6839\u8BC1\u4E66\uFF0C\u6216\u5728\u53D7\u63A7\u5185\u7F51\u663E\u5F0F\u5F00\u542F vpc.insecureTls\u3002";
    case QwenErrorCode.SSE_OVERFLOW:
      return "\u4E0A\u6E38\u5355\u4E2A SSE \u4E8B\u4EF6\u8D85\u8FC7 8 MiB \u4E0A\u9650\uFF0C\u8BF7\u51CF\u5C11\u5355\u6B21\u56FE\u7247\u4F53\u79EF\u6216\u62C6\u5206\u8BF7\u6C42\u3002";
    case QwenErrorCode.LOGIN_TIMEOUT:
      return "\u6D4F\u89C8\u5668\u6388\u6743\u5DF2\u8D85\u65F6\uFF0C\u8BF7\u91CD\u65B0\u53D1\u8D77\u767B\u5F55\u3002";
    default:
      return "\u8BF7\u7A0D\u540E\u91CD\u8BD5\uFF1B\u82E5\u6301\u7EED\u51FA\u73B0\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u6216\u91CD\u65B0\u767B\u5F55\u3002";
  }
}
function isQwenError(error) {
  return error instanceof QwenError;
}
function isAuthQwenError(error) {
  if (!isQwenError(error)) return false;
  return error.code === QwenErrorCode.CREDENTIALS_MISSING || error.code === QwenErrorCode.TOKEN_EXPIRED_NO_REFRESH || error.code === QwenErrorCode.REFRESH_REJECTED || error.code === QwenErrorCode.API_UNAUTHORIZED;
}
var TLS_ERROR_CODES = /* @__PURE__ */ new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "ERR_TLS_CERT_ALTNAME_INVALID"
]);
function isTlsCertError(error) {
  let current = error;
  for (let depth = 0; depth < 6 && current !== void 0 && current !== null; depth += 1) {
    if (typeof current === "object") {
      const rec = current;
      if (typeof rec.code === "string" && TLS_ERROR_CODES.has(rec.code)) return true;
      current = rec.cause;
    } else {
      break;
    }
  }
  return false;
}
function formatErrorChain(input, maxDepth = 6) {
  if (typeof input === "string") return input;
  if (!(input instanceof Error)) return String(input ?? "");
  const parts = [];
  let current = input;
  for (let depth = 0; depth < maxDepth && current !== void 0 && current !== null; depth += 1) {
    if (current instanceof Error) {
      const label = current.message || current.name;
      if (label !== "" && parts[parts.length - 1] !== label) {
        parts.push(label);
      }
      if (current instanceof AggregateError && current.errors.length > 0) {
        const inner = current.errors.map((item) => formatErrorChain(item, maxDepth - depth - 1)).filter(Boolean);
        if (inner.length > 0) {
          parts.push(`[${inner.join("; ")}]`);
        }
        break;
      }
      current = current.cause;
    } else {
      const text = String(current);
      if (text !== "" && parts[parts.length - 1] !== text) {
        parts.push(text);
      }
      break;
    }
  }
  return parts.join(": ");
}
function redactSecrets(input, maxLength) {
  const raw = formatErrorChain(input);
  let clean = raw.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1<REDACTED>").replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "<REDACTED_JWT>").replace(
    /("(?:access_token|refresh_token|device_token|personal_token|token|api_key|apiKey|authorization|x-api-key)"\s*:\s*")[^"]*"/gi,
    '$1<REDACTED>"'
  ).replace(
    /([?&](?:access_token|refresh_token|personal_token|token|verifier|nonce|api_key)=)[^&\s]+/gi,
    "$1<REDACTED>"
  ).replace(/\b(sk-[A-Za-z0-9_-]{12,})\b/g, "<REDACTED_KEY>");
  if (typeof maxLength === "number" && maxLength > 0 && clean.length > maxLength) {
    clean = `${clean.slice(0, maxLength)}\u2026`;
  }
  return clean;
}
function parseRetryAfterHeader(value) {
  if (value === null || value.trim() === "") return void 0;
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const sec = Number(trimmed);
    const ms = Number.isFinite(sec) ? Math.round(sec * 1e3) : 0;
    return ms > 0 ? ms : void 0;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const deltaMs = dateMs - Date.now();
    return deltaMs > 0 ? deltaMs : void 0;
  }
  return void 0;
}
function parseUpstreamErrorText(text) {
  const trimmed = text.trim();
  if (trimmed === "") {
    return { message: "\u4E0A\u6E38\u8FD4\u56DE\u4E86\u7A7A\u9519\u8BEF\u54CD\u5E94" };
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      const rec = parsed;
      const nested = typeof rec.error === "object" && rec.error !== null && !Array.isArray(rec.error) ? rec.error : rec;
      const message = typeof nested.message === "string" && nested.message.trim() || typeof rec.message === "string" && rec.message.trim() || redactSecrets(trimmed, 300);
      const code = typeof nested.code === "string" && nested.code !== "" ? nested.code : typeof nested.status === "string" && nested.status !== "" ? nested.status : typeof rec.code === "string" && rec.code !== "" ? rec.code : void 0;
      const type = typeof nested.type === "string" && nested.type !== "" ? nested.type : typeof rec.type === "string" && rec.type !== "" ? rec.type : void 0;
      const status = typeof nested.code === "number" && Number.isInteger(nested.code) && nested.code >= 400 ? nested.code : void 0;
      const details = nested.details ?? rec.details;
      const retryLimit = details !== null && typeof details === "object" && Number.isFinite(details.limit) && details.limit > 0 ? details.limit : void 0;
      return {
        ...status !== void 0 ? { status } : {},
        ...code !== void 0 ? { code } : {},
        ...type !== void 0 ? { type } : {},
        ...retryLimit !== void 0 ? { retryLimit } : {},
        message: redactSecrets(message, 400)
      };
    }
  } catch {
  }
  return { message: redactSecrets(trimmed, 400) };
}
var AUTH_PATTERN = /authentication_error|permission_error|unauthorized|invalid_api_key|unauthenticated|permission_denied/;
var RATE_LIMIT_PATTERN = /requests_per_minute|requests_per_second|tokens_per_minute|tokens_per_second|per_minute|per_second|\brpm\b|\brps\b|\btpm\b|rpm_limit_exceeded|tpm_limit_exceeded|concurrent_limit_exceeded|rate_limit|too_many_requests|速率|每分钟|频繁/;
var QUOTA_PATTERN = /insufficient_quota|insufficient_balance|balance_insufficient|billing_error|monthly_limit_exceeded|credit.*exhaust|quota.*exhaust|please recharge|额度不足|余额不足|点数不足/;
var CONTENT_REFUSED_PATTERN = /content_filter|content_policy|prohibited_content|safety_violation|data_inspection_failed|inappropriate content/;
var OVERLOADED_PATTERN = /overloaded_error|overloaded|capacity|busy|unavailable|deadline_exceeded|服务繁忙/;
var CONTEXT_OVERFLOW_PATTERN = /context_length_exceeded|prompt is too long|maximum context length|too many tokens|input length.*exceed|request entity too large|payload too large/;
// 429 的 details.limit 是「每分钟允许的请求数」。按它换算最小重试间隔，
// 避免沿用上游 10~14s 的 Retry-After 立刻重试、把配额窗口一直打满。
function quotaRetryAfterMs(failure) {
  const headerMs = typeof failure.retryAfterMs === "number" && Number.isFinite(failure.retryAfterMs) && failure.retryAfterMs > 0 ? failure.retryAfterMs : 0;
  const limit = typeof failure.retryLimit === "number" && Number.isFinite(failure.retryLimit) && failure.retryLimit > 0 ? failure.retryLimit : 0;
  if (limit === 0) return headerMs > 0 ? headerMs : void 0;
  return Math.max(headerMs, Math.ceil(6e4 / limit) + 1e3);
}
function classifyUpstreamFailure(failure, opts = {}) {
  const status = failure.status;
  const combined = `${failure.type ?? ""} ${failure.code ?? ""} ${failure.message}`.toLowerCase();
  if (status === 401 || status === 403 || AUTH_PATTERN.test(combined)) {
    return { llmCode: "AUTH", message: failure.message, status };
  }
  if (status !== 402 && RATE_LIMIT_PATTERN.test(combined)) {
    return {
      llmCode: "RATE_LIMIT",
      message: failure.message,
      status,
      retryAfterMs: quotaRetryAfterMs(failure)
    };
  }
  if (status === 402 || QUOTA_PATTERN.test(combined)) {
    return { llmCode: "QUOTA", message: failure.message, status };
  }
  if (status === 429 || /\bresource_exhausted\b/.test(combined)) {
    return {
      llmCode: "RATE_LIMIT",
      message: failure.message,
      status,
      retryAfterMs: quotaRetryAfterMs(failure)
    };
  }
  if (status === 529 || status === 503 || OVERLOADED_PATTERN.test(combined)) {
    return {
      llmCode: "SERVER",
      message: failure.message,
      status,
      retryAfterMs: failure.retryAfterMs
    };
  }
  if (status === 413 || CONTEXT_OVERFLOW_PATTERN.test(combined)) {
    return { llmCode: "CONTEXT_WINDOW_EXCEEDED", message: failure.message, status };
  }
  if (CONTENT_REFUSED_PATTERN.test(combined)) {
    return { llmCode: "CONTENT_REFUSED", message: failure.message, status };
  }
  if (status !== void 0 && status >= 400 && status < 500 || /\binvalid_argument\b/.test(combined)) {
    return { llmCode: "INVALID_REQUEST", message: failure.message, status };
  }
  if (opts.afterOutput) {
    return {
      llmCode: "STREAM_CLOSED",
      message: failure.message,
      status,
      retryAfterMs: failure.retryAfterMs
    };
  }
  return {
    llmCode: "SERVER",
    message: failure.message,
    status,
    retryAfterMs: failure.retryAfterMs
  };
}

// src/protocol/request-timeout.ts
async function withRequestTimeout({ label, timeoutMs, signal }, run) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException(`${label} timeout after ${timeoutMs}ms`, "TimeoutError")),
    timeoutMs
  );
  try {
    return await run(signal ? AbortSignal.any([signal, controller.signal]) : controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

// src/protocol/http.ts
var DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
async function readResponseText(response, options = {}) {
  const { body } = response;
  if (!body) return "";
  const { signal, timeoutMs } = options;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  if (typeof timeoutMs === "number" && timeoutMs > 0) {
    return withRequestTimeout(
      { label: "response body", signal, timeoutMs },
      (deadline) => readBody(body, maxBytes, deadline)
    );
  }
  return readBody(body, maxBytes, signal);
}
async function readBody(body, maxBytes, signal) {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let total = 0;
  let out = "";
  const onAbort = () => {
    void reader.cancel(signal?.reason).catch(() => void 0);
  };
  if (signal?.aborted) {
    onAbort();
  } else {
    signal?.addEventListener("abort", onAbort, { once: true });
  }
  try {
    while (true) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      if (value !== void 0) {
        total += value.byteLength;
        if (total > maxBytes) {
          const error = new QwenError(
            QwenErrorCode.API_ERROR,
            `\u54CD\u5E94\u4F53\u8D85\u8FC7 ${maxBytes} \u5B57\u8282\u4E0A\u9650\uFF0C\u5DF2\u4E2D\u6B62\u8BFB\u53D6\u3002`
          );
          void reader.cancel(error).catch(() => void 0);
          throw error;
        }
        out += decoder.decode(value, { stream: true });
      }
    }
    out += decoder.decode();
    return out;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function asNonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}
function asFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function parsePositiveSeconds(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return null;
}
function numericTimestampMs(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? value : value * 1e3;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        return num > 1e12 ? num : num * 1e3;
      }
    }
  }
  return null;
}
function normalizeTimestampIso(value) {
  const ms = numericTimestampMs(value);
  if (ms !== null) return new Date(ms).toISOString();
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}
function futureIsoOrNull(iso, now = Date.now()) {
  if (iso === null) return null;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) && ts > now ? iso : null;
}
function resolveTokenExpiries(sources, jwtExp, now = Date.now()) {
  const pick = (...keys) => {
    for (const src of sources) {
      for (const key of keys) {
        if (src[key] !== void 0 && src[key] !== null) return src[key];
      }
    }
    return void 0;
  };
  const explicitExpiresAt = normalizeTimestampIso(pick("expires_at", "expiresAt"));
  const expiresInSec = parsePositiveSeconds(pick("expires_in", "expiresIn"));
  const relativeExpiresAt = expiresInSec !== null ? new Date(now + expiresInSec * 1e3).toISOString() : null;
  const jwtExpiresAt = normalizeTimestampIso(jwtExp);
  const expiresAt = futureIsoOrNull(explicitExpiresAt, now) ?? futureIsoOrNull(relativeExpiresAt, now) ?? futureIsoOrNull(jwtExpiresAt, now);
  const explicitRefreshAt = normalizeTimestampIso(
    pick("refresh_token_expires_at", "refreshTokenExpiresAt")
  );
  const refreshInSec = parsePositiveSeconds(
    pick("refresh_token_expires_in", "refreshTokenExpiresIn")
  );
  const relativeRefreshAt = refreshInSec !== null ? new Date(now + refreshInSec * 1e3).toISOString() : null;
  const refreshTokenExpiresAt = futureIsoOrNull(explicitRefreshAt, now) ?? futureIsoOrNull(relativeRefreshAt, now);
  return { expiresAt, refreshTokenExpiresAt };
}
function unwrapAdapterData(payload, operation) {
  if (!isRecord(payload)) {
    throw new QwenError(QwenErrorCode.API_ERROR, `${operation}: \u54CD\u5E94\u4E0D\u662F JSON \u5BF9\u8C61\u3002`);
  }
  if (typeof payload.code === "string" && payload.code !== "ok") {
    const msg = asNonEmptyString(payload.message) ?? payload.code;
    throw new QwenError(
      QwenErrorCode.API_ERROR,
      `${operation} \u8FD4\u56DE\u9519\u8BEF\u72B6\u6001 ${payload.code}: ${redactSecrets(msg, 200)}`
    );
  }
  if (isRecord(payload.data)) {
    return payload.data;
  }
  return payload;
}
function pickRequestId(headers) {
  for (const name2 of [
    "x-mm-trace-id",
    "x-request-id",
    "x-qoder-request-id",
    "request-id",
    "x-trace-id"
  ]) {
    const value = headers.get(name2);
    if (value !== null && value.trim() !== "") return value.trim();
  }
  return void 0;
}

// src/protocol/auth/credentials.ts
var CREDENTIAL_SCHEMA_VERSION = 3;
var DEFAULT_MIN_REFRESH_SKEW_MS = 6e4;
var MAX_PROACTIVE_REFRESH_SKEW_MS = 48 * 60 * 60 * 1e3;
var PROACTIVE_REFRESH_FRACTION = 0.3;
function resolveSiteCredentialPath(siteId, explicit, env = process.env, homeDir = os.homedir()) {
  if (typeof explicit === "string" && explicit !== "") return explicit;
  const site = siteOf(siteId);
  const fromEnv = env[site.envCredentialFile];
  if (typeof fromEnv === "string" && fromEnv.trim() !== "") return fromEnv.trim();
  return path.join(homeDir, ".dsh", site.credentialFile);
}
async function writeFileAtomic(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  try {
    await fs.writeFile(tmpPath, content, { mode: 384 });
    await fs.rename(tmpPath, filePath);
  } catch (error) {
    await fs.unlink(tmpPath).catch(() => void 0);
    throw error;
  }
}
async function getOrCreateMachineId(filePath = path.join(os.homedir(), ".dsh", "qwenwork-machine-id")) {
  try {
    const existing = (await fs.readFile(filePath, "utf8")).trim();
    if (existing.length > 0) return existing;
  } catch (error) {
    if (!isEnoent(error)) throw error;
  }
  const id = crypto.randomUUID();
  await writeFileAtomic(filePath, id);
  return id;
}
function decodeJwtPayload(token) {
  if (typeof token !== "string" || token === "") return null;
  const parts = token.split(".");
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const json = Buffer.from(parts[1], "base64url").toString("utf8");
    const parsed = JSON.parse(json);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function resolveGatewayOrigin(credential, siteId) {
  if (typeof credential.gatewayOrigin === "string" && credential.gatewayOrigin.trim() !== "") {
    return credential.gatewayOrigin.trim().replace(/\/+$/, "");
  }
  const claims = decodeJwtPayload(credential.token);
  const iss = asNonEmptyString(claims?.iss);
  if (iss !== null) {
    try {
      const parsed = new URL(iss);
      if (parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
    }
  }
  return siteOf(siteId).gateway;
}
function deriveIdentityScopeKey(credential, gatewayOrigin) {
  return `v2:${JSON.stringify([
    gatewayOrigin,
    credential.accountTarget,
    credential.user.id ?? "",
    credential.user.organizationId ?? ""
  ])}`;
}
function isTokenExpired(credential, skewMs = DEFAULT_MIN_REFRESH_SKEW_MS, now = Date.now()) {
  if (!credential.expiresAt) return false;
  const ts = Date.parse(credential.expiresAt);
  if (Number.isNaN(ts)) return false;
  return ts - skewMs <= now;
}
function computeRefreshSkewMs(credential, minSkewMs = DEFAULT_MIN_REFRESH_SKEW_MS) {
  const claims = typeof credential.token === "string" ? decodeJwtPayload(credential.token) : null;
  const iatMs = numericTimestampMs(claims?.iat);
  const expMs = numericTimestampMs(claims?.exp) ?? (credential.expiresAt ? Date.parse(credential.expiresAt) : Number.NaN);
  if (iatMs === null || !Number.isFinite(expMs) || expMs <= iatMs) {
    return minSkewMs;
  }
  const lifetimeMs = expMs - iatMs;
  const proactiveMs = Math.floor(lifetimeMs * PROACTIVE_REFRESH_FRACTION);
  return Math.max(minSkewMs, Math.min(MAX_PROACTIVE_REFRESH_SKEW_MS, proactiveMs));
}
function normalizeCredential(raw, siteId) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new QwenError(QwenErrorCode.SCHEMA_INVALID, "\u51ED\u636E\u5185\u5BB9\u4E0D\u662F\u5408\u6CD5\u5BF9\u8C61\u3002");
  }
  const rec = raw;
  const token = asNonEmptyString(rec.token);
  if (token === null) {
    throw new QwenError(QwenErrorCode.SCHEMA_INVALID, "\u51ED\u636E\u7F3A\u5C11 token \u5B57\u6BB5\u3002");
  }
  const refreshToken = typeof rec.refreshToken === "string" ? rec.refreshToken : "";
  const claims = decodeJwtPayload(token) ?? {};
  const rawUser = typeof rec.user === "object" && rec.user !== null && !Array.isArray(rec.user) ? rec.user : {};
  const organizationId = asNonEmptyString(rawUser.organizationId) ?? asNonEmptyString(rawUser.organization_id) ?? asNonEmptyString(claims.biz_org_id) ?? asNonEmptyString(claims.org_id) ?? null;
  const teamId = asNonEmptyString(rawUser.teamId) ?? asNonEmptyString(rawUser.team_id) ?? asNonEmptyString(claims.team_id) ?? null;
  const explicitTarget = rec.accountTarget === "biz" || rec.accountTarget === "c" ? rec.accountTarget : void 0;
  const accountTarget = explicitTarget ?? (organizationId !== null || teamId !== null ? "biz" : "c");
  const rawMethod = rec.loginMethod;
  const loginMethod = rawMethod === "pat" || rawMethod === "identity-switch" ? rawMethod : "device-flow";
  const gatewayOrigin = asNonEmptyString(rec.gatewayOrigin) ?? void 0;
  return {
    schemaVersion: CREDENTIAL_SCHEMA_VERSION,
    siteId,
    token,
    refreshToken,
    expiresAt: normalizeTimestampIso(rec.expiresAt ?? claims.exp),
    refreshTokenExpiresAt: normalizeTimestampIso(rec.refreshTokenExpiresAt),
    loginDeviceId: asNonEmptyString(rec.loginDeviceId) ?? "",
    loginMethod,
    accountTarget,
    ...gatewayOrigin !== void 0 ? { gatewayOrigin } : {},
    user: {
      id: asNonEmptyString(rawUser.id) ?? asNonEmptyString(claims.user_id) ?? asNonEmptyString(claims.sub) ?? null,
      name: asNonEmptyString(rawUser.name) ?? asNonEmptyString(claims.username) ?? null,
      username: asNonEmptyString(rawUser.username) ?? asNonEmptyString(claims.username) ?? null,
      email: asNonEmptyString(rawUser.email) ?? asNonEmptyString(claims.email) ?? null,
      organizationId,
      teamId,
      dataPolicyAgreed: rawUser.dataPolicyAgreed !== false
    }
  };
}
var FileCredentialStore = class {
  pathForSite;
  queues = /* @__PURE__ */ new Map();
  constructor(options = {}) {
    this.pathForSite = options.pathForSite ?? ((siteId) => resolveSiteCredentialPath(siteId));
  }
  async read(siteId) {
    const filePath = this.pathForSite(siteId);
    let raw;
    try {
      raw = await fs.readFile(filePath, "utf8");
    } catch (error) {
      if (isEnoent(error)) return void 0;
      throw error;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new QwenError(QwenErrorCode.SCHEMA_INVALID, "\u672C\u673A\u51ED\u636E\u6587\u4EF6\u4E0D\u662F\u5408\u6CD5 JSON\u3002", {
        cause: error
      });
    }
    return normalizeCredential(parsed, siteId);
  }
  async write(siteId, credential) {
    await this.runSerialized(
      siteId,
      () => writeFileAtomic(this.pathForSite(siteId), `${JSON.stringify(credential, null, 2)}
`)
    );
  }
  async update(siteId, mutate) {
    return this.runSerialized(siteId, async () => {
      const current = await this.read(siteId);
      const next = await mutate(current);
      if (next === void 0) return current;
      await writeFileAtomic(this.pathForSite(siteId), `${JSON.stringify(next, null, 2)}
`);
      return next;
    });
  }
  async clear(siteId) {
    return this.runSerialized(siteId, async () => {
      const filePath = this.pathForSite(siteId);
      try {
        await fs.unlink(filePath);
        return true;
      } catch (error) {
        if (isEnoent(error)) return false;
        throw error;
      }
    });
  }
  runSerialized(siteId, task) {
    const key = this.pathForSite(siteId);
    const prev = this.queues.get(key) ?? Promise.resolve();
    const run = prev.catch(() => void 0).then(task);
    this.queues.set(key, run);
    const cleanup = () => {
      if (this.queues.get(key) === run) this.queues.delete(key);
    };
    void run.then(cleanup, cleanup);
    return run;
  }
};
function isEnoent(error) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

// src/protocol/auth/device-flow.ts
import crypto2 from "node:crypto";
function pkceChallenge(verifier) {
  return crypto2.createHash("sha256").update(verifier).digest("base64url");
}
function createPkce() {
  const verifier = crypto2.randomBytes(48).toString("base64url");
  return { verifier, challenge: pkceChallenge(verifier) };
}
function buildAuthUrl(params) {
  const site = siteOf(params.siteId);
  const qs = new URLSearchParams({
    challenge: params.challenge,
    challenge_method: "S256",
    nonce: params.nonce,
    machine_id: params.machineId,
    client_id: site.clientId,
    redirect_uri: site.redirectUri
  });
  return `${params.base ?? site.gateway}/device/selectAccounts?${qs.toString()}`;
}
function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  return new DOMException("login aborted", "AbortError");
}
async function pollDeviceToken(options) {
  const {
    siteId,
    nonce,
    verifier,
    intervalMs = 2e3,
    timeoutMs = 5 * 60 * 1e3,
    perRequestTimeoutMs = 15e3,
    fetchImpl,
    base = siteOf(siteId).gateway,
    signal
  } = options;
  const challenge = pkceChallenge(verifier);
  const qs = new URLSearchParams({ nonce, verifier, challenge_method: "S256" });
  const url = `${base}/api/v1/deviceToken/poll?${qs.toString()}`;
  const deadline = Date.now() + timeoutMs;
  while (true) {
    if (signal?.aborted) throw abortError(signal);
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;
    const attemptTimeoutMs = Math.min(perRequestTimeoutMs, remainingMs);
    let response;
    let bodyText;
    try {
      ({ response, bodyText } = await withRequestTimeout(
        { label: "deviceToken/poll", timeoutMs: attemptTimeoutMs, signal },
        async (reqSignal) => {
          const activeFetch = fetchImpl ?? globalThis.fetch;
          const res = await activeFetch(url, { signal: reqSignal });
          if (res.status === 404) {
            void res.body?.cancel().catch(() => void 0);
            return { response: res, bodyText: "" };
          }
          const text = await readResponseText(res, { signal: reqSignal, maxBytes: 64 * 1024 });
          return { response: res, bodyText: text };
        }
      ));
    } catch {
      if (signal?.aborted) throw abortError(signal);
      const leftAfterErr = deadline - Date.now();
      if (leftAfterErr <= 0) break;
      await cancellableSleep(Math.min(intervalMs, leftAfterErr), signal);
      continue;
    }
    if (response.status === 200) {
      let body = {};
      try {
        body = JSON.parse(bodyText);
      } catch {
      }
      if (typeof body?.token === "string" && body.token.length > 0) {
        if (body.nonce !== nonce || body.code_challenge !== challenge || body.code_challenge_method !== "S256") {
          throw new QwenError(
            QwenErrorCode.SCHEMA_INVALID,
            "\u8BBE\u5907\u767B\u5F55\u54CD\u5E94\u4E0E\u672C\u6B21\u6388\u6743\u4E0D\u5339\u914D\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u3002"
          );
        }
        return body;
      }
    } else if (response.status !== 404) {
      const safe = redactSecrets(bodyText, 200);
      throw new QwenError(
        QwenErrorCode.API_ERROR,
        `deviceToken/poll HTTP ${response.status}${safe ? `: ${safe}` : ""}`,
        { status: response.status, retryable: response.status >= 500 || response.status === 429 }
      );
    }
    const leftAfterAttempt = deadline - Date.now();
    if (leftAfterAttempt <= 0) break;
    await cancellableSleep(Math.min(intervalMs, leftAfterAttempt), signal);
  }
  throw new QwenError(
    QwenErrorCode.LOGIN_TIMEOUT,
    `\u767B\u5F55\u8D85\u65F6\uFF08${Math.round(timeoutMs / 1e3)} \u79D2\u5185\u672A\u5B8C\u6210\u6D4F\u89C8\u5668\u6388\u6743\uFF09\u3002`,
    { retryable: true }
  );
}
function credentialFromPollPayload(payload, params) {
  const now = params.now ?? Date.now();
  const claims = decodeJwtPayload(payload.token) ?? {};
  const { expiresAt, refreshTokenExpiresAt } = resolveTokenExpiries(
    [payload],
    claims.exp,
    now
  );
  return normalizeCredential(
    {
      schemaVersion: CREDENTIAL_SCHEMA_VERSION,
      token: payload.token,
      refreshToken: payload.refresh_token ?? payload.refreshToken ?? "",
      expiresAt,
      refreshTokenExpiresAt,
      loginDeviceId: params.machineId,
      loginMethod: "device-flow",
      user: {
        id: payload.user_id ?? claims.user_id ?? claims.sub ?? null,
        name: payload.user_name ?? claims.username ?? null,
        username: claims.username ?? null,
        email: claims.email ?? null,
        organizationId: claims.biz_org_id ?? claims.org_id ?? null,
        teamId: claims.team_id ?? null,
        dataPolicyAgreed: true
      }
    },
    params.siteId
  );
}
async function createDeviceLoginSession(options) {
  const machineId = await getOrCreateMachineId(options.machineIdPath);
  options.signal?.throwIfAborted();
  const { verifier, challenge } = createPkce();
  const nonce = crypto2.randomUUID();
  const url = buildAuthUrl({
    siteId: options.siteId,
    challenge,
    nonce,
    machineId,
    base: options.base
  });
  return {
    siteId: options.siteId,
    url,
    machineId,
    async wait(waitSignal) {
      const effectiveSignal = options.signal && waitSignal ? AbortSignal.any([options.signal, waitSignal]) : waitSignal ?? options.signal;
      const payload = await pollDeviceToken({
        siteId: options.siteId,
        nonce,
        verifier,
        intervalMs: options.intervalMs,
        timeoutMs: options.timeoutMs,
        fetchImpl: options.fetchImpl,
        base: options.base,
        signal: effectiveSignal
      });
      return credentialFromPollPayload(payload, { siteId: options.siteId, machineId });
    }
  };
}
function cancellableSleep(ms, signal) {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// src/protocol/sse.ts
var MAX_SSE_EVENT_BYTES = 8 * 1024 * 1024;
function exceedsByteLimit(text) {
  return text.length * 3 > MAX_SSE_EVENT_BYTES && Buffer.byteLength(text, "utf8") > MAX_SSE_EVENT_BYTES;
}
function createOverflowError() {
  return new QwenError(
    QwenErrorCode.SSE_OVERFLOW,
    `\u4E0A\u6E38\u5355\u4E2A SSE \u4E8B\u4EF6\u8D85\u8FC7 ${MAX_SSE_EVENT_BYTES} \u5B57\u8282\u4E0A\u9650\uFF0C\u65E0\u6CD5\u89E3\u6790\u3002`
  );
}
var SseParser = class {
  buffer = "";
  eventName;
  dataLines = [];
  dataBytes = 0;
  decoder = new TextDecoder("utf-8");
  done = false;
  push(chunk) {
    if (this.done) return [];
    this.buffer += typeof chunk === "string" ? chunk : this.decoder.decode(chunk, { stream: true });
    return this.drain(false);
  }
  flush() {
    if (this.done) return [];
    const tail = this.decoder.decode();
    if (tail !== "") this.buffer += tail;
    return this.drain(true);
  }
  drain(atEnd) {
    const out = [];
    while (!this.done) {
      const nl = this.buffer.indexOf("\n");
      if (nl === -1) break;
      let line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (exceedsByteLimit(line)) {
        this.abortOverflow();
      }
      this.processLine(line, out);
    }
    if (!this.done && exceedsByteLimit(this.buffer)) {
      this.abortOverflow();
    }
    if (atEnd && !this.done) {
      if (this.buffer !== "") {
        let tail = this.buffer;
        this.buffer = "";
        if (tail.endsWith("\r")) tail = tail.slice(0, -1);
        this.processLine(tail, out);
      }
      this.dispatchEvent(out);
    }
    return out;
  }
  processLine(line, out) {
    if (line === "") {
      this.dispatchEvent(out);
      return;
    }
    if (line.startsWith(":")) return;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") {
      this.eventName = value;
    } else if (field === "data") {
      this.dataBytes += Buffer.byteLength(value, "utf8") + 1;
      if (this.dataBytes > MAX_SSE_EVENT_BYTES) {
        this.abortOverflow();
      }
      this.dataLines.push(value);
    }
  }
  dispatchEvent(out) {
    if (this.dataLines.length === 0) {
      this.eventName = void 0;
      return;
    }
    const data = this.dataLines.join("\n");
    const event = this.eventName;
    this.dataLines = [];
    this.dataBytes = 0;
    this.eventName = void 0;
    if (data === "[DONE]") {
      this.done = true;
      this.buffer = "";
      return;
    }
    if (data === "") return;
    out.push(event !== void 0 && event !== "" ? { event, data } : { data });
  }
  abortOverflow() {
    this.buffer = "";
    this.dataLines = [];
    this.dataBytes = 0;
    this.eventName = void 0;
    this.done = true;
    throw createOverflowError();
  }
};

// src/runtime/stream-watchdog.ts
var DEFAULT_HEADER_TIMEOUT_MS = 18e4;
var DEFAULT_FIRST_CONTENT_TIMEOUT_MS = 9e4;
var DEFAULT_IDLE_TIMEOUT_MS = 3e5;
async function* iterateDriverEvents(response, driverParser, opts) {
  if (!response.body) return;
  const { callerSignal, streamAbort, idleTimeoutMs, firstContentTimeoutMs } = opts;
  const sse = new SseParser();
  const reader = response.body.getReader();
  let timer;
  let timeout;
  let eof = false;
  const cancel = () => {
    void reader.cancel(timeout ?? callerSignal?.reason).catch(() => void 0);
  };
  const arm = (ms, stage) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timeout = new DOMException(`${stage} timeout after ${ms}ms`, "TimeoutError");
      streamAbort.abort(timeout);
      cancel();
    }, ms);
  };
  callerSignal?.addEventListener("abort", cancel, { once: true });
  arm(firstContentTimeoutMs, "first content");
  try {
    while (!sse.done && !callerSignal?.aborted) {
      const { value, done } = await reader.read();
      if (timeout) throw timeout;
      if (callerSignal?.aborted) return;
      if (done) {
        eof = true;
        break;
      }
      for (const frame of sse.push(value)) {
        const events = driverParser.push(frame);
        if (events.length) arm(idleTimeoutMs, "stream idle");
        for (const event of events) {
          if (callerSignal?.aborted) return;
          yield event;
          if (timeout) throw timeout;
        }
      }
    }
    clearTimeout(timer);
    if (callerSignal?.aborted) return;
    for (const frame of sse.flush()) yield* driverParser.push(frame);
    if (!callerSignal?.aborted) yield* driverParser.finish();
  } catch (error) {
    throw timeout ?? error;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", cancel);
    if (!eof) cancel();
    reader.releaseLock();
  }
}

// src/runtime/config.ts
var PREFS_CONFIG_FIELD = "disabledModels";
var DEFAULT_MAX_AUTO_CONTINUES = 2;
var BYTES_PER_MIB = 1024 * 1024;
var DEFAULT_IMAGE_MAX_TOTAL_BYTES = 12 * BYTES_PER_MIB;
var DEFAULT_IMAGE_MAX_PER_IMAGE_BYTES = 4 * BYTES_PER_MIB;
var DEFAULT_IMAGE_MAX_COUNT = 10;
var DEFAULT_IMAGE_MAX_DIMENSION = 8e3;
var DEFAULT_IMAGE_PIXEL_BUDGET = 4194304;
var DEFAULT_RETRY_MAX_DELAY_MS = 6e4;
// 千问办公个人基础版实测为「每模型 4 次/分钟」的硬配额，默认按 16s 间隔节流，
// 既能压在 4 次/分钟以内，又给上游留 1s 余量；显式配置 0 仍可关闭。
var DEFAULT_PACING_MIN_INTERVAL_MS = 16e3;
var DEFAULT_PACING_COOLDOWN_BUFFER_MS = 500;
var SETTINGS_BOUNDS = Object.freeze({
  minOutputTokens: 256,
  maxOutputTokens: HARD_MAX_OUTPUT_TOKENS,
  minContextWindowTier: 32768,
  maxContextWindowTier: 2e6,
  maxStallContinues: 10,
  minTimeoutSec: 5,
  maxTimeoutSec: 3600,
  minImageTotalMiB: 1,
  maxImageTotalMiB: 64,
  minImagePerMiB: 1,
  maxImagePerMiB: 16,
  minImageCount: 1,
  maxImageCount: 64,
  minImagePixels: 262144,
  // 512 x 512
  maxImagePixels: 32e6,
  // QwenWork 2.8.0 native 32MP ceiling
  minRetryMaxDelayMs: 1e4,
  maxRetryMaxDelayMs: 6e5,
  maxPacingIntervalMs: 6e4,
  maxPacingBufferMs: 6e4,
  maxPathLength: 1024
});
var SETTING_SPECS = [
  {
    kind: "int",
    snapshotKey: "maxOutputTokens",
    group: "generation",
    configKey: "maxOutputTokens",
    defaultRaw: DEFAULT_MAX_OUTPUT_TOKENS,
    min: SETTINGS_BOUNDS.minOutputTokens,
    max: SETTINGS_BOUNDS.maxOutputTokens,
    allowZero: true,
    scale: 1
  },
  {
    kind: "int",
    snapshotKey: "contextWindowTier",
    group: "generation",
    configKey: "contextWindowTier",
    defaultRaw: 0,
    min: SETTINGS_BOUNDS.minContextWindowTier,
    max: SETTINGS_BOUNDS.maxContextWindowTier,
    allowZero: true,
    scale: 1
  },
  {
    kind: "bool",
    snapshotKey: "stallGuardEnabled",
    group: "stallGuard",
    configKey: "enabled",
    defaultRaw: true
  },
  {
    kind: "int",
    snapshotKey: "stallGuardMaxContinues",
    group: "stallGuard",
    configKey: "maxContinues",
    defaultRaw: DEFAULT_MAX_AUTO_CONTINUES,
    min: 0,
    max: SETTINGS_BOUNDS.maxStallContinues,
    scale: 1
  },
  {
    kind: "int",
    snapshotKey: "headerTimeoutSec",
    group: "timeouts",
    configKey: "headerMs",
    defaultRaw: DEFAULT_HEADER_TIMEOUT_MS,
    min: SETTINGS_BOUNDS.minTimeoutSec,
    max: SETTINGS_BOUNDS.maxTimeoutSec,
    scale: 1e3
  },
  {
    kind: "int",
    snapshotKey: "firstContentTimeoutSec",
    group: "timeouts",
    configKey: "firstContentMs",
    defaultRaw: DEFAULT_FIRST_CONTENT_TIMEOUT_MS,
    min: SETTINGS_BOUNDS.minTimeoutSec,
    max: SETTINGS_BOUNDS.maxTimeoutSec,
    scale: 1e3
  },
  {
    kind: "int",
    snapshotKey: "idleTimeoutSec",
    group: "timeouts",
    configKey: "idleMs",
    defaultRaw: DEFAULT_IDLE_TIMEOUT_MS,
    min: SETTINGS_BOUNDS.minTimeoutSec,
    max: SETTINGS_BOUNDS.maxTimeoutSec,
    scale: 1e3
  },
  {
    kind: "int",
    snapshotKey: "imageMaxTotalMiB",
    group: "images",
    configKey: "maxTotalBytes",
    defaultRaw: DEFAULT_IMAGE_MAX_TOTAL_BYTES,
    min: SETTINGS_BOUNDS.minImageTotalMiB,
    max: SETTINGS_BOUNDS.maxImageTotalMiB,
    scale: BYTES_PER_MIB
  },
  {
    kind: "int",
    snapshotKey: "imageMaxPerImageMiB",
    group: "images",
    configKey: "maxPerImageBytes",
    defaultRaw: DEFAULT_IMAGE_MAX_PER_IMAGE_BYTES,
    min: SETTINGS_BOUNDS.minImagePerMiB,
    max: SETTINGS_BOUNDS.maxImagePerMiB,
    scale: BYTES_PER_MIB
  },
  {
    kind: "int",
    snapshotKey: "imageMaxCount",
    group: "images",
    configKey: "maxImages",
    defaultRaw: DEFAULT_IMAGE_MAX_COUNT,
    min: SETTINGS_BOUNDS.minImageCount,
    max: SETTINGS_BOUNDS.maxImageCount,
    scale: 1
  },
  {
    kind: "int",
    snapshotKey: "imageMaxPixels",
    group: "images",
    configKey: "pixelBudget",
    defaultRaw: DEFAULT_IMAGE_PIXEL_BUDGET,
    min: SETTINGS_BOUNDS.minImagePixels,
    max: SETTINGS_BOUNDS.maxImagePixels,
    scale: 1
  },
  {
    kind: "path",
    snapshotKey: "vpcCaCertPath",
    group: "vpc",
    configKey: "caCertPath",
    defaultRaw: ""
  },
  {
    kind: "bool",
    snapshotKey: "vpcInsecureTls",
    group: "vpc",
    configKey: "insecureTls",
    defaultRaw: false
  },
  {
    kind: "bool",
    snapshotKey: "debugTraceEnabled",
    group: "debugTrace",
    configKey: "enabled",
    defaultRaw: false
  },
  {
    kind: "path",
    snapshotKey: "debugTraceLogPath",
    group: "debugTrace",
    configKey: "logPath",
    defaultRaw: ""
  }
];
function unwrapVolatileRef(value) {
  if (value !== null && typeof value === "object" && typeof value.get === "function") {
    return value.get();
  }
  return value;
}
function asPlainRecord(value) {
  const unwrapped = unwrapVolatileRef(value);
  return typeof unwrapped === "object" && unwrapped !== null && !Array.isArray(unwrapped) ? unwrapped : {};
}
function cleanModelIds(values) {
  return [
    ...new Set(
      values.filter((v) => typeof v === "string").map((v) => v.trim()).filter(Boolean)
    )
  ];
}
function clampInt(value, fallback, min, max) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}
function clampedNumberRecord(value, max) {
  const out = {};
  for (const [rawKey, rawValue] of Object.entries(asPlainRecord(value))) {
    const key = rawKey.trim();
    if (!key || typeof rawValue !== "number" || !Number.isFinite(rawValue)) continue;
    out[key] = Math.max(0, Math.min(max, Math.round(rawValue)));
  }
  return out;
}
function cleanStringRecord(value) {
  const out = {};
  for (const [rawKey, rawValue] of Object.entries(asPlainRecord(value))) {
    const key = rawKey.trim();
    const target = typeof rawValue === "string" ? rawValue.trim() : "";
    if (!key || !target) continue;
    out[key] = target;
  }
  return out;
}
function resolveField(spec, raw) {
  if (spec.kind === "bool") {
    return typeof raw === "boolean" ? raw : spec.defaultRaw;
  }
  if (spec.kind === "path") {
    return typeof raw === "string" ? raw.trim() : spec.defaultRaw;
  }
  const minRaw = spec.min * spec.scale;
  const maxRaw = spec.max * spec.scale;
  if (spec.allowZero) {
    const capped = clampInt(raw, spec.defaultRaw, 0, maxRaw);
    return capped === 0 ? 0 : Math.max(minRaw, capped);
  }
  return clampInt(raw, spec.defaultRaw, minRaw, maxRaw);
}
function readPluginConfig(raw) {
  const rec = asPlainRecord(raw);
  const rawSites = rec.enabledSites;
  const enabledSites = [];
  if (Array.isArray(rawSites)) {
    for (const item of rawSites) {
      const id = parseSiteId(item);
      if (id !== void 0 && !enabledSites.includes(id)) enabledSites.push(id);
    }
  } else {
    enabledSites.push(...SITE_IDS);
  }
  const disabledModels = {};
  const rawDisabled = asPlainRecord(rec[PREFS_CONFIG_FIELD]);
  for (const [k, v] of Object.entries(rawDisabled)) {
    const id = parseSiteId(k);
    if (id === void 0 || !Array.isArray(v)) continue;
    disabledModels[id] = cleanModelIds(v);
  }
  const groups = {
    generation: {},
    images: {},
    timeouts: {},
    vpc: {},
    stallGuard: {},
    debugTrace: {}
  };
  for (const spec of SETTING_SPECS) {
    const groupRec = asPlainRecord(rec[spec.group]);
    groups[spec.group][spec.configKey] = resolveField(spec, groupRec[spec.configKey]);
  }
  const images = groups.images;
  images.maxTotalBytes = Math.max(images.maxPerImageBytes, images.maxTotalBytes);
  const rawRetry = asPlainRecord(rec.retry);
  const rawPacing = asPlainRecord(rec.pacing);
  return {
    enabledSites,
    disabledModels,
    generation: groups.generation,
    images,
    timeouts: groups.timeouts,
    vpc: groups.vpc,
    stallGuard: groups.stallGuard,
    retry: {
      maxDelayMs: clampInt(
        rawRetry.maxDelayMs,
        DEFAULT_RETRY_MAX_DELAY_MS,
        SETTINGS_BOUNDS.minRetryMaxDelayMs,
        SETTINGS_BOUNDS.maxRetryMaxDelayMs
      )
    },
    pacing: {
      enabled: rawPacing.enabled !== false,
      minIntervalMs: clampInt(
        rawPacing.minIntervalMs,
        DEFAULT_PACING_MIN_INTERVAL_MS,
        0,
        SETTINGS_BOUNDS.maxPacingIntervalMs
      ),
      cooldownBufferMs: clampInt(
        rawPacing.cooldownBufferMs,
        DEFAULT_PACING_COOLDOWN_BUFFER_MS,
        0,
        SETTINGS_BOUNDS.maxPacingBufferMs
      ),
      targetIntervalsMs: clampedNumberRecord(
        rawPacing.targetIntervalsMs,
        SETTINGS_BOUNDS.maxPacingIntervalMs
      ),
      targetAliases: cleanStringRecord(rawPacing.targetAliases)
    },
    debugTrace: groups.debugTrace
  };
}
function defaultSettingsSnapshot() {
  return settingsSnapshotOf({});
}
function settingsSnapshotOf(rawConfig) {
  const cfg = readPluginConfig(rawConfig);
  const out = {};
  for (const spec of SETTING_SPECS) {
    const rawVal = cfg[spec.group][spec.configKey];
    out[spec.snapshotKey] = spec.kind === "int" && spec.scale > 1 ? Math.round(rawVal / spec.scale) : rawVal;
  }
  return out;
}
function validateSettingsPatch(raw, current) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "\u8BF7\u6C42\u4F53\u5FC5\u987B\u662F JSON \u5BF9\u8C61\u3002" };
  }
  const rec = raw;
  const patch = {};
  for (const spec of SETTING_SPECS) {
    const key = spec.snapshotKey;
    if (!(key in rec)) continue;
    const val = rec[key];
    if (spec.kind === "bool") {
      if (typeof val !== "boolean") return { ok: false, error: `${key} \u5FC5\u987B\u662F\u5E03\u5C14\u503C\u3002` };
      patch[key] = val;
    } else if (spec.kind === "path") {
      if (typeof val !== "string") return { ok: false, error: `${key} \u5FC5\u987B\u662F\u5B57\u7B26\u4E32\u3002` };
      const trimmed = val.trim();
      if (trimmed.length > SETTINGS_BOUNDS.maxPathLength) {
        return {
          ok: false,
          error: `${key} \u957F\u5EA6\u4E0D\u80FD\u8D85\u8FC7 ${SETTINGS_BOUNDS.maxPathLength} \u4E2A\u5B57\u7B26\u3002`
        };
      }
      if (/[\0\r\n]/.test(trimmed)) {
        return { ok: false, error: `${key} \u4E0D\u80FD\u5305\u542B\u7A7A\u5B57\u7B26\u6216\u6362\u884C\u7B26\u3002` };
      }
      patch[key] = trimmed;
    } else {
      if (typeof val !== "number" || !Number.isInteger(val)) {
        return { ok: false, error: `${key} \u5FC5\u987B\u662F\u6574\u6570\u3002` };
      }
      if (spec.allowZero && val === 0) {
        patch[key] = 0;
      } else if (val < spec.min || val > spec.max) {
        return {
          ok: false,
          error: `${key} \u5FC5\u987B\u5728 ${spec.min} \u5230 ${spec.max} \u4E4B\u95F4${spec.allowZero ? "\uFF08\u6216 0\uFF09" : ""}\u3002`
        };
      } else {
        patch[key] = val;
      }
    }
  }
  const nextPerMiB = typeof patch.imageMaxPerImageMiB === "number" ? patch.imageMaxPerImageMiB : current.imageMaxPerImageMiB;
  const nextTotalMiB = typeof patch.imageMaxTotalMiB === "number" ? patch.imageMaxTotalMiB : current.imageMaxTotalMiB;
  if (nextPerMiB > nextTotalMiB) {
    return { ok: false, error: "\u5355\u5F20\u56FE\u7247\u4E0A\u9650\u4E0D\u80FD\u5927\u4E8E\u5355\u6B21\u8BF7\u6C42\u603B\u4E0A\u9650\u3002" };
  }
  return { ok: true, patch };
}
function nextSettingsRawConfig(current, patch) {
  const next = { ...current };
  for (const spec of SETTING_SPECS) {
    const val = patch[spec.snapshotKey];
    if (val === void 0) continue;
    const rawValue = spec.kind === "int" ? val * spec.scale : val;
    next[spec.group] = { ...asPlainRecord(next[spec.group]), [spec.configKey]: rawValue };
  }
  return next;
}

// src/protocol/drivers/common.ts
function toNonNegInt(value) {
  const n = asFiniteNumber(value);
  return n !== null && n >= 0 ? Math.round(n) : void 0;
}
function parseJsonRecord(text) {
  try {
    const parsed = JSON.parse(text);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function replayPayload(state, protocol) {
  if (!isRecord(state)) return null;
  const payload = isRecord(state.response) ? state.response : state;
  return payload.protocol === protocol ? payload : null;
}
function joinText(parts) {
  return parts.filter((part) => part.type === "text").map((part) => part.text).join("");
}
function modelDefaults(params, protectedKeys) {
  const body = {};
  if (params !== void 0) {
    for (const [key, value] of Object.entries(params)) {
      if (!protectedKeys.has(key)) body[key] = value;
    }
  }
  return body;
}

// src/protocol/drivers/anthropic.ts
var ANTHROPIC_MESSAGES_PATH = "/v1/messages";
var ANTHROPIC_VERSION = "2023-06-01";
var PROTECTED_KEYS = /* @__PURE__ */ new Set([
  "model",
  "messages",
  "system",
  "tools",
  "stream",
  "max_tokens",
  "thinking",
  "output_config",
  "reasoning_effort"
]);
function extractAnthropicThinkingBlocks(replayState) {
  const payload = replayPayload(replayState, "anthropic/messages");
  if (!Array.isArray(payload?.blocks)) return [];
  const out = [];
  for (const item of payload.blocks) {
    if (!isRecord(item)) continue;
    if (item.type === "thinking" && typeof item.thinking === "string" && typeof item.signature === "string" && item.signature !== "") {
      out.push({ type: "thinking", thinking: item.thinking, signature: item.signature });
    } else if (item.type === "redacted_thinking" && typeof item.data === "string" && item.data !== "") {
      out.push({ type: "redacted_thinking", data: item.data });
    }
  }
  return out;
}
function encodeContentParts(parts) {
  const blocks = [];
  for (const part of parts) {
    if (part.type === "text") {
      if (part.text !== "") blocks.push({ type: "text", text: part.text });
    } else {
      blocks.push({
        type: "image",
        source: {
          type: "base64",
          media_type: part.mediaType,
          data: part.base64Data
        }
      });
    }
  }
  return blocks;
}
function encodeMessages(messages) {
  const systemBlocks = [];
  const anthropicMessages = [];
  const pushRole = (role, blocks) => {
    if (blocks.length === 0) return;
    const prev = anthropicMessages[anthropicMessages.length - 1];
    if (prev !== void 0 && prev.role === role) {
      prev.content.push(...blocks);
    } else {
      anthropicMessages.push({ role, content: [...blocks] });
    }
  };
  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.text !== "") {
        systemBlocks.push({ type: "text", text: msg.text });
      }
      continue;
    }
    if (msg.role === "user") {
      pushRole("user", encodeContentParts(msg.parts));
      continue;
    }
    if (msg.role === "assistant") {
      const blocks = [];
      const thinkingBlocks = extractAnthropicThinkingBlocks(msg.replayState);
      if (thinkingBlocks.length > 0) {
        blocks.push(...thinkingBlocks);
      }
      if (msg.text !== "") {
        blocks.push({ type: "text", text: msg.text });
      }
      for (const tc of msg.toolCalls) {
        blocks.push({
          type: "tool_use",
          id: tc.id,
          name: tc.name,
          input: parseJsonRecord(tc.arguments) ?? {}
        });
      }
      pushRole("assistant", blocks);
      continue;
    }
    if (msg.role === "tool") {
      const hasImage = msg.parts.some((p) => p.type === "image");
      const content = hasImage ? encodeContentParts(msg.parts) : joinText(msg.parts);
      pushRole("user", [
        {
          type: "tool_result",
          tool_use_id: msg.toolCallId,
          content,
          ...msg.isError === true ? { is_error: true } : {}
        }
      ]);
    }
  }
  if (systemBlocks.length > 0) {
    systemBlocks[systemBlocks.length - 1].cache_control = { type: "ephemeral" };
  }
  let userBreakpoints = 0;
  for (let i = anthropicMessages.length - 1; i >= 0 && userBreakpoints < 2; i -= 1) {
    const msg = anthropicMessages[i];
    if (msg.role === "user" && msg.content.length > 0) {
      const lastBlock = msg.content[msg.content.length - 1];
      if (lastBlock.type === "text" || lastBlock.type === "image" || lastBlock.type === "tool_result") {
        lastBlock.cache_control = { type: "ephemeral" };
        userBreakpoints += 1;
      }
    }
  }
  return { systemBlocks, anthropicMessages };
}
function mapStopReason(raw, hadToolCalls) {
  if (raw === "tool_use") return "tool-calls";
  if (raw === "max_tokens") return "max-tokens";
  if (hadToolCalls && raw === "end_turn") return "tool-calls";
  return "stop";
}
var AnthropicStreamParser = class {
  toolSlots = /* @__PURE__ */ new Map();
  thinkingBlocks = /* @__PURE__ */ new Map();
  nextToolSlot = 0;
  startInputTokens = 0;
  startCacheRead = 0;
  startCacheWrite = 0;
  sawToolUse = false;
  buildReplayState() {
    const blocks = [];
    for (const [, block] of [...this.thinkingBlocks.entries()].sort((a, b) => a[0] - b[0])) {
      if (block.type === "thinking" && block.signature !== "") {
        blocks.push({ ...block });
      } else if (block.type === "redacted_thinking" && block.data !== "") {
        blocks.push({ ...block });
      }
    }
    return blocks.length > 0 ? { protocol: "anthropic/messages", blocks } : void 0;
  }
  push(event) {
    const parsed = parseJsonRecord(event.data);
    if (parsed === null) return [];
    const type = asNonEmptyString(parsed.type) ?? event.event ?? "";
    if (type === "ping" || type === "message_stop" || type === "content_block_stop") {
      return [];
    }
    if (type === "error") {
      return [{ kind: "error", error: parseUpstreamErrorText(event.data) }];
    }
    if (type === "message_start") {
      const msg = isRecord(parsed.message) ? parsed.message : null;
      const usage = isRecord(msg?.usage) ? msg.usage : null;
      if (usage !== null) {
        this.startInputTokens = toNonNegInt(usage.input_tokens) ?? 0;
        this.startCacheRead = toNonNegInt(usage.cache_read_input_tokens) ?? 0;
        this.startCacheWrite = toNonNegInt(usage.cache_creation_input_tokens) ?? 0;
      }
      return [];
    }
    if (type === "content_block_start") {
      const block = isRecord(parsed.content_block) ? parsed.content_block : null;
      const index = toNonNegInt(parsed.index);
      if (block !== null && index !== void 0) {
        if (block.type === "thinking") {
          this.thinkingBlocks.set(index, {
            type: "thinking",
            thinking: typeof block.thinking === "string" ? block.thinking : "",
            signature: typeof block.signature === "string" ? block.signature : ""
          });
          return [];
        }
        if (block.type === "redacted_thinking" && typeof block.data === "string" && block.data !== "") {
          this.thinkingBlocks.set(index, { type: "redacted_thinking", data: block.data });
          return [];
        }
        if (block.type === "tool_use") {
          const slotIndex = this.nextToolSlot;
          this.nextToolSlot += 1;
          this.toolSlots.set(index, slotIndex);
          this.sawToolUse = true;
          const id = asNonEmptyString(block.id) ?? void 0;
          const name2 = asNonEmptyString(block.name) ?? void 0;
          return [
            {
              kind: "tool-call-delta",
              slotIndex,
              ...id !== void 0 ? { id } : {},
              ...name2 !== void 0 ? { name: name2 } : {},
              argumentsDelta: ""
            }
          ];
        }
      }
      return [];
    }
    if (type === "content_block_delta") {
      const delta = isRecord(parsed.delta) ? parsed.delta : null;
      if (delta === null) return [];
      const deltaType = asNonEmptyString(delta.type);
      const index = toNonNegInt(parsed.index);
      if (deltaType === "thinking_delta" && typeof delta.thinking === "string" && delta.thinking !== "") {
        if (index !== void 0) {
          const existing = this.thinkingBlocks.get(index);
          if (existing?.type === "thinking") {
            existing.thinking += delta.thinking;
          } else {
            this.thinkingBlocks.set(index, {
              type: "thinking",
              thinking: delta.thinking,
              signature: ""
            });
          }
        }
        return [{ kind: "reasoning-delta", text: delta.thinking }];
      }
      if (deltaType === "signature_delta" && typeof delta.signature === "string" && index !== void 0) {
        const existing = this.thinkingBlocks.get(index);
        if (existing?.type === "thinking") {
          existing.signature += delta.signature;
        }
        return [];
      }
      if (deltaType === "text_delta" && typeof delta.text === "string" && delta.text !== "") {
        return [{ kind: "text-delta", text: delta.text }];
      }
      if (deltaType === "input_json_delta" && typeof delta.partial_json === "string") {
        const slotIndex = index !== void 0 ? this.toolSlots.get(index) : void 0;
        if (slotIndex !== void 0) {
          return [
            {
              kind: "tool-call-delta",
              slotIndex,
              argumentsDelta: delta.partial_json
            }
          ];
        }
      }
      return [];
    }
    if (type === "message_delta") {
      const out = [];
      const usage = isRecord(parsed.usage) ? parsed.usage : null;
      if (usage !== null) {
        const inputTokens = toNonNegInt(usage.input_tokens) ?? this.startInputTokens;
        const outputTokens = toNonNegInt(usage.output_tokens) ?? 0;
        const cacheRead = toNonNegInt(usage.cache_read_input_tokens) ?? this.startCacheRead;
        const cacheWrite = toNonNegInt(usage.cache_creation_input_tokens) ?? this.startCacheWrite;
        const normalized = {
          inputTokens,
          outputTokens,
          totalTokens: inputTokens + cacheRead + cacheWrite + outputTokens,
          ...cacheRead > 0 ? { cacheReadTokens: cacheRead } : {},
          ...cacheWrite > 0 ? { cacheWriteTokens: cacheWrite } : {}
        };
        out.push({ kind: "usage", usage: normalized });
      }
      const delta = isRecord(parsed.delta) ? parsed.delta : null;
      const stopReason = asNonEmptyString(delta?.stop_reason);
      if (stopReason !== null) {
        const replayState = this.buildReplayState();
        out.push({
          kind: "finish",
          reason: mapStopReason(stopReason, this.sawToolUse),
          ...replayState !== void 0 ? { replayState } : {}
        });
      }
      return out;
    }
    return [];
  }
  finish() {
    return [];
  }
};
var anthropicMessagesDriver = {
  protocol: "anthropic/messages",
  encodeRequest(input) {
    const { systemBlocks, anthropicMessages } = encodeMessages(input.messages);
    const body = modelDefaults(input.modelParams, PROTECTED_KEYS);
    body.model = input.model;
    body.messages = anthropicMessages;
    body.max_tokens = input.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
    body.stream = true;
    if (systemBlocks.length > 0) {
      body.system = systemBlocks;
    }
    if (input.tools.length > 0) {
      body.tools = input.tools.map((tool, index) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.parameters,
        ...index === input.tools.length - 1 ? { cache_control: { type: "ephemeral" } } : {}
      }));
    }
    if (typeof input.temperature === "number" && Number.isFinite(input.temperature)) {
      body.temperature = input.temperature;
    }
    if (input.stop !== void 0 && input.stop.length > 0) {
      body.stop_sequences = [...input.stop];
    }
    const betas = [];
    if (input.isReasoning) {
      if (input.reasoningEffort === "none") {
        body.thinking = { type: "disabled" };
      } else {
        body.thinking = { type: "adaptive", display: "summarized" };
        betas.push("interleaved-thinking-2025-05-14");
        if (input.reasoningEffort !== void 0) {
          body.output_config = { effort: input.reasoningEffort };
          betas.push("effort-2025-11-24");
        }
      }
    }
    if (input.model.toLowerCase().includes("claude") && input.tools.length > 0) {
      betas.push("fine-grained-tool-streaming-2025-05-14");
    }
    return {
      path: ANTHROPIC_MESSAGES_PATH,
      headers: {
        "anthropic-version": ANTHROPIC_VERSION,
        ...betas.length > 0 ? { "anthropic-beta": betas.join(",") } : {}
      },
      body
    };
  },
  createStreamParser() {
    return new AnthropicStreamParser();
  }
};

// src/protocol/drivers/gemini-schema.ts
function isEmptyObjectSchema(schema) {
  if (schema.type !== "object") return false;
  const props = schema.properties;
  const hasProps = isRecord(props) && Object.keys(props).length > 0;
  return !hasProps && schema.additionalProperties === void 0;
}
function convertJsonSchemaToGeminiOpenApiSchema(schema, isRoot = true) {
  if (schema === null || schema === void 0) return void 0;
  if (typeof schema === "boolean") {
    return { type: "boolean", properties: {} };
  }
  if (!isRecord(schema)) return void 0;
  if (isEmptyObjectSchema(schema)) {
    if (isRoot) return void 0;
    return typeof schema.description === "string" && schema.description !== "" ? { type: "object", description: schema.description } : { type: "object" };
  }
  const out = {};
  if (typeof schema.description === "string" && schema.description !== "") {
    out.description = schema.description;
  }
  if (Array.isArray(schema.required)) {
    const req = schema.required.filter((item) => typeof item === "string");
    if (req.length > 0) out.required = req;
  }
  if (typeof schema.format === "string" && schema.format !== "") {
    out.format = schema.format;
  }
  if (schema.const !== void 0) {
    out.enum = [schema.const];
  }
  if (Array.isArray(schema.type)) {
    const hasNull = schema.type.includes("null");
    const nonNull = schema.type.filter(
      (item) => typeof item === "string" && item !== "null"
    );
    if (nonNull.length === 0) {
      out.type = "null";
    } else if (nonNull.length === 1) {
      out.type = nonNull[0];
      if (hasNull) out.nullable = true;
    } else {
      out.anyOf = nonNull.map((t) => ({ type: t }));
      if (hasNull) out.nullable = true;
    }
  } else if (typeof schema.type === "string" && schema.type !== "") {
    out.type = schema.type;
  }
  if (Array.isArray(schema.enum)) {
    out.enum = schema.enum;
  }
  if (isRecord(schema.properties)) {
    const props = {};
    for (const [key, val] of Object.entries(schema.properties)) {
      const converted = convertJsonSchemaToGeminiOpenApiSchema(val, false);
      if (converted !== void 0) props[key] = converted;
    }
    out.properties = props;
  }
  if (schema.items !== void 0) {
    out.items = Array.isArray(schema.items) ? schema.items.map((item) => convertJsonSchemaToGeminiOpenApiSchema(item, false)).filter((item) => item !== void 0) : convertJsonSchemaToGeminiOpenApiSchema(schema.items, false);
  }
  if (Array.isArray(schema.allOf)) {
    const allOf = schema.allOf.map((item) => convertJsonSchemaToGeminiOpenApiSchema(item, false)).filter((item) => item !== void 0);
    if (allOf.length > 0) out.allOf = allOf;
  }
  if (Array.isArray(schema.anyOf)) {
    const hasNull = schema.anyOf.some((item) => isRecord(item) && item.type === "null");
    const nonNull = schema.anyOf.filter((item) => !(isRecord(item) && item.type === "null"));
    if (hasNull && nonNull.length === 1) {
      const converted = convertJsonSchemaToGeminiOpenApiSchema(nonNull[0], false);
      if (converted !== void 0) {
        out.nullable = true;
        Object.assign(out, converted);
      }
    } else {
      const converted = nonNull.map((item) => convertJsonSchemaToGeminiOpenApiSchema(item, false)).filter((item) => item !== void 0);
      if (converted.length > 0) {
        out.anyOf = converted;
        if (hasNull) out.nullable = true;
      }
    }
  }
  if (Array.isArray(schema.oneOf)) {
    const oneOf = schema.oneOf.map((item) => convertJsonSchemaToGeminiOpenApiSchema(item, false)).filter((item) => item !== void 0);
    if (oneOf.length > 0) out.oneOf = oneOf;
  }
  if (typeof schema.minLength === "number" && Number.isFinite(schema.minLength)) {
    out.minLength = schema.minLength;
  }
  return out;
}

// src/protocol/drivers/gemini.ts
var GEMINI_CONTENTS_PATH = "/v1/contents";
var PROTECTED_KEYS2 = /* @__PURE__ */ new Set([
  "model",
  "stream",
  "contents",
  "systemInstruction",
  "tools",
  "toolConfig",
  "generationConfig"
]);
var PROTECTED_GENERATION_KEYS = /* @__PURE__ */ new Set([
  "maxOutputTokens",
  "temperature",
  "stopSequences",
  "thinkingConfig"
]);
function extractReplayParts(replayState) {
  const payload = replayPayload(replayState, "gemini");
  if (!Array.isArray(payload?.parts) || payload.parts.length === 0) {
    return void 0;
  }
  const parts = [];
  for (const item of payload.parts) {
    if (!isRecord(item)) continue;
    if (typeof item.text === "string") {
      const sig = asNonEmptyString(item.thoughtSignature);
      parts.push({
        text: item.text,
        ...item.thought === true ? { thought: true } : {},
        ...sig !== null ? { thoughtSignature: sig } : {}
      });
    } else if (isRecord(item.functionCall)) {
      const name2 = asNonEmptyString(item.functionCall.name);
      if (name2 === null) continue;
      const id = asNonEmptyString(item.functionCall.id);
      const args = isRecord(item.functionCall.args) ? { ...item.functionCall.args } : {};
      const sig = asNonEmptyString(item.thoughtSignature);
      parts.push({
        functionCall: {
          ...id !== null ? { id } : {},
          name: name2,
          args
        },
        ...sig !== null ? { thoughtSignature: sig } : {}
      });
    }
  }
  return parts.length > 0 ? parts : void 0;
}
function encodeContentParts2(parts) {
  const out = [];
  for (const part of parts) {
    if (part.type === "text") {
      if (part.text !== "") out.push({ text: part.text });
    } else {
      out.push({
        inlineData: {
          mimeType: part.mediaType,
          data: part.base64Data
        }
      });
    }
  }
  return out;
}
function encodeMessages2(messages) {
  const systemParts = [];
  const contents = [];
  const toolNameById = /* @__PURE__ */ new Map();
  const pushRole = (role, parts) => {
    if (parts.length === 0) return;
    const prev = contents[contents.length - 1];
    if (prev !== void 0 && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      contents.push({ role, parts: [...parts] });
    }
  };
  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.text !== "") systemParts.push(msg.text);
      continue;
    }
    if (msg.role === "user") {
      pushRole("user", encodeContentParts2(msg.parts));
      continue;
    }
    if (msg.role === "assistant") {
      for (const tc of msg.toolCalls) {
        if (tc.id !== "" && tc.name !== "") {
          toolNameById.set(tc.id, tc.name);
        }
      }
      const replayed = extractReplayParts(msg.replayState);
      if (replayed !== void 0) {
        for (const part of replayed) {
          if ("functionCall" in part && part.functionCall.id) {
            toolNameById.set(part.functionCall.id, part.functionCall.name);
          }
        }
        pushRole("model", replayed);
        continue;
      }
      const parts = [];
      if (msg.text !== "") {
        parts.push({ text: msg.text });
      }
      for (const tc of msg.toolCalls) {
        parts.push({
          functionCall: {
            ...tc.id !== "" ? { id: tc.id } : {},
            name: tc.name,
            args: parseJsonRecord(tc.arguments) ?? {}
          }
        });
      }
      pushRole("model", parts);
      continue;
    }
    if (msg.role === "tool") {
      const name2 = toolNameById.get(msg.toolCallId) ?? "tool";
      const texts = [];
      const inlineParts = [];
      for (const part of msg.parts) {
        if (part.type === "text") {
          if (part.text !== "") texts.push(part.text);
        } else {
          inlineParts.push({
            inlineData: {
              mimeType: part.mediaType,
              data: part.base64Data
            }
          });
        }
      }
      const content = texts.length > 0 ? texts.join("\n") : msg.isError === true ? "Tool execution failed." : "Tool executed successfully.";
      pushRole("user", [
        {
          functionResponse: {
            ...msg.toolCallId !== "" ? { id: msg.toolCallId } : {},
            name: name2,
            response: {
              name: name2,
              content,
              ...msg.isError === true ? { isError: true } : {}
            },
            ...inlineParts.length > 0 ? { parts: inlineParts } : {}
          }
        }
      ]);
    }
  }
  return {
    ...systemParts.length > 0 ? { systemInstruction: { parts: [{ text: systemParts.join("\n\n") }] } } : {},
    contents
  };
}
function buildThinkingConfig(model, isReasoning, effort) {
  if (!isReasoning) return void 0;
  const isGemini25 = model.toLowerCase().includes("2.5");
  if (isGemini25) {
    switch (effort) {
      case "none":
        return { includeThoughts: false, thinkingBudget: 0 };
      case "minimal":
      case "low":
        return { includeThoughts: true, thinkingBudget: 4096 };
      case "medium":
        return { includeThoughts: true, thinkingBudget: 8192 };
      case "xhigh":
      case "max":
        return { includeThoughts: true, thinkingBudget: 24576 };
      default:
        return { includeThoughts: true, thinkingBudget: 16e3 };
    }
  }
  switch (effort) {
    case "none":
      return { includeThoughts: false, thinkingLevel: "minimal" };
    case "minimal":
      return { includeThoughts: true, thinkingLevel: "minimal" };
    case "low":
      return { includeThoughts: true, thinkingLevel: "low" };
    case "medium":
      return { includeThoughts: true, thinkingLevel: "medium" };
    default:
      return { includeThoughts: true, thinkingLevel: "high" };
  }
}
function parseGeminiUsage(raw) {
  if (!isRecord(raw)) return null;
  const promptTotal = toNonNegInt(raw.promptTokenCount);
  const candidates = toNonNegInt(raw.candidatesTokenCount);
  const thoughts = toNonNegInt(raw.thoughtsTokenCount);
  const cached = toNonNegInt(raw.cachedContentTokenCount);
  const total = toNonNegInt(raw.totalTokenCount);
  if (promptTotal === void 0 && candidates === void 0 && thoughts === void 0 && total === void 0) {
    return null;
  }
  const rawPrompt = promptTotal ?? 0;
  const cacheRead = Math.min(cached ?? 0, rawPrompt);
  const inputTokens = Math.max(0, rawPrompt - cacheRead);
  const outputTokens = (candidates ?? 0) + (thoughts ?? 0);
  const totalTokens = total ?? rawPrompt + outputTokens;
  return {
    inputTokens,
    outputTokens,
    totalTokens,
    ...cacheRead > 0 ? { cacheReadTokens: cacheRead } : {},
    ...thoughts !== void 0 && thoughts > 0 ? { reasoningTokens: thoughts } : {}
  };
}
function mapGeminiFinishReason(finishReason, hasToolCalls) {
  if (finishReason === "MAX_TOKENS") return "max-tokens";
  if (hasToolCalls) return "tool-calls";
  return "stop";
}
function serializeFunctionCallArgs(args) {
  if (typeof args === "string") return args === "" ? "{}" : args;
  if (isRecord(args)) return JSON.stringify(args);
  return "{}";
}
var GeminiStreamParser = class {
  nextToolSlot = 0;
  hasToolCalls = false;
  latestUsage = null;
  finishReason = null;
  finished = false;
  hasThoughtSignature = false;
  replayParts = [];
  appendTextReplay(text, thought, signature) {
    if (signature !== null) this.hasThoughtSignature = true;
    const prev = this.replayParts[this.replayParts.length - 1];
    if (prev !== void 0 && "text" in prev && Boolean(prev.thought) === thought && (signature === null || prev.thoughtSignature === void 0 || prev.thoughtSignature === signature)) {
      prev.text += text;
      if (signature !== null) prev.thoughtSignature = signature;
      return;
    }
    if (text !== "" || signature !== null) {
      this.replayParts.push({
        text,
        ...thought ? { thought: true } : {},
        ...signature !== null ? { thoughtSignature: signature } : {}
      });
    }
  }
  buildReplayState() {
    if (!this.hasThoughtSignature || this.replayParts.length === 0) return void 0;
    return { protocol: "gemini", parts: this.replayParts };
  }
  push(event) {
    const raw = event.data.trim();
    if (raw === "" || raw === "[DONE]") return [];
    const parsed = parseJsonRecord(raw);
    if (parsed === null) return [];
    if (isRecord(parsed.error)) {
      const err = parsed.error;
      const status = asFiniteNumber(err.code) ?? void 0;
      const message = asNonEmptyString(err.message) ?? "Gemini upstream stream error";
      const code = asNonEmptyString(err.status) ?? void 0;
      return [
        {
          kind: "error",
          error: {
            ...status !== void 0 ? { status } : {},
            message,
            ...code !== void 0 ? { code } : {}
          }
        }
      ];
    }
    const out = [];
    const usage = parseGeminiUsage(parsed.usageMetadata);
    if (usage !== null) {
      this.latestUsage = usage;
      out.push({ kind: "usage", usage });
    }
    const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
    const first = isRecord(candidates[0]) ? candidates[0] : null;
    if (first === null) return out;
    const content = isRecord(first.content) ? first.content : null;
    const parts = content !== null && Array.isArray(content.parts) ? content.parts : [];
    for (const rawPart of parts) {
      if (!isRecord(rawPart)) continue;
      const signature = asNonEmptyString(rawPart.thoughtSignature);
      if (typeof rawPart.text === "string") {
        const isThought = rawPart.thought === true;
        this.appendTextReplay(rawPart.text, isThought, signature);
        if (rawPart.text.length > 0) {
          out.push({
            kind: isThought ? "reasoning-delta" : "text-delta",
            text: rawPart.text
          });
        }
        continue;
      }
      if (isRecord(rawPart.functionCall)) {
        const fc = rawPart.functionCall;
        const name2 = asNonEmptyString(fc.name);
        if (name2 === null) continue;
        const slotIndex = this.nextToolSlot++;
        const id = asNonEmptyString(fc.id) ?? `gemini_call_${slotIndex}`;
        const argsJson = serializeFunctionCallArgs(fc.args);
        const argsObj = isRecord(fc.args) ? { ...fc.args } : parseJsonRecord(argsJson) ?? {};
        if (signature !== null) this.hasThoughtSignature = true;
        this.replayParts.push({
          functionCall: { id, name: name2, args: argsObj },
          ...signature !== null ? { thoughtSignature: signature } : {}
        });
        this.hasToolCalls = true;
        out.push({
          kind: "tool-call-delta",
          slotIndex,
          id,
          name: name2,
          argumentsDelta: argsJson
        });
      }
    }
    const rawFinish = asNonEmptyString(first.finishReason);
    if (rawFinish !== null) {
      if (rawFinish === "MALFORMED_FUNCTION_CALL" && !this.hasToolCalls && this.replayParts.length === 0) {
        out.push({
          kind: "error",
          error: {
            message: asNonEmptyString(first.finishMessage) ?? "Gemini returned MALFORMED_FUNCTION_CALL",
            code: "MALFORMED_FUNCTION_CALL"
          }
        });
        this.finished = true;
        return out;
      }
      this.finishReason = mapGeminiFinishReason(rawFinish, this.hasToolCalls);
    }
    return out;
  }
  finish() {
    if (this.finished) return [];
    this.finished = true;
    const out = [];
    if (this.latestUsage !== null) {
      out.push({ kind: "usage", usage: this.latestUsage });
    }
    if (this.finishReason !== null) {
      const replayState = this.buildReplayState();
      out.push({
        kind: "finish",
        reason: this.finishReason,
        ...replayState !== void 0 ? { replayState } : {}
      });
    }
    return out;
  }
};
var geminiGenerateContentDriver = {
  protocol: "gemini",
  encodeRequest(input) {
    const { systemInstruction, contents } = encodeMessages2(input.messages);
    const rawGenConfig = isRecord(input.modelParams) && isRecord(input.modelParams.generationConfig) ? input.modelParams.generationConfig : void 0;
    const generationConfig = modelDefaults(rawGenConfig, PROTECTED_GENERATION_KEYS);
    if (typeof input.maxOutputTokens === "number" && input.maxOutputTokens > 0) {
      generationConfig.maxOutputTokens = input.maxOutputTokens;
    }
    if (typeof input.temperature === "number" && Number.isFinite(input.temperature)) {
      generationConfig.temperature = input.temperature;
    }
    if (Array.isArray(input.stop) && input.stop.length > 0) {
      generationConfig.stopSequences = [...input.stop];
    }
    const thinkingConfig = buildThinkingConfig(
      input.model,
      input.isReasoning,
      input.reasoningEffort
    );
    if (thinkingConfig !== void 0) {
      generationConfig.thinkingConfig = thinkingConfig;
    }
    const body = modelDefaults(input.modelParams, PROTECTED_KEYS2);
    body.model = input.model;
    body.stream = true;
    if (systemInstruction !== void 0) body.systemInstruction = systemInstruction;
    body.contents = contents;
    if (Object.keys(generationConfig).length > 0) {
      body.generationConfig = generationConfig;
    }
    if (input.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: input.tools.map((tool) => {
            const parameters = convertJsonSchemaToGeminiOpenApiSchema(tool.parameters, true);
            return {
              name: tool.name,
              description: tool.description,
              ...parameters !== void 0 ? { parameters } : {}
            };
          })
        }
      ];
    }
    return {
      path: GEMINI_CONTENTS_PATH,
      headers: {},
      body
    };
  },
  createStreamParser() {
    return new GeminiStreamParser();
  }
};

// src/protocol/drivers/openai-common.ts
function imageDataUrl(part) {
  return `data:${part.mediaType};base64,${part.base64Data}`;
}
function parseOpenAiUsage(raw, api) {
  if (!isRecord(raw)) return null;
  const input = toNonNegInt(api === "chat" ? raw.prompt_tokens : raw.input_tokens);
  const output = toNonNegInt(api === "chat" ? raw.completion_tokens : raw.output_tokens);
  const total = toNonNegInt(raw.total_tokens);
  if (input === void 0 && output === void 0 && total === void 0) return null;
  const inputDetails = api === "chat" ? raw.prompt_tokens_details : raw.input_tokens_details;
  const outputDetails = api === "chat" ? raw.completion_tokens_details : raw.output_tokens_details;
  const cached = isRecord(inputDetails) ? toNonNegInt(inputDetails.cached_tokens) : void 0;
  const reasoning = isRecord(outputDetails) ? toNonNegInt(outputDetails.reasoning_tokens) : void 0;
  const totalInput = input ?? 0;
  const cacheRead = Math.min(cached ?? 0, totalInput);
  const outputTokens = output ?? 0;
  return {
    inputTokens: Math.max(0, totalInput - cacheRead),
    outputTokens,
    totalTokens: total ?? totalInput + outputTokens,
    ...cacheRead > 0 ? { cacheReadTokens: cacheRead } : {},
    ...reasoning !== void 0 && reasoning > 0 ? { reasoningTokens: reasoning } : {}
  };
}

// src/protocol/drivers/openai-chat.ts
var OPENAI_CHAT_COMPLETIONS_PATH = "/v1/chat/completions";
var PROTECTED_KEYS3 = /* @__PURE__ */ new Set([
  "model",
  "messages",
  "tools",
  "stream",
  "stream_options",
  "max_tokens"
]);
function toOpenAiParts(parts) {
  const out = [];
  for (const part of parts) {
    if (part.type === "text") {
      if (part.text !== "") out.push({ type: "text", text: part.text });
    } else {
      out.push({
        type: "image_url",
        image_url: { url: imageDataUrl(part) }
      });
    }
  }
  return out;
}
function encodeMessages3(messages) {
  const out = [];
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (msg.role === "system") {
      if (msg.text !== "") out.push({ role: "system", content: msg.text });
      continue;
    }
    if (msg.role === "assistant") {
      if (msg.toolCalls.length > 0) {
        out.push({
          role: "assistant",
          content: msg.text,
          ...msg.reasoning !== void 0 && msg.reasoning !== "" ? { reasoning_content: msg.reasoning } : {},
          tool_calls: msg.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: tc.arguments }
          }))
        });
      } else if (msg.text !== "") {
        out.push({ role: "assistant", content: msg.text });
      }
      continue;
    }
    if (msg.role === "tool") {
      const trailingImages = [];
      let j = i;
      while (j < messages.length) {
        const toolMsg = messages[j];
        if (toolMsg?.role !== "tool") break;
        out.push({
          role: "tool",
          tool_call_id: toolMsg.toolCallId,
          content: joinText(toolMsg.parts)
        });
        for (const p of toolMsg.parts) {
          if (p.type === "image") {
            trailingImages.push({
              type: "image_url",
              image_url: { url: imageDataUrl(p) }
            });
          }
        }
        j += 1;
      }
      i = j - 1;
      if (trailingImages.length > 0) {
        out.push({
          role: "user",
          content: [
            { type: "text", text: "Attached image(s) from tool result:" },
            ...trailingImages
          ]
        });
      }
      continue;
    }
    const hasImage = msg.parts.some((p) => p.type === "image");
    if (hasImage) {
      out.push({ role: "user", content: toOpenAiParts(msg.parts) });
    } else {
      const text = joinText(msg.parts);
      if (text !== "") out.push({ role: "user", content: text });
    }
  }
  return out;
}
function mapFinishReason(raw, hadToolCalls) {
  if (raw === "tool_calls" || raw === "function_call") return "tool-calls";
  if (raw === "length") return "max-tokens";
  if (hadToolCalls && raw === "stop") return "tool-calls";
  return "stop";
}
var OpenAiChatStreamParser = class {
  sawToolCalls = false;
  push(event) {
    const parsed = parseJsonRecord(event.data);
    if (parsed === null) return [];
    if (parsed.error !== void 0 && parsed.error !== null) {
      return [{ kind: "error", error: parseUpstreamErrorText(event.data) }];
    }
    const out = [];
    const usage = parseOpenAiUsage(parsed.usage, "chat");
    if (usage !== null) {
      out.push({ kind: "usage", usage });
    }
    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const first = isRecord(choices[0]) ? choices[0] : null;
    if (first === null) return out;
    const delta = isRecord(first.delta) ? first.delta : null;
    if (delta !== null) {
      const reasoning = typeof delta.reasoning_content === "string" && delta.reasoning_content !== "" ? delta.reasoning_content : typeof delta.reasoning === "string" && delta.reasoning !== "" ? delta.reasoning : void 0;
      if (reasoning !== void 0) {
        out.push({ kind: "reasoning-delta", text: reasoning });
      }
      if (typeof delta.content === "string" && delta.content !== "") {
        out.push({ kind: "text-delta", text: delta.content });
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const rawTc of delta.tool_calls) {
          if (!isRecord(rawTc)) continue;
          this.sawToolCalls = true;
          const slotIndex = toNonNegInt(rawTc.index) ?? 0;
          const id = asNonEmptyString(rawTc.id) ?? void 0;
          const fn = isRecord(rawTc.function) ? rawTc.function : null;
          const name2 = asNonEmptyString(fn?.name) ?? void 0;
          const argumentsDelta = typeof fn?.arguments === "string" ? fn.arguments : "";
          out.push({
            kind: "tool-call-delta",
            slotIndex,
            ...id !== void 0 ? { id } : {},
            ...name2 !== void 0 ? { name: name2 } : {},
            argumentsDelta
          });
        }
      }
    }
    const finishReason = asNonEmptyString(first.finish_reason);
    if (finishReason !== null) {
      out.push({ kind: "finish", reason: mapFinishReason(finishReason, this.sawToolCalls) });
    }
    return out;
  }
  finish() {
    return [];
  }
};
var openAiChatDriver = {
  protocol: "openai/chat-completions",
  encodeRequest(input) {
    const body = modelDefaults(input.modelParams, PROTECTED_KEYS3);
    body.model = input.model;
    body.messages = encodeMessages3(input.messages);
    body.stream = true;
    body.stream_options = { include_usage: true };
    if (input.sessionId !== void 0 && input.sessionId !== "" && body.prompt_cache_key === void 0) {
      body.prompt_cache_key = input.sessionId;
    }
    if (input.tools.length > 0) {
      body.tools = input.tools.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters
        }
      }));
    }
    if (input.maxOutputTokens !== void 0 && input.maxOutputTokens > 0) {
      body.max_tokens = input.maxOutputTokens;
    }
    if (typeof input.temperature === "number" && Number.isFinite(input.temperature)) {
      body.temperature = input.temperature;
    }
    if (input.stop !== void 0 && input.stop.length > 0) {
      body.stop = [...input.stop];
    }
    if (input.isReasoning && input.reasoningEffort !== void 0) {
      body.reasoning_effort = input.reasoningEffort;
    }
    return {
      path: OPENAI_CHAT_COMPLETIONS_PATH,
      headers: {},
      body
    };
  },
  createStreamParser() {
    return new OpenAiChatStreamParser();
  }
};

// src/protocol/drivers/openai-responses.ts
var OPENAI_RESPONSES_PATH = "/v1/responses";
var PROTECTED_KEYS4 = /* @__PURE__ */ new Set([
  "model",
  "instructions",
  "input",
  "tools",
  "stream",
  "store",
  "max_output_tokens",
  "reasoning_effort"
]);
function normalizeReasoningItem(raw) {
  if (!isRecord(raw) || raw.type !== "reasoning") return null;
  const id = asNonEmptyString(raw.id) ?? void 0;
  const encrypted = asNonEmptyString(raw.encrypted_content) ?? void 0;
  const rawSummary = Array.isArray(raw.summary) ? raw.summary.filter((entry) => isRecord(entry)) : [];
  const rawContent = Array.isArray(raw.content) ? raw.content.filter((entry) => isRecord(entry)) : [];
  if (id === void 0 && encrypted === void 0 && rawSummary.length === 0 && rawContent.length === 0) {
    return null;
  }
  return {
    type: "reasoning",
    ...id !== void 0 ? { id } : {},
    ...encrypted !== void 0 ? { encrypted_content: encrypted } : {},
    summary: rawSummary.map((entry) => ({ ...entry })),
    ...rawContent.length > 0 ? { content: rawContent.map((entry) => ({ ...entry })) } : {}
  };
}
function extractResponsesReasoningItems(replayState) {
  const payload = replayPayload(replayState, "openai/responses");
  if (!Array.isArray(payload?.reasoningItems)) return [];
  const out = [];
  for (const item of payload.reasoningItems) {
    const normalized = normalizeReasoningItem(item);
    if (normalized !== null) out.push(normalized);
  }
  return out;
}
function encodeInputParts(parts) {
  const out = [];
  for (const part of parts) {
    if (part.type === "text") {
      if (part.text !== "") out.push({ type: "input_text", text: part.text });
    } else {
      out.push({
        type: "input_image",
        image_url: imageDataUrl(part)
      });
    }
  }
  return out;
}
function encodeMessages4(messages, statelessReasoningSummary = false) {
  const systemParts = [];
  const input = [];
  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.text !== "") systemParts.push(msg.text);
      continue;
    }
    if (msg.role === "user") {
      const content = encodeInputParts(msg.parts);
      if (content.length > 0) {
        input.push({ type: "message", role: "user", content });
      }
      continue;
    }
    if (msg.role === "assistant") {
      if (!statelessReasoningSummary) {
        for (const reasoningItem of extractResponsesReasoningItems(msg.replayState)) {
          input.push(reasoningItem);
        }
      }
      if (msg.text !== "") {
        input.push({
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: msg.text }]
        });
      }
      for (const tc of msg.toolCalls) {
        input.push({
          type: "function_call",
          call_id: tc.id,
          name: tc.name,
          arguments: tc.arguments
        });
      }
      continue;
    }
    if (msg.role === "tool") {
      const hasImage = msg.parts.some((p) => p.type === "image");
      const output = hasImage ? encodeInputParts(msg.parts) : joinText(msg.parts);
      input.push({
        type: "function_call_output",
        call_id: msg.toolCallId,
        output
      });
    }
  }
  return {
    instructions: systemParts.join("\n\n"),
    input
  };
}
var OpenAiResponsesStreamParser = class {
  slotByOutputIndex = /* @__PURE__ */ new Map();
  slotByItemId = /* @__PURE__ */ new Map();
  reasoningItems = [];
  seenReasoningIds = /* @__PURE__ */ new Set();
  seenAnonymousReasoning = /* @__PURE__ */ new Set();
  nextSlot = 0;
  sawFunctionCall = false;
  recordReasoningItem(raw) {
    const normalized = normalizeReasoningItem(raw);
    if (normalized === null) return;
    if (normalized.id !== void 0) {
      if (this.seenReasoningIds.has(normalized.id)) return;
      this.seenReasoningIds.add(normalized.id);
    } else {
      const key = JSON.stringify(normalized);
      if (this.seenAnonymousReasoning.has(key)) return;
      this.seenAnonymousReasoning.add(key);
    }
    this.reasoningItems.push(normalized);
  }
  buildReplayState() {
    const useful = this.reasoningItems.filter(
      (item) => item.encrypted_content !== void 0 || item.id !== void 0 || item.content !== void 0 && item.content.length > 0
    );
    return useful.length > 0 ? { protocol: "openai/responses", reasoningItems: useful } : void 0;
  }
  push(event) {
    const parsed = parseJsonRecord(event.data);
    if (parsed === null) return [];
    const type = asNonEmptyString(parsed.type) ?? event.event ?? "";
    if (type === "error" || type === "response.failed") {
      const responseRec = isRecord(parsed.response) ? parsed.response : null;
      const errSource = responseRec?.error !== void 0 ? JSON.stringify({ error: responseRec.error }) : event.data;
      return [{ kind: "error", error: parseUpstreamErrorText(errSource) }];
    }
    if ((type === "response.reasoning_summary_text.delta" || type === "response.reasoning_text.delta") && typeof parsed.delta === "string" && parsed.delta !== "") {
      return [{ kind: "reasoning-delta", text: parsed.delta }];
    }
    if (type === "response.output_text.delta" && typeof parsed.delta === "string" && parsed.delta !== "") {
      return [{ kind: "text-delta", text: parsed.delta }];
    }
    if (type === "response.output_item.added") {
      const item = isRecord(parsed.item) ? parsed.item : null;
      if (item !== null && item.type === "function_call") {
        this.sawFunctionCall = true;
        const slotIndex = this.nextSlot;
        this.nextSlot += 1;
        const outputIndex = toNonNegInt(parsed.output_index);
        if (outputIndex !== void 0) this.slotByOutputIndex.set(outputIndex, slotIndex);
        const itemId = asNonEmptyString(item.id);
        if (itemId !== null) this.slotByItemId.set(itemId, slotIndex);
        const callId = asNonEmptyString(item.call_id) ?? itemId ?? void 0;
        const name2 = asNonEmptyString(item.name) ?? void 0;
        return [
          {
            kind: "tool-call-delta",
            slotIndex,
            ...callId !== void 0 ? { id: callId } : {},
            ...name2 !== void 0 ? { name: name2 } : {},
            argumentsDelta: ""
          }
        ];
      }
      return [];
    }
    if (type === "response.function_call_arguments.delta" && typeof parsed.delta === "string") {
      const outputIndex = toNonNegInt(parsed.output_index);
      const itemId = asNonEmptyString(parsed.item_id);
      const slotIndex = (itemId !== null ? this.slotByItemId.get(itemId) : void 0) ?? (outputIndex !== void 0 ? this.slotByOutputIndex.get(outputIndex) : void 0);
      if (slotIndex !== void 0) {
        return [{ kind: "tool-call-delta", slotIndex, argumentsDelta: parsed.delta }];
      }
      return [];
    }
    if (type === "response.output_item.done") {
      this.recordReasoningItem(parsed.item);
      return [];
    }
    if (type === "response.completed" || type === "response.incomplete") {
      const responseRec = isRecord(parsed.response) ? parsed.response : null;
      if (Array.isArray(responseRec?.output)) {
        for (const outItem of responseRec.output) {
          this.recordReasoningItem(outItem);
        }
      }
      const out = [];
      const usage = parseOpenAiUsage(responseRec?.usage, "responses");
      if (usage !== null) {
        out.push({ kind: "usage", usage });
      }
      const incompleteDetails = isRecord(responseRec?.incomplete_details) ? responseRec.incomplete_details : null;
      const incompleteReason = asNonEmptyString(incompleteDetails?.reason);
      const reason = type === "response.incomplete" && incompleteReason === "max_output_tokens" ? "max-tokens" : this.sawFunctionCall ? "tool-calls" : "stop";
      const replayState = this.buildReplayState();
      out.push({
        kind: "finish",
        reason,
        ...replayState !== void 0 ? { replayState } : {}
      });
      return out;
    }
    return [];
  }
  finish() {
    return [];
  }
};
var openAiResponsesDriver = {
  protocol: "openai/responses",
  encodeRequest(input) {
    const statelessSummary = input.statelessReasoningSummary === true;
    const responsesReasoningText = input.responsesReasoningText === true;
    const { instructions, input: wireInput } = encodeMessages4(input.messages, statelessSummary);
    const body = modelDefaults(input.modelParams, PROTECTED_KEYS4);
    body.model = input.model;
    body.input = wireInput;
    body.stream = true;
    body.store = false;
    if (input.sessionId !== void 0 && input.sessionId !== "" && body.prompt_cache_key === void 0) {
      body.prompt_cache_key = input.sessionId;
    }
    if (instructions !== "") {
      body.instructions = instructions;
    }
    if (input.tools.length > 0) {
      body.tools = input.tools.map((tool) => ({
        type: "function",
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters
      }));
    }
    if (input.maxOutputTokens !== void 0 && input.maxOutputTokens > 0) {
      body.max_output_tokens = input.maxOutputTokens;
    }
    if (typeof input.temperature === "number" && Number.isFinite(input.temperature)) {
      body.temperature = input.temperature;
    }
    if (input.isReasoning) {
      if (statelessSummary || responsesReasoningText) {
        if (input.reasoningEffort !== void 0) {
          body.reasoning = { effort: input.reasoningEffort };
        }
      } else {
        if (input.reasoningEffort !== void 0) {
          body.reasoning = { effort: input.reasoningEffort, summary: "auto" };
        }
        const existingInclude = Array.isArray(body.include) ? [...body.include] : [];
        if (!existingInclude.includes("reasoning.encrypted_content")) {
          existingInclude.push("reasoning.encrypted_content");
        }
        body.include = existingInclude;
      }
    }
    return {
      path: OPENAI_RESPONSES_PATH,
      headers: {},
      body
    };
  },
  createStreamParser() {
    return new OpenAiResponsesStreamParser();
  }
};

// src/protocol/drivers/index.ts
var DRIVERS = Object.freeze({
  "anthropic/messages": anthropicMessagesDriver,
  "openai/chat-completions": openAiChatDriver,
  "openai/responses": openAiResponsesDriver,
  gemini: geminiGenerateContentDriver
});
function driverForProtocol(protocol) {
  return DRIVERS[protocol];
}

// src/protocol/headers.ts
import crypto3 from "node:crypto";
var DESKTOP_CLIENT_REQUEST_SOURCE = "qwenwork_desktop";
function resolveDeviceType(platform = process.platform) {
  switch (platform) {
    case "win32":
      return "windows";
    case "darwin":
      return "macos";
    case "linux":
      return "linux";
    default:
      return "unknown";
  }
}
function buildGatewayClientHeaders(site, opts = {}) {
  return {
    Accept: "application/json",
    "User-Agent": `qwenwork/${site.appVersion}`,
    "X-QwenWork-Version": site.appVersion,
    "X-QwenWork-Release-Version": site.appReleaseVersion,
    "X-QwenWork-Build": site.appBuild,
    "X-QwenWork-Platform": process.platform,
    "X-QwenWork-Arch": process.arch,
    "X-QwenWork-Channel": "stable",
    "X-QwenWork-App-Mode": opts.appModeId ?? site.appMode,
    ...opts.token ? { Authorization: `Bearer ${opts.token}` } : {}
  };
}
function buildMaasRequestHeaders(params) {
  const requestId = params.requestId ?? crypto3.randomUUID();
  const traceId = params.traceId ?? crypto3.randomUUID().replaceAll("-", "");
  return {
    ...params.extraHeaders,
    Authorization: `Bearer ${params.token}`,
    "Content-Type": "application/json",
    Accept: params.accept ?? "text/event-stream",
    "x-session-id": params.sessionId,
    "x-mm-client-request-id": requestId,
    "x-mm-client-trace-id": traceId,
    "x-mm-client-request-source": DESKTOP_CLIENT_REQUEST_SOURCE,
    "x-mm-device-type": resolveDeviceType(),
    ...params.requestSetId ? { "x-mm-request-set": params.requestSetId } : {},
    ...params.taskType ? { "x-mm-client-request-task-type": params.taskType } : {},
    ...params.userAgent ? { "User-Agent": params.userAgent } : {}
  };
}

// src/protocol/maas/session-broker.ts
import crypto4 from "node:crypto";

// src/protocol/request.ts
function requestText(options, send) {
  return withRequestTimeout(options, async (signal) => {
    const response = await send(signal);
    const text = await readResponseText(response, { signal, maxBytes: options.maxBytes });
    return { response, text };
  });
}
async function requestJson(options) {
  const {
    label,
    operation,
    url,
    init,
    fetchImpl,
    timeoutMs = 15e3,
    maxBytes,
    signal,
    networkErrorCode = QwenErrorCode.API_ERROR,
    unauthorizedCode = QwenErrorCode.API_UNAUTHORIZED,
    clientErrorCode,
    clientErrorStatuses,
    httpErrorCode = QwenErrorCode.API_ERROR,
    schemaErrorCode = QwenErrorCode.SCHEMA_INVALID
  } = options;
  let response;
  let text;
  try {
    ({ response, text } = await requestText(
      { label, timeoutMs, signal, maxBytes },
      (reqSignal) => (fetchImpl ?? globalThis.fetch)(url, { ...init, signal: reqSignal })
    ));
  } catch (error) {
    if (error instanceof QwenError) throw error;
    throw new QwenError(networkErrorCode, `${operation}\u5931\u8D25\uFF08\u7F51\u7EDC\u9519\u8BEF\uFF09\uFF1A${redactSecrets(error)}`, {
      cause: error,
      retryable: true
    });
  }
  if (!response.ok) {
    const status = response.status;
    const snippet = redactSecrets(text, 200);
    if (clientErrorCode !== void 0) {
      const matched = clientErrorStatuses !== void 0 ? clientErrorStatuses.includes(status) : status >= 400 && status < 500;
      if (matched) {
        throw new QwenError(clientErrorCode, `${operation}\u5931\u8D25\uFF08HTTP ${status}\uFF09\uFF1A${snippet}`, {
          status,
          retryable: false
        });
      }
    } else if (status === 401 || status === 403) {
      throw new QwenError(unauthorizedCode, `${operation}\u9274\u6743\u5931\u8D25\uFF08HTTP ${status}\uFF09\uFF1A${snippet}`, {
        status,
        retryable: false
      });
    }
    throw new QwenError(httpErrorCode, `${operation}\u5931\u8D25\uFF08HTTP ${status}\uFF09\uFF1A${snippet}`, {
      status,
      retryable: status >= 500 || status === 429
    });
  }
  try {
    return { response, data: JSON.parse(text) };
  } catch (error) {
    throw new QwenError(schemaErrorCode, `${operation}\u54CD\u5E94\u4E0D\u662F\u5408\u6CD5 JSON\u3002`, { cause: error });
  }
}

// src/protocol/maas/session-broker.ts
var DESKTOP_SESSIONS_PATH = "/api/desktop-sessions";
var ACCESS_TOKEN_EXCHANGE_PATH = "/v1/access-tokens/exchange";
var DEFAULT_SESSION_SCOPE = "__default__";
var DEFAULT_REFRESH_LEAD_MS = 6e5;
var ROTATION_RETRY_DELAY_MS = 3e4;
function fingerprintToken(token) {
  return crypto4.createHash("sha256").update(token).digest("hex").slice(0, 16);
}
function normalizeMaasBaseUrl(raw) {
  const trimmed = raw.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/v1") ? trimmed.slice(0, -3) : trimmed;
}
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function normalizeDesktopSessionUuid(sessionId) {
  const trimmed = sessionId?.trim();
  if (!trimmed) return void 0;
  if (UUID_RE.test(trimmed)) return trimmed.toLowerCase();
  const digest = crypto4.createHash("sha256").update(`dsh-qwenwork-session:${trimmed}`).digest();
  digest[6] = digest[6] & 15 | 80;
  digest[8] = digest[8] & 63 | 128;
  const hex = digest.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
function normalizeSessionKey(sessionId) {
  return normalizeDesktopSessionUuid(sessionId) ?? DEFAULT_SESSION_SCOPE;
}
function computeRefreshLeadMs(ttlMs) {
  return ttlMs > 0 ? Math.floor(ttlMs / 2) : DEFAULT_REFRESH_LEAD_MS;
}
var SessionCache = class {
  entries = /* @__PURE__ */ new Map();
  inflight = /* @__PURE__ */ new Map();
  lastKnownBaseUrl;
  identityScope;
  ensureIdentityScope(scope) {
    if (this.identityScope === scope) return;
    this.entries.clear();
    this.inflight.clear();
    this.identityScope = scope;
  }
  invalidate(scope, credentialId) {
    if (credentialId === void 0 || this.entries.get(scope)?.credential.credentialId === credentialId) {
      this.entries.delete(scope);
    }
  }
};
var MaasSessionBroker = class {
  siteId;
  getHostToken;
  resolveFetch;
  timeoutMs;
  now;
  cache = new SessionCache();
  constructor(options) {
    this.siteId = options.siteId;
    this.getHostToken = options.getHostToken;
    this.resolveFetch = options.fetchForEndpoint ?? (() => options.fetchImpl ?? globalThis.fetch);
    this.timeoutMs = options.timeoutMs ?? 15e3;
    this.now = options.now ?? Date.now;
  }
  getLastKnownBaseUrl() {
    return this.cache.lastKnownBaseUrl;
  }
  async acquire(params = {}) {
    const cache = this.cache;
    const host = await this.getHostToken();
    cache.ensureIdentityScope(host.identityScopeKey);
    const scope = normalizeSessionKey(params.sessionId);
    if (params.rejectedCredentialId !== void 0) {
      cache.invalidate(scope, params.rejectedCredentialId);
    }
    const cached = cache.entries.get(scope);
    if (cached !== void 0 && this.isUsable(cached)) {
      return cached.credential;
    }
    const pending = cache.inflight.get(scope);
    if (pending !== void 0) {
      return pending;
    }
    const run = this.resolveFresh(params.sessionId, cached?.credential, host, params.signal).then((next) => {
      if (cache.inflight.get(scope) === run) {
        cache.entries.set(scope, next);
        cache.lastKnownBaseUrl = next.credential.baseUrl;
      }
      return next.credential;
    }).finally(() => {
      if (cache.inflight.get(scope) === run) {
        cache.inflight.delete(scope);
      }
    });
    cache.inflight.set(scope, run);
    return run;
  }
  invalidate(sessionId, credentialId) {
    this.cache.invalidate(normalizeSessionKey(sessionId), credentialId);
  }
  clear() {
    this.cache = new SessionCache();
  }
  isExpired(cred) {
    return cred.expiresAtMs > 0 && cred.expiresAtMs <= this.now();
  }
  isUsable({ credential: cred, retryAfter = 0 }) {
    if (cred.expiresAtMs === 0) return true;
    if (this.isExpired(cred)) return false;
    if (retryAfter > this.now()) return true;
    return cred.expiresAtMs - this.now() > computeRefreshLeadMs(cred.ttlMs);
  }
  async resolveFresh(requestedSessionId, existing, host, signal) {
    if (existing !== void 0 && !this.isExpired(existing) && existing.ttlMs > 0) {
      const exchanged = await this.exchange(existing, signal);
      if (exchanged.status === "success") {
        return { credential: exchanged.credential };
      }
      if (exchanged.status === "unavailable") {
        return { credential: existing, retryAfter: this.now() + ROTATION_RETRY_DELAY_MS };
      }
    }
    return { credential: await this.mint(host.endpoint, host.token, requestedSessionId, signal) };
  }
  async mint(gatewayOrigin, hostToken, requestedSessionId, signal) {
    const site = siteOf(this.siteId);
    const sessionUuid = normalizeDesktopSessionUuid(requestedSessionId);
    const requestBody = sessionUuid ? { session_id: sessionUuid } : {};
    const { data: parsed } = await requestJson({
      label: "desktop-sessions",
      operation: "\u7B7E\u53D1 MaaS \u4F1A\u8BDD\u4EE4\u724C",
      url: `${gatewayOrigin}${DESKTOP_SESSIONS_PATH}`,
      init: {
        method: "POST",
        headers: {
          ...buildGatewayClientHeaders(site, { token: hostToken }),
          "Content-Type": "application/json"
        },
        body: JSON.stringify(requestBody)
      },
      fetchImpl: this.resolveFetch(gatewayOrigin),
      timeoutMs: this.timeoutMs,
      maxBytes: 128 * 1024,
      signal,
      networkErrorCode: QwenErrorCode.MAAS_MINT_FAILED,
      httpErrorCode: QwenErrorCode.MAAS_MINT_FAILED,
      schemaErrorCode: QwenErrorCode.MAAS_MINT_FAILED
    });
    if (!isRecord(parsed)) {
      throw new QwenError(QwenErrorCode.MAAS_MINT_FAILED, "MaaS \u7B7E\u53D1\u54CD\u5E94\u683C\u5F0F\u65E0\u6548\u3002");
    }
    const accessToken = asNonEmptyString(parsed.access_token);
    const sessionId = asNonEmptyString(parsed.session_id);
    const baseUrlRaw = asNonEmptyString(parsed.base_url);
    if (accessToken === null) {
      throw new QwenError(QwenErrorCode.MAAS_MINT_FAILED, "MaaS \u7B7E\u53D1\u54CD\u5E94\u7F3A\u5C11 access_token\u3002");
    }
    if (sessionId === null) {
      throw new QwenError(QwenErrorCode.MAAS_MINT_FAILED, "MaaS \u7B7E\u53D1\u54CD\u5E94\u7F3A\u5C11 session_id\u3002");
    }
    if (sessionUuid && sessionUuid !== sessionId.toLowerCase()) {
      throw new QwenError(
        QwenErrorCode.MAAS_MINT_FAILED,
        "MaaS \u7B7E\u53D1\u54CD\u5E94\u8FD4\u56DE\u7684 session_id \u4E0E\u8BF7\u6C42\u4E0D\u4E00\u81F4\u3002"
      );
    }
    if (baseUrlRaw === null) {
      throw new QwenError(QwenErrorCode.MAAS_MINT_FAILED, "MaaS \u7B7E\u53D1\u54CD\u5E94\u7F3A\u5C11 base_url\u3002");
    }
    const expiresAtMs = asFiniteNumber(parsed.expires_at_ms) ?? 0;
    const ttlMs = asFiniteNumber(parsed.ttl_ms) ?? 0;
    return {
      credentialId: fingerprintToken(accessToken),
      accessToken,
      baseUrl: normalizeMaasBaseUrl(baseUrlRaw),
      sessionId,
      expiresAtMs,
      ttlMs
    };
  }
  async exchange(current, signal) {
    const url = `${current.baseUrl}${ACCESS_TOKEN_EXCHANGE_PATH}`;
    const fetchImpl = this.resolveFetch(current.baseUrl);
    try {
      const { response, text } = await requestText(
        { label: "access-tokens/exchange", timeoutMs: this.timeoutMs, signal, maxBytes: 64 * 1024 },
        (reqSignal) => fetchImpl(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${current.accessToken}`,
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({ ttl_ms: current.ttlMs }),
          signal: reqSignal
        })
      );
      if (!response.ok) {
        return { status: response.status === 401 ? "rejected" : "unavailable" };
      }
      const parsed = JSON.parse(text);
      if (!isRecord(parsed)) return { status: "unavailable" };
      const accessToken = asNonEmptyString(parsed.access_token);
      const expiresAtMs = asFiniteNumber(parsed.expires_at) ?? 0;
      if (accessToken === null || expiresAtMs <= 0) {
        return { status: "unavailable" };
      }
      return {
        status: "success",
        credential: {
          ...current,
          credentialId: fingerprintToken(accessToken),
          accessToken,
          expiresAtMs
        }
      };
    } catch {
      return { status: "unavailable" };
    }
  }
};

// src/protocol/tools/web-search.ts
var MAAS_WEB_SEARCH_PATH = "/v1/tools/web-search";
var RECENCY_BY_RANGE = Object.freeze({
  day: "oneDay",
  week: "oneWeek",
  month: "oneMonth"
});
async function runMaasWebSearch(options) {
  const query = Array.from(options.query.trim()).slice(0, 70).join("");
  if (query === "") {
    throw new QwenError(QwenErrorCode.API_ERROR, "\u641C\u7D22\u5173\u952E\u8BCD\u4E0D\u80FD\u4E3A\u7A7A\u3002");
  }
  const maxResults = Math.max(1, Math.min(50, Math.floor(options.maxResults ?? 5)));
  const count = Math.min(50, Math.max(10, Math.ceil(maxResults / 10) * 10));
  const { data: parsed } = await requestJson({
    label: "web-search",
    operation: "QwenWork Web Search",
    url: `${options.maasBaseUrl}${MAAS_WEB_SEARCH_PATH}`,
    init: {
      method: "POST",
      headers: buildMaasRequestHeaders({
        token: options.accessToken,
        sessionId: options.sessionId,
        accept: "application/json",
        userAgent: "QwenWork WebSearch"
      }),
      body: JSON.stringify({
        query,
        count,
        ...options.timeRange && RECENCY_BY_RANGE[options.timeRange] !== void 0 ? { recency: RECENCY_BY_RANGE[options.timeRange] } : {}
      })
    },
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs ?? 2e4,
    signal: options.signal
  });
  const rec = isRecord(parsed) ? parsed : {};
  const rawResults = Array.isArray(rec.results) ? rec.results : [];
  const results = [];
  for (const item of rawResults) {
    if (!isRecord(item)) continue;
    const itemUrl = asNonEmptyString(item.url);
    if (itemUrl === null) continue;
    const content = asNonEmptyString(item.content) ?? asNonEmptyString(item.mainBody);
    const snippet = asNonEmptyString(item.snippet);
    const publishedAt = asNonEmptyString(item.published_at);
    const siteName = asNonEmptyString(item.media) ?? asNonEmptyString(item.site_name);
    const score = typeof item.score === "number" && Number.isFinite(item.score) ? item.score : void 0;
    results.push({
      title: asNonEmptyString(item.title) ?? itemUrl,
      url: itemUrl,
      ...content !== null ? { content } : {},
      ...snippet !== null ? { snippet } : {},
      ...publishedAt !== null ? { publishedAt } : {},
      ...siteName !== null ? { siteName } : {},
      ...score !== void 0 ? { score } : {},
      rank: results.length
    });
    if (results.length >= maxResults) break;
  }
  const provider = asNonEmptyString(rec.provider);
  return {
    ...provider !== null ? { provider } : {},
    query: asNonEmptyString(rec.query) ?? query,
    results
  };
}

// src/runtime/transport.ts
import { readFile } from "node:fs/promises";
var GATEWAY_PING_PATH = "/algo/api/v1/ping";
async function createDispatcher(caPath, insecure) {
  const [{ Agent }, ca] = await Promise.all([
    import("undici"),
    caPath ? readFile(caPath, "utf8") : void 0
  ]);
  return new Agent({ connect: { ca, rejectUnauthorized: !insecure } });
}
function isVpcEndpoint(origin) {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host.endsWith(".vpc.qwenwork.cn") || host.endsWith(".vpc.qwenwork.ai");
  } catch {
    return false;
  }
}
function createSiteTransport(getTlsOptions, baseFetch) {
  let cached;
  const disposeDispatcher = () => {
    if (!cached) return;
    const pending = cached.dispatcher;
    cached = void 0;
    void pending.then((agent) => agent.close()).catch(() => void 0);
  };
  const resolveDispatcher = (endpoint) => {
    if (!isVpcEndpoint(endpoint)) return void 0;
    const tls = getTlsOptions();
    const caPath = tls.caCertPath?.trim() ?? "";
    const insecure = tls.insecureTls === true;
    if (caPath === "" && !insecure) {
      disposeDispatcher();
      return void 0;
    }
    const key = `${caPath}|${insecure ? "1" : "0"}`;
    if (cached?.key === key) return cached.dispatcher;
    disposeDispatcher();
    const dispatcher = createDispatcher(caPath, insecure).catch((error) => {
      if (cached?.dispatcher === dispatcher) cached = void 0;
      throw error;
    });
    cached = { key, dispatcher };
    return dispatcher;
  };
  const send = async (endpoint, input, init) => {
    const dispatcher = await resolveDispatcher(endpoint);
    try {
      const requestInit = dispatcher !== void 0 ? { ...init, dispatcher } : init;
      const activeFetch = baseFetch ?? globalThis.fetch;
      return await activeFetch(input, requestInit);
    } catch (error) {
      if (isVpcEndpoint(endpoint) && isTlsCertError(error)) {
        throw new QwenError(
          QwenErrorCode.TLS_CERTIFICATE,
          `VPC \u7F51\u5173 ${endpoint} \u8BC1\u4E66\u6821\u9A8C\u5931\u8D25\uFF1A${redactSecrets(error)}`,
          { cause: error, retryable: false }
        );
      }
      throw error;
    }
  };
  return {
    forEndpoint(endpoint) {
      return (input, init) => send(endpoint, input, init);
    },
    dispose: disposeDispatcher
  };
}
async function pingGatewayEndpoint(options) {
  const { endpoint, fetchImpl, timeoutMs = 8e3 } = options;
  const startedAt = Date.now();
  return withRequestTimeout(
    { signal: options.signal, timeoutMs, label: "ping" },
    async (signal) => {
      const response = await fetchImpl(`${endpoint}${GATEWAY_PING_PATH}`, {
        method: "GET",
        signal
      });
      await response.body?.cancel().catch(() => void 0);
      return {
        ok: response.ok,
        status: response.status,
        latencyMs: Date.now() - startedAt
      };
    }
  );
}

// src/runtime/model-gateway.ts
var ModelGateway = class {
  constructor(credentials, transport, requestTimeoutMs) {
    this.credentials = credentials;
    this.transport = transport;
    this.requestTimeoutMs = requestTimeoutMs;
    this.sessionBroker = new MaasSessionBroker({
      siteId: credentials.siteId,
      getHostToken: async () => {
        const cred = await credentials.getValidCredential();
        const endpoint = resolveGatewayOrigin(cred, credentials.siteId);
        return {
          token: cred.token,
          endpoint,
          identityScopeKey: deriveIdentityScopeKey(cred, endpoint)
        };
      },
      fetchForEndpoint: (endpoint) => transport.forEndpoint(endpoint),
      timeoutMs: requestTimeoutMs
    });
  }
  credentials;
  transport;
  requestTimeoutMs;
  sessionBroker;
  clear() {
    this.sessionBroker.clear();
  }
  get lastBaseUrl() {
    return this.sessionBroker.getLastKnownBaseUrl();
  }
  async openModelStream(options) {
    const driver = driverForProtocol(options.protocol);
    const encoded = driver.encodeRequest(options.input);
    const headerTimeoutMs = options.headerTimeoutMs ?? DEFAULT_HEADER_TIMEOUT_MS;
    const firstContentTimeoutMs = options.firstContentTimeoutMs ?? DEFAULT_FIRST_CONTENT_TIMEOUT_MS;
    const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    const executeAttempt = async (rejectedCredentialId) => {
      options.signal?.throwIfAborted();
      const maas = await this.sessionBroker.acquire({
        sessionId: options.sessionId,
        rejectedCredentialId,
        signal: options.signal
      });
      const url = `${maas.baseUrl}${encoded.path}`;
      const headers = buildMaasRequestHeaders({
        token: maas.accessToken,
        sessionId: maas.sessionId,
        requestId: options.requestId,
        taskType: options.taskType,
        accept: "text/event-stream",
        extraHeaders: { ...encoded.headers, ...options.extraHeaders }
      });
      const streamAbort = new AbortController();
      const fetchImpl = this.transport.forEndpoint(maas.baseUrl);
      const response = await withRequestTimeout(
        { signal: options.signal, timeoutMs: headerTimeoutMs, label: "response header" },
        (signal) => fetchImpl(url, {
          method: "POST",
          headers,
          body: JSON.stringify(encoded.body),
          signal: AbortSignal.any([signal, streamAbort.signal])
        })
      );
      return { maas, response, streamAbort };
    };
    let attempt = await executeAttempt();
    if (attempt.response.status === 401) {
      void attempt.response.body?.cancel().catch(() => void 0);
      attempt = await executeAttempt(attempt.maas.credentialId);
    }
    const requestId = pickRequestId(attempt.response.headers);
    options.onHeaders?.({
      status: attempt.response.status,
      requestId,
      contentType: attempt.response.headers.get("content-type"),
      maasBaseUrl: attempt.maas.baseUrl,
      path: encoded.path
    });
    const events = iterateDriverEvents(attempt.response, driver.createStreamParser(), {
      streamAbort: attempt.streamAbort,
      callerSignal: options.signal,
      firstContentTimeoutMs,
      idleTimeoutMs
    });
    return {
      response: attempt.response,
      requestId,
      maasBaseUrl: attempt.maas.baseUrl,
      events
    };
  }
  async runWebSearch(params) {
    const { sessionId, signal } = params;
    const run = (maas) => runMaasWebSearch({
      ...params,
      maasBaseUrl: maas.baseUrl,
      accessToken: maas.accessToken,
      sessionId: maas.sessionId,
      fetchImpl: this.transport.forEndpoint(maas.baseUrl),
      timeoutMs: this.requestTimeoutMs
    });
    const first = await this.sessionBroker.acquire({ sessionId, signal });
    try {
      return await run(first);
    } catch (error) {
      if (!isQwenError(error) || error.code !== QwenErrorCode.API_UNAUTHORIZED) throw error;
      signal?.throwIfAborted();
      return run(
        await this.sessionBroker.acquire({
          sessionId,
          signal,
          rejectedCredentialId: first.credentialId
        })
      );
    }
  }
  async ping(signal) {
    const { siteId, site, store } = this.credentials;
    const cred = await store.read(siteId).catch(() => void 0);
    const gateway = cred ? resolveGatewayOrigin(cred, siteId) : site.gateway;
    try {
      const pingResult = await pingGatewayEndpoint({
        endpoint: gateway,
        fetchImpl: this.transport.forEndpoint(gateway),
        signal
      });
      let maasBaseUrl = this.lastBaseUrl;
      let maasSessionReady = false;
      if (cred !== void 0) {
        try {
          const maas = await this.sessionBroker.acquire({ signal });
          maasBaseUrl = maas.baseUrl;
          maasSessionReady = true;
        } catch {
          maasSessionReady = false;
        }
      }
      return {
        ok: pingResult.ok,
        siteId,
        gateway,
        gatewayLatencyMs: pingResult.latencyMs,
        ...maasBaseUrl ? { maasBaseUrl } : {},
        maasSessionReady
      };
    } catch (error) {
      return {
        ok: false,
        siteId,
        gateway,
        gatewayLatencyMs: 0,
        maasSessionReady: false,
        error: redactSecrets(error, 200)
      };
    }
  }
};

// src/shared/catalog.ts
var API_PROTOCOLS = [
  "anthropic/messages",
  "openai/chat-completions",
  "openai/responses",
  "gemini"
];
var REASONING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max"
];
var DEFAULT_REASONING_TIERS = Object.freeze([
  "low",
  "medium",
  "high",
  "xhigh"
]);
function isApiProtocol(value) {
  return typeof value === "string" && API_PROTOCOLS.includes(value);
}
function normalizeReasoningEffort(value) {
  if (typeof value !== "string") return void 0;
  const normalized = value.trim().toLowerCase();
  return REASONING_EFFORTS.find((effort) => effort === normalized);
}
function resolveModelReasoningOptions(entry) {
  if (!entry.isReasoning) return void 0;
  if (entry.thinkingPolicy !== void 0) {
    const unique = /* @__PURE__ */ new Set();
    for (const spec of Object.values(entry.thinkingPolicy.levels)) {
      unique.add(spec.effort);
    }
    if (unique.size > 0) {
      const sorted = REASONING_EFFORTS.filter((effort) => unique.has(effort));
      const fromDefaultLevel = entry.thinkingPolicy.levels[entry.thinkingPolicy.defaultLevel]?.effort;
      const defaultEffort2 = (fromDefaultLevel !== void 0 && unique.has(fromDefaultLevel) ? fromDefaultLevel : void 0) ?? (entry.defaultReasoningEffort !== void 0 && unique.has(entry.defaultReasoningEffort) ? entry.defaultReasoningEffort : void 0) ?? sorted[sorted.length - 1];
      return { efforts: sorted, defaultEffort: defaultEffort2 };
    }
  }
  const defaultEffort = entry.defaultReasoningEffort ?? "high";
  const efforts = DEFAULT_REASONING_TIERS.includes(defaultEffort) ? DEFAULT_REASONING_TIERS : REASONING_EFFORTS.filter(
    (effort) => effort === defaultEffort || DEFAULT_REASONING_TIERS.includes(effort)
  );
  return { efforts, defaultEffort };
}
function protocolShortLabel(format) {
  switch (format) {
    case "anthropic/messages":
      return "Anthropic";
    case "openai/responses":
      return "Responses";
    case "openai/chat-completions":
      return "OpenAI Chat";
    case "gemini":
      return "Gemini";
  }
}
function resolveModelContextWindow(entry, preferredTier) {
  if (!Number.isFinite(preferredTier) || preferredTier <= 0) {
    return entry.contextWindow;
  }
  const available = entry.availableContextWindows;
  if (available.length > 0) {
    if (available.includes(preferredTier)) return preferredTier;
    const within = available.filter((w) => w <= preferredTier);
    if (within.length > 0) return within[within.length - 1];
    return available[0];
  }
  return Math.min(entry.contextWindow, Math.round(preferredTier));
}
function formatContextWindow(tokens) {
  if (tokens >= 1e6) {
    const m = tokens / 1e6;
    return Number.isInteger(m) ? `${m}M` : `${m.toFixed(1)}M`;
  }
  return `${Math.round(tokens / 1e3)}K`;
}
function formatBillingRate(rate, locale = "zh") {
  if (typeof rate !== "number" || !Number.isFinite(rate)) return "";
  if (rate === 0) return locale === "en" ? "Free" : "\u514D\u8D39";
  return `x${rate.toFixed(2)}`;
}
function formatModelDisplayName(entry, locale = "zh") {
  const parts = [entry.shortName || entry.id];
  const rate = formatBillingRate(entry.billingRate, locale);
  if (rate !== "") parts.push(rate);
  if (entry.isDefault === true) parts.push(locale === "en" ? "Default" : "\u9ED8\u8BA4");
  if (entry.isNew === true) parts.push(locale === "en" ? "New" : "\u65B0");
  return parts.join(" \xB7 ");
}
function resolveModelBadge(entry) {
  if (entry.promotion?.active && entry.promotion.badge) {
    return { text: entry.promotion.badge, tone: "success" };
  }
  if (entry.billingRate === 0 && entry.showZeroPriceFactor !== false) {
    return { text: { en: "Free", zh: "\u514D\u8D39" }, tone: "success" };
  }
  if (entry.isNew === true) {
    return { text: { en: "New", zh: "\u65B0" }, tone: "info" };
  }
  return void 0;
}
function describeModel(entry, contextWindowOverride, locale = "zh") {
  const rate = formatBillingRate(entry.billingRate, locale);
  const modality = locale === "en" ? entry.supportsImages ? "Vision" : "Text only" : entry.supportsImages ? "\u89C6\u89C9" : "\u4EC5\u6587\u672C";
  return [
    protocolShortLabel(entry.format),
    modality,
    formatContextWindow(contextWindowOverride ?? entry.contextWindow),
    rate === "" ? void 0 : rate
  ].filter((item) => typeof item === "string" && item !== "").join(" \xB7 ");
}

// src/runtime/model-preferences.ts
function disabledForSite(rawConfig, siteId) {
  return [...readPluginConfig(rawConfig).disabledModels[siteId] ?? []];
}
function filterEnabledModels(catalog, disabled) {
  const off = new Set(disabled);
  return catalog.filter((entry) => !off.has(entry.id));
}
function catalogForCard(catalog, disabled, contextWindowTier = 0) {
  const off = new Set(disabled);
  return catalog.map((entry) => {
    const contextWindow = resolveModelContextWindow(entry, contextWindowTier);
    return {
      id: entry.id,
      name: entry.shortName || entry.id,
      description: entry.description ?? describeModel(entry, contextWindow),
      format: entry.format,
      contextWindow,
      supportsImages: entry.supportsImages,
      rate: entry.billingRate,
      ...entry.originalBillingRate !== void 0 ? { originalRate: entry.originalBillingRate } : {},
      ...entry.promotion?.active && entry.promotion.badge ? { promotionBadge: entry.promotion.badge } : {},
      enabled: !off.has(entry.id),
      ...entry.isDefault === true ? { isDefault: true } : {},
      ...entry.isFrontier === true ? { isFrontier: true } : {},
      ...entry.isNew === true ? { isNew: true } : {}
    };
  });
}
function nextRawConfig(current, siteId, modelId, enabled) {
  const base = { ...asPlainRecord(current) };
  const existingMap = asPlainRecord(base[PREFS_CONFIG_FIELD]);
  const nextMap = {};
  for (const [key, value] of Object.entries(existingMap)) {
    if (!Array.isArray(value)) continue;
    const clean = cleanModelIds(value);
    if (clean.length > 0) nextMap[key] = clean;
  }
  const nextSet = new Set(nextMap[siteId] ?? []);
  if (enabled) nextSet.delete(modelId);
  else nextSet.add(modelId);
  if (nextSet.size === 0) {
    delete nextMap[siteId];
  } else {
    nextMap[siteId] = [...nextSet];
  }
  if (Object.keys(nextMap).length === 0) {
    delete base[PREFS_CONFIG_FIELD];
  } else {
    base[PREFS_CONFIG_FIELD] = nextMap;
  }
  return base;
}

// src/runtime/performance.ts
var PERF_WINDOW = 20;
function append(samples, sample) {
  samples.push(sample);
  if (samples.length > PERF_WINDOW) samples.shift();
}
var SitePerformance = class {
  all = [];
  byModel = /* @__PURE__ */ new Map();
  record(modelId, sample) {
    append(this.all, sample);
    const samples = this.byModel.get(modelId) ?? [];
    append(samples, sample);
    this.byModel.set(modelId, samples);
  }
  summary(modelId) {
    const samples = modelId !== void 0 ? this.byModel.get(modelId) : this.all;
    if (samples === void 0 || samples.length === 0) return void 0;
    const count = samples.length;
    const sumTtft = samples.reduce((acc, s) => acc + s.ttftMs, 0);
    const sumSpeed = samples.reduce((acc, s) => acc + s.charsPerSec, 0);
    const sumTotal = samples.reduce((acc, s) => acc + s.totalMs, 0);
    const last = samples[count - 1];
    return {
      samples: count,
      ttftMs: Math.round(sumTtft / count),
      charsPerSec: Number((sumSpeed / count).toFixed(1)),
      totalMs: Math.round(sumTotal / count),
      lastTtftMs: Math.round(last.ttftMs),
      lastCharsPerSec: Number(last.charsPerSec.toFixed(1))
    };
  }
};

// src/protocol/account/account-api.ts
var ACCOUNT_CONTEXT_PATH = "/api/v1/adapter/user/account-context?include=user,plan,quota,page,data_sharing";
var ACCOUNT_SETTINGS_PATH = "/api/v1/adapter/user/account-settings";
var USER_WALLETS_PATH = "/api/v1/adapter/user/wallets";
var ENTERPRISE_SETTINGS_PATH = "/api/v1/adapter/biz/settings/enterprise";
var ENTERPRISE_QUOTA_PATH = "/api/v1/adapter/biz/settings/enterprise/quota";
var ENTERPRISE_DATA_SHARING_MODULE = "data-sharing-mode";
var ENTERPRISE_PLAN_IDS = /* @__PURE__ */ new Set(["qwen-office-enterprise"]);
function parseDataPolicyMode(value) {
  return value === "private" || value === "shared" ? value : void 0;
}
async function adapterRequest(options) {
  const { siteId, endpoint, pathname, method, token, body, fetchImpl, timeoutMs, signal } = options;
  const site = siteOf(siteId);
  const { data } = await requestJson({
    label: `${method} ${pathname}`,
    operation: `\u8BF7\u6C42 ${pathname}`,
    url: `${endpoint}${pathname}`,
    init: {
      method,
      headers: {
        ...buildGatewayClientHeaders(site, { token }),
        ...body !== void 0 ? { "Content-Type": "application/json" } : {}
      },
      ...body !== void 0 ? { body: JSON.stringify(body) } : {}
    },
    fetchImpl,
    timeoutMs,
    signal
  });
  return data;
}
function adapterGet(options, pathname) {
  return adapterRequest({ ...options, pathname, method: "GET" });
}
function parseWalletsPayload(payload) {
  const data = unwrapAdapterData(payload, "account.wallets");
  const readBalance = (key) => {
    const bucket = data[key];
    if (!isRecord(bucket)) return null;
    return asFiniteNumber(bucket.total_balance ?? bucket.totalBalance);
  };
  return {
    dailyBalance: readBalance("daily_credits"),
    monthlyBalance: readBalance("monthly_credits"),
    longtermBalance: readBalance("longterm_credits")
  };
}
function readAccountContext(contextPayload) {
  const data = unwrapAdapterData(contextPayload, "account.context");
  const userRec = isRecord(data.user) ? data.user : {};
  const orgRec = isRecord(userRec.organization) ? userRec.organization : isRecord(userRec.biz) ? userRec.biz : null;
  const organizationId = asNonEmptyString(orgRec?.id ?? orgRec?.org_id ?? orgRec?.orgId) ?? asNonEmptyString(userRec.organization_id ?? userRec.organizationId);
  const teamId = asNonEmptyString(orgRec?.team_id ?? orgRec?.teamId) ?? asNonEmptyString(userRec.team_id ?? userRec.teamId);
  const isBiz = userRec.is_biz === true || userRec.isBiz === true;
  return { data, userRec, orgRec, organizationId, teamId, isBiz };
}
function parseAccountIdentityPayload(contextPayload) {
  const { isBiz, organizationId, teamId } = readAccountContext(contextPayload);
  return { isBiz: isBiz || organizationId !== null || teamId !== null, organizationId, teamId };
}
function parseAccountContextPayload(contextPayload, wallets, nextResetAt = null) {
  const { data, userRec, orgRec, organizationId, teamId, isBiz } = readAccountContext(contextPayload);
  const planRec = isRecord(data.plan) ? data.plan : {};
  const quotaRec = isRecord(data.quota) ? data.quota : {};
  const pid = asNonEmptyString(planRec.pid ?? planRec.id);
  const isPersonalVersion = typeof planRec.is_personal_version === "boolean" ? planRec.is_personal_version : typeof planRec.isPersonalVersion === "boolean" ? planRec.isPersonalVersion : pid !== null && ENTERPRISE_PLAN_IDS.has(pid) ? false : !isBiz;
  const total = asFiniteNumber(quotaRec.total);
  const used = asFiniteNumber(quotaRec.used);
  let remaining = asFiniteNumber(quotaRec.remaining);
  if (remaining === null) {
    const bucketTotal = (wallets.dailyBalance ?? 0) + (wallets.monthlyBalance ?? 0) + (wallets.longtermBalance ?? 0);
    if (wallets.dailyBalance !== null || wallets.monthlyBalance !== null || wallets.longtermBalance !== null) {
      remaining = bucketTotal;
    }
  }
  let usedPercentage = asFiniteNumber(quotaRec.used_percentage ?? quotaRec.usedPercentage);
  if (usedPercentage === null && total !== null && total > 0 && used !== null) {
    usedPercentage = Number((used / total * 100).toFixed(2));
  }
  const dataSharingRec = isRecord(data.data_sharing) ? data.data_sharing : null;
  const dataSharingMode = parseDataPolicyMode(dataSharingRec?.mode);
  return {
    user: {
      id: asNonEmptyString(userRec.id),
      name: asNonEmptyString(userRec.name),
      username: asNonEmptyString(userRec.username),
      email: asNonEmptyString(userRec.email),
      isBiz,
      organizationId,
      organizationName: asNonEmptyString(orgRec?.name),
      teamId
    },
    plan: {
      pid,
      name: asNonEmptyString(planRec.name),
      isPersonalVersion,
      nextDueDate: asNonEmptyString(planRec.next_due_date ?? planRec.nextDueDate)
    },
    quota: {
      remaining,
      total,
      used,
      usedPercentage,
      nextResetAt
    },
    wallets,
    ...dataSharingMode !== void 0 ? { dataSharingMode } : {}
  };
}
async function fetchEnterpriseDataPolicy(options) {
  const payload = await adapterGet(
    options,
    `${ENTERPRISE_SETTINGS_PATH}?include=${encodeURIComponent(ENTERPRISE_DATA_SHARING_MODULE)}`
  );
  const data = unwrapAdapterData(payload, "account.enterpriseDataPolicy");
  const mod = isRecord(data[ENTERPRISE_DATA_SHARING_MODULE]) ? data[ENTERPRISE_DATA_SHARING_MODULE] : null;
  const mode = parseDataPolicyMode(mod?.mode);
  if (mode === void 0) return null;
  return {
    mode,
    modifiable: false,
    userType: "enterprise",
    reason: "team_managed"
  };
}
async function updateDataPolicySetting(options) {
  const payload = await adapterRequest({
    ...options,
    method: "PATCH",
    pathname: ACCOUNT_SETTINGS_PATH,
    body: { data_sharing_mode: options.mode }
  });
  const data = unwrapAdapterData(payload, "account.updateDataPolicy");
  const mode = parseDataPolicyMode(data.data_sharing_mode);
  if (mode === void 0) {
    throw new QwenError(QwenErrorCode.SCHEMA_INVALID, "\u6570\u636E\u5171\u4EAB\u8BBE\u7F6E\u54CD\u5E94\u7F3A\u5C11\u6709\u6548\u7684 mode \u5B57\u6BB5\u3002");
  }
  return {
    mode,
    modifiable: true,
    userType: "personal"
  };
}
async function fetchAccountIdentity(options) {
  const contextPayload = await adapterGet(options, ACCOUNT_CONTEXT_PATH);
  return parseAccountIdentityPayload(contextPayload);
}
async function fetchAccountOverview(options) {
  const [contextPayload, walletsPayload] = await Promise.all([
    adapterGet(options, ACCOUNT_CONTEXT_PATH),
    adapterGet(options, USER_WALLETS_PATH)
  ]);
  const wallets = parseWalletsPayload(walletsPayload);
  const base = parseAccountContextPayload(contextPayload, wallets);
  if (base.plan.isPersonalVersion) {
    return base;
  }
  const enterprisePayload = await adapterGet(options, ENTERPRISE_QUOTA_PATH);
  const enterpriseData = unwrapAdapterData(enterprisePayload, "account.enterpriseQuota");
  const nextResetAt = asNonEmptyString(
    enterpriseData.next_used_reset_at ?? enterpriseData.nextUsedResetAt
  );
  return {
    ...base,
    quota: {
      ...base.quota,
      nextResetAt
    }
  };
}

// src/runtime/site-account.ts
var CREDIT_BASELINE_SEED = 2e3;
var TimedValue = class {
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
  }
  ttlMs;
  expiresAt = 0;
  pending;
  cached;
  get last() {
    return this.cached;
  }
  replace(value) {
    this.pending = void 0;
    this.cached = value;
    this.expiresAt = Date.now() + this.ttlMs;
  }
  async read(force, load) {
    if (!force) {
      if (this.pending) return this.pending;
      if (this.cached !== void 0 && Date.now() < this.expiresAt) return this.cached;
    }
    const run = Promise.resolve().then(() => load(() => this.pending === run));
    this.pending = run;
    try {
      const value = await run;
      if (this.pending === run) this.replace(value);
      return value;
    } finally {
      if (this.pending === run) this.pending = void 0;
    }
  }
};
var SiteAccount = class {
  constructor(credentials) {
    this.credentials = credentials;
  }
  credentials;
  overview = new TimedValue(1e4);
  policy = new TimedValue(6e4);
  scope = new AbortController();
  maxObservedCredits = 0;
  dispose() {
    this.scope.abort();
    this.overview.replace();
    this.policy.replace();
  }
  creditBaseline({ quota }) {
    return quota.total !== null && quota.total > 0 ? quota.total : Math.max(CREDIT_BASELINE_SEED, this.maxObservedCredits, quota.remaining ?? 0);
  }
  fetchOverview(force) {
    const { signal } = this.scope;
    return this.overview.read(force, async (isCurrent) => {
      const cred = await this.credentials.getValidCredential();
      signal.throwIfAborted();
      const overview = await fetchAccountOverview({ ...this.credentials.gateway(cred), signal });
      if (isCurrent()) {
        await this.credentials.persistAccountIdentity(cred.token, overview.user).catch(() => void 0);
      }
      if (isCurrent()) {
        this.maxObservedCredits = Math.max(this.maxObservedCredits, overview.quota.remaining ?? 0);
      }
      return overview;
    });
  }
  async updatePolicy(mode, signal) {
    const cred = await this.credentials.getValidCredential();
    const scope = this.scope.signal;
    scope.throwIfAborted();
    const updated = await updateDataPolicySetting({
      ...this.credentials.gateway(cred),
      mode,
      signal: signal ? AbortSignal.any([scope, signal]) : scope
    });
    scope.throwIfAborted();
    this.policy.replace(updated);
    this.overview.replace();
    return updated;
  }
  async resolvePolicy(overview, force) {
    if (!overview.user.isBiz) {
      return overview.dataSharingMode === void 0 ? void 0 : {
        mode: overview.dataSharingMode,
        modifiable: true,
        userType: "personal"
      };
    }
    try {
      const policy = await this.policy.read(force, async () => {
        const cred = await this.credentials.getValidCredential();
        const { signal } = this.scope;
        signal.throwIfAborted();
        return fetchEnterpriseDataPolicy({ ...this.credentials.gateway(cred), signal });
      });
      return policy ?? void 0;
    } catch {
      return this.policy.last ?? void 0;
    }
  }
};

// src/runtime/site-catalog.ts
import { isDeepStrictEqual } from "node:util";

// src/protocol/catalog/chat-modes-v2.ts
var CHAT_MODES_V2_PATH = "/api/desktop/chat-modes";
var CHAT_MODES_V2_SCHEMA_VERSION = 2;
function pickLocalizedText(value) {
  if (!isRecord(value)) return void 0;
  return asNonEmptyString(value.zh) ?? asNonEmptyString(value.en) ?? Object.values(value).map(asNonEmptyString).find((v) => v !== null) ?? void 0;
}
function parsePositiveInt(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : void 0;
}
function parseNonNegNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : void 0;
}
var KIMI_LINE_BREAK_RE = /[\r\n\v\f\u0085\u2028\u2029]/;
var KIMI_TRAILING_PAREN_RE = /(?:\([^()/（）]+\)|（[^()/（）]+）)$/;
var KIMI_MODEL_NAME_RE = /^kimi(?:-(?:k\d+(?:(?:\.\d+)+|p\d+)?|code)(?:-[a-z0-9]+(?:\.[a-z0-9]+)*)*)?$/;
function isKimiModelName(value, stripTrailingParen = false) {
  if (typeof value !== "string" || KIMI_LINE_BREAK_RE.test(value)) return false;
  const trimmed = value.trim();
  const base = stripTrailingParen ? trimmed.replace(KIMI_TRAILING_PAREN_RE, "").trimEnd() : trimmed;
  const normalized = base.toLowerCase().replace(/^(?:kimi|moonshotai)\//, "").replace(/\s+(?:[-_]\s*)?|[-_]\s*/g, "-");
  return KIMI_MODEL_NAME_RE.test(normalized);
}
function supportsStatelessResponsesSummary(raw, i18nDisplayName) {
  const modelVariant = raw.model_variant;
  if (modelVariant !== void 0 && modelVariant !== null) {
    return isKimiModelName(modelVariant);
  }
  const localized = isRecord(i18nDisplayName) ? Object.values(i18nDisplayName).filter(
    (v) => typeof v === "string" && v.trim() !== ""
  ) : [];
  const displayName = typeof raw.display_name === "string" ? raw.display_name : void 0;
  const candidates = [
    displayName !== void 0 && localized.some((v) => v.trim() === displayName) ? void 0 : displayName,
    raw.displayName,
    ...localized
  ];
  return candidates.some((candidate) => isKimiModelName(candidate, true));
}
function readOwnField(record, ...keys) {
  for (const key of keys) {
    if (Object.hasOwn(record, key)) {
      return { present: true, value: record[key] };
    }
  }
  return { present: false, value: void 0 };
}
function readResponsesReasoningTextFromRecord(record, skip) {
  const direct = readOwnField(record, "responsesReasoningText", "responses_reasoning_text");
  const harness = readOwnField(record, "harnessConfig", "harness_config");
  if (!skip?.direct && direct.present && typeof direct.value === "boolean") {
    return {
      value: direct.value,
      hasDirect: true,
      hasHarnessConfig: harness.present
    };
  }
  if (!skip?.harnessConfig && harness.present && isRecord(harness.value)) {
    const schemaVersion = harness.value.schemaVersion ?? harness.value.schema_version;
    if (schemaVersion === 1) {
      const nested = harness.value.responsesReasoningText ?? harness.value.responses_reasoning_text;
      if (typeof nested === "boolean") {
        return {
          value: nested,
          hasDirect: direct.present,
          hasHarnessConfig: true
        };
      }
    }
  }
  return {
    hasDirect: direct.present,
    hasHarnessConfig: harness.present
  };
}
function parseResponsesReasoningText(raw) {
  const serverModel = isRecord(raw.serverModel) ? raw.serverModel : isRecord(raw.server_model) ? raw.server_model : null;
  const sources = serverModel !== null ? [raw, serverModel] : [raw];
  const pickSourceField = (...keys) => {
    for (const candidate of sources) {
      const hit = readOwnField(candidate, ...keys);
      if (hit.present) return hit;
    }
    return { present: false, value: void 0 };
  };
  const modelSource = pickSourceField("source");
  const catalogSource = pickSourceField("catalogSource", "catalog_source");
  if (modelSource.present && modelSource.value !== "system" || catalogSource.present && catalogSource.value !== "server") {
    return false;
  }
  const top = readResponsesReasoningTextFromRecord(raw);
  if (top.value !== void 0) return top.value;
  if (serverModel !== null) {
    const nested = readResponsesReasoningTextFromRecord(serverModel, {
      direct: top.hasDirect,
      harnessConfig: top.hasHarnessConfig
    });
    if (nested.value !== void 0) return nested.value;
  }
  return false;
}
function readContextEntries(raw) {
  const cfg = isRecord(raw.context_config) ? raw.context_config : isRecord(raw.contextConfig) ? raw.contextConfig : null;
  if (cfg === null) return [];
  const nested = cfg.available_context_windows ?? cfg.availableContextWindows ?? cfg.options ?? cfg.values;
  if (Array.isArray(nested)) {
    return nested.filter((item) => isRecord(item));
  }
  const mapSource = isRecord(nested) ? nested : cfg;
  return Object.values(mapSource).filter((item) => isRecord(item));
}
function parseContextConfig(raw) {
  const entries = readContextEntries(raw);
  let defaultWindow = parsePositiveInt(raw.default_context_window ?? raw.defaultContextWindow);
  const available = /* @__PURE__ */ new Set();
  const cfg = isRecord(raw.context_config) ? raw.context_config : isRecord(raw.contextConfig) ? raw.contextConfig : null;
  const topAvailable = raw.available_context_windows ?? raw.availableContextWindows ?? cfg?.available_context_windows ?? cfg?.availableContextWindows;
  if (Array.isArray(topAvailable)) {
    for (const item of topAvailable) {
      const count = isRecord(item) ? parsePositiveInt(item.token_count ?? item.tokenCount) : parsePositiveInt(item);
      if (count !== void 0) available.add(count);
    }
  }
  for (const tier of entries) {
    const count = parsePositiveInt(tier.token_count ?? tier.tokenCount);
    if (count === void 0) continue;
    available.add(count);
    if (defaultWindow === void 0 && (tier.is_default === true || tier.isDefault === true)) {
      defaultWindow = count;
    }
  }
  return {
    ...defaultWindow !== void 0 ? { defaultWindow } : {},
    available: [...available].sort((a, b) => a - b)
  };
}
function parseThinkingPolicy(raw) {
  if (!isRecord(raw)) return void 0;
  const rawLevels = isRecord(raw.levels) ? raw.levels : null;
  if (rawLevels === null) return void 0;
  const levels = {};
  for (const [levelKey, spec] of Object.entries(rawLevels)) {
    if (!isRecord(spec)) continue;
    const effort = normalizeReasoningEffort(spec.effort);
    if (effort !== void 0) {
      levels[levelKey] = { effort };
    }
  }
  if (Object.keys(levels).length === 0) return void 0;
  const defaultLevel = asNonEmptyString(raw.default_level ?? raw.defaultLevel) ?? Object.keys(levels)[0];
  return { defaultLevel, levels };
}
function parsePromotion(item) {
  const promo = (isRecord(item.promotion) ? item.promotion : null) ?? (isRecord(item.prommotion) ? item.prommotion : null) ?? (isRecord(item.off_peak_discount) ? item.off_peak_discount : null) ?? (isRecord(item.idle_discount) ? item.idle_discount : null) ?? (isRecord(item.discount) ? item.discount : null);
  if (promo === null) return void 0;
  const badge = pickLocalizedText(promo.badge) ?? pickLocalizedText(promo.label) ?? asNonEmptyString(promo.badge) ?? asNonEmptyString(promo.label) ?? void 0;
  const beforePriceFactor = parseNonNegNumber(
    promo.beforePromotionPriceFactor ?? promo.before_promotion_price_factor
  );
  const ruleId = asNonEmptyString(promo.ruleId ?? promo.rule_id);
  const windowStart = asNonEmptyString(promo.windowStart ?? promo.window_start);
  const windowEnd = asNonEmptyString(promo.windowEnd ?? promo.window_end);
  const timezone = asNonEmptyString(promo.timezone);
  return {
    active: promo.active === true || promo.enabled === true,
    ...badge !== void 0 ? { badge } : {},
    ...ruleId !== null ? { ruleId } : {},
    ...windowStart !== null ? { windowStart } : {},
    ...windowEnd !== null ? { windowEnd } : {},
    ...timezone !== null ? { timezone } : {},
    ...beforePriceFactor !== void 0 ? { beforePriceFactor } : {}
  };
}
function declaresGeminiProtocol(raw) {
  const declared = asNonEmptyString(raw.protocol) ?? asNonEmptyString(raw.default_protocol ?? raw.defaultProtocol) ?? asNonEmptyString(raw.format);
  return declared === "gemini";
}
function resolveModelProtocol(raw) {
  if (declaresGeminiProtocol(raw)) return "gemini";
  return isApiProtocol(raw.format) ? raw.format : "openai/chat-completions";
}
function parseModelEntry(raw) {
  if (!isRecord(raw)) return null;
  if (raw.enable === false || raw.enabled === false) return null;
  const id = asNonEmptyString(raw.key);
  if (id === null) return null;
  const format = resolveModelProtocol(raw);
  const i18n = isRecord(raw.i18n) ? raw.i18n : null;
  const shortName = pickLocalizedText(i18n?.display_name) ?? asNonEmptyString(raw.display_name ?? raw.displayName) ?? id;
  const description = pickLocalizedText(i18n?.description) ?? asNonEmptyString(raw.description) ?? void 0;
  const ctxCfg = parseContextConfig(raw);
  const maxInputTokens = parsePositiveInt(raw.max_input_tokens ?? raw.maxInputTokens);
  const contextWindow = ctxCfg.defaultWindow ?? maxInputTokens ?? DEFAULT_CONTEXT_WINDOW;
  const availableContextWindows = ctxCfg.available.length > 0 ? ctxCfg.available : [contextWindow];
  const maxTokens = parsePositiveInt(raw.max_output_tokens ?? raw.maxOutputTokens);
  const thinkingPolicy = parseThinkingPolicy(raw.thinking_policy ?? raw.thinkingPolicy);
  const thinkingConfig = raw.thinking_config ?? raw.thinkingConfig;
  const defaultReasoningEffort = isRecord(thinkingConfig) ? normalizeReasoningEffort(thinkingConfig.effort) : void 0;
  const modelParams = raw.model_params ?? raw.modelParams;
  const billingRate = parseNonNegNumber(raw.price_factor ?? raw.priceFactor) ?? null;
  const promotion = parsePromotion(raw);
  const originalBillingRate = parseNonNegNumber(raw.original_price_factor ?? raw.originalPriceFactor) ?? promotion?.beforePriceFactor ?? null;
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === "string" && t.trim() !== "") : [];
  const responsesReasoningText = parseResponsesReasoningText(raw);
  const statelessReasoningSummary = !responsesReasoningText && supportsStatelessResponsesSummary(raw, i18n?.display_name ?? i18n?.displayName);
  return {
    id,
    shortName,
    ...description !== void 0 ? { description } : {},
    format,
    billingRate,
    ...originalBillingRate !== null && originalBillingRate !== billingRate ? { originalBillingRate } : {},
    ...promotion !== void 0 ? { promotion } : {},
    supportsImages: raw.is_vl === true || raw.isVl === true,
    isReasoning: raw.is_reasoning === true || raw.isReasoning === true,
    contextWindow,
    availableContextWindows,
    ...maxTokens !== void 0 ? { maxTokens } : {},
    ...thinkingPolicy !== void 0 ? { thinkingPolicy } : {},
    ...defaultReasoningEffort !== void 0 ? { defaultReasoningEffort } : {},
    ...isRecord(modelParams) ? { modelParams: { ...modelParams } } : {},
    ...raw.is_default === true || raw.isDefault === true ? { isDefault: true } : {},
    ...raw.frontier === true ? { isFrontier: true } : {},
    ...raw.is_new === true || raw.isNew === true ? { isNew: true } : {},
    ...statelessReasoningSummary ? { statelessReasoningSummary: true } : {},
    ...responsesReasoningText ? { responsesReasoningText: true } : {},
    ...typeof raw.show_zero_price_factor === "boolean" ? { showZeroPriceFactor: raw.show_zero_price_factor } : typeof raw.showZeroPriceFactor === "boolean" ? { showZeroPriceFactor: raw.showZeroPriceFactor } : {},
    tags
  };
}
function parseSubtaskRouting(raw) {
  if (!isRecord(raw)) return {};
  const routes = {};
  for (const [purpose, item] of Object.entries(raw)) {
    if (!isRecord(item)) continue;
    const key = asNonEmptyString(item.key);
    if (declaresGeminiProtocol(item)) continue;
    if (key === null) continue;
    const format = resolveModelProtocol(item);
    const overrides = item.request_overrides ?? item.requestOverrides;
    routes[purpose] = {
      key,
      format,
      ...isRecord(overrides) ? { requestOverrides: { ...overrides } } : {}
    };
  }
  return routes;
}
function parseChatModesV2Payload(payload, opts = {}) {
  if (!isRecord(payload)) {
    throw new QwenError(QwenErrorCode.CATALOG_SCHEMA_INVALID, "chat-modes-v2 \u54CD\u5E94\u4E0D\u662F JSON \u5BF9\u8C61\u3002");
  }
  if (!Array.isArray(payload.catalog)) {
    throw new QwenError(
      QwenErrorCode.CATALOG_SCHEMA_INVALID,
      "chat-modes-v2 \u54CD\u5E94\u7F3A\u5C11 catalog \u6570\u7EC4\u3002"
    );
  }
  const seen = /* @__PURE__ */ new Set();
  const models = [];
  for (const item of payload.catalog) {
    const entry = parseModelEntry(item);
    if (entry === null || seen.has(entry.id)) continue;
    seen.add(entry.id);
    models.push(entry);
  }
  return {
    schemaVersion: CHAT_MODES_V2_SCHEMA_VERSION,
    models,
    subtaskRouting: parseSubtaskRouting(payload.subtask_routing ?? payload.subtaskRouting),
    fetchedAt: opts.fetchedAt ?? Date.now(),
    ...opts.etag ? { etag: opts.etag } : {}
  };
}
async function fetchChatModesV2(options) {
  const { siteId, endpoint, token, fetchImpl, timeoutMs, signal } = options;
  const site = siteOf(siteId);
  const { response, data } = await requestJson({
    label: "chat-modes",
    operation: "\u62C9\u53D6 chat-modes-v2 \u6A21\u578B\u76EE\u5F55",
    url: `${endpoint}${CHAT_MODES_V2_PATH}`,
    init: {
      method: "GET",
      headers: buildGatewayClientHeaders(site, { token })
    },
    fetchImpl,
    timeoutMs,
    signal,
    schemaErrorCode: QwenErrorCode.CATALOG_SCHEMA_INVALID
  });
  const etag = response.headers.get("etag") ?? response.headers.get("x-catalog-version") ?? void 0;
  return parseChatModesV2Payload(data, { etag });
}

// src/runtime/site-catalog.ts
var CATALOG_TTL_MS = 5 * 60 * 1e3;
var SiteCatalog = class {
  constructor(credentials, onChanged, logger) {
    this.credentials = credentials;
    this.onChanged = onChanged;
    this.logger = logger;
  }
  credentials;
  onChanged;
  logger;
  current = null;
  inflight = null;
  timer;
  scope = new AbortController();
  authenticated = null;
  get snapshot() {
    return this.current;
  }
  get models() {
    return this.current?.models ?? [];
  }
  start() {
    if (this.timer || this.scope.signal.aborted) return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), CATALOG_TTL_MS);
    this.timer.unref?.();
  }
  reset() {
    if (this.scope.signal.aborted) return;
    this.scope.abort();
    this.scope = new AbortController();
    this.inflight = null;
    this.current = null;
    if (this.authenticated === true) this.onChanged?.(this.credentials.siteId);
    this.authenticated = null;
  }
  dispose() {
    this.scope.abort();
    clearInterval(this.timer);
    this.timer = void 0;
  }
  async refresh(force = false) {
    const { signal } = this.scope;
    if (signal.aborted) return this.models;
    if (!force && this.current && Date.now() - this.current.fetchedAt < CATALOG_TTL_MS) {
      return this.current.models;
    }
    if (this.inflight) return this.inflight;
    const run = this.load(signal);
    this.inflight = run;
    try {
      return await run;
    } finally {
      if (this.inflight === run) this.inflight = null;
    }
  }
  async load(signal) {
    const { site, siteId } = this.credentials;
    try {
      const signedIn = await this.credentials.hasCredential();
      if (signal.aborted) return this.models;
      if (!signedIn) return this.signedOut("\u5C1A\u672A\u767B\u5F55");
      const cred = await this.credentials.getValidCredential();
      if (signal.aborted) return this.models;
      const next = await fetchChatModesV2({ ...this.credentials.gateway(cred), signal });
      if (signal.aborted) return this.models;
      const changed = !isDeepStrictEqual(this.current?.models, next.models) || !isDeepStrictEqual(this.current?.subtaskRouting, next.subtaskRouting);
      this.current = next;
      this.authenticated = true;
      this.logger?.info?.(
        `dsh-qwenwork-connect: chat-modes-v2 \u6A21\u578B\u76EE\u5F55\u5DF2\u5237\u65B0\uFF08${siteId}\uFF0C${next.models.length} \u4E2A\uFF09`
      );
      if (changed) this.onChanged?.(siteId);
      return next.models;
    } catch (error) {
      if (signal.aborted) return this.models;
      if (isAuthQwenError(error)) return this.signedOut("\u51ED\u636E\u672A\u5C31\u7EEA\u6216\u5DF2\u8FC7\u671F");
      this.logger?.warn?.(
        `dsh-qwenwork-connect: \u5237\u65B0 chat-modes-v2 \u76EE\u5F55\u5931\u8D25\uFF08${site.id}\uFF09\uFF1A${redactSecrets(error)}`
      );
      return this.models;
    }
  }
  signedOut(reason) {
    const previous = this.authenticated;
    this.current = null;
    this.authenticated = false;
    if (previous !== false) {
      this.logger?.info?.(`dsh-qwenwork-connect: ${this.credentials.site.label} ${reason}`);
    }
    if (previous === true) this.onChanged?.(this.credentials.siteId);
    return [];
  }
};

// src/protocol/auth/identities.ts
var AUTH_IDENTITIES_PATH = "/api/v1/adapter/auth/identities";
var AUTH_SWITCH_PATH = "/api/v1/adapter/auth/switch";
function parseIdentitiesPayload(payload, currentCredential) {
  const data = unwrapAdapterData(payload, "auth.identities");
  if (!Array.isArray(data.identities)) {
    throw new QwenError(QwenErrorCode.SCHEMA_INVALID, "\u8EAB\u4EFD\u76EE\u5F55\u54CD\u5E94\u7F3A\u5C11 identities \u6570\u7EC4\u3002");
  }
  const out = [];
  const personal = isRecord(data.c_site_user) ? data.c_site_user : null;
  if (personal) {
    const userId = asNonEmptyString(personal.user_id) ?? "";
    out.push({
      target: "c",
      userId,
      username: asNonEmptyString(personal.username) ?? asNonEmptyString(personal.name) ?? userId,
      orgId: null,
      orgName: null,
      teamId: null,
      teamName: null,
      role: null,
      status: "active",
      hasActivePlan: personal.has_active_plan === true,
      current: currentCredential.accountTarget === "c"
    });
  }
  for (const raw of data.identities) {
    if (!isRecord(raw)) continue;
    const userId = asNonEmptyString(raw.user_id) ?? asNonEmptyString(raw.userId);
    const orgId = asNonEmptyString(raw.org_id) ?? asNonEmptyString(raw.orgId);
    const teamId = asNonEmptyString(raw.team_id) ?? asNonEmptyString(raw.teamId);
    const orgType = asNonEmptyString(raw.org_type) ?? asNonEmptyString(raw.orgType);
    const target = raw.target === "c" || orgType === "personal" || orgId === null && teamId === null ? "c" : "biz";
    if (target === "c" && (personal || !userId)) continue;
    if (target === "biz" && (!orgId || !teamId)) continue;
    const current = (userId === null || currentCredential.user.id === userId) && currentCredential.accountTarget === target && (target === "c" || (currentCredential.user.teamId !== null ? currentCredential.user.teamId === teamId : currentCredential.user.organizationId === orgId));
    out.push({
      target,
      userId: userId ?? "",
      username: asNonEmptyString(raw.username) ?? asNonEmptyString(raw.name) ?? userId ?? "",
      orgId,
      orgName: asNonEmptyString(raw.org_name) ?? asNonEmptyString(raw.orgName) ?? asNonEmptyString(raw.team_name),
      teamId,
      teamName: asNonEmptyString(raw.team_name) ?? asNonEmptyString(raw.teamName),
      role: asNonEmptyString(raw.role),
      status: asNonEmptyString(raw.status) ?? "active",
      hasActivePlan: raw.has_active_plan === true || raw.hasActivePlan === true,
      current
    });
  }
  return out;
}
async function fetchAuthIdentities(options) {
  const { siteId, endpoint, credential, fetchImpl, timeoutMs, signal } = options;
  const site = siteOf(siteId);
  const { data } = await requestJson({
    label: "auth/identities",
    operation: "\u67E5\u8BE2\u8D26\u53F7\u8EAB\u4EFD\u5217\u8868",
    url: `${endpoint}${AUTH_IDENTITIES_PATH}`,
    init: {
      method: "GET",
      headers: buildGatewayClientHeaders(site, { token: credential.token })
    },
    fetchImpl,
    timeoutMs,
    maxBytes: 512 * 1024,
    signal
  });
  return parseIdentitiesPayload(data, credential);
}
async function switchAuthIdentity(options) {
  const {
    siteId,
    endpoint,
    credential,
    target,
    fetchImpl,
    timeoutMs,
    signal,
    now = Date.now()
  } = options;
  if (target.target === "biz" && (!target.teamId || target.teamId.trim() === "")) {
    throw new QwenError(QwenErrorCode.API_ERROR, "\u5207\u6362\u4F01\u4E1A\u8EAB\u4EFD\u5FC5\u987B\u63D0\u4F9B teamId\u3002");
  }
  const site = siteOf(siteId);
  const body = target.target === "c" ? { target: "c" } : { target: "biz", team_id: target.teamId.trim() };
  const { data: parsed } = await requestJson({
    label: "auth/switch",
    operation: "\u5207\u6362\u8EAB\u4EFD",
    url: `${endpoint}${AUTH_SWITCH_PATH}`,
    init: {
      method: "POST",
      headers: {
        ...buildGatewayClientHeaders(site, { token: credential.token }),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    },
    fetchImpl,
    timeoutMs,
    maxBytes: 256 * 1024,
    signal
  });
  const data = unwrapAdapterData(parsed, "auth.switch");
  const nextToken = asNonEmptyString(data.access_token) ?? asNonEmptyString(data.token);
  if (nextToken === null) {
    throw new QwenError(QwenErrorCode.SCHEMA_INVALID, "\u5207\u6362\u8EAB\u4EFD\u54CD\u5E94\u7F3A\u5C11 access_token\u3002");
  }
  const identityRec = isRecord(data.identity) ? data.identity : null;
  const claims = decodeJwtPayload(nextToken) ?? {};
  const { expiresAt } = resolveTokenExpiries([data], claims.exp, now);
  const nextRefreshToken = asNonEmptyString(data.refresh_token) ?? asNonEmptyString(data.refreshToken) ?? credential.refreshToken;
  const orgId = target.target === "c" ? null : asNonEmptyString(identityRec?.org_id) ?? asNonEmptyString(claims.biz_org_id) ?? target.orgId ?? null;
  const teamId = target.target === "c" ? null : asNonEmptyString(identityRec?.team_id) ?? asNonEmptyString(claims.team_id) ?? target.teamId ?? null;
  return normalizeCredential(
    {
      schemaVersion: CREDENTIAL_SCHEMA_VERSION,
      token: nextToken,
      refreshToken: nextRefreshToken,
      expiresAt,
      refreshTokenExpiresAt: credential.refreshTokenExpiresAt,
      loginDeviceId: credential.loginDeviceId,
      loginMethod: "identity-switch",
      accountTarget: target.target,
      gatewayOrigin: credential.gatewayOrigin,
      user: {
        id: asNonEmptyString(claims.user_id) ?? asNonEmptyString(claims.sub) ?? credential.user.id,
        name: asNonEmptyString(claims.username) ?? credential.user.name,
        username: asNonEmptyString(claims.username) ?? credential.user.username,
        email: asNonEmptyString(claims.email) ?? credential.user.email,
        organizationId: orgId,
        teamId,
        dataPolicyAgreed: credential.user.dataPolicyAgreed
      }
    },
    siteId
  );
}

// src/protocol/auth/pat-exchange.ts
var PAT_EXCHANGE_PATH = "/api/v1/jobToken/exchange";
async function exchangePersonalAccessToken(options) {
  const pat = options.personalToken.trim();
  if (pat === "") {
    throw new QwenError(QwenErrorCode.PAT_INVALID, "Personal Access Token \u4E0D\u80FD\u4E3A\u7A7A\u3002");
  }
  const site = siteOf(options.siteId);
  const endpoint = (options.gatewayOrigin ?? site.gateway).replace(/\/+$/, "");
  const now = options.now ?? Date.now();
  const { data: parsed } = await requestJson({
    label: "jobToken/exchange",
    operation: "PAT \u6362\u53D6\u767B\u5F55\u6001",
    url: `${endpoint}${PAT_EXCHANGE_PATH}`,
    init: {
      method: "POST",
      headers: {
        ...buildGatewayClientHeaders(site),
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ personal_token: pat })
    },
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    maxBytes: 256 * 1024,
    signal: options.signal,
    clientErrorCode: QwenErrorCode.PAT_INVALID
  });
  const root = isRecord(parsed) ? parsed : {};
  const data = isRecord(root.data) ? root.data : root;
  const token = asNonEmptyString(data.token) ?? asNonEmptyString(data.access_token);
  if (token === null) {
    throw new QwenError(QwenErrorCode.SCHEMA_INVALID, "PAT \u54CD\u5E94\u7F3A\u5C11\u6709\u6548\u7684 token\u3002");
  }
  const refreshToken = asNonEmptyString(data.refresh_token) ?? "";
  const claims = decodeJwtPayload(token) ?? {};
  const { expiresAt, refreshTokenExpiresAt } = resolveTokenExpiries([data, root], claims.exp, now);
  const machineId = options.machineId ?? await getOrCreateMachineId();
  return normalizeCredential(
    {
      schemaVersion: CREDENTIAL_SCHEMA_VERSION,
      token,
      refreshToken,
      expiresAt,
      refreshTokenExpiresAt,
      loginDeviceId: machineId,
      loginMethod: "pat",
      gatewayOrigin: options.gatewayOrigin,
      user: {
        id: asNonEmptyString(claims.user_id) ?? asNonEmptyString(claims.sub),
        name: asNonEmptyString(claims.username),
        username: asNonEmptyString(claims.username),
        email: asNonEmptyString(claims.email),
        organizationId: asNonEmptyString(claims.biz_org_id) ?? asNonEmptyString(claims.org_id),
        teamId: asNonEmptyString(claims.team_id),
        dataPolicyAgreed: true
      }
    },
    options.siteId
  );
}

// src/protocol/auth/token-refresh.ts
var REFRESH_PATH = "/api/v1/deviceToken/refresh";
function buildRefreshRequestBody(credential, siteId) {
  const site = siteOf(siteId);
  const teamId = credential.user.teamId?.trim() || null;
  let base;
  if (credential.accountTarget === "biz") {
    base = teamId !== null ? { refresh_token: credential.refreshToken, target: "biz", team_id: teamId } : {
      // Never emit target="biz" without team_id — gateway rejects it with
      // HTTP 400 INVALID_REFRESH_REQUEST (field: team_id, missing_required_field).
      refresh_token: credential.refreshToken
    };
  } else {
    base = { refresh_token: credential.refreshToken, target: "c" };
  }
  return {
    ...base,
    client_id: site.clientId,
    redirect_uri: site.redirectUri
  };
}
function parseRefreshResponse(json, now = Date.now()) {
  const root = isRecord(json) ? json : {};
  const inner = isRecord(root.data) ? root.data : null;
  const sources = inner ? [inner, root] : [root];
  const pickString = (...keys) => {
    for (const src of sources) {
      for (const key of keys) {
        const value = asNonEmptyString(src[key]);
        if (value !== null) return value;
      }
    }
    return null;
  };
  const token = pickString("device_token", "token");
  if (token === null) {
    throw new QwenError(QwenErrorCode.REFRESH_REJECTED, "Token \u7EED\u671F\u54CD\u5E94\u7F3A\u5C11\u6709\u6548\u8BBF\u95EE\u4EE4\u724C\u3002");
  }
  const refreshToken = pickString("refresh_token", "refreshToken");
  const jwtClaims = decodeJwtPayload(token);
  const { expiresAt, refreshTokenExpiresAt } = resolveTokenExpiries(sources, jwtClaims?.exp, now);
  return { token, refreshToken, expiresAt, refreshTokenExpiresAt };
}
async function refreshDeviceToken(options) {
  const { siteId, endpoint, credential, fetchImpl, timeoutMs, signal, now = Date.now() } = options;
  const site = siteOf(siteId);
  const { data } = await requestJson({
    label: "refresh",
    operation: "Token \u7EED\u671F",
    url: `${endpoint}${REFRESH_PATH}`,
    init: {
      method: "POST",
      headers: {
        ...buildGatewayClientHeaders(site),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(buildRefreshRequestBody(credential, siteId))
    },
    fetchImpl,
    timeoutMs,
    maxBytes: 256 * 1024,
    signal,
    networkErrorCode: QwenErrorCode.REFRESH_NETWORK,
    clientErrorCode: QwenErrorCode.REFRESH_REJECTED,
    clientErrorStatuses: [400, 401, 403],
    httpErrorCode: QwenErrorCode.REFRESH_NETWORK,
    schemaErrorCode: QwenErrorCode.REFRESH_REJECTED
  });
  return parseRefreshResponse(data, now);
}

// src/runtime/site-credentials.ts
var PROACTIVE_REFRESH_RETRY_COOLDOWN_MS = 5 * 60 * 1e3;
var SiteCredentials = class {
  constructor(siteId, store, transport, requestTimeoutMs, logger) {
    this.siteId = siteId;
    this.store = store;
    this.transport = transport;
    this.requestTimeoutMs = requestTimeoutMs;
    this.logger = logger;
    this.site = siteOf(siteId);
  }
  siteId;
  store;
  transport;
  requestTimeoutMs;
  logger;
  refreshInflight = null;
  proactiveRefreshCooldownUntil = 0;
  site;
  reset() {
    this.refreshInflight = null;
    this.proactiveRefreshCooldownUntil = 0;
  }
  fetchAt(endpoint) {
    return this.transport.forEndpoint(endpoint);
  }
  gateway(cred) {
    const endpoint = resolveGatewayOrigin(cred, this.siteId);
    return {
      siteId: this.siteId,
      endpoint,
      token: cred.token,
      fetchImpl: this.transport.forEndpoint(endpoint),
      timeoutMs: this.requestTimeoutMs
    };
  }
  auth(credential) {
    const endpoint = resolveGatewayOrigin(credential, this.siteId);
    return {
      siteId: this.siteId,
      endpoint,
      credential,
      fetchImpl: this.transport.forEndpoint(endpoint),
      timeoutMs: this.requestTimeoutMs
    };
  }
  async hasCredential() {
    const cred = await this.store.read(this.siteId);
    return cred !== void 0 && cred.token !== "";
  }
  async getValidCredential(opts = {}) {
    const current = await this.store.read(this.siteId);
    if (current === void 0) {
      throw new QwenError(
        QwenErrorCode.CREDENTIALS_MISSING,
        `\u672A\u627E\u5230 ${this.site.label} \u767B\u5F55\u51ED\u636E\u3002`
      );
    }
    const now = opts.now ?? Date.now();
    const skewMs = computeRefreshSkewMs(current);
    if (!opts.forceRefresh && !isTokenExpired(current, skewMs, now)) {
      return current;
    }
    if (!opts.forceRefresh && !isTokenExpired(current, 6e4, now) && now < this.proactiveRefreshCooldownUntil) {
      return current;
    }
    if (this.refreshInflight !== null) {
      return this.refreshInflight;
    }
    const run = this.refreshSerialized(now, opts.forceRefresh === true).then((updated) => {
      if (this.refreshInflight === run) this.proactiveRefreshCooldownUntil = 0;
      return updated;
    }).catch((error) => {
      if (this.refreshInflight === run && !opts.forceRefresh && !isTokenExpired(current, 6e4, now) && error instanceof QwenError && (error.code === QwenErrorCode.REFRESH_NETWORK || error.code === QwenErrorCode.REFRESH_REJECTED)) {
        this.proactiveRefreshCooldownUntil = now + PROACTIVE_REFRESH_RETRY_COOLDOWN_MS;
        this.logger?.warn?.(
          `dsh-qwenwork-connect: \u63D0\u524D\u7EED\u671F\u5931\u8D25\uFF08${this.siteId}\uFF0C\u5C06\u6682\u7528\u5C1A\u5728\u6709\u6548\u671F\u5185\u7684\u5F53\u524D\u51ED\u636E\u5E76\u7A0D\u540E\u91CD\u8BD5\uFF09\uFF1A${redactSecrets(error)}`
        );
        return current;
      }
      throw error;
    });
    this.refreshInflight = run;
    const clear = () => {
      if (this.refreshInflight === run) this.refreshInflight = null;
    };
    run.then(clear, clear);
    return run;
  }
  async listIdentities(signal) {
    const cred = await this.getValidCredential();
    return fetchAuthIdentities({ ...this.auth(cred), signal });
  }
  async switchIdentity(target, signal) {
    const cred = await this.getValidCredential();
    return switchAuthIdentity({ ...this.auth(cred), target, signal });
  }
  async exchangePat(personalToken, machineIdPath, signal) {
    const machineId = await getOrCreateMachineId(machineIdPath);
    signal?.throwIfAborted();
    return exchangePersonalAccessToken({
      siteId: this.siteId,
      personalToken,
      machineId,
      fetchImpl: this.transport.forEndpoint(this.site.gateway),
      timeoutMs: this.requestTimeoutMs,
      signal
    });
  }
  async resolveMissingTeamId(credential, signal) {
    try {
      const identity = await fetchAccountIdentity({ ...this.gateway(credential), signal });
      if (identity.teamId !== null || !identity.isBiz) {
        return identity;
      }
    } catch {
    }
    try {
      const identities = await fetchAuthIdentities({ ...this.auth(credential), signal });
      const matched = identities.find((item) => item.current && item.teamId !== null) ?? identities.find(
        (item) => item.target === "biz" && item.teamId !== null && (credential.user.organizationId === null || item.orgId === credential.user.organizationId) && (credential.user.id === null || item.userId === credential.user.id)
      );
      if (matched !== void 0) {
        return {
          isBiz: matched.target === "biz",
          organizationId: matched.orgId,
          teamId: matched.teamId
        };
      }
    } catch {
    }
    return null;
  }
  async persistAccountIdentity(expectedToken, identity) {
    return this.store.update(this.siteId, async (stored) => {
      if (stored === void 0 || stored.token !== expectedToken) return void 0;
      const nextTarget = identity.isBiz ? "biz" : "c";
      const nextOrgId = identity.organizationId ?? stored.user.organizationId;
      const nextTeamId = identity.teamId ?? stored.user.teamId;
      if (stored.accountTarget === nextTarget && stored.user.organizationId === nextOrgId && stored.user.teamId === nextTeamId) {
        return void 0;
      }
      return {
        ...stored,
        accountTarget: nextTarget,
        user: {
          ...stored.user,
          organizationId: nextOrgId,
          teamId: nextTeamId
        }
      };
    });
  }
  async backfillCredentialIdentity(credential, signal) {
    if (credential.accountTarget !== "biz" || credential.user.teamId !== null) {
      return credential;
    }
    const resolved = await this.resolveMissingTeamId(credential, signal);
    if (resolved === null) return credential;
    const persisted = await this.persistAccountIdentity(credential.token, resolved).catch(
      () => void 0
    );
    return persisted ?? credential;
  }
  async refreshSerialized(now, force) {
    const updated = await this.store.update(this.siteId, async (current) => {
      if (current === void 0) {
        throw new QwenError(
          QwenErrorCode.CREDENTIALS_MISSING,
          `\u672A\u627E\u5230 ${this.site.label} \u767B\u5F55\u51ED\u636E\u3002`
        );
      }
      if (!force && !isTokenExpired(current, computeRefreshSkewMs(current), now)) {
        return void 0;
      }
      if (!current.refreshToken) {
        throw new QwenError(
          QwenErrorCode.TOKEN_EXPIRED_NO_REFRESH,
          "\u767B\u5F55\u5DF2\u8FC7\u671F\u4E14\u51ED\u636E\u4E2D\u7F3A\u5C11 refresh token\u3002"
        );
      }
      let effective = current;
      if (effective.accountTarget === "biz" && !effective.user.teamId && !isTokenExpired(effective, 5e3, now)) {
        const resolved = await this.resolveMissingTeamId(effective);
        if (resolved !== null) {
          effective = {
            ...effective,
            accountTarget: resolved.isBiz ? "biz" : "c",
            user: {
              ...effective.user,
              organizationId: resolved.organizationId ?? effective.user.organizationId,
              teamId: resolved.teamId ?? effective.user.teamId
            }
          };
        }
      }
      const refreshed = await refreshDeviceToken({
        ...this.auth(effective),
        now
      });
      const rotatedRefresh = refreshed.refreshToken !== null && refreshed.refreshToken !== effective.refreshToken;
      const nextRefreshExpiresAt = refreshed.refreshTokenExpiresAt !== null ? refreshed.refreshTokenExpiresAt : rotatedRefresh ? null : effective.refreshTokenExpiresAt;
      return {
        ...effective,
        token: refreshed.token,
        refreshToken: refreshed.refreshToken ?? effective.refreshToken,
        expiresAt: refreshed.expiresAt,
        refreshTokenExpiresAt: nextRefreshExpiresAt
      };
    });
    if (updated === void 0) {
      throw new QwenError(
        QwenErrorCode.CREDENTIALS_MISSING,
        `\u672A\u627E\u5230 ${this.site.label} \u767B\u5F55\u51ED\u636E\u3002`
      );
    }
    return updated;
  }
};

// src/runtime/site-runtime.ts
var IDLE = { phase: "idle", url: null, error: null, account: null };
var SiteRuntime = class {
  constructor(options) {
    this.options = options;
    const { siteId, store, fetchImpl, requestTimeoutMs, logger, onCatalogChanged } = options;
    this.siteId = siteId;
    this.site = siteOf(siteId);
    this.transport = createSiteTransport(() => this.config().vpc, fetchImpl);
    this.credentials = new SiteCredentials(siteId, store, this.transport, requestTimeoutMs, logger);
    this.gateway = new ModelGateway(this.credentials, this.transport, requestTimeoutMs);
    this.catalog = new SiteCatalog(this.credentials, onCatalogChanged, logger);
    this.account = new SiteAccount(this.credentials);
  }
  options;
  siteId;
  site;
  transport;
  credentials;
  gateway;
  catalog;
  performance = new SitePerformance();
  account;
  login = IDLE;
  loginController;
  identityWrites = Promise.resolve();
  disposed = false;
  resolveRawConfig() {
    const raw = this.options.rawConfig;
    return typeof raw === "function" ? raw() : raw;
  }
  config() {
    return readPluginConfig(this.resolveRawConfig());
  }
  disabledModels() {
    return disabledForSite(this.resolveRawConfig(), this.siteId);
  }
  allModels() {
    return this.catalog.models;
  }
  catalogMetadata() {
    return this.catalog.snapshot;
  }
  visibleModels() {
    return filterEnabledModels(this.allModels(), this.disabledModels());
  }
  findModel(modelId) {
    return this.allModels().find((m) => m.id === modelId);
  }
  subtaskRoute(purpose) {
    return this.catalog.snapshot?.subtaskRouting[purpose];
  }
  hasCatalogLoaded() {
    return this.catalog.snapshot !== null;
  }
  hasCredential() {
    return this.credentials.hasCredential();
  }
  getValidCredential(opts = {}) {
    return this.credentials.getValidCredential(opts);
  }
  startBackgroundCatalogSync() {
    this.catalog.start();
  }
  onCredentialsReady() {
    if (this.disposed) return;
    this.resetIdentity();
    void this.refreshCatalog(true);
  }
  refreshCatalog(force = false) {
    return this.catalog.refresh(force);
  }
  openModelStream(options) {
    return this.gateway.openModelStream(options);
  }
  runWebSearch(params) {
    return this.gateway.runWebSearch(params);
  }
  ping(signal) {
    return this.gateway.ping(signal);
  }
  recordPerf(modelId, sample) {
    this.performance.record(modelId, sample);
  }
  perfSummary(modelId) {
    return this.performance.summary(modelId);
  }
  fetchAccountOverviewCached(force = false) {
    return this.account.fetchOverview(force);
  }
  updateDataPolicy(mode, signal) {
    return this.account.updatePolicy(mode, signal);
  }
  async buildStatusResponse(force = false, signal) {
    const account = this.account;
    const base = {
      provider: this.site.provider,
      siteId: this.siteId,
      siteLabel: this.site.label,
      gateway: this.site.gateway,
      settings: settingsSnapshotOf(this.resolveRawConfig())
    };
    const signedOut = { ...base, status: "signed-out" };
    let cred;
    try {
      cred = await this.options.store.read(this.siteId);
    } catch (cause) {
      const error = isQwenError(cause) ? cause.toJSON() : { code: QwenErrorCode.SCHEMA_INVALID, message: redactSecrets(cause, 200) };
      return { ...base, status: "unavailable", error };
    }
    signal?.throwIfAborted();
    if (!cred || account !== this.account) return signedOut;
    if (force || !this.hasCatalogLoaded()) await this.refreshCatalog(force);
    signal?.throwIfAborted();
    if (account !== this.account) return signedOut;
    const maasBaseUrl = this.gateway.lastBaseUrl;
    const connected = {
      ...base,
      gateway: resolveGatewayOrigin(cred, this.siteId),
      ...maasBaseUrl ? { maasBaseUrl } : {}
    };
    const models = () => catalogForCard(this.allModels(), this.disabledModels(), base.settings.contextWindowTier);
    try {
      const overview = await account.fetchOverview(force);
      signal?.throwIfAborted();
      const dataPolicy = await account.resolvePolicy(overview, force);
      signal?.throwIfAborted();
      if (account !== this.account) return signedOut;
      const { user, plan, quota, wallets } = overview;
      const perf = this.perfSummary();
      return {
        ...connected,
        status: "signed-in",
        nickname: user.name ?? user.username ?? cred.user.name ?? void 0,
        account: user.email ?? user.username ?? void 0,
        ...user.organizationName ? { organizationName: user.organizationName } : {},
        ...quota.remaining !== null ? { remaining: quota.remaining } : {},
        ...quota.used !== null ? { used: quota.used } : {},
        ...quota.total !== null ? { total: quota.total } : {},
        ...quota.usedPercentage !== null ? { usedPercentage: quota.usedPercentage } : {},
        ...plan.name ? { tierName: plan.name } : {},
        ...plan.pid ? { tier: plan.pid } : {},
        isPersonal: plan.isPersonalVersion,
        ...plan.nextDueDate ? { nextDueDate: plan.nextDueDate } : {},
        ...quota.nextResetAt ? { nextResetAt: quota.nextResetAt } : {},
        wallets,
        creditBaseline: account.creditBaseline(overview),
        models: models(),
        ...perf ? { perf } : {},
        ...dataPolicy ? { dataPolicy } : {}
      };
    } catch (cause) {
      if (signal?.aborted) throw cause;
      if (account !== this.account) return signedOut;
      const auth = isAuthQwenError(cause);
      const error = isQwenError(cause) ? cause.toJSON() : {
        code: auth ? QwenErrorCode.API_UNAUTHORIZED : QwenErrorCode.API_ERROR,
        message: redactSecrets(cause, 200)
      };
      if (auth) return { ...connected, status: "signed-out", error };
      return {
        ...connected,
        status: "unavailable",
        nickname: cred.user.name ?? cred.user.username ?? void 0,
        account: cred.user.email ?? void 0,
        models: models(),
        error
      };
    }
  }
  listIdentities(signal) {
    return this.credentials.listIdentities(signal);
  }
  async switchIdentity(target, signal) {
    const scope = this.beginLogin(signal);
    const next = await this.credentials.switchIdentity(target, scope);
    return this.commitLogin(next, scope, false);
  }
  async loginWithPat(personalToken, signal) {
    const scope = this.beginLogin(signal);
    const cred = await this.credentials.exchangePat(
      personalToken,
      this.options.machineIdPath,
      scope
    );
    return this.commitLogin(cred, scope, true);
  }
  /**
   * Synchronous-await device-flow login for CLI / headless callers, sharing the
   * exact same VPC transport, credential store serialization, and enterprise
   * `teamId` backfill as browser-initiated login.
   */
  async loginWithDeviceFlow(opts = {}) {
    const scope = this.beginLogin(opts.signal);
    const session = await createDeviceLoginSession({
      siteId: this.siteId,
      machineIdPath: this.options.machineIdPath,
      fetchImpl: this.credentials.fetchAt(this.site.gateway),
      signal: scope
    });
    opts.onUrl?.(session.url);
    const cred = await session.wait(scope);
    const committed = await this.commitLogin(cred, scope, true);
    return { url: session.url, credential: committed };
  }
  async startLogin() {
    const signal = this.beginLogin();
    const session = await createDeviceLoginSession({
      siteId: this.siteId,
      machineIdPath: this.options.machineIdPath,
      fetchImpl: this.credentials.fetchAt(this.site.gateway),
      signal
    });
    this.login = { ...IDLE, phase: "pending", url: session.url };
    void session.wait(signal).then(async (cred) => {
      const { user } = await this.commitLogin(cred, signal, true);
      if (signal.aborted) return;
      const { id, name: name2, organizationId, email } = user;
      this.login = {
        ...this.login,
        phase: "ready",
        account: { id, name: name2, organizationId, email }
      };
    }).catch((error) => {
      if (!signal.aborted) {
        this.login = { ...this.login, phase: "failed", error: redactSecrets(error, 200) };
      }
    });
    return { phase: "pending", url: session.url, siteId: this.siteId };
  }
  getLoginStatus() {
    return { ...this.login, siteId: this.siteId, siteLabel: this.site.label };
  }
  logout() {
    this.cancelLogin();
    return this.changeIdentity(() => this.options.store.clear(this.siteId));
  }
  invalidateCaches() {
    this.account.dispose();
    this.account = new SiteAccount(this.credentials);
    this.credentials.reset();
    this.gateway.clear();
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelLogin();
    this.catalog.dispose();
    this.account.dispose();
    this.gateway.clear();
    this.transport.dispose();
  }
  resetIdentity() {
    this.invalidateCaches();
    this.catalog.reset();
  }
  cancelLogin() {
    this.loginController?.abort();
    this.loginController = void 0;
    this.login = IDLE;
  }
  beginLogin(signal) {
    if (this.disposed) throw new DOMException("Site runtime disposed", "AbortError");
    this.cancelLogin();
    this.loginController = new AbortController();
    const scope = this.loginController.signal;
    return signal ? AbortSignal.any([scope, signal]) : scope;
  }
  // A store write already in progress cannot be aborted. Order clear after it,
  // without making logout wait for a remote login or a catalog refresh.
  changeIdentity(write) {
    const run = this.identityWrites.then(async () => {
      const result = await write();
      if (!this.disposed) this.resetIdentity();
      return result;
    });
    this.identityWrites = run.then(
      () => void 0,
      () => void 0
    );
    return run;
  }
  async commitLogin(cred, signal, enrich) {
    await this.changeIdentity(() => {
      signal.throwIfAborted();
      return this.options.store.write(this.siteId, cred);
    });
    signal.throwIfAborted();
    const result = enrich ? await this.credentials.backfillCredentialIdentity(cred, signal) : cred;
    signal.throwIfAborted();
    await this.refreshCatalog(true);
    signal.throwIfAborted();
    return result;
  }
};

// src/shared/contracts.ts
var PLUGIN_CORDIS_NAME = "llm-qwenwork";
var ROUTE_PREFIX = "/plugins/dsh-qwenwork";
var STATUS_PATH = `${ROUTE_PREFIX}/status`;
var LOGIN_START_PATH = `${ROUTE_PREFIX}/login/start`;
var LOGIN_STATUS_PATH = `${ROUTE_PREFIX}/login/status`;
var LOGIN_PAT_PATH = `${ROUTE_PREFIX}/login/pat`;
var LOGOUT_PATH = `${ROUTE_PREFIX}/logout`;
var IDENTITIES_PATH = `${ROUTE_PREFIX}/identities`;
var IDENTITIES_SWITCH_PATH = `${ROUTE_PREFIX}/identities/switch`;
var MODELS_TOGGLE_PATH = `${ROUTE_PREFIX}/models/toggle`;
var SETTINGS_PATH = `${ROUTE_PREFIX}/settings`;
var DATA_POLICY_PATH = `${ROUTE_PREFIX}/data-policy`;
var PING_PATH = `${ROUTE_PREFIX}/ping`;
function siteFromRequestUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl === "") return SITE_CN;
  try {
    const parsed = new URL(rawUrl, "http://localhost");
    return normalizeSiteId(parsed.searchParams.get("site"), SITE_CN);
  } catch {
    return SITE_CN;
  }
}

// src/host/adapter.ts
import crypto5 from "node:crypto";
import {
  attributionHeaders,
  LlmAdapter,
  LlmError as LlmError4,
  ProviderRequestId as ProviderRequestId2,
  ReasoningEffortId,
  resolveRetryPolicy
} from "@deepseek-ai/dsh-llm";

// src/host/image-pipeline.ts
import {
  fileHandleText,
  IMAGE_OFFLOAD_REQUIRED_CODE,
  LlmError,
  offloadedImageText,
  projectFilesToText,
  projectOffloadedImages,
  requestImageHandleText,
  requiredImageOffload,
  resolveImageAttachmentAccess,
  textOnlyImageText
} from "@deepseek-ai/dsh-llm";
function fitPixelBudget(width, height, maxPixels, maxDimension = DEFAULT_IMAGE_MAX_DIMENSION) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const pixelScale = w * h > maxPixels ? Math.sqrt(maxPixels / (w * h)) : 1;
  const dimScale = maxDimension > 0 && Math.max(w, h) > maxDimension ? maxDimension / Math.max(w, h) : 1;
  const scale = Math.min(pixelScale, dimScale);
  if (scale >= 1) return { width: w, height: h };
  return {
    width: Math.max(1, Math.floor(w * scale)),
    height: Math.max(1, Math.floor(h * scale))
  };
}
function buildImageRequestTarget(image, budget) {
  const { width, height } = fitPixelBudget(image.width, image.height, budget.pixelBudget);
  return {
    width,
    height,
    maxImageBytes: budget.maxPerImageBytes,
    imageTargetBytes: budget.maxPerImageBytes
  };
}
function estimateImageVisualTokens(width, height) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  return Math.max(85, Math.ceil(w * h / 750));
}
function imageAccessResolver({ attachments, fsService }) {
  if (attachments === void 0 || fsService === void 0) return () => void 0;
  return (ref) => resolveImageAttachmentAccess(
    attachments,
    (hostPath) => fsService.processPathFromHostPath(hostPath),
    ref
  );
}
function filePathResolver({ attachments, fsService }) {
  if (attachments === void 0 || fsService === void 0) return () => void 0;
  return (ref) => {
    const hostPath = attachments.fileHostPath(ref);
    return hostPath !== void 0 ? fsService.processPathFromHostPath(hostPath) : void 0;
  };
}
function createImageRequestPricing(params) {
  const { isVl, budget } = params;
  const resolveAccess = imageAccessResolver(params);
  return {
    priceImages(images) {
      return images.map((block) => {
        if (block.offloaded === true) {
          return {
            visualTokens: 0,
            text: offloadedImageText(block.attachment, resolveAccess(block.attachment))
          };
        }
        if (!isVl) {
          return {
            visualTokens: 0,
            text: textOnlyImageText(block.attachment)
          };
        }
        const target = buildImageRequestTarget(block.attachment, budget);
        return {
          visualTokens: estimateImageVisualTokens(target.width, target.height),
          text: requestImageHandleText(
            block.attachment,
            { width: target.width, height: target.height },
            resolveAccess(block.attachment)
          )
        };
      });
    }
  };
}
function attachmentKey(ref) {
  return String(ref.attachmentId);
}
function byteLengthOf(version) {
  return typeof version.bytes === "number" ? version.bytes : version.data.byteLength;
}
function collectRetainedImages(messages) {
  const out = [];
  for (const message of messages) {
    for (const block of message.content) {
      if (block.type === "image" && block.offloaded !== true) {
        out.push(block);
      }
    }
  }
  return out;
}
async function serializeRequestMessages(params) {
  const { options, isVl, budget, attachments } = params;
  const resolveImageAccess = imageAccessResolver(params);
  const resolveFilePath = filePathResolver(params);
  const projectedFiles = projectFilesToText(options.messages, resolveFilePath);
  const projected = projectOffloadedImages(
    projectedFiles,
    (ref) => offloadedImageText(ref, resolveImageAccess(ref))
  );
  const retainedRefs = collectRetainedImages(projected);
  const imageVersions = /* @__PURE__ */ new Map();
  if (retainedRefs.length > 0 && isVl) {
    if (attachments === void 0) {
      throw new LlmError(
        "QwenWork image input requires the durable attachment service",
        "UNSUPPORTED_CONTENT"
      );
    }
    let totalBytes = 0;
    for (const block of retainedRefs) {
      const id = attachmentKey(block.attachment);
      let loaded = imageVersions.get(id);
      if (loaded === void 0) {
        const target = buildImageRequestTarget(block.attachment, budget);
        loaded = await attachments.readImageRequest(block.attachment, target, options.signal);
        imageVersions.set(id, loaded);
      }
      totalBytes += byteLengthOf(loaded);
    }
    const offloadImages = requiredImageOffload(
      projected,
      {
        representation: "base64",
        maxBytes: budget.maxTotalBytes,
        maxImages: budget.maxImages
      },
      (block) => {
        const loaded = imageVersions.get(attachmentKey(block.attachment));
        return loaded !== void 0 ? byteLengthOf(loaded) : block.attachment.bytes;
      }
    );
    if (offloadImages > 0) {
      throw new LlmError(
        `Request images exceed budget (${retainedRefs.length} images, ${totalBytes} bytes)`,
        IMAGE_OFFLOAD_REQUIRED_CODE,
        { offloadImages }
      );
    }
  }
  const out = [];
  if (typeof options.system === "string" && options.system.trim() !== "") {
    out.push({ role: "system", text: options.system });
  }
  for (const message of projected) {
    if (message.role === "system" || message.role === "developer") {
      const text = joinTextBlocks(message.content, resolveImageAccess, resolveFilePath);
      if (text !== "") out.push({ role: "system", text });
      continue;
    }
    if (message.role === "assistant") {
      const textParts = [];
      const reasoningParts = [];
      const toolCalls = [];
      for (const block of message.content) {
        if (block.type === "text") textParts.push(block.text);
        else if (block.type === "reasoning") reasoningParts.push(block.text);
        else if (block.type === "tool-call") {
          toolCalls.push({
            id: String(block.id),
            name: block.name,
            arguments: block.arguments
          });
        }
      }
      const text = textParts.join("");
      const reasoning = reasoningParts.join("");
      const replayState = message.source !== void 0 && "replayState" in message.source ? message.source.replayState : void 0;
      if (text !== "" || toolCalls.length > 0 || replayState !== void 0) {
        out.push({
          role: "assistant",
          text,
          ...reasoning !== "" ? { reasoning } : {},
          toolCalls,
          ...replayState !== void 0 ? { replayState } : {}
        });
      }
      continue;
    }
    if (message.role === "tool") {
      const parts2 = buildContentParts(message.content, {
        isVl,
        imageVersions,
        resolveImageAccess,
        resolveFilePath
      });
      out.push({
        role: "tool",
        toolCallId: String(message.toolCallId),
        parts: parts2,
        ...message.isError === true ? { isError: true } : {}
      });
      continue;
    }
    const parts = buildContentParts(message.content, {
      isVl,
      imageVersions,
      resolveImageAccess,
      resolveFilePath
    });
    if (parts.length > 0) {
      out.push({ role: "user", parts });
    }
  }
  return out;
}
function buildContentParts(blocks, ctx) {
  const parts = [];
  for (const block of blocks) {
    if (block.type === "text") {
      if (block.text !== "") parts.push({ type: "text", text: block.text });
    } else if (block.type === "file") {
      parts.push({
        type: "text",
        text: fileHandleText(block.attachment, ctx.resolveFilePath(block.attachment))
      });
    } else if (block.type === "image") {
      if (!ctx.isVl || block.offloaded === true) {
        parts.push({
          type: "text",
          text: block.offloaded === true ? offloadedImageText(block.attachment, ctx.resolveImageAccess(block.attachment)) : textOnlyImageText(block.attachment)
        });
        continue;
      }
      const version = ctx.imageVersions.get(attachmentKey(block.attachment));
      if (version === void 0) {
        parts.push({ type: "text", text: textOnlyImageText(block.attachment) });
        continue;
      }
      parts.push({
        type: "text",
        text: requestImageHandleText(
          block.attachment,
          version,
          ctx.resolveImageAccess(block.attachment)
        )
      });
      parts.push({
        type: "image",
        mediaType: version.mediaType,
        base64Data: Buffer.from(version.data).toString("base64")
      });
    }
  }
  return parts;
}
function joinTextBlocks(blocks, resolveImageAccess, resolveFilePath) {
  const parts = [];
  for (const block of blocks) {
    if (block.type === "text") parts.push(block.text);
    else if (block.type === "file") {
      parts.push(fileHandleText(block.attachment, resolveFilePath(block.attachment)));
    } else if (block.type === "image") {
      parts.push(
        block.offloaded === true ? offloadedImageText(block.attachment, resolveImageAccess(block.attachment)) : textOnlyImageText(block.attachment)
      );
    }
  }
  return parts.join("");
}
function serializeToolSchemas(tools) {
  if (!tools?.length) return [];
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters
  }));
}

// src/host/pacing.ts
import { LlmError as LlmError2 } from "@deepseek-ai/dsh-llm";
var WAIT_SLICE_MS = 500;
function abortError2(signal) {
  return new LlmError2("QwenWork request aborted", "ABORTED", { cause: signal?.reason });
}
function sleepAbortable(ms, signal) {
  if (signal?.aborted) return Promise.reject(abortError2(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError2(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
var RequestPacer = class {
  buckets = /* @__PURE__ */ new Map();
  now;
  constructor(now = Date.now) {
    this.now = now;
  }
  resolveBucket(model, pacing) {
    return pacing.targetAliases[model] ?? (model || "default");
  }
  resolveIntervalMs(model, bucket, pacing) {
    const perTarget = pacing.targetIntervalsMs;
    if (typeof perTarget[bucket] === "number") return perTarget[bucket];
    if (typeof perTarget[model] === "number") return perTarget[model];
    return pacing.minIntervalMs;
  }
  stateFor(siteId, bucket) {
    const key = `${siteId}::${bucket}`;
    const existing = this.buckets.get(key);
    if (existing !== void 0) return existing;
    const created = { lastStartAt: 0, blockedUntil: 0 };
    this.buckets.set(key, created);
    return created;
  }
  /**
   * Wait until the target bucket's minimum interval and any active 429 cooldown
   * have elapsed. Re-reads config each slice so `.volatile()` edits apply live.
   */
  async wait(siteId, model, getConfig, signal) {
    for (; ; ) {
      if (signal?.aborted) throw abortError2(signal);
      const pacing = getConfig();
      if (!pacing.enabled) return;
      const bucket = this.resolveBucket(model, pacing);
      const intervalMs = this.resolveIntervalMs(model, bucket, pacing);
      const state = this.stateFor(siteId, bucket);
      const current = this.now();
      const nextAllowedAt = Math.max(state.lastStartAt + intervalMs, state.blockedUntil);
      if (current >= nextAllowedAt) {
        state.lastStartAt = current;
        return;
      }
      await sleepAbortable(Math.min(nextAllowedAt - current, WAIT_SLICE_MS), signal);
    }
  }
  /**
   * Freeze only the rate-limited target bucket after a 429 / RATE_LIMIT failure.
   * No-op when pacing is disabled.
   */
  recordRateLimit(siteId, model, retryAfterMs, getConfig) {
    const pacing = getConfig();
    if (!pacing.enabled) return;
    const bucket = this.resolveBucket(model, pacing);
    const intervalMs = this.resolveIntervalMs(model, bucket, pacing);
    const state = this.stateFor(siteId, bucket);
    const delayMs = typeof retryAfterMs === "number" && Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? retryAfterMs + pacing.cooldownBufferMs : Math.max(intervalMs, pacing.cooldownBufferMs);
    state.blockedUntil = Math.max(state.blockedUntil, this.now() + delayMs);
  }
};

// src/host/stream-assembly.ts
import {
  EMPTY_RESPONSE_CODE,
  LlmError as LlmError3,
  ProviderRequestId,
  ToolCallId
} from "@deepseek-ai/dsh-llm";
function upstreamLlmError(failure, upstreamRequestId) {
  return new LlmError3(failure.message, failure.llmCode, {
    status: failure.status,
    ...failure.retryAfterMs !== void 0 && Number.isFinite(failure.retryAfterMs) && failure.retryAfterMs > 0 ? { providerRetryAfterMs: failure.retryAfterMs } : {},
    ...upstreamRequestId ? { requestId: ProviderRequestId(upstreamRequestId) } : {}
  });
}
function* closeText(block) {
  if (block === null) return;
  yield {
    type: "block-end",
    index: block.index,
    block: { type: block.type, text: block.text }
  };
}
async function* assembleStream(events, upstreamRequestId, onFirstContent) {
  let outputChars = 0;
  let thinkingChars = 0;
  let nextBlockIndex = 0;
  let current = null;
  const toolBlocks = /* @__PURE__ */ new Map();
  let latestUsage = null;
  let finishReason = null;
  let replayState;
  for await (const event of events) {
    if (event.kind === "error") {
      const afterOutput = outputChars > 0 || thinkingChars > 0 || toolBlocks.size > 0;
      const failure = classifyUpstreamFailure(event.error, { afterOutput });
      throw upstreamLlmError(failure, upstreamRequestId);
    }
    if (event.kind === "usage") {
      latestUsage = event.usage;
      continue;
    }
    if (event.kind === "finish") {
      finishReason = event.reason;
      if (event.replayState !== void 0) {
        replayState = event.replayState;
      }
      continue;
    }
    if (event.kind === "reasoning-delta" || event.kind === "text-delta") {
      const type = event.kind === "reasoning-delta" ? "reasoning" : "text";
      if (current === null || current.type !== type) {
        yield* closeText(current);
        current = { index: nextBlockIndex++, type, text: "" };
        yield { type: "block-start", index: current.index, blockType: type };
      }
      current.text += event.text;
      if (type === "text") {
        if (outputChars === 0 && event.text.length > 0) onFirstContent();
        outputChars += event.text.length;
      } else {
        thinkingChars += event.text.length;
      }
      yield { type: event.kind, index: current.index, text: event.text };
      continue;
    }
    if (event.kind === "tool-call-delta") {
      yield* closeText(current);
      current = null;
      let slot = toolBlocks.get(event.slotIndex);
      if (slot === void 0) {
        slot = { blockIndex: nextBlockIndex++, name: "", args: "" };
        toolBlocks.set(event.slotIndex, slot);
        yield { type: "block-start", index: slot.blockIndex, blockType: "tool-call" };
      }
      const first = !slot.id;
      if (!slot.id) slot.id = event.id;
      slot.name += event.name ?? "";
      slot.args += event.argumentsDelta;
      if (!slot.id) continue;
      const name2 = first ? slot.name : event.name;
      yield {
        type: "tool-call-delta",
        index: slot.blockIndex,
        id: ToolCallId(slot.id),
        ...name2 ? { name: name2 } : {},
        argumentsDelta: first ? slot.args : event.argumentsDelta
      };
    }
  }
  yield* closeText(current);
  for (const [slotIndex, slot] of toolBlocks) {
    if (!slot.id) {
      slot.id = `call_${slotIndex}_${Date.now().toString(36)}`;
      yield {
        type: "tool-call-delta",
        index: slot.blockIndex,
        id: ToolCallId(slot.id),
        ...slot.name ? { name: slot.name } : {},
        argumentsDelta: slot.args
      };
    }
    yield {
      type: "block-end",
      index: slot.blockIndex,
      block: {
        type: "tool-call",
        id: ToolCallId(slot.id),
        name: slot.name,
        arguments: slot.args === "" ? "{}" : slot.args
      }
    };
  }
  const hasOutput = outputChars > 0 || toolBlocks.size > 0;
  if (finishReason === null && !hasOutput) {
    throw new LlmError3(
      `Upstream stream ended without finish or content (thinking ${thinkingChars} chars)`,
      "STREAM_CLOSED",
      upstreamRequestId ? { requestId: ProviderRequestId(upstreamRequestId) } : void 0
    );
  }
  if (!hasOutput && thinkingChars === 0) {
    throw new LlmError3(
      "QwenWork returned an empty response",
      EMPTY_RESPONSE_CODE,
      upstreamRequestId ? { requestId: ProviderRequestId(upstreamRequestId) } : void 0
    );
  }
  if (latestUsage !== null) {
    yield { type: "usage", usage: latestUsage };
  }
  const finalReason = finishReason === "tool-calls" || toolBlocks.size > 0 && finishReason === "stop" ? { kind: "tool-calls" } : finishReason === "max-tokens" || finishReason === null ? { kind: "max-tokens" } : { kind: "stop" };
  return {
    outputChars,
    thinkingChars,
    toolCalls: toolBlocks.size,
    finish: {
      type: "finish",
      reason: finalReason,
      ...replayState !== void 0 ? { replayState: { response: replayState } } : {}
    }
  };
}

// src/host/adapter.ts
var EFFORT_LABELS = Object.freeze({
  none: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "X-High",
  max: "Max"
});
function checkAbort(signal) {
  if (signal?.aborted) {
    throw new LlmError4("QwenWork request aborted", "ABORTED", { cause: signal.reason });
  }
}
function modelInfo(provider, entry, contextWindow) {
  const badge = resolveModelBadge(entry);
  return {
    provider,
    id: entry.id,
    name: formatModelDisplayName(entry),
    description: describeModel(entry, contextWindow),
    inputModalities: entry.supportsImages ? ["text", "image"] : ["text"],
    ...badge !== void 0 ? { badge } : {}
  };
}
var QwenWorkLlmAdapter = class extends LlmAdapter {
  runtimes;
  getAttachments;
  getFs;
  tracer;
  pacer = new RequestPacer();
  cachedRetryPolicy;
  constructor(options) {
    super();
    this.runtimes = options.runtimes;
    this.getAttachments = options.getAttachments;
    this.getFs = options.getFs;
    this.tracer = options.tracer;
  }
  providerInfo(provider) {
    const runtime = this.runtimeForProvider(provider);
    return {
      id: provider,
      name: runtime.site.label
    };
  }
  providerRetryPolicy(provider) {
    const siteId = siteIdOfProvider(provider);
    const runtime = siteId !== void 0 ? this.runtimes.get(siteId) : void 0;
    const maxDelayMs = runtime?.config().retry.maxDelayMs ?? DEFAULT_RETRY_MAX_DELAY_MS;
    if (this.cachedRetryPolicy?.maxDelayMs === maxDelayMs) {
      return this.cachedRetryPolicy.policy;
    }
    const policy = resolveRetryPolicy(
      {
        mode: "normal",
        // 4 次/分钟的配额下，5 次重试本身就会超过 1 分钟额度；3 次 + ≥16s 间隔才可能恢复。
        maxRetries: 3,
        backoff: {
          initialDelayMs: 500,
          maxDelayMs,
          jitterRatio: 0.1
        }
      },
      "dsh-qwenwork-connect retryPolicy"
    );
    this.cachedRetryPolicy = { maxDelayMs, policy };
    return policy;
  }
  async listModels(provider) {
    const runtime = this.runtimeForProvider(provider);
    if (!await runtime.hasCredential()) {
      return [];
    }
    if (!runtime.hasCatalogLoaded()) {
      await runtime.refreshCatalog(false);
    }
    const tier = runtime.config().generation.contextWindowTier;
    return runtime.visibleModels().map((entry) => modelInfo(provider, entry, resolveModelContextWindow(entry, tier)));
  }
  async resolveModel(provider, model, signal) {
    const ctx = await this.resolveCallContext(provider, model, signal);
    return ctx.resolvedModel;
  }
  imageRequestPricing(provider, model) {
    const siteId = siteIdOfProvider(provider);
    const runtime = siteId !== void 0 ? this.runtimes.get(siteId) : void 0;
    if (runtime === void 0) return void 0;
    const entry = runtime.findModel(model);
    if (entry === void 0) return void 0;
    return createImageRequestPricing({
      isVl: entry.supportsImages,
      budget: runtime.config().images,
      attachments: this.getAttachments?.(),
      fsService: this.getFs?.()
    });
  }
  imageRequestTarget(provider, _model, image) {
    const runtime = this.runtimeForProvider(provider);
    return buildImageRequestTarget(image, runtime.config().images);
  }
  async prepareCall(provider, model, signal) {
    const ctx = await this.resolveCallContext(provider, model, signal);
    return {
      model: ctx.resolvedModel,
      stream: (options) => this.streamWithContext(options, ctx)
    };
  }
  stream(options) {
    return this.streamDirect(options);
  }
  async *streamDirect(options) {
    const ctx = await this.resolveCallContext(options.provider, options.model, options.signal);
    yield* this.streamWithContext(options, ctx);
  }
  runtimeForProvider(provider) {
    const siteId = siteIdOfProvider(provider);
    const runtime = siteId !== void 0 ? this.runtimes.get(siteId) : void 0;
    if (runtime === void 0) {
      throw new LlmError4(
        `Provider "${provider}" is not owned by dsh-qwenwork-connect`,
        "NO_ADAPTER"
      );
    }
    return runtime;
  }
  async resolveCallContext(provider, requestedModel, signal) {
    checkAbort(signal);
    const runtime = this.runtimeForProvider(provider);
    if (!runtime.hasCatalogLoaded()) {
      await runtime.refreshCatalog(false);
      checkAbort(signal);
    }
    const entry = runtime.findModel(requestedModel);
    if (entry === void 0) {
      const authed = await runtime.hasCredential();
      checkAbort(signal);
      if (!authed) {
        throw new LlmError4(
          `\u5C1A\u672A\u767B\u5F55 ${runtime.site.label}\uFF0C\u65E0\u6CD5\u52A0\u8F7D chat-modes-v2 \u6A21\u578B\u76EE\u5F55\u3002`,
          "MISSING_CREDENTIAL"
        );
      }
      throw new LlmError4(
        `\u6A21\u578B "${requestedModel}" \u4E0D\u5728 ${runtime.site.label} \u7684 chat-modes-v2 \u76EE\u5F55\u4E2D\u3002`,
        "INVALID_REQUEST"
      );
    }
    const cfg = runtime.config();
    const configuredMaxOutputTokens = cfg.generation.maxOutputTokens;
    const defaultMaxTokens = configuredMaxOutputTokens > 0 ? configuredMaxOutputTokens : entry.maxTokens;
    const reasoningOptions = resolveModelReasoningOptions(entry);
    const reasoning = reasoningOptions !== void 0 ? {
      efforts: reasoningOptions.efforts.map((level) => ({
        id: ReasoningEffortId(level),
        name: EFFORT_LABELS[level]
      })),
      defaultEffort: ReasoningEffortId(reasoningOptions.defaultEffort)
    } : void 0;
    const effectiveContextWindow = resolveModelContextWindow(
      entry,
      cfg.generation.contextWindowTier
    );
    const resolvedModel = {
      ...modelInfo(provider, entry, effectiveContextWindow),
      id: requestedModel,
      context: { contextWindow: effectiveContextWindow },
      ...reasoning !== void 0 ? { reasoning } : {},
      ...defaultMaxTokens !== void 0 && defaultMaxTokens > 0 ? { defaultMaxTokens } : {}
    };
    return {
      runtime,
      entry,
      resolvedModel,
      defaultEffort: reasoningOptions?.defaultEffort
    };
  }
  async *streamWithContext(options, ctx) {
    let startedAt = Date.now();
    const { runtime, entry } = ctx;
    checkAbort(options.signal);
    const cfg = runtime.config();
    const messages = await serializeRequestMessages({
      options,
      isVl: entry.supportsImages,
      budget: cfg.images,
      attachments: this.getAttachments?.(),
      fsService: this.getFs?.()
    });
    checkAbort(options.signal);
    if (!messages.some((m) => m.role === "user")) {
      throw new LlmError4("messages must contain at least one user message", "INVALID_REQUEST");
    }
    const tools = serializeToolSchemas(options.tools);
    const sessionId = options.sessionId !== void 0 && String(options.sessionId) !== "" ? String(options.sessionId) : crypto5.randomUUID();
    const maxOutputTokens = typeof options.maxTokens === "number" && options.maxTokens > 0 ? Math.floor(options.maxTokens) : ctx.resolvedModel.defaultMaxTokens;
    const requestedEffort = normalizeReasoningEffort(
      options.reasoningEffort === void 0 ? void 0 : String(options.reasoningEffort)
    );
    const reasoningEffort = requestedEffort ?? ctx.defaultEffort;
    let firstContentAt = null;
    let upstreamRequestId;
    const titleSubtask = options.purpose === "session-title" ? runtime.subtaskRoute("title_generation") : void 0;
    const effectiveProtocol = titleSubtask?.format ?? entry.format;
    const effectiveModel = titleSubtask?.key ?? entry.id;
    const effectiveIsReasoning = titleSubtask !== void 0 ? false : entry.isReasoning;
    const effectiveModelParams = titleSubtask !== void 0 ? titleSubtask.requestOverrides : entry.modelParams;
    const traceTarget = {
      siteId: runtime.siteId,
      model: effectiveModel,
      protocol: effectiveProtocol
    };
    this.tracer?.record("request-start", {
      ...traceTarget,
      sessionId,
      reasoningEffort: effectiveIsReasoning ? reasoningEffort ?? null : null,
      messageCount: messages.length,
      toolCount: tools.length
    });
    try {
      await this.pacer.wait(
        runtime.siteId,
        effectiveModel,
        () => runtime.config().pacing,
        options.signal
      );
      startedAt = Date.now();
      const { response, requestId, events } = await runtime.openModelStream({
        protocol: effectiveProtocol,
        input: {
          model: effectiveModel,
          messages,
          tools,
          isReasoning: effectiveIsReasoning,
          ...effectiveIsReasoning && reasoningEffort !== void 0 ? { reasoningEffort } : {},
          sessionId,
          ...entry.statelessReasoningSummary === true && titleSubtask === void 0 ? { statelessReasoningSummary: true } : {},
          ...entry.responsesReasoningText === true && titleSubtask === void 0 ? { responsesReasoningText: true } : {},
          ...maxOutputTokens !== void 0 ? { maxOutputTokens } : {},
          ...options.temperature !== void 0 ? { temperature: options.temperature } : {},
          ...options.stop !== void 0 ? { stop: options.stop } : {},
          ...effectiveModelParams !== void 0 ? { modelParams: effectiveModelParams } : {}
        },
        sessionId,
        taskType: options.purpose,
        signal: options.signal,
        headerTimeoutMs: cfg.timeouts.headerMs,
        firstContentTimeoutMs: cfg.timeouts.firstContentMs,
        idleTimeoutMs: cfg.timeouts.idleMs,
        extraHeaders: attributionHeaders(),
        onHeaders: (info) => {
          this.tracer?.record("upstream-headers", {
            ...traceTarget,
            maasBaseUrl: info.maasBaseUrl,
            path: info.path,
            status: info.status,
            requestId: info.requestId ?? null,
            ms: Date.now() - startedAt
          });
        }
      });
      upstreamRequestId = requestId;
      if (!response.ok) {
        const text = await readResponseText(response, {
          timeoutMs: cfg.timeouts.headerMs,
          signal: options.signal,
          maxBytes: 64 * 1024
        }).catch(() => "");
        const parsed = parseUpstreamErrorText(text);
        const retryAfterMs = parseRetryAfterHeader(response.headers.get("retry-after"));
        const failure = classifyUpstreamFailure({
          status: response.status,
          ...parsed,
          ...retryAfterMs !== void 0 ? { retryAfterMs } : {}
        });
        throw upstreamLlmError(failure, upstreamRequestId);
      }
      const { outputChars, thinkingChars, toolCalls, finish } = yield* assembleStream(
        events,
        upstreamRequestId,
        () => {
          firstContentAt = Date.now();
          this.tracer?.record("first-content", {
            ...traceTarget,
            ms: firstContentAt - startedAt
          });
        }
      );
      checkAbort(options.signal);
      if (firstContentAt !== null && outputChars > 0) {
        const endedAt = Date.now();
        const genMs = endedAt - firstContentAt;
        runtime.recordPerf(effectiveModel, {
          ttftMs: firstContentAt - startedAt,
          charsPerSec: genMs > 0 ? outputChars / genMs * 1e3 : 0,
          totalMs: endedAt - startedAt,
          outputChars
        });
      }
      this.tracer?.record("stream-end", {
        ...traceTarget,
        finish: finish.reason.kind,
        outputChars,
        thinkingChars,
        toolCalls,
        ms: Date.now() - startedAt
      });
      yield finish;
    } catch (error) {
      if (error instanceof LlmError4 && error.code === "RATE_LIMIT") {
        this.pacer.recordRateLimit(
          runtime.siteId,
          effectiveModel,
          error.failure?.providerRetryAfterMs,
          () => runtime.config().pacing
        );
      }
      this.tracer?.record("stream-error", {
        ...traceTarget,
        error: redactSecrets(error),
        ms: Date.now() - startedAt
      });
      if (options.signal?.aborted) {
        throw new LlmError4("QwenWork request aborted", "ABORTED", { cause: error });
      }
      if (error instanceof LlmError4) throw error;
      if (error instanceof DOMException && error.name === "TimeoutError") {
        throw new LlmError4(error.message || "QwenWork request timed out", "TIMEOUT", {
          cause: error
        });
      }
      if (isQwenError(error)) {
        if (error.code === "CREDENTIALS_MISSING") {
          throw new LlmError4(error.message, "MISSING_CREDENTIAL", { cause: error });
        }
        if (error.code === "API_UNAUTHORIZED" || error.code === "REFRESH_REJECTED" || error.code === "TOKEN_EXPIRED_NO_REFRESH") {
          throw new LlmError4(error.message, "AUTH", { cause: error });
        }
        if (error.code === "TLS_CERTIFICATE") {
          throw new LlmError4(`${error.message} ${error.recovery}`, "TRANSPORT", { cause: error });
        }
        if (error.code === "SSE_OVERFLOW") {
          throw new LlmError4(`${error.message} ${error.recovery}`, "INVALID_RESPONSE", {
            cause: error,
            ...upstreamRequestId ? { requestId: ProviderRequestId2(upstreamRequestId) } : {}
          });
        }
      }
      throw new LlmError4(`QwenWork transport failed: ${redactSecrets(error)}`, "TRANSPORT", {
        cause: error,
        ...upstreamRequestId ? { requestId: ProviderRequestId2(upstreamRequestId) } : {}
      });
    }
  }
};

// src/host/config.ts
import z from "@deepseek-ai/schemastery";
function unwrapRef(field) {
  if (field !== null && typeof field === "object" && typeof field.get === "function") {
    return field.get();
  }
  return field;
}
function unwrapVolatileConfig(raw) {
  const root = unwrapRef(raw);
  if (typeof root !== "object" || root === null || Array.isArray(root)) {
    return {};
  }
  const out = {};
  for (const [key, value] of Object.entries(root)) {
    out[key] = unwrapRef(value);
  }
  return out;
}
function readPluginConfig2(raw) {
  return readPluginConfig(unwrapVolatileConfig(raw));
}
function settingsSnapshotOf2(raw) {
  return settingsSnapshotOf(unwrapVolatileConfig(raw));
}
var defaults = readPluginConfig({});
var Config = z.object({
  enabledSites: z.array(z.union([z.const("cn"), z.const("intl")])).default([...defaults.enabledSites]).description("\u542F\u7528\u7684\u5343\u95EE\u529E\u516C\u7AD9\u70B9\uFF08cn = \u56FD\u5185\u7248\uFF0Cintl = \u56FD\u9645\u7248\uFF09"),
  disabledModels: z.dict(z.array(z.string())).default({}).volatile().description('\u6309\u7AD9\u70B9\u8BB0\u5F55\u5DF2\u505C\u7528\u7684\u6A21\u578B key\uFF08\u5982 { cn: ["flash"] }\uFF09'),
  generation: z.object({
    maxOutputTokens: z.number().default(defaults.generation.maxOutputTokens),
    contextWindowTier: z.number().default(defaults.generation.contextWindowTier)
  }).default(defaults.generation).volatile().description(
    "\u751F\u6210\u53C2\u6570\uFF1AmaxOutputTokens\uFF080 = \u7531\u4E0A\u6E38\u51B3\u5B9A\uFF1B\u9ED8\u8BA4 131072\uFF09\u4E0E contextWindowTier\uFF080 = \u8DDF\u968F\u6A21\u578B\u9ED8\u8BA4\uFF09"
  ),
  images: z.object({
    maxTotalBytes: z.number().default(defaults.images.maxTotalBytes),
    maxPerImageBytes: z.number().default(defaults.images.maxPerImageBytes),
    maxImages: z.number().default(defaults.images.maxImages),
    pixelBudget: z.number().default(defaults.images.pixelBudget)
  }).default(defaults.images).volatile().description("\u89C6\u89C9\u8BF7\u6C42\u56FE\u7247\u9884\u7B97\uFF1A\u5355\u6B21\u603B\u5B57\u8282\u3001\u5355\u5F20\u5B57\u8282\u3001\u6700\u5927\u5F20\u6570\u4E0E\u5355\u56FE\u50CF\u7D20\u9884\u7B97"),
  timeouts: z.object({
    headerMs: z.number().default(defaults.timeouts.headerMs),
    firstContentMs: z.number().default(defaults.timeouts.firstContentMs),
    idleMs: z.number().default(defaults.timeouts.idleMs)
  }).default(defaults.timeouts).volatile().description("\u4E0A\u6E38\u54CD\u5E94\u5934 / \u9996\u5E27 / \u6D41\u7A7A\u95F2\u8D85\u65F6\uFF08\u6BEB\u79D2\uFF09"),
  vpc: z.object({
    caCertPath: z.string().default(defaults.vpc.caCertPath),
    insecureTls: z.boolean().default(defaults.vpc.insecureTls)
  }).default(defaults.vpc).volatile().description("\u4F01\u4E1A VPC \u7F51\u5173 TLS \u914D\u7F6E\uFF1AcaCertPath \u81EA\u7B7E\u6839\u8BC1\u4E66\u8DEF\u5F84\u6216\u663E\u5F0F\u5F00\u542F insecureTls"),
  stallGuard: z.object({
    enabled: z.boolean().default(defaults.stallGuard.enabled),
    maxContinues: z.number().default(defaults.stallGuard.maxContinues)
  }).default(defaults.stallGuard).volatile().description("\u300C\u53EA\u8BF4\u4E0D\u505A\u300D\u81EA\u52A8\u7EED\u8DD1\u5B88\u536B\u5F00\u5173\u4E0E\u6BCF\u6B21\u7528\u6237\u8F93\u5165\u540E\u7684\u6700\u5927\u7EED\u8DD1\u6B21\u6570"),
  retry: z.object({
    maxDelayMs: z.number().default(defaults.retry.maxDelayMs)
  }).default(defaults.retry).volatile().description(
    "\u4E0A\u6E38\u9650\u6D41/\u9519\u8BEF\u91CD\u8BD5\u7684\u5355\u6B21\u6700\u957F\u7B49\u5F85\uFF08\u6BEB\u79D2\uFF0C\u9ED8\u8BA4 60000\uFF0C\u7528\u4E8E\u627F\u63A5\u8D85\u8FC7 10s \u7684 Retry-After\uFF09"
  ),
  pacing: z.object({
    enabled: z.boolean().default(defaults.pacing.enabled),
    minIntervalMs: z.number().default(defaults.pacing.minIntervalMs),
    cooldownBufferMs: z.number().default(defaults.pacing.cooldownBufferMs),
    targetIntervalsMs: z.dict(z.number()).default({}),
    targetAliases: z.dict(z.string()).default({})
  }).default({
    enabled: defaults.pacing.enabled,
    minIntervalMs: defaults.pacing.minIntervalMs,
    cooldownBufferMs: defaults.pacing.cooldownBufferMs,
    targetIntervalsMs: {},
    targetAliases: {}
  }).volatile().description(
    "\u6309\u4E0A\u6E38\u914D\u989D\u6876\u8FDB\u884C\u5BA2\u6237\u7AEF\u8BF7\u6C42\u8282\u6D41\u4E0E 429 \u51B7\u5374\uFF08\u9ED8\u8BA4\u4EC5\u5728 429 \u540E\u51B7\u5374\uFF0C\u53EF\u6309\u6A21\u578B\u8BBE\u7F6E\u6700\u5C0F\u95F4\u9694\u4E0E\u522B\u540D\u5F52\u5E76\uFF09"
  ),
  debugTrace: z.object({
    enabled: z.boolean().default(defaults.debugTrace.enabled),
    logPath: z.string().default(defaults.debugTrace.logPath)
  }).default(defaults.debugTrace).volatile().description("\u8BF7\u6C42\u7EA7\u5F02\u6B65 JSONL \u8BCA\u65AD\u65E5\u5FD7\uFF08\u9ED8\u8BA4\u5173\u95ED\uFF09")
});

// src/host/dsh-credential-store.ts
function recordKeyForSite(siteId) {
  return `${PLUGIN_CORDIS_NAME}/${siteId}`;
}
var DshCredentialStore = class {
  getDshCredentials;
  standaloneStore;
  constructor(getDshCredentials, standaloneStore = new FileCredentialStore()) {
    this.getDshCredentials = getDshCredentials;
    this.standaloneStore = standaloneStore;
  }
  async read(siteId) {
    const svc = this.getDshCredentials();
    if (svc === void 0) {
      return this.standaloneStore.read(siteId);
    }
    const record = await svc.readRecord(recordKeyForSite(siteId));
    if (record !== void 0 && record.kind === "grant" && record.payload !== void 0) {
      return normalizeCredential(record.payload, siteId);
    }
    return void 0;
  }
  async write(siteId, credential) {
    const svc = this.getDshCredentials();
    if (svc === void 0) {
      await this.standaloneStore.write(siteId, credential);
      return;
    }
    await svc.modifyRecord(
      recordKeyForSite(siteId),
      async () => ({
        kind: "grant",
        payload: credential
      })
    );
  }
  async update(siteId, mutate) {
    const svc = this.getDshCredentials();
    if (svc === void 0) {
      return this.standaloneStore.update(siteId, mutate);
    }
    const key = recordKeyForSite(siteId);
    let result;
    await svc.modifyRecord(
      key,
      async (existing) => {
        const current = existing !== void 0 && existing.kind === "grant" && existing.payload !== void 0 ? normalizeCredential(existing.payload, siteId) : void 0;
        const next = await mutate(current);
        if (next === void 0) {
          result = current;
          return void 0;
        }
        result = next;
        return { kind: "grant", payload: next };
      }
    );
    return result;
  }
  async clear(siteId) {
    const svc = this.getDshCredentials();
    if (svc === void 0) {
      return this.standaloneStore.clear(siteId);
    }
    const key = recordKeyForSite(siteId);
    const had = await svc.readRecord(key) !== void 0;
    await svc.deleteRecord(key);
    return had;
  }
};

// src/host/routes.ts
var MAX_BODY_BYTES = 8192;
var READ_BODY_TIMEOUT_MS = 1e4;
var InvalidConfigChange = class extends Error {
  constructor(code, hint) {
    super(hint);
    this.code = code;
  }
  code;
};
function isOwnerPeer(peer) {
  return peer?.principal?.kind === "owner";
}
function sendJson(res, status, payload) {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(body);
}
function sendConfigError(res, code, error) {
  if (error instanceof InvalidConfigChange) {
    sendJson(res, 400, { error: error.code, hint: error.message });
  } else {
    sendJson(res, 400, { error: code, hint: redactSecrets(error, 200) });
  }
}
async function readJsonBody(req, signal) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const succeed = (value) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const onAbort = () => {
      req.destroy();
      fail(new DOMException("request aborted", "AbortError"));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => {
      req.destroy();
      fail(new Error("request body timeout"));
    }, READ_BODY_TIMEOUT_MS);
    req.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        fail(new Error("request body too large"));
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (text === "") {
        succeed({});
        return;
      }
      try {
        const parsed = JSON.parse(text);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          fail(new Error("body must be a JSON object"));
          return;
        }
        succeed(parsed);
      } catch {
        fail(new Error("invalid JSON body"));
      }
    });
    req.on("error", (error) => {
      fail(error instanceof Error ? error : new Error(String(error)));
    });
  });
}
function pathnameOf(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl === "") return "/";
  const q = rawUrl.indexOf("?");
  return q === -1 ? rawUrl : rawUrl.slice(0, q);
}
function queryParam(rawUrl, key) {
  if (typeof rawUrl !== "string") return null;
  const q = rawUrl.indexOf("?");
  if (q === -1) return null;
  try {
    return new URLSearchParams(rawUrl.slice(q + 1)).get(key);
  } catch {
    return null;
  }
}
function buildRouteTable(deps) {
  const routes = [
    {
      path: SETTINGS_PATH,
      requiresSite: false,
      handlers: {
        GET: ({ res }) => {
          sendJson(res, 200, { ok: true, settings: settingsSnapshotOf2(deps.rawConfig) });
        },
        POST: async ({ req, res, signal, editConfig }) => {
          try {
            const body = await readJsonBody(req, signal);
            let contextWindowChanged = false;
            let savedRaw;
            await editConfig((cur) => {
              const current = settingsSnapshotOf2(cur);
              const validated = validateSettingsPatch(body, current);
              if (!validated.ok) throw new InvalidConfigChange("invalid-settings", validated.error);
              contextWindowChanged = validated.patch.contextWindowTier !== void 0 && validated.patch.contextWindowTier !== current.contextWindowTier;
              savedRaw = nextSettingsRawConfig(cur, validated.patch);
              return savedRaw;
            });
            if (contextWindowChanged) {
              for (const id of deps.runtimes.keys()) {
                deps.onModelsChanged?.(id);
              }
            }
            sendJson(res, 200, {
              ok: true,
              settings: settingsSnapshotOf2(savedRaw ?? deps.rawConfig)
            });
          } catch (error) {
            sendConfigError(res, "settings-save-failed", error);
          }
        }
      }
    },
    {
      path: STATUS_PATH,
      requiresSite: true,
      handlers: {
        GET: async ({ res, rawUrl, runtime, signal }) => {
          const force = queryParam(rawUrl, "force") === "1";
          const status = await runtime.buildStatusResponse(force, signal);
          sendJson(res, 200, status);
        }
      }
    },
    {
      path: LOGIN_START_PATH,
      requiresSite: true,
      handlers: {
        POST: async ({ res, runtime }) => {
          try {
            const started = await runtime.startLogin();
            sendJson(res, 200, started);
          } catch (error) {
            sendJson(res, 500, { error: "login-start-failed", hint: redactSecrets(error, 200) });
          }
        }
      }
    },
    {
      path: LOGIN_STATUS_PATH,
      requiresSite: true,
      handlers: {
        GET: ({ res, runtime }) => {
          sendJson(res, 200, runtime.getLoginStatus());
        }
      }
    },
    {
      path: LOGIN_PAT_PATH,
      requiresSite: true,
      handlers: {
        POST: async ({ req, res, siteId, runtime, signal }) => {
          try {
            const body = await readJsonBody(req, signal);
            const token = typeof body.personalToken === "string" ? body.personalToken.trim() : "";
            if (token === "") {
              sendJson(res, 400, {
                error: "invalid-pat",
                hint: "\u8BF7\u63D0\u4F9B\u6709\u6548\u7684 Personal Access Token\u3002"
              });
              return;
            }
            const credential = await runtime.loginWithPat(token, signal);
            sendJson(res, 200, {
              ok: true,
              siteId,
              account: {
                id: credential.user.id,
                name: credential.user.name,
                organizationId: credential.user.organizationId,
                email: credential.user.email
              }
            });
          } catch (error) {
            const status = isQwenError(error) && error.code === "PAT_INVALID" ? 401 : 500;
            sendJson(res, status, { error: "pat-login-failed", hint: redactSecrets(error, 200) });
          }
        }
      }
    },
    {
      path: LOGOUT_PATH,
      requiresSite: true,
      handlers: {
        POST: async ({ res, siteId, runtime }) => {
          try {
            const removed = await runtime.logout();
            sendJson(res, 200, { ok: true, removed, siteId });
          } catch (error) {
            sendJson(res, 500, { error: "logout-failed", hint: redactSecrets(error, 200) });
          }
        }
      }
    },
    {
      path: IDENTITIES_PATH,
      requiresSite: true,
      handlers: {
        GET: async ({ res, siteId, runtime, signal }) => {
          try {
            const identities = await runtime.listIdentities(signal);
            sendJson(res, 200, { siteId, identities });
          } catch (error) {
            const status = isQwenError(error) && error.code === "API_UNAUTHORIZED" ? 401 : 500;
            sendJson(res, status, {
              error: "identities-failed",
              hint: redactSecrets(error, 200)
            });
          }
        }
      }
    },
    {
      path: IDENTITIES_SWITCH_PATH,
      requiresSite: true,
      handlers: {
        POST: async ({ req, res, siteId, runtime, signal }) => {
          try {
            const body = await readJsonBody(req, signal);
            const target = body.target === "c" || body.target === "biz" ? body.target : void 0;
            if (target === void 0) {
              sendJson(res, 400, { error: "invalid-target", hint: 'target \u5FC5\u987B\u4E3A "c" \u6216 "biz"\u3002' });
              return;
            }
            const teamId = typeof body.teamId === "string" ? body.teamId.trim() : void 0;
            const orgId = typeof body.orgId === "string" ? body.orgId.trim() : void 0;
            await runtime.switchIdentity({ target, teamId, orgId }, signal);
            sendJson(res, 200, { ok: true, siteId });
          } catch (error) {
            const status = isQwenError(error) && error.code === "API_UNAUTHORIZED" ? 401 : 400;
            sendJson(res, status, {
              error: "identity-switch-failed",
              hint: redactSecrets(error, 200)
            });
          }
        }
      }
    },
    {
      path: DATA_POLICY_PATH,
      requiresSite: true,
      handlers: {
        POST: async ({ req, res, siteId, runtime, signal }) => {
          try {
            const body = await readJsonBody(req, signal);
            const mode = body.mode === "private" || body.mode === "shared" ? body.mode : void 0;
            if (mode === void 0) {
              sendJson(res, 400, {
                error: "invalid-data-policy",
                hint: 'mode \u5FC5\u987B\u4E3A "private" \u6216 "shared"\u3002'
              });
              return;
            }
            const dataPolicy = await runtime.updateDataPolicy(mode, signal);
            sendJson(res, 200, { ok: true, siteId, dataPolicy });
          } catch (error) {
            const status = isQwenError(error) && error.code === "API_UNAUTHORIZED" ? 401 : 400;
            sendJson(res, status, {
              error: "data-policy-failed",
              hint: redactSecrets(error, 200)
            });
          }
        }
      }
    },
    {
      path: MODELS_TOGGLE_PATH,
      requiresSite: true,
      handlers: {
        POST: async ({ req, res, siteId, signal, editConfig }) => {
          try {
            const body = await readJsonBody(req, signal);
            const model = typeof body.model === "string" ? body.model.trim() : "";
            const enabled = typeof body.enabled === "boolean" ? body.enabled : void 0;
            if (model === "" || enabled === void 0) {
              sendJson(res, 400, {
                error: "invalid-toggle",
                hint: "\u5FC5\u987B\u63D0\u4F9B model \u4E0E enabled \u5B57\u6BB5\u3002"
              });
              return;
            }
            await editConfig((cur) => nextRawConfig(cur, siteId, model, enabled));
            deps.onModelsChanged?.(siteId);
            sendJson(res, 200, { ok: true, siteId, model, enabled });
          } catch (error) {
            sendConfigError(res, "toggle-failed", error);
          }
        }
      }
    },
    {
      path: PING_PATH,
      requiresSite: true,
      handlers: {
        GET: async ({ res, runtime, signal }) => {
          const result = await runtime.ping(signal);
          sendJson(res, result.ok ? 200 : 502, result);
        }
      }
    }
  ];
  return new Map(routes.map((route) => [route.path, route]));
}
function createPluginRoutesHandler(deps) {
  const routeTable = buildRouteTable(deps);
  const editConfig = async (change) => {
    const editor = deps.rootCtx.get("configEditor");
    const entry = deps.rootCtx.fiber?.entry;
    if (editor === void 0 || entry === void 0) {
      throw new Error("DSH configEditor \u670D\u52A1\u4E0D\u53EF\u7528\uFF0C\u65E0\u6CD5\u6301\u4E45\u5316\u914D\u7F6E\u3002");
    }
    await editor.edit(entry, change);
  };
  return async (req, res, peer) => {
    if (!isOwnerPeer(peer)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    const method = (req.method ?? "GET").toUpperCase();
    const pathname = pathnameOf(req.url);
    const route = routeTable.get(pathname);
    if (route === void 0) {
      sendJson(res, 404, { error: "not-found", path: pathname });
      return;
    }
    const handler = route.handlers[method];
    if (handler === void 0) {
      if (!res.writableEnded && !res.destroyed) {
        const allow = Object.keys(route.handlers).join(", ");
        res.writeHead(405, {
          allow,
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store"
        });
        res.end(JSON.stringify({ error: "method-not-allowed" }));
      }
      return;
    }
    const siteId = siteFromRequestUrl(req.url);
    const runtime = deps.runtimes.get(siteId);
    if (route.requiresSite !== false && runtime === void 0) {
      sendJson(res, 404, { error: "site-disabled", siteId });
      return;
    }
    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on("close", onClose);
    try {
      await handler({
        req,
        res,
        rawUrl: req.url,
        siteId,
        runtime,
        signal: controller.signal,
        editConfig
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      deps.logger?.warn?.("dsh-qwenwork-connect: route handler failed", pathname, error);
      sendJson(res, 500, { error: "internal-error", hint: redactSecrets(error, 200) });
    } finally {
      res.off("close", onClose);
    }
  };
}
function registerPluginRoutes(webCtx, deps) {
  const webServer = webCtx.get("webServer") ?? webCtx.webServer;
  if (webServer === void 0) return;
  const handler = createPluginRoutesHandler(deps);
  const dispose = webServer.register({
    kind: "prefix",
    path: ROUTE_PREFIX,
    handler
  });
  webCtx.effect(() => dispose, "dsh-qwenwork-connect: web routes");
}

// src/host/stall-guard.ts
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { z as z2 } from "zod";

// src/host/stall-detector.ts
var QUESTION_ENDING = /[?？]\s*$/;
var WAIT_FOR_USER_PATTERNS = [
  /(?:请你|请您|麻烦你|需要你|等你|请先|请确认|请提供|请选择|请告知|告诉我|回复我|你来决定|是否需要|要不要|想让我)/,
  /\b(?:please confirm|let me know|would you like|do you want|should i|which option|waiting for your|need your input)\b/i
];
var ANNOUNCED_ACTION_PATTERNS = [
  /(?:接下来|下面|现在|马上|立刻|随后|先来|我先|我去|我将|我会|准备|开始|继续)(?:为你|帮你|给您)?(?:查看|检查|读取|搜索|查找|分析|修改|编辑|编写|创建|更新|运行|执行|测试|验证|排查|修复|安装|部署|构建|重启)/,
  /(?:让我(?:先|来)?|我来(?:先|帮)?)(?:查看|检查|读取|搜索|查找|分析|修改|编辑|编写|创建|运行|执行|测试|验证|排查|修复)/,
  /\b(?:let me|i(?:'ll| will|'m going to)|next,?\s+i(?:'ll| will)|now\s+i(?:'ll| will))\s+(?:check|read|inspect|search|find|edit|modify|write|create|update|run|execute|test|verify|fix|install|build)\b/i
];
function detectStall(text, toolCallCount) {
  if (toolCallCount > 0) return { stalled: false };
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.length > 600) return { stalled: false };
  if (QUESTION_ENDING.test(trimmed)) return { stalled: false };
  for (const pattern of WAIT_FOR_USER_PATTERNS) {
    if (pattern.test(trimmed)) return { stalled: false };
  }
  for (const pattern of ANNOUNCED_ACTION_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { stalled: true, reason: "announced-next-step-without-tool-call" };
    }
  }
  return { stalled: false };
}

// src/host/stall-guard.ts
var STALL_PROJECTION_KEY = "qwenwork.stallGuard";
var STALL_STEER_SOURCE_KIND = "qwenwork-stall-continue";
var StallProjectionStateSchema = z2.object({
  turn: z2.number().nullable(),
  continues: z2.number(),
  stalledProvider: z2.string().nullable()
});
function initStallProjection() {
  return { turn: null, continues: 0, stalledProvider: null };
}
function stalledProviderOf(message) {
  if (!isRecord(message) || !Array.isArray(message.content)) return null;
  const source = message.source;
  const provider = isRecord(source) ? source.provider : void 0;
  if (typeof provider !== "string") return null;
  const parts = [];
  let toolCalls = 0;
  for (const block of message.content) {
    if (!isRecord(block)) continue;
    if (block.type === "tool-call") toolCalls += 1;
    if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
  }
  return detectStall(parts.join(""), toolCalls).stalled ? provider : null;
}
function foldStallEvent(state, event) {
  const data = event.data;
  if (!data) return state;
  if (event.type === "turn/start") {
    if (typeof data.turn !== "number" || data.turn === state.turn) return state;
    return { ...state, turn: data.turn, stalledProvider: null };
  }
  if (event.type === "user/message") {
    const kind = isRecord(data.source) ? data.source.kind : void 0;
    const continues = kind === "user" ? 0 : kind === STALL_STEER_SOURCE_KIND ? state.continues + 1 : state.continues;
    return state.stalledProvider === null && continues === state.continues ? state : { ...state, continues, stalledProvider: null };
  }
  if (state.turn === null || data.turn !== void 0 && data.turn !== state.turn) {
    return state;
  }
  if (event.type === "turn/end" || event.type === "turn/abort" || event.type === "turn/error") {
    return { ...state, turn: null, stalledProvider: null };
  }
  if (event.type === "assistant/message") {
    const provider = data.interrupted === true ? null : stalledProviderOf(data.message);
    return provider === state.stalledProvider ? state : { ...state, stalledProvider: provider };
  }
  if (state.stalledProvider !== null && (event.type === "step/start" || event.type === "assistant/attempt")) {
    return { ...state, stalledProvider: null };
  }
  return state;
}
function installStallGuard(ctx, options) {
  const registry = ctx.get("sessionProjections");
  if (registry === void 0) return () => void 0;
  const ownedProviders = new Set(options.providers);
  let disposed = false;
  let handle = null;
  void Promise.resolve(
    registry.register({
      key: STALL_PROJECTION_KEY,
      stateVersion: 2,
      stateSchema: StallProjectionStateSchema,
      init: initStallProjection,
      apply: foldStallEvent
    })
  ).then((registered) => {
    if (disposed) return registered.dispose();
    handle = registered;
  }).catch((error) => {
    options.logger?.warn?.("dsh-qwenwork-connect: stall-guard projection \u6CE8\u518C\u5931\u8D25", error);
  });
  const off = ctx.on("agent/turn-stopping", ({ agent, turn, signal }) => {
    if (disposed || !handle || agent?.session === void 0) return;
    const state = handle.stateOf(agent.session);
    if (state.turn === null || turn !== void 0 && state.turn !== turn) return;
    if (!state.stalledProvider || !ownedProviders.has(state.stalledProvider)) return;
    const inbox = agent.inbox;
    if (signal?.aborted || (inbox?.nextTurn?.length ?? 0) > 0 || (inbox?.nextStep?.length ?? 0) > 0) {
      return;
    }
    const cfg = readPluginConfig2(options.rawConfig).stallGuard;
    if (!cfg.enabled || state.continues >= cfg.maxContinues) return;
    agent.steer(
      createUserMessage({
        content: [
          { type: "text", text: "\u8BF7\u76F4\u63A5\u6267\u884C\u4F60\u521A\u624D\u63D0\u5230\u7684\u4E0B\u4E00\u6B65\u64CD\u4F5C\uFF0C\u4E0D\u8981\u53EA\u505C\u7559\u5728\u53E3\u5934\u8BF4\u660E\u3002" }
        ],
        source: { kind: STALL_STEER_SOURCE_KIND }
      })
    );
  });
  return () => {
    if (disposed) return;
    disposed = true;
    off();
    void handle?.dispose().catch(() => void 0);
    handle = null;
  };
}

// src/host/trace.ts
import fs2 from "node:fs/promises";
import os2 from "node:os";
import path2 from "node:path";
var MAX_PENDING_WRITES = 256;
function sanitizeTraceData(data) {
  const out = {};
  for (const [key, value] of Object.entries(data)) {
    out[key] = typeof value === "string" ? redactSecrets(value, 512) : value;
  }
  return out;
}
var DebugTracer = class {
  getConfig;
  ensuredDirs = /* @__PURE__ */ new Set();
  queue = Promise.resolve();
  pending = 0;
  constructor(getConfig) {
    this.getConfig = getConfig;
  }
  record(event, data) {
    const cfg = this.getConfig();
    if (!cfg.enabled || this.pending >= MAX_PENDING_WRITES) return;
    const targetPath = cfg.logPath !== "" ? cfg.logPath : path2.join(os2.homedir(), ".dsh", "logs", "qwenwork-trace.log");
    const dir = path2.dirname(targetPath);
    const line = `${JSON.stringify({
      ts: (/* @__PURE__ */ new Date()).toISOString(),
      event,
      ...sanitizeTraceData(data)
    })}
`;
    this.pending += 1;
    this.queue = this.queue.catch(() => void 0).then(async () => {
      if (!this.ensuredDirs.has(dir)) {
        await fs2.mkdir(dir, { recursive: true });
        this.ensuredDirs.add(dir);
      }
      await fs2.appendFile(targetPath, line, { mode: 384 });
    }).catch(() => {
      this.ensuredDirs.delete(dir);
    }).finally(() => {
      this.pending = Math.max(0, this.pending - 1);
    });
  }
};

// src/host/web-search-provider.ts
import { HarnessError } from "@deepseek-ai/dsh-llm";
var QWENWORK_WEB_SEARCH_PROVIDER_ID = "qwenwork-web-search";
async function resolveSearchRuntime(runtimes, llmProvider) {
  const preferredSite = siteIdOfProvider(llmProvider);
  if (preferredSite !== void 0) {
    const preferred = runtimes.get(preferredSite);
    if (preferred !== void 0 && await preferred.hasCredential()) {
      return preferred;
    }
  }
  for (const runtime of runtimes.values()) {
    if (await runtime.hasCredential()) {
      return runtime;
    }
  }
  return void 0;
}
function createQwenWorkWebSearchProvider(runtimes) {
  return {
    id: QWENWORK_WEB_SEARCH_PROVIDER_ID,
    title: "QwenWork Web Search",
    description: {
      en: "Managed MaaS web search powered by your signed-in QwenWork account.",
      zh: "\u590D\u7528\u5DF2\u767B\u5F55\u5343\u95EE\u529E\u516C\u8D26\u53F7\u7684 MaaS \u6258\u7BA1\u8054\u7F51\u641C\u7D22\u670D\u52A1\u3002"
    },
    available() {
      return runtimes.size > 0;
    },
    async ready(llmProvider) {
      return await resolveSearchRuntime(runtimes, llmProvider) !== void 0;
    },
    async search(request, signal) {
      if (signal?.aborted) {
        throw new HarnessError("QwenWork web search aborted", "WEB_ABORTED", {
          cause: signal.reason
        });
      }
      const runtime = await resolveSearchRuntime(runtimes, request.llmProvider);
      if (runtime === void 0) {
        throw new HarnessError(
          "QwenWork Web Search \u9700\u8981\u5148\u767B\u5F55\u4EFB\u4E00\u5343\u95EE\u529E\u516C\u7AD9\u70B9\uFF08\u56FD\u5185\u7248\u6216\u56FD\u9645\u7248\uFF09\u3002",
          "WEB_PROVIDER_CREDENTIAL_MISSING"
        );
      }
      try {
        const response = await runtime.runWebSearch({
          query: request.query,
          ...request.maxResults !== void 0 ? { maxResults: request.maxResults } : {},
          signal
        });
        return {
          sources: response.results.map((item) => {
            const snippet = item.snippet ?? item.content;
            const summary = item.content !== void 0 && item.content !== snippet ? item.content : void 0;
            return {
              url: item.url,
              title: item.title,
              ...snippet !== void 0 ? { snippet } : {},
              ...summary !== void 0 ? { summary } : {},
              ...item.publishedAt !== void 0 ? { publishedAt: item.publishedAt } : {}
            };
          }),
          truncated: false
        };
      } catch (error) {
        if (signal?.aborted) {
          throw new HarnessError("QwenWork web search aborted", "WEB_ABORTED", { cause: error });
        }
        if (error instanceof HarnessError) throw error;
        throw new HarnessError(
          `QwenWork Web Search \u5931\u8D25\uFF1A${redactSecrets(error, 200)}`,
          "WEB_PROVIDER_ERROR",
          { cause: error }
        );
      }
    }
  };
}
function registerQwenWorkWebSearch(webCtx, runtimes, logger) {
  const web = webCtx.get("web") ?? webCtx.web;
  if (web === void 0 || typeof web.registerSearchProvider !== "function") return;
  try {
    const dispose = web.registerSearchProvider(createQwenWorkWebSearchProvider(runtimes));
    webCtx.effect(() => dispose, "dsh-qwenwork-connect: web search provider");
  } catch (error) {
    logger?.warn?.("dsh-qwenwork-connect: web search provider registration failed", error);
  }
}

// src/host/index.ts
var name = PLUGIN_CORDIS_NAME;
var inject = ["llm"];
function apply(ctx, config) {
  const initialConfig = readPluginConfig2(config);
  const readPlainConfig = () => unwrapVolatileConfig(config);
  const credentialStore = new DshCredentialStore(
    () => ctx.get("credentials")
  );
  const tracer = new DebugTracer(() => readPluginConfig2(config).debugTrace);
  let directoryHandle = null;
  const directoryEntries = [];
  const publishModelsChanged = (siteId) => {
    try {
      directoryHandle?.replace?.(directoryEntries);
      if (siteId !== void 0) {
        const provider = runtimes.get(siteId)?.site.provider;
        if (provider !== void 0) {
          ctx.emit("llm/models-updated", provider);
        }
      }
    } catch (error) {
      ctx.logger?.warn?.("dsh-qwenwork-connect: \u76EE\u5F55\u5237\u65B0\u901A\u77E5\u5931\u8D25", error);
    }
  };
  const settingsNs = ctx.fiber?.entry?.options?.id ?? name;
  let skipInitialCredentialsReady = ctx.get("credentials") !== void 0;
  const runtimes = /* @__PURE__ */ new Map();
  for (const siteId of initialConfig.enabledSites) {
    try {
      const runtime = new SiteRuntime({
        siteId,
        store: credentialStore,
        rawConfig: readPlainConfig,
        logger: ctx.logger,
        onCatalogChanged: publishModelsChanged
      });
      runtime.startBackgroundCatalogSync();
      runtimes.set(siteId, runtime);
      directoryEntries.push({
        provider: runtime.site.provider,
        displayName: runtime.site.label,
        settingsNs,
        settingsPath: []
      });
    } catch (error) {
      ctx.logger?.error?.(`dsh-qwenwork-connect: \u7AD9\u70B9 ${siteId} \u521D\u59CB\u5316\u5931\u8D25`, error);
    }
  }
  ctx.effect(
    () => () => {
      for (const runtime of runtimes.values()) {
        try {
          runtime.dispose();
        } catch {
        }
      }
      runtimes.clear();
    },
    "dsh-qwenwork-connect: site runtimes"
  );
  const providers = [...runtimes.values()].map((r) => r.site.provider);
  if (providers.length > 0) {
    try {
      const adapter = new QwenWorkLlmAdapter({
        runtimes,
        getAttachments: () => ctx.get("attachments"),
        getFs: () => ctx.get("fs"),
        tracer
      });
      const releaseAdapter = ctx.llm.registerAdapter(providers, adapter);
      let releaseDirectory;
      try {
        releaseDirectory = ctx.llm.registerConfigurableProviders(directoryEntries);
      } catch (error) {
        releaseAdapter();
        throw error;
      }
      directoryHandle = releaseDirectory;
      ctx.on("loader/volatile-update", (paths) => {
        if (paths.some(([key]) => key === "retry")) releaseAdapter.replace(providers);
      });
      ctx.effect(
        () => () => {
          directoryHandle = null;
          releaseAdapter();
          releaseDirectory();
        },
        "dsh-qwenwork-connect: llm adapter & directory"
      );
      ctx.logger?.info?.(
        `dsh-qwenwork-connect: native MaaS LlmAdapter registered (${providers.join(", ")})`
      );
    } catch (error) {
      ctx.logger?.error?.("dsh-qwenwork-connect: LLM adapter registration failed", error);
    }
  }
  ctx.inject(["credentials"], () => {
    if (skipInitialCredentialsReady) {
      skipInitialCredentialsReady = false;
      return;
    }
    for (const runtime of runtimes.values()) {
      runtime.onCredentialsReady();
    }
  });
  ctx.inject(["webServer"], (webCtx) => {
    registerPluginRoutes(webCtx, {
      rootCtx: ctx,
      rawConfig: config,
      runtimes,
      onModelsChanged: publishModelsChanged,
      logger: ctx.logger
    });
  });
  if (runtimes.size > 0) {
    ctx.inject(["web"], (webCtx) => {
      registerQwenWorkWebSearch(webCtx, runtimes, ctx.logger);
    });
    ctx.inject(["sessionProjections"], (guardCtx) => {
      try {
        guardCtx.effect(
          () => installStallGuard(guardCtx, { rawConfig: config, providers, logger: ctx.logger }),
          "dsh-qwenwork-connect: stall-guard"
        );
      } catch (error) {
        ctx.logger?.warn?.("dsh-qwenwork-connect: stall-guard installation failed", error);
      }
    });
  }
}
export {
  Config,
  DshCredentialStore,
  QWENWORK_WEB_SEARCH_PROVIDER_ID,
  QwenWorkLlmAdapter,
  SETTINGS_BOUNDS,
  SiteRuntime,
  apply,
  createPluginRoutesHandler,
  createQwenWorkWebSearchProvider,
  defaultSettingsSnapshot,
  inject,
  installStallGuard,
  name,
  nextSettingsRawConfig,
  readPluginConfig2 as readPluginConfig,
  settingsSnapshotOf2 as settingsSnapshotOf,
  validateSettingsPatch
};
//# sourceMappingURL=index.js.map
