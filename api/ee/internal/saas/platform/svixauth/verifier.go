// Package svixauth verifies Svix webhook signatures on behalf of Envoy's
// ext_authz filter, replacing the former traefik-svix-plugin Traefik
// middleware (github.com/kaitencloud/traefik-svix-plugin) now that Envoy
// is the reverse proxy in front of both kaiten's api and saas-api — see
// kaiten/knowledge/adr/0001-proxy-owns-the-trust-boundary.md.
//
// Envoy's SecurityPolicy.extAuth (HTTP mode) sends a check request here
// for every request on a Svix-verified route, forwarding the
// svix-id/svix-timestamp/svix-signature headers and the original body;
// Envoy only proxies the real request upstream if this returns 2xx. This
// package holds the shared verify logic; handler.go adapts it to that
// ext_authz HTTP contract.
package svixauth

import (
	"errors"
	"fmt"
	"net/http"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
	svix "github.com/svix/svix-webhooks/go"
)

var errSigningKeyUnavailable = errors.New("Svix signing key unavailable")

// Verifier checks a Svix-signed payload against the secret currently at
// secretPath, read fresh on every call (not cached at construction) so a
// rotated K8s Secret takes effect without a restart — same pattern as
// saas-api's onboarding.svixVerifier.
type Verifier struct {
	secretPath string
}

// NewVerifier builds a Verifier reading its signing secret from secretPath.
func NewVerifier(secretPath string) *Verifier {
	return &Verifier{secretPath: secretPath}
}

// Verify checks payload against the svix-id/svix-timestamp/svix-signature
// headers using the secret currently at secretPath. Any failure to obtain
// or use that secret — missing file, transient read error, malformed
// content — fails closed. Callers may distinguish a signing-key outage from
// an invalid signature without exposing the underlying error to the sender.
func (v *Verifier) Verify(payload []byte, headers http.Header) error {
	secret, err := secretfile.Read(v.secretPath)
	if err != nil {
		return fmt.Errorf("%w: read signing key: %w", errSigningKeyUnavailable, err)
	}
	if secret == "" {
		return fmt.Errorf("%w: empty signing key", errSigningKeyUnavailable)
	}

	wh, err := svix.NewWebhook(secret)
	if err != nil {
		return fmt.Errorf("%w: build verifier: %w", errSigningKeyUnavailable, err)
	}
	return wh.Verify(payload, headers)
}
