package onboarding

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

var errLifecycleFixture = errors.New("fixture storage unavailable")

type lifecycleWorkKey struct {
	Scope LifecycleScope
	Step  LifecycleStep
}

type lifecycleFixture struct {
	mu sync.Mutex
	t  *testing.T

	deliveries map[string]LifecycleDelivery
	current    LifecycleMapping
	attempts   map[lifecycleWorkKey]LifecycleAttempt
	receipts   map[string]VendorEvent
	calls      []LifecycleStep
	observed   int

	writeResult    func(LifecycleAttempt) LifecycleEvidence
	observedResult LifecycleOutcome
	loseReserve    bool
	loseCompletion bool
	loseReceipt    bool
	remapAfterSvix bool
}

func newLifecycleFixture(t *testing.T, kind EventKind) (*Lifecycle, *lifecycleFixture, VendorEvent) {
	t.Helper()
	scope := LifecycleScope{
		DeploymentID: uuid.MustParse("10000000-0000-0000-0000-000000000001"),
		InstanceID:   uuid.MustParse("20000000-0000-0000-0000-000000000001"),
		ZoneID:       uuid.MustParse("30000000-0000-0000-0000-000000000001"),
		Generation:   7,
	}
	event := VendorEvent{DeploymentID: scope.DeploymentID, ResourceID: scope.InstanceID, ZoneHint: scope.ZoneID,
		DeliveryID: "msg_synthetic", BodyDigest: sha256.Sum256([]byte("synthetic envelope")), Kind: kind}
	mapping := LifecycleMapping{Scope: scope, Kind: PreDeleteTombstone,
		Clerk: ClerkOrganizationRef{ApplicationID: "clerk-synthetic", OrganizationID: "org_synthetic"},
		Svix: SvixApplicationRef{EnvironmentID: "env-synthetic", ApplicationID: "app_synthetic",
			UID: externalid.DeriveOrganizationID("org_synthetic")}}
	if kind == CheckoutCompleted {
		event.ResourceID = uuid.MustParse("40000000-0000-0000-0000-000000000001")
		event.ZoneHint = uuid.Nil // the signed checkout carries no destination
		mapping = LifecycleMapping{Scope: scope, Kind: AcceptedCheckoutMapping,
			Checkout: CheckoutOwnerInvitation{SessionID: event.ResourceID, Email: "owner@example.invalid"}}
	}
	f := &lifecycleFixture{t: t, current: mapping, deliveries: make(map[string]LifecycleDelivery),
		attempts: make(map[lifecycleWorkKey]LifecycleAttempt), receipts: make(map[string]VendorEvent)}
	f.bind(event, mapping)
	lifecycle, err := NewLifecycle(scope.DeploymentID, f, f)
	if err != nil {
		t.Fatal(err)
	}
	return lifecycle, f, event
}

func (f *lifecycleFixture) bind(event VendorEvent, mapping LifecycleMapping) {
	f.deliveries[event.DeliveryID] = LifecycleDelivery{Event: event, Origin: mapping}
}

func (f *lifecycleFixture) ResolveDelivery(_ context.Context, deployment uuid.UUID, deliveryID string) (LifecycleDelivery, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	d, ok := f.deliveries[deliveryID]
	if !ok || d.Event.DeploymentID != deployment {
		return LifecycleDelivery{}, ErrOnboardingUnbound
	}
	d.Current = f.current
	return d, nil
}

// Guard every synthetic transition, independently of the earlier read.
func (f *lifecycleFixture) check(event VendorEvent, mapping LifecycleMapping) error {
	d := f.deliveries[event.DeliveryID]
	if d.Event != event || d.Origin != mapping {
		return ErrOnboardingUnbound
	}
	if mapping != f.current {
		return ErrLifecycleStale
	}
	return nil
}

func (f *lifecycleFixture) ReserveEffect(_ context.Context, event VendorEvent, mapping LifecycleMapping, intent LifecycleIntent) (LifecycleAttempt, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.check(event, mapping); err != nil {
		return LifecycleAttempt{}, err
	}
	key := lifecycleWorkKey{intent.Scope, intent.Step}
	if a, ok := f.attempts[key]; ok {
		if a.Intent != intent {
			return LifecycleAttempt{}, ErrLifecycleStale
		}
		return a, nil
	}
	for _, a := range f.attempts {
		if a.State == InDoubt && a.Intent.Scope.InstanceID == intent.Scope.InstanceID {
			return LifecycleAttempt{}, ErrLifecycleUnresolved
		}
	}
	a := LifecycleAttempt{Intent: intent, Claim: uuid.New(), State: InDoubt}
	f.attempts[key] = a
	if f.loseReserve {
		return LifecycleAttempt{}, errLifecycleFixture
	}
	a.State = DispatchOnce
	return a, nil
}

func (f *lifecycleFixture) RecordOutcome(ctx context.Context, event VendorEvent, mapping LifecycleMapping, attempt LifecycleAttempt, outcome LifecycleOutcome) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	if _, bounded := ctx.Deadline(); !bounded {
		f.t.Error("outcome recording must have a bounded context")
	}
	if original := f.deliveries[event.DeliveryID]; original.Event != event || original.Origin != mapping {
		return ErrOnboardingUnbound
	}
	if f.loseCompletion {
		return errLifecycleFixture
	}
	key := lifecycleWorkKey{attempt.Intent.Scope, attempt.Intent.Step}
	a := f.attempts[key]
	if a.Claim != attempt.Claim || a.Intent != attempt.Intent || a.State != InDoubt {
		return ErrLifecycleUnresolved
	}
	switch outcome {
	case OutcomeApplied:
		a.State = StepApplied
	case OutcomeRefused:
		a.State = StepRefused
	default:
		return ErrLifecycleUnresolved
	}
	f.attempts[key] = a
	if f.remapAfterSvix && attempt.Intent.Step == RemoveSvixApplication {
		f.current.Scope.Generation++
		f.current.Clerk.ApplicationID = "clerk-remapped"
	}
	return nil
}

func (f *lifecycleFixture) CommitReceipt(_ context.Context, event VendorEvent, mapping LifecycleMapping, intents []LifecycleIntent) (Acceptance, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.check(event, mapping); err != nil {
		return Acceptance{}, err
	}
	for _, intent := range intents {
		a := f.attempts[lifecycleWorkKey{intent.Scope, intent.Step}]
		if a.State != StepApplied || a.Intent != intent {
			return Acceptance{}, ErrLifecycleUnresolved
		}
	}
	if _, ok := f.receipts[event.DeliveryID]; ok {
		return Acceptance{Event: f.receipts[event.DeliveryID], State: Replayed}, nil
	}
	f.receipts[event.DeliveryID] = event
	if f.loseReceipt {
		return Acceptance{}, errLifecycleFixture
	}
	return Acceptance{Event: event, State: Committed}, nil
}

func (f *lifecycleFixture) write(claim uuid.UUID, intent LifecycleIntent) LifecycleEvidence {
	f.mu.Lock()
	a := f.attempts[lifecycleWorkKey{intent.Scope, intent.Step}]
	if a.State != InDoubt || a.Claim != claim || a.Intent != intent {
		f.t.Error("provider write did not have a committed exact intent and claim")
		f.mu.Unlock()
		return LifecycleEvidence{}
	}
	f.calls = append(f.calls, intent.Step)
	f.mu.Unlock()
	if f.writeResult != nil {
		return f.writeResult(a)
	}
	return LifecycleEvidence{Claim: claim, Outcome: OutcomeApplied}
}

func (f *lifecycleFixture) AssignCheckout(_ context.Context, claim uuid.UUID, scope LifecycleScope, placement CheckoutPlacement) LifecycleEvidence {
	return f.write(claim, LifecycleIntent{Scope: scope, Step: AssignCheckoutForInvitation, Checkout: placement})
}

func (f *lifecycleFixture) DeleteSvixApp(_ context.Context, claim uuid.UUID, scope LifecycleScope, target SvixApplicationRef) LifecycleEvidence {
	return f.write(claim, LifecycleIntent{Scope: scope, Step: RemoveSvixApplication, Svix: target})
}

func (f *lifecycleFixture) DeleteClerkOrg(_ context.Context, claim uuid.UUID, scope LifecycleScope, target ClerkOrganizationRef) LifecycleEvidence {
	return f.write(claim, LifecycleIntent{Scope: scope, Step: RemoveClerkOrganization, Clerk: target})
}

func (f *lifecycleFixture) ObserveEffect(_ context.Context, a LifecycleAttempt) LifecycleEvidence {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.observed++
	return LifecycleEvidence{Claim: a.Claim, Outcome: f.observedResult}
}

func requireLifecycleReceipt(t *testing.T, l *Lifecycle, event VendorEvent, state AcceptanceState) {
	t.Helper()
	got, err := l.AcceptOnboarding(t.Context(), event)
	if err != nil || got != (Acceptance{Event: event, State: state}) {
		t.Fatalf("wanted %s receipt, got %v, %v", state, got, err)
	}
}

func requireLifecycleFailure(t *testing.T, l *Lifecycle, event VendorEvent, want error) {
	t.Helper()
	got, err := l.AcceptOnboarding(t.Context(), event)
	if !errors.Is(err, want) || got != (Acceptance{}) {
		t.Fatalf("wanted no receipt and %v, got %v, %v", want, got, err)
	}
}

func requireLifecycleCalls(t *testing.T, f *lifecycleFixture, want ...LifecycleStep) {
	t.Helper()
	f.mu.Lock()
	defer f.mu.Unlock()
	if !slices.Equal(f.calls, want) {
		t.Fatalf("wanted provider writes %v, got %v", want, f.calls)
	}
}

func TestLifecycleCheckoutAssignsOnlyInviteOwnerForBoundInstance(t *testing.T) {
	l, f, event := newLifecycleFixture(t, CheckoutCompleted)
	requireLifecycleReceipt(t, l, event, Committed)
	requireLifecycleReceipt(t, l, event, Replayed)
	second := event
	second.DeliveryID = "msg_second_delivery"
	f.bind(second, f.current)
	requireLifecycleReceipt(t, l, second, Committed)
	requireLifecycleCalls(t, f, AssignCheckoutForInvitation)
	a := f.attempts[lifecycleWorkKey{f.current.Scope, AssignCheckoutForInvitation}]
	invite := CheckoutOwnerInvitation{Email: "owner@example.invalid", SessionID: event.ResourceID}
	if a.Intent.Checkout != (CheckoutPlacement{Owner: invite, InviteOnly: true}) || a.Intent.Scope.InstanceID == invite.SessionID || a.Intent.Scope.ZoneID == uuid.Nil || f.observed != 0 {
		t.Fatal("checkout did not use the independently bound instance, zone and invite-only owner")
	}
}

func TestLifecycleDeletionOrderAndLostReceipt(t *testing.T) {
	l, f, event := newLifecycleFixture(t, InstanceDeleted)
	f.loseReceipt = true
	requireLifecycleFailure(t, l, event, errLifecycleFixture)
	requireLifecycleCalls(t, f, RemoveSvixApplication, RemoveClerkOrganization)
	requireLifecycleReceipt(t, l, event, Replayed)
	requireLifecycleCalls(t, f, RemoveSvixApplication, RemoveClerkOrganization)
	if f.observed != 0 {
		t.Fatal("durably known effects needed no provider readback")
	}
}

func TestLifecycleLostOutcomeStopsDeletionUntilExactReadback(t *testing.T) {
	l, f, event := newLifecycleFixture(t, InstanceDeleted)
	f.loseCompletion = true
	requireLifecycleFailure(t, l, event, errLifecycleFixture)
	requireLifecycleCalls(t, f, RemoveSvixApplication)
	f.loseCompletion = false
	requireLifecycleFailure(t, l, event, ErrLifecycleUnresolved)
	requireLifecycleCalls(t, f, RemoveSvixApplication)
	f.observedResult = OutcomeApplied // authoritative synthetic proof for the original claim
	requireLifecycleReceipt(t, l, event, Committed)
	requireLifecycleCalls(t, f, RemoveSvixApplication, RemoveClerkOrganization)
	if f.observed != 2 {
		t.Fatalf("readback attempts = %d; want 2", f.observed)
	}
}

func TestLifecycleLostReservationNeverDispatchesFromReadback(t *testing.T) {
	l, f, event := newLifecycleFixture(t, CheckoutCompleted)
	f.loseReserve = true
	requireLifecycleFailure(t, l, event, errLifecycleFixture)
	f.loseReserve = false
	requireLifecycleFailure(t, l, event, ErrLifecycleUnresolved)
	f.observedResult = OutcomeRefused // proof that no assignment ran or can still run
	requireLifecycleFailure(t, l, event, ErrLifecycleRefused)
	requireLifecycleFailure(t, l, event, ErrLifecycleRefused)
	requireLifecycleCalls(t, f)
}

func TestLifecycleDoesNotAdvanceOnRefusalOrWrongClaim(t *testing.T) {
	t.Run("refused", func(t *testing.T) {
		l, f, event := newLifecycleFixture(t, InstanceDeleted)
		f.writeResult = func(a LifecycleAttempt) LifecycleEvidence {
			return LifecycleEvidence{Claim: a.Claim, Outcome: OutcomeRefused}
		}
		requireLifecycleFailure(t, l, event, ErrLifecycleRefused)
		requireLifecycleFailure(t, l, event, ErrLifecycleRefused)
		requireLifecycleCalls(t, f, RemoveSvixApplication)
	})
	t.Run("wrong claim", func(t *testing.T) {
		l, f, event := newLifecycleFixture(t, InstanceDeleted)
		f.writeResult = func(LifecycleAttempt) LifecycleEvidence {
			return LifecycleEvidence{Claim: uuid.New(), Outcome: OutcomeApplied}
		}
		requireLifecycleFailure(t, l, event, ErrLifecycleUnresolved)
		requireLifecycleFailure(t, l, event, ErrLifecycleUnresolved)
		requireLifecycleCalls(t, f, RemoveSvixApplication)
	})
}

func TestLifecycleRefusesUnownedStaleAndUnsupported(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*lifecycleFixture, *VendorEvent)
		want   error
	}{
		{"deployment unsupported", func(_ *lifecycleFixture, e *VendorEvent) { e.Kind = InstanceDeployed }, ErrLifecycleUnsupported},
		{"wrong deployment", func(_ *lifecycleFixture, e *VendorEvent) { e.DeploymentID = uuid.New() }, ErrOnboardingUnbound},
		{"no origin binding", func(f *lifecycleFixture, e *VendorEvent) { delete(f.deliveries, e.DeliveryID) }, ErrOnboardingUnbound},
		{"delivery ID body conflict", func(_ *lifecycleFixture, e *VendorEvent) { e.BodyDigest[0] ^= 0xff }, ErrOnboardingUnbound},
		{"live mapping is not tombstone", func(f *lifecycleFixture, e *VendorEvent) {
			f.current.Kind = 0
			f.bind(*e, f.current)
		}, ErrOnboardingUnbound},
		{"zone hint is not authority", func(f *lifecycleFixture, e *VendorEvent) {
			e.ZoneHint = uuid.New()
			f.bind(*e, f.current)
		}, ErrOnboardingUnbound},
		{"stale deletion for another generation", func(f *lifecycleFixture, _ *VendorEvent) { f.current.Scope.Generation++ }, ErrLifecycleStale},
		{"destination remap with same zone", func(f *lifecycleFixture, _ *VendorEvent) { f.current.Svix.EnvironmentID = "env-other" }, ErrLifecycleStale},
		{"foreign Svix UID", func(f *lifecycleFixture, e *VendorEvent) {
			f.current.Svix.UID = uuid.New()
			f.bind(*e, f.current)
		}, ErrOnboardingUnbound},
		{"missing Clerk ID", func(f *lifecycleFixture, e *VendorEvent) {
			f.current.Clerk.OrganizationID = ""
			f.bind(*e, f.current)
		}, ErrOnboardingUnbound},
	} {
		t.Run(tc.name, func(t *testing.T) {
			l, f, event := newLifecycleFixture(t, InstanceDeleted)
			tc.change(f, &event)
			requireLifecycleFailure(t, l, event, tc.want)
			requireLifecycleCalls(t, f)
			if f.observed != 0 || len(f.attempts) != 0 || len(f.receipts) != 0 {
				t.Fatal("refusal read provider state or changed the journal")
			}
		})
	}
}

func TestLifecycleRetainsKnownResultAfterCancellationWithoutAnotherEffect(t *testing.T) {
	l, f, event := newLifecycleFixture(t, InstanceDeleted)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	f.writeResult = func(a LifecycleAttempt) LifecycleEvidence {
		if a.Intent.Step == RemoveSvixApplication {
			cancel() // A definite reply can still arrive as the callback ends.
		}
		return LifecycleEvidence{Claim: a.Claim, Outcome: OutcomeApplied}
	}
	receipt, err := l.AcceptOnboarding(ctx, event)
	if !errors.Is(err, context.Canceled) || receipt != (Acceptance{}) {
		t.Fatalf("canceled caller must not continue or receive an ACK: %v, %v", receipt, err)
	}
	requireLifecycleCalls(t, f, RemoveSvixApplication)
	requireLifecycleReceipt(t, l, event, Committed)
	requireLifecycleCalls(t, f, RemoveSvixApplication, RemoveClerkOrganization)
	if f.observed != 0 {
		t.Fatal("known result was unnecessarily left in doubt")
	}
}

func TestLifecycleStopsAfterConcurrentRemapEvenWithKnownSvixEffect(t *testing.T) {
	l, f, event := newLifecycleFixture(t, InstanceDeleted)
	f.remapAfterSvix = true
	requireLifecycleFailure(t, l, event, ErrLifecycleStale)
	requireLifecycleFailure(t, l, event, ErrLifecycleStale)
	requireLifecycleCalls(t, f, RemoveSvixApplication)
}

func TestLifecycleUnresolvedCheckoutBlocksNewGeneration(t *testing.T) {
	l, f, event := newLifecycleFixture(t, CheckoutCompleted)
	f.writeResult = func(LifecycleAttempt) LifecycleEvidence { return LifecycleEvidence{} }
	requireLifecycleFailure(t, l, event, ErrLifecycleUnresolved)

	// Even if the authority source acquires a new generation despite the
	// in-doubt claim, the journal must still fence the second command.
	f.current.Scope.Generation++
	f.current.Scope.ZoneID = uuid.New()
	requireLifecycleFailure(t, l, event, ErrLifecycleStale)
	newEvent := event
	newEvent.DeliveryID = "msg_new_generation"
	f.bind(newEvent, f.current)
	requireLifecycleFailure(t, l, newEvent, ErrLifecycleUnresolved)
	requireLifecycleCalls(t, f, AssignCheckoutForInvitation)
}

func TestLifecycleIngressDoesNotAcknowledgeUnsupportedOrInDoubt(t *testing.T) {
	l, f, event := newLifecycleFixture(t, CheckoutCompleted)
	app := fiber.New()
	RegisterVendorIngress(app, event.DeploymentID, signatureFunc(func(context.Context, []byte, SignedDelivery) error {
		return nil // trusted synthetic signature, no provider or listening socket
	}), l)
	const checkoutBody = `{"type":%q,"data":{"sessionId":%q,"email":"other@example.invalid"}}`
	body := fmt.Sprintf(checkoutBody, event.Kind, event.ResourceID)
	event.BodyDigest = sha256.Sum256([]byte(body))
	f.bind(event, f.current)
	request := func(body string, want int) {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, "/onboarding", strings.NewReader(body))
		req.Header.Set("svix-id", event.DeliveryID)
		req.Header.Set("svix-timestamp", "1796140800")
		req.Header.Set("svix-signature", "synthetic-signature")
		response, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		if response.StatusCode != want {
			t.Fatalf("wanted status %d, got %d", want, response.StatusCode)
		}
	}
	request(fmt.Sprintf(`{"type":%q,"data":{"id":%q}}`, InstanceDeployed, f.current.Scope.InstanceID), http.StatusServiceUnavailable)
	f.writeResult = func(a LifecycleAttempt) LifecycleEvidence {
		if a.Intent.Checkout.Owner != f.current.Checkout || !a.Intent.Checkout.InviteOnly {
			t.Error("used untrusted owner or did not require invitation")
		}
		return LifecycleEvidence{} // synthetic lost provider response
	}
	request(body, http.StatusServiceUnavailable)
	request(body, http.StatusServiceUnavailable)
	f.observedResult = OutcomeApplied
	request(body, http.StatusOK)
	request(body, http.StatusOK)
	requireLifecycleCalls(t, f, AssignCheckoutForInvitation)
}

func TestLifecycleConcurrentRedeliveryNeverReceivesSecondDispatch(t *testing.T) {
	l, f, event := newLifecycleFixture(t, CheckoutCompleted)
	duplicate := event
	duplicate.DeliveryID = "msg_also_bound"
	f.bind(duplicate, f.current)
	entered := make(chan struct{})
	release := make(chan struct{})
	done := make(chan error, 1)
	f.writeResult = func(a LifecycleAttempt) LifecycleEvidence {
		close(entered)
		<-release
		return LifecycleEvidence{Claim: a.Claim, Outcome: OutcomeApplied}
	}
	go func() {
		_, err := l.AcceptOnboarding(t.Context(), event)
		done <- err
	}()
	select {
	case <-entered:
	case err := <-done:
		t.Fatalf("first checkout returned before dispatch: %v", err)
	}
	func() {
		defer close(release)
		requireLifecycleFailure(t, l, duplicate, ErrLifecycleUnresolved)
		requireLifecycleCalls(t, f, AssignCheckoutForInvitation)
	}()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	requireLifecycleReceipt(t, l, duplicate, Committed)
	requireLifecycleCalls(t, f, AssignCheckoutForInvitation)
}
