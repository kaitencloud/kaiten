package licenses_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/customers/createcustomer"
	instancesschema "github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage/aitest"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/tests"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestLicenseEntitlementNotes_AICreditMarkWhileAIIsOff covers a draft whose
// only AI involvement is a cell of an AI credit entitlement marked to decide,
// while AI is off for the organization. The mark is hidden from every read, so
// it refuses the publication as AI; it is authoring metadata, so nothing else
// done with the draft (deleting it, an instance on it) depends on it.
func TestLicenseEntitlementNotes_AICreditMarkWhileAIIsOff(t *testing.T) {
	t.Run("ItHoldsThePublicationAsAI", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "undecided", schema.Draft)
		on := markAICreditToDecide(t, draft.Slug)

		// AI off: the mark is hidden from every read, so the publication is
		// refused as AI, the way an AI credit grant refuses it, and names no slug.
		require.Empty(t, getNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, fiber.StatusOK))
		problem := transition[kaitenerrors.Problem](t, draft.Slug, "publish", fiber.StatusForbidden)
		require.Equal(t, "AIUsage.Disabled", problem.Code)
		require.Empty(t, problem.Errors)
		require.Equal(t, schema.Draft, lifecycleStateOfLicense(t, draft.Slug))

		// AI on: the mark is seen, and holds the publication as any other.
		off := testServer
		testServer = on
		t.Cleanup(func() { testServer = off })
		held := transition[kaitenerrors.Problem](t, draft.Slug, "publish", fiber.StatusConflict)
		require.Equal(t, "PublishLicense.CellsToDecide", held.Code)
		require.Len(t, held.Errors, 1)
		require.Equal(t, "ai-credits", held.Errors[0].Value)
	})

	t.Run("ItNeverBlocksDeletingTheDraft", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "undecided", schema.Draft)
		markAICreditToDecide(t, draft.Slug)
		require.Equal(t, 1, countNotes(t))

		require.Equal(t, fiber.StatusNoContent, send(t, http.MethodDelete, "/api/licenses/"+draft.Slug))

		require.Zero(t, countNotes(t), "the draft's notes go with it")
	})

	t.Run("ItNeverBlocksAnInstanceOnTheDraft", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		marked := newLicenseInState(t, "undecided", schema.Draft)
		plain := newLicenseInState(t, "plain", schema.Draft)
		markAICreditToDecide(t, marked.Slug)
		customer, err := createcustomer.NewCommandRepository(uow.NewUnitOfWork(testServer.Dependencies.DB)).CreateCustomer(
			t.Context(), "Customer", "customer", nil, nil, testDb.DefaultData.OrganizationID, testDb.DefaultData.UserID)
		require.NoError(t, err)
		instance := instancesschema.Instance{
			Name: "On the draft", Description: "An instance on a draft marked to decide",
			CustomerID: customer.ID, LicenseID: marked.ID,
			StartLicenseDate: time.Now().UTC(), EndLicenseDate: time.Now().AddDate(1, 0, 0).UTC(),
		}

		created := createInstance(t, instance)
		require.Equal(t, marked.ID, created.LicenseID)

		instance.LicenseID = plain.ID
		require.Equal(t, fiber.StatusNoContent, updateInstance(t, created.Slug, instance), "moved off the draft")
		instance.LicenseID = marked.ID
		require.Equal(t, fiber.StatusNoContent, updateInstance(t, created.Slug, instance), "moved back onto it")
	})

	t.Run("AWriteNamingItIsRefusedAsAIAndWritesNothing", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "undecided", schema.Draft)
		newBooleanEntitlement(t, "sso")
		newAICreditEntitlement(t)

		for _, entry := range []noteEntry{
			{EntitlementSlug: "ai-credits", ToDecide: true},
			{EntitlementSlug: "ai-credits", Note: "Text alone"},
		} {
			problem := putNotes[kaitenerrors.Problem](t, draft.Slug, []noteEntry{
				{EntitlementSlug: "sso", Note: "Written?"}, entry,
			}, fiber.StatusForbidden)
			require.Equal(t, "AIUsage.Disabled", problem.Code)
			require.Empty(t, problem.Errors, "it names nothing the policy hides")
		}
		require.Zero(t, countNotes(t))
	})

	t.Run("AWriteAnswersWithoutTheAINotes", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "undecided", schema.Draft)
		newBooleanEntitlement(t, "sso")
		markAICreditToDecide(t, draft.Slug)

		written := putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "Ask sales"},
		}, fiber.StatusOK)

		require.Len(t, written, 1, "the AI credit note is not in the answer")
		require.Equal(t, "sso", written[0].EntitlementSlug)
		require.Equal(t, 2, countNotes(t), "and is still there")
	})

	t.Run("GraphQLReadsTheNotesWithoutTheAIOnes", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "undecided", schema.Draft)
		newBooleanEntitlement(t, "sso")
		on := markAICreditToDecide(t, draft.Slug)
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{{EntitlementSlug: "sso", Note: "Ask sales"}}, fiber.StatusOK)

		require.Equal(t, []string{"sso"}, graphQLNoteSlugs(t, testServer, draft.Slug), "AI off: the AI credit note is hidden")
		require.Equal(t, []string{"ai-credits", "sso"}, graphQLNoteSlugs(t, on, draft.Slug), "AI on: it is read")
	})
}

// graphQLNoteSlugs is the entitlement slugs of a version's notes, as the
// matrix reads them over GraphQL from server.
func graphQLNoteSlugs(t *testing.T, server *tests.TestServer, licenseSlug string) []string {
	t.Helper()
	req := commonfixture.NewJSONRequest(t, http.MethodPost, "/api/graphql", map[string]any{
		"query": `{ licenses { items { slug entitlementNotes { entitlementSlug } } } }`,
	})
	resp, err := server.App.Test(req, fiber.TestConfig{})
	require.NoError(t, err)
	defer commonfixture.MustCloseBody(t, resp.Body)
	body := commonfixture.AssertJSONResponse[struct {
		Data struct {
			Licenses struct {
				Items []struct {
					Slug             string
					EntitlementNotes []struct{ EntitlementSlug string }
				}
			}
		}
		Errors []any
	}](t, resp, fiber.StatusOK)
	require.Empty(t, body.Errors)
	for _, item := range body.Data.Licenses.Items {
		if item.Slug != licenseSlug {
			continue
		}
		slugs := make([]string, len(item.EntitlementNotes))
		for i, note := range item.EntitlementNotes {
			slugs[i] = note.EntitlementSlug
		}
		return slugs
	}
	t.Fatalf("license %s not in the GraphQL answer", licenseSlug)
	return nil
}

func newAICreditEntitlement(t *testing.T) {
	t.Helper()
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO entitlement (organization_id, name, slug, type, aggregation_method) VALUES ($1, 'AI credits', 'ai-credits', 'NUMBER_AI_CREDIT', 'SUM')`,
		testDb.DefaultData.OrganizationID)
	require.NoError(t, err)
}

// markAICreditToDecide creates an AI credit entitlement and marks its cell of
// the version to decide, through a server with AI on, the only one that can
// write the mark. It answers that server; testServer stays the one with AI off.
func markAICreditToDecide(t *testing.T, licenseSlug string) *tests.TestServer {
	t.Helper()
	newAICreditEntitlement(t)
	off := testServer
	on := tests.NewTestServer(testDb, tests.TestServerOptions{PlatformFlags: aitest.Flags(true)})
	t.Cleanup(func() { require.NoError(t, on.Close()) })
	testServer = on
	defer func() { testServer = off }()
	putNotes[[]schema.LicenseEntitlementNote](t, licenseSlug, []noteEntry{{EntitlementSlug: "ai-credits", ToDecide: true}}, fiber.StatusOK)
	return on
}

func createInstance(t *testing.T, body instancesschema.Instance) instancesschema.Instance {
	t.Helper()
	resp, err := testServer.App.Test(commonfixture.NewJSONRequest(t, http.MethodPost, "/api/instances", body), fiber.TestConfig{})
	require.NoError(t, err)
	defer commonfixture.MustCloseBody(t, resp.Body)
	return commonfixture.AssertJSONResponse[instancesschema.Instance](t, resp, fiber.StatusCreated)
}

func updateInstance(t *testing.T, slug string, body instancesschema.Instance) int {
	t.Helper()
	resp, err := testServer.App.Test(commonfixture.NewJSONRequest(t, http.MethodPut, "/api/instances/"+slug, body), fiber.TestConfig{})
	require.NoError(t, err)
	defer commonfixture.MustCloseBody(t, resp.Body)
	return resp.StatusCode
}
