package getbillingcapabilities

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/gate"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/access"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"
)

// BillingCapabilities is what billing can do for the organization on this
// deployment, for a client to show only what works.
type BillingCapabilities struct {
	Enabled                     bool              `json:"enabled" doc:"Whether the billing routes answer for this organization"`
	DisabledReason              *string           `json:"disabledReason" enum:"DEPLOYMENT_DISABLED,NOT_ENTITLED" doc:"Why they do not: billing is off on this deployment, or the organization's plan does not include it"`
	Providers                   []BillingProvider `json:"providers" nullable:"false" doc:"Who can collect invoices"`
	PublicSurface               PublicSurface     `json:"publicSurface"`
	UsageHistoryRetentionMonths *int              `json:"usageHistoryRetentionMonths" doc:"How long usage reports are kept, in months; null when they are kept forever or it cannot be told"`
	UsageHistoryRetentionSource string            `json:"usageHistoryRetentionSource" enum:"KBK,ENV,UNKNOWN" doc:"Where the retention comes from: KBK, the organization's licence or an add-on; ENV, the deployment's KAITEN_USAGE_LEDGER_RETENTION_MONTHS; UNKNOWN, the licensing authority could not tell. A null usageHistoryRetentionMonths reads as kept forever with KBK or ENV, and as unknown with UNKNOWN (V31-11)."`
	UsageIdempotencyWindowDays  int               `json:"usageIdempotencyWindowDays" doc:"How long a usage report's transactionId is remembered, in days"`
	Features                    BillingFeatures   `json:"features" doc:"Which shipped billing capabilities this organization may use"`
	FeatureCheckUnavailable     []string          `json:"featureCheckUnavailable,omitempty" nullable:"false" doc:"Capabilities whose plan grant is temporarily unknown; their feature flag stays false, but clients can retry instead of treating it as a known denial"`
}

// BillingProvider is one way of collecting invoices.
type BillingProvider struct {
	Kind      string `json:"kind" enum:"NOOP,STRIPE"`
	Available bool   `json:"available" doc:"Whether the organization may connect it on this deployment"`
	// UnavailableReason says why it may not: its connector's entitlement is
	// not granted, or the deployment has no Vault to store its settings in.
	UnavailableReason *string              `json:"unavailableReason" enum:"NOT_ENTITLED,VAULT_NOT_CONFIGURED" doc:"Why it is not available; null when it is, and when the licensing authority cannot answer"`
	Connected         bool                 `json:"connected" doc:"Whether it is set up for the organization; NOOP always is"`
	Livemode          *bool                `json:"livemode" doc:"Whether the connection reaches the provider's live account rather than a test one; null when not connected, and for NOOP"`
	ConnectionKind    *string              `json:"connectionKind,omitempty" enum:"KEY,OAUTH" doc:"How the connection was made: a key the organization pasted, or an OAuth authorization the provider granted, where the deployment offers one. Absent when not connected, and for NOOP; OAUTH while connectionLost"`
	ConnectionLost    bool                 `json:"connectionLost,omitempty" doc:"True when the OAuth connection was lost (a refresh refused, the authorization withdrawn): connected is false, and the organization must connect again. Absent otherwise"`
	OAuth             *ProviderOAuth       `json:"oauth,omitempty" doc:"The modes in which this deployment offers to connect the provider through OAuth. Absent when it offers none, as on Community and self-hosted"`
	Capabilities      ProviderCapabilities `json:"capabilities"`
}

// ProviderOAuth is the modes an OAuth connection is offered in.
type ProviderOAuth struct {
	Live bool `json:"live"`
	Test bool `json:"test"`
}

// ProviderCapabilities is what a provider can do beyond issuing invoices.
type ProviderCapabilities struct {
	PaymentMethodCapture bool `json:"paymentMethodCapture"`
	BillingPortal        bool `json:"billingPortal"`
	AutomaticCollection  bool `json:"automaticCollection"`
}

// PublicSurface is the self-serve surface for the organization's own
// customers.
type PublicSurface struct {
	Enabled bool `json:"enabled" doc:"Whether publishable keys and customer sessions work for the organization: billing is on for it"`
}

// BillingFeatures are the shipped capabilities the organization's plan grants.
type BillingFeatures struct {
	Stripe              bool `json:"stripe"`
	Lifecycle           bool `json:"lifecycle" doc:"Cancellation, reactivation, plan changes and overdue tracking"`
	Trials              bool `json:"trials"`
	Addons              bool `json:"addons"`
	Vouchers            bool `json:"vouchers"`
	ChargeAutomatically bool `json:"chargeAutomatically"`
	PublicSurface       bool `json:"publicSurface"`
}

type UseCase struct {
	deps              access.Deps
	idempotencyWindow time.Duration
}

// providers lists the providers this deployment knows, NOOP first: whether
// the organization may connect each, and whether it has.
func (u *UseCase) providers(ctx context.Context, organizationID uuid.UUID) ([]BillingProvider, error) {
	out := []BillingProvider{}
	if u.deps.Providers == nil {
		return out, nil
	}
	for _, kind := range u.deps.Providers.Kinds() {
		capabilities, _ := u.deps.Providers.Capabilities(kind)
		availability, err := u.deps.Providers.Availability(ctx, organizationID, kind)
		if err != nil {
			// The capabilities answer even when the licensing authority does
			// not: the provider reads as unavailable, with no reason given.
			slog.WarnContext(ctx, "billing provider availability could not be read", "provider", kind, "error", err)
			availability = provider.Availability{Available: false, Reason: ""}
		}
		entry := BillingProvider{
			Kind: string(kind), Available: availability.Available, UnavailableReason: nil, Connected: false, Livemode: nil,
			ConnectionKind: nil, ConnectionLost: false, OAuth: nil,
			Capabilities: ProviderCapabilities{
				PaymentMethodCapture: capabilities.PaymentMethodCapture, BillingPortal: capabilities.BillingPortal,
				AutomaticCollection: capabilities.ChargeAutomatically,
			},
		}
		if availability.Reason != "" {
			reason := availability.Reason
			entry.UnavailableReason = &reason
		}
		if capabilities.OAuth.Live || capabilities.OAuth.Test {
			entry.OAuth = &ProviderOAuth{Live: capabilities.OAuth.Live, Test: capabilities.OAuth.Test}
		}
		conn, err := u.deps.Providers.Resolve(ctx, organizationID, kind)
		switch {
		case err == nil:
			entry.Connected = true
			if kind != provider.KindNoop {
				livemode := conn.Livemode
				entry.Livemode = &livemode
			}
			if conn.ConnectionKind != "" {
				connectionKind := conn.ConnectionKind
				entry.ConnectionKind = &connectionKind
			}
		case errors.Is(err, provider.ErrConnectionLost):
			// Only an OAUTH connection is ever lost.
			connectionKind := provider.ConnectionOAuth
			entry.ConnectionKind, entry.ConnectionLost = &connectionKind, true
		}
		out = append(out, entry)
	}
	return out, nil
}

func NewUseCase(deps access.Deps, idempotencyWindow time.Duration) *UseCase {
	return &UseCase{deps: deps, idempotencyWindow: idempotencyWindow}
}

// Execute answers whether billing is enabled, and what it can do, even when it
// is not.
func (u *UseCase) Execute(ctx context.Context) (*BillingCapabilities, error) {
	user, err := u.deps.UserProvider.GetUser(ctx)
	if err != nil {
		return nil, err
	}
	providers, err := u.providers(ctx, user.OrganizationID)
	if err != nil {
		return nil, err
	}
	out := &BillingCapabilities{
		Enabled:                     true,
		DisabledReason:              nil,
		Providers:                   providers,
		PublicSurface:               PublicSurface{Enabled: true},
		UsageHistoryRetentionMonths: nil,
		UsageHistoryRetentionSource: "UNKNOWN",
		UsageIdempotencyWindowDays:  int(u.idempotencyWindow / (24 * time.Hour)),
		Features: BillingFeatures{
			Stripe: true, Lifecycle: true, Trials: true,
			ChargeAutomatically: true, PublicSurface: true,
		},
	}
	if err := u.deps.Gate.Require(ctx, user.OrganizationID); err != nil {
		var reason string
		switch kaitenerrors.GetCode(err) {
		case gate.CodeDisabled:
			reason = "DEPLOYMENT_DISABLED"
		case gate.CodeNotEntitled:
			reason = "NOT_ENTITLED"
		default:
			return nil, err
		}
		out.Enabled, out.DisabledReason, out.PublicSurface.Enabled = false, &reason, false
	}
	if out.Enabled {
		checks := []struct {
			slug    string
			flag    *bool
			granted bool
			err     error
		}{
			{slug: dogfooding.VouchersEntitlementSlug, flag: &out.Features.Vouchers},
			{slug: dogfooding.AddonsEntitlementSlug, flag: &out.Features.Addons},
		}
		// Independent reads share the wait rather than stacking authority
		// timeouts. Join before writing the response to preserve stable order.
		var waiting sync.WaitGroup
		for i := range checks {
			waiting.Go(func() {
				checks[i].granted, checks[i].err = u.deps.Gate.CheckEntitlement(ctx, user.OrganizationID, checks[i].slug)
			})
		}
		waiting.Wait()
		for _, check := range checks {
			*check.flag = check.err == nil && check.granted
			if check.err != nil {
				out.FeatureCheckUnavailable = append(out.FeatureCheckUnavailable, check.slug)
			}
		}
	}
	months, source := u.deps.Usage.RetentionWindow(ctx, user.OrganizationID)
	out.UsageHistoryRetentionSource = source
	if months > 0 {
		out.UsageHistoryRetentionMonths = &months
	}
	return out, nil
}
