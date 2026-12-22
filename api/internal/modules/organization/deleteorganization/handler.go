package deleteorganization

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/organization/infrastructure/db"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// SecretsForgetter deletes what an organization's connectors keep outside
// the database, in Vault, once the organization is deleted. Declared here,
// where it is consumed; the connectors module implements it.
type SecretsForgetter interface {
	Execute(ctx context.Context, organizationID uuid.UUID) error
}

// forgetTimeout bounds the deletion of the organization's secrets, which
// the deletion's caller waits for.
const forgetTimeout = 15 * time.Second

type UseCase struct {
	uof     *uow.UnitOfWork
	secrets SecretsForgetter
}

// NewUseCase returns the use case. secrets may be nil: nothing is kept
// outside the database then.
func NewUseCase(uof *uow.UnitOfWork, secrets SecretsForgetter) *UseCase {
	return &UseCase{uof: uof, secrets: secrets}
}

// Execute deletes the organization for real. Everything it owns — customers,
// licenses, feature flags, entitlements, instances, releases, memberships,
// service accounts and their tokens, its audit trail — goes with it through
// the ON DELETE CASCADE that every organization_id foreign key declares, so
// nothing is enumerated here and a table added later cannot be forgotten. It
// is irrecoverable: without a usage ledger the organization's usage history
// cannot be rebuilt.
//
// Vault is outside the cascade: its connectors' settings, which can hold a
// provider's key, and what they keep beside them, are deleted once the
// organization's rows are, best effort (forgetSecrets).
//
// This is a privileged, cross-organization operation — the caller is
// authorized purely by holding delete:organizations, not by owning the target
// organization. That is why it lives on the Platform API: the target arrives in
// the path, the credential establishes only the identity system:kaiten, and no
// organization credential can reach it at all.
func (h *UseCase) Execute(ctx context.Context, organizationID uuid.UUID) error {
	composed := uow.InTransaction(ctx)
	err := h.uof.Transact(ctx, func(ctx context.Context) error {
		txRepo := NewCommandRepository(db.New(h.uof.DBTX(ctx)))

		existed, err := txRepo.DeleteOrganization(ctx, organizationID)
		if err != nil {
			return fmt.Errorf("delete organization: %w", err)
		}
		if !existed {
			return kaitenerrors.NotFound("DeleteOrganization.NotFound", fmt.Sprintf("Organization %q not found", organizationID))
		}

		return nil
	})
	if err != nil {
		return err
	}
	h.forgetSecrets(ctx, organizationID, composed)
	return nil
}

// forgetSecrets deletes the organization's secrets from Vault, after the
// database: deleting them first would leave a live organization with broken
// connectors if the deletion then failed. It never fails the deletion, which
// has committed: a failure is logged, and the paths it names are deleted by
// hand. Nothing retries it, since the organization is gone and deleting it
// again answers 404 before reaching here.
//
// It runs on a context of its own, bounded by forgetTimeout, so a caller that
// leaves does not leave the secrets behind. Inside a caller's transaction the
// commit is the caller's, and a rollback would leave a live organization
// without its secrets: they are left, with a warning.
func (h *UseCase) forgetSecrets(ctx context.Context, organizationID uuid.UUID, composed bool) {
	if h.secrets == nil {
		return
	}
	if composed {
		slog.WarnContext(ctx, "organization deleted inside a caller's transaction: its connector secrets are left in Vault",
			"organization_id", organizationID)
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), forgetTimeout)
	defer cancel()
	if err := h.secrets.Execute(ctx, organizationID); err != nil {
		slog.ErrorContext(ctx, "organization deleted, and its connector secrets could not all be deleted from Vault: delete what is left under its path by hand",
			"organization_id", organizationID, "error", err)
	}
}
