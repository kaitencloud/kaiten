package journalcheck

import (
	"bytes"
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestCommand(t *testing.T) {
	const store = "0ca85e3e-d834-42ca-9793-97e55a7f67bc"
	const dsn = "synthetic scoped credential"
	valid := []string{"--database", "fixture_saas", "--store-id", store}
	mismatch := errors.New("SaaS journal catalog does not match legacy v3 and both prepared candidates")
	for _, tc := range []struct {
		name      string
		args      []string
		dsn       string
		checkErr  error
		wantError string
		checked   bool
	}{
		{name: "positive snapshot", args: valid, dsn: dsn, checked: true},
		{name: "different catalog", args: valid, dsn: dsn, checkErr: mismatch, wantError: mismatch.Error(), checked: true},
		{name: "unset credential", args: valid, wantError: dsnEnv + " is required"},
		{name: "blank credential", args: valid, dsn: " 	", wantError: dsnEnv + " is required"},
		{name: "missing database", args: valid[2:], dsn: dsn, wantError: "--database"},
		{name: "missing store", args: valid[:2], dsn: dsn, wantError: "--store-id"},
		{name: "malformed store", args: []string{"--database", "fixture_saas", "--store-id", "private input"}, dsn: dsn, wantError: "--store-id"},
		{name: "zero store", args: []string{"--database", "fixture_saas", "--store-id", uuid.Nil.String()}, dsn: dsn, wantError: "--store-id"},
		{name: "extra arg", args: append(append([]string{}, valid...), "up"), dsn: dsn, wantError: "unknown command"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			called := false
			cmd := newCommand(func(env string) string {
				require.Equal(t, dsnEnv, env)
				return tc.dsn
			}, func(_ context.Context, raw, db string, pin uuid.UUID) error {
				require.Equal(t, dsn, raw)
				require.Equal(t, "fixture_saas", db)
				require.Equal(t, store, pin.String())
				called = true
				return tc.checkErr
			})
			var stdout, stderr bytes.Buffer
			cmd.SetOut(&stdout)
			cmd.SetErr(&stderr)
			cmd.SilenceUsage = true
			cmd.SetArgs(tc.args)
			err := cmd.ExecuteContext(t.Context())
			require.Equal(t, tc.checked, called)
			if tc.wantError != "" {
				require.ErrorContains(t, err, tc.wantError)
				require.Empty(t, stdout.String())
			} else {
				require.NoError(t, err)
				require.Empty(t, stderr.String())
				require.Equal(t, "SaaS webhook journal schema/catalog checks passed (legacy v3; candidates 00004 and 00005). Not evidence of readiness, compatibility, or permission to activate.\n", stdout.String())
			}
			for _, secret := range []string{dsn, store, "fixture_saas", "private input"} {
				require.NotContains(t, stdout.String()+stderr.String(), secret)
			}
		})
	}
}
