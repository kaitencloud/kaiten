package migrations

import (
	"errors"
	"io"
	"strings"
	"testing"
)

func TestCoreMigrationSpellings(t *testing.T) {
	stop := errors.New("no database in this test")
	for _, args := range [][]string{{"up"}, {"core", "up"}, {"status"}, {"core", "status"}, {"version"}, {"core", "version"}} {
		t.Run(strings.Join(args, " "), func(t *testing.T) {
			var calls int
			cmd := Command(func() (string, error) { calls++; return "", stop })
			cmd.SetOut(io.Discard)
			cmd.SetErr(io.Discard)
			cmd.SetArgs(args)
			if err := cmd.Execute(); !errors.Is(err, stop) || calls != 1 {
				t.Fatalf("expected only Core credential resolution, got err=%v calls=%d", err, calls)
			}
		})
	}
}

func TestBothCoreDownSpellingsRefuseWithoutOptIn(t *testing.T) {
	t.Setenv("KAITEN_ALLOW_DOWN_MIGRATIONS", "")
	for _, args := range [][]string{{"down-to", "1"}, {"core", "down-to", "1"}} {
		cmd := Command(func() (string, error) { t.Fatal("down migration resolved a connection without opt-in"); return "", nil })
		cmd.SetOut(io.Discard)
		cmd.SetErr(io.Discard)
		cmd.SetArgs(args)
		if err := cmd.Execute(); err == nil || !strings.Contains(err.Error(), "refusing to run a down migration") {
			t.Fatalf("%v: expected the destructive-operation guard, got %v", args, err)
		}
	}
}

func TestCommunityHasNoSaaSMigrationTarget(t *testing.T) {
	cmd := Command(func() (string, error) { t.Fatal("unknown target resolved a connection"); return "", nil })
	cmd.SetOut(io.Discard)
	cmd.SetErr(io.Discard)
	cmd.SetArgs([]string{"saas", "up"})
	if err := cmd.Execute(); err == nil || !strings.Contains(err.Error(), "unknown command") {
		t.Fatalf("expected the SaaS target to be absent, got %v", err)
	}
}
