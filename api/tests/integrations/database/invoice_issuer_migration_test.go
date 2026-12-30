package database_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/database/migrate"
)

// issuerPrevious is the migration right before 20261222120000_invoice_issuer.
const issuerPrevious = 20261214000000

const (
	providerStatusCheck = "instance_invoice_provider_status_check"
	pushedCheck         = "instance_invoice_pushed_check"
)

// invoiceRow is what an instance_invoice row says about its route. The
// columns the table's other checks ask of a status are filled from it.
type invoiceRow struct {
	provider string
	status   string
	held     bool
	// externalInvoiceID is the provider invoice behind it, "" for none.
	externalInvoiceID string
	// issuer is written as given; "" leaves the column out of the insert.
	issuer string
}

// insertInvoice writes row with no subscription behind it: the caller runs it
// with the foreign keys off (withoutReferences).
func insertInvoice(ctx context.Context, tx pgx.Tx, organizationID uuid.UUID, row invoiceRow) (uuid.UUID, error) {
	at := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	var issuedAt, dueAt, paidAt, failedAt, heldAt *time.Time
	var daysUntilDue *int32
	var holdReason, externalInvoiceID *string
	if row.status != "DRAFT" && row.status != "PUSH_FAILED" {
		issuedAt, dueAt, daysUntilDue = &at, &at, ptrTo(int32(0))
	}
	handoff := "NOT_REQUIRED"
	switch row.status {
	case "MANUAL":
		handoff = "PENDING"
	case "PAID":
		paidAt = &at
	case "PAYMENT_FAILED":
		failedAt = &at
	}
	if row.held {
		holdReason, heldAt = ptrTo("LEDGER_SEQUENCE_GAP"), &at
	}
	if row.externalInvoiceID != "" {
		externalInvoiceID = &row.externalInvoiceID
	}

	columns := `organization_id, instance_billing_id, instance_slug, instance_name, customer_slug, customer_name,
		license_id, license_slug, kind, boundary_at, service_from, service_to, currency, subtotal_minor,
		discount_total_minor, total_minor, lines, status, provider_kind, collection_method, issued_at,
		days_until_due, due_at, paid_at, payment_failed_at, hold_reason, held_at, external_invoice_id, handoff_status`
	values := `$1, gen_random_uuid(), 'instance', 'Instance', 'customer', 'Customer',
		gen_random_uuid(), 'license', 'RENEWAL', $2, $2, $2, 'EUR', 2900,
		0, 2900, '[]', $3, $4, 'SEND_INVOICE', $5,
		$6, $7, $8, $9, $10, $11, $12, $13`
	args := []any{
		organizationID, at, row.status, row.provider, issuedAt,
		daysUntilDue, dueAt, paidAt, failedAt, holdReason, heldAt, externalInvoiceID, handoff,
	}
	if row.issuer != "" {
		columns += ", issuer"
		values += ", $14"
		args = append(args, row.issuer)
	}
	var id uuid.UUID
	err := tx.QueryRow(ctx, `INSERT INTO instance_invoice (`+columns+`) VALUES (`+values+`) RETURNING id`, args...).Scan(&id)
	return id, err
}

// withoutReferences turns the foreign keys off for the rest of tx, so that an
// invoice can be written without the subscription, licence and customer it
// would name. CHECK constraints still hold; triggers do not fire, the
// issuer's default among them.
func withoutReferences(ctx context.Context, t *testing.T, tx pgx.Tx) {
	t.Helper()
	mustExec(ctx, t, tx, `SET LOCAL session_replication_role = replica`)
}

// commitInvoices writes rows in one transaction, without their references.
func commitInvoices(ctx context.Context, t *testing.T, pool *pgxpool.Pool, organizationID uuid.UUID, rows map[string]invoiceRow) map[uuid.UUID]string {
	t.Helper()
	tx, err := pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	withoutReferences(ctx, t, tx)
	names := map[uuid.UUID]string{}
	for name, row := range rows {
		id, err := insertInvoice(ctx, tx, organizationID, row)
		require.NoError(t, err, name)
		names[id] = name
	}
	require.NoError(t, tx.Commit(ctx))
	return names
}

// TestInvoiceIssuerMigration_EveryInvoiceKeepsTheRouteItsProviderGaveIt
// upgrades a database holding invoices of both routes, written before the
// column existed: NOOP's are handed off, Stripe's issued by their provider,
// whatever their status. It then proves the way back: Down refuses while an
// invoice of a provider other than NOOP is handed off, which the table it
// restores could not hold, and leaves nothing behind once none is.
func TestInvoiceIssuerMigration_EveryInvoiceKeepsTheRouteItsProviderGaveIt(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 240*time.Second)
	defer cancel()
	connString := startPostgres(ctx, t)

	require.NoError(t, migrate.UpContext(ctx, connString))
	require.NoError(t, migrate.DownTo(ctx, connString, issuerPrevious))

	pool, err := database.ConnectDB(connString)
	require.NoError(t, err)
	t.Cleanup(pool.Close)

	organizationID := uuid.New()
	names := commitInvoices(ctx, t, pool, organizationID, map[string]invoiceRow{
		"handed off":          {provider: "NOOP", status: "MANUAL"},
		"handed off and paid": {provider: "NOOP", status: "PAID"},
		"held for handoff":    {provider: "NOOP", status: "DRAFT", held: true},
		"in the push queue":   {provider: "STRIPE", status: "DRAFT"},
		"held for its push":   {provider: "STRIPE", status: "DRAFT", held: true},
		"pushed":              {provider: "STRIPE", status: "PUSHED", externalInvoiceID: "in_pushed"},
		"unpaid at Stripe":    {provider: "STRIPE", status: "PAYMENT_FAILED", externalInvoiceID: "in_failed"},
	})

	require.NoError(t, migrate.UpContext(ctx, connString), "the upgrade of a database that already holds invoices")

	rows, err := pool.Query(ctx, `SELECT id, issuer::text FROM instance_invoice`)
	require.NoError(t, err)
	issuers := map[string]string{}
	for rows.Next() {
		var id uuid.UUID
		var issuer string
		require.NoError(t, rows.Scan(&id, &issuer))
		issuers[names[id]] = issuer
	}
	require.NoError(t, rows.Err())
	assert.Equal(t, map[string]string{
		"handed off": "HANDOFF", "handed off and paid": "HANDOFF", "held for handoff": "HANDOFF",
		"in the push queue": "PROVIDER", "held for its push": "PROVIDER", "pushed": "PROVIDER", "unpaid at Stripe": "PROVIDER",
	}, issuers)

	// An invoice now exists that the restored check would refuse: handed off,
	// of a provider that is not NOOP. The way back refuses to lose its route.
	collected := commitInvoices(ctx, t, pool, organizationID, map[string]invoiceRow{
		"collected": {provider: "STRIPE", status: "MANUAL", issuer: "HANDOFF"},
	})
	err = migrate.DownTo(ctx, connString, issuerPrevious)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "handed-off invoices of a provider other than NOOP")

	for id := range collected {
		mustExecPool(ctx, t, pool, `DELETE FROM instance_invoice WHERE id = $1`, id)
	}
	require.NoError(t, migrate.DownTo(ctx, connString, issuerPrevious))
	var objects int
	require.NoError(t, pool.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM pg_type WHERE typname = 'invoice_issuer')
		+ (SELECT count(*) FROM pg_proc WHERE proname = 'instance_invoice_issuer_default')
		+ (SELECT count(*) FROM information_schema.columns WHERE table_name = 'instance_invoice' AND column_name = 'issuer')`).Scan(&objects))
	assert.Zero(t, objects, "Down leaves neither the type, the trigger's function nor the column behind")
	require.NoError(t, migrate.UpContext(ctx, connString), "and Up applies again over the invoices Down left")
}

// The route each issuer allows, asserted with raw SQL. STRIPE stands for any
// provider other than NOOP: a handed-off invoice of one is what a provider
// that collects without issuing will write, and no such provider exists yet.
func TestInvoiceIssuerConstraints(t *testing.T) {
	for _, tt := range []struct {
		name     string
		row      invoiceRow
		violates string
	}{
		{"a provider issues the invoices it pushed", invoiceRow{issuer: "PROVIDER", provider: "STRIPE", status: "PUSHED", externalInvoiceID: "in_1"}, ""},
		{"a provider issues the drafts waiting for their push", invoiceRow{issuer: "PROVIDER", provider: "STRIPE", status: "DRAFT"}, ""},
		{"a provider's unpaid invoice is its own", invoiceRow{issuer: "PROVIDER", provider: "STRIPE", status: "PAYMENT_FAILED"}, pushedCheck},
		{"a provider never hands an invoice off", invoiceRow{issuer: "PROVIDER", provider: "STRIPE", status: "MANUAL"}, providerStatusCheck},
		{"NOOP issues nothing", invoiceRow{issuer: "PROVIDER", provider: "NOOP", status: "PAID"}, providerStatusCheck},

		{"NOOP hands its invoices off", invoiceRow{issuer: "HANDOFF", provider: "NOOP", status: "MANUAL"}, ""},
		{"a held draft of NOOP waits for its release", invoiceRow{issuer: "HANDOFF", provider: "NOOP", status: "DRAFT", held: true}, ""},
		{"a provider that collects hands its invoices off", invoiceRow{issuer: "HANDOFF", provider: "STRIPE", status: "MANUAL"}, ""},
		{"and holds their drafts", invoiceRow{issuer: "HANDOFF", provider: "STRIPE", status: "DRAFT", held: true}, ""},
		{"and fails a payment with no invoice of its own", invoiceRow{issuer: "HANDOFF", provider: "STRIPE", status: "PAYMENT_FAILED"}, ""},
		{"NOOP fails no payment", invoiceRow{issuer: "HANDOFF", provider: "NOOP", status: "PAYMENT_FAILED"}, providerStatusCheck},
		{"a handed-off invoice is never pushed", invoiceRow{issuer: "HANDOFF", provider: "STRIPE", status: "PUSHED", externalInvoiceID: "in_2"}, providerStatusCheck},
		{"nor fails a push", invoiceRow{issuer: "HANDOFF", provider: "STRIPE", status: "PUSH_FAILED"}, providerStatusCheck},
		{"nor waits in the push queue", invoiceRow{issuer: "HANDOFF", provider: "STRIPE", status: "DRAFT"}, providerStatusCheck},
		{"nor names a provider invoice", invoiceRow{issuer: "HANDOFF", provider: "STRIPE", status: "MANUAL", externalInvoiceID: "in_3"}, providerStatusCheck},
	} {
		t.Run(tt.name, func(t *testing.T) {
			withRollback(t, func(ctx context.Context, tx pgx.Tx) {
				withoutReferences(ctx, t, tx)
				_, err := insertInvoice(ctx, tx, uuid.New(), tt.row)
				if tt.violates == "" {
					require.NoError(t, err)
					return
				}
				assertViolates(t, err, tt.violates)
			})
		})
	}
}
