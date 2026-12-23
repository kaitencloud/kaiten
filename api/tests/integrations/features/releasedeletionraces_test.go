package features_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	releaseevents "github.com/kaitencloud/kaiten/api/internal/modules/releases/events"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

// The races against the deletion of a Release. In each, a Feature has a live
// entry naming the Release before the race starts, so that the deletion has
// an entry to end.

// featureDeletionRounds is how many times a Release's deletion races a
// Feature's: the order that would have them wait for each other comes up
// rarely.
const featureDeletionRounds = 150

// releaseRound creates the Release of a round, under a slug no other round
// uses, and returns its slug.
func releaseRound(t *testing.T, prefix string, round int) string {
	t.Helper()
	slug := fmt.Sprintf("%s-%d", prefix, round)
	newRelease(t, slug, slug)
	return slug
}

// requireCarriedChains checks that each Feature's CARRIED entries tell a story
// that can happen: a Release is named before it is withdrawn or deleted, a
// withdrawn one is named again before it is withdrawn again, nothing follows
// the deletion of a Release, and none of deleted is left named. It returns how
// many entries there are.
func requireCarriedChains(t *testing.T, deleted []string, features ...string) int {
	t.Helper()
	total := 0
	for _, feature := range features {
		entries := history(t, feature)
		slices.Reverse(entries)
		live, gone := map[string]bool{}, map[string]bool{}
		for _, entry := range entries {
			if entry.Kind != schema.KindCarried {
				continue
			}
			total++
			slug := entry.Carried.Release.Slug
			require.False(t, gone[slug], "%s records %s after its deletion", feature, slug)
			switch entry.Carried.Action {
			case schema.LinkLinked:
				require.False(t, live[slug], "%s names %s, which is named already", feature, slug)
				live[slug] = true
			case schema.LinkUnlinked:
				require.True(t, live[slug], "%s withdraws %s, which is not named", feature, slug)
				live[slug] = false
			case schema.LinkDeleted:
				require.True(t, live[slug], "%s ends an entry of %s that is not live", feature, slug)
				live[slug], gone[slug] = false, true
			default:
				require.Fail(t, "an action a CARRIED entry does not have", "%s: %s", feature, entry.Carried.Action)
			}
		}
		for _, slug := range deleted {
			require.False(t, live[slug], "%s still names %s, which is deleted", feature, slug)
		}
	}
	return total
}

// requireNoLiveEntryWithoutItsRelease checks that no live entry is left on a
// deleted Release. The key empties the entry's release_id without refusing, so
// a forgotten one shows nowhere else.
func requireNoLiveEntryWithoutItsRelease(t *testing.T, round int) {
	t.Helper()
	var count int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT count(*) FROM feature_release_link WHERE organization_id = $1 AND release_id IS NULL AND ended_at IS NULL`,
		testDb.DefaultData.OrganizationID).Scan(&count))
	require.Zero(t, count, "round %d: a live entry outlived its Release", round)
}

// TestTheDeletionOfAReleaseRacingAChangeOfStageThatNamesIt: a change of stage
// that names the Release holds it before it holds the Feature, as the deletion
// does, so neither ever waits for the other in a circle. The change either
// records the Release or finds it gone.
func TestTheDeletionOfAReleaseRacingAChangeOfStageThatNamesIt(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	mark := markOutbox(t)
	var features, releases []string

	for round := range raceRounds {
		release := releaseRound(t, "staged", round)
		feature := fmt.Sprintf("staged-%d", round)
		newFeature(t, minimal(feature))
		linkRelease(t, feature, release)
		features, releases = append(features, feature), append(releases, release)

		gone := map[int][]string{http.StatusNotFound: {"ChangeFeatureStage.ReleaseNotFound"}}
		path := "/features/" + feature + "/change-stage"
		race(t, []racer{
			{name: "the deletion", method: http.MethodDelete, path: "/releases/" + release, status: http.StatusNoContent},
			{
				name: "a move naming it", method: http.MethodPost, path: path,
				payload: mustJSON(t, schema.FeatureStageChange{Stage: schema.Alpha, ReleaseSlug: ptr.To(release)}),
				status:  http.StatusOK, otherStatuses: gone,
			},
			{
				name: "another move naming it", method: http.MethodPost, path: path,
				payload: mustJSON(t, schema.FeatureStageChange{Stage: schema.Beta, ReleaseSlug: ptr.To(release)}),
				status:  http.StatusOK, otherStatuses: gone,
			},
		})

		require.False(t, releaseExists(t, release), "round %d", round)
		requireNoLiveEntryWithoutItsRelease(t, round)
	}

	entries := requireCarriedChains(t, releases, features...)
	require.Equal(t, 2*raceRounds, entries, "each Release was named, then deleted")
	names := eventNamesInOrderSince(t, mark)
	require.Equal(t, entries, countEvents(names, events.FeatureCarriedChanged.Name), "one event per entry")
	require.Equal(t, raceRounds, countEvents(names, releaseevents.ReleaseDeleted.Name))
}

// TestTheRefusedDeletionOfAReleaseRacingAChangeOfStageThatNamesIt: a deletion
// that is refused, the Release having been deployed, takes the same locks
// before it is, so it must not wait in a circle with a change of stage either.
// Nothing of it stays: the change is made and the entry is still live.
func TestTheRefusedDeletionOfAReleaseRacingAChangeOfStageThatNamesIt(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	var features []string

	for round := range raceRounds {
		release := fmt.Sprintf("deployed-%d", round)
		feature := fmt.Sprintf("deployed-%d", round)
		created := newRelease(t, release, release)
		newFeature(t, minimal(feature))
		linkRelease(t, feature, release)
		deployRelease(t, created.ID)
		features = append(features, feature)
		mark := markOutbox(t)

		race(t, []racer{
			{name: "the deletion", method: http.MethodDelete, path: "/releases/" + release, status: http.StatusConflict},
			{
				name: "a move naming it", method: http.MethodPost, path: "/features/" + feature + "/change-stage",
				payload: mustJSON(t, schema.FeatureStageChange{Stage: schema.Alpha, ReleaseSlug: ptr.To(release)}),
				status:  http.StatusOK,
			},
		})

		require.True(t, releaseExists(t, release), "round %d", round)
		require.Len(t, linkedReleases(t, feature, false), 1, "round %d: the entry is still live", round)
		require.Empty(t, announcedCarried(t, mark), "round %d: nothing ended, nothing announced", round)
	}

	require.Equal(t, raceRounds, requireCarriedChains(t, nil, features...), "only the entries made before the races")
}

// TestTheDeletionOfAReleaseRacingTheWritesOfItsEntries: a withdrawal, a naming
// again and the naming for a Feature that had none race the deletion. Each
// holds the Release before its Feature, as the deletion does.
func TestTheDeletionOfAReleaseRacingTheWritesOfItsEntries(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	mark := markOutbox(t)
	var features, releases []string

	for round := range raceRounds {
		release := releaseRound(t, "written", round)
		held, fresh := fmt.Sprintf("held-%d", round), fmt.Sprintf("fresh-%d", round)
		newFeature(t, minimal(held))
		newFeature(t, minimal(fresh))
		linkRelease(t, held, release)
		features, releases = append(features, held, fresh), append(releases, release)

		goneOnUnlink := map[int][]string{http.StatusNotFound: {"UnlinkFeatureFromRelease.ReleaseNotFound"}}
		goneOnLink := map[int][]string{http.StatusNotFound: {"LinkFeatureToRelease.ReleaseNotFound"}}
		race(t, []racer{
			{name: "the deletion", method: http.MethodDelete, path: "/releases/" + release, status: http.StatusNoContent},
			{name: "a withdrawal", method: http.MethodDelete, path: releaseLinkPath(held, release), status: http.StatusNoContent, otherStatuses: goneOnUnlink},
			{name: "a naming again", method: http.MethodPut, path: releaseLinkPath(held, release), status: http.StatusOK, otherStatuses: goneOnLink},
			{name: "a naming for a Feature that had none", method: http.MethodPut, path: releaseLinkPath(fresh, release), status: http.StatusOK, otherStatuses: goneOnLink},
		})

		require.False(t, releaseExists(t, release), "round %d", round)
		requireNoLiveEntryWithoutItsRelease(t, round)
		require.Zero(t, liveLinks(t, "feature_release_link"), "round %d", round)
	}

	entries := requireCarriedChains(t, releases, features...)
	names := eventNamesInOrderSince(t, mark)
	require.Equal(t, entries, countEvents(names, events.FeatureCarriedChanged.Name), "one event per entry")
	require.Equal(t, raceRounds, countEvents(names, releaseevents.ReleaseDeleted.Name))
}

// TestTwoDeletionsOfReleasesNamedForTheSameFeatures: two Releases are named for
// the same two Features, in opposite orders. Each deletion locks the Features in
// the order of their ids, whatever order the entries were made in, so the two
// never hold one Feature each and wait for the other's.
func TestTwoDeletionsOfReleasesNamedForTheSameFeatures(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	mark := markOutbox(t)
	var features, releases []string

	for round := range raceRounds {
		first, second := releaseRound(t, "first", round), releaseRound(t, "second", round)
		a, b := fmt.Sprintf("a-%d", round), fmt.Sprintf("b-%d", round)
		newFeature(t, minimal(a))
		newFeature(t, minimal(b))
		linkRelease(t, a, first)
		linkRelease(t, b, first)
		linkRelease(t, b, second)
		linkRelease(t, a, second)
		features, releases = append(features, a, b), append(releases, first, second)

		race(t, []racer{
			{name: "the deletion of the first", method: http.MethodDelete, path: "/releases/" + first, status: http.StatusNoContent},
			{name: "the deletion of the second", method: http.MethodDelete, path: "/releases/" + second, status: http.StatusNoContent},
		})

		require.False(t, releaseExists(t, first), "round %d", round)
		require.False(t, releaseExists(t, second), "round %d", round)
		requireNoLiveEntryWithoutItsRelease(t, round)
		require.Zero(t, liveLinks(t, "feature_release_link"), "round %d", round)
	}

	entries := requireCarriedChains(t, releases, features...)
	require.Equal(t, 8*raceRounds, entries, "four namings and four ends a round")
	names := eventNamesInOrderSince(t, mark)
	require.Equal(t, entries, countEvents(names, events.FeatureCarriedChanged.Name), "one event per entry")
	require.Equal(t, 2*raceRounds, countEvents(names, releaseevents.ReleaseDeleted.Name))
}

// TestTheDeletionOfAReleaseRacingTheDeletionOfItsFeatures: Features that never
// left PLANNED, one with a live entry and one whose entry has ended, are deleted
// while the Release is. Both deletions reach the same entries and history rows:
// the Release's locks the Features first, so they run one after the other.
func TestTheDeletionOfAReleaseRacingTheDeletionOfItsFeatures(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	mark := markOutbox(t)
	var kept, releases []string

	for round := range featureDeletionRounds {
		release := releaseRound(t, "going", round)
		live, ended, stays := fmt.Sprintf("live-%d", round), fmt.Sprintf("ended-%d", round), fmt.Sprintf("stays-%d", round)
		for _, slug := range []string{live, ended, stays} {
			newFeature(t, minimal(slug))
			linkRelease(t, slug, release)
		}
		unlinkRelease(t, ended, release)
		kept, releases = append(kept, stays), append(releases, release)

		race(t, []racer{
			{name: "the deletion of the Release", method: http.MethodDelete, path: "/releases/" + release, status: http.StatusNoContent},
			{name: "the deletion of a Feature that names it", method: http.MethodDelete, path: "/features/" + live, status: http.StatusNoContent},
			{name: "the deletion of a Feature that named it", method: http.MethodDelete, path: "/features/" + ended, status: http.StatusNoContent},
		})

		require.False(t, releaseExists(t, release), "round %d", round)
		requireNoLiveEntryWithoutItsRelease(t, round)
		require.Zero(t, liveLinks(t, "feature_release_link"), "round %d", round)
	}

	require.Equal(t, 2*featureDeletionRounds, requireCarriedChains(t, releases, kept...), "each kept Feature: named, then deleted")
	names := eventNamesInOrderSince(t, mark)
	require.Equal(t, featureDeletionRounds, countEvents(names, releaseevents.ReleaseDeleted.Name))
	require.Equal(t, 2*featureDeletionRounds, countEvents(names, events.FeatureDeleted.Name))
	// Three namings and a withdrawal a round, the end of the kept Feature's
	// entry, and the end of the deleted one's when the Release's deletion came
	// first.
	carried := countEvents(names, events.FeatureCarriedChanged.Name)
	require.GreaterOrEqual(t, carried, 5*featureDeletionRounds, "one event per entry")
	require.LessOrEqual(t, carried, 6*featureDeletionRounds, "one event per entry")
}
