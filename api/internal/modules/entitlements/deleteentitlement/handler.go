package deleteentitlement

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/dogfooding"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	entitlementEvents "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/licenseview"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// LinkEnder is what a deletion asks of the Features module: to end every link
// a Feature has to the entitlement, in this transaction, before the entitlement
// goes. Declared here rather than imported, so that this module names no other
// module's storage.
type LinkEnder interface {
	EntitlementDeleted(ctx context.Context, entitlementID uuid.UUID) error
}

// Deps lists exactly what this handler needs, instead of the full
// services.Container.
type Deps struct {
	AIPolicy      aiusage.Policy
	UserProvider  currentuser.Provider
	Uof           *uow.UnitOfWork
	UsageReporter services.UsageReporter
	Links         LinkEnder
}

type UseCase struct {
	deps   Deps
	repo   *CommandRepository
	outbox *outbox.ScopedRepository
}

func NewUseCase(deps Deps) *UseCase {
	return &UseCase{
		deps:   deps,
		repo:   NewCommandRepository(deps.Uof),
		outbox: outbox.NewScopedRepository(deps.Uof),
	}
}

func (h *UseCase) Execute(ctx context.Context, slug string) error {
	user, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return err
	}
	ctx = h.deps.AIPolicy.Resolve(ctx, user.OrganizationID)
	if err := licenseview.RequireOperational(ctx, h.deps.Uof.DBTX(ctx), h.deps.AIPolicy, user.OrganizationID, slug); err != nil {
		return err
	}

	err = h.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		if err := licenseview.RequireOperationalLocked(ctx, h.deps.Uof.DBTX(ctx), h.deps.AIPolicy, user.OrganizationID, slug); err != nil {
			return err
		}
		locked, err := h.repo.LockEntitlement(ctx, user.OrganizationID, slug)
		if err != nil {
			return err
		}
		// After the entitlement's own lock and checks, before its DELETE: the
		// Features linked to it are locked after it, the order every write of
		// a link takes them in. A deletion refused below rolls the ended links
		// back with everything else. A link is not a use of the entitlement:
		// nothing here counts it.
		if err := h.deps.Links.EntitlementDeleted(ctx, locked.ID); err != nil {
			return err
		}
		deletedEntitlement, err := h.repo.DeleteEntitlement(ctx, user.OrganizationID, slug, locked.Sources)
		if err != nil {
			return err
		}

		event := outbox.NewOutboxMessage(
			user.OrganizationID,
			entitlementEvents.EntitlementDeleted.Name,
			entitlementEvents.EntitlementDeleted.Type,
			deletedEntitlement,
			nil,
		)

		return h.outbox.CreateOutboxEvent(ctx, event)
	})
	if errors.Is(err, errInUse) {
		return h.inUse(ctx, user.OrganizationID, slug)
	}
	if err != nil {
		return err
	}

	h.deps.UsageReporter.DecrementAsync(user.OrganizationID, dogfooding.EntitlementEntitlementSlug)

	return nil
}

// inUse is the refusal of a delete the entitlement's references blocked,
// with how many of each hold it, read after the failed transaction. Its usage
// is not one of them: that is deleted with the entitlement. The keys are the
// ones the console lists (see ENTITLEMENT_REFERENCE_KEYS).
func (h *UseCase) inUse(ctx context.Context, organizationID uuid.UUID, slug string) error {
	queries := db.New(h.deps.Uof.DBTX(ctx))
	counts, err := queries.CountEntitlementReferences(ctx, db.CountEntitlementReferencesParams{
		OrganizationID: organizationID, Slug: slug,
	})
	if err != nil {
		return err
	}
	message := fmt.Sprintf("Entitlement %q is still in use and cannot be deleted", slug)
	if counts.CombinedEntitlements > 0 {
		combinedOf, err := queries.ListCombinedOfSource(ctx, db.ListCombinedOfSourceParams{OrganizationID: organizationID, SourceSlug: slug})
		if err != nil {
			return err
		}
		message += fmt.Sprintf(": it is a source of the combined entitlement(s) %s", strings.Join(combinedOf, ", "))
	}
	return kaitenerrors.ConflictWithErrors("DeleteEntitlement.InUseConflict", message,
		&kaitenerrors.ErrorDetail{
			Message:  "what still references the entitlement",
			Location: "entitlement",
			Value: map[string]any{
				"licenseGrants": counts.LicenseGrants, "licensePrices": counts.LicensePrices,
				"addonPrices": counts.AddonPrices, "addonGrants": counts.AddonGrants,
				"boostGrants": counts.BoostGrants, "combinedEntitlements": counts.CombinedEntitlements,
			},
		})
}
