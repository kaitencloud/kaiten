// Package provider is the boundary between billing and the payment providers
// that issue and collect its invoices.
//
// Kaiten composes every invoice; a provider presents it, collects it and
// reports back. Billing talks to providers only through Adapter, with
// normalized types, and branches on Capabilities, never on a provider's kind,
// so a new provider is a new Adapter and nothing else. Each invoice records
// the provider that issued it, and every later operation on it (push, void,
// sync, reconciliation) routes there, whichever provider its subscription
// uses now.
//
// Rules every adapter keeps:
//   - Every mutating call is idempotent: jobs retry it. The idempotency key of
//     a push step derives from the Kaiten invoice id and the step.
//   - No call is made inside a database transaction. Billing persists its
//     intent, calls, then persists the result in a separate transaction.
//   - Failures are returned as *Error with a Class, so billing maps them to
//     the same answers whatever the provider.
package provider

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// Kind names a provider, as invoices and subscriptions record it.
type Kind string

const (
	// KindNoop is no provider: the organization collects its invoices itself,
	// through the handoff queue.
	KindNoop Kind = "NOOP"
	// KindStripe is the Stripe connector.
	KindStripe Kind = "STRIPE"
)

// Capabilities are what a provider can do. Billing gates on them, never on
// Kind.
type Capabilities struct {
	// PushesInvoices: invoices are created, finalized and collected by the
	// provider. Without it, invoices are issued MANUAL and handed off.
	PushesInvoices bool
	// EventFeed: ListInvoiceEvents answers; sync reads changes from it.
	EventFeed bool
	// ChargeAutomatically: the provider charges a saved payment method.
	ChargeAutomatically bool
	// PaymentMethodCapture: hosted setup sessions.
	PaymentMethodCapture bool
	// BillingPortal: hosted customer portal sessions.
	BillingPortal bool
	// Currencies the provider accepts; empty accepts any.
	Currencies []string
	// RefusedCurrencies the provider cannot collect, whatever Currencies says.
	RefusedCurrencies []string
	// MaxInvoiceItems is the most items one invoice takes there, one per
	// non-DISCOUNT line; 0 is no limit (§8.7, V31-61).
	MaxInvoiceItems int
	// OAuth is the modes in which this deployment offers to connect the
	// provider through OAuth (CR-003); none on Community.
	OAuth OAuthModes
}

// OAuthModes are the provider modes an OAuth connection is offered in.
type OAuthModes struct {
	Live bool
	Test bool
}

// AcceptsCurrency reports whether the provider accepts a currency.
func (c Capabilities) AcceptsCurrency(currency string) bool {
	for _, refused := range c.RefusedCurrencies {
		if refused == currency {
			return false
		}
	}
	if len(c.Currencies) == 0 {
		return true
	}
	for _, accepted := range c.Currencies {
		if accepted == currency {
			return true
		}
	}
	return false
}

// Ref is what an adapter needs to act for one organization: its id and its
// provider settings, resolved by the registry. Settings are never logged.
type Ref struct {
	OrganizationID uuid.UUID
	Settings       any
}

// Connection is a provider resolved for an organization.
type Connection struct {
	Adapter Adapter
	Ref     Ref
	// AutoFinalize: a pushed draft is finalized at once. Without it, the
	// draft waits in the provider for a human (review mode).
	AutoFinalize bool
	// InclusiveTax: the provider's tax is included in Kaiten's amounts, so
	// reconciliation compares its subtotal rather than its total excluding
	// tax.
	InclusiveTax bool
	// Livemode: the connection reaches the provider's live account rather
	// than a test one.
	Livemode bool
	// ConnectionKind is how the connection was made, for a provider that
	// knows more than one way (ConnectionKey, ConnectionOAuth); empty
	// otherwise.
	ConnectionKind string
}

// Adapter is the surface every provider implements. Push is split in steps
// so that billing persists each step's provider id before the next call, and
// a retry resumes where the last attempt stopped: never a second provider
// invoice, never a second item for a line.
type Adapter interface {
	Kind() Kind
	Capabilities() Capabilities

	// EnsureCustomer creates the provider's customer, or updates the one
	// external names (its e-mail), and returns it.
	EnsureCustomer(ctx context.Context, ref Ref, customer Customer) (CustomerRecord, error)

	// FindInvoice finds the provider invoice created for a Kaiten invoice by
	// an earlier attempt whose answer was lost; nil when there is none.
	FindInvoice(ctx context.Context, ref Ref, externalCustomerID string, kaitenInvoiceID uuid.UUID) (*Invoice, error)
	// CreateDraft creates the provider's draft for an invoice.
	CreateDraft(ctx context.Context, ref Ref, invoice NormalizedInvoice) (Invoice, error)
	// AddDiscount creates the provider's discount for one allocation of a
	// DISCOUNT line, before the line that bears it is added, and returns its
	// id. It is idempotent on (invoice, discount line, target) beyond any key
	// horizon: one already there with the same amount is adopted; one with
	// another amount is an *Error of ClassRejected, code coupon_conflict.
	AddDiscount(ctx context.Context, ref Ref, externalInvoiceID string, invoice NormalizedInvoice, discount NormalizedDiscount) (string, error)
	// AddLine adds one line to a draft, bearing its discounts, and returns
	// the provider's line id. A line is never negative.
	AddLine(ctx context.Context, ref Ref, externalInvoiceID string, invoice NormalizedInvoice, line NormalizedLine) (string, error)
	// DeleteLine removes a line from a draft; one already gone is a success.
	DeleteLine(ctx context.Context, ref Ref, externalInvoiceID, externalLineID string) error
	// DeleteDiscount removes a discount the push created, once the invoice
	// that bears it is finalized or removed; one already gone is a success.
	// Never called while the invoice is a draft.
	DeleteDiscount(ctx context.Context, ref Ref, externalDiscountID string) error
	// Finalize issues a draft.
	Finalize(ctx context.Context, ref Ref, externalInvoiceID string, invoice NormalizedInvoice) (Invoice, error)
	// GetInvoice reads an invoice by id, with its lines. A deleted draft
	// answers an *Error of ClassNotFound.
	GetInvoice(ctx context.Context, ref Ref, externalInvoiceID string) (Invoice, error)
	// VoidInvoice voids an issued invoice, or deletes a draft. An invoice
	// already void or deleted is a success.
	VoidInvoice(ctx context.Context, ref Ref, externalInvoiceID string) error
	// ListInvoiceEvents reads the change feed from cursor (empty: from since),
	// oldest first, and returns the cursor to resume from.
	ListInvoiceEvents(ctx context.Context, ref Ref, cursor string, since time.Time) ([]Event, string, error)

	// Pay charges an issued invoice to the customer's saved payment method,
	// off-session (ChargeAutomatically). A declined or unauthenticated charge
	// is an outcome, not an error; an error means the outcome is unknown, and
	// the same call is retried.
	Pay(ctx context.Context, ref Ref, externalInvoiceID string, invoice NormalizedInvoice) (PaymentOutcome, error)

	// CreateSetupSession, GetSetupSession, CreateBillingPortalSession,
	// DetachPaymentMethod and the default payment method serve automatic
	// collection; a provider without the capability answers ErrUnsupported.
	CreateSetupSession(ctx context.Context, ref Ref, session SetupSession) (SetupSessionLink, error)
	GetSetupSession(ctx context.Context, ref Ref, sessionID string) (SetupSessionResult, error)
	CreateBillingPortalSession(ctx context.Context, ref Ref, externalCustomerID, returnURL string) (string, error)
	DetachPaymentMethod(ctx context.Context, ref Ref, externalPaymentMethodID string) error
	// DefaultPaymentMethod is the payment method the provider charges the
	// customer with; nil when there is none.
	DefaultPaymentMethod(ctx context.Context, ref Ref, externalCustomerID string) (*PaymentMethod, error)
	// SetDefaultPaymentMethod makes a payment method attached to the
	// customer the one charged, and returns it.
	SetDefaultPaymentMethod(ctx context.Context, ref Ref, externalCustomerID, externalPaymentMethodID string) (PaymentMethod, error)
	// StampCustomer writes Kaiten's ids on a provider customer Kaiten did not
	// create: the one an anonymous checkout's setup made (§12.9 step 3.4).
	StampCustomer(ctx context.Context, ref Ref, externalCustomerID string, metadata map[string]string, idempotencyKey string) error
}

// PaymentMethod is a saved payment method as Kaiten shows it: labels only,
// never card data.
type PaymentMethod struct {
	ExternalID string
	Brand      string
	Last4      string
	ExpMonth   int
	ExpYear    int
}

// PaymentStatus is the outcome of an automatic charge.
type PaymentStatus string

const (
	// PaymentPaid: the invoice is settled.
	PaymentPaid PaymentStatus = "paid"
	// PaymentFailed: the charge was declined, or there was nothing to charge.
	PaymentFailed PaymentStatus = "failed"
	// PaymentProcessing: the charge was accepted with no outcome yet (a bank
	// debit, say); the provider settles or refuses it later.
	PaymentProcessing PaymentStatus = "processing"
	// PaymentRequiresAction: the customer must authenticate (3-D Secure)
	// on the provider's hosted page.
	PaymentRequiresAction PaymentStatus = "requires_action"
)

// Codes of a failed charge billing treats on their own.
const (
	PaymentCodeAuthenticationRequired = "authentication_required"
	// PaymentState* are what an invoice's last attempt is, read from the
	// provider's own record of it (Stripe: invoice.payments, V31-24 (c)).
	PaymentStateRequiresAction = "requires_action"
	PaymentStateProcessing     = "processing"
	PaymentStateFailed         = "failed"
	PaymentCodeExpiredCard     = "expired_card"
	PaymentCodeNoPaymentMethod = "no_payment_method"
)

// PaymentOutcome is what an automatic charge did.
type PaymentOutcome struct {
	Status PaymentStatus
	// Code is the provider's failure or decline code; empty when paid.
	Code string
	// Invoice is the invoice after the charge.
	Invoice Invoice
}

// Customer is a Kaiten customer as a provider is told about it.
type Customer struct {
	CustomerID uuid.UUID
	// ExternalID is the provider's id, when Kaiten has one already.
	ExternalID string
	Name       string
	Email      string
	Metadata   map[string]string
	// RecreateOf is the provider id of a customer that was deleted in the
	// provider. Set, the adapter creates a new customer, under an idempotency
	// key of its own so that it is not answered with the deleted one.
	RecreateOf string
}

// CustomerRecord is the provider's customer.
type CustomerRecord struct {
	ExternalID string
	WebURL     string
}

// NormalizedInvoice is a Kaiten invoice as a provider receives it. Every
// member derives from the frozen invoice row, so a retry sends the same.
type NormalizedInvoice struct {
	KaitenInvoiceID    uuid.UUID
	ExternalCustomerID string
	Kind               string
	BoundaryAt         time.Time
	Currency           string
	CollectionMethod   string
	// DaysUntilDue applies to SEND_INVOICE.
	DaysUntilDue *int32
	// Lines are the lines a provider holds: every line but the DISCOUNT
	// ones, which reach it as Discounts borne by their targets (CR-001).
	Lines []NormalizedLine
	// Discounts are the DISCOUNT lines' allocations, by DISCOUNT seq then
	// target seq.
	Discounts  []NormalizedDiscount
	TotalMinor int64
	Metadata   map[string]string
}

// NormalizedLine is one invoice line other than a discount: never negative.
type NormalizedLine struct {
	LineID      uuid.UUID
	Seq         int
	AmountMinor int64
	Description string
	ServiceFrom time.Time
	ServiceTo   time.Time
	// Discounts are the provider discounts the line bears, by DISCOUNT seq.
	Discounts []LineDiscount
	// Recreation counts the times the line was removed from the draft and
	// added again (its discounts were not the expected ones); its create
	// call gets a key of its own.
	Recreation int
}

// NormalizedDiscount is one allocation of a DISCOUNT line: the part of it
// one target line bears.
type NormalizedDiscount struct {
	// LineID and Seq are the DISCOUNT line's.
	LineID      uuid.UUID
	Seq         int
	TargetSeq   int
	AmountMinor int64
	// Label is the DISCOUNT line's label, shown by the provider.
	Label     string
	VoucherID uuid.UUID
	// Recreation is the line's (NormalizedLine.Recreation) when the discount
	// is given again to a line added again: a provider may count the removed
	// line's redemption of the first one (Stripe does).
	Recreation int
}

// LineDiscount is a provider discount on a line.
type LineDiscount struct {
	// Seq is the DISCOUNT line it comes from.
	Seq         int
	ExternalID  string
	AmountMinor int64
}

// Status is a provider invoice's status, as Kaiten mirrors it.
type Status string

const (
	StatusDraft         Status = "draft"
	StatusOpen          Status = "open"
	StatusPaid          Status = "paid"
	StatusUncollectible Status = "uncollectible"
	StatusVoid          Status = "void"
)

// Invoice is a provider invoice as read back.
type Invoice struct {
	ExternalID         string
	ExternalCustomerID string
	KaitenInvoiceID    uuid.UUID
	Status             Status
	Number             string
	HostedURL          string
	PDFURL             string
	FinalizedAt        *time.Time
	// DueAt is the provider's due date, once it has one (§12.4 rule 4).
	DueAt           *time.Time
	PaidAt          *time.Time
	UncollectibleAt *time.Time
	VoidedAt        *time.Time
	// AttemptCount counts the provider's collection attempts;
	// LastPaymentError is the latest one's failure code, and PaymentState
	// what that attempt is now (§12.5, §12.6): PaymentStateRequiresAction (a
	// 3-D Secure confirmation, LastPaymentError authentication_required),
	// PaymentStateProcessing (no outcome yet), PaymentStateFailed, or ""
	// before any attempt and once paid.
	AttemptCount     int
	LastPaymentError string
	PaymentState     string
	// TotalExcludingTax (after discounts, before tax), Subtotal (before
	// discounts) and TotalDiscount are compared by reconciliation.
	TotalExcludingTax int64
	Subtotal          int64
	TotalDiscount     int64
	Currency          string
	Lines             []Line
}

// Line is a provider invoice line.
type Line struct {
	ExternalLineID string
	// KaitenLineID is the Kaiten line it was created for; uuid.Nil for a
	// line added in the provider.
	KaitenLineID uuid.UUID
	// AmountMinor is the line's gross amount, before its discounts.
	AmountMinor int64
	Currency    string
	// Discounts are the discounts applied to the line, Kaiten's and any
	// added in the provider, with the amount each took off it. Seq is 0.
	Discounts []LineDiscount
}

// Event is one change in the provider's feed. Events are a change feed only:
// billing reads the invoice (or the customer) by id and applies that state,
// so an event seen twice or out of order is harmless.
type Event struct {
	ID                string
	Type              string
	CreatedAt         time.Time
	ExternalInvoiceID string
	// ExternalCustomerID is set on a customer's event (its payment method
	// changed); ExternalSessionID on a completed setup session.
	ExternalCustomerID string
	ExternalSessionID  string
	// CheckoutSessionID and OrganizationID are the metadata an anonymous
	// checkout's completed setup session carries (§12.9, §12.6 rule 4).
	CheckoutSessionID string
	OrganizationID    string
}

// SetupSession asks for a hosted page saving a customer's payment method.
type SetupSession struct {
	ExternalCustomerID string
	Currency           string
	ReturnURL          string
	Metadata           map[string]string

	// The members below are the anonymous checkout's (§12.9); Tier 3 leaves
	// them empty. With CustomerCreation, ExternalCustomerID is empty and the
	// provider creates the customer, with CustomerEmail, when the page is
	// completed. ReturnURL is then used as it is, with no session id added.
	CustomerCreation bool
	CustomerEmail    string
	// ExpiresAt is when the page closes; zero is the provider's default.
	ExpiresAt      time.Time
	IdempotencyKey string
}

// SetupSessionLink is a hosted setup page.
type SetupSessionLink struct {
	URL       string
	SessionID string
	ExpiresAt time.Time
}

// SetupSessionResult is a setup session's outcome.
type SetupSessionResult struct {
	Complete bool
	// Expired is a page that closed without being completed; URL and
	// ExpiresAt are the page's while it is open.
	Expired                 bool
	URL                     string
	ExpiresAt               time.Time
	ExternalCustomerID      string
	ExternalPaymentMethodID string
	// Metadata is what the session was created with (Kaiten's customer id).
	Metadata map[string]string
}

// ErrUnsupported is what an adapter answers for a call outside its
// capabilities.
var ErrUnsupported = errors.New("the billing provider does not support this operation")

// ErrNotConnected is what the registry answers for a provider the
// organization has not connected.
var ErrNotConnected = errors.New("the billing provider is not connected for this organization")

// ErrConnectionLost is an OAUTH connection whose credential Kaiten lost (a
// refresh refused, a token it could not save, the authorization withdrawn): the
// organization must connect again (CR-003). It is a way of not being
// connected, so errors.Is(err, ErrNotConnected) holds for it.
var ErrConnectionLost = fmt.Errorf("%w: its connection was lost, and it must be connected again", ErrNotConnected)

// CodeConnectionLost is the code of the NOT_CONNECTED Error an adapter
// answers when it finds, during a call, that the connection is lost.
const CodeConnectionLost = "connection_lost"

// ReasonConnectionLost is why a provider is not connected, as a synchronous
// use case's ProviderNotConnected says it (beside UnavailableNotEntitled).
const ReasonConnectionLost = "CONNECTION_LOST"

// IsConnectionLost reports a connection found lost: by the registry before
// any call, or by the adapter during one.
func IsConnectionLost(err error) bool {
	if errors.Is(err, ErrConnectionLost) {
		return true
	}
	var providerErr *Error
	return errors.As(err, &providerErr) && providerErr.Class == ClassNotConnected && providerErr.Code == CodeConnectionLost
}

// ErrNotEntitled is a provider the organization's plan no longer includes:
// nothing new starts on it, while what it issued runs to its end (V31-51).
var ErrNotEntitled = errors.New("the organization's plan does not include the billing provider")
