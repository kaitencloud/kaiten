package clerk

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

type verifyFunc func(context.Context, []byte, Signature) error

func (f verifyFunc) VerifyClerk(ctx context.Context, body []byte, s Signature) error {
	return f(ctx, body, s)
}

type deleteFunc func(context.Context, Deletion) (bool, error)

func (f deleteFunc) ApplyClerkDeletion(ctx context.Context, d Deletion) (bool, error) {
	return f(ctx, d)
}

func TestClerkRoutesOnlyVerifiedBoundDeletions(t *testing.T) {
	const org = `{"type":"organization.deleted","data":{"id":"org_fixture"}}`
	const user = `{"type":"user.deleted","data":{"id":"user_fixture"}}`
	const member = `{"type":"organizationMembership.deleted","instance_id":"ins_fixture","data":{"id":"orgmem_original","organization":{"id":"org_fixture"},"public_user_data":{"user_id":"user_fixture"}}}`
	internalOrg := externalid.DeriveOrganizationID("org_fixture")
	internalUser := externalid.DeriveUserID("user_fixture")
	for _, tc := range []struct {
		name, body            string
		header                func(http.Header)
		signError, storeError error
		kind                  Kind
		org, user             uuid.UUID
		memberID              string
		noOp                  bool
		want, verified        int
	}{
		{name: "organization", body: org, kind: DeleteOrganization, org: internalOrg, want: 200, verified: 1},
		{name: "user", body: user, kind: DeleteUser, user: internalUser, want: 200, verified: 1},
		{name: "exact membership", body: member, kind: DeleteMembership, org: internalOrg, user: internalUser, memberID: "orgmem_original", want: 200, verified: 1},
		{name: "already disposed", body: org, kind: DeleteOrganization, org: internalOrg, noOp: true, want: 204, verified: 1},
		{name: "create handled by JIT", body: `{"type":"organization.created"}`, want: 204, verified: 1},
		{name: "signature denied before decode", body: "not JSON", signError: ErrSignature, want: 401, verified: 1},
		{name: "verification dependency outage", body: org, signError: errors.New("private key failure"), want: 503, verified: 1},
		{name: "no signature", body: org, header: func(h http.Header) { h.Del("svix-signature") }, want: 401},
		{name: "duplicate delivery header", body: org, header: func(h http.Header) { h.Add("svix-id", "msg_other") }, want: 401},
		{name: "validly signed other issuer", body: strings.Replace(member, "ins_fixture", "ins_other", 1), want: 403, verified: 1},
		{name: "unbound resource", body: org, kind: DeleteOrganization, org: internalOrg, storeError: ErrUnbound, want: 403, verified: 1},
		{name: "storage failure", body: org, kind: DeleteOrganization, org: internalOrg, storeError: errors.New("private storage failure"), want: 503, verified: 1},
		{name: "legacy pair lacks membership identity", body: strings.Replace(member, `"id":"orgmem_original",`, "", 1), want: 400, verified: 1},
		{name: "no target", body: `{"type":"user.deleted","data":{}}`, want: 400, verified: 1},
		{name: "too large", body: strings.Repeat("a", maxBodyBytes+1), want: 413},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := fiber.New()
			verified, executed := 0, 0
			Register(app, "ins_fixture", verifyFunc(func(ctx context.Context, body []byte, sig Signature) error {
				verified++
				require.Equal(t, tc.body, string(body))
				require.Equal(t, Signature{ID: "msg_fixture", Timestamp: "1", Value: "synthetic-fixture"}, sig)
				_, bounded := ctx.Deadline()
				require.True(t, bounded)
				return tc.signError
			}), deleteFunc(func(_ context.Context, d Deletion) (bool, error) {
				executed++
				require.Equal(t, Deletion{Kind: tc.kind, Issuer: "ins_fixture", DeliveryID: "msg_fixture",
					Organization: tc.org, User: tc.user, MembershipID: tc.memberID}, d)
				return !tc.noOp, tc.storeError
			}))
			req := httptest.NewRequest(http.MethodPost, "/webhooks/clerk/event?organization=org_other", strings.NewReader(tc.body))
			req.Header.Set("svix-id", "msg_fixture")
			req.Header.Set("svix-timestamp", "1")
			req.Header.Set("svix-signature", "synthetic-fixture")
			if tc.header != nil {
				tc.header(req.Header)
			}
			res, err := app.Test(req)
			require.NoError(t, err)
			defer res.Body.Close()
			body, err := io.ReadAll(res.Body)
			require.NoError(t, err)
			require.Equal(t, tc.want, res.StatusCode, string(body))
			require.NotContains(t, string(body), "private")
			require.Equal(t, tc.verified, verified)
			if tc.kind == "" {
				require.Zero(t, executed)
			} else {
				require.Equal(t, 1, executed)
			}
		})
	}
}
