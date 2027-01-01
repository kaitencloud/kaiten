package features_test

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// linkFixture is what the tests of the link tables share: Features, flags and
// entitlements of the default organization, written by raw SQL. The use cases
// that link and unlink come later; these tests check what the database holds
// whatever writes to it.
type linkFixture struct {
	t              *testing.T
	organizationID uuid.UUID
	userID         uuid.UUID
}

func newLinkFixture(t *testing.T) linkFixture {
	t.Helper()
	return linkFixture{t: t, organizationID: testDb.DefaultData.OrganizationID, userID: testDb.DefaultData.UserID}
}

func (f linkFixture) exec(statement string, args ...any) error {
	f.t.Helper()
	_, err := testServer.Dependencies.DB.Exec(f.t.Context(), statement, args...)
	return err
}

func (f linkFixture) count(statement string, args ...any) int {
	f.t.Helper()
	var count int
	require.NoError(f.t, testServer.Dependencies.DB.QueryRow(f.t.Context(), statement, args...).Scan(&count))
	return count
}

// flag inserts a boolean flag and returns its id.
func (f linkFixture) flag(slug string) uuid.UUID {
	f.t.Helper()
	id := uuid.New()
	require.NoError(f.t, f.exec(`INSERT INTO feature_flags (id, type, variants, name, slug, enabled, event_name, organization_id, default_variant)
	                             VALUES ($1, 'boolean', '{}'::jsonb, $2, $2, true, $3, $4, 'false'::jsonb)`,
		id, slug, "flag."+slug, f.organizationID))
	return id
}

// entitlement inserts a boolean entitlement and returns its id.
func (f linkFixture) entitlement(slug string) uuid.UUID {
	f.t.Helper()
	id := uuid.New()
	require.NoError(f.t, f.exec(`INSERT INTO entitlement (id, organization_id, name, slug, type)
	                             VALUES ($1, $2, $3, $3, 'BOOLEAN')`, id, f.organizationID, slug))
	return id
}

// feature creates a Feature through the API and returns its id.
func (f linkFixture) feature(slug string) uuid.UUID {
	f.t.Helper()
	return newFeature(f.t, minimal(slug)).ID
}

// insertFlagLink writes a row of feature_flag_link: the columns every row has
// (organization, Feature, author, and linked_at, which is now), then the given
// ones.
func (f linkFixture) insertFlagLink(featureID uuid.UUID, columns, values string, args ...any) error {
	f.t.Helper()
	return f.exec(`INSERT INTO feature_flag_link (organization_id, feature_id, linked_by_id, linked_at`+columns+`)
	               VALUES ($1, $2, $3, now()`+values+`)`, append([]any{f.organizationID, featureID, f.userID}, args...)...)
}

func (f linkFixture) insertEntitlementLink(featureID uuid.UUID, columns, values string, args ...any) error {
	f.t.Helper()
	return f.exec(`INSERT INTO feature_entitlement_link (organization_id, feature_id, linked_by_id, linked_at`+columns+`)
	               VALUES ($1, $2, $3, now()`+values+`)`, append([]any{f.organizationID, featureID, f.userID}, args...)...)
}

// TestTheDatabaseBacksUpTheLinks checks the constraints of the two link
// tables, of the history entries of a link, and of the foreign keys that
// outlive the objects a link names.
func TestTheDatabaseBacksUpTheLinks(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

	t.Run("OnAFlagLink", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("flag-link-rules")
		flag := f.flag("flag-link-rules")

		// An end is whole: its date, its author, how it ended and the copy of
		// the flag's slug and name, all or none.
		const (
			ended = "ended_check"
			as    = "ended_as_check"
			at    = "ended_at_check"
		)
		for name, c := range map[string]struct{ columns, values, constraint string }{
			"AnEndWithoutItsAuthor":      {", ended_at, ended_as, flag_slug, flag_name", ", now(), 'UNLINKED', 'a', 'A'", ended},
			"AnEndWithoutItsDate":        {", ended_by_id, ended_as, flag_slug, flag_name", ", $4, 'UNLINKED', 'a', 'A'", ended},
			"AnEndWithoutHowItEnded":     {", ended_at, ended_by_id, flag_slug, flag_name", ", now(), $4, 'a', 'A'", ended},
			"AnEndWithoutTheSlugCopy":    {", ended_at, ended_by_id, ended_as, flag_name", ", now(), $4, 'UNLINKED', 'A'", ended},
			"AnEndWithoutTheNameCopy":    {", ended_at, ended_by_id, ended_as, flag_slug", ", now(), $4, 'UNLINKED', 'a'", ended},
			"AnAuthorOfAnEndOfALiveLink": {", ended_by_id", ", $4", ended},
			"AnEndKindOfALiveLink":       {", ended_as", ", 'UNLINKED'", ended},
			"ACopyOnALiveLink":           {", flag_slug, flag_name", ", 'a', 'A'", ended},
			"AnEndAsLinked":              {", ended_at, ended_by_id, ended_as, flag_slug, flag_name", ", now(), $4, 'LINKED', 'a', 'A'", as},
			"AnEndAsARoleChange":         {", ended_at, ended_by_id, ended_as, flag_slug, flag_name", ", now(), $4, 'ROLE_CHANGED', 'a', 'A'", as},
			"AnEndBeforeTheLink":         {", ended_at, ended_by_id, ended_as, flag_slug, flag_name", ", now() - interval '1 second', $4, 'UNLINKED', 'a', 'A'", at},
		} {
			t.Run(name, func(t *testing.T) {
				requireRefusedBy(t, f.insertFlagLink(feature, c.columns, c.values, argsFor(f, c.values)...), "feature_flag_link_"+c.constraint)
			})
		}
		// An unknown role is no role.
		require.Error(t, f.insertFlagLink(feature, ", role", ", 'OBSERVER'"))
		require.Zero(t, f.count(`SELECT count(*) FROM feature_flag_link WHERE feature_id = $1`, feature), "the refusals stored nothing")

		// What the constraints let through: a live link, with or without a
		// role, and an end by an unlink or by a deletion.
		for _, role := range []string{"GATING", "ROLLOUT", "AB_TEST", "KILL_SWITCH"} {
			require.NoError(t, f.insertFlagLink(feature, ", flag_id, role", ", $4, $5", f.flag("role-"+role), role))
		}
		require.NoError(t, f.insertFlagLink(feature, ", flag_id", ", $4", f.flag("no-role")))
		for _, as := range []string{"UNLINKED", "DELETED"} {
			require.NoError(t, f.insertFlagLink(feature, ", flag_id, ended_at, ended_by_id, ended_as, flag_slug, flag_name",
				", $4, now(), $3, $5, 'a', 'A'", flag, as))
		}
		// An end on the instant of the link is not before it.
		require.NoError(t, f.insertFlagLink(feature, ", ended_at, ended_by_id, ended_as, flag_slug, flag_name", ", now(), $3, 'UNLINKED', 'a', 'A'"))
	})

	t.Run("AFlagServesOneFeatureAtATime", func(t *testing.T) {
		f := newLinkFixture(t)
		first, second := f.feature("first-served"), f.feature("second-served")
		flag := f.flag("served-once")
		require.NoError(t, f.insertFlagLink(first, ", flag_id", ", $4", flag))

		// A second live link of the pair, and a live link of another Feature.
		requireRefusedBy(t, f.insertFlagLink(first, ", flag_id", ", $4", flag), "uq_feature_flag_link_live_flag")
		requireRefusedBy(t, f.insertFlagLink(second, ", flag_id", ", $4", flag), "uq_feature_flag_link_live_flag")

		// A Feature has several flags.
		require.NoError(t, f.insertFlagLink(first, ", flag_id", ", $4", f.flag("another-served")))

		// An ended link does not block a new one, for the same Feature or for
		// another, and the new one blocks again.
		require.NoError(t, f.exec(`UPDATE feature_flag_link SET ended_at = now(), ended_by_id = $2, ended_as = 'UNLINKED', flag_slug = 'served-once', flag_name = 'Served once'
		                           WHERE flag_id = $1`, flag, f.userID))
		require.NoError(t, f.insertFlagLink(second, ", flag_id", ", $4", flag))
		requireRefusedBy(t, f.insertFlagLink(first, ", flag_id", ", $4", flag), "uq_feature_flag_link_live_flag")
		require.NoError(t, f.exec(`UPDATE feature_flag_link SET ended_at = now(), ended_by_id = $2, ended_as = 'UNLINKED', flag_slug = 'served-once', flag_name = 'Served once'
		                           WHERE flag_id = $1 AND ended_at IS NULL`, flag, f.userID))
		require.NoError(t, f.insertFlagLink(first, ", flag_id", ", $4", flag))
		require.Equal(t, 3, f.count(`SELECT count(*) FROM feature_flag_link WHERE flag_id = $1`, flag))
	})

	t.Run("OnAnEntitlementLink", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("entitlement-link-rules")
		entitlement := f.entitlement("entitlement-link-rules")

		const (
			ended = "ended_check"
			as    = "ended_as_check"
			at    = "ended_at_check"
		)
		for name, c := range map[string]struct{ columns, values, constraint string }{
			"AnEndWithoutItsAuthor":      {", ended_at, ended_as, entitlement_slug, entitlement_name", ", now(), 'UNLINKED', 'e', 'E'", ended},
			"AnEndWithoutItsDate":        {", ended_by_id, ended_as, entitlement_slug, entitlement_name", ", $4, 'UNLINKED', 'e', 'E'", ended},
			"AnEndWithoutHowItEnded":     {", ended_at, ended_by_id, entitlement_slug, entitlement_name", ", now(), $4, 'e', 'E'", ended},
			"AnEndWithoutTheSlugCopy":    {", ended_at, ended_by_id, ended_as, entitlement_name", ", now(), $4, 'UNLINKED', 'E'", ended},
			"AnEndWithoutTheNameCopy":    {", ended_at, ended_by_id, ended_as, entitlement_slug", ", now(), $4, 'UNLINKED', 'e'", ended},
			"AnAuthorOfAnEndOfALiveLink": {", ended_by_id", ", $4", ended},
			"ACopyOnALiveLink":           {", entitlement_slug, entitlement_name", ", 'e', 'E'", ended},
			"AnEndAsLinked":              {", ended_at, ended_by_id, ended_as, entitlement_slug, entitlement_name", ", now(), $4, 'LINKED', 'e', 'E'", as},
			"AnEndAsARoleChange":         {", ended_at, ended_by_id, ended_as, entitlement_slug, entitlement_name", ", now(), $4, 'ROLE_CHANGED', 'e', 'E'", as},
			"AnEndBeforeTheLink":         {", ended_at, ended_by_id, ended_as, entitlement_slug, entitlement_name", ", now() - interval '1 second', $4, 'UNLINKED', 'e', 'E'", at},
		} {
			t.Run(name, func(t *testing.T) {
				requireRefusedBy(t, f.insertEntitlementLink(feature, c.columns, c.values, argsFor(f, c.values)...), "feature_entitlement_link_"+c.constraint)
			})
		}
		require.Zero(t, f.count(`SELECT count(*) FROM feature_entitlement_link WHERE feature_id = $1`, feature), "the refusals stored nothing")

		for _, as := range []string{"UNLINKED", "DELETED"} {
			require.NoError(t, f.insertEntitlementLink(feature, ", entitlement_id, ended_at, ended_by_id, ended_as, entitlement_slug, entitlement_name",
				", $4, now(), $3, $5, 'e', 'E'", entitlement, as))
		}
		require.NoError(t, f.insertEntitlementLink(feature, ", ended_at, ended_by_id, ended_as, entitlement_slug, entitlement_name", ", now(), $3, 'UNLINKED', 'e', 'E'"))
	})

	t.Run("AnEntitlementIsLinkedOnceToAFeatureAtATime", func(t *testing.T) {
		f := newLinkFixture(t)
		first, second := f.feature("first-gated"), f.feature("second-gated")
		seats, sso := f.entitlement("seats"), f.entitlement("sso")
		require.NoError(t, f.insertEntitlementLink(first, ", entitlement_id", ", $4", seats))

		// A second live link of the pair.
		requireRefusedBy(t, f.insertEntitlementLink(first, ", entitlement_id", ", $4", seats), "uq_feature_entitlement_link_live_pair")

		// The entitlement is many to many with Features: another Feature may
		// link it too, and a Feature may link another entitlement.
		require.NoError(t, f.insertEntitlementLink(second, ", entitlement_id", ", $4", seats))
		require.NoError(t, f.insertEntitlementLink(first, ", entitlement_id", ", $4", sso))
		requireRefusedBy(t, f.insertEntitlementLink(second, ", entitlement_id", ", $4", seats), "uq_feature_entitlement_link_live_pair")

		// An ended link does not block a new one.
		require.NoError(t, f.exec(`UPDATE feature_entitlement_link SET ended_at = now(), ended_by_id = $3, ended_as = 'UNLINKED', entitlement_slug = 'seats', entitlement_name = 'Seats'
		                           WHERE feature_id = $1 AND entitlement_id = $2`, first, seats, f.userID))
		require.NoError(t, f.insertEntitlementLink(first, ", entitlement_id", ", $4", seats))
		requireRefusedBy(t, f.insertEntitlementLink(first, ", entitlement_id", ", $4", seats), "uq_feature_entitlement_link_live_pair")
		require.Equal(t, 2, f.count(`SELECT count(*) FROM feature_entitlement_link WHERE feature_id = $1 AND entitlement_id = $2`, first, seats))
	})

	t.Run("AFlagOrAnEntitlementOfAnotherOrganizationIsRefused", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("tenancy-rules")
		neighbour, _ := newNeighbourOrganization(t)
		var flag, entitlement uuid.UUID
		require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
			`INSERT INTO feature_flags (type, variants, name, slug, enabled, event_name, organization_id, default_variant)
			 VALUES ('boolean', '{}'::jsonb, 'Foreign', 'foreign', true, 'flag.foreign', $1, 'false'::jsonb) RETURNING id`, neighbour).Scan(&flag))
		require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
			`INSERT INTO entitlement (organization_id, name, slug, type) VALUES ($1, 'Foreign', 'foreign', 'BOOLEAN') RETURNING id`, neighbour).Scan(&entitlement))

		requireRefusedBy(t, f.insertFlagLink(feature, ", flag_id", ", $4", flag), "feature_flag_link_flag_id_fkey")
		requireRefusedBy(t, f.insertEntitlementLink(feature, ", entitlement_id", ", $4", entitlement), "feature_entitlement_link_entitlement_id_fkey")
	})

	// A flag or an entitlement is deleted while links and entries name it: the
	// row stays, the id is emptied, the copy is untouched, and the row still
	// belongs to its organization (a bare SET NULL over the composite key would
	// have emptied that too).
	t.Run("TheDeletionOfAFlagLeavesItsLinksAndEntries", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("flag-deleted")
		ended, live := f.flag("flag-ended"), f.flag("flag-live")
		require.NoError(t, f.insertFlagLink(feature, ", flag_id, role, ended_at, ended_by_id, ended_as, flag_slug, flag_name",
			", $4, 'GATING', now(), $3, 'UNLINKED', 'flag-ended', 'Flag ended'", ended))
		require.NoError(t, f.insertFlagLink(feature, ", flag_id", ", $4", live))
		for _, flag := range []struct {
			id         uuid.UUID
			slug, name string
		}{{ended, "flag-ended", "Flag ended"}, {live, "flag-live", "Flag live"}} {
			require.NoError(t, f.exec(`INSERT INTO feature_history (organization_id, feature_id, created_by_id, created_at, kind, link_action, flag_id, flag_slug, flag_name)
			                           VALUES ($1, $2, $3, now(), 'FLAG_LINK', 'LINKED', $4, $5, $6)`,
				f.organizationID, feature, f.userID, flag.id, flag.slug, flag.name))
		}

		require.NoError(t, f.exec(`DELETE FROM feature_flags WHERE id IN ($1, $2)`, ended, live))

		require.Equal(t, 2, f.count(`SELECT count(*) FROM feature_flag_link WHERE feature_id = $1 AND organization_id = $2 AND flag_id IS NULL`, feature, f.organizationID))
		require.Equal(t, 1, f.count(`SELECT count(*) FROM feature_flag_link WHERE feature_id = $1 AND flag_slug = 'flag-ended' AND flag_name = 'Flag ended' AND role = 'GATING' AND ended_as = 'UNLINKED'`, feature))
		require.Equal(t, 2, f.count(`SELECT count(*) FROM feature_history WHERE feature_id = $1 AND organization_id = $2 AND flag_id IS NULL AND flag_slug IN ('flag-ended', 'flag-live')`, feature, f.organizationID))
		require.Equal(t, 1, f.count(`SELECT count(*) FROM feature_history WHERE feature_id = $1 AND flag_slug = 'flag-ended' AND flag_name = 'Flag ended'`, feature))
	})

	t.Run("TheDeletionOfAnEntitlementLeavesItsLinksAndEntries", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("entitlement-deleted")
		ended, live := f.entitlement("entitlement-ended"), f.entitlement("entitlement-live")
		require.NoError(t, f.insertEntitlementLink(feature, ", entitlement_id, ended_at, ended_by_id, ended_as, entitlement_slug, entitlement_name",
			", $4, now(), $3, 'UNLINKED', 'entitlement-ended', 'Entitlement ended'", ended))
		require.NoError(t, f.insertEntitlementLink(feature, ", entitlement_id", ", $4", live))
		for _, entitlement := range []struct {
			id         uuid.UUID
			slug, name string
		}{{ended, "entitlement-ended", "Entitlement ended"}, {live, "entitlement-live", "Entitlement live"}} {
			require.NoError(t, f.exec(`INSERT INTO feature_history (organization_id, feature_id, created_by_id, created_at, kind, link_action, entitlement_id, entitlement_slug, entitlement_name)
			                           VALUES ($1, $2, $3, now(), 'ENTITLEMENT_LINK', 'LINKED', $4, $5, $6)`,
				f.organizationID, feature, f.userID, entitlement.id, entitlement.slug, entitlement.name))
		}

		require.NoError(t, f.exec(`DELETE FROM entitlement WHERE id IN ($1, $2)`, ended, live))

		require.Equal(t, 2, f.count(`SELECT count(*) FROM feature_entitlement_link WHERE feature_id = $1 AND organization_id = $2 AND entitlement_id IS NULL`, feature, f.organizationID))
		require.Equal(t, 1, f.count(`SELECT count(*) FROM feature_entitlement_link WHERE feature_id = $1 AND entitlement_slug = 'entitlement-ended' AND entitlement_name = 'Entitlement ended' AND ended_as = 'UNLINKED'`, feature))
		require.Equal(t, 2, f.count(`SELECT count(*) FROM feature_history WHERE feature_id = $1 AND organization_id = $2 AND entitlement_id IS NULL AND entitlement_slug IN ('entitlement-ended', 'entitlement-live')`, feature, f.organizationID))
		require.Equal(t, 1, f.count(`SELECT count(*) FROM feature_history WHERE feature_id = $1 AND entitlement_slug = 'entitlement-ended' AND entitlement_name = 'Entitlement ended'`, feature))
	})

	t.Run("TheEntriesOfALinkAreAccepted", func(t *testing.T) {
		f := newLinkFixture(t)
		feature := f.feature("entries-accepted")
		flag, entitlement := f.flag("entries-flag"), f.entitlement("entries-entitlement")
		insert := func(columns, values string) {
			t.Helper()
			require.NoError(t, f.exec(`INSERT INTO feature_history (organization_id, feature_id, created_by_id, created_at, `+columns+`)
			                           VALUES ($1, $2, $3, now(), `+values+`)`, f.organizationID, feature, f.userID))
		}
		const flagColumns = "kind, link_action, flag_id, flag_slug, flag_name"
		insert(flagColumns, fmt.Sprintf("'FLAG_LINK', 'LINKED', '%s', 'entries-flag', 'Entries flag'", flag))
		insert(flagColumns+", flag_role", fmt.Sprintf("'FLAG_LINK', 'LINKED', '%s', 'entries-flag', 'Entries flag', 'GATING'", flag))
		// A role set, changed and removed: the role before is only for a
		// ROLE_CHANGED, and may be none.
		insert(flagColumns+", flag_role", fmt.Sprintf("'FLAG_LINK', 'ROLE_CHANGED', '%s', 'entries-flag', 'Entries flag', 'GATING'", flag))
		insert(flagColumns+", flag_role, from_flag_role", fmt.Sprintf("'FLAG_LINK', 'ROLE_CHANGED', '%s', 'entries-flag', 'Entries flag', 'ROLLOUT', 'GATING'", flag))
		insert(flagColumns+", from_flag_role", fmt.Sprintf("'FLAG_LINK', 'ROLE_CHANGED', '%s', 'entries-flag', 'Entries flag', 'ROLLOUT'", flag))
		insert(flagColumns+", flag_role", fmt.Sprintf("'FLAG_LINK', 'UNLINKED', '%s', 'entries-flag', 'Entries flag', 'GATING'", flag))
		insert("kind, link_action, flag_slug, flag_name", "'FLAG_LINK', 'DELETED', 'entries-flag', 'Entries flag'")
		for _, action := range []string{"LINKED", "UNLINKED", "DELETED"} {
			insert("kind, link_action, entitlement_id, entitlement_slug, entitlement_name",
				fmt.Sprintf("'ENTITLEMENT_LINK', '%s', '%s', 'entries-entitlement', 'Entries entitlement'", action, entitlement))
		}
		insert("kind, link_action, entitlement_slug, entitlement_name", "'ENTITLEMENT_LINK', 'DELETED', 'entries-entitlement', 'Entries entitlement'")
		// Eleven entries of links and the STAGE entry that created the Feature.
		require.Equal(t, 12, historyRows(t, feature))
	})

	t.Run("TheDeletionOfAFeatureTakesItsLinksAndEntries", func(t *testing.T) {
		f := newLinkFixture(t)
		feature, other := f.feature("feature-deleted"), f.feature("feature-kept")
		flag, entitlement := f.flag("deleted-flag"), f.entitlement("deleted-entitlement")
		// A live and an ended link of each kind, with an entry of each.
		require.NoError(t, f.insertFlagLink(feature, ", flag_id", ", $4", flag))
		require.NoError(t, f.insertFlagLink(feature, ", ended_at, ended_by_id, ended_as, flag_slug, flag_name", ", now(), $3, 'UNLINKED', 'old', 'Old'"))
		require.NoError(t, f.insertEntitlementLink(feature, ", entitlement_id", ", $4", entitlement))
		require.NoError(t, f.insertEntitlementLink(feature, ", ended_at, ended_by_id, ended_as, entitlement_slug, entitlement_name", ", now(), $3, 'UNLINKED', 'old', 'Old'"))
		require.NoError(t, f.insertFlagLink(other, ", ended_at, ended_by_id, ended_as, flag_slug, flag_name", ", now(), $3, 'UNLINKED', 'old', 'Old'"))
		require.NoError(t, f.exec(`INSERT INTO feature_history (organization_id, feature_id, created_by_id, created_at, kind, link_action, flag_id, flag_slug, flag_name)
		                           VALUES ($1, $2, $3, now(), 'FLAG_LINK', 'LINKED', $4, 'deleted-flag', 'Deleted flag')`, f.organizationID, feature, f.userID, flag))

		require.NoError(t, f.exec(`DELETE FROM feature WHERE id = $1`, feature))

		require.Zero(t, f.count(`SELECT count(*) FROM feature_flag_link WHERE feature_id = $1`, feature))
		require.Zero(t, f.count(`SELECT count(*) FROM feature_entitlement_link WHERE feature_id = $1`, feature))
		require.Zero(t, historyRows(t, feature))
		// The flag and the entitlement are not touched, and another Feature
		// keeps its links.
		require.Equal(t, 1, f.count(`SELECT count(*) FROM feature_flags WHERE id = $1`, flag))
		require.Equal(t, 1, f.count(`SELECT count(*) FROM entitlement WHERE id = $1`, entitlement))
		require.Equal(t, 1, f.count(`SELECT count(*) FROM feature_flag_link WHERE feature_id = $1`, other))
	})
}

// argsFor is the arguments a row of a table of cases takes: the author, as $4,
// when its values name one.
func argsFor(f linkFixture, values string) []any {
	if strings.Contains(values, "$4") {
		return []any{f.userID}
	}
	return nil
}
