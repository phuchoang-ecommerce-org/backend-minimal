#!/usr/bin/env node
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: b2-replay-check.mjs <result-dir>');
const segments = Array.from({ length: 6 }, () => []);
for await (const line of createInterface({ input: createReadStream(`${dir}/raw.json`) })) {
  let row;
  try { row = JSON.parse(line); } catch (_) { continue; }
  const match = /^b2_replay_snapshot_digest_([0-5])$/.exec(row.metric || '');
  if (match && row.type === 'Point') segments[Number(match[1])].push(row.data.value);
}
const valid = segments.every((values) => values.length === 2 && values[0] === values[1]);
const evidence = { completeSnapshotDigests: Math.min(...segments.map((values) => values.length)),
  expectedConcurrentResponses: 2, sha256Segments: 6, equalCanonicalCreationSnapshots: valid,
  rawDigestValuesOmitted: true };
writeFileSync(`${dir}/snapshot-check.json`, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
if (!valid) throw new Error('Concurrent replay snapshots differ or are incomplete');
process.stdout.write('Concurrent replay creation snapshots match across all SHA-256 segments\n');
