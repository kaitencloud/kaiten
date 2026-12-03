package validator

import (
	"context"
	"encoding/json"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// ValidateBetaMembership checks the changed beta list keys against their
// current INSTANCE field definitions. Use the operation's transaction, not
// the general metadata validator's process-wide schema cache. Do not validate
// or rewrite unrelated metadata. Undeclared keys are tolerated, as on Core
// instances; an archived key cannot be introduced.
func ValidateBetaMembership(ctx context.Context, tx pgx.Tx, vendorOrg uuid.UUID, changed map[string]any, present map[string]json.RawMessage) error {
	rows, err := tx.Query(ctx, `
SELECT key, json_schema, archived_at IS NOT NULL
FROM metadata_field
WHERE organization_id = $1 AND resource_type = 'INSTANCE' AND key IN ('betaOptIn', 'betaOptOut')
ORDER BY key, id
FOR SHARE`, vendorOrg)
	if err != nil {
		return err
	}
	defer rows.Close()
	active := make(map[string]json.RawMessage)
	archived := make(map[string]bool)
	for rows.Next() {
		var key string
		var definition json.RawMessage
		var isArchived bool
		if err := rows.Scan(&key, &definition, &isArchived); err != nil {
			return err
		}
		if _, changed := changed[key]; !changed {
			continue
		}
		if isArchived {
			archived[key] = true
		} else {
			active[key] = definition
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for key := range archived {
		if active[key] == nil && present[key] == nil {
			return apierrors.UnprocessableEntity("MetadataValidation.ArchivedKeyIntroduced", "archived beta membership field cannot be introduced")
		}
	}
	if len(active) == 0 {
		return nil
	}
	composed, err := json.Marshal(map[string]any{"type": "object", "properties": active})
	if err != nil {
		return err
	}
	return ValidateMetadata(changed, composed)
}
