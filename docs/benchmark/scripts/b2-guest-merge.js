import http from 'k6/http';
import exec from 'k6/execution';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || './generated/b2-fixture.json'));
const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const resultsDir = __ENV.RESULTS_DIR || '.';
const failures = new Counter('b2_guest_merge_failures');
const mergeTime = new Trend('b2_guest_merge_duration', true);
export const options = { scenarios: { merge: { executor: 'shared-iterations', vus: 1, iterations: 1 } },
  thresholds: { checks: ['rate==1'], b2_guest_merge_failures: ['count==0'] },
  summaryTrendStats: ['count', 'avg', 'min', 'med', 'p(95)', 'p(99)', 'max'] };

export default function () {
  if (fixture.metadata.database !== 'marketplace_benchmark_b0') exec.test.abort('Wrong disposable fixture');
  const worker = fixture.workers[900];
  const guest = http.get(`${base}/cart`, { tags: tags('GET /cart') });
  assert(guest.status === 200 && guest.json('version') === 0, 'new guest cart');
  const cookie = guest.headers['Set-Cookie']?.split(';')[0];
  assert(cookie?.startsWith('guest_cart='), 'opaque guest cookie');
  const headers = { Cookie: cookie, Origin: 'http://localhost:3000', 'Content-Type': 'application/json' };
  const set = http.put(`${base}/cart/lines/${worker.variantIds[0]}`,
    JSON.stringify({ quantity: 2, expectedVersion: 0 }),
    { headers, tags: tags('PUT /cart/lines/{variantId}') });
  assert(set.status === 200, 'guest cart edit with allowlisted Origin');
  const body = JSON.stringify({ login: worker.login, password: worker.password });
  const started = Date.now();
  const first = http.post(`${base}/auth/login`, body, { headers, tags: tags('POST /auth/login') });
  mergeTime.add(Date.now() - started);
  assert(first.status === 200 && first.json('cartMerge.merged') === true, 'first login merges guest cart');
  const member = http.get(`${base}/cart`, { headers: { Authorization: `Bearer ${first.json('accessToken')}` }, tags: tags('GET /cart') });
  assert(member.status === 200 && member.json('lines')?.some((line) => line.variantId === worker.variantIds[0] && line.quantity === 2), 'member sees merged line once');
  const second = http.post(`${base}/auth/login`, body, { headers, tags: tags('POST /auth/login') });
  assert(second.status === 200 && second.json('cartMerge.merged') === false, 'reused guest proof does not merge twice');
}

export function handleSummary(data) { const safe = { ...data }; delete safe.setup_data;
  return { [`${resultsDir}/summary.json`]: JSON.stringify(safe, null, 2) }; }
function tags(name) { return { phase: 'B2', benchmark_scenario: 'BM-03', name }; }
function assert(ok, name) {
  check(null, { [name]: () => Boolean(ok) });
  if (!ok) { failures.add(1); exec.test.abort(`BM-03 guest merge failed: ${name}`); }
}
