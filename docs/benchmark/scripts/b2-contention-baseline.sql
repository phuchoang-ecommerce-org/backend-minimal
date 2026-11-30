\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 contention baseline requires named disposable database';
  END IF;
END $$;
SELECT
  (SELECT on_hand FROM marketplace.stock WHERE variant_id=(SELECT id FROM marketplace.variant
    WHERE sku='B0-SKU-000000000000')) AS initial_stock,
  (SELECT count(*) FROM marketplace.audit_entry WHERE action='ORDER_PLACED') AS baseline_placed_audits,
  (SELECT count(*) FROM marketplace.customer_order WHERE idempotency_key LIKE :'run_id' || '-%') AS existing_run_orders;
