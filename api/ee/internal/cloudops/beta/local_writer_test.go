package beta

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/betamembership"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
)

type bindingFunc func(context.Context, betamembership.BindingQuery, betamembership.BindingKey) (betamembership.Binding, error)

func (f bindingFunc) LockBetaBinding(ctx context.Context, q betamembership.BindingQuery, key betamembership.BindingKey) (betamembership.Binding, error) {
	return f(ctx, q, key)
}

// lockFixtureBinding implements the posited ownership contract on a test-only
// table. It is intentionally not a production source, migration or backfill.
func lockFixtureBinding(ctx context.Context, q betamembership.BindingQuery, request betamembership.BindingKey) (betamembership.Binding, error) {
	var b betamembership.Binding
	err := q.QueryRow(ctx, `SELECT tenant, vendor, deployment, instance, customer FROM beta_test_binding
 WHERE tenant = $1 AND vendor = $2 AND deployment = $3 FOR SHARE`, request.TenantID, request.VendorOrg, request.DeploymentID).
		Scan(&b.Key.TenantID, &b.Key.VendorOrg, &b.Key.DeploymentID, &b.InstanceID, &b.CustomerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return betamembership.Binding{Key: request, Absent: true}, nil
	}
	return b, err
}

func TestBetaLocalPostgres(t *testing.T) {
	image := os.Getenv("KAITEN_TEST_BETA_POSTGRES_IMAGE")
	if image == "" {
		t.Skip("set KAITEN_TEST_BETA_POSTGRES_IMAGE to run the disposable PostgreSQL integration test")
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
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := pool.Exec(ctx, sql, args...)
		require.NoError(t, err, sql)
	}
	var (
		vendor, deployment, actor, customer, license, instance, decoy = uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
		externalOrg                                                   = "org_beta_fixture"
		tenant                                                        = externalid.DeriveOrganizationID(externalOrg)
		key                                                           = betamembership.BindingKey{TenantID: tenant, VendorOrg: vendor, DeploymentID: deployment}
	)
	exec(`CREATE TABLE beta_test_binding (tenant uuid, vendor uuid, deployment uuid, instance uuid NOT NULL,
 customer uuid NOT NULL, PRIMARY KEY (tenant, vendor, deployment))`)
	exec(`INSERT INTO organization (id, external_id, name) VALUES ($1, 'vendor-beta-test', 'Vendor'), ($2, $3, 'Tenant')`, vendor, tenant, externalOrg)
	exec(`INSERT INTO "user" (id, external_id, name) VALUES ($1, 'human-fixture', 'Admin')`, actor)
	exec(`INSERT INTO user_on_organization (organization_id, user_id) VALUES ($1, $2)`, tenant, actor)
	exec(`INSERT INTO user_organization_authorization (organization_id, user_id, roles) VALUES ($1, $2, '{administrator}')`, tenant, actor)
	exec(`INSERT INTO customer (id, name, slug, created_by_id, updated_by_id, organization_id) VALUES ($1, 'Customer', 'customer-test', $2, $2, $3)`, customer, actor, vendor)
	exec(`WITH family AS (INSERT INTO license_family (organization_id, slug) VALUES ($2, 'family-test') RETURNING id)
 INSERT INTO license (id, name, slug, description, type, organization_id, family_id, lifecycle_state)
 SELECT $1, 'Test', 'license-test', '', 'DEVELOPMENT', $2, id, 'PUBLISHED' FROM family`, license, vendor)
	const original = `{"betaOptIn":["unrelated","unrelated"],"betaOptOut":["example-beta","out-only","example-beta"],"betaAccess":["private-beta"],"custom":{"integer":9007199254740993}}`
	exec(`INSERT INTO instance (id, slug, name, description, customer_id, license_id, created_by_id, updated_by_id, organization_id, metadata)
 VALUES ($1, 'tracked-instance', 'Real', 'unchanged', $2, $3, $4, $4, $5, $6),
 ($7, $8, 'Decoy', '', $2, $3, $4, $4, $5, '{}')`, instance, customer, license, actor, vendor, original, decoy, tenant.String())
	exec(`INSERT INTO beta_test_binding VALUES ($1, $2, $3, $4, $5)`, tenant, vendor, deployment, instance, customer)
	for _, f := range []struct{ slug, stage string }{{"example-beta", "public_beta"}, {"next-beta", "open_beta"}, {"later-beta", "public_beta"}, {"private-beta", "private_beta"}, {"blocked-beta", "public_beta"}} {
		exec(`INSERT INTO feature_flags (type, variants, name, slug, metadata, enabled, event_name, organization_id, default_variant)
 VALUES ('boolean', '[]', $1, $1, jsonb_build_object('stage', $2::text), true, 'test', $3, '{}')`, f.slug, f.stage, vendor)
	}
	// A flag under the requesting tenant is not a flag in the vendor catalogue.
	exec(`INSERT INTO feature_flags (type, variants, name, slug, metadata, enabled, event_name, organization_id, default_variant)
 VALUES ('boolean', '[]', 'Foreign', 'foreign-beta', '{"stage":"public_beta"}', true, 'test', $1, '{}')`, tenant)
	for _, k := range []string{"betaOptIn", "betaOptOut"} {
		exec(`INSERT INTO metadata_field (organization_id, resource_type, key, label, json_schema, created_by_id, updated_by_id)
 VALUES ($1, 'INSTANCE', $2, $2, $3, $4, $4)`, vendor, k, `{"type":"array","items":{"enum":["example-beta","next-beta","later-beta","unrelated","out-only"]}}`, actor)
	}

	newWriter := func(authority bindingFunc) *betamembership.Writer {
		t.Helper()
		w, err := betamembership.New(pool, vendor, deployment, authority)
		require.NoError(t, err)
		return w
	}
	writer := newWriter(lockFixtureBinding)
	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	group := app.Group("/api", func(c fiber.Ctx) error {
		p := &principal.Principal{Kind: principal.KindOrganization, OrganizationID: tenant, UserID: actor, Scopes: []string{scope.WriteAll()},
			Provisioning: principal.Provisioning{ExternalOrganizationID: externalOrg, Subject: "human-fixture"}}
		c.SetContext(principal.ContextWithPrincipal(c.Context(), p))
		return c.Next()
	})
	// Keep the outer grant deliberately stale to prove the writer rechecks it.
	Register(group, userFunc(func(context.Context, uuid.UUID, uuid.UUID) ([]string, error) { return []string{scope.WriteAll()}, nil }), writer)
	request := func(slug string, enabled bool, status int) {
		t.Helper()
		body := fmt.Sprintf(`{"enabled":%t,"instanceSlug":%q}`, enabled, tenant.String())
		r := httptest.NewRequest(http.MethodPut, "/api/beta-features/"+slug, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		resp, err := app.Test(r)
		require.NoError(t, err)
		defer resp.Body.Close()
		require.Equal(t, status, resp.StatusCode, slug)
	}
	assertMetadata := func(id uuid.UUID, expected string) {
		t.Helper()
		var equal bool
		require.NoError(t, pool.QueryRow(ctx, `SELECT metadata = $2::jsonb FROM instance WHERE id = $1`, id, expected).Scan(&equal))
		require.True(t, equal, expected)
	}

	rowVersion := func() string {
		t.Helper()
		var version string
		require.NoError(t, pool.QueryRow(ctx, `SELECT xmin::text FROM instance WHERE id = $1`, instance).Scan(&version))
		return version
	}
	request("example-beta", true, 200)
	version := rowVersion()
	request("example-beta", true, 200)
	require.Equal(t, version, rowVersion(), "retry must not update the row")
	assertMetadata(instance, `{"betaOptIn":["unrelated","unrelated","example-beta"],"betaOptOut":["out-only"],"betaAccess":["private-beta"],"custom":{"integer":9007199254740993}}`)
	assertMetadata(decoy, `{}`)
	request("example-beta", false, 200)
	const optedOut = `{"betaOptIn":["unrelated","unrelated"],"betaOptOut":["out-only","example-beta"],"betaAccess":["private-beta"],"custom":{"integer":9007199254740993}}`
	for _, flag := range []string{"private-beta", "missing-beta", "foreign-beta"} {
		request(flag, true, 403)
	}
	exec(`UPDATE instance SET metadata = jsonb_set(metadata, '{betaOptOut}', '["out-only","example-beta","blocked-beta"]') WHERE id = $1`, instance)
	version = rowVersion()
	request("blocked-beta", true, 409)
	require.Equal(t, version, rowVersion(), "a failed move must not remove the old membership")
	exec(`UPDATE instance SET metadata = $2 WHERE id = $1`, instance, optedOut)
	exec(`UPDATE user_organization_authorization SET enabled = false WHERE organization_id = $1`, tenant)
	request("next-beta", true, 403)
	exec(`UPDATE user_organization_authorization SET enabled = true, roles = '{editor}' WHERE organization_id = $1`, tenant)
	request("next-beta", true, 403)
	exec(`UPDATE user_organization_authorization SET roles = '{administrator}' WHERE organization_id = $1`, tenant)
	assertMetadata(instance, optedOut)

	for _, invalid := range []betamembership.Binding{
		{}, {Key: key, InstanceID: instance}, {Key: key, InstanceID: instance, CustomerID: uuid.New()},
		{Key: key, InstanceID: uuid.New(), CustomerID: customer}, {Key: key, Absent: true, InstanceID: instance},
		{Key: betamembership.BindingKey{TenantID: tenant, VendorOrg: vendor, DeploymentID: uuid.New()}, InstanceID: instance, CustomerID: customer},
	} {
		invalidWriter := newWriter(func(context.Context, betamembership.BindingQuery, betamembership.BindingKey) (betamembership.Binding, error) {
			return invalid, nil
		})
		err := invalidWriter.SetBeta(ctx, tenant, actor, "next-beta", true)
		require.Error(t, err)
		require.NotErrorIs(t, err, betamembership.ErrNotProvisioned)
	}
	assertMetadata(instance, optedOut)
	exec(`DELETE FROM beta_test_binding WHERE tenant = $1`, tenant)
	request("next-beta", true, 404)
	assertMetadata(decoy, `{}`)
	exec(`INSERT INTO beta_test_binding VALUES ($1, $2, $3, $4, $5)`, tenant, vendor, deployment, instance, customer)

	locked, proceed := make(chan struct{}), make(chan struct{})
	release := sync.OnceFunc(func() { close(proceed) })
	defer release()
	paused := newWriter(func(ctx context.Context, q betamembership.BindingQuery, k betamembership.BindingKey) (betamembership.Binding, error) {
		b, err := lockFixtureBinding(ctx, q, k)
		close(locked)
		select {
		case <-proceed:
			return b, err
		case <-ctx.Done():
			return betamembership.Binding{}, ctx.Err()
		}
	})
	first := make(chan error, 1)
	go func() { first <- paused.SetBeta(ctx, tenant, actor, "next-beta", true) }()
	select {
	case <-locked:
	case err := <-first:
		t.Fatalf("writer exited before locking: %v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	for _, probe := range []struct {
		sql string
		id  uuid.UUID
	}{
		{`SELECT 1 FROM user_organization_authorization WHERE organization_id = $1 FOR UPDATE NOWAIT`, tenant},
		{`SELECT 1 FROM beta_test_binding WHERE tenant = $1 FOR UPDATE NOWAIT`, tenant},
		{`SELECT 1 FROM feature_flags WHERE organization_id = $1 AND slug = 'next-beta' FOR UPDATE NOWAIT`, vendor},
	} {
		_, err := pool.Exec(ctx, probe.sql, probe.id)
		var lockError *pgconn.PgError
		require.ErrorAs(t, err, &lockError)
		require.Equal(t, "55P03", lockError.Code)
	}
	second := make(chan error, 1)
	go func() { second <- writer.SetBeta(ctx, tenant, actor, "later-beta", true) }()
	release()
	require.NoError(t, <-first)
	require.NoError(t, <-second)
	var both bool
	require.NoError(t, pool.QueryRow(ctx, `SELECT (metadata->'betaOptIn') ?& ARRAY['next-beta','later-beta'] FROM instance WHERE id = $1`, instance).Scan(&both))
	require.True(t, both)
}
