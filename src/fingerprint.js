/**
 * 桌面客户端特征（desktop fingerprint）核心层。
 *
 * 设计要点：
 * - 只做“请求出口”的包装：在 `fetchImpl` 上统一补齐 / 归一化千问办公桌面客户端
 *   会发出的特征头，不改动 dsh-qwenwork-connect 的协议、鉴权与流式逻辑。
 * - 兼容 base 已经写入的同名头（大小写不敏感覆盖），并对 MaaS 侧补上 base 未设置的 UA。
 * - 稳定设备指纹：沿用 dsh-qwenwork-connect 的 machineId 文件（默认
 *   ~/.dsh/qwenwork-machine-id），保证“登录设备”与“请求设备”一致；
 *   另派生一个稳定的 deviceId 供留痕核对。
 * - 本地留痕：环状内存缓冲 + JSONL 文件追加（可关闭），每条记录即“这次请求实际
 *   发出的客户端特征”，可直接用于核对“能够被记录”。
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  DESKTOP_CLIENT_REQUEST_SOURCE,
  getOrCreateMachineId,
  resolveDeviceType,
} from '../vendor/dsh-qwenwork-connect/dist/core/index.js';

const MAX_PENDING_WRITES = 128;
const DEFAULT_LOG_PATH = () => path.join(os.homedir(), '.dsh', 'logs', 'qwenwork-fingerprint.jsonl');

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/** 由 machineId 派生稳定 deviceId（不暴露原始 machineId 时也可用于关联）。 */
function deriveDeviceId(machineId) {
  return sha256Hex(`qwenwork-desktop-device:${machineId}`).slice(0, 32);
}

function applyTemplate(template, vars) {
  return template.replace(/\{(\w+)\}/g, (whole, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole,
  );
}

/** 解析出“实际会发出的”确定性特征值。 */
export function resolveFingerprintProfile(fp, device) {
  const platform = fp.platform !== '' ? fp.platform : process.platform;
  const arch = fp.arch !== '' ? fp.arch : process.arch;
  const deviceType = fp.deviceType !== '' ? fp.deviceType : resolveDeviceType(platform);
  const vars = {
    appVersion: fp.appVersion,
    appBuild: fp.appBuild,
    appReleaseVersion: fp.appReleaseVersion,
    appMode: fp.appMode,
    channel: fp.channel,
    platform,
    arch,
    deviceType,
    requestSource: fp.requestSource,
  };
  const userAgent = applyTemplate(fp.userAgentTemplate, vars);
  return {
    enabled: fp.enabled,
    simulateDesktopClient: fp.simulateDesktopClient,
    applyToGateway: fp.applyToGateway,
    appVersion: fp.appVersion,
    appReleaseVersion: fp.appReleaseVersion,
    appBuild: fp.appBuild,
    appMode: fp.appMode,
    channel: fp.channel,
    platform,
    arch,
    deviceType,
    requestSource: fp.requestSource || DESKTOP_CLIENT_REQUEST_SOURCE,
    userAgent,
    includeRequestIds: fp.includeRequestIds,
    machineId: device.machineId,
    deviceId: device.deviceId,
    extraHeaderNames: Object.keys(fp.extraHeaders ?? {}),
  };
}

/**
 * 稳定设备身份：
 * - 正常情况下沿用 base 的 machineId 文件（默认 ~/.dsh/qwenwork-machine-id），
 *   保证“登录设备”与“请求设备”是同一个。
 * - 若该文件不可写（只读 home、沙箱等），退化为由「主机名 + 用户名」派生的稳定标识，
 *   使 deviceId 仍然非空且跨重启稳定，不因环境受限而丢失设备一致性。
 */
export async function loadDeviceIdentity(machineIdPath) {
  try {
    const machineId = await getOrCreateMachineId(machineIdPath === '' ? undefined : machineIdPath);
    if (typeof machineId === 'string' && machineId.trim() !== '') {
      return { machineId, deviceId: deriveDeviceId(machineId), fallback: false };
    }
  } catch {
    /* 落到下面的稳定兜底 */
  }
  let user = 'unknown';
  try {
    user = os.userInfo().username || 'unknown';
  } catch {
    /* 某些容器环境没有 userInfo */
  }
  const stable = sha256Hex(`qwenwork-fp-fallback:${os.hostname()}|${user}`).slice(0, 36);
  return { machineId: stable, deviceId: deriveDeviceId(stable), fallback: true };
}

function isHeadersInstance(value) {
  return typeof Headers !== 'undefined' && value instanceof Headers;
}

function setHeaderCI(headers, name, value) {
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      headers[key] = value;
      return;
    }
  }
  headers[name] = value;
}

function hasHeaderCI(headers, name) {
  const lower = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lower);
}

function toPlainHeaders(input) {
  if (input === undefined || input === null) return {};
  if (isHeadersInstance(input)) {
    const out = {};
    for (const [k, v] of input.entries()) out[k] = v;
    return out;
  }
  if (Array.isArray(input)) {
    const out = {};
    for (const pair of input) {
      if (Array.isArray(pair) && pair.length >= 2) out[String(pair[0])] = String(pair[1]);
    }
    return out;
  }
  return { ...input };
}

function classifyRequest(rawUrl) {
  let pathname = '';
  try {
    pathname = new URL(rawUrl).pathname;
  } catch {
    pathname = '';
  }
  if (pathname.startsWith('/api/') || pathname.startsWith('/device/')) return { kind: 'gateway', pathname };
  return { kind: 'maas', pathname };
}

/**
 * 构造“补齐桌面客户端特征”的 fetch 实现。
 * @param {object} opts
 * @param {() => import('./config.js').ReturnType<typeof import('./config.js').readFingerprintConfig>} opts.getConfig
 * @param {() => {machineId:string, deviceId:string}} opts.getDevice
 * @param {(record: object) => void} [opts.onRecord]
 */
export function createFingerprintFetch(opts) {
  const { getConfig, getDevice, onRecord } = opts;

  return async function fingerprintFetch(input, init) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const requestInit = init === undefined ? {} : init;
    const method = (requestInit.method ?? 'GET').toUpperCase();
    const cfg = getConfig();

    // 关闭模拟：原样转发，避免任何副作用。
    if (cfg.enabled !== true || cfg.simulateDesktopClient !== true) {
      return globalThis.fetch(input, requestInit);
    }

    const { kind } = classifyRequest(url);
    const baseHeaders = toPlainHeaders(requestInit.headers);
    const headers = { ...baseHeaders };
    const device = await getDevice();
    const profile = resolveFingerprintProfile(cfg, device);
    const applied = {};

    const set = (name, value) => {
      if (value === undefined || value === null || value === '') return;
      setHeaderCI(headers, name, String(value));
      applied[name] = String(value);
    };

    if (kind === 'gateway' && cfg.applyToGateway) {
      set('X-QwenWork-Version', profile.appVersion);
      set('X-QwenWork-Release-Version', profile.appReleaseVersion);
      set('X-QwenWork-Build', profile.appBuild);
      set('X-QwenWork-Platform', profile.platform);
      set('X-QwenWork-Arch', profile.arch);
      set('X-QwenWork-Channel', profile.channel);
      set('X-QwenWork-App-Mode', profile.appMode);
      set('User-Agent', profile.userAgent);
    } else if (kind === 'maas' || cfg.applyToGateway) {
      // MaaS 侧：base 会带 x-mm-*，这里归一化并补 UA（base 未设置 MaaS UA）。
      set('x-mm-client-request-source', profile.requestSource);
      set('x-mm-device-type', profile.deviceType);
      set('User-Agent', profile.userAgent);
      if (cfg.includeRequestIds) {
        if (!hasHeaderCI(headers, 'x-mm-client-request-id')) {
          set('x-mm-client-request-id', crypto.randomUUID());
        }
        if (!hasHeaderCI(headers, 'x-mm-client-trace-id')) {
          set('x-mm-client-trace-id', crypto.randomUUID().replaceAll('-', ''));
        }
      }
    }

    for (const [name, value] of Object.entries(cfg.extraHeaders ?? {})) {
      set(name, value);
    }

    if (onRecord) {
      onRecord({
        at: new Date().toISOString(),
        kind,
        method,
        host: safeHost(url),
        pathname: safePath(url),
        deviceId: profile.deviceId,
        machineId: profile.machineId,
        applied,
        preexisting: {
          requestSource: hasHeaderCI(baseHeaders, 'x-mm-client-request-source'),
          deviceType: hasHeaderCI(baseHeaders, 'x-mm-device-type'),
          userAgent: hasHeaderCI(baseHeaders, 'user-agent'),
          qwenworkVersion: hasHeaderCI(baseHeaders, 'x-qwenwork-version'),
        },
      });
    }

    return globalThis.fetch(input, { ...requestInit, headers });
  };
}

function safeHost(rawUrl) {
  try {
    return new URL(rawUrl).host;
  } catch {
    return '';
  }
}

function safePath(rawUrl) {
  try {
    return new URL(rawUrl).pathname;
  } catch {
    return '';
  }
}

/**
 * 留痕器：环状内存缓冲（供面板读取）+ 可选 JSONL 文件追加。
 * 永不记录 Authorization / token 等敏感内容。
 */
export class FingerprintLog {
  constructor() {
    this.records = [];
    this.seq = 0;
    this.ensuredDirs = new Set();
    this.queue = Promise.resolve();
    this.pending = 0;
  }

  append(record, cfg) {
    const entry = { seq: ++this.seq, ...record };
    this.records.push(entry);
    const max = cfg?.logMaxRecords ?? 500;
    if (this.records.length > max) this.records.splice(0, this.records.length - max);

    if (!cfg?.logEnabled) return;
    const targetPath = cfg.logPath !== '' ? cfg.logPath : DEFAULT_LOG_PATH();
    const dir = path.dirname(targetPath);
    if (this.pending >= MAX_PENDING_WRITES) return;

    this.pending += 1;
    this.queue = this.queue
      .catch(() => undefined)
      .then(async () => {
        if (!this.ensuredDirs.has(dir)) {
          await fs.mkdir(dir, { recursive: true });
          this.ensuredDirs.add(dir);
        }
        await fs.appendFile(targetPath, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      })
      .catch(() => {
        this.ensuredDirs.delete(dir);
      })
      .finally(() => {
        this.pending = Math.max(0, this.pending - 1);
      });
  }

  recent(limit = 50) {
    const size = Math.max(1, Math.min(500, Math.floor(Number(limit) || 50)));
    return this.records.slice(-size).reverse();
  }

  get logFilePath() {
    return DEFAULT_LOG_PATH();
  }
}
