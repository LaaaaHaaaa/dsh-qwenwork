// 校验登录页下载入口补丁：结构位置 + 文案 + 链接 + 幂等。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { patchClientForDownload, DOWNLOAD_URL } from '../tools/patch-login.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const client = fs.readFileSync(path.resolve(here, '..', 'client.js'), 'utf8');

const results = [];
const t = (name, cond) => results.push([name, !!cond]);

t('下载地址已注入', client.includes(DOWNLOAD_URL));
t('中文文案「下载千问办公客户端」', client.includes('\\u4E0B\\u8F7D\\u5343\\u95EE\\u529E\\u516C\\u5BA2\\u6237\\u7AEF'));
t('英文文案 Download QwenWork desktop', client.includes('Download QwenWork desktop'));

// 结构：downloadClient 行必须存在、由 SettingsRow 承载、含 <a href>
const dlIdx = client.indexOf('title: t("downloadClient"),');
t('存在 downloadClient 行', dlIdx > 0);
if (dlIdx > 0) {
  const around = client.slice(dlIdx, dlIdx + 700);
  t('该行由 SettingsRow 承载（前文含 SettingsRow）', client.slice(Math.max(0, dlIdx - 260), dlIdx).includes('SettingsRow'));
  t('该行含 <a> 链接到下载地址', around.includes('href: ' + JSON.stringify(DOWNLOAD_URL)));
  t('该行用 Button 呈现', around.includes('Button'));
  t('新标签打开', around.includes('target: "_blank"'));
}

// 位置：应位于 signed-out 分支内、PAT 登录行之前
const signedOutIdx = client.indexOf('state?.status === "signed-out"');
const patIdx = client.indexOf('title: t("patLogin"),');
t('位于 signed-out 分支之后', dlIdx > signedOutIdx);
t('位于 PAT 登录行之前', dlIdx > 0 && dlIdx < patIdx);
t('保留浏览器登录行', client.includes('title: t("login"),'));
t('保留 PAT 输入', client.includes('t("patPlaceholder")'));

// 幂等
const again = patchClientForDownload(client);
t('重复打补丁幂等（changed=false）', again.changed === false);

let allPass = true;
for (const [n, p] of results) { console.log((p ? '  ✓ ' : '  ✗ ') + n); if (!p) allPass = false; }
console.log(allPass ? 'LOGIN PATCH PASS' : 'LOGIN PATCH FAIL');
process.exit(allPass ? 0 : 1);
