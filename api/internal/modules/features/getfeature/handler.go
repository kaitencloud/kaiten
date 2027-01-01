package getfeature

import (
	"context"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

type UseCase struct{ deps catalogue.Deps }

func NewUseCase(deps catalogue.Deps) *UseCase { return &UseCase{deps: deps} }

// Execute reads one Feature of the organization by its slug.
func (u *UseCase) Execute(ctx context.Context, slug string) (*schema.Feature, error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return nil, err
	}
	return catalogue.Get(ctx, u.deps.Queries(ctx), user.OrganizationID, slug, "GetFeature")
}
