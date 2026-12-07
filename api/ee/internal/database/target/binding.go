package target

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

// BindingSQL is also the operator's read-only query for obtaining a pin before
// there is a Goose ledger. The database provisioner sets a distinct, immutable
// comment (kaiten-cloud:<uuid>) on each database, never on the DSN or session.
// Including the role distinguishes a migration credential from runtime access.
const BindingSQL = `SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.json_build_array(d.datname::text, d.oid::text,
        pg_catalog.current_schema()::text, current_user::text,
        pg_catalog.shobj_description(d.oid, 'pg_database'))::text, 'UTF8')), 'hex')
FROM pg_catalog.pg_database AS d
JOIN pg_catalog.pg_roles AS r ON r.rolname = current_user
WHERE d.datname = pg_catalog.current_database()
  AND pg_catalog.shobj_description(d.oid, 'pg_database') ~ '^kaiten-cloud:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  AND pg_catalog.current_schema() = 'public' AND current_user = session_user
  AND NOT (r.rolsuper OR r.rolreplication OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole)
  AND pg_catalog.has_schema_privilege(current_user, 'public', 'USAGE')
  AND pg_catalog.has_schema_privilege(current_user, 'public', 'CREATE')
  AND NOT pg_catalog.pg_is_in_recovery()`

// VerifyBinding also returns the database marker independently of role, so
// two logins into the same empty database cannot pass a two-target preflight.
func VerifyBinding(ctx context.Context, conn *pgx.Conn, expected string) (string, error) {
	const query = `SELECT pin.*, pg_catalog.shobj_description(d.oid, 'pg_database')
FROM (` + BindingSQL + `) AS pin
JOIN pg_catalog.pg_database AS d ON d.datname = pg_catalog.current_database()`
	var found, marker string
	if err := conn.QueryRow(ctx, query).Scan(&found, &marker); err != nil {
		return "", errors.New("cannot attest Cloud database binding; check the database marker, public schema and scoped migration role")
	}
	if found != expected {
		return "", errors.New("migration target fingerprint does not match the configured binding")
	}
	return marker, nil
}
