// Package journalcheck composes the operator-only reads of prepared Cloud journals.
package journalcheck

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/google/uuid"
	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/ee/internal/database/history"
)

const dsnEnv = "KAITEN_EE_JOURNAL_INSPECTION_DSN"

func NewCommand() *cobra.Command {
	return newCommand(os.Getenv, history.CheckPreparedJournal)
}

func newCommand(getenv func(string) string, check func(context.Context, string, string, uuid.UUID) error) *cobra.Command {
	var pins checkPins
	cmd := &cobra.Command{
		Use:   "webhook-journal-check",
		Short: "Check the catalog of an already prepared Cloud webhook journal",
		Long: "Check the legacy v3 history and both journal candidates on a pinned SaaS database and store. " +
			"Requires the scoped read-only " + dsnEnv + " credential. " +
			"This is a schema/catalog check only; it does not prepare the store, verify readiness or certify compatibility.",
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			dsn, store, err := pins.parse(getenv, dsnEnv)
			if err != nil {
				return err
			}
			if err := check(cmd.Context(), dsn, pins.database, store); err != nil {
				return err
			}
			_, err = fmt.Fprintln(cmd.OutOrStdout(), "SaaS webhook journal schema/catalog checks passed (legacy v3; candidates 00004 and 00005). Not evidence of readiness, compatibility, or permission to activate.")
			return err
		},
	}
	pins.attach(cmd)
	return cmd
}

type checkPins struct{ database, storeID string }

func (p *checkPins) attach(cmd *cobra.Command) {
	cmd.Flags().StringVar(&p.database, "database", "", "Pinned SaaS database name (required, must also appear in the DSN)")
	cmd.Flags().StringVar(&p.storeID, "store-id", "", "Provisioned installation/store UUID (required)")
}

func (p checkPins) parse(getenv func(string) string, env string) (string, uuid.UUID, error) {
	if strings.TrimSpace(p.database) == "" {
		return "", uuid.Nil, errors.New("--database must name the pinned SaaS database")
	}
	store, err := uuid.Parse(p.storeID)
	if err != nil || store == uuid.Nil || store.String() != p.storeID {
		return "", uuid.Nil, errors.New("--store-id must name the provisioned store using a canonical nonzero UUID")
	}
	dsn := getenv(env)
	if strings.TrimSpace(dsn) == "" {
		return "", uuid.Nil, errors.New(env + " is required")
	}
	return dsn, store, nil
}
