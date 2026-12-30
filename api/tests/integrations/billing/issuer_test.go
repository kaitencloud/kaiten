package billing_test

import (
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/billing/invoices"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/subscriptions"
	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// issuerOf reads who issues an invoice straight from the table: the API does
// not show it yet.
func issuerOf(t *testing.T, id uuid.UUID) string {
	t.Helper()
	var issuer string
	require.NoError(t, testDb.DbPool.QueryRow(t.Context(),
		`SELECT issuer::text FROM instance_invoice WHERE id = $1`, id).Scan(&issuer))
	return issuer
}

// insertWithoutIssuer writes a voided copy of an invoice the way the previous
// version of the API inserts one while this version is rolled out: without
// the column. It returns the issuer the copy was given.
func insertWithoutIssuer(t *testing.T, id uuid.UUID) string {
	t.Helper()
	var issuer string
	require.NoError(t, testDb.DbPool.QueryRow(t.Context(), `
		INSERT INTO instance_invoice (organization_id, instance_billing_id, customer_id, instance_slug, instance_name,
		                              customer_slug, customer_name, license_id, license_slug, kind, boundary_at,
		                              service_from, service_to, currency, subtotal_minor, discount_total_minor,
		                              total_minor, lines, status, voided_at, provider_kind, collection_method)
		SELECT organization_id, instance_billing_id, customer_id, instance_slug, instance_name,
		       customer_slug, customer_name, license_id, license_slug, kind, boundary_at,
		       service_from, service_to, currency, subtotal_minor, discount_total_minor,
		       total_minor, lines, 'VOID', now(), provider_kind, collection_method
		FROM instance_invoice
		WHERE id = $1
		RETURNING issuer::text`, id).Scan(&issuer))
	return issuer
}

// Who issues an invoice is written on it with its provider
// (kaitencloud/brain#145, lot 1): when it is composed, and again when a held
// draft is recomposed onto another provider.
func TestInvoiceIssuer(t *testing.T) {
	t.Run("AnInvoiceOfNoop_IsHandedOff", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		id := activation(t)
		require.Equal(t, invoices.StatusManual, getInvoice(t, id).Status)
		require.Equal(t, "HANDOFF", issuerOf(t, id))
	})

	t.Run("AnInvoiceOfAProviderThatPushes_IsIssuedByIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		providers.use(t, false)
		_, started := pushedSubscription(t)
		require.Equal(t, "PROVIDER", issuerOf(t, started.ActivationInvoice.ID), "a draft in the push queue")
		waitStatus(t, started.ActivationInvoice.ID, "PUSHED")
		require.Equal(t, "PROVIDER", issuerOf(t, started.ActivationInvoice.ID), "and once its provider issued it")
	})

	t.Run("AHeldDraftOfNoop_RecomposedOntoAProvider_IsIssuedByIt", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		providers.use(t, false)
		id, s := heldRenewal(t)
		require.Equal(t, "HANDOFF", issuerOf(t, id))
		commonfixture.AssertJSONResponse[subscriptions.InstanceBilling](t,
			pcall(t, "PATCH", "/api/instances/"+s.instance.Slug+"/billing", map[string]any{"providerKind": "STRIPE"}), fiber.StatusOK)

		still := commonfixture.AssertJSONResponse[invoices.Invoice](t,
			pcall(t, "POST", "/api/invoices/"+id.String()+"/recompose", nil), fiber.StatusOK)
		require.NotNil(t, still.HoldReason, "the journal is still broken")
		require.Equal(t, "STRIPE", still.ProviderKind)
		require.Equal(t, "PROVIDER", issuerOf(t, id), "a held draft follows its provider")

		mendJournal(t, s)
		released := commonfixture.AssertJSONResponse[invoices.Invoice](t,
			pcall(t, "POST", "/api/invoices/"+id.String()+"/recompose", nil), fiber.StatusOK)
		require.Nil(t, released.HoldReason)
		waitStatus(t, id, "PUSHED")
		require.Equal(t, "PROVIDER", issuerOf(t, id))
	})

	t.Run("AnInvoiceInsertedWithoutItsIssuer_TakesTheRouteOfItsProvider", func(t *testing.T) {
		t.Cleanup(func() { require.NoError(t, testDb.Reset()) })
		providers.use(t, false)
		require.Equal(t, "HANDOFF", insertWithoutIssuer(t, activation(t)))
		_, started := pushedSubscription(t)
		require.Equal(t, "PROVIDER", insertWithoutIssuer(t, started.ActivationInvoice.ID))
	})
}
