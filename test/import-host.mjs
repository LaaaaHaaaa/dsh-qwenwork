// 妯℃嫙 DSH 鐨?peer 瑙ｆ瀽锛氭彃浠舵湭闅忚韩鎼哄甫鐨?@deepseek-ai/*锛?// 鏀逛互鈥淒SH 瀹夎鐩綍鍐呯殑妯″潡鈥濊韩浠介噸鏂拌В鏋愶紙绛変环浜庝粠瀹夎鐩綍 node_modules 鏌ユ壘锛夈€?import { register } from 'node:module';

const PARENT = process.env.DSH_PEER_PARENT
  || 'file:///' + (process.env.APPDATA || '').replaceAll('\\\\', '/').replaceAll('\\', '/') + '/npm/node_modules/@deepseek-ai/dsh/package.json';

register(
  `data:text/javascript,${encodeURIComponent(`
const PARENT = ${JSON.stringify(PARENT)};
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (specifier.startsWith('@deepseek-ai/')) {
      return nextResolve(specifier, {
        parentURL: PARENT,
        conditions: context.conditions,
        importAttributes: context.importAttributes,
      });
    }
    throw error;
  }
}
`)}`,
  import.meta.url,
);

const mod = await import('../src/index.js');
console.log('IMPORT OK');
console.log('  name:', mod.name);
console.log('  inject:', JSON.stringify(mod.inject));
console.log('  apply:', typeof mod.apply);
console.log('  Config keys:', Object.keys(mod.Config({})).join(','));

const base = await import('dsh-qwenwork-connect');
console.log('  base apply:', typeof base.apply, '| SiteRuntime:', typeof base.SiteRuntime);
