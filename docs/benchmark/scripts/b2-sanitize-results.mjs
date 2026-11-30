#!/usr/bin/env node
import { chmodSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = 'docs/benchmark/results';
const sensitiveKeys = new Set(['setup_data','accessToken','refreshToken','memberToken','sellerTokens','password']);
const removed = [];
function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (sensitiveKeys.has(key)) { delete value[key]; removed.push(key); }
      else value[key] = scrub(value[key]);
    }
  }
  return value;
}
for (const name of readdirSync(root).filter((entry) => entry.startsWith('b2-'))) {
  const path = join(root, name, 'summary.json');
  if (!existsSync(path)) continue;
  removed.length = 0;
  const summary = scrub(JSON.parse(readFileSync(path, 'utf8')));
  writeFileSync(path, `${JSON.stringify(summary, null, 2)}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  process.stdout.write(`${name}: removed ${removed.length} sensitive fields; mode 0600\n`);
}
