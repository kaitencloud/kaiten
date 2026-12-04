package licenses_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/createentitlement"
	entitlementsschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/createlicense"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage/aitest"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/tests"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

type noteEntry = schema.LicenseEntitlementNoteEntry

// TestLicenseEntitlementNotes covers the notes beside a version's grants: the two
// operations, the rules of "to decide" the server keeps, what a grant and a
// publication do with them, the cascades, and the organization's isolation.
func TestLicenseEntitlementNotes(t *testing.T) {
	t.Run("PutWritesTheListedNotesAndGetReadsThem", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")
		newBooleanEntitlement(t, "audit-log")

		written := putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "Ask sales", ToDecide: false},
			{EntitlementSlug: "audit-log", Note: "", ToDecide: true},
		}, fiber.StatusOK)

		require.Len(t, written, 2)
		require.Equal(t, "audit-log", written[0].EntitlementSlug, "ordered by entitlement slug")
		require.True(t, written[0].ToDecide)
		require.Empty(t, written[0].Note)
		require.Equal(t, "sso", written[1].EntitlementSlug)
		require.Equal(t, "Ask sales", written[1].Note)
		require.False(t, written[1].ToDecide)
		require.Equal(t, testDb.DefaultData.UserID, written[1].CreatedBy.ID)
		require.Equal(t, testDb.DefaultData.UserID, written[1].UpdatedBy.ID)
		require.NotEmpty(t, written[1].UpdatedBy.Name)
		require.False(t, written[1].UpdatedAt.IsZero())

		require.Equal(t, written, getNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, fiber.StatusOK))
		requireNoNoteEvent(t)
	})

	t.Run("AnEmptyEntryRemovesItsNoteAndAnUnlistedOneIsUntouched", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")
		newBooleanEntitlement(t, "audit-log")
		before := putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "Ask sales"},
			{EntitlementSlug: "audit-log", Note: "Kept", ToDecide: true},
		}, fiber.StatusOK)

		after := putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "", ToDecide: false},
		}, fiber.StatusOK)

		require.Equal(t, []schema.LicenseEntitlementNote{before[0]}, after, "audit-log, not listed, keeps its note")
		require.Equal(t, 1, countNotes(t))
	})

	t.Run("AnEntrySentAgainUnchangedIsNotRewritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")
		entries := []noteEntry{{EntitlementSlug: "sso", Note: "Ask sales", ToDecide: true}}
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, entries, fiber.StatusOK)
		_, err := testServer.Dependencies.DB.Exec(t.Context(),
			`UPDATE license_entitlement_note SET updated_at = updated_at - interval '1 hour'`)
		require.NoError(t, err)
		first := getNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, fiber.StatusOK)

		again := putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, entries, fiber.StatusOK)

		require.Equal(t, first, again, "a save run again after a failure changes nothing it already wrote")
	})

	t.Run("ANoteTooLongIsRefused", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")

		putNotes[kaitenerrors.Problem](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: strings.Repeat("é", schema.EntitlementNoteMaxLength+1)},
		}, fiber.StatusUnprocessableEntity)
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: strings.Repeat("é", schema.EntitlementNoteMaxLength)},
		}, fiber.StatusOK)
	})

	t.Run("UnknownAndRepeatedEntitlementsAreRefusedAndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")

		unknown := putNotes[kaitenerrors.Problem](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "Written?"},
			{EntitlementSlug: "no-such-entitlement", Note: "x"},
		}, fiber.StatusNotFound)
		require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementNotFound", unknown.Code)

		repeated := putNotes[kaitenerrors.Problem](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "a"},
			{EntitlementSlug: "sso", Note: "b"},
		}, fiber.StatusUnprocessableEntity)
		require.Equal(t, "UpdateLicenseEntitlementNotes.DuplicateEntitlement", repeated.Code)

		missing := putNotes[kaitenerrors.Problem](t, "no-such-license", []noteEntry{}, fiber.StatusNotFound)
		require.Equal(t, "UpdateLicenseEntitlementNotes.LicenseNotFound", missing.Code)
		require.Equal(t, "GetLicenseEntitlementNotes.LicenseNotFound",
			getNotes[kaitenerrors.Problem](t, "no-such-license", fiber.StatusNotFound).Code)

		require.Zero(t, countNotes(t))
	})

	// To decide exists on a draft only; the text of a note does not.
	for _, state := range []schema.LifecycleState{schema.Published, schema.Archived} {
		t.Run("ToDecideIsRefusedOnA"+string(state)+"VersionAndItsTextIsNot", func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			version := newLicenseInState(t, "settled", state)
			newBooleanEntitlement(t, "sso")

			problem := putNotes[kaitenerrors.Problem](t, version.Slug, []noteEntry{
				{EntitlementSlug: "sso", Note: "Why not?", ToDecide: true},
			}, fiber.StatusUnprocessableEntity)
			require.Equal(t, "UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly", problem.Code)
			require.Zero(t, countNotes(t))

			written := putNotes[[]schema.LicenseEntitlementNote](t, version.Slug, []noteEntry{
				{EntitlementSlug: "sso", Note: "Kept for v3"},
			}, fiber.StatusOK)
			require.Len(t, written, 1)
			require.Equal(t, state, lifecycleStateOfLicense(t, version.Slug))
		})
	}

	t.Run("ToDecideIsRefusedOnAGrantedCellAndTheRefusalListsIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")
		newBooleanEntitlement(t, "audit-log")
		newLicenseEntitlementWithEnabled(t, draft.Slug, "sso", true)

		problem := putNotes[kaitenerrors.Problem](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "audit-log", Note: "Written?", ToDecide: true},
			{EntitlementSlug: "sso", ToDecide: true},
		}, fiber.StatusConflict)

		require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementGranted", problem.Code)
		require.Len(t, problem.Errors, 1)
		require.Equal(t, "sso", problem.Errors[0].Value)
		require.Equal(t, "body.entries[1].toDecide", problem.Errors[0].Location)
		require.Zero(t, countNotes(t), "one transaction: the other entry is not written either")

		// The text alone is allowed on a granted cell.
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{{EntitlementSlug: "sso", Note: "Granted, for now"}}, fiber.StatusOK)
	})

	t.Run("ANewGrantClearsTheMarkOfItsCellAndKeepsTheText", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")
		newBooleanEntitlement(t, "audit-log")
		newBooleanEntitlement(t, "exports")
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "Enterprise only?", ToDecide: true},
			{EntitlementSlug: "audit-log", ToDecide: true},
			{EntitlementSlug: "exports", ToDecide: true},
		}, fiber.StatusOK)

		grant(t, draft.Slug, "sso")
		grant(t, draft.Slug, "audit-log")

		notes := getNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, fiber.StatusOK)
		require.Len(t, notes, 2, "audit-log was only a mark, and goes")
		require.Equal(t, "exports", notes[0].EntitlementSlug)
		require.True(t, notes[0].ToDecide, "a cell nobody granted stays to decide")
		require.Equal(t, "sso", notes[1].EntitlementSlug)
		require.Equal(t, "Enterprise only?", notes[1].Note)
		require.False(t, notes[1].ToDecide)
	})

	t.Run("AVersionWithCellsToDecideIsNotPublished", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "undecided", schema.Draft)
		newBooleanEntitlement(t, "sso")
		newBooleanEntitlement(t, "audit-log")
		newBooleanEntitlement(t, "exports")
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", ToDecide: true},
			{EntitlementSlug: "audit-log", Note: "Ask legal", ToDecide: true},
			{EntitlementSlug: "exports", Note: "Only a note"},
		}, fiber.StatusOK)

		problem := transition[kaitenerrors.Problem](t, draft.Slug, "publish", fiber.StatusConflict)

		require.Equal(t, "PublishLicense.CellsToDecide", problem.Code)
		require.Len(t, problem.Errors, 2)
		require.Equal(t, "audit-log", problem.Errors[0].Value)
		require.Equal(t, "sso", problem.Errors[1].Value)
		require.Equal(t, schema.Draft, lifecycleStateOfLicense(t, draft.Slug))
		requireNoLicenseEvent(t)

		// Decided: one granted, the other unmarked. The notes' text stays.
		grant(t, draft.Slug, "sso")
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{{EntitlementSlug: "audit-log", Note: "Ask legal"}}, fiber.StatusOK)

		published := transition[schema.License](t, draft.Slug, "publish", fiber.StatusOK)
		require.Equal(t, schema.Published, published.LifecycleState)
		require.Len(t, getNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, fiber.StatusOK), 2)
	})

	t.Run("AMarkOnAnAICreditCellHoldsThePublicationAsAIWhileAIIsOff", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		off := testServer
		on := tests.NewTestServer(testDb, tests.TestServerOptions{PlatformFlags: aitest.Flags(true)})
		t.Cleanup(func() { testServer = off; require.NoError(t, on.Close()) })
		draft := newLicenseInState(t, "undecided", schema.Draft)
		_, err := testServer.Dependencies.DB.Exec(t.Context(),
			`INSERT INTO entitlement (organization_id, name, slug, type, aggregation_method) VALUES ($1, 'AI credits', 'ai-credits', 'NUMBER_AI_CREDIT', 'SUM')`,
			testDb.DefaultData.OrganizationID)
		require.NoError(t, err)
		testServer = on
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{{EntitlementSlug: "ai-credits", ToDecide: true}}, fiber.StatusOK)
		testServer = off

		// AI off: the mark is hidden from every read, so the publication is
		// refused as AI, the way an AI credit grant refuses it, and names no slug.
		require.Empty(t, getNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, fiber.StatusOK))
		problem := transition[kaitenerrors.Problem](t, draft.Slug, "publish", fiber.StatusForbidden)
		require.Equal(t, "AIUsage.Disabled", problem.Code)
		require.Empty(t, problem.Errors)
		require.Equal(t, schema.Draft, lifecycleStateOfLicense(t, draft.Slug))

		// AI on: the mark is seen, and holds the publication as any other.
		testServer = on
		held := transition[kaitenerrors.Problem](t, draft.Slug, "publish", fiber.StatusConflict)
		require.Equal(t, "PublishLicense.CellsToDecide", held.Code)
		require.Len(t, held.Errors, 1)
		require.Equal(t, "ai-credits", held.Errors[0].Value)
	})

	t.Run("DeletingTheVersionDeletesItsNotes", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "doomed", schema.Draft)
		newBooleanEntitlement(t, "sso")
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{{EntitlementSlug: "sso", Note: "x", ToDecide: true}}, fiber.StatusOK)

		require.Equal(t, fiber.StatusNoContent, send(t, http.MethodDelete, "/api/licenses/"+draft.Slug))

		require.Zero(t, countNotes(t))
	})

	t.Run("DeletingTheEntitlementDeletesItsNotes", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{{EntitlementSlug: "sso", Note: "x", ToDecide: true}}, fiber.StatusOK)

		require.Equal(t, fiber.StatusNoContent, send(t, http.MethodDelete, "/api/entitlements/sso"))

		require.Zero(t, countNotes(t))
		require.Empty(t, getNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, fiber.StatusOK))
	})

	t.Run("AnotherOrganizationsNotesAreOutOfReach", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		neighbour := newNeighbourOrganization(t)
		theirs, err := createlicense.NewCommandRepository(uow.NewUnitOfWork(testServer.Dependencies.DB)).CreateLicense(t.Context(), &createlicense.Command{
			Name: "Neighbour Draft", Slug: ptr.To("neighbour-draft"), Description: "Another organization's version",
			Type: schema.Paid, LifecycleState: schema.Draft,
		}, neighbour)
		require.NoError(t, err)
		theirEntitlement := newEntitlementIn(t, neighbour, "neighbour-sso")
		_, err = testServer.Dependencies.DB.Exec(t.Context(),
			`INSERT INTO license_entitlement_note (organization_id, license_id, entitlement_id, note, to_decide, created_by_id, updated_by_id)
			 VALUES ($1, $2, $3, 'Theirs', TRUE, $4, $4)`,
			neighbour, theirs.ID, theirEntitlement, testDb.DefaultData.UserID)
		require.NoError(t, err)
		ours := newLicenseInState(t, "ours", schema.Draft)

		require.Equal(t, "GetLicenseEntitlementNotes.LicenseNotFound",
			getNotes[kaitenerrors.Problem](t, theirs.Slug, fiber.StatusNotFound).Code)
		require.Equal(t, "UpdateLicenseEntitlementNotes.LicenseNotFound",
			putNotes[kaitenerrors.Problem](t, theirs.Slug, []noteEntry{{EntitlementSlug: "neighbour-sso"}}, fiber.StatusNotFound).Code)
		require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementNotFound",
			putNotes[kaitenerrors.Problem](t, ours.Slug, []noteEntry{{EntitlementSlug: "neighbour-sso", Note: "x"}}, fiber.StatusNotFound).Code)
		require.Empty(t, getNotes[[]schema.LicenseEntitlementNote](t, ours.Slug, fiber.StatusOK))

		// Their version's marks are theirs: they never hold our publication.
		transition[schema.License](t, ours.Slug, "publish", fiber.StatusOK)

		// The backstop: a note cannot join a version and an entitlement of two
		// organizations.
		_, err = testServer.Dependencies.DB.Exec(t.Context(),
			`INSERT INTO license_entitlement_note (organization_id, license_id, entitlement_id, note, created_by_id, updated_by_id)
			 VALUES ($1, $2, $3, 'Smuggled', $4, $4)`,
			testDb.DefaultData.OrganizationID, ours.ID, theirEntitlement, testDb.DefaultData.UserID)
		var pgErr *pgconn.PgError
		require.ErrorAs(t, err, &pgErr)
		require.Equal(t, "license_entitlement_note_entitlement_id_fkey", pgErr.ConstraintName)
	})

	t.Run("GraphQLReadsTheNotesOfEveryVersion", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		bare := newLicenseInState(t, "bare", schema.Draft)
		newBooleanEntitlement(t, "sso")
		putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{{EntitlementSlug: "sso", Note: "Ask sales", ToDecide: true}}, fiber.StatusOK)

		req := commonfixture.NewJSONRequest(t, http.MethodPost, "/api/graphql", map[string]any{
			"query": `{ licenses { items { slug entitlementNotes { entitlementSlug note toDecide updatedBy { id } updatedAt } } } }`,
		})
		resp, err := testServer.App.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer commonfixture.MustCloseBody(t, resp.Body)
		body := commonfixture.AssertJSONResponse[struct {
			Data struct {
				Licenses struct {
					Items []struct {
						Slug             string
						EntitlementNotes []struct {
							EntitlementSlug string
							Note            string
							ToDecide        bool
							UpdatedBy       struct{ ID uuid.UUID }
						}
					}
				}
			}
			Errors []any
		}](t, resp, fiber.StatusOK)
		require.Empty(t, body.Errors)

		bySlug := map[string]int{}
		for i, item := range body.Data.Licenses.Items {
			bySlug[item.Slug] = i
		}
		noted := body.Data.Licenses.Items[bySlug[draft.Slug]].EntitlementNotes
		require.Len(t, noted, 1)
		require.Equal(t, "sso", noted[0].EntitlementSlug)
		require.Equal(t, "Ask sales", noted[0].Note)
		require.True(t, noted[0].ToDecide)
		require.Equal(t, testDb.DefaultData.UserID, noted[0].UpdatedBy.ID)
		require.NotNil(t, body.Data.Licenses.Items[bySlug[bare.Slug]].EntitlementNotes)
		require.Empty(t, body.Data.Licenses.Items[bySlug[bare.Slug]].EntitlementNotes)
	})
}

func putNotes[T any](t *testing.T, slug string, entries []noteEntry, wantStatus int) T {
	t.Helper()
	req := commonfixture.NewJSONRequest(t, http.MethodPut, "/api/licenses/"+slug+"/entitlement-notes", map[string]any{"entries": entries})
	resp, err := testServer.App.Test(req, fiber.TestConfig{})
	require.NoError(t, err)
	defer commonfixture.MustCloseBody(t, resp.Body)
	return commonfixture.AssertJSONResponse[T](t, resp, wantStatus)
}

func getNotes[T any](t *testing.T, slug string, wantStatus int) T {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/licenses/"+slug+"/entitlement-notes", nil)
	resp, err := testServer.App.Test(req, fiber.TestConfig{})
	require.NoError(t, err)
	defer commonfixture.MustCloseBody(t, resp.Body)
	return commonfixture.AssertJSONResponse[T](t, resp, wantStatus)
}

// grant creates a BOOLEAN grant through the API, the path that clears a mark.
func grant(t *testing.T, licenseSlug, entitlementSlug string) {
	t.Helper()
	req := commonfixture.NewJSONRequest(t, http.MethodPost, "/api/licenses/"+licenseSlug+"/entitlements", schema.LicenseEntitlement{
		EntitlementSlug: entitlementSlug,
		Value:           map[string]any{"type": "boolean", "value": true},
	})
	resp, err := testServer.App.Test(req, fiber.TestConfig{})
	require.NoError(t, err)
	defer commonfixture.MustCloseBody(t, resp.Body)
	require.Equal(t, fiber.StatusNoContent, resp.StatusCode)
}

func send(t *testing.T, method, url string) int {
	t.Helper()
	resp, err := testServer.App.Test(httptest.NewRequest(method, url, nil), fiber.TestConfig{})
	require.NoError(t, err)
	defer commonfixture.MustCloseBody(t, resp.Body)
	return resp.StatusCode
}

func newBooleanEntitlement(t *testing.T, slug string) {
	t.Helper()
	newEntitlementIn(t, testDb.DefaultData.OrganizationID, slug)
}

func newEntitlementIn(t *testing.T, organizationID uuid.UUID, slug string) uuid.UUID {
	t.Helper()
	repo := createentitlement.NewCommandRepository(uow.NewUnitOfWork(testServer.Dependencies.DB))
	entitlement, err := repo.CreateEntitlement(t.Context(), createentitlement.CreateEntitlementInput{
		Name: "Entitlement " + slug, Slug: slug, Type: entitlementsschema.Boolean,
	}, organizationID)
	require.NoError(t, err)
	return entitlement.ID
}

func countNotes(t *testing.T) int {
	t.Helper()
	var n int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM license_entitlement_note WHERE organization_id = $1`,
		testDb.DefaultData.OrganizationID).Scan(&n))
	return n
}

// requireNoNoteEvent: a note grants nothing, so writing one records no event.
func requireNoNoteEvent(t *testing.T) {
	t.Helper()
	for _, event := range commonfixture.ListOutboxEvents(t, testServer.Dependencies.DB, testDb.DefaultData.OrganizationID) {
		require.NotContains(t, strings.ToLower(event.EventName), "note", "a note write records no event")
	}
	requireNoLicenseEvent(t)
}
