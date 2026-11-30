import http from 'k6/http';
import exec from 'k6/execution';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || './generated/b2-fixture.json'));
const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const runId = __ENV.RUN_ID || 'b2-after-state-unidentified';
const resultsDir = __ENV.RESULTS_DIR || '.';
const failures = new Counter('b2_after_state_failures');
const replayDuration = new Trend('b2_after_state_replay_duration', true);
export const options = { scenarios: { after_state: { executor: 'shared-iterations', vus: 1, iterations: 1 } },
  thresholds: { checks: ['rate==1'], b2_after_state_failures: ['count==0'] },
  summaryTrendStats: ['count', 'avg', 'min', 'med', 'p(95)', 'p(99)', 'max'] };

export default function () {
  if (fixture.metadata.database !== 'marketplace_benchmark_b0') exec.test.abort('Wrong disposable fixture');
  const worker = fixture.workers[0];
  const login = http.post(`${base}/auth/login`, JSON.stringify({ login: worker.login, password: worker.password }),
    { headers: { 'Content-Type': 'application/json' }, tags: tags('logIn') });
  assert(login.status === 200, 'synthetic Member login');
  const headers = { Authorization: `Bearer ${login.json('accessToken')}`, 'Content-Type': 'application/json' };
  let cart = http.get(`${base}/cart`, { headers, tags: tags('getOwnCart') }).json();
  for (const variant of worker.variantIds) {
    const response = http.put(`${base}/cart/lines/${variant}`,
      JSON.stringify({ quantity: 1, expectedVersion: cart.version }),
      { headers, tags: tags('setCartLine') });
    assert(response.status === 200, 'two-Seller cart line prepared');
    cart = response.json();
  }
  const body = { addressId: worker.addressId, cartVersion: cart.version, paymentMethod: 'COD' };
  const keyedHeaders = { ...headers, 'Idempotency-Key': runId };
  const first = http.post(`${base}/orders`, JSON.stringify(body),
    { headers: keyedHeaders, tags: tags('placeCodOrder'), timeout: '5s' });
  assert(first.status === 201 && first.json('sellerOrders')?.length === 2, 'initial creation snapshot');
  const snapshot = JSON.stringify(canonical(first.json()));
  const cancellation = http.post(`${base}/orders/${first.json('id')}/cancellation`, null,
    { headers, tags: tags('cancelUnpaidOrder'), timeout: '5s' });
  assert(cancellation.status === 200 && cancellation.json('status') === 'CANCELLED', 'order state changed to cancelled');
  const detail = http.get(`${base}/orders/${first.json('id')}`,
    { headers, tags: tags('getOwnOrder'), timeout: '5s' });
  assert(detail.status === 200 && detail.json('status') === 'CANCELLED', 'persisted order state is cancelled');
  const replay = http.post(`${base}/orders`, JSON.stringify(body),
    { headers: keyedHeaders, tags: tags('replayCodOrder'), timeout: '5s' });
  replayDuration.add(replay.timings.duration, { phase: 'B2', benchmark_scenario: 'BM-05', run_id: runId });
  assert(replay.status === 201 && JSON.stringify(canonical(replay.json())) === snapshot,
    'post-cancel same-key replay preserves full original creation snapshot');
  const changed = http.post(`${base}/orders`, JSON.stringify({ ...body, cartVersion: body.cartVersion + 1 }),
    { headers: keyedHeaders, tags: tags('changedBodyConflict'), timeout: '5s' });
  assert(changed.status === 409 && changed.json('code') === 'IDEMPOTENCY_CONFLICT',
    'post-cancel changed body returns exact conflict');
}

function tags(operation) { return { phase: 'B2', benchmark_scenario: 'BM-05', run_id: runId, operation,
  name: operation === 'logIn' ? 'POST /auth/login' : operation }; }
function assert(ok, name) { check(null, { [name]: () => Boolean(ok) });
  if (!ok) { failures.add(1); exec.test.abort(`BM-05 after-state replay failed: ${name}`); } }
function canonical(value) { if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.keys(value).sort().reduce((out,key) => { out[key] = canonical(value[key]); return out; }, {}); }
export function handleSummary(data) { const safe = { ...data }; delete safe.setup_data;
  return { [`${resultsDir}/summary.json`]: JSON.stringify(safe, null, 2) }; }
