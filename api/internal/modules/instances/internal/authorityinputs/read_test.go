package authorityinputs_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	entitlementschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/internal/authorityinputs"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
)

type rowFunc func(...any) error

func (f rowFunc) Scan(dest ...any) error { return f(dest...) }

type readStore struct {
	db.DBTX // Only QueryRow is supported. Exec or Query fails the test.
	t       *testing.T
	target  authorityinputs.Target
	row     pgx.Row
	calls   int
}

func (s *readStore) QueryRow(_ context.Context, sql string, args ...any) pgx.Row {
	s.calls++
	require.Equal(s.t, 1, s.calls, "term and grant must come from one statement")
	require.Equal(s.t, []any{s.target.EntitlementID, s.target.InstanceID, s.target.OrganizationID}, args)
	for _, part := range []string{
		"LEFT JOIN instance_effective_entitlement iee",
		"e.id = $1", "e.organization_id = i.organization_id",
		"iee.organization_id = i.organization_id", "iee.entitlement_id = e.id", "iee.instance_id = i.id",
		"i.id = $2", "i.organization_id = $3",
	} {
		require.Contains(s.t, sql, part)
	}
	for _, part := range []string{"entitlement_usage", "ai_inference", "instance_billing", "set_config", "FOR UPDATE"} {
		require.NotContains(s.t, sql, part)
	}
	return s.row
}

func TestReadKeepsTermAndEffectiveGrantSeparateFromAdmission(t *testing.T) {
	t.Parallel()
	target := authorityinputs.Target{OrganizationID: uuid.New(), InstanceID: uuid.New(), EntitlementID: uuid.New()}
	licenseID, zoneID, licenseEntitlementID := uuid.New(), uuid.New(), uuid.New()
	start := time.Date(2026, 11, 1, 17, 0, 0, 0, time.FixedZone("offset", 8*60*60))
	end := start.Add(time.Hour)
	for _, tc := range []struct {
		name           string
		value          string
		number         float64
		source         string
		licenseGrantID *uuid.UUID
		overage        int16
		errorContains  string
	}{
		{"no grant", "", 0, "", nil, 0, ""},
		{"zero is a grant", `{"type":"number","value":0}`, 0, schema.SourceLicense, &licenseEntitlementID, 0, ""},
		{"exception-only unlimited grant", `{"type":"number","value":-1}`, -1, schema.SourceException, nil, -1, ""},
		{"incomplete grant", "", 0, schema.SourceLicense, &licenseEntitlementID, 0, "incomplete effective grant"},
		{"invalid grant", `{"type":"unknown"}`, 0, schema.SourceLicense, &licenseEntitlementID, 0, "decode effective grant"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := &readStore{t: t, target: target, row: rowFunc(func(dest ...any) error {
				*dest[0].(*uuid.UUID) = target.InstanceID
				*dest[1].(*uuid.UUID) = target.OrganizationID
				*dest[2].(**uuid.UUID) = &zoneID
				*dest[3].(*uuid.UUID) = licenseID
				*dest[4].(*pgtype.Timestamp) = pgtype.Timestamp{Time: start, Valid: true}
				*dest[5].(*pgtype.Timestamp) = pgtype.Timestamp{Time: end, Valid: true}
				*dest[6].(*uuid.UUID) = target.EntitlementID
				*dest[7].(*db.EntitlementType) = db.EntitlementTypeNUMBER
				if tc.source != "" {
					*dest[8].(**uuid.UUID) = &target.EntitlementID
					*dest[9].(*[]byte) = []byte(tc.value)
					*dest[10].(**int16) = &tc.overage
					*dest[11].(**uuid.UUID) = tc.licenseGrantID
					*dest[12].(**string) = &tc.source
				}
				// At the exclusive Core term end, the read still returns the facts.
				*dest[13].(*pgtype.Timestamptz) = pgtype.Timestamptz{Time: end, Valid: true}
				return nil
			})}
			got, err := authorityinputs.Read(t.Context(), db.New(store), target)
			require.Equal(t, 1, store.calls)
			if tc.errorContains != "" {
				require.ErrorContains(t, err, tc.errorContains)
				require.Nil(t, got)
				return
			}
			require.NoError(t, err)
			require.Equal(t, target, got.Target)
			require.Equal(t, licenseID, got.AssignedLicenseID)
			require.Equal(t, &zoneID, got.DeploymentZoneID)
			require.Equal(t, start.UTC(), got.TermStartsAt)
			require.Equal(t, end.UTC(), got.TermEndsAt)
			require.Equal(t, end.UTC(), got.StatementStartedAt)
			require.Equal(t, entitlementschema.Number, got.EntitlementType)
			if tc.source == "" {
				require.Nil(t, got.Grant)
				return
			}
			require.NotNil(t, got.Grant)
			require.NotNil(t, got.Grant.Value.Number)
			require.Equal(t, tc.number, got.Grant.Value.Number.Value)
			require.Equal(t, tc.source, got.Grant.Source)
			require.Equal(t, &tc.overage, got.Grant.LimitCapExceededOveragePercent)
			require.Equal(t, tc.licenseGrantID, got.Grant.LicenseEntitlementID)
		})
	}
}

func TestReadDoesNotReturnFactsOnLookupFailure(t *testing.T) {
	t.Parallel()
	target := authorityinputs.Target{OrganizationID: uuid.New(), InstanceID: uuid.New(), EntitlementID: uuid.New()}
	for _, failure := range []error{pgx.ErrNoRows, context.Canceled, errors.New("database unavailable")} {
		t.Run(failure.Error(), func(t *testing.T) {
			store := &readStore{t: t, target: target, row: rowFunc(func(...any) error { return failure })}
			snapshot, err := authorityinputs.Read(t.Context(), db.New(store), target)
			require.ErrorIs(t, err, failure)
			require.Nil(t, snapshot)
		})
	}
	t.Run("unbound target", func(t *testing.T) {
		store := &readStore{t: t}
		snapshot, err := authorityinputs.Read(t.Context(), db.New(store), authorityinputs.Target{})
		require.Error(t, err)
		require.Nil(t, snapshot)
		require.Zero(t, store.calls)
	})
}
