#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';

const [resultDir, runText] = process.argv.slice(2);
const run = Number(runText);
if (!resultDir || ![1,2,3].includes(run)) throw new Error('Usage: b2-fill-matrix.mjs <result-dir> <run-number>');
const data = JSON.parse(readFileSync(`${resultDir}/analysis.json`, 'utf8'));
const metrics = JSON.parse(readFileSync(`${resultDir}/metrics-summary.json`, 'utf8'));
const gate = JSON.parse(readFileSync(`${resultDir}/gate.json`, 'utf8'));
const manifest = readFileSync(`${resultDir}/manifest.yaml`, 'utf8');
const manifestValue = (name) => manifest.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1] ?? null;
if (data.observedMeasurementSeconds < data.durationSeconds - 2 || data.checksFailedAllStages !== 0)
  throw new Error('Only a full-window stage with valid assertions can populate measured B2 matrix rows');
const path = 'docs/benchmark/B2-load-sql.md';
const original = readFileSync(path, 'utf8');
const offeredFactor = { listCategories: .7, listProducts: .7, getProduct: .7, getOwnCart: .5,
  setCartLine: .4, removeCartLine: .2, listOwnCheckoutAddresses: .1, placeCodOrder: .1,
  getOwnOrder: .1, listOwnOrders: .1, cancelUnpaidOrder: .05, listOwnSellerOrders: .1,
  markOwnOrderPaid: .1, getOwnProduct: .2, updateOwnStock: .2 };
const format = (value) => value === null || value === undefined ? '—' : Number(value).toFixed(3).replace(/\.?0+$/, '');
let section = '';
const lines = original.split('\n').map((line) => {
  if (line.startsWith('## ')) section = line;
  if (!line.startsWith('| ')) return line;
  const cells = line.split('|').slice(1,-1).map((cell) => cell.trim());
  if (section === '## Repeat manifest' && cells[0] === (data.stage === 'R' ? 'load' : 'load-2R') && cells[1] === String(run)) {
    cells[2] = data.runId; cells[3] = manifestValue('implementation_revision') ?? '—';
    cells[4] = manifestValue('script_sha256') ?? '—';
    cells[5] = manifestValue('fixture_seed') ?? '—'; cells[6] = manifestValue('migration') ?? '—';
    cells[7] = '21.0.12.1'; cells[8] = '18.6'; cells[9] = '2.3.0'; cells[10] = gate.status;
    return `| ${cells.join(' | ')} |`;
  }
  if (section === '## Load plateaus' && cells[0] === String(run) && cells[1] === data.stage) {
    cells[4] = format(data.rate);
    cells[5] = '—';
    cells[6] = format(data.completedIterations / data.durationSeconds);
    cells[7] = format(data.businessRequests / data.durationSeconds);
    cells[8] = String(data.droppedIterationsAllStages);
    cells[9] = '30'; cells[10] = '30';
    cells[11] = format(data.combinedHttp.read.p95Ms);
    cells[12] = format(data.combinedHttp.write.p95Ms);
    cells[13] = format(data.combinedHttp.all.p99Ms);
    cells[14] = format(data.unexpectedPercent);
    cells[15] = String(data.expectedConflicts);
    cells[16] = format(data.createdOrders / data.durationSeconds);
    cells[17] = '0';
    cells[18] = format(data.resourceMax.generatorCpuPercent);
    return `| ${cells.join(' | ')} |`;
  }
  if (section === '## Per-operation measurements' && cells[2] === data.stage && cells[3] === String(run)) {
    const op = data.operations[cells[1]];
    if (!op) return line;
    cells[4] = String(op.samples);
    cells[5] = format(data.rate * offeredFactor[cells[1]]);
    cells[6] = format(op.samples / data.durationSeconds);
    cells[7] = format(op.p50Ms); cells[8] = format(op.p95Ms);
    cells[9] = format(op.p99Ms); cells[10] = format(op.maxMs);
    cells[11] = String(op.samples); cells[12] = '0'; cells[13] = '0'; cells[14] = '0';
    return `| ${cells.join(' | ')} |`;
  }
  if (section === '## Resource and persistence' && cells[0] === String(run) && cells[1] === data.stage) {
    cells[2] = format(metrics.appCpuMaxPercent); cells[3] = '—';
    cells[4] = format(data.resourceMax.dbCpuPercent); cells[5] = format(data.resourceMax.dbMemoryPercent);
    cells[6] = format(metrics.poolActiveMax); cells[7] = format(metrics.poolPendingMax);
    cells[8] = '—'; cells[9] = '—'; cells[10] = '—';
    cells[11] = format(gate.reconciliation.actualStock);
    cells[12] = String(gate.reconciliation.mismatches[4] + gate.reconciliation.mismatches[5]);
    return `| ${cells.join(' | ')} |`;
  }
  return line;
});
const variantNames = ['filterProducts','searchProducts','searchProductsRare','searchProductsEmpty',
  'listProductsFirst20','listProductsNext20','listProductsFirst100','listProductsNext100','replayCodOrder'];
const appendix = `\n### Variant evidence — ${data.runId}\n\nThe operation table's \`listProducts\` row is the unfiltered request. These rows preserve separate search and cursor variants; same-key replay is separate from newly created checkout. Offered/completed columns above are operation occurrences per second, while the journey mix is in iterations. Combined HTTP percentile columns pool actual request samples; they are not averages of route percentiles.\n\n| Operation variant | Samples | p50 ms | p95 ms | p99 ms | Max ms |\n| --- | --- | --- | --- | --- | --- |\n${variantNames.map((name) => { const op = data.operations[name]; return `| ${name} | ${op?.samples ?? 'NOT_RUN'} | ${format(op?.p50Ms)} | ${format(op?.p95Ms)} | ${format(op?.p99Ms)} | ${format(op?.maxMs)} |`; }).join('\n')}\n`;
if (original.includes(`### Variant evidence — ${data.runId}`)) {
  writeFileSync(path, `${lines.join('\n').trimEnd()}\n`);
  process.stdout.write(`Updated ${data.stage} run ${run} matrix rows in ${path}\n`);
  process.exit(0);
}
const heading = original.includes('## Per-variant measurements') ? '' : '\n## Per-variant measurements\n';
writeFileSync(path, `${lines.join('\n').trimEnd()}\n${heading}${appendix}`);
process.stdout.write(`Filled ${data.stage} run ${run} and variant evidence in ${path}\n`);
