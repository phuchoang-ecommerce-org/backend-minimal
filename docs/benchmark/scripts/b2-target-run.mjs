#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, openSync, closeSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.umask(0o077);

const [runId, scriptName] = process.argv.slice(2);
const allowed = new Set(['b2-load.js','b2-order-pages.js','b2-product-pages.js','b2-guest-merge.js','b2-probes.js','b2-replay.js','b2-replay-after-state.js','b2-race.js','b2-contention.js']);
if (!/^b2-[A-Za-z0-9-]+$/.test(runId || '') || !allowed.has(scriptName))
  throw new Error('Usage: b2-target-run.mjs <b2-run-id> <approved-b2-script.js>');
const directory = resolve(`docs/benchmark/results/${runId}`);
const manifest = readFileSync(`${directory}/manifest.yaml`, 'utf8');
const script = `docs/benchmark/scripts/${scriptName}`;
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const fixture = JSON.parse(readFileSync('docs/benchmark/scripts/generated/b2-fixture.json', 'utf8'));
const appPid = Number(process.env.B2_APP_PID || 0);
const quota = spawnSync('docker', ['inspect','--format','{{.HostConfig.NanoCpus}}|{{.HostConfig.Memory}}|{{.HostConfig.MemorySwap}}',
  'marketplace-codex-dev-db-1'], { encoding: 'utf8', timeout: 10000 });
const stats = spawnSync('docker', ['stats','--no-stream','--format','{{.CPUPerc}}|{{.MemPerc}}',
  'marketplace-codex-dev-db-1'], { encoding: 'utf8', timeout: 10000 });
const disk = spawnSync('docker', ['exec','marketplace-codex-dev-db-1','df','-P','/var/lib/postgresql'],
  { encoding: 'utf8', timeout: 10000 });
const app = spawnSync('ps', ['-p', String(appPid), '-o', 'comm='], { encoding: 'utf8', timeout: 10000 });
const revision = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 10000 });
const flags = spawnSync('jcmd', [String(appPid), 'VM.flags'], { encoding: 'utf8', timeout: 10000 });
const jvmVersion = spawnSync('jcmd', [String(appPid), 'VM.version'], { encoding: 'utf8', timeout: 10000 });
const k6Version = spawnSync('k6', ['version'], { encoding: 'utf8', timeout: 10000 });
const postgresVersion = spawnSync('docker', ['exec','marketplace-codex-dev-db-1','psql','-At','-U',
  'marketplace_dev','-d','marketplace_benchmark_b0','-c','SHOW server_version'],
{ encoding: 'utf8', timeout: 10000 });
const listenerPids = (port) => {
  const result = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp'],
    { encoding: 'utf8', timeout: 10000 });
  return result.status === 0 ? result.stdout.split('\n').filter((line) => /^p\d+$/.test(line))
    .map((line) => Number(line.slice(1))) : [];
};
const appOwnsBothPorts = listenerPids(8080).includes(appPid) && listenerPids(8081).includes(appPid);
const initialHeapBytes = Number(flags.stdout?.match(/-XX:InitialHeapSize=(\d+)/)?.[1] || 0);
const maxHeapBytes = Number(flags.stdout?.match(/-XX:MaxHeapSize=(\d+)/)?.[1] || 0);
const required = [`run_id: ${runId}\nstatus: READY`, `script: ${script}`, `script_sha256: ${sha(script)}`,
  `implementation_revision: ${revision.stdout.trim()}`,
  `target_runner_sha256: ${sha('docs/benchmark/scripts/b2-target-run.mjs')}`,
  `target_summary_sha256: ${sha('docs/benchmark/scripts/b2-target-summary.mjs')}`,
  `build_sha256: ${sha('build.gradle.kts')}`,
  `lock_sampler_sha256: ${sha('docs/benchmark/scripts/b2-lock-sampler.mjs')}`,
  `lock_summary_sha256: ${sha('docs/benchmark/scripts/b2-lock-summary.mjs')}`,
  `hot_lock_sha256: ${sha('docs/benchmark/scripts/b2-hot-lock.mjs')}`,
  `fixture_adapter_sha256: ${sha('docs/benchmark/scripts/b2-fixture.mjs')}`,
  `fixture_sql_sha256: ${fixture.metadata.seedSqlSha256}`,
  `contract_sha256: ${sha('../docs-minimal/SolutionArchitecture/api-contract/openapi.yaml')}`,
  'database: marketplace_benchmark_b0', 'synthetic_data_only: true',
  `fixture_state: ${process.env.B2_TARGET_FIXTURE_STATE || 'none'}`,
  `profile: ${process.env.B2_TARGET_PROFILE || 'targeted'}`,
  `target_mode: ${process.env.B2_TARGET_MODE || 'none'}`,
  `target_vus: ${process.env.B2_TARGET_VUS || 'none'}`,
  `smoke_vus: ${process.env.B2_TARGET_SMOKE_VUS || 'none'}`,
  `refresh_base_seconds: ${process.env.B2_TARGET_REFRESH_BASE || 'none'}`,
  `refresh_step_seconds: ${process.env.B2_TARGET_REFRESH_STEP || 'none'}`,
  `warmup_seconds: ${process.env.B2_TARGET_WARMUP || 'none'}`,
  `measurement_seconds: ${process.env.B2_TARGET_MEASUREMENT || 'none'}`,
  `offered_iterations_per_second: ${process.env.B2_TARGET_RATE || 'none'}`,
  `lock_sampler_interval_ms: ${process.env.B2_LOCK_INTERVAL_MS || 'none'}`,
  `hot_lock_seconds: ${process.env.B2_HOT_LOCK_SECONDS || 'none'}`];
if (!required.every((line) => manifest.includes(line)) || quota.status !== 0
    || quota.stdout.trim() !== '2000000000|2147483648|2147483648'
    || stats.status !== 0 || !stats.stdout.trim() || disk.status !== 0 || !disk.stdout.includes('/var/lib/postgresql')
    || revision.status !== 0 || app.status !== 0 || !app.stdout.includes('java')
    || !appOwnsBothPorts || flags.status !== 0 || jvmVersion.status !== 0
    || !jvmVersion.stdout.includes('21.0.12.1') || k6Version.status !== 0
    || !k6Version.stdout.includes('v2.3.0') || postgresVersion.status !== 0
    || postgresVersion.stdout.trim() !== '18.6' || initialHeapBytes !== 268435456
    || maxHeapBytes !== 1073741824 || existsSync(`${directory}/raw.json`))
  throw new Error('B2 targeted setup BLOCKED: manifest, quota, Java PID, or empty raw path did not match');
writeFileSync(`${directory}/preflight.json`, `${JSON.stringify({ atUtc: new Date().toISOString(),
  manifestHashesAndControls: 'MATCH', dbQuota: quota.stdout.trim(), dbStatsProbe: 'OK',
  dbDiskProbe: 'OK', appJavaPid: appPid, appOwnsPorts: [8080, 8081],
  initialHeapBytes, maxHeapBytes,
  versionsVerified: { jdk: '21.0.12.1', postgres: '18.6', k6: '2.3.0',
    springBoot: '3.5.16 declared in frozen build.gradle.kts' } }, null, 2)}\n`,
{ flag: 'wx', mode: 0o600 });
const logFd = openSync(`${directory}/k6.log`, 'wx', 0o600);
const args = ['run', '-e', `RUN_ID=${runId}`, '-e', `RESULTS_DIR=${directory}`,
  '-e', `FIXTURE_FILE=${resolve('docs/benchmark/scripts/generated/b2-fixture.json')}`];
if (process.env.B2_TARGET_MODE) args.push('-e', `MODE=${process.env.B2_TARGET_MODE}`);
if (process.env.B2_TARGET_VUS) args.push('-e', `VUS=${process.env.B2_TARGET_VUS}`);
if (process.env.B2_TARGET_PROFILE) args.push('-e', `PROFILE=${process.env.B2_TARGET_PROFILE}`);
if (process.env.B2_TARGET_SMOKE_VUS) args.push('-e', `SMOKE_VUS=${process.env.B2_TARGET_SMOKE_VUS}`);
if (process.env.B2_TARGET_REFRESH_BASE) args.push('-e', `REFRESH_BASE_SECONDS=${process.env.B2_TARGET_REFRESH_BASE}`);
if (process.env.B2_TARGET_REFRESH_STEP) args.push('-e', `REFRESH_STEP_SECONDS=${process.env.B2_TARGET_REFRESH_STEP}`);
if (process.env.B2_TARGET_WARMUP) args.push('-e', `WARMUP_SECONDS=${process.env.B2_TARGET_WARMUP}`);
if (process.env.B2_TARGET_MEASUREMENT) args.push('-e', `MEASUREMENT_SECONDS=${process.env.B2_TARGET_MEASUREMENT}`);
if (process.env.B2_TARGET_RATE) args.push('-e', `RATE=${process.env.B2_TARGET_RATE}`);
if (scriptName === 'b2-load.js') args.push('-e', 'PREALLOCATED_VUS=30', '-e', 'MAX_VUS=30');
args.push('--out', `json=${directory}/raw.json`, script);
const boundedSeconds = Number(process.env.B2_TARGET_WARMUP || 0) + Number(process.env.B2_TARGET_MEASUREMENT || 0);
const result = spawnSync('k6', args, { stdio: ['ignore', logFd, logFd], timeout: Math.max(180000, boundedSeconds * 1000 + 120000) });
closeSync(logFd);
writeFileSync(`${directory}/runner.json`, `${JSON.stringify({ runId, script, mode: process.env.B2_TARGET_MODE || null,
  vus: process.env.B2_TARGET_VUS || null, k6ExitCode: result.status, signal: result.signal,
  endedAtUtc: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${runId}: k6 exit ${result.status}, signal ${result.signal || 'none'}\n`);
if (result.error) throw result.error;
process.exitCode = result.status || 0;
