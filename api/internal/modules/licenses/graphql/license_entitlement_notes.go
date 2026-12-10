package graphql

import (
	"context"

	"github.com/google/uuid"
	dataloaderLib "github.com/graph-gophers/dataloader/v7"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/graphql/dataloader"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/dbmap"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
)

// LicenseEntitlementNotesLoaderName loads a licence version's notes, for
// License.entitlementNotes.
const LicenseEntitlementNotesLoaderName = "LicenseEntitlementNotesLoader"

// newLicenseEntitlementNotesBatchFn reads the notes of every version a batch
// names in one statement -- what GET /licenses/{slug}/entitlement-notes answers
// for each of them. The matrix reads a page of versions: that is one query here,
// not one per version.
func newLicenseEntitlementNotesBatchFn(queries *db.Queries, policy aiusage.Policy) dataloaderLib.BatchFunc[uuid.UUID, []schema.LicenseEntitlementNote] {
	return func(ctx context.Context, keys []uuid.UUID) []*dataloaderLib.Result[[]schema.LicenseEntitlementNote] {
		results := make([]*dataloaderLib.Result[[]schema.LicenseEntitlementNote], len(keys))
		fail := func(err error) []*dataloaderLib.Result[[]schema.LicenseEntitlementNote] {
			for i := range results {
				results[i] = &dataloaderLib.Result[[]schema.LicenseEntitlementNote]{Error: err}
			}
			return results
		}

		organizationID, err := getOrganizationID(ctx)
		if err != nil {
			return fail(err)
		}
		rows, err := queries.GetLicenseEntitlementNotesByLicenseIDs(ctx, db.GetLicenseEntitlementNotesByLicenseIDsParams{
			OrganizationID: organizationID,
			LicenseIds:     keys,
			HideAi:         !policy.Enabled(ctx),
		})
		if err != nil {
			return fail(err)
		}
		byLicense := dbmap.ToLicenseEntitlementNotes(rows)
		for i, licenseID := range keys {
			notes := byLicense[licenseID]
			if notes == nil {
				notes = []schema.LicenseEntitlementNote{}
			}
			results[i] = &dataloaderLib.Result[[]schema.LicenseEntitlementNote]{Data: notes}
		}
		return results
	}
}

// LoadLicenseEntitlementNotes is a version's notes, batched with every other
// version of the response.
func LoadLicenseEntitlementNotes(ctx context.Context, licenseID uuid.UUID) ([]schema.LicenseEntitlementNote, error) {
	loader, err := dataloader.GetLoader[uuid.UUID, []schema.LicenseEntitlementNote](
		dataloader.LoadersFromContext(ctx), LicenseEntitlementNotesLoaderName)
	if err != nil {
		return nil, err
	}
	return loader.Load(ctx, licenseID)()
}
