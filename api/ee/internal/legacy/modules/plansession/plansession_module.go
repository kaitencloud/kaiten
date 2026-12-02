// Package plansession serves the console's Plan & usage page (billing spec
// §17.2 #16, §18.7 step 8, V31-47): the page renders Kaiten's own React SDK
// against KbK's public surface, and needs a KbK customer session (kst_) for the
// caller's organization to do it. POST /api/plan/session mints that session.
//
// # Whose session, and why it is this one
//
// An organization of Kaiten Cloud is a customer of Kaiten on KbK: its KbK
// instance is the one whose slug is the organization's id
// (externalid.DeriveOrganizationID, §18.1), and that instance names its KbK
// customer. The session is bound to both, so the page reads that organization's
// plan, usage, invoices and payment method, and can only check out, cancel or
// change that instance's subscription.
//
// The organization is the caller's, read off the principal Core resolved for
// the request; nothing in the request names it. So the route mints for the
// caller's own organization and for no other, whatever is sent (V31-47).
//
// # Who may
//
// Organization administrators only (§17.2 #16), and only where KbK's plan-billing
// flag is on for the organization. Administrators are the principals holding
// write:* -- Core's administrator role, the one an editor's write:<module> set
// does not amount to.
//
// # The credential
//
// The dogfooding credential, which this deployment already holds for KbK (the
// flag checks of flagcheck, the licence checks of webhooks): a fleet credential
// in Kaiten's KbK organization, with write:customer_sessions added by the KbK
// bootstrap for the zones that serve this page
// (kbkbootstrap.Zone.CustomerSessions). It is re-read per call, as every reader
// of it does, so a rotation takes effect without a restart.
package plansession

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/pkg/scope"

	kaitenfiber "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/http/fiber"
)

// SessionPath is where the console asks for its session, under kaiten's /api:
// outside /api/billing/*, which is kaiten's own (§18.7 step 8).
const SessionPath = "/plan/session"

// sessionTTL is how long a minted session lives: the page asks for another
// before it ends (§14.6 rule 2).
const sessionTTL = 30 * time.Minute

// flagChecker is the plan-billing check, satisfied by *flagcheck.Checker.
type flagChecker interface {
	IsPlanBilling(ctx context.Context, internalOrgID uuid.UUID) bool
}

// NewUseCase builds the route against the control plane, with the dogfooding
// credential at tokenFile.
func NewUseCase(controlPlaneAPIURL, tokenFile string, flags flagChecker) *Handler {
	return &Handler{
		flags: flags,
		kbk: &kbkClient{
			apiURL:    strings.TrimSuffix(strings.TrimSpace(controlPlaneAPIURL), "/"),
			tokenFile: strings.TrimSpace(tokenFile),
			http:      &http.Client{Timeout: 10 * time.Second},
		},
	}
}

// RegisterAPI registers POST /plan/session on the authenticated /api group,
// for organization administrators.
func (h *Handler) RegisterAPI(router fiber.Router) {
	router.Post(SessionPath, kaitenfiber.RequireScope(scope.WriteAll()), h.CreateSession)
}
