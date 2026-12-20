import './_peer-resolve.mjs';
import path from 'node:path';
import { repoBase as base, tmpDir } from './_paths.mjs';

const { SITES } = await import(`${base}/vendor/dsh-qwenwork-connect/dist/core/index.js`);
const fpMod = await import(`${base}/src/fingerprint.js`);
const cfgMod = await import(`${base}/src/config.js`);

const cfg = cfgMod.readFingerprintConfig({ fingerprint: { logEnabled: false } });
const dev = await fpMod.loadDeviceIdentity(
  path.join(tmpDir, 'dsh-qw-live-machine-id'),
);
const ff = fpMod.createFingerprintFetch({
  getConfig: () => cfg,
  getDevice: () => Promise.resolve(dev),
  onRecord: () => {},
});

let anyFail = false;
for (const [id, site] of Object.entries(SITES)) {
  const url = `${site.gateway}/algo/api/v1/ping`;
  const started = Date.now();
  try {
    const res = await ff(url, { method: 'GET', signal: AbortSignal.timeout(15000) });
    await res.body?.cancel?.().catch?.(() => {});
    console.log(`${id} ${url} => HTTP ${res.status} (${Date.now() - started}ms)`);
    if (res.status !== 200) anyFail = true;
  } catch (error) {
    console.log(`${id} ${url} => ERROR ${error && error.message ? error.message : error}`);
    anyFail = true;
  }
}
console.log(anyFail ? 'LIVE FAIL' : 'LIVE PASS');
process.exit(anyFail ? 1 : 0);
