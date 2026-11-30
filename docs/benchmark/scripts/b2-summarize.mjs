#!/usr/bin/env node
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: b2-summarize.mjs <result-dir>');
const runner = JSON.parse(readFileSync(`${dir}/runner.json`, 'utf8'));
const summary = JSON.parse(readFileSync(`${dir}/summary.json`, 'utf8'));
const operations = new Map();
const journeys = new Map();
const responseByteSamples = new Map();
const allHttpDurations = [];
const readHttpDurations = [];
const writeHttpDurations = [];
const counts = { businessRequests: 0, authRequests: 0, businessTimeouts: 0, businessUnexpected: 0, expectedConflicts: 0, createdOrders: 0, checkout201AllStages: 0, authRefreshRequests: 0, authRefreshEvents: 0 };
let measuredFirstMs = null;
let measuredLastMs = null;
const sample = (map, key, value) => {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
};
for await (const line of createInterface({ input: createReadStream(`${dir}/raw.json`) })) {
  let row;
  try { row = JSON.parse(line); } catch (_) { continue; }
  if (row.type !== 'Point') continue;
  const tags = row.data.tags || {};
  if (row.metric === 'b2_auth_refresh') { counts.authRefreshRequests += row.data.value; counts.authRefreshEvents++; }
  if (row.metric === 'http_reqs') {
    if (tags.operation === 'placeCodOrder' && tags.status === '201') counts.checkout201AllStages += row.data.value;
    if (tags.stage === 'auth') counts.authRequests += row.data.value;
    if (tags.stage === runner.stage) { counts.businessRequests += row.data.value; if (tags.status === '0') counts.businessTimeouts += row.data.value; }
  }
  if (tags.stage !== runner.stage) continue;
  const at = Date.parse(row.data.time);
  if (Number.isFinite(at)) { measuredFirstMs = Math.min(measuredFirstMs ?? at, at); measuredLastMs = Math.max(measuredLastMs ?? at, at); }
  if (row.metric === 'b2_operation_duration') sample(operations, tags.operation, row.data.value);
  if (row.metric === 'b2_journey_duration') sample(journeys, tags.operation, row.data.value);
  if (row.metric === 'b2_response_bytes') sample(responseByteSamples, tags.operation, row.data.value);
  if (row.metric === 'http_req_duration') {
    allHttpDurations.push(row.data.value);
    if (tags.method === 'GET') readHttpDurations.push(row.data.value);
    else writeHttpDurations.push(row.data.value);
    if (tags.operation === 'changedBodyConflict') sample(operations, 'changedBodyConflict', row.data.value);
  }
  if (row.metric === 'b2_unexpected_failure_rate') counts.businessUnexpected += row.data.value;
  if (row.metric === 'b2_expected_conflicts') counts.expectedConflicts += row.data.value;
  if (row.metric === 'b2_created_orders') counts.createdOrders += row.data.value;
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * p;
  const floor = Math.floor(position);
  const fraction = position - floor;
  return sorted[floor] + ((sorted[Math.min(floor + 1, sorted.length - 1)] - sorted[floor]) * fraction);
}
function describe(values) {
  const sorted = values.sort((a,b) => a-b);
  return { samples: sorted.length, p50Ms: percentile(sorted, 0.5), p95Ms: percentile(sorted, 0.95),
    p99Ms: percentile(sorted, 0.99), maxMs: sorted.at(-1) ?? null };
}
const resources = readFileSync(`${dir}/resource.ndjson`, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  .filter((row) => measuredFirstMs !== null && Date.parse(row.at) >= measuredFirstMs && Date.parse(row.at) <= measuredLastMs);
const completedFullStage = runner.k6ExitCode === 0 && runner.stopEvent === null;
const observedMeasurementSeconds = measuredFirstMs === null ? 0 : Math.max(0, (measuredLastMs - measuredFirstMs) / 1000);
const maxima = (field) => {
  const numbers = resources.map((row) => row[field]).filter((value) => typeof value === 'number' && Number.isFinite(value));
  return numbers.length ? Math.max(...numbers) : null;
};
const measured = {
  runId: runner.runId, stage: runner.stage, rate: runner.rate, durationSeconds: runner.measurementSeconds,
  completedFullStage, observedMeasurementSeconds,
  measurementFirstUtc: measuredFirstMs === null ? null : new Date(measuredFirstMs).toISOString(),
  measurementLastUtc: measuredLastMs === null ? null : new Date(measuredLastMs).toISOString(),
  plannedOfferedIterations: runner.rate * runner.measurementSeconds,
  offeredIterations: completedFullStage ? runner.rate * runner.measurementSeconds : null,
  completedIterations: Array.from(journeys.values()).reduce((sum, values) => sum + values.length, 0),
  droppedIterationsAllStages: summary.metrics.dropped_iterations?.values?.count ?? null,
  checksFailedAllStages: summary.metrics.checks?.values?.fails ?? null,
  ...counts,
  businessRequestsPerSecond: completedFullStage ? counts.businessRequests / runner.measurementSeconds : null,
  observedBusinessRequestsPerSecond: observedMeasurementSeconds > 0 ? counts.businessRequests / observedMeasurementSeconds : null,
  unexpectedPercent: counts.businessRequests ? counts.businessUnexpected * 100 / counts.businessRequests : null,
  operations: Object.fromEntries(Array.from(operations, ([name, values]) => [name, describe(values)])),
  journeys: Object.fromEntries(Array.from(journeys, ([name, values]) => [name, describe(values)])),
  responseBytes: Object.fromEntries(Array.from(responseByteSamples, ([name, values]) => {
    const stats = describe(values);
    return [name, { samples: stats.samples, p50Bytes: stats.p50Ms, p95Bytes: stats.p95Ms,
      p99Bytes: stats.p99Ms, maxBytes: stats.maxMs }];
  })),
  combinedHttp: { all: describe(allHttpDurations), read: describe(readHttpDurations), write: describe(writeHttpDurations) },
  resourceMax: { dbCpuPercent: maxima('dbCpuPercent'), dbMemoryPercent: maxima('dbMemoryPercent'),
    generatorCpuPercent: maxima('generatorCpuPercent'), generatorRssMiB: maxima('generatorRssMiB'),
    appRssMiB: maxima('appRssMiB'), windowP99Ms: maxima('windowP99Ms') },
};
writeFileSync(`${dir}/analysis.json`, `${JSON.stringify(measured, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify({ runId: measured.runId, offered: measured.offeredIterations,
  completed: measured.completedIterations, dropped: measured.droppedIterationsAllStages,
  checksFailed: measured.checksFailedAllStages, createdOrders: measured.createdOrders,
  unexpected: measured.businessUnexpected, requestsPerSecond: measured.businessRequestsPerSecond })}\n`);
