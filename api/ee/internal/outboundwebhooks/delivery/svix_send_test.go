package delivery

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

type sendRoundTripper func(*http.Request) (*http.Response, error)

func (f sendRoundTripper) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type dispatchEffects struct {
	Effects
	dispatch func(context.Context, Work, uuid.UUID) (SendResult, error)
}

func (e dispatchEffects) Send(ctx context.Context, work Work, id uuid.UUID) (SendResult, error) {
	return e.dispatch(ctx, work, id)
}

func TestSvixSenderRequiresCommittedSingleUseAdmission(t *testing.T) {
	const typ = "com.kaiten.customer.v1.created"
	const token = "synthetic-svix-environment-token"
	const accepted = "{\"id\":\"msg_fixture\",\"eventId\":\"event-42\",\"eventType\":\"" + typ + "\"}"
	for _, tc := range []struct {
		name, body                           string
		status, calls                        int
		late, redirect, transport, wrongBody bool
		want                                 SendResult
	}{
		{name: "accepted once", body: accepted, status: 201, calls: 1, want: SendAccepted},
		{name: "known refusal", status: 422, calls: 1, want: SendRefused},
		{name: "conflict is unknown", status: 409, calls: 1, want: SendUnknown},
		{name: "redirect is not followed", status: 302, redirect: true, calls: 1, want: SendUnknown},
		{name: "timeout is not retried", transport: true, calls: 1, want: SendUnknown},
		{name: "empty success is unknown", status: 201, calls: 1, want: SendUnknown},
		{name: "wrong event is unknown", body: strings.Replace(accepted, "event-42", "event-other", 1), status: 201, calls: 1, want: SendUnknown},
		{name: "late dispatch", late: true, want: SendUnknown},
		{name: "different evidence", wrongBody: true, want: SendUnknown},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t)
			f.work.ProviderApp = f.work.Organization.String()
			var err error
			f.work.Envelope, err = json.Marshal(EventEvidence{
				ID: f.work.MessageID, OrganizationID: f.work.InboxOrganization,
				EventName: "CUSTOMER_CREATED", EventType: typ,
				Data:    "{\"i\":9007199254740993}",
				Headers: map[string]string{"instance_id": f.work.Instance.String(), "Authorization": "must not be copied"},
			})
			require.NoError(t, err)
			cfg := SvixSendConfig{Origin: "https://api.eu.svix.com", Token: token,
				TokenSHA256: sha256.Sum256([]byte(token)), Organization: f.work.Organization, Binding: f.work.Binding}
			for _, change := range []func(*SvixSendConfig){
				func(c *SvixSendConfig) { c.Origin = "https://api.eu.svix.com.example.invalid" },
				func(c *SvixSendConfig) { c.Binding.ProviderApp = uuid.NewString() },
				func(c *SvixSendConfig) { c.Token = "different-fixture-credential" },
			} {
				bad := cfg
				change(&bad)
				_, err := NewSvixSender(bad)
				require.ErrorIs(t, err, errSvixSend)
			}
			sender, err := NewSvixSender(cfg)
			require.NoError(t, err)
			calls := 0
			sender.client.Transport = sendRoundTripper(func(req *http.Request) (*http.Response, error) {
				calls++
				require.Equal(t, http.MethodPost, req.Method)
				require.Equal(t, cfg.Origin+"/api/v1/app/"+f.work.ProviderApp+"/msg?with_content=false", req.URL.String())
				require.Equal(t, "Bearer "+token, req.Header.Get("Authorization"))
				require.Equal(t, "kaiten-send-"+f.id.String(), req.Header.Get("Idempotency-Key"))
				require.Nil(t, req.GetBody)
				require.Nil(t, req.Context().Value(sendAdmissionKey{}))
				body, err := io.ReadAll(req.Body)
				require.NoError(t, err)
				require.Contains(t, string(body), "9007199254740993", "avoid float64 re-encoding")
				require.JSONEq(t, "{\"eventId\":\"event-42\",\"eventType\":\""+typ+"\",\"payload\":{\"name\":\"CUSTOMER_CREATED\",\"type\":\""+typ+"\",\"headers\":{\"instance_id\":\""+f.work.Instance.String()+"\"},\"data\":{\"i\":9007199254740993}}}", string(body))
				if tc.transport {
					return nil, context.DeadlineExceeded
				}
				h := http.Header{}
				if tc.redirect {
					h.Set("Location", "https://elsewhere.invalid")
				}
				return &http.Response{StatusCode: tc.status, Header: h, Body: io.NopCloser(strings.NewReader(tc.body))}, nil
			})
			_, err = sender.Send(t.Context(), f.work, f.id)
			require.ErrorIs(t, err, errSvixSend)
			require.Zero(t, calls)
			worker, err := New(f, f, dispatchEffects{Effects: f, dispatch: func(ctx context.Context, work Work, id uuid.UUID) (SendResult, error) {
				if tc.late {
					f.time = f.time.Add(2 * time.Second)
				}
				if tc.wrongBody {
					work.Envelope = append(work.Envelope, ' ')
				}
				got, err := sender.Send(ctx, work, id)
				require.Equal(t, tc.want, got)
				_, repeated := sender.Send(ctx, work, id)
				require.ErrorIs(t, repeated, errSvixSend)
				return got, err
			}})
			require.NoError(t, err)
			worker.now = func() time.Time { return f.time }
			require.NoError(t, worker.Deliver(t.Context(), f.work))
			require.Equal(t, tc.calls, calls)
			require.Equal(t, tc.want, f.done.Send)
			if tc.want == SendAccepted {
				require.Equal(t, Delivered, f.done.Status)
			} else {
				require.Equal(t, Held, f.done.Status)
			}
		})
	}
}
