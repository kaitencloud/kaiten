package demo

import (
	"context"
	"errors"
	"io"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type seedUsersFunc func(context.Context, uuid.UUID, uuid.UUID) ([]string, error)

func (f seedUsersFunc) Resolve(ctx context.Context, org, actor uuid.UUID) ([]string, error) {
	return f(ctx, org, actor)
}

type seedFlagsFunc func(context.Context, uuid.UUID, string) (bool, error)

func (f seedFlagsFunc) BooleanValue(ctx context.Context, org uuid.UUID, flag string) (bool, error) {
	return f(ctx, org, flag)
}

type seedStartFunc func(context.Context, SeedStartRequest) (SeedStartReceipt, error)

func (f seedStartFunc) ClaimSeed(ctx context.Context, req SeedStartRequest) (SeedStartReceipt, error) {
	return f(ctx, req)
}

func TestSeedStartConfirmsExactBoundClaimWithoutForwardingCredentials(t *testing.T) {
	for _, tc := range []struct {
		name, query, wire                   string
		actor                               func(*principal.Principal)
		receipt                             func(*SeedStartReceipt)
		claimErr, flagErr, grantErr         error
		noGrant, flagOff, excessiveLifetime bool
		status, grants, claims              int
	}{
		{name: "accepted exact claim", receipt: func(r *SeedStartReceipt) {
			r.Request.LatestEnd = r.Request.LatestEnd.In(time.FixedZone("fixture", 3600))
		}, wire: `{"status":"seeding"}`, status: 202, grants: 1, claims: 1},
		{name: "existing ownership", claimErr: ErrSeedAlreadyOwned, wire: "Demo.AlreadySeeded", status: 409, grants: 1, claims: 1},
		{name: "active fenced run", claimErr: ErrSeedAlreadyRunning, wire: "Demo.SeedAlreadyRunning", status: 409, grants: 1, claims: 1},
		{name: "ambiguous commit", claimErr: errors.New("private database detail"), wire: "Demo.SeedUnavailable", status: 503, grants: 1, claims: 1},
		{name: "claim reports another organization", receipt: func(r *SeedStartReceipt) { r.Request.Organization = uuid.New() }, status: 503, grants: 1, claims: 1},
		{name: "no claim generation", receipt: func(r *SeedStartReceipt) { r.Generation = uuid.Nil }, status: 503, grants: 1, claims: 1},
		{name: "claim would expire later than cap", receipt: func(r *SeedStartReceipt) { r.ValidUntil = r.Request.LatestEnd.Add(time.Minute) }, status: 503, grants: 1, claims: 1},
		{name: "caller demoted", noGrant: true, wire: "Demo.SeedNotAuthorized", status: 403, grants: 1},
		{name: "caller lookup unavailable", grantErr: errors.New("private database detail"), status: 503, grants: 1},
		{name: "actor revoked by starter", claimErr: ErrSeedDenied, wire: "Demo.SeedNotAuthorized", status: 403, grants: 1, claims: 1},
		{name: "machine cannot start seed", actor: func(p *principal.Principal) { p.OrganizationTokenID = uuid.New() }, status: 403},
		{name: "wrong tenant identity", actor: func(p *principal.Principal) { p.OrganizationID = uuid.New() }, status: 401},
		{name: "client cannot select org", query: "?tenant=other", wire: "Demo.UnexpectedInput", status: 400},
		{name: "not sandbox", flagOff: true, wire: "Demo.NotDemoInstance", status: 403, grants: 1},
		{name: "flag source outage", flagErr: errors.New("private flag detail"), status: 503, grants: 1},
		{name: "invalid continuation lifetime", excessiveLifetime: true, status: 503},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := &principal.Principal{Kind: principal.KindOrganization, OrganizationID: externalid.DeriveOrganizationID("org_fixture"),
				UserID: uuid.New(), Token: "private token", Scopes: []string{scope.WriteAll()},
				Provisioning: principal.Provisioning{Subject: "user_fixture", ExternalOrganizationID: "org_fixture"}}
			if tc.actor != nil {
				tc.actor(p)
			}
			app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
			group := app.Group("/api", func(c fiber.Ctx) error {
				c.SetContext(principal.ContextWithPrincipal(c.Context(), p))
				return c.Next()
			})
			grants, claims := 0, 0
			lifetime := 10 * time.Minute
			if tc.excessiveLifetime {
				lifetime = maxSeedClaimLifetime + time.Second
			}
			RegisterSeedStart(group, seedUsersFunc(func(_ context.Context, org, actor uuid.UUID) ([]string, error) {
				grants++
				require.Equal(t, p.OrganizationID, org)
				require.Equal(t, p.UserID, actor)
				if tc.noGrant {
					return []string{scope.Read(scope.Tokens)}, nil
				}
				return []string{scope.Write(scope.Tokens)}, tc.grantErr
			}), seedFlagsFunc(func(ctx context.Context, org uuid.UUID, flag string) (bool, error) {
				require.Equal(t, p.OrganizationID, org)
				require.Equal(t, demoFlag, flag)
				_, hasBearer := principal.FromContext(ctx)
				require.False(t, hasBearer)
				return !tc.flagOff, tc.flagErr
			}), seedStartFunc(func(ctx context.Context, req SeedStartRequest) (SeedStartReceipt, error) {
				claims++
				_, hasBearer := principal.FromContext(ctx)
				require.False(t, hasBearer)
				_, bounded := ctx.Deadline()
				require.True(t, bounded)
				require.Equal(t, p.UserID, req.Actor)
				require.Equal(t, p.OrganizationID, req.Organization)
				require.Equal(t, "org_fixture", req.ExternalOrg)
				receipt := SeedStartReceipt{Request: req, Attempt: uuid.New(), Generation: uuid.New(), ValidUntil: req.LatestEnd}
				if tc.receipt != nil {
					tc.receipt(&receipt)
				}
				return receipt, tc.claimErr
			}), lifetime)
			res, err := app.Test(httptest.NewRequest("POST", "/api/demo/seed"+tc.query, nil))
			require.NoError(t, err)
			defer res.Body.Close()
			body, err := io.ReadAll(res.Body)
			require.NoError(t, err)
			wire := strings.TrimSpace(string(body))
			require.Equal(t, tc.status, res.StatusCode, wire)
			require.Equal(t, tc.grants, grants)
			require.Equal(t, tc.claims, claims)
			require.Equal(t, "no-store", res.Header.Get("Cache-Control"))
			require.Contains(t, wire, tc.wire)
			require.NotContains(t, wire, "private")
		})
	}
}
