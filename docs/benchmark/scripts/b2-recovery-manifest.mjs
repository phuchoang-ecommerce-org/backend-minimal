#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [runId, precedingRunId] = process.argv.slice(2);
if (!/^b2-recovery-[A-Za-z0-9-]+$/.test(runId || '') || !/^b2-run-[A-Za-z0-9-]+$/.test(precedingRunId || ''))
  throw new Error('Usage: b2-recovery-manifest.mjs <recovery-run-id> <preceding-R-run-id>');
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const precedingStage = precedingRunId.endsWith('-2R') ? '2R' : 'R';
const directory = resolve(`docs/benchmark/results/${runId}`);
mkdirSync(directory, { recursive: true });
const manifest = `run_id: ${runId}
status: READY
phase: B2
scenario_id: BM-10
preceding_stage_run_id: ${precedingRunId}
preceding_stage: ${precedingStage}
prepared_at_utc: ${new Date().toISOString()}
implementation_revision: ${execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()}
recovery_script_sha256: ${sha('docs/benchmark/scripts/b2-recovery.mjs')}
metrics_script_sha256: ${sha('docs/benchmark/scripts/b1-metrics.mjs')}
database: marketplace_benchmark_b0
seconds: 300
application_business_traffic: none
evidence_scope: pool_resource_and_transaction_cleanup_only
baseline_latency_throughput_return: unmeasured_without_business_probe
database_limits: {cpu: 2, memory_mib: 2048, effective_swap_mib: 0}
artifacts: [resource.ndjson, metrics.ndjson, runner.json, reconciliation.txt]
`;
writeFileSync(`${directory}/manifest.yaml`, manifest, { flag:'wx', mode:0o600 });
process.stdout.write(`Prepared ${directory}/manifest.yaml\n`);
