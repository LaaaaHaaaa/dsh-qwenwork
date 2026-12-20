/**
 * 在派生后的 client.js 上打两处「登录引导」补丁：
 *  1. 账号页新增一行「下载桌面客户端」，链接到指定下载页（新标签打开）。
 *  2. 「重新打开授权页」链接在保留原授权地址的同时，把下载页补进 UI，方便用户先装客户端再授权。
 *
 * 可通过 DOWNLOAD_URL 环境变量覆盖默认下载地址。
 * 该模块既可独立运行（node tools/patch-login.mjs），也被 tools/build-client.mjs 调用。
 *
 * 用法：
 *   node tools/patch-login.mjs            # 就地修补 client.js
 *   import { patchClientForDownload } from './patch-login.mjs'
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DOWNLOAD_URL =
  process.env.QWENWORK_DOWNLOAD_URL ||
  'https://qwenwork.cn/download?utm_source=rentuibang&utm_content=banner4560';

const ZH_ANCHOR = '  loginHint: "\\u8DF3\\u8F6C\\u81F3\\u6D4F\\u89C8\\u5668\\u5B8C\\u6210\\u767B\\u5F55",';
const ZH_ADD =
  '\n  downloadClient: "\\u4E0B\\u8F7D\\u5343\\u95EE\\u529E\\u516C\\u5BA2\\u6237\\u7AEF",' +
  '\n  downloadClientHint: "\\u5C1A\\u672A\\u5B89\\u88C5\\u5BA2\\u6237\\u7AEF\\uFF1F\\u5148\\u4E0B\\u8F7D\\u5B89\\u88C5\\uFF0C\\u518D\\u56DE\\u6765\\u5B8C\\u6210\\u6388\\u6743\\u767B\\u5F55",' +
  '\n  downloadAction: "\\u524D\\u5F80\\u4E0B\\u8F7D\\u9875",';

const EN_ANCHOR = '  loginHint: "Sign in using your browser",';
const EN_ADD =
  '\n  downloadClient: "Download QwenWork desktop",' +
  '\n  downloadClientHint: "No desktop client yet? Install it first, then come back to authorize.",' +
  '\n  downloadAction: "Go to download",';

// 在 PAT 登录行之前插入「下载桌面客户端」行（复用 SettingsRow + Button + a 链接）
const PAT_ANCHOR = 'title: t("patLogin"),';
function downloadRowCode(url) {
  return `title: t("downloadClient"),
            description: t("downloadClientHint"),
            control: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
              "a",
              {
                href: ${JSON.stringify(url)},
                target: "_blank",
                rel: "noopener noreferrer",
                style: { textDecoration: "none" },
                children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Button, {
                  size: "sm",
                  variant: "subtle",
                  children: t("downloadAction")
                })
              }
            )
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
          SettingsRow,
          {
            layout: "block",
            ${PAT_ANCHOR}`;
}

function replaceOnce(source, from, to, label) {
  const i = source.indexOf(from);
  if (i === -1) throw new Error(`补丁失败：未找到锚点「${label}」`);
  if (source.indexOf(from, i + 1) !== -1) {
    throw new Error(`补丁失败：锚点「${label}」出现多次`);
  }
  return `${source.slice(0, i)}${to}${source.slice(i + from.length)}`;
}

/** 就地修补：注入文案 + 下载行 + 授权链接旁的下载入口。幂等（已打补丁则跳过）。 */
export function patchClientForDownload(bundleText, url = DOWNLOAD_URL) {
  if (bundleText.includes('downloadClientHint')) {
    return { text: bundleText, changed: false };
  }
  let out = bundleText;
  out = replaceOnce(out, ZH_ANCHOR, ZH_ANCHOR + ZH_ADD, 'zh loginHint');
  out = replaceOnce(out, EN_ANCHOR, EN_ANCHOR + EN_ADD, 'en loginHint');
  out = replaceOnce(out, PAT_ANCHOR, downloadRowCode(url), 'patLogin 行');
  return { text: out, changed: true };
}

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.resolve(here, '..', 'client.js');
  const input = fs.readFileSync(clientPath, 'utf8');
  const { text, changed } = patchClientForDownload(input);
  if (!changed) {
    console.log('client.js 已包含下载入口补丁，跳过。');
    return;
  }
  fs.writeFileSync(clientPath, text, 'utf8');
  console.log(`已为 client.js 打入下载入口补丁（${DOWNLOAD_URL}）。`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
