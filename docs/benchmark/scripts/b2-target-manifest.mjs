#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [runId, scriptName, scenario, fixtureState] = process.argv.slice(2);
const allowed = new Set(['b2-load.js','b2-order-pages.js','b2-product-pages.js','b2-guest-merge.js','b2-probes.js','b2-replay.js','b2-replay-after-state.js','b2-race.js','b2-contention.js']);
if (!/^b2-[A-Za-z0-9-]+$/.test(runId || '') || !allowed.has(scriptName)
    || !/^BM-\d{2}$/.test(scenario || '') || !/^[a-z0-9_-]+$/.test(fixtureState || ''))
  throw new Error('Usage: b2-target-manifest.mjs <b2-run-id> <b2-script.js> <BM-ID> <fixture-state>');
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const fixture = JSON.parse(readFileSync('docs/benchmark/scripts/generated/b2-fixture.json', 'utf8'));
const directory = resolve(`docs/benchmark/results/${runId}`);
mkdirSync(directory, { recursive: true });
const manifest = `run_id: ${runId}
status: READY
phase: B2
scenario_id: ${scenario}
prepared_at_utc: ${new Date().toISOString()}
implementation_revision: ${execFileSync('git', ['rev-parse','HEAD'], { encoding: 'utf8' }).trim()}
script: docs/benchmark/scripts/${scriptName}
script_sha256: ${sha(`docs/benchmark/scripts/${scriptName}`)}
target_runner_sha256: ${sha('docs/benchmark/scripts/b2-target-run.mjs')}
target_summary_sha256: ${sha('docs/benchmark/scripts/b2-target-summary.mjs')}
build_sha256: ${sha('build.gradle.kts')}
lock_sampler_sha256: ${sha('docs/benchmark/scripts/b2-lock-sampler.mjs')}
lock_summary_sha256: ${sha('docs/benchmark/scripts/b2-lock-summary.mjs')}
hot_lock_sha256: ${sha('docs/benchmark/scripts/b2-hot-lock.mjs')}
fixture_adapter_sha256: ${sha('docs/benchmark/scripts/b2-fixture.mjs')}
fixture_sql_sha256: ${fixture.metadata.seedSqlSha256}
contract_sha256: ${sha('../docs-minimal/SolutionArchitecture/api-contract/openapi.yaml')}
database: marketplace_benchmark_b0
fixture_state: ${fixtureState}
profile: ${process.env.B2_TARGET_PROFILE || 'targeted'}
target_mode: ${process.env.B2_TARGET_MODE || 'none'}
target_vus: ${process.env.B2_TARGET_VUS || 'none'}
smoke_vus: ${process.env.B2_TARGET_SMOKE_VUS || 'none'}
refresh_base_seconds: ${process.env.B2_TARGET_REFRESH_BASE || 'none'}
refresh_step_seconds: ${process.env.B2_TARGET_REFRESH_STEP || 'none'}
warmup_seconds: ${process.env.B2_TARGET_WARMUP || 'none'}
measurement_seconds: ${process.env.B2_TARGET_MEASUREMENT || 'none'}
offered_iterations_per_second: ${process.env.B2_TARGET_RATE || 'none'}
lock_sampler_interval_ms: ${process.env.B2_LOCK_INTERVAL_MS || 'none'}
hot_lock_seconds: ${process.env.B2_HOT_LOCK_SECONDS || 'none'}
synthetic_data_only: true
earliest_expiry_review_at_utc: 2026-12-30T00:00:00Z
retain_through_release_review: true
automatic_deletion: false
authorized_disposition_required: true
database_limits: {cpu: 2, memory_mib: 2048, effective_swap_mib: 0}
app_heap_mib: 1024
versions: {jdk: "21.0.12.1", spring_boot_declared_in_frozen_build: "3.5.16", postgres: "18.6", k6: "2.3.0"}
artifacts: [raw.json, summary.json, k6.log, reconciliation.txt]
`;
writeFileSync(`${directory}/manifest.yaml`, manifest, { flag: 'wx', mode: 0o600 });
process.stdout.write(`Prepared ${directory}/manifest.yaml\n`);
