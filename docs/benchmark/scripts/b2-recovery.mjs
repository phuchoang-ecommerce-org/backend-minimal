#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { resolve } from 'node:path';

const [runId, secondsText, precedingRunId] = process.argv.slice(2);
const seconds = Number(secondsText || 300);
if (!/^b2-[A-Za-z0-9-]+$/.test(runId || '') || !Number.isInteger(seconds) || seconds < 1
    || !/^b2-[A-Za-z0-9-]+$/.test(precedingRunId || ''))
  throw new Error('Usage: b2-recovery.mjs <b2-run-id> <seconds=300> <preceding-R-or-2R-run-id>');
const dir = resolve(`docs/benchmark/results/${runId}`);
mkdirSync(dir, { recursive: true });
const manifestPath = `${dir}/manifest.yaml`;
if (seconds !== 300 || !existsSync(manifestPath)) throw new Error('B2 recovery setup BLOCKED: pre-run 300s manifest required');
const manifest = readFileSync(manifestPath, 'utf8');
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
if (![ `run_id: ${runId}\nstatus: READY`, `recovery_script_sha256: ${sha('docs/benchmark/scripts/b2-recovery.mjs')}`,
  `metrics_script_sha256: ${sha('docs/benchmark/scripts/b1-metrics.mjs')}`,
  `preceding_stage_run_id: ${precedingRunId}`, `preceding_stage: ${precedingRunId.endsWith('-2R') ? '2R' : 'R'}`,
  'database: marketplace_benchmark_b0', 'seconds: 300', 'application_business_traffic: none' ].every((part) => manifest.includes(part)))
  throw new Error('B2 recovery setup BLOCKED: manifest hashes or controls differ');
const appPid = Number(process.env.B2_APP_PID || 0);
function output(program, args) {
  const result = spawnSync(program, args, { encoding: 'utf8', timeout: 10000 });
  return result.status === 0 ? result.stdout.trim() : null;
}
const statsProbe = output('docker', ['stats','--no-stream','--format','{{.CPUPerc}}|{{.MemPerc}}','marketplace-codex-dev-db-1']);
const diskProbe = output('docker', ['exec','marketplace-codex-dev-db-1','df','-P','/var/lib/postgresql']);
const quota = output('docker', ['inspect','--format','{{.HostConfig.NanoCpus}}|{{.HostConfig.Memory}}|{{.HostConfig.MemorySwap}}','marketplace-codex-dev-db-1']);
const appProbe = appPid ? output('ps', ['-p',String(appPid),'-o','comm=']) : null;
if (!statsProbe || !diskProbe || !appProbe?.includes('java') || quota !== '2000000000|2147483648|2147483648')
  throw new Error('B2 recovery setup BLOCKED: DB, disk, quota, or app probe unavailable');
writeFileSync(`${dir}/preflight.json`, `${JSON.stringify({ atUtc:new Date().toISOString(), manifestHashesAndControls:'MATCH',
  dbQuota:quota, dbStatsProbe:'OK', dbDiskProbe:'OK', appJavaPid:appPid },null,2)}\n`, { flag:'wx', mode:0o600 });
const metricFile = `${dir}/metrics.ndjson`;
const sampler = spawn('node', ['docs/benchmark/scripts/b1-metrics.mjs'], {
  env: { ...process.env, B1_METRICS_FILE: metricFile, B1_DURATION_SECONDS: String(seconds), B1_INTERVAL_SECONDS: '15' },
  stdio: ['ignore','ignore','pipe'],
});
let samplerDone = false;
const samplerExitPromise = new Promise((resolveExit) => sampler.on('exit', (code) => { samplerDone = true; resolveExit(code); }));
let samplerError = '';
sampler.stderr.on('data', (chunk) => { samplerError += chunk.toString(); });
const startedAt = Date.now();
let recoveryError = null;
try {
while (Date.now() - startedAt < seconds * 1000) {
  if (samplerDone && Date.now() - startedAt < (seconds - 15) * 1000) throw new Error('B2 recovery metrics sampler stopped early');
  const at = new Date().toISOString();
  const stats = output('docker', ['stats','--no-stream','--format','{{.CPUPerc}}|{{.MemPerc}}','marketplace-codex-dev-db-1']);
  const disk = output('docker', ['exec','marketplace-codex-dev-db-1','df','-P','/var/lib/postgresql']);
  const activity = output('docker', ['exec','marketplace-codex-dev-db-1','psql','-At','-U','marketplace_dev','-d','marketplace_benchmark_b0','-c',
    "SELECT count(*) FILTER (WHERE state='idle in transaction'),count(*) FILTER (WHERE wait_event_type='Lock') FROM pg_stat_activity WHERE datname=current_database()"]);
  const rss = appPid ? output('ps', ['-p',String(appPid),'-o','rss=']) : null;
  if (!stats || !disk || !activity || rss === null) throw new Error('B2 recovery probe disappeared');
  const diskFields = disk.split('\n').at(-1).trim().split(/\s+/);
  const [dbCpu, dbMemory] = stats.split('|').map((part) => Number(part.replace('%','')));
  const [stranded, blocked] = activity.split('|').map(Number);
  const row = { at, dbCpuPercent: dbCpu, dbMemoryPercent: dbMemory,
    diskFreePercent: 100 - Number(diskFields[4].replace('%','')),
    appRssMiB: Number(rss) / 1024, strandedTransactions: stranded, blockedSessions: blocked };
  appendFileSync(`${dir}/resource.ndjson`, `${JSON.stringify(row)}\n`, { mode: 0o600 });
  await delay(15000);
}
} catch (error) { recoveryError = error; sampler.kill('SIGINT'); }
const samplerExit = await samplerExitPromise;
const end = { runId, startedAtUtc: new Date(startedAt).toISOString(), endedAtUtc: new Date().toISOString(),
  precedingRunId, seconds, samplerExit, samplerError: samplerError ? 'metric sampler error (details withheld)' : null };
writeFileSync(`${dir}/runner.json`, `${JSON.stringify(end,null,2)}\n`, { mode: 0o600 });
if (recoveryError) throw recoveryError;
if (samplerExit !== 0) throw new Error('B2 recovery metrics sampler failed');
process.stdout.write(`B2 recovery ${runId}: ${seconds}s observed\n`);
