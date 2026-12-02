package cloud

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"

	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
)

const providerJWKSEnv = "KAITEN_EE_PROVIDER_JWKS_URL"

func newProviderJWTVerifier(ctx context.Context, address string, client *http.Client) (auth.ProviderJWTVerifier, error) {
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return nil, fmt.Errorf("%s requires the fleet gateway's HTTPS JWKS URL", providerJWKSEnv)
	}
	if client == nil {
		client = &http.Client{
			Timeout:       5 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		}
	}
	keys := oidc.NewRemoteKeySet(oidc.ClientContext(ctx, client), address)
	// Use the same pinned fleet key set as Envoy, with no additional issuer or
	// audience configured there. Local callers still need a signed, live JWT;
	// neither unverified headers nor Core's unsigned internal JWT are accepted.
	verifier := oidc.NewVerifier("", keys, &oidc.Config{
		SkipIssuerCheck: true, SkipClientIDCheck: true,
		SupportedSigningAlgs: []string{oidc.RS256},
	})
	return func(ctx context.Context, jwt string) error {
		_, err := verifier.Verify(ctx, jwt)
		return err
	}, nil
}
