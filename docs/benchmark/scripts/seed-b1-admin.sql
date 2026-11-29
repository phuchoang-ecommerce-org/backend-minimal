-- Synthetic-only diagnostic actor. Run only in the disposable B0/B1 database.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B1 diagnostic actor requires marketplace_benchmark_b0';
  END IF;
END $$;

INSERT INTO marketplace.account(id, normalized_login, password_hash, role, status, display_name)
SELECT 'b37a4f98-dba2-4d31-97aa-feb1c9fc1e13'::uuid,
       'b1.admin@example.test', password_hash, 'ADMIN', 'ACTIVE', 'B1 Synthetic Admin'
FROM marketplace.account
WHERE normalized_login = 'b0.member.000001@example.test';
