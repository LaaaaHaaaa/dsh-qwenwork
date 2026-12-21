// 渲染 client.js 里的模型页组件（ModelsSection / ModelInputTypes），回归：
//  1) 每个模型行都有「文字」「图片」两个勾选框，来源是保存值，否则是上游能力
//  2) 只剩一种输入类型时，该勾选框不可取消（避免清空）
//  3) 勾选变化按模型发出一次保存请求；模型启用开关、全选/全不选仍走原列表
//  4) 输入类型补丁重复执行不改变产物（幂等）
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

const start = client.indexOf('function ModelInputTypes(');
const helpersStart = client.indexOf('function formatContextWindow(tokens) {');
const helpersEnd = client.indexOf('// src/client/hooks.ts', helpersStart);
const end = client.indexOf('// src/client/components/SettingsSection.tsx', start);
if (start < 0 || end <= start || helpersStart < 0 || helpersEnd <= helpersStart) {
  console.log('MODELS-UI FAIL: ModelInputTypes not found');
  process.exit(1);
}
const source = client.slice(helpersStart, helpersEnd) + '\n' + client.slice(start, end);

const zhStart = client.indexOf('  mqInputTypes: "输入类型",');
const enStart = client.indexOf('var en = {');
const enEnd = client.indexOf('};', enStart);
const dict = {};
for (const m of client.slice(zhStart, enStart).matchAll(/^\s+(mq\w+):\s+"([^"]*)",\s*$/gm)) dict[m[1]] = m[2];
const enDict = {};
for (const m of client.slice(enStart, enEnd).matchAll(/^\s+(mq\w+):\s+"([^"]*)",\s*$/gm)) enDict[m[1]] = m[2];
const t = (key) => (dict[key] !== undefined ? dict[key] : key);

const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
  Fragment: '__fragment__',
};
function ModelList(props) {
  return { type: 'ModelList', props };
}
// eslint-disable-next-line no-new-func
const factory = new Function('ModelList', 'require', source + '\nreturn { ModelInputTypes, ModelsSection };');
const { ModelInputTypes, ModelsSection } = factory(ModelList, (id) => {
  if (id === 'react') return React;
  throw new Error('unexpected require: ' + id);
});

function boxesOf(element) {
  const rendered = typeof element.type === 'function' ? element.type(element.props) : element;
  const choices = rendered.children.find((child) => child && child.props && child.props.className === 'dp2-model-input-choices');
  if (!choices) throw new Error('input type choices not rendered');
  return choices.children.map((label) => ({
    key: label.props.key,
    text: label.children[1].children[0],
    checked: label.children[0].props.checked,
    disabled: label.children[0].props.disabled,
    aria: label.children[0].props['aria-label'],
    change: label.children[0].props.onChange,
  }));
}

const models = [
  { id: 'vl', name: 'Qwen VL', supportsImages: true, enabled: true },
  { id: 'txt', name: 'Qwen Text', supportsImages: false, enabled: false },
  { id: 'both', name: 'Qwen Both', supportsImages: false, enabled: true },
];

// —— 组件本身 ——
const single = ModelInputTypes({ model: { id: 'vl', name: 'Qwen VL', inputModalities: ['text'] }, t, busy: false, onChange: () => {} });
const singleBoxes = boxesOf(single);
check('行内有两个勾选框：文字、图片', singleBoxes.map((b) => b.key).join(',') === 'text,image' && singleBoxes.map((b) => b.text).join(',') === '文字,图片');
check('勾选框有分组无障碍标签', single.props['aria-label'] === 'Qwen VL 输入类型' && singleBoxes[0].aria === '文字 - Qwen VL' && singleBoxes[1].aria === '图片 - Qwen VL');
check('只剩一种类型时该勾选框不可取消', singleBoxes[0].checked === true && singleBoxes[0].disabled === true && singleBoxes[1].checked === false && singleBoxes[1].disabled === false);
const busy = ModelInputTypes({ model: { id: 'vl', name: 'Qwen VL', inputModalities: ['text', 'image'] }, t, busy: true, onChange: () => {} });
check('保存中整组禁用', busy.props.disabled === true && boxesOf(busy).every((b) => b.disabled === true));
let emitted = null;
const both = ModelInputTypes({ model: { id: 'vl', name: 'Qwen VL', inputModalities: ['text', 'image'] }, t, busy: false, onChange: (kind, next) => { emitted = [kind, next]; } });
const bothBoxes = boxesOf(both);
check('两种类型都勾选时都可操作', bothBoxes.every((b) => b.checked === true && b.disabled === false));
bothBoxes[1].change({ target: { checked: false } });
check('取消图片回传 kind 与状态', emitted && emitted[0] === 'image' && emitted[1] === false);

// —— 模型页 ——
const saves = [];
const section = ModelsSection({
  models,
  refreshing: false,
  onRefresh() {},
  onToggle() {},
  onBatchToggle() {},
  inputModalities: { both: ['text', 'image'], vl: ['text'] },
  inputTypesBusy: false,
  onInputModalitiesChange: async (updates) => { saves.push(updates); },
  t,
});
check('模型页保留原列表组件', section.children[1].type === ModelList);
const listProps = section.children[1].props;
check('模型页有输入类型说明', section.children[0].children[0] === t('mqInputHint'));
check('全选 / 全不选按钮接入原列表批量回调', typeof listProps.onBatchToggle === 'function' && listProps.enableAllLabel === '全选' && listProps.disableAllLabel === '全不选');
check('搜索、分组折叠、刷新与启用开关保持原参数', listProps.searchable === true && listProps.searchPlaceholder === t('searchModels') && listProps.collapsibleGroups !== false && typeof listProps.onRefresh === 'function' && typeof listProps.onToggle === 'function');
check('启用状态仍按原字段计算', listProps.enabledIds.join(',') === 'vl,both');
const types = Object.fromEntries(listProps.models.map((m) => [m.id, m.inputModalities.join(',')]));
check('保存值优先于上游能力', types.vl === 'text' && types.both === 'text,image');
check('未保存的模型沿用上游能力', types.txt === 'text');
check('模型名称与标签保持原样', listProps.models.map((m) => m.name).join('|') === 'Qwen VL|Qwen Text|Qwen Both' && listProps.models.every((m) => m.id && m.tags === undefined));

const row = listProps.renderActions(listProps.models.find((m) => m.id === 'both'), true);
check('每行渲染输入类型控件', row.type === ModelInputTypes && boxesOf(row).map((b) => b.key).join(',') === 'text,image' && boxesOf(row).every((b) => b.checked === true));
boxesOf(row)[0].change({ target: { checked: false } });
check('取消文字只发一次该模型的保存请求', saves.length === 1 && saves[0].length === 1 && saves[0][0].model === 'both' && saves[0][0].inputModalities.join(',') === 'image');
const txtRow = listProps.renderActions(listProps.models.find((m) => m.id === 'txt'), false);
boxesOf(txtRow)[1].change({ target: { checked: true } });
check('勾选图片按模型保存并保留文字', saves.length === 2 && saves[1][0].model === 'txt' && saves[1][0].inputModalities.join(',') === 'text,image');

const plain = ModelsSection({ models, refreshing: false, onRefresh() {}, onToggle() {}, t });
check('未接入输入类型时列表保持原样', plain.children[1].props.renderActions === undefined && plain.children[1].props.onBatchToggle === undefined);

// —— 英文文案与幂等 ——
check('英文词典补齐输入类型文案', enDict.mqText === 'Text' && enDict.mqImage === 'Image' && enDict.mqSelectAll === 'Select all' && enDict.mqSelectNone === 'Deselect all' && enDict.mqInputTypes === 'Input types');
check('补丁产物包含输入类型样式与保存路由', client.includes('.dp2-model-input-types {') && client.includes('/model-inputs'));
const { patchClientForModelInputs } = await import('../tools/patch-models.mjs');
const once = patchClientForModelInputs(client);
const twice = patchClientForModelInputs(once.text);
check('重复打补丁不再改动产物', once.changed === false && twice.changed === false && twice.text === client);
const { patchClientForAccounts } = await import('../tools/patch-accounts.mjs');
const vendorBundle = fs.readFileSync(path.resolve(here, '..', 'vendor', 'dsh-qwenwork-connect', 'dist', 'client', 'index.js'), 'utf8');
const clean = patchClientForAccounts(vendorBundle).text;
const firstRun = patchClientForModelInputs(clean);
check('补丁可从干净产物生成且不重复插入', firstRun.changed === true && firstRun.text.includes('function ModelInputTypes(') && patchClientForModelInputs(firstRun.text).changed === false);
check('干净产物上模型页真的接上输入类型与批量启停', firstRun.text.includes('onInputModalitiesChange: handleInputModalitiesChange,') && firstRun.text.includes('onBatchToggle: handleBatchToggleModel,') && firstRun.text.includes('inputTypesError ? /* @__PURE__ */'));

const pass = results.every(([, ok]) => ok);
console.log(pass ? `MODELS-UI PASS（${results.length} 项）` : 'MODELS-UI FAIL');
process.exit(pass ? 0 : 1);
