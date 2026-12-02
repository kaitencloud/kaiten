// Package authorityinputs reads Core facts, not authority. Its caller must
// already have authenticated and bound the target using server-owned data.
package authorityinputs

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	entitlementschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/schema"
)

// Target selects one entitlement on one instance by immutable ID, scoped to
// the owning organization. It is not proof of a KbK binding.
type Target struct {
	OrganizationID uuid.UUID
	InstanceID     uuid.UUID
	EntitlementID  uuid.UUID
}

type Snapshot struct {
	Target
	EntitlementType    entitlementschema.Type
	AssignedLicenseID  uuid.UUID
	DeploymentZoneID   *uuid.UUID      // Stored Core zone, not a verified fleet binding.
	TermStartsAt       time.Time       // Inclusive.
	TermEndsAt         time.Time       // Exclusive; not an admission deadline.
	StatementStartedAt time.Time       // Audit time, not the grant view's evaluation clock.
	Grant              *EffectiveGrant // Nil for a known target with no effective grant.
}

type EffectiveGrant struct {
	Value                          schema.EntitlementValue
	LimitCapExceededOveragePercent *int16
	LicenseEntitlementID           *uuid.UUID
	// Source is the layer that grants the entitlement, not necessarily the
	// layer that sets its effective value (e.g. a boost of a license grant).
	Source string
}

// Read returns pgx.ErrNoRows for an unknown or foreign target. It neither
// evaluates the term nor decides whether a grant is sufficient for an action.
// Use pool-backed queries for a fresh read: the effective view uses its own
// clock unless a report transaction has overridden it.
func Read(ctx context.Context, queries *db.Queries, target Target) (*Snapshot, error) {
	if target.OrganizationID == uuid.Nil || target.InstanceID == uuid.Nil || target.EntitlementID == uuid.Nil {
		return nil, errors.New("authority inputs require an organization, instance and entitlement ID")
	}
	row, err := queries.GetAssignedLicenseAndEffectiveGrant(ctx, db.GetAssignedLicenseAndEffectiveGrantParams{
		OrganizationID: target.OrganizationID,
		InstanceID:     target.InstanceID,
		EntitlementID:  target.EntitlementID,
	})
	if err != nil {
		return nil, err
	}
	if !row.StartLicenseDate.Valid || row.StartLicenseDate.InfinityModifier != pgtype.Finite ||
		!row.EndLicenseDate.Valid || row.EndLicenseDate.InfinityModifier != pgtype.Finite ||
		!row.StatementStartedAt.Valid || row.StatementStartedAt.InfinityModifier != pgtype.Finite {
		return nil, errors.New("authority inputs contain an incomplete or non-finite term or read time")
	}

	result := &Snapshot{
		Target: Target{
			OrganizationID: row.OrganizationID,
			InstanceID:     row.InstanceID,
			EntitlementID:  row.EntitlementID,
		},
		EntitlementType:    entitlementschema.Type(row.EntitlementType),
		AssignedLicenseID:  row.LicenseID,
		DeploymentZoneID:   row.DeploymentZoneID,
		TermStartsAt:       row.StartLicenseDate.Time.UTC(),
		TermEndsAt:         row.EndLicenseDate.Time.UTC(),
		StatementStartedAt: row.StatementStartedAt.Time.UTC(),
	}
	if row.GrantedEntitlementID == nil {
		return result, nil
	}
	grantValue, err := schema.ParseEntitlementValue(row.EffectiveValue)
	if err != nil {
		return nil, fmt.Errorf("decode effective grant: %w", err)
	}
	if grantValue == nil || row.Source == nil {
		return nil, errors.New("authority inputs contain an incomplete effective grant")
	}
	result.Grant = &EffectiveGrant{
		Value:                          *grantValue,
		LimitCapExceededOveragePercent: row.EffectiveOveragePercent,
		LicenseEntitlementID:           row.LicenseEntitlementID,
		Source:                         *row.Source,
	}
	return result, nil
}
