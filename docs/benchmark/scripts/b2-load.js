import http from 'k6/http';
import exec from 'k6/execution';
import { check } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || './generated/b2-fixture.json'));
const runId = __ENV.RUN_ID || 'b2-unidentified';
const resultsDir = __ENV.RESULTS_DIR || '.';
const rate = Number(__ENV.RATE || 5);
const maxVus = Number(__ENV.MAX_VUS || 30);
const preallocatedVus = Number(__ENV.PREALLOCATED_VUS || 10);
const warmupSeconds = Number(__ENV.WARMUP_SECONDS || 120);
const measurementSeconds = Number(__ENV.MEASUREMENT_SECONDS || 900);
const profile = __ENV.PROFILE || 'smoke';
const smokeVus = Number(__ENV.SMOKE_VUS || 1);
const refreshBaseSeconds = Number(__ENV.REFRESH_BASE_SECONDS === undefined ? 450 : __ENV.REFRESH_BASE_SECONDS);
const refreshStepSeconds = Number(__ENV.REFRESH_STEP_SECONDS === undefined ? 8 : __ENV.REFRESH_STEP_SECONDS);
const stageName = __ENV.STAGE || 'R';
const failures = new Counter('b2_invariant_failures');
const unexpected = new Rate('b2_unexpected_failure_rate');
const orders = new Counter('b2_created_orders');
const authRefresh = new Counter('b2_auth_refresh');
const expectedConflicts = new Counter('b2_expected_conflicts');
const operationTime = new Trend('b2_operation_duration', true);
const journeyTime = new Trend('b2_journey_duration', true);
const responseBytes = new Trend('b2_response_bytes');
const localAuth = {};

if (!Number.isInteger(rate) || rate < 1 || !Number.isInteger(maxVus) || maxVus < preallocatedVus)
  throw new Error('Invalid rate or VU allocation');
if (!Number.isFinite(refreshBaseSeconds) || !Number.isFinite(refreshStepSeconds)
    || refreshBaseSeconds < 0 || refreshStepSeconds < 0
    || refreshBaseSeconds + refreshStepSeconds * (maxVus - 1) > 840)
  throw new Error('B2 token refresh schedule must stay at least 60s inside the 900s JWT lifetime');

export const options = {
  scenarios: profile === 'smoke'
    ? { smoke: { executor: 'per-vu-iterations', vus: smokeVus, iterations: 20, maxDuration: '3m' } }
    : { load: { executor: 'constant-arrival-rate', rate, timeUnit: '1s', duration: `${warmupSeconds + measurementSeconds}s`, preAllocatedVUs: preallocatedVus, maxVUs: maxVus } },
  thresholds: { checks: ['rate==1'], b2_invariant_failures: ['count==0'], dropped_iterations: ['count==0'] },
  summaryTrendStats: ['count', 'avg', 'min', 'med', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  if (fixture.metadata.database !== 'marketplace_benchmark_b0' || fixture.workers.length < maxVus)
    exec.test.abort('B2 requires the named disposable fixture and at least MAX_VUS exclusive workers');
  const workers = fixture.workers.slice(0, maxVus).map((worker, index) => {
    if (worker.sellerLogins?.length !== 2 || worker.sellerShopIds?.length !== 2 || worker.productIds?.length !== 2)
      exec.test.abort(`Worker ${index + 1} lacks B2 seller ownership metadata`);
    return {
      ...worker,
      memberToken: login(worker.login, worker.password),
      sellerTokens: worker.sellerLogins.map((seller) => login(seller, worker.password)),
    };
  });
  return { workers, issuedAt: Date.now() };
}

export default function (data) {
  const worker = data.workers[exec.vu.idInTest - 1];
  if (!worker) exec.test.abort(`VU ${exec.vu.idInTest} has no exclusive worker`);
  const auth = tokens(worker, data.issuedAt);
  const stage = profile === 'smoke' ? 'smoke' : Date.now() - exec.scenario.startTime < warmupSeconds * 1000 ? 'warmup' : stageName;
  const n = exec.scenario.iterationInTest % 10;
  const start = Date.now();
  if (n < 7) discovery(stage);
  else if (n < 9) cart(worker, auth, stage);
  else checkout(worker, auth, stage, Math.floor(exec.scenario.iterationInTest / 10) % 2 === 0);
  if (stage !== 'warmup') journeyTime.add(Date.now() - start, tags(n < 7 ? 'discovery' : n < 9 ? 'cart' : 'checkout', stage));
}

export function handleSummary(data) {
  const safe = { ...data };
  delete safe.setup_data;
  return { [`${resultsDir}/summary.json`]: JSON.stringify(safe, null, 2) };
}

function tokens(worker, issuedAt) {
  const now = Date.now();
  const staggeredRefreshAtMs = 1000 * (refreshBaseSeconds + refreshStepSeconds * (exec.vu.idInTest - 1));
  if (!localAuth.member && now - issuedAt < Math.min(staggeredRefreshAtMs, 840000))
    return { member: worker.memberToken, sellers: worker.sellerTokens };
  if (!localAuth.member || now - localAuth.refreshedAt > 600000) {
    localAuth.member = login(worker.login, worker.password);
    localAuth.sellers = worker.sellerLogins.map((seller) => login(seller, worker.password));
    localAuth.refreshedAt = Date.now();
    authRefresh.add(3, { phase: 'B2', run_id: runId, stage: 'auth' });
  }
  return { member: localAuth.member, sellers: localAuth.sellers };
}

function login(identity, password) {
  const r = http.post(`${base}/auth/login`, JSON.stringify({ login: identity, password }), {
    headers: { 'Content-Type': 'application/json' }, tags: { phase: 'B2', stage: 'auth', operation: 'logIn', name: 'POST /auth/login' }, timeout: '5s',
  });
  if (r.status !== 200 || !r.json('accessToken')) exec.test.abort(`Synthetic actor login failed: HTTP ${r.status}`);
  return r.json('accessToken');
}

function discovery(stage) {
  request('GET', '/categories?limit=20', null, null, 'listCategories', stage, 200);
  request('GET', '/products?limit=20', null, null, 'listProducts', stage, 200);
  request('GET', `/products?categoryId=${fixture.public.categoryId}&limit=20`, null, null, 'filterProducts', stage, 200);
  request('GET', `/products?q=${encodeURIComponent(fixture.public.commonSearch)}&limit=20`, null, null, 'searchProducts', stage, 200);
  request('GET', `/products?q=${encodeURIComponent(fixture.public.rareSearch)}&limit=20`, null, null, 'searchProductsRare', stage, 200);
  const absent = request('GET', `/products?q=${encodeURIComponent(fixture.public.noResultSearch)}&limit=20`, null, null, 'searchProductsEmpty', stage, 200);
  assert(absent.items?.length === 0, 'no-result search', stage);
  for (const limit of [20, 100]) {
    const first = request('GET', `/products?limit=${limit}`, null, null, `listProductsFirst${limit}`, stage, 200);
    assert(first.hasNext && first.nextCursor, `product cursor ${limit}`, stage);
    const second = request('GET', `/products?limit=${limit}&cursor=${encodeURIComponent(first.nextCursor)}`, null, null, `listProductsNext${limit}`, stage, 200);
    const ids = new Set(first.items.map((item) => item.id));
    assert(second.items.every((item) => !ids.has(item.id)), `product cursor no overlap ${limit}`, stage);
  }
  const detail = request('GET', `/products/${fixture.public.productId}`, null, null, 'getProduct', stage, 200);
  assert(detail.id === fixture.public.productId, 'published product id', stage);
}

function cart(worker, auth, stage) {
  const member = auth.member;
  let current = request('GET', '/cart', null, member, 'getOwnCart', stage, 200);
  current = request('PUT', `/cart/lines/${worker.variantIds[0]}`, { quantity: 1, expectedVersion: current.version }, member, 'setCartLine', stage, 200);
  const seen = request('GET', '/cart', null, member, 'getOwnCart', stage, 200);
  assert(seen.version === current.version && seen.lines?.length >= 1, 'cart read after edit', stage);
  request('DELETE', `/cart/lines/${worker.variantIds[0]}?expectedVersion=${current.version}`, null, member, 'removeCartLine', stage, 204);
  const product = request('GET', `/seller/products/${worker.productIds[0]}`, null, auth.sellers[0], 'getOwnProduct', stage, 200);
  const stock = product.variants?.find((variant) => variant.id === worker.variantIds[0])?.stock;
  assert(stock && Number.isInteger(stock.version), 'owned stock version', stage);
  const updated = request('PATCH', `/seller/stock/${worker.variantIds[0]}`, { onHand: stock.onHand, expectedVersion: stock.version }, auth.sellers[0], 'updateOwnStock', stage, 200);
  assert(updated.version === stock.version + 1 && updated.onHand === stock.onHand, 'owned stock update version', stage);
}

function checkout(worker, auth, stage, cancel) {
  const addresses = request('GET', '/me/addresses?limit=20', null, auth.member, 'listOwnCheckoutAddresses', stage, 200);
  assert(addresses.items?.some((address) => address.id === worker.addressId), 'owned checkout address', stage);
  let current = request('GET', '/cart', null, auth.member, 'getOwnCart', stage, 200);
  for (const variant of worker.variantIds)
    current = request('PUT', `/cart/lines/${variant}`, { quantity: 1, expectedVersion: current.version }, auth.member, 'setCartLine', stage, 200);
  assert(current.lines?.length === 2, 'two seller cart', stage);
  const key = `${runId}-${stage}-${exec.vu.idInTest}-${exec.scenario.iterationInTest}`;
  const orderBody = { addressId: worker.addressId, cartVersion: current.version, paymentMethod: 'COD' };
  const order = request('POST', '/orders', orderBody, auth.member, 'placeCodOrder', stage, 201, key);
  assert(order.sellerOrders?.length === 2 && order.status === 'PLACED', 'two seller order', stage);
  if (stage !== 'warmup') orders.add(1, tags('placeCodOrder', stage));
  const detail = request('GET', `/orders/${order.id}`, null, auth.member, 'getOwnOrder', stage, 200);
  assert(detail.id === order.id, 'owned order detail', stage);
  const history = request('GET', '/orders?limit=20', null, auth.member, 'listOwnOrders', stage, 200);
  assert(history.items?.some((item) => item.id === order.id), 'new order in history', stage);
  const replay = request('POST', '/orders', orderBody, auth.member, 'replayCodOrder', stage, 201, key);
  assert(replay.id === order.id && replay.status === 'PLACED', 'same-key replay snapshot', stage);
  const changed = http.post(`${base}/orders`, JSON.stringify({ ...orderBody, cartVersion: orderBody.cartVersion + 1 }), {
    headers: { Authorization: `Bearer ${auth.member}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    tags: { ...tags('changedBodyConflict', stage), name: 'POST /orders' }, timeout: '5s',
  });
  const conflict = changed.status === 409 && changed.json('code') === 'IDEMPOTENCY_CONFLICT';
  check(changed, { 'changed body exact conflict': () => conflict });
  if (stage !== 'warmup') { expectedConflicts.add(conflict ? 1 : 0, tags('changedBodyConflict', stage)); unexpected.add(!conflict, tags('changedBodyConflict', stage)); }
  if (!conflict) { failures.add(1, tags('changedBodyConflict', stage)); exec.test.abort(`Changed-body replay returned HTTP ${changed.status}`); }
  if (cancel) {
    const cancelled = request('POST', `/orders/${order.id}/cancellation`, null, auth.member, 'cancelUnpaidOrder', stage, 200);
    assert(cancelled.status === 'CANCELLED', 'cancelled order', stage);
  } else {
    for (let i = 0; i < 2; i++) request('GET', '/seller/orders?limit=20', null, auth.sellers[i], 'listOwnSellerOrders', stage, 200);
    for (const portion of order.sellerOrders) {
      const sellerIndex = worker.sellerShopIds.indexOf(portion.sellerId);
      assert(sellerIndex >= 0, 'portion belongs to fixture SellerShop', stage);
      const paid = request('POST', `/seller/orders/${portion.id}/mark-paid`, null, auth.sellers[sellerIndex], 'markOwnOrderPaid', stage, 200);
      assert(paid.paymentStatus === 'PAID', 'seller portion paid', stage);
    }
  }
}

function request(method, path, body, token, operation, stage, expectedStatus, key) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  const r = http.request(method, `${base}${path}`, body ? JSON.stringify(body) : null, {
    headers, timeout: '5s', tags: { ...tags(operation, stage), name: `${method} ${path.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, '{id}')}` },
  });
  const ok = r.status === expectedStatus;
  check(r, { [`${operation} HTTP ${expectedStatus}`]: () => ok });
  if (stage !== 'warmup') {
    operationTime.add(r.timings.duration, tags(operation, stage));
    responseBytes.add(r.body ? new TextEncoder().encode(r.body).length : 0, tags(operation, stage));
    unexpected.add(!ok, tags(operation, stage));
  }
  if (!ok) { failures.add(1, tags(operation, stage)); exec.test.abort(`${operation} returned HTTP ${r.status}, expected ${expectedStatus}`); }
  if (expectedStatus === 204) return null;
  try { return r.json(); } catch (_) { failures.add(1, tags(operation, stage)); exec.test.abort(`${operation} response is not JSON`); }
}

function assert(condition, name, stage) {
  check(null, { [name]: () => Boolean(condition) });
  if (!condition) { failures.add(1, tags(name, stage)); exec.test.abort(`B2 invariant failed: ${name}`); }
}

function tags(operation, stage) { return { phase: 'B2', run_id: runId, stage, operation }; }
