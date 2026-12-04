package saasadmin

import (
	"errors"
	"log/slog"
	"os"
	"strings"

	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/saasadmin/svixprovisioning"
)

// buildSvixReconcileEventTypesCmd imports kaiten's event types into this
// deployment's own Svix environment, and does nothing else.
//
// The vendor deployment does this inside kbk-bootstrap, which also creates the
// environment and mints its key. A fleet runs no bootstrap -- its environment
// and key come from Terraform -- so until this command existed nothing ever
// imported a fleet's catalogue, and Svix refused every webhook a fleet's
// customer tried to create with a 422: a subscription may only name event types
// its environment knows. This is that one step, for the deployments that have
// a key and no bootstrap (the retained SaaS chart's catalogue hook).
func buildSvixReconcileEventTypesCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "svix-reconcile-event-types",
		Short: "Reconcile the split SaaS Svix catalogue, archiving undeclared event types",
		Long: strings.TrimSpace(`
Reads SVIX_API_KEY (this deployment's own Svix environment key) and
SVIX_OPENAPI_SPEC_URL (the spec of the kaiten this deployment delivers events
for), and imports the spec's webhooks as the environment's event types, archiving
any the spec no longer declares. Run only as the approved catalogue owner for
that environment. Do not run it alongside another catalogue writer.`),
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			key := os.Getenv("SVIX_API_KEY")
			specURL := os.Getenv("SVIX_OPENAPI_SPEC_URL")
			if key == "" || specURL == "" {
				return errors.New("SVIX_API_KEY and SVIX_OPENAPI_SPEC_URL are both required")
			}

			declared, err := svixprovisioning.ImportEventTypes(cmd.Context(), key, specURL)
			if err != nil {
				return err
			}
			slog.Info("svix event types imported", "spec", specURL, "eventTypes", declared)
			return nil
		},
	}
}
