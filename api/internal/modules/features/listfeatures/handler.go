package listfeatures

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const operation = "ListFeatures"

// Filter narrows the list: the Features at any of Stages, every stage when
// it is empty, that carry every one of Tags, and, when set, have a live link
// to the feature flag Flag, to the entitlement Entitlement and to the Release
// Release, each a slug.
type Filter struct {
	Stages      []string
	Tags        []string
	Flag        string
	Entitlement string
	Release     string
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
	page, err := pagination.ParseKeyset(cursor, limit, operation)
	if err != nil {
		return pagination.Page[*schema.Feature]{}, err
	}
	// ParseKeyset takes any JSON object: another list's cursor, or {},
	// decodes to a zero instant or a nil id, and would answer an empty page.
	// A cursor of this list always carries both.
	if cursor != "" && (page.CursorAt.Time.IsZero() || page.CursorID == nil || *page.CursorID == uuid.Nil) {
		return pagination.Page[*schema.Feature]{}, apierrors.Validation(operation+".InvalidCursor", "invalid cursor")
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
		FlagSlug: optional(filter.Flag), EntitlementSlug: optional(filter.Entitlement), ReleaseSlug: optional(filter.Release),
		CursorAt: page.CursorAt, CursorID: page.CursorID, RowLimit: page.RowLimit,
	})
	if err != nil {
		return pagination.Page[*schema.Feature]{}, err
	}
	features := make([]*schema.Feature, 0, len(rows))
	for _, row := range rows {
		feature, err := catalogue.ToFeature(row.Feature, catalogue.Joined{Deletable: row.Deletable, CreatedByName: row.CreatedByName, UpdatedByName: row.UpdatedByName})
		if err != nil {
			return pagination.Page[*schema.Feature]{}, err
		}
		features = append(features, feature)
	}
	return pagination.KeysetPage(features, page, func(f *schema.Feature) (time.Time, uuid.UUID) { return f.CreatedAt, f.ID })
}

// optional is a filter's slug as a nullable query parameter: no slug, no
// filter.
func optional(slug string) *string {
	if slug == "" {
		return nil
	}
	return &slug
}
