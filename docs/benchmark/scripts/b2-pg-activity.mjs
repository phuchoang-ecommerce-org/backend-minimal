#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const [output, secondsText] = process.argv.slice(2);
const seconds = Number(secondsText || 120);
if (!output || !Number.isInteger(seconds) || seconds < 1) throw new Error('Usage: b2-pg-activity.mjs <output.ndjson> [seconds]');
 const sql = `SELECT count(*) FILTER (WHERE state='active' AND pid<>pg_backend_pid()),
 count(*) FILTER (WHERE state='idle'), count(*) FILTER (WHERE state='idle in transaction'),
 count(*) FILTER (WHERE wait_event_type='Lock'),
 max(extract(epoch FROM now()-xact_start)) FILTER (WHERE state='idle in transaction'),
 max(extract(epoch FROM now()-xact_start)) FILTER (WHERE wait_event_type='Lock')
 FROM pg_stat_activity WHERE datname=current_database()`;
const end = Date.now() + seconds * 1000;
while (Date.now() < end) {
  const start = Date.now();
  const result = spawnSync('docker', ['exec','marketplace-codex-dev-db-1','psql','-At','-U','marketplace_dev',
    '-d','marketplace_benchmark_b0','-c',sql], { encoding: 'utf8', timeout: 5000 });
  if (result.status !== 0) throw new Error('PostgreSQL activity sample failed');
  const values = result.stdout.trim().split('|').map((value) => value === '' ? null : Number(value));
  if (values.length !== 6 || values.slice(0,4).some((value) => !Number.isFinite(value))) throw new Error('Invalid PostgreSQL activity sample');
  appendFileSync(output, `${JSON.stringify({ atUtc: new Date(start).toISOString(),
    active: values[0], idle: values[1], idleInTransaction: values[2], lockWait: values[3],
    maxIdleTransactionAgeSeconds: values[4], maxLockWaitTransactionAgeSeconds: values[5] })}\n`, { mode: 0o600 });
  await delay(Math.max(0, 5000 - (Date.now() - start)));
}
