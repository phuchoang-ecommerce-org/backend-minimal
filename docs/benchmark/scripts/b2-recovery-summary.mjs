#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: b2-recovery-summary.mjs <result-dir>');
const runner = JSON.parse(readFileSync(`${dir}/runner.json`, 'utf8'));
const manifest = readFileSync(`${dir}/manifest.yaml`, 'utf8');
const precedingStage = manifest.match(/^preceding_stage: (.+)$/m)?.[1] ?? null;
const precedingAnalysis = runner.precedingRunId
  ? JSON.parse(readFileSync(`docs/benchmark/results/${runner.precedingRunId}/analysis.json`, 'utf8')) : null;
const gapSeconds = precedingAnalysis?.measurementLastUtc
  ? (Date.parse(runner.startedAtUtc) - Date.parse(precedingAnalysis.measurementLastUtc)) / 1000 : null;
const preflight = JSON.parse(readFileSync(`${dir}/preflight.json`, 'utf8'));
const metrics = JSON.parse(readFileSync(`${dir}/metrics-summary.json`, 'utf8'));
const resources = readFileSync(`${dir}/resource.ndjson`, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
const sql = readFileSync(`${dir}/reconciliation.txt`, 'utf8');
const final = sql.match(/\n\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\n/);
const maxGapSeconds = Math.max(0, ...resources.slice(1).map((row, i) =>
  (Date.parse(row.at) - Date.parse(resources[i].at)) / 1000));
const checks = { preflightMatch: preflight.manifestHashesAndControls === 'MATCH',
  full300Seconds: runner.seconds === 300 && Date.parse(runner.endedAtUtc) - Date.parse(runner.startedAtUtc) >= 300000,
  samplerExitZero: runner.samplerExit === 0 && !runner.samplerError,
  resourcesContinuous: resources.length >= 18 && maxGapSeconds <= 20
    && resources.every((row) => ['dbCpuPercent','dbMemoryPercent','diskFreePercent','strandedTransactions','blockedSessions']
      .every((field) => Number.isFinite(row[field]))),
  noStrandedTransactions: resources.every((row) => row.strandedTransactions === 0),
  noBlockedSessions: resources.every((row) => row.blockedSessions === 0),
  metricsContinuous: metrics.samples >= 20 && metrics.poolActiveMax === 0 && metrics.poolPendingMax === 0
    && metrics.poolTimeoutDelta === 0,
  finalSqlClear: Boolean(final) && final.slice(1).map(Number).every((value, index) => index === 3 || value === 0) };
const report = { runId:runner.runId, observedSeconds:(Date.parse(runner.endedAtUtc)-Date.parse(runner.startedAtUtc))/1000,
  precedingRunId:runner.precedingRunId ?? null, precedingStage, gapAfterMeasuredStageSeconds:gapSeconds,
  resourceSamples:resources.length, metricSamples:metrics.samples, maxResourceGapSeconds:maxGapSeconds,
  firstResourceUtc:resources[0]?.at ?? null, lastResourceUtc:resources.at(-1)?.at ?? null,
  dbCpuMaxPercent:Math.max(...resources.map((row)=>row.dbCpuPercent)),
  dbMemoryMaxPercent:Math.max(...resources.map((row)=>row.dbMemoryPercent)),
  poolActiveMax:metrics.poolActiveMax, poolPendingMax:metrics.poolPendingMax,
  hostCpuMedianPercent:metrics.hostCpuMedianPercent, appCpuMaxPercent:metrics.appCpuMaxPercent,
  appMemoryPercent:null, baselineApiLatencyReturn:null, baselineApiThroughputReturn:null,
  checks, cleanupStatus:Object.values(checks).every(Boolean)?'PASS':'FAIL',
  overallRecoveryStatus:precedingStage === '2R' && gapSeconds !== null && gapSeconds <= 60
    ? 'INCONCLUSIVE_no_business_latency_or_throughput_probe'
    : 'INCONCLUSIVE_no_business_probe_or_delayed_start' };
writeFileSync(`${dir}/analysis.json`, `${JSON.stringify(report,null,2)}\n`, { mode:0o600 });
process.stdout.write(`${JSON.stringify({runId:report.runId,cleanupStatus:report.cleanupStatus,checks})}\n`);
if (report.cleanupStatus !== 'PASS') process.exitCode=1;
