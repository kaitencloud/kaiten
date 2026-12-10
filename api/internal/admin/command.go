// Package admin assembles the Core one-shot administrative commands.
package admin

import (
	"errors"
	"log/slog"
	"os"

	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/internal/admin/migrations"
	"github.com/kaitencloud/kaiten/api/pkg/otelcommon"
)

// Execute runs a composed command with the admin tool's stderr-only logging.
func Execute(cmd *cobra.Command) error {
	// Stderr, not stdout, for every log line this binary writes. Its stdout is a
	// payload channel: the migrate commands print a table there, and the credential
	// commands print a secret and nothing else, so that
	// `TOKEN="$(kaiten-admin-tools platform-token create ...)"` yields a usable
	// credential. A JSON log record interleaved into that is not noise, it is
	// corruption -- and in a Kubernetes Job, whose stdout is its retained log, it
	// would also be the wrong place for the secret to land.
	slog.SetDefault(otelcommon.NewLoggerTo(os.Stderr, os.Getenv("LOG_LEVEL"), os.Getenv("LOG_FORMAT")))

	return cmd.Execute()
}

// NewCommand assembles the Core command tree without opening any database
// or resolving credentials. An edition may register its own commands on it.
func NewCommand() *cobra.Command {
	rootCmd := &cobra.Command{
		Use:           "kaiten-admin-tools",
		Short:         "Kaiten administrative CLI",
		SilenceUsage:  true,
		SilenceErrors: true,
		Long: `Operational tooling for the Kaiten database schema.

Core operations read the database connection string from
KAITEN_DATABASE_CONNECTION_STRING - there is no config file or flag for it,
matching how the server and seeder binaries are wired in every environment
(compose, Helm hook Jobs, CI).`,
	}

	rootCmd.AddCommand(migrations.Command(connStringFromEnv))
	rootCmd.AddCommand(buildUsageLedgerCmd())
	rootCmd.AddCommand(buildOrganizationCmd())
	rootCmd.AddCommand(buildUserCmd())
	rootCmd.AddCommand(buildRoleCmd())
	rootCmd.AddCommand(buildPlatformTokenCmd())
	rootCmd.AddCommand(buildServiceTokenCmd())

	return rootCmd
}

// connStringFromEnv reads the database connection string every subcommand
// needs. Required (not defaulted) - there is no sane default connection
// string, and a silent fallback to one would risk running migrations against
// the wrong database.
func connStringFromEnv() (string, error) {
	dsn := os.Getenv("KAITEN_DATABASE_CONNECTION_STRING")
	if dsn == "" {
		return "", errors.New("KAITEN_DATABASE_CONNECTION_STRING is required")
	}
	return dsn, nil
}
