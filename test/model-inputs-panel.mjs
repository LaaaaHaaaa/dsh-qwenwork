// SitePanel 的输入类型保存逻辑（从 client.js 抽取）：回归三条行为
//  1) 保存成功：乐观值保留、忙碌态结束
//  2) 保存失败：回滚到保存前的值并显示错误，忙碌态结束
//  3) 保存进行中切换站点：旧请求作废，新站点的勾选框不会被旧请求一直禁用，
//     旧站点结果不会写到新站点，也不会误报保存失败
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const client = fs.readFileSync(path.resolve(here, '..', 'client.js'), 'utf8');

const results = [];
const check = (name, cond, extra = '') => {
  results.push([name, !!cond]);
  if (!cond) console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
};

const stateStart = client.indexOf('  const [inputTypePrefs, setInputTypePrefs]');
const stateEnd = client.indexOf('  const [modelOverrides, setModelOverrides]', stateStart);
const saveStart = client.indexOf('  const handleInputModalitiesChange = async (updates) => {');
const saveEnd = client.indexOf('  const refreshStatus = (0, import_react15.useCallback)(', saveStart);
if ([stateStart, stateEnd, saveStart, saveEnd].some((n) => n < 0) || stateEnd <= stateStart || saveEnd <= saveStart) {
  console.log('PANEL-INPUTS FAIL: SitePanel 输入类型代码块未找到');
  process.exit(1);
}
const stateBlock = client.slice(stateStart, stateEnd);
const source = stateBlock + '\n' + client.slice(saveStart, saveEnd);

// 状态槽位按源码声明顺序读取；顺序变了就明确失败，而不是读错槽位。
const LAYOUT = [
  'const [inputTypePrefs, setInputTypePrefs]',
  'const [inputTypesBusy, setInputTypesBusy]',
  'const inputTypesBusyRef =',
  'const inputTypesSiteRef =',
  'const inputTypesRequestRef =',
  'const inputTypesSaveRef =',
  'const [inputTypesError, setInputTypesError]',
];
let cursor = -1;
const layoutOk = LAYOUT.every((needle) => {
  const at = stateBlock.indexOf(needle);
  if (at <= cursor) return false;
  cursor = at;
  return true;
});
if (!layoutOk) {
  console.log('PANEL-INPUTS FAIL: SitePanel 输入类型状态声明顺序已变，请同步本测试的槽位');
  process.exit(1);
}

function createPanel() {
  const cells = new Map();
  const effects = [];
  const saves = [];
  let slot = 0;
  let cleanups = [];
  const useState = (init) => {
    const key = slot++;
    if (!cells.has(key)) cells.set(key, { v: typeof init === 'function' ? init() : init });
    const cell = cells.get(key);
    return [cell.v, (next) => { cell.v = typeof next === 'function' ? next(cell.v) : next; }];
  };
  const useRef = (init) => {
    const key = slot++;
    if (!cells.has(key)) cells.set(key, { current: init });
    return cells.get(key);
  };
  const requestJson = (_path, opts = {}) => {
    if (opts.body === undefined) return Promise.resolve({ inputModalities: {} });
    return new Promise((resolve, reject) => {
      const signal = opts.signal;
      signal?.addEventListener('abort', () => reject(new Error('aborted')));
      saves.push({ body: opts.body, signal, resolve, reject });
    });
  };
  // eslint-disable-next-line no-new-func
  const factory = new Function(
    'requestJson', 'errorMessage', 't', 'import_react15', 'MODEL_INPUTS_PATH', 'activeSite',
    source + '\nreturn { handleInputModalitiesChange, inputTypesSiteRef };',
  );
  const render = (activeSite) => {
    for (const cleanup of cleanups) cleanup();
    cleanups = [];
    slot = 0;
    effects.length = 0;
    const React = { useState, useRef, useEffect: (fn) => { effects.push(fn); }, useCallback: (fn) => fn };
    const api = factory(requestJson, (e) => String(e?.message ?? e), (key) => key, React, '/model-inputs', activeSite);
    for (const effect of effects) cleanups.push(effect() ?? (() => {}));
    return api;
  };
  const read = () => ({
    prefs: cells.get(0).v,
    busy: cells.get(1).v,
    busyRef: cells.get(2).current,
    requestRef: cells.get(4).current,
    saveRef: cells.get(5).current,
    error: cells.get(6).v,
  });
  return { render, read, saves };
}

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

// —— 1) 成功 ——
let panel = createPanel();
let api = panel.render('cn');
let saving = api.handleInputModalitiesChange([{ model: 'm', inputModalities: ['text'] }]);
check('保存中禁用勾选框', panel.read().busy === true && panel.read().busyRef === true);
api.handleInputModalitiesChange([{ model: 'other', inputModalities: ['text'] }]);
check('保存进行中忽略第二次提交', panel.saves.length === 1);
check('请求体带站点与更新', panel.saves[0].body.site === 'cn' && panel.saves[0].body.updates[0].model === 'm');
panel.saves[0].resolve({ inputModalities: { m: ['text'] } });
await saving;
check('成功后结束忙碌并保留值', panel.read().busy === false && panel.read().busyRef === false && panel.read().prefs.m.join(',') === 'text' && panel.read().error === null);

// —— 2) 失败回滚 ——
panel = createPanel();
api = panel.render('cn');
saving = api.handleInputModalitiesChange([{ model: 'm', inputModalities: ['image'] }]);
check('失败前先乐观更新', panel.read().prefs.m.join(',') === 'image');
panel.saves[0].reject(new Error('boom'));
await saving;
check('失败回滚并提示', panel.read().prefs.m === undefined && panel.read().error === 'mqTypesSaveFailed: boom' && panel.read().busy === false);

// —— 3) 保存中切换站点 ——
panel = createPanel();
api = panel.render('cn');
saving = api.handleInputModalitiesChange([{ model: 'm', inputModalities: ['image'] }]);
api = panel.render('intl');
check('切换站点作废进行中的保存', panel.saves[0].signal?.aborted === true);
check('新站点立即可操作（不必等旧请求结算）', panel.read().busy === false && panel.read().busyRef === false);
// Click on the new site before the aborted old request has settled.
const second = api.handleInputModalitiesChange([{ model: 'm', inputModalities: ['text'] }]);
check('切换后可以继续保存', panel.saves.length === 2 && panel.saves[1].body.site === 'intl' && panel.saves[1].signal.aborted === false);
await saving;
await flush();
check('旧请求结算不影响新站点的保存', panel.read().busy === true && panel.read().busyRef === true && panel.read().error === null && panel.read().prefs.m.join(',') === 'text');
panel.saves[1].resolve({ inputModalities: { m: ['text'] } });
await second;
check('新站点保存正常收尾', panel.read().busy === false && panel.read().busyRef === false && panel.read().prefs.m.join(',') === 'text');

const pass = results.every(([, ok]) => ok);
console.log(pass ? `PANEL-INPUTS PASS（${results.length} 项）` : 'PANEL-INPUTS FAIL');
process.exit(pass ? 0 : 1);
