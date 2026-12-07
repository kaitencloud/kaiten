package licenses_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/updatelicenseentitlementnotes"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestLicenseEntitlementNotes_Input covers what a write of notes does with
// what it is sent: the text it stores, the entries it refuses and the size of
// body it reads.
func TestLicenseEntitlementNotes_Input(t *testing.T) {
	t.Run("ANoteIsStoredTrimmedAndWhiteSpaceOnlyRemovesIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")
		newBooleanEntitlement(t, "audit-log")

		written := putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "  Ask sales \n"},
			{EntitlementSlug: "audit-log", Note: " \t ", ToDecide: true},
		}, fiber.StatusOK)

		require.Len(t, written, 2)
		require.Equal(t, "audit-log", written[0].EntitlementSlug)
		require.Empty(t, written[0].Note, "a mark with a note of white space only is a mark alone")
		require.True(t, written[0].ToDecide)
		require.Equal(t, "Ask sales", written[1].Note)

		after := putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "   "},
		}, fiber.StatusOK)

		require.Len(t, after, 1, "white space only, and not to decide, removes the note")
		require.Equal(t, "audit-log", after[0].EntitlementSlug)
	})

	t.Run("ANoteWithANulCharacterIsRefusedAndNothingIsWritten", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")
		newBooleanEntitlement(t, "audit-log")

		problem := putNotes[kaitenerrors.Problem](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "Written?"},
			{EntitlementSlug: "audit-log", Note: "before\x00after"},
		}, fiber.StatusUnprocessableEntity)

		require.Equal(t, "UpdateLicenseEntitlementNotes.NulCharacterInNote", problem.Code)
		require.Len(t, problem.Errors, 1)
		require.Equal(t, "body.entries[1].note", problem.Errors[0].Location)
		require.Equal(t, "audit-log", problem.Errors[0].Value)
		require.Zero(t, countNotes(t))
	})

	t.Run("EveryUnknownEntitlementIsListedInOneRefusal", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")

		problem := putNotes[kaitenerrors.Problem](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "no-such-entitlement", Note: "x"},
			{EntitlementSlug: "sso", Note: "Written?"},
			{EntitlementSlug: "nor-this-one"},
			// A NUL names no entitlement: refused as unknown, not a 500.
			{EntitlementSlug: "sso\x00", Note: "x"},
		}, fiber.StatusNotFound)

		require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementNotFound", problem.Code)
		require.Len(t, problem.Errors, 3)
		for i, want := range []struct{ location, slug string }{
			{"body.entries[0].entitlementSlug", "no-such-entitlement"},
			{"body.entries[2].entitlementSlug", "nor-this-one"},
			{"body.entries[3].entitlementSlug", "sso\x00"},
		} {
			require.Equal(t, want.location, problem.Errors[i].Location)
			require.Equal(t, want.slug, problem.Errors[i].Value)
		}
		require.Zero(t, countNotes(t))
	})

	// A combined entitlement is never granted: its cell has nothing to decide,
	// and a note's text on it is allowed.
	t.Run("AMarkOnACombinedEntitlementIsRefusedAndItsTextIsNot", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		newBooleanEntitlement(t, "sso")
		_, err := testServer.Dependencies.DB.Exec(t.Context(),
			`INSERT INTO entitlement (organization_id, name, slug, type, aggregation_method, usage_source)
			 VALUES ($1, 'Capacity', 'capacity', 'NUMBER', 'SUM', 'COMBINED_USAGE')`,
			testDb.DefaultData.OrganizationID)
		require.NoError(t, err)

		problem := putNotes[kaitenerrors.Problem](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "sso", Note: "Written?", ToDecide: true},
			{EntitlementSlug: "capacity", Note: "Sum of seats", ToDecide: true},
		}, fiber.StatusUnprocessableEntity)

		require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementIsCombined", problem.Code)
		require.Len(t, problem.Errors, 1)
		require.Equal(t, "body.entries[1].toDecide", problem.Errors[0].Location)
		require.Equal(t, "capacity", problem.Errors[0].Value)
		require.Zero(t, countNotes(t), "one transaction: the other entry is not written either")

		written := putNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, []noteEntry{
			{EntitlementSlug: "capacity", Note: "Sum of seats"},
		}, fiber.StatusOK)
		require.Len(t, written, 1)
		require.Equal(t, "capacity", written[0].EntitlementSlug)
		require.False(t, written[0].ToDecide)
	})

	// The contract allows updatelicenseentitlementnotes.MaxEntries entries,
	// each a slug of 100 characters and a note of 500, however they are
	// encoded: the server reads the heaviest such body (every character but
	// a slug's unique prefix escaped as a surrogate pair, about 3.6 MB) and
	// answers about its entries, not 413. One entry more is refused by the
	// contract.
	t.Run("TheLargestBodyTheContractAllowsIsRead", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		draft := newLicenseInState(t, "noted", schema.Draft)
		const escaped = `\ud83d\ude00` // one character, as a surrogate pair
		note := strings.Repeat(escaped, schema.EntitlementNoteMaxLength)
		slugTail := strings.Repeat(escaped, 100-3) // a slug's maxLength, less its prefix
		entries := make([]string, updatelicenseentitlementnotes.MaxEntries)
		for i := range entries {
			entries[i] = fmt.Sprintf(`{"entitlementSlug":"%03d%s","note":"%s","toDecide":false}`, i, slugTail, note)
		}
		body := json.RawMessage(`{"entries":[` + strings.Join(entries, ",") + `]}`)
		require.Greater(t, len(body), 3_600_000)

		problem := putRaw[kaitenerrors.Problem](t, draft.Slug, body, fiber.StatusNotFound)
		require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementNotFound", problem.Code)
		require.Len(t, problem.Errors, updatelicenseentitlementnotes.MaxEntries)

		tooMany := make([]noteEntry, updatelicenseentitlementnotes.MaxEntries+1)
		for i := range tooMany {
			tooMany[i] = noteEntry{EntitlementSlug: fmt.Sprintf("unknown-%03d", i)}
		}
		putNotes[kaitenerrors.Problem](t, draft.Slug, tooMany, fiber.StatusUnprocessableEntity)
	})
}

func putRaw[T any](t *testing.T, slug string, body json.RawMessage, wantStatus int) T {
	t.Helper()
	req := commonfixture.NewJSONRequest(t, http.MethodPut, "/api/licenses/"+slug+"/entitlement-notes", body)
	resp, err := testServer.App.Test(req, fiber.TestConfig{})
	require.NoError(t, err)
	defer commonfixture.MustCloseBody(t, resp.Body)
	return commonfixture.AssertJSONResponse[T](t, resp, wantStatus)
}
