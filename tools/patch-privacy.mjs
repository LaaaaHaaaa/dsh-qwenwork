/**
 * 去除「高级设置 → 账号隐私」区块：
 *   基础 bundle 里 AdvancedTab 的 Fragment 第一个子节点是
 *   `signedIn && dataPolicy ? <SettingsGroup title="账号隐私">…</SettingsGroup> : null`。
 *   这里把该三元表达式整体替换为 `null`，保留其它设置（上下文长度、生成等）不变。
 *
 * 幂等：已去除（找不到该条件）则跳过。
 */

const PRIVACY_ANCHOR = 'signedIn && dataPolicy ? /* @__PURE__ */';

/** 从 `?` 之后扫描，找到同层（三元深度 0）的 `:`。 */
function findTernaryColon(source, from) {
  let depth = 0;
  for (let k = from; k < source.length; k += 1) {
    const ch = source[k];
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0) return -1; // 越界，说明结构异常
      depth -= 1;
    } else if (ch === ':' && depth === 0) return k;
    else if (ch === '?' && depth === 0) {
      // 嵌套三元：跳过其真分支直到其 `:` 之后的表达式较复杂，这里不预期出现。
    }
  }
  return -1;
}

/** 从假分支起点读一个简单表达式（标识符 / 调用 / 字面量到同层 `,`、`]`、`}` 止）。 */
function readFalseBranchEnd(source, from) {
  let depth = 0;
  for (let k = from; k < source.length; k += 1) {
    const ch = source[k];
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0) return k; // 数组/对象结束
      depth -= 1;
    } else if (ch === ',' && depth === 0) return k;
  }
  return -1;
}

/** 从 start 处的三元表达式整体替换为 `null`。 */
function stripPrivacyBlock(source) {
  const start = source.indexOf(PRIVACY_ANCHOR);
  if (start === -1) return { text: source, changed: false };

  const q = source.indexOf('?', start);
  if (q === -1) return { text: source, changed: false };
  const colon = findTernaryColon(source, q + 1);
  if (colon === -1) return { text: source, changed: false };

  // 假分支起点：跳过空白
  let fs = colon + 1;
  while (fs < source.length && /\s/.test(source[fs])) fs += 1;
  const falseEnd = readFalseBranchEnd(source, fs);
  if (falseEnd === -1) return { text: source, changed: false };

  return { text: `${source.slice(0, start)}null${source.slice(falseEnd)}`, changed: true };
}

export function patchClientForPrivacy(bundle) {
  return (() => {
    const { text, changed } = stripPrivacyBlock(bundle);
    return { text, changed };
  })();
}

export { stripPrivacyBlock };
