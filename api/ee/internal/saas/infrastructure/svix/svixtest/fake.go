// Package svixtest is a fake of the part of the Svix API saas-api calls, for
// unit tests: one application's endpoints, their secrets and transformations,
// its messages, each message's delivery to each endpoint, and the attempts of
// those deliveries.
//
// It answers the way Svix does -- lists newest first (destinations by
// ascending endpoint id), a page at a time, honouring limit, iterator,
// endpoint_id, with_msg and with_content, and an endpoint addressed by its id
// or its uid -- and records every request, so a test can assert what was sent
// and in which order. A request it does not serve fails the test.
//
// Endpoints are the exception to the order: the fake lists them as they were
// added, where Svix lists the newest first.
//
// endpoint_id filters by the endpoint's id only: whether Svix also takes a
// uid there is not documented, so the fake does not.
package svixtest

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"
)

// PageSize is how many items Svix lists when a request sets no limit.
const PageSize = 50

// MaxPageSize is the largest limit Svix takes: it answers 422 to a larger one.
const MaxPageSize = 250

// Start is the instant the fake's clock starts at: the first write it serves
// is stamped one second after it, the next two seconds after, and so on.
var Start = time.Date(2026, time.November, 26, 9, 0, 0, 0, time.UTC)

// Request is one request the fake received.
type Request struct {
	Method string
	// Path is relative to the application, e.g. /endpoint/ep_1, or the whole
	// path for a request outside it.
	Path  string
	Query url.Values
	Body  []byte
}

// String is the request as METHOD path, the form Force takes.
func (r Request) String() string { return r.Method + " " + r.Path }

// Transformation is an endpoint's transformation as the fake holds it.
type Transformation struct {
	Code    string
	Enabled bool
}

// Delivery is a message's delivery to one endpoint: the message-level status
// Svix reports for that endpoint.
type Delivery struct {
	MsgID       string
	Status      models.MessageStatus
	NextAttempt *time.Time
}

type forced struct {
	status int
	body   string
	// afterServing serves the request, its effects included, before
	// answering with status and body.
	afterServing bool
	// spared is how many more matching requests are served as usual before
	// the answer is forced.
	spared int
}

// Server is the fake. Seed it with the Add methods before the code under test
// runs, and read it back with the accessors after.
type Server struct {
	// AppID is the one application the fake serves.
	AppID string

	t testing.TB

	mu              sync.Mutex
	clock           time.Time
	created         int
	endpoints       []models.EndpointOut // in creation order
	secrets         map[string]string
	transformations map[string]Transformation
	messages        []models.MessageOut                   // newest first
	deliveries      map[string][]Delivery                 // by endpoint id, newest message first
	attempts        map[string][]models.MessageAttemptOut // by endpoint id, newest first
	forced          map[string]forced
	ignoredQuery    map[string]bool
	requests        []Request
}

// New returns an empty fake serving appID.
func New(t testing.TB, appID string) *Server {
	t.Helper()
	return &Server{
		AppID:           appID,
		t:               t,
		clock:           Start,
		secrets:         make(map[string]string),
		transformations: make(map[string]Transformation),
		deliveries:      make(map[string][]Delivery),
		attempts:        make(map[string][]models.MessageAttemptOut),
		forced:          make(map[string]forced),
		ignoredQuery:    make(map[string]bool),
	}
}

// AddEndpoint adds an endpoint. Its secret is whsec_<id>.
func (s *Server) AddEndpoint(endpoint models.EndpointOut) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.endpoints = append(s.endpoints, endpoint)
	s.secrets[endpoint.Id] = "whsec_" + endpoint.Id
}

// SetTransformation sets an endpoint's transformation, as a transformation
// patch that ran before the test would have.
func (s *Server) SetTransformation(endpointID string, transformation Transformation) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.transformations[endpointID] = transformation
}

// AddMessage adds a message, kept in Svix's order: newest first.
func (s *Server) AddMessage(message models.MessageOut) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.messages = insertNewestFirst(s.messages, message, func(m models.MessageOut) time.Time { return m.Timestamp })
}

// AddDelivery records that a message was sent to an endpoint, with the status
// Svix reports for it there. The message must have been added first.
func (s *Server) AddDelivery(endpointID string, delivery Delivery) {
	s.mu.Lock()
	defer s.mu.Unlock()
	timestamp := func(d Delivery) time.Time { return s.messageLocked(d.MsgID).Timestamp }
	s.deliveries[endpointID] = insertNewestFirst(s.deliveries[endpointID], delivery, timestamp)
}

// AddAttempt adds a delivery attempt, kept newest first per endpoint. An
// empty StatusText is derived from Status, since the SDK refuses to decode one.
func (s *Server) AddAttempt(attempt models.MessageAttemptOut) {
	if attempt.StatusText == "" {
		attempt.StatusText = statusText(attempt.Status)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.attempts[attempt.EndpointId] = insertNewestFirst(s.attempts[attempt.EndpointId], attempt, func(a models.MessageAttemptOut) time.Time { return a.Timestamp })
}

// Force makes every request matching "METHOD path" (path relative to the
// application, as Request.String prints it) answer with status and body
// instead of being served. An empty body becomes a Svix-shaped error.
func (s *Server) Force(request string, status int, body string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if body == "" {
		body = fmt.Sprintf(`{"code":"forced","detail":"forced %d"}`, status)
	}
	s.forced[request] = forced{status: status, body: body}
}

// ForceAfter serves the first served requests matching "METHOD path" as usual
// and answers every later one with status and body, as Force does: a listing
// whose first pages arrive and whose next one fails.
func (s *Server) ForceAfter(request string, served, status int, body string) {
	s.Force(request, status, body)
	s.mu.Lock()
	defer s.mu.Unlock()
	f := s.forced[request]
	f.spared = served
	s.forced[request] = f
}

// FailAfterServing makes every request matching "METHOD path" take effect, as
// it would if served, and then answer with status and body: a Svix that
// applied a write and failed to say so, as a timeout after the request was
// sent or a 5xx after the write leave it. An empty body becomes a Svix-shaped
// error.
func (s *Server) FailAfterServing(request string, status int, body string) {
	s.Force(request, status, body)
	s.mu.Lock()
	defer s.mu.Unlock()
	f := s.forced[request]
	f.afterServing = true
	s.forced[request] = f
}

// IgnoreQuery makes the fake serve every request as if it did not carry the
// named query parameter, as a Svix server that does not implement an option
// does. The parameter is still recorded in Requests.
func (s *Server) IgnoreQuery(name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ignoredQuery[name] = true
}

// Unforce serves a request Force had made fail again.
func (s *Server) Unforce(request string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.forced, request)
}

// Requests returns every request received so far, in order.
func (s *Server) Requests() []Request {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.requests)
}

// RequestLines returns every request received so far as METHOD path.
func (s *Server) RequestLines() []string {
	var lines []string
	for _, r := range s.Requests() {
		lines = append(lines, r.String())
	}
	return lines
}

// Endpoint returns the endpoint with this id as the fake now holds it.
func (s *Server) Endpoint(id string) (models.EndpointOut, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := s.endpointIndexLocked(id)
	if i < 0 {
		return models.EndpointOut{}, false
	}
	return s.endpoints[i], true
}

// TransformationOf returns an endpoint's transformation; the zero value when
// none was ever set.
func (s *Server) TransformationOf(endpointID string) Transformation {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.transformations[endpointID]
}

// Client starts the fake and returns a Svix client pointed at it. The
// client's retry schedule is emptied so a 5xx costs exactly one request.
func (s *Server) Client() *svix.Svix {
	s.t.Helper()

	server := httptest.NewServer(s.handler())
	s.t.Cleanup(server.Close)

	serverURL, err := url.Parse(server.URL)
	if err != nil {
		s.t.Fatalf("parse fake Svix URL: %v", err)
	}
	client, err := svix.New("testsk_fake", &svix.SvixOptions{ServerUrl: serverURL, RetrySchedule: &[]time.Duration{}})
	if err != nil {
		s.t.Fatalf("create Svix client: %v", err)
	}
	return client
}

func (s *Server) handler() http.Handler {
	app := "/api/v1/app/" + s.AppID
	mux := http.NewServeMux()

	mux.HandleFunc("GET "+app+"/endpoint", s.listEndpoints)
	mux.HandleFunc("POST "+app+"/endpoint", s.createEndpoint)
	mux.HandleFunc("GET "+app+"/endpoint/{id}", s.withEndpoint(s.getEndpoint))
	mux.HandleFunc("PUT "+app+"/endpoint/{id}", s.withEndpoint(s.updateEndpoint))
	mux.HandleFunc("PATCH "+app+"/endpoint/{id}", s.withEndpoint(s.patchEndpoint))
	mux.HandleFunc("DELETE "+app+"/endpoint/{id}", s.withEndpoint(s.deleteEndpoint))
	mux.HandleFunc("GET "+app+"/endpoint/{id}/secret", s.withEndpoint(s.getSecret))
	mux.HandleFunc("GET "+app+"/endpoint/{id}/transformation", s.withEndpoint(s.getTransformation))
	mux.HandleFunc("PATCH "+app+"/endpoint/{id}/transformation", s.withEndpoint(s.patchTransformation))
	mux.HandleFunc("GET "+app+"/endpoint/{id}/msg", s.withEndpoint(s.listAttemptedMessages))
	mux.HandleFunc("GET "+app+"/msg/{msgID}", s.withMessage(s.getMessage))
	mux.HandleFunc("GET "+app+"/msg/{msgID}/endpoint", s.withMessage(s.listAttemptedDestinations))
	mux.HandleFunc("POST "+app+"/msg/{msgID}/endpoint/{id}/resend", s.withMessage(s.resend))
	mux.HandleFunc("GET "+app+"/attempt/endpoint/{id}", s.withEndpoint(s.listAttemptsByEndpoint))
	mux.HandleFunc("GET "+app+"/attempt/msg/{msgID}", s.withMessage(s.listAttemptsByMessage))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		s.t.Errorf("unexpected Svix request: %s %s", r.Method, r.URL.Path)
		writeError(w, http.StatusNotFound)
	})

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			s.t.Errorf("read fake Svix request body: %v", err)
		}
		r.Body = io.NopCloser(bytes.NewReader(body))

		request := Request{Method: r.Method, Path: strings.TrimPrefix(r.URL.Path, app), Query: r.URL.Query(), Body: body}
		s.mu.Lock()
		s.requests = append(s.requests, request)
		f, isForced := s.forced[request.String()]
		if isForced && f.spared > 0 {
			f.spared--
			s.forced[request.String()] = f
			isForced = false
		}
		query := r.URL.Query()
		for name := range s.ignoredQuery {
			query.Del(name)
		}
		s.mu.Unlock()
		r.URL.RawQuery = query.Encode()

		if isForced {
			if f.afterServing {
				mux.ServeHTTP(httptest.NewRecorder(), r)
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(f.status)
			_, _ = io.WriteString(w, f.body)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

// withEndpoint answers 404 for an endpoint the fake does not hold. An
// endpoint addressed by its uid is served as if addressed by its id, as Svix
// does.
func (s *Server) withEndpoint(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		i := slices.IndexFunc(s.endpoints, func(e models.EndpointOut) bool {
			return e.Id == r.PathValue("id") || (e.Uid != nil && *e.Uid == r.PathValue("id"))
		})
		var id string
		if i >= 0 {
			id = s.endpoints[i].Id
		}
		s.mu.Unlock()
		if i < 0 {
			writeError(w, http.StatusNotFound)
			return
		}
		r.SetPathValue("id", id)
		next(w, r)
	}
}

// withMessage answers 404 for a message the fake does not hold.
func (s *Server) withMessage(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		_, ok := s.findMessageLocked(r.PathValue("msgID"))
		s.mu.Unlock()
		if !ok {
			writeError(w, http.StatusNotFound)
			return
		}
		next(w, r)
	}
}

func (s *Server) listEndpoints(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	endpoints := slices.Clone(s.endpoints)
	s.mu.Unlock()

	data, next, done, ok := page(w, r, endpoints, func(e models.EndpointOut) string { return e.Id })
	if !ok {
		return
	}
	s.writeJSON(w, http.StatusOK, models.ListResponseEndpointOut{Data: data, Done: done, Iterator: next})
}

func (s *Server) createEndpoint(w http.ResponseWriter, r *http.Request) {
	var in models.EndpointIn
	if !s.decode(w, r, &in) {
		return
	}

	s.mu.Lock()
	s.created++
	now := s.tickLocked()
	endpoint := models.EndpointOut{
		Id:          fmt.Sprintf("ep_%d", s.created),
		Url:         in.Url,
		FilterTypes: in.FilterTypes,
		Channels:    in.Channels,
		Disabled:    in.Disabled,
		Uid:         in.Uid,
		CreatedAt:   now,
		UpdatedAt:   now,
		Version:     1,
	}
	if in.Description != nil {
		endpoint.Description = *in.Description
	}
	if in.Metadata != nil {
		endpoint.Metadata = *in.Metadata
	}
	s.endpoints = append(s.endpoints, endpoint)
	s.secrets[endpoint.Id] = "whsec_" + endpoint.Id
	s.mu.Unlock()

	s.writeJSON(w, http.StatusCreated, endpoint)
}

func (s *Server) getEndpoint(w http.ResponseWriter, r *http.Request) {
	endpoint, _ := s.Endpoint(r.PathValue("id"))
	s.writeJSON(w, http.StatusOK, endpoint)
}

// updateEndpoint replaces the endpoint, as Svix's PUT does: every field the
// body leaves out is cleared.
func (s *Server) updateEndpoint(w http.ResponseWriter, r *http.Request) {
	var in models.EndpointUpdate
	if !s.decode(w, r, &in) {
		return
	}

	s.mu.Lock()
	i := s.endpointIndexLocked(r.PathValue("id"))
	old := s.endpoints[i]
	endpoint := models.EndpointOut{
		Id:          old.Id,
		Url:         in.Url,
		FilterTypes: in.FilterTypes,
		Channels:    in.Channels,
		Disabled:    in.Disabled,
		Uid:         in.Uid,
		CreatedAt:   old.CreatedAt,
		UpdatedAt:   s.tickLocked(),
		Version:     old.Version,
	}
	if in.Description != nil {
		endpoint.Description = *in.Description
	}
	if in.Metadata != nil {
		endpoint.Metadata = *in.Metadata
	}
	s.endpoints[i] = endpoint
	s.mu.Unlock()

	s.writeJSON(w, http.StatusOK, endpoint)
}

// patchEndpoint changes the fields the body names and nothing else, as
// Svix's PATCH does.
func (s *Server) patchEndpoint(w http.ResponseWriter, r *http.Request) {
	var in struct {
		URL         *string            `json:"url"`
		FilterTypes *[]string          `json:"filterTypes"`
		Channels    *[]string          `json:"channels"`
		Disabled    *bool              `json:"disabled"`
		Description *string            `json:"description"`
		UID         *string            `json:"uid"`
		Metadata    *map[string]string `json:"metadata"`
	}
	if !s.decode(w, r, &in) {
		return
	}

	s.mu.Lock()
	i := s.endpointIndexLocked(r.PathValue("id"))
	endpoint := s.endpoints[i]
	if in.URL != nil {
		endpoint.Url = *in.URL
	}
	if in.FilterTypes != nil {
		endpoint.FilterTypes = *in.FilterTypes
	}
	if in.Channels != nil {
		endpoint.Channels = *in.Channels
	}
	if in.Disabled != nil {
		endpoint.Disabled = in.Disabled
	}
	if in.Description != nil {
		endpoint.Description = *in.Description
	}
	if in.UID != nil {
		endpoint.Uid = in.UID
	}
	if in.Metadata != nil {
		endpoint.Metadata = *in.Metadata
	}
	endpoint.UpdatedAt = s.tickLocked()
	s.endpoints[i] = endpoint
	s.mu.Unlock()

	s.writeJSON(w, http.StatusOK, endpoint)
}

func (s *Server) deleteEndpoint(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	i := s.endpointIndexLocked(r.PathValue("id"))
	s.endpoints = slices.Delete(s.endpoints, i, i+1)
	s.mu.Unlock()

	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) getSecret(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	secret := s.secrets[r.PathValue("id")]
	s.mu.Unlock()

	s.writeJSON(w, http.StatusOK, models.EndpointSecretOut{Key: secret})
}

func (s *Server) getTransformation(w http.ResponseWriter, r *http.Request) {
	transformation := s.TransformationOf(r.PathValue("id"))
	out := models.EndpointTransformationOut{Enabled: &transformation.Enabled}
	if transformation.Code != "" {
		out.Code = &transformation.Code
	}
	s.writeJSON(w, http.StatusOK, out)
}

// patchTransformation changes the fields the body names, as Svix does, and
// answers 204.
func (s *Server) patchTransformation(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Code    *string `json:"code"`
		Enabled *bool   `json:"enabled"`
	}
	if !s.decode(w, r, &in) {
		return
	}

	s.mu.Lock()
	id := r.PathValue("id")
	transformation := s.transformations[id]
	if in.Code != nil {
		transformation.Code = *in.Code
	}
	if in.Enabled != nil {
		transformation.Enabled = *in.Enabled
	}
	s.transformations[id] = transformation
	s.mu.Unlock()

	w.WriteHeader(http.StatusNoContent)
}

// listAttemptedMessages lists the messages sent to an endpoint, newest first,
// each with its status for that endpoint.
func (s *Server) listAttemptedMessages(w http.ResponseWriter, r *http.Request) {
	withContent := r.URL.Query().Get("with_content") != "false"

	s.mu.Lock()
	var messages []models.EndpointMessageOut
	for _, delivery := range s.deliveries[r.PathValue("id")] {
		m := s.messageLocked(delivery.MsgID)
		out := models.EndpointMessageOut{
			Id:          m.Id,
			EventId:     m.EventId,
			EventType:   m.EventType,
			Timestamp:   m.Timestamp,
			Status:      delivery.Status,
			StatusText:  statusText(delivery.Status),
			NextAttempt: delivery.NextAttempt,
		}
		if withContent {
			out.Payload = m.Payload
		}
		messages = append(messages, out)
	}
	s.mu.Unlock()

	data, next, done, ok := page(w, r, messages, func(m models.EndpointMessageOut) string { return m.Id })
	if !ok {
		return
	}
	s.writeJSON(w, http.StatusOK, models.ListResponseEndpointMessageOut{Data: data, Done: done, Iterator: next})
}

func (s *Server) getMessage(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	message := s.messageLocked(r.PathValue("msgID"))
	s.mu.Unlock()

	if r.URL.Query().Get("with_content") == "false" {
		message.Payload = nil
	}
	s.writeJSON(w, http.StatusOK, message)
}

// listAttemptedDestinations lists the endpoints a message was sent to, by
// ascending endpoint id, as Svix does.
func (s *Server) listAttemptedDestinations(w http.ResponseWriter, r *http.Request) {
	msgID := r.PathValue("msgID")

	s.mu.Lock()
	var destinations []models.MessageEndpointOut
	for _, endpoint := range s.endpoints {
		i := slices.IndexFunc(s.deliveries[endpoint.Id], func(d Delivery) bool { return d.MsgID == msgID })
		if i < 0 {
			continue
		}
		delivery := s.deliveries[endpoint.Id][i]
		destinations = append(destinations, models.MessageEndpointOut{
			Id:          endpoint.Id,
			Url:         endpoint.Url,
			CreatedAt:   endpoint.CreatedAt,
			UpdatedAt:   endpoint.UpdatedAt,
			Disabled:    endpoint.Disabled,
			FilterTypes: endpoint.FilterTypes,
			Status:      delivery.Status,
			StatusText:  statusText(delivery.Status),
			NextAttempt: delivery.NextAttempt,
			Version:     endpoint.Version,
		})
	}
	s.mu.Unlock()

	slices.SortFunc(destinations, func(a, b models.MessageEndpointOut) int { return strings.Compare(a.Id, b.Id) })
	data, next, done, ok := page(w, r, destinations, func(d models.MessageEndpointOut) string { return d.Id })
	if !ok {
		return
	}
	s.writeJSON(w, http.StatusOK, models.ListResponseMessageEndpointOut{Data: data, Done: done, Iterator: next})
}

// resend accepts the resend and answers 202 with an empty object, as Svix
// documents. It records nothing beyond the request: a test that needs the
// manual attempt the resend would cause adds it.
func (s *Server) resend(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.Endpoint(r.PathValue("id")); !ok {
		writeError(w, http.StatusNotFound)
		return
	}
	s.writeJSON(w, http.StatusAccepted, models.EmptyResponse{})
}

func (s *Server) listAttemptsByEndpoint(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	attempts := slices.Clone(s.attempts[r.PathValue("id")])
	s.mu.Unlock()

	data, next, done, ok := page(w, r, attempts, func(a models.MessageAttemptOut) string { return a.Id })
	if !ok {
		return
	}
	if r.URL.Query().Get("with_msg") == "true" {
		data = s.withMessages(data)
	}
	s.writeJSON(w, http.StatusOK, models.ListResponseMessageAttemptOut{Data: data, Done: done, Iterator: next})
}

// listAttemptsByMessage lists a message's attempts, newest first, to the
// endpoint endpoint_id names, or to every endpoint without it.
func (s *Server) listAttemptsByMessage(w http.ResponseWriter, r *http.Request) {
	msgID := r.PathValue("msgID")
	endpointID := r.URL.Query().Get("endpoint_id")

	s.mu.Lock()
	var attempts []models.MessageAttemptOut
	for id, list := range s.attempts {
		if endpointID != "" && id != endpointID {
			continue
		}
		for _, attempt := range list {
			if attempt.MsgId == msgID {
				attempts = append(attempts, attempt)
			}
		}
	}
	s.mu.Unlock()

	slices.SortStableFunc(attempts, func(a, b models.MessageAttemptOut) int { return b.Timestamp.Compare(a.Timestamp) })
	data, next, done, ok := page(w, r, attempts, func(a models.MessageAttemptOut) string { return a.Id })
	if !ok {
		return
	}
	s.writeJSON(w, http.StatusOK, models.ListResponseMessageAttemptOut{Data: data, Done: done, Iterator: next})
}

// withMessages returns the attempts carrying their message, as Svix Cloud
// inlines it for with_msg: all of it but the payload.
func (s *Server) withMessages(attempts []models.MessageAttemptOut) []models.MessageAttemptOut {
	s.mu.Lock()
	defer s.mu.Unlock()

	inlined := make([]models.MessageAttemptOut, len(attempts))
	for i, attempt := range attempts {
		if message, ok := s.findMessageLocked(attempt.MsgId); ok {
			message.Payload = nil
			attempt.Msg = &message
		}
		inlined[i] = attempt
	}
	return inlined
}

func (s *Server) tickLocked() time.Time {
	s.clock = s.clock.Add(time.Second)
	return s.clock
}

func (s *Server) endpointIndexLocked(id string) int {
	return slices.IndexFunc(s.endpoints, func(e models.EndpointOut) bool { return e.Id == id })
}

func (s *Server) findMessageLocked(id string) (models.MessageOut, bool) {
	i := slices.IndexFunc(s.messages, func(m models.MessageOut) bool { return m.Id == id })
	if i < 0 {
		return models.MessageOut{}, false
	}
	return s.messages[i], true
}

func (s *Server) messageLocked(id string) models.MessageOut {
	message, ok := s.findMessageLocked(id)
	if !ok {
		s.t.Fatalf("svixtest: no message %s; add it before its deliveries", id)
	}
	return message
}

func (s *Server) decode(w http.ResponseWriter, r *http.Request, into any) bool {
	if err := json.NewDecoder(r.Body).Decode(into); err != nil {
		s.t.Errorf("decode fake Svix request %s %s: %v", r.Method, r.URL.Path, err)
		writeError(w, http.StatusUnprocessableEntity)
		return false
	}
	return true
}

func (s *Server) writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		s.t.Errorf("encode fake Svix response: %v", err)
	}
}

func writeError(w http.ResponseWriter, status int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = fmt.Fprintf(w, `{"code":"%d","detail":"%s"}`, status, http.StatusText(status))
}

// page answers a list request the way Svix does: at most limit items
// (PageSize when the request sets none), starting after the item the iterator
// names, and whether the listing ends with them. The iterator it returns names
// the last item of the page, on the last page too: only a page with no item
// has none, so what says a listing is over is done. A limit above MaxPageSize
// is answered 422, and ok is then false.
func page[T any](w http.ResponseWriter, r *http.Request, items []T, id func(T) string) (data []T, next *string, done, ok bool) {
	limit := PageSize
	if n, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil {
		limit = n
	}
	if limit > MaxPageSize {
		writeError(w, http.StatusUnprocessableEntity)
		return nil, nil, false, false
	}

	start := 0
	if iterator := r.URL.Query().Get("iterator"); iterator != "" {
		start = slices.IndexFunc(items, func(item T) bool { return id(item) == iterator }) + 1
	}

	end := min(start+limit, len(items))
	data = slices.Clone(items[start:end])
	if len(data) > 0 {
		last := id(data[len(data)-1])
		next = &last
	}
	return data, next, end == len(items), true
}

// insertNewestFirst inserts item after every item at least as new, so items
// stay newest first and equal timestamps keep their insertion order.
func insertNewestFirst[T any](items []T, item T, at func(T) time.Time) []T {
	i := slices.IndexFunc(items, func(existing T) bool { return at(existing).Before(at(item)) })
	if i < 0 {
		return append(items, item)
	}
	return slices.Insert(items, i, item)
}

func statusText(status models.MessageStatus) models.MessageStatusText {
	switch status {
	case models.MESSAGESTATUS_SUCCESS:
		return models.MESSAGESTATUSTEXT_SUCCESS
	case models.MESSAGESTATUS_FAIL:
		return models.MESSAGESTATUSTEXT_FAIL
	case models.MESSAGESTATUS_SENDING:
		return models.MESSAGESTATUSTEXT_SENDING
	case models.MESSAGESTATUS_CANCELED:
		return models.MESSAGESTATUSTEXT_CANCELED
	default:
		return models.MESSAGESTATUSTEXT_PENDING
	}
}
