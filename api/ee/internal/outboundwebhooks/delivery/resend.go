package delivery

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
)

// ManualResend is intentionally a different authority purpose from initial
// send and debit. A manual attempt has no quota debit.
const ManualResend Effect = "manual_resend"

var (
	ErrResendIndeterminate = errors.New("webhook resend not durably resolved; do not repeat with a new request ID")
	ErrResendNotAuthorized = errors.New("webhook resend not authorized for this caller and target")
	ErrResendUnavailable   = errors.New("webhook resend authorization could not be verified")
)

// ResendRequest contains the authenticated actor/tenant, never client-supplied
// identity. RequestID is a separate stable key, not the original event ID.
type ResendRequest struct {
	Organization, Actor, RequestID uuid.UUID
	Endpoint, Message              string
}

// ResendTarget contains canonical provider identities. Resolve must not
// allow aliases to bypass an uncertain attempt for the same delivery.
type ResendTarget struct {
	Binding
	Organization      uuid.UUID
	Endpoint, Message string
}

// ResendResolver rechecks the human session, current stored scopes and exact
// organization/installation/provider mapping; it is not a cached scope read.
// The returned target is separately checked against its delivery history.
// Use ErrResendNotAuthorized for known denial; all other resolver errors are
// private infrastructure failures.
type ResendResolver interface {
	AuthorizeResend(context.Context, ResendRequest) (ResendTarget, error)
}

type ResendOutcome string

const (
	ResendQueued              ResendOutcome = "queued"
	ResendWebhookNotFound     ResendOutcome = "webhook_not_found"
	ResendMessageNotFound     ResendOutcome = "message_not_found"
	ResendNotDelivered        ResendOutcome = "not_delivered_to_endpoint"
	ResendNoPayload           ResendOutcome = "payload_unavailable"
	ResendRefused             ResendOutcome = "refused"
	ResendRateLimited         ResendOutcome = "rate_limited"
	ResendIneligible          ResendOutcome = "ineligible"
	ResendPrecheckUnavailable ResendOutcome = "precheck_unavailable"
	ResendHeld                ResendOutcome = "held"
)

// ResendProvider checks history for this exact endpoint and message and
// whether its payload still exists. Empty outcome + nil error is the only
// successful check. Queue performs one request using a stable attempt ID and
// classifies acceptance by definitive status, not by optional response body.
// It must act on those same immutable canonical identities, never a replacement
// endpoint or message behind an alias. 429 means confirmed rate limiting, not
// an unclassified error/timeout.
type ResendProvider interface {
	CheckResend(context.Context, ResendTarget) (ResendOutcome, error)
	QueueResend(context.Context, ResendTarget, uuid.UUID) (ResendOutcome, error)
}

// ResendJournal persists explicit fenced permission and prevents concurrent
// work even across request IDs for one canonical delivery. Only the committed
// winner gets an attempt ID; a replay returns only the matching disposition.
// Conflicts on actor, tenant, target or payload association and any uncertain
// prior operation block new work. An old intent must not expire into a new
// permit. BeginResend must commit before an effect. FinishResend records only
// against that attempt's expected state and generation, can complete an
// exact prior intent after admission closes, and never authorizes an effect.
type ResendJournal interface {
	ClaimResend(context.Context, ResendRequest, ResendTarget) (uuid.UUID, ResendOutcome, error)
	BeginResend(context.Context, uuid.UUID) error
	FinishResend(context.Context, uuid.UUID, ResendPhase, ResendOutcome) error
}

type ResendPhase string

const (
	ResendClaimed ResendPhase = "claimed"
	ResendIntent  ResendPhase = "intent"
)

// Resender is not wired while the durable manual journal, provider, human
// authority, and keyless-client transition are incomplete.
type Resender struct {
	resolver  ResendResolver
	journal   ResendJournal
	authority Authority
	provider  ResendProvider
	now       func() time.Time
}

func NewResender(resolver ResendResolver, journal ResendJournal, authority Authority, provider ResendProvider) (*Resender, error) {
	if resolver == nil || journal == nil || authority == nil || provider == nil {
		return nil, errors.New("manual resend requires a resolver, journal, authority and provider")
	}
	return &Resender{resolver: resolver, journal: journal, authority: authority, provider: provider, now: time.Now}, nil
}

func (r *Resender) Resend(ctx context.Context, req ResendRequest) (ResendOutcome, error) {
	if req.Organization == uuid.Nil || req.Actor == uuid.Nil || req.RequestID == uuid.Nil ||
		!validID(req.Endpoint) || !validID(req.Message) {
		return "", ErrInvalidWork
	}
	target, err := r.authorize(ctx, req)
	if err != nil {
		return "", err
	}
	effectCtx := effectContext{ctx}
	attempt, recorded, err := r.journal.ClaimResend(effectCtx, req, target)
	if err != nil || (attempt == uuid.Nil && !knownResendOutcome(recorded)) || (attempt != uuid.Nil && recorded != "") {
		return "", ErrResendIndeterminate
	}
	if attempt == uuid.Nil {
		// A replay still resolves current actor and tenant authorization, but
		// does not need old payload availability or another provider effect.
		return recorded, nil
	}
	phase := ResendClaimed
	finish := func(outcome ResendOutcome) (ResendOutcome, error) {
		finishCtx, cancel := context.WithTimeout(context.WithoutCancel(effectCtx), finishDeadline)
		defer cancel()
		if err := r.journal.FinishResend(finishCtx, attempt, phase, outcome); err != nil {
			return "", ErrResendIndeterminate
		}
		return outcome, nil
	}
	checkCtx, cancel := context.WithTimeout(effectCtx, readDeadline)
	precheck, err := r.provider.CheckResend(checkCtx, target)
	readErr := checkCtx.Err()
	cancel()
	if err != nil || readErr != nil || ctx.Err() != nil {
		return finish(ResendPrecheckUnavailable)
	}
	switch precheck {
	case ResendWebhookNotFound, ResendMessageNotFound, ResendNotDelivered, ResendNoPayload, ResendRateLimited:
		return finish(precheck)
	case "":
	default:
		return finish(ResendPrecheckUnavailable)
	}

	if err := r.journal.BeginResend(effectCtx, attempt); err != nil {
		// The intent's COMMIT may nevertheless have succeeded. No effect
		// starts; let the reconciler resolve the uncertain journal phase.
		return "", ErrResendIndeterminate
	}
	phase = ResendIntent
	// Refresh the actor after the journal write too; contention must not
	// extend the lifetime of a human authorization. The fresh paid-effect
	// permit is still the final admission step before the provider request.
	checkedAgain, err := r.authorize(ctx, req)
	if err != nil || checkedAgain != target {
		return finish(ResendPrecheckUnavailable)
	}
	callCtx, cancel, denied := admit(ctx, r.authority, r.now, target.Binding, ManualResend)
	if denied == AdmissionIneligible {
		return finish(ResendIneligible)
	}
	if denied != "" {
		return finish(ResendPrecheckUnavailable)
	}
	outcome, err := r.provider.QueueResend(callCtx, target, attempt)
	cancel()
	if err != nil {
		return finish(ResendHeld)
	}
	switch outcome {
	case ResendQueued, ResendNotDelivered, ResendRefused, ResendRateLimited:
		return finish(outcome)
	default:
		return finish(ResendHeld)
	}
}

func (r *Resender) authorize(ctx context.Context, req ResendRequest) (ResendTarget, error) {
	ctx, cancel := context.WithTimeout(ctx, readDeadline)
	defer cancel()
	target, err := r.resolver.AuthorizeResend(ctx, req)
	if errors.Is(err, ErrResendNotAuthorized) {
		return ResendTarget{}, ErrResendNotAuthorized
	}
	if err != nil {
		return ResendTarget{}, ErrResendUnavailable
	}
	if ctx.Err() != nil || target.Organization != req.Organization || target.VendorOrganization == uuid.Nil || target.Instance == uuid.Nil ||
		target.Deployment == uuid.Nil || target.Entitlement == uuid.Nil || !validID(target.ProviderApp) ||
		!validID(target.Endpoint) || !validID(target.Message) {
		return ResendTarget{}, ErrResendUnavailable
	}
	return target, nil
}

func knownResendOutcome(outcome ResendOutcome) bool {
	switch outcome {
	case ResendQueued, ResendWebhookNotFound, ResendMessageNotFound, ResendNotDelivered, ResendNoPayload,
		ResendRefused, ResendRateLimited, ResendIneligible, ResendPrecheckUnavailable, ResendHeld:
		return true
	default:
		return false
	}
}
