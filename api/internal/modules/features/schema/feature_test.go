package schema_test

import (
	"reflect"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/listfeatures"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

// stages are the six stages, in the order the contract lists them.
var stages = []schema.Stage{schema.Planned, schema.Alpha, schema.Beta, schema.GA, schema.Deprecated, schema.Archived}

func TestValidAcceptsTheSixStagesAlone(t *testing.T) {
	for _, stage := range stages {
		require.True(t, stage.Valid(), stage)
	}
	for _, other := range []schema.Stage{"", "planned", "Ga", " GA", "SHIPPED", "LAUNCHED"} {
		require.False(t, other.Valid(), "%q", other)
	}
}

// Every member that carries a stage publishes the same enum, the six stages
// Valid accepts. A stage added to one and not the others would be accepted by
// one operation and refused, or never answered, by another.
func TestEveryStageEnumListsTheSixStages(t *testing.T) {
	names := make([]string, 0, len(stages))
	for _, stage := range stages {
		names = append(names, string(stage))
	}
	want := strings.Join(names, ",")

	for _, member := range []struct {
		of    reflect.Type
		field string
	}{
		{reflect.TypeFor[schema.Feature](), "Stage"},
		{reflect.TypeFor[schema.FeatureTarget](), "Stage"},
		{reflect.TypeFor[schema.FeatureStageChange](), "Stage"},
		{reflect.TypeFor[schema.FeatureStageMove](), "From"},
		{reflect.TypeFor[schema.FeatureStageMove](), "To"},
		{reflect.TypeFor[listfeatures.Request](), "Stages"},
	} {
		field, ok := member.of.FieldByName(member.field)
		require.True(t, ok, "%s.%s", member.of.Name(), member.field)
		require.Equal(t, want, field.Tag.Get("enum"), "%s.%s", member.of.Name(), member.field)
	}
}

// The tag filter of listFeatures takes a tag as a Feature carries it, and no
// more of them than a Feature carries: a value off those bounds, a NUL above
// all, is refused before it reaches the query.
func TestTheTagFilterIsBoundedAsAFeaturesTags(t *testing.T) {
	carried, ok := reflect.TypeFor[schema.Feature]().FieldByName("Tags")
	require.True(t, ok)
	filter, ok := reflect.TypeFor[listfeatures.Request]().FieldByName("Tags")
	require.True(t, ok)
	for _, bound := range []string{"pattern", "maxLength", "maxItems"} {
		require.NotEmpty(t, carried.Tag.Get(bound), bound)
		require.Equal(t, carried.Tag.Get(bound), filter.Tag.Get(bound), bound)
	}
}

// The history publishes every kind it will record, since adding a value
// to a response enum later breaks the contract; the kinds the database stores
// are among them.
func TestTheHistoryKindEnumCoversTheKindsRecorded(t *testing.T) {
	field, ok := reflect.TypeFor[schema.FeatureHistoryEntry]().FieldByName("Kind")
	require.True(t, ok)
	published := strings.Split(field.Tag.Get("enum"), ",")
	require.Equal(t, []string{"STAGE", "TARGET", "FLAG_LINK", "ENTITLEMENT_LINK", "CARRIED"}, published)
	for _, kind := range []schema.HistoryKind{schema.KindStage, schema.KindTarget, schema.KindFlagLink, schema.KindEntitlementLink, schema.KindCarried} {
		require.Contains(t, published, string(kind))
	}
}

// The four roles are published by the body of a link and by the two members
// that carry one, and Valid accepts them alone. A role added to one and not
// the others would be taken by one operation and never answered by another.
func TestEveryRoleEnumListsTheFourRoles(t *testing.T) {
	roles := []schema.FeatureFlagRole{schema.RoleGating, schema.RoleRollout, schema.RoleABTest, schema.RoleKillSwitch}
	names := make([]string, 0, len(roles))
	for _, role := range roles {
		require.True(t, role.Valid(), role)
		names = append(names, string(role))
	}
	want := strings.Join(names, ",")
	for _, other := range []schema.FeatureFlagRole{"", "gating", "Rollout", "AB-TEST", "EXPERIMENT"} {
		require.False(t, other.Valid(), "%q", other)
	}

	for _, member := range []struct {
		of    reflect.Type
		field string
	}{
		{reflect.TypeFor[schema.FeatureFlagLinkChange](), "Role"},
		{reflect.TypeFor[schema.FeatureFlagLink](), "Role"},
		{reflect.TypeFor[schema.FeatureFlagLinkMove](), "Role"},
		{reflect.TypeFor[schema.FeatureFlagLinkMove](), "FromRole"},
	} {
		field, ok := member.of.FieldByName(member.field)
		require.True(t, ok, "%s.%s", member.of.Name(), member.field)
		require.Equal(t, want, field.Tag.Get("enum"), "%s.%s", member.of.Name(), member.field)
	}
}
