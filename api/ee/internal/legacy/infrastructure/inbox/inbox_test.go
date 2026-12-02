package inbox

import (
	"context"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"
)

func TestCheckpointSerializesTheSameStepAcrossConnections(t *testing.T) {
	image := os.Getenv("KAITEN_TEST_RETAINED_SAAS_POSTGRES_IMAGE")
	if image == "" {
		t.Skip("set KAITEN_TEST_RETAINED_SAAS_POSTGRES_IMAGE to run the disposable PostgreSQL test")
	}
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	db, err := postgres.Run(ctx, image, postgres.BasicWaitStrategies())
	testcontainers.CleanupContainer(t, db)
	require.NoError(t, err)
	dsn, err := db.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)
	require.NoError(t, history.Up(ctx, dsn))
	pool, err := pgxpool.New(ctx, dsn)
	require.NoError(t, err)
	defer pool.Close()
	first, second := New(pool), New(pool)

	step := Message{OrganizationID: "fixture-org", Source: "fixture:usage-decision", MessageID: "evt-1"}
	entered, finish := make(chan struct{}), make(chan struct{})
	var release sync.Once
	resume := func() { release.Do(func() { close(finish) }) }
	defer resume()
	type result struct {
		remembered bool
		err        error
	}
	one, two := make(chan result, 1), make(chan result, 1)
	go func() {
		remembered, err := first.Checkpoint(ctx, step, func() bool {
			close(entered)
			<-finish
			return true
		})
		one <- result{remembered, err}
	}()
	select {
	case <-entered:
	case err := <-one:
		t.Fatalf("initial checkpoint failed before entering the callback: %+v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	var reclassified atomic.Bool
	go func() {
		remembered, err := second.Checkpoint(ctx, step, func() bool {
			reclassified.Store(true)
			return false
		})
		two <- result{remembered, err}
	}()
	// Confirm the second backend really attempted overlapping work. Without
	// the lock it can classify from an empty inbox while the first is open.
	require.Eventually(t, func() bool {
		var waiting bool
		err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted)`).Scan(&waiting)
		return err == nil && waiting
	}, 5*time.Second, 20*time.Millisecond)
	resume()
	for _, ch := range []chan result{one, two} {
		select {
		case result := <-ch:
			require.NoError(t, result.err)
			require.True(t, result.remembered)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	require.False(t, reclassified.Load())
	stored, err := second.AlreadyProcessed(ctx, step)
	require.NoError(t, err)
	require.True(t, stored)
}
