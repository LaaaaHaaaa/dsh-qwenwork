# 安装说明

## 一键安装

```powershell
git clone https://github.com/LaaaaHaaaa/dsh-qwenwork.git
cd dsh-qwenwork
npm install
dsh plugin --profile web add (Resolve-Path .).Path
```

装完后在 **插件** 页：

1. 启用 `dsh-qwenwork`（行 id `llm-qwenwork`）。
2. 若之前装了 `dsh-qwenwork-connect`，**停用它**——两者注册同名 provider
   （`qwenwork` / `qwenwork-intl`），不能同时启用。
3. **设置 → 千问办公** 登录账号。
4. **设置 → 千问办公 · 客户端特征** 打开特征模拟、核对设备标识、点“发送测试请求并留痕”。
5. 回到对话，在模型选择器选 `QwenWork` 分组下的模型。

## 安装时报「另一个程序正在使用此文件」

在**运行中的 DSH 会话内**安装本地 bundle 时，pnpm 需重建 profile 的 `node_modules`，
正在使用的插件可能占用目录，报 `failed to remove existing directory ... (os error 32)`。
处理：完全退出 DSH 后执行上面的命令，或在未加载相关插件的干净 profile 中安装。

## 卸载 / 回退

```powershell
dsh plugin --profile web remove dsh-qwenwork
```

## 数据与凭据

- 登录凭据走 DSH `credentials` 服务：账号池索引是 `llm-qwenwork/pool`，账号凭据记录为
  `llm-qwenwork/<site>`（旧单账号记录）或 `llm-qwenwork/<site>-<hash>`（新增账号）。
- 设备标识沿用 `~/.dsh/qwenwork-machine-id`（只读环境退化为稳定派生值）。
- 请求留痕默认 `~/.dsh/logs/qwenwork-fingerprint.jsonl`，可在面板关闭或改路径。

## 开发

```powershell
node tools/build-client.mjs   # 从 vendor 客户端 bundle 重新生成 client.js
node test/validate.mjs        # 校验打包清单
node test/apply-mock.mjs      # 校验 Host apply()
node test/routes-mock.mjs     # 校验路由
node test/client-sandbox.mjs  # 校验客户端 bundle
```
