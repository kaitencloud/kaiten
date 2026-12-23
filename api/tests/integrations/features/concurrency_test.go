package features_test

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// TestConcurrentChangesOfStage_RecordAnUnbrokenChain races eight changes of
// stage on one Feature. Each takes the Feature's lock before it reads the
// stage it moves from and the clock it is dated by. Whatever order they get
// the lock in, each entry moves from the stage the one before it entered and
// is dated no earlier, and the Feature ends at the last entry's stage, dated
// by it. A change that finds the Feature already at its stage is refused.
func TestConcurrentChangesOfStage_RecordAnUnbrokenChain(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("contended"))
	mark := markOutbox(t)

	stages := []schema.Stage{schema.Alpha, schema.Beta, schema.GA, schema.Deprecated, schema.Archived, schema.Alpha, schema.Beta, schema.GA}
	answers := make([]sent, len(stages))
	var racers sync.WaitGroup
	for i, stage := range stages {
		payload := mustJSON(t, schema.FeatureStageChange{Stage: stage})
		racers.Go(func() { answers[i] = send(testServer, http.MethodPost, "/features/contended/change-stage", payload) })
	}
	racers.Wait()

	moved := 0
	for i, answer := range answers {
		require.NoError(t, answer.err)
		switch answer.status {
		case http.StatusOK:
			moved++
		case http.StatusConflict:
			require.Equal(t, "ChangeFeatureStage.AlreadyInStage", decode[apierrors.Problem](t, answer.body).Code)
		default:
			t.Fatalf("change %d answered %d: %s", i, answer.status, answer.body)
		}
	}
	require.Positive(t, moved)

	entries := history(t, "contended")
	require.Len(t, entries, moved+1)
	slices.Reverse(entries)
	require.Nil(t, entries[0].Stage.From)
	for i := range len(entries) - 1 {
		previous, entry := entries[i], entries[i+1]
		require.NotNil(t, entry.Stage.From, "entry %d", i+1)
		require.Equal(t, previous.Stage.To, *entry.Stage.From, "entry %d moves from the stage the one before it entered", i+1)
		require.NotEqual(t, previous.Stage.To, entry.Stage.To)
		require.False(t, entry.OccurredAt.Before(previous.OccurredAt), "entry %d is dated before the one before it", i+1)
	}
	last := entries[len(entries)-1]
	feature := getFeature(t, "contended")
	require.Equal(t, last.Stage.To, feature.Stage)
	requireSameInstant(t, last.OccurredAt, feature.StageSince)
	added := featureEventsSince(t, mark)
	require.Len(t, added, moved, "one event per move")
	for _, event := range added {
		require.Equal(t, events.FeatureStageChanged.Name, event.EventName)
	}
}

// TestConcurrentCreatesOfOneSlug_OneWins races six creates for one slug.
// The unique key settles it: one Feature is created, every other create is
// told the slug is taken, and nothing is written twice.
func TestConcurrentCreatesOfOneSlug_OneWins(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	mark := markOutbox(t)

	answers := make([]sent, 6)
	var racers sync.WaitGroup
	for i := range answers {
		payload := mustJSON(t, with(minimal("raced"), map[string]any{"name": fmt.Sprintf("Racer %d", i), "target": target(schema.GA, "2027")}))
		racers.Go(func() { answers[i] = send(testServer, http.MethodPost, "/features", payload) })
	}
	racers.Wait()

	created := 0
	for i, answer := range answers {
		require.NoError(t, answer.err)
		switch answer.status {
		case http.StatusCreated:
			created++
		case http.StatusConflict:
			require.Equal(t, "CreateFeature.SlugConflict", decode[apierrors.Problem](t, answer.body).Code)
		default:
			t.Fatalf("create %d answered %d: %s", i, answer.status, answer.body)
		}
	}
	require.Equal(t, 1, created)
	require.Len(t, listFeatures(t, "").Items, 1)
	require.Len(t, history(t, "raced"), 2, "one STAGE and one TARGET entry")
	requireEvents(t, featureEventsSince(t, mark), events.FeatureCreated)
}

// TestADeleteThatWaited_SeesTheChangeOfStageItWaitedFor: a delete decides on
// the history it reads once the Feature's lock is granted, in a statement of
// its own. A change of stage that committed while the delete waited is in
// that history, so the Feature is refused rather than deleted with the entry
// that says it left PLANNED.
func TestADeleteThatWaited_SeesTheChangeOfStageItWaitedFor(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	holder, featureID := holdFeature(t, "csv-export", "NO KEY UPDATE")
	defer func() { _ = holder.Rollback(context.Background()) }()

	deleted := make(chan sent, 1)
	inFlight.Go(func() { deleted <- send(testServer, http.MethodDelete, "/features/csv-export", nil) })
	waitUntilWaitingFor(t, "LockFeatureForDelete")
	changeStageIn(t, holder, featureID, schema.Planned, schema.Alpha)
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, deleted)
	require.Equal(t, http.StatusConflict, answer.status, string(answer.body))
	require.Equal(t, "DeleteFeature.LeftPlanned", decode[apierrors.Problem](t, answer.body).Code)
	require.Equal(t, schema.Alpha, getFeature(t, "csv-export").Stage)
	require.Len(t, history(t, "csv-export"), 2)
}

// TestAChangeOfStageThatWaited_ForADelete_FindsNoFeature: a change of stage
// that names a Release takes the Release's lock first, then the Feature's; one
// that names none, as here, takes the Feature's first. Either way it reads the
// Feature under its lock, so one that waited for a delete finds the Feature
// gone and says so, rather than writing an entry about it.
func TestAChangeOfStageThatWaited_ForADelete_FindsNoFeature(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	holder, featureID := holdFeature(t, "csv-export", "UPDATE")
	defer func() { _ = holder.Rollback(context.Background()) }()

	changed := make(chan sent, 1)
	payload := mustJSON(t, schema.FeatureStageChange{Stage: schema.Alpha, Note: ptr.To("Too late")})
	inFlight.Go(func() { changed <- send(testServer, http.MethodPost, "/features/csv-export/change-stage", payload) })
	waitUntilWaitingFor(t, "LockFeature")
	_, err := holder.Exec(t.Context(), `DELETE FROM feature WHERE id = $1`, featureID)
	require.NoError(t, err)
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, changed)
	require.Equal(t, http.StatusNotFound, answer.status, string(answer.body))
	require.Equal(t, "ChangeFeatureStage.NotFound", decode[apierrors.Problem](t, answer.body).Code)
	require.Zero(t, historyRows(t, featureID), "no entry outlived its Feature")
}

// TestAChangeOfStageThatWaited_FollowsTheWriteItWaitedFor: a change of stage
// reads the stage it moves from, and the clock it is dated by, once it holds
// the Feature's lock. One that waited for another change therefore moves
// from the stage that change entered, and is dated after it -- not at the
// start of its own transaction, which came first.
func TestAChangeOfStageThatWaited_FollowsTheWriteItWaitedFor(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	holder, featureID := holdFeature(t, "csv-export", "NO KEY UPDATE")
	defer func() { _ = holder.Rollback(context.Background()) }()

	changed := make(chan sent, 1)
	payload := mustJSON(t, schema.FeatureStageChange{Stage: schema.Beta})
	inFlight.Go(func() { changed <- send(testServer, http.MethodPost, "/features/csv-export/change-stage", payload) })
	waitUntilWaitingFor(t, "LockFeature")
	// The waiting change's transaction began before this point: a date read
	// from its start would fall before the write it waits for.
	time.Sleep(50 * time.Millisecond)
	before := changeStageIn(t, holder, featureID, schema.Planned, schema.Alpha)
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, changed)
	require.Equal(t, http.StatusOK, answer.status, string(answer.body))
	moved := decode[schema.FeatureStageChangeResult](t, answer.body).Feature
	entries := history(t, "csv-export")
	require.Len(t, entries, 3)
	require.Equal(t, schema.Alpha, entries[1].Stage.To, "the change it waited for")
	entry := entries[0]
	require.NotNil(t, entry.Stage.From)
	require.Equal(t, schema.Alpha, *entry.Stage.From, "it moved from the stage the change it waited for entered")
	require.Equal(t, schema.Beta, entry.Stage.To)
	require.False(t, entry.OccurredAt.Before(before), "dated %s, before the change it waited for, at %s", entry.OccurredAt, before)
	requireSameInstant(t, entry.OccurredAt, moved.StageSince)
}

// TestAChangeOfStageWhoseReleaseGoesMeanwhile_FindsNoRelease: a change of
// stage locks the Release it names before the Feature, the order the Release's
// deletion follows too, so a deletion under way makes the change wait on the
// Release. Once the deletion commits, the change finds no Release and answers
// what it answers for one that was never there, writing nothing.
func TestAChangeOfStageWhoseReleaseGoesMeanwhile_FindsNoRelease(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	release := newRelease(t, "v2-4-0", "2.4.0")
	row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
	mark := markOutbox(t)
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	// The deletion is under way, not committed: the change waits for the
	// Release's row, which the deletion holds.
	holder, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = holder.Rollback(context.Background()) }()
	_, err = holder.Exec(t.Context(), `DELETE FROM release WHERE organization_id = $1 AND id = $2`, testDb.DefaultData.OrganizationID, release.ID)
	require.NoError(t, err)

	changed := make(chan sent, 1)
	payload := mustJSON(t, schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v2-4-0")})
	inFlight.Go(func() { changed <- send(testServer, http.MethodPost, "/features/csv-export/change-stage", payload) })
	waitUntilWaitingFor(t, "LockReleaseForLink")
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, changed)
	require.Equal(t, http.StatusNotFound, answer.status, string(answer.body))
	require.Equal(t, "ChangeFeatureStage.ReleaseNotFound", decode[apierrors.Problem](t, answer.body).Code)
	require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"), "the Feature is as it was")
	require.Len(t, history(t, "csv-export"), 1)
	requireNoFeatureEventSince(t, mark)
}

// holdFeature opens a transaction that holds a Feature's row lock in mode,
// as a write of the module does. The caller rolls it back when it ends, with
// a defer: that runs before the test's cleanups, which wait for its requests.
func holdFeature(t *testing.T, slug, mode string) (pgx.Tx, uuid.UUID) {
	t.Helper()
	tx, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	var featureID uuid.UUID
	err = tx.QueryRow(t.Context(), `SELECT id FROM feature WHERE organization_id = $1 AND slug = $2 FOR `+mode,
		testDb.DefaultData.OrganizationID, slug).Scan(&featureID)
	if err != nil {
		_ = tx.Rollback(context.Background())
	}
	require.NoError(t, err)
	return tx, featureID
}

// changeStageIn records a change of stage inside tx, as the module writes
// one: a STAGE entry dated by the clock read now, and the Feature moved to
// its stage at that instant, which it returns.
func changeStageIn(t *testing.T, tx pgx.Tx, featureID uuid.UUID, from, to schema.Stage) time.Time {
	t.Helper()
	var at time.Time
	require.NoError(t, tx.QueryRow(t.Context(), `
		WITH clock AS (SELECT date_trunc('milliseconds', clock_timestamp() AT TIME ZONE 'UTC')::timestamp(3) AS instant),
		     entry AS (INSERT INTO feature_history (organization_id, feature_id, kind, from_stage, to_stage, created_at, created_by_id)
		               SELECT $1, $2, 'STAGE', $3::feature_stage, $4::feature_stage, clock.instant, $5 FROM clock)
		UPDATE feature f
		SET stage = $4::feature_stage, stage_since = clock.instant, updated_at = clock.instant
		FROM clock
		WHERE f.organization_id = $1 AND f.id = $2
		RETURNING clock.instant`,
		testDb.DefaultData.OrganizationID, featureID, string(from), string(to), testDb.DefaultData.UserID).Scan(&at))
	return at
}

// waitUntilWaitingFor waits until a statement of the named sqlc query is
// blocked on a lock: the request a test sent is then queued behind the
// transaction the test holds. Matching the query by its name, which sqlc
// sends as the statement's first line, keeps another backend's wait from
// passing for it.
func waitUntilWaitingFor(t *testing.T, query string) {
	t.Helper()
	for range 250 {
		var waiting bool
		require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
			`SELECT EXISTS (SELECT 1
			                FROM pg_stat_activity
			                WHERE datname = current_database()
			                  AND state = 'active'
			                  AND wait_event_type = 'Lock'
			                  AND position($1 IN query) > 0)`,
			"-- name: "+query+" ").Scan(&waiting))
		if waiting {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("no %s ever waited for the Feature's lock: the race this test stages never happened", query)
}

// receive waits for an answer sent from another goroutine, for longer than
// anything but a lock that is never released would take.
func receive(t *testing.T, answers <-chan sent) sent {
	t.Helper()
	select {
	case answer := <-answers:
		require.NoError(t, answer.err)
		return answer
	case <-time.After(30 * time.Second):
		t.Fatal("the request never answered")
		return sent{}
	}
}

// TestConcurrentLinksOfOneFlag_OneWins races six Features for one flag. A
// flag serves one Feature at a time, and the Features' locks do not order
// them: the flag's partial unique index settles it. One link is made, every
// other request is told which Feature holds the flag, and nothing else is
// written: one link, one entry and one event.
func TestConcurrentLinksOfOneFlag_OneWins(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFlag(t, "contended-flag")
	racers := []string{"feature-a", "feature-b", "feature-c", "feature-d", "feature-e", "feature-f"}
	for _, slug := range racers {
		newFeature(t, minimal(slug))
	}
	mark := markOutbox(t)

	answers := make([]sent, len(racers))
	var wg sync.WaitGroup
	for i, slug := range racers {
		payload := mustJSON(t, roleBody(schema.RoleGating))
		wg.Go(func() { answers[i] = send(testServer, http.MethodPut, flagLinkPath(slug, "contended-flag"), payload) })
	}
	wg.Wait()

	winner := ""
	for i, answer := range answers {
		require.NoError(t, answer.err)
		switch answer.status {
		case http.StatusOK:
			require.Empty(t, winner, "a second request won the flag")
			winner = racers[i]
		case http.StatusConflict:
			problem := decode[apierrors.Problem](t, answer.body)
			require.Equal(t, "LinkFeatureToFlag.FlagLinkedElsewhere", problem.Code)
			require.NotContains(t, problem.Detail, racers[i]+`"`, "it names the Feature that holds the flag, not the one refused")
		default:
			t.Fatalf("link %d answered %d: %s", i, answer.status, answer.body)
		}
	}
	require.NotEmpty(t, winner)
	for i, answer := range answers {
		if racers[i] != winner {
			require.Contains(t, decode[apierrors.Problem](t, answer.body).Detail, `"`+winner+`"`)
		}
	}
	require.Equal(t, 1, flagLinkEntries(t))
	require.Len(t, linkedFlags(t, winner, true), 1)
	for _, slug := range racers {
		if slug != winner {
			require.Empty(t, linkedFlags(t, slug, true), slug)
			require.Len(t, history(t, slug), 1, slug)
		}
	}
	requireEvents(t, featureEventsSince(t, mark), events.FeatureLinkedFlagsChanged)
}

// TestConcurrentRolesOfOneLink_RecordAnUnbrokenChain races eight requests
// that set a link's role on one Feature. Each takes the Feature's lock before
// it reads the role it changes from, so whatever order they get it in, each
// ROLE_CHANGED entry starts from the role the one before it set, and the link
// ends with the role of the last. A request that finds its role already set
// writes nothing, so there is one event per entry.
func TestConcurrentRolesOfOneLink_RecordAnUnbrokenChain(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("contended"))
	newFlag(t, "contended-flag")
	mark := markOutbox(t)

	roles := []schema.FeatureFlagRole{
		schema.RoleGating, schema.RoleRollout, schema.RoleABTest, schema.RoleKillSwitch,
		schema.RoleGating, schema.RoleRollout, schema.RoleABTest, schema.RoleKillSwitch,
	}
	answers := make([]sent, len(roles))
	var wg sync.WaitGroup
	for i, r := range roles {
		payload := mustJSON(t, roleBody(r))
		wg.Go(func() {
			answers[i] = send(testServer, http.MethodPut, flagLinkPath("contended", "contended-flag"), payload)
		})
	}
	wg.Wait()

	for i, answer := range answers {
		require.NoError(t, answer.err)
		require.Equal(t, http.StatusOK, answer.status, "request %d: %s", i, answer.body)
	}
	entries := history(t, "contended")
	slices.Reverse(entries)
	require.Equal(t, schema.KindStage, entries[0].Kind)
	opening := entries[1]
	require.Equal(t, schema.LinkLinked, opening.FlagLink.Action, "the first to get the lock made the link")
	require.NotNil(t, opening.FlagLink.Role)
	current := *opening.FlagLink.Role
	for i, entry := range entries[2:] {
		require.Equal(t, schema.LinkRoleChanged, entry.FlagLink.Action, "entry %d", i)
		require.Equal(t, ptr.To(current), entry.FlagLink.FromRole, "entry %d changes from the role the one before it set", i)
		require.NotEqual(t, current, *entry.FlagLink.Role, "entry %d", i)
		require.False(t, entry.OccurredAt.Before(entries[i+1].OccurredAt), "entry %d is dated before the one before it", i)
		current = *entry.FlagLink.Role
	}
	links := linkedFlags(t, "contended", true)
	require.Len(t, links, 1, "one link, whatever the order")
	require.Equal(t, ptr.To(current), links[0].Role)
	require.Len(t, featureEventsSince(t, mark), len(entries)-1, "one event per entry")
}

// TestALinkWhoseFlagIsDeletedMeanwhile_FindsNoFlag: a link locks the flag it
// names before the Feature, the order the flag's deletion follows too, so a
// deletion under way makes the link wait on the flag. Once it commits the link
// finds no flag and answers what it answers for one that was never there,
// writing nothing.
func TestALinkWhoseFlagIsDeletedMeanwhile_FindsNoFlag(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	newFlag(t, "new-dashboard")
	row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
	mark := markOutbox(t)
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	// The deletion is under way, not committed: the link waits for the flag's
	// row, which the deletion holds.
	holder, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = holder.Rollback(context.Background()) }()
	_, err = holder.Exec(t.Context(), `DELETE FROM feature_flags WHERE organization_id = $1 AND slug = 'new-dashboard'`, testDb.DefaultData.OrganizationID)
	require.NoError(t, err)

	linked := make(chan sent, 1)
	payload := mustJSON(t, roleBody(schema.RoleGating))
	inFlight.Go(func() {
		linked <- send(testServer, http.MethodPut, flagLinkPath("csv-export", "new-dashboard"), payload)
	})
	waitUntilWaitingFor(t, "LockFlagForLink")
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, linked)
	require.Equal(t, http.StatusNotFound, answer.status, string(answer.body))
	require.Equal(t, "LinkFeatureToFlag.FlagNotFound", decode[apierrors.Problem](t, answer.body).Code)
	require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
	require.Equal(t, "[]", flagLinkRows(t, testDb.DefaultData.OrganizationID))
	require.Len(t, history(t, "csv-export"), 1)
	requireNoFeatureEventSince(t, mark)
}

// TestALinkThatWaitedForAnotherFeaturesLink_IsToldWhoseItIs: two Features'
// locks do not order their writes, so a link can read the flag as free and
// find it taken when it writes: another transaction's link of the flag has
// not committed yet. The write waits for it on the partial unique index, and
// when it commits, answers 409 naming that Feature, with nothing written
// rather than the transaction aborted on the index's error.
func TestALinkThatWaitedForAnotherFeaturesLink_IsToldWhoseItIs(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	holding := newFeature(t, minimal("holding"))
	newFeature(t, minimal("waiting"))
	flagID := newFlag(t, "contended-flag")
	row := featureRow(t, testDb.DefaultData.OrganizationID, "waiting")
	mark := markOutbox(t)
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	holder, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = holder.Rollback(context.Background()) }()
	_, err = holder.Exec(t.Context(),
		`INSERT INTO feature_flag_link (organization_id, feature_id, flag_id, linked_at, linked_by_id) VALUES ($1, $2, $3, now(), $4)`,
		testDb.DefaultData.OrganizationID, holding.ID, flagID, testDb.DefaultData.UserID)
	require.NoError(t, err)

	linked := make(chan sent, 1)
	inFlight.Go(func() { linked <- send(testServer, http.MethodPut, flagLinkPath("waiting", "contended-flag"), nil) })
	waitUntilWaitingFor(t, "InsertFlagLink")
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, linked)
	require.Equal(t, http.StatusConflict, answer.status, string(answer.body))
	problem := decode[apierrors.Problem](t, answer.body)
	require.Equal(t, "LinkFeatureToFlag.FlagLinkedElsewhere", problem.Code)
	require.Contains(t, problem.Detail, `"holding"`)
	require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "waiting"))
	require.Empty(t, linkedFlags(t, "waiting", true))
	require.Len(t, history(t, "waiting"), 1)
	requireNoFeatureEventSince(t, mark)
}

// TestConcurrentLinksOfOnePair_MakeOneLink races six identical requests to
// link one Feature and one entitlement. The Feature's lock orders them: the
// first makes the link, and each other finds it live and answers it. One link,
// one entry and one event, and every request answers 200 with the same link.
func TestConcurrentLinksOfOnePair_MakeOneLink(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("contended"))
	newEntitlement(t, "contended-entitlement")
	mark := markOutbox(t)

	answers := make([]sent, 6)
	var wg sync.WaitGroup
	for i := range answers {
		wg.Go(func() {
			answers[i] = send(testServer, http.MethodPut, entitlementLinkPath("contended", "contended-entitlement"), nil)
		})
	}
	wg.Wait()

	var made schema.FeatureEntitlementLink
	for i, answer := range answers {
		require.NoError(t, answer.err)
		require.Equal(t, http.StatusOK, answer.status, "request %d: %s", i, answer.body)
		link := decode[schema.FeatureEntitlementLink](t, answer.body)
		if i == 0 {
			made = link
		}
		require.Equal(t, made, link, "request %d answers the one link", i)
	}
	require.Equal(t, []schema.FeatureEntitlementLink{made}, linkedEntitlements(t, "contended", true))
	require.Equal(t, 1, entitlementLinkEntries(t))
	require.Len(t, history(t, "contended"), 2)
	requireEvents(t, featureEventsSince(t, mark), events.FeatureLinkedEntitlementsChanged)
}

// TestConcurrentLinksAndUnlinksOfOnePair_KeepEveryEntryTrue races links and
// unlinks of one pair. Each takes the Feature's lock before it reads the
// link, so whatever order they get it in, the entries alternate: a LINKED is
// always followed by an UNLINKED and the other way round, the live links are
// the unlinked ones' complement, and there is one event per entry.
func TestConcurrentLinksAndUnlinksOfOnePair_KeepEveryEntryTrue(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("contended"))
	newEntitlement(t, "contended-entitlement")
	mark := markOutbox(t)

	const requests = 8
	answers := make([]sent, requests)
	var wg sync.WaitGroup
	for i := range answers {
		method := http.MethodPut
		if i%2 == 1 {
			method = http.MethodDelete
		}
		wg.Go(func() {
			answers[i] = send(testServer, method, entitlementLinkPath("contended", "contended-entitlement"), nil)
		})
	}
	wg.Wait()

	for i, answer := range answers {
		require.NoError(t, answer.err)
		if i%2 == 0 {
			require.Equal(t, http.StatusOK, answer.status, "link %d: %s", i, answer.body)
		} else {
			require.Contains(t, []int{http.StatusNoContent, http.StatusNotFound}, answer.status, "unlink %d: %s", i, answer.body)
		}
	}
	entries := history(t, "contended")
	slices.Reverse(entries)
	next := schema.LinkLinked
	for i, entry := range entries[1:] {
		require.Equal(t, next, entry.EntitlementLink.Action, "entry %d", i)
		if next == schema.LinkLinked {
			next = schema.LinkUnlinked
		} else {
			next = schema.LinkLinked
		}
	}
	live := 0
	if next == schema.LinkUnlinked {
		live = 1
	}
	require.Len(t, linkedEntitlements(t, "contended", false), live)
	require.Len(t, featureEventsSince(t, mark), len(entries)-1, "one event per entry")
}

// TestALinkWhoseEntitlementIsDeletedMeanwhile_FindsNoEntitlement: a link locks
// the entitlement it names before the Feature, the order the entitlement's
// deletion follows too, so a deletion under way makes the link wait on the
// entitlement. Once it commits the link finds no entitlement and answers what
// it answers for one that was never there, writing nothing.
func TestALinkWhoseEntitlementIsDeletedMeanwhile_FindsNoEntitlement(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	newEntitlement(t, "seats")
	row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
	mark := markOutbox(t)
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	// The deletion is under way, not committed: the link waits for the
	// entitlement's row, which the deletion holds.
	holder, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = holder.Rollback(context.Background()) }()
	_, err = holder.Exec(t.Context(), `DELETE FROM entitlement WHERE organization_id = $1 AND slug = 'seats'`, testDb.DefaultData.OrganizationID)
	require.NoError(t, err)

	linked := make(chan sent, 1)
	inFlight.Go(func() {
		linked <- send(testServer, http.MethodPut, entitlementLinkPath("csv-export", "seats"), nil)
	})
	waitUntilWaitingFor(t, "LockEntitlementForLink")
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, linked)
	require.Equal(t, http.StatusNotFound, answer.status, string(answer.body))
	require.Equal(t, "LinkFeatureToEntitlement.EntitlementNotFound", decode[apierrors.Problem](t, answer.body).Code)
	require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
	require.Equal(t, "[]", entitlementLinkRows(t, testDb.DefaultData.OrganizationID))
	require.Len(t, history(t, "csv-export"), 1)
	requireNoFeatureEventSince(t, mark)
}

// TestALinkHoldsTheEntitlementItNames: the entitlement's row is held with a
// key share until the link commits, so a deletion that starts meanwhile waits
// for it instead of ending a link it cannot see, and a link in flight never
// meets the deletion's lock after the Feature's.
func TestALinkHoldsTheEntitlementItNames(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	newEntitlement(t, "seats")
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	// The Feature is held by a transaction the test keeps open, so the link
	// stops after it has locked the entitlement and before it writes.
	holder, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = holder.Rollback(context.Background()) }()
	_, err = holder.Exec(t.Context(), `SELECT 1 FROM feature WHERE organization_id = $1 AND slug = 'csv-export' FOR UPDATE`, testDb.DefaultData.OrganizationID)
	require.NoError(t, err)

	linked := make(chan sent, 1)
	inFlight.Go(func() { linked <- send(testServer, http.MethodPut, entitlementLinkPath("csv-export", "seats"), nil) })
	waitUntilWaitingFor(t, "LockFeature")

	deleter, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = deleter.Rollback(context.Background()) }()
	// A key share does not block the update of a non-key column, but it does
	// block a delete: the deletion would be the one to wait.
	_, err = deleter.Exec(t.Context(), `SET LOCAL lock_timeout = '300ms'`)
	require.NoError(t, err)
	_, err = deleter.Exec(t.Context(), `DELETE FROM entitlement WHERE organization_id = $1 AND slug = 'seats'`, testDb.DefaultData.OrganizationID)
	require.Error(t, err, "the link holds the entitlement")
	_ = deleter.Rollback(context.Background())

	require.NoError(t, holder.Commit(t.Context()))
	answer := receive(t, linked)
	require.Equal(t, http.StatusOK, answer.status, string(answer.body))
	require.Equal(t, 1, entitlementLinkEntries(t))
}

// TestConcurrentLinksOfOneRelease_MakeOneEntry races eight identical requests
// to name one Release for one Feature, several times over. The Feature's lock
// orders them: the first makes the entry, and each other finds it live and
// answers it. One entry in the list and in the history, one event, and every
// request answers 200 with the same entry. Each round races on a Release of its
// own, since a pair that is recorded already has nothing left to race for.
func TestConcurrentLinksOfOneRelease_MakeOneEntry(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("contended"))
	const rounds, requests = 10, 8

	for round := range rounds {
		slug := fmt.Sprintf("v%d-0-0", round+1)
		newRelease(t, slug, fmt.Sprintf("%d.0.0", round+1))
		mark := markOutbox(t)

		answers := make([]sent, requests)
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := range answers {
			wg.Go(func() {
				<-start
				answers[i] = send(testServer, http.MethodPut, releaseLinkPath("contended", slug), nil)
			})
		}
		close(start)
		wg.Wait()

		var made schema.FeatureReleaseLink
		for i, answer := range answers {
			require.NoError(t, answer.err)
			require.Equal(t, http.StatusOK, answer.status, "round %d, request %d: %s", round, i, answer.body)
			link := decode[schema.FeatureReleaseLink](t, answer.body)
			if i == 0 {
				made = link
			}
			require.Equal(t, made, link, "round %d, request %d answers the one entry", round, i)
		}
		require.Len(t, linkedReleases(t, "contended", true), round+1)
		require.Equal(t, round+1, carriedEntries(t), "round %d", round)
		requireEvents(t, featureEventsSince(t, mark), events.FeatureCarriedChanged)
	}
}

// TestConcurrentLinksAndWithdrawalsOfOneRelease_KeepEveryEntryTrue races links
// and withdrawals of one pair. Each takes the Feature's lock before it reads
// the entry, so whatever order they get it in, the history alternates LINKED
// and UNLINKED, the live entry is what the last one left, and there is one
// event per history entry.
func TestConcurrentLinksAndWithdrawalsOfOneRelease_KeepEveryEntryTrue(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("contended"))
	newRelease(t, "v2-4-0", "2.4.0")
	mark := markOutbox(t)

	const requests = 8
	answers := make([]sent, requests)
	var wg sync.WaitGroup
	for i := range answers {
		method := http.MethodPut
		if i%2 == 1 {
			method = http.MethodDelete
		}
		wg.Go(func() {
			answers[i] = send(testServer, method, releaseLinkPath("contended", "v2-4-0"), nil)
		})
	}
	wg.Wait()

	for i, answer := range answers {
		require.NoError(t, answer.err)
		if i%2 == 0 {
			require.Equal(t, http.StatusOK, answer.status, "link %d: %s", i, answer.body)
		} else {
			require.Contains(t, []int{http.StatusNoContent, http.StatusNotFound}, answer.status, "withdrawal %d: %s", i, answer.body)
		}
	}
	entries := history(t, "contended")
	slices.Reverse(entries)
	next := schema.LinkLinked
	for i, entry := range entries[1:] {
		require.Equal(t, next, entry.Carried.Action, "entry %d", i)
		if next == schema.LinkLinked {
			next = schema.LinkUnlinked
		} else {
			next = schema.LinkLinked
		}
	}
	live := 0
	if next == schema.LinkUnlinked {
		live = 1
	}
	require.Len(t, linkedReleases(t, "contended", false), live)
	require.Len(t, featureEventsSince(t, mark), len(entries)-1, "one event per entry")
}

// TestALinkWhoseReleaseIsDeletedMeanwhile_FindsNoRelease: a link locks the
// Release it names before the Feature, so a deletion under way makes it wait on
// the Release. Once the deletion commits, the link finds no Release and answers
// what it answers for one that was never there, writing nothing.
func TestALinkWhoseReleaseIsDeletedMeanwhile_FindsNoRelease(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	newRelease(t, "v2-4-0", "2.4.0")
	row := featureRow(t, testDb.DefaultData.OrganizationID, "csv-export")
	mark := markOutbox(t)
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	holder, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = holder.Rollback(context.Background()) }()
	_, err = holder.Exec(t.Context(), `DELETE FROM release WHERE organization_id = $1 AND slug = 'v2-4-0'`, testDb.DefaultData.OrganizationID)
	require.NoError(t, err)

	linked := make(chan sent, 1)
	inFlight.Go(func() { linked <- send(testServer, http.MethodPut, releaseLinkPath("csv-export", "v2-4-0"), nil) })
	waitUntilWaitingFor(t, "LockReleaseForLink")
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, linked)
	require.Equal(t, http.StatusNotFound, answer.status, string(answer.body))
	require.Equal(t, "LinkFeatureToRelease.ReleaseNotFound", decode[apierrors.Problem](t, answer.body).Code)
	require.Equal(t, row, featureRow(t, testDb.DefaultData.OrganizationID, "csv-export"))
	require.Equal(t, "[]", releaseLinkRows(t, testDb.DefaultData.OrganizationID))
	require.Len(t, history(t, "csv-export"), 1)
	requireNoFeatureEventSince(t, mark)
}

// TestALinkHoldsTheReleaseItNames: the Release's row is held with a key share
// until the link commits, so a deletion that starts meanwhile waits for it, and
// a link in flight never meets the deletion's lock after the Feature's.
func TestALinkHoldsTheReleaseItNames(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	newRelease(t, "v2-4-0", "2.4.0")

	requireHoldsTheRelease(t, http.MethodPut, releaseLinkPath("csv-export", "v2-4-0"), nil, http.StatusOK)

	require.Equal(t, 1, carriedEntries(t))
}

// TestAWithdrawalHoldsTheReleaseItNames: a withdrawal takes the same locks in
// the same order as a link.
func TestAWithdrawalHoldsTheReleaseItNames(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	newRelease(t, "v2-4-0", "2.4.0")
	linkRelease(t, "csv-export", "v2-4-0")

	requireHoldsTheRelease(t, http.MethodDelete, releaseLinkPath("csv-export", "v2-4-0"), nil, http.StatusNoContent)

	require.Equal(t, 2, carriedEntries(t))
}

// TestAChangeOfStageHoldsTheReleaseItNames: a change of stage that names a
// Release takes the same locks in the same order as a link.
func TestAChangeOfStageHoldsTheReleaseItNames(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	newRelease(t, "v2-4-0", "2.4.0")
	payload := mustJSON(t, schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v2-4-0")})

	requireHoldsTheRelease(t, http.MethodPost, "/features/csv-export/change-stage", payload, http.StatusOK)

	require.Len(t, history(t, "csv-export"), 2)
}

// requireHoldsTheRelease holds the Feature csv-export in a transaction of the
// test, so that the request stops after it has locked what it names and before
// it writes, and checks that a deletion of the Release v2-4-0 is then refused by
// its lock timeout. The request then goes on and is answered with status.
func requireHoldsTheRelease(t *testing.T, method, path string, payload []byte, status int) {
	t.Helper()
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	holder, _ := holdFeature(t, "csv-export", "UPDATE")
	defer func() { _ = holder.Rollback(context.Background()) }()

	answered := make(chan sent, 1)
	inFlight.Go(func() { answered <- send(testServer, method, path, payload) })
	waitUntilWaitingFor(t, "LockFeature")

	deleter, err := testServer.Dependencies.DB.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = deleter.Rollback(context.Background()) }()
	_, err = deleter.Exec(t.Context(), `SET LOCAL lock_timeout = '300ms'`)
	require.NoError(t, err)
	_, err = deleter.Exec(t.Context(), `DELETE FROM release WHERE organization_id = $1 AND slug = 'v2-4-0'`, testDb.DefaultData.OrganizationID)
	var pgErr *pgconn.PgError
	require.ErrorAs(t, err, &pgErr, "the request holds the Release")
	require.Equal(t, "55P03", pgErr.Code, pgErr.Message)
	require.NoError(t, deleter.Rollback(context.Background()))

	require.NoError(t, holder.Commit(t.Context()))
	answer := receive(t, answered)
	require.Equal(t, status, answer.status, string(answer.body))
}

// TestALinkNeedsNoMoreThanAKeyShareOfTheRelease: the Release's lock of a write
// that names it is a key share and no stronger, so two people can name one
// Release at once and whatever else holds it with a key share, as a deployment
// does, never makes such a write wait. The test holds the row FOR NO KEY UPDATE:
// a key share is the only row lock that does not wait for that one, so a link, a
// withdrawal and a change of stage that names the Release each answer while the
// row is held.
func TestALinkNeedsNoMoreThanAKeyShareOfTheRelease(t *testing.T) {
	stage := mustJSON(t, schema.FeatureStageChange{Stage: schema.GA, ReleaseSlug: ptr.To("v2-4-0")})
	for _, write := range []struct {
		name, method, path string
		payload            []byte
		named              bool // the Release is named for the Feature beforehand
		status             int
	}{
		{name: "ALink", method: http.MethodPut, path: releaseLinkPath("csv-export", "v2-4-0"), status: http.StatusOK},
		{name: "AWithdrawal", method: http.MethodDelete, path: releaseLinkPath("csv-export", "v2-4-0"), named: true, status: http.StatusNoContent},
		{name: "AChangeOfStage", method: http.MethodPost, path: "/features/csv-export/change-stage", payload: stage, status: http.StatusOK},
	} {
		t.Run(write.name, func(t *testing.T) {
			t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
			newFeature(t, minimal("csv-export"))
			newRelease(t, "v2-4-0", "2.4.0")
			if write.named {
				linkRelease(t, "csv-export", "v2-4-0")
			}
			var inFlight sync.WaitGroup
			t.Cleanup(inFlight.Wait)
			holder, err := testServer.Dependencies.DB.Begin(t.Context())
			require.NoError(t, err)
			defer func() { _ = holder.Rollback(context.Background()) }()
			_, err = holder.Exec(t.Context(), `SELECT 1 FROM release WHERE organization_id = $1 AND slug = 'v2-4-0' FOR NO KEY UPDATE`, testDb.DefaultData.OrganizationID)
			require.NoError(t, err)

			answered := make(chan sent, 1)
			inFlight.Go(func() { answered <- send(testServer, write.method, write.path, write.payload) })

			select {
			case answer := <-answered:
				require.NoError(t, answer.err)
				require.Equal(t, write.status, answer.status, string(answer.body))
			case <-time.After(10 * time.Second):
				t.Fatal("the write waited for the Release: its lock is stronger than a key share")
			}
		})
	}
}

// TestTheDeletionOfAReleaseWaitsForAFeatureWhoseEntryHasEnded: the deletion of
// a Release locks every Feature with an entry naming it, one that has ended
// included, since it empties that entry's release_id. It writes nothing for the
// Feature once it holds it.
func TestTheDeletionOfAReleaseWaitsForAFeatureWhoseEntryHasEnded(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	feature := newFeature(t, minimal("csv-export"))
	newRelease(t, "v2-4-0", "2.4.0")
	linkRelease(t, "csv-export", "v2-4-0")
	unlinkRelease(t, "csv-export", "v2-4-0")
	entries := historyRows(t, feature.ID)
	mark := markOutbox(t)
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	holder, _ := holdFeature(t, "csv-export", "NO KEY UPDATE")
	defer func() { _ = holder.Rollback(context.Background()) }()

	deleted := make(chan sent, 1)
	inFlight.Go(func() { deleted <- send(testServer, http.MethodDelete, "/releases/v2-4-0", nil) })
	waitUntilWaitingFor(t, "LockFeatureByID")
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, deleted)
	require.Equal(t, http.StatusNoContent, answer.status, string(answer.body))
	require.False(t, releaseExists(t, "v2-4-0"))
	require.Equal(t, entries, historyRows(t, feature.ID))
	requireNoFeatureEventSince(t, mark)
}

// TestALinkThatWaited_IsDatedAfterTheWriteItWaitedFor: a link reads the clock
// it is dated by once it holds the Feature's lock. One that waited for another
// write of the Feature is therefore dated after it, not at the start of its own
// transaction, which came first.
func TestALinkThatWaited_IsDatedAfterTheWriteItWaitedFor(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	newRelease(t, "v2-4-0", "2.4.0")
	mark := markOutbox(t)
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	holder, featureID := holdFeature(t, "csv-export", "NO KEY UPDATE")
	defer func() { _ = holder.Rollback(context.Background()) }()

	linked := make(chan sent, 1)
	inFlight.Go(func() { linked <- send(testServer, http.MethodPut, releaseLinkPath("csv-export", "v2-4-0"), nil) })
	waitUntilWaitingFor(t, "LockFeature")
	// The waiting link's transaction began before this point: a date read from
	// its start would fall before the write it waits for.
	time.Sleep(50 * time.Millisecond)
	before := changeStageIn(t, holder, featureID, schema.Planned, schema.Alpha)
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, linked)
	require.Equal(t, http.StatusOK, answer.status, string(answer.body))
	link := decode[schema.FeatureReleaseLink](t, answer.body)
	require.False(t, link.LinkedAt.Before(before), "dated %s, before the write it waited for, at %s", link.LinkedAt, before)
	entry := latest(t, "csv-export")
	require.Equal(t, schema.KindCarried, entry.Kind)
	requireSameInstant(t, link.LinkedAt, entry.OccurredAt)
	added := featureEventsSince(t, mark)
	requireEvents(t, added, events.FeatureCarriedChanged)
	requireSameInstant(t, link.LinkedAt, added[0].OccurredAt.Time)
}

// TestTheDeletionOfAReleaseThatWaited_DatesItsEntriesAfterTheWriteItWaitedFor:
// the deletion of a Release reads the clock once it holds the Features' locks,
// so what it writes for a Feature is dated after the write of that Feature it
// waited for.
func TestTheDeletionOfAReleaseThatWaited_DatesItsEntriesAfterTheWriteItWaitedFor(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	newFeature(t, minimal("csv-export"))
	newRelease(t, "v2-4-0", "2.4.0")
	linkRelease(t, "csv-export", "v2-4-0")
	mark := markOutbox(t)
	var inFlight sync.WaitGroup
	t.Cleanup(inFlight.Wait)
	holder, featureID := holdFeature(t, "csv-export", "NO KEY UPDATE")
	defer func() { _ = holder.Rollback(context.Background()) }()

	deleted := make(chan sent, 1)
	inFlight.Go(func() { deleted <- send(testServer, http.MethodDelete, "/releases/v2-4-0", nil) })
	waitUntilWaitingFor(t, "LockFeatureByID")
	time.Sleep(50 * time.Millisecond)
	before := changeStageIn(t, holder, featureID, schema.Planned, schema.Alpha)
	require.NoError(t, holder.Commit(t.Context()))

	answer := receive(t, deleted)
	require.Equal(t, http.StatusNoContent, answer.status, string(answer.body))
	ended := linkedReleases(t, "csv-export", true)
	require.Len(t, ended, 1)
	require.NotNil(t, ended[0].EndedAt)
	require.False(t, ended[0].EndedAt.Before(before), "ended at %s, before the write the deletion waited for, at %s", ended[0].EndedAt, before)
	entry := latest(t, "csv-export")
	require.Equal(t, schema.LinkDeleted, entry.Carried.Action)
	requireSameInstant(t, *ended[0].EndedAt, entry.OccurredAt)
	added := featureEventsSince(t, mark)
	requireEvents(t, added, events.FeatureCarriedChanged)
	requireSameInstant(t, entry.OccurredAt, added[0].OccurredAt.Time)
}
