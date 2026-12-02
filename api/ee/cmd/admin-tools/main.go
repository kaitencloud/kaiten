// Command kaiten-admin-tools runs the one-shot Cloud administrative CLI.
package main

import (
	"log/slog"
	"os"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/journalcheck"
	"github.com/kaitencloud/kaiten/api/ee/internal/commands/journalstatus"
	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin"
	"github.com/kaitencloud/kaiten/api/ee/internal/commands/migrations"
	"github.com/kaitencloud/kaiten/api/ee/internal/commands/svixcatalog"
	"github.com/kaitencloud/kaiten/api/ee/internal/commands/waitforapi"
	"github.com/kaitencloud/kaiten/api/internal/admin"
)

func main() {
	root := admin.NewCommand()
	if err := migrations.Register(root); err != nil {
		slog.Error("kaiten-admin-tools composition failed", "error", err)
		os.Exit(1)
	}
	root.AddCommand(svixcatalog.NewCommand(), svixcatalog.NewImportCommand(), waitforapi.NewCommand(), journalstatus.NewCommand(), journalcheck.NewCommand(), journalcheck.NewUnresolvedCommand())
	root.AddCommand(legacyadmin.Commands()...)
	if err := admin.Execute(root); err != nil {
		slog.Error("kaiten-admin-tools command failed", "error", err)
		os.Exit(1)
	}
}
