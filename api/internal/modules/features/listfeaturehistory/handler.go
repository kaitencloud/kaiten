package listfeaturehistory

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const operation = "ListFeatureHistory"

// historyCursor is this list's own cursor: the last entry of the page, by
// its id. The history reads newest first by seq, but seq is drawn table-wide:
// a cursor carrying it would show the gaps other organizations' writes leave,
// and would mean something in any Feature's history. The id is resolved to
// its seq in the history of the Feature listed, and only there.
type historyCursor struct {
	ID uuid.UUID `json:"id"`
}

type UseCase struct{ deps catalogue.Deps }

func NewUseCase(deps catalogue.Deps) *UseCase { return &UseCase{deps: deps} }

// Execute lists a Feature's history, newest first by seq. Every write of a
// Feature's history holds the Feature's lock, so for one Feature seq is the
// order its entries were written in.
//
// A cursor is refused (InvalidCursor) when it does not decode, names no
// entry, or names an entry that is not in this Feature's history: another
// Feature's cursor, another organization's, another list's.
func (u *UseCase) Execute(ctx context.Context, slug, cursor string, limit int32) (pagination.Page[*schema.FeatureHistoryEntry], error) {
	user, err := u.deps.Caller(ctx)
	if err != nil {
		return pagination.Page[*schema.FeatureHistoryEntry]{}, err
	}
	limit = pagination.ClampLimit(limit)
	var key historyCursor
	if cursor != "" {
		key, err = pagination.Decode[historyCursor](cursor)
		// Any JSON object decodes: one without an id, {} among them, names
		// no entry. One with an id is looked up once the Feature is known.
		if err != nil || key.ID == uuid.Nil {
			return pagination.Page[*schema.FeatureHistoryEntry]{}, invalidCursor()
		}
	}
	q := u.deps.Queries(ctx)
	feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, operation)
	if err != nil {
		return pagination.Page[*schema.FeatureHistoryEntry]{}, err
	}
	var after *int64
	if cursor != "" {
		seq, err := q.FeatureHistorySeq(ctx, db.FeatureHistorySeqParams{OrganizationID: user.OrganizationID, FeatureID: feature.ID, ID: key.ID})
		if errors.Is(err, pgx.ErrNoRows) {
			return pagination.Page[*schema.FeatureHistoryEntry]{}, invalidCursor()
		}
		if err != nil {
			return pagination.Page[*schema.FeatureHistoryEntry]{}, err
		}
		after = &seq
	}
	rows, err := q.ListFeatureHistory(ctx, db.ListFeatureHistoryParams{
		OrganizationID: user.OrganizationID, FeatureID: feature.ID, CursorSeq: after, RowLimit: limit + 1,
	})
	if err != nil {
		return pagination.Page[*schema.FeatureHistoryEntry]{}, err
	}
	page, err := pagination.BuildPage(rows, limit, func(row db.ListFeatureHistoryRow) historyCursor {
		return historyCursor{ID: row.FeatureHistory.ID}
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

// invalidCursor answers a cursor that is not one of this Feature's history.
func invalidCursor() error {
	return apierrors.Validation(operation+".InvalidCursor", "invalid cursor")
}
