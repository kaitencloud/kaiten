// Package migrations assembles the Core schema commands for the admin tool.
package migrations

import (
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strconv"
	"text/tabwriter"
	"time"

	"github.com/pressly/goose/v3"
	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
)

// Command builds the migration command tree with the caller's Core database
// connection. Unqualified operations remain aliases for older Jobs and scripts.
func Command(coreConnectionString func() (string, error)) *cobra.Command {
	root := &cobra.Command{Use: "migrate", Short: "Manage the database schema (goose migrations)"}
	core := &cobra.Command{Use: "core", Short: "Manage the Core database schema"}
	for _, group := range []*cobra.Command{root, core} {
		group.AddCommand(
			buildMigrateUpCmd(coreConnectionString),
			buildMigrateStatusCmd(coreConnectionString),
			buildMigrateVersionCmd(coreConnectionString),
			buildMigrateDownToCmd(coreConnectionString),
		)
	}
	root.AddCommand(core)
	return root
}

func buildMigrateUpCmd(connectionString func() (string, error)) *cobra.Command {
	return &cobra.Command{
		Use:   "up",
		Short: "Apply all pending migrations",
		Args:  cobra.NoArgs,
		RunE: func(_ *cobra.Command, _ []string) error {
			dsn, err := connectionString()
			if err != nil {
				return err
			}

			if err := migrate.Up(dsn); err != nil {
				return fmt.Errorf("error running migrations: %w", err)
			}

			slog.Info("migrations completed successfully")
			return nil
		},
	}
}

func buildMigrateStatusCmd(connectionString func() (string, error)) *cobra.Command {
	return &cobra.Command{
		Use:   "status",
		Short: "Print the applied/pending state of every known migration",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			dsn, err := connectionString()
			if err != nil {
				return err
			}

			status, err := migrate.Status(cmd.Context(), dsn)
			if err != nil {
				return fmt.Errorf("error getting migration status: %w", err)
			}

			writeStatusTable(cmd.OutOrStdout(), status)
			return nil
		},
	}
}

func writeStatusTable(out io.Writer, status []*goose.MigrationStatus) {
	tw := tabwriter.NewWriter(out, 0, 4, 2, ' ', 0)
	_, _ = fmt.Fprintln(tw, "VERSION\tSTATE\tAPPLIED_AT")
	for _, s := range status {
		appliedAt := "-"
		if s.State == goose.StateApplied {
			appliedAt = s.AppliedAt.Format(time.RFC3339)
		}
		_, _ = fmt.Fprintf(tw, "%d\t%s\t%s\n", s.Source.Version, s.State, appliedAt)
	}
	_ = tw.Flush()
}

func buildMigrateVersionCmd(connectionString func() (string, error)) *cobra.Command {
	return &cobra.Command{
		Use:   "version",
		Short: "Print the DB schema version and this binary's expected version",
		Long: `Print the DB schema version and this binary's expected version.

Exits non-zero if the DB version is behind what this binary expects -
suitable as an init-container readiness check ahead of starting the server
or seeder.`,
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			dsn, err := connectionString()
			if err != nil {
				return err
			}

			expected, err := database.ExpectedVersion()
			if err != nil {
				return fmt.Errorf("error getting expected version: %w", err)
			}

			pool, err := database.ConnectDB(dsn)
			if err != nil {
				return fmt.Errorf("error connecting to database: %w", err)
			}
			defer pool.Close()

			current, err := database.DBVersion(cmd.Context(), pool)
			if err != nil {
				return fmt.Errorf("error getting database version: %w", err)
			}

			_, _ = fmt.Fprintf(cmd.OutOrStdout(), "database version: %d\nexpected version: %d\n", current, expected)

			if current < expected {
				return fmt.Errorf("database schema is behind: db version %d, expected %d - run `kaiten-admin-tools migrate up`", current, expected)
			}

			return nil
		},
	}
}

func buildMigrateDownToCmd(connectionString func() (string, error)) *cobra.Command {
	var yes bool

	cmd := &cobra.Command{
		Use:   "down-to <version>",
		Short: "Migrate the database down to a specific version (destructive)",
		Long: `Migrate the database down to a specific version.

This runs migrations' Down scripts, which commonly drop columns, tables, or
data - it is destructive and cannot be undone by "migrate up". Guarded
behind two independent opt-ins (a CLI flag and an environment variable) so
it can't be triggered by a copy-pasted "migrate down-to N" alone, e.g. from
a runbook meant for a different environment.`,
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			if !yes || os.Getenv("KAITEN_ALLOW_DOWN_MIGRATIONS") != "true" {
				return errors.New(
					"refusing to run a down migration: this is destructive. " +
						"Pass --yes AND set KAITEN_ALLOW_DOWN_MIGRATIONS=true to confirm",
				)
			}

			version, err := strconv.ParseInt(args[0], 10, 64)
			if err != nil {
				return fmt.Errorf("invalid version %s: %w", strconv.Quote(args[0]), err)
			}

			dsn, err := connectionString()
			if err != nil {
				return err
			}

			if err := migrate.DownTo(cmd.Context(), dsn, version); err != nil {
				return fmt.Errorf("error migrating down to version %d: %w", version, err)
			}

			slog.Info("migrated down successfully", "version", version)
			return nil
		},
	}

	cmd.Flags().BoolVar(&yes, "yes", false, "Confirm this destructive operation")

	return cmd
}
