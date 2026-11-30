\set ON_ERROR_STOP on
\if :{?baseline_stock_delta}
\else
  \set baseline_stock_delta 0
\endif
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 reconciliation requires named disposable database';
  END IF;
END $$;

WITH run_orders AS (
  SELECT id,member_id,idempotency_key,status,total_usd FROM marketplace.customer_order
  WHERE idempotency_key LIKE :'run_id' || '-%'
), portions AS (
  SELECT so.customer_order_id,count(*) AS n,count(*) FILTER (WHERE so.payment_status='PAID') AS paid,
    sum(so.total_usd) AS total FROM marketplace.seller_order so JOIN run_orders o ON o.id=so.customer_order_id
  GROUP BY so.customer_order_id
), lines AS (
  SELECT so.customer_order_id,count(*) AS n,sum(ol.line_total_usd) AS total
  FROM marketplace.seller_order so JOIN run_orders o ON o.id=so.customer_order_id
  JOIN marketplace.order_line ol ON ol.seller_order_id=so.id GROUP BY so.customer_order_id
), audits AS (
  SELECT o.id,count(a.id) FILTER (WHERE a.action='ORDER_PLACED') AS placed,
    count(a.id) FILTER (WHERE a.action='ORDER_CANCELLED') AS cancelled
  FROM run_orders o LEFT JOIN marketplace.audit_entry a ON a.resource_id=o.id
    AND a.resource_type='CUSTOMER_ORDER' GROUP BY o.id
), paid_audits AS (
  SELECT o.id,count(a.id) AS n FROM run_orders o
  JOIN marketplace.seller_order so ON so.customer_order_id=o.id
  LEFT JOIN marketplace.audit_entry a ON a.resource_id=so.id
    AND a.resource_type='SELLER_ORDER' AND a.action='SELLER_ORDER_PAID' GROUP BY o.id
)
SELECT
  (SELECT count(*) FROM run_orders) AS created_orders,
  (SELECT count(*) FROM run_orders WHERE status='CANCELLED') AS cancelled_orders,
  (SELECT count(*) FROM run_orders WHERE status='PLACED') AS retained_orders,
  (SELECT count(*) FROM run_orders WHERE status='PLACED')*2 AS expected_stock_delta,
  (SELECT sum(10000-on_hand) FROM marketplace.stock)-:'baseline_stock_delta'::bigint AS actual_stock_delta,
  (SELECT count(*) FROM run_orders o LEFT JOIN portions p ON p.customer_order_id=o.id WHERE coalesce(p.n,0)<>2) AS portion_mismatch,
  (SELECT count(*) FROM run_orders o LEFT JOIN lines l ON l.customer_order_id=o.id WHERE coalesce(l.n,0)<>2) AS line_mismatch,
  (SELECT count(*) FROM run_orders o LEFT JOIN portions p ON p.customer_order_id=o.id LEFT JOIN lines l ON l.customer_order_id=o.id WHERE o.total_usd IS DISTINCT FROM p.total OR o.total_usd IS DISTINCT FROM l.total) AS amount_mismatch,
  (SELECT count(*) FROM run_orders o JOIN portions p ON p.customer_order_id=o.id WHERE (o.status='CANCELLED' AND p.paid<>0) OR (o.status='PLACED' AND p.paid NOT IN (0,2))) AS payment_state_mismatch,
  (SELECT count(*) FROM run_orders o JOIN audits a ON a.id=o.id WHERE a.placed<>1 OR a.cancelled<>(o.status='CANCELLED')::int) AS order_audit_mismatch,
  (SELECT count(*) FROM run_orders o JOIN portions p ON p.customer_order_id=o.id JOIN paid_audits a ON a.id=o.id WHERE a.n<>p.paid) AS payment_audit_mismatch,
  (SELECT count(*) FROM (SELECT idempotency_key FROM run_orders GROUP BY idempotency_key HAVING count(*)<>1) x) AS duplicate_keys,
  (SELECT count(*) FROM marketplace.cart_line cl JOIN marketplace.cart c ON c.id=cl.cart_id WHERE c.member_id IN (SELECT member_id FROM run_orders)) AS remaining_cart_lines;
