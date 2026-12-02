// Command server runs the Cloud Core + EE HTTP composition.
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/kaitencloud/kaiten/api/ee/internal/cloud"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/runtime"
	"github.com/kaitencloud/kaiten/api/internal/serve"
)

func main() {
	switch {
	case len(os.Args) == 1:
		serve.Main(cloud.NewServer)
	case len(os.Args) == 2 && os.Args[1] == "--serve-retained-saas":
		ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
		err := runtime.Run(ctx)
		stop()
		if err != nil {
			slog.Error("retained SaaS role failed to start or serve", "error", err)
			os.Exit(1)
		}
	default:
		slog.Error("expected kaiten-api or kaiten-api --serve-retained-saas")
		os.Exit(2)
	}
}
