package main

import (
	"log/slog"

	"github.com/spf13/cobra"

	connectorstripe "github.com/kaitencloud/kaiten/api/internal/modules/connectors/stripe"
)

// stripeAppTokensPath is where the Stripe App's token store keeps an
// organization's OAuth tokens, beside the Stripe connector's settings.
const stripeAppTokensPath = "<VAULT_CONNECTORS_BASE_PATH>/<organization id>/" + connectorstripe.Name + "/oauth"

// stripeAppTokensNote completes the help of Core's `organization delete`.
const stripeAppTokensNote = `

On Kaiten Cloud, this command leaves the Stripe App's OAuth tokens of the
organization in Vault, at ` + stripeAppTokensPath + `:
the token store that deletes them belongs to the API server, which this binary does
not open. Delete them by hand, or delete the organization through the Platform API,
which deletes them with the settings.`

// noteStripeAppTokens says, in the help of `organization delete` and once it
// has deleted an organization, that the Stripe App's tokens are left: the
// command runs Core's deletion without the edition's token store, so the
// Stripe connector's hook has no OAuth connection to forget.
func noteStripeAppTokens(root *cobra.Command) {
	del, _, err := root.Find([]string{"organization", "delete"})
	if err != nil || del == root || del.Name() != "delete" {
		return
	}
	del.Long += stripeAppTokensNote
	after := del.PostRun
	del.PostRun = func(cmd *cobra.Command, args []string) {
		if after != nil {
			after(cmd, args)
		}
		slog.WarnContext(cmd.Context(), "organization deleted: the Stripe App's OAuth tokens it may hold are left in Vault, "+
			"since this command has no token store to delete them; delete them by hand (the organization id is the one printed on stdout)",
			"vault_path", stripeAppTokensPath)
	}
}
