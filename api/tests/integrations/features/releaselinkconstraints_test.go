package features_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// release inserts a Release of the default organization and returns its id.
func (f linkFixture) release(slug, version string) uuid.UUID {
	f.t.Helper()
	id := uuid.New()
	require.NoError(f.t, f.exec(`INSERT INTO release (id, organization_id, slug, version, created_by_id)
	                             VALUES ($1, $2, $3, $4, $5)`, id, f.organizationID, slug, version, f.userID))
	return id
}

// insertReleaseLink writes a row of feature_release_link: the columns every row
// has, as insertFlagLink does, then the given ones.
func (f linkFixture) insertReleaseLink(featureID uuid.UUID, columns, values string, args ...any) error {
	f.t.Helper()
	return f.exec(`INSERT INTO feature_release_link (organization_id, feature_id, linked_by_id, linked_at`+columns+`)
	               VALUES ($1, $2, $3, now()`+values+`)`, append([]any{f.organizationID, featureID, f.userID}, args...)...)
}

// TestTheDatabaseBacksUpTheReleaseEntries checks the constraints of
// feature_release_link, the history entries of kind CARRIED that are accepted,
// and the foreign keys that outlive a Release. What that kind refuses is with
// the other refusals of the history, in TestTheDatabaseBacksUpTheRules.
func TestTheDatabaseBacksUpTheReleaseEntries(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

	t.Run("OnAnEntry", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("release-entry-rules")
		release := f.release("release-entry-rules", "1.0.0")

		// An end is whole: its date, its author, how it ended and the copy of
		// the Release's slug and version, all or none.
		const (
			ended = "ended_check"
			as    = "ended_as_check"
			at    = "ended_at_check"
		)
		for name, c := range map[string]struct{ columns, values, constraint string }{
			"AnEndWithoutItsAuthor":       {", ended_at, ended_as, release_slug, release_version", ", now(), 'UNLINKED', 'v', '1'", ended},
			"AnEndWithoutItsDate":         {", ended_by_id, ended_as, release_slug, release_version", ", $4, 'UNLINKED', 'v', '1'", ended},
			"AnEndWithoutHowItEnded":      {", ended_at, ended_by_id, release_slug, release_version", ", now(), $4, 'v', '1'", ended},
			"AnEndWithoutTheSlugCopy":     {", ended_at, ended_by_id, ended_as, release_version", ", now(), $4, 'UNLINKED', '1'", ended},
			"AnEndWithoutTheVersionCopy":  {", ended_at, ended_by_id, ended_as, release_slug", ", now(), $4, 'UNLINKED', 'v'", ended},
			"AnAuthorOfAnEndOfALiveEntry": {", ended_by_id", ", $4", ended},
			"AnEndKindOfALiveEntry":       {", ended_as", ", 'UNLINKED'", ended},
			"ACopyOnALiveEntry":           {", release_slug, release_version", ", 'v', '1'", ended},
			"AnEndAsLinked":               {", ended_at, ended_by_id, ended_as, release_slug, release_version", ", now(), $4, 'LINKED', 'v', '1'", as},
			"AnEndAsARoleChange":          {", ended_at, ended_by_id, ended_as, release_slug, release_version", ", now(), $4, 'ROLE_CHANGED', 'v', '1'", as},
			"AnEndBeforeTheLink":          {", ended_at, ended_by_id, ended_as, release_slug, release_version", ", now() - interval '1 second', $4, 'UNLINKED', 'v', '1'", at},
		} {
			t.Run(name, func(t *testing.T) {
				requireRefusedBy(t, f.insertReleaseLink(feature, c.columns, c.values, argsFor(f, c.values)...), "feature_release_link_"+c.constraint)
			})
		}
		requireNotNull(t, f.exec(`INSERT INTO feature_release_link (organization_id, feature_id, linked_by_id)
		                          VALUES ($1, $2, $3)`, f.organizationID, feature, f.userID), "linked_at")
		requireNotNull(t, f.exec(`INSERT INTO feature_release_link (organization_id, feature_id, linked_at)
		                          VALUES ($1, $2, now())`, f.organizationID, feature), "linked_by_id")
		require.Zero(t, f.count(`SELECT count(*) FROM feature_release_link WHERE feature_id = $1`, feature), "the refusals stored nothing")

		// What the constraints let through: a live entry, and an end by an
		// unlink or by a deletion, on the instant of the link included.
		require.NoError(t, f.insertReleaseLink(feature, ", release_id", ", $4", release))
		for _, as := range []string{"UNLINKED", "DELETED"} {
			require.NoError(t, f.insertReleaseLink(feature, ", release_id, ended_at, ended_by_id, ended_as, release_slug, release_version",
				", $4, now(), $3, $5, 'v', '1'", release, as))
		}
		require.NoError(t, f.insertReleaseLink(feature, ", ended_at, ended_by_id, ended_as, release_slug, release_version", ", now(), $3, 'UNLINKED', 'v', '1'"))
	})

	t.Run("AReleaseIsNamedOnceForAFeatureAtATime", func(t *testing.T) {
		f := newLinkFixture(t)
		first, second := f.feature("first-carried"), f.feature("second-carried")
		spring, summer := f.release("spring", "2.0.0"), f.release("summer", "3.0.0")
		require.NoError(t, f.insertReleaseLink(first, ", release_id", ", $4", spring))

		// A second live entry of the pair.
		requireRefusedBy(t, f.insertReleaseLink(first, ", release_id", ", $4", spring), "uq_feature_release_link_live_pair")

		// Many to many: another Feature may name the Release, and a Feature may
		// name another one.
		require.NoError(t, f.insertReleaseLink(second, ", release_id", ", $4", spring))
		require.NoError(t, f.insertReleaseLink(first, ", release_id", ", $4", summer))
		requireRefusedBy(t, f.insertReleaseLink(second, ", release_id", ", $4", spring), "uq_feature_release_link_live_pair")

		// An ended entry does not block a new one.
		require.NoError(t, f.exec(`UPDATE feature_release_link SET ended_at = now(), ended_by_id = $3, ended_as = 'UNLINKED', release_slug = 'spring', release_version = '2.0.0'
		                           WHERE feature_id = $1 AND release_id = $2`, first, spring, f.userID))
		require.NoError(t, f.insertReleaseLink(first, ", release_id", ", $4", spring))
		requireRefusedBy(t, f.insertReleaseLink(first, ", release_id", ", $4", spring), "uq_feature_release_link_live_pair")
		require.Equal(t, 2, f.count(`SELECT count(*) FROM feature_release_link WHERE feature_id = $1 AND release_id = $2`, first, spring))
	})

	t.Run("AFeatureOrAReleaseOfAnotherOrganizationIsRefused", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("release-tenancy-rules")
		neighbour, _ := newNeighbourOrganization(t)
		var release uuid.UUID
		require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
			`INSERT INTO release (organization_id, slug, version, created_by_id) VALUES ($1, 'foreign', '9.0.0', $2) RETURNING id`,
			neighbour, f.userID).Scan(&release))

		requireRefusedBy(t, f.insertReleaseLink(feature, ", release_id", ", $4", release), "feature_release_link_release_id_fkey")
		// The Feature of this organization, in an entry of the neighbour.
		foreign := f
		foreign.organizationID = neighbour
		requireRefusedBy(t, foreign.insertReleaseLink(feature, ", release_id", ", $4", release), "feature_release_link_feature_id_fkey")
	})

	// A Release is deleted while entries name it: the row stays, the id is
	// emptied, the copy is untouched, and the row still belongs to its
	// organization.
	t.Run("TheDeletionOfAReleaseLeavesItsEntries", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("release-deleted")
		ended, live := f.release("release-ended", "4.0.0"), f.release("release-live", "5.0.0")
		require.NoError(t, f.insertReleaseLink(feature, ", release_id, ended_at, ended_by_id, ended_as, release_slug, release_version",
			", $4, now(), $3, 'UNLINKED', 'release-ended', '4.0.0'", ended))
		require.NoError(t, f.insertReleaseLink(feature, ", release_id", ", $4", live))
		for _, release := range []struct {
			id            uuid.UUID
			slug, version string
		}{{ended, "release-ended", "4.0.0"}, {live, "release-live", "5.0.0"}} {
			require.NoError(t, f.exec(`INSERT INTO feature_history (organization_id, feature_id, created_by_id, created_at, kind, link_action, release_id, release_slug, release_version)
			                           VALUES ($1, $2, $3, now(), 'CARRIED', 'LINKED', $4, $5, $6)`,
				f.organizationID, feature, f.userID, release.id, release.slug, release.version))
		}

		require.NoError(t, f.exec(`DELETE FROM release WHERE id IN ($1, $2)`, ended, live))

		require.Equal(t, 2, f.count(`SELECT count(*) FROM feature_release_link WHERE feature_id = $1 AND organization_id = $2 AND release_id IS NULL`, feature, f.organizationID))
		require.Equal(t, 1, f.count(`SELECT count(*) FROM feature_release_link WHERE feature_id = $1 AND release_slug = 'release-ended' AND release_version = '4.0.0' AND ended_as = 'UNLINKED'`, feature))
		require.Equal(t, 2, f.count(`SELECT count(*) FROM feature_history WHERE feature_id = $1 AND organization_id = $2 AND kind = 'CARRIED' AND release_id IS NULL AND release_slug IN ('release-ended', 'release-live')`, feature, f.organizationID))
		require.Equal(t, 1, f.count(`SELECT count(*) FROM feature_history WHERE feature_id = $1 AND release_slug = 'release-ended' AND release_version = '4.0.0'`, feature))
	})

	t.Run("TheCarriedEntriesAreAccepted", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("carried-accepted")
		release := f.release("carried-release", "6.0.0")
		for _, action := range []string{"LINKED", "UNLINKED", "DELETED"} {
			require.NoError(t, f.exec(`INSERT INTO feature_history (organization_id, feature_id, created_by_id, created_at, kind, link_action, release_id, release_slug, release_version)
			                           VALUES ($1, $2, $3, now(), 'CARRIED', '`+action+`', $4, 'carried-release', '6.0.0')`,
				f.organizationID, feature, f.userID, release))
		}
		// Without the id, as once the Release is gone.
		require.NoError(t, f.exec(`INSERT INTO feature_history (organization_id, feature_id, created_by_id, created_at, kind, link_action, release_slug, release_version)
		                           VALUES ($1, $2, $3, now(), 'CARRIED', 'DELETED', 'carried-release', '6.0.0')`,
			f.organizationID, feature, f.userID))
		// Four entries of the kind and the STAGE entry that created the Feature.
		require.Equal(t, 5, historyRows(t, feature))
	})

	t.Run("TheDeletionOfAFeatureTakesItsEntries", func(t *testing.T) {
		f := newLinkFixture(t)
		feature, other := f.feature("carried-feature-deleted"), f.feature("carried-feature-kept")
		release := f.release("kept-release", "7.0.0")
		// A live and an ended entry, and an entry of the history.
		require.NoError(t, f.insertReleaseLink(feature, ", release_id", ", $4", release))
		require.NoError(t, f.insertReleaseLink(feature, ", ended_at, ended_by_id, ended_as, release_slug, release_version", ", now(), $3, 'UNLINKED', 'old', '0.1.0'"))
		require.NoError(t, f.insertReleaseLink(other, ", release_id", ", $4", release))
		require.NoError(t, f.exec(`INSERT INTO feature_history (organization_id, feature_id, created_by_id, created_at, kind, link_action, release_id, release_slug, release_version)
		                           VALUES ($1, $2, $3, now(), 'CARRIED', 'LINKED', $4, 'kept-release', '7.0.0')`, f.organizationID, feature, f.userID, release))

		require.NoError(t, f.exec(`DELETE FROM feature WHERE id = $1`, feature))

		require.Zero(t, f.count(`SELECT count(*) FROM feature_release_link WHERE feature_id = $1`, feature))
		require.Zero(t, historyRows(t, feature))
		// The Release is not touched, and another Feature keeps its entry.
		require.Equal(t, 1, f.count(`SELECT count(*) FROM release WHERE id = $1`, release))
		require.Equal(t, 1, f.count(`SELECT count(*) FROM feature_release_link WHERE feature_id = $1`, other))
	})
}
