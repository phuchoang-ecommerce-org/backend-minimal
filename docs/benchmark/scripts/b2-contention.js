import http from 'k6/http';
import exec from 'k6/execution';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || './generated/b2-fixture.json'));
const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const runId = __ENV.RUN_ID || 'b2-contention-unidentified';
const mode = __ENV.MODE || 'last_unit';
const vus = Number(__ENV.VUS || 10);
const resultsDir = __ENV.RESULTS_DIR || '.';
const successes = new Counter('b2_contention_successes');
const conflicts = new Counter('b2_contention_expected_conflicts');
const failures = new Counter('b2_contention_failures');
const checkoutDuration = new Trend('b2_contention_checkout_duration', true);
if (!['last_unit', 'adequate_stock'].includes(mode) || !Number.isInteger(vus) || vus < 2 || vus > fixture.workers.length)
  throw new Error('Invalid B2 contention mode or worker count');

export const options = {
  scenarios: { contention: { executor: 'per-vu-iterations', vus, iterations: 1, maxDuration: '2m' } },
  thresholds: { checks: ['rate==1'], b2_contention_failures: ['count==0'] },
  summaryTrendStats: ['count', 'avg', 'min', 'med', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  if (fixture.metadata.database !== 'marketplace_benchmark_b0') exec.test.abort('Wrong disposable database fixture');
  const tokens = fixture.workers.slice(0, vus).map((worker) => {
    const response = http.post(`${base}/auth/login`, JSON.stringify({ login: worker.login, password: worker.password }), {
      headers: { 'Content-Type': 'application/json' }, tags: { phase: 'B2', stage: 'auth', name: 'POST /auth/login' }, timeout: '5s',
    });
    if (response.status !== 200) exec.test.abort(`Synthetic login HTTP ${response.status}`);
    return response.json('accessToken');
  });
  return { tokens, barrierAt: Date.now() + 7000 };
}

export default function (data) {
  const index = exec.vu.idInTest - 1;
  const worker = fixture.workers[index];
  const headers = { Authorization: `Bearer ${data.tokens[index]}`, 'Content-Type': 'application/json' };
  const current = http.get(`${base}/cart`, { headers, tags: tags('getOwnCart'), timeout: '5s' });
  assert(current.status === 200, 'cart read');
  const updated = http.put(`${base}/cart/lines/${fixture.workers[0].variantIds[0]}`,
    JSON.stringify({ quantity: 1, expectedVersion: current.json('version') }), { headers, tags: tags('setCartLine'), timeout: '5s' });
  assert(updated.status === 200, 'cart prepared');
  sleep(Math.max(0, data.barrierAt - Date.now()) / 1000);
  const key = `${runId}-${index}`;
  const started = Date.now();
  const response = http.post(`${base}/orders`, JSON.stringify({ addressId: worker.addressId,
    cartVersion: updated.json('version'), paymentMethod: 'COD' }), {
    headers: { ...headers, 'Idempotency-Key': key }, tags: tags('placeCodOrder'), timeout: '5s',
  });
  checkoutDuration.add(Date.now() - started, { phase: 'B2', mode, run_id: runId });
  const success = response.status === 201;
  const expectedConflict = mode === 'last_unit' && response.status === 409 && response.json('code') === 'STOCK_UNAVAILABLE';
  assert(success || expectedConflict, `checkout HTTP ${response.status}`);
  if (success) successes.add(1, { phase: 'B2', mode, run_id: runId });
  if (expectedConflict) conflicts.add(1, { phase: 'B2', mode, run_id: runId });
}

export function handleSummary(data) {
  const safe = { ...data }; delete safe.setup_data;
  return { [`${resultsDir}/summary.json`]: JSON.stringify(safe, null, 2) };
}

function tags(operation) {
  const route = { getOwnCart: 'GET /cart', setCartLine: 'PUT /cart/lines/{variantId}', placeCodOrder: 'POST /orders' }[operation];
  return { phase: 'B2', benchmark_scenario: 'BM-06', mode, operation, run_id: runId, name: route };
}
function assert(condition, name) {
  const ok = Boolean(condition);
  check(null, { [name]: () => ok });
  if (!ok) { failures.add(1, { phase: 'B2', mode, run_id: runId }); exec.test.abort(`BM-06 ${name}`); }
}
