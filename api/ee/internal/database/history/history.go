// Package history administers the retained, dedicated SaaS PostgreSQL database.
package history

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/saasdb"
)

//go:embed migrations/*.sql
var embedded embed.FS

const ExpectedVersion = 3

// State is a validated prefix of the legacy Goose history. A completely new
// database (no ledger) and a ledger holding only version zero both report zero.
type State struct {
	version   int
	appliedAt [ExpectedVersion + 1]time.Time
}

func (s State) Version() int                    { return s.version }
func (s State) AppliedAt(version int) time.Time { return s.appliedAt[version] }

// Read inspects the catalog and ledger without invoking Goose. Goose Status and
// GetDBVersion may initialize a missing ledger; read operations here never do.
func Read(ctx context.Context, dsn string) (State, error) {
	cfg, err := saasdb.ParseConnConfig(dsn)
	if err != nil {
		return State{}, err
	}
	conn, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		return State{}, errors.New("cannot connect to the dedicated SaaS database; check the migration credential and database access")
	}
	defer closeConnection(ctx, conn)
	return inspect(ctx, conn)
}

// Up uses the same Goose provider, version table and PostgreSQL advisory lock
// ID as the legacy binary, with preflight before Goose can write even version 0.
func Up(ctx context.Context, dsn string) error {
	cfg, err := saasdb.ParseConnConfig(dsn)
	if err != nil {
		return err
	}
	fsys, err := fs.Sub(embedded, "migrations")
	if err != nil {
		return err
	}

	// Goose Up checks/initializes the ledger even before its own locker runs.
	// Instead, hold the legacy session lock on the physical connection, from
	// before inspection through DB.Close. Each replacement connection (if
	// needed) must acquire it and pass preflight too. No second locker is needed.
	db := stdlib.OpenDB(*cfg, stdlib.OptionAfterConnect(prepareMigrationSession))
	defer db.Close()
	db.SetMaxOpenConns(1)
	provider, err := goose.NewProvider(goose.DialectPostgres, db, fsys,
		goose.WithTableName(ledger),
		goose.WithDisableGlobalRegistry(true),
	)
	if err != nil {
		return fmt.Errorf("create SaaS migration provider: %w", err)
	}
	if _, err := provider.Up(ctx); err != nil {
		// Connection errors may disclose connection details from the DSN.
		var checkErr *targetError
		if errors.As(err, &checkErr) {
			return checkErr
		}
		var connectErr *pgconn.ConnectError
		if errors.As(err, &connectErr) {
			return errors.New("cannot connect to the dedicated SaaS database; check the migration credential and database access")
		}
		return fmt.Errorf("apply SaaS migrations: %w", err)
	}
	return nil
}

func prepareMigrationSession(ctx context.Context, conn *pgx.Conn) (err error) {
	// The stdlib connector does not close the physical connection when this
	// hook fails. Close it explicitly, including after an acquired advisory lock.
	defer func() {
		if err != nil {
			closeConnection(ctx, conn)
		}
	}()
	lockCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	if _, err := conn.Exec(lockCtx, "SELECT pg_catalog.pg_advisory_lock($1)", lock.DefaultLockID); err != nil {
		return fmt.Errorf("acquire the SaaS migration advisory lock: %w", err)
	}
	state, err := inspect(ctx, conn)
	if err != nil {
		return err
	}
	return state.checkUp()
}

func (s State) checkUp() error {
	// Applying 3 to an existing 1/2 would drop demo ownership slugs. The raw
	// legacy SQL must not guess how to preserve that data (or who still owns it).
	if s.version > 0 && s.version < ExpectedVersion {
		return &targetError{fmt.Sprintf("version %d requires a separate reviewed upgrade to preserve demo ownership", s.version)}
	}
	return nil
}

func closeConnection(ctx context.Context, conn *pgx.Conn) {
	closeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	_ = conn.Close(closeCtx)
}
