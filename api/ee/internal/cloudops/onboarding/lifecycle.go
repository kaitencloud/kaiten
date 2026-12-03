package onboarding

import (
	"context"
	"crypto/sha256"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/svixsig"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

const recordOutcomeTimeout = 2 * time.Second

var (
	ErrLifecycleUnsupported = errors.New("unsupported owned onboarding event")
	ErrLifecycleStale       = errors.New("stale owned onboarding mapping")
	ErrLifecycleUnresolved  = errors.New("owned onboarding outcome unresolved")
	ErrLifecycleRefused     = errors.New("owned onboarding effect refused")
)

// Lifecycle is an unmounted implementation of OwnedLifecycle. Authenticated
// vendor ingress is the caller; the signature itself confers no ownership.
type Lifecycle struct {
	deployment uuid.UUID
	store      LifecycleStore
	effects    LifecycleEffects
}

var _ OwnedLifecycle = (*Lifecycle)(nil)

func NewLifecycle(deployment uuid.UUID, store LifecycleStore, effects LifecycleEffects) (*Lifecycle, error) {
	if deployment == uuid.Nil || store == nil || effects == nil {
		return nil, ErrLifecycleUnresolved
	}
	return &Lifecycle{deployment: deployment, store: store, effects: effects}, nil
}

func (l *Lifecycle) AcceptOnboarding(ctx context.Context, event VendorEvent) (Acceptance, error) {
	switch event.Kind {
	case CheckoutCompleted, InstanceDeleted:
	default:
		return Acceptance{}, ErrLifecycleUnsupported
	}
	if l == nil || l.store == nil || l.effects == nil || l.deployment == uuid.Nil {
		return Acceptance{}, ErrLifecycleUnresolved
	}
	if event.DeploymentID != l.deployment || event.ResourceID == uuid.Nil ||
		!svixsig.ValidDeliveryID(event.DeliveryID) || event.BodyDigest == ([sha256.Size]byte{}) {
		return Acceptance{}, ErrOnboardingUnbound
	}
	if err := ctx.Err(); err != nil {
		return Acceptance{}, err
	}
	delivery, err := l.store.ResolveDelivery(ctx, l.deployment, event.DeliveryID)
	if err != nil {
		return Acceptance{}, err
	}
	if delivery.Event != event {
		return Acceptance{}, ErrOnboardingUnbound
	}
	mapping := delivery.Origin
	if mapping != delivery.Current {
		return Acceptance{}, ErrLifecycleStale
	}
	plan, err := lifecyclePlan(event, mapping)
	if err != nil {
		return Acceptance{}, err
	}
	for _, intent := range plan {
		if err := l.apply(ctx, event, mapping, intent); err != nil {
			return Acceptance{}, err
		}
	}
	if err := ctx.Err(); err != nil {
		return Acceptance{}, err
	}
	receipt, err := l.store.CommitReceipt(ctx, event, mapping, plan)
	if err != nil {
		return Acceptance{}, err
	}
	if err := ctx.Err(); err != nil {
		return Acceptance{}, err
	}
	if receipt.Event != event || (receipt.State != Committed && receipt.State != Replayed) {
		return Acceptance{}, ErrLifecycleUnresolved
	}
	return receipt, nil
}

func lifecyclePlan(event VendorEvent, mapping LifecycleMapping) ([]LifecycleIntent, error) {
	scope := mapping.Scope
	if scope.DeploymentID != event.DeploymentID || scope.Generation == 0 ||
		scope.InstanceID == uuid.Nil || scope.ZoneID == uuid.Nil ||
		(event.ZoneHint != uuid.Nil && event.ZoneHint != scope.ZoneID) {
		return nil, ErrOnboardingUnbound
	}
	switch event.Kind {
	case CheckoutCompleted:
		if mapping.Kind != AcceptedCheckoutMapping || mapping.Checkout.SessionID != event.ResourceID ||
			!validLifecycleValue(mapping.Checkout.Email) || mapping.Svix != (SvixApplicationRef{}) ||
			mapping.Clerk != (ClerkOrganizationRef{}) {
			return nil, ErrOnboardingUnbound
		}
		return []LifecycleIntent{{Scope: scope, Step: AssignCheckoutForInvitation,
			Checkout: CheckoutPlacement{Owner: mapping.Checkout, InviteOnly: true}}}, nil
	case InstanceDeleted:
		if mapping.Kind != PreDeleteTombstone || scope.InstanceID != event.ResourceID ||
			mapping.Checkout != (CheckoutOwnerInvitation{}) ||
			!validLifecycleValue(mapping.Clerk.ApplicationID) || !validLifecycleValue(mapping.Clerk.OrganizationID) ||
			!validLifecycleValue(mapping.Svix.EnvironmentID) || !validLifecycleValue(mapping.Svix.ApplicationID) ||
			mapping.Svix.UID != externalid.DeriveOrganizationID(mapping.Clerk.OrganizationID) {
			return nil, ErrOnboardingUnbound
		}
		return []LifecycleIntent{
			{Scope: scope, Step: RemoveSvixApplication, Svix: mapping.Svix},
			{Scope: scope, Step: RemoveClerkOrganization, Clerk: mapping.Clerk},
		}, nil
	default:
		return nil, ErrLifecycleUnsupported
	}
}

func validLifecycleValue(s string) bool {
	return s != "" && len(s) <= 320 && strings.TrimSpace(s) == s && !strings.ContainsAny(s, "\r\n\x00")
}

func (l *Lifecycle) apply(ctx context.Context, event VendorEvent, mapping LifecycleMapping, intent LifecycleIntent) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	attempt, err := l.store.ReserveEffect(ctx, event, mapping, intent)
	if err != nil {
		return err
	}
	if attempt.Intent != intent || attempt.Claim == uuid.Nil {
		return ErrLifecycleUnresolved
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	var evidence LifecycleEvidence
	switch attempt.State {
	case StepApplied:
		return nil
	case StepRefused:
		return ErrLifecycleRefused
	case InDoubt:
		evidence = l.effects.ObserveEffect(ctx, attempt)
	case DispatchOnce:
		switch intent.Step {
		case AssignCheckoutForInvitation:
			evidence = l.effects.AssignCheckout(ctx, attempt.Claim, intent.Scope, intent.Checkout)
		case RemoveSvixApplication:
			evidence = l.effects.DeleteSvixApp(ctx, attempt.Claim, intent.Scope, intent.Svix)
		case RemoveClerkOrganization:
			evidence = l.effects.DeleteClerkOrg(ctx, attempt.Claim, intent.Scope, intent.Clerk)
		default:
			return ErrLifecycleUnresolved
		}
	default:
		return ErrLifecycleUnresolved
	}
	if evidence.Claim != attempt.Claim || (evidence.Outcome != OutcomeApplied && evidence.Outcome != OutcomeRefused) {
		return ErrLifecycleUnresolved
	}
	// Cancellation stops later effects and acknowledgment, not recording a
	// known outcome of this exact already-started step. This context cannot
	// be used to reserve work, issue an effect, or commit a receipt.
	finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), recordOutcomeTimeout)
	defer cancel()
	if err := l.store.RecordOutcome(finishCtx, event, mapping, attempt, evidence.Outcome); err != nil {
		return err
	}
	if evidence.Outcome == OutcomeRefused {
		return ErrLifecycleRefused
	}
	return nil
}
