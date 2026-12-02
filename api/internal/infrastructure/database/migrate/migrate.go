// Package migrate runs schema migrations in admin and test processes. The API
// checks schema readiness through database without importing this package.
package migrate

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"

	_ "github.com/jackc/pgx/v5/stdlib" // Register the pgx database/sql driver.
	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database"
)

// openDB opens a database/sql connection over the pgx stdlib driver and
// verifies connectivity with a ping. Callers are responsible for closing it.
func openDB(connString string) (*sql.DB, error) {
	db, err := sql.Open("pgx", connString)
	if err != nil {
		return nil, fmt.Errorf("failed to open database connection: %w", err)
	}

	if err := db.Ping(); err != nil {
		if closeErr := db.Close(); closeErr != nil {
			slog.Warn("failed to close database connection", "error", closeErr)
		}
		return nil, fmt.Errorf("failed to ping database: %w", err)
	}

	return db, nil
}

// newProvider builds a goose provider over the embedded migrations, guarded
// by a Postgres advisory-lock session locker so concurrent migrators (e.g.
// a Helm pre-upgrade hook overlapping an operator's manual `migrate up`)
// serialize instead of corrupting goose_db_version.
func newProvider(db *sql.DB) (*goose.Provider, error) {
	fsys, err := database.MigrationFiles()
	if err != nil {
		return nil, fmt.Errorf("failed to access embedded migrations: %w", err)
	}

	sessionLocker, err := lock.NewPostgresSessionLocker()
	if err != nil {
		return nil, fmt.Errorf("failed to create migration session locker: %w", err)
	}

	provider, err := goose.NewProvider(
		goose.DialectPostgres,
		db,
		fsys,
		goose.WithSessionLocker(sessionLocker),
	)
	if err != nil {
		return nil, fmt.Errorf("failed to create migration provider: %w", err)
	}

	return provider, nil
}

// Up applies all pending migrations to the database at connString.
func Up(connString string) error {
	slog.Info("Starting database migrations.")

	db, err := openDB(connString)
	if err != nil {
		return err
	}
	defer func(db *sql.DB) {
		if closeErr := db.Close(); closeErr != nil {
			slog.Warn("failed to close database connection", "error", closeErr)
		}
	}(db)

	provider, err := newProvider(db)
	if err != nil {
		return err
	}

	ctx := context.Background()

	// goose applies each migration in its own transaction, so a failure
	// leaves the database at the last successfully applied version - there
	// is no partially-applied migration to unwind. Recovery is fix-forward
	// (fix the migration, `migrate up` again) or an explicit, operator-
	// guarded `migrate down-to`; we deliberately don't auto-rollback here,
	// since silently reverting a failed migration would mask the failure
	// and could itself fail, leaving two errors to untangle instead of one.
	migrations, err := provider.Up(ctx)
	if err != nil {
		return fmt.Errorf("migration failed: %w", err)
	}

	if len(migrations) == 0 {
		slog.Info("No pending migrations to apply. Database is up to date.")
	} else {
		slog.Info("Successfully applied migrations", "count", len(migrations))
		for _, migration := range migrations {
			slog.Info(
				"Migration applied",
				"version", migration.Source.Version,
				"type", migration.Source.Type,
				"path", migration.Source.Path,
				"duration", migration.Duration,
			)
		}
	}

	slog.Info("Database migrations applied successfully.")
	return nil
}

// Status returns the applied/pending state of every migration known
// to this binary.
func Status(ctx context.Context, connString string) ([]*goose.MigrationStatus, error) {
	db, err := openDB(connString)
	if err != nil {
		return nil, err
	}
	defer func(db *sql.DB) {
		if closeErr := db.Close(); closeErr != nil {
			slog.Warn("failed to close database connection", "error", closeErr)
		}
	}(db)

	provider, err := newProvider(db)
	if err != nil {
		return nil, err
	}

	status, err := provider.Status(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to get migration status: %w", err)
	}

	return status, nil
}

// DownTo migrates the database down to the given version, session-locked
// like Up. This is destructive (it runs migrations' Down scripts,
// which commonly drop data/columns/tables) - callers are expected to gate it
// behind an explicit operator opt-in (see cmd/admin-tools's `migrate
// down-to`), not call it unconditionally.
func DownTo(ctx context.Context, connString string, version int64) error {
	db, err := openDB(connString)
	if err != nil {
		return err
	}
	defer func(db *sql.DB) {
		if closeErr := db.Close(); closeErr != nil {
			slog.Warn("failed to close database connection", "error", closeErr)
		}
	}(db)

	provider, err := newProvider(db)
	if err != nil {
		return err
	}

	if _, err := provider.DownTo(ctx, version); err != nil {
		return fmt.Errorf("failed to migrate down to version %d: %w", version, err)
	}

	return nil
}
