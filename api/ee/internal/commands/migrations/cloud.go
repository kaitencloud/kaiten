package migrations

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
	"github.com/kaitencloud/kaiten/api/ee/internal/database/saasdb"
	"github.com/kaitencloud/kaiten/api/ee/internal/database/target"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
)

const coreDSNEnv = "KAITEN_DATABASE_CONNECTION_STRING"

func cloudUpCommand() *cobra.Command {
	var allowed []int64
	var corePin, saasPin, publication, cdcRole string
	var baseline int64
	cmd := &cobra.Command{
		Use:   "cloud-up",
		Short: "Check both Cloud databases, then migrate Core followed by SaaS",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if baseline != 0 || publication != "" || cdcRole != "" {
				return managedCloudUp(cmd.Context(), os.Getenv(coreDSNEnv), os.Getenv(dsnEnv), cloudBinding{corePin, saasPin, baseline, allowed, publication, cdcRole})
			}
			return cloudUp(cmd.Context(), os.Getenv(coreDSNEnv), os.Getenv(dsnEnv), corePin, saasPin, allowed)
		},
	}
	cmd.Flags().StringVar(&corePin, "core-target-fingerprint", "", "required fingerprint of the Core database")
	cmd.Flags().StringVar(&saasPin, "saas-target-fingerprint", "", "required fingerprint of the SaaS database")
	cmd.Flags().Int64SliceVar(&allowed, "allow-core-pending", nil, "reviewed pending Core versions; already-applied versions are allowed on retry")
	cmd.Flags().Int64Var(&baseline, "core-baseline", 0, "approved Core initialization version; enables stable database binding pins")
	cmd.Flags().StringVar(&publication, "outbox-publication", "", "publication name for the Core outbox (managed Cloud)")
	cmd.Flags().StringVar(&cdcRole, "cdc-role", "", "scoped PostgreSQL login for the Core outbox (managed Cloud)")
	return cmd
}

// cloudUp is the existing-database handoff. No EE delta is approved for this
// handoff; empty/older EE stores still use the separate operator commands.
func cloudUp(ctx context.Context, coreDSN, saasDSN, corePin, saasPin string, allowed []int64) error {
	if strings.TrimSpace(coreDSN) == "" || strings.TrimSpace(saasDSN) == "" {
		return fmt.Errorf("%s and %s are required", coreDSNEnv, dsnEnv)
	}
	if coreDSN == saasDSN {
		return errors.New("the Core and SaaS migration targets must be separate databases")
	}
	if !target.ValidFingerprint(corePin) || !target.ValidFingerprint(saasPin) || corePin == saasPin {
		return errors.New("--core-target-fingerprint and --saas-target-fingerprint must be distinct 64-character lowercase SHA-256 hex strings")
	}
	cfg, err := saasdb.ParseConnConfig(coreDSN)
	if err != nil {
		return errors.New("provide an explicit Core database in the migration credential")
	}
	checkCore := func(ctx context.Context, conn *pgx.Conn) error {
		if err := checkCoreHistory(ctx, conn, allowed); err != nil {
			return err
		}
		return target.Verify(ctx, conn, corePin)
	}
	if err := preflightCore(ctx, cfg, checkCore); err != nil {
		return fmt.Errorf("preflight Core migrations: %w", err)
	}
	if err := history.CheckCloudTarget(ctx, saasDSN, saasPin, false); err != nil {
		return fmt.Errorf("SaaS migration preflight: %w", err)
	}
	if err := migrate.UpChecked(ctx, cfg, checkCore); err != nil {
		return fmt.Errorf("apply Core migrations: %w", err)
	}
	if err := history.CheckCloudTarget(ctx, saasDSN, saasPin, true); err != nil {
		return fmt.Errorf("verify SaaS after Core: %w", err)
	}
	return nil
}

func preflightCore(ctx context.Context, cfg *pgx.ConnConfig, check func(context.Context, *pgx.Conn) error) error {
	conn, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		return errors.New("cannot connect to the Core migration database")
	}
	defer migrate.CloseSession(ctx, conn)
	return check(ctx, conn)
}

// Read without invoking Goose Status (which creates a missing ledger). Compare
// the whole history, not only MAX(version_id), so a missing older migration
// does not slip through the pending-version gate.
func checkCoreHistory(ctx context.Context, conn *pgx.Conn, allowed []int64) error {
	var core bool
	const sameSchema = `SELECT count(*) = 3
		FROM pg_catalog.pg_class
		WHERE oid IN (pg_catalog.to_regclass('organization'), pg_catalog.to_regclass('outbox_events'),
			pg_catalog.to_regclass('goose_db_version')) AND relkind IN ('r', 'p')
			AND relnamespace = pg_catalog.to_regnamespace(pg_catalog.quote_ident(pg_catalog.current_schema()))`
	if err := conn.QueryRow(ctx, sameSchema).Scan(&core); err != nil || !core {
		return errors.New("expected an existing Core schema with organization, outbox and migration ledger tables")
	}
	rows, err := conn.Query(ctx, "SELECT DISTINCT ON (version_id) version_id, is_applied FROM goose_db_version ORDER BY version_id, id DESC")
	if err != nil {
		return fmt.Errorf("read the Core migration ledger: %w", err)
	}
	applied := map[int64]bool{}
	var version int64
	var active bool
	if _, err := pgx.ForEachRow(rows, []any{&version, &active}, func() error {
		applied[version] = active
		return nil
	}); err != nil {
		return fmt.Errorf("read the Core migration ledger: %w", err)
	}
	return validateCoreVersions(applied, allowed)
}

func validateCoreVersions(applied map[int64]bool, allowed []int64) error {
	files, err := database.MigrationFiles()
	if err != nil {
		return err
	}
	entries, err := fs.ReadDir(files, ".")
	if err != nil {
		return err
	}
	if !applied[0] {
		return errors.New("missing version zero in Core migration ledger")
	}
	known := map[int64]bool{0: true}
	for _, entry := range entries {
		prefix, _, _ := strings.Cut(entry.Name(), "_")
		version, err := strconv.ParseInt(prefix, 10, 64)
		if err != nil {
			return fmt.Errorf("invalid embedded Core migration: %s", entry.Name())
		}
		known[version] = true
		if !applied[version] && !slices.Contains(allowed, version) {
			return fmt.Errorf("unapproved pending Core migration %d", version)
		}
	}
	for version := range applied {
		if !known[version] {
			return fmt.Errorf("unknown Core ledger version %d", version)
		}
	}
	for _, version := range allowed {
		if version == 0 || !known[version] {
			return fmt.Errorf("allowed version %d is not an embedded Core migration", version)
		}
	}
	return nil
}
