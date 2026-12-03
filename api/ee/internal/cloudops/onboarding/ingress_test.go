package onboarding

import (
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

type signatureFunc func(context.Context, []byte, SignedDelivery) error

func (f signatureFunc) VerifyOnboarding(ctx context.Context, body []byte, headers SignedDelivery) error {
	return f(ctx, body, headers)
}

type acceptFunc func(context.Context, VendorEvent) (Acceptance, error)

func (f acceptFunc) AcceptOnboarding(ctx context.Context, event VendorEvent) (Acceptance, error) {
	return f(ctx, event)
}

func TestVendorIngressOnlyAcknowledgesExactOwnedReceipt(t *testing.T) {
	deployment, resource, zone := uuid.New(), uuid.New(), uuid.New()
	instance := `{"type":"` + string(InstanceDeployed) + `","data":{"id":"` + resource.String() + `","deploymentZoneId":"` + zone.String() + `","name":"private label","app":"payload-selected"}}`
	deleted := strings.Replace(instance, string(InstanceDeployed), string(InstanceDeleted), 1)
	checkout := `{"type":"` + string(CheckoutCompleted) + `","data":{"sessionId":"` + resource.String() + `","email":"private@example.invalid","organizationId":"other-tenant"}}`
	for _, tc := range []struct {
		name, body                       string
		kind                             EventKind
		zone                             uuid.UUID
		state                            AcceptanceState
		signErr, acceptErr               error
		editReceipt, duplicate, noKey    bool
		status, verifyCalls, acceptCalls int
	}{
		{name: "deploy", body: instance, kind: InstanceDeployed, zone: zone, state: Committed, status: 200, verifyCalls: 1, acceptCalls: 1},
		{name: "deletion replay", body: deleted, kind: InstanceDeleted, zone: zone, state: Replayed, status: 200, verifyCalls: 1, acceptCalls: 1},
		{name: "checkout ignores untrusted fields", body: checkout, kind: CheckoutCompleted, state: Committed, status: 200, verifyCalls: 1, acceptCalls: 1},
		{name: "duplicate header", body: instance, duplicate: true, status: 401},
		{name: "malformed is not decoded before verification", body: "not JSON", signErr: ErrInvalidOnboardingSignature, status: 401, verifyCalls: 1},
		{name: "invalid body", body: "not JSON", status: 400, verifyCalls: 1},
		{name: "key unavailable", body: instance, signErr: errors.New("private key path"), status: 503, verifyCalls: 1},
		{name: "missing verifier", body: instance, noKey: true, status: 503},
		{name: "unknown event not silently accepted", body: `{"type":"com.kaiten.instance.v1.migrated","data":{}}`, status: 422, verifyCalls: 1},
		{name: "missing target", body: `{"type":"com.kaiten.checkout_session.v1.completed","data":{}}`, status: 400, verifyCalls: 1},
		{name: "forged destination", body: instance, kind: InstanceDeployed, zone: zone, acceptErr: ErrOnboardingUnbound, status: 403, verifyCalls: 1, acceptCalls: 1},
		{name: "uncertain outcome", body: checkout, kind: CheckoutCompleted, acceptErr: errors.New("private provider detail"), status: 503, verifyCalls: 1, acceptCalls: 1},
		{name: "no committed disposition", body: checkout, kind: CheckoutCompleted, status: 503, verifyCalls: 1, acceptCalls: 1},
		{name: "receipt belongs to another body", body: checkout, kind: CheckoutCompleted, state: Replayed, editReceipt: true, status: 503, verifyCalls: 1, acceptCalls: 1},
		{name: "body cap", body: strings.Repeat("x", maxCallbackBody+1), status: 413},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var verifications, accepts int
			var verifier SignatureVerifier = signatureFunc(func(_ context.Context, raw []byte, h SignedDelivery) error {
				verifications++
				require.Equal(t, tc.body, string(raw))
				require.Equal(t, SignedDelivery{"msg_fixture", "1796140800", "synthetic-signature"}, h)
				return tc.signErr
			})
			if tc.noKey {
				verifier = nil
			}
			app := fiber.New()
			RegisterVendorIngress(app, deployment, verifier, acceptFunc(func(ctx context.Context, got VendorEvent) (Acceptance, error) {
				accepts++
				_, bounded := ctx.Deadline()
				require.True(t, bounded)
				require.Equal(t, VendorEvent{DeploymentID: deployment, ResourceID: resource, ZoneHint: tc.zone,
					Kind: tc.kind, DeliveryID: "msg_fixture", BodyDigest: sha256.Sum256([]byte(tc.body))}, got)
				if tc.editReceipt {
					got.BodyDigest = sha256.Sum256([]byte("other event"))
				}
				return Acceptance{Event: got, State: tc.state}, tc.acceptErr
			}))
			req := httptest.NewRequest("POST", "/onboarding?deployment=other", strings.NewReader(tc.body))
			req.Header.Set("svix-id", "msg_fixture")
			req.Header.Set("svix-timestamp", "1796140800")
			req.Header.Set("svix-signature", "synthetic-signature")
			if tc.duplicate {
				req.Header.Add("svix-id", "msg_duplicate")
			}
			res, err := app.Test(req)
			require.NoError(t, err)
			defer res.Body.Close()
			body, err := io.ReadAll(res.Body)
			require.NoError(t, err)
			require.Equal(t, tc.status, res.StatusCode, string(body))
			require.Equal(t, tc.verifyCalls, verifications)
			require.Equal(t, tc.acceptCalls, accepts)
			require.NotContains(t, string(body), "private")
			require.Equal(t, "no-store", res.Header.Get("Cache-Control"))
		})
	}
}
