package catalogue

import (
	"reflect"
	"regexp"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

func day(year int, month time.Month) time.Time {
	return time.Date(year, month, 1, 0, 0, 0, 0, time.UTC)
}

func TestParsePeriodReadsEachSpellingAsItsUnitAndFirstDay(t *testing.T) {
	cases := []struct {
		period string
		want   Period
	}{
		{"2027", Period{Unit: db.FeatureTargetPeriodUnitYEAR, Start: day(2027, time.January)}},
		{"2027-H1", Period{Unit: db.FeatureTargetPeriodUnitHALF, Start: day(2027, time.January)}},
		{"2027-H2", Period{Unit: db.FeatureTargetPeriodUnitHALF, Start: day(2027, time.July)}},
		{"2027-Q1", Period{Unit: db.FeatureTargetPeriodUnitQUARTER, Start: day(2027, time.January)}},
		{"2027-Q2", Period{Unit: db.FeatureTargetPeriodUnitQUARTER, Start: day(2027, time.April)}},
		{"2027-Q3", Period{Unit: db.FeatureTargetPeriodUnitQUARTER, Start: day(2027, time.July)}},
		{"2027-Q4", Period{Unit: db.FeatureTargetPeriodUnitQUARTER, Start: day(2027, time.October)}},
		{"2027-01", Period{Unit: db.FeatureTargetPeriodUnitMONTH, Start: day(2027, time.January)}},
		{"2027-03", Period{Unit: db.FeatureTargetPeriodUnitMONTH, Start: day(2027, time.March)}},
		{"2027-12", Period{Unit: db.FeatureTargetPeriodUnitMONTH, Start: day(2027, time.December)}},
	}
	for _, c := range cases {
		t.Run(c.period, func(t *testing.T) {
			got, err := ParsePeriod(c.period)
			require.NoError(t, err)
			require.Equal(t, c.want.Unit, got.Unit)
			require.True(t, c.want.Start.Equal(got.Start), "start %s, want %s", got.Start, c.want.Start)

			// One period, one spelling: rendering gives back what was parsed.
			rendered, err := got.Render()
			require.NoError(t, err)
			require.Equal(t, c.period, rendered)
		})
	}
}

// refusedPeriods are spellings the contract refuses: a day, a lower case
// unit, an out-of-range quarter, half or month, a short year, padding.
var refusedPeriods = []string{
	"", "27", "202", "20270", "2027-", "2027-Q0", "2027-Q5", "2027-q1", "2027-H0", "2027-H3",
	"2027-00", "2027-13", "2027-3", "2027-03-01", " 2027", "2027 ", "2027-Q1-H1", "Q1-2027",
}

func TestParsePeriodRefusesWhatTheContractRefuses(t *testing.T) {
	for _, period := range refusedPeriods {
		t.Run(period, func(t *testing.T) {
			_, err := ParsePeriod(period)
			require.Error(t, err)
		})
	}
}

// The Go pattern adds a capture group per unit to the contract's pattern;
// both must accept and refuse the same spellings, or the schema would let
// through a period Prepare then refuses, or the other way round.
func TestPeriodPatternAgreesWithTheContract(t *testing.T) {
	field, ok := reflect.TypeFor[schema.FeatureTarget]().FieldByName("Period")
	require.True(t, ok)
	contract := regexp.MustCompile(field.Tag.Get("pattern"))

	accepted := []string{"2027", "0000", "9999", "2027-H1", "2027-H2", "2027-Q1", "2027-Q4", "2027-01", "2027-09", "2027-10", "2027-12"}
	for _, period := range accepted {
		require.True(t, contract.MatchString(period), "the contract refuses %q", period)
		require.True(t, periodPattern.MatchString(period), "the catalogue refuses %q", period)
	}
	for _, period := range refusedPeriods {
		require.False(t, contract.MatchString(period), "the contract accepts %q", period)
		require.False(t, periodPattern.MatchString(period), "the catalogue accepts %q", period)
	}
}

func TestRenderRefusesAStartOffItsUnitsBoundary(t *testing.T) {
	cases := map[string]Period{
		"year from July":      {Unit: db.FeatureTargetPeriodUnitYEAR, Start: day(2027, time.July)},
		"half from April":     {Unit: db.FeatureTargetPeriodUnitHALF, Start: day(2027, time.April)},
		"quarter from August": {Unit: db.FeatureTargetPeriodUnitQUARTER, Start: day(2027, time.August)},
		"month from the 15th": {Unit: db.FeatureTargetPeriodUnitMONTH, Start: time.Date(2027, time.March, 15, 0, 0, 0, 0, time.UTC)},
		"month at noon":       {Unit: db.FeatureTargetPeriodUnitMONTH, Start: time.Date(2027, time.March, 1, 12, 0, 0, 0, time.UTC)},
		"unknown unit":        {Unit: db.FeatureTargetPeriodUnit("WEEK"), Start: day(2027, time.January)},
	}
	for name, period := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := period.Render()
			require.Error(t, err)
		})
	}
}

func TestTargetColumnsRoundTrip(t *testing.T) {
	target, err := ParseTarget(&schema.FeatureTarget{Stage: schema.GA, Period: "2027-Q2"})
	require.NoError(t, err)

	stage, unit, start := target.Columns()
	require.Equal(t, db.FeatureStageGA, *stage)
	require.Equal(t, db.FeatureTargetPeriodUnitQUARTER, *unit)
	require.True(t, start.Valid)
	require.True(t, day(2027, time.April).Equal(start.Time))

	stored, err := targetOf(stage, unit, start)
	require.NoError(t, err)
	require.True(t, SameTarget(target, stored))
	presented, err := stored.Schema()
	require.NoError(t, err)
	require.Equal(t, &schema.FeatureTarget{Stage: schema.GA, Period: "2027-Q2"}, presented)
}

func TestNoTargetIsThreeNulls(t *testing.T) {
	var none *Target
	stage, unit, start := none.Columns()
	require.Nil(t, stage)
	require.Nil(t, unit)
	require.False(t, start.Valid)

	stored, err := targetOf(stage, unit, start)
	require.NoError(t, err)
	require.Nil(t, stored)
	presented, err := stored.Schema()
	require.NoError(t, err)
	require.Nil(t, presented)

	parsed, err := ParseTarget(nil)
	require.NoError(t, err)
	require.Nil(t, parsed)
}

func TestTargetOfRefusesAPartialTarget(t *testing.T) {
	stage, unit := db.FeatureStageGA, db.FeatureTargetPeriodUnitYEAR
	_, err := targetOf(&stage, nil, pgtype.Date{})
	require.Error(t, err)
	_, err = targetOf(nil, &unit, pgtype.Date{Time: day(2027, time.January), InfinityModifier: pgtype.Finite, Valid: true})
	require.Error(t, err)
}

func TestParseTargetRefusesAnUnknownStageOrPeriod(t *testing.T) {
	_, err := ParseTarget(&schema.FeatureTarget{Stage: "SHIPPED", Period: "2027"})
	require.Error(t, err)
	_, err = ParseTarget(&schema.FeatureTarget{Stage: schema.Beta, Period: "2027-W12"})
	require.Error(t, err)
}

func TestSameTarget(t *testing.T) {
	parse := func(stage schema.Stage, period string) *Target {
		target, err := ParseTarget(&schema.FeatureTarget{Stage: stage, Period: period})
		require.NoError(t, err)
		return target
	}
	require.True(t, SameTarget(nil, nil))
	require.False(t, SameTarget(nil, parse(schema.GA, "2027")))
	require.False(t, SameTarget(parse(schema.GA, "2027"), nil))
	require.True(t, SameTarget(parse(schema.GA, "2027-Q1"), parse(schema.GA, "2027-Q1")))
	require.False(t, SameTarget(parse(schema.GA, "2027-Q1"), parse(schema.Beta, "2027-Q1")), "another stage")
	require.False(t, SameTarget(parse(schema.GA, "2027-Q1"), parse(schema.GA, "2027-Q2")), "another quarter")
	// The same first day in another unit is another period.
	for _, other := range []string{"2027", "2027-H1", "2027-01"} {
		require.False(t, SameTarget(parse(schema.GA, "2027-Q1"), parse(schema.GA, other)), other)
	}
}
