package kbkbootstrap

import (
	"context"
	"fmt"

	sdk "github.com/kaitencloud/sdk-go"
)

// resolvedVendorLicense binds a declaration to a verified family, not a display
// name or a version slug. Core decides its current published version.
type resolvedVendorLicense struct {
	declaration License
	familyID    string
	current     sdk.License
	versions    []sdk.License
}

func resolveVendorLicenses(ctx context.Context, client *sdk.Client) ([]resolvedVendorLicense, error) {
	versions, err := client.Licenses.List(ctx)
	if err != nil {
		return nil, fmt.Errorf("list vendor licence versions: %w", err)
	}
	families, err := client.LicenseFamilies.List(ctx)
	if err != nil {
		return nil, fmt.Errorf("list vendor licence families: %w", err)
	}
	var resolved []resolvedVendorLicense
	for _, declaration := range licenses {
		target := resolvedVendorLicense{declaration: declaration}
		for _, family := range families {
			if family.Slug != declaration.Slug {
				continue
			}
			if target.familyID != "" || deref(family.Id) == "" {
				return nil, fmt.Errorf("vendor family %q has an ambiguous or missing identity", declaration.Slug)
			}
			target.familyID = *family.Id
			current, err := verifiedCurrentVersion(family, versions)
			if err != nil {
				return nil, err
			}
			if current.Type != declaration.Type {
				return nil, fmt.Errorf("vendor family %q current version has unsupported licence type drift", declaration.Slug)
			}
			target.current = current
		}
		for _, version := range versions {
			if deref(version.Slug) == declaration.Slug && (target.familyID == "" || deref(version.FamilyId) != target.familyID) {
				return nil, fmt.Errorf("vendor licence %q does not belong to its declared family", declaration.Slug)
			}
			if target.familyID != "" && deref(version.FamilyId) == target.familyID {
				if deref(version.Id) == "" || deref(version.Slug) == "" {
					return nil, fmt.Errorf("vendor family %q has a version without a verified identity", declaration.Slug)
				}
				target.versions = append(target.versions, version)
			}
		}
		resolved = append(resolved, target)
	}
	return resolved, nil
}

func verifiedCurrentVersion(family sdk.LicenseFamilyView, versions []sdk.License) (sdk.License, error) {
	current := family.CurrentVersion
	if deref(family.Id) == "" || current == nil || deref(current.Id) == "" || deref(current.Slug) == "" ||
		deref(current.FamilyId) != deref(family.Id) || string(deref(current.LifecycleState)) != "PUBLISHED" {
		return sdk.License{}, fmt.Errorf("licence family %q has no verified current published version", family.Slug)
	}
	for _, version := range versions {
		if deref(version.Id) == deref(current.Id) && deref(version.Slug) == deref(current.Slug) &&
			deref(version.FamilyId) == deref(family.Id) && string(deref(version.LifecycleState)) == "PUBLISHED" {
			return version, nil
		}
	}
	return sdk.License{}, fmt.Errorf("licence family %q current version disagrees with the version inventory", family.Slug)
}

func currentVendorLicense(ctx context.Context, client *sdk.Client, familySlug string) (sdk.License, error) {
	vendors, err := resolveVendorLicenses(ctx, client)
	if err != nil {
		return sdk.License{}, err
	}
	for _, vendor := range vendors {
		if vendor.declaration.Slug == familySlug && vendor.familyID != "" {
			return vendor.current, nil
		}
	}
	return sdk.License{}, fmt.Errorf("vendor family %q has no current published licence", familySlug)
}

// historicalLicenseSlugs preserves every non-current contract, not just vendor
// families. Current identity comes from Core's
// family view; names, types and grants cannot establish that identity.
func historicalLicenseSlugs(versions []sdk.License, families []sdk.LicenseFamilyView) (map[string]bool, error) {
	current := map[string]string{}
	for _, family := range families {
		id := deref(family.Id)
		if id == "" {
			return nil, fmt.Errorf("historical licence inventory: family identity unavailable")
		}
		if _, exists := current[id]; exists {
			return nil, fmt.Errorf("historical licence inventory: duplicate family identity")
		}
		current[id] = ""
		if family.CurrentVersion != nil {
			version, err := verifiedCurrentVersion(family, versions)
			if err != nil {
				return nil, err
			}
			current[id] = deref(version.Id)
		}
	}
	historical := map[string]bool{}
	for _, version := range versions {
		id, slug, family := deref(version.Id), deref(version.Slug), deref(version.FamilyId)
		currentID, found := current[family]
		if id == "" || slug == "" || family == "" || !found {
			return nil, fmt.Errorf("historical licence inventory: version identity or family unavailable")
		}
		if id != currentID {
			historical[slug] = true
		}
	}
	return historical, nil
}
