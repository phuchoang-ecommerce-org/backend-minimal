import http from 'k6/http';
import exec from 'k6/execution';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || './generated/b2-fixture.json'));
const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const resultsDir = __ENV.RESULTS_DIR || '.';
const runId = __ENV.RUN_ID || 'b2-probes-unidentified';
const failures = new Counter('b2_probe_failures');
export const options = { scenarios: { probes: { executor: 'shared-iterations', vus: 1, iterations: 1 } },
  thresholds: { checks: ['rate==1'], b2_probe_failures: ['count==0'] } };

export default function () {
  const first = fixture.workers[0];
  const second = fixture.workers[1];
  const member = login(first.login, first.password);
  const sellerOne = login(first.sellerLogins[0], first.password);
  const foreignSeller = login(second.sellerLogins[0], second.password);
  const own = { Authorization: `Bearer ${sellerOne}`, 'Content-Type': 'application/json' };
  const foreign = { Authorization: `Bearer ${foreignSeller}`, 'Content-Type': 'application/json' };
  const memberHeaders = { Authorization: `Bearer ${member}`, 'Content-Type': 'application/json' };
  const currentCart = http.get(`${base}/cart`, params(memberHeaders, 'GET /cart'));
  assert(currentCart.status === 200, 'member cart read');
  const cartVersion = currentCart.json('version');
  const set = http.put(`${base}/cart/lines/${first.variantIds[0]}`, JSON.stringify({ quantity: 1, expectedVersion: cartVersion }), params(memberHeaders, 'PUT /cart/lines/{variantId}'));
  assert(set.status === 200, 'fresh cart version succeeds');
  const staleCart = http.put(`${base}/cart/lines/${first.variantIds[0]}`, JSON.stringify({ quantity: 2, expectedVersion: cartVersion }), params(memberHeaders, 'PUT /cart/lines/{variantId}'));
  assert(staleCart.status === 409 && staleCart.json('code') === 'STALE_VERSION', 'stale cart version is exact 409');
  const afterCart = http.get(`${base}/cart`, params(memberHeaders, 'GET /cart'));
  assert(afterCart.json('lines')?.find((line) => line.variantId === first.variantIds[0])?.quantity === 1, 'stale cart edit does not overwrite');

  const product = http.get(`${base}/seller/products/${first.productIds[0]}`, params(own, 'GET /seller/products/{productId}'));
  assert(product.status === 200, 'own product read');
  const stock = product.json('variants')?.find((variant) => variant.id === first.variantIds[0])?.stock;
  assert(stock && Number.isInteger(stock.version), 'stock version exists');
  const updateBody = { onHand: stock.onHand, expectedVersion: stock.version };
  const updated = http.patch(`${base}/seller/stock/${first.variantIds[0]}`, JSON.stringify(updateBody), params(own, 'PATCH /seller/stock/{variantId}'));
  assert(updated.status === 200 && updated.json('version') === stock.version + 1, 'fresh stock version succeeds');
  const staleStock = http.patch(`${base}/seller/stock/${first.variantIds[0]}`, JSON.stringify(updateBody), params(own, 'PATCH /seller/stock/{variantId}'));
  assert(staleStock.status === 409 && staleStock.json('code') === 'STALE_VERSION', 'stale stock update is exact 409');
  const foreignRead = http.get(`${base}/seller/products/${first.productIds[0]}`, params(foreign, 'GET /seller/products/{productId}'));
  assert(foreignRead.status === 404, 'foreign Seller product read hides existence');
  const foreignUpdate = http.patch(`${base}/seller/stock/${first.variantIds[0]}`, JSON.stringify(updateBody), params(foreign, 'PATCH /seller/stock/{variantId}'));
  assert(foreignUpdate.status === 404, 'foreign Seller stock update hides existence');

  const preCheckoutVersion = updated.json('version');
  const checkout = http.post(`${base}/orders`, JSON.stringify({ addressId: first.addressId,
    cartVersion: afterCart.json('version'), paymentMethod: 'COD' }), {
    ...params(memberHeaders, 'POST /orders'), headers: { ...memberHeaders, 'Idempotency-Key': runId },
  });
  assert(checkout.status === 201 && checkout.json('sellerOrders')?.length === 1, 'checkout commits one Seller portion');
  const afterCheckout = ownedStock();
  assert(afterCheckout.onHand === stock.onHand - 1 && afterCheckout.version > preCheckoutVersion,
    'checkout decrements stock and advances version');
  const staleAfterCheckout = http.patch(`${base}/seller/stock/${first.variantIds[0]}`,
    JSON.stringify({ onHand: stock.onHand, expectedVersion: preCheckoutVersion }),
    params(own, 'PATCH /seller/stock/{variantId}'));
  assert(staleAfterCheckout.status === 409 && staleAfterCheckout.json('code') === 'STALE_VERSION',
    'pre-checkout stock version cannot overwrite checkout decrement');

  const cancel = http.post(`${base}/orders/${checkout.json('id')}/cancellation`, null,
    params(memberHeaders, 'POST /orders/{orderId}/cancellation'));
  assert(cancel.status === 200 && cancel.json('status') === 'CANCELLED', 'unpaid order cancellation succeeds');
  const afterCancel = ownedStock();
  assert(afterCancel.onHand === stock.onHand && afterCancel.version > afterCheckout.version,
    'cancellation restores stock once and advances version');
  const staleAfterCancel = http.patch(`${base}/seller/stock/${first.variantIds[0]}`,
    JSON.stringify({ onHand: stock.onHand - 1, expectedVersion: afterCheckout.version }),
    params(own, 'PATCH /seller/stock/{variantId}'));
  assert(staleAfterCancel.status === 409 && staleAfterCancel.json('code') === 'STALE_VERSION',
    'pre-cancellation stock version cannot overwrite restoration');
  assert(ownedStock().onHand === stock.onHand, 'stale stock updates preserve restored quantity');

  function ownedStock() {
    const response = http.get(`${base}/seller/products/${first.productIds[0]}`,
      params(own, 'GET /seller/products/{productId}'));
    assert(response.status === 200, 'own product remains visible');
    return response.json('variants')?.find((variant) => variant.id === first.variantIds[0])?.stock;
  }
}

export function handleSummary(data) { const safe = { ...data }; delete safe.setup_data;
  return { [`${resultsDir}/summary.json`]: JSON.stringify(safe, null, 2) }; }
function login(identity, password) {
  const r = http.post(`${base}/auth/login`, JSON.stringify({ login: identity, password }), params({ 'Content-Type': 'application/json' }, 'POST /auth/login'));
  if (r.status !== 200) exec.test.abort(`Synthetic probe login HTTP ${r.status}`);
  return r.json('accessToken');
}
function assert(ok, name) {
  check(null, { [name]: () => Boolean(ok) });
  if (!ok) { failures.add(1); exec.test.abort(`B2 probe failed: ${name}`); }
}
function params(headers, name) { return { headers, tags: { phase: 'B2', benchmark_scenario: 'contract_probe', name }, timeout: '5s' }; }
