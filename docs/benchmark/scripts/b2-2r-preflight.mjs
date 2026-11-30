#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';

const [runId, precedingR] = process.argv.slice(2);
if (!/^b2-[A-Za-z0-9-]+$/.test(runId || '') || !/^b2-[A-Za-z0-9-]+$/.test(precedingR || ''))
  throw new Error('Usage: b2-2r-preflight.mjs <2R-run-id> <preceding-R-run-id>');
const dir = `docs/benchmark/results/${runId}`;
const priorDir = `docs/benchmark/results/${precedingR}`;
const manifest = readFileSync(`${dir}/manifest.yaml`, 'utf8');
const priorGate = JSON.parse(readFileSync(`${priorDir}/gate.json`, 'utf8'));
const priorRunner = JSON.parse(readFileSync(`${priorDir}/runner.json`, 'utf8'));
const priorActualStock = priorGate.reconciliation.actualStock;
const [database, stockText] = readFileSync(`${dir}/prestage-stock.txt`, 'utf8').trim().split('|');
const currentStock = Number(stockText);
const checks = { manifestReady:manifest.includes(`run_id: ${runId}\nstatus: READY`),
  stageAndRate:manifest.includes('stage: 2R') && manifest.includes('offered_iterations_per_second: 10')
    && manifest.includes('measurement_seconds: 900'),
  precedingRunMatches:manifest.includes(`preceding_R_run_id: ${precedingR}`),
  precedingRPassed:priorGate.status === 'PASS' && Object.values(priorGate.checks).every(Boolean)
    && priorRunner.stage === 'R' && priorRunner.rate === 5,
  disposableDatabase:database === 'marketplace_benchmark_b0',
  stockBaselineMatches:currentStock === priorActualStock
    && manifest.includes(`baseline_stock_delta_units: ${currentStock}`) };
if (!Object.values(checks).every(Boolean)) throw new Error(`2R setup BLOCKED: ${JSON.stringify(checks)}`);
writeFileSync(`${dir}/stage-preflight.json`,`${JSON.stringify({ atUtc:new Date().toISOString(),
  precedingR, precedingRHealth:'PASS', preStageStockDeltaUnits:currentStock, checks },null,2)}\n`,
  {flag:'wx',mode:0o600});
process.stdout.write(`2R stage preflight MATCH: ${runId}, prior ${precedingR}, stock baseline ${currentStock}\n`);
