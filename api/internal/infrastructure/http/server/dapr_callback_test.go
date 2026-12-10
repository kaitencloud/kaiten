package server

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/cdc"
	"github.com/kaitencloud/kaiten/api/pkg/subscribers"
)

func TestDaprLoopbackListener(t *testing.T) {
	reservation := loopbackListener(t)
	port := uint(reservation.Addr().(*net.TCPAddr).Port)
	require.NoError(t, reservation.Close())

	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	shutdown, stop := context.WithCancel(ctx)
	defer stop()
	srv, err := New(ctx, Dependencies{DaprCallbackPort: port, RetainCDCDeadLetters: true}, config.Config{})
	require.NoError(t, err)
	t.Cleanup(srv.Close)
	addrs := make(chan fiber.ListenData, 1)
	srv.daprRouter.Hooks().OnListen(func(data fiber.ListenData) error {
		addrs <- data
		return nil
	})
	done := make(chan error, 1)
	go func() { done <- srv.Run(shutdown) }()

	var addr fiber.ListenData
	select {
	case addr = <-addrs:
	case err := <-done:
		t.Fatalf("server exited before binding callback: %v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	require.Equal(t, "127.0.0.1", addr.Host)
	base := "http://" + net.JoinHostPort(addr.Host, addr.Port)
	transport := &http.Transport{DisableKeepAlives: true}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport}
	do := func(method, path string, status int) *http.Response {
		t.Helper()
		req, err := http.NewRequestWithContext(ctx, method, base+path, nil)
		require.NoError(t, err)
		res, err := client.Do(req)
		require.NoError(t, err)
		t.Cleanup(func() { _ = res.Body.Close() })
		require.Equal(t, status, res.StatusCode, path)
		return res
	}

	do(http.MethodGet, "/dapr/healthz", http.StatusNoContent)
	discovery := do(http.MethodGet, "/dapr/subscribe", http.StatusOK)
	var got []subscribers.DaprHTTPSubscriber
	require.NoError(t, json.NewDecoder(discovery.Body).Decode(&got))
	require.Equal(t, []subscribers.DaprHTTPSubscriber{{
		PubsubName: cdc.PubsubName, Topic: cdc.Topic, Route: "/dapr" + cdc.Route, DeadLetterTopic: cdc.DeadLetterTopic,
	}}, got)
	do(http.MethodPost, "/dapr"+cdc.DeadLetterRoute, http.StatusNotFound)
	do(http.MethodGet, "/api/healthz", http.StatusNotFound)

	for _, router := range []*fiber.App{srv.Router(), srv.PlatformRouter()} {
		for _, r := range []struct{ method, path string }{
			{http.MethodGet, "/dapr/healthz"},
			{http.MethodGet, "/dapr/subscribe"},
			{http.MethodPost, "/dapr" + cdc.Route},
		} {
			res, err := router.Test(httptest.NewRequest(r.method, r.path, nil))
			require.NoError(t, err)
			_ = res.Body.Close()
			require.Equal(t, http.StatusNotFound, res.StatusCode, r.path)
		}
	}
	stop()
	require.NoError(t, waitForResult(t, ctx, done))
}

func TestDaprLoopbackRejectsConflictingListeners(t *testing.T) {
	var cfg config.Config
	cfg.Server.Port = 3000
	cfg.Server.PlatformPort = 3001
	extra := &EditionListener{Port: 8080}
	for _, port := range []uint{3000, 3001, 8080, 65536} {
		_, err := New(t.Context(), Dependencies{DaprCallbackPort: port, EditionListener: extra}, cfg)
		require.ErrorContains(t, err, "distinct from Core, Platform and SaaS")
	}
	_, err := New(t.Context(), Dependencies{DaprCallbackPort: 3502, DaprCallbackToken: "fixture"}, cfg)
	require.ErrorContains(t, err, "mutually exclusive")
}
