package getcheckoutsession

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/checkout"
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/sessions"
)

// sessionRow is an OPEN paid session, as the start left it: what it showed
// is stored, so the read prices nothing again.
func sessionRow(t *testing.T) db.GetCheckoutSessionRow {
	t.Helper()
	selection, err := json.Marshal(checkout.Selection{DueToday: &sessions.DueToday{
		Currency: "EUR", Subtotal: 2900, Total: 2900, Lines: []sessions.SessionLine{},
	}})
	require.NoError(t, err)
	now := time.Now().UTC()
	monthly := db.BillingPeriodMONTHLY
	return db.GetCheckoutSessionRow{
		ID: uuid.New(), OrganizationID: uuid.New(), Status: db.CheckoutSessionStatusOPEN, Email: "buyer@example.test",
		LicensePriceID: uuid.New(), Selection: selection, DueTodayMinor: 2900, Currency: "EUR",
		CreatedAt: pgtype.Timestamp{Time: now, Valid: true}, ExpiresAt: pgtype.Timestamp{Time: now.Add(24 * time.Hour), Valid: true},
		PriceBillingPeriod: &monthly, LicenseSlug: "pro", LicensePricingType: db.PricingTypePAID,
	}
}

// TestReadSaysWhetherThePaymentMethodIsSaved: paymentMethodSaved is what
// tells an OPEN session Kaiten is still completing after its setup (§12.9)
// from one where the buyer entered nothing yet.
func TestReadSaysWhetherThePaymentMethodIsSaved(t *testing.T) {
	setupID := "cs_test_setup"
	saved := pgtype.Timestamp{Time: time.Now().UTC(), Valid: true}
	customerID, instanceID := uuid.New(), uuid.New()
	customerSlug, instanceSlug := "buyer", "buyer-instance"
	for _, tc := range []struct {
		name   string
		edit   func(*db.GetCheckoutSessionRow)
		status string
		want   bool
	}{
		{"a fresh session", func(*db.GetCheckoutSessionRow) {}, checkout.StatusOpen, false},
		{"a setup page opened, not completed", func(r *db.GetCheckoutSessionRow) {
			r.ExternalSetupSessionID = &setupID
		}, checkout.StatusOpen, false},
		{"a setup completed whose completion failed: OPEN, no customer", func(r *db.GetCheckoutSessionRow) {
			r.ExternalSetupSessionID, r.SetupCompletedAt = &setupID, saved
		}, checkout.StatusOpen, true},
		{"a setup completed, past its expiry", func(r *db.GetCheckoutSessionRow) {
			r.ExternalSetupSessionID, r.SetupCompletedAt, r.Lapsed = &setupID, saved, true
		}, checkout.StatusAbandoned, true},
		{"completed after its setup", func(r *db.GetCheckoutSessionRow) {
			r.ExternalSetupSessionID, r.SetupCompletedAt = &setupID, saved
			r.Status, r.CompletedAt = db.CheckoutSessionStatusCOMPLETED, saved
			r.CustomerID, r.InstanceID, r.CustomerSlug, r.InstanceSlug = &customerID, &instanceID, &customerSlug, &instanceSlug
		}, checkout.StatusCompleted, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			row := sessionRow(t)
			tc.edit(&row)
			session, err := Read(t.Context(), nil, nil, row)
			require.NoError(t, err)
			require.Equal(t, tc.status, session.Status)
			require.Equal(t, tc.want, session.PaymentMethodSaved)
			if row.CustomerID == nil {
				require.Nil(t, session.CustomerSlug)
			}

			// On the wire: always present, never null, in the read and in
			// the session a confirm answers.
			for _, body := range []any{session, checkout.CheckoutConfirmation{Status: checkout.ConfirmCompleted, Session: *session}} {
				raw, err := json.Marshal(body)
				require.NoError(t, err)
				var decoded map[string]any
				require.NoError(t, json.Unmarshal(raw, &decoded))
				if nested, ok := decoded["session"].(map[string]any); ok {
					decoded = nested
				}
				require.Contains(t, decoded, "paymentMethodSaved")
				require.Equal(t, tc.want, decoded["paymentMethodSaved"])
			}
		})
	}
}
