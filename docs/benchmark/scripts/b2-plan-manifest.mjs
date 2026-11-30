#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [runId, scale] = process.argv.slice(2);
if (!/^b2-[A-Za-z0-9-]+$/.test(runId || '') || !['small','scaled'].includes(scale))
  throw new Error('Usage: b2-plan-manifest.mjs <b2-run-id> <small|scaled>');
const seedPath = scale === 'small' ? 'docs/benchmark/scripts/generated/b0-seed.sql'
  : 'docs/benchmark/scripts/generated/b2-scaled/b0-seed.sql';
const fixturePath = scale === 'small' ? 'docs/benchmark/scripts/generated/b0-fixture.json'
  : 'docs/benchmark/scripts/generated/b2-scaled/b0-fixture.json';
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
const orders = fixture.metadata.counts.historicalOrders;
const lines = fixture.metadata.counts.historicalOrderLines;
const dir = resolve(`docs/benchmark/results/${runId}`);
mkdirSync(dir, { recursive: true });
const manifest = `run_id: ${runId}
status: READY
phase: B2
scenario_ids: [BM-01, BM-04, BM-07, BM-09]
prepared_at_utc: ${new Date().toISOString()}
implementation_revision: ${execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()}
build_sha256: ${sha('build.gradle.kts')}
plan_sql_sha256: ${sha('docs/benchmark/scripts/b2-plans.sql')}
plan_runner_sha256: ${sha('docs/benchmark/scripts/b2-plan-run.mjs')}
plan_summary_sha256: ${sha('docs/benchmark/scripts/b2-plan-summary.mjs')}
fixture_sql_sha256: ${sha(seedPath)}
fixture_metadata_sha256: ${sha(fixturePath)}
contract_sha256: ${sha('../docs-minimal/SolutionArchitecture/api-contract/openapi.yaml')}
database: marketplace_benchmark_b0
scale: ${scale}
expected_historical_orders: ${orders}
expected_historical_lines: ${lines}
expected_sellers: ${fixture.metadata.counts.sellers}
expected_categories: ${fixture.metadata.counts.categories}
expected_products: ${fixture.metadata.counts.products}
expected_variants: ${fixture.metadata.counts.variants}
expected_published_products: 9600
expected_active_sellers: ${fixture.metadata.counts.sellers}
data_scope: synthetic_only
earliest_expiry_review_at_utc: 2026-12-30T00:00:00Z
retain_through_release_review: true
automatic_deletion: false
authorized_disposition_required: true
mutation: read_only_explain_analyze_select
versions: {postgres: "18.6", spring_boot_declared_in_frozen_build: "3.5.16"}
limits: {db_cpu: 2, db_memory_mib: 2048, effective_swap_mib: 0}
plan_scope: primary_page_JDBC_SQL_shapes_with_literal_parameters_not_verified_generic_prepared_plans
cache_control: first_observed_after_fixture_ANALYZE_vs_immediate_repeat_no_cold_cache_guarantee
artifacts: [manifest.yaml, preflight.json, plans-first.txt, plans-first.json, plans-warm.txt, plans-warm.json, runner.json, checksums.sha256]
`;
writeFileSync(`${dir}/manifest.yaml`, manifest, { flag: 'wx', mode: 0o600 });
process.stdout.write(`Prepared ${dir}/manifest.yaml\n`);
