// Package waitforapi owns the Cloud operator's read-only API startup probe.
package waitforapi

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/spf13/cobra"
)

var (
	pathSegment = regexp.MustCompile(`^[a-zA-Z0-9_.-]+$`)
	errWaiting  = errors.New("API did not return a successful response before the wait ended")
)

// NewCommand provides the readiness probe used by the split SaaS hooks. It
// does not start a server, consult a database, or attest to any EE capability.
func NewCommand() *cobra.Command {
	var base, path string
	var timeout, interval time.Duration
	cmd := &cobra.Command{
		Use:   "wait-for-api",
		Short: "Wait for a configured API probe URL to return HTTP success",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			target, err := probeURL(base, path)
			if err != nil {
				return err
			}
			if timeout <= 0 || timeout > 10*time.Minute || interval < 100*time.Millisecond || interval > time.Minute {
				return errors.New("--timeout must be in (0, 10m] and --interval in [100ms, 1m]")
			}
			ctx, cancel := context.WithTimeout(cmd.Context(), timeout)
			defer cancel()
			return wait(ctx, target, interval, nil)
		},
	}
	cmd.Flags().StringVar(&base, "url", "", "API base URL (required, no credentials or query)")
	cmd.Flags().StringVar(&path, "path", "/healthz", "Probe path appended to the API base URL")
	cmd.Flags().DurationVar(&timeout, "timeout", 5*time.Minute, "Maximum wait")
	cmd.Flags().DurationVar(&interval, "interval", 2*time.Second, "Delay between unsuccessful probes")
	return cmd
}

func probeURL(base, path string) (string, error) {
	if base == "" {
		return "", errors.New("--url is required")
	}
	parsed, err := url.Parse(base)
	if err != nil || parsed == nil || (parsed.Scheme != "http" && parsed.Scheme != "https") ||
		parsed.Hostname() == "" || parsed.User != nil || parsed.RawPath != "" || parsed.Opaque != "" ||
		strings.ContainsAny(base, "?#") || !plainPath(parsed.Path, true) {
		return "", errors.New("--url must be a plain HTTP(S) API base without credentials, query or fragment")
	}
	if !plainPath(path, false) {
		return "", errors.New("--path must be a plain, nonempty probe path")
	}
	parsed.Path = strings.TrimSuffix(parsed.Path, "/") + "/" + strings.TrimPrefix(path, "/")
	return parsed.String(), nil
}

func plainPath(path string, base bool) bool {
	p := strings.TrimPrefix(path, "/")
	if base {
		p = strings.TrimSuffix(p, "/")
		if p == "" {
			return path == "" || path == "/"
		}
	}
	for _, segment := range strings.Split(p, "/") {
		if segment == "." || segment == ".." || !pathSegment.MatchString(segment) {
			return false
		}
	}
	return true
}

func wait(ctx context.Context, target string, interval time.Duration, transport http.RoundTripper) error {
	if transport == nil {
		// Do not send this request through proxy environment settings.
		transport = &http.Transport{DisableKeepAlives: true}
	}
	client := &http.Client{
		Transport: transport, Timeout: 2 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	for ctx.Err() == nil {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
		if err != nil {
			return errWaiting
		}
		res, err := client.Do(req)
		if err == nil {
			_ = res.Body.Close()
			if res.StatusCode >= 200 && res.StatusCode < 300 && ctx.Err() == nil {
				return nil
			}
		}
		timer := time.NewTimer(interval)
		select {
		case <-ctx.Done():
			timer.Stop()
			return errWaiting
		case <-timer.C:
		}
	}
	return errWaiting
}
