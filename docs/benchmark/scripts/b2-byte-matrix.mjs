#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const path = 'docs/benchmark/B2-load-sql.md';
const content = readFileSync(path, 'utf8');
const begin = '<!-- B2_BYTES_START -->';
const end = '<!-- B2_BYTES_END -->';
if (!content.includes(begin) || !content.includes(end)) throw new Error('B2 byte matrix markers missing');
const variants = [
  ['listProducts','unfiltered'], ['filterProducts','category filter'],
  ['searchProducts','common search'], ['searchProductsRare','rare search'],
  ['searchProductsEmpty','no-result search'], ['listProductsFirst20','first cursor 20'],
  ['listProductsNext20','next cursor 20'], ['listProductsFirst100','first cursor 100'],
  ['listProductsNext100','next cursor 100'], ['getProduct','product detail'],
];
const stages = [['R',1],['2R',1],['R',2],['R',3]];
const round = (value) => value == null ? 'NOT_RUN' : Number(value).toFixed(1);
const rows = [];
const conflictRows = [];
for (const [stage, run] of stages) {
  const variantName = stage === 'R' ? 'load' : 'load-2R';
  const manifestLine = content.split('\n').find((line) => line.startsWith(`| ${variantName} | ${run} |`));
  const runId = manifestLine?.split('|')[3]?.trim();
  const analysisPath = runId?.startsWith('b2-') ? `docs/benchmark/results/${runId}/analysis.json` : null;
  const analysis = analysisPath && existsSync(analysisPath) ? JSON.parse(readFileSync(analysisPath, 'utf8')) : null;
  if (analysis && (analysis.stage !== stage || analysis.observedMeasurementSeconds < analysis.durationSeconds - 2
      || analysis.checksFailedAllStages !== 0))
    throw new Error(`Invalid byte source for ${stage} run ${run}`);
  for (const [operation,label] of variants) {
    const value = analysis?.responseBytes?.[operation];
    if (value && value.samples !== analysis.operations?.[operation]?.samples)
      throw new Error(`Response-byte and timing sample counts differ: ${runId}/${operation}`);
    rows.push(`| ${run} | ${stage} | ${label} | ${value?.samples ?? 'NOT_RUN'} | ${round(value?.p50Bytes)} | ${round(value?.p95Bytes)} | ${round(value?.p99Bytes)} | NOT_RUN |`);
  }
  const conflict = analysis?.operations?.changedBodyConflict;
  if (conflict && conflict.samples !== analysis.expectedConflicts)
    throw new Error(`Changed-body timing and expected-conflict counts differ: ${runId}`);
  conflictRows.push(`| ${run} | ${stage} | ${conflict?.samples ?? 'NOT_RUN'} | ${round(conflict?.p50Ms)} | ${round(conflict?.p95Ms)} | ${round(conflict?.p99Ms)} |`);
}
const table = `## BM-01 response payloads and row counts\n\nResponse payloads are UTF-8 body bytes from measured requests. Each percentile uses that variant's own response samples. Returned-row counts were not emitted by this workload, so they remain \`NOT_RUN\`; no-result and cursor assertions alone do not supply a per-request row distribution.\n\n| Run | Stage | Variant | Byte samples | p50 bytes | p95 bytes | p99 bytes | Returned rows |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n${rows.join('\n')}\n\n## BM-05 changed-body conflict timing\n\nThese samples are exact expected 409 responses tagged separately from successful checkout and replay. They use raw HTTP request duration, not a custom operation trend.\n\n| Run | Stage | Expected 409 samples | p50 ms | p95 ms | p99 ms |\n| --- | --- | --- | --- | --- | --- |\n${conflictRows.join('\n')}\n`;
const before = content.slice(0, content.indexOf(begin) + begin.length);
const after = content.slice(content.indexOf(end));
writeFileSync(path, `${before}\n${table}${after}`);
process.stdout.write(`Updated BM-01 payload table in ${path}\n`);
