// Package legacyadmin exposes the split SaaS operator commands in the Cloud CLI.
package legacyadmin

import "github.com/spf13/cobra"

// Commands builds the legacy command tree without opening any clients or reading secrets.
func Commands() []*cobra.Command {
	return []*cobra.Command{
		buildKbkBootstrapCmd(),
		buildKbkBootstrapLocalCmd(),
		buildRegisterFleetCmd(),
		buildRotateTokenCmd(),
		buildRevokeTokenCmd(),
		buildLegacySvixImportEventTypesCmd(),
	}
}
