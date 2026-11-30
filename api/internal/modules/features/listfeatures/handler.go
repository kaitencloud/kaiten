package listfeatures

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
)

// Filter narrows the list: the Features at any of Stages, every stage when
// it is empty, that carry every one of Tags.
type Filter struct {
	Stages []string
	Tags   []string
}

type UseCase struct{ deps catalogue.Deps }

func NewUseCase(deps catalogue.Deps) *UseCase { return &UseCase{deps: deps} }

// Execute lists the organization's Features, newest first. There is no
// default filter: ARCHIVED Features are listed with the others.
func (u *UseCase) Execute(ctx context.Context, filter Filter, cursor string, limit int32) (pagination.Page[*schema.Feature], error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return pagination.Page[*schema.Feature]{}, err
	}
	page, err := pagination.ParseKeyset(cursor, limit, "ListFeatures")
	if err != nil {
		return pagination.Page[*schema.Feature]{}, err
	}
	// Never nil: pgx sends a nil slice as NULL, which matches nothing.
	stages, tags := filter.Stages, filter.Tags
	if stages == nil {
		stages = []string{}
	}
	if tags == nil {
		tags = []string{}
	}
	rows, err := u.deps.Queries(ctx).ListFeatures(ctx, db.ListFeaturesParams{
		OrganizationID: user.OrganizationID, Stages: stages, Tags: tags,
		CursorAt: page.CursorAt, CursorID: page.CursorID, RowLimit: page.RowLimit,
	})
	if err != nil {
		return pagination.Page[*schema.Feature]{}, err
	}
	features := make([]*schema.Feature, 0, len(rows))
	for _, row := range rows {
		feature, err := catalogue.ToFeature(row.Feature, row.Deletable)
		if err != nil {
			return pagination.Page[*schema.Feature]{}, err
		}
		features = append(features, feature)
	}
	return pagination.KeysetPage(features, page, func(f *schema.Feature) (time.Time, uuid.UUID) { return f.CreatedAt, f.ID })
}
