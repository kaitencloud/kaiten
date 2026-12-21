package billing_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	licenseschema "github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/checkout"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

func TestCheckoutSessionStarterOwnerLimit(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	const starterSlug = "kaiten-starter"
	starter := commonfixture.AssertJSONResponse[licenseschema.License](t, call(t, http.MethodPost, "/api/licenses", map[string]any{
		"slug": starterSlug, "name": "Kaiten Starter", "description": "Starter plan", "type": "PAID",
		"isDefault": true, "lifecycleState": licenseschema.Published, "pricingType": "FREE",
	}), http.StatusCreated)
	makePublic(t, starterSlug)
	price := createPrice(t, starter.Slug, defaultFlatFee("0", "MONTHLY"))
	key := anonymousKey(t)
	start := func(email, priceID string) checkout.CheckoutSessionStart {
		return commonfixture.AssertJSONResponse[checkout.CheckoutSessionStart](t, startCheckout(t, key.Key, map[string]any{
			"turnstileToken": "pass:app.acme.test", "priceId": priceID, "email": email, "returnUrl": storefront + "/welcome",
		}), fiber.StatusCreated)
	}
	confirm := func(session checkout.CheckoutSessionStart) *http.Response {
		return confirmCheckout(t, session.SessionID.String(), *session.Token)
	}
	assertLimit := func(resp *http.Response) {
		problem := commonfixture.AssertJSONResponse[kaitenerrors.Problem](t, resp, http.StatusConflict)
		require.Equal(t, "ConfirmCheckoutSession.OwnerLimitReached", problem.Code)
	}

	const email = "owner@example.com"
	first := start(email, price.ID.String())
	second := start("Owner@EXAMPLE.com", price.ID.String())
	third := start(email, price.ID.String())
	fourth := start("OWNER@example.com", price.ID.String())
	for _, session := range []checkout.CheckoutSessionStart{first, second} {
		require.Equal(t, http.StatusOK, confirm(session).StatusCode)
	}

	// Two different sessions contend for the last slot. Neither an open
	// session nor an HTTP retry can reserve a slot on its own.
	type result struct {
		session checkout.CheckoutSessionStart
		resp    *http.Response
		err     error
	}
	ready := make(chan struct{})
	finished := make(chan result, 2)
	for _, session := range []checkout.CheckoutSessionStart{third, fourth} {
		req := commonfixture.NewJSONRequest(t, http.MethodPost, checkoutSessionsPath+"/"+session.SessionID.String()+"/confirm", nil)
		req.Header.Set("Authorization", "Bearer "+*session.Token)
		req.Header.Set("Origin", storefront)
		req.Header.Set("X-Envoy-External-Address", visitorAddress(t))
		go func() {
			<-ready
			resp, err := testServer.App.Test(req, fiber.TestConfig{Timeout: 30 * time.Second})
			finished <- result{session: session, resp: resp, err: err}
		}()
	}
	close(ready)
	a, b := <-finished, <-finished
	for _, r := range []result{a, b} {
		require.NoError(t, r.err)
		t.Cleanup(func() { commonfixture.MustCloseBody(t, r.resp.Body) })
	}
	if a.resp.StatusCode == http.StatusConflict {
		a, b = b, a
	}
	require.Equal(t, http.StatusOK, a.resp.StatusCode)
	assertLimit(b.resp)
	refused := commonfixture.AssertJSONResponse[checkout.CheckoutSession](t, readCheckout(t, b.session.SessionID.String(), *b.session.Token), http.StatusOK)
	require.Equal(t, checkout.StatusOpen, refused.Status)
	require.Nil(t, refused.CustomerSlug)
	require.Nil(t, refused.InstanceSlug)
	require.Len(t, outboxPayloads(t, "CHECKOUT_SESSION_COMPLETED"), 3)

	// Simulate the onboarding handoff and then the checkout retention job.
	// The checkout and the instance must not each count as a separate slot.
	for _, session := range []checkout.CheckoutSessionStart{first, second, a.session} {
		_, err := testDb.DbPool.Exec(t.Context(), `UPDATE instance i SET metadata = i.metadata || jsonb_build_object('owner', cs.email)
			  FROM checkout_session cs WHERE cs.id = $1 AND i.id = cs.instance_id`, *session.SessionID)
		require.NoError(t, err)
		if *session.SessionID == *first.SessionID {
			_, err = testDb.DbPool.Exec(t.Context(), "DELETE FROM checkout_session WHERE id = $1", *session.SessionID)
			require.NoError(t, err)
		}
	}
	assertLimit(confirm(b.session))

	other := newDefaultVersion(t, "Other Free", "FREE")
	makePublic(t, other.FamilySlug)
	otherPrice := createPrice(t, other.Slug, defaultFlatFee("0", "MONTHLY"))
	require.Equal(t, http.StatusOK, confirm(start(email, otherPrice.ID.String())).StatusCode)
	require.Equal(t, http.StatusOK, confirm(start("another-owner@example.com", price.ID.String())).StatusCode)

	// Removing a Starter organization frees its slot. The same still-open
	// checkout may then confirm without starting over.
	_, err := testDb.DbPool.Exec(t.Context(), `DELETE FROM instance i
		USING checkout_session cs WHERE cs.id = $1 AND i.id = cs.instance_id`, *second.SessionID)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, confirm(b.session).StatusCode)
}
