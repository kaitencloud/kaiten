// Package target verifies the independently pinned identity of an already
// initialized PostgreSQL migration target. It never writes to the database.
package target

import (
	"context"
	"errors"
	"regexp"

	"github.com/jackc/pgx/v5"
)

var fingerprintPattern = regexp.MustCompile(`\A[0-9a-f]{64}\z`)

func ValidFingerprint(value string) bool {
	return fingerprintPattern.MatchString(value)
}

// Fingerprint binds the database name, database OID, migration schema and
// immutable Goose version-zero initialization timestamp. It is not a secret.
// A physical clone preserves these identifiers; see the chart operator docs.
func Fingerprint(ctx context.Context, conn *pgx.Conn) (string, error) {
	const query = `WITH baseline AS (
    SELECT (SELECT CASE WHEN is_applied AND pg_catalog.isfinite(tstamp) THEN tstamp END
            FROM goose_db_version WHERE version_id = 0) AS initialized_at
)
SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.json_build_array(d.datname::text, d.oid::text,
        pg_catalog.current_schema()::text, b.initialized_at)::text, 'UTF8')), 'hex')
FROM pg_catalog.pg_database AS d CROSS JOIN baseline AS b
WHERE d.datname = pg_catalog.current_database() AND b.initialized_at IS NOT NULL`
	var got string
	if err := conn.QueryRow(ctx, query).Scan(&got); err != nil {
		return "", errors.New("cannot read migration target fingerprint from the initialized Goose ledger")
	}
	return got, nil
}

func Verify(ctx context.Context, conn *pgx.Conn, expected string) error {
	actual, err := Fingerprint(ctx, conn)
	if err != nil {
		return err
	}
	if actual != expected {
		return errors.New("migration target fingerprint does not match the configured pin")
	}
	return nil
}
