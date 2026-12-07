package migrations

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
	"github.com/kaitencloud/kaiten/api/ee/internal/database/saasdb"
	"github.com/kaitencloud/kaiten/api/ee/internal/database/target"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
)

type cloudBinding struct {
	corePin, saasPin string
	baseline         int64
	allowed          []int64
	publication      string
	cdcRole          string
}

func managedCloudUp(ctx context.Context, coreDSN, saasDSN string, b cloudBinding) error {
	if !target.ValidFingerprint(b.corePin) || !target.ValidFingerprint(b.saasPin) || b.corePin == b.saasPin {
		return errors.New("managed Cloud requires distinct Core and SaaS binding fingerprints")
	}
	if b.publication == "" || b.cdcRole == "" || len(b.publication) > 63 || len(b.cdcRole) > 63 {
		return errors.New("managed Cloud requires a Core outbox publication and CDC role")
	}
	core, err := saasdb.ParseConnConfig(coreDSN)
	if err != nil {
		return errors.New("provide an explicit Core migration database")
	}
	saas, err := saasdb.ParseConnConfig(saasDSN)
	if err != nil {
		return errors.New("provide an explicit SaaS migration database")
	}
	if core.User == saas.User || core.User == b.cdcRole || saas.User == b.cdcRole {
		return errors.New("managed Cloud requires distinct Core, SaaS and CDC roles")
	}
	versions, err := coreMigrationVersions()
	if err != nil {
		return err
	}
	if b.baseline == 0 || !slices.Contains(versions, b.baseline) {
		return errors.New("managed Cloud requires --core-baseline set to a reviewed embedded Core version")
	}
	for _, version := range b.allowed {
		if version == 0 || !slices.Contains(versions, version) {
			return fmt.Errorf("allowed version %d is not an embedded Core migration", version)
		}
	}
	checkCore := func(ctx context.Context, conn *pgx.Conn) error {
		if err := checkManagedCore(ctx, conn, versions, b); err != nil {
			return err
		}
		return checkCDCPrerequisites(ctx, conn, b.cdcRole)
	}
	var coreMarker string
	if err := preflightCore(ctx, core, func(ctx context.Context, conn *pgx.Conn) (err error) {
		if coreMarker, err = target.VerifyBinding(ctx, conn, b.corePin); err != nil {
			return err
		}
		return checkCore(ctx, conn)
	}); err != nil {
		return fmt.Errorf("Core migration preflight: %w", err)
	}
	saasMarker, err := history.PreflightManaged(ctx, saasDSN, b.saasPin)
	if err != nil {
		return fmt.Errorf("SaaS migration preflight: %w", err)
	}
	if coreMarker == saasMarker {
		return errors.New("Core and SaaS must be different databases with distinct markers")
	}
	checkLockedCore := func(ctx context.Context, conn *pgx.Conn) error {
		if _, err := target.VerifyBinding(ctx, conn, b.corePin); err != nil {
			return err
		}
		return checkCore(ctx, conn)
	}
	if err := migrate.UpChecked(ctx, core, checkLockedCore); err != nil {
		return fmt.Errorf("apply Core migrations: %w", err)
	}
	if err := history.UpManaged(ctx, saasDSN, b.saasPin); err != nil {
		return fmt.Errorf("apply SaaS migrations: %w", err)
	}
	return preflightCore(ctx, core, func(ctx context.Context, conn *pgx.Conn) error {
		if err := migrate.LockSession(ctx, conn); err != nil {
			return err
		}
		if err := checkLockedCore(ctx, conn); err != nil {
			return err
		}
		return preparePublication(ctx, conn, b.publication, b.cdcRole)
	})
}

func coreMigrationVersions() ([]int64, error) {
	files, err := database.MigrationFiles()
	if err != nil {
		return nil, err
	}
	entries, err := fs.ReadDir(files, ".")
	if err != nil {
		return nil, err
	}
	versions := []int64{0}
	for _, entry := range entries {
		prefix, _, _ := strings.Cut(entry.Name(), "_")
		version, err := strconv.ParseInt(prefix, 10, 64)
		if err != nil {
			return nil, fmt.Errorf("invalid embedded Core migration %s", entry.Name())
		}
		versions = append(versions, version)
	}
	slices.Sort(versions)
	return versions, nil
}

func checkManagedCore(ctx context.Context, conn *pgx.Conn, versions []int64, b cloudBinding) error {
	var ledger, core, hasOtherRelations bool
	if err := conn.QueryRow(ctx, `SELECT to_regclass('public.goose_db_version') IS NOT NULL,
        to_regclass('public.organization') IS NOT NULL AND to_regclass('public.outbox_events') IS NOT NULL,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
            WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
            AND c.relkind IN ('r','p','f','v','m','S')
            AND NOT (n.nspname = 'public' AND c.relname IN ('goose_db_version','goose_db_version_id_seq')))`).
		Scan(&ledger, &core, &hasOtherRelations); err != nil {
		return fmt.Errorf("inspect Core schema: %w", err)
	}
	var applied []int64
	if ledger {
		rows, err := conn.Query(ctx, `SELECT version_id FROM (
            SELECT DISTINCT ON (version_id) version_id, is_applied FROM public.goose_db_version
             ORDER BY version_id, id DESC) last WHERE is_applied ORDER BY version_id`)
		if err != nil {
			return fmt.Errorf("read Core migration ledger: %w", err)
		}
		applied, err = pgx.CollectRows(rows, pgx.RowTo[int64])
		if err != nil {
			return fmt.Errorf("read Core migration ledger: %w", err)
		}
		if len(applied) == 0 {
			return errors.New("missing version zero in Core migration ledger")
		}
	}
	if (len(applied) < 2 && hasOtherRelations) || (len(applied) >= 2 && !core) {
		return errors.New("Core schema does not match its initialization history")
	}
	return checkManagedCoreVersions(versions, applied, b.baseline, b.allowed)
}

func checkManagedCoreVersions(embedded, applied []int64, baseline int64, allowed []int64) error {
	if len(applied) > len(embedded) || !slices.Equal(applied, embedded[:len(applied)]) {
		return errors.New("Core migration ledger is not a recognized applied prefix")
	}
	for _, version := range embedded[len(applied):] {
		if version > baseline && !slices.Contains(allowed, version) {
			return fmt.Errorf("unapproved pending Core migration %d", version)
		}
	}
	return nil
}

func checkCDCPrerequisites(ctx context.Context, conn *pgx.Conn, role string) error {
	var ok bool
	if err := conn.QueryRow(ctx, `SELECT current_setting('wal_level') = 'logical' AND EXISTS (
        SELECT 1 FROM pg_roles AS r WHERE r.rolname = $1 AND r.rolcanlogin AND r.rolreplication
        AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole)
        AND has_database_privilege(r.oid, current_database(), 'CONNECT')
        AND has_schema_privilege(r.oid, 'public', 'USAGE')
        AND NOT has_schema_privilege(r.oid, 'public', 'CREATE')
        AND has_function_privilege(r.oid, COALESCE(
            to_regprocedure('pg_catalog.pg_logical_emit_message(boolean,text,text,boolean)'),
            to_regprocedure('pg_catalog.pg_logical_emit_message(boolean,text,text)')), 'EXECUTE'))`, role).Scan(&ok); err != nil {
		return fmt.Errorf("check CDC login and server prerequisites: %w", err)
	}
	if !ok {
		return errors.New("requires logical WAL and a separate, scoped Core CDC login with USAGE and logical heartbeat access")
	}
	return nil
}

func preparePublication(ctx context.Context, conn *pgx.Conn, publication, role string) error {
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		var exists bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = $1)", publication).Scan(&exists); err != nil {
			return fmt.Errorf("inspect Core outbox publication: %w", err)
		}
		if !exists {
			if _, err := tx.Exec(ctx, "CREATE PUBLICATION "+pgx.Identifier{publication}.Sanitize()+" FOR TABLE public.outbox_events WITH (publish = 'insert')"); err != nil {
				return fmt.Errorf("create Core outbox publication: %w", err)
			}
		}
		var valid bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT FROM pg_publication
              WHERE pubname = $1 AND NOT puballtables AND pubinsert)
          AND (SELECT count(*) FROM pg_publication_tables WHERE pubname = $1) = 1
          AND EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = $1
              AND schemaname = 'public' AND tablename = 'outbox_events' AND rowfilter IS NULL
              AND attnames @> ARRAY(SELECT attname FROM pg_attribute
                  WHERE attrelid = 'public.outbox_events'::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = ''))`, publication).Scan(&valid); err != nil || !valid {
			return errors.New("existing publication must publish inserts for all columns of the Core outbox only; refusing to replace it")
		}
		var hasSelect bool
		if err := tx.QueryRow(ctx, "SELECT has_table_privilege($1, 'public.outbox_events', 'SELECT')", role).Scan(&hasSelect); err != nil {
			return fmt.Errorf("read Core outbox grant: %w", err)
		}
		if !hasSelect {
			if _, err := tx.Exec(ctx, "GRANT SELECT ON TABLE public.outbox_events TO "+pgx.Identifier{role}.Sanitize()); err != nil {
				return fmt.Errorf("grant CDC outbox access: %w", err)
			}
		}
		return nil
	})
}
