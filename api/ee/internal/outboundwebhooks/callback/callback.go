// Package callback exercises the Cloud initial-delivery Dapr contract offline.
// It has no server registration and no deployed publisher authenticator.
package callback

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
)

const (
	// Route is a candidate path, not the pinned split or Core callback path.
	Route = "/dapr/ee/webhook-delivery/events"

	discoveryPath  = "/dapr/subscribe"
	sidecarHeader  = "Dapr-Api-Token"
	maxBodyBytes   = 256 << 10 // also the worker's evidence ceiling
	maxInFlight    = 4
	bodyReadBudget = 2 * time.Second
	handlingBudget = 5 * time.Second
)

// RouteBinding describes the logical delivery binding, not a broker queue or
// an installed Dapr app. The audience is specific to this EE callback.
type RouteBinding struct {
	Component string
	Topic     string
	Audience  string
}

type PublisherScope struct {
	RouteBinding
	Installation uuid.UUID
	Publisher    string
}

// FixtureConfig must be supplied explicitly. No route binding, audience,
// installation or publisher is inferred from the process or request.
type FixtureConfig struct {
	Expected PublisherScope
}

type PublisherProof struct {
	PublisherScope
	BodySHA256 [sha256.Size]byte
}

type BindingKey struct {
	PublisherScope
	Organization uuid.UUID
}

// InstallationBinding is read from a trusted registry. The key must be the
// stored key, not a copy of the lookup input attached to an unrelated row.
type InstallationBinding struct {
	Key      BindingKey
	Delivery delivery.Binding
}

type Dependencies struct {
	// AuthenticateSidecar checks the app callback credential for the EE audience.
	// Sidecar authentication is never proof of the broker publisher.
	AuthenticateSidecar func(ctx context.Context, audience, token string) error
	// VerifyPublisher must independently authenticate the eligible CDC outbox
	// record and its publisher, installation and delivery scope, and bind the
	// proof to these exact callback bytes. No request headers are passed to
	// this fixture port; the submitted body is not itself authority. No signed
	// wire format or broker attestation is selected here.
	VerifyPublisher func(ctx context.Context, body string) (PublisherProof, error)
	// ResolveBinding looks up the target in the stored installation/instance mapping.
	ResolveBinding func(context.Context, BindingKey) (InstallationBinding, error)
	// Worker must come from delivery.New. Its nil result means a disposition
	// (or exact legacy processed marker) is already durable.
	Worker *delivery.Worker
}

type Adapter struct {
	expected PublisherScope
	deps     Dependencies
	slots    chan struct{}
}

// New(nil, ...) creates a disabled adapter; its discovery is empty. A fixture
// with missing dependencies or an aliased Core/split contract is invalid.
func New(cfg *FixtureConfig, deps Dependencies) (*Adapter, error) {
	if cfg == nil {
		return &Adapter{}, nil
	}
	expected := cfg.Expected
	if !label(expected.Component) || !label(expected.Topic) || !label(expected.Audience) ||
		!label(expected.Publisher) || expected.Installation == uuid.Nil ||
		strings.EqualFold(expected.Component, "rabbitmq-pubsub") ||
		strings.EqualFold(expected.Topic, "kaiten.events.dlq") {
		return nil, errors.New("invalid dedicated EE CDC fixture binding")
	}
	if deps.AuthenticateSidecar == nil || deps.VerifyPublisher == nil || deps.ResolveBinding == nil || deps.Worker == nil {
		return nil, errors.New("EE CDC fixture requires sidecar auth, publisher verification, binding resolver and delivery worker")
	}
	return &Adapter{expected: expected, deps: deps, slots: make(chan struct{}, maxInFlight)}, nil
}

type Subscription struct {
	Component string `json:"pubsubname"`
	Topic     string `json:"topic"`
	Route     string `json:"route"`
}

// CandidateSubscriptions returns an offline discovery descriptor. It neither
// registers the route nor asserts sidecar, broker or installation readiness.
func (a *Adapter) CandidateSubscriptions() []Subscription {
	if a == nil || a.slots == nil {
		return []Subscription{}
	}
	return []Subscription{{Component: a.expected.Component, Topic: a.expected.Topic, Route: Route}}
}

func (a *Adapter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet && exactPath(r, discoveryPath) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if a == nil || a.slots == nil {
			_, _ = io.WriteString(w, "[]\n")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), handlingBudget)
		defer cancel()
		if !a.acquire() {
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = io.WriteString(w, "[]\n")
			return
		}
		defer a.release()
		if !a.authenticate(ctx, r) {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = io.WriteString(w, "[]\n")
			return
		}
		_ = json.NewEncoder(w).Encode(a.CandidateSubscriptions())
		return
	}

	// Use an explicit 503 on refusal, even if the response body is not read.
	// An empty 2xx or a route-level 404 is not a safe refusal for Dapr pub/sub.
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	if a.deliver(w, r) {
		_, _ = io.WriteString(w, "{\"status\":\"SUCCESS\"}\n")
		return
	}
	if r.ProtoMajor == 1 {
		// Do not wait to drain a rejected body for connection reuse before replying.
		w.Header().Set("Connection", "close")
	}
	w.WriteHeader(http.StatusServiceUnavailable)
	_, _ = io.WriteString(w, "{\"status\":\"RETRY\"}\n")
}

func (a *Adapter) deliver(w http.ResponseWriter, r *http.Request) bool {
	if r.Method != http.MethodPost || !exactPath(r, Route) || !a.acquire() {
		return false
	}
	defer a.release()
	ctx, cancel := context.WithTimeout(r.Context(), handlingBudget)
	defer cancel()
	if !a.authenticate(ctx, r) || !structuredJSON(r.Header) || r.Body == nil || r.ContentLength > maxBodyBytes {
		return false
	}
	readDeadline := time.Now().Add(bodyReadBudget)
	if deadline, _ := ctx.Deadline(); deadline.Before(readDeadline) {
		readDeadline = deadline
	}
	// Refuse rather than read unboundedly if the writer cannot bound socket reads.
	if err := http.NewResponseController(w).SetReadDeadline(readDeadline); err != nil {
		return false
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	if err != nil || ctx.Err() != nil {
		return false
	}
	work, err := parseEvent(body, a.expected.RouteBinding)
	if err != nil || ctx.Err() != nil {
		return false
	}
	proof, err := a.deps.VerifyPublisher(ctx, string(body))
	if err != nil || ctx.Err() != nil || proof.PublisherScope != a.expected || proof.BodySHA256 != sha256.Sum256(body) {
		return false
	}
	key := BindingKey{PublisherScope: proof.PublisherScope, Organization: work.Organization}
	binding, err := a.deps.ResolveBinding(ctx, key)
	if err != nil || ctx.Err() != nil || binding.Key != key || !validBinding(binding.Delivery) {
		return false
	}
	work.Binding = binding.Delivery
	return a.deps.Worker.Deliver(ctx, work) == nil && ctx.Err() == nil
}

func (a *Adapter) acquire() bool {
	if a == nil || a.slots == nil {
		return false
	}
	select {
	case a.slots <- struct{}{}:
		return true
	default:
		return false
	}
}

func (a *Adapter) release() { <-a.slots }

func (a *Adapter) authenticate(ctx context.Context, r *http.Request) bool {
	values := r.Header.Values(sidecarHeader)
	if ctx.Err() != nil || len(values) != 1 || len(values[0]) == 0 || len(values[0]) > 4096 ||
		strings.ContainsAny(values[0], ", \t\r\n") {
		return false
	}
	return a.deps.AuthenticateSidecar(ctx, a.expected.Audience, values[0]) == nil && ctx.Err() == nil
}

func exactPath(r *http.Request, want string) bool {
	return r.URL.EscapedPath() == want && r.URL.RawQuery == "" && !r.URL.ForceQuery
}

func structuredJSON(h http.Header) bool {
	types := h.Values("Content-Type")
	if len(types) != 1 || len(h.Values("Content-Encoding")) != 0 {
		return false
	}
	mediaType, params, err := mime.ParseMediaType(types[0])
	if err != nil || (mediaType != "application/json" && mediaType != "application/cloudevents+json") {
		return false
	}
	return len(params) == 0 || (len(params) == 1 && strings.EqualFold(params["charset"], "utf-8"))
}

func label(s string) bool { return id(s) && strings.TrimSpace(s) == s }

func id(s string) bool {
	return s != "" && len(s) <= 255 && utf8.ValidString(s) && !strings.ContainsRune(s, 0)
}

func validBinding(b delivery.Binding) bool {
	return b.VendorOrganization != uuid.Nil && b.Instance != uuid.Nil && b.Deployment != uuid.Nil &&
		b.Entitlement != uuid.Nil && label(b.ProviderApp)
}
