\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 activity diagnostic requires named disposable database';
  END IF;
END $$;
SELECT now() AS sampled_at,
  count(*) FILTER (WHERE state='idle in transaction') AS idle_in_transaction,
  max(extract(epoch FROM now()-xact_start)) FILTER (WHERE state='idle in transaction') AS max_idle_transaction_age_seconds,
  count(*) FILTER (WHERE wait_event_type='Lock') AS lock_wait_sessions,
  max(extract(epoch FROM now()-xact_start)) FILTER (WHERE wait_event_type='Lock') AS max_lock_wait_transaction_age_seconds
FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid();
