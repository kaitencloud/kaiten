package cloud

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/customers/createcustomer"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func TestLocalCoreOrganizationAuthorization(t *testing.T) {
	image := os.Getenv("KAITEN_TEST_LOCAL_CORE_POSTGRES_IMAGE")
	if image == "" {
		t.Skip("set KAITEN_TEST_LOCAL_CORE_POSTGRES_IMAGE to run the disposable PostgreSQL test")
	}
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	container, err := postgres.Run(ctx, image, postgres.BasicWaitStrategies())
	testcontainers.CleanupContainer(t, container)
	require.NoError(t, err)
	dsn, err := container.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)
	require.NoError(t, migrate.Up(dsn))
	pool, err := pgxpool.New(ctx, dsn)
	require.NoError(t, err)
	defer pool.Close()

	providerTokens := map[string]bool{}
	for _, org := range []string{"org_direct_core_a", "org_direct_core_b"} {
		value, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
			"sub": "user_direct_core", "kaiten_external_org_id": org, "email": "fixture@example.test",
		}).SignedString([]byte("synthetic-key"))
		require.NoError(t, err)
		providerTokens[value] = true
	}
	var app *kaiten.Kaiten
	var authPort *auth.OrganizationCredentials
	srv, err := server.New(ctx, server.Dependencies{
		DB: pool, UserProvider: &currentuser.ContextUserProvider{},
		BindEditionCore: func(core *kaiten.Kaiten, resolve func(auth.ProviderJWTVerifier) *auth.OrganizationCredentials) {
			app = core
			authPort = resolve(func(_ context.Context, raw string) error {
				if !providerTokens[raw] {
					return fmt.Errorf("not a synthetic provider token")
				}
				return nil
			})
		},
	}, config.Config{})
	require.NoError(t, err)
	defer srv.Close()

	// No listener starts: JIT, stored-grant resolution and both facades run in process.
	var tenantA, tenantB caller.OrganizationCaller
	for raw := range providerTokens {
		cl, grants, err := resolveOrganization(ctx, authPort, raw)
		require.NoError(t, err)
		switch grants.ExternalOrganizationID {
		case "org_direct_core_a":
			tenantA = cl
		case "org_direct_core_b":
			tenantB = cl
		}
	}
	customer, err := app.Customers().Create(ctx, tenantA, &createcustomer.Command{Name: "Local Core Fixture"})
	require.NoError(t, err)
	_, err = app.Customers().Get(ctx, tenantB, customer.Slug)
	require.Equal(t, http.StatusNotFound, apierrors.GetHTTPStatus(err))

	account, err := app.ServiceAccounts().Create(ctx, tenantA, "Local Core Reader", nil)
	require.NoError(t, err)
	token, err := app.ServiceAccounts().CreateToken(ctx, tenantA, account.Slug, "Local reader", new("local-reader"), []string{"read:customers"}, nil)
	require.NoError(t, err)
	machine, _, err := resolveOrganization(ctx, authPort, token.Value)
	require.NoError(t, err)
	require.Equal(t, account.ID, machine.UserID())
	require.Equal(t, tenantA.OrganizationID(), machine.OrganizationID())
	got, err := app.Customers().Get(ctx, machine, customer.Slug)
	require.NoError(t, err)
	require.Equal(t, customer.ID, got.ID)
	_, err = app.Customers().Create(ctx, machine, &createcustomer.Command{Name: "Must not be created"})
	require.Equal(t, http.StatusForbidden, apierrors.GetHTTPStatus(err))
	require.NoError(t, app.ServiceAccounts().DeleteToken(ctx, tenantA, account.Slug, token.Slug))
	_, _, err = resolveOrganization(ctx, authPort, token.Value)
	require.Error(t, err)
}
