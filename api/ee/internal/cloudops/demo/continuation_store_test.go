package demo

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

type continuationTestTx struct {
	pgx.Tx
	query              func(string, ...any) pgx.Row
	exec               func(string, ...any) (pgconn.CommandTag, error)
	commitErr          error
	commits, rollbacks int
}

type continuationTestRow func(...any) error

func (f continuationTestRow) Scan(dst ...any) error { return f(dst...) }

func (tx *continuationTestTx) QueryRow(_ context.Context, sql string, args ...any) pgx.Row {
	return tx.query(sql, args...)
}

func (tx *continuationTestTx) Exec(_ context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	return tx.exec(sql, args...)
}

func (tx *continuationTestTx) Commit(context.Context) error {
	tx.commits++
	return tx.commitErr
}

func (tx *continuationTestTx) Rollback(context.Context) error {
	tx.rollbacks++
	return nil
}

type continuationTestDB struct {
	seedContinuationDB
	tx     *continuationTestTx
	begins int
}

func (db *continuationTestDB) Begin(context.Context) (pgx.Tx, error) {
	db.begins++
	return db.tx, nil
}

func continuationTestReceipt() SeedStartReceipt {
	end := time.Now().UTC().Add(2 * time.Minute).Truncate(time.Microsecond)
	req := SeedStartRequest{Actor: uuid.New(), Organization: externalid.DeriveOrganizationID("org_test"), ExternalOrg: "org_test", LatestEnd: end}
	return SeedStartReceipt{Request: req, Attempt: uuid.New(), Generation: uuid.New(), ValidUntil: end}
}

func TestContinuationClaimConfirmsOnlyCommittedExactTuple(t *testing.T) {
	for _, tc := range []struct {
		name      string
		commitErr error
		want      error
	}{
		{name: "commit"},
		{name: "lost commit reply", commitErr: errors.New("lost response"), want: errSeedClaimUnknown},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := continuationTestReceipt()
			claimedAt := r.ValidUntil.Add(-time.Minute)
			var attempt uuid.UUID
			var events []string
			tx := &continuationTestTx{commitErr: tc.commitErr}
			tx.query = func(sql string, args ...any) pgx.Row {
				events = append(events, "candidate claim")
				require.Equal(t, claimSeedContinuationSQL, sql)
				attempt = args[3].(uuid.UUID)
				require.NotEqual(t, uuid.Nil, attempt)
				require.Equal(t, []any{r.Request.ExternalOrg, r.Request.Organization, r.Request.Actor, attempt, r.ValidUntil}, args)
				return continuationTestRow(func(d ...any) error {
					*d[0].(*uuid.UUID), *d[1].(*time.Time) = r.Generation, claimedAt
					return nil
				})
			}
			tx.exec = func(sql string, args ...any) (pgconn.CommandTag, error) {
				events = append(events, "insert v3 projection")
				require.Equal(t, insertSeedProjectionSQL, sql)
				require.Equal(t, []any{r.Request.ExternalOrg, claimedAt}, args)
				return pgconn.NewCommandTag("INSERT 0 1"), nil
			}
			db := &continuationTestDB{tx: tx}
			got, err := (&seedContinuationStore{db}).claimSeed(context.Background(), r.Request)
			require.Equal(t, []string{"candidate claim", "insert v3 projection"}, events)
			require.Equal(t, 1, db.begins)
			require.Equal(t, 1, tx.commits)
			require.Zero(t, tx.rollbacks)
			if tc.want != nil {
				require.ErrorIs(t, err, tc.want)
				require.Zero(t, got)
				return
			}
			require.NoError(t, err)
			r.Attempt = attempt
			require.Equal(t, r, got)
		})
	}
}

func TestContinuationClaimLeavesLegacyOwnershipAndAbandonedRowsUntouched(t *testing.T) {
	for _, tc := range []struct {
		name, status string
		owned, raced bool
		want         error
	}{
		{name: "missing permit", want: errSeedNotPrepared},
		{name: "failed with retained entities", status: "failed", owned: true, want: ErrSeedAlreadyOwned},
		{name: "owned even on insert race", status: "succeeded", owned: true, raced: true, want: ErrSeedAlreadyOwned},
		{name: "running regardless of age", status: "running", want: ErrSeedAlreadyRunning},
		{name: "failed without entities is not proof", status: "failed", want: errSeedNotPrepared},
		{name: "finished without entities is not virgin", status: "succeeded", want: errSeedNotPrepared},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := continuationTestReceipt()
			tx := &continuationTestTx{}
			queries := 0
			tx.query = func(sql string, args ...any) pgx.Row {
				queries++
				require.Equal(t, r.Request.ExternalOrg, args[0])
				if queries == 1 {
					require.Equal(t, claimSeedContinuationSQL, sql)
					return continuationTestRow(func(d ...any) error {
						if !tc.raced {
							return pgx.ErrNoRows
						}
						*d[0].(*uuid.UUID), *d[1].(*time.Time) = r.Generation, r.ValidUntil.Add(-time.Minute)
						return nil
					})
				}
				require.Equal(t, inspectSeedProjectionSQL, sql)
				return continuationTestRow(func(d ...any) error {
					if tc.status == "" {
						return pgx.ErrNoRows
					}
					*d[0].(*string), *d[1].(*bool) = tc.status, tc.owned
					return nil
				})
			}
			tx.exec = func(sql string, _ ...any) (pgconn.CommandTag, error) {
				require.True(t, tc.raced, "unexpected write")
				require.Equal(t, insertSeedProjectionSQL, sql)
				return pgconn.NewCommandTag("INSERT 0 0"), nil
			}
			got, err := (&seedContinuationStore{&continuationTestDB{tx: tx}}).claimSeed(context.Background(), r.Request)
			require.Zero(t, got)
			require.ErrorIs(t, err, tc.want)
			require.Equal(t, 2, queries)
			require.Zero(t, tx.commits)
			require.Equal(t, 1, tx.rollbacks)
		})
	}
}

type continuationDispatchDB struct {
	seedContinuationDB
	want                    []any
	t                       *testing.T
	taken, drift, loseReply bool
}

func (db *continuationDispatchDB) Exec(_ context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	require.Equal(db.t, takeSeedDispatchSQL, sql)
	if db.taken || db.drift || !slices.Equal(args, db.want) {
		return pgconn.NewCommandTag("UPDATE 0"), nil
	}
	db.taken = true
	if db.loseReply {
		return pgconn.CommandTag{}, errors.New("lost response")
	}
	return pgconn.NewCommandTag("UPDATE 1"), nil
}

func (db *continuationDispatchDB) QueryRow(_ context.Context, sql string, args ...any) pgx.Row {
	require.Equal(db.t, currentSeedDispatchSQL, sql)
	return continuationTestRow(func(d ...any) error {
		if !db.taken || db.drift || !slices.Equal(args, db.want) {
			return pgx.ErrNoRows
		}
		*d[0].(*int32) = 1
		return nil
	})
}

func TestContinuationDispatchStoreRequiresExactUnspentReceipt(t *testing.T) {
	r := continuationTestReceipt()
	db := &continuationDispatchDB{t: t, want: []any{r.Request.ExternalOrg, r.Request.Organization, r.Request.Actor, r.Attempt, r.Generation, r.ValidUntil}}
	store := &seedContinuationStore{db}
	ctx := context.Background()
	require.ErrorIs(t, store.currentSeedDispatch(ctx, r), errSeedFence)
	for _, edit := range []func(*SeedStartReceipt){
		func(r *SeedStartReceipt) { r.Request.Actor = uuid.New() },
		func(r *SeedStartReceipt) {
			r.Request.ExternalOrg = "other"
			r.Request.Organization = externalid.DeriveOrganizationID("other")
		},
		func(r *SeedStartReceipt) { r.Request.Organization = uuid.New() },
		func(r *SeedStartReceipt) { r.Attempt = uuid.New() },
		func(r *SeedStartReceipt) { r.Generation = uuid.New() },
		func(r *SeedStartReceipt) {
			r.ValidUntil = r.ValidUntil.Add(-time.Second)
			r.Request.LatestEnd = r.ValidUntil
		},
		func(r *SeedStartReceipt) { r.ValidUntil = r.ValidUntil.Add(-time.Second) },
		func(r *SeedStartReceipt) {
			r.ValidUntil = r.ValidUntil.Add(-3 * time.Minute)
			r.Request.LatestEnd = r.ValidUntil
		},
	} {
		altered := r
		edit(&altered)
		require.ErrorIs(t, store.takeSeedDispatch(ctx, altered), errSeedFence)
		require.ErrorIs(t, store.currentSeedDispatch(ctx, altered), errSeedFence)
	}
	require.NoError(t, store.takeSeedDispatch(ctx, r))
	require.NoError(t, store.currentSeedDispatch(ctx, r))
	require.ErrorIs(t, store.takeSeedDispatch(ctx, r), errSeedFence)
	db.drift = true
	require.ErrorIs(t, store.currentSeedDispatch(ctx, r), errSeedFence)
}
