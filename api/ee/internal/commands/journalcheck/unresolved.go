package journalcheck

import (
	"context"
	"encoding/json"
	"errors"
	"os"

	"github.com/google/uuid"
	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
)

const unresolvedDSNEnv = "KAITEN_EE_JOURNAL_RECONCILIATION_DSN"

func NewUnresolvedCommand() *cobra.Command {
	return newUnresolvedCommand(os.Getenv, history.ReadUnresolvedJournal)
}

func newUnresolvedCommand(getenv func(string) string, read func(context.Context, string, string, uuid.UUID, int) ([]history.UnresolvedJournalItem, error)) *cobra.Command {
	var pins checkPins
	var limit int
	cmd := &cobra.Command{
		Use:   "webhook-journal-unresolved",
		Short: "List the oldest unresolved webhook journal attempts for operator review",
		Long: "Read only the oldest unresolved initial and resend attempt IDs, phases, and timestamps. " +
			"Requires the separate read-only " + unresolvedDSNEnv + " credential. " +
			"A listing is not ownership or provider evidence and cannot redrive or resolve an attempt.",
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if limit < 1 || limit > history.MaxUnresolvedJournalRows {
				return errors.New("--limit must be between 1 and 100")
			}
			dsn, store, err := pins.parse(getenv, unresolvedDSNEnv)
			if err != nil {
				return err
			}
			items, err := read(cmd.Context(), dsn, pins.database, store, limit)
			if err != nil {
				return err
			}
			return json.NewEncoder(cmd.OutOrStdout()).Encode(items)
		},
	}
	pins.attach(cmd)
	cmd.Flags().IntVar(&limit, "limit", 20, "Maximum initial and resend attempts combined (1–100)")
	return cmd
}
