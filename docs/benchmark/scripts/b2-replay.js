import http from 'k6/http';
import exec from 'k6/execution';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import crypto from 'k6/crypto';

const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || './generated/b2-fixture.json'));
const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const resultsDir = __ENV.RESULTS_DIR || '.';
const runId = __ENV.RUN_ID || 'b2-replay-unidentified';
const failures = new Counter('b2_replay_failures');
const successes = new Counter('b2_replay_successes');
const duration = new Trend('b2_replay_duration', true);
const snapshotSegments = Array.from({ length: 6 }, (_, index) => new Trend(`b2_replay_snapshot_digest_${index}`));
export const options = { scenarios: { replay: { executor: 'per-vu-iterations', vus: 2, iterations: 1, maxDuration: '2m' } },
  thresholds: { checks: ['rate==1'], b2_replay_failures: ['count==0'] },
  summaryTrendStats: ['count', 'avg', 'min', 'med', 'p(95)', 'p(99)', 'max'] };

export function setup() {
  if (fixture.metadata.database !== 'marketplace_benchmark_b0') exec.test.abort('Wrong disposable fixture');
  const worker = fixture.workers[0];
  const auth = http.post(`${base}/auth/login`, JSON.stringify({ login: worker.login, password: worker.password }),
    { headers: { 'Content-Type': 'application/json' }, tags: tags('logIn') });
  if (auth.status !== 200) exec.test.abort(`Replay actor login HTTP ${auth.status}`);
  const token = auth.json('accessToken');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  let cart = http.get(`${base}/cart`, { headers, tags: tags('getOwnCart') }).json();
  for (const variant of worker.variantIds) {
    const response = http.put(`${base}/cart/lines/${variant}`,
      JSON.stringify({ quantity: 1, expectedVersion: cart.version }),
      { headers, tags: tags('setCartLine') });
    if (response.status !== 200) exec.test.abort(`Replay cart setup HTTP ${response.status}`);
    cart = response.json();
  }
  return { token, body: { addressId: worker.addressId, cartVersion: cart.version, paymentMethod: 'COD' },
    barrierAt: Date.now() + 5000 };
}

export default function (data) {
  sleep(Math.max(0, data.barrierAt - Date.now()) / 1000);
  const started = Date.now();
  const response = http.post(`${base}/orders`, JSON.stringify(data.body), {
    headers: { Authorization: `Bearer ${data.token}`, 'Content-Type': 'application/json', 'Idempotency-Key': runId },
    tags: tags('placeCodOrder'), timeout: '5s',
  });
  duration.add(Date.now() - started, { phase: 'B2', benchmark_scenario: 'BM-05', run_id: runId });
  const ok = response.status === 201 && response.json('sellerOrders')?.length === 2;
  check(response, { 'concurrent same-key replay returns creation snapshot': () => ok });
  if (ok) {
    const digest = crypto.sha256(JSON.stringify(canonical(response.json())), 'hex');
    snapshotSegments.forEach((trend, index) => trend.add(parseInt(digest.slice(index * 12, (index + 1) * 12), 16)));
    successes.add(1, { phase: 'B2', benchmark_scenario: 'BM-05', run_id: runId });
  }
  else { failures.add(1, { phase: 'B2', benchmark_scenario: 'BM-05', run_id: runId }); exec.test.abort(`Replay HTTP ${response.status}`); }
}

export function handleSummary(data) { const safe = { ...data }; delete safe.setup_data;
  return { [`${resultsDir}/summary.json`]: JSON.stringify(safe, null, 2) }; }
function tags(operation) { return { phase: 'B2', benchmark_scenario: 'BM-05', operation, run_id: runId, name: operation === 'placeCodOrder' ? 'POST /orders' : operation }; }
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.keys(value).sort().reduce((out, key) => { out[key] = canonical(value[key]); return out; }, {});
}
