// Package delivery coordinates initial managed-webhook sends. The worker is
// deliberately not registered until the journal, bound KbK and Svix adapters,
// legacy writer fence and transport checks are in place.
package delivery

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

// Source is the original SaaS inbox identity, not the Dapr Component name.
const Source = "debezium:outbox_events:webhook-delivery"

const maxEnvelopeSize = 256 * 1024

var (
	ErrInvalidWork = errors.New("invalid or oversized webhook work")
	ErrRetry       = errors.New("webhook disposition not durably recorded")
)

type Key struct {
	Organization uuid.UUID
	MessageID    string
}

// Binding comes from the server-owned installation and instance registry, not
// the event payload. It is immutable for the life of an attempt.
type Binding struct {
	VendorOrganization uuid.UUID
	Instance           uuid.UUID
	Deployment         uuid.UUID
	Entitlement        uuid.UUID
	ProviderApp        string
}

type Work struct {
	Key
	Binding
	// InboxOrganization is the verbatim organization from the authenticated CDC
	// record. Do not normalize it: the legacy inbox stored a text key.
	InboxOrganization string
	// Envelope is the exact, validated, credential-free event evidence copied
	// from the authenticated CDC adapter, not the entire transport request.
	Envelope []byte
}

func (w Work) valid() bool {
	return w.Organization != uuid.Nil && w.InboxOrganization == w.Organization.String() && validID(w.MessageID) &&
		w.VendorOrganization != uuid.Nil && w.Instance != uuid.Nil &&
		w.Deployment != uuid.Nil && w.Entitlement != uuid.Nil && validID(w.ProviderApp) &&
		len(w.Envelope) > 0 && len(w.Envelope) <= maxEnvelopeSize
}

func validID(id string) bool {
	return len(id) > 0 && len(id) <= 255 && utf8.ValidString(id) && !strings.ContainsRune(id, 0)
}

type Effect string

const (
	Debit Effect = "debit"
	Send  Effect = "send"
)

type Status string

const (
	Delivered  Status = "delivered"
	Suppressed Status = "suppressed"
	Held       Status = "held"
	// LegacyProcessed is only a dedup result. The old inbox also recorded drops.
	LegacyProcessed Status = "legacy_processed"
)

type DebitResult string

const (
	DebitAccepted DebitResult = "accepted"
	// Only positively identified soft overuse may proceed without a charge.
	DebitSoftOveruse DebitResult = "soft_overuse"
	DebitRefused     DebitResult = "refused"
	DebitUnknown     DebitResult = "unknown"
)

type SendResult string

const (
	SendAccepted SendResult = "accepted"
	SendRefused  SendResult = "refused"
	SendUnknown  SendResult = "unknown"
)

type Disposition struct {
	Status Status
	Debit  DebitResult
	Send   SendResult
	Reason string
}

type Claim struct {
	// Attempt is allocated and committed only once, by the winning insert.
	// An active attempt isn't granted to any other caller, even after timeout.
	Attempt uuid.UUID
	// Recorded reports a matching terminal/hold row or a matching old inbox
	// processed marker. It must never represent an active or pre-fence unknown row.
	Recorded Status
}

// Journal operations each commit in the SaaS store before returning success.
// Claim must honor the legacy writer fence, old inbox, envelope/binding
// identity and bounded retention. A conflict, an unowned legacy event, or an
// active claim is not permission to attempt again or to acknowledge. Finish
// must preserve enough protected evidence to reconcile a held effect. Neither
// effects nor authority reads run inside a journal transaction.
type Journal interface {
	Claim(context.Context, Work) (Claim, error)
	Intent(context.Context, uuid.UUID, Effect, DebitResult) error
	Finish(context.Context, uuid.UUID, Disposition) error
}

type Effects interface {
	// The adapter must not retry a request or infer no effect from a timeout.
	// The effect and attempt form the stable request reference; the original
	// message ID and provider app remain attached to Send.
	Debit(context.Context, Work, uuid.UUID) (DebitResult, error)
	Send(context.Context, Work, uuid.UUID) (SendResult, error)
}

const (
	finishDeadline        = 2 * time.Second
	sendIntentUnconfirmed = "send_intent_unconfirmed"
)

type Worker struct {
	journal   Journal
	authority Authority
	effects   Effects
	now       func() time.Time
}

func New(journal Journal, authority Authority, effects Effects) (*Worker, error) {
	if journal == nil || authority == nil || effects == nil {
		return nil, errors.New("webhook worker requires journal, authority and effects")
	}
	return &Worker{journal: journal, authority: authority, effects: effects, now: time.Now}, nil
}

// Deliver returns nil only for a committed terminal or hold disposition. The
// caller must ensure the transport requeues a non-nil result; that property is
// certified separately for each installation shape, not by this function.
func (w *Worker) Deliver(ctx context.Context, work Work) error {
	if !work.valid() {
		return ErrInvalidWork
	}
	ctx = effectContext{ctx}
	// Use the same bytes for the claim and effects, independent of adapter buffers.
	work.Envelope = bytes.Clone(work.Envelope)
	claim, err := w.journal.Claim(ctx, work)
	if err != nil {
		return ErrRetry
	}
	if claim.Attempt == uuid.Nil {
		switch claim.Recorded {
		case Delivered, Suppressed, Held, LegacyProcessed:
			return nil
		default:
			return ErrRetry
		}
	}
	if claim.Recorded != "" {
		return ErrRetry
	}
	result := Disposition{}
	finish := func(status Status, reason string) error {
		result.Status, result.Reason = status, reason
		// Cancellation stops new effects. Give the already determined
		// disposition one bounded commit attempt even if the request ended.
		finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), finishDeadline)
		defer cancel()
		if err := w.journal.Finish(finishCtx, claim.Attempt, result); err != nil {
			return ErrRetry
		}
		return nil
	}

	if err := w.journal.Intent(ctx, claim.Attempt, Debit, ""); err != nil {
		return ErrRetry
	}
	// Admission is the last operation before the external call. Read again
	// (never reuse a positive answer) after persisting the separate send intent.
	effectCtx, cancel, denied := admit(ctx, w.authority, w.now, work.Binding, Debit)
	if denied != "" {
		if denied == AdmissionIneligible {
			return finish(Suppressed, string(denied))
		}
		return finish(Held, string(denied))
	}
	result.Debit, err = w.effects.Debit(effectCtx, work, claim.Attempt)
	cancel()
	if err != nil {
		result.Debit = DebitUnknown
	}
	switch result.Debit {
	case DebitAccepted, DebitSoftOveruse:
	case DebitRefused:
		return finish(Suppressed, "debit_refused")
	default:
		result.Debit = DebitUnknown
		return finish(Held, "debit_unknown")
	}

	if err := w.journal.Intent(ctx, claim.Attempt, Send, result.Debit); err != nil {
		// No send was started. The intent write may have committed even
		// though its reply was lost; hold the known debit from either phase.
		return finish(Held, sendIntentUnconfirmed)
	}
	effectCtx, cancel, denied = w.admitSend(ctx, work, claim.Attempt)
	if denied != "" {
		// A definite charge remains recorded, even if the grant is now known
		// absent. There is no automatic retry, refund, or fresh usage report.
		return finish(Held, string(denied))
	}
	result.Send, err = w.effects.Send(effectCtx, work, claim.Attempt)
	cancel()
	if err != nil {
		result.Send = SendUnknown
	}
	switch result.Send {
	case SendAccepted:
		return finish(Delivered, "send_accepted")
	case SendRefused:
		return finish(Held, "send_refused")
	default:
		result.Send = SendUnknown
		return finish(Held, "send_unknown")
	}
}
