/**
 * QwenWork model page additions, as a pure idempotent text transform:
 *  - per-model Text/Image checkboxes (persisted via /model-inputs);
 *  - 全选 / 全不选 toolbar buttons using ModelList's built-in onBatchToggle,
 *    scoped by vendor to non-disabled models of the current search.
 * Original vendor ModelList and its search/groups/refresh/enable switches stay
 * intact. Returns { text, changed }.
 */
const ZH_ANCHOR = '  tabModels: "\\u6A21\\u578B",';
const ZH_ADD = `
  mqInputTypes: "输入类型",
  mqModelTypesAria: "{name} 输入类型",
  mqText: "文字",
  mqImage: "图片",
  mqSelectAll: "全选",
  mqSelectNone: "全不选",
  mqInputHint: "「全选 / 全不选」启用或停用当前筛选出的模型；「输入类型」按模型独立保存文字 / 图片（至少勾选一种）。",
  mqTypesLoadFailed: "输入类型读取失败",
  mqTypesSaveFailed: "输入类型保存失败",
`;
const EN_ANCHOR = '  tabModels: "Models",';
const EN_ADD = `
  mqInputTypes: "Input types",
  mqModelTypesAria: "{name} input types",
  mqText: "Text",
  mqImage: "Image",
  mqSelectAll: "Select all",
  mqSelectNone: "Deselect all",
  mqInputHint: "Select all / Deselect all enables or disables the models matching the current search. Input types are saved per model; keep at least one checked.",
  mqTypesLoadFailed: "Could not load input types",
  mqTypesSaveFailed: "Could not save input types",
`;
const CSS_MARKER = `  .dp2-model-row-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
`;
const CSS_ADD = `
  .dp2-model-row-trailing {
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .dp2-model-input-types {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
    color: var(--dpui-muted);
    font-size: var(--dpui-fs-xs);
    line-height: 18px;
  }

  .dp2-model-input-types:disabled {
    opacity: 0.56;
  }

  .dp2-model-input-types-label {
    float: left;
    margin: 0;
    padding: 0;
  }

  .dp2-model-input-choices {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
  }

  .dp2-model-input-choice {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    min-height: 24px;
    padding: 0 2px;
    border-radius: var(--dpui-r-xs);
    color: var(--dpui-text);
    cursor: pointer;
  }

  .dp2-model-input-choice:hover {
    background: var(--dpui-hover);
  }

  .dp2-model-input-choice input {
    width: 14px;
    height: 14px;
    margin: 0;
    accent-color: var(--dpui-accent);
    cursor: inherit;
  }

  .dp2-model-input-types:disabled .dp2-model-input-choice,
  .dp2-model-input-types:disabled input {
    cursor: not-allowed;
  }

  .dp2-model-input-types:disabled .dp2-model-input-choice:hover {
    background: transparent;
  }

  .dp2-model-types-hint {
    margin: -2px 0 0;
    color: var(--dpui-muted);
    font-size: var(--dpui-fs-xs);
    line-height: 1.5;
  }
`;

const MODELS_SECTION_START = 'function ModelsSection(props) {';
const MODELS_SECTION_END = '\n// src/client/components/SettingsSection.tsx';

const NEW_COMPONENTS = `function ModelInputTypes({ model, t, busy, onChange }) {
  const h = require("react").createElement;
  const values = Array.isArray(model.inputModalities) ? model.inputModalities : ["text"];
  return h("fieldset", { className: "dp2-model-input-types", disabled: Boolean(busy), "aria-label": t("mqModelTypesAria").replace("{name}", model.name) },
    h("legend", { className: "dp2-model-input-types-label" }, t("mqInputTypes")),
    h("div", { className: "dp2-model-input-choices" }, [["text", "mqText"], ["image", "mqImage"]].map(([kind, key]) => h("label", { key: kind, className: "dp2-model-input-choice" },
      h("input", { type: "checkbox", checked: values.includes(kind), disabled: Boolean(busy) || (values.length === 1 && values.includes(kind)), onChange: (event) => onChange(kind, event.target.checked), "aria-label": t(key) + " - " + model.name }),
      h("span", null, t(key))
    )))
  );
}

function ModelsSection(props) {
  const { models, refreshing, onRefresh, onToggle, onBatchToggle, inputModalities = {}, inputTypesBusy = false, onInputModalitiesChange, t } = props;
  const enabledIds = models.filter((m) => m.enabled !== false).map((m) => m.id);
  const byId = new Map(models.map((m) => [m.id, m]));
  const items = models.map((model) => {
    const tags = [];
    if (model.promotionBadge) tags.push({ label: model.promotionBadge, tone: "ok" });
    if (model.isDefault) tags.push({ label: t("badgeDefault"), tone: "brand" });
    const specs = modelSpecs(model, t);
    const explicit = inputModalities[model.id];
    const types = Array.isArray(explicit) && explicit.length > 0 ? explicit : model.supportsImages === true ? ["text", "image"] : ["text"];
    return {
      id: model.id,
      name: model.name,
      meta: specs !== "" ? specs : void 0,
      tags: tags.length > 0 ? tags : void 0,
      inputModalities: types
    };
  });
  const changeTypes = (model, kind, nextChecked) => {
    if (!onInputModalitiesChange) return;
    const next = ["text", "image"].filter((item) => item === kind ? nextChecked : model.inputModalities.includes(item));
    if (next.length === 0) return;
    void onInputModalitiesChange([{ model: model.id, inputModalities: next }]);
  };
  return require("react").createElement(require("react").Fragment, null,
    require("react").createElement("p", { className: "dp2-model-types-hint" }, t("mqInputHint")),
    require("react").createElement(ModelList, {
      models: items,
      enabledIds,
      searchable: true,
      searchPlaceholder: t("searchModels"),
      emptyState: t("noModels"),
      noMatchesState: t("noMatches"),
      onRefresh,
      refreshing,
      refreshLabel: t("refresh"),
      refreshingLabel: t("refreshing"),
      clearLabel: t("clear"),
      onBatchToggle,
      enableAllLabel: t("mqSelectAll"),
      disableAllLabel: t("mqSelectNone"),
      renderActions: onInputModalitiesChange ? (model) => require("react").createElement(ModelInputTypes, { model, t, busy: inputTypesBusy, onChange: (kind, next) => changeTypes(model, kind, next) }) : undefined,
      onToggle: (id, enabled) => {
        const target = byId.get(id);
        if (target) onToggle(target, enabled);
      }
    })
  );
}
`;

export function patchClientForModelInputs(bundleText) {
  let out = bundleText;
  if (!out.includes('mqInputTypes:')) {
    out = replaceOnce(out, ZH_ANCHOR, ZH_ANCHOR + ZH_ADD, 'zh tabModels');
    out = replaceOnce(out, EN_ANCHOR, EN_ANCHOR + EN_ADD, 'en tabModels');
  }
  if (!out.includes('.dp2-model-input-types {')) {
    out = replaceOnce(out, CSS_MARKER, CSS_MARKER + CSS_ADD, 'model row css');
  }
  if (!out.includes('function ModelInputTypes(')) {
    const start = out.indexOf(MODELS_SECTION_START);
    const end = out.indexOf(MODELS_SECTION_END, start);
    if (start < 0 || end <= start) throw new Error('模型输入类型补丁失败：未找到 ModelsSection 范围');
    out = out.slice(0, start) + NEW_COMPONENTS.trimEnd() + '\n' + out.slice(end);
  }
  if (!out.includes('var MODEL_INPUTS_PATH =')) {
    out = replaceOnce(
      out,
      'var MODELS_TOGGLE_PATH = `${ROUTE_PREFIX}/models/toggle`;',
      'var MODELS_TOGGLE_PATH = `${ROUTE_PREFIX}/models/toggle`;\nvar MODEL_INPUTS_PATH = `${ROUTE_PREFIX}/model-inputs`;',
      'model inputs path',
    );
  }
  // SitePanel state, initial preference load and save handler. These anchors
  // are vendor-generated but stable for the pinned provider-ui bundle.
  const stateAnchor = `  const [toggleError, setToggleError] = (0, import_react15.useState)(null);`;
  if (!out.includes('const [inputTypePrefs,')) {
    out = replaceOnce(out, stateAnchor, `${stateAnchor}
  const [inputTypePrefs, setInputTypePrefs] = (0, import_react15.useState)({});
  const [inputTypesBusy, setInputTypesBusy] = (0, import_react15.useState)(false);
  const inputTypesBusyRef = (0, import_react15.useRef)(false);
  const inputTypesSiteRef = (0, import_react15.useRef)(activeSite);
  inputTypesSiteRef.current = activeSite;
  const inputTypesRequestRef = (0, import_react15.useRef)(0);
  const inputTypesSaveRef = (0, import_react15.useRef)(null);
  const [inputTypesError, setInputTypesError] = (0, import_react15.useState)(null);
  (0, import_react15.useEffect)(() => {
    let live = true;
    const controller = new AbortController();
    const token = ++inputTypesRequestRef.current;
    // Leaving the site cancels an in-flight save so the new site is never
    // left disabled by a request that can no longer report back here.
    inputTypesSaveRef.current?.abort();
    inputTypesSaveRef.current = null;
    // The aborted save settles later; release the guard now so a click on the
    // new site is not silently dropped while that rejection is still pending.
    inputTypesBusyRef.current = false;
    setInputTypesBusy(false);
    setInputTypePrefs({});
    setInputTypesError(null);
    requestJson(MODEL_INPUTS_PATH, { siteId: activeSite, signal: controller.signal })
      .then((result) => {
        if (!live || token !== inputTypesRequestRef.current || inputTypesSiteRef.current !== activeSite) return;
        const source = result && result.inputModalities;
        if (source && typeof source === "object" && !Array.isArray(source)) setInputTypePrefs(source);
      })
      .catch((error) => {
        if (live && !controller.signal.aborted && token === inputTypesRequestRef.current && inputTypesSiteRef.current === activeSite) setInputTypesError(t("mqTypesLoadFailed") + ": " + errorMessage(error));
      });
    return () => { live = false; controller.abort(); };
  }, [activeSite]);`, 'SitePanel input type state');
  }
  const toggleAnchor = `  const refreshStatus = (0, import_react15.useCallback)(`;
  if (!out.includes('const handleBatchToggleModel =')) {
    out = replaceOnce(out, toggleAnchor, `  const handleBatchToggleModel = (ids, enabled) => {
    setToggleError(null);
    const next = new Map(overridesRef.current);
    for (const id of ids) next.set(id, enabled);
    applyOverrides(next);
    void flushModelToggles();
  };
  const handleInputModalitiesChange = async (updates) => {
    if (inputTypesBusyRef.current) return;
    const site = activeSite;
    const token = ++inputTypesRequestRef.current;
    const controller = new AbortController();
    inputTypesSaveRef.current = controller;
    inputTypesBusyRef.current = true;
    setInputTypesBusy(true);
    setInputTypesError(null);
    const previous = inputTypePrefs;
    setInputTypePrefs((current) => {
      const next = { ...current };
      for (const update of updates) next[update.model] = update.inputModalities;
      return next;
    });
    try {
      const result = await requestJson(MODEL_INPUTS_PATH, { body: { site, updates }, signal: controller.signal });
      const saved = result && result.inputModalities;
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error(t("requestFailed"));
      if (inputTypesSiteRef.current !== site || token !== inputTypesRequestRef.current) return;
      setInputTypePrefs((current) => {
        const next = { ...current };
        for (const update of updates) {
          const value = saved[update.model];
          if (Array.isArray(value)) next[update.model] = value;
          else delete next[update.model];
        }
        return next;
      });
    } catch (error) {
      if (controller.signal.aborted || inputTypesSiteRef.current !== site || token !== inputTypesRequestRef.current) return;
      setInputTypePrefs(previous);
      setInputTypesError(t("mqTypesSaveFailed") + ": " + errorMessage(error));
    } finally {
      // Only the save that still owns the slot may clear the busy state: a site
      // switch already released it, and a newer save may be in flight by now.
      if (inputTypesSaveRef.current === controller) {
        inputTypesSaveRef.current = null;
        inputTypesBusyRef.current = false;
        setInputTypesBusy(false);
      }
    }
  };
${toggleAnchor}`, 'SitePanel input type save handler');
  }
  const noticeAnchor = `  const modelsContent = /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)(Stack, { gap: "10px", children: [
    toggleError ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Notice, { kind: "error", children: toggleError }) : null,`;
  // These two anchors must exist: silently skipping them would drop the whole
  // input-type UI from the model page while the build still reports success.
  if (!out.includes('inputTypesError ? /* @__PURE__ */')) {
    out = replaceOnce(out, noticeAnchor, noticeAnchor + `
    inputTypesError ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Notice, { kind: "error", children: inputTypesError }) : null,`, 'modelsContent input types notice');
  }
  const propsAnchor = `        onToggle: handleToggleModel,
        t
      }`;
  if (!out.includes('onInputModalitiesChange: handleInputModalitiesChange,')) {
    out = replaceOnce(out, propsAnchor, `        onToggle: handleToggleModel,
        onBatchToggle: handleBatchToggleModel,
        inputModalities: inputTypePrefs,
        inputTypesBusy: inputTypesBusy,
        onInputModalitiesChange: handleInputModalitiesChange,
        t
      }`, 'modelsContent input type props');
  }
  return { text: out, changed: out !== bundleText };
}

function replaceOnce(source, from, to, label) {
  const index = source.indexOf(from);
  if (index < 0) throw new Error('模型输入类型补丁失败：未找到锚点 ' + label);
  if (source.indexOf(from, index + 1) >= 0) throw new Error('模型输入类型补丁锚点重复 ' + label);
  return source.slice(0, index) + to + source.slice(index + from.length);
}
