package cloud

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/config"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/entitlementcheck"
	saas "github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
	saasauth "github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/modules/identity/tokencache"
	"github.com/kaitencloud/kaiten/api/internal/modules/identity/validateplatformtoken"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type clerkCredentialRepo func(context.Context, string) (*validateplatformtoken.Credential, error)

func (f clerkCredentialRepo) ValidatePlatformToken(ctx context.Context, raw string) (*validateplatformtoken.Credential, error) {
	return f(ctx, raw)
}

// Use the actual Svix middleware, Core credential use case and scoped Core
// facades. No DB is needed: each refusal must happen before any mutation or
// target lookup, so the zero-value Platform facade has no storage wired in.
func TestUnifiedClerkCallbackAuthenticatesAndChecksScopes(t *testing.T) {
	secret := "whsec_" + base64.StdEncoding.EncodeToString([]byte("synthetic-clerk-key"))
	key := filepath.Join(t.TempDir(), "signing")
	require.NoError(t, os.WriteFile(key, []byte(secret), 0o600))
	signer, err := svix.NewWebhook(secret)
	require.NoError(t, err)
	authorization, err := saasauth.New("http://127.0.0.1:1/api")
	require.NoError(t, err)
	quota, err := entitlementcheck.New("http://127.0.0.1:1/api", key)
	require.NoError(t, err)
	const org = `{"type":"organization.deleted","data":{"id":"org_fixture"}}`
	const user = `{"type":"user.deleted","data":{"id":"user_fixture"}}`
	const membership = `{"type":"organizationMembership.deleted","data":{"organization":{"id":"org_fixture"},"public_user_data":{"user_id":"user_fixture"}}}`
	for _, tc := range []struct {
		name, payload, bearer, code string
		lookup                      bool
	}{
		{name: "organization credential", payload: org, bearer: "ksh_fixture", code: principal.ErrCodeWrongCredentialKind},
		{name: "rejected platform credential", payload: org, bearer: "ksm_revoked", code: "Auth.InvalidPlatformToken", lookup: true},
		{name: "missing organization delete scope", payload: org, bearer: "ksm_limited", code: scope.ErrCodeMissingScope, lookup: true},
		{name: "missing user delete scope", payload: user, bearer: "ksm_limited", code: scope.ErrCodeMissingScope, lookup: true},
		{name: "missing membership delete scope", payload: membership, bearer: "ksm_limited", code: scope.ErrCodeMissingScope, lookup: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			lookups := make(chan string, 3)
			repo := clerkCredentialRepo(func(_ context.Context, raw string) (*validateplatformtoken.Credential, error) {
				lookups <- raw
				if raw != "ksm_limited" {
					return nil, errors.New("fixture credential rejected")
				}
				return &validateplatformtoken.Credential{TokenID: uuid.New(), Scopes: []string{"read:organizations"}}, nil
			})
			port := &clerkDeletionPort{bearer: tc.bearer, credentials: auth.NewPlatform(validateplatformtoken.NewHandler(repo, tokencache.New()))}
			cfg := config.Config{Svix: config.Svix{APIKey: "fixture", ClerkWebhookSigningSecretPath: key, IdempotentBilling: true}}
			app, err := saas.New(saas.Dependencies{Auth: authorization, UnifiedCDC: true, WebhookQuota: quota, WebhookEntitlements: quota, ClerkDeletes: port}, cfg)
			require.NoError(t, err)
			t.Cleanup(func() { require.NoError(t, app.Stop(context.Background())) })
			now := time.Now()
			signature, err := signer.Sign("msg_fixture", now, []byte(tc.payload))
			require.NoError(t, err)
			request := func(payload, sig string, status int) {
				t.Helper()
				req := httptest.NewRequest(http.MethodPost, "/webhooks/clerk/event", strings.NewReader(payload))
				req.Header.Set("Content-Type", "application/json")
				// The request's Authorization is not the configured bearer.
				req.Header.Set("Authorization", "Bearer ksm_from_request")
				req.Header.Set("svix-id", "msg_fixture")
				req.Header.Set("svix-timestamp", strconv.FormatInt(now.Unix(), 10))
				req.Header.Set("svix-signature", sig)
				res, err := app.Router().Test(req)
				require.NoError(t, err)
				defer res.Body.Close()
				require.Equal(t, status, res.StatusCode)
			}
			request(tc.payload, "", http.StatusUnauthorized)
			request(tc.payload+" ", signature, http.StatusUnauthorized)
			require.Empty(t, lookups)
			request(tc.payload, signature, http.StatusInternalServerError)
			if tc.lookup {
				require.Len(t, lookups, 1)
				require.Equal(t, tc.bearer, <-lookups)
			} else {
				require.Empty(t, lookups)
			}

			// A direct check distinguishes the expected scope/credential error
			// from an unexpected failure masked as a retryable HTTP 500.
			id := uuid.New()
			switch tc.payload {
			case org:
				err = port.DeleteOrganization(t.Context(), id)
			case user:
				err = port.DeleteUser(t.Context(), id)
			case membership:
				err = port.DeleteMembership(t.Context(), id, uuid.New())
			}
			require.Equal(t, tc.code, apierrors.GetCode(err))
		})
	}
}

func TestClerkDeletionSharesPlatformSDKDeadline(t *testing.T) {
	t.Run("default SDK deadline bounds auth and deletion", func(t *testing.T) {
		start := time.Now()
		var authDeadline time.Time
		repo := clerkCredentialRepo(func(ctx context.Context, _ string) (*validateplatformtoken.Credential, error) {
			var ok bool
			authDeadline, ok = ctx.Deadline()
			require.True(t, ok)
			require.False(t, authDeadline.Before(start.Add(sdk.DefaultTimeout)))
			require.False(t, authDeadline.After(time.Now().Add(sdk.DefaultTimeout)))
			return &validateplatformtoken.Credential{TokenID: uuid.New()}, nil
		})
		port := &clerkDeletionPort{bearer: "ksm_fixture", credentials: auth.NewPlatform(validateplatformtoken.NewHandler(repo, tokencache.New()))}
		require.NoError(t, port.execute(t.Context(), "delete-user", uuid.Nil, func(ctx context.Context, _ caller.PlatformCaller) error {
			deadline, ok := ctx.Deadline()
			require.True(t, ok)
			require.Equal(t, authDeadline, deadline)
			return nil
		}))
	})

	t.Run("earlier caller deadline and cancellation take precedence", func(t *testing.T) {
		parent, cancel := context.WithTimeout(t.Context(), 5*time.Second)
		defer cancel()
		want, _ := parent.Deadline()
		repo := clerkCredentialRepo(func(ctx context.Context, _ string) (*validateplatformtoken.Credential, error) {
			deadline, ok := ctx.Deadline()
			require.True(t, ok)
			require.Equal(t, want, deadline)
			return &validateplatformtoken.Credential{TokenID: uuid.New()}, nil
		})
		port := &clerkDeletionPort{bearer: "ksm_fixture", credentials: auth.NewPlatform(validateplatformtoken.NewHandler(repo, tokencache.New()))}
		err := port.execute(parent, "delete-user", uuid.Nil, func(ctx context.Context, _ caller.PlatformCaller) error {
			cancel()
			return ctx.Err()
		})
		require.ErrorIs(t, err, context.Canceled)
	})
}

func TestClerkDeletionPortPreservesAuthenticatedCallerAndNotFound(t *testing.T) {
	id := uuid.New()
	scopes := []string{scope.Delete(scope.Organizations)}
	repo := clerkCredentialRepo(func(_ context.Context, raw string) (*validateplatformtoken.Credential, error) {
		require.Equal(t, "ksm_fixture", raw)
		return &validateplatformtoken.Credential{TokenID: id, Scopes: scopes}, nil
	})
	port := &clerkDeletionPort{bearer: "ksm_fixture", credentials: auth.NewPlatform(validateplatformtoken.NewHandler(repo, tokencache.New()))}
	for _, result := range []error{nil, apierrors.NotFound("Target.NotFound", "absent"), errors.New("lookup failed")} {
		err := port.execute(t.Context(), "delete-organization", uuid.New(), func(_ context.Context, cl caller.PlatformCaller) error {
			require.Equal(t, id, cl.PlatformTokenID())
			require.Equal(t, scopes, cl.Scopes())
			return result
		})
		if apierrors.IsNotFound(result) {
			require.ErrorIs(t, err, common.ErrNoOp)
		} else {
			require.ErrorIs(t, err, result)
		}
	}
}
