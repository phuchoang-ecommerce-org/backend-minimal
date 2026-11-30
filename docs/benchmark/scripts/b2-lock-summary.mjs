#!/usr/bin/env node
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const [dir, intervalText] = process.argv.slice(2);
const requestedIntervalMs = Number(intervalText);
if (!dir || !Number.isInteger(requestedIntervalMs) || requestedIntervalMs < 100)
  throw new Error('Usage: b2-lock-summary.mjs <result-dir> <requested-interval-ms>');
const rows = readFileSync(`${dir}/lock-samples.ndjson`, 'utf8').trim().split('\n').filter(Boolean)
  .map((line) => JSON.parse(line));
const runner = JSON.parse(readFileSync(`${dir}/runner.json`, 'utf8'));
const conflictOperations = runner.script?.endsWith('/b2-race.js')
  ? new Set(['cancelUnpaidOrder','markOwnOrderPaid']) : new Set(['placeCodOrder']);
const time = (value) => Date.parse(value);
const gaps = rows.slice(1).map((row, index) => time(row.atUtc) - time(rows[index].atUtc));
let firstConflictStart = null;
let lastConflictEnd = null;
for await (const line of createInterface({ input: createReadStream(`${dir}/raw.json`) })) {
  let row;
  try { row = JSON.parse(line); } catch { continue; }
  if (row.type !== 'Point' || row.metric !== 'http_req_duration'
      || !conflictOperations.has(row.data?.tags?.operation)) continue;
  const end = time(row.data.time);
  const start = end - row.data.value;
  firstConflictStart = Math.min(firstConflictStart ?? start, start);
  lastConflictEnd = Math.max(lastConflictEnd ?? end, end);
}
const conflictSamples = rows.filter((row) => firstConflictStart !== null
  && time(row.atUtc) >= firstConflictStart && time(row.atUtc) <= lastConflictEnd);
const sampledLockWait = (list) => list.reduce((sum, row) => sum + row.sessions.filter((session) =>
  session.waitType === 'Lock' || session.blockers?.length > 0).length, 0);
const report = {
  requestedIntervalMs, samples: rows.length, firstUtc: rows[0]?.atUtc ?? null,
  lastUtc: rows.at(-1)?.atUtc ?? null, maxGapMs: gaps.length ? Math.max(...gaps) : null,
  medianGapMs: gaps.length ? gaps.sort((a,b) => a-b)[Math.floor(gaps.length/2)] : null,
  conflictWindowFirstUtc: firstConflictStart === null ? null : new Date(firstConflictStart).toISOString(),
  conflictWindowLastUtc: lastConflictEnd === null ? null : new Date(lastConflictEnd).toISOString(),
  samplesWithinConflictWindow: conflictSamples.length,
  sampledLockWaitSessionsAll: sampledLockWait(rows),
  sampledLockWaitSessionsWithinConflictWindow: conflictSamples.length ? sampledLockWait(conflictSamples) : null,
  conflictWindowBracketed: firstConflictStart !== null && rows.length > 1
    && time(rows[0].atUtc) <= firstConflictStart && time(rows.at(-1).atUtc) >= lastConflictEnd,
  lockObservationAdequate: conflictSamples.length > 0 && firstConflictStart !== null
    && time(rows[0].atUtc) <= firstConflictStart && time(rows.at(-1).atUtc) >= lastConflictEnd,
  limitation: 'Sampled waits and blockers only; a sub-cadence lock wait can be missed',
};
writeFileSync(`${dir}/lock-summary.json`, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify(report)}\n`);
