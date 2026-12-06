package updatelicenseentitlementnotes

import (
	"context"
	"errors"
	"strings"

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

// resolved is an entry with its entitlement's identity, and its place in the
// command.
type resolved struct {
	index       int
	entry       schema.LicenseEntitlementNoteEntry
	entitlement *licenseview.Entitlement
}

// entitlementForeignKey is the reference from a note to its entitlement: the
// one constraint a write can fail on when the entitlement is deleted between
// its lookup and the write.
const entitlementForeignKey = "license_entitlement_note_entitlement_id_fkey"

// Replace writes the entries on the version and answers its notes afterwards.
// It must run inside a transaction. The entitlements are looked up first, in
// one statement and before the version is locked: that lock is held until the
// commit, and holds a publication, a new grant and an instance assignment on
// the version meanwhile. Then the version is locked (as a publication locks
// it), the entries are checked against what that lock holds still, and every
// entry is written or none.
func (r *CommandRepository) Replace(
	ctx context.Context, licenseSlug string, cmd *Command, userID, organizationID uuid.UUID,
) ([]schema.LicenseEntitlementNote, error) {
	ctx = r.policy.ForOrganization(ctx, organizationID)
	queries := r.q(ctx)

	bySlug, err := r.lookup(ctx, cmd.Entries, organizationID)
	if err != nil {
		return nil, err
	}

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

	entries, err := resolve(ctx, r.policy, cmd.Entries, bySlug)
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

// lookup reads the entitlements the entries name, in the organization, in one
// statement, keyed by slug. A slug holding a NUL character names no
// entitlement, and is not sent: the database refuses a NUL in a text.
func (r *CommandRepository) lookup(
	ctx context.Context, entries []schema.LicenseEntitlementNoteEntry, organizationID uuid.UUID,
) (map[string]*licenseview.Entitlement, error) {
	slugs := make([]string, 0, len(entries))
	for _, entry := range entries {
		if !strings.ContainsRune(entry.EntitlementSlug, 0) {
			slugs = append(slugs, entry.EntitlementSlug)
		}
	}
	if len(slugs) == 0 {
		return map[string]*licenseview.Entitlement{}, nil
	}
	return licenseview.New(r.uof.DBTX(ctx)).GetBySlugs(ctx, organizationID, slugs)
}

// resolve pairs each entry with its entitlement. Entries naming no
// entitlement of the organization are refused together, one entry of errors[]
// each, at their slug and with the slug as the value. Then an entitlement the
// AI policy hides is refused as the policy refuses it everywhere else (403
// AIUsage.Disabled, naming nothing hidden).
func resolve(
	ctx context.Context, policy aiusage.Policy,
	entries []schema.LicenseEntitlementNoteEntry, bySlug map[string]*licenseview.Entitlement,
) ([]resolved, error) {
	out := make([]resolved, len(entries))
	var unknown []*kaitenerrors.ErrorDetail
	for i, entry := range entries {
		entitlement, found := bySlug[entry.EntitlementSlug]
		if !found {
			unknown = append(unknown, entitlementNotFound(i, entry.EntitlementSlug))
			continue
		}
		out[i] = resolved{index: i, entry: entry, entitlement: entitlement}
	}
	if len(unknown) > 0 {
		return nil, kaitenerrors.NotFoundWithErrors(entitlementNotFoundCode,
			"an entitlement listed does not exist: list only entitlements of the organization", unknown...)
	}
	for _, e := range out {
		if err := policy.RequireType(ctx, string(e.entitlement.Type)); err != nil {
			return nil, err
		}
	}
	return out, nil
}

const entitlementNotFoundCode = "UpdateLicenseEntitlementNotes.EntitlementNotFound"

func entitlementNotFound(index int, slug string) *kaitenerrors.ErrorDetail {
	return &kaitenerrors.ErrorDetail{
		Message:  "no entitlement has this slug",
		Location: entryLocation(index, "entitlementSlug"),
		Value:    slug,
	}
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
	// The entitlement was deleted between its lookup and this write. Any other
	// reference that fails is no fault of the request, and stays a 500.
	if kaitenerrors.IsForeignKeyViolationOnConstraint(err, entitlementForeignKey) {
		return kaitenerrors.NotFoundWithErrors(entitlementNotFoundCode,
			"an entitlement listed was deleted meanwhile: list only entitlements of the organization",
			entitlementNotFound(e.index, e.entry.EntitlementSlug))
	}
	return err
}
