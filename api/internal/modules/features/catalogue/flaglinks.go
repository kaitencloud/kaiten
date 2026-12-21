package catalogue

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

// GetFlagLink reads one link of the organization as the API shows it.
func GetFlagLink(ctx context.Context, q *db.Queries, organizationID, id uuid.UUID) (*schema.FeatureFlagLink, error) {
	row, err := q.GetFlagLink(ctx, db.GetFlagLinkParams{OrganizationID: organizationID, ID: id})
	if err != nil {
		return nil, err
	}
	return ToFlagLink(row)
}

// ToFlagLink presents a link. While it is live its flag's slug, name and type
// are the flag's own, so a renamed flag shows its new ones; once it has ended
// they are the copy the link kept, which outlives the flag, and the type is
// not known.
func ToFlagLink(row db.GetFlagLinkRow) (*schema.FeatureFlagLink, error) {
	link := &schema.FeatureFlagLink{
		ID:       row.ID,
		Flag:     schema.FeatureLinkedFlag{ID: row.FlagID, Slug: "", Name: "", Type: nil},
		Role:     PresentRole(row.Role),
		LinkedAt: row.LinkedAt.Time,
		LinkedBy: shared.User{ID: row.LinkedByID, Name: row.LinkedByName},
		EndedAt:  nil,
		EndedBy:  nil,
		EndedAs:  nil,
	}
	if !row.EndedAt.Valid {
		if row.LiveSlug == nil || row.LiveName == nil {
			return nil, fmt.Errorf("feature flag link %s is live and its flag is gone", row.ID)
		}
		link.Flag.Slug, link.Flag.Name, link.Flag.Type = *row.LiveSlug, *row.LiveName, row.LiveType
		return link, nil
	}
	if row.CopiedSlug == nil || row.CopiedName == nil || row.EndedByID == nil || row.EndedByName == nil || row.EndedAs == nil {
		return nil, fmt.Errorf("feature flag link %s has ended without its copy, its author or its kind", row.ID)
	}
	link.Flag.Slug, link.Flag.Name = *row.CopiedSlug, *row.CopiedName
	endedAt := row.EndedAt.Time
	endedBy := shared.User{ID: *row.EndedByID, Name: *row.EndedByName}
	endedAs := schema.FeatureLinkAction(*row.EndedAs)
	link.EndedAt, link.EndedBy, link.EndedAs = &endedAt, &endedBy, &endedAs
	return link, nil
}

// ListFlagLinks reads a Feature's links to flags, the live ones first and the
// ended ones after them when asked, each group newest first. Never nil.
func ListFlagLinks(ctx context.Context, q *db.Queries, organizationID, featureID uuid.UUID, includeEnded bool) ([]schema.FeatureFlagLink, error) {
	rows, err := q.ListFlagLinks(ctx, db.ListFlagLinksParams{OrganizationID: organizationID, FeatureID: featureID, IncludeEnded: includeEnded})
	if err != nil {
		return nil, err
	}
	links := make([]schema.FeatureFlagLink, 0, len(rows))
	for _, row := range rows {
		link, err := ToFlagLink(db.GetFlagLinkRow(row))
		if err != nil {
			return nil, err
		}
		links = append(links, *link)
	}
	return links, nil
}

// RoleColumn is a role as a column takes it; nil is no role.
func RoleColumn(role *schema.FeatureFlagRole) *db.FeatureFlagRole {
	if role == nil {
		return nil
	}
	column := db.FeatureFlagRole(*role)
	return &column
}

// PresentRole is a stored role as the API shows it; nil is no role.
func PresentRole(role *db.FeatureFlagRole) *schema.FeatureFlagRole {
	if role == nil {
		return nil
	}
	presented := schema.FeatureFlagRole(*role)
	return &presented
}

// SameRole compares two roles, none included.
func SameRole(a, b *schema.FeatureFlagRole) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}
