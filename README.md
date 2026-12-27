# dsh-qwenwork

千问办公（QwenWork）的 DSH 模型提供方：账号/额度、积分消耗、身份切换、模型选择、
发送图片、自动续跑、联网搜索，并新增**桌面客户端特征模拟 + 本地留痕**、
**任务中心**（浏览器任务一键完成 / 一键完成全部（**官方每日上限 3 个**，面板显示今日 X/3 并智能止损）/ 查奖 / 古茗抽咖啡活动提示 / 按账号查看任务进度；仅客户端任务仍走客户端发起）、
**多账号登录 + 自动选号 + 登录保活**、**逐模型输入类型（文字 / 图片）与全选 / 全不选**。
**按上游配额自动节流**：千问办公个人基础版实测为「每账号、每模型 4 次/分钟」，
插件默认按 16s 间隔节流，并在 429 时按配额换算重试间隔、必要时换号。

## 安装

```powershell
git clone https://github.com/LaaaaHaaaa/dsh-qwenwork.git
cd dsh-qwenwork
npm install
dsh plugin --profile web add (Resolve-Path .).Path
```

然后在 **插件** 页启用 `dsh-qwenwork`；如装过 `dsh-qwenwork-connect` 请先停用它
（同名 provider，二选一）。详细见 [INSTALL.md](./INSTALL.md)。

## 结构

| 路径 | 作用 |
| --- | --- |
| `src/index.js` | Host 入口：组装 vendor 的 SiteRuntime / LlmAdapter / 路由 / 自动续跑 / 联网搜索，并注入特征化 fetch |
| `src/fingerprint.js` | 特征层：请求头补齐、稳定设备指纹、留痕（环状缓冲 + JSONL） |
| `src/config.js` | 配置 schema 与面板补丁校验 |
| `src/routes.js` | `/plugins/dsh-qwenwork/fingerprint*` 只读 / 保存 / 测试接口 |
| `src/tasks.js` / `src/task-routes.js` | 任务中心：官方营销接口客户端（浏览器任务一键完成 + 按账号聚合进展）+ `/plugins/dsh-qwenwork/task-center*` 路由 |
| `src/daily-auto.js` | 每天 9 点自动完成任务（启动时补跑、同日去重），状态存 `~/.dsh/qwenwork-daily-task.json` |
| `src/account-pool.js` / `src/account-routes.js` | 多账号池：凭据分账号存储、自动选号排序、后台保活、`/plugins/dsh-qwenwork/accounts*` 路由 |
| `src/quota-guard.js` | 上游配额守卫：QUOTA(402) / RATE_LIMIT(429) 时冷却并让出问题账号（单账号时不冷却，避免拿不到凭据） |
| `src/model-modalities.js` / `src/model-routes.js` | 逐模型输入类型：配置读写、有效能力解析、adapter 装饰与 `/plugins/dsh-qwenwork/model-inputs` 路由 |
| `src/launcher.js` | 唤起千问办公客户端：仅放行插件自建的官方内部协议链接（无 shell 拼接） |
| `vendor/dsh-qwenwork-connect/` | 内嵌协议与界面实现（MIT，已改路由前缀为 `/plugins/dsh-qwenwork`） |
| `client.js` | 由 `tools/build-client.mjs` 从 vendor 客户端 bundle 派生（含「账号与额度」「模型」「任务中心」「高级设置」四个标签；模型页带输入类型勾选与全选 / 全不选；下载入口、PAT 与多身份在「账号与额度」的更多设置中） |
| `tools/` | 派生脚本与特征面板源码片段 |

## 开发

```powershell
node tools/build-client.mjs
node test/validate.mjs && node test/model-modalities-mock.mjs && node test/models-ui-render.mjs && node test/model-inputs-panel.mjs && node test/account-pool-mock.mjs && node test/accountpool-ui-render.mjs && node test/quota-guard-mock.mjs && node test/rate-limit-guard-mock.mjs && node test/pacing-quota-sim.mjs && node test/task-center-mock.mjs && node test/taskcenter-ui-render.mjs && node test/taskcenter-accountcard-render.mjs && node test/daily-auto-mock.mjs && node test/client-sandbox.mjs
```

## 许可

MIT。协议与界面主体派生自 dsh-qwenwork-connect（MIT，作者 AaIchhe），
本项目重做插件标识与路由前缀并新增特征层、任务中心与多账号/保活层；
第三方声明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
