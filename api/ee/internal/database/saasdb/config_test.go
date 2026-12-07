package saasdb

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestRoleConfigsRequireTheSameExplicitDatabase(t *testing.T) {
	t.Setenv("PGDATABASE", "ambient_core_db")
	t.Setenv("PGSERVICE", "")
	t.Setenv("PGPASSFILE", t.TempDir()+"/no-passfile")
	for _, tc := range []struct{ name, dsn, want string }{
		{"absent", "postgres://saas_owner:fixture@localhost", ""},
		{"empty path", "postgres://saas_owner:fixture@localhost/", ""},
		{"path", "postgres://saas_owner:fixture@localhost/saas", "saas"},
		{"query", "postgres://saas_owner:fixture@localhost?dbname=saas", "saas"},
		{"query aliases", "postgres://saas_owner:fixture@localhost?dbname=saas&database=other", ""},
		{"query duplicate", "postgres://saas_owner:fixture@localhost?dbname=saas&dbname=other", ""},
		{"path and query", "postgres://saas_owner:fixture@localhost/saas?database=other", ""},
		{"keyword only in password", "host=localhost user=saas_owner password='fixture dbname=misleading'", ""},
		{"keyword quoted", "host=localhost user=saas_owner dbname='dedicated saas'", "dedicated saas"},
		{"keyword alias", "host=localhost user=saas_owner database=saas", "saas"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			conn, connErr := ParseConnConfig(tc.dsn)
			pool, poolErr := ParsePoolConfig(tc.dsn)
			if tc.want == "" {
				for _, err := range []error{connErr, poolErr} {
					require.ErrorIs(t, err, errInvalidDSN)
					require.NotContains(t, err.Error(), tc.dsn)
				}
				require.Nil(t, conn)
				require.Nil(t, pool)
				return
			}
			require.NoError(t, connErr)
			require.NoError(t, poolErr)
			require.Equal(t, tc.want, conn.Database)
			require.Equal(t, tc.want, pool.ConnConfig.Database)
		})
	}
}
