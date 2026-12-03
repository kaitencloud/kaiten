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
	"fmt"
	"net/http"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
	svix "github.com/svix/svix-webhooks/go"
)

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
// content — is a verification failure, never a pass-through: this is the
// only signature check a Svix-verified route gets once Traefik's plugin
// is gone, so it must fail closed exactly like onboarding's verifier does.
func (v *Verifier) Verify(payload []byte, headers http.Header) error {
	secret, err := secretfile.Read(v.secretPath)
	if err != nil {
		return fmt.Errorf("read svix signing secret: %w", err)
	}
	if secret == "" {
		return fmt.Errorf("svix signing secret at %q is empty", v.secretPath)
	}

	wh, err := svix.NewWebhook(secret)
	if err != nil {
		return fmt.Errorf("build svix webhook verifier: %w", err)
	}
	return wh.Verify(payload, headers)
}
