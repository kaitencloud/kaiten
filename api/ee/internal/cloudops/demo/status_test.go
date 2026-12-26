package demo

import (
	"context"
	"errors"
	"io"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/rundb"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
)

type flagsFunc func(context.Context, uuid.UUID, string) (bool, error)

func (f flagsFunc) BooleanValue(ctx context.Context, org uuid.UUID, key string) (bool, error) {
	return f(ctx, org, key)
}

type runsFunc func(context.Context, string) (rundb.Run, bool, error)

func (f runsFunc) Latest(ctx context.Context, org string) (rundb.Run, bool, error) {
	return f(ctx, org)
}

func TestDemoStatusUsesResolvedOrganizationAndSharedWire(t *testing.T) {
	callerOrg := "org_demo_fixture"
	internalOrg := externalid.DeriveOrganizationID(callerOrg)
	identity := principal.Principal{
		Kind:           principal.KindOrganization,
		UserID:         uuid.New(),
		OrganizationID: internalOrg,
		Token:          "synthetic request bearer",
		Provisioning:   principal.Provisioning{ExternalOrganizationID: callerOrg, Subject: "fixture"},
	}
	const notDemo = `{"is_demo":false,"seeded":false,"seeding":false,"resettable":false}`
	for _, tc := range []struct {
		name                       string
		mutateIdentity             func(*principal.Principal)
		flag, flagFailed           bool
		cancelInFlag, cancelInRead bool
		storeFailed                bool
		notConfigured              bool
		wantHTTP                   int
		want                       string
		wantRead                   bool
	}{
		{name: "authorized", flag: true, wantHTTP: 200, want: `{"is_demo":true,"seeded":false,"seeding":false,"resettable":true,"failure":{"operation":"seed","reason":"conflict"}}`, wantRead: true},
		{name: "flag off", wantHTTP: 200, want: notDemo},
		{name: "missing dependencies", notConfigured: true, wantHTTP: 503},
		{name: "late flag result does not start a read", flag: true, cancelInFlag: true, wantHTTP: 503},
		{name: "late store result is not a success", flag: true, cancelInRead: true, wantHTTP: 503, wantRead: true},
		{name: "flag failure denies even with positive value", flag: true, flagFailed: true, wantHTTP: 200, want: notDemo},
		{name: "missing identity", mutateIdentity: func(p *principal.Principal) { p.Kind = principal.KindUnset }, wantHTTP: 401},
		{name: "Platform identity", mutateIdentity: func(p *principal.Principal) { p.Kind = principal.KindPlatform }, wantHTTP: 403},
		{name: "wrong organization", mutateIdentity: func(p *principal.Principal) { p.Provisioning.ExternalOrganizationID = "org_other" }, wantHTTP: 401},
		{name: "store failure", flag: true, storeFailed: true, wantHTTP: 500, wantRead: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parentCtx, cancel := context.WithCancel(t.Context())
			defer cancel()
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			tenant := app.Group("/api", func(c fiber.Ctx) error {
				p := identity
				if tc.mutateIdentity != nil {
					tc.mutateIdentity(&p)
				}
				if p.Kind != principal.KindUnset {
					c.SetContext(principal.ContextWithPrincipal(parentCtx, &p))
				}
				return c.Next()
			})
			didRead := false
			flags := flagsFunc(func(ctx context.Context, org uuid.UUID, key string) (bool, error) {
				require.Equal(t, internalOrg, org)
				require.Equal(t, "demo-sandbox", key)
				_, hasDeadline := ctx.Deadline()
				require.True(t, hasDeadline)
				_, hasPrincipal := principal.FromContext(ctx)
				require.False(t, hasPrincipal)
				if tc.cancelInFlag {
					cancel()
				}
				if tc.flagFailed {
					return tc.flag, errors.New("synthetic failed evaluation")
				}
				return tc.flag, nil
			})
			runs := runsFunc(func(ctx context.Context, org string) (rundb.Run, bool, error) {
				didRead = true
				require.Equal(t, callerOrg, org)
				_, hasPrincipal := principal.FromContext(ctx)
				require.False(t, hasPrincipal)
				if tc.cancelInRead {
					cancel()
				}
				if tc.storeFailed {
					return rundb.Run{}, false, errors.New("synthetic database outage")
				}
				return rundb.Run{
					Entities: &rundb.Entities{CustomerSlugs: []string{"stored-slug"}},
					Failure:  &rundb.Failure{Operation: rundb.OperationSeed, Reason: rundb.ReasonConflict},
				}, true, nil
			})
			if tc.notConfigured {
				RegisterStatus(tenant, nil, nil)
			} else {
				RegisterStatus(tenant, flags, runs)
			}
			request := httptest.NewRequest("GET", "/api/demo/status?organization=org_other", nil)
			request.Header.Set("X-Organization-ID", "org_other")
			response, err := app.Test(request)
			require.NoError(t, err)
			t.Cleanup(func() { _ = response.Body.Close() })
			require.Equal(t, tc.wantHTTP, response.StatusCode)
			require.Equal(t, tc.wantRead, didRead)
			require.Equal(t, "no-store", response.Header.Get("Cache-Control"))
			if tc.wantHTTP == 200 {
				body, err := io.ReadAll(response.Body)
				require.NoError(t, err)
				require.JSONEq(t, tc.want, string(body), "the state only, never what is stored")
			}
		})
	}
}
