package features_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	outboxdb "github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox/db"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// deleteFlag deletes a flag through the flags module's own route.
func deleteFlag(t *testing.T, slug string) *http.Response {
	t.Helper()
	return call(t, http.MethodDelete, "/feature-flags/"+slug, nil)
}

// deleteEntitlement deletes an entitlement through the entitlements module's
// own route.
func deleteEntitlement(t *testing.T, slug string) *http.Response {
	t.Helper()
	return call(t, http.MethodDelete, "/entitlements/"+slug, nil)
}

// eventNamesInOrderSince is the name of every event the default organization
// recorded since mark, in the order they were written. The outbox has no
// sequence of its own and an event written without an instant is dated by the
// start of its transaction, so the order is read from the table itself, which a
// test starts empty and which therefore holds its rows in the order they were
// inserted.
func eventNamesInOrderSince(t *testing.T, mark outboxMark) []string {
	t.Helper()
	rows, err := testServer.Dependencies.DB.Query(t.Context(),
		`SELECT id, event_name FROM outbox_events WHERE organization_id = $1 ORDER BY ctid`, testDb.DefaultData.OrganizationID)
	require.NoError(t, err)
	defer rows.Close()
	var names []string
	for rows.Next() {
		var id uuid.UUID
		var name string
		require.NoError(t, rows.Scan(&id, &name))
		if !mark[id] {
			names = append(names, name)
		}
	}
	require.NoError(t, rows.Err())
	return names
}

// featureModuleEventsSince is the events of the Features module the default
// organization recorded since mark, sorted by name. featureEventsSince cannot
// say it: a flag's own deletion is announced as FEATURE_FLAG_DELETED, which
// shares its prefix.
func featureModuleEventsSince(t *testing.T, mark outboxMark) []outboxdb.OutboxEvent {
	t.Helper()
	var added []outboxdb.OutboxEvent
	for _, event := range featureEventsSince(t, mark) {
		if strings.HasPrefix(event.EventType, "com.kaiten.feature.v1.") {
			added = append(added, event)
		}
	}
	return added
}

// flagExists says whether the default organization still has the flag.
func flagExists(t *testing.T, slug string) bool {
	t.Helper()
	var exists bool
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT EXISTS (SELECT 1 FROM feature_flags WHERE organization_id = $1 AND slug = $2)`, testDb.DefaultData.OrganizationID, slug).Scan(&exists))
	return exists
}

// entitlementExists says whether the default organization still has the
// entitlement.
func entitlementExists(t *testing.T, slug string) bool {
	t.Helper()
	var exists bool
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`SELECT EXISTS (SELECT 1 FROM entitlement WHERE organization_id = $1 AND slug = $2)`, testDb.DefaultData.OrganizationID, slug).Scan(&exists))
	return exists
}

// grantFlagByVoucher makes a voucher grant a variant of a flag, which is what
// keeps the flag from being deleted. The vouchers module has its own tests:
// this writes the two rows its grant is.
func grantFlagByVoucher(t *testing.T, flagID uuid.UUID) {
	t.Helper()
	var voucherID uuid.UUID
	require.NoError(t, testServer.Dependencies.DB.QueryRow(t.Context(),
		`INSERT INTO voucher (organization_id, code, name, voucher_type, duration, created_by_id, updated_by_id)
		 VALUES ($1, 'BETA-GRANT-2026', 'Beta', 'FLAG_GRANT', 'FOREVER', $2, $2) RETURNING id`,
		testDb.DefaultData.OrganizationID, testDb.DefaultData.UserID).Scan(&voucherID))
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO voucher_flag_grant (organization_id, voucher_id, voucher_type, flag_id, variant)
		 VALUES ($1, $2, 'FLAG_GRANT', $3, 'on')`,
		testDb.DefaultData.OrganizationID, voucherID, flagID)
	require.NoError(t, err)
}

// grantEntitlementByALicense has a license grant an entitlement, which is what
// keeps the entitlement from being deleted, through the licenses module's own
// routes.
func grantEntitlementByALicense(t *testing.T, entitlementSlug string) {
	t.Helper()
	license := commonfixture.AssertJSONResponse[map[string]any](t,
		call(t, http.MethodPost, "/licenses", map[string]any{"name": "Pro", "description": "A license that grants", "type": "DEVELOPMENT", "isDefault": false}), http.StatusCreated)
	require.Equal(t, http.StatusNoContent, call(t, http.MethodPost, "/licenses/"+license["slug"].(string)+"/entitlements",
		map[string]any{"entitlementSlug": entitlementSlug, "value": map[string]any{"type": "number", "value": 10}}).StatusCode)
}

// makeASourceOf has a combined entitlement sum an entitlement, which is what
// keeps the entitlement from being deleted before anything is written.
func makeASourceOf(t *testing.T, sourceID uuid.UUID, combinedSlug string) {
	t.Helper()
	combinedID := newEntitlementOn(t, testDb.DefaultData.OrganizationID, combinedSlug, kindCombined)
	_, err := testServer.Dependencies.DB.Exec(t.Context(),
		`INSERT INTO entitlement_source (organization_id, combined_entitlement_id, source_entitlement_id) VALUES ($1, $2, $3)`,
		testDb.DefaultData.OrganizationID, combinedID, sourceID)
	require.NoError(t, err)
}

// historyFlagIDs are the flag ids the FLAG_LINK entries of a Feature hold, in
// the order they were recorded: null once the flag is deleted.
func historyFlagIDs(t *testing.T, featureID uuid.UUID) []*uuid.UUID {
	t.Helper()
	rows, err := testServer.Dependencies.DB.Query(t.Context(),
		`SELECT flag_id FROM feature_history WHERE feature_id = $1 AND kind = 'FLAG_LINK' ORDER BY seq`, featureID)
	require.NoError(t, err)
	defer rows.Close()
	var ids []*uuid.UUID
	for rows.Next() {
		var id *uuid.UUID
		require.NoError(t, rows.Scan(&id))
		ids = append(ids, id)
	}
	require.NoError(t, rows.Err())
	return ids
}
