package organization_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/attio"
	connectorsettings "github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
	connectorstripe "github.com/kaitencloud/kaiten/api/internal/modules/connectors/stripe"
	"github.com/kaitencloud/kaiten/api/internal/modules/organization/deleteorganization"
	"github.com/kaitencloud/kaiten/api/internal/modules/organization/getorganization"
	organizationdb "github.com/kaitencloud/kaiten/api/internal/modules/organization/infrastructure/db"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/scope"
	"github.com/kaitencloud/kaiten/api/tests"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

func TestDeleteOrganization(t *testing.T) {
	t.Run("WhenOrganizationExists_DeletesOrganizationAndMemberships", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

		orgID := createOrganization(t)
		userID := createUser(t)
		createMembership(t, orgID, userID)

		req := httptest.NewRequest("DELETE", "/api/platform/organizations/"+orgID.String(), nil)
		resp, err := testServer.PlatformApp.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)

		require.Equal(t, fiber.StatusNoContent, resp.StatusCode)

		repo := getorganization.NewQueryRepository(organizationdb.New(testServer.Dependencies.DB))
		_, err = repo.GetOrganization(t.Context(), orgID)
		require.Error(t, err, "deleted organization should no longer be gettable")

		require.Equal(t, 0, countRows(t, `SELECT count(*) FROM organization WHERE id = $1`, orgID),
			"the organization row itself must be gone, not flagged")
		// Every membership, including system:kaiten's -- which the protect
		// trigger refuses to let anything soft-delete. Deleting the organization
		// is the one permitted way for it to go, and it goes through the FK's
		// ON DELETE CASCADE rather than through an UPDATE, so the trigger never
		// fires. Zero here is what proves that path still works.
		require.Equal(t, 0, countRows(t, `SELECT count(*) FROM user_on_organization WHERE organization_id = $1`, orgID),
			"memberships must go with the organization")
		require.Equal(t, 1, countRows(t, `SELECT count(*) FROM "user" WHERE id = $1 AND deleted_at IS NULL`, userID),
			"the user is a global identity and survives the organization it belonged to")
	})

	// the defect was that these three tables have no deleted_at, so
	// under the old soft delete their rows stayed live and readable by
	// anything holding the organization id. The cascade is what makes the
	// organization the only thing that has to be checked.
	t.Run("WhenOrganizationIsDeleted_ItsCustomersLicensesAndFeatureFlagsDoNotSurvive", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

		orgID := createOrganization(t)
		authorID := createUser(t)
		createMembership(t, orgID, authorID)

		customerID := createCustomer(t, orgID, authorID)
		licenseID := createLicense(t, orgID)
		flagID := createFeatureFlag(t, orgID)

		// A neighbouring organization's rows of the same three kinds, to
		// prove the cascade is scoped to its own tenant.
		otherOrgID := createOrganization(t)
		otherCustomerID := createCustomer(t, otherOrgID, authorID)
		otherLicenseID := createLicense(t, otherOrgID)
		otherFlagID := createFeatureFlag(t, otherOrgID)

		req := httptest.NewRequest("DELETE", "/api/platform/organizations/"+orgID.String(), nil)
		resp, err := testServer.PlatformApp.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)

		require.Equal(t, fiber.StatusNoContent, resp.StatusCode)

		require.Equal(t, 0, countRows(t, `SELECT count(*) FROM customer WHERE id = $1`, customerID),
			"customer must not outlive its organization")
		require.Equal(t, 0, countRows(t, `SELECT count(*) FROM license WHERE id = $1`, licenseID),
			"license must not outlive its organization")
		require.Equal(t, 0, countRows(t, `SELECT count(*) FROM feature_flags WHERE id = $1`, flagID),
			"feature flag must not outlive its organization")

		require.Equal(t, 1, countRows(t, `SELECT count(*) FROM customer WHERE id = $1`, otherCustomerID))
		require.Equal(t, 1, countRows(t, `SELECT count(*) FROM license WHERE id = $1`, otherLicenseID))
		require.Equal(t, 1, countRows(t, `SELECT count(*) FROM feature_flags WHERE id = $1`, otherFlagID))
	})

	// The default test server has no platform flag source: AI is off for
	// every organization, and offboarding one must not depend on that.
	t.Run("WhenOrganizationHasAIRowsAndTheRolloutFlagIsOff_StillDeletes", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

		orgID := createOrganization(t)
		authorID := createUser(t)
		createMembership(t, orgID, authorID)
		// The whole AI graph: a pool, a model, a rule that references the model
		// with ON DELETE RESTRICT, and an open reservation. Everything cascades
		// from the organization, so the rule must go before or with its model.
		licenseID := createLicense(t, orgID)
		var entitlementID, modelID uuid.UUID
		require.NoError(t, testDb.DbPool.QueryRow(t.Context(), `
			INSERT INTO entitlement (organization_id, name, slug, type, aggregation_method)
			VALUES ($1, 'Offboarded credits', 'offboarded-credits', 'NUMBER_AI_CREDIT', 'SUM') RETURNING id
		`, orgID).Scan(&entitlementID))
		require.NoError(t, testDb.DbPool.QueryRow(t.Context(), `
			INSERT INTO model (organization_id, name, slug, vendor, modality, created_by_id, updated_by_id)
			VALUES ($1, 'Offboarded', 'offboarded-model', 'synthetic', 'TEXT', $2, $2) RETURNING id
		`, orgID, authorID).Scan(&modelID))
		_, err := testDb.DbPool.Exec(t.Context(), `
			INSERT INTO credit_conversion_rule (organization_id, license_id, entitlement_id, model_id, rate_per_output_token, created_by_id, updated_by_id)
			VALUES ($1, $2, $3, $4, 1, $5, $5)
		`, orgID, licenseID, entitlementID, modelID, authorID)
		require.NoError(t, err)
		_, err = testDb.DbPool.Exec(t.Context(), `
			INSERT INTO ai_inference (organization_id, instance_id, entitlement_id, transaction_id, status, reported_at, expires_at, model_ref, model_id, request_type, credits_reserved, request_hash)
			VALUES ($1, gen_random_uuid(), $2, 'left-open', 'RESERVED', now() AT TIME ZONE 'UTC', (now() AT TIME ZONE 'UTC') + interval '10 minutes', 'offboarded-model', $3, 'COMPLETION', 1, decode(repeat('00', 32), 'hex'))
		`, orgID, entitlementID, modelID)
		require.NoError(t, err)

		req := httptest.NewRequest("DELETE", "/api/platform/organizations/"+orgID.String(), nil)
		resp, err := testServer.PlatformApp.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)

		require.Equal(t, fiber.StatusNoContent, resp.StatusCode)
		require.Equal(t, 0, countRows(t, `SELECT count(*) FROM organization WHERE id = $1`, orgID))
		for _, table := range []string{"model", "credit_conversion_rule", "ai_inference", "entitlement"} {
			require.Equal(t, 0, countRows(t, `SELECT count(*) FROM `+table+` WHERE organization_id = $1`, orgID), table)
		}
	})

	// A combined entitlement is a row that names two others. The organization is
	// deleted row by row, and a source is stored before the combined entitlement
	// that sums it, so it is deleted first: a link that restricted the source's
	// delete would fail the whole offboarding.
	t.Run("WhenOrganizationHasACombinedEntitlement_StillDeletes", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

		orgID := createOrganization(t)
		insert := func(slug, usageSource string) uuid.UUID {
			var id uuid.UUID
			require.NoError(t, testDb.DbPool.QueryRow(t.Context(), `
				INSERT INTO entitlement (organization_id, name, slug, type, aggregation_method, usage_source)
				VALUES ($1, $2, $2, 'NUMBER', 'SUM', $3::entitlement_usage_source) RETURNING id
			`, orgID, slug, usageSource).Scan(&id))
			return id
		}
		first, second := insert("offboarded-first", "CALCULATED_USAGE"), insert("offboarded-second", "CALCULATED_USAGE")
		combined := insert("offboarded-combined", "COMBINED_USAGE")
		for _, source := range []uuid.UUID{first, second} {
			_, err := testDb.DbPool.Exec(t.Context(), `
				INSERT INTO entitlement_source (organization_id, combined_entitlement_id, source_entitlement_id) VALUES ($1, $2, $3)
			`, orgID, combined, source)
			require.NoError(t, err)
		}

		req := httptest.NewRequest("DELETE", "/api/platform/organizations/"+orgID.String(), nil)
		resp, err := testServer.PlatformApp.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)

		require.Equal(t, fiber.StatusNoContent, resp.StatusCode)
		for _, table := range []string{"entitlement_source", "entitlement"} {
			require.Equal(t, 0, countRows(t, `SELECT count(*) FROM `+table+` WHERE organization_id = $1`, orgID), table)
		}
	})

	// Vault is outside the cascade: the connectors' settings, which can hold
	// a provider's key, are deleted once the organization's rows are.
	t.Run("WhenOrganizationIsDeleted_ItsConnectorSecretsLeaveVault", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		file := fakeVault(t)
		connectors := []string{attio.Name, connectorstripe.Name}
		registerConnectors(t, connectors...)

		orgID, otherOrgID := createOrganization(t), createOrganization(t)
		store := connectorsettings.NewStore("kaiten/connectors")
		for _, org := range []uuid.UUID{orgID, otherOrgID} {
			for _, name := range connectors {
				require.NoError(t, store.Replace(t.Context(), org, name, map[string]any{"apiKey": "synthetic"}))
			}
		}

		req := httptest.NewRequest("DELETE", "/api/platform/organizations/"+orgID.String(), nil)
		resp, err := testServer.PlatformApp.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)

		require.Equal(t, fiber.StatusNoContent, resp.StatusCode)
		require.Empty(t, vaultPathsOf(t, file, orgID), "no connector settings outlive their organization")
		require.Len(t, vaultPathsOf(t, file, otherOrgID), len(connectors), "the neighbour's are kept")
	})

	// The rows are gone and committed before Vault is asked: Vault down
	// leaves the secrets, logged, and the deletion succeeds all the same.
	t.Run("WhenVaultIsDown_TheDeletionStillSucceeds", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		t.Setenv("VAULT_ADDR", "")
		t.Setenv("VAULT_FAKE_FILE_PATH", t.TempDir()) // a directory: every Vault call fails
		registerConnectors(t, attio.Name, connectorstripe.Name)
		orgID := createOrganization(t)

		req := httptest.NewRequest("DELETE", "/api/platform/organizations/"+orgID.String(), nil)
		resp, err := testServer.PlatformApp.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)

		require.Equal(t, fiber.StatusNoContent, resp.StatusCode)
		require.Equal(t, 0, countRows(t, `SELECT count(*) FROM organization WHERE id = $1`, orgID))
	})

	t.Run("WhenOrganizationDoesNotExist_Returns404", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

		req := httptest.NewRequest("DELETE", "/api/platform/organizations/00000000-0000-0000-0000-000000000099", nil)
		resp, err := testServer.PlatformApp.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)

		require.Equal(t, fiber.StatusNotFound, resp.StatusCode)
	})

	t.Run("WithoutDeleteScope_Returns403", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

		orgID := createOrganization(t)

		readOnlyServer := tests.NewTestServer(testDb, tests.TestServerOptions{
			PlatformCredential: true,
			Scopes:             []string{scope.Write(scope.Organizations)},
		})

		req := httptest.NewRequest("DELETE", "/api/platform/organizations/"+orgID.String(), nil)
		resp, err := readOnlyServer.PlatformApp.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)

		require.Equal(t, fiber.StatusForbidden, resp.StatusCode, "write:organizations must not imply delete:organizations")

		require.Equal(t, 1, countRows(t, `SELECT count(*) FROM organization WHERE id = $1`, orgID),
			"the refused organization must be untouched")
	})

	// IsGoneFromTheCoreAPI is the removal half of the move. Asserted with an
	// organization credential: it reaches the router, so a 404 means "no such
	// operation" rather than "your credential was refused first".
	t.Run("IsGoneFromTheCoreAPI", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

		orgID := createOrganization(t)

		req := httptest.NewRequest("DELETE", "/api/organizations/"+orgID.String(), nil)
		resp, err := coreServer.App.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)

		require.Equal(t, fiber.StatusNotFound, resp.StatusCode,
			"delete-organization is still reachable on the Core API")
		require.Equal(t, 1, countRows(t, `SELECT count(*) FROM organization WHERE id = $1`, orgID),
			"the Core API request deleted the organization anyway")
	})
}

// recordingSecrets is the connectors' side of the deletion, recording what
// it is asked to forget and on what context.
type recordingSecrets struct {
	mu        sync.Mutex
	forgotten []uuid.UUID
	deadlines []time.Duration // left on the context it was given
	live      []bool          // the context was not done when it was called
	err       error
}

func (r *recordingSecrets) Execute(ctx context.Context, organizationID uuid.UUID) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.forgotten = append(r.forgotten, organizationID)
	deadline, _ := ctx.Deadline()
	r.deadlines = append(r.deadlines, time.Until(deadline))
	r.live = append(r.live, ctx.Err() == nil)
	return r.err
}

// The use case asks for the secrets once its own transaction committed, on a
// context of its own; never inside a caller's transaction, whose commit is
// not its own; and never fails on them.
func TestDeleteOrganizationForgetsTheSecretsOnceCommitted(t *testing.T) {
	uof := uow.NewUnitOfWork(testDb.DbPool)

	t.Run("after its commit, bounded, and a failure does not fail it", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		secrets := &recordingSecrets{err: errors.New("vault: connection refused")}
		orgID := createOrganization(t)
		ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
		defer cancel()

		require.NoError(t, deleteorganization.NewUseCase(uof, secrets).Execute(ctx, orgID))

		require.Equal(t, []uuid.UUID{orgID}, secrets.forgotten)
		require.Equal(t, []bool{true}, secrets.live)
		require.LessOrEqual(t, secrets.deadlines[0], 15*time.Second, "its own bound, not the caller's minute")
		require.Equal(t, 0, countRows(t, `SELECT count(*) FROM organization WHERE id = $1`, orgID))
	})

	t.Run("inside a caller's transaction, the secrets are left", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		secrets := &recordingSecrets{}
		orgID := createOrganization(t)

		require.NoError(t, uof.Transact(t.Context(), func(ctx context.Context) error {
			return deleteorganization.NewUseCase(uof, secrets).Execute(ctx, orgID)
		}))

		require.Empty(t, secrets.forgotten)
		require.Equal(t, 0, countRows(t, `SELECT count(*) FROM organization WHERE id = $1`, orgID))
	})

	t.Run("an organization that does not exist asks nothing", func(t *testing.T) {
		secrets := &recordingSecrets{}

		err := deleteorganization.NewUseCase(uof, secrets).Execute(t.Context(), uuid.New())

		var apiErr *kaitenerrors.Error
		require.ErrorAs(t, err, &apiErr)
		require.Equal(t, "DeleteOrganization.NotFound", apiErr.Code)
		require.Empty(t, secrets.forgotten)
	})
}

// fakeVault points Vault at the development file store for the test.
func fakeVault(t *testing.T) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "vault.json")
	t.Setenv("VAULT_ADDR", "")
	t.Setenv("VAULT_FAKE_FILE_PATH", file)
	return file
}

// vaultPathsOf are the paths the fake Vault holds under the organization.
func vaultPathsOf(t *testing.T, file string, organizationID uuid.UUID) []string {
	t.Helper()
	raw, err := os.ReadFile(file)
	require.NoError(t, err)
	var store map[string]any
	require.NoError(t, json.Unmarshal(raw, &store))
	var paths []string
	for path := range store {
		if strings.Contains(path, "/"+organizationID.String()+"/") {
			paths = append(paths, path)
		}
	}
	return paths
}

// registerConnectors registers connectors as the server does at boot, which
// a database reset forgets.
func registerConnectors(t *testing.T, names ...string) {
	t.Helper()
	for _, name := range names {
		_, err := testDb.DbPool.Exec(t.Context(),
			`INSERT INTO connector (name, version, settings_schema) VALUES ($1, '1.0.0', '{}'::jsonb) ON CONFLICT (name) DO NOTHING`, name)
		require.NoError(t, err)
	}
}

func countRows(t *testing.T, query string, args ...any) int {
	t.Helper()
	var n int
	require.NoError(t, testDb.DbPool.QueryRow(t.Context(), query, args...).Scan(&n))
	return n
}

func createCustomer(t *testing.T, organizationID, authorID uuid.UUID) uuid.UUID {
	t.Helper()
	id := uuid.New()
	_, err := testDb.DbPool.Exec(t.Context(), `
		INSERT INTO customer (id, name, slug, created_by_id, updated_by_id, organization_id)
		VALUES ($1, 'Cascade Customer', $2, $3, $3, $4)
	`, id, "customer-"+id.String(), authorID, organizationID)
	require.NoError(t, err)
	return id
}

// createLicense inserts a license and the family it is version 1 of. Both rows
// are organization-scoped and both are expected to go when the organization
// does -- license.family_id cascades from license_family, which cascades from
// organization, so this also covers the two-table cascade introduced.
func createLicense(t *testing.T, organizationID uuid.UUID) uuid.UUID {
	t.Helper()
	id := uuid.New()
	familyID := uuid.New()
	_, err := testDb.DbPool.Exec(t.Context(), `
		INSERT INTO license_family (id, slug, organization_id)
		VALUES ($1, $2, $3)
	`, familyID, "family-"+familyID.String(), organizationID)
	require.NoError(t, err)

	_, err = testDb.DbPool.Exec(t.Context(), `
		INSERT INTO license (id, name, slug, description, type, lifecycle_state, organization_id, family_id)
		VALUES ($1, $2, $3, 'Cascade license', 'PAID', 'PUBLISHED', $4, $5)
	`, id, "License "+id.String(), "license-"+id.String(), organizationID, familyID)
	require.NoError(t, err)
	return id
}

func createFeatureFlag(t *testing.T, organizationID uuid.UUID) uuid.UUID {
	t.Helper()
	id := uuid.New()
	_, err := testDb.DbPool.Exec(t.Context(), `
		INSERT INTO feature_flags (id, type, variants, name, slug, enabled, event_name, organization_id, default_variant)
		VALUES ($1, 'boolean', '{}'::jsonb, 'Cascade Flag', $2, true, 'cascade.flag', $3, 'false'::jsonb)
	`, id, "flag-"+id.String(), organizationID)
	require.NoError(t, err)
	return id
}
