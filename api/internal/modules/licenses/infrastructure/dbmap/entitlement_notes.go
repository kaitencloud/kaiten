package dbmap

import (
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
)

// ToLicenseEntitlementNotes groups the rows of
// GetLicenseEntitlementNotesByLicenseIDs by version, each list in the order the
// query returned it. The REST read and the GraphQL loader both map through it,
// so a note reads the same on either.
func ToLicenseEntitlementNotes(rows []db.GetLicenseEntitlementNotesByLicenseIDsRow) map[uuid.UUID][]schema.LicenseEntitlementNote {
	byLicense := make(map[uuid.UUID][]schema.LicenseEntitlementNote)
	for i := range rows {
		row := &rows[i]
		byLicense[row.LicenseID] = append(byLicense[row.LicenseID], schema.LicenseEntitlementNote{
			EntitlementSlug: row.EntitlementSlug,
			Note:            row.Note,
			ToDecide:        row.ToDecide,
			CreatedBy:       shared.User{ID: row.CreatedByID, Name: row.CreatedByName},
			CreatedAt:       row.CreatedAt.Time,
			UpdatedBy:       shared.User{ID: row.UpdatedByID, Name: row.UpdatedByName},
			UpdatedAt:       row.UpdatedAt.Time,
		})
	}
	return byLicense
}
