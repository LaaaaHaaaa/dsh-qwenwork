// ==== dsh-qwenwork: 任务中心标签页（注入到 client bundle 的工厂作用域）====
// 复用宿主 dsh-provider-ui 原语（SettingsRow / SettingsGroup / Button / Notice / Tag）。
// 数据来自宿主路由 /plugins/dsh-qwenwork/task-center（真实营销接口，凭据走已登录站点）。
function TaskCenterTabIcon({ size = 18 }) {
  const React = require("react");
  const h = React.createElement;
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
    },
    h("rect", { x: 4, y: 4, width: 16, height: 16, rx: 3 }),
    h("path", { d: "M8 9h8M8 13h5M8 17h3" }),
    h("path", { d: "M15.5 16.5l1.5 1.5 2.5-3" }),
  );
}

function TaskCenterPanel({ t }) {
  const React = require("react");
  const h = React.createElement;
  const BASE = "/plugins/dsh-qwenwork/task-center";
  const ACCOUNTS = "/plugins/dsh-qwenwork/accounts";

  const [state, setState] = React.useState({ phase: "loading", data: null, error: null });
  const [busy, setBusy] = React.useState("");
  const [note, setNote] = React.useState(null);
  // 每日完成进度（当前官方上限 3 个/天）：{ today, dailyLimit } 或 null（未知）
  const [progress, setProgress] = React.useState(null);
  // 按账号聚合的进展卡片数据（账号名/今日完成/积分/待完成/明细）
  const [accountProgress, setAccountProgress] = React.useState({ phase: "idle", rows: [], dailyLimit: 3, error: "" });
  const [expanded, setExpanded] = React.useState({});
  // 每日 9 点自动完成状态
  const [autoStatus, setAutoStatus] = React.useState(null);
  // 任务进度按账号独立：这里只做「看哪个账号」，不改自动选号结果。
  const [accounts, setAccounts] = React.useState([]);
  const [accountsLoaded, setAccountsLoaded] = React.useState(false);
  const [accountId, setAccountId] = React.useState("");
  const [accountError, setAccountError] = React.useState("");
  const requestRef = React.useRef(0);
  const accountRef = React.useRef("");
  accountRef.current = accountId;

  const load = React.useCallback(async (targetAccountId) => {
    const selected = targetAccountId === undefined ? accountRef.current : targetAccountId;
    const token = ++requestRef.current;
    setState((prev) => ({ ...prev, phase: prev.data ? prev.phase : "loading", error: null }));
    try {
      const query = selected ? "?accountId=" + encodeURIComponent(selected) : "";
      const res = await fetch(BASE + query, { credentials: "same-origin" });
      const data = await res.json().catch(() => null);
      if (!data || data.ok !== true) {
        throw new Error((data && (data.message || data.error)) || "request failed");
      }
      // 账号已切换：丢弃旧账号的响应，避免把别的账号的进度显示出来。
      if (token !== requestRef.current || (accountRef.current || "") !== (selected || "")) return;
      setState({ phase: "ready", data, error: null });
    } catch (e) {
      if (token !== requestRef.current || (accountRef.current || "") !== (selected || "")) return;
      setState({ phase: "error", data: null, error: String(e && e.message ? e.message : e) });
    }
  }, []);

  const loadAccounts = React.useCallback(async () => {
    try {
      const res = await fetch(ACCOUNTS + "?site=cn", { credentials: "same-origin" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((data && (data.message || data.error)) || "request failed");
      }
      setAccountError("");
      setAccountsLoaded(true);
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
    } catch (e) {
      setAccountError(String(e && e.message ? e.message : e));
    }
  }, []);

  React.useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  // 读取今日完成进度（每日上限 3 个）。失败时静默（不影响主列表）。
  const loadProgress = React.useCallback(async (targetAccountId) => {
    const selected = targetAccountId === undefined ? accountRef.current : targetAccountId;
    try {
      const query = selected ? "?accountId=" + encodeURIComponent(selected) : "";
      const res = await fetch(BASE + "/progress" + query, { credentials: "same-origin" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok !== true) return;
      if ((accountRef.current || "") !== (selected || "")) return;
      setProgress({ today: data.today, dailyLimit: data.dailyLimit || 3 });
    } catch {
      /* 忽略：进度提示是可选的 */
    }
  }, []);

  // 按账号聚合进展（含明细）。这是任务中心的主数据源。
  const loadAccountProgress = React.useCallback(async () => {
    setAccountProgress((prev) => ({ ...prev, phase: prev.rows && prev.rows.length ? prev.phase : "loading" }));
    try {
      const res = await fetch(BASE + "/accounts-progress?site=cn", { credentials: "same-origin" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((data && (data.message || data.error)) || "request failed");
      }
      setAccountProgress({
        phase: "ready",
        rows: Array.isArray(data.accounts) ? data.accounts : [],
        dailyLimit: data.dailyLimit || 3,
        error: "",
      });
    } catch (e) {
      setAccountProgress({ phase: "error", rows: [], dailyLimit: 3, error: String(e && e.message ? e.message : e) });
    }
  }, []);

  // 每日 9 点自动完成状态。
  const loadAutoStatus = React.useCallback(async () => {
    try {
      const res = await fetch(BASE + "/auto-status", { credentials: "same-origin" });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.ok === true) setAutoStatus(data);
    } catch {
      /* 忽略 */
    }
  }, []);

  React.useEffect(() => {
    // 首次进入读一次；之后账号切换由 switchAccount 显式触发，避免重复请求。
    void load(accountRef.current);
    void loadProgress(accountRef.current);
    void loadAccountProgress();
    void loadAutoStatus();
  }, [load, loadProgress, loadAccountProgress, loadAutoStatus]);

  const switchAccount = (nextId) => {
    const next = nextId || "";
    if (next === accountRef.current) return;
    setAccountId(next);
    accountRef.current = next;
    setNote(null);
    setProgress(null);
    void load(next);
    void loadProgress(next);
    // 账号列表可能已变化（新增/移除账号），切换时顺手重读一次保持下拉最新。
    void loadAccounts();
  };

  // 手动触发「立即完成一轮」（全账号），用于验证 / 补跑。
  const handleAutoRunNow = async () => {
    try {
      setBusy("auto-run");
      setNote(null);
      const res = await fetch(BASE + "/auto-run", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ site: "cn" }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((data && (data.message || data.error)) || "request failed");
      }
      setNote({ kind: "success", text: t("tcAutoRan").replace("{n}", String(data.totalCompleted || 0)) });
      await loadAccountProgress();
      await load(accountRef.current);
      void loadAutoStatus();
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
    } finally {
      setBusy("");
    }
  };

  // 所选账号被移除后回到自动选号，避免一直请求一个不存在的账号。
  React.useEffect(() => {
    // 账号列表已读取（哪怕变空）且所选账号不在其中：回退到自动选号。
    if (accountId !== "" && accountsLoaded && !accounts.some((a) => a && a.id === accountId)) {
      switchAccount("");
    }
  }, [accounts, accountId, accountsLoaded]);

  const site = "cn";

  const post = async (path, body, busyKey) => {
    setBusy(busyKey);
    setNote(null);
    try {
      const res = await fetch(BASE + path, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ site, ...(accountRef.current ? { accountId: accountRef.current } : {}), ...(body || {}) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok !== true) {
        throw new Error((data && (data.message || data.error)) || "request failed");
      }
      return data;
    } finally {
      setBusy("");
    }
  };

  // 打开客户端内置「任务中心」页（抽奖在这里进行）。走官方深链唤起客户端。
  const openClientTaskCenter = () => {
    // 官方深链：qwenwork-task-center-internal://client/action/open_task_center
    window.location.href = "qwenwork-task-center-internal://client/action/open_task_center";
    // 浏览器可能拦下自定义协议：给出提示，引导用户到客户端里操作。
    setNote({ kind: "info", text: t("tcPromoClientHint") });
  };

  // 置顶广告位：千问办公 × 古茗「抽咖啡」活动提示 +「去客户端抽奖」。
  const promoBanner = () =>
    h(
      "div",
      {
        style: {
          display: "grid",
          gap: "6px",
          padding: "12px 16px",
          borderRadius: "12px",
          border: "1px solid var(--dsw-alias-border-l1)",
          background: "var(--dsw-alias-bg-layer-1)",
        },
      },
      h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", justifyContent: "space-between" } },
        h(
          "div",
          { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" } },
          h("span", { style: { fontSize: "13px", fontWeight: 700, color: "var(--dsw-alias-label-primary)" } }, t("tcPromoTitle")),
          h(Tag, { tone: "warn" }, t("tcPromoTime")),
        ),
        h(
          Button,
          { size: "sm", variant: "primary", onClick: openClientTaskCenter },
          t("tcPromoDrawClient"),
        ),
      ),
      h(
        "span",
        { style: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)", lineHeight: 1.5 } },
        t("tcPromoBody"),
      ),
    );

  if (state.phase === "loading") {
    return h(
      "div",
      { style: { display: "grid", gap: "12px", padding: "4px 0" } },
      promoBanner(),
      h("p", { style: { margin: 0, fontSize: "13px", color: "var(--dsw-alias-label-secondary)" } }, t("tcLoading")),
      h("div", { style: { height: "64px", borderRadius: "8px", background: "var(--dsw-alias-bg-layer-2)", opacity: 0.6 } }),
      h("div", { style: { height: "64px", borderRadius: "8px", background: "var(--dsw-alias-bg-layer-2)", opacity: 0.4 } }),
    );
  }

  if (state.phase === "error") {
    return h(
      "div",
      { style: { display: "grid", gap: "12px", padding: "4px 0" } },
      promoBanner(),
      h(Notice, { kind: "error" }, t("tcLoadFailed") + "：" + (state.error || "")),
      h(
        "div",
        null,
        h(Button, { size: "sm", variant: "subtle", onClick: () => void load(accountRef.current) }, t("tcRetry")),
      ),
    );
  }

  const data = state.data || {};
  const campaign = data.campaign || {};
  const tasks = Array.isArray(data.tasks) ? data.tasks : [];
  const summary = data.summary || {};
  const total = summary.total || tasks.length;

  // 单个账号的进展卡片：账号名 + 今日已完成 / 获得积分 / 待完成 + 进度条；可展开看明细。
  const accountProgressCard = (row) => {
    const key = row.accountId || "__auto__";
    const isOpen = expanded[key] === true;
    const limit = row.dailyLimit || accountProgress.dailyLimit || 3;
    const today = row.today || 0;
    const pending = row.pending || 0;
    const doneInTotal = (row.completed || 0) + pending > 0 ? row.completed || 0 : 0;
    const totalKnown = (row.completed || 0) + pending;
    const pct = totalKnown > 0 ? Math.round(((row.completed || 0) / totalKnown) * 100) : 0;
    const atLimit = today >= limit;
    const todayTasks = Array.isArray(row.todayTasks) ? row.todayTasks : [];

    const stat = (label, value, tone) =>
      h(
        "div",
        { style: { display: "grid", gap: "1px", minWidth: "64px" } },
        h("span", { style: { fontSize: "11px", color: "var(--dsw-alias-label-secondary)" } }, label),
        h("span", { style: { fontSize: "16px", fontWeight: 700, color: tone || "var(--dsw-alias-label-primary)", fontVariantNumeric: "tabular-nums" } }, String(value)),
      );

    return h(
      "div",
      {
        key,
        style: {
          display: "grid",
          gap: "8px",
          padding: "12px 14px",
          borderRadius: "10px",
          border: "1px solid var(--dsw-alias-border-l1)",
          background: "var(--dsw-alias-bg-layer-1)",
        },
      },
      // 头部：账号名 + 展开/收起
      h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", justifyContent: "space-between" } },
        h(
          "div",
          { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", minWidth: 0 } },
          h("span", { style: { fontSize: "14px", fontWeight: 700, color: "var(--dsw-alias-label-primary)", overflow: "hidden", textOverflow: "ellipsis" } }, row.name || key),
          atLimit
            ? h(Tag, { tone: "warn" }, t("tcDailyHint"))
            : null,
          row.error ? h(Tag, { tone: "warn" }, t("tcAccountErrorShort")) : null,
        ),
        h(
          "button",
          {
            type: "button",
            "aria-expanded": isOpen ? "true" : "false",
            onClick: () => setExpanded((prev) => ({ ...prev, [key]: !prev[key] })),
            style: {
              background: "none", border: "none", padding: "2px 4px", cursor: "pointer",
              fontSize: "12px", color: "var(--dsw-alias-brand-primary)",
            },
          },
          isOpen ? t("tcCollapse") : t("tcExpand") + " (" + String(todayTasks.length) + ")",
        ),
      ),
      // 指标行
      h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", gap: "18px", alignItems: "flex-end" } },
        stat(t("tcTodayDone"), today, atLimit ? "var(--dsw-alias-label-warning,#b2813e)" : undefined),
        stat(t("tcPointsGained"), row.todayPoints || 0),
        stat(t("tcPendingCount"), pending),
        h(
          "div",
          { style: { display: "grid", gap: "3px", flex: "1 1 160px", minWidth: "160px" } },
          h("span", { style: { fontSize: "11px", color: "var(--dsw-alias-label-secondary)" } },
            t("tcOverall").replace("{done}", String(row.completed || 0)).replace("{total}", String(totalKnown))),
          h(
            "div",
            { role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct,
              style: { height: "6px", borderRadius: "999px", background: "var(--dsw-alias-bg-layer-2)", overflow: "hidden" } },
            h("div", { style: { width: pct + "%", height: "100%", background: "var(--dsw-alias-brand-primary)", transition: "width 200ms ease" } }),
          ),
        ),
      ),
      // 明细（可展开）
      isOpen
        ? h(
            "div",
            { style: { display: "grid", gap: "6px", borderTop: "0.5px solid var(--dsw-alias-border-l1)", paddingTop: "8px" } },
            todayTasks.length === 0
              ? h("span", { style: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)" } }, t("tcNoTodayDone"))
              : h(
                  "div",
                  { style: { display: "grid", gap: "4px" } },
                  todayTasks.map((task, i) =>
                    h(
                      "div",
                      { key: "d" + i, style: { display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", justifyContent: "space-between", fontSize: "12px" } },
                      h("span", { style: { color: "var(--dsw-alias-label-primary)", minWidth: 0 } }, task.name),
                      h(
                        "span",
                        { style: { display: "flex", gap: "6px", alignItems: "center", flex: "none" } },
                        task.points > 0 ? h(Tag, { tone: "success" }, "+" + String(task.points) + " " + t("tcPoints")) : null,
                        task.lotteryChances > 0 ? h(Tag, { tone: "info" }, t("tcLottery") + "×" + String(task.lotteryChances)) : null,
                        task.coupons > 0 ? h(Tag, { tone: "info" }, t("tcCoupon") + "×" + String(task.coupons)) : null,
                      ),
                    ),
                  ),
                ),
          )
        : null,
    );
  };

  // 账号进展区：顶部「每日 9 点自动完成」状态条 + 各账号卡片。
  // 载入中显示与真实卡片同构的骨架屏，避免账号区块先空白再跳变。
  const skeletonLine = (w, h2) =>
    h("div", {
      style: {
        width: w,
        height: h2 || "10px",
        borderRadius: "6px",
        background: "var(--dsw-alias-bg-layer-2)",
      },
    });

  const accountCardSkeleton = (i) =>
    h(
      "div",
      {
        key: "sk" + i,
        style: {
          display: "grid",
          gap: "10px",
          padding: "12px 14px",
          borderRadius: "10px",
          border: "1px solid var(--dsw-alias-border-l1)",
          background: "var(--dsw-alias-bg-layer-1)",
        },
      },
      h(
        "div",
        { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" } },
        h("div", { style: { display: "flex", alignItems: "center", gap: "8px", minWidth: 0 } },
          skeletonLine("96px", "14px"), skeletonLine("58px", "14px")),
        skeletonLine("72px", "10px"),
      ),
      h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", gap: "26px", alignItems: "flex-end" } },
        ...[0, 1, 2].map((k) =>
          h("div", { key: k, style: { display: "grid", gap: "6px", minWidth: "64px" } },
            skeletonLine("44px", "9px"), skeletonLine("30px", "16px")),
        ),
        h("div", { style: { display: "grid", gap: "6px", flex: "1 1 160px", minWidth: "160px" } },
          skeletonLine("90px", "9px"),
          h("div", { style: { height: "6px", borderRadius: "999px", background: "var(--dsw-alias-bg-layer-2)", overflow: "hidden" } })),
      ),
    );

  const accountProgressSkeleton = () =>
    h(
      "div",
      { "aria-busy": "true", "aria-label": t("tcAccountProgressLoading"), style: { display: "grid", gap: "8px" } },
      h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", justifyContent: "space-between" } },
        h("div", { style: { display: "flex", alignItems: "center", gap: "8px" } },
          skeletonLine("112px", "14px"), skeletonLine("96px", "12px")),
        h("div", { style: { display: "flex", alignItems: "center", gap: "8px" } },
          skeletonLine("64px", "26px"), skeletonLine("48px", "26px")),
      ),
      accountCardSkeleton(0),
      accountCardSkeleton(1),
    );

  const accountProgressSection = () => {
    if (accountProgress.phase === "loading" && accountProgress.rows.length === 0) {
      return accountProgressSkeleton();
    }
    if (accountProgress.phase === "error") {
      return h(Notice, { kind: "warn" }, t("tcAccountProgressFailed") + "：" + (accountProgress.error || ""));
    }
    const autoLast = autoStatus && autoStatus.lastResult
      ? (autoStatus.lastResult.totalCompleted != null
          ? t("tcAutoLast").replace("{n}", String(autoStatus.lastResult.totalCompleted))
          : null)
      : null;
    return h(
      "div",
      { style: { display: "grid", gap: "8px" } },
      h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", justifyContent: "space-between" } },
        h(
          "div",
          { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" } },
          h(Tag, { tone: "info" }, t("tcAutoBadge")),
          autoLast ? h("span", { style: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)" } }, autoLast) : null,
        ),
        h(
          "div",
          { style: { display: "flex", gap: "8px", alignItems: "center" } },
          h(Button, { size: "sm", variant: "subtle", loading: busy === "auto-run", disabled: busy !== "", onClick: () => void handleAutoRunNow() }, t("tcAutoRunNow")),
          h(Button, { size: "sm", variant: "ghost", disabled: busy !== "", onClick: () => { void load(accountRef.current); void loadAccountProgress(); void loadAutoStatus(); } }, t("tcRefresh")),
        ),
      ),
      accountProgress.rows.map((row) => accountProgressCard(row)),
    );
  };

  return h(
    "div",
    { style: { display: "grid", gap: "16px" } },

    // 置顶活动广告位
    promoBanner(),

    // 按账号展示任务完成情况（账号名/今日完成/积分/待完成/进度条，可展开明细）
    accountProgressSection(),

    note ? h(Notice, { kind: note.kind }, note.text) : null,

    h("p", { style: { margin: 0, fontSize: "12px", color: "var(--dsw-alias-label-secondary)", lineHeight: 1.5 } }, t("tcNote")),
  );
}
