\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 plans require named disposable database';
  END IF;
END $$;

SELECT id AS member_id FROM marketplace.account WHERE normalized_login='b0.member.000001@example.test' \gset
SELECT id AS seller_id FROM marketplace.seller_shop WHERE name='B0 Synthetic Shop 0001' \gset
SELECT created_at AS cursor_at,id AS cursor_id FROM marketplace.customer_order
WHERE member_id=:'member_id'::uuid ORDER BY created_at DESC,id DESC OFFSET 19 LIMIT 1 \gset

\echo PRODUCT_SEARCH
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
SELECT p.id,p.seller_id,p.category_id,p.title,p.description,p.published,p.version
FROM marketplace.product p JOIN marketplace.seller_shop s ON s.id=p.seller_id
WHERE p.published AND s.status='ACTIVE'
  AND (NULL::uuid IS NULL OR p.id<NULL::uuid)
  AND (NULL::uuid IS NULL OR p.category_id=NULL::uuid)
  AND ('Synthetic Common'::text IS NULL OR p.search_document @@ websearch_to_tsquery('simple','Synthetic Common'))
  AND EXISTS (SELECT 1 FROM marketplace.variant v WHERE v.product_id=p.id
    AND (NULL::numeric IS NULL OR v.price_usd>=NULL::numeric)
    AND (NULL::numeric IS NULL OR v.price_usd<=NULL::numeric))
ORDER BY p.id DESC LIMIT 21;

\echo OWN_ORDER_CURSOR_FIRST
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
SELECT id,created_at FROM marketplace.customer_order WHERE member_id=:'member_id'::uuid
ORDER BY created_at DESC,id DESC LIMIT 21;

\echo OWN_ORDER_CURSOR_NEXT
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
SELECT id,created_at FROM marketplace.customer_order WHERE member_id=:'member_id'::uuid
  AND (created_at,id)<(:'cursor_at'::timestamptz,:'cursor_id'::uuid)
ORDER BY created_at DESC,id DESC LIMIT 21;

\echo SELLER_PORTION_LIST
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
SELECT so.id,co.created_at FROM marketplace.seller_order so
JOIN marketplace.customer_order co ON co.id=so.customer_order_id
WHERE so.seller_id=:'seller_id'::uuid
ORDER BY co.created_at DESC,so.id DESC LIMIT 21;
