// ==== dsh-qwenwork: 客户端特征面板（注入到 client bundle 的工厂作用域）====
// 依赖工厂作用域内已有的 dsh-provider-ui 原语（SettingsRow / SettingsGroup / Button /
// Switch / TextInput / Notice / Tag）与已注入的 PROVIDER_UI_STYLES（dp2-* 类）。
// 由 tools/build-client.mjs 拼接到 bundle 中。所有颜色走 --dsw-alias-* 语义令牌。
function installFingerprintSection(ctx, t) {
  const React = require("react");
  const h = React.createElement;
  const BASE = "/plugins/dsh-qwenwork/fingerprint";

  // —— 文案（中/英）——
  const FP_ZH = {
    title: "客户端特征",
    desc: "模拟千问办公桌面客户端的请求特征，并在本地留痕以便核对。此页不改变账号与额度判定。",
    secSwitch: "特征模拟",
    enabled: "启用特征模拟",
    enabledHint: "关闭后本插件按普通请求发送，不再补齐客户端特征",
    simulate: "伪装桌面客户端",
    simulateHint: "补齐 User-Agent 与 X-QwenWork-* / x-mm-* 请求头",
    includeIds: "补齐请求与追踪 ID",
    includeIdsHint: "为 MaaS 请求生成 x-mm-client-request-id / trace-id",
    logEnabled: "写入本地留痕文件",
    logEnabledHint: "追加 JSONL 到本机日志，便于审计",
    secClient: "客户端标识",
    appVersion: "版本号",
    appBuild: "构建号",
    platform: "平台",
    deviceType: "设备类型",
    ua: "User-Agent 模板",
    uaHint: "支持 {appVersion} {platform} 等占位符",
    logMax: "内存留痕条数",
    secDevice: "设备指纹",
    machineId: "machineId",
    deviceId: "deviceId",
    effectiveUa: "实际发送 UA",
    effectivePlatform: "实际平台 / 设备",
    secLog: "最近请求留痕",
    save: "保存草稿",
    saving: "保存中…",
    saved: "已保存并生效",
    saveFailed: "保存失败",
    test: "发送测试请求",
    testing: "测试中…",
    reload: "刷新",
    loadingTip: "正在读取特征配置…",
    loadFailed: "读取特征配置失败",
    retry: "重试",
    empty: "暂无留痕。点击「发送测试请求」可生成一条。",
    recorded: "已留痕",
    notRecorded: "未留痕",
    testOk: "测试成功",
    testFail: "测试返回",
    copy: "复制",
    copied: "已复制",
    fallbackNote: "（只读环境，设备标识为稳定派生值）",
  };
  const FP_EN = {
    title: "Client fingerprint",
    desc: "Simulate the QwenWork desktop client request fingerprint and record it locally. This page does not change account or quota decisions.",
    secSwitch: "Fingerprint",
    enabled: "Enable fingerprint",
    enabledHint: "When off, requests are sent normally without client headers",
    simulate: "Simulate desktop client",
    simulateHint: "Adds User-Agent and X-QwenWork-* / x-mm-* headers",
    includeIds: "Fill request & trace ids",
    includeIdsHint: "Generates x-mm-client-request-id / trace-id for MaaS requests",
    logEnabled: "Write local log file",
    logEnabledHint: "Appends JSONL to the local log for auditing",
    secClient: "Client identity",
    appVersion: "Version",
    appBuild: "Build",
    platform: "Platform",
    deviceType: "Device type",
    ua: "User-Agent template",
    uaHint: "Supports placeholders such as {appVersion} {platform}",
    logMax: "In-memory records",
    secDevice: "Device fingerprint",
    machineId: "machineId",
    deviceId: "deviceId",
    effectiveUa: "Effective UA",
    effectivePlatform: "Effective platform / device",
    secLog: "Recent request records",
    save: "Save draft",
    saving: "Saving…",
    saved: "Saved and applied",
    saveFailed: "Save failed",
    test: "Send test request",
    testing: "Testing…",
    reload: "Refresh",
    loadingTip: "Reading fingerprint settings…",
    loadFailed: "Failed to load fingerprint settings",
    retry: "Retry",
    empty: "No records yet. Click \u201cSend test request\u201d to create one.",
    recorded: "recorded",
    notRecorded: "not recorded",
    testOk: "Test OK",
    testFail: "Test returned",
    copy: "Copy",
    copied: "Copied",
    fallbackNote: "(read-only env; device id is a stable derived value)",
  };

  const ns = "settings.qwenworkFingerprint";
  try {
    ctx.locale.register(ns, { zh: FP_ZH, en: FP_EN });
  } catch (e) {
    /* HMR 重载时可能已注册 */
  }
  const tt = ctx.locale.bind(ns);

  const textKeys = ["appVersion", "appBuild", "platform", "deviceType", "userAgentTemplate"];
  const boolKeys = ["enabled", "simulateDesktopClient", "includeRequestIds", "logEnabled"];

  const monoStyle = {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    fontSize: "12px",
    color: "var(--dsw-alias-label-secondary)",
    wordBreak: "break-all",
  };
  const noteStyle = { fontSize: "12px", color: "var(--dsw-alias-label-secondary)", margin: 0 };
  const codeLineStyle = {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    justifyContent: "space-between",
    padding: "6px 10px",
    borderRadius: "6px",
    background: "var(--dsw-alias-bg-layer-2)",
  };

  function Skeleton() {
    return h(
      "div",
      { style: { display: "grid", gap: "12px", padding: "4px 0" } },
      h("div", { style: Object.assign({}, noteStyle) }, tt("loadingTip")),
      h("div", {
        style: {
          height: "76px",
          borderRadius: "8px",
          background: "var(--dsw-alias-bg-layer-2)",
          opacity: 0.6,
        },
      }),
      h("div", {
        style: {
          height: "76px",
          borderRadius: "8px",
          background: "var(--dsw-alias-bg-layer-2)",
          opacity: 0.4,
        },
      }),
    );
  }

  function FieldRow(props) {
    // 文本字段：标题（可见标签）+ 说明 + 输入框
    const id = "fp-" + props.k;
    return h(SettingsRow, {
      layout: "block",
      title: props.title,
      description: props.hint,
      control: h(
        "div",
        { style: { width: "100%" } },
        h(TextInput, {
          id,
          "aria-label": props.title,
          value: props.value == null ? "" : props.value,
          placeholder: props.placeholder || "",
          onChange: (e) => props.onChange(e.target.value),
        }),
      ),
    });
  }

  function ToggleRow(props) {
    return h(SettingsRow, {
      title: props.title,
      description: props.hint,
      control: h(Switch, {
        checked: props.checked === true,
        "aria-label": props.title,
        onChange: (next) => props.onChange(next),
      }),
    });
  }

  function CopyLine(props) {
    const [copied, setCopied] = React.useState(false);
    const doCopy = async () => {
      try {
        await navigator.clipboard.writeText(props.value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      } catch (e) {
        setCopied(false);
      }
    };
    return h(
      SettingsRow,
      {
        title: props.label,
        control: h(
          "div",
          { style: { display: "flex", alignItems: "center", gap: "8px", maxWidth: "420px" } },
          h("code", { style: Object.assign({}, monoStyle, { flex: "1 1 auto", minWidth: 0 }) }, props.value || "—"),
          h(
            Button,
            { size: "sm", variant: "subtle", onClick: doCopy, disabled: !props.value },
            copied ? tt("copied") : tt("copy"),
          ),
        ),
      },
    );
  }

  function RecordItem(record) {
    const appliedNames = Object.keys(record.applied || {});
    return h(
      "div",
      {
        key: record.seq,
        style: {
          border: "1px solid var(--dsw-alias-border-l1)",
          borderRadius: "8px",
          padding: "10px 12px",
          display: "grid",
          gap: "4px",
          background: "var(--dsw-alias-bg-layer-1)",
        },
      },
      h(
        "div",
        { style: { display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" } },
        h(Tag, { tone: record.kind === "maas" ? "info" : "default" }, "#" + record.seq + " " + record.kind),
        h("span", { style: { fontSize: "12px", color: "var(--dsw-alias-label-primary)" } }, record.method + " " + (record.host || "") + (record.pathname || "")),
      ),
      h("div", { style: noteStyle }, "at " + record.at + " · device " + String(record.deviceId || "").slice(0, 12)),
      h(
        "div",
        { style: { display: "flex", gap: "4px", flexWrap: "wrap", marginTop: "2px" } },
        appliedNames.length === 0
          ? h("span", { style: noteStyle }, "—")
          : appliedNames.map((n) => h(Tag, { key: n, tone: "success" }, n)),
      ),
    );
  }

  function Panel() {
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState(null);
    const [settings, setSettings] = React.useState(null);
    const [draft, setDraft] = React.useState({});
    const [records, setRecords] = React.useState([]);
    const [busy, setBusy] = React.useState("");
    const [notice, setNotice] = React.useState(null); // {kind, text}

    const load = React.useCallback(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(BASE, { credentials: "same-origin" });
        const data = await res.json();
        if (!data || data.ok !== true) throw new Error((data && (data.hint || data.error)) || "load failed");
        setSettings(data.settings);
        const d = {};
        for (const k of textKeys) d[k] = data.settings[k];
        for (const k of boolKeys) d[k] = data.settings[k];
        d.logMaxRecords = data.settings.logMaxRecords;
        setDraft(d);
      } catch (e) {
        setError(String(e && e.message ? e.message : e));
      } finally {
        setLoading(false);
      }
    }, []);

    const loadLog = React.useCallback(async () => {
      try {
        const res = await fetch(BASE + "/log?limit=20", { credentials: "same-origin" });
        const data = await res.json();
        if (data && data.ok) setRecords(data.records || []);
      } catch (e) {
        /* 留痕读取失败不阻塞主面板 */
      }
    }, []);

    React.useEffect(() => {
      void load();
      void loadLog();
    }, [load, loadLog]);

    const save = async () => {
      setBusy("save");
      setNotice(null);
      try {
        const res = await fetch(BASE, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fingerprint: draft }),
        });
        const data = await res.json();
        if (!data || data.ok !== true) throw new Error((data && (data.hint || data.error)) || "save failed");
        setSettings(data.settings);
        setNotice({ kind: "success", text: tt("saved") });
      } catch (e) {
        // 保留用户已填内容，仅提示
        setNotice({ kind: "error", text: tt("saveFailed") + "：" + String(e && e.message ? e.message : e) });
      } finally {
        setBusy("");
      }
    };

    const test = async () => {
      setBusy("test");
      setNotice(null);
      try {
        const res = await fetch(BASE + "/test", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ site: "cn" }),
        });
        const data = await res.json();
        setNotice({
          kind: data && data.ok ? "success" : "warn",
          text:
            (data && data.ok ? tt("testOk") : tt("testFail")) +
            " HTTP " +
            (data && data.status) +
            (data && data.recorded ? "（" + tt("recorded") + "）" : "（" + tt("notRecorded") + "）"),
        });
        void loadLog();
      } catch (e) {
        setNotice({ kind: "error", text: String(e && e.message ? e.message : e) });
      } finally {
        setBusy("");
      }
    };

    const setField = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }));

    if (loading) return h(Skeleton);
    if (error) {
      return h(
        "div",
        { style: { display: "grid", gap: "12px", padding: "4px 0" } },
        h(Notice, { kind: "error" }, tt("loadFailed") + "：" + error),
        h("div", null, h(Button, { size: "sm", variant: "subtle", onClick: load }, tt("retry"))),
      );
    }
    const s = settings || {};
    const eff = s.effective || {};

    return h(
      "div",
      { style: { display: "grid", gap: "16px" } },
      h("p", { style: Object.assign({}, noteStyle, { lineHeight: 1.5 }) }, tt("desc")),

      h(
        SettingsGroup,
        { title: tt("secSwitch") },
        h(ToggleRow, { title: tt("enabled"), hint: tt("enabledHint"), checked: draft.enabled, onChange: (v) => setField("enabled", v) }),
        h(ToggleRow, { title: tt("simulate"), hint: tt("simulateHint"), checked: draft.simulateDesktopClient, onChange: (v) => setField("simulateDesktopClient", v) }),
        h(ToggleRow, { title: tt("includeIds"), hint: tt("includeIdsHint"), checked: draft.includeRequestIds, onChange: (v) => setField("includeRequestIds", v) }),
        h(ToggleRow, { title: tt("logEnabled"), hint: tt("logEnabledHint"), checked: draft.logEnabled, onChange: (v) => setField("logEnabled", v) }),
      ),

      h(
        SettingsGroup,
        { title: tt("secClient") },
        h(FieldRow, { k: "appVersion", title: tt("appVersion"), value: draft.appVersion, onChange: (v) => setField("appVersion", v) }),
        h(FieldRow, { k: "appBuild", title: tt("appBuild"), value: draft.appBuild, onChange: (v) => setField("appBuild", v) }),
        h(FieldRow, { k: "platform", title: tt("platform"), value: draft.platform, placeholder: eff.platform || "", onChange: (v) => setField("platform", v) }),
        h(FieldRow, { k: "deviceType", title: tt("deviceType"), value: draft.deviceType, placeholder: eff.deviceType || "", onChange: (v) => setField("deviceType", v) }),
        h(FieldRow, { k: "userAgentTemplate", title: tt("ua"), hint: tt("uaHint"), value: draft.userAgentTemplate, onChange: (v) => setField("userAgentTemplate", v) }),
        h(FieldRow, {
          k: "logMaxRecords",
          title: tt("logMax"),
          value: draft.logMaxRecords,
          onChange: (v) => setField("logMaxRecords", Number(v)),
        }),
      ),

      h(
        SettingsGroup,
        { title: tt("secDevice") },
        h(CopyLine, { label: tt("machineId"), value: eff.machineId }),
        h(CopyLine, { label: tt("deviceId"), value: eff.deviceId }),
        h(CopyLine, { label: tt("effectiveUa"), value: eff.userAgent }),
        h(
          SettingsRow,
          {
            title: tt("effectivePlatform"),
            control: h("code", { style: monoStyle }, (eff.platform || "—") + " / " + (eff.deviceType || "—")),
          },
        ),
        eff.fallback ? h("p", { style: noteStyle }, tt("fallbackNote")) : null,
      ),

      h(
        "div",
        { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } },
        h(Button, { variant: "primary", size: "sm", loading: busy === "save", disabled: busy !== "", onClick: save }, busy === "save" ? tt("saving") : tt("save")),
        h(Button, { variant: "subtle", size: "sm", loading: busy === "test", disabled: busy !== "", onClick: test }, busy === "test" ? tt("testing") : tt("test")),
        h(Button, { variant: "ghost", size: "sm", disabled: busy !== "", onClick: () => { void load(); void loadLog(); } }, tt("reload")),
      ),

      notice ? h(Notice, { kind: notice.kind }, notice.text) : null,

      h(
        SettingsGroup,
        { title: tt("secLog") },
        records.length === 0
          ? h("p", { style: Object.assign({}, noteStyle, { padding: "8px 2px" }) }, tt("empty"))
          : h("div", { style: { display: "grid", gap: "8px" } }, records.map(RecordItem)),
      ),
    );
  }

  let dispose = null;
  ctx.slots.inject("settings.section", () => {
    dispose = ctx.slots.register(
      { name: "settings.section", id: "qwenwork-fingerprint", priority: 45, label: () => tt("title") },
      Panel,
    );
    return dispose;
  });
  return function () {
    try {
      if (typeof dispose === "function") dispose();
    } catch (e) {
      /* ignore */
    }
  };
}
