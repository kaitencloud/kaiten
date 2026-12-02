package delivery

import (
	"context"
	"errors"
	"log/slog"
	"strings"

	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/entitlementcheck"
)

// EntitlementSlug is the NUMBER entitlement of the KbK catalogue that counts the
// events an organization publishes to Svix, reset every calendar month. Core declares
// it, the KbK bootstrap creates it and grants it on every licence it declares; this is
// where it is spent.
//
// Endpoints are not counted: one costs nothing, so an organization creates as many as
// it likes. What costs is the event sent to them -- and going over the allowance is
// billed, not enforced: see consume.
const EntitlementSlug = dogfooding.WebhookEntitlementSlug

// Quota spends, returns and reads one organization's monthly allowance of events --
// internal/infrastructure/entitlementcheck, against the KbK. organizationID is the
// organization's internal id, which a CDC event carries.
type Quota interface {
	Consume(ctx context.Context, organizationID, entitlementSlug string) error
	Release(ctx context.Context, organizationID, entitlementSlug string) error
	// Granted reports whether the licence grants any of entitlementSlug at all: a
	// grant other than 0.
	Granted(ctx context.Context, organizationID, entitlementSlug string) (bool, error)
}

// spend is the outcome of asking the licence for one more event.
type spend int

const (
	// spent: counted, within the allowance or a soft limit's overage. Sent.
	spent spend = iota
	// overused: past everything the licence allows this month. Core refused to
	// count it and recorded the refusal in its audit trail. Sent anyway: overuse
	// is billed, not enforced, so nothing is given back for it either.
	overused
	// refused: the licence grants no events at all -- a grant of 0, or none. Not
	// sent, and recorded: the licence will say the same on every redelivery.
	refused
	// unverified: the KbK did not answer. Not sent, and retried: dropping it would
	// lose a webhook the licence may well allow.
	unverified
	// uncounted: the event is the meter's own bookkeeping -- see countsItself. Sent,
	// never counted, so nothing to give back either.
	uncounted
)

// entitlementEventTypePrefix is the type every event Core emits about an
// entitlement's usage starts with: a report accepted or rejected, a value read, a
// cap reached or exceeded, a warning threshold crossed, a period rolled over.
const entitlementEventTypePrefix = "com.kaiten.instance.entitlement."

// countsItself reports whether an event is one the webhooks meter caused: an
// entitlement event about EntitlementSlug itself.
//
// Counting one is what makes the meter feed itself. Consume reports usage of
// EntitlementSlug to the KbK; Core records the report and emits
// usage_report_accepted, and for an organization whose own events come back
// through this feed -- the KbK's platform organization, reporting to itself --
// that event arrives here, is counted, and its report emits the next one. One
// event became an endless stream that saturated the KbK API.
//
// Such an event is still sent: an organization that subscribed to its own usage
// events gets them. It is only not counted, which ends the chain at one event.
//
// Core spells the slug two ways: entitlement_slug on the report, read, cap and
// rollover events, entitlementSlug on usage_reached, which carries the usage
// resource as it is served.
func countsItself(eventType string, data map[string]any) bool {
	if !strings.HasPrefix(eventType, entitlementEventTypePrefix) {
		return false
	}
	for _, key := range []string{"entitlement_slug", "entitlementSlug"} {
		if slug, ok := data[key].(string); ok {
			return slug == EntitlementSlug
		}
	}
	return false
}

// classifySpend interprets the licence response to one more published event.
//
// Usage over the allowance never drops an event. Core does the bookkeeping: within
// a soft limit's overage it counts the event and emits InstanceEntitlementCapExceeded
// the first time usage passes the cap, beside the warning event at the entitlement's
// warning threshold; past the overage, it refuses the count with a 409 and writes the
// rejected report to its audit trail. Either way the event goes out. Only a licence
// that grants no events at all stops it -- and a 409 alone does not say which of the
// two it is, so a refusal is followed by a read of the grant.
func classifySpend(ctx context.Context, checkGrant func(context.Context, string, string) (bool, error), organizationID string, err error) spend {
	switch {
	case err == nil:
		return spent
	case errors.Is(err, entitlementcheck.ErrNotLicensed):
		slog.WarnContext(ctx, "webhook event refused: the organization's licence grants no webhook events, not sent to Svix",
			"organization_id", organizationID, "entitlement_slug", EntitlementSlug, "error", err)
		return refused
	case errors.Is(err, sdk.ErrThresholdExceeded):
		return overLimit(ctx, checkGrant, organizationID)
	default:
		slog.ErrorContext(ctx, "webhook event allowance could not be verified, not sent to Svix",
			"organization_id", organizationID, "entitlement_slug", EntitlementSlug, "error", err)
		return unverified
	}
}

// overLimit tells a licence that grants 0 events, whose every event is over its
// limit, from one whose month's allowance is used up.
func overLimit(ctx context.Context, checkGrant func(context.Context, string, string) (bool, error), organizationID string) spend {
	granted, err := checkGrant(ctx, organizationID, EntitlementSlug)
	switch {
	case err != nil:
		slog.ErrorContext(ctx, "webhook event over the licence's limit, and its grant could not be read, not sent to Svix",
			"organization_id", organizationID, "entitlement_slug", EntitlementSlug, "error", err)
		return unverified
	case !granted:
		slog.WarnContext(ctx, "webhook event refused: the organization's licence grants 0 webhook events, not sent to Svix",
			"organization_id", organizationID, "entitlement_slug", EntitlementSlug)
		return refused
	default:
		slog.WarnContext(ctx, "webhook event over the organization's monthly allowance, eligible to send: Core recorded the overuse",
			"organization_id", organizationID, "entitlement_slug", EntitlementSlug)
		return overused
	}
}

// release gives back an event consumed for a send that did not happen. Best effort:
// failing the delivery now changes nothing about the send, and a failed release is
// logged and leaves the month's count one high.
func release(ctx context.Context, quota Quota, organizationID string) {
	if err := quota.Release(ctx, organizationID, EntitlementSlug); err != nil {
		slog.ErrorContext(ctx, "failed to give back a webhook event the organization did not send",
			"organization_id", organizationID, "entitlement_slug", EntitlementSlug, "error", err)
	}
}
