package catalogue

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
)

func historyRow(kind db.FeatureHistoryKind) db.FeatureHistory {
	return db.FeatureHistory{
		ID: uuid.New(), Seq: 7, OrganizationID: uuid.New(), FeatureID: uuid.New(), Kind: kind,
		CreatedAt:   pgtype.Timestamp{Time: time.Date(2026, time.November, 30, 12, 0, 0, 0, time.UTC), InfinityModifier: pgtype.Finite, Valid: true},
		CreatedByID: uuid.New(),
	}
}

func TestAStageEntryKeepsItsReleaseCopyOnceTheReleaseIsGone(t *testing.T) {
	row := historyRow(db.FeatureHistoryKindSTAGE)
	from, to := db.FeatureStageBETA, db.FeatureStageGA
	slug, version, note := "v2-4-0", "2.4.0", "Opened to everyone"
	row.FromStage, row.ToStage = &from, &to
	row.ReleaseSlug, row.ReleaseVersion, row.Note = &slug, &version, &note
	// release_id was set to NULL by the Release's deletion.

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Equal(t, schema.KindStage, entry.Kind)
	require.Equal(t, "Ada", entry.By.Name)
	require.Equal(t, row.CreatedByID, entry.By.ID)
	require.Equal(t, row.CreatedAt.Time, entry.OccurredAt)
	require.Equal(t, &note, entry.Note)
	require.Nil(t, entry.Target)
	require.NotNil(t, entry.Stage)
	require.Equal(t, schema.Beta, *entry.Stage.From)
	require.Equal(t, schema.GA, entry.Stage.To)
	require.Equal(t, &schema.FeatureRelease{ID: nil, Slug: slug, Version: version}, entry.Stage.Release)
}

func TestTheCreationEntryComesFromNoStage(t *testing.T) {
	row := historyRow(db.FeatureHistoryKindSTAGE)
	to := db.FeatureStagePLANNED
	row.ToStage = &to

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Nil(t, entry.Stage.From)
	require.Nil(t, entry.Stage.Release)
	require.Equal(t, schema.Planned, entry.Stage.To)
}

func TestATargetEntryReadsSetMovedAndRemoved(t *testing.T) {
	quarter, err := ParseTarget(&schema.FeatureTarget{Stage: schema.GA, Period: "2027-Q1"})
	require.NoError(t, err)
	half, err := ParseTarget(&schema.FeatureTarget{Stage: schema.GA, Period: "2027-H2"})
	require.NoError(t, err)

	cases := map[string]struct{ from, to *Target }{
		"set":     {nil, quarter},
		"moved":   {quarter, half},
		"removed": {half, nil},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			row := historyRow(db.FeatureHistoryKindTARGET)
			row.FromTargetStage, row.FromTargetPeriodUnit, row.FromTargetPeriodStart = c.from.Columns()
			row.ToTargetStage, row.ToTargetPeriodUnit, row.ToTargetPeriodStart = c.to.Columns()

			entry, err := ToEntry(row, "Ada")
			require.NoError(t, err)
			require.Equal(t, schema.KindTarget, entry.Kind)
			require.Nil(t, entry.Stage)
			require.NotNil(t, entry.Target)
			wantFrom, err := c.from.Schema()
			require.NoError(t, err)
			wantTo, err := c.to.Schema()
			require.NoError(t, err)
			require.Equal(t, wantFrom, entry.Target.From)
			require.Equal(t, wantTo, entry.Target.To)
		})
	}
}

func TestAStageEntryWithoutItsStageIsReported(t *testing.T) {
	_, err := ToEntry(historyRow(db.FeatureHistoryKindSTAGE), "Ada")
	require.Error(t, err)
}

func flagLinkRow(action db.FeatureLinkAction) db.FeatureHistory {
	row := historyRow(db.FeatureHistoryKindFLAGLINK)
	id, slug, name := uuid.New(), "new-dashboard", "New dashboard"
	row.LinkAction, row.FlagID, row.FlagSlug, row.FlagName = &action, &id, &slug, &name
	return row
}

func TestAFlagLinkEntryNamesTheFlagAsItWasCalledThen(t *testing.T) {
	row := flagLinkRow(db.FeatureLinkActionLINKED)
	role := db.FeatureFlagRoleGATING
	row.FlagRole = &role

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Equal(t, schema.KindFlagLink, entry.Kind)
	require.Nil(t, entry.Stage)
	require.Nil(t, entry.Target)
	require.Equal(t, &schema.FeatureFlagLinkMove{
		Action:   schema.LinkLinked,
		Flag:     schema.FeatureHistoryFlag{ID: row.FlagID, Slug: "new-dashboard", Name: "New dashboard"},
		Role:     ptr.To(schema.RoleGating),
		FromRole: nil,
	}, entry.FlagLink)
}

func TestAFlagLinkEntryKeepsItsCopyOnceTheFlagIsGone(t *testing.T) {
	row := flagLinkRow(db.FeatureLinkActionDELETED)
	row.FlagID = nil // set to NULL by the flag's deletion

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Equal(t, schema.LinkDeleted, entry.FlagLink.Action)
	require.Equal(t, schema.FeatureHistoryFlag{ID: nil, Slug: "new-dashboard", Name: "New dashboard"}, entry.FlagLink.Flag)
	require.Nil(t, entry.FlagLink.Role, "a link without a role")
}

func TestOnlyARoleChangeCarriesTheRoleBefore(t *testing.T) {
	before, after := db.FeatureFlagRoleGATING, db.FeatureFlagRoleROLLOUT

	changed := flagLinkRow(db.FeatureLinkActionROLECHANGED)
	changed.FromFlagRole, changed.FlagRole = &before, &after
	entry, err := ToEntry(changed, "Ada")
	require.NoError(t, err)
	require.Equal(t, ptr.To(schema.RoleGating), entry.FlagLink.FromRole)
	require.Equal(t, ptr.To(schema.RoleRollout), entry.FlagLink.Role)

	// A role set on a link that had none: nothing before.
	set := flagLinkRow(db.FeatureLinkActionROLECHANGED)
	set.FlagRole = &after
	entry, err = ToEntry(set, "Ada")
	require.NoError(t, err)
	require.Nil(t, entry.FlagLink.FromRole)
	require.Equal(t, ptr.To(schema.RoleRollout), entry.FlagLink.Role)

	// The database keeps from_flag_role empty on every other action; ToEntry
	// does not read it there either.
	linked := flagLinkRow(db.FeatureLinkActionLINKED)
	linked.FromFlagRole = &before
	entry, err = ToEntry(linked, "Ada")
	require.NoError(t, err)
	require.Nil(t, entry.FlagLink.FromRole)
}

func TestAFlagLinkEntryWithoutItsActionOrItsFlagIsReported(t *testing.T) {
	for name, damage := range map[string]func(*db.FeatureHistory){
		"NoAction": func(row *db.FeatureHistory) { row.LinkAction = nil },
		"NoSlug":   func(row *db.FeatureHistory) { row.FlagSlug = nil },
		"NoName":   func(row *db.FeatureHistory) { row.FlagName = nil },
	} {
		t.Run(name, func(t *testing.T) {
			row := flagLinkRow(db.FeatureLinkActionLINKED)
			damage(&row)
			_, err := ToEntry(row, "Ada")
			require.Error(t, err)
		})
	}
}

func TestFlagLinkEntryBuildsTheFactItRecords(t *testing.T) {
	flag := Flag{ID: uuid.New(), Slug: "new-dashboard", Name: "New dashboard"}
	gating, rollout := schema.RoleGating, schema.RoleRollout

	entry := FlagLinkEntry(schema.LinkRoleChanged, flag, &rollout, &gating)

	require.Equal(t, db.FeatureHistoryKindFLAGLINK, entry.kind)
	require.Equal(t, ptr.To(db.FeatureLinkActionROLECHANGED), entry.linkAction)
	require.Equal(t, &flag, entry.flag)
	require.Equal(t, ptr.To(db.FeatureFlagRoleROLLOUT), entry.role)
	require.Equal(t, ptr.To(db.FeatureFlagRoleGATING), entry.fromRole)
	require.Nil(t, entry.from)
	require.Nil(t, entry.to)
	require.Nil(t, entry.release)
	require.Nil(t, entry.note)

	bare := FlagLinkEntry(schema.LinkLinked, flag, nil, nil)
	require.Nil(t, bare.role, "no role is no column")
	require.Nil(t, bare.fromRole)
}

func TestTwoRolesAreTheSameWhenBothAreNoneOrEqual(t *testing.T) {
	gating, rollout := schema.RoleGating, schema.RoleRollout
	gatingAgain := schema.RoleGating
	require.True(t, SameRole(nil, nil))
	require.True(t, SameRole(&gating, &gatingAgain))
	require.False(t, SameRole(&gating, &rollout))
	require.False(t, SameRole(&gating, nil))
	require.False(t, SameRole(nil, &rollout))
}

func entitlementLinkRow(action db.FeatureLinkAction) db.FeatureHistory {
	row := historyRow(db.FeatureHistoryKindENTITLEMENTLINK)
	id, slug, name := uuid.New(), "seats", "Seats"
	row.LinkAction, row.EntitlementID, row.EntitlementSlug, row.EntitlementName = &action, &id, &slug, &name
	return row
}

func TestAnEntitlementLinkEntryNamesTheEntitlementAsItWasCalledThen(t *testing.T) {
	row := entitlementLinkRow(db.FeatureLinkActionLINKED)

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Equal(t, schema.KindEntitlementLink, entry.Kind)
	require.Nil(t, entry.Stage)
	require.Nil(t, entry.Target)
	require.Nil(t, entry.FlagLink)
	require.Equal(t, &schema.FeatureEntitlementLinkMove{
		Action:      schema.LinkLinked,
		Entitlement: schema.FeatureHistoryEntitlement{ID: row.EntitlementID, Slug: "seats", Name: "Seats"},
	}, entry.EntitlementLink)
}

func TestAnEntitlementLinkEntryKeepsItsCopyOnceTheEntitlementIsGone(t *testing.T) {
	row := entitlementLinkRow(db.FeatureLinkActionDELETED)
	row.EntitlementID = nil // set to NULL by the entitlement's deletion

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Equal(t, schema.LinkDeleted, entry.EntitlementLink.Action)
	require.Equal(t, schema.FeatureHistoryEntitlement{ID: nil, Slug: "seats", Name: "Seats"}, entry.EntitlementLink.Entitlement)
}

func TestAnEntitlementLinkEntryWithoutItsActionOrItsEntitlementIsReported(t *testing.T) {
	for name, damage := range map[string]func(*db.FeatureHistory){
		"NoAction": func(row *db.FeatureHistory) { row.LinkAction = nil },
		"NoSlug":   func(row *db.FeatureHistory) { row.EntitlementSlug = nil },
		"NoName":   func(row *db.FeatureHistory) { row.EntitlementName = nil },
	} {
		t.Run(name, func(t *testing.T) {
			row := entitlementLinkRow(db.FeatureLinkActionLINKED)
			damage(&row)
			_, err := ToEntry(row, "Ada")
			require.Error(t, err)
		})
	}
}

func TestEntitlementLinkEntryBuildsTheFactItRecords(t *testing.T) {
	entitlement := Entitlement{ID: uuid.New(), Slug: "seats", Name: "Seats"}

	entry := EntitlementLinkEntry(schema.LinkUnlinked, entitlement)

	require.Equal(t, db.FeatureHistoryKindENTITLEMENTLINK, entry.kind)
	require.Equal(t, ptr.To(db.FeatureLinkActionUNLINKED), entry.linkAction)
	require.Equal(t, &entitlement, entry.entitlement)
	require.Nil(t, entry.flag)
	require.Nil(t, entry.role, "an entitlement link has no role")
	require.Nil(t, entry.fromRole)
	require.Nil(t, entry.from)
	require.Nil(t, entry.to)
	require.Nil(t, entry.release)
	require.Nil(t, entry.note)
}

func carriedRow(action db.FeatureLinkAction) db.FeatureHistory {
	row := historyRow(db.FeatureHistoryKindCARRIED)
	id, slug, version := uuid.New(), "v2-4-0", "2.4.0"
	row.LinkAction, row.ReleaseID, row.ReleaseSlug, row.ReleaseVersion = &action, &id, &slug, &version
	return row
}

func TestACarriedEntryNamesTheRelease(t *testing.T) {
	row := carriedRow(db.FeatureLinkActionLINKED)

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Equal(t, schema.KindCarried, entry.Kind)
	require.Nil(t, entry.Stage)
	require.Nil(t, entry.Target)
	require.Nil(t, entry.FlagLink)
	require.Nil(t, entry.EntitlementLink)
	require.Equal(t, &schema.FeatureCarriedMove{
		Action:  schema.LinkLinked,
		Release: &schema.FeatureRelease{ID: row.ReleaseID, Slug: "v2-4-0", Version: "2.4.0"},
	}, entry.Carried)
}

func TestACarriedEntryKeepsItsCopyOnceTheReleaseIsGone(t *testing.T) {
	row := carriedRow(db.FeatureLinkActionDELETED)
	row.ReleaseID = nil // set to NULL by the Release's deletion

	entry, err := ToEntry(row, "Ada")
	require.NoError(t, err)
	require.Equal(t, schema.LinkDeleted, entry.Carried.Action)
	require.Equal(t, &schema.FeatureRelease{ID: nil, Slug: "v2-4-0", Version: "2.4.0"}, entry.Carried.Release)
}

func TestACarriedEntryWithoutItsActionOrItsReleaseIsReported(t *testing.T) {
	for name, damage := range map[string]func(*db.FeatureHistory){
		"NoAction":  func(row *db.FeatureHistory) { row.LinkAction = nil },
		"NoSlug":    func(row *db.FeatureHistory) { row.ReleaseSlug = nil },
		"NoVersion": func(row *db.FeatureHistory) { row.ReleaseVersion = nil },
	} {
		t.Run(name, func(t *testing.T) {
			row := carriedRow(db.FeatureLinkActionLINKED)
			damage(&row)
			_, err := ToEntry(row, "Ada")
			require.Error(t, err)
		})
	}
}

func TestCarriedEntryBuildsTheFactItRecords(t *testing.T) {
	release := Release{ID: uuid.New(), Slug: "v2-4-0", Version: "2.4.0"}

	entry := CarriedEntry(schema.LinkUnlinked, release)

	require.Equal(t, db.FeatureHistoryKindCARRIED, entry.kind)
	require.Equal(t, ptr.To(db.FeatureLinkActionUNLINKED), entry.linkAction)
	require.Equal(t, &release, entry.release)
	require.Nil(t, entry.flag)
	require.Nil(t, entry.entitlement)
	require.Nil(t, entry.role)
	require.Nil(t, entry.fromRole)
	require.Nil(t, entry.from)
	require.Nil(t, entry.to)
	require.Nil(t, entry.note)
}
