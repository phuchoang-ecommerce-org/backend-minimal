#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir?.startsWith('docs/benchmark/results/b2-'))
  throw new Error('Usage: b2-rehash.mjs docs/benchmark/results/b2-<run-id>');
const manifest = join(dir, 'checksums.sha256');
const old = existsSync(manifest) ? readFileSync(manifest, 'utf8').trim().split('\n')
  .filter(Boolean).map((line) => line.match(/^[a-f0-9]{64}  ([A-Za-z0-9_.-]+)$/)?.[1]) : null;
if (old?.some((name) => !name)) throw new Error('Invalid existing checksum format');
const names = old || readdirSync(dir).filter((name) => name !== 'checksums.sha256'
  && !name.endsWith('.tmp')).sort();
async function hash(path) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest('hex');
}
const lines = [];
for (const name of names) {
  const path = join(dir, name);
  if (!existsSync(path)) throw new Error(`Missing checksummed artifact: ${path}`);
  lines.push(`${await hash(path)}  ${name}`);
}
writeFileSync(manifest, `${lines.join('\n')}\n`, { mode: 0o600 });
process.stdout.write(`${dir}: ${lines.length} artifact hashes refreshed\n`);
