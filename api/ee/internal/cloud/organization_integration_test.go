package cloud

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/ee/internal/coreports/demoadapter"
	"github.com/kaitencloud/kaiten/api/ee/internal/coreports/onboardingadapter"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/seed"
	saasprincipal "github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/cdc"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/customers/createcustomer"
	flagschema "github.com/kaitencloud/kaiten/api/internal/modules/featureflags/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/createinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/updateinstance"
	"github.com/kaitencloud/kaiten/api/internal/platform/auth"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/debezium"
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
	poolConfig, err := pgxpool.ParseConfig(dsn)
	require.NoError(t, err)
	poolConfig.MaxConns = 2
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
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
	var tenantABearer string
	for raw := range providerTokens {
		cl, grants, err := resolveOrganization(ctx, authPort, raw)
		require.NoError(t, err)
		switch grants.ExternalOrganizationID {
		case "org_direct_core_a":
			tenantA, tenantABearer = cl, raw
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
	robot, err := (&organizationPort{credentials: authPort}).saasAuthorization(ctx, token.Value)
	require.NoError(t, err)
	require.Empty(t, robot.Email, "a service account is no person to give access to")
	require.NoError(t, app.ServiceAccounts().DeleteToken(ctx, tenantA, account.Slug, token.Slug))
	_, _, err = resolveOrganization(ctx, authPort, token.Value)
	require.Error(t, err)

	// Run the actual EE demo routines against the same database, still with no
	// HTTP listeners or Core URL, and check attribution to the minted identity.
	orgPort := organizationPort{credentials: authPort}
	person, err := orgPort.saasAuthorization(ctx, tenantABearer)
	require.NoError(t, err)
	require.Equal(t, "fixture@example.test", person.Email)
	demoCore := demoadapter.New(func() *kaiten.Kaiten { return app }, orgPort.caller)
	demoCtx := saasprincipal.ContextWithPrincipal(ctx, &saasprincipal.Principal{
		Token: tenantABearer, ExternalOrganizationID: "org_direct_core_a",
	})
	entities, err := seed.Seed(demoCtx, demoCore)
	require.NoError(t, err)
	require.NotEmpty(t, entities.CustomerSlugs)
	ops, err := app.ServiceAccounts().Get(ctx, tenantA, "ops-team")
	require.NoError(t, err)
	demoCustomer, err := app.Customers().Get(ctx, tenantA, entities.CustomerSlugs[0])
	require.NoError(t, err)
	require.Equal(t, ops.ID, demoCustomer.CreatedBy.ID)
	t.Run("vendor usage commits independently of the receipt", func(t *testing.T) {
		credential, err := app.ServiceAccounts().CreateToken(ctx, tenantA, account.Slug, "Vendor usage", new("vendor-usage"),
			[]string{"read:feature_flags", "write:instances"}, nil)
		require.NoError(t, err)
		port := controlPlanePort{core: func() *kaiten.Kaiten { return app }, authenticate: func(ctx context.Context, bearer string) (caller.OrganizationCaller, error) {
			require.False(t, uow.InTransaction(ctx), "authority must not inherit the receipt transaction")
			return orgPort.caller(ctx, bearer)
		}}
		t.Run("flag is evaluated with the mounted authority", func(t *testing.T) {
			flag, err := app.FeatureFlags().Create(ctx, tenantA, &flagschema.FeatureFlag{
				Name: "Vendor flag fixture", Slug: "vendor-flag-fixture", Type: "boolean", Enabled: true,
				EventName:      "vendor-flag-fixture.evaluated",
				Variants:       []flagschema.Variant{{Name: "on", Value: true}, {Name: "off", Value: false}},
				DefaultVariant: &flagschema.DefaultVariant{Type: flagschema.BasicType, Value: flagschema.BasicVariant("on")},
			})
			require.NoError(t, err)
			inputs := map[string]any{"targetingKey": tenantA.OrganizationID().String()}
			require.True(t, port.EvaluateFlag(ctx, credential.Value, flag.Slug, inputs))
			require.False(t, port.EvaluateFlag(ctx, token.Value, flag.Slug, inputs), "revoked credential must fail closed")
			require.False(t, port.EvaluateFlag(ctx, credential.Value, "missing-flag-fixture", inputs))
			require.False(t, port.EvaluateFlag(ctx, credential.Value, flag.Slug, nil), "invalid OFREP context must fail closed")
		})

		const instance, entitlement, key = "sakura-tokyo-prod", "monthly-orders", "webhook-delivery:debit:fixture"
		limit, err := port.UsageLimit(ctx, credential.Value, instance, entitlement)
		require.NoError(t, err)
		require.NotNil(t, limit)
		before, err := app.Instances().GetEntitlementUsage(ctx, tenantA, instance, entitlement)
		require.NoError(t, err)
		require.NotNil(t, before.Value.Number)
		simulatedRetry := errors.New("fixture asks to retry after the debit")
		err = uow.NewUnitOfWork(pool).Transact(ctx, func(receipt context.Context) error {
			require.True(t, uow.InTransaction(receipt))
			confirmed, err := port.ReportUsage(receipt, credential.Value, instance, entitlement, 1, key)
			require.NoError(t, err)
			require.Equal(t, key, confirmed)
			return simulatedRetry
		})
		require.ErrorIs(t, err, simulatedRetry)
		committed, err := app.Instances().GetEntitlementUsage(ctx, tenantA, instance, entitlement)
		require.NoError(t, err)
		require.Equal(t, before.Value.Number.Value+1, committed.Value.Number.Value, "receipt rollback must not undo metering")
		confirmed, err := port.ReportUsage(ctx, credential.Value, instance, entitlement, 1, key)
		require.NoError(t, err)
		require.Equal(t, key, confirmed)
		_, err = port.ReportUsage(ctx, credential.Value, instance, entitlement, 2, key)
		require.ErrorIs(t, err, sdk.ErrTransactionIDReused)
		_, err = port.ReportUsage(ctx, credential.Value, instance, entitlement, *limit*10, key+":other")
		require.ErrorIs(t, err, sdk.ErrThresholdExceeded)
		after, err := app.Instances().GetEntitlementUsage(ctx, tenantA, instance, entitlement)
		require.NoError(t, err)
		require.Equal(t, committed.Value.Number.Value, after.Value.Number.Value, "retry, conflict and limit refusal must not add another debit")

		t.Run("parallel callbacks keep a connection available for metering", func(t *testing.T) {
			const deliveries = 8
			allWaiting := make(chan struct{})
			var waiting atomic.Int32
			var running atomic.Int32
			handler := meteredTestConsumer{
				wants: func() {
					if waiting.Add(1) == deliveries {
						close(allWaiting)
					}
				},
				consume: func(ctx context.Context, event debezium.Event) error {
					defer running.Add(-1)
					if running.Add(1) != 1 || !uow.InTransaction(ctx) {
						return errors.New("metering must run with one in-flight receipt in a two-connection pool")
					}
					select {
					case <-allWaiting:
					case <-ctx.Done():
						return ctx.Err()
					}
					_, err := port.ReportUsage(ctx, credential.Value, instance, entitlement, 1, "webhook-delivery:debit:"+event.ID)
					return err
				},
			}
			dispatcher, err := cdc.NewDispatcher(uow.NewUnitOfWork(pool), limitVendorWebhookReceipts(handler, pool.Config().MaxConns))
			require.NoError(t, err)
			burst, cancel := context.WithTimeout(ctx, 5*time.Second)
			defer cancel()
			results := make(chan cdc.Decision, deliveries)
			for i := range deliveries {
				go func() {
					results <- dispatcher.Handle(burst, tenantA.OrganizationID(), debezium.Event{ID: fmt.Sprintf("parallel-meter-fixture-%d", i)})
				}()
			}
			for range deliveries {
				require.Equal(t, cdc.Success, <-results)
			}
			spent, err := app.Instances().GetEntitlementUsage(ctx, tenantA, instance, entitlement)
			require.NoError(t, err)
			require.Equal(t, after.Value.Number.Value+deliveries, spent.Value.Number.Value)
		})

		// What a fleet's demo licence rests on: moving an instance back and
		// forth hands out no fresh quota.
		t.Run("a change of licence keeps the counters", func(t *testing.T) {
			held, err := app.Instances().Get(ctx, tenantA, instance)
			require.NoError(t, err)
			starter, err := app.Licenses().Get(ctx, tenantA, "starter")
			require.NoError(t, err)
			spent, err := app.Instances().GetEntitlementUsage(ctx, tenantA, instance, entitlement)
			require.NoError(t, err)
			move := func(license uuid.UUID) *float64 {
				t.Helper()
				_, err := app.Instances().Update(ctx, tenantA, instance, &updateinstance.Command{
					Name: held.Name, Description: held.Description, CustomerID: held.CustomerID, LicenseID: license,
					DeploymentZoneID: held.DeploymentZoneID, Metadata: held.Metadata,
					StartLicenseDate: held.StartLicenseDate, EndLicenseDate: held.EndLicenseDate,
				})
				require.NoError(t, err)
				now, err := app.Instances().GetEntitlementUsage(ctx, tenantA, instance, entitlement)
				require.NoError(t, err)
				require.Equal(t, spent.Value.Number.Value, now.Value.Number.Value)
				require.NotNil(t, now.Limit)
				return &now.Limit.Number.Value
			}
			smaller := move(starter.ID)
			require.Less(t, *smaller, *limit)
			// Nor can a counter above the smaller limit come down there.
			require.Greater(t, spent.Value.Number.Value-1, *smaller)
			_, err = port.ReportUsage(ctx, credential.Value, instance, entitlement, -1, key+":decrement")
			require.ErrorIs(t, err, sdk.ErrThresholdExceeded)
			require.Equal(t, *limit, *move(held.LicenseID))
		})
	})
	t.Run("onboarding uses the mounted organization credential", func(t *testing.T) {
		tokenFile := filepath.Join(t.TempDir(), "credential")
		port := onboardingadapter.New(func() *kaiten.Kaiten { return app }, orgPort.caller, tokenFile)
		writeToken := func(raw string) {
			t.Helper()
			require.NoError(t, os.WriteFile(tokenFile, []byte(raw+"\n"), 0o600))
		}
		slug := entities.InstanceSlugs[0]
		_, err := port.GetInstance(demoCtx, slug)
		require.Equal(t, http.StatusServiceUnavailable, apierrors.GetHTTPStatus(err), "missing mount is not caller authority")
		writeToken("")
		_, err = port.GetInstance(demoCtx, slug)
		require.Equal(t, http.StatusServiceUnavailable, apierrors.GetHTTPStatus(err))
		writeToken(token.Value) // revoked above
		_, err = port.GetInstance(demoCtx, slug)
		require.Equal(t, http.StatusUnauthorized, apierrors.GetHTTPStatus(err))

		newReader := func(cl caller.OrganizationCaller) string {
			t.Helper()
			account, err := app.ServiceAccounts().Create(ctx, cl, "Onboarding reader", nil)
			require.NoError(t, err)
			credential, err := app.ServiceAccounts().CreateToken(ctx, cl, account.Slug, "Read instances", nil, []string{"read:instances"}, nil)
			require.NoError(t, err)
			return credential.Value
		}
		writeToken(newReader(tenantB))
		_, err = port.GetInstance(demoCtx, slug)
		require.Equal(t, http.StatusNotFound, apierrors.GetHTTPStatus(err), "inbound tenant A must not override the mounted tenant B")
		items, err := port.ListInstances(demoCtx)
		require.NoError(t, err)
		require.Empty(t, items)

		writeToken(newReader(tenantA))
		instance, err := port.GetInstance(demoCtx, slug)
		require.NoError(t, err)
		require.Equal(t, slug, *instance.Slug)
		_, err = port.ListCompletedCheckoutSessions(demoCtx)
		require.Equal(t, http.StatusForbidden, apierrors.GetHTTPStatus(err), "the instance reader cannot list billing data")
		err = port.DeleteInstance(demoCtx, slug)
		require.Equal(t, http.StatusForbidden, apierrors.GetHTTPStatus(err))

		writer, err := app.ServiceAccounts().CreateToken(ctx, tenantA, account.Slug, "Onboarding writer", nil,
			[]string{"write:instances", "write:customers", "read:deployment_zones"}, nil)
		require.NoError(t, err)
		writeToken(writer.Value)
		zone, err := port.GetDeploymentZone(demoCtx, entities.DeploymentZoneSlugs[0])
		require.NoError(t, err)
		require.NotEmpty(t, zone.Id)
		require.Error(t, port.CancelSubscription(demoCtx, slug), "the instance writer has no billing scope")
		_, err = port.GetCheckoutSession(demoCtx, uuid.NewString())
		require.Equal(t, http.StatusForbidden, apierrors.GetHTTPStatus(err))
		update := sdk.InstanceInput{
			Name: instance.Name, Description: instance.Description,
			CustomerID: instance.CustomerId, LicenseID: instance.LicenseId, DeploymentZoneID: instance.DeploymentZoneId,
			Metadata: *instance.Metadata, StartLicenseDate: instance.StartLicenseDate, EndLicenseDate: instance.EndLicenseDate,
			Slug: new("fixture-renamed-instance"),
		}
		require.NoError(t, port.UpdateInstance(demoCtx, slug, update))
		renamed, err := port.GetInstance(demoCtx, *update.Slug)
		require.NoError(t, err)
		require.Equal(t, *instance.Id, *renamed.Id)
		require.Equal(t, instance.DeploymentZoneId, renamed.DeploymentZoneId)
		update.Slug = &slug
		require.NoError(t, port.UpdateInstance(demoCtx, *renamed.Slug, update))

		// More rows than one SDK-compatible page. A refusal on a later
		// page must not return partial results to the rename workflow.
		for i := range 201 {
			_, err := app.Instances().Create(ctx, tenantA, &createinstance.Command{
				Name: "Page fixture", Slug: new(fmt.Sprintf("page-fixture-%d", i)),
				CustomerID: uuid.MustParse(instance.CustomerId), LicenseID: uuid.MustParse(instance.LicenseId),
				StartLicenseDate: instance.StartLicenseDate, EndLicenseDate: instance.EndLicenseDate,
			})
			require.NoError(t, err)
		}
		items, err = port.ListInstances(demoCtx)
		require.NoError(t, err)
		require.Len(t, items, len(entities.InstanceSlugs)+201)

		var seen []string
		rotating := onboardingadapter.New(func() *kaiten.Kaiten { return app }, func(ctx context.Context, raw string) (caller.OrganizationCaller, error) {
			seen = append(seen, raw)
			if len(seen) == 1 {
				writeToken(token.Value) // next page sees the revoked credential
			}
			return orgPort.caller(ctx, raw)
		}, tokenFile)
		items, err = rotating.ListInstances(demoCtx)
		require.Equal(t, http.StatusUnauthorized, apierrors.GetHTTPStatus(err))
		require.Empty(t, items)
		require.Equal(t, []string{writer.Value, token.Value}, seen)

		// Preserve the fixture's later seed-reset check: the additional
		// instances refer to the seeded customer and licence.
		for i := range 201 {
			require.NoError(t, app.Instances().Delete(ctx, tenantA, fmt.Sprintf("page-fixture-%d", i)))
		}
	})
	require.NoError(t, seed.Reset(demoCtx, demoCore, entities))
	_, err = app.Customers().Get(ctx, tenantA, entities.CustomerSlugs[0])
	require.Equal(t, http.StatusNotFound, apierrors.GetHTTPStatus(err))
	_, err = app.Customers().Get(ctx, tenantA, customer.Slug)
	require.NoError(t, err, "reset must leave other data untouched")

	// A seed cut short, then seeded over, against Core's own answers for what
	// is there and what is not.
	var kept seed.Entities
	keep := func(_ context.Context, latest seed.Entities) error { kept = latest; return nil }
	cut := demoCore
	cut.CreateInstance = func(context.Context, sdk.InstanceInput) error { return errors.New("the process stopped") }
	_, err = seed.Reseed(demoCtx, cut, seed.Entities{}, keep)
	require.ErrorContains(t, err, "the process stopped")
	require.NotEmpty(t, kept.CustomerSlugs)
	entities, err = seed.Reseed(demoCtx, demoCore, kept, keep)
	require.NoError(t, err)
	require.Equal(t, entities.InstanceSlugs, kept.InstanceSlugs)

	// Everything recorded is in Core's lists, the archived license version
	// included, and one deletion is enough to tell.
	missing, err := seed.AnyMissing(demoCtx, demoCore, entities)
	require.NoError(t, err)
	require.False(t, missing)
	require.NoError(t, app.FeatureFlags().Delete(ctx, tenantA, entities.FeatureFlagSlugs[0]))
	missing, err = seed.AnyMissing(demoCtx, demoCore, entities)
	require.NoError(t, err)
	require.True(t, missing)

	require.NoError(t, seed.Reset(demoCtx, demoCore, kept))
	_, err = app.Customers().Get(ctx, tenantA, customer.Slug)
	require.NoError(t, err, "nor does recovering a seed touch other data")
}

type meteredTestConsumer struct {
	wants   func()
	consume func(context.Context, debezium.Event) error
}

func (meteredTestConsumer) Name() string { return "webhook-delivery" }

func (c meteredTestConsumer) Wants(debezium.Event) bool {
	c.wants()
	return true
}

func (c meteredTestConsumer) Consume(ctx context.Context, event debezium.Event) error {
	return c.consume(ctx, event)
}
