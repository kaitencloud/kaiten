// Command kaiten-admin-tools runs the one-shot Core administrative CLI.
package main

import (
	"log/slog"
	"os"

	"github.com/kaitencloud/kaiten/api/internal/admin"
)

func main() {
	if err := admin.Execute(admin.NewCommand()); err != nil {
		slog.Error("kaiten-admin-tools command failed", "error", err)
		os.Exit(1)
	}
}
