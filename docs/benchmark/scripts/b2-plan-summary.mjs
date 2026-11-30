#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const path = process.argv[2];
if (!path) throw new Error('Usage: b2-plan-summary.mjs <psql-plan-output>');
const content = readFileSync(path, 'utf8');
const labels = ['PRODUCT_SEARCH', 'OWN_ORDER_CURSOR_FIRST', 'OWN_ORDER_CURSOR_NEXT', 'SELLER_PORTION_LIST'];
const result = {};
for (let i = 0; i < labels.length; i++) {
  const start = content.indexOf(`${labels[i]}\n`);
  const end = i + 1 < labels.length ? content.indexOf(`${labels[i + 1]}\n`) : content.length;
  if (start < 0 || end < 0) throw new Error(`Missing plan ${labels[i]}`);
  const json = content.slice(start + labels[i].length + 1, end).trim();
  const top = JSON.parse(json)[0];
  const plan = top.Plan;
  function structure(node) {
    return { type: node['Node Type'], relation: node['Relation Name'], index: node['Index Name'],
      join: node['Join Type'], sort: node['Sort Key'], children: node.Plans?.map(structure) || [] };
  }
  const nodeTypes = [];
  let spillKiB = 0;
  function visit(node) {
    nodeTypes.push(node['Node Type']);
    if (String(node['Sort Method'] || '').startsWith('external')) spillKiB += node['Sort Space Used'] || 0;
    for (const child of node.Plans || []) visit(child);
  }
  visit(plan);
  result[labels[i]] = { rowsEstimated: plan['Plan Rows'], rowsActual: plan['Actual Rows'],
    sharedHitBlocks: plan['Shared Hit Blocks'] ?? null, sharedReadBlocks: plan['Shared Read Blocks'] ?? null,
    tempReadBlocks: plan['Temp Read Blocks'] ?? null, tempWrittenBlocks: plan['Temp Written Blocks'] ?? null,
    sortSpillKiB: spillKiB, executionMs: top['Execution Time'], nodeTypes,
    planHash: createHash('sha256').update(JSON.stringify(structure(plan))).digest('hex') };
}
const output = path.replace(/\.txt$/, '.json');
writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${output}\n`);
