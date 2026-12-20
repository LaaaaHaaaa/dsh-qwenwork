/**
 * 在派生后的 client.js 上加入「多账号」标签页：
 *  1. 在 zh/en 词典中补充多账号面板文案
 *  2. 在 SettingsTabs 的 tabs 数组里，于「账号与额度」与「模型」之间插入 accounts 标签
 *     （content 为 AccountPoolPanel，由 accountpool-client-snippet.js 提供）
 * 幂等：已打补丁则跳过。
 */

const ZH_ANCHOR = '  tabAdvanced: "\\u9AD8\\u7EA7\\u8BBE\\u7F6E",';
const ZH_ADD = `
  tabAccounts: "多账号",
  apTitle: "多账号与自动选号",
  apSiteCn: "国内版",
  apSiteIntl: "国际版",
  apDesc: "可登录多个千问办公账号；插件按积分情况自动选择花费最合适的账号，并在后台自动续期保活登录令牌。",
  apRefreshNow: "立即刷新余额并续期",
  apAddAccount: "添加账号",
  apModeAuto: "自动选号",
  apModeManual: "手动指定",
  apModeAutoDesc: "优先使用有 72 小时内到期积分的账号，其次用余额最多的账号；余额为 0 的账号自动跳过。",
  apModeManualDesc: "当前固定使用手动指定的账号；该账号需要重新登录时会自动回退到其余可用账号。",
  apBackToAuto: "恢复自动选号",
  apKeepAliveOnTag: "后台保活已开启",
  apKeepAliveOffTag: "后台保活已关闭",
  apKeepAliveHint: "每 {min} 分钟检查一次所有账号的登录令牌，临近过期时自动用 refresh token 续期；上次检查：{time}",
  apKeepAliveOffHint: "已关闭后台自动续期，登录令牌临近过期时可能突然退出登录。",
  apKeepAliveDisable: "关闭保活",
  apKeepAliveEnable: "开启保活",
  apLoginWaiting: "已打开浏览器授权页，请在新打开的页面里登录要添加的千问办公账号…",
  apReopenAuth: "重新打开授权页",
  apEmpty: "还没有账号。点击「添加账号」登录一个千问办公账号。",
  apRuleNote: "排序规则（参考 dsh-connect-workbuddy 的自动选号）：可用性 > 即将过期积分优先 > 到期时间更早 > 即将过期金额更大 > 总余额更大 > 令牌更新 > 账号 id。新账号登录后自动加入候选。",
  apInUse: "当前使用",
  apPinned: "手动指定",
  apNeedsRelogin: "需重新登录",
  apOutOfCredit: "积分不足",
  apCooling: "暂时不可用",
  apBalanceUnknown: "余额未知",
  apTotal: "总积分",
  apDaily: "每日",
  apMonthly: "每月",
  apLongterm: "长期",
  apAtRisk: "临期",
  apTokenUnknown: "登录令牌信息未知",
  apTokenExpires: "登录令牌到期：{time}",
  apRefreshDue: "即将自动续期",
  apRefreshReady: "支持自动续期",
  apNoRefreshToken: "缺少 refresh token，无法自动续期",
  apLastRefresh: "上次续期：{time}",
  apLastError: "上次续期失败",
  apUseThis: "使用此账号",
  apRemove: "移除",
  apRemoveConfirm: "确认移除",
  apLoading: "正在读取账号列表…",
  apLoadFailed: "读取账号列表失败",
  apRetry: "重试",
  apUseOk: "已切换为手动指定该账号",
  apAutoOk: "已恢复自动选号",
  apRemoved: "账号已移除",
  apRefreshed: "已刷新余额并尝试续期",
  apKeepAliveOn: "已开启后台保活",
  apKeepAliveOff: "已关闭后台保活",
  apAddStartFailed: "发起登录失败",
  apNewAccount: "新账号",
  apAddOk: "已添加账号：{name}",
  apAddFailed: "添加账号失败",
  apAddTimeout: "等待授权超时，请重新点击添加账号",
  apNever: "从未",
  apExpired: "已过期",
  apRemainDH: "剩余 {d} 天 {h} 小时",
  apRemainHM: "剩余 {h} 小时 {m} 分",
  apRemainM: "剩余 {m} 分钟",`;

const EN_ANCHOR = '  tabAdvanced: "Advanced",';
const EN_ADD = `
  tabAccounts: "Accounts",
  apTitle: "Multi-account & auto selection",
  apSiteCn: "CN",
  apSiteIntl: "Global",
  apDesc: "Sign in to multiple QwenWork accounts; the plugin automatically picks the account whose credits are best to spend and keeps every login alive in the background.",
  apRefreshNow: "Refresh balances & renew now",
  apAddAccount: "Add account",
  apModeAuto: "Auto select",
  apModeManual: "Manual",
  apModeAutoDesc: "Prefers accounts with credits expiring within 72 hours, then the account with the largest balance; zero-balance accounts are skipped.",
  apModeManualDesc: "Pinned to the selected account; falls back to other usable accounts when it needs re-login.",
  apBackToAuto: "Back to auto",
  apKeepAliveOnTag: "Background keep-alive ON",
  apKeepAliveOffTag: "Background keep-alive OFF",
  apKeepAliveHint: "Checks every login token every {min} minutes and renews near-expiry tokens with the refresh token; last check: {time}",
  apKeepAliveOffHint: "Background renewal is off; the login may suddenly expire.",
  apKeepAliveDisable: "Disable",
  apKeepAliveEnable: "Enable",
  apLoginWaiting: "Authorization page opened — sign in to the QwenWork account you want to add in the new tab…",
  apReopenAuth: "Reopen authorization page",
  apEmpty: "No accounts yet. Click “Add account” to sign in to a QwenWork account.",
  apRuleNote: "Ranking rules (mirroring dsh-connect-workbuddy): usability > expiring credits first > earliest deadline > largest at-risk amount > largest total balance > freshest token > account id. A newly added account joins the pool automatically.",
  apInUse: "In use",
  apPinned: "Pinned",
  apNeedsRelogin: "Re-login required",
  apOutOfCredit: "Out of credits",
  apCooling: "Temporarily unavailable",
  apBalanceUnknown: "Balance unknown",
  apTotal: "Total",
  apDaily: "Daily",
  apMonthly: "Monthly",
  apLongterm: "Long-term",
  apAtRisk: "Expiring",
  apTokenUnknown: "Token info unavailable",
  apTokenExpires: "Login token expires: {time}",
  apRefreshDue: "Will renew soon",
  apRefreshReady: "Auto-renew supported",
  apNoRefreshToken: "No refresh token; cannot auto-renew",
  apLastRefresh: "Last renewed: {time}",
  apLastError: "Last renewal failed",
  apUseThis: "Use this account",
  apRemove: "Remove",
  apRemoveConfirm: "Confirm remove",
  apLoading: "Loading accounts…",
  apLoadFailed: "Failed to load accounts",
  apRetry: "Retry",
  apUseOk: "Pinned this account",
  apAutoOk: "Auto selection restored",
  apRemoved: "Account removed",
  apRefreshed: "Balances refreshed and renewal attempted",
  apKeepAliveOn: "Background keep-alive enabled",
  apKeepAliveOff: "Background keep-alive disabled",
  apAddStartFailed: "Failed to start sign-in",
  apNewAccount: "New account",
  apAddOk: "Account added: {name}",
  apAddFailed: "Failed to add account",
  apAddTimeout: "Timed out waiting for authorization; click Add account again",
  apNever: "Never",
  apExpired: "Expired",
  apRemainDH: "{d}d {h}h left",
  apRemainHM: "{h}h {m}m left",
  apRemainM: "{m}m left",`;

const TABS_ANCHOR = `        {
          id: "models",
          label: t("tabModels"),
          icon: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(ModelsTabIcon, {}),
          content: modelsContent
        },`;

const TABS_NEW = `        {
          id: "accounts",
          label: t("tabAccounts"),
          icon: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(AccountPoolTabIcon, {}),
          content: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(AccountPoolPanel, { t })
        },
${TABS_ANCHOR}`;

function replaceOnce(source, from, to, label) {
  const i = source.indexOf(from);
  if (i === -1) throw new Error(`多账号补丁失败：未找到锚点「${label}」`);
  if (source.indexOf(from, i + 1) !== -1) throw new Error(`多账号补丁失败：锚点「${label}」出现多次`);
  return source.slice(0, i) + to + source.slice(i + from.length);
}

export function patchClientForAccounts(bundleText) {
  if (bundleText.includes('tabAccounts:')) {
    return { text: bundleText, changed: false };
  }
  let out = bundleText;
  out = replaceOnce(out, ZH_ANCHOR, ZH_ANCHOR + ZH_ADD, 'zh tabAdvanced');
  out = replaceOnce(out, EN_ANCHOR, EN_ANCHOR + EN_ADD, 'en tabAdvanced');
  out = replaceOnce(out, TABS_ANCHOR, TABS_NEW, 'tabs models');
  return { text: out, changed: true };
}
