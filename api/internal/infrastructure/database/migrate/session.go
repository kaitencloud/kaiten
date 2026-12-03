package migrate

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/pressly/goose/v3/lock"
)

// LockSession takes the same session advisory lock as Goose's default
// PostgreSQL locker. Close the physical session to release it, on every path.
func LockSession(ctx context.Context, conn *pgx.Conn) error {
	lockCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	if _, err := conn.Exec(lockCtx, "SELECT pg_catalog.pg_advisory_lock($1)", lock.DefaultLockID); err != nil {
		return fmt.Errorf("acquire migration advisory lock: %w", err)
	}
	return nil
}

// CloseSession releases a session even if the migration context was canceled.
func CloseSession(ctx context.Context, conn *pgx.Conn) {
	closeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	_ = conn.Close(closeCtx)
}
