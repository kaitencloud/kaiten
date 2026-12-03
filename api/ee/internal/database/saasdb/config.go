// Package saasdb parses dedicated SaaS database targets in both Cloud roles.
// It has no migration driver and does not connect to PostgreSQL.
package saasdb

import (
	"errors"
	"net/url"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var errInvalidDSN = errors.New("invalid SaaS PostgreSQL connection string; specify the dedicated database")

func ParseConnConfig(dsn string) (*pgx.ConnConfig, error) {
	dsn, err := explicitDatabase(dsn)
	if err != nil {
		return nil, err
	}
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil || strings.TrimSpace(cfg.Database) == "" {
		return nil, errInvalidDSN
	}
	return cfg, nil
}

func ParsePoolConfig(dsn string) (*pgxpool.Config, error) {
	dsn, err := explicitDatabase(dsn)
	if err != nil {
		return nil, err
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || strings.TrimSpace(cfg.ConnConfig.Database) == "" {
		return nil, errInvalidDSN
	}
	return cfg, nil
}

func explicitDatabase(dsn string) (string, error) {
	if strings.TrimSpace(dsn) == "" {
		return "", errors.New("SaaS database connection string is required")
	}
	// Do not let PGDATABASE or an inherited service name select the DB.
	if strings.HasPrefix(dsn, "postgres://") || strings.HasPrefix(dsn, "postgresql://") {
		u, err := url.Parse(dsn)
		if err != nil {
			return "", errInvalidDSN
		}
		q, err := url.ParseQuery(u.RawQuery)
		if err != nil || (strings.TrimLeft(u.Path, "/") == "" && q.Get("dbname") == "" && q.Get("database") == "") {
			return "", errInvalidDSN
		}
		// A database repeated in the path and query, or in query aliases,
		// would otherwise permit an ambiguous override.
		if n := len(q["dbname"]) + len(q["database"]); n > 1 || (n == 1 && strings.TrimLeft(u.Path, "/") != "") {
			return "", errInvalidDSN
		}
		return dsn, nil
	}
	// The explicit empty keyword defeats libpq defaults. An actual database
	// keyword later in the supplied DSN replaces it. Let pgx parse quoting.
	return "dbname='' " + dsn, nil
}
