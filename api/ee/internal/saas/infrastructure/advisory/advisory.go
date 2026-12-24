// Package advisory makes one step run once at a time across every replica of
// this deployment, with a PostgreSQL advisory lock: no table, and nothing left
// behind by a process that dies.
package advisory

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Lock struct{ pool *pgxpool.Pool }

func New(pool *pgxpool.Pool) *Lock { return &Lock{pool: pool} }

// Try runs step while holding name, and answers false without running it when
// somebody else holds it. It never waits for the lock, so a step repeated by an
// impatient caller holds one connection and not one per attempt.
func (l *Lock) Try(ctx context.Context, name string, step func(context.Context) error) (bool, error) {
	held := false
	err := pgx.BeginFunc(ctx, l.pool, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, "SELECT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended($1, 0))", name).Scan(&held)
		if err != nil {
			return fmt.Errorf("take the advisory lock: %w", err)
		}
		if !held {
			return nil
		}
		return step(ctx)
	})
	return held, err
}
