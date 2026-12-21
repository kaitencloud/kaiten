// Package providers is how billing reaches the payment providers that issue
// its invoices: resolving the one an invoice or a subscription routes to,
// bounding each call, ensuring the provider's customer, describing an invoice
// to it, and mapping its failures to the API's answers.
//
// Calls never run inside a transaction: callers persist their intent, call,
// then persist the result in a transaction of their own.
package providers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/invoices"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/rating"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/telemetry"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// DefaultTimeout bounds a provider call when the configuration says nothing.
const DefaultTimeout = 30 * time.Second

// Connect resolves the provider an invoice or a subscription routes to.
// provider.ErrNotConnected when the organization has not connected it.
func Connect(ctx context.Context, registry provider.Registry, organizationID uuid.UUID, kind db.BillingProviderKind) (*provider.Connection, error) {
	if registry == nil {
		return nil, provider.ErrNotConnected
	}
	return registry.Resolve(ctx, organizationID, provider.Kind(kind))
}

// ConnectNew is Connect for something new on the provider -- a subscription,
// or a switch to it -- which also needs the organization's plan to include
// it (§12.3 rule 1, V31-51): a provider no longer granted answers
// provider.ErrNotEntitled. Invoices already issued go through Connect, and
// run to their end.
func ConnectNew(ctx context.Context, registry provider.Registry, organizationID uuid.UUID, kind db.BillingProviderKind) (*provider.Connection, error) {
	if registry == nil {
		return nil, provider.ErrNotConnected
	}
	availability, err := registry.Availability(ctx, organizationID, provider.Kind(kind))
	if err != nil {
		return nil, err
	}
	if !availability.Available && availability.Reason == provider.UnavailableNotEntitled {
		return nil, provider.ErrNotEntitled
	}
	return registry.Resolve(ctx, organizationID, provider.Kind(kind))
}

// Bound is ctx limited to one provider call.
func Bound(ctx context.Context, timeout time.Duration) (context.Context, context.CancelFunc) {
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	return context.WithTimeout(ctx, timeout)
}

// APIError is a provider failure as a synchronous use case answers it.
func APIError(operation string, err error) error {
	switch {
	case provider.IsConnectionLost(err):
		return kaitenerrors.UnprocessableEntityWithErrors(operation+".ProviderNotConnected",
			"the organization's connection to the payment provider was lost: connect it again",
			&kaitenerrors.ErrorDetail{Message: "why the provider is not connected", Location: "provider", Value: map[string]string{"reason": provider.ReasonConnectionLost}})
	case errors.Is(err, provider.ErrNotConnected):
		return kaitenerrors.UnprocessableEntity(operation+".ProviderNotConnected", "the payment provider is not connected for this organization")
	case errors.Is(err, provider.ErrNotEntitled):
		return kaitenerrors.UnprocessableEntityWithErrors(operation+".ProviderNotConnected",
			"the organization's plan does not include this payment provider any more: nothing new starts on it",
			&kaitenerrors.ErrorDetail{Message: "why the provider is not available", Location: "provider", Value: map[string]string{"reason": provider.UnavailableNotEntitled}})
	case errors.Is(err, provider.ErrUnsupported):
		return kaitenerrors.UnprocessableEntity(operation+".CapabilityUnsupported", "the payment provider does not support this operation")
	}
	var providerErr *provider.Error
	if !errors.As(err, &providerErr) {
		return unavailable(operation)
	}
	switch providerErr.Class {
	case provider.ClassNotConnected:
		return kaitenerrors.UnprocessableEntity(operation+".ProviderNotConnected",
			"the payment provider refused the organization's credentials: "+providerErr.Message)
	case provider.ClassRejected:
		return kaitenerrors.UnprocessableEntityWithErrors(operation+".ProviderRejected", "the payment provider refused the request: "+providerErr.Message,
			&kaitenerrors.ErrorDetail{Message: "provider error", Location: "provider", Value: map[string]string{
				"providerCode": providerErr.Code, "providerParam": providerErr.Param, "providerRequestId": providerErr.RequestID,
			}})
	case provider.ClassCustomerMissing:
		return kaitenerrors.Conflict(operation+".ProviderCustomerMissing",
			"the payment provider's customer is gone while invoices of it are open there")
	case provider.ClassParametersChanged:
		return kaitenerrors.Internal(operation+".ProviderConflict", "the payment provider refused a repeated request whose parameters changed")
	default:
		return unavailable(operation)
	}
}

// UnavailableRetryAfter is how long a caller should wait after a provider
// could not be reached (§12.1: Retry-After: 30).
const UnavailableRetryAfter = 30 * time.Second

// unavailable is operation's answer when the provider could not be reached:
// nothing was written, so the call is safe to repeat.
func unavailable(operation string) error {
	return kaitenerrors.Unavailable(operation+".ProviderUnavailable", "the payment provider could not be reached; retry in a moment").
		WithRetryAfter(UnavailableRetryAfter)
}

// Customer is what billing tells a provider about a customer.
type Customer struct {
	ID   uuid.UUID
	Name string
	// Email is the customer's billing e-mail, nil when it has none.
	Email *string
}

// EnsureCustomer makes sure the provider knows the customer, and records its
// id in customer_billing. Idempotent: the provider's customer is created
// once, and only its e-mail is updated afterwards, when there is one.
func EnsureCustomer(ctx context.Context, q *db.Queries, conn *provider.Connection, organizationID uuid.UUID, customer Customer, timeout time.Duration, now time.Time) (string, error) {
	kind := db.BillingProviderKind(conn.Adapter.Kind())
	existing, err := q.GetCustomerBilling(ctx, db.GetCustomerBillingParams{
		OrganizationID: organizationID, CustomerID: customer.ID, ProviderKind: kind,
	})
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	email := ""
	if customer.Email != nil {
		email = *customer.Email
	}
	ensure := func(externalID, recreateOf string) (provider.CustomerRecord, error) {
		callCtx, cancel := Bound(ctx, timeout)
		defer cancel()
		return conn.Adapter.EnsureCustomer(callCtx, conn.Ref, provider.Customer{
			CustomerID: customer.ID, ExternalID: externalID, Name: customer.Name, Email: email,
			Metadata:   map[string]string{"kaiten_customer_id": customer.ID.String(), "kaiten_organization_id": organizationID.String()},
			RecreateOf: recreateOf,
		})
	}
	record, err := ensure(existing.ExternalCustomerID, "")
	// Deleted in the provider: re-created, unless an invoice still references
	// the old customer there (§12.1 rule 6), which stays ClassCustomerMissing.
	if provider.ClassOf(err) == provider.ClassCustomerMissing && existing.ExternalCustomerID != "" {
		open, countErr := q.CountOpenProviderInvoicesOfCustomer(ctx, db.CountOpenProviderInvoicesOfCustomerParams{
			OrganizationID: organizationID, ProviderKind: kind, ExternalCustomerID: existing.ExternalCustomerID,
		})
		if countErr != nil {
			return "", countErr
		}
		if open == 0 {
			if record, err = ensure("", existing.ExternalCustomerID); err == nil {
				telemetry.CustomerRecreated(ctx, string(kind))
			}
		}
	}
	if err != nil {
		return "", err
	}
	var webURL *string
	if record.WebURL != "" {
		webURL = &record.WebURL
	}
	if err := q.UpsertCustomerBilling(ctx, db.UpsertCustomerBillingParams{
		CustomerID: customer.ID, OrganizationID: organizationID, ProviderKind: kind,
		ExternalCustomerID: record.ExternalID, WebUrl: webURL, Now: invoices.Timestamp(now),
	}); err != nil {
		return "", err
	}
	return record.ExternalID, nil
}

// Normalize describes a stored invoice to its provider, with the lines it
// holds; daysUntilDue applies to SEND_INVOICE. DISCOUNT lines are not lines
// there: each of their allocations is a provider discount
// (Discounts), borne by its target line (NormalizedLine.Discounts, with the
// provider's id once recorded on the DISCOUNT line), so that no line is ever
// negative (CR-001).
func Normalize(row db.InstanceInvoice, externalCustomerID string, daysUntilDue *int32) (provider.NormalizedInvoice, []rating.InvoiceLine, error) {
	var lines []rating.InvoiceLine
	if err := json.Unmarshal(row.Lines, &lines); err != nil {
		return provider.NormalizedInvoice{}, nil, fmt.Errorf("decode lines of invoice %s: %w", row.ID, err)
	}
	normalized := provider.NormalizedInvoice{
		KaitenInvoiceID: row.ID, ExternalCustomerID: externalCustomerID, Kind: string(row.Kind),
		BoundaryAt: row.BoundaryAt.Time.UTC(), Currency: row.Currency, CollectionMethod: string(row.CollectionMethod),
		DaysUntilDue: nil, Lines: make([]provider.NormalizedLine, 0, len(lines)), Discounts: nil, TotalMinor: row.TotalMinor,
		Metadata: map[string]string{
			"kaiten_invoice_id": row.ID.String(), "kaiten_organization_id": row.OrganizationID.String(),
			"kaiten_instance_billing_id": row.InstanceBillingID.String(), "kind": string(row.Kind),
			"boundary_at": row.BoundaryAt.Time.UTC().Format(time.RFC3339),
		},
	}
	if row.CollectionMethod == db.CollectionMethodSENDINVOICE {
		normalized.DaysUntilDue = daysUntilDue
	}
	borne := map[int][]provider.LineDiscount{}
	for _, line := range lines {
		if line.ID == nil {
			return provider.NormalizedInvoice{}, nil, fmt.Errorf("line %d of invoice %s has no id", line.Seq, row.ID)
		}
		if line.Type != rating.LineDiscount || line.Discount == nil {
			continue
		}
		var voucher uuid.UUID
		if line.VoucherID != nil {
			voucher = *line.VoucherID
		}
		for i, a := range line.Discount.Allocations {
			normalized.Discounts = append(normalized.Discounts, provider.NormalizedDiscount{
				LineID: *line.ID, Seq: line.Seq, TargetSeq: a.TargetSeq, AmountMinor: a.Amount, Label: line.Label, VoucherID: voucher,
			})
			external := ""
			if line.Provider != nil && i < len(line.Provider.CouponIDs) {
				external = line.Provider.CouponIDs[i]
			}
			borne[a.TargetSeq] = append(borne[a.TargetSeq], provider.LineDiscount{Seq: line.Seq, ExternalID: external, AmountMinor: a.Amount})
		}
	}
	for _, line := range lines {
		if line.Type == rating.LineDiscount {
			continue
		}
		normalized.Lines = append(normalized.Lines, provider.NormalizedLine{
			LineID: *line.ID, Seq: line.Seq, AmountMinor: line.Amount, Description: line.Label + " — " + line.Description,
			ServiceFrom: line.ServiceFrom, ServiceTo: line.ServiceTo, Discounts: borne[line.Seq], Recreation: 0,
		})
	}
	return normalized, lines, nil
}

// UnallocatedDiscount is a DISCOUNT line composed before allocations
// existed: it cannot reach a provider without being negative, so the push
// refuses it, and a void and recompose gives it its allocations.
func UnallocatedDiscount(lines []rating.InvoiceLine) error {
	for _, line := range lines {
		if line.Type == rating.LineDiscount && line.Amount != 0 && (line.Discount == nil || len(line.Discount.Allocations) == 0) {
			return &provider.Error{
				Class: provider.ClassRejected, Code: "discount_unallocated", Param: "", RequestID: "",
				Message: fmt.Sprintf("DISCOUNT line %d has no allocations; void and recompose the invoice", line.Seq),
			}
		}
	}
	return nil
}

// RequirePaymentMethod refuses automatic collection for a customer without
// an ACTIVE payment method in the provider: nothing could be charged
// (<operation>.PaymentMethodRequired).
func RequirePaymentMethod(ctx context.Context, q *db.Queries, organizationID, customerID uuid.UUID, kind db.BillingProviderKind, operation string) error {
	row, err := q.GetCustomerBilling(ctx, db.GetCustomerBillingParams{OrganizationID: organizationID, CustomerID: customerID, ProviderKind: kind})
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if err == nil && row.PaymentMethodStatus == db.PaymentMethodStatusACTIVE {
		return nil
	}
	return kaitenerrors.UnprocessableEntity(operation+".PaymentMethodRequired",
		"the customer has no usable payment method to charge: save one through a payment-method session first")
}

// IsNotFound reports a provider failure saying the object asked for does not
// exist (an unknown session, a deleted draft).
func IsNotFound(err error) bool {
	var providerErr *provider.Error
	return errors.As(err, &providerErr) && providerErr.Class == provider.ClassNotFound
}
