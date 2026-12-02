package delivery

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"regexp"
	"strings"

	"github.com/google/uuid"
)

// EventEvidence is the version of an authenticated outbox row retained by the
// SaaS journal. The data field contains the original JSON object, not a second
// event envelope. Headers are known Core outbox metadata, never HTTP headers.
type EventEvidence struct {
	ID             string            `json:"id"`
	OrganizationID string            `json:"organization_id"`
	EventName      string            `json:"event_name"`
	EventType      string            `json:"event_type"`
	Data           string            `json:"data"`
	Headers        map[string]string `json:"headers,omitempty"`
}

var (
	errSvixSend   = errors.New("Svix webhook send unavailable or outcome unverified")
	sendToken     = regexp.MustCompile(`^[A-Za-z0-9._~+/-]+=*$`)
	sendEventType = regexp.MustCompile(`^com[.]kaiten[.][a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)*[.]v[1-9][0-9]*[.][a-z][a-z0-9_]*$`)
	sentMessageID = regexp.MustCompile(`^msg_[A-Za-z0-9_-]{1,128}$`)
	traceParent   = regexp.MustCompile(`^00-[a-f0-9]{32}-[a-f0-9]{16}-[a-f0-9]{2}$`)
)

// SvixSendConfig must come from the deployment's audited provider registry.
// TokenSHA256 independently pins the dedicated environment token; it is not
// an app grant. The exact instance/app relationship is checked independently
// by the worker's fresh commercial authority before the network call.
type SvixSendConfig struct {
	Origin, Token string
	TokenSHA256   [sha256.Size]byte
	Organization  uuid.UUID
	Binding       Binding
}

type SvixSender struct {
	url          string
	organization uuid.UUID
	binding      Binding
	authenticate func(*http.Request)
	client       *http.Client
}

// NewSvixSender is inert. Only a Worker with an already committed Send intent
// can dispatch. Configure its debit port and the actual provider registry in
// the composition root; this constructor does not confer either authority.
func NewSvixSender(cfg SvixSendConfig) (*SvixSender, error) {
	switch cfg.Origin {
	case "https://api.svix.com", "https://api.us.svix.com", "https://api.eu.svix.com", "https://api.in.svix.com", "https://api.ca.svix.com", "https://api.au.svix.com":
	default:
		return nil, errSvixSend
	}
	b := cfg.Binding
	if cfg.Organization == uuid.Nil || cfg.Organization.String() != b.ProviderApp || b.VendorOrganization == uuid.Nil ||
		b.Deployment == uuid.Nil || b.Instance == uuid.Nil || b.Entitlement == uuid.Nil ||
		len(cfg.Token) < 16 || len(cfg.Token) > 4096 || !sendToken.MatchString(cfg.Token) || sha256.Sum256([]byte(cfg.Token)) != cfg.TokenSHA256 {
		return nil, errSvixSend
	}
	protocols := new(http.Protocols)
	protocols.SetHTTP1(true)
	token := cfg.Token
	return &SvixSender{
		url:          cfg.Origin + "/api/v1/app/" + b.ProviderApp + "/msg?with_content=false",
		organization: cfg.Organization, binding: b,
		authenticate: func(req *http.Request) { req.Header.Set("Authorization", "Bearer "+token) },
		client: &http.Client{
			Timeout: callLimit,
			Transport: &http.Transport{
				Protocols:              protocols,
				DialContext:            (&net.Dialer{Timeout: callLimit}).DialContext,
				TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12},
				TLSHandshakeTimeout:    callLimit,
				ResponseHeaderTimeout:  callLimit,
				DisableKeepAlives:      true,
				DisableCompression:     true,
				MaxResponseHeaderBytes: 16 << 10,
			},
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}, nil
}

func (s *SvixSender) Send(ctx context.Context, work Work, attempt uuid.UUID) (SendResult, error) {
	if s == nil || s.client == nil || ctx.Err() != nil || !work.valid() || attempt == uuid.Nil ||
		work.Organization != s.organization || work.Binding != s.binding {
		return SendUnknown, errSvixSend
	}
	permit, _ := ctx.Value(sendAdmissionKey{}).(*sendAdmission)
	if permit == nil || permit.binding != work.Binding || permit.key != work.Key || permit.attempt != attempt ||
		permit.body != sha256.Sum256(work.Envelope) || permit.used.Load() || !permit.now().Before(permit.startBy) {
		return SendUnknown, errSvixSend
	}
	var event EventEvidence
	if json.Unmarshal(work.Envelope, &event) != nil || event.ID != work.MessageID || event.OrganizationID != work.InboxOrganization ||
		!validID(event.EventName) || !sendEventType.MatchString(event.EventType) {
		return SendUnknown, errSvixSend
	}
	data := bytes.TrimSpace([]byte(event.Data))
	if len(data) == 0 || data[0] != '{' || !json.Valid(data) {
		return SendUnknown, errSvixSend
	}
	body, err := json.Marshal(struct {
		EventID   string         `json:"eventId"`
		EventType string         `json:"eventType"`
		Payload   map[string]any `json:"payload"`
	}{event.ID, event.EventType, messagePayload(event, data)})
	if err != nil {
		return SendUnknown, errSvixSend
	}
	// Pass deadline and cancellation, not the private permit or caller values.
	req, err := http.NewRequestWithContext(effectContext{ctx}, http.MethodPost, s.url, bytes.NewReader(body))
	if err != nil {
		return SendUnknown, errSvixSend
	}
	req.GetBody = nil // no transport replay even though there is a stable reference
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", "kaiten-send-"+attempt.String())
	s.authenticate(req)
	if ctx.Err() != nil || !permit.now().Before(permit.startBy) || !permit.used.CompareAndSwap(false, true) {
		return SendUnknown, errSvixSend
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return SendUnknown, errSvixSend
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity:
		return SendRefused, nil
	case http.StatusCreated:
		// Check the same event ID/type instead of treating an arbitrary success
		// response or a conflict as evidence of accepted work.
	default:
		return SendUnknown, errSvixSend
	}
	const maxReply = 8 << 10
	reply, err := io.ReadAll(io.LimitReader(resp.Body, maxReply+1))
	var accepted struct {
		ID        string `json:"id"`
		EventID   string `json:"eventId"`
		EventType string `json:"eventType"`
	}
	if err != nil || ctx.Err() != nil || len(reply) > maxReply || json.Unmarshal(reply, &accepted) != nil ||
		!sentMessageID.MatchString(accepted.ID) || accepted.EventID != event.ID || accepted.EventType != event.EventType {
		return SendUnknown, errSvixSend
	}
	return SendAccepted, nil
}

func messagePayload(event EventEvidence, data []byte) map[string]any {
	payload := map[string]any{"name": event.EventName, "type": event.EventType, "data": json.RawMessage(data)}
	if len(event.Headers) > 0 {
		headers := ProjectOutboxHeaders(event.Headers)
		if len(headers) > 0 {
			payload["headers"] = headers
		}
	}
	return payload
}

// ProjectOutboxHeaders preserves known Core audit/trace metadata only. Never
// copy the raw CloudEvent headers or arbitrary baggage to a tenant webhook.
func ProjectOutboxHeaders(headers map[string]string) map[string]string {
	projected := map[string]string{}
	for _, key := range []string{"instance_id", "actor_id"} {
		val := headers[key]
		if id, err := uuid.Parse(val); err == nil && id != uuid.Nil && id.String() == val {
			projected[key] = val
		}
	}
	if val := headers["traceparent"]; traceParent.MatchString(val) {
		projected["traceparent"] = val
		if state := headers["tracestate"]; len(state) > 0 && len(state) <= 512 && strings.IndexFunc(state, func(r rune) bool { return r < 32 || r > 126 }) < 0 {
			projected["tracestate"] = state
		}
	}
	return projected
}
