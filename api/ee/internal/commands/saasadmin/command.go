// Package saasadmin exposes SaaS operator commands in the Cloud CLI.
package saasadmin

import "github.com/spf13/cobra"

// Commands builds the SaaS operator command tree without opening any clients or reading secrets.
func Commands() []*cobra.Command {
	return []*cobra.Command{
		buildKbkBootstrapCmd(),
		buildKbkBootstrapLocalCmd(),
		buildRegisterFleetCmd(),
		buildRotateTokenCmd(),
		buildRevokeTokenCmd(),
		buildSvixReconcileEventTypesCmd(),
	}
}
