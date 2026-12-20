// 共享：模拟 DSH 的 peer 解析（插件未随包的 @deepseek-ai/* 从 DSH 安装目录解析）。
// 任何测试文件只需 `import './_peer-resolve.mjs';` 即可在此沙箱里跑真实 import。
import { register } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function findParent() {
  const candidates = [
    process.env.DSH_PEER_PARENT,
    process.env.DSH_PEER_ROOT
      ? path.join(process.env.DSH_PEER_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
      : undefined,
    path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
    path.join(os.homedir(), '.dsh', 'profiles', 'web', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return pathToFileURL(candidate).href;
  }
  return candidates[0] ?? '';
}

const PARENT = findParent();

register(
  `data:text/javascript,${encodeURIComponent(`
const PARENT = ${JSON.stringify(PARENT)};
export async function resolve(specifier, context, nextResolve) {
  try { return await nextResolve(specifier, context); }
  catch (error) {
    if (specifier.startsWith('@deepseek-ai/')) {
      return nextResolve(specifier, { parentURL: PARENT, conditions: context.conditions, importAttributes: context.importAttributes });
    }
    throw error;
  }
}
`)}`,
  import.meta.url,
);
