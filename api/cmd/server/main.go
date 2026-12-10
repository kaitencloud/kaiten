package main

import (
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/serve"
)

func main() {
	serve.Main(server.New)
}
