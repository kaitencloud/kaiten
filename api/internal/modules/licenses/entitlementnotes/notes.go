// Package entitlementnotes holds what the rest of the licenses module needs to
// know of the notes on a version's cells (license_entitlement_note): reading
// them, the guard that keeps a version with a cell to decide from being
// published, and the clearing of a mark by a new grant. The two operations that
// read and write notes are getlicenseentitlementnotes and
// updatelicenseentitlementnotes; publishlicense and
// associateentitlementwithlicense call the other two from their transactions.
//
// A note grants nothing: nothing here records an event.
package entitlementnotes

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/dbmap"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// CellsToDecideCode is the refusal of a publication while a cell is to decide.
const CellsToDecideCode = "PublishLicense.CellsToDecide"

// Read is the notes of one version, ordered by entitlement slug, never nil: a
// version with none answers an empty list. The policy in ctx must already be
// resolved for the organization.
func Read(ctx context.Context, queries *db.Queries, policy aiusage.Policy, organizationID, licenseID uuid.UUID) ([]schema.LicenseEntitlementNote, error) {
	rows, err := queries.GetLicenseEntitlementNotesByLicenseIDs(ctx, db.GetLicenseEntitlementNotesByLicenseIDsParams{
		OrganizationID: organizationID,
		LicenseIds:     []uuid.UUID{licenseID},
		HideAi:         !policy.Enabled(ctx),
	})
	if err != nil {
		return nil, err
	}

	notes := dbmap.ToLicenseEntitlementNotes(rows)[licenseID]
	if notes == nil {
		notes = []schema.LicenseEntitlementNote{}
	}
	return notes, nil
}

// GuardPublication is the publication's guard. While AI is off for the
// organization, a mark on an AI credit entitlement is hidden from every read
// and cannot be written, so a version holding one is refused as AI (403
// AIUsage.Disabled, naming nothing hidden) rather than held by a mark nobody
// can see or clear. Then RefuseCellsToDecide holds a version with a cell still
// to decide. Only the publication counts the AI mark: what an instance may do
// with the version, and deleting it, never depend on a mark.
func GuardPublication(policy aiusage.Policy) func(ctx context.Context, queries *db.Queries, organizationID uuid.UUID, slug string) error {
	return func(ctx context.Context, queries *db.Queries, organizationID uuid.UUID, slug string) error {
		ctx = policy.ForOrganization(ctx, organizationID)
		if !policy.Enabled(ctx) {
			marked, err := queries.LicenseHasAIMarkToDecide(ctx, db.LicenseHasAIMarkToDecideParams{
				OrganizationID: organizationID,
				LicenseSlug:    slug,
			})
			if err != nil {
				return err
			}
			if marked {
				return policy.RequireEnabled(ctx)
			}
		}
		return RefuseCellsToDecide(ctx, queries, organizationID, slug)
	}
}

// RefuseCellsToDecide holds a publication: a version that still has a
// cell to decide is not put on sale, since what it sells is not settled. It
// runs under the version's lock, which a write of notes takes too, so the marks
// it reads are the ones the publication would publish. The refusal lists the
// entitlements, one entry of errors[] each, with the slug as its value.
func RefuseCellsToDecide(ctx context.Context, queries *db.Queries, organizationID uuid.UUID, slug string) error {
	slugs, err := queries.GetEntitlementsToDecideForLicense(ctx, db.GetEntitlementsToDecideForLicenseParams{
		OrganizationID: organizationID,
		LicenseSlug:    slug,
	})
	if err != nil {
		return err
	}
	if len(slugs) == 0 {
		return nil
	}
	return CellsToDecide(slug, slugs)
}

// CellsToDecide is the refusal RefuseCellsToDecide answers, for the
// entitlements given.
func CellsToDecide(licenseSlug string, entitlementSlugs []string) error {
	details := make([]*kaitenerrors.ErrorDetail, len(entitlementSlugs))
	for i, entitlementSlug := range entitlementSlugs {
		details[i] = &kaitenerrors.ErrorDetail{
			Message:  "this entitlement is still to decide on the version",
			Location: "entitlement",
			Value:    entitlementSlug,
		}
	}
	return kaitenerrors.ConflictWithErrors(CellsToDecideCode,
		fmt.Sprintf("License %q has entitlements still to decide (%s); decide them, or clear their mark, before publishing it",
			licenseSlug, strings.Join(entitlementSlugs, ", ")),
		details...)
}

// ClearToDecide is what a new grant does to its cell's note, in the grant's
// transaction: the grant decides the cell, so the mark goes. A note that was
// only the mark goes with it; one with a text keeps the text.
func ClearToDecide(ctx context.Context, queries *db.Queries, organizationID, licenseID, entitlementID, userID uuid.UUID) error {
	if err := queries.DeleteEmptyLicenseEntitlementNoteToDecide(ctx, db.DeleteEmptyLicenseEntitlementNoteToDecideParams{
		OrganizationID: organizationID,
		LicenseID:      licenseID,
		EntitlementID:  entitlementID,
	}); err != nil {
		return err
	}
	return queries.ClearLicenseEntitlementToDecide(ctx, db.ClearLicenseEntitlementToDecideParams{
		UserID:         userID,
		OrganizationID: organizationID,
		LicenseID:      licenseID,
		EntitlementID:  entitlementID,
	})
}

// LockForGrant takes the version FOR SHARE before a grant is created on it, so
// the grant and a write of notes on the same version run one after the other:
// a mark the write checked against the grants cannot be put beside a grant
// created meanwhile. A grant takes it before any other lock, so the two never
// wait on each other in opposite orders. An unknown slug locks nothing and is
// no error: the grant's own lookup reports it.
func LockForGrant(ctx context.Context, queries *db.Queries, organizationID uuid.UUID, licenseSlug string) error {
	_, err := queries.LockLicenseForGrantBySlug(ctx, db.LockLicenseForGrantBySlugParams{
		OrganizationID: organizationID,
		Slug:           licenseSlug,
	})
	return err
}
