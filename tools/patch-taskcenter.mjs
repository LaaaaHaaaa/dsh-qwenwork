/**
 * 在派生后的 client.js 上加入「任务中心」标签页：
 *  1. 在 zh/en 词典中补充任务中心文案
 *  2. 在 SettingsTabs 的 tabs 数组里，于「模型」与「高级设置」之间插入 taskcenter 标签
 *     （content 为新组件 TaskCenterPanel，由 taskcenter-client-snippet.js 提供）
 * 幂等：已打补丁则跳过。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ZH_ANCHOR = '  tabAdvanced: "\\u9AD8\\u7EA7\\u8BBE\\u7F6E",';
const ZH_ADD = `
  tabTaskCenter: "任务中心",
  tcRefresh: "刷新",
  tcClaimAll: "一键领取",
  tcFilterAll: "全部",
  tcFilterTodo: "可发起",
  tcFilterDone: "已完成",
  tcGo: "去发起",
  tcGoBusy: "发起中…",
  tcWebStart: "在浏览器发起",
  tcLaunch: "在客户端发起",
  tcLaunching: "正在唤起客户端…",
  tcLaunched: "已唤起千问办公客户端，请在客户端内确认执行",
  tcLaunchedAuto: "已唤起客户端并自动发送任务提示词",
  tcLaunchFallback: "已登记发起，但未能唤起客户端，已改为打开网页任务页",
  tcAutoSend: "自动发送任务提示词",
  tcNoClient: "未检测到千问办公客户端，已打开下载页，安装后再回来发起",
  tcDesktopOnly: "仅客户端",
  tcWebOnly: "仅网页",
  tcClaim: "领取奖励",
  tcClaimBusy: "领取中…",
  tcClaimable: "待领取",
  tcClaimedTag: "已领取",
  tcCompleted: "已完成",
  tcStarted: "已开始",
  tcTodo: "可发起",
  tcUnavailable: "暂不可用",
  tcSoldOut: "奖励已领完",
  tcProgress: "已完成 {done}/{total}",
  tcLoading: "正在读取任务中心…",
  tcLoadFailed: "读取任务中心失败",
  tcRetry: "重试",
  tcEmpty: "暂无任务",
  tcOpened: "已登记发起，正在打开千问办公任务页",
  tcClaimed: "奖励领取成功",
  tcClaimedAll: "已领取 {n} 个任务的奖励",
  tcGoDraw: "去抽奖",
  tcDrawOpened: "已在新标签页打开抽奖页",
  tcShare: "去分享",
  tcExternal: "外部完成",
  tcPromoTitle: "千问办公 × 古茗 · 抽咖啡",
  tcPromoTime: "12.18–12.23",
  tcPromoBody: "完成 3 个「抽咖啡」任务可获抽奖券，每人最多 3 次抽奖机会，有机会抽中古茗爆款咖啡券（共 10 万份，每人限中 1 次）",
  tcNote: "任务可在浏览器直接发起，仅客户端任务才需用客户端发起；完成后奖励自动发放，抽奖券可在此页前往抽奖。",
  tcPoints: "积分",
  tcLottery: "抽奖券",
  tcAccount: "账号",
  tcAccountAuto: "自动选号（当前使用）",
  tcAccountHint: "任务完成情况按账号独立统计；切换账号可查看对应账号的任务进度。",
  tcAccountLoadFailed: "读取账号列表失败",
  tcAccountRelogin: "需重新登录",
  tcAccountCurrent: "当前使用",
  tcAccountShowing: "当前显示账号：{name}",`;

const EN_ANCHOR = '  tabAdvanced: "Advanced",';
const EN_ADD = `
  tabTaskCenter: "Task center",
  tcRefresh: "Refresh",
  tcClaimAll: "Claim all",
  tcFilterAll: "All",
  tcFilterTodo: "Available",
  tcFilterDone: "Completed",
  tcGo: "Start",
  tcGoBusy: "Starting…",
  tcWebStart: "Open in browser",
  tcLaunch: "Run in client",
  tcLaunching: "Opening client…",
  tcLaunched: "QwenWork client opened — confirm the task there",
  tcLaunchedAuto: "Client opened and the task prompt was sent automatically",
  tcLaunchFallback: "Started, but the client could not be opened; falling back to the web task page",
  tcAutoSend: "Auto-send the task prompt",
  tcNoClient: "QwenWork client not detected; opened the download page — install it, then come back to start",
  tcDesktopOnly: "Client only",
  tcWebOnly: "Web only",
  tcClaim: "Claim reward",
  tcClaimBusy: "Claiming…",
  tcClaimable: "Ready to claim",
  tcClaimedTag: "Claimed",
  tcCompleted: "Completed",
  tcStarted: "Started",
  tcTodo: "Available",
  tcUnavailable: "Unavailable",
  tcSoldOut: "Sold out",
  tcProgress: "{done}/{total} completed",
  tcLoading: "Loading task center…",
  tcLoadFailed: "Failed to load task center",
  tcRetry: "Retry",
  tcEmpty: "No tasks",
  tcOpened: "Task marked started; opening the QwenWork task page",
  tcClaimed: "Reward claimed",
  tcClaimedAll: "Claimed rewards for {n} task(s)",
  tcGoDraw: "Open prize draw",
  tcDrawOpened: "Prize draw page opened in a new tab",
  tcShare: "Share",
  tcExternal: "Complete externally",
  tcPromoTitle: "QwenWork × GuMing · Coffee draw",
  tcPromoTime: "Dec 18–23",
  tcPromoBody: "Complete 3 “Coffee draw” tasks to earn draw tickets — up to 3 draws per user for a chance to win a GuMing coffee voucher (100,000 available, max 1 per user).",
  tcNote: "Tasks can be started directly in the browser; only client-only tasks use the desktop client. Rewards are granted automatically on completion, and lottery tickets can be drawn here.",
  tcPoints: "pts",
  tcLottery: "Lottery ticket",
  tcAccount: "Account",
  tcAccountAuto: "Auto-selected (in use)",
  tcAccountHint: "Task progress is tracked per account; switch accounts to see each account's progress.",
  tcAccountLoadFailed: "Could not load the account list",
  tcAccountRelogin: "Needs re-login",
  tcAccountCurrent: "In use",
  tcAccountShowing: "Showing account: {name}",`;

const TABS_ANCHOR = `        {
          id: "models",
          label: t("tabModels"),
          icon: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(ModelsTabIcon, {}),
          content: modelsContent
        },`;

const TABS_NEW = `${TABS_ANCHOR}
        {
          id: "taskcenter",
          label: t("tabTaskCenter"),
          icon: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(TaskCenterTabIcon, {}),
          content: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(TaskCenterPanel, { t })
        },`;

function replaceOnce(source, from, to, label) {
  const i = source.indexOf(from);
  if (i === -1) throw new Error(`任务中心补丁失败：未找到锚点「${label}」`);
  if (source.indexOf(from, i + 1) !== -1) throw new Error(`任务中心补丁失败：锚点「${label}」出现多次`);
  return source.slice(0, i) + to + source.slice(i + from.length);
}

export function patchClientForTaskCenter(bundleText) {
  if (bundleText.includes('tabTaskCenter:')) {
    return { text: bundleText, changed: false };
  }
  let out = bundleText;
  out = replaceOnce(out, ZH_ANCHOR, ZH_ANCHOR + ZH_ADD, 'zh tabAdvanced');
  out = replaceOnce(out, EN_ANCHOR, EN_ANCHOR + EN_ADD, 'en tabAdvanced');
  out = replaceOnce(out, TABS_ANCHOR, TABS_NEW, 'tabs models');
  return { text: out, changed: true };
}

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientPath = path.resolve(here, '..', 'client.js');
  const input = fs.readFileSync(clientPath, 'utf8');
  const { text, changed } = patchClientForTaskCenter(input);
  if (!changed) {
    console.log('client.js 已包含任务中心标签，跳过。');
    return;
  }
  fs.writeFileSync(clientPath, text, 'utf8');
  console.log('已为 client.js 添加任务中心标签页。');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
