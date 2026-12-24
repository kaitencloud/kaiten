package advisory

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"
)

func TestTry(t *testing.T) {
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
	pool, err := pgxpool.New(ctx, dsn)
	require.NoError(t, err)
	defer pool.Close()
	one, other := New(pool), New(pool)

	never := func(context.Context) error { t.Error("ran beside the holder"); return nil }
	ran := func(ran *bool) func(context.Context) error {
		return func(context.Context) error { *ran = true; return nil }
	}

	stepFailed, elsewhere := errors.New("the step failed"), false
	held, err := one.Try(ctx, "customer-1", func(ctx context.Context) error {
		held, err := other.Try(ctx, "customer-1", never)
		require.NoError(t, err)
		require.False(t, held)
		held, err = other.Try(ctx, "customer-2", ran(&elsewhere))
		require.NoError(t, err)
		require.True(t, held)
		return stepFailed
	})
	require.True(t, held)
	require.ErrorIs(t, err, stepFailed)
	require.True(t, elsewhere)

	again := false
	held, err = other.Try(ctx, "customer-1", ran(&again))
	require.NoError(t, err)
	require.True(t, held && again, "released with the step, whatever came of it")
}
