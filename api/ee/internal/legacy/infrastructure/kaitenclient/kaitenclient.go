// Package kaitenclient wraps github.com/kaitencloud/sdk-go for saas-api's
// specific need: a SINGLE client instance, constructed once at startup, that
// authenticates every outgoing request with whatever bearer token is
// present on the calling request's own context — never a fixed service
// token. This is the same SDK kaiten's own dogfooding reporter uses
// internally, just wired for a per-request caller identity instead of one
// fixed at construction time.
package kaitenclient

import (
	"context"
	"fmt"
	"net/http"
	"time"

	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

const requestTimeout = 30 * time.Second

// New builds a Client pointed at apiURL (must be kaiten's Envoy-fronted
// public API — see config.Kaiten.APIURL for why). Every call made
// through the returned client authenticates with the token attached to the
// ctx passed to it via principal.ContextWithPrincipal.
func New(apiURL string) (*sdk.Client, error) {
	client, err := sdk.NewClient(
		apiURL,
		sdk.WithHTTPClient(&http.Client{Timeout: requestTimeout}),
		sdk.WithRequestEditorFn(func(ctx context.Context, req *http.Request) error {
			p, ok := principal.FromContext(ctx)
			if !ok || p.Token == "" {
				return fmt.Errorf("kaitenclient: no caller principal in context")
			}
			req.Header.Set("Authorization", "Bearer "+p.Token)
			return nil
		}),
	)
	if err != nil {
		return nil, fmt.Errorf("build kaiten SDK client: %w", err)
	}

	return client, nil
}
