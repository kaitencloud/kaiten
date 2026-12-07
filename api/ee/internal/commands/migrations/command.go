// Package migrations registers SaaS administration on the shared command tree.
package migrations

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
)

const dsnEnv = "SAAS_API_DATABASE_CONNECTION_STRING"

// Register adds the SaaS target to the existing Core migrate command. It does
// not load configuration, open either database, or change Core's own targets.
func Register(root *cobra.Command) error {
	for _, group := range root.Commands() {
		if group.Name() != "migrate" {
			continue
		}
		for _, target := range group.Commands() {
			if target.Name() == "saas" {
				return errors.New("SaaS migration target already registered")
			}
		}
		saas := &cobra.Command{
			Use:   "saas",
			Short: "Manage the retained SaaS database schema",
			Long: "Manage the retained SaaS database schema. Operations require " + dsnEnv +
				" for the separate SaaS migration role; no Core credential is used.",
			Args: cobra.NoArgs,
			RunE: func(cmd *cobra.Command, _ []string) error { return cmd.Help() },
		}
		saas.AddCommand(
			operation("up", "Apply pending SaaS migrations", func(ctx context.Context, dsn string, _ io.Writer) error {
				err := history.Up(ctx, dsn)
				if err == nil {
					slog.Info("SaaS migrations completed successfully")
				}
				return err
			}),
			operation("status", "Print applied and pending SaaS migrations (read-only)", printStatus),
			operation("version", "Print current and expected SaaS versions; exit nonzero if behind (read-only)", printVersion),
		)
		group.AddCommand(saas, cloudUpCommand())
		return nil
	}
	return errors.New("shared migration command not found")
}

func operation(name, short string, run func(context.Context, string, io.Writer) error) *cobra.Command {
	return &cobra.Command{
		Use:   name,
		Short: short,
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			dsn := os.Getenv(dsnEnv)
			if strings.TrimSpace(dsn) == "" {
				return fmt.Errorf("%s is required", dsnEnv)
			}
			return run(cmd.Context(), dsn, cmd.OutOrStdout())
		},
	}
}

func printStatus(ctx context.Context, dsn string, out io.Writer) error {
	state, err := history.Read(ctx, dsn)
	if err != nil {
		return err
	}
	tw := tabwriter.NewWriter(out, 0, 4, 2, ' ', 0)
	_, _ = fmt.Fprintln(tw, "VERSION\tSTATE\tAPPLIED_AT")
	for version := 1; version <= history.ExpectedVersion; version++ {
		if version <= state.Version() {
			_, _ = fmt.Fprintf(tw, "%d\tapplied\t%s\n", version, state.AppliedAt(version).Format(time.RFC3339))
		} else {
			_, _ = fmt.Fprintf(tw, "%d\tpending\t-\n", version)
		}
	}
	return tw.Flush()
}

func printVersion(ctx context.Context, dsn string, out io.Writer) error {
	state, err := history.Read(ctx, dsn)
	if err != nil {
		return err
	}
	current := state.Version()
	if _, err := fmt.Fprintf(out, "database version: %d\nexpected version: %d\n", current, history.ExpectedVersion); err != nil {
		return err
	}
	switch current {
	case 0:
		return errors.New("SaaS database schema is behind; run kaiten-admin-tools migrate saas up on the dedicated database")
	case 1, 2:
		return fmt.Errorf("SaaS database schema is behind at version %d; a separate reviewed upgrade is required", current)
	default:
		return nil
	}
}
