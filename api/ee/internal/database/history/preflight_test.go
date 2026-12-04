package history

import (
	"crypto/sha256"
	"fmt"
	"io/fs"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/pressly/goose/v3"
)

func TestEmbeddedHistory(t *testing.T) {
	files := []struct {
		name   string
		digest string
	}{
		{"00001_create_demo_seed_run.sql", "78b8b37bb9a1ca9b88bd693af9c66eb18f71204a4e5183eefc1e25e526c677b5"},
		{"00002_create_inbox_events.sql", "e197677bce6c7f9e640e484af569a594c454ff9b71be56654510e23ff2a592c8"},
		{"00003_widen_demo_seed_run_entities.sql", "9e2221470a771511047c044585be289796a2fbd826cb563ca867a61b08d27d09"},
	}
	entries, err := embedded.ReadDir("migrations")
	if err != nil || len(entries) != len(files) || ExpectedVersion != len(files) {
		t.Fatalf("unexpected embedded history: %v (%v)", entries, err)
	}
	for _, file := range files {
		sql, err := fs.ReadFile(embedded, "migrations/"+file.name)
		if err != nil {
			t.Fatal(err)
		}
		if got := fmt.Sprintf("%x", sha256.Sum256(sql)); got != file.digest {
			t.Errorf("%s: got SHA-256 %s, want %s", file.name, got, file.digest)
		}
	}
	if ledger != goose.DefaultTablename {
		t.Fatalf("SaaS must use the legacy Goose table, got %s", ledger)
	}
}

func TestPreflight(t *testing.T) {
	appliedAt := time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC)
	rows := func(versions ...int64) []ledgerRow {
		var result []ledgerRow
		for _, v := range versions {
			result = append(result, ledgerRow{v, true, appliedAt})
		}
		return result
	}
	version0 := []relation{{"public", ledger, true, slices.Clone(ledgerColumns)}}
	version1 := append(slices.Clone(version0), relation{"public", demo, true, slices.Clone(demoBefore3)})
	version2 := append(slices.Clone(version1), relation{"public", inbox, true, slices.Clone(inboxColumns)})
	version3 := slices.Clone(version2)
	version3[1].columns = slices.Clone(demoAt3)

	for _, tt := range []struct {
		name    string
		rels    []relation
		rows    []ledgerRow
		want    int
		upOK    bool
		wantErr string
	}{
		{name: "empty database", upOK: true},
		{name: "zero baseline", rels: version0, rows: rows(0), upOK: true},
		{name: "legacy 1 read only", rels: version1, rows: rows(0, 1), want: 1},
		{name: "legacy 2 read only", rels: version2, rows: rows(0, 1, 2), want: 2},
		{name: "current legacy 3", rels: version3, rows: rows(0, 1, 2, 3), want: 3, upOK: true},
		{name: "Core timestamp history", rels: version0, rows: rows(0, 20260810000000), wantErr: "unexpected Goose history"},
		{name: "Core tables outside search path", rels: []relation{{"core", "organization", true, nil}}, wantErr: `unexpected relation "core"."organization"`},
		{name: "out-of-band journal", rels: append(slices.Clone(version3), relation{"kaiten_ee_delivery", "control", true, nil}), rows: rows(0, 1, 2, 3), wantErr: `unexpected relation "kaiten_ee_delivery"."control"`},
		{name: "unrelated store", rels: []relation{{"public", "unrelated", true, nil}}, wantErr: "unexpected relation"},
		{name: "SaaS objects in different schema", rels: []relation{{"other", ledger, true, ledgerColumns}}, wantErr: "unexpected relation"},
		{name: "ledger view", rels: []relation{{"public", ledger, false, ledgerColumns}}, wantErr: "unexpected relation"},
		{name: "malformed ledger columns", rels: []relation{{"public", ledger, true, []string{"version_id:bigint!"}}}, wantErr: "unexpected Goose ledger columns"},
		{name: "future SaaS version", rels: version3, rows: rows(0, 1, 2, 3, 4), wantErr: "unexpected Goose history"},
		{name: "history gap", rels: version3, rows: rows(0, 1, 3), wantErr: "unexpected Goose history"},
		{name: "history duplicate", rels: version3, rows: rows(0, 1, 2, 2), wantErr: "unexpected Goose history"},
		{name: "unapplied row", rels: version0, rows: []ledgerRow{{0, false, appliedAt}}, wantErr: "unexpected Goose history"},
		{name: "missing baseline", rels: version0, wantErr: "missing version zero"},
		{name: "version 3 with version 2 shape", rels: version2, rows: rows(0, 1, 2, 3), wantErr: "demo_seed_run does not match"},
		{name: "inbox missing", rels: version3[:2], rows: rows(0, 1, 2, 3), wantErr: "inbox_events does not match"},
		{name: "nonempty without a ledger", rels: version3[1:], wantErr: "demo_seed_run does not match"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			tables, err := checkCatalog("public", tt.rels)
			var state State
			if err == nil {
				state, err = checkHistory(tables, tt.rows)
			}
			if tt.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
					t.Fatalf("error = %v, want %q", err, tt.wantErr)
				}
				return
			}
			if err != nil || state.Version() != tt.want {
				t.Fatalf("version = %d, error = %v; want version %d", state.Version(), err, tt.want)
			}
			if tt.want > 0 && !state.AppliedAt(tt.want).Equal(appliedAt) {
				t.Errorf("applied timestamp = %v; want %v", state.AppliedAt(tt.want), appliedAt)
			}
			if upErr := state.checkUp(); (upErr == nil) != tt.upOK {
				t.Fatalf("up preflight = %v, want success %t", upErr, tt.upOK)
			}
		})
	}
}
