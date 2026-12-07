package licenses_test

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// TestLicenseEntitlementNotes_Interleavings covers the three races the
// version's lock is there for: a mark against a new grant of its cell, a mark
// against the version's publication, and two writes of notes on one version.
// Each pair of requests is queued behind the version's row lock, held by a
// transaction of the test, then released at once: both are in flight when
// the version frees, and the database lets them through one after the other.
// Each pair is run in both orders of arrival: the request that reaches the
// lock first goes through first (the database queues the waiters in order),
// so each order takes its own branch, and the final state is one the rules
// allow.
func TestLicenseEntitlementNotes_Interleavings(t *testing.T) {
	for _, order := range raceOrders {
		t.Run("AMarkAgainstANewGrantOfItsCell/"+order.name, func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			draft := newLicenseInState(t, "raced", schema.Draft)
			newBooleanEntitlement(t, "sso")

			answers := raceOnVersion(t, draft.ID, order.arrival,
				notesRequest(t, draft.Slug, []noteEntry{{EntitlementSlug: "sso", ToDecide: true}}),
				grantRequest(t, draft.Slug, "sso"),
			)

			mark, granted := answers[0], answers[1]
			require.Equal(t, fiber.StatusNoContent, granted.status, "the grant always goes through: %s", granted.body)
			var first int
			switch mark.status {
			case fiber.StatusOK: // the mark first, then the grant cleared it
				first = 0
			case fiber.StatusConflict: // the grant first, then the mark was refused
				first = 1
				require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementGranted", problemOf(t, mark).Code)
			default:
				t.Fatalf("the mark answered %d: %s", mark.status, mark.body)
			}
			requireFirstArrivedFirst(t, order.arrival, first, "the mark", "the grant")
			require.Equal(t, 1, countGrants(t, draft.ID))
			require.Zero(t, countMarks(t), "a cell is never both granted and to decide")
		})

		t.Run("AMarkAgainstThePublication/"+order.name, func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			draft := newLicenseInState(t, "raced", schema.Draft)
			newBooleanEntitlement(t, "sso")

			answers := raceOnVersion(t, draft.ID, order.arrival,
				notesRequest(t, draft.Slug, []noteEntry{{EntitlementSlug: "sso", ToDecide: true}}),
				httptest.NewRequest(http.MethodPost, "/api/licenses/"+draft.Slug+"/publish", nil),
			)

			mark, publication := answers[0], answers[1]
			var first int
			switch {
			case mark.status == fiber.StatusOK: // the mark first: it holds the publication
				first = 0
				require.Equal(t, fiber.StatusConflict, publication.status, "%s", publication.body)
				require.Equal(t, "PublishLicense.CellsToDecide", problemOf(t, publication).Code)
				require.Equal(t, schema.Draft, lifecycleStateOfLicense(t, draft.Slug))
				require.Equal(t, 1, countMarks(t))
			case publication.status == fiber.StatusOK: // the publication first: no mark on what is on sale
				first = 1
				require.Equal(t, fiber.StatusUnprocessableEntity, mark.status, "%s", mark.body)
				require.Equal(t, "UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly", problemOf(t, mark).Code)
				require.Equal(t, schema.Published, lifecycleStateOfLicense(t, draft.Slug))
				require.Zero(t, countMarks(t))
			default:
				t.Fatalf("neither went through: the mark answered %d (%s), the publication %d (%s)",
					mark.status, mark.body, publication.status, publication.body)
			}
			requireFirstArrivedFirst(t, order.arrival, first, "the mark", "the publication")
		})

		// Each write is whole: the version ends with the notes of one write or
		// of the other, never a mix. The two list their cells in opposite
		// orders, so without the version's lock they would also lock the
		// cells' rows in opposite orders.
		t.Run("TwoWritesOfNotes/"+order.name, func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			draft := newLicenseInState(t, "raced", schema.Draft)
			newBooleanEntitlement(t, "sso")
			newBooleanEntitlement(t, "audit-log")

			answers := raceOnVersion(t, draft.ID, order.arrival,
				notesRequest(t, draft.Slug, []noteEntry{
					{EntitlementSlug: "sso", Note: "first"}, {EntitlementSlug: "audit-log", Note: "first", ToDecide: true},
				}),
				notesRequest(t, draft.Slug, []noteEntry{
					{EntitlementSlug: "audit-log", Note: "second"}, {EntitlementSlug: "sso", Note: "second", ToDecide: true},
				}),
			)

			for i, want := range []string{"first", "second"} {
				require.Equal(t, fiber.StatusOK, answers[i].status, "%s", answers[i].body)
				var written []schema.LicenseEntitlementNote
				require.NoError(t, json.Unmarshal(answers[i].body, &written))
				require.Equal(t, []string{want, want}, noteTexts(written), "each write answers the notes it left")
			}
			final := noteTexts(getNotes[[]schema.LicenseEntitlementNote](t, draft.Slug, fiber.StatusOK))
			last := []string{"first", "second"}[order.arrival[1]]
			require.Equal(t, []string{last, last}, final, "the write that arrived last, whole")
		})
	}
}

// raceOrders are the two orders in which a pair of requests reaches the
// version's lock: the indexes of the requests, first to arrive first.
var raceOrders = []struct {
	name    string
	arrival []int
}{
	{"FirstArrivesFirst", []int{0, 1}},
	{"SecondArrivesFirst", []int{1, 0}},
}

// requireFirstArrivedFirst checks that the request which went through first,
// by the answers, is the one that reached the version's lock first: each
// order of arrival covers its own branch.
func requireFirstArrivedFirst(t *testing.T, arrival []int, first int, names ...string) {
	t.Helper()
	require.Equal(t, arrival[0], first, "%s arrived first, yet %s went first", names[arrival[0]], names[first])
	t.Logf("%s went first", names[first])
}

type raceAnswer struct {
	status int
	body   []byte
}

// raceOnVersion holds the version's row FOR NO KEY UPDATE from a transaction
// of its own (the lock a write of notes and a lifecycle transition take, and
// which a new grant's FOR SHARE waits for too), sends the requests in the order
// of arrival, each once the one before waits on that lock, and commits once
// they all wait. It answers each response in the order of the requests.
func raceOnVersion(t *testing.T, licenseID uuid.UUID, arrival []int, requests ...*http.Request) []raceAnswer {
	t.Helper()
	blocker, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = blocker.Rollback(t.Context()) }()
	_, err = blocker.Exec(t.Context(), `SELECT 1 FROM license WHERE id = $1 FOR NO KEY UPDATE`, licenseID)
	require.NoError(t, err)

	answers := make([]raceAnswer, len(requests))
	errs := make([]error, len(requests))
	var wg sync.WaitGroup
	for waiting, i := range arrival {
		req := requests[i]
		wg.Go(func() {
			resp, err := testServer.App.Test(req, fiber.TestConfig{})
			if err != nil {
				errs[i] = err
				return
			}
			defer func() { _ = resp.Body.Close() }()
			answers[i].status = resp.StatusCode
			answers[i].body, errs[i] = io.ReadAll(resp.Body)
		})
		waitUntilBlockedOnLocks(t, waiting+1)
	}

	require.NoError(t, blocker.Commit(t.Context()))
	wg.Wait()
	for _, err := range errs {
		require.NoError(t, err)
	}
	return answers
}

// waitUntilBlockedOnLocks waits until n backends wait on a lock.
func waitUntilBlockedOnLocks(t *testing.T, n int) {
	t.Helper()
	for range 250 {
		var blocked int
		require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
			`SELECT count(*)
			 FROM pg_stat_activity
			 WHERE datname = current_database()
			   AND wait_event_type = 'Lock'
			   AND state = 'active'`).Scan(&blocked))
		if blocked >= n {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("fewer than %d requests ever waited on the version's lock: they did not race", n)
}

func notesRequest(t *testing.T, licenseSlug string, entries []noteEntry) *http.Request {
	t.Helper()
	return commonfixture.NewJSONRequest(t, http.MethodPut, "/api/licenses/"+licenseSlug+"/entitlement-notes", map[string]any{"entries": entries})
}

func grantRequest(t *testing.T, licenseSlug, entitlementSlug string) *http.Request {
	t.Helper()
	return commonfixture.NewJSONRequest(t, http.MethodPost, "/api/licenses/"+licenseSlug+"/entitlements", schema.LicenseEntitlement{
		EntitlementSlug: entitlementSlug,
		Value:           map[string]any{"type": "boolean", "value": true},
	})
}

func problemOf(t *testing.T, answer raceAnswer) kaitenerrors.Problem {
	t.Helper()
	var problem kaitenerrors.Problem
	require.NoError(t, json.Unmarshal(answer.body, &problem), "%s", answer.body)
	return problem
}

// noteTexts is the text of each note, in the order the API lists them (by
// entitlement slug).
func noteTexts(notes []schema.LicenseEntitlementNote) []string {
	texts := make([]string, len(notes))
	for i, note := range notes {
		texts[i] = note.Note
	}
	return texts
}

func countGrants(t *testing.T, licenseID uuid.UUID) int {
	t.Helper()
	var n int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM license_entitlement WHERE license_id = $1`, licenseID).Scan(&n))
	return n
}

func countMarks(t *testing.T) int {
	t.Helper()
	var n int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM license_entitlement_note WHERE organization_id = $1 AND to_decide`,
		testDb.DefaultData.OrganizationID).Scan(&n))
	return n
}
