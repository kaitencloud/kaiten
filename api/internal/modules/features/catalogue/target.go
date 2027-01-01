package catalogue

import (
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

// periodPattern is the contract's pattern on FeatureTarget.period, with a
// group per unit: a year (2027), a quarter (2027-Q1), a half (2027-H1) or a
// month (2027-03). Never a day.
var periodPattern = regexp.MustCompile(`^([0-9]{4})(?:-Q([1-4])|-H([12])|-(0[1-9]|1[0-2]))?$`)

var (
	errInvalidPeriod = errors.New("a target period is a year (2027), a half (2027-H1), a quarter (2027-Q1) or a month (2027-03)")
	errInvalidStage  = errors.New("a target names one of the six stages")
)

// Period is a target period as the database stores it: its unit, and its
// first day at midnight UTC. A period's start is on a boundary of its unit,
// which the database's CHECKs hold too, so one period has one spelling.
type Period struct {
	Unit  db.FeatureTargetPeriodUnit
	Start time.Time
}

// ParsePeriod reads a period as the API spells it. Every spelling the
// contract's pattern accepts names exactly one period, and Render spells it
// back the same way.
func ParsePeriod(period string) (Period, error) {
	match := periodPattern.FindStringSubmatch(period)
	if match == nil {
		return Period{}, fmt.Errorf("%w, not %q", errInvalidPeriod, period)
	}
	// Four digits, by the pattern: Atoi cannot fail.
	year, _ := strconv.Atoi(match[1])
	unit, month := db.FeatureTargetPeriodUnitYEAR, 1
	switch {
	case match[2] != "":
		quarter, _ := strconv.Atoi(match[2])
		unit, month = db.FeatureTargetPeriodUnitQUARTER, (quarter-1)*3+1
	case match[3] != "":
		half, _ := strconv.Atoi(match[3])
		unit, month = db.FeatureTargetPeriodUnitHALF, (half-1)*6+1
	case match[4] != "":
		month, _ = strconv.Atoi(match[4])
		unit = db.FeatureTargetPeriodUnitMONTH
	}
	return Period{Unit: unit, Start: time.Date(year, time.Month(month), 1, 0, 0, 0, 0, time.UTC)}, nil
}

// Render spells the period as the API does. A start that is not the first
// day of its unit has no spelling: Render reports it rather than round it.
func (p Period) Render() (string, error) {
	start := p.Start.UTC()
	year, month := start.Year(), int(start.Month())
	if start.Day() != 1 || start.Hour() != 0 || start.Minute() != 0 || start.Second() != 0 || start.Nanosecond() != 0 || year < 0 || year > 9999 {
		return "", p.misaligned()
	}
	switch p.Unit {
	case db.FeatureTargetPeriodUnitYEAR:
		if month != 1 {
			return "", p.misaligned()
		}
		return fmt.Sprintf("%04d", year), nil
	case db.FeatureTargetPeriodUnitHALF:
		if month != 1 && month != 7 {
			return "", p.misaligned()
		}
		return fmt.Sprintf("%04d-H%d", year, month/6+1), nil
	case db.FeatureTargetPeriodUnitQUARTER:
		if (month-1)%3 != 0 {
			return "", p.misaligned()
		}
		return fmt.Sprintf("%04d-Q%d", year, (month-1)/3+1), nil
	case db.FeatureTargetPeriodUnitMONTH:
		return fmt.Sprintf("%04d-%02d", year, month), nil
	}
	return "", fmt.Errorf("feature target: unknown period unit %q", p.Unit)
}

func (p Period) misaligned() error {
	return fmt.Errorf("feature target: %s is not the first day of a %s", p.Start.Format(time.RFC3339), p.Unit)
}

// Target is a target as feature and feature_history store it: the stage
// aimed at, and the period.
type Target struct {
	Stage  db.FeatureStage
	Period Period
}

// ParseTarget reads a target as the API writes it; nil when there is none.
func ParseTarget(target *schema.FeatureTarget) (*Target, error) {
	if target == nil {
		return nil, nil
	}
	if !target.Stage.Valid() {
		return nil, errInvalidStage
	}
	period, err := ParsePeriod(target.Period)
	if err != nil {
		return nil, err
	}
	return &Target{Stage: db.FeatureStage(target.Stage), Period: period}, nil
}

// Schema presents the target as the API reads it; nil for none.
func (t *Target) Schema() (*schema.FeatureTarget, error) {
	if t == nil {
		return nil, nil
	}
	period, err := t.Period.Render()
	if err != nil {
		return nil, err
	}
	return &schema.FeatureTarget{Stage: schema.Stage(t.Stage), Period: period}, nil
}

// Columns are the three columns that store the target: all NULL for none.
func (t *Target) Columns() (*db.FeatureStage, *db.FeatureTargetPeriodUnit, pgtype.Date) {
	if t == nil {
		return nil, nil, pgtype.Date{}
	}
	stage, unit := t.Stage, t.Period.Unit
	return &stage, &unit, pgtype.Date{Time: t.Period.Start, InfinityModifier: pgtype.Finite, Valid: true}
}

// SameTarget reports whether a and b are the same target, none included.
func SameTarget(a, b *Target) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.Stage == b.Stage && a.Period.Unit == b.Period.Unit && a.Period.Start.Equal(b.Period.Start)
}

// StoredTarget reads the target a Feature row stores; nil for none.
func StoredTarget(row db.Feature) (*Target, error) {
	return targetOf(row.TargetStage, row.TargetPeriodUnit, row.TargetPeriodStart)
}

// targetOf reads a target's three columns; nil when they are NULL. The
// database keeps them all set or all NULL; one without the others is
// reported rather than read as no target.
func targetOf(stage *db.FeatureStage, unit *db.FeatureTargetPeriodUnit, start pgtype.Date) (*Target, error) {
	if stage == nil && unit == nil && !start.Valid {
		return nil, nil
	}
	if stage == nil || unit == nil || !start.Valid {
		return nil, errors.New("feature target: a stored target is missing its stage, unit or start")
	}
	return &Target{Stage: *stage, Period: Period{Unit: *unit, Start: start.Time.UTC()}}, nil
}
