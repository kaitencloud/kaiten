#!/bin/sh
# Sourced by docker-library/postgres during initdb only. Do not enable xtrace.
(
    set -eu
    runtime_pw=$(cat /kaiten-credentials/runtime/password)
    migration_pw=$(cat /kaiten-credentials/migration/password)
    cdc_pw=$(cat /kaiten-credentials/cdc/password)
    if [ -z "$runtime_pw" ] || [ -z "$migration_pw" ] || [ -z "$cdc_pw" ] ||
       [ "$runtime_pw" = "$migration_pw" ] || [ "$runtime_pw" = "$cdc_pw" ] ||
       [ "$migration_pw" = "$cdc_pw" ] || [ "$POSTGRES_PASSWORD" = "$runtime_pw" ] ||
       [ "$POSTGRES_PASSWORD" = "$migration_pw" ] || [ "$POSTGRES_PASSWORD" = "$cdc_pw" ]; then
        echo 'PostgreSQL roles require distinct, nonempty passwords' >&2
        exit 1
    fi
    export runtime_pw migration_pw cdc_pw
    psql -X --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv runtime_pw runtime_pw
\getenv migration_pw migration_pw
\getenv cdc_pw cdc_pw
BEGIN;
CREATE ROLE kaiten_runtime LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION PASSWORD :'runtime_pw';
CREATE ROLE kaiten_migrate LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION PASSWORD :'migration_pw';
CREATE ROLE kaiten_cdc LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB REPLICATION PASSWORD :'cdc_pw';
REVOKE ALL ON DATABASE kaiten FROM PUBLIC;
GRANT CONNECT ON DATABASE kaiten TO kaiten_runtime, kaiten_cdc;
-- CREATE on this database, not CREATEDB on the role, is needed to own a publication.
GRANT CONNECT, CREATE ON DATABASE kaiten TO kaiten_migrate;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO kaiten_migrate;
GRANT USAGE ON SCHEMA public TO kaiten_runtime, kaiten_cdc;
ALTER DEFAULT PRIVILEGES FOR ROLE kaiten_migrate IN SCHEMA public
    GRANT SELECT ON TABLES TO kaiten_runtime;
-- Do not grant blanket DML defaults before goose creates its history table.
-- The post-schema publication gate grants DML on Core tables only.
ALTER DEFAULT PRIVILEGES FOR ROLE kaiten_migrate IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO kaiten_runtime;
REVOKE EXECUTE ON FUNCTION pg_logical_emit_message(boolean, text, text),
                          pg_logical_emit_message(boolean, text, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pg_logical_emit_message(boolean, text, text) TO kaiten_cdc;
COMMIT;
SQL
    # The official entrypoint skips init scripts on subsequent boots once
    # PG_VERSION exists, even when a previous script failed. Readiness must
    # not mistake that partially initialized PVC for an initialized database.
    touch "$PGDATA/.kaiten-roles-ready"
)
