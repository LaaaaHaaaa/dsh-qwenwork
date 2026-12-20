// 真实接口冒烟：用已登录凭据走插件实际 createTaskCenter 路径拉取任务列表（只读）。
// 无凭据时自动跳过（不算失败）。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import './_peer-resolve.mjs';
import { dshHome, repoFile } from './_paths.mjs';

const credPath = path.join(dshHome, '.credentials.yaml');
if (!fs.existsSync(credPath)) { console.log('SKIP (no credential file)'); process.exit(0); }

let token;
try {
  const yamlPath = path.join(dshHome, 'profiles', 'web', 'node_modules', 'yaml', 'dist', 'index.js');
  const yaml = await import(pathToFileURL(yamlPath).href);
  const doc = yaml.parse(fs.readFileSync(credPath, 'utf8'));
  token = doc?.records?.['llm-qwenwork/cn']?.payload?.token;
} catch (e) {
  console.log('SKIP (cannot parse credentials)', e.message);
  process.exit(0);
}
if (typeof token !== 'string' || token.length < 30) { console.log('SKIP (no cn token)'); process.exit(0); }

const tasksMod = await import(repoFile('src', 'tasks.js'));
const runtime = { getValidCredential: async () => ({ token }) };
const tc = tasksMod.createTaskCenter({ runtimes: new Map([['cn', runtime]]), fetchImpl: globalThis.fetch });

try {
  const listing = await tc.listTasks('cn');
  console.log('LIVE task-center list OK');
  console.log('  campaign:', listing.campaign.name, '| status:', listing.campaign.status);
  console.log('  tasks:', listing.tasks.length, '| summary:', JSON.stringify(listing.summary));
  const first = listing.tasks.find((x) => x.state === 'available') || listing.tasks[0];
  if (first) {
    console.log('  sample task:', first.name, '| state:', first.state, '| reward:', first.rewardPoints, '| launch.web:', first.launch.web.slice(0, 70));
  }
  console.log('LIVE task-center PASS');
  process.exit(0);
} catch (e) {
  console.log('LIVE task-center FAIL:', e.message, e.code || '');
  process.exit(1);
}
