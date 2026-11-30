import http from 'k6/http';
import exec from 'k6/execution';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || './generated/b2-fixture.json'));
const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const resultsDir = __ENV.RESULTS_DIR || '.';
const failures = new Counter('b2_order_page_failures');
const memberFirst = new Trend('b2_member_order_first_page', true);
const memberNext = new Trend('b2_member_order_next_page', true);
const sellerFirst = new Trend('b2_seller_order_first_page', true);
const sellerNext = new Trend('b2_seller_order_next_page', true);
export const options = { scenarios: { pages: { executor: 'shared-iterations', vus: 1, iterations: 100 } },
  thresholds: { checks: ['rate==1'], b2_order_page_failures: ['count==0'] },
  summaryTrendStats: ['count', 'avg', 'min', 'med', 'p(95)', 'p(99)', 'max'] };

export function setup() {
  if (fixture.metadata.database !== 'marketplace_benchmark_b0') exec.test.abort('Wrong disposable fixture');
  const worker = fixture.workers[0];
  return { member: login(worker.login, worker.password), seller: login(worker.sellerLogins[0], worker.password) };
}

export default function (auth) {
  page('/orders', auth.member, memberFirst, memberNext, 'member');
  page('/seller/orders', auth.seller, sellerFirst, sellerNext, 'seller');
}

function page(route, token, firstTrend, nextTrend, owner) {
  const headers = { Authorization: `Bearer ${token}` };
  const first = http.get(`${base}${route}?limit=20`, { headers, tags: tags(`GET ${route}`) });
  firstTrend.add(first.timings.duration);
  assert(first.status === 200 && first.json('hasNext') && first.json('nextCursor'), `${owner} first cursor page`);
  const second = http.get(`${base}${route}?limit=20&cursor=${encodeURIComponent(first.json('nextCursor'))}`,
    { headers, tags: tags(`GET ${route}`) });
  nextTrend.add(second.timings.duration);
  assert(second.status === 200, `${owner} subsequent cursor page`);
  const ids = new Set(first.json('items').map((item) => item.id));
  assert(second.json('items').every((item) => !ids.has(item.id)), `${owner} cursor pages do not overlap`);
}

function login(identity, password) {
  const r = http.post(`${base}/auth/login`, JSON.stringify({ login: identity, password }),
    { headers: { 'Content-Type': 'application/json' }, tags: tags('POST /auth/login') });
  if (r.status !== 200) exec.test.abort(`Synthetic actor login HTTP ${r.status}`);
  return r.json('accessToken');
}
export function handleSummary(data) { const safe = { ...data }; delete safe.setup_data;
  return { [`${resultsDir}/summary.json`]: JSON.stringify(safe, null, 2) }; }
function tags(name) { return { phase: 'B2', benchmark_scenario: 'BM-04/BM-07', name }; }
function assert(ok, name) {
  check(null, { [name]: () => Boolean(ok) });
  if (!ok) { failures.add(1); exec.test.abort(`B2 cursor probe failed: ${name}`); }
}
