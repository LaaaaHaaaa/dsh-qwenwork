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
  const [filter, setFilter] = React.useState("all");
  const [autoSend, setAutoSend] = React.useState(true);
  const [claimedIds, setClaimedIds] = React.useState({});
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

  React.useEffect(() => {
    // 首次进入读一次；之后账号切换由 switchAccount 显式触发，避免重复请求。
    void load(accountRef.current);
  }, [load]);

  const switchAccount = (nextId) => {
    const next = nextId || "";
    if (next === accountRef.current) return;
    setAccountId(next);
    accountRef.current = next;
    setNote(null);
    setClaimedIds({});
    void load(next);
    // 账号列表可能已变化（新增/移除账号），切换时顺手重读一次保持下拉最新。
    void loadAccounts();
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

  const handleStart = async (task) => {
    try {
      const result = await post("/pending", { taskId: task.id }, "start:" + task.id);
      if (result.soldOut === true) {
        setNote({ kind: "warn", text: t("tcSoldOut") });
        return;
      }
      const urls = task.launch || {};
      if (urls.web) window.open(urls.web, "_blank", "noopener,noreferrer");
      setNote({ kind: "success", text: t("tcOpened") });
      await load(accountRef.current);
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
    }
  };

  const handleLaunchInClient = async (task) => {
    try {
      const data = await post("/launch", { taskId: task.id, autoSend }, "launch:" + task.id);
      if (data && data.launched === true) {
        setNote({ kind: "success", text: autoSend ? t("tcLaunchedAuto") : t("tcLaunched") });
      } else if (data && data.reason === "client-not-installed") {
        // 未检测到千问办公客户端：跳转到下载页
        const downloadUrl = data.downloadUrl || "https://qwenwork.cn/download?utm_source=rentuibang&utm_content=banner4560";
        window.open(downloadUrl, "_blank", "noopener,noreferrer");
        setNote({ kind: "warn", text: t("tcNoClient") });
      } else {
        // 未唤起成功：退化为打开网页任务页
        const urls = task.launch || {};
        if (platformOf(task).web && urls.web) window.open(urls.web, "_blank", "noopener,noreferrer");
        setNote({ kind: "warn", text: t("tcLaunchFallback") });
      }
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
    }
  };

  const handleClaim = async (task) => {
    try {
      await post("/claim", { taskId: task.id }, "claim:" + task.id);
      setClaimedIds((prev) => ({ ...prev, [task.id]: true }));
      setNote({ kind: "success", text: t("tcClaimed") });
      await load(accountRef.current);
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
    }
  };

  const handleClaimAll = async () => {
    try {
      const data = await post("/claim-all", {}, "claim-all");
      const next = {};
      for (const r of Array.isArray(data.results) ? data.results : []) {
        if (r && r.ok === true && typeof r.taskId === "string") next[r.taskId] = true;
      }
      setClaimedIds((prev) => ({ ...prev, ...next }));
      setNote({ kind: "success", text: t("tcClaimedAll").replace("{n}", String(data.claimed || 0)) });
      await load(accountRef.current);
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
    }
  };

  const handleDraw = (task) => {
    const url = task.lotteryUrl;
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
    setNote({ kind: "success", text: t("tcDrawOpened") });
  };

  const handleShare = (task) => {
    const url = task.shareUrl || (task.launch && task.launch.web);
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  // 对齐官方 H5：allowed_platforms 为空/缺省=全平台可用；否则只允许列出的平台。
  const platformOf = (task) => {
    const list = Array.isArray(task.platform) ? task.platform : [];
    if (list.length === 0) return { web: true, desktop: true };
    return { web: list.includes("web"), desktop: list.includes("desktop") };
  };

  const isClaimed = (task) => task.claimed === true || task.action === "claimed" || claimedIds[task.id] === true;

  const actionOf = (task) => {
    if (isClaimed(task)) return "claimed";
    if (typeof task.action === "string" && task.action !== "") return task.action;
    // 兼容旧宿主返回（无 action 字段）：已完成任务不再默认呈现可领取。
    if (task.state === "completed") return "completed";
    if (task.state === "available") return "start";
    if (task.state === "sold_out") return "soldOut";
    return "unavailable";
  };

  // 置顶广告位：千问办公 × 古茗「抽咖啡」活动提示（纯展示，不带按钮/跳转）。
  const promoBanner = () =>
    h(
      "div",
      {
        style: {
          display: "grid",
          gap: "4px",
          padding: "12px 16px",
          borderRadius: "12px",
          border: "1px solid var(--dsw-alias-border-l1)",
          background: "var(--dsw-alias-bg-layer-1)",
        },
      },
      h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" } },
        h("span", { style: { fontSize: "13px", fontWeight: 700, color: "var(--dsw-alias-label-primary)" } }, t("tcPromoTitle")),
        h(Tag, { tone: "warn" }, t("tcPromoTime")),
      ),
      h(
        "span",
        { style: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)", lineHeight: 1.5 } },
        t("tcPromoBody"),
      ),
    );

  const accountLabel = (account) => {
    const base = account.name || account.username || account.email || account.id;
    const marks = [];
    if (account.reauthRequired === true || account.excludedBy === "credential-rejected") {
      marks.push(t("tcAccountRelogin"));
    } else if (account.selected === true) {
      marks.push(t("tcAccountCurrent"));
    }
    return marks.length > 0 ? base + "（" + marks.join(" · ") + "）" : base;
  };

  // 账号下拉：多账号时才出现；切换只改变「看哪个账号」，不改自动选号结果。
  const accountSelector = () => {
    if (accountError) {
      return h(Notice, { kind: "warn" }, t("tcAccountLoadFailed") + "：" + accountError);
    }
    // 已固定到某个账号时始终保留下拉（即使账号只剩一个或被清空），否则出错后无路可退。
    if (accounts.length < 2 && accountId === "") return null;
    return h(
      "div",
      { style: { display: "grid", gap: "6px" } },
      h(
        "label",
        {
          style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", fontSize: "12px", color: "var(--dsw-alias-label-secondary)" },
        },
        h("span", null, t("tcAccount")),
        h(
          "select",
          {
            className: "dp2-select",
            value: accountId,
            disabled: busy !== "",
            "aria-label": t("tcAccount"),
            style: { flex: "1 1 220px", minWidth: 0 },
            onChange: (e) => switchAccount(e.target.value),
          },
          h("option", { key: "__auto__", value: "" }, t("tcAccountAuto")),
          accounts.map((account) => h("option", { key: account.id, value: account.id }, accountLabel(account))),
        ),
      ),
      h("span", { style: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)" } }, t("tcAccountHint")),
    );
  };

  // 当前展示的进度属于哪个账号：自动选号时也要说清楚，避免看错账号。
  const currentAccount = () => {
    const account = state.data && state.data.account;
    const name = account && (account.name || account.id);
    if (!name) return null;
    return h(
      "span",
      { style: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)" } },
      t("tcAccountShowing").replace("{name}", String(name)),
    );
  };

  if (state.phase === "loading") {
    return h(
      "div",
      { style: { display: "grid", gap: "12px", padding: "4px 0" } },
      promoBanner(),
      accountSelector(),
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
      accountSelector(),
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

  const filtered = tasks.filter((task) => {
    const action = actionOf(task);
    if (filter === "available") return action === "start" || action === "share" || action === "claim";
    if (filter === "completed") return action === "completed" || action === "goDraw" || action === "claimed";
    return true;
  });

  const todoCount = tasks.filter((task) => {
    const action = actionOf(task);
    return action === "start" || action === "share" || action === "claim";
  }).length;
  const claimableCount = tasks.filter((task) => actionOf(task) === "claim").length;
  const doneCount = tasks.filter((task) => {
    const action = actionOf(task);
    return action === "completed" || action === "goDraw" || action === "claimed";
  }).length;
  const hasClientLaunch = tasks.some((task) => {
    const action = actionOf(task);
    const plat = platformOf(task);
    return action === "start" && !plat.web && plat.desktop;
  });
  const done = doneCount;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  const rewardChips = (task) =>
    (task.benefits || []).map((b, i) => {
      const text =
        b.type === "POINTS"
          ? String(b.quantity) + " " + t("tcPoints")
          : b.type === "LOTTERY_CHANCE"
            ? t("tcLottery") + "×" + String(b.quantity)
            : b.name || b.type;
      return h(Tag, { key: "b" + i, tone: b.type === "POINTS" ? "success" : "info" }, text);
    });

  const statusTag = (task) => {
    const action = actionOf(task);
    if (action === "completed" || action === "goDraw" || action === "claimed") {
      return h(Tag, { tone: "success" }, t("tcCompleted"));
    }
    if (action === "claim") return h(Tag, { tone: "info" }, t("tcClaimable"));
    if (action === "start" || action === "share") return h(Tag, { tone: "info" }, t("tcTodo"));
    if (action === "started") return h(Tag, { tone: "info" }, t("tcStarted"));
    if (action === "soldOut") return h(Tag, { tone: "warn" }, t("tcSoldOut"));
    return h(Tag, { tone: "default" }, t("tcUnavailable"));
  };

  const platformTag = (task) => {
    const plat = platformOf(task);
    if (!plat.web && plat.desktop) return h(Tag, { tone: "default" }, t("tcDesktopOnly"));
    if (plat.web && !plat.desktop) return h(Tag, { tone: "default" }, t("tcWebOnly"));
    return null;
  };

  const actionButton = (task) => {
    const action = actionOf(task);
    const plat = platformOf(task);

    if (action === "goDraw") {
      return h(
        Button,
        {
          size: "sm",
          variant: "primary",
          disabled: busy !== "" || !task.lotteryUrl,
          onClick: () => handleDraw(task),
        },
        t("tcGoDraw"),
      );
    }

    if (action === "claim") {
      return h(
        Button,
        {
          size: "sm",
          variant: "primary",
          loading: busy === "claim:" + task.id,
          disabled: busy !== "",
          onClick: () => void handleClaim(task),
        },
        busy === "claim:" + task.id ? t("tcClaimBusy") : t("tcClaim"),
      );
    }

    if (action === "claimed") {
      return h(Button, { size: "sm", variant: "subtle", disabled: true }, t("tcClaimedTag"));
    }

    if (action === "share") {
      return h(
        Button,
        {
          size: "sm",
          variant: "primary",
          disabled: busy !== "",
          onClick: () => handleShare(task),
        },
        t("tcShare"),
      );
    }

    if (action === "start") {
      const buttons = [];
      if (plat.web) {
        buttons.push(
          h(
            Button,
            {
              size: "sm",
              variant: "primary",
              loading: busy === "start:" + task.id,
              disabled: busy !== "",
              onClick: () => void handleStart(task),
            },
            busy === "start:" + task.id ? t("tcGoBusy") : t("tcWebStart"),
          ),
        );
      } else if (plat.desktop) {
        // 浏览器可直接发起的任务只给「在浏览器发起」，不再并列客户端入口；
        // 仅客户端（allowed_platforms 不含 web）的任务才显示「在客户端发起」。
        buttons.push(
          h(
            Button,
            {
              size: "sm",
              variant: "primary",
              loading: busy === "launch:" + task.id,
              disabled: busy !== "",
              onClick: () => void handleLaunchInClient(task),
            },
            busy === "launch:" + task.id ? t("tcLaunching") : t("tcLaunch"),
          ),
        );
      }
      if (buttons.length === 0) return null;
      return h(
        "div",
        { style: { display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" } },
        buttons,
      );
    }

    if (action === "external") {
      return h(Button, { size: "sm", variant: "subtle", disabled: true }, t("tcExternal"));
    }

    if (action === "started") {
      return h(Button, { size: "sm", variant: "subtle", disabled: true }, t("tcStarted"));
    }

    return null;
  };

  const filterButton = (id, label) =>
    h(
      Button,
      {
        key: id,
        size: "sm",
        variant: filter === id ? "primary" : "ghost",
        onClick: () => setFilter(id),
      },
      label,
    );

  const taskRow = (task) =>
    h(
      "div",
      {
        key: task.id,
        style: {
          display: "grid",
          gridTemplateColumns: "1fr auto",
          gap: "12px",
          alignItems: "center",
          padding: "12px 14px",
          borderRadius: "10px",
          border: "1px solid var(--dsw-alias-border-l1)",
          background: "var(--dsw-alias-bg-layer-1)",
        },
      },
      h(
        "div",
        { style: { display: "grid", gap: "4px", minWidth: 0 } },
        h(
          "div",
          { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" } },
          h("span", { style: { fontSize: "14px", fontWeight: 600, color: "var(--dsw-alias-label-primary)" } }, task.name),
          statusTag(task),
          platformTag(task),
        ),
        task.description
          ? h("span", { style: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)" } }, task.description)
          : null,
        h("div", { style: { display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "2px" } }, rewardChips(task)),
      ),
      h("div", { style: { display: "flex", alignItems: "center", gap: "8px" } }, actionButton(task)),
    );

  return h(
    "div",
    { style: { display: "grid", gap: "16px" } },

    // 置顶活动广告位
    promoBanner(),

    // 账号选择（多账号时）
    accountSelector(),

    // 顶部：活动信息 + 进度
    h(
      "div",
      {
        style: {
          display: "grid",
          gap: "10px",
          padding: "14px 16px",
          borderRadius: "12px",
          border: "1px solid var(--dsw-alias-border-l1)",
          background: "var(--dsw-alias-bg-layer-1)",
        },
      },
      h(
        "div",
        { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" } },
      h(
        "div",
        { style: { display: "grid", gap: "2px" } },
        h("span", { style: { fontSize: "15px", fontWeight: 700, color: "var(--dsw-alias-label-primary)" } }, campaign.name || t("tabTaskCenter")),
        currentAccount(),
        campaign.description
            ? h("span", { style: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)" } }, campaign.description)
            : null,
        ),
        h(
          "div",
          { style: { display: "flex", gap: "8px", alignItems: "center" } },
          claimableCount > 0
            ? h(
                Button,
                { size: "sm", variant: "subtle", loading: busy === "claim-all", disabled: busy !== "", onClick: () => void handleClaimAll() },
                t("tcClaimAll") + " (" + String(claimableCount) + ")",
              )
            : null,
          h(Button, { size: "sm", variant: "ghost", disabled: busy !== "", onClick: () => void load() }, t("tcRefresh")),
        ),
      ),
      h(
        "div",
        { style: { display: "grid", gap: "4px" } },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", fontSize: "12px", color: "var(--dsw-alias-label-secondary)" } },
          h("span", null, t("tcProgress").replace("{done}", String(done)).replace("{total}", String(total))),
          h("span", null, String(pct) + "%"),
        ),
        h(
          "div",
          { style: { height: "6px", borderRadius: "999px", background: "var(--dsw-alias-bg-layer-2)", overflow: "hidden" } },
          h("div", { style: { width: pct + "%", height: "100%", background: "var(--dsw-alias-brand-primary)", transition: "width 200ms ease" } }),
        ),
      ),
    ),

    // 筛选
    h(
      "div",
      { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" } },
      h(
        "div",
        { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } },
        filterButton("all", t("tcFilterAll") + " " + String(tasks.length)),
        filterButton("available", t("tcFilterTodo") + " " + String(todoCount)),
        filterButton("completed", t("tcFilterDone") + " " + String(done)),
      ),
      hasClientLaunch
        ? h(
            "label",
            {
              style: {
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                color: "var(--dsw-alias-label-secondary)",
                cursor: "pointer",
              },
            },
            h("input", {
              type: "checkbox",
              checked: autoSend,
              onChange: (e) => setAutoSend(e.target.checked),
            }),
            t("tcAutoSend"),
          )
        : null,
    ),

    note ? h(Notice, { kind: note.kind }, note.text) : null,

    // 任务列表
    filtered.length === 0
      ? h("p", { style: { margin: 0, fontSize: "13px", color: "var(--dsw-alias-label-secondary)", padding: "8px 2px" } }, t("tcEmpty"))
      : h("div", { style: { display: "grid", gap: "8px" } }, filtered.map(taskRow)),

    h("p", { style: { margin: 0, fontSize: "12px", color: "var(--dsw-alias-label-secondary)", lineHeight: 1.5 } }, t("tcNote")),
  );
}
