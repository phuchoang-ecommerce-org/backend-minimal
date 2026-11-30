\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 after-state replay reconciliation requires named disposable database';
  END IF;
END $$;
WITH order_row AS (
  SELECT id,status FROM marketplace.customer_order WHERE idempotency_key=:'run_id'
), portions AS (
  SELECT id,payment_status FROM marketplace.seller_order WHERE customer_order_id IN (SELECT id FROM order_row)
), audits AS (
  SELECT action,count(*) AS n FROM marketplace.audit_entry WHERE resource_type='CUSTOMER_ORDER'
    AND resource_id IN (SELECT id FROM order_row) GROUP BY action
)
SELECT (SELECT count(*) FROM order_row) AS created_orders,
  (SELECT status FROM order_row) AS final_order_status,
  (SELECT count(*) FROM portions) AS seller_portions,
  (SELECT count(*) FROM portions WHERE payment_status='PAID') AS paid_portions,
  (SELECT count(*) FROM audits WHERE action='ORDER_PLACED' AND n=1) AS placed_audit_exact,
  (SELECT count(*) FROM audits WHERE action='ORDER_CANCELLED' AND n=1) AS cancelled_audit_exact,
  (SELECT sum(10000-on_hand) FROM marketplace.stock) AS stock_delta,
  (SELECT count(*) FROM marketplace.stock WHERE on_hand<0) AS negative_stock_rows,
  (SELECT count(*) FROM marketplace.cart_line cl JOIN marketplace.cart c ON c.id=cl.cart_id
    WHERE c.member_id=(SELECT id FROM marketplace.account WHERE normalized_login='b0.member.000001@example.test'))
    AS remaining_cart_lines;
