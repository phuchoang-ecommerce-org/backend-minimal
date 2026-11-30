#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.umask(0o077);
const [runId, scale] = process.argv.slice(2);
if (!/^b2-[A-Za-z0-9-]+$/.test(runId || '') || !['small','scaled'].includes(scale))
  throw new Error('Usage: b2-plan-run.mjs <b2-run-id> <small|scaled>');
const dir = resolve(`docs/benchmark/results/${runId}`);
const manifest = readFileSync(`${dir}/manifest.yaml`, 'utf8');
const seedPath = scale === 'small' ? 'docs/benchmark/scripts/generated/b0-seed.sql'
  : 'docs/benchmark/scripts/generated/b2-scaled/b0-seed.sql';
const fixturePath = scale === 'small' ? 'docs/benchmark/scripts/generated/b0-fixture.json'
  : 'docs/benchmark/scripts/generated/b2-scaled/b0-fixture.json';
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const version = spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8',timeout:10000});
const expected = [`run_id: ${runId}\nstatus: READY`, `scale: ${scale}`,
  `implementation_revision: ${version.stdout.trim()}`, `build_sha256: ${sha('build.gradle.kts')}`,
  `plan_sql_sha256: ${sha('docs/benchmark/scripts/b2-plans.sql')}`,
  `plan_runner_sha256: ${sha('docs/benchmark/scripts/b2-plan-run.mjs')}`,
  `plan_summary_sha256: ${sha('docs/benchmark/scripts/b2-plan-summary.mjs')}`,
  `fixture_sql_sha256: ${sha(seedPath)}`, `fixture_metadata_sha256: ${sha(fixturePath)}`,
  `contract_sha256: ${sha('../docs-minimal/SolutionArchitecture/api-contract/openapi.yaml')}`,
  `expected_historical_orders: ${fixture.metadata.counts.historicalOrders}`,
  `expected_historical_lines: ${fixture.metadata.counts.historicalOrderLines}`,
  `expected_sellers: ${fixture.metadata.counts.sellers}`,
  `expected_categories: ${fixture.metadata.counts.categories}`,
  `expected_products: ${fixture.metadata.counts.products}`,
  `expected_variants: ${fixture.metadata.counts.variants}`,
  'expected_published_products: 9600',
  `expected_active_sellers: ${fixture.metadata.counts.sellers}`,
  'database: marketplace_benchmark_b0', 'data_scope: synthetic_only'];
if (version.status !== 0 || !expected.every((item) => manifest.includes(item)) || existsSync(`${dir}/plans-first.txt`))
  throw new Error('B2 plan setup BLOCKED: pre-run manifest/hashes/scale do not match');
const probe = (args,input) => spawnSync('docker',args,{encoding:'utf8',timeout:30000,input,maxBuffer:16*1024*1024});
const quota = probe(['inspect','--format','{{.HostConfig.NanoCpus}}|{{.HostConfig.Memory}}|{{.HostConfig.MemorySwap}}',
  'marketplace-codex-dev-db-1']);
const counts = probe(['compose','exec','-T','db','psql','-At','-U','marketplace_dev','-d',
  'marketplace_benchmark_b0','-c',`SELECT (SELECT count(*) FROM marketplace.customer_order),
  (SELECT count(*) FROM marketplace.order_line),
  (SELECT count(*) FROM marketplace.customer_order WHERE idempotency_key LIKE 'b2-%'),
  (SELECT count(*) FROM marketplace.seller_shop),
  (SELECT count(*) FROM marketplace.category),
  (SELECT count(*) FROM marketplace.product),
  (SELECT count(*) FROM marketplace.variant),
  (SELECT count(*) FROM marketplace.product WHERE published),
  (SELECT count(*) FROM marketplace.seller_shop WHERE status='ACTIVE')`]);
const postgresVersion = probe(['compose','exec','-T','db','psql','-At','-U','marketplace_dev','-d',
  'marketplace_benchmark_b0','-c','SHOW server_version']);
const expectedCounts = `${fixture.metadata.counts.historicalOrders}|${fixture.metadata.counts.historicalOrderLines}|0|${fixture.metadata.counts.sellers}|${fixture.metadata.counts.categories}|${fixture.metadata.counts.products}|${fixture.metadata.counts.variants}|9600|${fixture.metadata.counts.sellers}`;
if (quota.status !== 0 || quota.stdout.trim() !== '2000000000|2147483648|2147483648'
    || counts.status !== 0 || counts.stdout.trim() !== expectedCounts
    || postgresVersion.status !== 0 || postgresVersion.stdout.trim() !== '18.6')
  throw new Error('B2 plan setup BLOCKED: DB quota, fresh fixture counts, or PostgreSQL version mismatch');
writeFileSync(`${dir}/preflight.json`, `${JSON.stringify({ atUtc: new Date().toISOString(),
  manifestHashesAndControls: 'MATCH', dbQuota: quota.stdout.trim(), observedCounts: counts.stdout.trim(),
  postgresVersion: postgresVersion.stdout.trim(), planParameters: 'literal-parameter diagnostic',
  jdbcGenericPlanMode: 'unmeasured' },null,2)}\n`, { flag:'wx', mode:0o600 });
const started = Date.now();
const input = readFileSync('docs/benchmark/scripts/b2-plans.sql');
const plan = (pass) => {
  const result = probe(['compose','exec','-T','db','psql','-v','ON_ERROR_STOP=1','-U','marketplace_dev',
    '-d','marketplace_benchmark_b0'], input);
  writeFileSync(`${dir}/plans-${pass}.txt`, result.stdout || '', { flag:'wx', mode:0o600 });
  return result;
};
const first = plan('first');
const warm = first.status === 0 ? plan('warm') : null;
writeFileSync(`${dir}/runner.json`, `${JSON.stringify({ runId, scale, startedAtUtc:new Date(started).toISOString(),
  endedAtUtc:new Date().toISOString(), firstPsqlExitCode:first.status,
  warmPsqlExitCode:warm?.status ?? null, elapsedMs:Date.now()-started,
  firstStderr:first.status === 0 ? null : (first.stderr || '').slice(0,1000),
  warmStderr:warm?.status === 0 ? null : (warm?.stderr || '').slice(0,1000),
  cacheInterpretation:'first observed after fixture ANALYZE vs immediate repeated pass; no cold-cache guarantee' },null,2)}\n`,
{ flag:'wx', mode:0o600 });
if (first.status !== 0 || warm?.status !== 0) throw new Error('B2 first or warm plan pass failed');
process.stdout.write(`${runId}: first and immediate repeat plan SQL completed in ${Date.now()-started} ms\n`);
