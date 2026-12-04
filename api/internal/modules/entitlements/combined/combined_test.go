package combined

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/period"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	"github.com/kaitencloud/kaiten/api/internal/shared/ptr"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func TestParse_NamesTheRuleBroken(t *testing.T) {
	source := func(slug, weight string) schema.EntitlementSource {
		return schema.EntitlementSource{EntitlementSlug: slug, Weight: weight}
	}

	for _, tt := range []struct {
		name    string
		sources []schema.EntitlementSource
		code    string
	}{
		{"none", nil, "UpdateEntitlement.CombinedSourcesRequired"},
		{"one", []schema.EntitlementSource{source("a-source", "1")}, "UpdateEntitlement.CombinedSourcesRequired"},
		{"twice", []schema.EntitlementSource{source("a-source", "1"), source("a-source", "1")}, "UpdateEntitlement.CombinedSourceDuplicate"},
		{"weight zero", []schema.EntitlementSource{source("a-source", "0"), source("b-source", "1")}, "UpdateEntitlement.CombinedSourceWeightInvalid"},
		{"weight text", []schema.EntitlementSource{source("a-source", "x"), source("b-source", "1")}, "UpdateEntitlement.CombinedSourceWeightInvalid"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := Parse("UpdateEntitlement", tt.sources)

			require.Error(t, err)
			require.True(t, kaitenerrors.IsUnprocessable(err), "every one is a 422")
			require.Equal(t, tt.code, kaitenerrors.GetCode(err))
		})
	}

	parsed, err := Parse("CreateEntitlement", []schema.EntitlementSource{source("a-source", "0.4"), source("b-source", "")})
	require.NoError(t, err)
	require.Len(t, parsed, 2)
}

func TestRefuseWarningThreshold(t *testing.T) {
	require.NoError(t, RefuseWarningThreshold("CreateEntitlement", nil))
	require.NoError(t, RefuseWarningThreshold("CreateEntitlement", ptr.To(int32(0))), "0 is what the API answers for every NUMBER")

	err := RefuseWarningThreshold("CreateEntitlement", ptr.To(int32(80)))
	require.True(t, kaitenerrors.IsUnprocessable(err))
	require.Equal(t, "CreateEntitlement.CombinedWarningThreshold", kaitenerrors.GetCode(err))
}

func TestCheckWindow(t *testing.T) {
	monthly := &Resolved{ResetPeriod: ptr.To(period.Month), ResetAnchor: ptr.To(period.Calendar)}
	lifetime := &Resolved{}

	t.Run("a caller that sends none is given the sources'", func(t *testing.T) {
		require.NoError(t, monthly.CheckWindow("CreateEntitlement", nil, nil))
		require.NoError(t, lifetime.CheckWindow("CreateEntitlement", nil, nil))
	})

	t.Run("a caller that sends the sources' is accepted", func(t *testing.T) {
		require.NoError(t, monthly.CheckWindow("CreateEntitlement", ptr.To(period.Month), ptr.To(period.Calendar)))
	})

	for _, tt := range []struct {
		name     string
		resolved *Resolved
		period   *period.ResetPeriod
		anchor   *period.ResetAnchor
	}{
		{"another period", monthly, ptr.To(period.Week), ptr.To(period.Calendar)},
		{"another anchor", monthly, ptr.To(period.Month), ptr.To(period.LicenseStart)},
		{"a period for lifetime sources", lifetime, ptr.To(period.Month), ptr.To(period.Calendar)},
		{"a lifetime one for periodic sources: sending the anchor alone", monthly, nil, ptr.To(period.Calendar)},
	} {
		t.Run(tt.name, func(t *testing.T) {
			err := tt.resolved.CheckWindow("UpdateEntitlement", tt.period, tt.anchor)

			require.Error(t, err)
			require.True(t, kaitenerrors.IsUnprocessable(err))
			require.Equal(t, "UpdateEntitlement.CombinedWindowMismatch", kaitenerrors.GetCode(err))
		})
	}
}

// sourcesDB is a db.DBTX that answers the one statement Resolve makes, the lock of the
// sources, with the rows it holds: what the rules read, without a database.
type sourcesDB struct {
	rows []db.LockSourceEntitlementsRow
}

func (sourcesDB) Exec(context.Context, string, ...any) (pgconn.CommandTag, error) {
	return pgconn.CommandTag{}, errors.New("sourcesDB: Exec not supported")
}

func (d sourcesDB) Query(context.Context, string, ...any) (pgx.Rows, error) {
	return &sourceRows{rows: d.rows}, nil
}

func (sourcesDB) QueryRow(context.Context, string, ...any) pgx.Row { return nil }

type sourceRows struct {
	rows []db.LockSourceEntitlementsRow
	next int
}

func (*sourceRows) Close()                                       {}
func (*sourceRows) Err() error                                   { return nil }
func (*sourceRows) CommandTag() pgconn.CommandTag                { return pgconn.CommandTag{} }
func (*sourceRows) FieldDescriptions() []pgconn.FieldDescription { return nil }
func (*sourceRows) Values() ([]any, error)                       { return nil, nil }
func (*sourceRows) RawValues() [][]byte                          { return nil }
func (*sourceRows) Conn() *pgx.Conn                              { return nil }

func (r *sourceRows) Next() bool {
	r.next++
	return r.next <= len(r.rows)
}

// Scan fills the columns in the order LockSourceEntitlements selects them.
func (r *sourceRows) Scan(dest ...any) error {
	row := r.rows[r.next-1]
	*dest[0].(*uuid.UUID) = row.ID
	*dest[1].(*string) = row.Slug
	*dest[2].(*db.EntitlementType) = row.Type
	*dest[3].(**db.AggregationMethod) = row.AggregationMethod
	*dest[4].(*db.EntitlementUsageSource) = row.UsageSource
	*dest[5].(*db.EntitlementLimitScope) = row.LimitScope
	*dest[6].(**db.EntitlementResetPeriod) = row.ResetPeriod
	*dest[7].(**db.EntitlementResetAnchor) = row.ResetAnchor
	return nil
}

// storedSource is a stored entitlement a combined one could sum: a NUMBER summed by SUM, for the
// whole instance, on a lifetime counter, unless the mutation says otherwise.
func storedSource(slug string, mutate ...func(*db.LockSourceEntitlementsRow)) db.LockSourceEntitlementsRow {
	row := db.LockSourceEntitlementsRow{
		ID: uuid.New(), Slug: slug, Type: db.EntitlementTypeNUMBER,
		AggregationMethod: ptr.To(db.AggregationMethodSUM),
		UsageSource:       db.EntitlementUsageSourceCALCULATEDUSAGE,
		LimitScope:        db.EntitlementLimitScopeINSTANCE,
	}
	for _, m := range mutate {
		m(&row)
	}
	return row
}

func perResource(row *db.LockSourceEntitlementsRow) {
	row.LimitScope = db.EntitlementLimitScopeRESOURCE
}

func resolve(operation string, rows []db.LockSourceEntitlementsRow, named ...string) (*Resolved, error) {
	sources := make([]schema.ParsedSource, len(named))
	for i, slug := range named {
		sources[i] = schema.ParsedSource{EntitlementSlug: slug, Weight: decimal.NewFromInt(1)}
	}

	return Resolve(context.Background(), db.New(sourcesDB{rows: rows}), aiusage.Policy{}, uuid.New(), operation, sources, nil)
}

func TestResolve_ASourceThatCountsPerResourceIsRefused(t *testing.T) {
	for _, operation := range []string{"CreateEntitlement", "UpdateEntitlement"} {
		t.Run(operation, func(t *testing.T) {
			_, err := resolve(operation, []db.LockSourceEntitlementsRow{
				storedSource("seats"), storedSource("sources-per-competitor", perResource),
			}, "seats", "sources-per-competitor")

			require.Error(t, err)
			require.True(t, kaitenerrors.IsUnprocessable(err), "a 422")
			require.Equal(t, operation+".SourceIsPerResource", kaitenerrors.GetCode(err))
			require.Equal(t,
				`source "sources-per-competitor" counts per resource: a combined entitlement sums counters that apply to the whole instance`,
				err.Error(), "the message names the source and says why")
		})
	}

	t.Run("wherever it is named", func(t *testing.T) {
		rows := []db.LockSourceEntitlementsRow{storedSource("seats"), storedSource("storage"), storedSource("sources-per-competitor", perResource)}

		for _, order := range [][]string{
			{"sources-per-competitor", "seats", "storage"},
			{"seats", "sources-per-competitor", "storage"},
			{"seats", "storage", "sources-per-competitor"},
		} {
			_, err := resolve("CreateEntitlement", rows, order...)

			require.Equal(t, "CreateEntitlement.SourceIsPerResource", kaitenerrors.GetCode(err), "%v", order)
		}
	})

	t.Run("every source that counts for the whole instance is summed", func(t *testing.T) {
		resolved, err := resolve("CreateEntitlement", []db.LockSourceEntitlementsRow{storedSource("seats"), storedSource("storage")}, "seats", "storage")

		require.NoError(t, err)
		require.Len(t, resolved.Sources, 2)
	})
}

// The scope is read before what a source is aggregated by or the window it counts over,
// as the model of the console refuses: a per-resource source that is also averaged, or on
// another window, is told for what it is first.
func TestResolve_ThePerResourceRuleComesBesideTheOthersInOrder(t *testing.T) {
	monthly := func(row *db.LockSourceEntitlementsRow) {
		row.ResetPeriod = ptr.To(db.EntitlementResetPeriodMONTH)
		row.ResetAnchor = ptr.To(db.EntitlementResetAnchorCALENDAR)
	}
	average := func(row *db.LockSourceEntitlementsRow) { row.AggregationMethod = ptr.To(db.AggregationMethodAVERAGE) }
	combinedSource := func(row *db.LockSourceEntitlementsRow) { row.UsageSource = db.EntitlementUsageSourceCOMBINEDUSAGE }

	for _, tt := range []struct {
		name string
		rows []db.LockSourceEntitlementsRow
		code string
	}{
		{"averaged", []db.LockSourceEntitlementsRow{storedSource("a-source"), storedSource("b-source", perResource, average)}, "SourceIsPerResource"},
		{"on another window", []db.LockSourceEntitlementsRow{storedSource("a-source"), storedSource("b-source", perResource, monthly)}, "SourceIsPerResource"},
		{"not a number", []db.LockSourceEntitlementsRow{storedSource("a-source"), storedSource("b-source", func(row *db.LockSourceEntitlementsRow) {
			row.Type, row.AggregationMethod = db.EntitlementTypeBOOLEAN, nil
		})}, "SourceUnsupportedType"},
		{"a combined one", []db.LockSourceEntitlementsRow{storedSource("a-source"), storedSource("b-source", combinedSource)}, "SourceIsCombined"},
		{"averaged alone", []db.LockSourceEntitlementsRow{storedSource("a-source"), storedSource("b-source", average)}, "SourceUnsupportedAggregation"},
		{"on another window alone", []db.LockSourceEntitlementsRow{storedSource("a-source"), storedSource("b-source", monthly)}, "SourceWindowMismatch"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := resolve("UpdateEntitlement", tt.rows, "a-source", "b-source")

			require.Equal(t, "UpdateEntitlement."+tt.code, kaitenerrors.GetCode(err))
		})
	}

	t.Run("a source the organization does not have is a 404 before any rule", func(t *testing.T) {
		_, err := resolve("CreateEntitlement", []db.LockSourceEntitlementsRow{storedSource("a-source")}, "a-source", "b-source")

		require.True(t, kaitenerrors.IsNotFound(err))
		require.Equal(t, "CreateEntitlement.SourceNotFound", kaitenerrors.GetCode(err))
	})
}
