#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [runId, stage, rateText, secondsText] = process.argv.slice(2);
const rate = Number(rateText);
const seconds = Number(secondsText);
const precedingR = process.env.B2_PRECEDING_R_RUN_ID || 'none';
const baselineStockDelta = Number(process.env.B2_BASELINE_STOCK_DELTA || 0);
if (!/^b2-[A-Za-z0-9-]+$/.test(runId || '') || !['R','2R'].includes(stage)
    || !Number.isInteger(rate) || rate < 1 || !Number.isInteger(seconds) || seconds < 1)
  throw new Error('Usage: b2-manifest.mjs <b2-run-id> <R|2R> <rate> <measurement-seconds>');
if (stage === '2R' && (!/^b2-[A-Za-z0-9-]+$/.test(precedingR) || !Number.isInteger(baselineStockDelta) || baselineStockDelta < 0))
  throw new Error('2R requires B2_PRECEDING_R_RUN_ID and B2_BASELINE_STOCK_DELTA');
const fixture = JSON.parse(readFileSync('docs/benchmark/scripts/generated/b2-fixture.json', 'utf8'));
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const directory = resolve(`docs/benchmark/results/${runId}`);
mkdirSync(directory, { recursive: true });
const manifest = `run_id: ${runId}
status: READY
phase: B2
scenario_ids: [BM-01, BM-03, BM-04, BM-05, BM-07, BM-08, BM-10]
prepared_at_utc: ${new Date().toISOString()}
manifest_prepared_before_run: true
implementation_revision: ${revision}
script_sha256: ${sha('docs/benchmark/scripts/b2-load.js')}
runner_sha256: ${sha('docs/benchmark/scripts/b2-run.mjs')}
fixture_adapter_sha256: ${sha('docs/benchmark/scripts/b2-fixture.mjs')}
pg_activity_sampler_sha256: ${sha('docs/benchmark/scripts/b2-pg-activity.mjs')}
fixture_sql_sha256: ${fixture.metadata.seedSqlSha256}
contract_sha256: ${sha('../docs-minimal/SolutionArchitecture/api-contract/openapi.yaml')}
baseline_run_ids: [b0-run-1-20261129T114900Z, b0-run-2-20261129T190400Z, b0-run-3-20261129T191800Z]
shipped_operation_ids: [logIn, registerMember, listCategories, listProducts, getProduct, getOwnProduct, updateOwnStock, getOwnCart, setCartLine, removeCartLine, placeCodOrder, getOwnOrder, listOwnOrders, cancelUnpaidOrder, listOwnSellerOrders, markOwnOrderPaid, createOwnCheckoutAddress, listOwnCheckoutAddresses]
correctness_gate: "./gradlew test integrationTest checkoutRed; BUILD SUCCESSFUL in 2m55s, 2026-11-29 before B2"
versions: {jdk: "21.0.12.1", spring_boot: "3.5.16", postgres: "18.6", k6: "2.3.0"}
database: marketplace_benchmark_b0
migration: v2
preceding_R_run_id: ${precedingR}
baseline_stock_delta_units: ${baselineStockDelta}
fixture_seed: ${fixture.metadata.seed}
fixture_counts: {members: ${fixture.metadata.counts.members}, sellers: ${fixture.metadata.counts.sellers}, categories: ${fixture.metadata.counts.categories}, products: ${fixture.metadata.counts.products}, variants: ${fixture.metadata.counts.variants}, historical_orders: ${fixture.metadata.counts.historicalOrders}, historical_lines: ${fixture.metadata.counts.historicalOrderLines}, synthetic_admins: 1}
workload: {mix_iterations: "70 discovery / 20 cart-read / 10 checkout-lifecycle", frozen_R_iterations_per_second: 5, stage: ${stage}, offered_iterations_per_second: ${rate}, warmup_seconds: 120, measurement_seconds: ${seconds}, preallocated_vus: 30, max_vus: 30, jwt_refresh_base_seconds: 450, jwt_refresh_step_seconds: 8, jwt_refresh_latest_threshold_seconds: 682, auth_requests_tagged_separately: true}
environment: {os_arch: "${process.platform}/${process.arch}", cpu_model: "Intel Core i3-1000NG4 1.10GHz", generator_host: same_host_as_app_and_db, network: loopback_plain_http, application_profile: dev, management_bind: "127.0.0.1:8081", management_auth: active_admin_jwt, hikari_pool_size_timeout: application_default_unmeasured}
limits: {db_cpu: 2, db_memory_mib: 2048, db_effective_swap_mib: 0, jvm_heap_mib: 1024, app_memory_limit: not_configured}
laboratory_stop: {database_disk_free_below_percent: 20, database_memory_above_percent_for_60s: 90, app_memory_above_percent_for_60s: unavailable_no_process_limit, unexpected_errors_above_percent_for_60s: 5, p99_above_ms_for_60s: 5000, any_invariant_failure: immediate}
instrumentation: {private_actuator_interval_seconds: 15, postgres_activity_interval_seconds: 5, postgres_activity_start: before_warmup, postgres_activity_fields: [active, idle, idle_in_transaction, lock_wait, max_idle_transaction_age_seconds, max_lock_wait_transaction_age_seconds]}
artifacts: [raw.json, summary.json, resource.ndjson, metrics.ndjson, pg-activity-sample.ndjson, k6.log, runner.json, reconciliation.txt, analysis.json]
`;
writeFileSync(`${directory}/manifest.yaml`, manifest, { flag: 'wx', mode: 0o600 });
process.stdout.write(`Prepared ${directory}/manifest.yaml\n`);
