// ==== dsh-qwenwork: 多账号池标签页（注入到 client bundle 的工厂作用域）====
// 复用宿主 dsh-provider-ui 原语（Button / Notice / Tag）。
// 数据来自宿主路由 /plugins/dsh-qwenwork/accounts（多账号、自动选号与后台保活）。
function AccountPoolTabIcon({ size = 18 }) {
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
    h("circle", { cx: 9, cy: 8, r: 3.2 }),
    h("path", { d: "M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6" }),
    h("circle", { cx: 17, cy: 9, r: 2.4 }),
    h("path", { d: "M15.6 14.6c2.5-.4 4.4 1.1 4.9 3.9" }),
  );
}

function AccountPoolPanel({ t, siteId = "cn", runtimeState = null, onRefreshRuntime }) {
  const React = require("react");
  const h = React.createElement;
  const BASE = "/plugins/dsh-qwenwork/accounts";
  // 站点由设置页右上角的全局切换器统一控制：账号、额度和模型始终看同一个站点。
  const site = siteId === "intl" ? "intl" : "cn";

  const [state, setState] = React.useState({ phase: "loading", data: null, error: null });
  const [busy, setBusy] = React.useState("");
  const [quotaBusy, setQuotaBusy] = React.useState(false);
  const [showMore, setShowMore] = React.useState(false);
  const [note, setNote] = React.useState(null);
  const [patInput, setPatInput] = React.useState("");
  const [login, setLogin] = React.useState({ phase: "idle", url: "", name: "", error: "" });
  // 二次确认跟着账号走：切换站点后不沿用上一个站点的待确认删除操作。
  const [confirmRemove, setConfirmRemove] = React.useState({ site: "", id: "" });
  const loginRunRef = React.useRef(0);

  const applyData = React.useCallback((data) => {
    setState({ phase: "ready", data, error: null });
  }, []);

  const refreshRuntime = React.useCallback(async () => {
    if (typeof onRefreshRuntime !== "function") return;
    setQuotaBusy(true);
    try {
      await onRefreshRuntime();
    } catch {
      // 账号池刷新仍有效；额度卡单独展示「暂时无法读取」，可用重试按钮重查。
    } finally {
      setQuotaBusy(false);
    }
  }, [onRefreshRuntime]);

  const load = React.useCallback(
    async (opts) => {
      const refresh = !!(opts && opts.refresh);
      setState((prev) => ({ ...prev, phase: prev.data ? prev.phase : "loading", error: null }));
      try {
        const res = await fetch(BASE + "?site=" + site + (refresh ? "&refresh=1" : ""), {
          credentials: "same-origin",
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data || data.ok !== true) {
          throw new Error((data && (data.message || data.error)) || "request failed");
        }
        applyData(data);
      } catch (e) {
        setState({ phase: "error", data: null, error: String(e && e.message ? e.message : e) });
      }
    },
    [applyData, site],
  );

  React.useEffect(() => {
    void load({});
  }, [load]);

  React.useEffect(() => {
    setNote(null);
    setConfirmRemove({ site: "", id: "" });
    // 取消上一个站点尚未完成的授权等待，避免旧任务登录后的回写混入新站点。
    loginRunRef.current += 1;
    setLogin({ phase: "idle", url: "", name: "", error: "" });
  }, [site]);

  React.useEffect(() => () => {
    loginRunRef.current += 1;
  }, []);

  const handleShowMore = () => {
    setShowMore((open) => !open);
    if (!showMore) void refreshRuntime();
  };
  const refreshRuntimeQuota = async () => {
    setQuotaBusy(true);
    try {
      await onRefreshRuntime?.({ force: true });
    } catch {
      // 使用宿主给出的内联错误 / 未登录提示，按钮恢复可重试。
    } finally {
      setQuotaBusy(false);
    }
  };
  const handlePatLogin = async () => {
    const token = patInput.trim();
    if (token === "" || busy !== "") return;
    setBusy("pat");
    setNote(null);
    try {
      const res = await fetch("/plugins/dsh-qwenwork/login/pat?site=" + encodeURIComponent(site), {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ site, personalToken: token }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data && (data.error || data.message || data.hint)) || t("apPatFailed"));
      setPatInput("");
      setNote({ kind: "success", text: t("apPatOk") });
      await load({ refresh: true });
      await refreshRuntime();
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
    } finally {
      setBusy("");
    }
  };

  const post = async (path, body, busyKey) => {
    setBusy(busyKey);
    setNote(null);
    try {
      const res = await fetch(BASE + path, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ site, ...(body || {}) }),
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

  const handleUse = async (accountId) => {
    try {
      const data = await post("/use", { accountId }, "use:" + (accountId || "auto"));
      applyData(data);
      setNote({ kind: "success", text: accountId ? t("apUseOk") : t("apAutoOk") });
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
      return;
    }
    await refreshRuntime();
  };

  const handleUseAuto = async () => {
    try {
      const data = await post("/use", { accountId: null }, "use:auto");
      applyData(data);
      setNote({ kind: "success", text: t("apAutoOk") });
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
      return;
    }
    await refreshRuntime();
  };

  const handleRemove = async (account) => {
    try {
      const data = await post("/remove", { accountId: account.id }, "remove:" + account.id);
      applyData(data);
      setConfirmRemove({ site: "", id: "" });
      setNote({ kind: "success", text: t("apRemoved") });
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
      return;
    }
    await refreshRuntime();
  };

  const handleRefresh = async () => {
    try {
      const data = await post("/refresh", {}, "refresh");
      applyData(data);
      setNote({ kind: "success", text: t("apRefreshed") });
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
      return;
    }
    await refreshRuntime();
  };

  const handleToggleKeepAlive = async (enabled) => {
    try {
      const data = await post("/keepalive", { enabled }, "keepalive");
      applyData(data);
      setNote({ kind: "success", text: enabled ? t("apKeepAliveOn") : t("apKeepAliveOff") });
    } catch (e) {
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
    }
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const handleAddAccount = async () => {
    const runId = ++loginRunRef.current;
    setNote(null);
    setBusy("add");
    setLogin({ phase: "pending", url: "", name: "", error: "" });
    try {
      const res = await fetch("/plugins/dsh-qwenwork/login/start?site=" + site, {
        method: "POST",
        credentials: "same-origin",
      });
      const start = await res.json().catch(() => null);
      if (!res.ok || !start || typeof start.url !== "string") {
        throw new Error((start && (start.error || start.hint)) || t("apAddStartFailed"));
      }
      if (loginRunRef.current !== runId) return;
      setLogin({ phase: "pending", url: start.url, name: "", error: "" });
      window.open(start.url, "_blank", "noopener,noreferrer");
      setBusy("");
      for (let i = 0; i < 90; i += 1) {
        await sleep(2000);
        if (loginRunRef.current !== runId) return;
        const statusRes = await fetch("/plugins/dsh-qwenwork/login/status?site=" + site, {
          credentials: "same-origin",
        });
        const status = await statusRes.json().catch(() => null);
        if (!status) continue;
        if (status.phase === "ready") {
          if (loginRunRef.current !== runId) return;
          const name =
            (status.account && (status.account.name || status.account.email)) || t("apNewAccount");
          setLogin({ phase: "ready", url: "", name, error: "" });
          setNote({ kind: "success", text: t("apAddOk").replace("{name}", String(name)) });
          await load({ refresh: true });
          await refreshRuntime();
          return;
        }
        if (status.phase === "failed") {
          if (loginRunRef.current !== runId) return;
          setLogin({ phase: "failed", url: "", name: "", error: String(status.error || "") });
          setNote({ kind: "error", text: t("apAddFailed") + (status.error ? "：" + status.error : "") });
          return;
        }
      }
      if (loginRunRef.current !== runId) return;
      setLogin({ phase: "failed", url: "", name: "", error: "timeout" });
      setNote({ kind: "error", text: t("apAddTimeout") });
    } catch (e) {
      if (loginRunRef.current !== runId) return;
      setLogin({ phase: "failed", url: "", name: "", error: String(e && e.message ? e.message : e) });
      setNote({ kind: "error", text: String(e && e.message ? e.message : e) });
      setBusy("");
    }
  };

  const fmtTime = (value) => {
    if (!value) return t("apNever");
    const d = typeof value === "number" ? new Date(value) : new Date(value);
    if (Number.isNaN(d.getTime())) return t("apNever");
    try {
      return d.toLocaleString();
    } catch {
      return d.toISOString();
    }
  };

  const fmtRemaining = (ms) => {
    if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
    if (ms <= 0) return t("apExpired");
    const totalMin = Math.floor(ms / 60000);
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) return t("apRemainDH").replace("{d}", String(days)).replace("{h}", String(hours));
    if (hours > 0) return t("apRemainHM").replace("{h}", String(hours)).replace("{m}", String(mins));
    return t("apRemainM").replace("{m}", String(mins));
  };

  const styleText = (selector, name) => {
    if (typeof document === "undefined" || typeof getComputedStyle !== "function") return "";
    const el = document.querySelector ? document.querySelector(selector) : null;
    return el ? String(getComputedStyle(el).getPropertyValue(name) || "").trim() : "";
  };
  const ui = {
    primary: styleText('[data-dpui="v2"]', "--dpui-text") || "var(--dpui-text)",
    muted: styleText('[data-dpui="v2"]', "--dpui-muted") || "var(--dpui-muted)",
    line: styleText('[data-dpui="v2"]', "--dpui-line") || "var(--dpui-line)",
    accent: styleText('[data-dpui="v2"]', "--dpui-accent") || "var(--dpui-accent)",
    ok: styleText('[data-dpui="v2"]', "--dpui-success") || "var(--dpui-success)",
    warn: styleText('[data-dpui="v2"]', "--dpui-warning") || "var(--dpui-warning)",
    error: styleText('[data-dpui="v2"]', "--dpui-error") || "var(--dpui-error)",
    idle: styleText('[data-dpui="v2"]', "--dpui-idle") || "var(--dpui-idle)",
    track: styleText('[data-dpui="v2"]', "--dpui-track") || "var(--dpui-track)",
    surface: styleText('[data-dpui="v2"]', "--dpui-surface") || "var(--dpui-surface)",
  };

  // 沿用宿主的普通设置区块：同一个列里排当前额度、登录与账号。额度只读同一站点的
  // 当前账号，避免把被排除账号的余额当作可用额度。
  const secondary = { fontSize: "12px", lineHeight: 1.5, color: ui.muted };
  const primary = { fontSize: "14px", fontWeight: 600, color: ui.primary };
  const sectionNote = { margin: 0, ...secondary };
  const inlineLink = {
    background: "none", border: "none", padding: 0, cursor: "pointer",
    color: "var(--dsw-alias-brand-primary)", textDecoration: "underline", fontSize: "inherit",
  };
  const rowStyle = {
    display: "grid",
    gap: "8px",
    padding: "12px 0",
    borderTop: "0.5px solid " + ui.line,
  };

  if (state.phase === "loading") {
    return h("div", { style: { display: "grid", gap: "8px", padding: "8px 0" }, "aria-busy": "true" },
      h("p", { style: sectionNote }, t("apLoading")),
      h("div", { style: { height: "56px", borderRadius: "8px", background: ui.surface } }),
      h("div", { style: { height: "56px", borderRadius: "8px", background: ui.surface, opacity: 0.6 } }));
  }

  if (state.phase === "error") {
    return h(
      "div",
      { style: { display: "grid", gap: "12px", padding: "4px 0" } },
      h(Notice, { kind: "error" }, t("apLoadFailed") + "：" + (state.error || "")),
      h("div", { style: { justifySelf: "start" } }, h(Button, { size: "sm", variant: "subtle", onClick: () => void load({}) }, t("apRetry"))),
    );
  }

  const data = state.data || {};
  const accounts = Array.isArray(data.accounts) ? data.accounts : [];
  const keepAlive = data.keepAlive || {};
  const mode = data.mode === "manual" ? "manual" : "auto";
  const now = Date.now();
  const warning = styleText('[data-dpui="v2"]', "--dpui-warning") || ui.warn;

  const statusTags = (account) => {
    const tags = [];
    if (account.selected) tags.push(h(Tag, { key: "sel", tone: "success" }, t("apInUse")));
    if (account.manualActive) tags.push(h(Tag, { key: "man", tone: "info" }, t("apPinned")));
    if (account.reauthRequired || account.excludedBy === "credential-rejected") {
      tags.push(h(Tag, { key: "reauth", tone: "warn" }, t("apNeedsRelogin")));
    } else if (account.excludedBy === "out-of-credit") {
      tags.push(h(Tag, { key: "empty", tone: "warn" }, t("apOutOfCredit")));
    } else if (account.excludedBy) {
      tags.push(h(Tag, { key: "cool", tone: "default" }, t("apCooling")));
    }
    return tags;
  };

  const balanceLine = (account) => {
    const b = account.balance;
    if (!b || b.ok !== true) {
      return h("span", { style: secondary }, t("apBalanceUnknown") + (b && b.error ? "：" + b.error : ""));
    }
    const parts = [
      t("apTotal") + " " + String(Math.round((b.total || 0) * 100) / 100),
      t("apDaily") + " " + String(Math.round((b.daily || 0) * 100) / 100),
      t("apMonthly") + " " + String(Math.round((b.monthly || 0) * 100) / 100),
      t("apLongterm") + " " + String(Math.round((b.longterm || 0) * 100) / 100),
    ];
    if (b.atRiskAmount && b.atRiskAmount > 0) {
      parts.push(t("apAtRisk") + " " + String(Math.round(b.atRiskAmount * 100) / 100));
    }
    return h("span", { style: secondary }, parts.join(" · "));
  };

  const tokenLine = (account) => {
    const token = account.token;
    if (!token || !token.expiresAt) {
      return t("apTokenUnknown");
    }
    const expMs = Date.parse(token.expiresAt);
    const remain = Number.isFinite(expMs) ? expMs - now : NaN;
    const parts = [
      t("apTokenExpires").replace("{time}", fmtTime(token.expiresAt)) +
        (Number.isFinite(remain) ? "（" + fmtRemaining(remain) + "）" : ""),
    ];
    if (token.hasRefreshToken) {
      parts.push(token.needsRefresh ? t("apRefreshDue") : t("apRefreshReady"));
    } else {
      parts.push(t("apNoRefreshToken"));
    }
    if (account.lastRefreshAt) {
      parts.push(t("apLastRefresh").replace("{time}", fmtTime(account.lastRefreshAt)));
    }
    return parts.join(" · ");
  };

  const money = (n) => {
    const value = Number(n);
    return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : "—";
  };
  const quotaTone = (percent) => (percent == null ? "idle" : percent <= 10 ? "error" : percent <= 30 ? "warn" : "ok");
  const quotaColor = (tone) => ui[tone] || ui.accent;
  const bodyText = { fontSize: "13px", lineHeight: 1.6, color: ui.primary, minWidth: 0 };
  const buttonRow = { display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" };
  const sectionHead = { display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: "8px 16px" };
  const sectionTitle = { margin: 0, fontSize: "14px", fontWeight: 600, lineHeight: 1.5, color: ui.primary };
  const sectionSubtitle = { margin: 0, ...secondary };

  const renderQuota = () => {
    const status = runtimeState;
    const known = status && status.status === "signed-in";
    // 与旧额度栏同一口径：剩余/真实总量优先，否则回退为 creditBaseline 基线；不估算上游未给的总量。
    const rawRemaining = known && typeof status.remaining === "number" && Number.isFinite(status.remaining) ? status.remaining : undefined;
    const rawTotal = known && typeof status.total === "number" && Number.isFinite(status.total) && status.total > 0 ? status.total : undefined;
    const rawUsed = known && typeof status.usedPercentage === "number" && Number.isFinite(status.usedPercentage) ? status.usedPercentage : undefined;
    const denominator = rawTotal ?? (known && typeof status.creditBaseline === "number" ? status.creditBaseline : undefined);
    const totalPercent = rawRemaining !== undefined && denominator !== undefined && denominator > 0
      ? Math.max(0, Math.min(100, Math.round(rawRemaining / denominator * 100)))
      : rawRemaining === undefined && rawUsed !== undefined ? Math.max(0, Math.min(100, Math.round(100 - rawUsed))) : null;
    const remaining = rawRemaining ?? null;
  const displayCredits = remaining === null ? "—"
      : remaining.toLocaleString(undefined, { maximumFractionDigits: 2 });
    const wallets = known && status.wallets ? status.wallets : {};
    const daily = Number.isFinite(wallets.dailyBalance) ? wallets.dailyBalance : 0;
    const monthly = Number.isFinite(wallets.monthlyBalance) ? wallets.monthlyBalance : 0;
    const longterm = Number.isFinite(wallets.longtermBalance) ? wallets.longtermBalance : 0;
    const quotaName = status && (status.nickname || status.account) || "";
    const atRiskAmount = Number.isFinite(status?.atRiskAmount) ? status.atRiskAmount
      : accounts.find((account) => account.selected)?.balance?.atRiskAmount ?? 0;

    let quotaNotice = null;
    let quotaNoticeKind = "info";
    if (known && totalPercent !== null) {
      quotaNotice = null;
    } else if (accounts.length === 0 && (!status || status.status === "signed-out")) {
      quotaNotice = t("apQuotaEmpty");
    } else if (status === null) {
      quotaNotice = t("apQuotaWait");
    } else if (!known) {
      quotaNotice = t("apQuotaUnavailable") + (status.status === "signed-out" ? "（" + t("notSignedIn") + "）" : "")
        + (status.error && status.error.message ? "：" + String(status.error.message) : "");
      quotaNoticeKind = "warn";
    } else if (totalPercent === null) {
      quotaNotice = t("apQuotaUnavailable");
      quotaNoticeKind = "warn";
    }

    const legend = known && (daily > 0 || monthly > 0 || longterm > 0) ? [
      ["daily", t("apDaily"), daily, "ok"],
      ["monthly", t("apMonthly"), monthly, "brand"],
      ["longterm", t("apLongterm"), longterm, "default"],
    ] : [];
    const walletSum = legend.reduce((sum, entry) => sum + Math.max(0, entry[2]), 0);
    const walletPercent = (value) => (walletSum > 0 && Number.isFinite(value) && value > 0 ? value / walletSum * 100 : 0);
    // 与旧额度页使用同一组已发布的圆点色：日额度成功色、月额度强调色、长期中性色。
    const dotColors = { ok: ui.ok, brand: ui.accent, default: ui.idle };

    const captionParts = [
      quotaName,
      status && status.tierName,
    ].filter(Boolean);
    return h(
      "div",
      { style: { display: "grid", gap: "12px" } },
      h("div", { style: sectionHead },
        h("div", { style: { display: "grid", gap: "3px", minWidth: 0 } },
          h("h3", { style: sectionTitle }, t("apQuotaHeading")),
          captionParts.length
            ? h("p", { style: { ...sectionSubtitle, overflowWrap: "anywhere" } }, captionParts.join(" · "))
            : null),
        h("div", { style: { flex: "none" } },
          h(Button, {
            size: "sm", variant: "subtle", loading: quotaBusy || busy === "refresh",
            disabled: busy !== "" || quotaBusy || login.phase === "pending",
            onClick: () => void refreshRuntimeQuota(),
          }, t("apQuotaRetry"))),
      ),
      known && remaining !== null && totalPercent !== null
        ? h("div", { style: { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" } },
            h("span", { style: { fontSize: "24px", fontWeight: 600, color: ui.primary, fontVariantNumeric: "tabular-nums" } },
              displayCredits, h("span", { style: { fontSize: "13px", fontWeight: 400, marginLeft: "6px", color: ui.muted } }, t("apCreditsUnit"))),
            totalPercent !== null && Number.isFinite(totalPercent)
              ? h("span", { style: { ...secondary, fontVariantNumeric: "tabular-nums" } }, t("apPercentRemaining").replace("{percent}", String(totalPercent)))
              : null)
        : null,
      known && totalPercent !== null && Number.isFinite(totalPercent)
        ? h("div", { role: "progressbar", "aria-label": t("creditsHeading"), "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": totalPercent,
            style: { width: "100%", height: "6px", borderRadius: "999px", overflow: "hidden", background: ui.track } },
            h("span", { "aria-hidden": "true", style: { display: "block", width: `${Math.max(0, Math.min(100, totalPercent))}%`, height: "100%", borderRadius: "999px", background: quotaColor(quotaTone(totalPercent)) } }))
        : null,
      known && walletSum > 0
        ? h("div", { style: { display: "grid", gap: "8px" } },
            h("div", { role: "img", "aria-label": t("walletsHeading"), style: { display: "flex", height: "6px", overflow: "hidden", gap: "2px", background: "transparent" } },
              legend.map(([id, , value, tone]) => h("span", { key: id, style: { width: `${walletPercent(value)}%`, minWidth: value > 0 ? "4px" : "0", height: "100%", borderRadius: "999px", background: dotColors[tone] } }))),
            h("div", { style: { display: "flex", flexWrap: "wrap", gap: "6px 16px", fontSize: "12px", color: ui.muted, fontVariantNumeric: "tabular-nums" } },
              legend.map(([id, label, value, tone]) => h("span", { key: id, style: { display: "inline-flex", alignItems: "center", gap: "6px" } },
                h("span", { "aria-hidden": "true", style: { width: "6px", height: "6px", borderRadius: "999px", background: dotColors[tone], opacity: value > 0 ? 1 : 0.36 } }),
                label + " " + money(value)))))
        : null,
      known && atRiskAmount > 0
        ? h("p", { style: { margin: 0, ...secondary, color: ui.primary } }, t("apAtRiskHint").replace("{amount}", money(atRiskAmount)))
        : null,
      quotaNotice ? h(Notice, { kind: quotaNoticeKind }, quotaNotice) : null,
      known && status.nextResetAt ? h("p", { style: sectionNote }, t("apQuotaReset").replace("{time}", fmtTime(status.nextResetAt))) : null,
    );
  };

  const accountRow = (account) =>
    h(
      "div",
      { key: site + "-" + account.id, style: { ...rowStyle, borderTop: "0", paddingTop: "4px" } },
      h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", justifyContent: "space-between" } },
        h(
          "div",
          { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", minWidth: 0 } },
          h("span", { style: primary }, account.name || account.id),
          ...statusTags(account),
        ),
        h(
          "div",
          { style: { display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" } },
          account.manualActive
            ? h(Button, { size: "sm", variant: "subtle", disabled: true }, t("apPinned"))
            : h(
                Button,
                {
                  size: "sm",
                  variant: mode === "auto" ? "subtle" : "ghost",
                  loading: busy === "use:" + account.id,
                  disabled: busy !== "",
                  onClick: () => void handleUse(account.id),
                },
                t("apUseThis"),
              ),
          confirmRemove.site === site && confirmRemove.id === account.id
            ? h(
                Button,
                {
                  size: "sm",
                  variant: "primary",
                  loading: busy === "remove:" + account.id,
                  disabled: busy !== "",
                  onClick: () => void handleRemove(account),
                },
                t("apRemoveConfirm"),
              )
            : h(
                Button,
                {
                  size: "sm",
                  variant: "ghost",
                  disabled: busy !== "",
                  onClick: () => setConfirmRemove({ site, id: account.id }),
                },
                t("apRemove"),
              ),
        ),
      ),
      account.email || account.username
        ? h("span", { style: secondary }, [account.username, account.email].filter(Boolean).join(" · "))
        : null,
      balanceLine(account),
      h("span", { style: secondary }, tokenLine(account)),
      account.lastRefreshError
        ? h("span", { style: { ...secondary, color: warning } }, t("apLastError") + "：" + account.lastRefreshError)
        : null,
    );

  return h(
    "div",
    { style: { display: "grid", gap: "16px" }, "data-qwenwork-accounts": site },

    // 当前账号的额度（来自模型运行时）与下方账号池余额（用于自动选号）属于两个来源。
    h("section", { style: { paddingBottom: "16px", borderBottom: "0.5px solid " + ui.line }, "aria-label": t("tabAccounts") }, renderQuota()),

    h(
      "section",
      { style: { display: "grid", gap: "12px" }, "aria-label": t("apTitle") },
      h("div", { style: sectionHead },
        h("div", { style: { display: "grid", gap: "4px", minWidth: 0, flex: "1 1 260px" } },
          h("h3", { style: sectionTitle }, t("apTitle")),
          h("p", { style: sectionSubtitle }, t("apDesc")),
        ),
        h("div", { style: { ...buttonRow, flex: "none" } },
          h(Button, { size: "sm", variant: "subtle", loading: quotaBusy || busy === "refresh", disabled: busy !== "" || quotaBusy || login.phase === "pending", onClick: () => void handleRefresh() }, t("apRefreshNow")),
          h(Button, { size: "sm", variant: "primary", loading: busy === "add" || login.phase === "pending", disabled: busy !== "" || quotaBusy || login.phase === "pending", onClick: () => void handleAddAccount() }, t("apAddAccount")),
        ),
      ),
      h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" } },
        h(Tag, { tone: mode === "auto" ? "success" : "info" }, mode === "auto" ? t("apModeAuto") : t("apModeManual")),
        h("span", { style: { ...secondary, flex: "1 1 260px" } }, mode === "auto" ? t("apModeAutoDesc") : t("apModeManualDesc")),
        mode === "manual"
          ? h(Button, { size: "sm", variant: "subtle", loading: busy === "use:auto", disabled: busy !== "", onClick: () => void handleUseAuto() }, t("apBackToAuto"))
          : null),
      h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" } },
        h(Tag, { tone: keepAlive.enabled ? "success" : "warn" }, keepAlive.enabled ? t("apKeepAliveOnTag") : t("apKeepAliveOffTag")),
        h("span", { style: { ...secondary, flex: "1 1 260px" } },
          keepAlive.enabled
            ? t("apKeepAliveHint")
                .replace("{min}", String(Math.round((keepAlive.intervalMs || 900000) / 60000)))
                .replace("{time}", fmtTime(keepAlive.lastRunAt))
            : t("apKeepAliveOffHint")),
        h(Button, { size: "sm", variant: "ghost", loading: busy === "keepalive", disabled: busy !== "", onClick: () => void handleToggleKeepAlive(!keepAlive.enabled) },
          keepAlive.enabled ? t("apKeepAliveDisable") : t("apKeepAliveEnable"))),
    ),

    login.phase === "pending"
      ? h(Notice, { kind: "info" },
          t("apLoginWaiting") + " ",
          login.url ? h("button", { type: "button", onClick: () => window.open(login.url, "_blank", "noopener,noreferrer"), style: inlineLink }, t("apReopenAuth")) : null)
      : null,

    note ? h(Notice, { kind: note.kind }, note.text) : null,

    h("div", { style: { display: "grid", gap: "0" } },
      h("p", { style: { margin: 0, paddingBottom: "4px", ...secondary } }, t("apAccountsCount").replace("{n}", String(accounts.length))),
      accounts.length === 0
        ? h("p", { style: { ...bodyText, margin: "8px 0 0", color: ui.muted } }, t("apEmpty"))
        : accounts.map(accountRow)),

    h("div", { style: { display: "grid", gap: "10px" } },
      h("div", null,
        h(Button, { size: "sm", variant: "subtle", "aria-expanded": showMore, "aria-controls": "qwenwork-more-login", onClick: handleShowMore },
          t("apMoreOptions"))),
      showMore
        ? h("div", { id: "qwenwork-more-login", style: { display: "grid", gap: "12px", paddingLeft: "12px", borderLeft: "1.5px solid " + ui.line } },
            h("p", { style: sectionNote }, t("apMoreOptionsHint")),
            h("div", { style: { display: "grid", gap: "6px" } },
              h("p", { style: { ...sectionNote, color: ui.primary, fontWeight: 500 } }, t("apPatHeading")),
              h("p", { style: sectionNote }, t("apPatHint")),
              h("div", { style: { ...buttonRow, alignItems: "stretch" } },
                h("div", { style: { flex: "1 1 190px", minWidth: 0 } },
                  h(SecretInput, { value: patInput, disabled: busy !== "" || login.phase === "pending", placeholder: t("apPatPlaceholder"),
                    "aria-label": t("apPatPlaceholder"), onChange: (event) => setPatInput(event.target.value) })),
                h(Button, { size: "sm", variant: "subtle", loading: busy === "pat", disabled: busy !== "" || login.phase === "pending" || patInput.trim() === "", onClick: () => void handlePatLogin() },
                  busy === "pat" ? t("apPatBusy") : t("apPatSubmit")))),
            h("div", { style: { display: "grid", gap: "6px" } },
              h("p", { style: { ...sectionNote, color: ui.primary, fontWeight: 500 } }, t("apDownloadClient")),
              h("p", { style: sectionNote }, t("apDownloadHint")),
              h("div", { style: { justifySelf: "start" } },
                h("a", { href: "https://qwenwork.cn/download?utm_source=rentuibang&utm_content=banner4560", target: "_blank", rel: "noopener noreferrer", style: { textDecoration: "none", display: "inline-block" } },
                  h(Button, { size: "sm", variant: "subtle" }, t("apDownloadAction"))))),
            runtimeState && runtimeState.status === "signed-in"
              ? h("div", { style: { paddingTop: "8px", borderTop: "0.5px solid " + ui.line } },
                  h(IdentitiesSection, { siteId: site, disabled: busy !== "" || quotaBusy, onSwitched: refreshRuntime, t }))
              : null,
          )
        : null),
    h("p", { style: sectionNote }, t("apRuleNote")),
  );
}
