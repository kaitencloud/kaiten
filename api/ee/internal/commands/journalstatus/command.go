// Package journalstatus composes the Cloud read-only journal summary command.
package journalstatus

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"

	"github.com/google/uuid"
	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
)

const dsnEnv = "KAITEN_EE_JOURNAL_INSPECTION_DSN"

func NewCommand() *cobra.Command {
	return newCommand(os.Getenv, history.ReadJournalStatus)
}

func newCommand(getenv func(string) string, read func(context.Context, string, uuid.UUID) (history.JournalStatus, error)) *cobra.Command {
	var storeID string
	cmd := &cobra.Command{
		Use:   "webhook-journal-status",
		Short: "Read the aggregate Cloud webhook journal status",
		Long: "Read aggregate status from an explicitly selected, prepared candidate SaaS store. " +
			"Requires the separate read-only " + dsnEnv + " credential, not a runtime or migration credential. " +
			"Does not grant admission, verify readiness, prepare the schema or read payloads.",
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			store, err := uuid.Parse(storeID)
			if err != nil || store == uuid.Nil || store.String() != storeID {
				return errors.New("--store-id must name the provisioned store using a canonical nonzero UUID")
			}
			dsn := getenv(dsnEnv)
			if strings.TrimSpace(dsn) == "" {
				return errors.New(dsnEnv + " is required")
			}
			status, err := read(cmd.Context(), dsn, store)
			if err != nil {
				return err
			}
			return json.NewEncoder(cmd.OutOrStdout()).Encode(status)
		},
	}
	cmd.Flags().StringVar(&storeID, "store-id", "", "Provisioned installation/store UUID (required)")
	return cmd
}
