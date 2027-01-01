package listfeaturelinkedflags

import (
	"context"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

const operation = "ListFeatureLinkedFlags"

type UseCase struct{ deps catalogue.Deps }

func NewUseCase(deps catalogue.Deps) *UseCase { return &UseCase{deps: deps} }

// Execute lists a Feature's links to flags: the live ones, newest first, and
// the ended ones after them when asked. The answer is never nil.
func (u *UseCase) Execute(ctx context.Context, slug string, includeEnded bool) ([]schema.FeatureFlagLink, error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return nil, err
	}
	q := u.deps.Queries(ctx)
	feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
	if err != nil {
		return nil, err
	}
	return catalogue.ListFlagLinks(ctx, q, user.OrganizationID, feature.ID, includeEnded)
}
