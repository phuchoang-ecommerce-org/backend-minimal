#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const source = process.argv[2] || 'docs/benchmark/scripts/generated/b0-fixture.json';
const target = process.argv[3] || 'docs/benchmark/scripts/generated/b2-fixture.json';
const fixture = JSON.parse(readFileSync(source, 'utf8'));
const seed = fixture.metadata.seed;
function uuid(kind, index) {
  const value = createHash('md5').update(`${seed}:${kind}:${index}`).digest('hex');
  return `${value.slice(0,8)}-${value.slice(8,12)}-4${value.slice(13,16)}-a${value.slice(17,20)}-${value.slice(20,32)}`;
}
fixture.metadata.phase = 'B2';
fixture.workers.forEach((worker, index) => {
  worker.productIds = [uuid('product', index * 2), uuid('product', index * 2 + 1)];
  worker.sellerShopIds = [index * 2, index * 2 + 1].map((product) => uuid('seller-shop', product % fixture.metadata.counts.sellers));
  worker.sellerLogins = [index * 2, index * 2 + 1].map((product) =>
    `b0.seller.${String((product % fixture.metadata.counts.sellers) + 1).padStart(4, '0')}@example.test`);
});
writeFileSync(target, `${JSON.stringify(fixture)}\n`, { mode: 0o600 });
process.stdout.write(`Generated ${target} with ${fixture.workers.length} exclusive workers\n`);
