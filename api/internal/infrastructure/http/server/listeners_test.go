package server

import (
	"context"
	"net"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"
)

func TestRunListenersDrainsBothInParallel(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	shutdown, stop := context.WithCancel(ctx)
	defer stop()

	core, platform := loopbackListener(t), loopbackListener(t)
	coreEntered, platformEntered := make(chan struct{}), make(chan struct{})
	var releaseOnce sync.Once
	release := make(chan struct{})
	finish := func() { releaseOnce.Do(func() { close(release) }) }
	defer finish()
	handler := func(entered chan struct{}) *fiber.App {
		app := fiber.New()
		app.Get("/", func(c fiber.Ctx) error {
			close(entered)
			<-release
			return c.SendStatus(http.StatusNoContent)
		})
		return app
	}
	stopped := servePair(shutdown, listenerApp{"core", handler(coreEntered), core}, listenerApp{"platform", handler(platformEntered), platform})

	requests := make(chan error, 2)
	for _, ln := range []*observedListener{core, platform} {
		go func() {
			client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
			req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+ln.Addr().String()+"/", nil)
			if err == nil {
				var response *http.Response
				response, err = client.Do(req)
				if response != nil {
					_ = response.Body.Close()
					if response.StatusCode != http.StatusNoContent {
						err = fiber.NewError(response.StatusCode)
					}
				}
			}
			requests <- err
		}()
	}
	waitForSignal(t, ctx, coreEntered, "Core request")
	waitForSignal(t, ctx, platformEntered, "Platform request")
	stop()
	waitForSignal(t, ctx, core.closed, "Core listener closure")
	waitForSignal(t, ctx, platform.closed, "Platform listener closure")
	select {
	case err := <-stopped:
		t.Fatalf("returned while HTTP requests were still running: %v", err)
	default:
	}
	finish()
	require.NoError(t, waitForResult(t, ctx, requests))
	require.NoError(t, waitForResult(t, ctx, requests))
	require.NoError(t, waitForResult(t, ctx, stopped))
}

func TestRunListenersPeerExitClosesOtherListener(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	core, platform := loopbackListener(t), loopbackListener(t)
	// A listener that is already closed exits at its first Accept, possibly
	// before the other HTTP stack has registered its listener with fasthttp.
	_ = platform.Close()
	stopped := servePair(ctx, listenerApp{"core", fiber.New(), core}, listenerApp{"platform", fiber.New(), platform})
	require.ErrorContains(t, waitForResult(t, ctx, stopped), "platform listener stopped before shutdown")
	waitForSignal(t, ctx, core.closed, "peer Core listener closure")
}

func servePair(ctx context.Context, core, platform listenerApp) <-chan error {
	result := make(chan error, 1)
	go func() { result <- runListeners(ctx, core, platform) }()
	return result
}

type observedListener struct {
	net.Listener
	closed chan struct{}
	once   sync.Once
}

func loopbackListener(t *testing.T) *observedListener {
	t.Helper()
	lc := net.ListenConfig{}
	ln, err := lc.Listen(t.Context(), "tcp4", "127.0.0.1:0")
	require.NoError(t, err)
	t.Cleanup(func() { _ = ln.Close() })
	return &observedListener{Listener: ln, closed: make(chan struct{})}
}

func (l *observedListener) Close() error {
	err := l.Listener.Close()
	l.once.Do(func() { close(l.closed) })
	return err
}

func waitForSignal(t *testing.T, ctx context.Context, signal <-chan struct{}, name string) {
	t.Helper()
	select {
	case <-signal:
	case <-ctx.Done():
		t.Fatalf("timed out waiting for %s: %v", name, ctx.Err())
	}
}

func waitForResult(t *testing.T, ctx context.Context, result <-chan error) error {
	t.Helper()
	select {
	case err := <-result:
		return err
	case <-ctx.Done():
		t.Fatalf("timed out waiting for result: %v", ctx.Err())
		return ctx.Err()
	}
}
