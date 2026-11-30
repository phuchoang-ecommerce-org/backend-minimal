#!/usr/bin/env node
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: b2-target-summary.mjs <result-dir>');
const runner = JSON.parse(readFileSync(`${dir}/runner.json`, 'utf8'));
const summary = JSON.parse(readFileSync(`${dir}/summary.json`, 'utf8'));
const byOperation = new Map();
const group = (tags) => tags.operation || tags.variant || tags.name || 'unlabeled';
for await (const line of createInterface({ input: createReadStream(`${dir}/raw.json`) })) {
  let row;
  try { row = JSON.parse(line); } catch { continue; }
  if (row.type !== 'Point' || !['http_req_duration','http_reqs'].includes(row.metric)) continue;
  const key = group(row.data.tags || {});
  if (!byOperation.has(key)) byOperation.set(key, { durations: [], statuses: {} });
  const value = byOperation.get(key);
  if (row.metric === 'http_req_duration') value.durations.push(row.data.value);
  else {
    const status = String(row.data.tags?.status ?? 'unknown');
    value.statuses[status] = (value.statuses[status] || 0) + row.data.value;
  }
}
const percentile = (sorted,p) => sorted.length ? sorted[Math.min(sorted.length-1,Math.ceil(p*sorted.length)-1)] : null;
const operations = Object.fromEntries(Array.from(byOperation, ([name,value]) => {
  const durations = value.durations.sort((a,b) => a-b);
  return [name,{ requests: Object.values(value.statuses).reduce((a,b)=>a+b,0), statuses:value.statuses,
    latencySamples:durations.length, p50Ms:percentile(durations,.5), p95Ms:percentile(durations,.95),
    p99Ms:percentile(durations,.99), maxMs:durations.at(-1) ?? null,
    tailInterpretation:durations.length < 100 ? 'diagnostic_insufficient_for_stable_p99' : 'sampled' }];
}));
const report = { runId:runner.runId, script:runner.script, k6ExitCode:runner.k6ExitCode,
  checks:summary.metrics.checks?.values ?? null, iterations:summary.metrics.iterations?.values?.count ?? null,
  operations, status:runner.k6ExitCode === 0 && summary.metrics.checks?.values?.fails === 0 ? 'PASS' : 'FAIL',
  note:'HTTP latency distribution is descriptive; tiny targeted bursts do not establish capacity percentiles' };
writeFileSync(`${dir}/target-summary.json`, `${JSON.stringify(report,null,2)}\n`, { mode:0o600 });
process.stdout.write(`${JSON.stringify({runId:report.runId,status:report.status,checks:report.checks,
  operationCounts:Object.fromEntries(Object.entries(operations).map(([name,value])=>[name,value.requests]))})}\n`);
if (report.status !== 'PASS') process.exitCode=1;
