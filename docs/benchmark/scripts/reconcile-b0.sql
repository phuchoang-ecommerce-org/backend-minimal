-- Run only against the named disposable B0 database after a measured run.
-- Example: psql -v run_id=b0-run-1-... -f reconcile-b0.sql
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B0 reconciliation requires marketplace_benchmark_b0';
  END IF;
END $$;

WITH run_orders AS (
  SELECT id, member_id, total_usd, idempotency_key
  FROM marketplace.customer_order
  WHERE idempotency_key LIKE :'run_id' || '-%'
), portions AS (
  SELECT so.customer_order_id, count(*) AS portion_count, sum(so.total_usd) AS total_usd
  FROM marketplace.seller_order so JOIN run_orders o ON o.id = so.customer_order_id
  GROUP BY so.customer_order_id
), lines AS (
  SELECT so.customer_order_id, count(*) AS line_count, sum(ol.line_total_usd) AS total_usd
  FROM marketplace.seller_order so
  JOIN run_orders o ON o.id = so.customer_order_id
  JOIN marketplace.order_line ol ON ol.seller_order_id = so.id
  GROUP BY so.customer_order_id
), audits AS (
  SELECT o.id, count(a.id) AS audit_count
  FROM run_orders o LEFT JOIN marketplace.audit_entry a
    ON a.resource_id = o.id AND a.resource_type = 'CUSTOMER_ORDER' AND a.action = 'ORDER_PLACED'
  GROUP BY o.id
)
SELECT
  (SELECT count(*) FROM run_orders) AS created_orders,
  (SELECT count(*) FROM run_orders) * 2 AS expected_stock_delta,
  (SELECT sum(10000 - on_hand) FROM marketplace.stock) AS actual_stock_delta,
  (SELECT count(*) FROM run_orders o LEFT JOIN portions p ON p.customer_order_id = o.id WHERE coalesce(p.portion_count, 0) <> 2) AS seller_portion_mismatch,
  (SELECT count(*) FROM run_orders o LEFT JOIN lines l ON l.customer_order_id = o.id WHERE coalesce(l.line_count, 0) <> 2) AS line_count_mismatch,
  (SELECT count(*) FROM run_orders o LEFT JOIN portions p ON p.customer_order_id = o.id LEFT JOIN lines l ON l.customer_order_id = o.id WHERE o.total_usd IS DISTINCT FROM p.total_usd OR o.total_usd IS DISTINCT FROM l.total_usd) AS amount_mismatch,
  (SELECT count(*) FROM audits WHERE audit_count <> 1) AS audit_mismatch,
  (SELECT count(*) FROM (SELECT idempotency_key FROM run_orders GROUP BY idempotency_key HAVING count(*) <> 1) duplicates) AS duplicate_keys,
  (SELECT count(*) FROM marketplace.cart_line cl JOIN marketplace.cart c ON c.id = cl.cart_id WHERE c.member_id IN (SELECT member_id FROM run_orders)) AS cart_lines_remaining;
