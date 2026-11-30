#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const [runId, output, holdText] = process.argv.slice(2);
const holdSeconds = Number(holdText);
if (!/^b2-[A-Za-z0-9-]+$/.test(runId || '') || !output
    || !Number.isInteger(holdSeconds) || holdSeconds < 1 || holdSeconds > 8)
  throw new Error('Usage: b2-hot-lock.mjs <b2-run-id> <output.json> <1..8 hold-seconds>');
const query = (sql,input) => spawnSync('docker', ['compose','exec','-T','db','psql','-At',
  '-v','ON_ERROR_STOP=1','-U','marketplace_dev','-d','marketplace_benchmark_b0',...(sql ? ['-c',sql] : [])],
{ encoding:'utf8', input, timeout:15000 });
const start = Date.now();
let foundAt = null;
while (Date.now()-start < 20000) {
  const result = query(`SELECT count(*) FROM marketplace.customer_order WHERE idempotency_key='${runId}'`);
  if (result.status !== 0) throw new Error('Hot-order poll failed');
  if (result.stdout.trim() === '1') { foundAt = new Date().toISOString(); break; }
  await delay(200);
}
if (!foundAt) throw new Error('Hot-order setup order not observed within 20 seconds');
const sql = `DO $$ BEGIN IF current_database()<>'marketplace_benchmark_b0' THEN
  RAISE EXCEPTION 'Wrong B2 disposable database'; END IF; END $$;
BEGIN;
SET LOCAL statement_timeout='10s';
SET LOCAL lock_timeout='2s';
SET LOCAL idle_in_transaction_session_timeout='10s';
SELECT clock_timestamp() AS lock_acquired_at, id FROM marketplace.customer_order
 WHERE idempotency_key='${runId}' FOR UPDATE;
SELECT pg_sleep(${holdSeconds});
COMMIT;`;
const lockStart = new Date().toISOString();
const result = query(null,sql);
const report = { runId, holdSeconds, pollStartedUtc:new Date(start).toISOString(), foundAtUtc:foundAt,
  lockTransactionStartedUtc:lockStart, endedAtUtc:new Date().toISOString(), psqlExitCode:result.status,
  output:result.status === 0 ? result.stdout.trim() : null,
  error:result.status === 0 ? null : (result.stderr || '').slice(0,1000) };
writeFileSync(output, `${JSON.stringify(report,null,2)}\n`, { flag:'wx', mode:0o600 });
if (result.status !== 0) throw new Error(`Hot-order lock transaction failed: ${result.status}`);
process.stdout.write(`${runId}: bounded customer-order row lock completed\n`);
