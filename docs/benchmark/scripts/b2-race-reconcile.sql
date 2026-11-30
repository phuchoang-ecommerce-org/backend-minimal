\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 race reconciliation requires named disposable database';
  END IF;
END $$;
WITH root AS (
  SELECT id,status FROM marketplace.customer_order WHERE idempotency_key=:'run_id'
), portions AS (
  SELECT so.id,so.payment_status FROM marketplace.seller_order so JOIN root r ON r.id=so.customer_order_id
), order_audit AS (
  SELECT action,count(*) AS n FROM marketplace.audit_entry WHERE resource_type='CUSTOMER_ORDER'
    AND resource_id IN (SELECT id FROM root) GROUP BY action
), paid_audit AS (
  SELECT count(*) AS n FROM marketplace.audit_entry WHERE action='SELLER_ORDER_PAID'
    AND resource_type='SELLER_ORDER' AND resource_id IN (SELECT id FROM portions)
)
SELECT (SELECT count(*) FROM root) AS customer_orders,
  (SELECT status FROM root) AS final_status,
  (SELECT count(*) FROM portions) AS seller_portions,
  (SELECT count(*) FROM portions WHERE payment_status='PAID') AS paid_portions,
  (SELECT count(*) FROM order_audit WHERE action='ORDER_PLACED' AND n=1) AS placed_audit_exact,
  (SELECT count(*) FROM order_audit WHERE action='ORDER_CANCELLED' AND n=1) AS cancelled_audit_exact,
  (SELECT n FROM paid_audit) AS paid_audits,
  (SELECT sum(10000-s.on_hand) FROM marketplace.stock s WHERE s.variant_id IN
    (SELECT ol.variant_id FROM marketplace.order_line ol WHERE ol.seller_order_id IN (SELECT id FROM portions))) AS purchased_variant_stock_delta,
  (SELECT count(*) FROM marketplace.stock WHERE on_hand<0) AS negative_stock_rows;
