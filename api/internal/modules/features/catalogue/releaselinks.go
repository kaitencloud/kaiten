package catalogue

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

// GetReleaseLink reads one link of the organization as the API shows it.
func GetReleaseLink(ctx context.Context, q *db.Queries, organizationID, id uuid.UUID) (*schema.FeatureReleaseLink, error) {
	row, err := q.GetReleaseLink(ctx, db.GetReleaseLinkParams{OrganizationID: organizationID, ID: id})
	if err != nil {
		return nil, err
	}
	return ToReleaseLink(row)
}

// ToReleaseLink presents a link. While it is live its Release's slug and
// version are the Release's own; once it has ended they are the copy the link
// kept, which outlives the Release.
func ToReleaseLink(row db.GetReleaseLinkRow) (*schema.FeatureReleaseLink, error) {
	link := &schema.FeatureReleaseLink{
		ID:       row.ID,
		Release:  schema.FeatureRelease{ID: row.ReleaseID, Slug: "", Version: ""},
		LinkedAt: row.LinkedAt.Time,
		LinkedBy: shared.User{ID: row.LinkedByID, Name: row.LinkedByName},
		EndedAt:  nil,
		EndedBy:  nil,
		EndedAs:  nil,
	}
	if !row.EndedAt.Valid {
		if row.LiveSlug == nil || row.LiveVersion == nil {
			return nil, fmt.Errorf("feature release link %s is live and its Release is gone", row.ID)
		}
		link.Release.Slug, link.Release.Version = *row.LiveSlug, *row.LiveVersion
		return link, nil
	}
	if row.CopiedSlug == nil || row.CopiedVersion == nil || row.EndedByID == nil || row.EndedByName == nil || row.EndedAs == nil {
		return nil, fmt.Errorf("feature release link %s has ended without its copy, its author or its kind", row.ID)
	}
	link.Release.Slug, link.Release.Version = *row.CopiedSlug, *row.CopiedVersion
	endedAt := row.EndedAt.Time
	endedBy := shared.User{ID: *row.EndedByID, Name: *row.EndedByName}
	endedAs := schema.FeatureLinkAction(*row.EndedAs)
	link.EndedAt, link.EndedBy, link.EndedAs = &endedAt, &endedBy, &endedAs
	return link, nil
}

// ListReleaseLinks reads a Feature's links to Releases, the live ones first
// and the ended ones after them when asked, each group by when the Release was
// named, newest first. Never nil.
func ListReleaseLinks(ctx context.Context, q *db.Queries, organizationID, featureID uuid.UUID, includeEnded bool) ([]schema.FeatureReleaseLink, error) {
	rows, err := q.ListReleaseLinks(ctx, db.ListReleaseLinksParams{OrganizationID: organizationID, FeatureID: featureID, IncludeEnded: includeEnded})
	if err != nil {
		return nil, err
	}
	links := make([]schema.FeatureReleaseLink, 0, len(rows))
	for _, row := range rows {
		link, err := ToReleaseLink(db.GetReleaseLinkRow(row))
		if err != nil {
			return nil, err
		}
		links = append(links, *link)
	}
	return links, nil
}
