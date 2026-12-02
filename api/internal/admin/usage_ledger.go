package admin

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/internal/modules/instances/usageledger"
)

func buildUsageLedgerCmd() *cobra.Command {
	group := &cobra.Command{Use: "usage-ledger", Short: "Manage usage ledger partitions"}
	group.AddCommand(&cobra.Command{
		Use:   "ensure-partitions",
		Short: "Create missing monthly partitions from the previous month through twelve months ahead",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			// Bound the wait for both database connectivity and advisory locks.
			ctx, cancel := context.WithTimeout(cmd.Context(), time.Minute)
			defer cancel()
			pool, err := openPool(ctx)
			if err != nil {
				return err
			}
			defer pool.Close()

			if err := usageledger.EnsurePartitions(ctx, pool); err != nil {
				return fmt.Errorf("ensure usage ledger partitions: %w", err)
			}
			slog.InfoContext(ctx, "usage ledger partitions ensured")
			return nil
		},
	})
	return group
}
