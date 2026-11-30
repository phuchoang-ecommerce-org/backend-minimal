\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 replay reconciliation requires named disposable database';
  END IF;
END $$;
WITH order_row AS (
  SELECT id FROM marketplace.customer_order WHERE idempotency_key=:'run_id'
), portions AS (
  SELECT count(*) AS n FROM marketplace.seller_order WHERE customer_order_id IN (SELECT id FROM order_row)
), lines AS (
  SELECT count(*) AS n FROM marketplace.order_line WHERE seller_order_id IN
    (SELECT id FROM marketplace.seller_order WHERE customer_order_id IN (SELECT id FROM order_row))
), audits AS (
  SELECT count(*) AS n FROM marketplace.audit_entry WHERE action='ORDER_PLACED'
    AND resource_type='CUSTOMER_ORDER' AND resource_id IN (SELECT id FROM order_row)
)
SELECT (SELECT count(*) FROM order_row) AS created_orders,
  (SELECT n FROM portions) AS seller_portions,
  (SELECT n FROM lines) AS order_lines,
  (SELECT n FROM audits) AS placed_audits,
  (SELECT sum(10000-on_hand) FROM marketplace.stock) AS stock_delta,
  (SELECT count(*) FROM marketplace.cart_line cl JOIN marketplace.cart c ON c.id=cl.cart_id
    WHERE c.member_id=(SELECT member_id FROM marketplace.account WHERE normalized_login='b0.member.000001@example.test')) AS remaining_cart_lines;
