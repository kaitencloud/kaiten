package delivery

import (
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestJournalSQLShape(t *testing.T) {
	sql, err := os.ReadFile("../../database/history/preparation/00004_create_webhook_delivery_journal.sql")
	require.NoError(t, err)
	ddl := strings.Join(strings.Fields(string(sql)), " ")
	for _, required := range []string{
		"CREATE SCHEMA kaiten_ee_delivery;", "CREATE TABLE kaiten_ee_delivery.control",
		"CREATE TABLE kaiten_ee_delivery.new_work", "CREATE TABLE kaiten_ee_delivery.attempt",
		"source = '" + Source + "'", "attempt_id uuid NOT NULL UNIQUE",
		"PRIMARY KEY (organization_id, source, message_id)",
		"octet_length(sealed_envelope) BETWEEN 29 AND 262172",
		"(sealed_envelope IS NULL) = (state IN ('delivered', 'suppressed'))",
		"REVOKE ALL ON ALL TABLES IN SCHEMA kaiten_ee_delivery FROM PUBLIC",
	} {
		require.Contains(t, ddl, required)
	}
	for _, forbidden := range []string{"INSERT INTO", "ALTER TABLE", "IF NOT EXISTS", "DROP ", "+goose Down", "inbox_events"} {
		require.NotContains(t, ddl, forbidden, "preparation cannot seed, accept drift, or mutate legacy data")
	}
	require.Equal(t, 2, strings.Count(ddl, "PRIMARY KEY (organization_id, source, message_id)"))
	for _, query := range []string{findAttemptSQL, legacyProcessedSQL, admitSQL} {
		require.Contains(t, query, "organization_id = $1 AND source = $2 AND message_id = $3")
	}
	for _, predicate := range []string{"vendor_organization_id = $4", "instance_id = $5", "deployment_id = $6", "entitlement_id = $7", "provider_app = $8"} {
		require.Contains(t, findAttemptSQL, predicate)
		require.Contains(t, admitSQL, predicate)
	}
	require.Contains(t, findAttemptSQL, "evidence_tag = $9")
	require.Contains(t, admitSQL, "writer_generation = $9")
	require.Contains(t, lockControlSQL, "COALESCE(writer_generation = $4, false)")
	require.Contains(t, lockControlSQL, "store_id = $2 AND evidence_key_tag = $3")
	require.Contains(t, lockControlSQL, "FOR UPDATE")
	require.Contains(t, reserveSQL, "reserved_rows < max_rows")
	require.Contains(t, reserveSQL, "$1 <= max_evidence_bytes - reserved_evidence_bytes")
	require.Contains(t, insertAttemptSQL, "ON CONFLICT (organization_id, source, message_id) DO NOTHING\nRETURNING attempt_id")
	for _, query := range []string{debitIntentSQL, sendIntentSQL} {
		require.Contains(t, query, "WHERE attempt_id = $1 AND writer_generation = $2")
		require.NotContains(t, query, " OR ", "no timeout or other path around expected state")
	}
	require.Contains(t, debitIntentSQL, "state = 'claimed' AND debit_result = ''")
	require.Contains(t, sendIntentSQL, "state = 'debit_intent' AND debit_result = ''")
	require.Contains(t, finishSQL, `WHERE attempt_id = $1 AND writer_generation = $2
  AND ((state = $3 AND debit_result = $4)
       OR ($8 = 'send_intent_unconfirmed' AND state = 'send_intent' AND debit_result = $6))
RETURNING`)
	require.Contains(t, finishSQL, "CASE WHEN $5 = 'held' THEN sealed_envelope ELSE NULL END")
	require.Contains(t, markProcessedSQL, "INSERT INTO public.inbox_events (organization_id, source, message_id)")
}
