\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'marketplace_benchmark_b0' THEN
    RAISE EXCEPTION 'B2 recovery check requires named disposable database';
  END IF;
END $$;
SELECT
  count(*) FILTER (WHERE state='active' AND pid<>pg_backend_pid()) AS active_sessions,
  count(*) FILTER (WHERE state='idle in transaction') AS stranded_transactions,
  count(*) FILTER (WHERE wait_event_type='Lock') AS lock_wait_sessions,
  count(*) FILTER (WHERE state='idle') AS idle_sessions
FROM pg_stat_activity WHERE datname=current_database();
