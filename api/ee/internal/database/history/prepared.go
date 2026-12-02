package history

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/saasdb"
)

var (
	errPreparedUnavailable = errors.New("SaaS journal schema/catalog check unavailable; verify the scoped inspection credential and database access")
	errPreparedDatabase    = errors.New("SaaS journal check requires the pinned database on PostgreSQL 17")
	errPreparedCatalog     = errors.New("SaaS journal catalog does not match legacy v3 and both prepared candidates")
	errPreparedStore       = errors.New("SaaS journal store pin missing or does not match")
	errPreparedHistory     = errors.New("SaaS journal check requires exactly the applied legacy Goose history 0–3")
)

const preparedDatabaseSQL = `
SELECT pg_catalog.current_database()::text = $1
       AND pg_catalog.current_setting('server_version_num')::integer / 10000 = 17`

const preparedStoreSQL = `
SELECT count(*) = 1 AND count(*) FILTER (WHERE singleton AND store_id = $1) = 1
FROM kaiten_ee_delivery.control`

const preparedHistorySQL = `
SELECT version_id, is_applied FROM public.goose_db_version ORDER BY id LIMIT $1`

// CheckPreparedJournal checks only catalog shape, the installation pin, and
// the retained legacy history. It neither calls Goose nor reads journal rows
// other than checking the control pin. It is not a serving or activation gate.
func CheckPreparedJournal(ctx context.Context, dsn, database string, store uuid.UUID) error {
	return connectPrepared(ctx, dsn, database, store, nil)
}

func connectPrepared(ctx context.Context, dsn, database string, store uuid.UUID, read func(context.Context, pgx.Tx) error) error {
	cfg, err := preparedConnConfig(dsn, database, store)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	conn, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		return errPreparedUnavailable
	}
	defer closeConnection(ctx, conn)
	return inspectPreparedWith(ctx, conn, database, store, read)
}

func preparedConnConfig(dsn, database string, store uuid.UUID) (*pgx.ConnConfig, error) {
	if store == uuid.Nil {
		return nil, errPreparedStore
	}
	cfg, err := saasdb.ParseConnConfig(dsn)
	if err != nil {
		return nil, err // saasdb returns only fixed, credential-free errors.
	}
	if strings.TrimSpace(database) == "" || cfg.Database != database {
		return nil, errPreparedDatabase
	}
	if cfg.RuntimeParams == nil {
		cfg.RuntimeParams = make(map[string]string)
	}
	cfg.RuntimeParams["search_path"] = "pg_catalog,pg_temp"
	cfg.RuntimeParams["default_transaction_read_only"] = "on"
	cfg.RuntimeParams["row_security"] = "off"
	cfg.RuntimeParams["statement_timeout"] = "5000"
	cfg.RuntimeParams["lock_timeout"] = "1000"
	return cfg, nil
}

func inspectPreparedWith(ctx context.Context, db journalStatusDB, database string, store uuid.UUID, read func(context.Context, pgx.Tx) error) error {
	err := pgx.BeginTxFunc(ctx, db, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		var match bool
		if err := tx.QueryRow(ctx, preparedDatabaseSQL, database).Scan(&match); err != nil {
			return err
		}
		if !match {
			return errPreparedDatabase
		}
		if err := checkPreparedCatalog(ctx, tx); err != nil {
			return err
		}
		// Only read application data after verifying the fully qualified
		// relations are exactly the expected plain tables, not views etc.
		if err := tx.QueryRow(ctx, preparedStoreSQL, store).Scan(&match); err != nil {
			return err
		}
		if !match {
			return errPreparedStore
		}
		if err := checkPreparedHistory(ctx, tx); err != nil {
			return err
		}
		if read != nil {
			return read(ctx, tx)
		}
		return nil
	})
	switch err {
	case nil, errPreparedDatabase, errPreparedCatalog, errPreparedStore, errPreparedHistory:
		return err
	default:
		// Never expose query, catalog, driver or connection detail.
		return errPreparedUnavailable
	}
}

func checkPreparedHistory(ctx context.Context, tx pgx.Tx) error {
	rows, err := tx.Query(ctx, preparedHistorySQL, ExpectedVersion+2)
	if err != nil {
		return err
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		var version int64
		var applied bool
		if err := rows.Scan(&version, &applied); err != nil {
			return err
		}
		if count > ExpectedVersion || version != int64(count) || !applied {
			return errPreparedHistory
		}
		count++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if count != ExpectedVersion+1 {
		return errPreparedHistory
	}
	return nil
}
