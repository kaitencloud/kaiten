package account

import (
	"context"
	"errors"
	"io"
	"math"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/modules/users/resolveauthorization"
	"github.com/kaitencloud/kaiten/api/internal/modules/users/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

const requestBearer = "synthetic-bearer-marker"

var tenant = externalid.DeriveOrganizationID("org_synthetic_a")
var otherTenant = externalid.DeriveOrganizationID("org_synthetic_b")
var actor = externalid.DeriveUserID("user_synthetic_a")

func human() *principal.Principal {
	return &principal.Principal{
		Kind: principal.KindOrganization, OrganizationID: tenant, UserID: actor,
		Provisioning: principal.Provisioning{Subject: "user_synthetic_a", ExternalOrganizationID: "org_synthetic_a"},
		Scopes:       []string{scope.WriteAll()}, // Even stale or injected admin scopes are not trusted.
		Token:        requestBearer,
	}
}

type grantsFunc func(context.Context, uuid.UUID, uuid.UUID) ([]string, error)

func (f grantsFunc) ResolveGrants(ctx context.Context, org, user uuid.UUID) ([]string, error) {
	return f(ctx, org, user)
}

type flagFunc func(context.Context, uuid.UUID, string) (bool, error)

func (f flagFunc) BooleanValue(ctx context.Context, org uuid.UUID, flag string) (bool, error) {
	return f(ctx, org, flag)
}

type billingFunc func(context.Context, uuid.UUID) (BoundPlanUsage, error)

func (f billingFunc) ReadPlanUsage(ctx context.Context, org uuid.UUID) (BoundPlanUsage, error) {
	return f(ctx, org)
}

func testApp(p *principal.Principal, grants grantsFunc, flag flagFunc, billing billingFunc) *fiber.App {
	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	// Only the test mounts the candidate. Model the principal output of the
	// trusted Core chain; do not parse or pretend to verify a test gateway JWT.
	app.Get("/api"+ReadPath, func(c fiber.Ctx) error {
		if p != nil {
			c.SetContext(principal.ContextWithPrincipal(c.Context(), p))
		}
		return c.Next()
	}, NewReadPlanUsage(resolveauthorization.NewUseCase(grants), flag, billing))
	return app
}

func get(t *testing.T, app *fiber.App, suffix, body string, code int) string {
	t.Helper()
	req := httptest.NewRequest("GET", "/api"+ReadPath+suffix, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+requestBearer)
	req.Header.Set("X-Organization-Id", otherTenant.String()) // Never a target selector.
	res, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != code || res.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("status=%d cache=%q body=%s", res.StatusCode, res.Header.Get("Cache-Control"), raw)
	}
	return string(raw)
}

func adminGrants(t *testing.T) grantsFunc {
	return func(_ context.Context, org, user uuid.UUID) ([]string, error) {
		if org != tenant || user != actor {
			t.Errorf("wrong membership key: %s/%s", org, user)
		}
		return (schema.UserAuthorization{Enabled: true, Roles: []string{schema.RoleAdministrator}}).EffectiveScopes(), nil
	}
}

func TestReadRequiresCurrentHumanAdmin(t *testing.T) {
	machine, system, platform, mismatch := human(), human(), human(), human()
	machine.OrganizationTokenID = uuid.New() // A PAT and a service account use this same exchange branch.
	system.Provisioning.Subject = "system:synthetic"
	platform.Kind = principal.KindPlatform
	mismatch.OrganizationID = otherTenant
	for _, tt := range []struct {
		name          string
		p             *principal.Principal
		grants        []string
		resolveErr    error
		status, calls int
	}{
		{"no identity", nil, nil, nil, 401, 0},
		{"machine with wildcard", machine, []string{scope.WriteAll()}, nil, 403, 0},
		{"system identity", system, nil, nil, 403, 0},
		{"platform", platform, nil, nil, 403, 0},
		{"inconsistent tenant", mismatch, nil, nil, 401, 0},
		{"editor with stale wildcard", human(), []string{scope.Write(scope.Users)}, nil, 403, 1},
		{"no current membership", human(), nil, pgx.ErrNoRows, 403, 1},
		{"membership lookup failure", human(), nil, errors.New("private lookup error"), 503, 1},
	} {
		t.Run(tt.name, func(t *testing.T) {
			calls := 0
			f := func(_ context.Context, org, user uuid.UUID) ([]string, error) {
				calls++
				if org != tenant || user != actor {
					t.Errorf("wrong membership key: %s/%s", org, user)
				}
				return tt.grants, tt.resolveErr
			}
			app := testApp(tt.p, f, func(context.Context, uuid.UUID, string) (bool, error) {
				t.Error("denied request reached rollout")
				return true, nil
			}, func(context.Context, uuid.UUID) (BoundPlanUsage, error) {
				t.Error("denied request reached billing")
				return BoundPlanUsage{}, nil
			})
			if res := get(t, app, "", "", tt.status); strings.Contains(res, "private lookup error") || calls != tt.calls {
				t.Fatalf("body=%s calls=%d want=%d", res, calls, tt.calls)
			}
		})
	}
}

func flagOn(t *testing.T) flagFunc {
	return func(ctx context.Context, org uuid.UUID, flag string) (bool, error) {
		if _, ok := principal.FromContext(ctx); ok || org != tenant || flag != rolloutFlag {
			t.Error("rollout received ambient authority or the wrong scope")
		}
		return true, nil
	}
}

func testSnapshot() BoundPlanUsage {
	return BoundPlanUsage{
		TenantID: tenant, InstanceSlug: tenant.String(),
		InstanceID: uuid.New(), CustomerID: uuid.New(), LicenseSlug: "starter",
		// No subscription is not the same as no binding or a failed read.
		NumericUsage: []ObservedMetric{
			{Slug: "seats", Limit: new(float64(5)), Used: new(float64(0))},
			{Slug: "ai_credits", Limit: new(float64(-1))},
		},
	}
}

func TestReadProjectsOwnAccountAndRecoversWithoutReusingAuthority(t *testing.T) {
	grantReads, usageReads := 0, 0
	app := testApp(human(), func(ctx context.Context, org, user uuid.UUID) ([]string, error) {
		grantReads++
		if grantReads == 3 {
			return nil, nil // Demoted with the same principal/previous scopes.
		}
		return adminGrants(t)(ctx, org, user)
	}, flagOn(t), func(ctx context.Context, org uuid.UUID) (BoundPlanUsage, error) {
		usageReads++
		if _, ok := principal.FromContext(ctx); ok || org != tenant {
			t.Error("billing received the original bearer context or wrong tenant")
		}
		if _, ok := ctx.Deadline(); !ok {
			t.Error("billing has no deadline")
		}
		if usageReads == 1 {
			return testSnapshot(), errors.New("synthetic upstream secret")
		}
		return testSnapshot(), nil
	})
	if body := get(t, app, "", "", 503); !strings.Contains(body, "PlanUsage.Unavailable") || strings.Contains(body, "synthetic upstream secret") {
		t.Fatalf("unexpected unavailable response: %s", body)
	}
	const want = `{"licenseSlug":"starter","subscriptionStatus":null,"metrics":[{"slug":"seats","limit":5,"used":0},{"slug":"ai_credits","limit":null,"used":null}]}`
	if got := get(t, app, "", "", 200); got != want {
		t.Fatalf("projection: %s", got)
	}
	get(t, app, "", "", 403)
	if grantReads != 3 || usageReads != 2 {
		t.Fatalf("grant reads=%d, usage reads=%d", grantReads, usageReads)
	}
}

func TestReadRejectsSelectorsAndPreservesRollout(t *testing.T) {
	neverBill := billingFunc(func(context.Context, uuid.UUID) (BoundPlanUsage, error) {
		t.Error("billing ran without a valid, enabled request")
		return BoundPlanUsage{}, nil
	})
	app := testApp(human(), adminGrants(t), flagOn(t), neverBill)
	get(t, app, "?tenant="+otherTenant.String(), "", 400)
	get(t, app, "", `{"customer":"other"}`, 400)
	for _, tc := range []struct {
		status int
		err    error
	}{
		{403, nil}, {503, errors.New("flag timeout")},
	} {
		app := testApp(human(), adminGrants(t), func(context.Context, uuid.UUID, string) (bool, error) {
			return false, tc.err
		}, neverBill)
		get(t, app, "", "", tc.status)
	}
}

func TestReadDistinguishesAbsenceFromInconsistentBindingOrData(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*BoundPlanUsage)
		err    error
		status int
		code   string
	}{
		{"authoritative absence", nil, ErrNoBinding, 404, "PlanUsage.NoBinding"},
		{"underlying record gone", nil, pgx.ErrNoRows, 503, "PlanUsage.Unavailable"},
		{"another tenant's data", func(b *BoundPlanUsage) { b.TenantID = otherTenant }, nil, 503, "PlanUsage.Unavailable"},
		{"another tenant's slug", func(b *BoundPlanUsage) { b.InstanceSlug = otherTenant.String() }, nil, 503, "PlanUsage.Unavailable"},
		{"missing customer relation", func(b *BoundPlanUsage) { b.CustomerID = uuid.Nil }, nil, 503, "PlanUsage.Unavailable"},
		{"unknown quotas", func(b *BoundPlanUsage) { b.NumericUsage = nil }, nil, 503, "PlanUsage.Unavailable"},
		{"too many quotas", func(b *BoundPlanUsage) { b.NumericUsage = make([]ObservedMetric, maxMetrics+1) }, nil, 503, "PlanUsage.Unavailable"},
		{"duplicate quota", func(b *BoundPlanUsage) { b.NumericUsage = append(b.NumericUsage, b.NumericUsage[0]) }, nil, 503, "PlanUsage.Unavailable"},
		{"invalid usage", func(b *BoundPlanUsage) { b.NumericUsage[0].Used = new(math.Inf(1)) }, nil, 503, "PlanUsage.Unavailable"},
		{"unredactable label", func(b *BoundPlanUsage) { b.LicenseSlug = "private@example.invalid" }, nil, 503, "PlanUsage.Unavailable"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := testApp(human(), adminGrants(t), flagOn(t), func(context.Context, uuid.UUID) (BoundPlanUsage, error) {
				b := testSnapshot()
				if tc.change != nil {
					tc.change(&b)
				}
				return b, tc.err
			})
			body := get(t, app, "", "", tc.status)
			if !strings.Contains(body, tc.code) || strings.Contains(body, otherTenant.String()) || strings.Contains(body, "private@") || strings.Contains(body, "starter") {
				t.Fatalf("unredacted or incorrect error: %s", body)
			}
		})
	}
}
