#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: b2-gate.mjs <result-dir>');
const runner = JSON.parse(readFileSync(`${dir}/runner.json`, 'utf8'));
const summary = JSON.parse(readFileSync(`${dir}/summary.json`, 'utf8'));
const analysis = JSON.parse(readFileSync(`${dir}/analysis.json`, 'utf8'));
const preflight = JSON.parse(readFileSync(`${dir}/preflight.json`, 'utf8'));
const metrics = JSON.parse(readFileSync(`${dir}/metrics-summary.json`, 'utf8'));
const resourceRows = readFileSync(`${dir}/resource.ndjson`, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  .filter((row) => row.at >= analysis.measurementFirstUtc && row.at <= analysis.measurementLastUtc);
const pgRows = readFileSync(`${dir}/pg-activity-sample.ndjson`, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
const pgMeasured = pgRows.filter((row) => row.atUtc >= analysis.measurementFirstUtc && row.atUtc <= analysis.measurementLastUtc);
const pgActivityComplete = pgMeasured.length >= 175
  && pgRows.length >= 195
  && pgRows.every((row, index) => index === 0 || Date.parse(row.atUtc) - Date.parse(pgRows[index - 1].atUtc) <= 10000)
  && Date.parse(pgMeasured[0]?.atUtc) - Date.parse(analysis.measurementFirstUtc) <= 10000
  && Date.parse(analysis.measurementLastUtc) - Date.parse(pgMeasured.at(-1)?.atUtc) <= 10000
  && pgMeasured.every((row) => ['active','idle','idleInTransaction','lockWait'].every((field) => Number.isFinite(row[field])))
  && pgMeasured.every((row, index) => index === 0 || Date.parse(row.atUtc) - Date.parse(pgMeasured[index - 1].atUtc) <= 10000);
const resourceFields = ['dbCpuPercent','dbMemoryPercent','diskFreePercent','generatorCpuPercent','generatorRssMiB'];
const probesComplete = resourceRows.length >= 58 && resourceRows.every((row) => resourceFields.every((field) =>
  typeof row[field] === 'number' && Number.isFinite(row[field])))
  && resourceRows.every((row, index) => index === 0 || Date.parse(row.at) - Date.parse(resourceRows[index - 1].at) <= 30000);
const lines = readFileSync(`${dir}/reconciliation.txt`, 'utf8').split('\n');
const values = lines.find((line) => /^\s*\d+\s*\|/.test(line))?.split('|').map((cell) => Number(cell.trim()));
if (!values || values.length !== 13 || values.some((value) => !Number.isFinite(value)))
  throw new Error('Missing numeric PostgreSQL reconciliation row');
const [created,cancelled,retained,expectedStock,actualStock,...mismatches] = values;
const checks = {
  k6ExitedZero: runner.k6ExitCode === 0 && runner.stopEvent === null,
  preflightMatched: preflight.manifestHashesAndWorkload === 'MATCH' && preflight.dbStatsProbe === 'OK'
    && preflight.dbDiskProbe === 'OK' && preflight.appJavaPid > 0
    && Number.isFinite(Date.parse(preflight.pgActivityFirstSampleAtUtc)),
  fullWindow: analysis.observedMeasurementSeconds >= runner.measurementSeconds - 2,
  offeredStartsAccounted: (summary.metrics.iterations?.values?.count ?? 0)
    + (summary.metrics.dropped_iterations?.values?.count ?? 0)
    >= runner.rate * (runner.warmupSeconds + runner.measurementSeconds) - 1,
  probesContinuous: probesComplete && resourceRows.every((row) => row.diskFreePercent >= 20),
  postgresActivityContinuous: pgActivityComplete,
  privateMetricsCovered: metrics.samples >= 58 && metrics.poolPendingMax !== null && metrics.poolTimeoutDelta !== null,
  droppedZero: summary.metrics.dropped_iterations?.values?.count === 0,
  assertionsGreen: summary.metrics.checks?.values?.fails === 0 && summary.metrics.b2_invariant_failures?.values?.count === 0,
  unexpectedZero: summary.metrics.b2_unexpected_failure_rate?.values?.rate === 0,
  measurementSampleAdequate: analysis.completedIterations >= runner.rate * runner.measurementSeconds - 10,
  generatorCpuHeadroom: analysis.resourceMax.generatorCpuPercent !== null && analysis.resourceMax.generatorCpuPercent < 90,
  ordersPartition: created === cancelled + retained,
  checkoutResponsesReconciled: created === analysis.checkout201AllStages,
  stockReconciled: expectedStock === actualStock,
  persistenceMismatchesZero: mismatches.every((value) => value === 0),
};
const status = Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL';
const dbHighCpuSamples = resourceRows.filter((row) => row.dbCpuPercent >= 190).length;
const report = { runId: runner.runId, stage: runner.stage, status, checks,
  manualReview: { dbHighCpuSamples, resourceSamples: resourceRows.length,
    postgresActivitySamples: pgMeasured.length,
    hostCpuMedianPercent: metrics.hostCpuMedianPercent ?? null,
    hostCpuMaxPercent: metrics.hostCpuMaxPercent ?? null,
    hostCpuSamplesAtLeast90Percent: metrics.hostCpuSamplesAtLeast90Percent ?? null,
    poolPendingMax: metrics.poolPendingMax, poolTimeoutDelta: metrics.poolTimeoutDelta,
    lockWaitP95Ms: null, commitP95Ms: null, appMemoryPercent: null,
    appRssInterpretation: 'unmeasured_macos_ps_inconsistent_with_actuator_heap',
    note: 'Review DB CPU sequence, pool, lock instrumentation gaps, and generator headroom before 2R.' },
  reconciliation: { created,cancelled,retained,expectedStock,actualStock,mismatches } };
writeFileSync(`${dir}/gate.json`, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify({ runId: runner.runId, status, checks })}\n`);
if (status !== 'PASS') process.exitCode = 1;
