// 测试通用路径：全部相对本仓库 / 当前用户主目录推导，避免写死某台机器上的绝对路径。
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const repoBase = pathToFileURL(repoRoot).href.replace(/\/$/, '');
export function repoFile(...parts) {
  return pathToFileURL(path.join(repoRoot, ...parts)).href;
}
export const homeDir = os.homedir();
export const dshHome = path.join(homeDir, '.dsh');
export const tmpDir = os.tmpdir();
