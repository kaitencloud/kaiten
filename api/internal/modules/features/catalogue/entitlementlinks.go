package catalogue

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

// GetEntitlementLink reads one link of the organization as the API shows it.
func GetEntitlementLink(ctx context.Context, q *db.Queries, organizationID, id uuid.UUID) (*schema.FeatureEntitlementLink, error) {
	row, err := q.GetEntitlementLink(ctx, db.GetEntitlementLinkParams{OrganizationID: organizationID, ID: id})
	if err != nil {
		return nil, err
	}
	return ToEntitlementLink(row)
}

// ToEntitlementLink presents a link. While it is live its entitlement's slug,
// name and type are the entitlement's own, so a renamed entitlement shows its
// new name; once it has ended they are the copy the link kept, which outlives
// the entitlement, and the type is not known.
func ToEntitlementLink(row db.GetEntitlementLinkRow) (*schema.FeatureEntitlementLink, error) {
	link := &schema.FeatureEntitlementLink{
		ID:          row.ID,
		Entitlement: schema.FeatureLinkedEntitlement{ID: row.EntitlementID, Slug: "", Name: "", Type: nil},
		LinkedAt:    row.LinkedAt.Time,
		LinkedBy:    shared.User{ID: row.LinkedByID, Name: row.LinkedByName},
		EndedAt:     nil,
		EndedBy:     nil,
		EndedAs:     nil,
	}
	if !row.EndedAt.Valid {
		if row.LiveSlug == nil || row.LiveName == nil || row.LiveType == nil {
			return nil, fmt.Errorf("feature entitlement link %s is live and its entitlement is gone", row.ID)
		}
		entitlementType := string(*row.LiveType)
		link.Entitlement.Slug, link.Entitlement.Name, link.Entitlement.Type = *row.LiveSlug, *row.LiveName, &entitlementType
		return link, nil
	}
	if row.CopiedSlug == nil || row.CopiedName == nil || row.EndedByID == nil || row.EndedByName == nil || row.EndedAs == nil {
		return nil, fmt.Errorf("feature entitlement link %s has ended without its copy, its author or its kind", row.ID)
	}
	link.Entitlement.Slug, link.Entitlement.Name = *row.CopiedSlug, *row.CopiedName
	endedAt := row.EndedAt.Time
	endedBy := shared.User{ID: *row.EndedByID, Name: *row.EndedByName}
	endedAs := schema.FeatureLinkAction(*row.EndedAs)
	link.EndedAt, link.EndedBy, link.EndedAs = &endedAt, &endedBy, &endedAs
	return link, nil
}

// ListEntitlementLinks reads a Feature's links to entitlements, the live ones
// first and the ended ones after them when asked, each group newest first.
// Never nil.
func ListEntitlementLinks(ctx context.Context, q *db.Queries, organizationID, featureID uuid.UUID, includeEnded bool) ([]schema.FeatureEntitlementLink, error) {
	rows, err := q.ListEntitlementLinks(ctx, db.ListEntitlementLinksParams{OrganizationID: organizationID, FeatureID: featureID, IncludeEnded: includeEnded})
	if err != nil {
		return nil, err
	}
	links := make([]schema.FeatureEntitlementLink, 0, len(rows))
	for _, row := range rows {
		link, err := ToEntitlementLink(db.GetEntitlementLinkRow(row))
		if err != nil {
			return nil, err
		}
		links = append(links, *link)
	}
	return links, nil
}
