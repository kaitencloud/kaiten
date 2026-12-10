package demo

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
)

type flagsFunc func(context.Context, uuid.UUID, string) (bool, error)

func (f flagsFunc) BooleanValue(ctx context.Context, org uuid.UUID, key string) (bool, error) {
	return f(ctx, org, key)
}

type runsFunc func(context.Context, string) (bool, bool, error)

func (f runsFunc) Latest(ctx context.Context, org string) (bool, bool, error) { return f(ctx, org) }

func TestDemoStatusUsesResolvedOrganizationAndLegacyWire(t *testing.T) {
	callerOrg := "org_demo_fixture"
	internalOrg := externalid.DeriveOrganizationID(callerOrg)
	identity := principal.Principal{
		Kind:           principal.KindOrganization,
		UserID:         uuid.New(),
		OrganizationID: internalOrg,
		Token:          "synthetic request bearer",
		Provisioning:   principal.Provisioning{ExternalOrganizationID: callerOrg, Subject: "fixture"},
	}
	for _, tc := range []struct {
		name                       string
		mutateIdentity             func(*principal.Principal)
		flag, flagFailed           bool
		cancelInFlag, cancelInRead bool
		storeFailed                bool
		notConfigured              bool
		wantHTTP                   int
		want                       Status
		wantRead                   bool
	}{
		{name: "authorized", flag: true, wantHTTP: 200, want: Status{IsDemo: true, Seeded: true, Seeding: true}, wantRead: true},
		{name: "flag off", wantHTTP: 200},
		{name: "missing dependencies", notConfigured: true, wantHTTP: 503},
		{name: "late flag result does not start a read", flag: true, cancelInFlag: true, wantHTTP: 503},
		{name: "late store result is not a success", flag: true, cancelInRead: true, wantHTTP: 503, wantRead: true},
		{name: "flag failure denies even with positive value", flag: true, flagFailed: true, wantHTTP: 200},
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
			runs := runsFunc(func(ctx context.Context, org string) (bool, bool, error) {
				didRead = true
				require.Equal(t, callerOrg, org)
				_, hasPrincipal := principal.FromContext(ctx)
				require.False(t, hasPrincipal)
				if tc.cancelInRead {
					cancel()
				}
				if tc.storeFailed {
					return false, false, errors.New("synthetic database outage")
				}
				return true, true, nil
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
				var body map[string]bool
				require.NoError(t, json.NewDecoder(response.Body).Decode(&body))
				require.Equal(t, map[string]bool{"is_demo": tc.want.IsDemo, "seeded": tc.want.Seeded, "seeding": tc.want.Seeding}, body)
			}
		})
	}
}

type queryFunc func(context.Context, string, ...any) pgx.Row

func (f queryFunc) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	return f(ctx, sql, args...)
}

type rowFunc func(...any) error

func (f rowFunc) Scan(to ...any) error { return f(to...) }

func TestReadOnlyStoreKeepsLegacyEntitiesSemantics(t *testing.T) {
	for _, tc := range []struct {
		name, key, status, entities string
		seeded, seeding, wantError  bool
		missing                     bool
	}{
		{name: "no row", missing: true},
		{name: "reset succeeded", key: "org", status: "succeeded"},
		{name: "failed reset kept ownership", key: "org", status: "failed", entities: `{"CustomerSlugs":["a"],"FutureField":true}`, seeded: true},
		{name: "ongoing run", key: "org", status: "running", seeding: true},
		{name: "malformed legacy fields", key: "org", status: "succeeded", entities: `{"CustomerSlugs":false}`, wantError: true},
		{name: "incorrect stored key", key: "other", status: "succeeded", wantError: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			reader := NewRunReader(queryFunc(func(_ context.Context, sql string, args ...any) pgx.Row {
				require.True(t, sql == latestRun)
				require.Equal(t, []any{"org"}, args)
				return rowFunc(func(dest ...any) error {
					if tc.missing {
						return pgx.ErrNoRows
					}
					*dest[0].(*string), *dest[1].(*string), *dest[2].(*[]byte) = tc.key, tc.status, []byte(tc.entities)
					return nil
				})
			}))
			seeded, seeding, err := reader.Latest(t.Context(), "org")
			require.Equal(t, tc.wantError, err != nil)
			require.Equal(t, tc.seeded, seeded)
			require.Equal(t, tc.seeding, seeding)
		})
	}
}
