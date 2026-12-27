/**
 * 插件配置：沿用 dsh-qwenwork-connect 的既有分组（enabledSites / generation / images /
 * timeouts / vpc / stallGuard / retry / pacing / debugTrace / disabledModels），
 * 追加 fingerprint（桌面客户端特征模拟）分组。
 *
 * 说明：`dsh-qwenwork-connect` 的 `readPluginConfig` 只读它认识的分组，
 * 因此把本插件的 config 原样交给它即可；fingerprint 分组由本文件单独解析。
 */

import z from '@deepseek-ai/schemastery';
import { readPluginConfig as readBasePluginConfig } from '../vendor/dsh-qwenwork-connect/dist/core/index.js';

const baseDefaults = readBasePluginConfig({});

/**
 * 客户端节流默认值。
 *
 * 千问办公个人基础版实测为「每个模型、每个账号 4 次/分钟」（429 响应里的
 * `details.limit = 4`）。缺省按 16s 间隔节流：4 次/分钟以内，并给上游留 1s
 * 余量；需要更快时由用户显式调小 `pacing.minIntervalMs`（0 = 关闭）。
 */
export const PACING_DEFAULTS = Object.freeze({
  enabled: true,
  minIntervalMs: 16_000,
  cooldownBufferMs: 1_000,
});

/** 与 Schemastery `.volatile()` 的 `{ get() }` 包装解包一致。 */
export function unwrapVolatileConfig(raw) {
  const unwrap = (value) => {
    if (value !== null && typeof value === 'object' && typeof value.get === 'function') {
      return value.get();
    }
    return value;
  };
  const root = unwrap(raw);
  if (typeof root !== 'object' || root === null || Array.isArray(root)) return {};
  const out = {};
  for (const [key, value] of Object.entries(root)) out[key] = unwrap(value);
  return out;
}

/**
 * 视觉请求默认预算（覆盖 vendor 的 10 张 / 12 MiB base64）。
 * vendor 的 maxTotalBytes 按 base64 编码后字节数计，12 MiB 只相当于约 9 MiB 原图，
 * 高清截图两三张就会触发 IMAGE_OFFLOAD_REQUIRED 并永久省略旧图。
 * 这里放宽到 32 张 / 32 MiB base64（约 24 MiB 原图），仍在 vendor SETTINGS_BOUNDS（64 / 64 MiB）内。
 */
export const IMAGE_BUDGET_DEFAULTS = Object.freeze({
  maxTotalBytes: 32 * 1024 * 1024,
  maxPerImageBytes: 4 * 1024 * 1024,
  maxImages: 32,
  pixelBudget: 4 * 1024 * 1024,
});

/**
 * 给原始 config 补上本插件的图片预算默认值，同时保留显式配置与未知键。
 * 未显式配置的字段必须落到本插件默认值，否则 vendor readPluginConfig 会回填它自己的 12 MiB / 10 张默认值。
 */
export function withImageBudgetDefaults(raw) {
  const plain = unwrapVolatileConfig(raw);
  const rawImages =
    plain.images !== null && typeof plain.images === 'object' && !Array.isArray(plain.images)
      ? plain.images
      : {};
  const images = { ...rawImages };
  for (const [key, fallback] of Object.entries(IMAGE_BUDGET_DEFAULTS)) {
    const value = rawImages[key];
    images[key] = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }
  return { ...plain, images };
}

export const FINGERPRINT_DEFAULTS = Object.freeze({
  enabled: true,
  simulateDesktopClient: true,
  applyToGateway: true,
  appVersion: '2.8.0',
  appReleaseVersion: '2.8.0-26121801',
  appBuild: '26121801',
  appMode: 'general',
  channel: 'stable',
  platform: '',
  arch: '',
  deviceType: '',
  requestSource: 'qwenwork_desktop',
  userAgentTemplate: 'qwenwork/{appVersion}',
  includeRequestIds: true,
  extraHeaders: {},
  logEnabled: true,
  logPath: '',
  logMaxRecords: 500,
  machineIdPath: '',
});

export const FINGERPRINT_BOUNDS = Object.freeze({
  maxShortText: 128,
  maxTemplate: 512,
  maxPathLength: 1024,
  minLogRecords: 20,
  maxLogRecords: 5000,
  maxExtraHeaders: 24,
});

const shortDefaults = {
  appVersion: FINGERPRINT_DEFAULTS.appVersion,
  appReleaseVersion: FINGERPRINT_DEFAULTS.appReleaseVersion,
  appBuild: FINGERPRINT_DEFAULTS.appBuild,
  appMode: FINGERPRINT_DEFAULTS.appMode,
  channel: FINGERPRINT_DEFAULTS.channel,
  requestSource: FINGERPRINT_DEFAULTS.requestSource,
};

function cleanText(value, fallback, maxLen) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (trimmed === '') return fallback;
  if (/[\0\r\n]/.test(trimmed)) return fallback;
  return trimmed.slice(0, maxLen);
}

function cleanOptionalText(value, maxLen) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed === '' || /[\0\r\n]/.test(trimmed)) return '';
  return trimmed.slice(0, maxLen);
}

function cleanBool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function cleanInt(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function cleanHeaderMap(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out = {};
  let count = 0;
  for (const [rawKey, rawValue] of Object.entries(value)) {
    if (count >= FINGERPRINT_BOUNDS.maxExtraHeaders) break;
    const key = cleanOptionalText(rawKey, 96);
    const text = cleanOptionalText(String(rawValue ?? ''), 512);
    if (key === '' || text === '') continue;
    // 只允许合法 header token，避免写入非法报文
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(key)) continue;
    out[key] = text;
    count += 1;
  }
  return out;
}

export function readFingerprintConfig(raw) {
  const rec = unwrapVolatileConfig(raw);
  const fp = typeof rec.fingerprint === 'object' && rec.fingerprint !== null && !Array.isArray(rec.fingerprint)
    ? rec.fingerprint
    : {};
  return {
    enabled: cleanBool(fp.enabled, FINGERPRINT_DEFAULTS.enabled),
    simulateDesktopClient: cleanBool(fp.simulateDesktopClient, FINGERPRINT_DEFAULTS.simulateDesktopClient),
    applyToGateway: cleanBool(fp.applyToGateway, FINGERPRINT_DEFAULTS.applyToGateway),
    appVersion: cleanText(fp.appVersion, shortDefaults.appVersion, FINGERPRINT_BOUNDS.maxShortText),
    appReleaseVersion: cleanText(
      fp.appReleaseVersion,
      shortDefaults.appReleaseVersion,
      FINGERPRINT_BOUNDS.maxShortText,
    ),
    appBuild: cleanText(fp.appBuild, shortDefaults.appBuild, FINGERPRINT_BOUNDS.maxShortText),
    appMode: cleanText(fp.appMode, shortDefaults.appMode, FINGERPRINT_BOUNDS.maxShortText),
    channel: cleanText(fp.channel, shortDefaults.channel, FINGERPRINT_BOUNDS.maxShortText),
    platform: cleanOptionalText(fp.platform, FINGERPRINT_BOUNDS.maxShortText),
    arch: cleanOptionalText(fp.arch, FINGERPRINT_BOUNDS.maxShortText),
    deviceType: cleanOptionalText(fp.deviceType, FINGERPRINT_BOUNDS.maxShortText),
    requestSource: cleanText(
      fp.requestSource,
      shortDefaults.requestSource,
      FINGERPRINT_BOUNDS.maxShortText,
    ),
    userAgentTemplate: cleanText(
      fp.userAgentTemplate,
      FINGERPRINT_DEFAULTS.userAgentTemplate,
      FINGERPRINT_BOUNDS.maxTemplate,
    ),
    includeRequestIds: cleanBool(fp.includeRequestIds, FINGERPRINT_DEFAULTS.includeRequestIds),
    extraHeaders: cleanHeaderMap(fp.extraHeaders),
    logEnabled: cleanBool(fp.logEnabled, FINGERPRINT_DEFAULTS.logEnabled),
    logPath: cleanOptionalText(fp.logPath, FINGERPRINT_BOUNDS.maxPathLength),
    logMaxRecords: cleanInt(
      fp.logMaxRecords,
      FINGERPRINT_DEFAULTS.logMaxRecords,
      FINGERPRINT_BOUNDS.minLogRecords,
      FINGERPRINT_BOUNDS.maxLogRecords,
    ),
    machineIdPath: cleanOptionalText(fp.machineIdPath, FINGERPRINT_BOUNDS.maxPathLength),
  };
}

/** 面板可读的完整快照（含“会实际发出的确定性值”）。 */
export function settingsSnapshot(rawConfig, resolvedProfile) {
  const fp = readFingerprintConfig(rawConfig);
  return {
    ...fp,
    effective: resolvedProfile ?? null,
  };
}

/**
 * 校验面板提交的 fingerprint 补丁，返回可写回 config 的 `fingerprint` 对象。
 * 只接受已知字段；非法值直接拒绝并给出原因。
 */
export function validateFingerprintPatch(rawPatch) {
  if (typeof rawPatch !== 'object' || rawPatch === null || Array.isArray(rawPatch)) {
    return { ok: false, error: '请求体必须是 JSON 对象。' };
  }
  const next = {};
  const textFields = [
    'appVersion',
    'appReleaseVersion',
    'appBuild',
    'appMode',
    'channel',
    'requestSource',
  ];
  for (const key of textFields) {
    if (!(key in rawPatch)) continue;
    const value = rawPatch[key];
    if (typeof value !== 'string') return { ok: false, error: `${key} 必须是字符串。` };
    const trimmed = value.trim();
    if (trimmed === '') return { ok: false, error: `${key} 不能为空。` };
    if (trimmed.length > FINGERPRINT_BOUNDS.maxShortText) {
      return { ok: false, error: `${key} 过长（上限 ${FINGERPRINT_BOUNDS.maxShortText} 字符）。` };
    }
    if (/[\0\r\n]/.test(trimmed)) return { ok: false, error: `${key} 不能包含控制字符。` };
    next[key] = trimmed;
  }
  for (const key of ['platform', 'arch', 'deviceType', 'logPath', 'machineIdPath']) {
    if (!(key in rawPatch)) continue;
    const value = rawPatch[key];
    if (typeof value !== 'string') return { ok: false, error: `${key} 必须是字符串。` };
    const trimmed = value.trim();
    if (/[\0\r\n]/.test(trimmed)) return { ok: false, error: `${key} 不能包含控制字符。` };
    if (trimmed.length > FINGERPRINT_BOUNDS.maxPathLength) {
      return { ok: false, error: `${key} 过长（上限 ${FINGERPRINT_BOUNDS.maxPathLength} 字符）。` };
    }
    next[key] = trimmed;
  }
  if ('userAgentTemplate' in rawPatch) {
    const value = rawPatch.userAgentTemplate;
    if (typeof value !== 'string') return { ok: false, error: 'userAgentTemplate 必须是字符串。' };
    const trimmed = value.trim();
    if (trimmed === '') return { ok: false, error: 'userAgentTemplate 不能为空。' };
    if (trimmed.length > FINGERPRINT_BOUNDS.maxTemplate) {
      return { ok: false, error: `userAgentTemplate 过长（上限 ${FINGERPRINT_BOUNDS.maxTemplate} 字符）。` };
    }
    if (/[\0\r\n]/.test(trimmed)) {
      return { ok: false, error: 'userAgentTemplate 不能包含控制字符。' };
    }
    next.userAgentTemplate = trimmed;
  }
  for (const key of ['enabled', 'simulateDesktopClient', 'applyToGateway', 'includeRequestIds', 'logEnabled']) {
    if (!(key in rawPatch)) continue;
    if (typeof rawPatch[key] !== 'boolean') return { ok: false, error: `${key} 必须是布尔值。` };
    next[key] = rawPatch[key];
  }
  if ('logMaxRecords' in rawPatch) {
    const value = rawPatch.logMaxRecords;
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      return { ok: false, error: 'logMaxRecords 必须是整数。' };
    }
    if (value < FINGERPRINT_BOUNDS.minLogRecords || value > FINGERPRINT_BOUNDS.maxLogRecords) {
      return {
        ok: false,
        error: `logMaxRecords 必须在 ${FINGERPRINT_BOUNDS.minLogRecords} 到 ${FINGERPRINT_BOUNDS.maxLogRecords} 之间。`,
      };
    }
    next.logMaxRecords = value;
  }
  if ('extraHeaders' in rawPatch) {
    const cleaned = cleanHeaderMap(rawPatch.extraHeaders);
    next.extraHeaders = cleaned;
  }
  return { ok: true, patch: next };
}

export function nextFingerprintRawConfig(current, patch) {
  const base = typeof current === 'object' && current !== null && !Array.isArray(current) ? { ...current } : {};
  const existing =
    typeof base.fingerprint === 'object' && base.fingerprint !== null && !Array.isArray(base.fingerprint)
      ? { ...base.fingerprint }
      : {};
  base.fingerprint = { ...existing, ...patch };
  return base;
}

export const Config = z.object({
  enabledSites: z
    .array(z.union([z.const('cn'), z.const('intl')]))
    .default([...baseDefaults.enabledSites])
    .description('启用的千问办公站点（cn = 国内版，intl = 国际版）'),
  disabledModels: z
    .dict(z.array(z.string()))
    .default({})
    .volatile()
    .description('按站点记录已停用的模型 key'),
  inputModalities: z
    .dict(
      z.dict(
        z.array(z.union([z.const('text'), z.const('image')])).min(1),
      ),
    )
    .default({})
    .volatile()
    .description('按站点、模型 key 记录输入类型（text / image）；未记录的模型沿用上游声明'),
  generation: z
    .object({
      maxOutputTokens: z.number().default(baseDefaults.generation.maxOutputTokens),
      contextWindowTier: z.number().default(baseDefaults.generation.contextWindowTier),
    })
    .default(baseDefaults.generation)
    .volatile()
    .description('生成参数：maxOutputTokens 与 contextWindowTier'),
  images: z
    .object({
      maxTotalBytes: z.number().default(IMAGE_BUDGET_DEFAULTS.maxTotalBytes).description('单次请求保留图片的 base64 总字节上限（默认 32 MiB = 33554432，上限 64 MiB）'),
      maxPerImageBytes: z.number().default(IMAGE_BUDGET_DEFAULTS.maxPerImageBytes).description('单张图片请求版本的字节上限（默认 4 MiB = 4194304）'),
      maxImages: z.number().default(IMAGE_BUDGET_DEFAULTS.maxImages).description('单次请求最多携带的图片张数，超出部分按最旧优先卸载（默认 32，上限 64）'),
      pixelBudget: z.number().default(IMAGE_BUDGET_DEFAULTS.pixelBudget).description('单张图片像素预算（默认 4194304，即约 4MP）'),
    })
    .default({ ...IMAGE_BUDGET_DEFAULTS })
    .volatile()
    .description('视觉请求图片预算'),
  timeouts: z
    .object({
      headerMs: z.number().default(baseDefaults.timeouts.headerMs),
      firstContentMs: z.number().default(baseDefaults.timeouts.firstContentMs),
      idleMs: z.number().default(baseDefaults.timeouts.idleMs),
    })
    .default(baseDefaults.timeouts)
    .volatile()
    .description('上游响应头 / 首帧 / 流空闲超时（毫秒）'),
  vpc: z
    .object({
      caCertPath: z.string().default(baseDefaults.vpc.caCertPath),
      insecureTls: z.boolean().default(baseDefaults.vpc.insecureTls),
    })
    .default(baseDefaults.vpc)
    .volatile()
    .description('企业 VPC 网关 TLS 配置'),
  stallGuard: z
    .object({
      enabled: z.boolean().default(baseDefaults.stallGuard.enabled),
      maxContinues: z.number().default(baseDefaults.stallGuard.maxContinues),
    })
    .default(baseDefaults.stallGuard)
    .volatile()
    .description('「只说不做」自动续跑守卫开关与最大续跑次数'),
  retry: z
    .object({
      maxDelayMs: z.number().default(baseDefaults.retry.maxDelayMs),
    })
    .default(baseDefaults.retry)
    .volatile()
    .description('上游限流/错误重试的单次最长等待（毫秒）'),
  pacing: z
    .object({
      enabled: z.boolean().default(PACING_DEFAULTS.enabled),
      minIntervalMs: z.number().default(PACING_DEFAULTS.minIntervalMs),
      cooldownBufferMs: z.number().default(PACING_DEFAULTS.cooldownBufferMs),
      targetIntervalsMs: z.dict(z.number()).default({}),
      targetAliases: z.dict(z.string()).default({}),
    })
    .default({
      enabled: PACING_DEFAULTS.enabled,
      minIntervalMs: PACING_DEFAULTS.minIntervalMs,
      cooldownBufferMs: PACING_DEFAULTS.cooldownBufferMs,
      targetIntervalsMs: {},
      targetAliases: {},
    })
    .volatile()
    .description('按上游配额桶的客户端节流与 429 冷却'),
  debugTrace: z
    .object({
      enabled: z.boolean().default(baseDefaults.debugTrace.enabled),
      logPath: z.string().default(baseDefaults.debugTrace.logPath),
    })
    .default(baseDefaults.debugTrace)
    .volatile()
    .description('请求级异步 JSONL 诊断日志（默认关闭）'),
  fingerprint: z
    .object({
      enabled: z.boolean().default(FINGERPRINT_DEFAULTS.enabled),
      simulateDesktopClient: z.boolean().default(FINGERPRINT_DEFAULTS.simulateDesktopClient),
      applyToGateway: z.boolean().default(FINGERPRINT_DEFAULTS.applyToGateway),
      appVersion: z.string().default(FINGERPRINT_DEFAULTS.appVersion),
      appReleaseVersion: z.string().default(FINGERPRINT_DEFAULTS.appReleaseVersion),
      appBuild: z.string().default(FINGERPRINT_DEFAULTS.appBuild),
      appMode: z.string().default(FINGERPRINT_DEFAULTS.appMode),
      channel: z.string().default(FINGERPRINT_DEFAULTS.channel),
      platform: z.string().default(FINGERPRINT_DEFAULTS.platform),
      arch: z.string().default(FINGERPRINT_DEFAULTS.arch),
      deviceType: z.string().default(FINGERPRINT_DEFAULTS.deviceType),
      requestSource: z.string().default(FINGERPRINT_DEFAULTS.requestSource),
      userAgentTemplate: z.string().default(FINGERPRINT_DEFAULTS.userAgentTemplate),
      includeRequestIds: z.boolean().default(FINGERPRINT_DEFAULTS.includeRequestIds),
      extraHeaders: z.dict(z.string()).default({}),
      logEnabled: z.boolean().default(FINGERPRINT_DEFAULTS.logEnabled),
      logPath: z.string().default(FINGERPRINT_DEFAULTS.logPath),
      logMaxRecords: z.number().default(FINGERPRINT_DEFAULTS.logMaxRecords),
      machineIdPath: z.string().default(FINGERPRINT_DEFAULTS.machineIdPath),
    })
    .default({ ...FINGERPRINT_DEFAULTS })
    .volatile()
    .description('桌面客户端特征模拟：版本/平台/设备标识/请求来源等，含本地留痕开关'),
});
