#!/usr/bin/env node
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: b2-product-summary.mjs <result-dir>');
const summary = JSON.parse(readFileSync(`${dir}/summary.json`, 'utf8'));
const byVariant = new Map();
for await (const line of createInterface({ input: createReadStream(`${dir}/raw.json`) })) {
  let row;
  try { row = JSON.parse(line); } catch { continue; }
  if (row.type !== 'Point' || !['b2_product_rows','b2_product_response_bytes'].includes(row.metric)) continue;
  const variant = row.data.tags?.variant;
  if (!variant) continue;
  if (!byVariant.has(variant)) byVariant.set(variant, { rows: [], bytes: [] });
  byVariant.get(variant)[row.metric === 'b2_product_rows' ? 'rows' : 'bytes'].push(row.data.value);
}
const values = Object.fromEntries(Array.from(byVariant, ([variant, data]) => [variant, {
  samples: data.rows.length, byteSamples: data.bytes.length,
  rowsMin: data.rows.length ? Math.min(...data.rows) : null,
  rowsMax: data.rows.length ? Math.max(...data.rows) : null,
  bytesMin: data.bytes.length ? Math.min(...data.bytes) : null,
  bytesMax: data.bytes.length ? Math.max(...data.bytes) : null,
}]));
const report = { status: summary.metrics.checks?.values?.fails === 0
    && (summary.metrics.b2_product_page_failures?.values?.count ?? 0) === 0
    && Array.from(byVariant.values()).every((data) => data.rows.length === data.bytes.length) ? 'PASS' : 'FAIL',
  checks: summary.metrics.checks?.values ?? null, variants: values,
  limitation: 'Fixed-data bounded correctness and row-size probe; not a sustained-load capacity estimate' };
writeFileSync(`${dir}/product-summary.json`, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify(report)}\n`);
if (report.status !== 'PASS') process.exitCode = 1;
