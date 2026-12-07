package history

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"time"

	"github.com/jackc/pgx/v5"
)

// Reject application relations outside the expected schema as well: a Core
// database with a different search_path must not appear to be a new SaaS DB.
// PostgreSQL's internal relations, indexes and sequences are not app tables.
const catalogSQL = `
SELECT n.nspname::text, c.relname::text,
       c.relkind = 'r' AND c.relpersistence = 'p' AND NOT c.relispartition AND NOT c.relrowsecurity,
       ARRAY(SELECT a.attname::text || ':' || pg_catalog.format_type(a.atttypid, a.atttypmod)
                    || CASE WHEN a.attnotnull THEN '!' ELSE '' END
             FROM pg_catalog.pg_attribute a
             WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped)
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
  AND c.relkind IN ('r', 'p', 'f', 'v', 'm')
`

const (
	ledger = "goose_db_version"
	demo   = "demo_seed_run"
	inbox  = "inbox_events"
)

var (
	ledgerColumns = []string{"id:integer!", "is_applied:boolean!", "tstamp:timestamp without time zone!", "version_id:bigint!"}
	demoBefore3   = []string{"customer_slug:text", "external_organization_id:text!", "finished_at:timestamp with time zone", "instance_slug:text", "license_slug:text", "started_at:timestamp with time zone!", "status:text!"}
	demoAt3       = []string{"entities:jsonb", "external_organization_id:text!", "finished_at:timestamp with time zone", "started_at:timestamp with time zone!", "status:text!"}
	inboxColumns  = []string{"id:uuid!", "message_id:text!", "organization_id:text!", "processed_at:timestamp with time zone!", "source:text!"}
)

type targetError struct{ detail string }

func (e *targetError) Error() string {
	return "unsafe SaaS migration target: " + e.detail + "; verify the dedicated SaaS database and migration role"
}

type relation struct {
	schema, name string
	ordinary     bool
	columns      []string
}

type ledgerRow struct {
	version   int64
	applied   bool
	appliedAt time.Time
}

func inspect(ctx context.Context, conn *pgx.Conn) (state State, err error) {
	err = pgx.BeginTxFunc(ctx, conn, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		var schema string
		if err := tx.QueryRow(ctx, "SELECT COALESCE(pg_catalog.current_schema()::text, '')").Scan(&schema); err != nil {
			return fmt.Errorf("read SaaS migration schema: %w", err)
		}
		if schema == "" || schema == "information_schema" || strings.HasPrefix(schema, "pg_") {
			return &targetError{"no application schema on search_path"}
		}
		objects, err := tx.Query(ctx, catalogSQL)
		if err != nil {
			return fmt.Errorf("inspect SaaS migration target: %w", err)
		}
		relations, err := pgx.CollectRows(objects, func(row pgx.CollectableRow) (r relation, err error) {
			err = row.Scan(&r.schema, &r.name, &r.ordinary, &r.columns)
			return r, err
		})
		if err != nil {
			return fmt.Errorf("inspect SaaS migration target: %w", err)
		}
		tables, err := checkCatalog(schema, relations)
		if err != nil {
			return err
		}

		var rows []ledgerRow
		if _, hasLedger := tables[ledger]; hasLedger {
			// No unqualified/alternate-schema ledger lookups. Bound the read
			// to the longest valid prefix plus one row to detect excess history.
			history, err := tx.Query(ctx, "SELECT version_id, is_applied, tstamp FROM "+
				pgx.Identifier{schema, ledger}.Sanitize()+" ORDER BY id LIMIT $1", ExpectedVersion+2)
			if err != nil {
				return fmt.Errorf("read SaaS Goose history: %w", err)
			}
			rows, err = pgx.CollectRows(history, func(row pgx.CollectableRow) (r ledgerRow, err error) {
				err = row.Scan(&r.version, &r.applied, &r.appliedAt)
				return r, err
			})
			if err != nil {
				return fmt.Errorf("read SaaS Goose history: %w", err)
			}
		}
		state, err = checkHistory(tables, rows)
		return err
	})
	return state, err
}

func checkCatalog(schema string, relations []relation) (map[string][]string, error) {
	tables := make(map[string][]string, len(relations))
	for _, r := range relations {
		if r.schema != schema || !r.ordinary || (r.name != ledger && r.name != demo && r.name != inbox) {
			return nil, &targetError{fmt.Sprintf("unexpected relation %q.%q", r.schema, r.name)}
		}
		slices.Sort(r.columns)
		tables[r.name] = r.columns
	}
	if columns, exists := tables[ledger]; exists && !slices.Equal(columns, ledgerColumns) {
		return nil, &targetError{"unexpected Goose ledger columns"}
	}
	return tables, nil
}

func checkHistory(tables map[string][]string, rows []ledgerRow) (State, error) {
	var state State
	if _, hasLedger := tables[ledger]; hasLedger {
		if len(rows) == 0 {
			return State{}, &targetError{"Goose ledger is missing version zero"}
		}
		for idx, row := range rows {
			if idx > ExpectedVersion || row.version != int64(idx) || !row.applied {
				return State{}, &targetError{fmt.Sprintf("unexpected Goose history at version %d; expected an applied prefix of SaaS versions 0–%d", row.version, ExpectedVersion)}
			}
			state.appliedAt[idx] = row.appliedAt
		}
		state.version = len(rows) - 1
	}

	var wantDemo, wantInbox []string
	if state.version == ExpectedVersion {
		wantDemo = demoAt3
	} else if state.version >= 1 {
		wantDemo = demoBefore3
	}
	if state.version >= 2 {
		wantInbox = inboxColumns
	}
	for _, t := range []struct {
		name string
		want []string
	}{{demo, wantDemo}, {inbox, wantInbox}} {
		got, exists := tables[t.name]
		if exists != (t.want != nil) || !slices.Equal(got, t.want) {
			return State{}, &targetError{fmt.Sprintf("%s does not match SaaS version %d", t.name, state.version)}
		}
	}
	return state, nil
}
