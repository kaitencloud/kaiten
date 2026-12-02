# shellcheck shell=sh
set -eu
# Lowercase keys are supplied by the CDC database Secret.
# shellcheck disable=SC2154
export PGHOST="$hostname" PGUSER="$username" PGPASSWORD="$password" PGDATABASE="$dbname" PGSSLMODE="$sslmode" PGPORT="$DB_PORT" PGCONNECT_TIMEOUT=5
# No replication slot creation or DDL. Reject a wrong publication/table/role
# before the operator can connect. The preceding matched admin image checks
# the embedded Core migration version using the runtime credential.
result=$(pg -qAt --set=publication="$PUBLICATION" --set=identity="${CORE_DB_IDENTITY:?missing prepared Core database identity}" <<'SQL'
SELECT NOT pg_is_in_recovery() AND EXISTS (SELECT 1 FROM pg_database WHERE datname = current_database()
   AND concat_ws(':', inet_server_addr(), inet_server_port(), oid) = :'identity')
   AND current_setting('wal_level') = 'logical'
   AND (SELECT rolreplication AND NOT rolsuper FROM pg_roles WHERE rolname = current_user)
   AND has_table_privilege(current_user, 'public.outbox_events', 'SELECT')
   AND has_function_privilege(current_user, 'pg_logical_emit_message(boolean,text,text)', 'EXECUTE')
   AND EXISTS (SELECT 1 FROM pg_publication WHERE pubname = :'publication' AND NOT puballtables AND pubinsert)
   AND (SELECT count(*) FROM pg_publication_tables WHERE pubname = :'publication') = 1
   -- A filtered publication can report healthy while dropping tenant events;
   -- a partial column list can remove fields required by the outbox router.
   AND EXISTS (SELECT 1 FROM pg_publication_tables
               WHERE pubname = :'publication' AND schemaname = 'public' AND tablename = 'outbox_events'
                 AND rowfilter IS NULL
                 AND attnames @> ARRAY(SELECT attname FROM pg_attribute
                     WHERE attrelid = 'public.outbox_events'::regclass
                       AND attnum > 0 AND NOT attisdropped AND attgenerated = ''));
SQL
)
[ "$result" = t ] || { echo 'Core CDC database role, WAL, outbox or publication check failed' >&2; exit 1; }
