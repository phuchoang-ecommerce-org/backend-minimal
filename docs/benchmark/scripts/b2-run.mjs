#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, openSync, closeSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.umask(0o077);

const [runId, stage, rateText, secondsText] = process.argv.slice(2);
if (!/^b2-[A-Za-z0-9-]+$/.test(runId || '') || !['R', '2R'].includes(stage))
  throw new Error('Usage: b2-run.mjs <b2-run-id> <R|2R> <rate> <measurement-seconds>');
const rate = Number(rateText);
const seconds = Number(secondsText);
const warmupSeconds = Number(process.env.B2_WARMUP_SECONDS || 120);
if (!Number.isInteger(rate) || rate < 1 || !Number.isInteger(seconds) || seconds < 1)
  throw new Error('rate and measurement-seconds must be positive integers');
if (!Number.isInteger(warmupSeconds) || warmupSeconds < 120) throw new Error('B2 measurement requires at least 120s warm-up');
const resultDir = resolve(`docs/benchmark/results/${runId}`);
if (existsSync(`${resultDir}/raw.json`)) throw new Error('Result directory already has raw data');
const manifestPath = `${resultDir}/manifest.yaml`;
if (!existsSync(manifestPath))
  throw new Error('B2 setup BLOCKED: pre-created READY manifest for this run is required');
const manifest = readFileSync(manifestPath, 'utf8');
const fixture = JSON.parse(readFileSync('docs/benchmark/scripts/generated/b2-fixture.json', 'utf8'));
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const match = (needle) => manifest.includes(needle);
const expected = [
  `run_id: ${runId}\nstatus: READY`, `script_sha256: ${hash('docs/benchmark/scripts/b2-load.js')}`,
  `runner_sha256: ${hash('docs/benchmark/scripts/b2-run.mjs')}`,
  `fixture_adapter_sha256: ${hash('docs/benchmark/scripts/b2-fixture.mjs')}`,
  `pg_activity_sampler_sha256: ${hash('docs/benchmark/scripts/b2-pg-activity.mjs')}`,
  `fixture_sql_sha256: ${fixture.metadata.seedSqlSha256}`,
  `contract_sha256: ${hash('../docs-minimal/SolutionArchitecture/api-contract/openapi.yaml')}`,
  `stage: ${stage}`, `offered_iterations_per_second: ${rate}`, `measurement_seconds: ${seconds}`,
  `warmup_seconds: ${warmupSeconds}`, 'preallocated_vus: 30', 'max_vus: 30',
  'jwt_refresh_base_seconds: 450', 'jwt_refresh_step_seconds: 8',
  'database: marketplace_benchmark_b0', 'migration: v2',
];
if (!expected.every(match)) throw new Error('B2 setup BLOCKED: manifest hashes or workload controls differ from execution');
mkdirSync(resultDir, { recursive: true });
const pgSamplePath = `${resultDir}/pg-activity-sample.ndjson`;
if (!existsSync(pgSamplePath)) throw new Error('B2 setup BLOCKED: PostgreSQL activity sampler must start before warm-up');
const pgFirst = JSON.parse(readFileSync(pgSamplePath, 'utf8').split('\n')[0]);
if (!Number.isFinite(Date.parse(pgFirst.atUtc)) || Date.now() - Date.parse(pgFirst.atUtc) > 15000
    || !['active', 'idle', 'idleInTransaction', 'lockWait'].every((key) => Number.isFinite(pgFirst[key])))
  throw new Error('B2 setup BLOCKED: PostgreSQL activity first sample missing, stale, or invalid');
const raw = `${resultDir}/raw.json`;
const log = `${resultDir}/k6.log`;
const appPid = Number(process.env.B2_APP_PID || 0);
const probeStats = output(['docker', 'stats', '--no-stream', '--format', '{{.CPUPerc}}|{{.MemPerc}}|{{.MemUsage}}', 'marketplace-codex-dev-db-1']);
const probeDisk = output(['docker', 'exec', 'marketplace-codex-dev-db-1', 'df', '-P', '/var/lib/postgresql']);
const probeApp = appPid ? output(['ps', '-p', String(appPid), '-o', 'comm=']) : null;
const listenerPids = (port) => (output(['lsof', '-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp']) || '')
  .split('\n').filter((line) => /^p\d+$/.test(line)).map((line) => Number(line.slice(1)));
const appOwnsBothPorts = listenerPids(8080).includes(appPid) && listenerPids(8081).includes(appPid);
const jvmFlags = appPid ? output(['jcmd', String(appPid), 'VM.flags']) : null;
const initialHeapBytes = Number(jvmFlags?.match(/-XX:InitialHeapSize=(\d+)/)?.[1] || 0);
const maxHeapBytes = Number(jvmFlags?.match(/-XX:MaxHeapSize=(\d+)/)?.[1] || 0);
const quota = output(['docker', 'inspect', '--format', '{{.HostConfig.NanoCpus}}|{{.HostConfig.Memory}}|{{.HostConfig.MemorySwap}}', 'marketplace-codex-dev-db-1']);
if (!probeStats || !probeDisk || !probeApp?.includes('java') || !appOwnsBothPorts
    || initialHeapBytes !== 268435456 || maxHeapBytes !== 1073741824
    || quota !== '2000000000|2147483648|2147483648')
  throw new Error('B2 setup BLOCKED: DB probes, port-owning backend JVM/heap, or quota unavailable');
writeFileSync(`${resultDir}/preflight.json`, `${JSON.stringify({ atUtc: new Date().toISOString(), manifestHashesAndWorkload: 'MATCH', dbQuota: quota,
  dbStatsProbe: 'OK', dbDiskProbe: 'OK', appJavaPid: appPid, appOwnsPorts: [8080, 8081],
  initialHeapBytes, maxHeapBytes, appRssInterpretation: 'unmeasured_macos_ps_below_actuator_heap',
  pgActivityFirstSampleAtUtc: pgFirst.atUtc }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
const logFd = openSync(log, 'w', 0o600);
const child = spawn('k6', [
  'run', '-e', `RUN_ID=${runId}`, '-e', `RESULTS_DIR=${resultDir}`,
  '-e', `FIXTURE_FILE=${resolve('docs/benchmark/scripts/generated/b2-fixture.json')}`,
  '-e', 'PROFILE=load', '-e', `STAGE=${stage}`, '-e', `RATE=${rate}`,
  '-e', 'PREALLOCATED_VUS=30', '-e', 'MAX_VUS=30',
  '-e', 'REFRESH_BASE_SECONDS=450', '-e', 'REFRESH_STEP_SECONDS=8',
  '-e', `WARMUP_SECONDS=${warmupSeconds}`, '-e', `MEASUREMENT_SECONDS=${seconds}`,
  '--out', `json=${raw}`, 'docs/benchmark/scripts/b2-load.js',
], { stdio: ['ignore', logFd, logFd] });
closeSync(logFd);
const samples = [];
let rawOffset = 0;
let fragment = '';
let stopEvent = null;

function output(args) {
  const result = spawnSync(args[0], args.slice(1), { encoding: 'utf8', timeout: 10000 });
  return result.status === 0 ? result.stdout.trim() : null;
}
function numeric(value) { const parsed = Number(value); return value === null || value === undefined || value === '' || !Number.isFinite(parsed) ? null : parsed; }

function collectRaw(now) {
  if (!existsSync(raw)) return;
  const fd = openSync(raw, 'r');
  try {
    const { size } = statSync(raw);
    if (size <= rawOffset) return;
    const buffer = Buffer.alloc(size - rawOffset);
    readSync(fd, buffer, 0, buffer.length, rawOffset);
    rawOffset = size;
    const lines = `${fragment}${buffer.toString('utf8')}`.split('\n');
    fragment = lines.pop() || '';
    for (const line of lines) {
      try {
        const row = JSON.parse(line);
        if (row.type !== 'Point' || !row.data?.time) continue;
        const time = Date.parse(row.data.time);
        if (row.metric === 'b2_invariant_failures' && row.data.value > 0)
          stop('invariant_failure', now);
        if (row.metric === 'b2_unexpected_failure_rate' || (row.metric === 'http_req_duration' && row.data.tags?.stage !== 'auth'))
          samples.push({ time, metric: row.metric, value: row.data.value });
      } catch (_) { /* Retain raw evidence; malformed lines cannot count as valid samples. */ }
    }
    while (samples.length && samples[0].time < now - 60000) samples.shift();
  } finally { closeSync(fd); }
}

function stop(reason, now, detail = null) {
  if (stopEvent) return;
  stopEvent = { at: new Date(now).toISOString(), reason, detail };
  writeFileSync(`${resultDir}/stop-event.json`, `${JSON.stringify(stopEvent, null, 2)}\n`, { mode: 0o600 });
  child.kill('SIGINT');
}

function sample() {
  const now = Date.now();
  collectRaw(now);
  const stats = output(['docker', 'stats', '--no-stream', '--format', '{{.CPUPerc}}|{{.MemPerc}}|{{.MemUsage}}', 'marketplace-codex-dev-db-1']);
  const disk = output(['docker', 'exec', 'marketplace-codex-dev-db-1', 'df', '-P', '/var/lib/postgresql']);
  const appRssKiB = appPid ? numeric(output(['ps', '-p', String(appPid), '-o', 'rss='])) : null;
  const generatorCpuPercent = numeric(output(['ps', '-p', String(child.pid), '-o', '%cpu=']));
  const generatorRssKiB = numeric(output(['ps', '-p', String(child.pid), '-o', 'rss=']));
  const dbParts = stats?.split('|') || [];
  const diskFields = disk?.split('\n').at(-1)?.trim().split(/\s+/);
  const diskFreePercent = diskFields ? 100 - Number(diskFields[4]?.replace('%', '')) : null;
  const recentErrors = samples.filter((point) => point.metric === 'b2_unexpected_failure_rate');
  const errorPercent = recentErrors.length ? 100 * recentErrors.filter((point) => point.value > 0).length / recentErrors.length : null;
  const durations = samples.filter((point) => point.metric === 'http_req_duration').map((point) => point.value).sort((a,b) => a-b);
  const p99Ms = durations.length ? durations[Math.ceil(durations.length * 0.99) - 1] : null;
  const row = { at: new Date(now).toISOString(), dbCpuPercent: numeric(dbParts[0]?.replace('%', '')),
    dbMemoryPercent: numeric(dbParts[1]?.replace('%', '')), diskFreePercent, appRssMiB: appRssKiB === null ? null : appRssKiB / 1024,
    generatorCpuPercent, generatorRssMiB: generatorRssKiB === null ? null : generatorRssKiB / 1024,
    windowUnexpectedPercent: errorPercent, windowP99Ms: p99Ms, windowSamples: durations.length };
  appendFileSync(`${resultDir}/resource.ndjson`, `${JSON.stringify(row)}\n`, { mode: 0o600 });
  if (diskFreePercent !== null && diskFreePercent < 20) stop('database_disk_below_20_percent', now, diskFreePercent);
  if (row.dbMemoryPercent > 90) {
    if (!sample.dbMemorySince) sample.dbMemorySince = now;
    if (now - sample.dbMemorySince >= 60000) stop('database_memory_above_90_percent', now, row.dbMemoryPercent);
  } else sample.dbMemorySince = null;
  // No app process/container memory limit is configured: RSS is evidence, not a 90% threshold.
  if (recentErrors.length >= 10 && errorPercent > 5) {
    if (!sample.errorSince) sample.errorSince = now;
    if (now - sample.errorSince >= 60000) stop('unexpected_errors_above_5_percent_for_60s', now, errorPercent);
  } else sample.errorSince = null;
  if (durations.length >= 10 && p99Ms > 5000) {
    if (!sample.p99Since) sample.p99Since = now;
    if (now - sample.p99Since >= 60000) stop('p99_above_5_seconds_for_60s', now, p99Ms);
  } else sample.p99Since = null;
}

const interval = setInterval(sample, 15000);
sample();
child.on('exit', (code, signal) => {
  clearInterval(interval);
  sample();
  writeFileSync(`${resultDir}/runner.json`, `${JSON.stringify({ runId, stage, rate, warmupSeconds,
    measurementSeconds: seconds, preallocatedVus: 30, maxVus: 30, k6ExitCode: code, k6Signal: signal,
    jwtRefreshBaseSeconds: 450, jwtRefreshStepSeconds: 8,
    stopEvent }, null, 2)}\n`, { mode: 0o600 });
  process.stdout.write(`B2 ${stage}: ${runId} k6 exit ${code}, stop ${stopEvent?.reason || 'none'}\n`);
  process.exitCode = code || (stopEvent ? 1 : 0);
});
