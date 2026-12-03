package clerk

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/svixsig"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

// Known-answer fixture: sequential test bytes as the key and independent
// HMAC-SHA256 over msg_fixture.1796140800.{"type":"organization.updated"}.
var fixtureKey = "whsec_" + base64.StdEncoding.EncodeToString([]byte{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31})

var rotatedKey = "whsec_" + base64.StdEncoding.EncodeToString([]byte{32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63})

const (
	fixtureSignature = "v1,V0o/D39qUqCVNHp/i8YgNUmcRyMFUmnOTjIHy5Pt5Oo="
	rotatedSignature = "v1,PsCVDR4wA0t6Npcd+OoCi2gCKdDLuEDyz7FpQn/PONE="
	fixtureBody      = `{"type":"organization.updated"}`
)

func TestSvixKnownAnswerAndFreshness(t *testing.T) {
	for _, tc := range []struct {
		name, id, timestamp, signature, body string
		offset                               time.Duration
		ok                                   bool
	}{
		{"fixture", "msg_fixture", "1796140800", fixtureSignature, fixtureBody, 0, true},
		{"multiple versions and signatures", "msg_fixture", "1796140800", "v2,unknown " + rotatedSignature + " " + fixtureSignature, fixtureBody, 0, true},
		{"at oldest allowed second", "msg_fixture", "1796140800", fixtureSignature, fixtureBody, 5 * time.Minute, true},
		{"at newest allowed second", "msg_fixture", "1796140800", fixtureSignature, fixtureBody, -5 * time.Minute, true},
		{"outside past window", "msg_fixture", "1796140800", fixtureSignature, fixtureBody, 301 * time.Second, false},
		{"outside future window", "msg_fixture", "1796140800", fixtureSignature, fixtureBody, -301 * time.Second, false},
		{"body changed but JSON equivalent", "msg_fixture", "1796140800", fixtureSignature, fixtureBody + "\n", 0, false},
		{"timestamp changed within window", "msg_fixture", "1796140801", fixtureSignature, fixtureBody, 0, false},
		{"timestamp alias", "msg_fixture", "+1796140800", fixtureSignature, fixtureBody, 0, false},
		{"delivery ID changed", "msg_other", "1796140800", fixtureSignature, fixtureBody, 0, false},
		{"non-v1 digest", "msg_fixture", "1796140800", "v2" + fixtureSignature[2:], fixtureBody, 0, false},
		{"wrong key", "msg_fixture", "1796140800", rotatedSignature, fixtureBody, 0, false},
		{"coalesced duplicate field is not a signature", "msg_fixture", "1796140800", rotatedSignature + "," + fixtureSignature, fixtureBody, 0, false},
		{"signature header cap", "msg_fixture", "1796140800", fixtureSignature + strings.Repeat(" ", svixsig.MaxSignatureBytes), fixtureBody, 0, false},
		{"body cap", "msg_fixture", "1796140800", fixtureSignature, strings.Repeat("a", maxBodyBytes+1), 0, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			v, err := NewSvixVerifier(func(context.Context) (string, error) { return fixtureKey, nil })
			require.NoError(t, err)
			v.now = func() time.Time { return time.Unix(1796140800, 0).Add(tc.offset) }
			err = v.VerifyClerk(t.Context(), []byte(tc.body), Signature{tc.id, tc.timestamp, tc.signature})
			if tc.ok {
				require.NoError(t, err)
			} else {
				require.ErrorIs(t, err, ErrSignature)
			}
		})
	}
}

func TestSvixKeyReadDoesNotExtendTimestampWindow(t *testing.T) {
	now := time.Unix(1796141100, 0)
	v, err := NewSvixVerifier(func(context.Context) (string, error) {
		now = now.Add(time.Second)
		return fixtureKey, nil
	})
	require.NoError(t, err)
	v.now = func() time.Time { return now }
	require.ErrorIs(t, v.VerifyClerk(t.Context(), []byte(fixtureBody), Signature{"msg_fixture", "1796140800", fixtureSignature}), ErrSignature)
}

func TestClerkReceiverWithSvixVerifier(t *testing.T) {
	_, err := NewSvixVerifier(nil)
	require.ErrorIs(t, err, ErrVerificationUnavailable)
	secret, lookupErr, deletes := fixtureKey, error(nil), 0
	v, err := NewSvixVerifier(func(context.Context) (string, error) { return secret, lookupErr })
	require.NoError(t, err)
	v.now = func() time.Time { return time.Unix(1796140800, 0) }
	a := fiber.New()
	Register(a, "ins_fixture", v, deleteFunc(func(_ context.Context, d Deletion) (bool, error) {
		deletes++
		require.Equal(t, Deletion{Kind: DeleteOrganization, Issuer: "ins_fixture", DeliveryID: "msg_fixture", Organization: externalid.DeriveOrganizationID("org_fixture")}, d)
		return true, nil
	}))
	check := func(body, header string, status int) {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, "/webhooks/clerk/event", strings.NewReader(body))
		req.Header.Set("svix-id", "msg_fixture")
		req.Header.Set("svix-timestamp", "1796140800")
		req.Header.Set("svix-signature", header)
		res, err := a.Test(req)
		require.NoError(t, err)
		require.NoError(t, res.Body.Close())
		require.Equal(t, status, res.StatusCode)
	}
	check(fixtureBody, fixtureSignature, 204)
	check(strings.Replace(fixtureBody, "updated", "deleted", 1), fixtureSignature, 401)
	secret = rotatedKey
	check(fixtureBody, fixtureSignature, 401)
	check(fixtureBody, rotatedSignature, 204)
	secret = "whsec_bad"
	check(fixtureBody, rotatedSignature, 503)
	secret, lookupErr = rotatedKey, errors.New("synthetic key source down")
	check(fixtureBody, rotatedSignature, 503)
	require.Zero(t, deletes)
	secret, lookupErr = fixtureKey, nil
	check(`{"type":"organization.deleted","data":{"id":"org_fixture"}}`, "v1,rfuw3R6Pr4lVAFrvytILB/7rhlzLab8J+xsNjBmjUmM=", 200)
	require.Equal(t, 1, deletes)
}
