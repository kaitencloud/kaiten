package listfeaturehistory

import (
	"context"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const operation = "ListFeatureHistory"

// historyCursor is this list's own cursor: the history reads newest first by
// seq alone, so pagination.CreatedAtCursor, keyed by an instant and a UUID,
// does not fit it.
type historyCursor struct {
	Seq int64 `json:"seq"`
}

type UseCase struct{ deps catalogue.Deps }

func NewUseCase(deps catalogue.Deps) *UseCase { return &UseCase{deps: deps} }

// Execute lists a Feature's history, newest first by seq. Every write of a
// Feature's history holds the Feature's lock, so for one Feature seq is the
// order its entries were written in.
func (u *UseCase) Execute(ctx context.Context, slug, cursor string, limit int32) (pagination.Page[*schema.FeatureHistoryEntry], error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return pagination.Page[*schema.FeatureHistoryEntry]{}, err
	}
	limit = pagination.ClampLimit(limit)
	var after *int64
	if cursor != "" {
		key, err := pagination.Decode[historyCursor](cursor)
		// A seq is drawn from 1. Another list's cursor decodes too, to a
		// zero seq, and is refused here rather than read as the last page.
		if err != nil || key.Seq <= 0 {
			return pagination.Page[*schema.FeatureHistoryEntry]{}, apierrors.Validation(operation+".InvalidCursor", "invalid cursor")
		}
		after = &key.Seq
	}
	q := u.deps.Queries(ctx)
	feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
	if err != nil {
		return pagination.Page[*schema.FeatureHistoryEntry]{}, err
	}
	rows, err := q.ListFeatureHistory(ctx, db.ListFeatureHistoryParams{
		OrganizationID: user.OrganizationID, FeatureID: feature.ID, CursorSeq: after, RowLimit: limit + 1,
	})
	if err != nil {
		return pagination.Page[*schema.FeatureHistoryEntry]{}, err
	}
	page, err := pagination.BuildPage(rows, limit, func(row db.ListFeatureHistoryRow) historyCursor {
		return historyCursor{Seq: row.FeatureHistory.Seq}
	})
	if err != nil {
		return pagination.Page[*schema.FeatureHistoryEntry]{}, err
	}
	entries := make([]*schema.FeatureHistoryEntry, 0, len(page.Items))
	for _, row := range page.Items {
		entry, err := catalogue.ToEntry(row.FeatureHistory, row.CreatedByName)
		if err != nil {
			return pagination.Page[*schema.FeatureHistoryEntry]{}, err
		}
		entries = append(entries, entry)
	}
	return pagination.Page[*schema.FeatureHistoryEntry]{Items: entries, NextCursor: page.NextCursor, HasMore: page.HasMore}, nil
}
