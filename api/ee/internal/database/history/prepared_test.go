package history

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
)

var fixtureStore = uuid.MustParse("0ca85e3e-d834-42ca-9793-97e55a7f67bc")

const fixtureDatabase = "fixture_saas"

func TestPreparedInspectionConfig(t *testing.T) {
	cfg, err := preparedConnConfig("postgres://inspector@localhost/fixture_saas?search_path=public&default_transaction_read_only=off&statement_timeout=0", fixtureDatabase, fixtureStore)
	require.NoError(t, err)
	require.Equal(t, fixtureDatabase, cfg.Database)
	for key, value := range map[string]string{
		"search_path": "pg_catalog,pg_temp", "default_transaction_read_only": "on", "row_security": "off",
		"statement_timeout": "5000", "lock_timeout": "1000",
	} {
		require.Equal(t, value, cfg.RuntimeParams[key], key)
	}
	_, err = preparedConnConfig("postgres://inspector@localhost/core", fixtureDatabase, fixtureStore)
	require.ErrorIs(t, err, errPreparedDatabase)
	_, err = preparedConnConfig("postgres://inspector@localhost/fixture_saas", fixtureDatabase, uuid.Nil)
	require.ErrorIs(t, err, errPreparedStore)
	t.Setenv("PGDATABASE", fixtureDatabase)
	_, err = preparedConnConfig("postgres://inspector@localhost", fixtureDatabase, fixtureStore)
	require.ErrorContains(t, err, "specify the dedicated database")
}

type preparedFixtureRelation struct {
	preparedShape
	plain bool
}

type preparedFixtureVersion struct {
	version int64
	applied bool
}

type preparedFixture struct {
	pgx.Tx                        // No implementation of writes or any other unexpected tx operations.
	t                             *testing.T
	catalog                       map[qualifiedTable]preparedFixtureRelation
	history                       []preparedFixtureVersion
	unresolved                    []UnresolvedJournalItem
	database, pinned, closed      bool
	beginErr, queryErr, commitErr error
	calls                         []string
}

func newPreparedFixture(t *testing.T) *preparedFixture {
	catalog := make(map[qualifiedTable]preparedFixtureRelation)
	for k, v := range preparedTables {
		catalog[k] = preparedFixtureRelation{preparedShape{slices.Clone(v.columns), slices.Clone(v.constraints), slices.Clone(v.indexes)}, true}
	}
	return &preparedFixture{t: t, catalog: catalog, database: true, pinned: true,
		history: []preparedFixtureVersion{{0, true}, {1, true}, {2, true}, {3, true}}}
}

func (f *preparedFixture) BeginTx(_ context.Context, opts pgx.TxOptions) (pgx.Tx, error) {
	f.calls = append(f.calls, "begin")
	require.Equal(f.t, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, opts)
	if f.beginErr != nil {
		return nil, f.beginErr
	}
	return f, nil
}

func (f *preparedFixture) Commit(context.Context) error {
	require.False(f.t, f.closed)
	f.closed = true
	f.calls = append(f.calls, "commit")
	return f.commitErr
}

func (f *preparedFixture) Rollback(context.Context) error {
	if f.closed {
		return pgx.ErrTxClosed
	}
	f.closed = true
	f.calls = append(f.calls, "rollback")
	return nil
}

func (f *preparedFixture) QueryRow(_ context.Context, sql string, args ...any) pgx.Row {
	return preparedFixtureRow(func(dst ...any) error {
		require.Len(f.t, dst, 1)
		switch sql {
		case preparedDatabaseSQL:
			f.calls = append(f.calls, "database")
			require.Equal(f.t, []any{fixtureDatabase}, args)
			*dst[0].(*bool) = f.database
		case preparedStoreSQL:
			f.calls = append(f.calls, "pin")
			require.Contains(f.t, sql, "FROM kaiten_ee_delivery.control")
			require.Equal(f.t, []any{fixtureStore}, args)
			*dst[0].(*bool) = f.pinned
		default:
			f.t.Fatalf("unexpected QueryRow: %s", sql)
		}
		return nil
	})
}

func (f *preparedFixture) Query(_ context.Context, sql string, args ...any) (pgx.Rows, error) {
	rows := &preparedFixtureRows{}
	switch sql {
	case preparedCatalogSQL:
		f.calls = append(f.calls, "catalog")
		require.Equal(f.t, []any{11}, args)
		if f.queryErr != nil {
			return nil, f.queryErr
		}
		for table, relation := range f.catalog {
			rows.items = append(rows.items, func(dst ...any) error {
				require.Len(f.t, dst, 6)
				*dst[0].(*string), *dst[1].(*string), *dst[2].(*bool) = table.schema, table.name, relation.plain
				*dst[3].(*[]string), *dst[4].(*[]string), *dst[5].(*[]string) = relation.columns, relation.constraints, relation.indexes
				return nil
			})
		}
	case preparedHistorySQL:
		f.calls = append(f.calls, "ledger")
		require.Contains(f.t, sql, "FROM public.goose_db_version ORDER BY id LIMIT $1")
		require.Equal(f.t, []any{5}, args)
		for _, version := range f.history {
			rows.items = append(rows.items, func(dst ...any) error {
				require.Len(f.t, dst, 2)
				*dst[0].(*int64), *dst[1].(*bool) = version.version, version.applied
				return nil
			})
		}
	case unresolvedJournalSQL:
		f.calls = append(f.calls, "unresolved")
		require.Equal(f.t, []any{2}, args)
		for _, item := range f.unresolved {
			rows.items = append(rows.items, func(dst ...any) error {
				require.Len(f.t, dst, 4)
				*dst[0].(*string), *dst[1].(*uuid.UUID), *dst[2].(*string), *dst[3].(*time.Time) = item.Kind, item.AttemptID, item.Phase, item.ClaimedAt
				return nil
			})
		}
	default:
		f.t.Fatalf("unexpected Query: %s", sql)
	}
	return rows, nil
}

type preparedFixtureRow func(...any) error

func (r preparedFixtureRow) Scan(dst ...any) error { return r(dst...) }

type preparedFixtureRows struct {
	pgx.Rows
	items []preparedFixtureRow
	pos   int
}

func (r *preparedFixtureRows) Next() bool            { r.pos++; return r.pos <= len(r.items) }
func (r *preparedFixtureRows) Scan(dst ...any) error { return r.items[r.pos-1](dst...) }
func (*preparedFixtureRows) Close()                  {}
func (*preparedFixtureRows) Err() error              { return nil }

func TestInspectPreparedOnePinnedSnapshot(t *testing.T) {
	const catalogCalls = "begin database catalog rollback"
	const ledgerCalls = "begin database catalog pin ledger rollback"
	privateErr := errors.New("driver detail / secret credential / SQL")
	at := func(f *preparedFixture, schema, name string, change func(*preparedFixtureRelation)) {
		k := qualifiedTable{schema, name}
		r := f.catalog[k]
		require.NotEmpty(f.t, r.columns)
		change(&r)
		f.catalog[k] = r
	}
	for _, tc := range []struct {
		name   string
		change func(*preparedFixture)
		calls  string
		want   error
	}{
		{"exact snapshot", nil, "begin database catalog pin ledger commit", nil},
		{"wrong database or PG major", func(f *preparedFixture) { f.database = false }, "begin database rollback", errPreparedDatabase},
		{"missing or wrong store pin", func(f *preparedFixture) { f.pinned = false }, "begin database catalog pin rollback", errPreparedStore},
		{"no candidate schema", func(f *preparedFixture) {
			maps.DeleteFunc(f.catalog, func(k qualifiedTable, _ preparedFixtureRelation) bool { return k.schema == preparedSchema })
		}, catalogCalls, errPreparedCatalog},
		{"only initial send installed", func(f *preparedFixture) {
			maps.DeleteFunc(f.catalog, func(k qualifiedTable, _ preparedFixtureRelation) bool {
				return k.schema == preparedSchema && strings.HasPrefix(k.name, "resend_")
			})
		}, catalogCalls, errPreparedCatalog},
		{"legacy inbox missing", func(f *preparedFixture) { delete(f.catalog, qualifiedTable{"public", inbox}) }, catalogCalls, errPreparedCatalog},
		{"legacy demo in wrong schema", func(f *preparedFixture) {
			f.catalog[qualifiedTable{"other", demo}] = f.catalog[qualifiedTable{"public", demo}]
			delete(f.catalog, qualifiedTable{"public", demo})
		}, catalogCalls, errPreparedCatalog},
		{"foreign relation present", func(f *preparedFixture) { f.catalog[qualifiedTable{"public", "unrelated"}] = preparedFixtureRelation{} }, catalogCalls, errPreparedCatalog},
		{"not a plain table", func(f *preparedFixture) {
			at(f, preparedSchema, "attempt", func(r *preparedFixtureRelation) { r.plain = false })
		}, catalogCalls, errPreparedCatalog},
		{"legacy inbox uniqueness removed", func(f *preparedFixture) {
			at(f, "public", inbox, func(r *preparedFixtureRelation) { r.indexes = r.indexes[1:] })
		}, catalogCalls, errPreparedCatalog},
		{"binding column changed", func(f *preparedFixture) {
			at(f, preparedSchema, "new_work", func(r *preparedFixtureRelation) {
				i := slices.Index(r.columns, "provider_app:text!@C")
				require.NotEqual(f.t, -1, i)
				r.columns[i] = "provider_app:text!@default"
			})
		}, catalogCalls, errPreparedCatalog},
		{"membership key omits generation", func(f *preparedFixture) {
			at(f, preparedSchema, "resend_admission", func(r *preparedFixtureRelation) {
				require.Equal(f.t, []string{"resend_admission_pkey:p:request_id,writer_generation"}, r.indexes)
				r.indexes[0] = "resend_admission_pkey:p:request_id"
			})
		}, catalogCalls, errPreparedCatalog},
		{"held resent rows omitted by partial index", func(f *preparedFixture) {
			at(f, preparedSchema, "resend_attempt", func(r *preparedFixtureRelation) {
				const canonical = "resend_attempt_pending_delivery:u:provider_app,endpoint_id,message_id"
				i := slices.Index(r.indexes, canonical+" WHERE (outcome = ANY (ARRAY[''::text, 'held'::text]))")
				require.NotEqual(f.t, -1, i)
				r.indexes[i] = canonical + " WHERE (outcome = ''::text)"
			})
		}, catalogCalls, errPreparedCatalog},
		{"state constraint replaced not just removed", func(f *preparedFixture) {
			at(f, preparedSchema, "attempt", func(r *preparedFixtureRelation) {
				i := slices.Index(r.constraints, "check:((sealed_envelope IS NULL) = (state = ANY (ARRAY['delivered'::text, 'suppressed'::text])))")
				require.NotEqual(f.t, -1, i)
				r.constraints[i] = "check:true"
			})
		}, catalogCalls, errPreparedCatalog},
		{"no ledger rows", func(f *preparedFixture) { f.history = nil }, ledgerCalls, errPreparedHistory},
		{"legacy v2", func(f *preparedFixture) { f.history = f.history[:3] }, ledgerCalls, errPreparedHistory},
		{"v4 recorded", func(f *preparedFixture) { f.history = append(f.history, preparedFixtureVersion{4, true}) }, ledgerCalls, errPreparedHistory},
		{"duplicate version", func(f *preparedFixture) { f.history[2].version = 1 }, ledgerCalls, errPreparedHistory},
		{"unapplied entry", func(f *preparedFixture) { f.history[1].applied = false }, ledgerCalls, errPreparedHistory},
		{"begin fails", func(f *preparedFixture) { f.beginErr = privateErr }, "begin", errPreparedUnavailable},
		{"catalog read fails", func(f *preparedFixture) { f.queryErr = privateErr }, catalogCalls, errPreparedUnavailable},
		{"commit fails", func(f *preparedFixture) { f.commitErr = privateErr }, "begin database catalog pin ledger commit", errPreparedUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newPreparedFixture(t)
			if tc.change != nil {
				tc.change(f)
			}
			err := inspectPreparedWith(t.Context(), f, fixtureDatabase, fixtureStore, nil)
			require.Equal(t, tc.want, err)
			require.Equal(t, strings.Fields(tc.calls), f.calls)
		})
	}
}
