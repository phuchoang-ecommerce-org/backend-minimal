#!/usr/bin/env node
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const [dir, startUtc, endUtc] = process.argv.slice(2);
const start = Date.parse(startUtc);
const end = Date.parse(endUtc);
if (!dir || !Number.isFinite(start) || !Number.isFinite(end) || end <= start)
  throw new Error('Usage: b2-spike-summary.mjs <result-dir> <start-utc> <end-utc>');
const operations = new Map();
const drops = [];
let authRefreshEvents = 0;
let authRefreshRequests = 0;
const authDurations = [];
for await (const line of createInterface({ input: createReadStream(`${dir}/raw.json`) })) {
  let row;
  try { row = JSON.parse(line); } catch { continue; }
  if (row.type !== 'Point' || !row.data?.time) continue;
  const time = Date.parse(row.data.time);
  if (time < start || time > end) continue;
  if (row.metric === 'dropped_iterations') drops.push(new Date(time).toISOString());
  if (row.metric === 'b2_auth_refresh') { authRefreshEvents++; authRefreshRequests += row.data.value; }
  if (row.metric === 'http_req_duration' && row.data.tags?.stage === 'auth') authDurations.push(row.data.value);
  if (row.metric !== 'http_req_duration' || row.data.tags?.stage === 'auth') continue;
  const operation = row.data.tags?.operation || row.data.tags?.name || 'unknown';
  if (!operations.has(operation)) operations.set(operation, []);
  operations.get(operation).push(row.data.value);
}
const percentile = (values, p) => values[Math.ceil(values.length * p) - 1] ?? null;
const report = { startUtc, endUtc, droppedArrivalsUtc: drops, authRefreshEvents, authRefreshRequests,
  authHttpSamples: authDurations.length, authHttpMaxMs: authDurations.length ? Math.max(...authDurations) : null,
  operations: Object.fromEntries([...operations].sort(([a], [b]) => a.localeCompare(b)).map(([name, values]) => {
    values.sort((a, b) => a - b);
    return [name, { samples: values.length, p95Ms: percentile(values, 0.95), maxMs: values.at(-1) }];
  })) };
writeFileSync(`${dir}/spike-summary.json`, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify({ drops: drops.length, operationCount: operations.size })}\n`);
