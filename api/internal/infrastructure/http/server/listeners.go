package server

import (
	"context"
	"errors"
	"fmt"
	"net"
	"strconv"
	"sync"
	"time"

	"github.com/gofiber/fiber/v3"
)

// EditionListener is an optional HTTP surface with its own router and port.
// It cannot register on the tenant, Platform or CDC routers.
type EditionListener struct {
	App   *fiber.App
	Port  uint
	Ready func(context.Context) bool
	Close func()
}

// Run binds every listener before serving any, then drains them before closing
// workers and reporters.
func (s *Server) Run(ctx context.Context) error {
	if s.router == nil || s.platformRouter == nil {
		return errors.New("application not initialized")
	}
	defer s.Close()
	if ctx.Err() != nil {
		return nil
	}

	core, err := bind(ctx, s.cfg.Server.Port, "core")
	if err != nil {
		return err
	}
	defer func() { _ = core.Close() }()
	platform, err := bind(ctx, s.cfg.Server.PlatformPort, "platform")
	if err != nil {
		return err
	}
	defer func() { _ = platform.Close() }()

	listeners := []listenerApp{{"core", s.router, core}, {"platform", s.platformRouter, platform}}
	if port := s.deps.DaprCallbackPort; port != 0 {
		if s.daprRouter == nil {
			return errors.New("Dapr callback router not initialized")
		}
		ln, err := bindHost(ctx, "127.0.0.1", port, "dapr callback")
		if err != nil {
			return err
		}
		defer func() { _ = ln.Close() }()
		listeners = append(listeners, listenerApp{"dapr callback", s.daprRouter, ln})
	}
	if extra := s.deps.EditionListener; extra != nil {
		if extra.App == nil || extra.Port == 0 {
			return errors.New("edition listener requires a router and port")
		}
		ln, err := bind(ctx, extra.Port, "edition")
		if err != nil {
			return err
		}
		defer func() { _ = ln.Close() }()
		listeners = append(listeners, listenerApp{"edition", extra.App, ln})
	}
	return runListeners(ctx, listeners...)
}

// Close releases the application dependencies when used without listeners,
// such as in tests. When serving, cancel Run instead and let it own shutdown.
func (s *Server) Close() {
	s.closeOnce.Do(s.closeApplication)
}

func (s *Server) closeApplication() {
	if extra := s.deps.EditionListener; extra != nil && extra.Close != nil {
		extra.Close()
	}
	if s.app != nil {
		s.app.Close()
	}
	if reporter, ok := s.deps.UsageReporter.(interface{ Close() }); ok {
		reporter.Close()
	}
	if s.flagReporter != nil {
		s.flagReporter.Close()
	}
}

func bind(ctx context.Context, port uint, surface string) (net.Listener, error) {
	return bindHost(ctx, "", port, surface)
}

func bindHost(ctx context.Context, host string, port uint, surface string) (net.Listener, error) {
	lc := net.ListenConfig{}
	addr := net.JoinHostPort(host, strconv.FormatUint(uint64(port), 10))
	ln, err := lc.Listen(ctx, fiber.NetworkTCP4, addr) // Fiber's existing default.
	if err != nil {
		return nil, fmt.Errorf("%s listener on %s: %w", surface, addr, err)
	}
	return ln, nil
}

type listenerApp struct {
	name string
	app  *fiber.App
	ln   net.Listener
}

// Fiber's OnListen runs before fasthttp registers the listener. Wait for Accept
// (or early exit) instead; otherwise a fast shutdown can miss a just-bound port.
type startedListener struct {
	net.Listener
	started chan struct{}
	once    sync.Once
}

func (l *startedListener) markStarted() { l.once.Do(func() { close(l.started) }) }

func (l *startedListener) Accept() (net.Conn, error) {
	l.markStarted()
	return l.Listener.Accept()
}

func runListeners(ctx context.Context, listeners ...listenerApp) error {
	if ctx.Err() != nil {
		return nil
	}
	type exit struct {
		surface string
		err     error
	}
	stopped := make(chan exit, len(listeners))
	started := make([]*startedListener, 0, len(listeners))
	for _, l := range listeners {
		ln := &startedListener{Listener: l.ln, started: make(chan struct{})}
		started = append(started, ln)
		go func() {
			err := l.app.Listener(ln)
			ln.markStarted()
			if err != nil {
				err = fmt.Errorf("%s listener: %w", l.name, err)
			}
			stopped <- exit{l.name, err}
		}()
	}

	var errs []error
	remaining := len(listeners)
	timeout := 30 * time.Second
	select {
	case <-ctx.Done():
	case first := <-stopped:
		remaining--
		if first.err == nil {
			first.err = fmt.Errorf("%s listener stopped before shutdown", first.surface)
		}
		errs = append(errs, first.err)
		timeout = 5 * time.Second
	}

	drain, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	drained := make(chan error, len(listeners))
	for i, l := range listeners {
		go func(ln *startedListener) {
			select {
			case <-ln.started:
				err := l.app.ShutdownWithContext(drain)
				if err != nil {
					err = fmt.Errorf("drain the %s listener: %w", l.name, err)
				}
				drained <- err
			case <-drain.Done():
				// If Fiber has not entered Serve, close its bound socket anyway.
				_ = ln.Close()
				drained <- fmt.Errorf("start the %s listener before shutdown: %w", l.name, drain.Err())
			}
		}(started[i])
	}
	for range listeners {
		errs = append(errs, <-drained)
	}
	for range remaining {
		select {
		case result := <-stopped:
			errs = append(errs, result.err)
		case <-drain.Done():
			// Do not report a clean shutdown if a listener failed to join.
			return errors.Join(append(errs, drain.Err())...)
		}
	}
	return errors.Join(errs...)
}
