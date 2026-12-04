package updatelicenseentitlementnotes

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/licenseview"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/entitlementnotes"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// CommandRepository resolves the DBTX active for ctx on each call, so every
// call joins the transaction the use case opened.
type CommandRepository struct {
	uof    *uow.UnitOfWork
	policy aiusage.Policy
}

func NewCommandRepository(uof *uow.UnitOfWork, policy aiusage.Policy) *CommandRepository {
	return &CommandRepository{uof: uof, policy: policy}
}

func (r *CommandRepository) q(ctx context.Context) *db.Queries {
	return db.New(r.uof.DBTX(ctx))
}

// resolved is an entry with its entitlement's identity.
type resolved struct {
	entry       schema.LicenseEntitlementNoteEntry
	entitlement *licenseview.Entitlement
}

// Replace writes the entries on the version and answers its notes afterwards.
// It must run inside a transaction: the version is locked first (as a
// publication locks it), the rules are checked against what that lock holds
// still, and every entry is written or none.
func (r *CommandRepository) Replace(
	ctx context.Context, licenseSlug string, cmd *Command, userID, organizationID uuid.UUID,
) ([]schema.LicenseEntitlementNote, error) {
	ctx = r.policy.ForOrganization(ctx, organizationID)
	queries := r.q(ctx)

	license, err := queries.LockLicenseForNotesBySlug(ctx, db.LockLicenseForNotesBySlugParams{
		OrganizationID: organizationID,
		Slug:           licenseSlug,
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, kaitenerrors.NotFound("UpdateLicenseEntitlementNotes.LicenseNotFound", "License with slug "+licenseSlug+" not found")
		}
		return nil, err
	}

	entries, err := r.resolve(ctx, cmd.Entries, organizationID)
	if err != nil {
		return nil, err
	}
	if err := r.checkMarks(ctx, queries, licenseSlug, license, entries, organizationID); err != nil {
		return nil, err
	}

	for _, e := range entries {
		if err := write(ctx, queries, e, license.ID, userID, organizationID); err != nil {
			return nil, err
		}
	}

	return entitlementnotes.Read(ctx, queries, r.policy, organizationID, license.ID)
}

// resolve names each entry's entitlement, in the organization. One the AI
// policy hides is refused as the policy refuses it everywhere else.
func (r *CommandRepository) resolve(ctx context.Context, entries []schema.LicenseEntitlementNoteEntry, organizationID uuid.UUID) ([]resolved, error) {
	reader := licenseview.New(r.uof.DBTX(ctx))
	out := make([]resolved, len(entries))
	for i, entry := range entries {
		entitlement, err := reader.GetBySlug(ctx, organizationID, entry.EntitlementSlug)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, kaitenerrors.NotFound("UpdateLicenseEntitlementNotes.EntitlementNotFound", "Entitlement with slug "+entry.EntitlementSlug+" not found")
			}
			return nil, err
		}
		if err := r.policy.RequireType(ctx, string(entitlement.Type)); err != nil {
			return nil, err
		}
		out[i] = resolved{entry: entry, entitlement: entitlement}
	}
	return out, nil
}

// checkMarks applies refuseMarks to the entries that mark their cell, reading
// the version's grants for them under the version's lock.
func (r *CommandRepository) checkMarks(
	ctx context.Context, queries *db.Queries, licenseSlug string,
	license db.LockLicenseForNotesBySlugRow, entries []resolved, organizationID uuid.UUID,
) error {
	var marked []uuid.UUID
	for _, e := range entries {
		if e.entry.ToDecide {
			marked = append(marked, e.entitlement.ID)
		}
	}
	if len(marked) == 0 {
		return nil
	}

	grantedIDs, err := queries.GetGrantedEntitlementIDsForLicense(ctx, db.GetGrantedEntitlementIDsForLicenseParams{
		OrganizationID: organizationID,
		LicenseID:      license.ID,
		EntitlementIds: marked,
	})
	if err != nil {
		return err
	}
	granted := make(map[uuid.UUID]bool, len(grantedIDs))
	for _, id := range grantedIDs {
		granted[id] = true
	}

	marks := make([]mark, 0, len(marked))
	for i, e := range entries {
		if !e.entry.ToDecide {
			continue
		}
		marks = append(marks, mark{
			index:           i,
			entitlementSlug: e.entry.EntitlementSlug,
			combined:        e.entitlement.Combined,
			granted:         granted[e.entitlement.ID],
		})
	}
	return refuseMarks(licenseSlug, schema.LifecycleState(license.LifecycleState), marks)
}

func write(ctx context.Context, queries *db.Queries, e resolved, licenseID, userID, organizationID uuid.UUID) error {
	if removes(e.entry) {
		return queries.DeleteLicenseEntitlementNote(ctx, db.DeleteLicenseEntitlementNoteParams{
			OrganizationID: organizationID,
			LicenseID:      licenseID,
			EntitlementID:  e.entitlement.ID,
		})
	}
	err := queries.UpsertLicenseEntitlementNote(ctx, db.UpsertLicenseEntitlementNoteParams{
		OrganizationID: organizationID,
		LicenseID:      licenseID,
		EntitlementID:  e.entitlement.ID,
		Note:           e.entry.Note,
		ToDecide:       e.entry.ToDecide,
		UserID:         userID,
	})
	// The entitlement was deleted between its lookup and this write.
	if kaitenerrors.IsForeignKeyViolation(err) {
		return kaitenerrors.NotFound("UpdateLicenseEntitlementNotes.EntitlementNotFound", "Entitlement with slug "+e.entry.EntitlementSlug+" not found")
	}
	return err
}
