// Package betafeatures lets an organization of Kaiten Cloud turn one of
// Kaiten's public or open betas on or off for itself, from the console's
// Settings page: PUT /api/beta-features/{flagSlug}.
//
// # What a beta is, and what the route writes
//
// A beta is a platform flag on the KbK whose metadata carries a stage
// (beta.StageMetadataKey). The organization's tracked instance on the KbK, the
// one whose slug is the organization's id (externalid.DeriveOrganizationID),
// carries the customer's choices in two metadata lists of flag slugs:
// beta.OptInMetadataKey and beta.OptOutMetadataKey. The flag's own rules read
// them, so the next evaluation of the flag reflects the choice.
//
// Turning a beta on adds its slug to betaOptIn and removes it from betaOptOut;
// turning it off does the reverse. Both lists go in one metadata merge (PATCH
// /instances/{slug}, sdk-go Instances.PatchMetadata), so the instance never
// carries the slug in both. Every other metadata key is left as it is, and so
// is betaAccess, which Kaiten alone writes. Asking for the state the instance
// already holds writes nothing and succeeds.
//
// # The trust boundary
//
// The flag's stage. The route reads the flag on the KbK and writes only for
// public_beta or open_beta: an unknown flag, a flag with no stage and a
// private_beta flag all get the same refusal, so that the answer reveals
// nothing about Kaiten's private betas. A private beta's rules do not read the
// customer's lists anyway, so a slug written there by mistake would change
// nothing.
//
// # Who may
//
// Holders of write:beta_features in their organization: Core declares the scope
// (kaiten's scope.BetaFeatures) so that roles can grant it, and no Core
// operation enforces it; this route does, as the webhooks routes do for
// write:webhooks. The organization is the caller's, read off the principal Core
// resolved for the request; nothing in the request names it.
//
// # The credential
//
// The dogfooding credential, as for plansession: a credential in Kaiten's KbK
// organization holding read:feature_flags and write:instances, re-read per
// call so that a rotation needs no restart.
//
// # Events
//
// None of its own. The write is an instance update on the KbK, which publishes
// what any instance update publishes.
package betafeatures

import (
	"net/http"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
)

// FeaturePath is where the console sets one beta, under kaiten's /api. Kaiten
// serves nothing under /api/beta-features, so an ingress routes the whole
// prefix to this service.
const FeaturePath = "/beta-features/:flagSlug"

// RequiredScope is the scope a caller needs to turn a beta on or off for its
// organization (kaiten's scope.Write(scope.BetaFeatures)).
const RequiredScope = "write:beta_features"

// NewUseCase builds the route against the control plane, with the dogfooding
// credential at tokenFile.
func NewUseCase(controlPlaneAPIURL, tokenFile string) *Handler {
	return &Handler{
		kbk: &kbkClient{
			apiURL:    strings.TrimSuffix(strings.TrimSpace(controlPlaneAPIURL), "/"),
			tokenFile: strings.TrimSpace(tokenFile),
			http:      &http.Client{Timeout: 10 * time.Second},
		},
	}
}

// RegisterAPI registers PUT /beta-features/{flagSlug} on the authenticated
// /api group, for holders of write:beta_features.
func (h *Handler) RegisterAPI(router fiber.Router) {
	router.Put(FeaturePath, kaitenfiber.RequireScope(RequiredScope), h.SetFeature)
}
