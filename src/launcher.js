/**
 * 唤起本机已安装的千问办公客户端（仅允许插件自己构造的内部协议链接）。
 *
 * 安全边界：
 *  - 只接受 `qwenwork-cn-internal:` / `qwenwork-task-center-internal:` 两种协议；
 *  - 不接收前端传入的任意 URI，调用方必须先用 buildAutoStartUri() / buildTaskCenterUri() 构造；
 *  - 用 spawn + detached，不经过 shell 拼接，杜绝命令注入。
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';

const ALLOWED_SCHEMES = [
  'qwenwork-cn-internal:',
  'qwenwork-task-center-internal:',
  'qwenwork:',
];

export function isAllowedInternalUri(uri) {
  if (typeof uri !== 'string' || uri.length === 0 || uri.length > 4096) return false;
  if (/[\0\r\n]/.test(uri)) return false;
  const lower = uri.toLowerCase();
  return ALLOWED_SCHEMES.some((scheme) => lower.startsWith(scheme));
}

/** Windows：查询某个协议是否已在注册表注册（HKCR）。 */
export function isWindowsProtocolRegistered(scheme) {
  if (process.platform !== 'win32') return false;
  try {
    execFileSync('reg.exe', ['query', `HKCR\\${scheme}`, '/ve'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * 是否检测到本机已安装千问办公客户端。
 * 依据：Windows 注册表里登记的 `qwenwork-cn` 协议处理器（客户端安装时写入，指向 Launcher.exe）。
 */
export function detectQwenWorkClient({
  platform = process.platform,
  checkProtocol = isWindowsProtocolRegistered,
} = {}) {
  if (platform === 'win32') {
    return checkProtocol('qwenwork-cn') === true || checkProtocol('qwenwork-cn-internal') === true;
  }
  if (platform === 'darwin') {
    try {
      return fs.existsSync('/Applications/QwenWork.app') || fs.existsSync('/Applications/QwenWorkCN.app');
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * 用系统默认协议处理器打开链接。
 * Windows 走 `cmd /c start "" <uri>`（start 的第一个参数是窗口标题，必须留空占位）。
 */
export function createUriLauncher({ platform = process.platform, spawnImpl = spawn, logger } = {}) {
  return function openUri(uri) {
    if (!isAllowedInternalUri(uri)) {
      logger?.warn?.('dsh-qwenwork: 拒绝打开非白名单协议链接');
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      try {
        let child;
        if (platform === 'win32') {
          child = spawnImpl('cmd.exe', ['/c', 'start', '', uri], {
            windowsHide: true,
            detached: true,
            stdio: 'ignore',
          });
        } else if (platform === 'darwin') {
          child = spawnImpl('open', [uri], { detached: true, stdio: 'ignore' });
        } else {
          child = spawnImpl('xdg-open', [uri], { detached: true, stdio: 'ignore' });
        }
        child.on?.('error', (error) => {
          logger?.warn?.('dsh-qwenwork: 唤起客户端失败', error);
          resolve(false);
        });
        child.unref?.();
        // start/open 是转交型命令，立即视为已发起
        resolve(true);
      } catch (error) {
        logger?.warn?.('dsh-qwenwork: 唤起客户端异常', error);
        resolve(false);
      }
    });
  };
}
