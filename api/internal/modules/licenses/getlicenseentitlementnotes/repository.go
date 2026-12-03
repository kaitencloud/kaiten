package getlicenseentitlementnotes

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/entitlementnotes"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

type QueryRepository struct {
	queries *db.Queries
	policy  aiusage.Policy
}

func NewQueryRepository(queries *db.Queries, policy aiusage.Policy) *QueryRepository {
	return &QueryRepository{queries: queries, policy: policy}
}

// GetLicenseEntitlementNotes is the notes of one version.
func (r *QueryRepository) GetLicenseEntitlementNotes(ctx context.Context, licenseSlug string, organizationID uuid.UUID) ([]schema.LicenseEntitlementNote, error) {
	ctx = r.policy.ForOrganization(ctx, organizationID)

	license, err := r.queries.GetOneLicense(ctx, db.GetOneLicenseParams{OrganizationID: organizationID, Slug: licenseSlug})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, kaitenerrors.NotFound("GetLicenseEntitlementNotes.LicenseNotFound", "License with slug "+licenseSlug+" not found")
		}
		return nil, err
	}

	return entitlementnotes.Read(ctx, r.queries, r.policy, organizationID, license.ID)
}
