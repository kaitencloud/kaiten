package onboarding

import (
	"fmt"
	"net/http"

	svix "github.com/svix/svix-webhooks/go"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

// svixVerifier verifies incoming Svix webhook signatures using a secret
// read fresh from secretPath on every call — mirrors clerkRouter.
// readClerkAppKey's pattern rather than caching at startup. secretPath is a
// volume-mounted K8s Secret, which kubelet syncs automatically as the
// underlying Secret's value changes, so a newly-discovered signing secret
// (see cmd/admin-tools/svixprovisioning, once that lands) takes effect
// without a pod restart.
//
// This is the endpoint's ONLY trust boundary — POST /onboarding sits
// outside the JWT-authenticated /api group and outside the Svix-verified
// /webhooks group (see onboarding_module.go), and a successful call
// provisions a real Clerk organization. verify MUST fail closed: an
// unreadable or not-yet-provisioned secret is a reason to reject the
// request, never a reason to skip the check. NewUseCase enforces the
// secret exists before this verifier is ever reachable (see
// requireSigningSecret), so "not yet bootstrapped" is a startup failure,
// not a runtime skip.
type svixVerifier struct {
	secretPath string
}

func newSvixVerifier(secretPath string) *svixVerifier {
	return &svixVerifier{secretPath: secretPath}
}

// verify checks payload against the svix-id/svix-timestamp/svix-signature
// headers using the secret currently at secretPath. Any failure to obtain
// or use that secret — missing file, transient read error, malformed
// content — is a verification failure, not a pass-through.
func (v *svixVerifier) verify(payload []byte, headers http.Header) error {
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
