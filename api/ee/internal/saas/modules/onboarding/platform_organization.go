package onboarding

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"github.com/clerk/clerk-sdk-go/v2"
	clerkorganizations "github.com/clerk/clerk-sdk-go/v2/organization"
)

const (
	// PlatformOrganizationMarker is the public-metadata key marking the
	// vendor's own organization in the KbK Clerk application.
	//
	// A marker rather than a name or a slug because neither is stable: a
	// name is editable in the Clerk dashboard, and adopting by name would
	// hand the whole platform's entitlement and usage scope to whoever
	// happened to call their organization "Kaiten".
	PlatformOrganizationMarker = "kaiten_platform_org"

	// PlatformOrganizationName is the name given to the organization this
	// package creates. Applied on create only -- an adopted organization
	// keeps whatever it is called.
	PlatformOrganizationName = "Kaiten"

	// platformOrganizationPageSize bounds one discovery page. Clerk has no
	// server-side metadata filter (organization.ListParams, SDK v2.7.0), so
	// finding the marked organization is a list-and-scan.
	platformOrganizationPageSize = 100
)

// ErrAmbiguousPlatformOrganization is returned when more than one Clerk
// organization carries the platform marker. Adopting one of them silently
// would mis-scope every entitlement and usage row the platform records, and
// nothing downstream could tell that it had happened, so this is a hard
// failure that names the candidates instead.
var ErrAmbiguousPlatformOrganization = errors.New("more than one clerk organization carries the platform marker")

// ErrUnmarkedExistingOrganizations is returned when the application already has
// organizations, none of them is marked, and no hint says which one is the
// platform's. Creating one here would be a guess, and a wrong guess is
// expensive in a way that is hard to see: the run succeeds, every later run
// adopts the organization this one invented, and the real one -- the one with
// the members in it -- silently has no configuration, no Svix application and
// no webhooks. Refusing costs one values line; guessing costs a re-bootstrap.
var ErrUnmarkedExistingOrganizations = errors.New("clerk application already has organizations but none is marked as the platform organization")

// EnsurePlatformOrganization returns the vendor's own Clerk organization in
// the KbK application, creating it on first run. secretKey is that
// application's Clerk secret key; it is mounted into the bootstrap job and
// nowhere else.
//
// hint adopts a specific organization by id or slug when the scan finds no
// marked one -- the migration path for a deployment whose organization
// predates the marker. It is ignored once anything is marked, so leaving it
// set is harmless.
func EnsurePlatformOrganization(ctx context.Context, secretKey, hint string) (*clerk.Organization, error) {
	if strings.TrimSpace(secretKey) == "" {
		return nil, errors.New("kbk clerk secret key is empty")
	}

	cfg := &clerk.ClientConfig{}
	cfg.Key = clerk.String(secretKey)

	return ensurePlatformOrganization(ctx, clerkorganizations.NewClient(cfg), hint)
}

func ensurePlatformOrganization(ctx context.Context, client orgClient, hint string) (*clerk.Organization, error) {
	marked, total, err := findMarkedOrganizations(ctx, client)
	if err != nil {
		return nil, err
	}

	switch len(marked) {
	case 0:
		// Creating is only safe when there is nothing to adopt. An application
		// that already holds organizations and no marker is one of two things:
		// a deployment whose platform organization predates the marker, or a
		// tenant application this bootstrap has no business adding to. Both are
		// answered by naming the organization, and neither is answered by
		// inventing one -- so this refuses rather than guessing.
		if hint == "" && total > 0 {
			return nil, fmt.Errorf("%w: found %d, set the platform organization hint (bootstrap.clerk.platformOrgHint, KBK_CLERK_PLATFORM_ORG_HINT) to the id of the one that is the platform's",
				ErrUnmarkedExistingOrganizations, total)
		}

		return adoptOrCreatePlatformOrganization(ctx, client, hint)
	case 1:
		org := marked[0]
		slog.InfoContext(ctx, "adopted the marked platform Clerk organization",
			"clerkOrgId", org.ID, "clerkOrgName", org.Name)

		return org, nil
	default:
		return nil, fmt.Errorf("%w: %s", ErrAmbiguousPlatformOrganization, strings.Join(organizationIDs(marked), ", "))
	}
}

// findMarkedOrganizations scans every organization in the application. It
// pages on TotalCount rather than on a short page, because Clerk reports the
// total for the whole query and a page is only short at the end.
func findMarkedOrganizations(ctx context.Context, client orgClient) ([]*clerk.Organization, int64, error) {
	var (
		marked  []*clerk.Organization
		scanned int64
		total   int64
	)

	for {
		limit, offset := int64(platformOrganizationPageSize), scanned

		list, err := client.List(ctx, &clerkorganizations.ListParams{
			APIParams:           clerk.APIParams{},
			ListParams:          clerk.ListParams{Limit: &limit, Offset: &offset},
			IncludeMembersCount: nil,
			IncludeMissingMemberWithElevatedPermissions: nil,
			OrderBy:  nil,
			Query:    nil,
			UserIDs:  nil,
			FilterBy: nil,
		})
		if err != nil {
			return nil, 0, fmt.Errorf("list clerk organizations at offset %d: %w", offset, err)
		}

		total = list.TotalCount

		if len(list.Organizations) == 0 {
			return marked, total, nil
		}

		for _, org := range list.Organizations {
			if isPlatformOrganization(ctx, org) {
				marked = append(marked, org)
			}
		}

		scanned += int64(len(list.Organizations))
		if scanned >= list.TotalCount {
			return marked, total, nil
		}
	}
}

func isPlatformOrganization(ctx context.Context, org *clerk.Organization) bool {
	if len(org.PublicMetadata) == 0 {
		return false
	}

	var metadata map[string]any
	if err := json.Unmarshal(org.PublicMetadata, &metadata); err != nil {
		// Not fatal: one unreadable organization must not stop the scan. It
		// reads as unmarked, which at worst sends the run down the
		// create-or-hint path rather than adopting something unparseable.
		slog.WarnContext(ctx, "skipping clerk organization with unreadable public metadata",
			"clerkOrgId", org.ID, "error", err)

		return false
	}

	marker, _ := metadata[PlatformOrganizationMarker].(bool)

	return marker
}

func adoptOrCreatePlatformOrganization(ctx context.Context, client orgClient, hint string) (*clerk.Organization, error) {
	marker, err := json.Marshal(map[string]any{PlatformOrganizationMarker: true})
	if err != nil {
		return nil, fmt.Errorf("marshal platform marker: %w", err)
	}
	rawMarker := json.RawMessage(marker)

	if hint == "" {
		return createPlatformOrganization(ctx, client, rawMarker)
	}

	org, err := client.Get(ctx, hint)
	if err != nil {
		return nil, fmt.Errorf("fetch hinted platform clerk organization %q: %w", hint, err)
	}

	// Merged, not replaced: the hinted organization is a live tenant that
	// may carry public metadata this package knows nothing about.
	stamped, err := client.UpdateMetadata(ctx, org.ID, &clerkorganizations.UpdateMetadataParams{
		APIParams:       clerk.APIParams{},
		PublicMetadata:  &rawMarker,
		PrivateMetadata: nil,
	})
	if err != nil {
		return nil, fmt.Errorf("stamp platform marker on clerk organization %q: %w", org.ID, err)
	}

	slog.InfoContext(ctx, "adopted the hinted platform Clerk organization and stamped its marker",
		"clerkOrgId", stamped.ID, "clerkOrgName", stamped.Name)

	return stamped, nil
}

func createPlatformOrganization(ctx context.Context, client orgClient, marker json.RawMessage) (*clerk.Organization, error) {
	org, err := client.Create(ctx, &clerkorganizations.CreateParams{
		APIParams:             clerk.APIParams{},
		Name:                  clerk.String(PlatformOrganizationName),
		Slug:                  nil,
		CreatedBy:             nil,
		MaxAllowedMemberships: nil,
		RoleSetKey:            nil,
		PublicMetadata:        &marker,
		PrivateMetadata:       nil,
	})
	if err != nil {
		return nil, fmt.Errorf("create platform clerk organization: %w", err)
	}

	slog.InfoContext(ctx, "created the platform Clerk organization",
		"clerkOrgId", org.ID, "clerkOrgName", org.Name)

	return org, nil
}

func organizationIDs(orgs []*clerk.Organization) []string {
	ids := make([]string, 0, len(orgs))
	for _, org := range orgs {
		ids = append(ids, org.ID)
	}

	return ids
}
