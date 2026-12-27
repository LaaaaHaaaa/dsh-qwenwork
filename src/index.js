/**
 * dsh-qwenwork —— 千问办公（QwenWork）DSH 模型提供方 Host 入口。
 *
 * 本插件是独立实现：协议层 / LlmAdapter / 驱动 / 流式解析以内嵌 vendor 形式自带
 * （vendor/dsh-qwenwork-connect，MIT 派生，见 README「致谢」），运行时不依赖任何
 * 外部同名插件。
 *
 * 提供能力：
 *  - 账号与额度展示、积分消耗、身份切换、模型选择、发送图片、自动续跑、联网搜索
 *  - 桌面客户端特征模拟（可配置、可本地留痕）
 */

import {
  createPluginRoutesHandler,
  createQwenWorkWebSearchProvider,
  installStallGuard,
  QwenWorkLlmAdapter,
  readPluginConfig,
  SiteRuntime,
} from '../vendor/dsh-qwenwork-connect/dist/host/index.js';
import { SITE_IDS } from '../vendor/dsh-qwenwork-connect/dist/core/index.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  Config,
  nextFingerprintRawConfig,
  readFingerprintConfig,
  settingsSnapshot,
  validateFingerprintPatch,
  withImageBudgetDefaults,
} from './config.js';
import {
  createFingerprintFetch,
  FingerprintLog,
  loadDeviceIdentity,
  resolveFingerprintProfile,
} from './fingerprint.js';
import { createTaskCenter } from './tasks.js';
import { createTaskCenterRoutesHandler } from './task-routes.js';
import { createDailyAutoRunner } from './daily-auto.js';
import { createAccountPool } from './account-pool.js';
import { createAccountRoutesHandler } from './account-routes.js';
import { createUriLauncher, detectQwenWorkClient } from './launcher.js';
import {
  createFingerprintRoutesHandler,
  pathnameOf,
  sendJson,
} from './routes.js';
import { withModelModalitiesAdapter } from './model-modalities.js';
import { withQuotaGuardAdapter } from './quota-guard.js';
import { createModelInputRoutes } from './model-routes.js';

export const name = 'llm-qwenwork';
export const inject = ['llm'];
export { Config };

/** 账号 / 额度 / 登录 / 身份 / 模型等面板路由统一前缀。 */
export const ROUTE_PREFIX = '/plugins/dsh-qwenwork';

export function apply(ctx, config) {
  const initialConfig = readPluginConfig(withImageBudgetDefaults(config));
  const readPlainConfig = () => withImageBudgetDefaults(config);
  // 每日自动完成的调度器句柄（路由层用于「立即执行 / 查询状态」）。
  let currentDailyRunner = null;

  // —— 桌面客户端特征层 ——
  const fingerprintLog = new FingerprintLog();
  const deviceState = { machineId: '', deviceId: '' };
  const devicePromise = loadDeviceIdentity(readFingerprintConfig(config).machineIdPath || '')
    .then((identity) => {
      deviceState.machineId = identity.machineId;
      deviceState.deviceId = identity.deviceId;
      return identity;
    })
    .catch((error) => {
      ctx.logger?.warn?.('dsh-qwenwork: 设备指纹初始化失败', error);
      return { machineId: '', deviceId: '' };
    });

  const fingerprintFetch = createFingerprintFetch({
    getConfig: () => readFingerprintConfig(config),
    getDevice: () => devicePromise,
    onRecord: (record) => {
      try {
        fingerprintLog.append(record, readFingerprintConfig(config));
      } catch (error) {
        ctx.logger?.warn?.('dsh-qwenwork: 留痕写入失败', error);
      }
    },
  });

  // —— LLM 目录 & provider ——
  let directoryHandle = null;
  const directoryEntries = [];
  const runtimes = new Map();

  // —— 多账号池：所有账号凭据、自动选号与后台保活都走它（store 供 SiteRuntime 使用） ——
  const accountPool = createAccountPool({
    getDshCredentials: () => ctx.get?.('credentials'),
    fetchImpl: fingerprintFetch,
    logger: ctx.logger,
    onAccountChanged: (siteId) => {
      const runtime = runtimes.get(siteId);
      if (runtime === undefined) return;
      try {
        runtime.resetIdentity();
        void runtime.refreshCatalog(true).catch(() => undefined);
      } catch (error) {
        ctx.logger?.warn?.('dsh-qwenwork: 账号切换后刷新运行时失败', error);
      }
    },
  });
  const settingsNs = ctx.fiber?.entry?.options?.id ?? name;

  const publishModelsChanged = (siteId) => {
    try {
      directoryHandle?.replace?.(directoryEntries);
      const changed = siteId === undefined ? [...runtimes.keys()] : [siteId];
      for (const id of changed) {
        const provider = runtimes.get(id)?.site.provider;
        if (provider !== undefined) ctx.emit('llm/models-updated', provider);
      }
    } catch (error) {
      ctx.logger?.warn?.('dsh-qwenwork: 目录刷新通知失败', error);
    }
  };

  for (const siteId of initialConfig.enabledSites) {
    try {
      const runtime = new SiteRuntime({
        siteId,
        store: accountPool.store,
        rawConfig: readPlainConfig,
        logger: ctx.logger,
        fetchImpl: fingerprintFetch,
        onCatalogChanged: publishModelsChanged,
      });
      runtime.startBackgroundCatalogSync();
      runtimes.set(siteId, runtime);
      directoryEntries.push({
        provider: runtime.site.provider,
        displayName: runtime.site.label,
        settingsNs,
        settingsPath: [],
      });
    } catch (error) {
      ctx.logger?.error?.(`dsh-qwenwork: 站点 ${siteId} 初始化失败`, error);
    }
  }
  accountPool.start();

  ctx.effect(
    () => () => {
      for (const runtime of runtimes.values()) {
        try {
          runtime.dispose();
        } catch {
          /* 忽略清理异常 */
        }
      }
      runtimes.clear();
      accountPool.stop();
    },
    'dsh-qwenwork: site runtimes',
  );

  const providers = [...runtimes.values()].map((runtime) => runtime.site.provider);
  if (providers.length > 0) {
    try {
      const adapter = new QwenWorkLlmAdapter({
        runtimes,
        getAttachments: () => ctx.get?.('attachments'),
        getFs: () => ctx.get?.('fs'),
      });

      withModelModalitiesAdapter(adapter, { runtimes, readConfig: readPlainConfig });
      withQuotaGuardAdapter(adapter, { accountPool, logger: ctx.logger });
      const releaseAdapter = ctx.llm.registerAdapter(providers, adapter);
      let releaseDirectory;
      try {
        releaseDirectory = ctx.llm.registerConfigurableProviders(directoryEntries);
      } catch (error) {
        releaseAdapter();
        throw error;
      }
      directoryHandle = releaseDirectory;

      ctx.on('loader/volatile-update', (paths) => {
        if (paths.some((segments) => segments[0] === 'retry')) releaseAdapter.replace(providers);
        if (paths.some((segments) => segments[0] === 'inputModalities')) {
          publishModelsChanged();
        }
      });
      ctx.effect(
        () => () => {
          directoryHandle = null;
          releaseAdapter();
          releaseDirectory();
        },
        'dsh-qwenwork: llm adapter & directory',
      );

      ctx.logger?.info?.(
        `dsh-qwenwork: 已注册 provider（${providers.join(', ')}），桌面客户端特征层已生效`,
      );
    } catch (error) {
      ctx.logger?.error?.('dsh-qwenwork: LLM adapter 注册失败', error);
    }
  }

  // —— credentials 就绪后刷新目录 ——
  let skipInitialCredentialsReady = ctx.get?.('credentials') !== undefined;
  ctx.inject(['credentials'], () => {
    if (skipInitialCredentialsReady) {
      skipInitialCredentialsReady = false;
      return;
    }
    // credentials 服务就绪后从 DSH 凭据库重新加载账号池，再刷新运行时
    void accountPool
      .reload()
      .then(() => {
        accountPool.start();
        void accountPool.runKeepAlive().catch(() => undefined);
        void accountPool.refreshAllBalances().catch(() => undefined);
        for (const runtime of runtimes.values()) runtime.onCredentialsReady();
      })
      .catch((error) => {
        ctx.logger?.warn?.('dsh-qwenwork: 账号池加载失败', error);
        for (const runtime of runtimes.values()) runtime.onCredentialsReady();
      });
  });

  // —— WebServer：账号/额度/登录/身份/模型路由 + 特征路由 ——
  ctx.inject(['webServer'], (webCtx) => {
    const fingerprintHandler = createFingerprintRoutesHandler({
      rootCtx: ctx,
      rawConfig: config,
      getSnapshot: async (raw) => {
        const source = raw ?? config;
        const device = await devicePromise;
        return settingsSnapshot(
          source,
          resolveFingerprintProfile(readFingerprintConfig(source), device),
        );
      },
      validatePatch: validateFingerprintPatch,
      nextRawConfig: nextFingerprintRawConfig,
      fingerprintFetch,
      log: fingerprintLog,
      logger: ctx.logger,
    });

    const taskCenter = createTaskCenter({
      runtimes,
      accountPool,
      fetchImpl: fingerprintFetch,
      logger: ctx.logger,
    });

    // —— 每天 9 点自动完成任务（启动时补跑） ——
    const dailyStatePath = path.join(os.homedir(), '.dsh', 'qwenwork-daily-task.json');
    const readDailyState = () => {
      try {
        return JSON.parse(fs.readFileSync(dailyStatePath, 'utf8'));
      } catch {
        return {};
      }
    };
    const writeDailyState = (next) => {
      try {
        fs.mkdirSync(path.dirname(dailyStatePath), { recursive: true });
        fs.writeFileSync(dailyStatePath, JSON.stringify(next, null, 2), 'utf8');
      } catch (error) {
        ctx.logger?.warn?.('dsh-qwenwork: 写入每日任务状态失败', error);
      }
    };
    const dailyRunner = createDailyAutoRunner({
      taskCenter,
      sites: () => {
        const enabled = runtimes.size > 0 ? [...runtimes.keys()] : [];
        return enabled.length > 0 ? enabled : ['cn'];
      },
      logger: ctx.logger,
      getLastRun: (key) => {
        const state = readDailyState();
        return state && typeof state[key] === 'string' ? state[key] : null;
      },
      setLastRun: (key, dateKey) => {
        writeDailyState({ ...readDailyState(), [key]: dateKey });
      },
    });
    // 账号池就绪后再启动调度器，避免启动瞬间读不到账号。
    ctx.effect(() => {
      dailyRunner.start();
      return () => dailyRunner.stop();
    }, 'dsh-qwenwork: daily auto complete');
    currentDailyRunner = dailyRunner;

    const taskHandler = createTaskCenterRoutesHandler({
      rootCtx: ctx,
      taskCenter,
      dailyRunner,
      openUri: createUriLauncher({ logger: ctx.logger }),
      detectClient: () => detectQwenWorkClient(),
      logger: ctx.logger,
    });
    const accountHandler = createAccountRoutesHandler({
      rootCtx: ctx,
      accountPool,
      logger: ctx.logger,
    });
    const modelInputsHandler = createModelInputRoutes({
      rootCtx: ctx,
      getConfig: readPlainConfig,
      getModels: (siteId) => {
        const runtime = runtimes.get(siteId);
        if (runtime === undefined) return [];
        return runtime.allModels().map((entry) => ({ id: entry.id, supportsImages: entry.supportsImages }));
      },
    });

    registerPanelRoutes(webCtx, {
      rootCtx: ctx,
      rawConfig: config,
      runtimes,
      onModelsChanged: publishModelsChanged,
      logger: ctx.logger,
    }, fingerprintHandler, taskHandler, accountHandler, modelInputsHandler);
  });

  // —— 联网搜索 与 自动续跑 ——
  if (runtimes.size > 0) {
    ctx.inject(['web'], (webCtx) => {
      try {
        registerSearch(webCtx, runtimes, ctx.logger);
      } catch (error) {
        ctx.logger?.warn?.('dsh-qwenwork: 联网搜索注册失败', error);
      }
    });
    ctx.inject(['sessionProjections'], (guardCtx) => {
      try {
        guardCtx.effect(
          () => installStallGuard(guardCtx, { rawConfig: config, providers, logger: ctx.logger }),
          'dsh-qwenwork: stall-guard',
        );
      } catch (error) {
        ctx.logger?.warn?.('dsh-qwenwork: 自动续跑守卫安装失败', error);
      }
    });
  }
}

/**
 * 注册统一前缀 /plugins/dsh-qwenwork：
 * 先交给特征路由（命中 /fingerprint* 则处理），否则转 vendored 面板路由。
 */
function registerPanelRoutes(webCtx, deps, fingerprintHandler, taskHandler, accountHandler, modelInputsHandler) {
  const webServer = webCtx.get?.('webServer') ?? webCtx.webServer;
  if (webServer === undefined || typeof webServer.register !== 'function') return;
  const panelHandler = createPluginRoutesHandler(deps);
  const handler = async (req, res, peer) => {
    try {
      if (fingerprintHandler !== undefined && (await fingerprintHandler(req, res, peer)) === true) {
        return;
      }
      if (taskHandler !== undefined && (await taskHandler(req, res, peer)) === true) {
        return;
      }
      if (accountHandler !== undefined && (await accountHandler(req, res, peer)) === true) {
        return;
      }
      if (modelInputsHandler !== undefined && (await modelInputsHandler(req, res, peer)) === true) {
        return;
      }
    } catch (error) {
      deps.logger?.warn?.('dsh-qwenwork: fingerprint dispatch failed', pathnameOf(req.url), error);
      if (!res.writableEnded) {
        sendJson(res, 500, { error: 'internal-error' });
      }
      return;
    }
    await panelHandler(req, res, peer);
  };
  const dispose = webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler });
  webCtx.effect(() => dispose, 'dsh-qwenwork: panel web routes');
}

/** 联网搜索注册：用 provider 工厂 + `ctx.web.registerSearchProvider`。 */
function registerSearch(webCtx, runtimes, logger) {
  const web = webCtx.get?.('web') ?? webCtx.web;
  if (web === undefined || typeof web.registerSearchProvider !== 'function') return;
  const provider = createQwenWorkWebSearchProvider(runtimes);
  webCtx.effect(() => web.registerSearchProvider(provider), 'dsh-qwenwork: web search');
  logger?.info?.('dsh-qwenwork: 联网搜索已注册');
}

export { SITE_IDS };
