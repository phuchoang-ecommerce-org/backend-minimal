\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 contention stock setup requires named disposable database';
  END IF;
END $$;
BEGIN;
WITH changed AS (
  UPDATE marketplace.stock SET on_hand=:'units'::integer,version=version+1
  WHERE variant_id=(SELECT id FROM marketplace.variant WHERE sku='B0-SKU-000000000000')
    AND on_hand=10000 AND :'units'::integer BETWEEN 1 AND 1000 RETURNING 1
)
SELECT 1/count(*) AS exact_one_row FROM changed;
COMMIT;
SELECT s.variant_id,s.on_hand FROM marketplace.stock s JOIN marketplace.variant v ON v.id=s.variant_id
WHERE v.sku='B0-SKU-000000000000';
