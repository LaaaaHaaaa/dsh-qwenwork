// 校验 dsh-qwenwork 的打包清单与资源完整性。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = [];
const ok = [];
const check = (name, cond, extra = '') => {
  if (cond) ok.push(name + (extra ? ` (${extra})` : ''));
  else fail.push(name + (extra ? ` — ${extra}` : ''));
};

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
check('package name', pkg.name === 'dsh-qwenwork');
check('type module', pkg.type === 'module');
check('main exists', fs.existsSync(path.join(root, pkg.main)), pkg.main);
check('exports .', pkg.exports['.'] === './src/index.js');
check('exports ./client', pkg.exports['./client'] === './client.js');
check('exports ./locale', Boolean(pkg.exports['./locale/*.json']));
check('exports ./icon', pkg.exports['./icon'] === './icon.svg');
check('dsh.bundle.patch', pkg.dsh?.bundle?.patch === './cordis.patch.yml');
check('dsh.client.platform', pkg.dsh?.client?.platform === 'web');
check('engines.dsh', pkg.engines?.dsh === '>=0.2.5 <0.4.0');
// 指定 DSH 安装目录时，额外按宿主实际使用的 semver 选项检查区间边界。
if (process.env.DSH_PEER_ROOT) {
  const { createRequire } = await import('node:module');
  const fromDsh = createRequire(path.join(process.env.DSH_PEER_ROOT, 'package.json'));
  const semver = fromDsh('semver');
  const flags = { includePrerelease: true };
  check('engines.dsh accepts minimum 0.2.5', semver.satisfies('0.2.5', pkg.engines.dsh, flags));
  check('engines.dsh accepts running 0.3.0-rc.2', semver.satisfies('0.3.0-rc.2', pkg.engines.dsh, flags));
  check('engines.dsh rejects older 0.2.4', !semver.satisfies('0.2.4', pkg.engines.dsh, flags));
  check('engines.dsh rejects later 0.4.0', !semver.satisfies('0.4.0', pkg.engines.dsh, flags));
}
check('peer dsh-llm', Boolean(pkg.peerDependencies?.['@deepseek-ai/dsh-llm']));
check('peer schemastery', Boolean(pkg.peerDependencies?.['@deepseek-ai/schemastery']));
for (const f of ['src', 'vendor', 'client.js', 'cordis.patch.yml', 'locale/*.json', 'docs', 'icon.svg', 'README.md']) {
  check(`files includes ${f}`, pkg.files.includes(f));
}

for (const loc of ['zh', 'en']) {
  const j = JSON.parse(fs.readFileSync(path.join(root, 'locale', `${loc}.json`), 'utf8'));
  check(`locale ${loc} title`, typeof j.meta?.title === 'string' && j.meta.title.length > 0);
  check(`locale ${loc} description`, typeof j.meta?.description === 'string' && j.meta.description.length > 0);
  check(`locale ${loc} detail exists`, fs.existsSync(path.join(root, j.meta.detail)));
}

const detailBytes = fs.statSync(path.join(root, 'docs/DETAIL.md')).size;
check('detail under 1MiB', detailBytes < 1024 * 1024, `${detailBytes} bytes`);
const iconBuf = fs.readFileSync(path.join(root, 'icon.svg'));
check('icon under 256KiB', iconBuf.length < 256 * 1024, `${iconBuf.length} bytes`);
check('icon is svg', iconBuf.toString('utf8').trim().startsWith('<svg'));

const patch = fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
check('patch insert id', patch.includes('id: llm-qwenwork'));
check('patch name', patch.includes('name: dsh-qwenwork'));

// vendored 实现
const vroot = path.join(root, 'vendor', 'dsh-qwenwork-connect');
for (const f of ['dist/host/index.js', 'dist/core/index.js', 'dist/client/index.js', 'package.json']) {
  check(`vendor ${f}`, fs.existsSync(path.join(vroot, f)));
}
const vCore = fs.readFileSync(path.join(vroot, 'dist/core/index.js'), 'utf8');
check('vendor 前缀已改为 /plugins/dsh-qwenwork', vCore.includes('/plugins/dsh-qwenwork') && !vCore.includes('/plugins/dsh-qwenwork-connect'));
check('vendor 中文未被破坏（KIMI 正则）', vCore.includes('（[^()/（）]+）'));

// 本地依赖
for (const dep of ['node_modules/zod/package.json', 'node_modules/undici/package.json']) {
  check(`vendored ${dep}`, fs.existsSync(path.join(root, dep)));
}
// 不再依赖外部同名包
const pkgDeps = { ...(pkg.dependencies || {}) };
check('不依赖外部 dsh-qwenwork-connect', !pkgDeps['dsh-qwenwork-connect']);

// client 产物
const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8');
check('client module id', client.includes('id: "dsh-qwenwork"'));
check('client name', client.includes('var name = "dsh-qwenwork"'));
check('client bundleKey', client.includes('bundleKey: "dsh-qwenwork"'));
check('client 特征请求前缀', client.includes('/plugins/dsh-qwenwork/fingerprint'));
check('client 无旧前缀', !client.includes('/plugins/dsh-qwenwork-connect'));
check('client has fingerprint section', client.includes('function installFingerprintSection'));
check('client 中文完整', client.includes('千问办公'));

// 特征面板：使用宿主 dp2 原语 + 语义令牌，不使用 emoji 结构图标
const fpSnippet = fs.readFileSync(path.join(root, 'tools', 'fingerprint-client-snippet.js'), 'utf8');
for (const prim of ['SettingsRow', 'SettingsGroup', 'Button', 'Switch', 'TextInput', 'Notice', 'Tag']) {
  check(`特征面板使用 ${prim} 原语`, fpSnippet.includes(prim + ','));
}
check('特征面板使用语义令牌', fpSnippet.includes('--dsw-alias-'));
check('特征面板无硬编码 rgba 颜色', !/rgba?\(/.test(fpSnippet));
check('特征面板无 emoji 图标', !/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(fpSnippet));
check('特征面板有加载骨架', fpSnippet.includes('Skeleton') && fpSnippet.includes('loadingTip'));
check('特征面板有错误态重试', fpSnippet.includes('loadFailed') && fpSnippet.includes('retry'));
check('特征面板有空状态', fpSnippet.includes('empty'));
check('特征面板保存失败保留输入', !fpSnippet.includes('setDraft({})'));

// 登录页下载入口
check('client 含下载地址', client.includes('qwenwork.cn/download?utm_source=rentuibang&utm_content=banner4560'));
check('client 含下载行文案', client.includes('title: t("downloadClient"),'));
check('client 保留浏览器登录', client.includes('title: t("login"),'));
check('client 保留 PAT 登录', client.includes('t("patPlaceholder")'));

// 任务中心标签页
const idxModels = client.indexOf('id: "models",');
const idxTaskCenter = client.indexOf('id: "taskcenter",');
const idxAdvanced = client.indexOf('id: "advanced",');
check('client 有任务中心标签', idxTaskCenter > 0);
check('任务中心位于模型与高级设置之间', idxModels > 0 && idxModels < idxTaskCenter && idxTaskCenter < idxAdvanced);
check('client 有任务中心组件', client.includes('function TaskCenterPanel') && client.includes('function TaskCenterTabIcon'));
check('任务中心 tab 文案 key（zh/en）', client.includes('tabTaskCenter: "任务中心"') && client.includes('tabTaskCenter: "Task center"'));
check('任务中心请求宿主路由', client.includes('/plugins/dsh-qwenwork/task-center'));
check('任务中心有加载/错误/空状态', client.includes('tcLoading') && client.includes('tcLoadFailed') && client.includes('tcEmpty'));
check('src 含任务中心模块', fs.existsSync(path.join(root, 'src', 'tasks.js')) && fs.existsSync(path.join(root, 'src', 'task-routes.js')));
check('任务中心接口为营销真实路径', fs.readFileSync(path.join(root, 'src', 'tasks.js'), 'utf8').includes('/api/marketing/v1/campaigns/'));
check('任务中心 mock 测试存在', fs.existsSync(path.join(root, 'test', 'task-center-mock.mjs')));
check('任务中心 UI 渲染测试存在', fs.existsSync(path.join(root, 'test', 'taskcenter-ui-render.mjs')));
check('任务中心按官方状态机给出 action', fs.readFileSync(path.join(root, 'src', 'tasks.js'), 'utf8').includes("action = 'goDraw'") && fs.readFileSync(path.join(root, 'src', 'tasks.js'), 'utf8').includes("action = 'claim'"));
check('任务中心支持按账号查看进度', client.includes('tcAccount: "账号"') && client.includes('tcAccount: "Account"') && client.includes('?accountId=') && client.includes('ACCOUNTS + "?site=cn"') && client.includes('accountId: accountRef.current'));
const taskRoutesSrc = fs.readFileSync(path.join(root, 'src', 'task-routes.js'), 'utf8');
check('任务中心路由透传 accountId', taskRoutesSrc.includes('parsed = accountIdOf(params ? params.get(\'accountId\') : null)') && taskRoutesSrc.includes('accountId: parsed.accountId') && taskRoutesSrc.includes('if (!parsed.ok)'));
const poolSrc = fs.readFileSync(path.join(root, 'src', 'account-pool.js'), 'utf8');
check('账号池支持按账号取凭据', poolSrc.includes('async function getCredentialForAccount(siteId, accountId)') && poolSrc.includes('getCredentialForAccount,'));

// 多账号池 / 自动选号 / 保活
check('src 含多账号池模块', fs.existsSync(path.join(root, 'src', 'account-pool.js')));
check('src 含多账号路由模块', fs.existsSync(path.join(root, 'src', 'account-routes.js')));
check('多账号池 mock 测试存在', fs.existsSync(path.join(root, 'test', 'account-pool-mock.mjs')));
check('多账号 UI 渲染测试存在', fs.existsSync(path.join(root, 'test', 'accountpool-ui-render.mjs')));
const accountsTabAnchor = client.indexOf('id: "accounts",');
const modelsTabAnchor = client.indexOf('id: "models",');
check('client 有多账号组件', client.includes('function AccountPoolPanel') && client.includes('function AccountPoolTabIcon'));
check('client 多账号标签在模型之前', accountsTabAnchor > 0 && accountsTabAnchor < modelsTabAnchor);
check('client 账号与额度合并为一个 tab（zh/en）', client.includes('tabAccounts: "账号与额度"') && client.includes('tabAccounts: "Accounts & quota"') && client.includes('apTitle: "账号与自动选号"') && client.split('id: "accounts",').length === 2 && !client.includes('id: "account",') && !client.includes('const accountContent = '));
check('client 主按钮 hover 与 active 保持 accent/on-accent 配对', client.includes('.dp2-button[data-variant="primary"]:hover:not(:disabled) {\n    background: var(--dpui-accent);\n    border-color: transparent;\n    color: var(--dpui-on-accent);') && client.includes('.dp2-button[data-variant="primary"]:active:not(:disabled) {\n    background: var(--dpui-accent);\n    border-color: transparent;\n    color: var(--dpui-on-accent);'));
check('client 多账号请求宿主路由', client.includes('/plugins/dsh-qwenwork/accounts'));
const accountPoolSrc = fs.readFileSync(path.join(root, 'src', 'account-pool.js'), 'utf8');
check(
  '账号池使用官方 refresh 续期',
  accountPoolSrc.includes('refreshDeviceToken') &&
    accountPoolSrc.includes('computeRefreshSkewMs') &&
    vCore.includes('/api/v1/deviceToken/refresh'),
);
check('账号池有自动选号排序', accountPoolSrc.includes('rankPool') && accountPoolSrc.includes('AT_RISK_WINDOW_MS'));
check('账号池有后台保活定时器', accountPoolSrc.includes('KEEPALIVE_INTERVAL_MS') && accountPoolSrc.includes('setInterval'));

// 逐模型输入类型（文字 / 图片）与全选 / 全不选
check('src 含输入类型模块', fs.existsSync(path.join(root, 'src', 'model-modalities.js')) && fs.existsSync(path.join(root, 'src', 'model-routes.js')));
check('client 有输入类型组件与文案', client.includes('function ModelInputTypes(') && client.includes('mqInputTypes: "输入类型"') && client.includes('mqSelectAll: "全选"') && client.includes('mqSelectNone: "全不选"') && client.includes('mqText: "Text"') && client.includes('mqSelectNone: "Deselect all"'));
check('client 接入批量启停与输入类型保存', client.includes('onBatchToggle: handleBatchToggleModel') && client.includes('onInputModalitiesChange: handleInputModalitiesChange') && client.includes('var MODEL_INPUTS_PATH = `${ROUTE_PREFIX}/model-inputs`;'));
check('切换站点作废进行中的输入类型保存', client.includes('inputTypesSaveRef.current?.abort()') && client.includes('inputTypesSaveRef.current = controller;') && client.includes('body: { site, updates }, signal: controller.signal })') && client.includes('if (controller.signal.aborted || inputTypesSiteRef.current !== site'));
check('client 输入类型使用语义令牌与可访问标签', client.includes('.dp2-model-input-types {') && client.includes('dp2-model-input-choice') && client.includes('mqModelTypesAria') && !/rgba?\(/.test(client.slice(client.indexOf('.dp2-model-input-types {'), client.indexOf('.dp2-model-input-types {') + 2400)));
check('输入类型测试存在', fs.existsSync(path.join(root, 'test', 'model-modalities-mock.mjs')) && fs.existsSync(path.join(root, 'test', 'models-ui-render.mjs')) && fs.existsSync(path.join(root, 'test', 'model-inputs-panel.mjs')));
const modalitiesSrc = fs.readFileSync(path.join(root, 'src', 'model-modalities.js'), 'utf8');
check('输入类型按站点隔离且拒绝未知站点', modalitiesSrc.includes('isKnownSite') && modalitiesSrc.includes('MODEL_MODALITIES_CONFIG_KEY'));
check('输入类型写回不丢其他配置', modalitiesSrc.includes('return { ok: true, patch: { ...raw, [MODEL_MODALITIES_CONFIG_KEY]: next } }'));

// 「在客户端发起」能力
check('src 含 launcher 模块', fs.existsSync(path.join(root, 'src', 'launcher.js')));
const launcherSrc = fs.readFileSync(path.join(root, 'src', 'launcher.js'), 'utf8');
check('launcher 有协议白名单', launcherSrc.includes('ALLOWED_SCHEMES') && launcherSrc.includes('isAllowedInternalUri'));
check('launcher 不用 shell 拼接', !/exec\(|execSync\(|shell:\s*true/.test(launcherSrc));
const tasksSrc = fs.readFileSync(path.join(root, 'src', 'tasks.js'), 'utf8');
check('深链走官方 open_new_task', tasksSrc.includes('client/action/open_new_task'));
check('深链支持 autoSend', tasksSrc.includes("'autoSend'"));
check('任务中心深链', tasksSrc.includes('qwenwork-task-center-internal://client/action/open_task_center'));
check('client 有在客户端发起按钮', client.includes('tcLaunch:') && client.includes('tcAutoSend'));
check('client 有在浏览器发起按钮', client.includes('tcWebStart:'));
check('launch 测试存在', fs.existsSync(path.join(root, 'test', 'task-launch-mock.mjs')));
check('未装客户端跳下载页', tasksSrc.includes('CLIENT_DOWNLOAD_URL') && tasksSrc.includes('qwenwork.cn/download?utm_source=rentuibang&utm_content=banner4560'));
// 逐任务「在客户端发起」入口已随任务列表移除；未装客户端的检测与下载页降级保留在后端路由
check('无客户端降级在后端路由', fs.readFileSync(path.join(root,'src','task-routes.js'),'utf8').includes('client-not-installed') && tasksSrc.includes('CLIENT_DOWNLOAD_URL'));
check('客户端检测函数', launcherSrc.includes('detectQwenWorkClient'));

// 源码不再引用旧的包名
for (const f of fs.readdirSync(path.join(root, 'src'))) {
  if (!f.endsWith('.js')) continue;
  const s = fs.readFileSync(path.join(root, 'src', f), 'utf8');
  check(`src/${f} 无旧标识`, !/dsh-qwenwork-fingerprint/.test(s));
}

console.log('PASS:');
for (const line of ok) console.log('  ✓ ' + line);
if (fail.length > 0) {
  console.log('\nFAIL:');
  for (const line of fail) console.log('  ✗ ' + line);
  process.exitCode = 1;
} else {
  console.log(`\n全部 ${ok.length} 项通过。`);
}
