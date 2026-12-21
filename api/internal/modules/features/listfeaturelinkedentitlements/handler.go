package listfeaturelinkedentitlements

import (
	"context"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

const operation = "ListFeatureLinkedEntitlements"

type UseCase struct{ deps catalogue.Deps }

func NewUseCase(deps catalogue.Deps) *UseCase { return &UseCase{deps: deps} }

// Execute lists a Feature's links to entitlements: the live ones, newest
// first, and the ended ones after them when asked. The answer is never nil.
// It locks nothing: a read waits for no write.
func (u *UseCase) Execute(ctx context.Context, slug string, includeEnded bool) ([]schema.FeatureEntitlementLink, error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return nil, err
	}
	q := u.deps.Queries(ctx)
	feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
	if err != nil {
		return nil, err
	}
	return catalogue.ListEntitlementLinks(ctx, q, user.OrganizationID, feature.ID, includeEnded)
}
