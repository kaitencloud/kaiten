package features_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/require"

	kaitenevents "github.com/kaitencloud/kaiten/api/internal/infrastructure/events"
	outboxdb "github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	releaseschema "github.com/kaitencloud/kaiten/api/internal/modules/releases/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/tests"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

var (
	testDb     *tests.TestDatabase
	testServer *tests.TestServer
)

func TestMain(m *testing.M) {
	var err error
	testDb, err = tests.NewTestDatabase()
	if err != nil {
		panic("failed to setup test database: " + err.Error())
	}
	testServer = tests.NewTestServer(testDb)

	code := m.Run()
	testDb.TearDown()
	os.Exit(code)
}

// callOn sends a JSON request to server's Core app, under /api, and closes
// the answer's body when the test ends.
func callOn(t *testing.T, server *tests.TestServer, method, path string, body any) *http.Response {
	t.Helper()
	response, err := server.App.Test(commonfixture.NewJSONRequest(t, method, "/api"+path, body), fiber.TestConfig{})
	require.NoError(t, err)
	t.Cleanup(func() { commonfixture.MustCloseBody(t, response.Body) })
	return response
}

func call(t *testing.T, method, path string, body any) *http.Response {
	t.Helper()
	return callOn(t, testServer, method, path, body)
}

// requireProblem checks that a request was refused with status and code, and
// returns the problem.
func requireProblem(t *testing.T, response *http.Response, status int, code string) apierrors.Problem {
	t.Helper()
	problem := commonfixture.AssertJSONResponse[apierrors.Problem](t, response, status)
	require.Equal(t, code, problem.Code, problem.Detail)
	return problem
}

// answer reads a JSON answer with status as it was sent, for the assertions
// on its shape: a member absent, null or an empty array.
func answer(t *testing.T, response *http.Response, status int) json.RawMessage {
	t.Helper()
	return commonfixture.AssertJSONResponse[json.RawMessage](t, response, status)
}

// members decodes a JSON object without a schema.
func members(t *testing.T, raw []byte) map[string]any {
	t.Helper()
	var object map[string]any
	require.NoError(t, json.Unmarshal(raw, &object))
	return object
}

func decode[T any](t *testing.T, raw []byte) T {
	t.Helper()
	var value T
	require.NoError(t, json.Unmarshal(raw, &value))
	return value
}

// minimal is the smallest body a create accepts: a slug and a name. A map,
// so that every other member is absent rather than null.
func minimal(slug string) map[string]any {
	return map[string]any{"slug": slug, "name": "Feature " + slug}
}

// with returns body with the given members added or replaced.
func with(body map[string]any, more map[string]any) map[string]any {
	merged := make(map[string]any, len(body)+len(more))
	for key, value := range body {
		merged[key] = value
	}
	for key, value := range more {
		merged[key] = value
	}
	return merged
}

func target(stage schema.Stage, period string) map[string]any {
	return map[string]any{"stage": stage, "period": period}
}

func newFeatureOn(t *testing.T, server *tests.TestServer, body any) schema.Feature {
	t.Helper()
	return commonfixture.AssertJSONResponse[schema.Feature](t, callOn(t, server, http.MethodPost, "/features", body), http.StatusCreated)
}

// newFeature declares a Feature through the API and returns it as created.
func newFeature(t *testing.T, body any) schema.Feature {
	t.Helper()
	return newFeatureOn(t, testServer, body)
}

func getFeature(t *testing.T, slug string) schema.Feature {
	t.Helper()
	return commonfixture.AssertJSONResponse[schema.Feature](t, call(t, http.MethodGet, "/features/"+slug, nil), http.StatusOK)
}

// putFeature replaces a Feature with body and returns it as answered.
func putFeature(t *testing.T, slug string, body any) schema.Feature {
	t.Helper()
	return commonfixture.AssertJSONResponse[schema.Feature](t, call(t, http.MethodPut, "/features/"+slug, body), http.StatusOK)
}

// moveTo changes a Feature's stage and returns the answer.
func moveTo(t *testing.T, slug string, change schema.FeatureStageChange) schema.FeatureStageChangeResult {
	t.Helper()
	return commonfixture.AssertJSONResponse[schema.FeatureStageChangeResult](t,
		call(t, http.MethodPost, "/features/"+slug+"/change-stage", change), http.StatusOK)
}

func listFeatures(t *testing.T, query string) pagination.Page[*schema.Feature] {
	t.Helper()
	return commonfixture.AssertJSONResponse[pagination.Page[*schema.Feature]](t, call(t, http.MethodGet, "/features"+query, nil), http.StatusOK)
}

// slugs are the slugs of a page's Features, in the page's order.
func slugs(page pagination.Page[*schema.Feature]) []string {
	out := make([]string, 0, len(page.Items))
	for _, feature := range page.Items {
		out = append(out, feature.Slug)
	}
	return out
}

func historyPage(t *testing.T, slug, query string) pagination.Page[*schema.FeatureHistoryEntry] {
	t.Helper()
	return commonfixture.AssertJSONResponse[pagination.Page[*schema.FeatureHistoryEntry]](t,
		call(t, http.MethodGet, "/features/"+slug+"/history"+query, nil), http.StatusOK)
}

// history is a Feature's whole history, newest first. No test records more
// entries than a page of the maximum size holds.
func history(t *testing.T, slug string) []*schema.FeatureHistoryEntry {
	t.Helper()
	page := historyPage(t, slug, "?limit=200")
	require.False(t, page.HasMore)
	return page.Items
}

// latest is the newest entry of a Feature's history.
func latest(t *testing.T, slug string) *schema.FeatureHistoryEntry {
	t.Helper()
	entries := history(t, slug)
	require.NotEmpty(t, entries)
	return entries[0]
}

func newReleaseOn(t *testing.T, server *tests.TestServer, slug, version string) releaseschema.Release {
	t.Helper()
	return commonfixture.AssertJSONResponse[releaseschema.Release](t,
		callOn(t, server, http.MethodPost, "/releases", map[string]any{"slug": slug, "version": version}), http.StatusCreated)
}

// newRelease creates a Release of the default organization.
func newRelease(t *testing.T, slug, version string) releaseschema.Release {
	t.Helper()
	return newReleaseOn(t, testServer, slug, version)
}

// outboxMark is the set of outbox events recorded up to a point, so that a
// test can read what one write added.
type outboxMark map[uuid.UUID]bool

func markOutbox(t *testing.T) outboxMark {
	t.Helper()
	mark := outboxMark{}
	for _, event := range commonfixture.ListOutboxEvents(t, testServer.Dependencies.DB, testDb.DefaultData.OrganizationID) {
		mark[event.ID] = true
	}
	return mark
}

// featureEventsSince is every Feature event of the default organization
// recorded since mark. The events of one write share its instant, so their
// order is not asserted: they are sorted by name.
func featureEventsSince(t *testing.T, mark outboxMark) []outboxdb.OutboxEvent {
	t.Helper()
	var added []outboxdb.OutboxEvent
	for _, event := range commonfixture.ListOutboxEvents(t, testServer.Dependencies.DB, testDb.DefaultData.OrganizationID) {
		if !mark[event.ID] && strings.HasPrefix(event.EventName, "FEATURE_") {
			added = append(added, event)
		}
	}
	slices.SortFunc(added, func(a, b outboxdb.OutboxEvent) int { return strings.Compare(a.EventName, b.EventName) })
	return added
}

// requireEvents checks that events are exactly the given ones, by name and
// type, whatever their order.
func requireEvents(t *testing.T, events []outboxdb.OutboxEvent, want ...kaitenevents.Metadata) {
	t.Helper()
	got := make([]string, 0, len(events))
	for _, event := range events {
		got = append(got, event.EventName+" "+event.EventType)
	}
	expected := make([]string, 0, len(want))
	for _, event := range want {
		expected = append(expected, event.Name+" "+event.Type)
	}
	require.ElementsMatch(t, expected, got)
}

// eventNamed is the one event of events with the given name.
func eventNamed(t *testing.T, events []outboxdb.OutboxEvent, want kaitenevents.Metadata) outboxdb.OutboxEvent {
	t.Helper()
	var found []outboxdb.OutboxEvent
	for _, event := range events {
		if event.EventName == want.Name {
			found = append(found, event)
		}
	}
	require.Len(t, found, 1, "events named %s", want.Name)
	return found[0]
}

// requireNoFeatureEventSince checks that nothing a test did since mark was
// announced.
func requireNoFeatureEventSince(t *testing.T, mark outboxMark) {
	t.Helper()
	require.Empty(t, featureEventsSince(t, mark))
}

// requireSameInstant compares two instants of the API, which carry
// milliseconds.
func requireSameInstant(t *testing.T, want, got time.Time, msgAndArgs ...any) {
	t.Helper()
	require.True(t, want.Equal(got), append([]any{"want %s, got %s", want, got}, msgAndArgs...)...)
}

// featureRow is the stored row of a Feature, as JSON, for the assertions that
// a refused or idle write changed nothing at all.
func featureRow(t *testing.T, organizationID uuid.UUID, slug string) string {
	t.Helper()
	return commonfixture.RowSnapshot(t, testServer.Dependencies.DB,
		`SELECT to_jsonb(f) FROM feature f WHERE f.organization_id = $1 AND f.slug = $2`, organizationID, slug)
}

// historyRows counts the stored history entries of a Feature, whatever the
// API can still read of it.
func historyRows(t *testing.T, featureID uuid.UUID) int {
	t.Helper()
	var count int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM feature_history WHERE feature_id = $1`, featureID).Scan(&count))
	return count
}

// requireRefusedBy checks that the database refused a statement on the
// named constraint.
func requireRefusedBy(t *testing.T, err error, constraint string) {
	t.Helper()
	var pgErr *pgconn.PgError
	require.ErrorAs(t, err, &pgErr, "the database accepted what %s refuses", constraint)
	require.Equal(t, constraint, pgErr.ConstraintName, "refused, but by %s: %s", pgErr.Code, pgErr.Message)
}

// newNeighbourOrganization creates a second organization, with the default
// user as a member so that the membership joins of the writes are not what
// refuses, and a server that acts in it.
func newNeighbourOrganization(t *testing.T) (uuid.UUID, *tests.TestServer) {
	t.Helper()
	organizationID := uuid.New()
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO organization (id, external_id, name) VALUES ($1, $2, 'Neighbour Organization')`,
		organizationID, "organization-external-"+organizationID.String())
	require.NoError(t, err)
	_, err = testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO user_on_organization (organization_id, user_id) VALUES ($1, $2)`,
		organizationID, testDb.DefaultData.UserID)
	require.NoError(t, err)

	server := tests.NewTestServer(testDb, tests.TestServerOptions{OrganizationID: &organizationID})
	t.Cleanup(func() { require.NoError(t, server.Close()) })
	return organizationID, server
}

// sent is an answer read off the test's goroutine, which require cannot
// stop: the test asserts on it once the request is back.
type sent struct {
	status int
	body   []byte
	err    error
}

// send is call for a request issued from another goroutine.
func send(server *tests.TestServer, method, path string, payload []byte) sent {
	request := httptest.NewRequest(method, "/api"+path, bytes.NewReader(payload))
	if payload != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := server.App.Test(request, fiber.TestConfig{})
	if err != nil {
		return sent{err: err}
	}
	defer func() { _ = response.Body.Close() }()
	body, err := io.ReadAll(response.Body)
	return sent{status: response.StatusCode, body: body, err: err}
}

func mustJSON(t *testing.T, value any) []byte {
	t.Helper()
	raw, err := json.Marshal(value)
	require.NoError(t, err)
	return raw
}
