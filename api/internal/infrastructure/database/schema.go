package database

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed migrations/*.sql
var embedMigrations embed.FS

// pgUndefinedTable is the Postgres SQLSTATE for "relation does not exist" -
// returned when querying goose_db_version before any migration has ever run.
const pgUndefinedTable = "42P01"

// MigrationFiles returns the embedded migration files rooted at the migration
// directory. Sharing the file set keeps the admin tool and readiness check on
// the same history without making the API depend on the migration driver.
func MigrationFiles() (fs.FS, error) {
	return fs.Sub(embedMigrations, "migrations")
}

// ExpectedVersion returns the highest migration version embedded in this
// binary, derived from the numeric prefix of migrations/*.sql filenames
// (goose's own versioning scheme). This is what the binary expects the
// schema to be at once fully migrated.
func ExpectedVersion() (int64, error) {
	return maxMigrationVersion(embedMigrations, "migrations/*.sql")
}

// maxMigrationVersion is factored out of ExpectedVersion so the filename
// parsing can be unit-tested against a fake fs.FS without depending on the
// real embedded migrations directory.
func maxMigrationVersion(fsys fs.FS, pattern string) (int64, error) {
	entries, err := fs.Glob(fsys, pattern)
	if err != nil {
		return 0, fmt.Errorf("failed to glob migrations: %w", err)
	}

	var maxVersion int64
	for _, entry := range entries {
		name := path.Base(entry)
		prefix, _, ok := strings.Cut(name, "_")
		if !ok {
			continue
		}
		version, err := strconv.ParseInt(prefix, 10, 64)
		if err != nil {
			continue
		}
		if version > maxVersion {
			maxVersion = version
		}
	}

	if maxVersion == 0 {
		return 0, errors.New("no migrations found")
	}

	return maxVersion, nil
}

// DBVersion returns the current schema version recorded in goose_db_version,
// or 0 if that table doesn't exist yet (a database that has never been
// migrated).
func DBVersion(ctx context.Context, pool *pgxpool.Pool) (int64, error) {
	var version int64
	err := pool.QueryRow(ctx, "SELECT COALESCE(max(version_id), 0) FROM goose_db_version").Scan(&version)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == pgUndefinedTable {
			return 0, nil
		}
		return 0, fmt.Errorf("failed to query schema version: %w", err)
	}

	return version, nil
}

// IsSchemaCurrent reports whether the database schema is at least as new as
// what this binary expects. This intentionally checks >=, not ==: during a
// rolling upgrade the DB can be ahead of an older binary instance still
// finishing its rollout, and that instance must stay Ready rather than start
// failing readiness against a schema version it merely doesn't know about.
func IsSchemaCurrent(ctx context.Context, pool *pgxpool.Pool) (bool, error) {
	expected, err := ExpectedVersion()
	if err != nil {
		return false, err
	}

	current, err := DBVersion(ctx, pool)
	if err != nil {
		return false, err
	}

	return current >= expected, nil
}
