\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 contention reconciliation requires named disposable database';
  END IF;
END $$;
WITH run_orders AS (
  SELECT id,idempotency_key FROM marketplace.customer_order WHERE idempotency_key LIKE :'run_id' || '-%'
), portions AS (
  SELECT so.customer_order_id,count(*) AS n FROM marketplace.seller_order so
  JOIN run_orders o ON o.id=so.customer_order_id GROUP BY so.customer_order_id
), lines AS (
  SELECT so.customer_order_id,count(ol.id) AS n FROM marketplace.seller_order so
  JOIN run_orders o ON o.id=so.customer_order_id
  LEFT JOIN marketplace.order_line ol ON ol.seller_order_id=so.id GROUP BY so.customer_order_id
), audits AS (
  SELECT o.id,count(a.id) AS n FROM run_orders o LEFT JOIN marketplace.audit_entry a
  ON a.resource_id=o.id AND a.resource_type='CUSTOMER_ORDER' AND a.action='ORDER_PLACED' GROUP BY o.id
)
SELECT
  (SELECT count(*) FROM run_orders) AS successful_orders,
  :'expected_successes'::integer AS expected_successes,
  (SELECT on_hand FROM marketplace.stock WHERE variant_id=(SELECT id FROM marketplace.variant WHERE sku='B0-SKU-000000000000')) AS remaining_stock,
  :'initial_stock'::integer-(SELECT count(*) FROM run_orders) AS expected_remaining_stock,
  (SELECT count(*) FROM marketplace.stock WHERE on_hand<0) AS negative_stock_rows,
  (SELECT count(*) FROM run_orders o LEFT JOIN portions p ON p.customer_order_id=o.id WHERE coalesce(p.n,0)<>1) AS partial_portion_rows,
  (SELECT count(*) FROM run_orders o LEFT JOIN lines l ON l.customer_order_id=o.id WHERE coalesce(l.n,0)<>1) AS partial_line_rows,
  (SELECT count(*) FROM audits WHERE n<>1) AS audit_mismatch,
  (SELECT count(*) FROM (SELECT idempotency_key FROM run_orders GROUP BY idempotency_key HAVING count(*)<>1) x) AS duplicate_keys,
  (SELECT count(*) FROM marketplace.audit_entry WHERE action='ORDER_PLACED')-:'baseline_placed_audits'::bigint
    AS global_placed_audit_delta,
  (SELECT count(*) FROM marketplace.audit_entry WHERE action='ORDER_PLACED')-:'baseline_placed_audits'::bigint
    -(SELECT count(*) FROM run_orders) AS unmatched_placed_audit_delta;
