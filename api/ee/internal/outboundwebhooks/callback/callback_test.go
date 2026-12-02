package callback

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
	"github.com/stretchr/testify/require"
)

const (
	orgText       = "d7e6cf68-eee8-4f30-9109-64114c7d162e"
	eventID       = "evt-Case:42 " // exercise exact text identity rather than normalization
	fixtureToken  = "offline-sidecar-token"
	ceStart       = `{"specversion":"1.0","id":"transport-id","type":"customer.event","source":"/synthetic/cdc","pubsubname":"fixture-ee-component","topic":"fixture-ee-topic","data":{"payload":`
	rowStart      = `{"id":"` + eventID + `","organization_id":"` + orgText + `","event_name":"customer.created","event_type":"com.kaiten.customer.v1.created",`
	rowEnd        = `:"{\"id\": \"synthetic-customer\"}","headers":"{\"fixture_only\":\"omitted\"}","provider_app":"payload-cannot-select-app"}`
	rawFixture    = ceStart + `{"after":` + rowStart + `"data"` + rowEnd + `}}}`
	routedFixture = ceStart + rowStart + `"payload"` + rowEnd + `}}`
	wantEnvelope  = `{"id":"` + eventID + `","organization_id":"` + orgText + `","event_name":"customer.created","event_type":"com.kaiten.customer.v1.created","data":"{\"id\": \"synthetic-customer\"}"}`
)

var fixtureFailure = errors.New("synthetic dependency or commit failure")

type fakeStore struct {
	claimed     []delivery.Work
	claim       delivery.Claim
	claimErr    error
	debitIntent error
	sendIntent  error
	finishErr   error
	finishes    int
	disposition delivery.Disposition
	afterCommit func()
}

func (f *fakeStore) Claim(_ context.Context, w delivery.Work) (delivery.Claim, error) {
	f.claimed = append(f.claimed, w)
	return f.claim, f.claimErr
}

func (f *fakeStore) Intent(_ context.Context, _ uuid.UUID, effect delivery.Effect, _ delivery.DebitResult) error {
	if effect == delivery.Debit {
		return f.debitIntent
	}
	return f.sendIntent
}

func (f *fakeStore) Finish(_ context.Context, _ uuid.UUID, d delivery.Disposition) error {
	f.finishes++
	if f.finishErr != nil {
		return f.finishErr
	}
	f.disposition = d
	if f.afterCommit != nil {
		f.afterCommit()
	}
	return nil
}

type fakeEffects struct {
	state   delivery.CommercialState
	sendErr error
	debits  int
	sends   int
}

func (f *fakeEffects) Read(_ context.Context, binding delivery.Binding, effect delivery.Effect) (delivery.Snapshot, error) {
	now := time.Now()
	grant := int64(-1)
	return delivery.Snapshot{
		Binding: binding, Effect: effect, AssignmentID: uuid.New(), Revision: 1, State: f.state,
		StartsAt: now.Add(-time.Minute), EndsAt: now.Add(time.Minute), ObservedAt: now, Grant: &grant,
	}, nil
}

func (f *fakeEffects) Debit(context.Context, delivery.Work, uuid.UUID) (delivery.DebitResult, error) {
	f.debits++
	return delivery.DebitAccepted, nil
}

func (f *fakeEffects) Send(context.Context, delivery.Work, uuid.UUID) (delivery.SendResult, error) {
	f.sends++
	return delivery.SendAccepted, f.sendErr
}

type fixture struct {
	cfg     FixtureConfig
	deps    Dependencies
	proofs  map[string]PublisherProof
	calls   []string
	binding InstallationBinding
	store   fakeStore
	effects fakeEffects
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	f := &fixture{
		cfg: FixtureConfig{Expected: PublisherScope{
			RouteBinding: RouteBinding{Component: "fixture-ee-component", Topic: "fixture-ee-topic", Audience: "fixture-ee-callback"},
			Installation: uuid.New(), Publisher: "fixture-cdc-publisher",
		}},
		store:   fakeStore{claim: delivery.Claim{Recorded: delivery.LegacyProcessed}},
		effects: fakeEffects{state: delivery.CommercialActive},
		proofs:  make(map[string]PublisherProof),
	}
	f.binding = InstallationBinding{
		Key: BindingKey{PublisherScope: f.cfg.Expected, Organization: uuid.MustParse(orgText)},
		Delivery: delivery.Binding{VendorOrganization: uuid.New(), Instance: uuid.New(), Deployment: uuid.New(),
			Entitlement: uuid.New(), ProviderApp: "fixture-stored-provider"},
	}
	f.attest(rawFixture)
	f.attest(routedFixture)
	worker, err := delivery.New(&f.store, &f.effects, &f.effects)
	require.NoError(t, err)
	f.deps = Dependencies{
		Worker: worker,
		AuthenticateSidecar: func(ctx context.Context, audience, token string) error {
			f.calls = append(f.calls, "sidecar")
			d, ok := ctx.Deadline()
			require.True(t, ok)
			require.LessOrEqual(t, time.Until(d), handlingBudget)
			if audience != f.cfg.Expected.Audience || token != fixtureToken {
				return fixtureFailure
			}
			return nil
		},
		VerifyPublisher: func(_ context.Context, body string) (PublisherProof, error) {
			f.calls = append(f.calls, "publisher")
			// Synthetic out-of-band proof by exact fixture bytes. Not wire auth.
			p, ok := f.proofs[body]
			if !ok {
				return PublisherProof{}, fixtureFailure
			}
			return p, nil
		},
		ResolveBinding: func(_ context.Context, key BindingKey) (InstallationBinding, error) {
			f.calls = append(f.calls, "registry")
			require.Equal(t, f.binding.Key, key)
			return f.binding, nil
		},
	}
	return f
}

func (f *fixture) attest(body string) {
	f.proofs[body] = PublisherProof{PublisherScope: f.cfg.Expected, BodySHA256: sha256.Sum256([]byte(body))}
}

func (f *fixture) adapter(t *testing.T) *Adapter {
	t.Helper()
	a, err := New(&f.cfg, f.deps)
	require.NoError(t, err)
	return a
}

type recorder struct {
	*httptest.ResponseRecorder
	readDeadline time.Time
}

func (w *recorder) SetReadDeadline(deadline time.Time) error {
	w.readDeadline = deadline
	return nil
}

func run(a *Adapter, r *http.Request) *recorder {
	w := &recorder{ResponseRecorder: httptest.NewRecorder()}
	a.ServeHTTP(w, r)
	return w
}

func post(body string) *http.Request {
	r := httptest.NewRequest(http.MethodPost, Route, strings.NewReader(body))
	r.Header.Set(sidecarHeader, fixtureToken)
	r.Header.Set("Content-Type", "application/cloudevents+json")
	return r
}

func retry(t *testing.T, w *httptest.ResponseRecorder) {
	t.Helper()
	require.Equal(t, http.StatusServiceUnavailable, w.Code)
	require.JSONEq(t, `{"status":"RETRY"}`, w.Body.String())
}

func success(t *testing.T, w *httptest.ResponseRecorder) {
	t.Helper()
	require.Equal(t, http.StatusOK, w.Code)
	require.JSONEq(t, `{"status":"SUCCESS"}`, w.Body.String())
}

func TestDiscoveryIsFixtureOnlyAndSeparate(t *testing.T) {
	f := newFixture(t)
	disabled, err := New(nil, f.deps)
	require.NoError(t, err)
	for _, a := range []*Adapter{nil, {}, disabled} {
		r := httptest.NewRequest(http.MethodGet, discoveryPath, nil)
		w := run(a, r)
		require.Equal(t, http.StatusOK, w.Code)
		require.JSONEq(t, `[]`, w.Body.String())
		require.Empty(t, a.CandidateSubscriptions())
		retry(t, run(a, post(rawFixture)).ResponseRecorder)
	}
	require.Empty(t, f.calls)
	for name, change := range map[string]func(*FixtureConfig, *Dependencies){
		"missing sidecar":      func(_ *FixtureConfig, d *Dependencies) { d.AuthenticateSidecar = nil },
		"missing proof":        func(_ *FixtureConfig, d *Dependencies) { d.VerifyPublisher = nil },
		"missing registry":     func(_ *FixtureConfig, d *Dependencies) { d.ResolveBinding = nil },
		"missing worker":       func(_ *FixtureConfig, d *Dependencies) { d.Worker = nil },
		"missing publisher":    func(c *FixtureConfig, _ *Dependencies) { c.Expected.Publisher = "" },
		"missing installation": func(c *FixtureConfig, _ *Dependencies) { c.Expected.Installation = uuid.Nil },
		"missing audience":     func(c *FixtureConfig, _ *Dependencies) { c.Expected.Audience = "" },
		"shared component":     func(c *FixtureConfig, _ *Dependencies) { c.Expected.Component = "rabbitmq-pubsub" },
		"core DL topic":        func(c *FixtureConfig, _ *Dependencies) { c.Expected.Topic = "kaiten.events.dlq" },
	} {
		t.Run(name, func(t *testing.T) {
			cfg, deps := f.cfg, f.deps
			change(&cfg, &deps)
			bad, err := New(&cfg, deps)
			require.Error(t, err)
			require.Empty(t, bad.CandidateSubscriptions())
		})
	}
	a := f.adapter(t)
	r := httptest.NewRequest(http.MethodGet, discoveryPath, nil)
	w := run(a, r)
	require.Equal(t, http.StatusUnauthorized, w.Code)
	require.JSONEq(t, `[]`, w.Body.String())
	r.Header.Set(sidecarHeader, fixtureToken)
	w = run(a, r)
	require.Equal(t, http.StatusOK, w.Code)
	require.JSONEq(t, `[{"pubsubname":"fixture-ee-component","topic":"fixture-ee-topic","route":"/dapr/ee/webhook-delivery/events"}]`, w.Body.String())
	require.Equal(t, []string{"sidecar"}, f.calls)
}

func TestDedicatedComponentCanRetainTheExplicitLegacyTopic(t *testing.T) {
	f := newFixture(t)
	f.cfg.Expected.Topic = "kaiten.events"
	f.binding.Key.PublisherScope = f.cfg.Expected
	body := strings.Replace(rawFixture, "fixture-ee-topic", "kaiten.events", 1)
	f.attest(body)
	a := f.adapter(t)
	require.Equal(t, []Subscription{{Component: f.cfg.Expected.Component, Topic: "kaiten.events", Route: Route}}, a.CandidateSubscriptions())
	success(t, run(a, post(body)).ResponseRecorder)
}

func TestPinnedRawAndRoutedInboxKey(t *testing.T) {
	require.Equal(t, "debezium:outbox_events:webhook-delivery", delivery.Source)
	f := newFixture(t)
	a := f.adapter(t)
	raw := post(rawFixture)
	raw.Header.Set("Content-Type", "application/json")
	success(t, run(a, raw).ResponseRecorder)
	success(t, run(a, post(routedFixture)).ResponseRecorder)
	want := delivery.Work{
		Key:               delivery.Key{Organization: uuid.MustParse(orgText), MessageID: eventID},
		InboxOrganization: orgText, Binding: f.binding.Delivery, Envelope: []byte(wantEnvelope),
	}
	require.Equal(t, []delivery.Work{want, want}, f.store.claimed)
	require.Equal(t, []string{"sidecar", "publisher", "registry", "sidecar", "publisher", "registry"}, f.calls)
	require.Zero(t, f.effects.debits, "legacy processed is dedup, not a new effect")
	require.Zero(t, f.effects.sends)
}

func TestOutboxHeadersMatchAcrossWrappers(t *testing.T) {
	const trace = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
	const rawHeaders = `{"actor_id":"` + orgText + `","traceparent":"` + trace + `","authorization":"must not be retained"}`
	encoded, err := json.Marshal(rawHeaders)
	require.NoError(t, err)
	const previous = `"{\"fixture_only\":\"omitted\"}"`
	binding := newFixture(t).cfg.Expected.RouteBinding
	wrapped, err := parseEvent([]byte(strings.Replace(rawFixture, previous, string(encoded), 1)), binding)
	require.NoError(t, err)
	routed, err := parseEvent([]byte(strings.Replace(routedFixture, previous, rawHeaders, 1)), binding)
	require.NoError(t, err)
	require.Equal(t, wrapped, routed)
	var evidence delivery.EventEvidence
	require.NoError(t, json.Unmarshal(wrapped.Envelope, &evidence))
	require.Equal(t, map[string]string{"actor_id": orgText, "traceparent": trace}, evidence.Headers)
}

func TestBeforePublisherAllRefusalsAreRetry(t *testing.T) {
	for _, path := range []string{"/dapr/cdc/events", "/dapr/cdc/dead-letter", "/dapr/webhook-delivery/events", Route + "?", Route + "/"} {
		t.Run(path, func(t *testing.T) {
			f := newFixture(t)
			r := httptest.NewRequest(http.MethodPost, path, strings.NewReader(rawFixture))
			retry(t, run(f.adapter(t), r).ResponseRecorder)
			require.Empty(t, f.calls)
		})
	}
	for name, body := range map[string]string{
		"malformed":          `{"data":`,
		"no cloud event":     `{"data":{"payload":{"after":{}}}}`,
		"no component claim": strings.Replace(rawFixture, `"pubsubname":"fixture-ee-component",`, "", 1),
		"topic mismatch":     strings.Replace(rawFixture, "fixture-ee-topic", "kaiten.events", 1),
		"component mismatch": strings.Replace(rawFixture, "fixture-ee-component", "rabbitmq-pubsub", 1),
		"duplicate claim":    strings.Replace(rawFixture, `"topic":`, `"to\u0070ic":"other","topic":`, 1),
		"trailing value":     rawFixture + `null`,
		"duplicate row org":  strings.Replace(rawFixture, `"organization_id":`, `"organization_id":"other","organization_id":`, 1),
		"noncanonical org":   strings.Replace(rawFixture, orgText, strings.ToUpper(orgText), 1),
		"nil org":            strings.Replace(rawFixture, orgText, uuid.Nil.String(), 1),
		"empty row ID":       strings.Replace(rawFixture, eventID, "", 1),
		"bad payload":        strings.Replace(routedFixture, `{\"id\": \"synthetic-customer\"}`, `not JSON`, 1),
		"null payload":       strings.Replace(routedFixture, `{\"id\": \"synthetic-customer\"}`, `null`, 1),
		"batch":              "[" + rawFixture + "]",
		"no row":             ceStart + `{"after":null}}}`,
		"hybrid":             strings.Replace(rawFixture, `"after":`, `"payload":"{}","after":`, 1),
		"heartbeat":          strings.Replace(rawFixture, "customer.event", "cloud.kaiten.cdc.heartbeat", 1),
		"ambiguous data":     strings.Replace(rawFixture, `"data":`, `"data_base64":"e30=","data":`, 1),
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			f.attest(body) // even claimed proof cannot make invalid wire eligible
			retry(t, run(f.adapter(t), post(body)).ResponseRecorder)
			require.Equal(t, []string{"sidecar"}, f.calls)
			require.Empty(t, f.store.claimed)
		})
	}
	for name, change := range map[string]func(*http.Request){
		"wrong method":     func(r *http.Request) { r.Method = http.MethodHead },
		"missing token":    func(r *http.Request) { r.Header.Del(sidecarHeader) },
		"wrong token":      func(r *http.Request) { r.Header.Set(sidecarHeader, "wrong-fixture-token") },
		"duplicated token": func(r *http.Request) { r.Header.Add(sidecarHeader, fixtureToken) },
		"coalesced token":  func(r *http.Request) { r.Header.Set(sidecarHeader, fixtureToken+","+fixtureToken) },
		"missing type":     func(r *http.Request) { r.Header.Del("Content-Type") },
		"duplicate type":   func(r *http.Request) { r.Header.Add("Content-Type", "application/json") },
		"compressed body":  func(r *http.Request) { r.Header.Set("Content-Encoding", "gzip") },
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			r := post(rawFixture)
			change(r)
			retry(t, run(f.adapter(t), r).ResponseRecorder)
			require.NotContains(t, f.calls, "publisher")
			require.Empty(t, f.store.claimed)
		})
	}
}

func TestSidecarAndClaimsAloneCannotAuthorizePublisher(t *testing.T) {
	f := newFixture(t)
	unsigned := strings.Replace(rawFixture, `"data":{`, `"publisher":"fixture-cdc-publisher","data":{`, 1)
	r := post(unsigned)
	r.Header.Set("X-Cdc-Publisher", f.cfg.Expected.Publisher)
	r.Header.Set("X-Cdc-Installation", f.cfg.Expected.Installation.String())
	retry(t, run(f.adapter(t), r).ResponseRecorder)
	require.Equal(t, []string{"sidecar", "publisher"}, f.calls)
	require.Empty(t, f.store.claimed)

	for name, change := range map[string]func(*PublisherProof){
		"wrong publisher":    func(p *PublisherProof) { p.Publisher = "other-fixture-publisher" },
		"wrong installation": func(p *PublisherProof) { p.Installation = uuid.New() },
		"wrong audience":     func(p *PublisherProof) { p.Audience = "other-fixture-audience" },
		"wrong component":    func(p *PublisherProof) { p.Component = "other-fixture-component" },
		"wrong topic":        func(p *PublisherProof) { p.Topic = "other-fixture-topic" },
		"wrong body":         func(p *PublisherProof) { p.BodySHA256 = sha256.Sum256([]byte(routedFixture)) },
		"empty proof":        func(p *PublisherProof) { *p = PublisherProof{} },
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			proof := f.proofs[rawFixture]
			change(&proof)
			f.proofs[rawFixture] = proof
			retry(t, run(f.adapter(t), post(rawFixture)).ResponseRecorder)
			require.Equal(t, []string{"sidecar", "publisher"}, f.calls)
			require.Empty(t, f.store.claimed)
		})
	}
}

func TestBindingMustMatchVerifiedScopeAndExactRowOrg(t *testing.T) {
	for name, answer := range map[string]func(*InstallationBinding) error{
		"unavailable":        func(*InstallationBinding) error { return fixtureFailure },
		"wrong installation": func(b *InstallationBinding) error { b.Key.Installation = uuid.New(); return nil },
		"wrong publisher":    func(b *InstallationBinding) error { b.Key.Publisher = "other-fixture-publisher"; return nil },
		"wrong org":          func(b *InstallationBinding) error { b.Key.Organization = uuid.New(); return nil },
		"missing instance":   func(b *InstallationBinding) error { b.Delivery.Instance = uuid.Nil; return nil },
		"missing app":        func(b *InstallationBinding) error { b.Delivery.ProviderApp = ""; return nil },
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			f.deps.ResolveBinding = func(_ context.Context, k BindingKey) (InstallationBinding, error) {
				require.Equal(t, f.binding.Key, k)
				b := f.binding
				return b, answer(&b)
			}
			retry(t, run(f.adapter(t), post(rawFixture)).ResponseRecorder)
			require.Empty(t, f.store.claimed)
		})
	}
	f := newFixture(t)
	wrongTenant := strings.Replace(rawFixture, orgText, uuid.NewString(), 1)
	f.attest(wrongTenant)
	f.deps.ResolveBinding = func(_ context.Context, key BindingKey) (InstallationBinding, error) {
		require.NotEqual(t, f.binding.Key.Organization, key.Organization)
		require.Equal(t, f.cfg.Expected, key.PublisherScope)
		return f.binding, nil // authentic publisher alone cannot select a tenant
	}
	retry(t, run(f.adapter(t), post(wrongTenant)).ResponseRecorder)
	require.Empty(t, f.store.claimed)
}

func TestWorkerCommitIsTheOnlySuccessBoundary(t *testing.T) {
	for _, status := range []delivery.Status{delivery.Delivered, delivery.Suppressed, delivery.Held, delivery.LegacyProcessed, "", "in_progress"} {
		t.Run("recorded:"+string(status), func(t *testing.T) {
			f := newFixture(t)
			f.store.claim.Recorded = status
			w := run(f.adapter(t), post(rawFixture)).ResponseRecorder
			if status == "" || status == "in_progress" {
				retry(t, w)
			} else {
				success(t, w)
			}
			require.Zero(t, f.store.finishes)
			require.Zero(t, f.effects.sends)
		})
	}
	for _, tc := range []struct {
		name       string
		set        func(*fixture)
		want       delivery.Status
		wantFinish int
		wantSends  int
	}{
		{"claim fails", func(f *fixture) { f.store.claimErr = fixtureFailure }, "", 0, 0},
		{"debit intent fails", func(f *fixture) { f.store.debitIntent = fixtureFailure }, "", 0, 0},
		{"delivered commits", func(*fixture) {}, delivery.Delivered, 1, 1},
		{"delivered commit fails", func(f *fixture) { f.store.finishErr = fixtureFailure }, "", 1, 1},
		{"suppression commits", func(f *fixture) { f.effects.state = delivery.Trial }, delivery.Suppressed, 1, 0},
		{"suppression commit fails", func(f *fixture) { f.effects.state, f.store.finishErr = delivery.Trial, fixtureFailure }, "", 1, 0},
		{"hold commits", func(f *fixture) { f.effects.sendErr = fixtureFailure }, delivery.Held, 1, 1},
		{"hold commit fails", func(f *fixture) { f.effects.sendErr, f.store.finishErr = fixtureFailure, fixtureFailure }, "", 1, 1},
		{"ambiguous intent with committed hold", func(f *fixture) { f.store.sendIntent = fixtureFailure }, delivery.Held, 1, 0},
		{"ambiguous intent without committed hold", func(f *fixture) { f.store.sendIntent, f.store.finishErr = fixtureFailure, fixtureFailure }, "", 1, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t)
			f.store.claim = delivery.Claim{Attempt: uuid.New()}
			tc.set(f)
			w := run(f.adapter(t), post(routedFixture)).ResponseRecorder
			if tc.want == "" {
				retry(t, w)
			} else {
				success(t, w)
			}
			require.Equal(t, tc.want, f.store.disposition.Status)
			require.Equal(t, tc.wantFinish, f.store.finishes)
			require.Equal(t, tc.wantSends, f.effects.sends)
		})
	}
}

// countingBody simulates streamed HTTP bytes without a network listener.
type countingBody struct {
	io.Reader
	n int
}

func (b *countingBody) Read(p []byte) (int, error) {
	n, err := b.Reader.Read(p)
	b.n += n
	return n, err
}

func (b *countingBody) Close() error { return nil }

type timeoutBody struct{}

func (timeoutBody) Read([]byte) (int, error) { return 0, os.ErrDeadlineExceeded }

func TestReadBoundsAndCancellation(t *testing.T) {
	f := newFixture(t)
	exactLimit := rawFixture + strings.Repeat(" ", maxBodyBytes-len(rawFixture))
	f.attest(exactLimit)
	success(t, run(f.adapter(t), post(exactLimit)).ResponseRecorder)

	for _, contentLength := range []int64{-1, maxBodyBytes * 4} {
		f := newFixture(t)
		r := post(rawFixture)
		body := &countingBody{Reader: strings.NewReader(strings.Repeat("x", 2*maxBodyBytes))}
		r.Body, r.ContentLength = body, contentLength
		retry(t, run(f.adapter(t), r).ResponseRecorder)
		if contentLength > 0 {
			require.Zero(t, body.n)
		} else {
			require.Equal(t, maxBodyBytes+1, body.n)
		}
		require.Empty(t, f.store.claimed)
	}
	for _, supported := range []bool{false, true} {
		f := newFixture(t)
		r := post(rawFixture)
		ctx, cancel := context.WithTimeout(r.Context(), time.Second)
		r = r.WithContext(ctx)
		body := &countingBody{Reader: timeoutBody{}}
		r.Body = body
		if supported {
			w := run(f.adapter(t), r)
			retry(t, w.ResponseRecorder)
			deadline, _ := ctx.Deadline()
			require.Equal(t, deadline, w.readDeadline)
		} else {
			// An unsupported writer must be refused without reading the body.
			body.Reader = strings.NewReader(rawFixture)
			w := httptest.NewRecorder()
			f.adapter(t).ServeHTTP(w, r)
			retry(t, w)
			require.Zero(t, body.n)
		}
		cancel()
		require.Equal(t, []string{"sidecar"}, f.calls)
		require.Empty(t, f.store.claimed)
	}
	f = newFixture(t)
	r := post(rawFixture)
	ctx, cancel := context.WithCancel(r.Context())
	f.store.claim = delivery.Claim{Attempt: uuid.New()}
	f.store.afterCommit = cancel
	retry(t, run(f.adapter(t), r.WithContext(ctx)).ResponseRecorder)
	require.Equal(t, delivery.Delivered, f.store.disposition.Status)
}

func TestSaturationRefusesWithoutReadingOrQueuing(t *testing.T) {
	f := newFixture(t)
	entered := make(chan struct{}, maxInFlight)
	gate := make(chan struct{}, maxInFlight)
	defer close(gate)
	f.deps.AuthenticateSidecar = func(ctx context.Context, _, _ string) error {
		select {
		case entered <- struct{}{}:
		default:
		}
		select {
		case <-ctx.Done():
		case <-gate:
		}
		return fixtureFailure
	}
	a := f.adapter(t)
	done := make(chan *recorder, maxInFlight)
	for range maxInFlight {
		go func() { done <- run(a, post(rawFixture)) }()
	}
	for range maxInFlight {
		select {
		case <-entered:
		case <-time.After(time.Second):
			t.Fatal("slot was not occupied")
		}
	}
	r := post(rawFixture)
	body := &countingBody{Reader: r.Body}
	r.Body = body
	ctx, cancel := context.WithTimeout(r.Context(), 100*time.Millisecond)
	defer cancel()
	w := run(a, r.WithContext(ctx)).ResponseRecorder
	retry(t, w)
	require.Equal(t, "close", w.Header().Get("Connection"))
	require.Empty(t, entered, "saturated delivery must not wait or start auth")
	require.Zero(t, body.n)

	// Shutdown the occupied fixture requests and prove they did not reach the worker.
	for range maxInFlight {
		gate <- struct{}{}
	}
	for range maxInFlight {
		retry(t, (<-done).ResponseRecorder)
	}
	require.Empty(t, f.store.claimed)
}
