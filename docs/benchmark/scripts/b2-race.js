import http from 'k6/http';
import exec from 'k6/execution';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || './generated/b2-fixture.json'));
const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const runId = __ENV.RUN_ID || 'b2-race-unidentified';
const resultsDir = __ENV.RESULTS_DIR || '.';
const failures = new Counter('b2_race_failures');
const conflicts = new Counter('b2_race_expected_conflicts');
const successes = new Counter('b2_race_successes');
const duration = new Trend('b2_race_duration', true);
export const options = { scenarios: { race: { executor: 'per-vu-iterations', vus: 3, iterations: 1, maxDuration: '2m' } },
  thresholds: { checks: ['rate==1'], b2_race_failures: ['count==0'] },
  summaryTrendStats: ['count', 'avg', 'min', 'med', 'p(95)', 'p(99)', 'max'] };

export function setup() {
  if (fixture.metadata.database !== 'marketplace_benchmark_b0') exec.test.abort('Wrong disposable fixture');
  const worker = fixture.workers[0];
  const member = login(worker.login, worker.password);
  const sellers = worker.sellerLogins.map((name) => login(name, worker.password));
  const headers = { Authorization: `Bearer ${member}`, 'Content-Type': 'application/json' };
  let cart = http.get(`${base}/cart`, { headers, tags: tags('getOwnCart', 'GET /cart') }).json();
  for (const variant of worker.variantIds) {
    const response = http.put(`${base}/cart/lines/${variant}`,
      JSON.stringify({ quantity: 1, expectedVersion: cart.version }),
      { headers, tags: tags('setCartLine', 'PUT /cart/lines/{variantId}') });
    if (response.status !== 200) exec.test.abort(`Race cart setup HTTP ${response.status}`);
    cart = response.json();
  }
  const response = http.post(`${base}/orders`, JSON.stringify({ addressId: worker.addressId,
    cartVersion: cart.version, paymentMethod: 'COD' }), {
    headers: { ...headers, 'Idempotency-Key': runId }, tags: tags('placeCodOrder', 'POST /orders'), timeout: '5s',
  });
  if (response.status !== 201) exec.test.abort(`Race order setup HTTP ${response.status}`);
  const order = response.json();
  return { member, sellers, orderId: order.id, portions: order.sellerOrders.map((portion) => ({ id: portion.id,
    sellerIndex: worker.sellerShopIds.indexOf(portion.sellerId) })), barrierAt: Date.now() + 5000 };
}

export default function (data) {
  sleep(Math.max(0, data.barrierAt - Date.now()) / 1000);
  const index = exec.vu.idInTest - 1;
  const cancel = index === 0;
  const portion = data.portions[index - 1];
  const path = cancel ? `/orders/${data.orderId}/cancellation` : `/seller/orders/${portion.id}/mark-paid`;
  const token = cancel ? data.member : data.sellers[portion.sellerIndex];
  const operation = cancel ? 'cancelUnpaidOrder' : 'markOwnOrderPaid';
  const route = cancel ? 'POST /orders/{orderId}/cancellation' : 'POST /seller/orders/{sellerOrderId}/mark-paid';
  const started = Date.now();
  const response = http.post(`${base}${path}`, null, { headers: { Authorization: `Bearer ${token}` },
    tags: tags(operation, route), timeout: '5s' });
  duration.add(Date.now() - started, tags(operation, route));
  const success = response.status === 200;
  const expectedConflict = response.status === 409 && response.json('code') === 'ILLEGAL_ORDER_STATE';
  check(response, { [`${operation} succeeds or exact state conflict`]: () => success || expectedConflict });
  if (success) successes.add(1, tags(operation, route));
  if (expectedConflict) conflicts.add(1, tags(operation, route));
  if (!success && !expectedConflict) { failures.add(1, tags(operation, route)); exec.test.abort(`${operation} HTTP ${response.status}`); }
}

export function handleSummary(data) { const safe = { ...data }; delete safe.setup_data;
  return { [`${resultsDir}/summary.json`]: JSON.stringify(safe, null, 2) }; }
function login(identity, password) {
  const response = http.post(`${base}/auth/login`, JSON.stringify({ login: identity, password }), {
    headers: { 'Content-Type': 'application/json' }, tags: tags('logIn', 'POST /auth/login'), timeout: '5s',
  });
  if (response.status !== 200) exec.test.abort(`Race actor login HTTP ${response.status}`);
  return response.json('accessToken');
}
function tags(operation, name) { return { phase: 'B2', benchmark_scenario: 'BM-07', run_id: runId, operation, name }; }
