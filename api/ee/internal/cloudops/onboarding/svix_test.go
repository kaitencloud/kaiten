package onboarding

import (
	"context"
	"encoding/base64"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestOwnedOnboardingSvixKeyDoesNotAcceptDifferentSigner(t *testing.T) {
	// Independent HMAC known answers for synthetic keys with byte ranges
	// 32..63 (this deployment) and 0..31 (another signing endpoint).
	var ownKey = "whsec_" + base64.StdEncoding.EncodeToString([]byte{32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63})
	const ownSignature = "v1,PcpW/t3fZhgQIjs38QS5MN8VD1e+fHsWmu81cqfE6Z8="
	const foreignSignature = "v1,2m2w1SmENdGbVZhsvPUOUBo2sypUbNVhw8X1xkVmlic="
	const deliveryID = "1f2e17bf-e993-4ee8-8858-c7eb7b0228a8"
	const resource = "20d9bea7-2003-492b-a5bb-580aea05a683"
	const body = `{"type":"com.kaiten.checkout_session.v1.completed","data":{"sessionId":"20d9bea7-2003-492b-a5bb-580aea05a683"}}`
	_, err := NewSvixVerifier(nil)
	require.ErrorIs(t, err, ErrOnboardingVerifierUnavailable)
	loads, calls := 0, 0
	v, err := NewSvixVerifier(func(context.Context) (string, error) { loads++; return ownKey, nil })
	require.NoError(t, err)
	v.now = func() time.Time { return time.Unix(1796140800, 0) }
	app := fiber.New()
	RegisterVendorIngress(app, uuid.New(), v, acceptFunc(func(_ context.Context, event VendorEvent) (Acceptance, error) {
		calls++
		require.Equal(t, CheckoutCompleted, event.Kind)
		require.Equal(t, uuid.MustParse(resource), event.ResourceID)
		require.Equal(t, deliveryID, event.DeliveryID)
		return Acceptance{Event: event, State: Committed}, nil
	}))
	for _, tc := range []struct {
		sig, payload string
		status       int
	}{
		{foreignSignature, body, 401},
		{ownSignature, body + " ", 401},
		{ownSignature, body, 200},
	} {
		req := httptest.NewRequest("POST", "/onboarding", strings.NewReader(tc.payload))
		req.Header.Set("svix-id", deliveryID)
		req.Header.Set("svix-timestamp", "1796140800")
		req.Header.Set("svix-signature", tc.sig)
		res, err := app.Test(req)
		require.NoError(t, err)
		require.NoError(t, res.Body.Close())
		require.Equal(t, tc.status, res.StatusCode)
	}
	require.Equal(t, 3, loads)
	require.Equal(t, 1, calls)
}
