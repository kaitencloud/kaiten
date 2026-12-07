package graphql

import (
	"context"

	"github.com/google/uuid"
	dataloaderLib "github.com/graph-gophers/dataloader/v7"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/graphql/dataloader"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
)

// Dataloader names
const (
	LicenseLoaderName                     = "LicenseLoader"
	LicenseFamilyLoaderName               = "LicenseFamilyLoader"
	LicenseFamilyCurrentVersionLoaderName = "LicenseFamilyCurrentVersionLoader"
)

// RegisterDataloaders registers license dataloaders to the shared loaders
// container.
func RegisterDataloaders(loaders *dataloader.Loaders, queries *db.Queries, policy aiusage.Policy) {
	loaders.Register(LicenseConversionRulesLoaderName, dataloaderLib.NewBatchedLoader(newConversionRulesBatchFn(queries, policy)))
	loaders.Register(LicenseLoaderName, dataloaderLib.NewBatchedLoader(
		newLicenseBatchFn(queries),
	))
	// License.family -- the family is part of what a license is, not a
	// separate resource.
	loaders.Register(LicenseFamilyLoaderName, dataloaderLib.NewBatchedLoader(
		newLicenseFamilyBatchFn(queries),
	))
	// LicenseFamily.currentVersion -- the version each family serves.
	loaders.Register(LicenseFamilyCurrentVersionLoaderName, dataloaderLib.NewBatchedLoader(
		newLicenseFamilyCurrentVersionBatchFn(queries),
	))
	// License.prices -- part of the licence read, as GET /licenses/{slug}/prices
	// is of the licence it lists.
	loaders.Register(LicensePricesLoaderName, dataloaderLib.NewBatchedLoader(newLicensePricesBatchFn(queries, policy)))
	// License.entitlementNotes -- what GET /licenses/{slug}/entitlement-notes
	// returns.
	loaders.Register(LicenseEntitlementNotesLoaderName, dataloaderLib.NewBatchedLoader(
		newLicenseEntitlementNotesBatchFn(queries, policy),
	))
	// License.entitlements -- what GET /licenses/{slug}/entitlements returns.
	loaders.Register(LicenseEntitlementsLoaderName, dataloaderLib.NewBatchedLoader(
		newLicenseEntitlementsBatchFn(queries, policy),
	))
}

func newLicenseBatchFn(queries *db.Queries) dataloaderLib.BatchFunc[uuid.UUID, db.License] {
	return func(ctx context.Context, keys []uuid.UUID) []*dataloaderLib.Result[db.License] {
		results := make([]*dataloaderLib.Result[db.License], len(keys))

		organizationID, err := getOrganizationID(ctx)
		if err != nil {
			for i := range results {
				results[i] = &dataloaderLib.Result[db.License]{Error: err}
			}
			return results
		}

		licenses, err := queries.GetLicensesByIDs(ctx, db.GetLicensesByIDsParams{
			OrganizationID: organizationID,
			LicenseIds:     keys,
		})
		if err != nil {
			for i := range results {
				results[i] = &dataloaderLib.Result[db.License]{Error: err}
			}
			return results
		}

		// Rows are indexed as they came back, not rebuilt field by field. The
		// copy this replaces silently dropped is_default, created_at and
		// updated_at, and would have dropped family_id too -- so
		// Instance.license { family } would have resolved against a nil UUID
		// while the same query one level up resolved correctly.
		licenseMap := make(map[uuid.UUID]db.License, len(licenses))
		for _, l := range licenses {
			licenseMap[l.ID] = l
		}

		// Map results in order of keys
		for i, key := range keys {
			if license, ok := licenseMap[key]; ok {
				results[i] = &dataloaderLib.Result[db.License]{Data: license}
			} else {
				results[i] = &dataloaderLib.Result[db.License]{Error: dataloader.ErrNotFound}
			}
		}

		return results
	}
}

// newLicenseFamilyBatchFn loads license families by id, which is how
// License.family resolves: family_id is already on the license row, so the
// families of every license in a response are fetched in one query instead of
// one per license.
func newLicenseFamilyBatchFn(queries *db.Queries) dataloaderLib.BatchFunc[uuid.UUID, db.LicenseFamily] {
	return func(ctx context.Context, keys []uuid.UUID) []*dataloaderLib.Result[db.LicenseFamily] {
		results := make([]*dataloaderLib.Result[db.LicenseFamily], len(keys))

		organizationID, err := getOrganizationID(ctx)
		if err != nil {
			for i := range results {
				results[i] = &dataloaderLib.Result[db.LicenseFamily]{Error: err}
			}
			return results
		}

		families, err := queries.GetLicenseFamiliesByIDs(ctx, db.GetLicenseFamiliesByIDsParams{
			OrganizationID: organizationID,
			FamilyIds:      keys,
		})
		if err != nil {
			for i := range results {
				results[i] = &dataloaderLib.Result[db.LicenseFamily]{Error: err}
			}
			return results
		}

		familyMap := make(map[uuid.UUID]db.LicenseFamily, len(families))
		for _, f := range families {
			familyMap[f.ID] = f
		}

		for i, key := range keys {
			if family, ok := familyMap[key]; ok {
				results[i] = &dataloaderLib.Result[db.LicenseFamily]{Data: family}
			} else {
				results[i] = &dataloaderLib.Result[db.LicenseFamily]{Error: dataloader.ErrNotFound}
			}
		}

		return results
	}
}

// newLicenseFamilyCurrentVersionBatchFn resolves the version each family
// serves, in the one query that holds the rule
// (GetCurrentLicenseVersionsByFamilyIDs): the family list, the family view
// and this field cannot come to disagree about what "current" means. A family
// with nothing PUBLISHED resolves to nil, not to an error.
func newLicenseFamilyCurrentVersionBatchFn(queries *db.Queries) dataloaderLib.BatchFunc[uuid.UUID, *db.License] {
	return func(ctx context.Context, keys []uuid.UUID) []*dataloaderLib.Result[*db.License] {
		results := make([]*dataloaderLib.Result[*db.License], len(keys))
		fail := func(err error) []*dataloaderLib.Result[*db.License] {
			for i := range results {
				results[i] = &dataloaderLib.Result[*db.License]{Error: err}
			}
			return results
		}

		organizationID, err := getOrganizationID(ctx)
		if err != nil {
			return fail(err)
		}
		versions, err := queries.GetCurrentLicenseVersionsByFamilyIDs(ctx, db.GetCurrentLicenseVersionsByFamilyIDsParams{
			OrganizationID: organizationID,
			FamilyIds:      keys,
		})
		if err != nil {
			return fail(err)
		}

		current := make(map[uuid.UUID]*db.License, len(versions))
		for i := range versions {
			current[versions[i].FamilyID] = &versions[i]
		}
		for i, key := range keys {
			results[i] = &dataloaderLib.Result[*db.License]{Data: current[key]}
		}
		return results
	}
}

func getOrganizationID(ctx context.Context) (uuid.UUID, error) {
	i, ok := principal.FromContext(ctx)
	if !ok {
		return uuid.UUID{}, dataloader.ErrMissingIdentity
	}

	return i.OrganizationID, nil
}

// GetLicenseLoader retrieves the license loader from context.
func GetLicenseLoader(ctx context.Context) (*dataloaderLib.Loader[uuid.UUID, db.License], error) {
	loaders := dataloader.LoadersFromContext(ctx)
	return dataloader.GetLoader[uuid.UUID, db.License](loaders, LicenseLoaderName)
}

// GetLicenseFamilyLoader retrieves the license family loader from context.
func GetLicenseFamilyLoader(ctx context.Context) (*dataloaderLib.Loader[uuid.UUID, db.LicenseFamily], error) {
	loaders := dataloader.LoadersFromContext(ctx)
	return dataloader.GetLoader[uuid.UUID, db.LicenseFamily](loaders, LicenseFamilyLoaderName)
}
