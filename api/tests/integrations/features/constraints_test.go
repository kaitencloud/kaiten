package features_test

import (
	"reflect"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

// TestTheDatabaseBacksUpTheRules checks the constraints the migration
// declares. The use cases hold every rule first; these refuse what a write
// path that forgot one would store. Each case breaks one rule and nothing
// else, so the constraint that refuses it is the one named.
func TestTheDatabaseBacksUpTheRules(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
	feature := newFeature(t, minimal("csv-export"))
	organizationID, userID := testDb.DefaultData.OrganizationID, testDb.DefaultData.UserID
	exec := func(t *testing.T, statement string, args ...any) error {
		t.Helper()
		_, err := testServer.Dependencies.DB.Exec(t.Context(), statement, args...)
		return err
	}

	t.Run("OnAFeature", func(t *testing.T) {
		for name, c := range map[string]struct{ set, constraint string }{
			"ATargetStageWithoutItsPeriod": {`target_stage = 'GA'`, "feature_target_check"},
			"APeriodWithoutItsStage":       {`target_period_unit = 'YEAR', target_period_start = '2027-01-01'`, "feature_target_check"},
			"AYearFromJuly":                {`target_stage = 'GA', target_period_unit = 'YEAR', target_period_start = '2027-07-01'`, "feature_target_period_start_check"},
			"AHalfFromApril":               {`target_stage = 'GA', target_period_unit = 'HALF', target_period_start = '2027-04-01'`, "feature_target_period_start_check"},
			"AQuarterFromFebruary":         {`target_stage = 'GA', target_period_unit = 'QUARTER', target_period_start = '2027-02-01'`, "feature_target_period_start_check"},
			"AQuarterFromItsSecondDay":     {`target_stage = 'GA', target_period_unit = 'QUARTER', target_period_start = '2027-04-02'`, "feature_target_period_start_check"},
			"AMonthFromThe15th":            {`target_stage = 'GA', target_period_unit = 'MONTH', target_period_start = '2027-03-15'`, "feature_target_period_start_check"},
			"TwentyOneTags":                {`tags = (SELECT array_agg('tag-' || i) FROM generate_series(1, 21) i)`, "feature_tags_check"},
			"ANullTag":                     {`tags = ARRAY['reporting', NULL]`, "feature_tags_check"},
		} {
			t.Run(name, func(t *testing.T) {
				requireRefusedBy(t, exec(t, `UPDATE feature SET `+c.set+` WHERE id = $1`, feature.ID), c.constraint)
			})
		}

		// stage has no default: the one path that creates a Feature also
		// writes its first STAGE entry, and a default would let an INSERT
		// skip it.
		err := exec(t, `INSERT INTO feature (organization_id, slug, name, stage_since, created_by_id, updated_by_id)
		                VALUES ($1, 'no-stage', 'No stage', now(), $2, $2)`, organizationID, userID)
		requireNotNull(t, err, "stage")
	})

	t.Run("OnAHistoryEntry", func(t *testing.T) {
		insert := func(t *testing.T, columns, values string) error {
			t.Helper()
			return exec(t, `INSERT INTO feature_history (organization_id, feature_id, created_by_id, created_at, `+columns+`)
			                VALUES ($1, $2, $3, now(), `+values+`)`, organizationID, feature.ID, userID)
		}
		const (
			kind = "feature_history_kind_check"
			to   = "to_target_stage, to_target_period_unit, to_target_period_start"
			from = "from_target_stage, from_target_period_unit, from_target_period_start"
			// The two columns a link entry of a flag, or of an entitlement,
			// always carries, and the action every link entry carries.
			flag        = "kind, link_action, flag_slug, flag_name"
			entitlement = "kind, link_action, entitlement_slug, entitlement_name"
			// The same for what a Feature is carried by: the action and the
			// Release's copy.
			carried = "kind, link_action, release_slug, release_version"
		)
		for name, c := range map[string]struct{ columns, values, constraint string }{
			"AStageEntryThatStaysAtItsStage":     {"kind, from_stage, to_stage", "'STAGE', 'GA', 'GA'", kind},
			"AStageEntryWithoutTheStageItEnters": {"kind, from_stage", "'STAGE', 'GA'", kind},
			"AStageEntryWithATarget":             {"kind, to_stage, " + to, "'STAGE', 'ALPHA', 'GA', 'YEAR', '2027-01-01'", kind},
			"ATargetEntryWithAStage":             {"kind, to_stage, " + to, "'TARGET', 'ALPHA', 'GA', 'YEAR', '2027-01-01'", kind},
			"ATargetEntryWithANote":              {"kind, note, " + to, "'TARGET', 'Why', 'GA', 'YEAR', '2027-01-01'", kind},
			"ATargetEntryWithARelease":           {"kind, release_slug, release_version, " + to, "'TARGET', 'v2-4-0', '2.4.0', 'GA', 'YEAR', '2027-01-01'", kind},
			"ATargetEntryWithNoSide":             {"kind", "'TARGET'", kind},
			"ATargetEntryWhoseSidesAreTheSame":   {"kind, " + from + ", " + to, "'TARGET', 'GA', 'QUARTER', '2027-01-01', 'GA', 'QUARTER', '2027-01-01'", kind},
			"ATargetSideWithoutItsPeriod":        {"kind, to_target_stage", "'TARGET', 'GA'", "feature_history_to_target_check"},
			"ATargetSideOffItsUnitsBoundary":     {"kind, " + from, "'TARGET', 'GA', 'HALF', '2027-04-01'", "feature_history_from_target_check"},
			"AReleaseSlugWithoutItsVersion":      {"kind, to_stage, release_slug", "'STAGE', 'ALPHA', 'v2-4-0'", "feature_history_release_check"},
			"AReleaseWithoutItsCopy":             {"kind, to_stage, release_id", "'STAGE', 'ALPHA', gen_random_uuid()", "feature_history_release_check"},
			"AnEmptyNote":                        {"kind, to_stage, note", "'STAGE', 'ALPHA', ''", "feature_history_note_check"},
			"ABlankNote":                         {"kind, to_stage, note", "'STAGE', 'ALPHA', '   '", "feature_history_note_check"},

			// A flag link entry: its action and the flag's copy, and nothing of
			// another kind.
			"AFlagLinkWithoutItsAction":      {"kind, flag_slug, flag_name", "'FLAG_LINK', 'new-dashboard', 'New dashboard'", kind},
			"AFlagLinkWithoutItsSlug":        {"kind, link_action, flag_name", "'FLAG_LINK', 'LINKED', 'New dashboard'", kind},
			"AFlagLinkWithoutItsName":        {"kind, link_action, flag_slug", "'FLAG_LINK', 'LINKED', 'new-dashboard'", kind},
			"AFlagLinkWithAStage":            {flag + ", to_stage", "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', 'GA'", kind},
			"AFlagLinkWithAFromStage":        {flag + ", from_stage", "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', 'GA'", kind},
			"AFlagLinkWithARelease":          {flag + ", release_slug, release_version", "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', 'v2-4-0', '2.4.0'", kind},
			"AFlagLinkWithATarget":           {flag + ", " + to, "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', 'GA', 'YEAR', '2027-01-01'", kind},
			"AFlagLinkWithAFromTarget":       {flag + ", " + from, "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', 'GA', 'YEAR', '2027-01-01'", kind},
			"AFlagLinkWithAnEntitlementId":   {flag + ", entitlement_id", "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', gen_random_uuid()", kind},
			"AFlagLinkWithAnEntitlementSlug": {flag + ", entitlement_slug", "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', 'seats'", kind},
			"AFlagLinkWithAnEntitlementName": {flag + ", entitlement_name", "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', 'Seats'", kind},
			"AFlagLinkWithANote":             {flag + ", note", "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', 'Why'", kind},
			"ARoleChangedToTheSameRole":      {flag + ", flag_role, from_flag_role", "'FLAG_LINK', 'ROLE_CHANGED', 'new-dashboard', 'New dashboard', 'GATING', 'GATING'", kind},
			"ARoleChangedFromNoRoleToNone":   {flag, "'FLAG_LINK', 'ROLE_CHANGED', 'new-dashboard', 'New dashboard'", kind},
			"AFromRoleOnALinkedEntry":        {flag + ", flag_role, from_flag_role", "'FLAG_LINK', 'LINKED', 'new-dashboard', 'New dashboard', 'ROLLOUT', 'GATING'", kind},
			"AFromRoleOnAnUnlinkedEntry":     {flag + ", from_flag_role", "'FLAG_LINK', 'UNLINKED', 'new-dashboard', 'New dashboard', 'GATING'", kind},
			"AFromRoleOnADeletedEntry":       {flag + ", from_flag_role", "'FLAG_LINK', 'DELETED', 'new-dashboard', 'New dashboard', 'GATING'", kind},

			// An entitlement link entry: one of three actions and the
			// entitlement's copy, and nothing of another kind.
			"AnEntitlementLinkWithRoleChanged":  {entitlement, "'ENTITLEMENT_LINK', 'ROLE_CHANGED', 'seats', 'Seats'", kind},
			"AnEntitlementLinkWithoutItsAction": {"kind, entitlement_slug, entitlement_name", "'ENTITLEMENT_LINK', 'seats', 'Seats'", kind},
			"AnEntitlementLinkWithoutItsSlug":   {"kind, link_action, entitlement_name", "'ENTITLEMENT_LINK', 'LINKED', 'Seats'", kind},
			"AnEntitlementLinkWithoutItsName":   {"kind, link_action, entitlement_slug", "'ENTITLEMENT_LINK', 'LINKED', 'seats'", kind},
			"AnEntitlementLinkWithAStage":       {entitlement + ", to_stage", "'ENTITLEMENT_LINK', 'LINKED', 'seats', 'Seats', 'GA'", kind},
			"AnEntitlementLinkWithARelease":     {entitlement + ", release_slug, release_version", "'ENTITLEMENT_LINK', 'LINKED', 'seats', 'Seats', 'v2-4-0', '2.4.0'", kind},
			"AnEntitlementLinkWithATarget":      {entitlement + ", " + to, "'ENTITLEMENT_LINK', 'LINKED', 'seats', 'Seats', 'GA', 'YEAR', '2027-01-01'", kind},
			"AnEntitlementLinkWithAFlagId":      {entitlement + ", flag_id", "'ENTITLEMENT_LINK', 'LINKED', 'seats', 'Seats', gen_random_uuid()", kind},
			"AnEntitlementLinkWithAFlagSlug":    {entitlement + ", flag_slug", "'ENTITLEMENT_LINK', 'LINKED', 'seats', 'Seats', 'new-dashboard'", kind},
			"AnEntitlementLinkWithAFlagName":    {entitlement + ", flag_name", "'ENTITLEMENT_LINK', 'LINKED', 'seats', 'Seats', 'New dashboard'", kind},
			"AnEntitlementLinkWithAFlagRole":    {entitlement + ", flag_role", "'ENTITLEMENT_LINK', 'LINKED', 'seats', 'Seats', 'GATING'", kind},
			"AnEntitlementLinkWithAFromRole":    {entitlement + ", from_flag_role", "'ENTITLEMENT_LINK', 'LINKED', 'seats', 'Seats', 'GATING'", kind},
			"AnEntitlementLinkWithANote":        {entitlement + ", note", "'ENTITLEMENT_LINK', 'LINKED', 'seats', 'Seats', 'Why'", kind},

			// A carried entry: one of three actions and the Release's copy, and
			// nothing of another kind. A slug or a version alone also breaks the
			// rule that they come together, which is checked after this one.
			"ACarriedEntryWithoutItsAction":      {"kind, release_slug, release_version", "'CARRIED', 'v2-4-0', '2.4.0'", kind},
			"ACarriedEntryWithRoleChanged":       {carried, "'CARRIED', 'ROLE_CHANGED', 'v2-4-0', '2.4.0'", kind},
			"ACarriedEntryWithoutItsRelease":     {"kind, link_action", "'CARRIED', 'LINKED'", kind},
			"ACarriedEntryWithoutItsSlug":        {"kind, link_action, release_version", "'CARRIED', 'LINKED', '2.4.0'", kind},
			"ACarriedEntryWithoutItsVersion":     {"kind, link_action, release_slug", "'CARRIED', 'LINKED', 'v2-4-0'", kind},
			"ACarriedEntryWithAStage":            {carried + ", to_stage", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'GA'", kind},
			"ACarriedEntryWithAFromStage":        {carried + ", from_stage", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'GA'", kind},
			"ACarriedEntryWithATarget":           {carried + ", " + to, "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'GA', 'YEAR', '2027-01-01'", kind},
			"ACarriedEntryWithAFromTarget":       {carried + ", " + from, "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'GA', 'YEAR', '2027-01-01'", kind},
			"ACarriedEntryWithAFlagId":           {carried + ", flag_id", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', gen_random_uuid()", kind},
			"ACarriedEntryWithAFlagSlug":         {carried + ", flag_slug", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'new-dashboard'", kind},
			"ACarriedEntryWithAFlagName":         {carried + ", flag_name", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'New dashboard'", kind},
			"ACarriedEntryWithAFlagRole":         {carried + ", flag_role", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'GATING'", kind},
			"ACarriedEntryWithAFromRole":         {carried + ", from_flag_role", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'GATING'", kind},
			"ACarriedEntryWithAnEntitlementId":   {carried + ", entitlement_id", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', gen_random_uuid()", kind},
			"ACarriedEntryWithAnEntitlementSlug": {carried + ", entitlement_slug", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'seats'", kind},
			"ACarriedEntryWithAnEntitlementName": {carried + ", entitlement_name", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'Seats'", kind},
			"ACarriedEntryWithANote":             {carried + ", note", "'CARRIED', 'LINKED', 'v2-4-0', '2.4.0', 'Why'", kind},

			// The stage and target entries leave every link column empty.
			"AStageEntryWithALinkAction":      {"kind, to_stage, link_action", "'STAGE', 'ALPHA', 'LINKED'", kind},
			"AStageEntryWithAFlagSlug":        {"kind, to_stage, flag_slug", "'STAGE', 'ALPHA', 'new-dashboard'", kind},
			"AStageEntryWithAFlagId":          {"kind, to_stage, flag_id", "'STAGE', 'ALPHA', gen_random_uuid()", kind},
			"AStageEntryWithAFlagRole":        {"kind, to_stage, flag_role", "'STAGE', 'ALPHA', 'GATING'", kind},
			"AStageEntryWithAnEntitlementId":  {"kind, to_stage, entitlement_id", "'STAGE', 'ALPHA', gen_random_uuid()", kind},
			"AStageEntryWithAnEntitlement":    {"kind, to_stage, entitlement_name", "'STAGE', 'ALPHA', 'Seats'", kind},
			"ATargetEntryWithALinkAction":     {"kind, link_action, " + to, "'TARGET', 'LINKED', 'GA', 'YEAR', '2027-01-01'", kind},
			"ATargetEntryWithAFlagName":       {"kind, flag_name, " + to, "'TARGET', 'New dashboard', 'GA', 'YEAR', '2027-01-01'", kind},
			"ATargetEntryWithAFromFlagRole":   {"kind, from_flag_role, " + to, "'TARGET', 'GATING', 'GA', 'YEAR', '2027-01-01'", kind},
			"ATargetEntryWithAnEntitlementId": {"kind, entitlement_id, " + to, "'TARGET', gen_random_uuid(), 'GA', 'YEAR', '2027-01-01'", kind},
			"ATargetEntryWithAnEntitlement":   {"kind, entitlement_slug, " + to, "'TARGET', 'seats', 'GA', 'YEAR', '2027-01-01'", kind},
			"ANoteOver500Characters":          {"kind, to_stage, note", "'STAGE', 'ALPHA', '" + strings.Repeat("n", 501) + "'", "feature_history_note_check"},
		} {
			t.Run(name, func(t *testing.T) {
				requireRefusedBy(t, insert(t, c.columns, c.values), c.constraint)
			})
		}

		// created_at has no default: an entry carries the instant its write
		// read after the Feature's lock, never the transaction's start.
		err := exec(t, `INSERT INTO feature_history (organization_id, feature_id, created_by_id, kind, to_stage)
		                VALUES ($1, $2, $3, 'STAGE', 'ALPHA')`, organizationID, feature.ID, userID)
		requireNotNull(t, err, "created_at")

		// The refusals stored nothing.
		require.Len(t, history(t, "csv-export"), 1)
	})

	// The use cases convert between the API's stages and kinds and the
	// database's by name, so the two must name the same values.
	t.Run("TheDatabaseEnumsAgreeWithTheContract", func(t *testing.T) {
		enum := func(t *testing.T, name string) []string {
			t.Helper()
			var values []string
			require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(), `SELECT enum_range(NULL::`+name+`)::text[]`).Scan(&values))
			return values
		}
		published := func(of reflect.Type, field string) []string {
			member, ok := of.FieldByName(field)
			require.True(t, ok)
			return strings.Split(member.Tag.Get("enum"), ",")
		}

		require.Equal(t, published(reflect.TypeFor[schema.Feature](), "Stage"), enum(t, "feature_stage"))
		require.Equal(t, []string{"YEAR", "HALF", "QUARTER", "MONTH"}, enum(t, "feature_target_period_unit"))
		kinds := enum(t, "feature_history_kind")
		require.Equal(t, []string{"STAGE", "TARGET", "FLAG_LINK", "ENTITLEMENT_LINK", "CARRIED"}, kinds, "the kinds the database can store")
		require.Subset(t, published(reflect.TypeFor[schema.FeatureHistoryEntry](), "Kind"), kinds)
		require.Equal(t, []string{"GATING", "ROLLOUT", "AB_TEST", "KILL_SWITCH"}, enum(t, "feature_flag_role"))
		require.Equal(t, []string{"LINKED", "UNLINKED", "DELETED", "ROLE_CHANGED"}, enum(t, "feature_link_action"))
	})
}

// requireNotNull checks that the database refused a row for leaving column
// NULL.
func requireNotNull(t *testing.T, err error, column string) {
	t.Helper()
	var pgErr *pgconn.PgError
	require.ErrorAs(t, err, &pgErr)
	require.Equal(t, "23502", pgErr.Code, pgErr.Message)
	require.Equal(t, column, pgErr.ColumnName)
}
