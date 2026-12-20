import './_peer-resolve.mjs';
import path from 'node:path';
import { repoBase as base, tmpDir } from './_paths.mjs';

const cfgMod = await import(`${base}/src/config.js`);
const fpMod = await import(`${base}/src/fingerprint.js`);

const cfg = cfgMod.readFingerprintConfig({ fingerprint: {} });
const dev = await fpMod.loadDeviceIdentity(
  path.join(tmpDir, 'dsh-qw-smoke-machine-id'),
);
console.log('device machineId len:', dev.machineId.length, '| deviceId len:', dev.deviceId.length, '| fallback:', dev.fallback);

let seen = null;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  seen = { url: String(input), headers: init.headers };
  return new Response('{}', { status: 200 });
};
const log = new fpMod.FingerprintLog();
const ff = fpMod.createFingerprintFetch({
  getConfig: () => cfg,
  getDevice: () => Promise.resolve(dev),
  onRecord: (r) => log.append(r, cfg),
});
await ff('https://gateway.qwenwork.cn/api/v1/adapter/user/wallets', {
  method: 'GET',
  headers: { Authorization: 'Bearer x', 'user-agent': 'old' },
});
const gw = { ...seen.headers };
await ff('https://maas.example.com/v1/chat/completions', {
  method: 'POST',
  headers: { 'x-mm-client-request-source': 'x' },
});
const maas = { ...seen.headers };
globalThis.fetch = realFetch;

const pick = (obj, re) => Object.fromEntries(Object.entries(obj).filter(([k]) => re.test(k)));
console.log('GATEWAY:', JSON.stringify(pick(gw, /qwenwork|user-agent|authorization/i)));
console.log('MAAS:', JSON.stringify(pick(maas, /x-mm|user-agent/i)));
const recs = log.recent(5);
console.log('records:', recs.length, '| kinds:', recs.map((r) => r.kind).join(','));
console.log('applied oldest:', JSON.stringify(recs[recs.length - 1]?.applied));
console.log('preexisting newest:', JSON.stringify(recs[0]?.preexisting));

const pass =
  gw['X-QwenWork-Build'] &&
  gw['user-agent'] === 'qwenwork/2.8.0' &&
  maas['x-mm-client-request-source'] === 'qwenwork_desktop' &&
  maas['User-Agent'] === 'qwenwork/2.8.0' &&
  recs.length === 2 &&
  dev.deviceId.length === 32;
console.log(pass ? 'SMOKE PASS' : 'SMOKE FAIL');
process.exitCode = pass ? 0 : 1;
