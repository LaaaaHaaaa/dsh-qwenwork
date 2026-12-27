/**
 * 在派生后的 client.js 上合并「账号与额度」标签页：
 *  1. 用账号池页面替换原来只展示原插件当前账号的 account 标签，额度也在这个页面展示
 *  2. 在 zh/en 词典中补充账号、额度与其它登录方式文案
 *  3. 修复共用主按钮的悬浮 / 按下态：覆盖通用 hover 的背景，保留主按钮的文字对比度
 * 幂等：已打补丁的部分跳过。
 */

const ZH_ANCHOR = '  tabAdvanced: "\\u9AD8\\u7EA7\\u8BBE\\u7F6E",';
const ZH_ADD = `
  tabAccounts: "账号与额度",
  apTitle: "账号与自动选号",
  apSiteCn: "国内版",
  apSiteIntl: "国际版",
  apDesc: "登录并管理多个千问办公账号，查看当前账号额度和每个账号的余额；按积分情况自动选号，并在后台自动续期保活登录令牌。",
  apQuotaHeading: "账号池总额度",
  apPoolAccounts: "共 {n} 个账号",
  apPoolEmpty: "账号池为空，添加账号后这里显示总额度。",
  apPoolUnavailable: "暂无法读取账号余额",
  apPoolNoCredit: "所有账号余额不足；请充值或添加可用账号后再发起请求。",
  apPoolUsable: "{usable}/{total} 个账号余额正常",
  apQuotaWait: "正在读取当前账号额度…",
  apQuotaEmpty: "暂无可用账号。添加账号后，这里会显示当前使用的账号额度。",
  apQuotaUnavailable: "暂时无法读取当前账号额度",
  apQuotaRetry: "重新读取额度",
  apQuotaReset: "下次重置：{time}",
  apQuotaSite: "使用页面右上角的站点切换查看不同站点；{site} 分开管理。",
  apCreditsUnit: "积分",
  apPercentRemaining: "剩余 {percent}%",
  apAtRiskHint: "其中 {amount} 积分为临期积分，将优先使用。",
  apAccountsCount: "已保存账号（{n}）",
  apMoreOptions: "更多登录与身份设置",
  apMoreOptionsHint: "PAT 登录、下载桌面客户端，或切换当前账号的多重身份。",
  apMoreOptionsHide: "收起更多设置",
  apPatHeading: "使用 PAT 登录",
  apPatHint: "为当前站点添加一个用个人访问令牌登录的账号。",
  apPatPlaceholder: "输入 Personal Access Token（PAT）",
  apPatSubmit: "用 PAT 添加账号",
  apPatBusy: "正在验证…",
  apPatFailed: "PAT 登录失败",
  apPatOk: "已通过 PAT 添加账号",
  apDownloadClient: "下载千问办公客户端",
  apDownloadHint: "尚未安装桌面客户端？先下载安装，再回来添加账号。",
  apDownloadAction: "前往下载页",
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
  tabAccounts: "Accounts & quota",
  apTitle: "Accounts & auto selection",
  apSiteCn: "CN",
  apSiteIntl: "Global",
  apDesc: "Sign in and manage multiple QwenWork accounts. View the current quota and every account balance; auto selection picks the account whose credits are best to spend and keeps every login alive.",
  apQuotaHeading: "Total pool quota",
  apPoolAccounts: "{n} account(s)",
  apPoolEmpty: "Account pool is empty; add an account to see the total quota.",
  apPoolUnavailable: "Unable to read account balances",
  apPoolNoCredit: "All accounts are out of credits. Top up or add another account before making requests.",
  apPoolUsable: "{usable}/{total} accounts healthy",
  apQuotaWait: "Loading the current account quota…",
  apQuotaEmpty: "No available account. Add an account to see its quota here.",
  apQuotaUnavailable: "Unable to load the current account quota",
  apQuotaRetry: "Reload quota",
  apQuotaReset: "Next reset: {time}",
  apQuotaSite: "Use the site switcher at the top right of the page; {site} are managed separately.",
  apCreditsUnit: "credits",
  apPercentRemaining: "{percent}% remaining",
  apAtRiskHint: "{amount} credits are expiring soon and will be used first.",
  apAccountsCount: "Saved accounts ({n})",
  apMoreOptions: "More sign-in & identity settings",
  apMoreOptionsHint: "Sign in with a PAT, download the desktop client, or switch identities for the current account.",
  apMoreOptionsHide: "Hide more settings",
  apPatHeading: "Sign in with a PAT",
  apPatHint: "Add an account for this site using a Personal Access Token.",
  apPatPlaceholder: "Enter a Personal Access Token (PAT)",
  apPatSubmit: "Add account with PAT",
  apPatBusy: "Verifying…",
  apPatFailed: "PAT sign-in failed",
  apPatOk: "Account added with a PAT",
  apDownloadClient: "Download QwenWork desktop",
  apDownloadHint: "No desktop client yet? Install it first, then come back to add an account.",
  apDownloadAction: "Go to download",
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

const LEGACY_ACCOUNT_TAB = `        {
          id: "account",
          label: t("tabAccount"),
          icon: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(AccountTabIcon, {}),
          content: accountContent
        },
`;

const ACCOUNTS_TAB = `        {
          id: "accounts",
          label: t("tabAccounts"),
          icon: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(AccountPoolTabIcon, {}),
          content: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(AccountPoolPanel, {
            t,
            siteId: activeSite,
            runtimeState: state,
            onRefreshRuntime: refreshStatus
          })
        },
`;

const TABS_ANCHOR = `        {
          id: "models",
          label: t("tabModels"),
          icon: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(ModelsTabIcon, {}),
          content: modelsContent
        },`;

// 只在插件自己的按钮上修：通用 hover 的背景优先级高于主按钮默认态，会把白字
// 放在近白底上看不清。显式恢复主按钮的 accent/on-accent，并同时覆盖按下态。
const PRIMARY_HOVER_ANCHOR = `  .dp2-button[data-variant="primary"]:hover:not(:disabled) {
    filter: brightness(1.06);
  }`;
const PRIMARY_HOVER_FIXED = `  .dp2-button[data-variant="primary"]:hover:not(:disabled) {
    background: var(--dpui-accent);
    border-color: transparent;
    color: var(--dpui-on-accent);
    filter: brightness(1.06);
  }

  .dp2-button[data-variant="primary"]:active:not(:disabled) {
    background: var(--dpui-accent);
    border-color: transparent;
    color: var(--dpui-on-accent);
    filter: brightness(0.94);
  }`;

export function patchPrimaryButtonStyles(bundleText) {
  if (bundleText.includes('.dp2-button[data-variant="primary"]:active:not(:disabled)')) {
    return bundleText;
  }
  return replaceOnce(bundleText, PRIMARY_HOVER_ANCHOR, PRIMARY_HOVER_FIXED, 'primary hover');
}

function replaceOnce(source, from, to, label) {
  const i = source.indexOf(from);
  if (i === -1) throw new Error(`多账号补丁失败：未找到锚点「${label}」`);
  if (source.indexOf(from, i + 1) !== -1) throw new Error(`多账号补丁失败：锚点「${label}」出现多次`);
  return source.slice(0, i) + to + source.slice(i + from.length);
}

export function patchClientForAccounts(bundleText) {
  if (bundleText.includes('tabAccounts:')) {
    let current = bundleText;
    if (!current.includes('tabAccounts: "账号与额度",')) {
      current = current.replace('tabAccounts: "多账号",', 'tabAccounts: "账号与额度",')
        .replace('tabAccounts: "Accounts",', 'tabAccounts: "Accounts & quota",');
    }
    const fixed = patchPrimaryButtonStyles(current);
    return { text: fixed, changed: fixed !== bundleText };
  }
  let out = bundleText.replace('  tabAccount: "\\u8D26\\u53F7\\u4E0E\\u989D\\u5EA6",', '')
    .replace('  tabAccount: "Account & Quota",', '');
  out = patchPrimaryButtonStyles(out);
  out = replaceOnce(out, ZH_ANCHOR, ZH_ANCHOR + ZH_ADD, 'zh tabAdvanced');
  out = replaceOnce(out, EN_ANCHOR, EN_ANCHOR + EN_ADD, 'en tabAdvanced');
  out = replaceOnce(out, LEGACY_ACCOUNT_TAB, ACCOUNTS_TAB, 'legacy account tab');
  // 只保留账号池的主渲染入口，避免旧账号区仍在首屏被加载（其重复的登录按钮
  // 以及一次性凭证状态不应再出现在模型页也在用的 SitePanel 里）。
  if (out.includes('const accountContent = ')) {
    const start = out.indexOf('  const accountContent = ');
    const end = out.indexOf('  const modelsContent = ', start);
    if (start >= 0 && end > start) out = out.slice(0, start) + out.slice(end);
  }
  // 账号页已是唯一的登录入口；仅保留旧页面用来托管模型的默认字段。
  out = out.replace('const [tab, setTab] = (0, import_react15.useState)("account");', 'const [tab, setTab] = (0, import_react15.useState)("accounts");');
  // 去掉不再使用的旧页签图标。模型等其它页仍用原来的 tab id 和内容。
  out = out.replace(/function AccountTabIcon\(\) \{[\s\S]*?(?=function ModelsTabIcon\(\) \{)/, '');
  out = out.replace(/\}\s*\n\s*var name = "dsh-qwenwork";/, '}\nvar name = "dsh-qwenwork";');
  return { text: out, changed: out !== bundleText };
}
