package checkout

import (
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/modules/billing/subscribeinstance"
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/sessions"
	"github.com/kaitencloud/kaiten/api/internal/shared/nullable"
)

// TrialRefusedAlreadyConsumed is why a checkout went on without the
// licence's trial: a customer with the visitor's e-mail already consumed one
// of the family (INV-35).
const TrialRefusedAlreadyConsumed = "ALREADY_CONSUMED"

// Start statuses.
const (
	StartPreview = "preview"
	StartOpen    = "open"
)

// CheckoutSessionDraft is what a visitor's page starts a checkout with
// (§14.8). It names the price by priceId, or by licenseSlug with
// billingPeriod; exactly one of the two forms.
type CheckoutSessionDraft struct {
	TurnstileToken string     `json:"turnstileToken" minLength:"1" maxLength:"2048" doc:"The token the Turnstile widget gave the page. Single-use: a dryRun spends one too."`
	PriceID        *uuid.UUID `json:"priceId,omitempty" doc:"A FLAT_FEE price of a public plan. Not with licenseSlug and billingPeriod."`
	LicenseSlug    *string    `json:"licenseSlug,omitempty" maxLength:"255" doc:"A public plan's version, with billingPeriod: its default ACTIVE FLAT_FEE price of that period"`
	BillingPeriod  *string    `json:"billingPeriod,omitempty" doc:"MONTHLY, QUARTERLY, SEMI_ANNUAL or ANNUAL, with licenseSlug"`
	// AddOns are public add-ons that fit the plan.
	AddOns            []subscribeinstance.SubscriptionAddon `json:"addOns,omitempty" maxItems:"50"`
	VoucherCode       *string                               `json:"voucherCode,omitempty" maxLength:"64" doc:"A code to apply, checked against the selection, with no customer yet: a voucher restricted to a customer never applies, and one without a PRICE part only when nothing is due today. Its discount counts in dueToday; the completion, or the payment, records its redemption. Any refusal answers 422 .VoucherInvalid"`
	Trial             *bool                                 `json:"trial,omitempty" doc:"false declines the licence's trial"`
	Email             *string                               `json:"email,omitempty" maxLength:"254" doc:"The buyer's e-mail. It becomes the new customer's billing e-mail at completion. Required unless dryRun."`
	CustomerName      *string                               `json:"customerName,omitempty" maxLength:"255" doc:"What the completion names the new customer and its instance: the buyer's company, typically. Leading and trailing spaces are dropped; absent or blank, both are named after the e-mail."`
	ReturnURL         *string                               `json:"returnUrl,omitempty" maxLength:"2048" doc:"Where the payment-method setup page sends the visitor back, with kaiten_checkout_session=<sessionId> appended: https, or http on localhost, on an origin the key allows. Required unless dryRun."`
	ClientReferenceID *string                               `json:"clientReferenceId,omitempty" minLength:"1" maxLength:"255" doc:"The vendor's opaque reference, echoed on the checkout_session events"`
	DryRun            bool                                  `json:"dryRun,omitempty" doc:"Compute what would be due today, and write nothing"`
}

// CheckoutSessionStart is what the start answers: the session opened, or the
// preview of one.
type CheckoutSessionStart struct {
	Status                string            `json:"status" enum:"preview,open"`
	SessionID             *uuid.UUID        `json:"sessionId,omitempty" doc:"open only"`
	Token                 *string           `json:"token,omitempty" doc:"open only: the session's ksc_, returned once. Keep it in memory and sessionStorage, never in a URL."`
	ExpiresAt             *time.Time        `json:"expiresAt,omitempty" doc:"open only: 24 h after the start"`
	DueToday              sessions.DueToday `json:"dueToday"`
	TrialEndsAt           *time.Time        `json:"trialEndsAt" doc:"The end of the trial the subscription would start with; null without one"`
	TrialRefusedReason    *string           `json:"trialRefusedReason" doc:"ALREADY_CONSUMED: a customer with this e-mail already had a trial of the family, so none is given; null otherwise"`
	RequiresPaymentMethod bool              `json:"requiresPaymentMethod" doc:"Whether the confirm will send the visitor to a payment-method setup page"`
}

// SessionAddonSelection is an add-on a checkout session bought.
type SessionAddonSelection struct {
	AddonSlug string `json:"addonSlug"`
	Quantity  int32  `json:"quantity"`
}

// CheckoutPayment is how paying the session's ACTIVATION invoice went.
type CheckoutPayment struct {
	Status           string  `json:"status" enum:"paid,requires_action,failed,processing,not_required"`
	HostedInvoiceURL *string `json:"hostedInvoiceUrl"`
}

// CheckoutSession is one anonymous checkout as its ksc_ reads it (§14.8).
type CheckoutSession struct {
	SessionID             uuid.UUID                `json:"sessionId"`
	Status                string                   `json:"status" enum:"OPEN,AWAITING_PAYMENT,COMPLETED,ABANDONED,EXPIRED" doc:"A session still OPEN after expiresAt reads ABANDONED"`
	Email                 string                   `json:"email"`
	CustomerName          *string                  `json:"customerName" doc:"As the start gave it; null when it gave none, and the completion names the customer after the e-mail"`
	ClientReferenceID     *string                  `json:"clientReferenceId"`
	LicenseSlug           string                   `json:"licenseSlug"`
	BillingPeriod         string                   `json:"billingPeriod"`
	PriceID               uuid.UUID                `json:"priceId"`
	AddOns                []SessionAddonSelection  `json:"addOns" nullable:"false"`
	DueToday              sessions.DueToday        `json:"dueToday" doc:"The voucher's discount shows as a line; the code itself is never echoed"`
	TrialEndsAt           *time.Time               `json:"trialEndsAt"`
	TrialRefusedReason    *string                  `json:"trialRefusedReason"`
	RequiresPaymentMethod bool                     `json:"requiresPaymentMethod"`
	PaymentMethodSaved    bool                     `json:"paymentMethodSaved" doc:"True once the buyer's payment method is saved with the provider. A session that is OPEN with this true is being completed by Kaiten and must not be replaced by another checkout."`
	ExpiresAt             time.Time                `json:"expiresAt"`
	CustomerSlug          *string                  `json:"customerSlug" doc:"Set by the completion"`
	InstanceSlug          *string                  `json:"instanceSlug" doc:"Set by the completion"`
	ActivationInvoice     *sessions.SessionInvoice `json:"activationInvoice" doc:"Once an ACTIVATION was issued"`
	Payment               *CheckoutPayment         `json:"payment"`
	CreatedAt             time.Time                `json:"createdAt"`
	CompletedAt           *time.Time               `json:"completedAt"`
}

// CheckoutSessionAdmin is a checkout session as the vendor reads it (§13.18):
// the public CheckoutSession without its invoice and payment, plus the key
// that started it and when it closed. Never the ksc_, its digest, or a code.
type CheckoutSessionAdmin struct {
	SessionID          uuid.UUID               `json:"sessionId"`
	PublishableKeyID   uuid.UUID               `json:"publishableKeyId" doc:"The key whose page started it"`
	Status             string                  `json:"status" enum:"OPEN,AWAITING_PAYMENT,COMPLETED,ABANDONED,EXPIRED" doc:"A session still OPEN after expiresAt reads ABANDONED"`
	Email              string                  `json:"email" doc:"As the visitor gave it. Personal data"`
	CustomerName       *string                 `json:"customerName" doc:"As the visitor gave it; null when they gave none. Personal data"`
	ClientReferenceID  *string                 `json:"clientReferenceId"`
	LicenseSlug        string                  `json:"licenseSlug"`
	BillingPeriod      string                  `json:"billingPeriod"`
	PriceID            uuid.UUID               `json:"priceId"`
	AddOns             []SessionAddonSelection `json:"addOns" nullable:"false"`
	DueToday           sessions.DueToday       `json:"dueToday"`
	TrialEndsAt        *time.Time              `json:"trialEndsAt"`
	TrialRefusedReason *string                 `json:"trialRefusedReason"`
	CustomerSlug       *string                 `json:"customerSlug" doc:"Set by the completion"`
	InstanceSlug       *string                 `json:"instanceSlug" doc:"Set by the completion"`
	CreatedAt          time.Time               `json:"createdAt"`
	ExpiresAt          time.Time               `json:"expiresAt"`
	CompletedAt        *time.Time              `json:"completedAt"`
	ClosedAt           *time.Time              `json:"closedAt" doc:"When it became COMPLETED, ABANDONED or EXPIRED; null while OPEN or AWAITING_PAYMENT"`
}

func (CheckoutSessionAdmin) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, CheckoutSessionAdmin{})
}

// AdminFrom is a session as the vendor reads it, from its public read.
func AdminFrom(session CheckoutSession, publishableKeyID uuid.UUID, closedAt *time.Time) CheckoutSessionAdmin {
	return CheckoutSessionAdmin{
		SessionID: session.SessionID, PublishableKeyID: publishableKeyID, Status: session.Status, Email: session.Email,
		CustomerName: session.CustomerName, ClientReferenceID: session.ClientReferenceID, LicenseSlug: session.LicenseSlug, BillingPeriod: session.BillingPeriod,
		PriceID: session.PriceID, AddOns: session.AddOns, DueToday: session.DueToday, TrialEndsAt: session.TrialEndsAt,
		TrialRefusedReason: session.TrialRefusedReason, CustomerSlug: session.CustomerSlug, InstanceSlug: session.InstanceSlug,
		CreatedAt: session.CreatedAt, ExpiresAt: session.ExpiresAt, CompletedAt: session.CompletedAt, ClosedAt: closedAt,
	}
}

// Selection is the JSON a session stores of what its start priced: no
// foreign key, the completion re-validates it.
type Selection struct {
	AddOns  []SelectedAddon  `json:"addOns"`
	Voucher *SelectedVoucher `json:"voucher"`
	// TrialEndsAt is the end of the trial the start computed, kept so the
	// session reads it as it was priced.
	TrialEndsAt *time.Time `json:"trialEndsAt,omitempty"`
	// DueToday is what the start (or the reprice of a trial consumed meanwhile)
	// showed, lines included, so a reloaded page shows the same (E-26).
	DueToday *sessions.DueToday `json:"dueToday,omitempty"`
}

// SelectedAddon is an add-on of a selection.
type SelectedAddon struct {
	AddonID   uuid.UUID `json:"addonId"`
	AddonSlug string    `json:"addonSlug"`
	Quantity  int32     `json:"quantity"`
}

// SelectedVoucher is the voucher of a selection.
type SelectedVoucher struct {
	VoucherID uuid.UUID `json:"voucherId"`
	Code      string    `json:"code"`
}

// TransformSchema publishes the shapes' absent members as null (§13.15:
// member|null), the ones that reference another schema included.
func (CheckoutSessionStart) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, CheckoutSessionStart{})
}

func (CheckoutSession) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, CheckoutSession{})
}

func (CheckoutPayment) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullable.Pointers(s, CheckoutPayment{})
}

// Confirmation statuses.
const (
	ConfirmRequiresPaymentMethod = "requires_payment_method"
	ConfirmAwaitingPayment       = "awaiting_payment"
	ConfirmCompleted             = "completed"
)

// CheckoutConfirmation is what a confirm answers (§14.8).
type CheckoutConfirmation struct {
	Status         string          `json:"status" enum:"requires_payment_method,awaiting_payment,completed"`
	SetupURL       *string         `json:"setupUrl,omitempty" doc:"requires_payment_method only: the hosted page that saves the payment method"`
	SetupExpiresAt *time.Time      `json:"setupExpiresAt,omitempty" doc:"requires_payment_method only"`
	Session        CheckoutSession `json:"session"`
}
