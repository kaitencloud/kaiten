package onboarding

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

type refusedCancellation struct {
	CorePort
	err error
}

func (p refusedCancellation) CancelSubscription(context.Context, string) error { return p.err }

func TestCancellationRefusalIsIdenticalThroughBothTransports(t *testing.T) {
	for _, tc := range []struct {
		name    string
		refusal *apierrors.Error
		ignored bool
	}{
		{name: "no subscription", refusal: apierrors.NotFound("CancelSubscription.NotFound", "absent"), ignored: true},
		{name: "already inactive", refusal: apierrors.Conflict("CancelSubscription.NotActive", "inactive"), ignored: true},
		{name: "other conflict", refusal: apierrors.Conflict("CancelSubscription.OtherConflict", "conflict"), ignored: false},
		{name: "authorization refused", refusal: apierrors.Forbidden("Auth.AuthorizationDenied", "denied"), ignored: false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			remote := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodPost || r.URL.Path != "/api/instances/fixture/billing/cancel" {
					t.Error("unexpected split cancellation endpoint")
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				var body map[string]string
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["mode"] != "IMMEDIATE" {
					t.Error("split must request immediate cancellation")
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				w.WriteHeader(tc.refusal.HTTPStatus())
				_ = json.NewEncoder(w).Encode(coreRefusal{Status: tc.refusal.HTTPStatus(), Code: tc.refusal.Code})
			}))
			t.Cleanup(remote.Close)
			split := newCheckoutCore(remote.URL+"/api", tokenFile(t, "fixture-token"))
			local := localCheckout{port: refusedCancellation{err: tc.refusal}}
			for _, p := range []checkoutCore{split, local} {
				err := p.cancelSubscription(t.Context(), "fixture")
				if tc.ignored {
					require.NoError(t, err)
				} else {
					require.Error(t, err)
				}
			}
		})
	}
}
