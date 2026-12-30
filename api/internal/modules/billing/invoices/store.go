package invoices

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/kaitencloud/kaiten/api/internal/modules/billing/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/rating"
)

// Terms are how an invoice is collected, resolved when it is composed.
type Terms struct {
	CollectionMethod string
	DaysUntilDue     int32
}

// Hold is why a composed invoice is held instead of issued.
type Hold struct {
	Reason string
	Detail HoldDetail
}

// HoldProviderItemLimit is the hold of an invoice with more items than its
// provider takes (§8.7, V31-61).
const HoldProviderItemLimit = "PROVIDER_ITEM_LIMIT"

// ItemLimitHold holds a composition its provider would refuse: when the
// provider pushes invoices and caps their items, and the composition has
// more non-DISCOUNT lines -- one item each, DISCOUNT lines becoming coupons
// -- than the cap. It is checked after the journal's invariants, so it is
// the hold only when they pass; nil otherwise.
func ItemLimitHold(composition rating.Composition, providerKind string, pushes bool, limit int) *Hold {
	if !pushes || limit <= 0 {
		return nil
	}
	items := 0
	for _, line := range composition.Lines {
		if line.Type != rating.LineDiscount {
			items++
		}
	}
	if items <= limit {
		return nil
	}
	return &Hold{Reason: HoldProviderItemLimit, Detail: HoldDetail{
		Pairs: []HeldPair{}, ItemLimit: &ProviderLineLimit{ProviderKind: providerKind, Items: int32(min(items, math.MaxInt32)), Limit: int32(min(limit, math.MaxInt32))},
	}}
}

// Draft is an invoice as composed, before it is written.
type Draft struct {
	Subscription      db.InstanceBilling
	LicenseID         uuid.UUID
	LicenseSlug       string
	BillingEmail      *string
	Kind              rating.Kind
	BoundaryAt        time.Time
	Composition       rating.Composition
	Terms             Terms
	Hold              *Hold
	ReplacesInvoiceID *uuid.UUID
	// Pushes: the subscription's provider pushes invoices, so the invoice
	// waits in the push queue instead of being issued MANUAL.
	Pushes bool
	// MaxItems is the provider's item limit, 0 for none: a composition above
	// it is held PROVIDER_ITEM_LIMIT when nothing else holds it (V31-61).
	MaxItems int
	// PushLeasedUntil composes a pushed invoice already leased, to the request
	// that is about to push it inline (§12.4 rule 6): the queue leaves it alone
	// until then, and takes it over after if that request never does.
	PushLeasedUntil *time.Time
	Now             time.Time
}

// Insert writes a composed invoice, issued by the subscription's provider:
//   - held: a DRAFT, issued only once released or recomposed;
//   - nothing owed: PAID at issue, never handed off nor pushed;
//   - with a provider that pushes invoices: a DRAFT in the push queue, issued
//     when the provider finalizes it;
//   - otherwise (NOOP) MANUAL, due after the terms' days, and PENDING in the
//     handoff queue for the organization's accounting system.
//
// Its issuer is the route the provider takes, whichever of those it is.
// Every line gets the identifier it keeps for the invoice's life.
func Insert(ctx context.Context, q *db.Queries, d Draft) (db.InstanceInvoice, error) {
	lines := d.Composition.Lines
	if lines == nil {
		lines = []rating.InvoiceLine{}
	}
	from, to := d.BoundaryAt, d.BoundaryAt
	for i := range lines {
		id := uuid.New()
		lines[i].ID = &id
		if i == 0 || lines[i].ServiceFrom.Before(from) {
			from = lines[i].ServiceFrom
		}
		if i == 0 || lines[i].ServiceTo.After(to) {
			to = lines[i].ServiceTo
		}
	}
	encoded, err := json.Marshal(lines)
	if err != nil {
		return db.InstanceInvoice{}, fmt.Errorf("encode invoice lines: %w", err)
	}

	sub := d.Subscription
	if d.Hold == nil {
		d.Hold = ItemLimitHold(d.Composition, string(sub.ProviderKind), d.Pushes, d.MaxItems)
	}
	params := db.InsertInvoiceParams{
		OrganizationID:     sub.OrganizationID,
		InstanceBillingID:  sub.ID,
		CustomerID:         sub.CustomerID,
		InstanceSlug:       sub.InstanceSlug,
		InstanceName:       sub.InstanceName,
		CustomerSlug:       sub.CustomerSlug,
		CustomerName:       sub.CustomerName,
		LicenseID:          d.LicenseID,
		LicenseSlug:        d.LicenseSlug,
		BillingEmail:       d.BillingEmail,
		Kind:               db.InvoiceKind(d.Kind),
		BoundaryAt:         Timestamp(d.BoundaryAt),
		ServiceFrom:        Timestamp(from),
		ServiceTo:          Timestamp(to),
		Currency:           sub.Currency,
		SubtotalMinor:      d.Composition.Subtotal,
		DiscountTotalMinor: d.Composition.DiscountTotal,
		TotalMinor:         d.Composition.Total,
		Lines:              encoded,
		Status:             db.InvoiceStatusDRAFT,
		HoldReason:         nil,
		HoldDetail:         nil,
		HeldAt:             pgtype.Timestamp{},
		ProviderKind:       sub.ProviderKind,
		Issuer:             Issuer(d.Pushes),
		CollectionMethod:   db.CollectionMethod(d.Terms.CollectionMethod),
		IssuedAt:           pgtype.Timestamp{},
		DaysUntilDue:       nil,
		DueAt:              pgtype.Timestamp{},
		PaidAt:             pgtype.Timestamp{},
		ReplacesInvoiceID:  d.ReplacesInvoiceID,
		HandoffStatus:      db.HandoffStatusNOTREQUIRED,
		NextPushAt:         pgtype.Timestamp{},
		Now:                Timestamp(d.Now),
	}
	if d.Hold != nil {
		reason := db.InvoiceHoldReason(d.Hold.Reason)
		detail, err := json.Marshal(d.Hold.Detail)
		if err != nil {
			return db.InstanceInvoice{}, fmt.Errorf("encode hold detail: %w", err)
		}
		params.HoldReason, params.HoldDetail, params.HeldAt = &reason, detail, Timestamp(d.Now)
	} else {
		issued := issue(d.Composition.Total, d.Terms, d.Pushes, d.Now)
		params.Status, params.IssuedAt, params.DaysUntilDue = issued.status, issued.issuedAt, issued.daysUntilDue
		params.DueAt, params.PaidAt, params.HandoffStatus = issued.dueAt, issued.paidAt, issued.handoff
		params.NextPushAt = issued.nextPushAt
		if d.PushLeasedUntil != nil && params.Status == db.InvoiceStatusDRAFT {
			params.NextPushAt = Timestamp(*d.PushLeasedUntil)
		}
	}
	return q.InsertInvoice(ctx, params)
}

// Issuer is who issues an invoice of a provider: the provider itself when it
// pushes invoices, else a system of the organization's, through the handoff
// queue. It is written with the invoice's provider, by Insert and Rewrite,
// and an issued invoice keeps it. A provider that charges without pushing
// invoices hands them off too: the invoice is issued elsewhere and the
// provider only collects it.
func Issuer(pushes bool) db.InvoiceIssuer {
	if pushes {
		return db.InvoiceIssuerPROVIDER
	}
	return db.InvoiceIssuerHANDOFF
}

// issuance is how an invoice leaves composition, or its hold.
type issuance struct {
	status       db.InvoiceStatus
	issuedAt     pgtype.Timestamp
	daysUntilDue *int32
	dueAt        pgtype.Timestamp
	paidAt       pgtype.Timestamp
	handoff      db.HandoffStatus
	nextPushAt   pgtype.Timestamp
}

// issue is how an invoice leaves composition or its hold: PAID at issue when
// nothing is owed, never handed off nor pushed; a DRAFT due in the push queue
// now when its provider pushes invoices; otherwise MANUAL, due after the
// terms' days and PENDING in the handoff queue.
func issue(total int64, terms Terms, pushes bool, now time.Time) issuance {
	if total == 0 {
		zero := int32(0)
		return issuance{
			status: db.InvoiceStatusPAID, issuedAt: Timestamp(now), daysUntilDue: &zero,
			dueAt: Timestamp(now), paidAt: Timestamp(now), handoff: db.HandoffStatusNOTREQUIRED, nextPushAt: pgtype.Timestamp{},
		}
	}
	if pushes {
		return issuance{
			status: db.InvoiceStatusDRAFT, issuedAt: pgtype.Timestamp{}, daysUntilDue: nil, dueAt: pgtype.Timestamp{},
			paidAt: pgtype.Timestamp{}, handoff: db.HandoffStatusNOTREQUIRED, nextPushAt: Timestamp(now),
		}
	}
	days := terms.DaysUntilDue
	return issuance{
		status: db.InvoiceStatusMANUAL, issuedAt: Timestamp(now), daysUntilDue: &days,
		dueAt: Timestamp(now.AddDate(0, 0, int(days))), paidAt: pgtype.Timestamp{}, handoff: db.HandoffStatusPENDING,
		nextPushAt: pgtype.Timestamp{},
	}
}

// Release is how a held draft leaves its hold: by whom (nil for a later
// check of the close) and why.
type Release struct {
	By     *uuid.UUID
	Reason string
}

// Rewrite writes a held draft again: with lines recomposed when composition
// is given, else its own; still held when hold is given, else released and
// issued.
//
// provider is the subscription's current provider a recompose re-resolves
// (§8.8: provider, collection method and terms are the subscription's
// current ones, in place too), with terms' collection method; nil keeps the
// invoice's, as a release issues it as composed. pushes is whether the
// provider the invoice ends with pushes invoices: it decides the issuer
// again, held or released.
func Rewrite(ctx context.Context, q *db.Queries, row db.InstanceInvoice, composition *rating.Composition,
	hold *Hold, release Release, terms Terms, pushes bool, now time.Time, provider *db.BillingProviderKind,
) (db.InstanceInvoice, error) {
	params := db.RewriteInvoiceParams{
		ProviderKind: nil, Issuer: Issuer(pushes), CollectionMethod: nil,
		Lines: row.Lines, ServiceFrom: row.ServiceFrom, ServiceTo: row.ServiceTo,
		SubtotalMinor: row.SubtotalMinor, DiscountTotalMinor: row.DiscountTotalMinor, TotalMinor: row.TotalMinor,
		Status: db.InvoiceStatusDRAFT, HoldReason: row.HoldReason, HoldDetail: row.HoldDetail, HeldAt: row.HeldAt,
		HoldReleasedAt: row.HoldReleasedAt, HoldReleasedByID: row.HoldReleasedByID, HoldReleaseReason: row.HoldReleaseReason,
		IssuedAt: pgtype.Timestamp{}, DaysUntilDue: nil, DueAt: pgtype.Timestamp{}, PaidAt: pgtype.Timestamp{},
		HandoffStatus: db.HandoffStatusNOTREQUIRED, NextPushAt: pgtype.Timestamp{}, Now: Timestamp(now), ID: row.ID,
	}
	total := row.TotalMinor
	if composition != nil {
		lines := composition.Lines
		if lines == nil {
			lines = []rating.InvoiceLine{}
		}
		from, to := row.BoundaryAt.Time.UTC(), row.BoundaryAt.Time.UTC()
		for i := range lines {
			if lines[i].ID == nil {
				id := uuid.New()
				lines[i].ID = &id
			}
			if i == 0 || lines[i].ServiceFrom.Before(from) {
				from = lines[i].ServiceFrom
			}
			if i == 0 || lines[i].ServiceTo.After(to) {
				to = lines[i].ServiceTo
			}
		}
		encoded, err := json.Marshal(lines)
		if err != nil {
			return db.InstanceInvoice{}, fmt.Errorf("encode invoice lines: %w", err)
		}
		params.Lines, params.ServiceFrom, params.ServiceTo = encoded, Timestamp(from), Timestamp(to)
		params.SubtotalMinor, params.DiscountTotalMinor, params.TotalMinor = composition.Subtotal, composition.DiscountTotal, composition.Total
		total = composition.Total
	}
	if provider != nil {
		method := db.CollectionMethod(terms.CollectionMethod)
		params.ProviderKind, params.CollectionMethod = provider, &method
	}
	if hold != nil {
		reason := db.InvoiceHoldReason(hold.Reason)
		detail, err := json.Marshal(hold.Detail)
		if err != nil {
			return db.InstanceInvoice{}, fmt.Errorf("encode hold detail: %w", err)
		}
		params.HoldReason, params.HoldDetail = &reason, detail
		if !params.HeldAt.Valid {
			params.HeldAt = Timestamp(now)
		}
		return q.RewriteInvoice(ctx, params)
	}
	reason := release.Reason
	params.HoldReason, params.HoldDetail, params.HeldAt = nil, nil, pgtype.Timestamp{}
	params.HoldReleasedAt, params.HoldReleasedByID, params.HoldReleaseReason = Timestamp(now), release.By, &reason
	issued := issue(total, terms, pushes, now)
	params.Status, params.IssuedAt, params.DaysUntilDue = issued.status, issued.issuedAt, issued.daysUntilDue
	params.DueAt, params.PaidAt, params.HandoffStatus = issued.dueAt, issued.paidAt, issued.handoff
	params.NextPushAt = issued.nextPushAt
	return q.RewriteInvoice(ctx, params)
}

// FromRow is an invoice row as the API returns it.
func FromRow(row db.InstanceInvoice) (Invoice, error) {
	var lines []rating.InvoiceLine
	if err := json.Unmarshal(row.Lines, &lines); err != nil {
		return Invoice{}, fmt.Errorf("decode lines of invoice %s: %w", row.ID, err)
	}
	if lines == nil {
		lines = []rating.InvoiceLine{}
	}
	invoice := Invoice{
		InvoiceSummary: Summary(row),
		LicenseID:      row.LicenseID,
		Lines:          lines,
		BillingEmail:   row.BillingEmail,
		HoldDetail:     nil,
		Hold:           nil,
		Handoff: InvoiceHandoff{
			Status:            string(row.HandoffStatus),
			LeaseID:           row.HandoffLeaseID,
			LeasedUntil:       TimePtr(row.HandoffLeasedUntil),
			ClaimCount:        row.HandoffClaimCount,
			AcknowledgedAt:    TimePtr(row.HandoffAcknowledgedAt),
			ExternalReference: row.ExternalReference,
		},
		UncollectibleAt:     TimePtr(row.UncollectibleAt),
		VoidedAt:            TimePtr(row.VoidedAt),
		VoidReason:          row.VoidReason,
		ReplacesInvoiceID:   row.ReplacesInvoiceID,
		ReplacedByInvoiceID: nil,
		Provider:            nil,
	}
	if row.ProviderKind != db.BillingProviderKindNOOP {
		record, err := providerRecord(row)
		if err != nil {
			return Invoice{}, err
		}
		invoice.Provider = record
	}
	if len(row.HoldDetail) > 0 {
		var detail HoldDetail
		if err := json.Unmarshal(row.HoldDetail, &detail); err != nil {
			return Invoice{}, fmt.Errorf("decode hold detail of invoice %s: %w", row.ID, err)
		}
		invoice.HoldDetail = &detail
	}
	if row.HeldAt.Valid || row.HoldReleasedAt.Valid {
		invoice.Hold = &HoldRecord{
			HeldAt:        TimePtr(row.HeldAt),
			ReleasedAt:    TimePtr(row.HoldReleasedAt),
			ReleasedBy:    row.HoldReleasedByID,
			ReleaseReason: row.HoldReleaseReason,
		}
	}
	return invoice, nil
}

// Summary is an invoice row without its lines.
func Summary(row db.InstanceInvoice) InvoiceSummary {
	var holdReason *string
	if row.HoldReason != nil {
		reason := string(*row.HoldReason)
		holdReason = &reason
	}
	return InvoiceSummary{
		ID:               row.ID,
		Kind:             string(row.Kind),
		BoundaryAt:       row.BoundaryAt.Time.UTC(),
		ServiceFrom:      row.ServiceFrom.Time.UTC(),
		ServiceTo:        row.ServiceTo.Time.UTC(),
		Status:           string(row.Status),
		HoldReason:       holdReason,
		ProviderKind:     string(row.ProviderKind),
		CollectionMethod: string(row.CollectionMethod),
		Currency:         row.Currency,
		Subtotal:         row.SubtotalMinor,
		DiscountTotal:    row.DiscountTotalMinor,
		Total:            row.TotalMinor,
		IssuedAt:         TimePtr(row.IssuedAt),
		DaysUntilDue:     row.DaysUntilDue,
		DueAt:            TimePtr(row.DueAt),
		PaidAt:           TimePtr(row.PaidAt),
		CustomerSlug:     row.CustomerSlug,
		CustomerName:     row.CustomerName,
		InstanceSlug:     row.InstanceSlug,
		InstanceName:     row.InstanceName,
		LicenseSlug:      row.LicenseSlug,
		HandoffStatus:    string(row.HandoffStatus),
		CreatedAt:        row.CreatedAt.Time.UTC(),
		UpdatedAt:        row.UpdatedAt.Time.UTC(),
	}
}

// IsOverdue reports whether an invoice is overdue at now: issued and unpaid,
// past its due date under SEND_INVOICE; under CHARGE_AUTOMATICALLY, refused for
// another reason than a pending authentication, or still unpaid
// autoCollectionBefore. It is the ?overdue=true predicate of ListInvoices
// (queries/invoices.sql) and of §9.6 rule 1; the two must stay identical.
func IsOverdue(row db.InstanceInvoice, now, autoCollectionBefore time.Time) bool {
	switch row.Status {
	case db.InvoiceStatusPUSHED, db.InvoiceStatusMANUAL, db.InvoiceStatusPAYMENTFAILED:
	default:
		return false
	}
	if row.CollectionMethod == db.CollectionMethodCHARGEAUTOMATICALLY {
		refused := row.Status == db.InvoiceStatusPAYMENTFAILED &&
			(row.LastPaymentError == nil || *row.LastPaymentError != "authentication_required")
		return refused || (row.IssuedAt.Valid && row.IssuedAt.Time.Before(autoCollectionBefore))
	}
	return row.DueAt.Valid && row.DueAt.Time.Before(now)
}

// Timestamp is a time as the billing tables store it.
func Timestamp(t time.Time) pgtype.Timestamp {
	return pgtype.Timestamp{Time: t.UTC(), InfinityModifier: pgtype.Finite, Valid: true}
}

// TimePtr is a nullable stored time, in UTC.
func TimePtr(ts pgtype.Timestamp) *time.Time {
	if !ts.Valid {
		return nil
	}
	t := ts.Time.UTC()
	return &t
}

func providerRecord(row db.InstanceInvoice) (*ProviderRecord, error) {
	record := &ProviderRecord{
		ExternalCustomerID: row.ExternalCustomerID, ExternalInvoiceID: row.ExternalInvoiceID,
		InvoiceNumber: row.ProviderInvoiceNumber, Status: row.ProviderStatus, HostedInvoiceURL: row.HostedInvoiceUrl,
		InvoicePDFURL: row.InvoicePdfUrl, PushAttempts: row.PushAttempts, NextPushAt: TimePtr(row.NextPushAt),
		LastPushError: row.LastPushError, LastPaymentError: row.LastPaymentError,
		PushedAt: TimePtr(row.PushedAt), SyncedAt: TimePtr(row.SyncedAt),
		TotalExcludingTax: row.ProviderTotalExcludingTaxMinor, ReconciliationStatus: nil,
		ReconciledAt: TimePtr(row.ReconciledAt), ReconciliationDetails: nil,
	}
	if row.ReconciliationStatus != nil {
		status := string(*row.ReconciliationStatus)
		record.ReconciliationStatus = &status
	}
	if len(row.ReconciliationDetail) > 0 {
		var detail Reconciliation
		if err := json.Unmarshal(row.ReconciliationDetail, &detail); err != nil {
			return nil, fmt.Errorf("decode reconciliation of invoice %s: %w", row.ID, err)
		}
		record.ReconciliationDetails = &detail
	}
	return record, nil
}
