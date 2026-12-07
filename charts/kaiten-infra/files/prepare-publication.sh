# shellcheck shell=sh
set -eu
# Only used with the bundled database; the migration role owns the captured
# table. Never alter, drop or recreate an existing publication or slot here.
pg -q --set=publication="$PUBLICATION" --set=identity="${CORE_DB_IDENTITY:?missing prepared Core database identity}" <<'SQL'
BEGIN;
SELECT current_database() = 'kaiten' AND current_user = 'kaiten_migrate'
   AND NOT pg_is_in_recovery() AND EXISTS (SELECT 1 FROM pg_database WHERE datname = current_database()
     AND concat_ws(':', inet_server_addr(), inet_server_port(), oid) = :'identity') AS expected_identity \gset
\if :expected_identity
  REVOKE INSERT, UPDATE, DELETE ON TABLE public.goose_db_version FROM kaiten_runtime;
  SELECT format('GRANT INSERT, UPDATE, DELETE ON TABLE %I.%I TO kaiten_runtime', schemaname, tablename)
    FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user AND tablename <> 'goose_db_version' \gexec
  -- Future migrations can add runtime tables. The history table already exists
  -- at this point and is never recreated by supported upgrades.
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT INSERT, UPDATE, DELETE ON TABLES TO kaiten_runtime;
  GRANT SELECT ON TABLE public.outbox_events TO kaiten_cdc;
  SELECT NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = :'publication') AS publication_missing \gset
  \if :publication_missing
    CREATE PUBLICATION :"publication" FOR TABLE public.outbox_events WITH (publish = 'insert');
  \endif
\else
  \echo Unexpected database or migration role; refusing to configure publication
  -- Force ON_ERROR_STOP to abort and return a failed process, not \quit (0).
  DO $$ BEGIN RAISE EXCEPTION 'unexpected database or migration role'; END $$;
\endif
COMMIT;
SQL
