#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: b2-pg-summary.mjs <result-dir>');
const analysis = JSON.parse(readFileSync(`${dir}/analysis.json`, 'utf8'));
const rows = readFileSync(`${dir}/pg-activity-sample.ndjson`, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
const measured = rows.filter((row) => row.atUtc >= analysis.measurementFirstUtc && row.atUtc <= analysis.measurementLastUtc);
const maximum = (field) => {
  const numbers = measured.map((row) => row[field]).filter((value) => Number.isFinite(value));
  return numbers.length ? Math.max(...numbers) : null;
};
const report = { samplesAll: rows.length, samplesMeasured: measured.length,
  firstUtc: rows[0]?.atUtc ?? null, lastUtc: rows.at(-1)?.atUtc ?? null,
  activeMax: maximum('active'), idleInTransactionMax: maximum('idleInTransaction'),
  lockWaitMax: maximum('lockWait'), lockWaitNonzeroSamples: measured.filter((row) => row.lockWait > 0).length,
  maxIdleTransactionAgeSeconds: maximum('maxIdleTransactionAgeSeconds'),
  maxLockWaitTransactionAgeSeconds: maximum('maxLockWaitTransactionAgeSeconds') };
writeFileSync(`${dir}/pg-activity-summary.json`, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify(report)}\n`);
