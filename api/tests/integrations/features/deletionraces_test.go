package features_test

import (
	"fmt"
	"net/http"
	"slices"
	"sync"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// raceRounds is how many times each race is run: a race that depends on who
// gets a lock first shows a different order on most rounds.
const raceRounds = 20

// racer is one request of a race and the answers it may get: its status, and
// for each other status the codes it may carry. Anything else, a 500 above all, is a
// failure.
type racer struct {
	name          string
	method, path  string
	payload       []byte
	status        int
	otherStatuses map[int][]string
}

// race sends every request at once, held back until all are ready, and checks
// each answered one of the answers it documents.
func race(t *testing.T, racers []racer) {
	t.Helper()
	answers := make([]sent, len(racers))
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i, r := range racers {
		wg.Go(func() {
			<-start
			answers[i] = send(testServer, r.method, r.path, r.payload)
		})
	}
	close(start)
	wg.Wait()

	for i, r := range racers {
		answer := answers[i]
		require.NoError(t, answer.err, r.name)
		require.NotEqual(t, http.StatusInternalServerError, answer.status, "%s: %s", r.name, answer.body)
		if answer.status == r.status {
			continue
		}
		codes, documented := r.otherStatuses[answer.status]
		require.True(t, documented, "%s answered %d, which it does not document: %s", r.name, answer.status, answer.body)
		require.Contains(t, codes, decode[apierrors.Problem](t, answer.body).Code, "%s: %s", r.name, answer.body)
	}
}

// requireFlagChains checks that each Feature's FLAG_LINK entries tell a story
// that can happen: a link is made before it changes role or ends, an ended
// link is made again before it changes, and nothing is left live now the flags
// are gone. It returns how many entries there are.
func requireFlagChains(t *testing.T, features ...string) int {
	t.Helper()
	total := 0
	for _, feature := range features {
		entries := history(t, feature)
		slices.Reverse(entries)
		live := false
		for _, entry := range entries {
			if entry.Kind != schema.KindFlagLink {
				continue
			}
			total++
			switch entry.FlagLink.Action {
			case schema.LinkLinked:
				require.False(t, live, "%s links a flag that is linked already", feature)
				live = true
			case schema.LinkRoleChanged:
				require.True(t, live, "%s changes the role of a link that is not live", feature)
			case schema.LinkUnlinked, schema.LinkDeleted:
				require.True(t, live, "%s ends a link that is not live", feature)
				live = false
			}
		}
		require.False(t, live, "%s still has a live link to a flag that is deleted", feature)
	}
	return total
}

// requireEntitlementChains is requireFlagChains for the links to entitlements.
func requireEntitlementChains(t *testing.T, features ...string) int {
	t.Helper()
	total := 0
	for _, feature := range features {
		entries := history(t, feature)
		slices.Reverse(entries)
		live := false
		for _, entry := range entries {
			if entry.Kind != schema.KindEntitlementLink {
				continue
			}
			total++
			switch entry.EntitlementLink.Action {
			case schema.LinkLinked:
				require.False(t, live, "%s links an entitlement that is linked already", feature)
				live = true
			case schema.LinkUnlinked, schema.LinkDeleted:
				require.True(t, live, "%s ends a link that is not live", feature)
				live = false
			}
		}
		require.False(t, live, "%s still has a live link to an entitlement that is deleted", feature)
	}
	return total
}

func liveLinks(t *testing.T, table string) int {
	t.Helper()
	var count int
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		fmt.Sprintf(`SELECT count(*) FROM %s WHERE organization_id = $1 AND ended_at IS NULL`, table), testDb.DefaultData.OrganizationID).Scan(&count))
	return count
}

func countEvents(added []string, name string) int {
	count := 0
	for _, added := range added {
		if added == name {
			count++
		}
	}
	return count
}

// TestTheDeletionOfAFlagRacingTheWritesOfItsLinks: a change of role, an unlink
// and two links of other Features race the deletion of the flag, twenty times.
// A write holds the flag before it holds its Feature, as the deletion does, so
// none of them waits for another in a circle: no request ever answers a server
// error, each answers one of its documented answers, and once they are all
// done the flag is gone and no live link names it. Every Feature's history
// tells a story that can happen, and each of its entries was announced.
func TestTheDeletionOfAFlagRacingTheWritesOfItsLinks(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	mark := markOutbox(t)
	var features []string

	for round := range raceRounds {
		flag := fmt.Sprintf("flag-%d", round)
		held, other, third := fmt.Sprintf("held-%d", round), fmt.Sprintf("other-%d", round), fmt.Sprintf("third-%d", round)
		for _, slug := range []string{held, other, third} {
			newFeature(t, minimal(slug))
		}
		features = append(features, held, other, third)
		newFlag(t, flag)
		linkFlag(t, held, flag, role(schema.RoleGating))

		gone := []string{"LinkFeatureToFlag.FlagNotFound"}
		// A PUT sets the link: once the unlink has ended it, a change of role is
		// a link again, which is refused when another Feature has taken the flag
		// since.
		elsewhere := map[int][]string{http.StatusNotFound: gone, http.StatusConflict: {"LinkFeatureToFlag.FlagLinkedElsewhere"}}
		race(t, []racer{
			{name: "the deletion", method: http.MethodDelete, path: "/feature-flags/" + flag, status: http.StatusNoContent},
			{
				name: "a change of role", method: http.MethodPut, path: flagLinkPath(held, flag), payload: mustJSON(t, roleBody(schema.RoleRollout)),
				status: http.StatusOK, otherStatuses: elsewhere,
			},
			{
				name: "another change of role", method: http.MethodPut, path: flagLinkPath(held, flag), payload: mustJSON(t, roleBody(schema.RoleKillSwitch)),
				status: http.StatusOK, otherStatuses: elsewhere,
			},
			{
				name: "an unlink", method: http.MethodDelete, path: flagLinkPath(held, flag),
				status: http.StatusNoContent, otherStatuses: map[int][]string{http.StatusNotFound: {"UnlinkFeatureFromFlag.FlagNotFound", "UnlinkFeatureFromFlag.NotLinked"}},
			},
			{
				name: "a link of another Feature", method: http.MethodPut, path: flagLinkPath(other, flag), payload: mustJSON(t, roleBody(schema.RoleABTest)),
				status: http.StatusOK, otherStatuses: elsewhere,
			},
			{
				name: "a link of a third Feature", method: http.MethodPut, path: flagLinkPath(third, flag),
				status: http.StatusOK, otherStatuses: elsewhere,
			},
		})

		require.False(t, flagExists(t, flag), "round %d", round)
		require.Zero(t, liveLinks(t, "feature_flag_link"), "round %d: a live link outlived its flag", round)
	}

	entries := requireFlagChains(t, features...)
	names := eventNamesInOrderSince(t, mark)
	require.Equal(t, entries, countEvents(names, events.FeatureLinkedFlagsChanged.Name), "one event per entry")
	require.Equal(t, raceRounds, countEvents(names, "FEATURE_FLAG_DELETED"))
}

// TestTheDeletionOfAnEntitlementRacingTheWritesOfItsLinks: unlinks, a link
// again and the link of a Feature that had none race the deletion of an
// entitlement linked to three Features, twenty times. The same must hold: no
// server error, only documented answers, the entitlement gone and no live link
// left naming it, every Feature's history a story that can happen and every
// entry announced.
func TestTheDeletionOfAnEntitlementRacingTheWritesOfItsLinks(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	mark := markOutbox(t)
	var features []string

	for round := range raceRounds {
		entitlement := fmt.Sprintf("entitlement-%d", round)
		first, second, third, fresh := fmt.Sprintf("first-%d", round), fmt.Sprintf("second-%d", round), fmt.Sprintf("third-%d", round), fmt.Sprintf("fresh-%d", round)
		for _, slug := range []string{first, second, third, fresh} {
			newFeature(t, minimal(slug))
		}
		features = append(features, first, second, third, fresh)
		newEntitlement(t, entitlement)
		for _, slug := range []string{first, second, third} {
			linkEntitlement(t, slug, entitlement)
		}

		goneOnUnlink := map[int][]string{http.StatusNotFound: {"UnlinkFeatureFromEntitlement.EntitlementNotFound", "UnlinkFeatureFromEntitlement.NotLinked"}}
		goneOnLink := map[int][]string{http.StatusNotFound: {"LinkFeatureToEntitlement.EntitlementNotFound"}}
		race(t, []racer{
			{name: "the deletion", method: http.MethodDelete, path: "/entitlements/" + entitlement, status: http.StatusNoContent},
			{name: "an unlink of the first", method: http.MethodDelete, path: entitlementLinkPath(first, entitlement), status: http.StatusNoContent, otherStatuses: goneOnUnlink},
			{name: "an unlink of the second", method: http.MethodDelete, path: entitlementLinkPath(second, entitlement), status: http.StatusNoContent, otherStatuses: goneOnUnlink},
			{name: "a link of the first again", method: http.MethodPut, path: entitlementLinkPath(first, entitlement), status: http.StatusOK, otherStatuses: goneOnLink},
			{name: "a link of the third, already linked", method: http.MethodPut, path: entitlementLinkPath(third, entitlement), status: http.StatusOK, otherStatuses: goneOnLink},
			{name: "a link of a Feature that had none", method: http.MethodPut, path: entitlementLinkPath(fresh, entitlement), status: http.StatusOK, otherStatuses: goneOnLink},
		})

		require.False(t, entitlementExists(t, entitlement), "round %d", round)
		require.Zero(t, liveLinks(t, "feature_entitlement_link"), "round %d: a live link outlived its entitlement", round)
	}

	entries := requireEntitlementChains(t, features...)
	names := eventNamesInOrderSince(t, mark)
	require.Equal(t, entries, countEvents(names, events.FeatureLinkedEntitlementsChanged.Name), "one event per entry")
	require.Equal(t, raceRounds, countEvents(names, "ENTITLEMENT_DELETED"))
}
