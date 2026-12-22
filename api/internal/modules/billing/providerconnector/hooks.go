// Package providerconnector is billing's half of the connectors that configure
// a payment provider: the lifecycle rules every such connector keeps,
// whichever provider it configures. A new provider is a connector manifest,
// an adapter and a provider.ConnectorBinding; nothing here names one.
//
//   - Settings are checked against the provider before they are stored: a key
//     the provider refuses is never kept, and while the organization has
//     customers in the provider, a new key must reach the same account.
//   - The connector cannot be disconnected, nor its settings deleted, while
//     subscriptions or unsettled invoices still route to the provider.
//   - Connecting and disconnecting are announced, in the transaction that
//     writes the activation, once per transition.
//   - An OAuth connection's tokens and record go once the settings no
//     longer describe it: a key written over it, or the settings deleted.
//
// Hooks satisfies infrastructure/connectorhooks.Hooks by shape; the
// connectors module calls it without billing importing that module.
package providerconnector

import (
	"context"
	"errors"
	"reflect"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/connectorhooks"
	kaitenevents "github.com/kaitencloud/kaiten/api/internal/infrastructure/events"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/events/webhook"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/providers"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// Connection is the payload of billing_provider.v1.connected and
// .disconnected. It names the provider, whether it is its live account and
// how it was connected; never a credential.
type Connection struct {
	ProviderKind   string  `json:"providerKind" enum:"STRIPE" doc:"The payment provider"`
	ConnectorName  string  `json:"connectorName" doc:"The connector that configures it" example:"kaiten.integration.billing.stripe"`
	Livemode       bool    `json:"livemode" doc:"Whether the connection reaches the provider's live account rather than a test one"`
	ConnectionKind *string `json:"connectionKind,omitempty" enum:"KEY,OAUTH" doc:"How it was connected: a key the organization pasted, or an OAuth authorization the provider granted, where the deployment offers one. Absent when the settings do not tell"`
}

// ConnectionLost is the payload of billing_provider.v1.connection_lost
// (CR-003): an OAUTH connection whose credential Kaiten lost. The Cloud
// edition's token store emits it, once per loss.
type ConnectionLost struct {
	ProviderKind   string `json:"providerKind" enum:"STRIPE" doc:"The payment provider"`
	ConnectorName  string `json:"connectorName" doc:"The connector that configures it" example:"kaiten.integration.billing.stripe"`
	Livemode       bool   `json:"livemode" doc:"Whether the connection reached the provider's live account rather than a test one"`
	ConnectionKind string `json:"connectionKind" enum:"OAUTH" doc:"Only an OAuth connection is lost"`
	Reason         string `json:"reason" enum:"REFRESH_REFUSED,TOKEN_NOT_SAVED,APP_UNINSTALLED" doc:"Why: the provider refused a token refresh (a revoked authorization), a refreshed token could not be saved, or the provider reported the authorization withdrawn"`
}

// Routing is what still routes to the provider, as a refused disconnect
// reports it.
type Routing struct {
	ActiveSubscriptions int64 `json:"activeSubscriptions"`
	OpenInvoices        int64 `json:"openInvoices"`
}

// Hooks are a provider connector's lifecycle rules.
type Hooks struct {
	uof     *uow.UnitOfWork
	outbox  *outbox.ScopedRepository
	binding provider.ConnectorBinding
	timeout time.Duration
	// secrets are the settings keys that hold credentials: a change of one
	// is a change of account to check.
	secrets []string
}

var _ connectorhooks.Hooks = (*Hooks)(nil)

// New returns the hooks of the connector that configures binding's provider.
// secretFields are the connector's write-only settings.
func New(uof *uow.UnitOfWork, binding provider.ConnectorBinding, timeout time.Duration, secretFields []string) *Hooks {
	return &Hooks{uof: uof, outbox: outbox.NewScopedRepository(uof), binding: binding, timeout: timeout, secrets: secretFields}
}

func (h *Hooks) queries(ctx context.Context) *db.Queries { return db.New(h.uof.DBTX(ctx)) }

func (h *Hooks) kind() db.BillingProviderKind { return db.BillingProviderKind(h.binding.Kind()) }

// PrepareSettings lets the provider derive the settings members it owns
// (CR-003: the Stripe connection's kind).
func (h *Hooks) PrepareSettings(_ context.Context, _ uuid.UUID, merged, stored map[string]any) (map[string]any, error) {
	if h.binding.Prepare == nil {
		return merged, nil
	}
	return h.binding.Prepare(merged, stored), nil
}

// ValidateSettings refuses settings the provider does not accept, and a key
// of another account while customers are mapped in this one.
func (h *Hooks) ValidateSettings(ctx context.Context, organizationID uuid.UUID, merged, stored map[string]any) error {
	parsed, err := h.binding.Parse(merged)
	if err != nil {
		return kaitenerrors.Validation("UpdateConnectorSettings.InvalidPayloadSchema", "the connector settings are not usable")
	}
	location := "body.settings"
	if len(h.secrets) > 0 {
		location += "." + h.secrets[0]
	}
	err = h.verify(ctx, organizationID, parsed.Settings, stored != nil && h.secretsChanged(merged, stored))
	var refused *connectorhooks.CredentialRefusal
	if !errors.As(err, &refused) {
		return err
	}
	return settingsRefusal(refused, location)
}

// settingsRefusal answers a credential refused on a settings write, under the
// write's codes. location is where the credential sits in the request.
func settingsRefusal(refused *connectorhooks.CredentialRefusal, location string) error {
	switch refused.Reason {
	case connectorhooks.CredentialRejected:
		return kaitenerrors.UnprocessableEntityWithErrors("UpdateConnectorSettings.CredentialsRejected",
			"the payment provider refused the credentials: "+refused.ProviderMessage,
			&kaitenerrors.ErrorDetail{Message: "provider error", Location: location, Value: map[string]string{
				"providerCode": refused.ProviderCode, "providerRequestId": refused.ProviderRequestID,
			}})
	case connectorhooks.CredentialAccountChanged:
		return kaitenerrors.Conflict("UpdateConnectorSettings.AccountChanged",
			"the new key reaches another account than the one this organization's customers live in")
	default:
		return kaitenerrors.Unavailable("UpdateConnectorSettings.ProviderUnavailable",
			"the payment provider could not be reached to check the credentials; retry in a moment").WithRetryAfter(providers.UnavailableRetryAfter)
	}
}

// VerifyCredential runs, on a credential obtained outside a settings write,
// the checks a new key passes in ValidateSettings (§12.3 rules 2 and 3): one
// read-only call with the credential, then, while customers are mapped in the
// provider, proof that it reaches the account and the mode they live in. The
// credential is new, so the account is always checked. settings are the
// adapter's, carrying the credential. A refusal is a
// *connectorhooks.CredentialRefusal, which the caller answers under its own
// operation; any other error is the infrastructure's.
func (h *Hooks) VerifyCredential(ctx context.Context, organizationID uuid.UUID, settings any) error {
	return h.verify(ctx, organizationID, settings, true)
}

// verify checks the credential settings carry, then the account when it
// changed. A refusal is a *connectorhooks.CredentialRefusal.
func (h *Hooks) verify(ctx context.Context, organizationID uuid.UUID, settings any, credentialChanged bool) error {
	ref := provider.Ref{OrganizationID: organizationID, Settings: settings}
	if checker, ok := h.binding.Adapter.(provider.CredentialChecker); ok {
		callCtx, cancel := providers.Bound(ctx, h.timeout)
		_, err := checker.CheckCredentials(callCtx, ref)
		cancel()
		if err != nil {
			return refusal(err)
		}
	}
	if !credentialChanged {
		return nil
	}
	verifier, ok := h.binding.Adapter.(provider.AccountVerifier)
	if !ok {
		return nil
	}
	mapped, err := h.queries(ctx).GetAnyCustomerBillingID(ctx, db.GetAnyCustomerBillingIDParams{
		OrganizationID: organizationID, ProviderKind: h.kind(),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // nothing to orphan
	}
	if err != nil {
		return err
	}
	callCtx, cancel := providers.Bound(ctx, h.timeout)
	same, err := verifier.SameAccount(callCtx, ref, mapped)
	cancel()
	if err != nil {
		return refusal(err)
	}
	if !same {
		return &connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialAccountChanged}
	}
	return nil
}

// refusal is a provider failure during a credential check: credentials the
// provider refuses, or a provider that cannot be reached.
func refusal(err error) *connectorhooks.CredentialRefusal {
	var providerErr *provider.Error
	if errors.As(err, &providerErr) && (providerErr.Class == provider.ClassNotConnected || providerErr.Class == provider.ClassRejected) {
		return &connectorhooks.CredentialRefusal{
			Reason: connectorhooks.CredentialRejected, ProviderCode: providerErr.Code,
			ProviderRequestID: providerErr.RequestID, ProviderMessage: providerErr.Message, Err: err,
		}
	}
	return &connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialProviderUnavailable, Err: err}
}

func (h *Hooks) secretsChanged(merged, stored map[string]any) bool {
	for _, field := range h.secrets {
		if !reflect.DeepEqual(merged[field], stored[field]) {
			return true
		}
	}
	return false
}

// SettingsStored forgets an OAuth connection the stored settings no longer
// describe: a key written over it replaced it (CR-003 §6). It runs after
// every write that leaves the connection not OAuth, not only the one that
// replaced it, so a write after a failed one forgets it still.
func (h *Hooks) SettingsStored(ctx context.Context, organizationID uuid.UUID, settings map[string]any) error {
	forgetter, ok := h.binding.Adapter.(provider.OAuthForgetter)
	if !ok {
		return nil
	}
	parsed, err := h.binding.Parse(settings)
	if err != nil || parsed.ConnectionKind == provider.ConnectionOAuth {
		return nil
	}
	return forgetter.ForgetOAuth(ctx, organizationID)
}

// SettingsDeleted forgets the OAuth connection with the settings (CR-003 §6).
func (h *Hooks) SettingsDeleted(ctx context.Context, organizationID uuid.UUID) error {
	if forgetter, ok := h.binding.Adapter.(provider.OAuthForgetter); ok {
		return forgetter.ForgetOAuth(ctx, organizationID)
	}
	return nil
}

// CanDeactivate refuses while subscriptions or unsettled invoices route to
// the provider: they would be stranded, unpushable and unsyncable.
func (h *Hooks) CanDeactivate(ctx context.Context, organizationID uuid.UUID, operation string) error {
	routing, err := h.queries(ctx).CountProviderRouting(ctx, db.CountProviderRoutingParams{
		OrganizationID: organizationID, ProviderKind: h.kind(),
	})
	if err != nil {
		return err
	}
	if routing.ActiveSubscriptions == 0 && routing.OpenInvoices == 0 {
		return nil
	}
	return kaitenerrors.ConflictWithErrors(operation+".BillingActive",
		"subscriptions or unsettled invoices still route to this payment provider; cancel or switch them, and settle the invoices, first",
		&kaitenerrors.ErrorDetail{Message: "still routing", Location: "connector", Value: Routing{
			ActiveSubscriptions: routing.ActiveSubscriptions, OpenInvoices: routing.OpenInvoices,
		}})
}

// Activated announces the connection.
func (h *Hooks) Activated(ctx context.Context, organizationID uuid.UUID, settings map[string]any) error {
	return h.announce(ctx, organizationID, events.BillingProviderConnected, settings)
}

// Deactivated announces the disconnection.
func (h *Hooks) Deactivated(ctx context.Context, organizationID uuid.UUID, settings map[string]any) error {
	return h.announce(ctx, organizationID, events.BillingProviderDisconnected, settings)
}

func (h *Hooks) announce(ctx context.Context, organizationID uuid.UUID, event kaitenevents.Metadata, settings map[string]any) error {
	livemode := false
	var connectionKind *string
	if settings != nil {
		if parsed, err := h.binding.Parse(settings); err == nil {
			livemode = parsed.Livemode
			if parsed.ConnectionKind != "" {
				connectionKind = &parsed.ConnectionKind
			}
		}
	}
	return h.outbox.CreateOutboxEvent(ctx, outbox.NewOutboxMessage(organizationID, event.Name, event.Type, Connection{
		ProviderKind: string(h.binding.Kind()), ConnectorName: h.binding.ConnectorName, Livemode: livemode,
		ConnectionKind: connectionKind,
	}, nil))
}

// RegisterWebhooks declares the connection events' webhook contracts.
func RegisterWebhooks(api huma.API) {
	webhook.Declare(api,
		webhook.Declaration{
			Event:       events.BillingProviderConnected,
			Data:        (*Connection)(nil),
			OperationID: "onBillingProviderConnected",
			Summary:     "Billing Provider Connected Webhook",
			Description: "Triggered when an organization connects a payment provider (activates its connector).",
			Tags:        []string{"webhooks", "billing"},
		},
		webhook.Declaration{
			Event:       events.BillingProviderDisconnected,
			Data:        (*Connection)(nil),
			OperationID: "onBillingProviderDisconnected",
			Summary:     "Billing Provider Disconnected Webhook",
			Description: "Triggered when an organization disconnects a payment provider (deactivates its connector).",
			Tags:        []string{"webhooks", "billing"},
		},
		webhook.Declaration{
			Event:       events.BillingProviderConnectionLost,
			Data:        (*ConnectionLost)(nil),
			OperationID: "onBillingProviderConnectionLost",
			Summary:     "Billing Provider Connection Lost Webhook",
			Description: "Triggered when an organization's OAuth connection to a payment provider stops working, where the deployment offers one: nothing is pushed to the provider or read from it until the organization connects it again. The connector stays activated.",
			Tags:        []string{"webhooks", "billing"},
		},
	)
}
