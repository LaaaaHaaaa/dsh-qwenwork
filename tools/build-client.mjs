/**
 * 从已安装的 dsh-qwenwork-connect 客户端 bundle 派生本插件的客户端 bundle。
 *
 * 为什么要派生：DSH 的 client-module 图会跳过 disabled 的 loader 行，
 * 原插件被停用后它的“账号与额度 / 模型 / 积分”面板也不会再加载。
 * 因此这里复用它的完整界面代码，只做最小改造：
 *  1. 模块 id → dsh-qwenwork-fingerprint
 *  2. bundleKey → dsh-qwenwork-fingerprint（让配置面板出现在本插件详情页）
 *  3. 追加“客户端特征”设置分区
 * 关键：PLUGIN_PACKAGE_NAME 保持 dsh-qwenwork-connect，因为 ROUTE_PREFIX
 *   （/plugins/dsh-qwenwork-connect/*）由本插件 Host 端原样注册，路径不能变。
 *
 * 用法：node tools/build-client.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { patchClientForDownload } from './patch-login.mjs';
import { patchClientForTaskCenter } from './patch-taskcenter.mjs';
import { patchClientForAccounts } from './patch-accounts.mjs';
import { patchClientForModelInputs } from './patch-models.mjs';
import { patchClientForPrivacy } from './patch-privacy.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');

const PKG = 'dsh-qwenwork';
const BASE_PKG = 'dsh-qwenwork-connect';

const baseCandidates = [
  path.join(pkgRoot, 'vendor', BASE_PKG, 'dist', 'client', 'index.js'),
  path.join(pkgRoot, 'node_modules', BASE_PKG, 'dist', 'client', 'index.js'),
  path.resolve(pkgRoot, '..', '..', '.dsh', 'profiles', 'web', 'node_modules', BASE_PKG, 'dist', 'client', 'index.js'),
  path.join(os.homedir(), '.dsh', 'profiles', 'web', 'node_modules', BASE_PKG, 'dist', 'client', 'index.js'),
];

function findBaseBundle() {
  for (const candidate of baseCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`未找到 ${BASE_PKG} 的客户端 bundle，请先安装或指定路径。`);
}

function replaceOnce(source, from, to, label) {
  const index = source.indexOf(from);
  if (index === -1) throw new Error(`派生失败：未找到标记「${label}」。`);
  if (source.indexOf(from, index + 1) !== -1) {
    throw new Error(`派生失败：标记「${label}」出现多次，拒绝自动派生。`);
  }
  return `${source.slice(0, index)}${to}${source.slice(index + from.length)}`;
}

const basePath = findBaseBundle();
const snippetPath = path.join(pkgRoot, 'tools', 'fingerprint-client-snippet.js');
const taskSnippetPath = path.join(pkgRoot, 'tools', 'taskcenter-client-snippet.js');
const accountSnippetPath = path.join(pkgRoot, 'tools', 'accountpool-client-snippet.js');

let bundle = fs.readFileSync(basePath, 'utf8');
const snippet =
  fs.readFileSync(snippetPath, 'utf8') +
  '\n\n' +
  fs.readFileSync(taskSnippetPath, 'utf8') +
  '\n\n' +
  fs.readFileSync(accountSnippetPath, 'utf8');

// 1) 模块 id
bundle = replaceOnce(bundle, `id: "${BASE_PKG}"`, `id: "${PKG}"`, 'module id');

// 2) 导出名
bundle = replaceOnce(bundle, 'var name = PLUGIN_PACKAGE_NAME;', `var name = "${PKG}";`, 'name');

// 3) bundleKey
bundle = replaceOnce(
  bundle,
  'bundleKey: PLUGIN_PACKAGE_NAME,',
  `bundleKey: "${PKG}",`,
  'bundleKey',
);

// 4) 注入特征分区的清理
bundle = replaceOnce(
  bundle,
  `    ctx.effect?.(() => () => {
      disposeComposer();
      disposeSettings();
    });`,
  `    const disposeFingerprint = installFingerprintSection(ctx, t);
    ctx.effect?.(() => () => {
      disposeComposer();
      disposeSettings();
      try {
        disposeFingerprint();
      } catch (fingerprintDisposeError) {
        console.error("[${PKG}] fingerprint section dispose failed:", fingerprintDisposeError);
      }
    });`,
  'apply cleanup',
);

// 5) 把 snippet 放到工厂作用域（name 定义之前）
bundle = replaceOnce(
  bundle,
  'var name = "' + PKG + '";',
  `${snippet}\n\nvar name = "${PKG}";`,
  'snippet insertion',
);

// 6) 错误前缀（仅日志可读性）
bundle = bundle.split(`[${BASE_PKG}] client plugin failed to load:`).join(`[${PKG}] client plugin failed to load:`);

const outPath = path.join(pkgRoot, 'client.js');
const patchedLogin = patchClientForDownload(bundle);
const patched = patchClientForTaskCenter(patchedLogin.text);
const patchedAccounts = patchClientForAccounts(patched.text);
const patchedModels = patchClientForModelInputs(patchedAccounts.text);
const patchedPrivacy = patchClientForPrivacy(patchedModels.text);
fs.writeFileSync(outPath, patchedPrivacy.text, 'utf8');
console.log(`已生成 ${outPath}`);
console.log(`  源 bundle: ${basePath}`);
console.log(`  体积: ${(patchedPrivacy.text.length / 1024).toFixed(1)} KiB`);
console.log(`  登录下载入口: ${patchedLogin.changed ? '已注入' : '已存在'}`);
console.log(`  任务中心标签: ${patched.changed ? '已注入' : '已存在'}`);
console.log(`  多账号标签: ${patchedAccounts.changed ? '已注入' : '已存在'}`);
console.log(`  模型输入类型: ${patchedModels.changed ? '已注入' : '已存在'}`);
console.log(`  去除账号隐私: ${patchedPrivacy.changed ? '已去除' : '已存在'}`);
