import http from 'k6/http';
import exec from 'k6/execution';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || './generated/b2-fixture.json'));
const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const resultsDir = __ENV.RESULTS_DIR || '.';
const runId = __ENV.RUN_ID || 'b2-product-pages-unidentified';
const failures = new Counter('b2_product_page_failures');
const rows = new Trend('b2_product_rows');
const bytes = new Trend('b2_product_response_bytes');
export const options = {
  scenarios: { pages: { executor: 'shared-iterations', vus: 1, iterations: 20, maxDuration: '3m' } },
  thresholds: { checks: ['rate==1'], b2_product_page_failures: ['count==0'] },
  summaryTrendStats: ['count', 'avg', 'min', 'med', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  if (fixture.metadata.database !== 'marketplace_benchmark_b0') exec.test.abort('Wrong disposable fixture');
  const filters = [
    ['unfiltered', '/products?limit=20'],
    ['category', `/products?categoryId=${fixture.public.categoryId}&limit=20`],
    ['common', `/products?q=${encodeURIComponent(fixture.public.commonSearch)}&limit=20`],
    ['rare', `/products?q=${encodeURIComponent(fixture.public.rareSearch)}&limit=20`],
    ['empty', `/products?q=${encodeURIComponent(fixture.public.noResultSearch)}&limit=20`],
  ];
  const filterCounts = {};
  for (const [variant,path] of filters) {
    const first = get(path, variant);
    filterCounts[variant] = first.items.length;
    const repeated = get(path, variant);
    assert(first.items.length === repeated.items.length && ids(first) === ids(repeated)
      && first.nextCursor === repeated.nextCursor, `${variant} repeated fixed-data result stable`);
    if (variant === 'empty') assert(first.items.length === 0, 'no-result search returns zero rows');
  }
  assert(filterCounts.common > filterCounts.rare && filterCounts.rare > 0,
    'common and rare search terms remain selective');
  assert(filterCounts.category > 0, 'category filter returns fixture products');
  for (const limit of [20, 100]) {
    const first = get(`/products?limit=${limit}`, `cursor_first_${limit}`);
    const repeatedFirst = get(`/products?limit=${limit}`, `cursor_first_${limit}`);
    assert(first.items.length === limit && first.hasNext && first.nextCursor, `${limit} first page full with cursor`);
    assert(ids(first) === ids(repeatedFirst) && first.nextCursor === repeatedFirst.nextCursor,
      `${limit} first page stable`);
    const secondPath = `/products?limit=${limit}&cursor=${encodeURIComponent(first.nextCursor)}`;
    const second = get(secondPath, `cursor_next_${limit}`);
    const repeatedSecond = get(secondPath, `cursor_next_${limit}`);
    assert(second.items.length === limit && second.hasNext && second.nextCursor,
      `${limit} second page full with continuing cursor`);
    assert(ids(second) === ids(repeatedSecond) && second.nextCursor === repeatedSecond.nextCursor,
      `${limit} second page stable`);
    const third = get(`/products?limit=${limit}&cursor=${encodeURIComponent(second.nextCursor)}`,
      `cursor_third_${limit}`);
    const all = [...first.items, ...second.items, ...third.items].map((item) => item.id);
    assert(new Set(all).size === all.length, `${limit} first three pages contain no duplicates`);
    assert(all.every((id, index) => index === 0 || all[index - 1] > id),
      `${limit} first three pages retain descending ID order`);
  }
}

function get(path, variant) {
  const response = http.get(`${base}${path}`, { tags: { phase: 'B2', benchmark_scenario: 'BM-01',
    run_id: runId, variant, name: 'GET /products' }, timeout: '5s' });
  assert(response.status === 200, `${variant} HTTP 200`);
  let body;
  try { body = response.json(); } catch { fail(`${variant} JSON response`); }
  assert(Array.isArray(body.items), `${variant} items array`);
  const tags = { phase: 'B2', benchmark_scenario: 'BM-01', run_id: runId, variant };
  rows.add(body.items.length, tags);
  bytes.add(response.body ? new TextEncoder().encode(response.body).length : 0, tags);
  return body;
}
function ids(page) { return page.items.map((item) => item.id).join(','); }
function assert(ok, name) { check(null, { [name]: () => Boolean(ok) }); if (!ok) fail(name); }
function fail(name) { failures.add(1); exec.test.abort(`BM-01 product-page probe failed: ${name}`); }
export function handleSummary(data) { const safe = { ...data }; delete safe.setup_data;
  return { [`${resultsDir}/summary.json`]: JSON.stringify(safe, null, 2) }; }
