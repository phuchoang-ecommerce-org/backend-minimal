#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { closeSync, openSync, writeSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const [path, secondsText, intervalText] = process.argv.slice(2);
const seconds = Number(secondsText);
const intervalMs = Number(intervalText);
if (!path || !Number.isInteger(seconds) || seconds < 1 || seconds > 300
    || !Number.isInteger(intervalMs) || intervalMs < 100 || intervalMs > 5000)
  throw new Error('Usage: b2-lock-sampler.mjs <output.ndjson> <1..300 seconds> <100..5000 ms>');

const sql = `SELECT jsonb_build_object('sessions',coalesce(jsonb_agg(jsonb_build_object(
  'pid',pid,'state',state,'waitType',wait_event_type,'wait',wait_event,
  'blockers',pg_blocking_pids(pid),
  'xactAgeMs',CASE WHEN xact_start IS NULL THEN NULL ELSE
    greatest(0,round((extract(epoch FROM clock_timestamp()-xact_start)*1000)::numeric,1)) END
) ORDER BY pid) FILTER (WHERE pid<>pg_backend_pid()),'[]'::jsonb))
FROM pg_stat_activity WHERE datname=current_database()`;
const fd = openSync(path, 'wx', 0o600);
const end = Date.now() + seconds * 1000;
try {
  while (Date.now() < end) {
    const started = Date.now();
    const result = spawnSync('docker', ['exec','marketplace-codex-dev-db-1','psql','-At','-U',
      'marketplace_dev','-d','marketplace_benchmark_b0','-c',sql], { encoding: 'utf8', timeout: 5000 });
    if (result.status !== 0) throw new Error(`B2 lock sample failed at ${new Date(started).toISOString()}`);
    const sessions = JSON.parse(result.stdout.trim()).sessions;
    if (!Array.isArray(sessions)) throw new Error('B2 lock sample omitted sessions array');
    writeSync(fd, `${JSON.stringify({ atUtc: new Date(started).toISOString(), sessions })}\n`);
    await delay(Math.max(0, intervalMs - (Date.now() - started)));
  }
} finally {
  closeSync(fd);
}
