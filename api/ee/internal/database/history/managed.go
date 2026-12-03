package history

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/target"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
)

// PreflightManaged is read-only. Validate both databases before Core can write.
func PreflightManaged(ctx context.Context, dsn, pin string) (string, error) {
	conn, err := connect(ctx, dsn)
	if err != nil {
		return "", err
	}
	defer closeConnection(ctx, conn)
	return checkManaged(ctx, conn, pin)
}

// UpManaged uses the same migrations and lock. Recheck the pin before Goose
// touches the ledger; the existing version-3 database needs no changes.
func UpManaged(ctx context.Context, dsn, pin string) error {
	return up(ctx, dsn, func(ctx context.Context, conn *pgx.Conn) (err error) {
		defer func() {
			if err != nil {
				closeConnection(ctx, conn)
			}
		}()
		if err := migrate.LockSession(ctx, conn); err != nil {
			return err
		}
		_, err = checkManaged(ctx, conn, pin)
		return err
	})
}

func checkManaged(ctx context.Context, conn *pgx.Conn, pin string) (string, error) {
	marker, err := target.VerifyBinding(ctx, conn, pin)
	if err != nil {
		return "", err
	}
	state, err := inspect(ctx, conn)
	if err != nil {
		return "", err
	}
	// A partial first run has not started the serving application. An older,
	// populated SaaS store still needs the separately reviewed ownership upgrade.
	if state.Version() > 0 && state.Version() < ExpectedVersion {
		query := "SELECT EXISTS (SELECT FROM public.demo_seed_run)"
		if state.Version() >= 2 {
			query += " OR EXISTS (SELECT FROM public.inbox_events)"
		}
		var populated bool
		if err := conn.QueryRow(ctx, query).Scan(&populated); err != nil {
			return "", fmt.Errorf("check partial SaaS initialization: %w", err)
		}
		if populated {
			return "", errors.New("partial SaaS history contains live data; a separately reviewed upgrade is required")
		}
	}
	return marker, nil
}
