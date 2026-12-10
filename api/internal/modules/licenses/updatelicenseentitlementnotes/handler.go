package updatelicenseentitlementnotes

import (
	"context"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
)

// Deps lists exactly what this handler needs, instead of the full
// services.Container.
type Deps struct {
	AIPolicy     aiusage.Policy
	UserProvider currentuser.Provider
	Uof          *uow.UnitOfWork
}

type UseCase struct {
	deps Deps
	repo *CommandRepository
}

func NewUseCase(deps Deps) *UseCase {
	return &UseCase{deps: deps, repo: NewCommandRepository(deps.Uof, deps.AIPolicy)}
}

// Execute writes the notes in one transaction and answers the version's notes
// afterwards, each note's text trimmed. It records no event: a note grants
// nothing, and no subscriber has anything to do with one. The audit trail is
// written from the events, so a write of notes is not in it either.
func (h *UseCase) Execute(ctx context.Context, licenseSlug string, cmd *Command) ([]schema.LicenseEntitlementNote, error) {
	if err := refuseDuplicates(cmd.Entries); err != nil {
		return nil, err
	}
	if err := refuseNulCharacters(cmd.Entries); err != nil {
		return nil, err
	}
	trimmed := &Command{Entries: trimNotes(cmd.Entries)}

	user, err := h.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return nil, err
	}
	ctx = h.deps.AIPolicy.Resolve(ctx, user.OrganizationID)

	var notes []schema.LicenseEntitlementNote
	err = h.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		written, err := h.repo.Replace(ctx, licenseSlug, trimmed, user.ID, user.OrganizationID)
		notes = written
		return err
	})
	if err != nil {
		return nil, err
	}
	return notes, nil
}
