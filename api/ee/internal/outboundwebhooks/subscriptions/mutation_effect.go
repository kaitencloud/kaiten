package subscriptions

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const (
	EndpointCreate delivery.Effect = "endpoint_create"
	EndpointPatch  delivery.Effect = "endpoint_patch"
	EndpointDelete delivery.Effect = "endpoint_delete"
)

// MutationApplication identifies one tenant's server-owned provider mapping
// and the narrowed installation/instance binding for the KbK authority read.
type MutationApplication struct {
	Organization uuid.UUID
	delivery.Binding
}

// MutationBindings resolves the currently supported deployment's verified app
// and instance binding. Missing/mismatched configuration is unavailable; this
// is not a lazy create/app-upsert path or a caller-selectable provider tenant.
type MutationBindings interface {
	ResolveMutationApplication(context.Context, uuid.UUID) (MutationApplication, error)
}

// MutationStoredEndpoint is a complete, bound provider read. A missing filter
// in a valid endpoint means every event; an incomplete reply is an error.
type MutationStoredEndpoint struct {
	Application MutationApplication
	Endpoint
	UID      string // provider-assigned alias, if any
	Disabled bool
}

type MutationCreate struct {
	URL         string
	FilterTypes []string
}

type MutationPatch struct {
	URL         string
	FilterTypes []string // nil => OMIT from provider PATCH; never serialize null or []
	Enable      bool     // true => send disabled:false; otherwise omit disabled
}

// MutationProvider runs at most ONE provider operation per method. The driver
// selects its scoped credential using the trusted binding only. No redirects,
// retries, upsert, transformation write, or network preflight inside a write.
// Patch/Delete must operate on the canonical endpoint in the attempt, under
// proved exclusion of other writers or an effective provider precondition
// covering the checked state. Create/Patch must not implicitly change a chat
// transform or rewrite the URL to a chat destination. See mutations.md.
type MutationProvider interface {
	ReadMutationEndpoint(context.Context, MutationApplication, string) (MutationStoredEndpoint, error)
	CreateEndpoint(context.Context, MutationAttempt, MutationCreate) (MutationReceipt, error)
	PatchEndpoint(context.Context, MutationAttempt, MutationStoredEndpoint, MutationPatch) (MutationReceipt, error)
	DeleteEndpoint(context.Context, MutationAttempt, MutationStoredEndpoint) (MutationReceipt, error)
}

// MutationReceipt confirms a reply to this exact operation in this exact app.
// Status may represent successful acceptance, or a provider response positively
// established to be a refusal without effect. Do not manufacture it from a
// transport failure, untrusted status, malformed reply, or error text.
type MutationReceipt struct {
	Application     MutationApplication
	Attempt         uuid.UUID
	Status          int
	DefiniteRefusal bool     // the driver verified the operation had no effect
	Endpoint        Endpoint // required on accepted create/patch; not on delete
	Disabled        *bool    // verified state required for accepted patch
}

// MutationReadRefusal is a definitive status from the bound provider GET, not
// a wrapped transport error. No provider details are sent back to the caller.
type MutationReadRefusal int

func (MutationReadRefusal) Error() string { return "webhook provider refused endpoint lookup" }

// MutationIntent is limited to bound operation and actor references. No URL,
// filters, provider secrets or reusable credential from the HTTP request.
type MutationIntent struct {
	Application MutationApplication
	Actor       uuid.UUID
	Token       uuid.UUID // nil for a verified user request
	Effect      delivery.Effect
	Endpoint    string // canonical endpoint ID, empty only on create
}

type MutationAttempt struct {
	Intent MutationIntent
	ID     uuid.UUID
}

type MutationOutcome string

const (
	MutationNotStarted MutationOutcome = "not_started"
	MutationAccepted   MutationOutcome = "accepted"
	MutationRefused    MutationOutcome = "refused"
	MutationUnknown    MutationOutcome = "unknown"
)

type MutationDisposition struct {
	Outcome        MutationOutcome
	Endpoint       string
	ProviderStatus int
}

var ErrMutationBlocked = errors.New("provider app has an in-flight or unresolved endpoint mutation")

// MutationJournal requires independent committed store-local operations. Begin
// allocates a stable nonzero attempt and fences the tenant app across replicas
// (including across a binding change). An active, unknown, or uncertain finish
// blocks new writes; no TTL-to-retry, stealing or auto-resumption. Finish can
// record evidence after cancellation/revocation, but cannot start more provider
// work. There is no production store implementation in this slice.
type MutationJournal interface {
	BeginMutation(context.Context, MutationIntent) (uuid.UUID, error)
	FinishMutation(context.Context, MutationAttempt, MutationDisposition) error
}

func (m Mutations) application(ctx context.Context, org uuid.UUID) (MutationApplication, error) {
	ctx, cancel := context.WithTimeout(ctx, providerDeadline)
	defer cancel()
	app, err := m.Bindings.ResolveMutationApplication(ctx, org)
	if err != nil || ctx.Err() != nil || app.Organization != org || app.ProviderApp != org.String() ||
		app.VendorOrganization == uuid.Nil || app.Deployment == uuid.Nil || app.Instance == uuid.Nil || app.Entitlement == uuid.Nil {
		return MutationApplication{}, mutationUnavailable()
	}
	return app, nil
}

func (m Mutations) runMutation(ctx context.Context, p mutationActor, app MutationApplication, effect delivery.Effect, id string, in mutationInput) (Endpoint, error) {
	var before MutationStoredEndpoint
	if effect != EndpointCreate {
		var err error
		before, err = m.readMutationEndpoint(ctx, app, id)
		if err != nil {
			return Endpoint{}, err
		}
		if effect == EndpointPatch && len(in.EventTypes) == 0 && len(before.EventTypes) != 0 {
			return Endpoint{}, apierrors.Validation("UpdateWebhook.MissingEventTypes", "eventTypes is required; only a webhook without an event filter can keep receiving every event")
		}
	}
	if effect != EndpointDelete && (mutationChatURL(in.URL) || mutationChatURL(before.URL)) {
		return Endpoint{}, apierrors.Unavailable("Webhooks.TransformationUnavailable", "Chat webhook changes are not available")
	}

	intent := MutationIntent{Application: app, Actor: p.user, Token: p.token, Effect: effect, Endpoint: before.ID}
	claimCtx, cancel := context.WithTimeout(ctx, providerDeadline)
	attemptID, err := m.Journal.BeginMutation(claimCtx, intent)
	claimErr := claimCtx.Err()
	cancel()
	if claimErr == nil && errors.Is(err, ErrMutationBlocked) {
		return Endpoint{}, mutationUnconfirmed()
	}
	if err != nil || claimErr != nil || attemptID == uuid.Nil {
		return Endpoint{}, mutationUnconfirmed() // an intent may exist; never dispatch or retry here
	}
	attempt := MutationAttempt{Intent: intent, ID: attemptID}
	ep, disposition, result := m.startMutation(ctx, p, attempt, id, before, in)

	// Finish recording known evidence even if the caller went away. A failed
	// commit is not a success and must not trigger another provider call.
	finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), providerDeadline)
	defer cancel()
	if err := m.Journal.FinishMutation(finishCtx, attempt, disposition); err != nil || finishCtx.Err() != nil {
		return Endpoint{}, mutationUnconfirmed()
	}
	return ep, result
}

func (m Mutations) startMutation(ctx context.Context, p mutationActor, attempt MutationAttempt, requestedID string, before MutationStoredEndpoint, in mutationInput) (Endpoint, MutationDisposition, error) {
	stopped := MutationDisposition{Outcome: MutationNotStarted, Endpoint: before.ID}
	if err := m.authorizeActor(ctx, p); err != nil {
		return Endpoint{}, stopped, err
	}
	app, err := m.application(ctx, p.org)
	if err != nil || app != attempt.Intent.Application {
		return Endpoint{}, stopped, mutationUnavailable()
	}
	if requestedID != "" {
		current, err := m.readMutationEndpoint(ctx, app, requestedID)
		if err != nil {
			return Endpoint{}, stopped, err
		}
		if !sameMutationEndpoint(current, before) {
			return Endpoint{}, stopped, apierrors.Conflict("Webhooks.EndpointChanged", "Webhook changed before the request could be applied")
		}
	}

	effect := attempt.Intent.Effect
	var filters []string
	if len(in.EventTypes) != 0 {
		filters = slices.Clone(in.EventTypes)
	}
	// All preparation is finished. Get a fresh, distinct one-effect decision
	// directly before the write, outside any transaction. Never keep a permit.
	startBy, err := m.admitMutation(ctx, app, effect)
	if err != nil {
		return Endpoint{}, stopped, err
	}
	callCtx, cancel := context.WithTimeout(ctx, providerDeadline)
	defer cancel()
	if callCtx.Err() != nil || !m.mutationNow().Before(startBy) {
		return Endpoint{}, stopped, grantUnavailable()
	}
	var receipt MutationReceipt
	switch effect {
	case EndpointCreate:
		receipt, err = m.Provider.CreateEndpoint(callCtx, attempt, MutationCreate{URL: in.URL, FilterTypes: filters})
	case EndpointPatch:
		receipt, err = m.Provider.PatchEndpoint(callCtx, attempt, before, MutationPatch{URL: in.URL, FilterTypes: filters, Enable: before.Disabled})
	case EndpointDelete:
		receipt, err = m.Provider.DeleteEndpoint(callCtx, attempt, before)
	}
	// Cancellation isn't evidence of failure. A verified receipt received even
	// after cancellation can still be recorded; err or no receipt is unknown.
	disposition := MutationDisposition{Outcome: MutationUnknown, Endpoint: before.ID}
	if err != nil || receipt.Application != app || receipt.Attempt != attempt.ID {
		return Endpoint{}, disposition, mutationUnconfirmed()
	}
	if receipt.DefiniteRefusal {
		if refusal := mutationProviderRefusal(receipt.Status); refusal != nil && receipt.Endpoint.ID == "" {
			disposition.Outcome, disposition.ProviderStatus = MutationRefused, receipt.Status
			return Endpoint{}, disposition, refusal
		}
		return Endpoint{}, disposition, mutationUnconfirmed()
	}
	if !acceptedMutation(effect, receipt, before, in) {
		return Endpoint{}, disposition, mutationUnconfirmed()
	}
	disposition.Outcome, disposition.ProviderStatus = MutationAccepted, receipt.Status
	if effect != EndpointDelete {
		disposition.Endpoint = receipt.Endpoint.ID
	}
	return receipt.Endpoint, disposition, nil
}

func (m Mutations) readMutationEndpoint(ctx context.Context, app MutationApplication, id string) (MutationStoredEndpoint, error) {
	ctx, cancel := context.WithTimeout(ctx, providerDeadline)
	defer cancel()
	ep, err := m.Provider.ReadMutationEndpoint(ctx, app, id)
	if ctx.Err() != nil {
		return MutationStoredEndpoint{}, providerFailure()
	}
	if errors.Is(err, ErrNotFound) {
		return MutationStoredEndpoint{}, mutationProviderRefusal(http.StatusNotFound)
	}
	var refusal MutationReadRefusal
	if errors.As(err, &refusal) {
		if wire := mutationProviderRefusal(int(refusal)); wire != nil {
			return MutationStoredEndpoint{}, wire
		}
	}
	if err != nil || ep.Application != app || !canonicalEndpointID(ep.ID) ||
		(ep.ID != id && ep.UID != id) || ep.URL == "" || ep.UpdatedAt.IsZero() {
		return MutationStoredEndpoint{}, providerFailure()
	}
	ep.EventTypes = slices.Clone(ep.EventTypes) // keep the before-image stable across lookups
	return ep, nil
}

func sameMutationEndpoint(a, b MutationStoredEndpoint) bool {
	return a.ID == b.ID && a.UID == b.UID && a.Disabled == b.Disabled &&
		a.URL == b.URL && slices.Equal(a.EventTypes, b.EventTypes) && a.UpdatedAt.Equal(b.UpdatedAt)
}

func acceptedMutation(effect delivery.Effect, receipt MutationReceipt, before MutationStoredEndpoint, in mutationInput) bool {
	if effect == EndpointDelete {
		return receipt.Status == http.StatusNoContent && receipt.Endpoint.ID == ""
	}
	ep := receipt.Endpoint
	if !canonicalEndpointID(ep.ID) || ep.URL != in.URL || ep.CreatedAt.IsZero() || ep.UpdatedAt.IsZero() ||
		!sameFilterSet(ep.EventTypes, in.EventTypes) {
		return false
	}
	if effect == EndpointCreate {
		return receipt.Status == http.StatusCreated
	}
	return receipt.Status == http.StatusOK && ep.ID == before.ID && receipt.Disabled != nil && !*receipt.Disabled
}

// The provider can return filters in its own order or deduplicate them. A
// different set isn't acceptance of the requested filter. Project the actual
// provider response rather than replacing it with the submitted list.
func sameFilterSet(a, b []string) bool {
	if slices.Equal(a, b) {
		return true
	}
	a, b = slices.Clone(a), slices.Clone(b)
	slices.Sort(a)
	slices.Sort(b)
	return slices.Equal(slices.Compact(a), slices.Compact(b))
}

func mutationProviderRefusal(status int) error {
	switch status {
	case http.StatusNotFound:
		return apierrors.NotFound("Svix.NotFound", "Webhook not found")
	case http.StatusConflict:
		return apierrors.Conflict("Svix.Conflict", "Webhook already exists")
	case http.StatusUnprocessableEntity:
		return apierrors.UnprocessableEntity("Svix.ValidationError", "Validation error")
	case http.StatusBadRequest:
		return apierrors.Validation("Svix.BadRequest", "Invalid request to Svix")
	case http.StatusUnauthorized:
		return apierrors.Unauthorized("Svix.Unauthorized", "Svix authentication failed")
	case http.StatusTooManyRequests:
		// Legacy mutation mapping, unlike the dedicated message/resend paths.
		return providerFailure()
	default:
		return nil
	}
}

func mutationUnavailable() error {
	return apierrors.Unavailable("Webhooks.MutationUnavailable", "Webhook management is unavailable")
}

func mutationUnconfirmed() error {
	return apierrors.Unavailable("Webhooks.MutationUnconfirmed", "Webhook change not confirmed. Do not repeat until the outcome has been verified.")
}

func (m Mutations) mutationNow() time.Time {
	if m.now == nil {
		return time.Now()
	}
	return m.now()
}

func (m Mutations) admitMutation(ctx context.Context, app MutationApplication, effect delivery.Effect) (time.Time, error) {
	startBy, denied := delivery.ReadAdmission(ctx, m.Authority, m.mutationNow, app.Binding, effect)
	switch denied {
	case "":
		return startBy, nil
	case delivery.AdmissionIneligible:
		return time.Time{}, apierrors.Forbidden("Webhooks.NotEntitled", "This organization's licence allows no webhook events")
	default:
		return time.Time{}, grantUnavailable()
	}
}
