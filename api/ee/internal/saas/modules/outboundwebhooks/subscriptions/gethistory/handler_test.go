package gethistory

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/svix"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/svix/svixtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/saas/platform/principal"
)

// The principal check returns before Handle ever touches h.svixClient, so a
// Handler with a nil client is safe to exercise it directly -- no fake
// Svix server needed.
func TestHandle_RejectsMissingPrincipal(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(context.Background())

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsUnauthorized(err))
}

// Every entry reports the event type of the message its attempt delivered,
// including messages older than the first page Svix lists them in -- the ones
// the history used to report with no event type at all.
func TestHandle_EveryEntryCarriesItsEventType(t *testing.T) {
	t.Parallel()

	t.Run("svix carries the message on each attempt", func(t *testing.T) {
		t.Parallel()

		svixAPI := givenHistory(true)

		history, err := NewHandler(svixAPI.client(t)).Handle(contextWithPrincipal())

		require.NoError(t, err)
		assert.Equal(t, svixAPI.eventTypeByDelivery(), eventTypesOf(t, history.History))
		assert.Empty(t, svixAPI.messageFetches(), "no message should be fetched when the attempts carry them")
	})

	t.Run("svix leaves the message off the attempts", func(t *testing.T) {
		t.Parallel()

		svixAPI := givenHistory(false)

		history, err := NewHandler(svixAPI.client(t)).Handle(contextWithPrincipal())

		require.NoError(t, err)
		assert.Equal(t, svixAPI.eventTypeByDelivery(), eventTypesOf(t, history.History))

		// msg_000 was delivered three times, to both endpoints, and is still
		// fetched only once.
		onceEach := make(map[string]int)
		for _, id := range svixAPI.deliveredMessageIDs() {
			onceEach[id] = 1
		}
		assert.Equal(t, onceEach, svixAPI.messageFetches())
	})
}

// A failed message lookup fails the request: answering 200 with entries that
// lack their event type is the bug this handler had.
func TestHandle_FailedMessageLookupFailsTheRequest(t *testing.T) {
	t.Parallel()

	svixAPI := givenHistory(false)
	svixAPI.messageStatus["msg_100"] = http.StatusInternalServerError

	history, err := NewHandler(svixAPI.client(t)).Handle(contextWithPrincipal())

	require.Error(t, err)
	assert.Nil(t, history)
	assert.True(t, kaitenerrors.Is(err, kaitenerrors.KindInternal))
	assert.Equal(t, "GetHistory.EventTypeLookupFailed", kaitenerrors.GetCode(err))
}

// Svix over its rate, on any call the history makes, fails the request with a
// 503 worth retrying rather than the caller's 429 -- the rate is the shared
// Svix key's -- and with the Svix error as its cause. Skipping the endpoint
// whose attempts could not be listed would pass a partial history off as
// whole.
func TestHandle_SvixOverItsRateIsUnavailable(t *testing.T) {
	t.Parallel()

	for _, request := range []string{"GET /endpoint", "GET /attempt/endpoint/ep_1", "GET /msg/msg_1"} {
		t.Run(request, func(t *testing.T) {
			t.Parallel()
			fake := svixtest.New(t, testAppID)
			fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Url: "https://example.com/one"})
			fake.AddMessage(models.MessageOut{Id: "msg_1", EventType: "com.kaiten.instance.v1.created", Timestamp: time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)})
			fake.AddDelivery("ep_1", svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_SUCCESS})
			fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_1", EndpointId: "ep_1", MsgId: "msg_1", Status: models.MESSAGESTATUS_SUCCESS, ResponseStatusCode: 200, Timestamp: time.Date(2026, time.November, 26, 8, 0, 1, 0, time.UTC)})
			// As the open-source server does, so the event type is fetched
			// by message.
			fake.IgnoreQuery("with_msg")
			fake.Force(request, http.StatusTooManyRequests, "")

			history, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

			require.Error(t, err)
			assert.Nil(t, history)
			assert.Equal(t, "GetHistory.Unavailable", kaitenerrors.GetCode(err))
			assert.Equal(t, http.StatusServiceUnavailable, kaitenerrors.GetHTTPStatus(err))
			assert.Equal(t, http.StatusTooManyRequests, svixhelper.Status(err), "the Svix error is the cause")
			assert.Contains(t, fake.RequestLines(), request)
		})
	}
}

// The history reads the deliveries of every endpoint of the organization,
// those Svix lists past its first page of endpoints included: it used to read
// that page only, and the deliveries of the others were missing with nothing
// to say so.
func TestHandle_EndpointsPastTheFirstPageAreInTheHistory(t *testing.T) {
	t.Parallel()

	fake := svixtest.New(t, testAppID)
	sent := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	fake.AddMessage(models.MessageOut{Id: "msg_1", EventType: "com.kaiten.instance.v1.created", Timestamp: sent})

	// One endpoint more than a page of the size the history asks for, each
	// with one delivery.
	count := int(svixhelper.EndpointPageSize) + 1
	want := make(map[string]string, count)
	for i := range count {
		id := fmt.Sprintf("ep_%04d", i)
		fake.AddEndpoint(models.EndpointOut{Id: id, Url: "https://example.com/" + id})
		fake.AddDelivery(id, svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_SUCCESS})
		fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_" + id, EndpointId: id, MsgId: "msg_1", Status: models.MESSAGESTATUS_SUCCESS, ResponseStatusCode: 200, Timestamp: sent.Add(time.Second)})
		want[id] = "https://example.com/" + id
	}

	history, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

	require.NoError(t, err)
	got := make(map[string]string, len(history.History))
	for _, entry := range history.History {
		got[entry.HookID] = entry.HookURL
		assert.Equal(t, "com.kaiten.instance.v1.created", entry.EventType)
	}
	assert.Equal(t, want, got)
	assert.Len(t, history.History, count)
}

// A later page of endpoints that Svix fails to list fails the request as the
// first one does: a 429 is the 503 worth retrying, and the history read so far
// is not answered as if it were whole.
func TestHandle_ALaterPageOfEndpointsThatFailsFailsTheRequest(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		status   int
		wantCode string
	}{
		{name: "svix over its rate", status: http.StatusTooManyRequests, wantCode: "GetHistory.Unavailable"},
		{name: "svix failing", status: http.StatusInternalServerError, wantCode: ""},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			fake := svixtest.New(t, testAppID)
			for i := range int(svixhelper.EndpointPageSize) + 1 {
				id := fmt.Sprintf("ep_%04d", i)
				fake.AddEndpoint(models.EndpointOut{Id: id, Url: "https://example.com/" + id})
			}
			fake.ForceAfter("GET /endpoint", 1, tt.status, "")

			history, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

			require.Error(t, err)
			assert.Nil(t, history)
			assert.Equal(t, tt.status, svixhelper.Status(err), "the Svix error is the cause")
			if tt.wantCode != "" {
				assert.Equal(t, tt.wantCode, kaitenerrors.GetCode(err))
				assert.Equal(t, http.StatusServiceUnavailable, kaitenerrors.GetHTTPStatus(err))
			}
			assert.Equal(t, []string{"GET /endpoint", "GET /endpoint"}, fake.RequestLines(), "no delivery is read once the endpoints could not be")
		})
	}
}

// An organization that never configured a webhook has no Svix application:
// Svix answers 404, and its history is an empty list.
func TestHandle_NoSvixApplicationIsAnEmptyHistory(t *testing.T) {
	t.Parallel()

	fake := svixtest.New(t, testAppID)
	fake.Force("GET /endpoint", http.StatusNotFound, "")

	history, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

	require.NoError(t, err)
	body, err := json.Marshal(history)
	require.NoError(t, err)
	assert.JSONEq(t, `{"history": []}`, string(body))
}

// A Svix that cannot be reached is a history that failed, never an
// organization with no delivery -- including for the organization whose
// application id contains "404". The transport error names the request URL,
// and the URL the application id: read from its text, as it used to be, the
// error passed for a missing application and the answer was an empty history.
func TestHandle_AnUnreachableSvixIsNotAnEmptyHistory(t *testing.T) {
	t.Parallel()

	var organizationID, appID string
	for i := 0; !strings.Contains(appID, "404"); i++ {
		require.Less(t, i, 100_000, "no organization whose application id holds 404")
		organizationID = fmt.Sprintf("org_%d", i)
		appID = externalid.DeriveOrganizationID(organizationID).String()
	}

	server := httptest.NewServer(http.NotFoundHandler())
	serverURL, err := url.Parse(server.URL)
	require.NoError(t, err)
	server.Close()
	client, err := svix.New("testsk_fake", &svix.SvixOptions{ServerUrl: serverURL, RetrySchedule: &[]time.Duration{}})
	require.NoError(t, err)

	history, err := NewHandler(client).Handle(principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: organizationID,
		Scopes:                 []string{"read:webhooks"},
	}))

	require.Error(t, err)
	assert.Nil(t, history)
	require.Contains(t, err.Error(), appID, "the transport error names the application id")
}

// gatedSvix is a Svix application with count endpoints, ep_00 first, each with
// one delivery. It holds every listing of attempts until as many as wanted are
// in flight at once (or patience runs out, so a handler that reads one
// endpoint at a time fails its test instead of hanging), answers the first
// endpoint last, and records the most listings it saw in flight.
type gatedSvix struct {
	count, wanted int

	mu          sync.Mutex
	inFlight    int
	maxInFlight int
	open        chan struct{}
	opened      sync.Once
}

func (g *gatedSvix) client(t *testing.T) *svix.Svix {
	t.Helper()

	g.open = make(chan struct{})
	sent := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	app := "/api/v1/app/" + testAppID
	mux := http.NewServeMux()

	mux.HandleFunc("GET "+app+"/endpoint", func(w http.ResponseWriter, _ *http.Request) {
		endpoints := make([]models.EndpointOut, 0, g.count)
		for i := range g.count {
			id := fmt.Sprintf("ep_%02d", i)
			endpoints = append(endpoints, models.EndpointOut{Id: id, Url: "https://example.com/" + id})
		}
		writeJSON(t, w, models.ListResponseEndpointOut{Data: endpoints, Done: true})
	})

	mux.HandleFunc("GET "+app+"/attempt/endpoint/{endpointID}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("endpointID")

		g.mu.Lock()
		g.inFlight++
		g.maxInFlight = max(g.maxInFlight, g.inFlight)
		if g.inFlight >= g.wanted {
			g.opened.Do(func() { close(g.open) })
		}
		g.mu.Unlock()

		select {
		case <-g.open:
		case <-time.After(2 * time.Second):
			g.opened.Do(func() { close(g.open) })
		}
		if id == "ep_00" {
			// Answered after the endpoints read with it.
			time.Sleep(50 * time.Millisecond)
		}

		g.mu.Lock()
		g.inFlight--
		g.mu.Unlock()

		writeJSON(t, w, models.ListResponseMessageAttemptOut{Done: true, Data: []models.MessageAttemptOut{{
			Id: "atmpt_" + id, EndpointId: id, MsgId: "msg_1", Timestamp: sent,
			Status: models.MESSAGESTATUS_SUCCESS, StatusText: models.MESSAGESTATUSTEXT_SUCCESS, ResponseStatusCode: http.StatusOK,
			TriggerType: models.MESSAGEATTEMPTTRIGGERTYPE_SCHEDULED,
			Msg:         &models.MessageOut{Id: "msg_1", EventType: "com.kaiten.instance.v1.created", Timestamp: sent},
		}}})
	})

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("unexpected Svix request: %s %s", r.Method, r.URL.Path)
		http.NotFound(w, r)
	})

	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	serverURL, err := url.Parse(server.URL)
	require.NoError(t, err)
	client, err := svix.New("testsk", &svix.SvixOptions{ServerUrl: serverURL, RetrySchedule: &[]time.Duration{}})
	require.NoError(t, err)
	return client
}

// The history costs Svix one request per endpoint. They are sent
// attemptReaders at a time: more than one, so an organization with many
// endpoints does not wait for the sum of them, and never more, so one history
// does not spend the rate of the Svix key every organization shares. The
// entries still come endpoint by endpoint, in the order Svix lists the
// endpoints, whichever answer arrived first.
func TestHandle_ReadsEndpointsAFewAtATimeAndKeepsTheirOrder(t *testing.T) {
	t.Parallel()

	svixAPI := &gatedSvix{count: 3 * attemptReaders, wanted: attemptReaders}

	history, err := NewHandler(svixAPI.client(t)).Handle(contextWithPrincipal())

	require.NoError(t, err)
	assert.Equal(t, attemptReaders, svixAPI.maxInFlight)

	want := make([]string, 0, svixAPI.count)
	for i := range svixAPI.count {
		want = append(want, fmt.Sprintf("ep_%02d", i))
	}
	got := make([]string, 0, len(history.History))
	for _, entry := range history.History {
		got = append(got, entry.HookID)
	}
	assert.Equal(t, want, got)
}

// givenEndpointsWithOneDelivery is a Svix application with count endpoints,
// ep_00 first, each with one delivery of the same message.
func givenEndpointsWithOneDelivery(t *testing.T, count int) *svixtest.Server {
	t.Helper()

	fake := svixtest.New(t, testAppID)
	sent := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	fake.AddMessage(models.MessageOut{Id: "msg_1", EventType: "com.kaiten.instance.v1.created", Timestamp: sent})
	for i := range count {
		id := fmt.Sprintf("ep_%02d", i)
		fake.AddEndpoint(models.EndpointOut{Id: id, Url: "https://example.com/" + id})
		fake.AddDelivery(id, svixtest.Delivery{MsgID: "msg_1", Status: models.MESSAGESTATUS_SUCCESS})
		fake.AddAttempt(models.MessageAttemptOut{Id: "atmpt_" + id, EndpointId: id, MsgId: "msg_1", Status: models.MESSAGESTATUS_SUCCESS, ResponseStatusCode: 200, Timestamp: sent.Add(time.Second)})
	}
	return fake
}

// Svix over its rate for one endpoint among many fails the request with the
// 503 worth retrying, and with Svix's 429 as its cause: not with the
// cancellation the other endpoints' reads end on once the request has failed.
func TestHandle_SvixOverItsRateForOneEndpointAmongMany(t *testing.T) {
	t.Parallel()

	for _, endpointID := range []string{"ep_00", "ep_13", "ep_29"} {
		t.Run(endpointID, func(t *testing.T) {
			t.Parallel()
			fake := givenEndpointsWithOneDelivery(t, 30)
			fake.Force("GET /attempt/endpoint/"+endpointID, http.StatusTooManyRequests, "")

			history, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

			require.Error(t, err)
			assert.Nil(t, history)
			assert.Equal(t, "GetHistory.Unavailable", kaitenerrors.GetCode(err))
			assert.Equal(t, http.StatusTooManyRequests, svixhelper.Status(err), "the Svix error is the cause")
		})
	}
}

// An endpoint whose attempts Svix fails to list, for another reason than its
// rate, is left out of the history; the others are all there, in order.
func TestHandle_AnEndpointThatFailsIsLeftOut(t *testing.T) {
	t.Parallel()

	fake := givenEndpointsWithOneDelivery(t, 30)
	fake.Force("GET /attempt/endpoint/ep_13", http.StatusNotFound, "")

	history, err := NewHandler(fake.Client()).Handle(contextWithPrincipal())

	require.NoError(t, err)
	var want []string
	for i := range 30 {
		if i != 13 {
			want = append(want, fmt.Sprintf("ep_%02d", i))
		}
	}
	got := make([]string, 0, len(history.History))
	for _, entry := range history.History {
		got = append(got, entry.HookID)
	}
	assert.Equal(t, want, got)
}

// A request that is over stops the history: it fails with the request's own
// end, instead of answering the endpoints read so far as a whole history.
func TestHandle_ARequestThatIsOverFailsTheHistory(t *testing.T) {
	t.Parallel()

	fake := givenEndpointsWithOneDelivery(t, 30)
	ctx, cancel := context.WithCancel(contextWithPrincipal())
	cancel()

	history, err := NewHandler(fake.Client()).Handle(ctx)

	require.ErrorIs(t, err, context.Canceled)
	assert.Nil(t, history)
}

// A message Svix no longer has leaves nothing to look up: its deliveries stay
// in the history, with an empty event type, and the rest resolve as usual.
func TestHandle_MessageGoneFromSvixLeavesItsEventTypeEmpty(t *testing.T) {
	t.Parallel()

	svixAPI := givenHistory(false)
	svixAPI.messageStatus["msg_000"] = http.StatusNotFound

	history, err := NewHandler(svixAPI.client(t)).Handle(contextWithPrincipal())

	require.NoError(t, err)

	want := svixAPI.eventTypeByDelivery()
	gone := svixAPI.message("msg_000").EventType
	for key, eventType := range want {
		if eventType == gone {
			want[key] = ""
		}
	}
	assert.Equal(t, want, eventTypesOf(t, history.History))
	assert.Equal(t, 1, svixAPI.messageFetches()["msg_000"], "a message that is gone should be asked for once")
}

// Each entry carries the ids, the duration and the trigger of its attempt, so the
// console can open the delivery it shows.
func TestHandle_EveryEntryCarriesItsAttempt(t *testing.T) {
	t.Parallel()

	svixAPI := givenHistory(true)
	// The newest attempt on ep_older delivered msg_000 again because someone
	// asked for it.
	svixAPI.attempts["ep_older"][0].TriggerType = models.MESSAGEATTEMPTTRIGGERTYPE_MANUAL

	history, err := NewHandler(svixAPI.client(t)).Handle(contextWithPrincipal())

	require.NoError(t, err)

	type attemptFields struct {
		messageID, attemptID string
		durationMs           int64
		trigger              schema.WebhookTriggerType
	}
	want := make(map[delivery]attemptFields)
	for endpointID, attempts := range svixAPI.attempts {
		for _, attempt := range attempts {
			trigger := schema.WebhookTriggerScheduled
			if attempt.TriggerType == models.MESSAGEATTEMPTTRIGGERTYPE_MANUAL {
				trigger = schema.WebhookTriggerManual
			}
			want[delivery{endpointID, attempt.Timestamp.UnixNano()}] = attemptFields{attempt.MsgId, attempt.Id, attempt.ResponseDurationMs, trigger}
		}
	}
	got := make(map[delivery]attemptFields, len(history.History))
	for _, entry := range history.History {
		got[delivery{entry.HookID, entry.Date.UnixNano()}] = attemptFields{entry.MessageID, entry.AttemptID, entry.ResponseDurationMs, entry.TriggerType}
	}
	assert.Equal(t, want, got)
	assert.Equal(t, schema.WebhookTriggerManual, got[delivery{"ep_older", svixAPI.attempts["ep_older"][0].Timestamp.UnixNano()}].trigger)
}

// An organization whose endpoints have delivered nothing has an empty history,
// which the console reads as a list: [] on the wire, never null.
func TestHandle_NoDeliveryIsAnEmptyList(t *testing.T) {
	t.Parallel()

	svixAPI := givenHistory(true)
	for endpointID := range svixAPI.attempts {
		svixAPI.attempts[endpointID] = []models.MessageAttemptOut{}
	}

	history, err := NewHandler(svixAPI.client(t)).Handle(contextWithPrincipal())

	require.NoError(t, err)
	body, err := json.Marshal(history)
	require.NoError(t, err)
	assert.JSONEq(t, `{"history": []}`, string(body))
}

// svixPageSize is how many items Svix lists when a request sets no limit.
const svixPageSize = 50

var testAppID = externalid.DeriveOrganizationID("org_test").String()

func contextWithPrincipal() context.Context {
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: "org_test",
		Scopes:                 []string{"read:webhooks"},
	})
}

// fakeSvix stands in for the part of the Svix API the history reads: one
// application's endpoints, their delivery attempts, and the messages those
// attempts delivered. It lists the way Svix does -- newest first, a page at a
// time -- so it can hold more messages than one page.
type fakeSvix struct {
	// inlinesMessages is whether attempts listed with with_msg come back
	// carrying their message, as they do on Svix Cloud. The open-source Svix
	// server does not implement with_msg.
	inlinesMessages bool

	endpoints []models.EndpointOut
	attempts  map[string][]models.MessageAttemptOut // by endpoint id, newest first
	messages  []models.MessageOut                   // newest first

	// messageStatus makes a fetch of the message with this id answer with
	// this status instead of the message.
	messageStatus map[string]int

	mu      sync.Mutex
	fetches map[string]int // message fetches, by message id
}

// givenHistory is an application holding 120 messages -- more than one Svix
// page, msg_000 the newest -- delivered to two endpoints:
//   - ep_recent got the 50 newest, msg_000 to msg_049;
//   - ep_older got msg_000 twice (it failed, then was retried) and msg_080 to
//     msg_119, all older than the first page of messages.
//
// Each endpoint's attempts fit in one page, so the history holds all of them.
func givenHistory(inlinesMessages bool) *fakeSvix {
	svixAPI := &fakeSvix{
		inlinesMessages: inlinesMessages,
		attempts:        make(map[string][]models.MessageAttemptOut),
		messageStatus:   make(map[string]int),
		fetches:         make(map[string]int),
	}

	newest := time.Date(2026, time.September, 22, 12, 0, 0, 0, time.UTC)
	for i := range 120 {
		svixAPI.messages = append(svixAPI.messages, models.MessageOut{
			Id:        fmt.Sprintf("msg_%03d", i),
			EventType: fmt.Sprintf("com.kaiten.object%03d.v1.created", i),
			Payload:   map[string]any{"index": i},
			Timestamp: newest.Add(-time.Duration(i) * time.Minute),
		})
	}

	svixAPI.deliver("ep_recent", indexes(0, 50)...)
	svixAPI.deliver("ep_older", append([]int{0, 0}, indexes(80, 120)...)...)

	return svixAPI
}

// indexes returns from, from+1, ..., to-1.
func indexes(from, to int) []int {
	var out []int
	for i := from; i < to; i++ {
		out = append(out, i)
	}
	return out
}

// deliver adds an endpoint that the messages at these indexes were delivered
// to, one attempt each, a second or so after the message. A message listed
// twice was retried: every attempt of it but the last one failed.
func (f *fakeSvix) deliver(endpointID string, messageIndexes ...int) {
	endpoint := models.EndpointOut{
		Id:  endpointID,
		Url: "https://" + endpointID + ".example.com/webhook",
	}
	f.endpoints = append(f.endpoints, endpoint)

	total := make(map[int]int)
	for _, i := range messageIndexes {
		total[i]++
	}

	seen := make(map[int]int)
	var attempts []models.MessageAttemptOut
	for _, i := range messageIndexes {
		seen[i]++
		attempt := models.MessageAttemptOut{
			Id:                 fmt.Sprintf("atmpt_%s_%03d", endpointID, len(attempts)),
			EndpointId:         endpointID,
			MsgId:              f.messages[i].Id,
			Url:                endpoint.Url,
			Timestamp:          f.messages[i].Timestamp.Add(time.Duration(seen[i]) * time.Second),
			Status:             models.MESSAGESTATUS_SUCCESS,
			StatusText:         models.MESSAGESTATUSTEXT_SUCCESS,
			ResponseStatusCode: http.StatusOK,
			ResponseDurationMs: int64(10 + len(attempts)),
			Response:           "ok",
			TriggerType:        models.MESSAGEATTEMPTTRIGGERTYPE_SCHEDULED,
		}
		if seen[i] < total[i] {
			attempt.Status = models.MESSAGESTATUS_FAIL
			attempt.StatusText = models.MESSAGESTATUSTEXT_FAIL
			attempt.ResponseStatusCode = http.StatusBadGateway
			attempt.Response = "bad gateway"
		}
		attempts = append(attempts, attempt)
	}

	slices.SortFunc(attempts, func(a, b models.MessageAttemptOut) int {
		return b.Timestamp.Compare(a.Timestamp)
	})
	f.attempts[endpointID] = attempts
}

// client starts the fake and returns a Svix client pointed at it. The
// client's retry schedule is emptied so a 5xx costs exactly one request.
func (f *fakeSvix) client(t *testing.T) *svix.Svix {
	t.Helper()

	app := "/api/v1/app/" + testAppID
	mux := http.NewServeMux()

	mux.HandleFunc("GET "+app+"/endpoint", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(t, w, models.ListResponseEndpointOut{Data: f.endpoints, Done: true})
	})

	mux.HandleFunc("GET "+app+"/attempt/endpoint/{endpointID}", func(w http.ResponseWriter, r *http.Request) {
		attempts, ok := f.attempts[r.PathValue("endpointID")]
		if !ok {
			http.NotFound(w, r)
			return
		}

		data, next := page(r, attempts, func(a models.MessageAttemptOut) string { return a.Id })
		if f.inlinesMessages && r.URL.Query().Get("with_msg") == "true" {
			data = f.withMessages(data)
		}
		writeJSON(t, w, models.ListResponseMessageAttemptOut{Data: data, Done: next == nil, Iterator: next})
	})

	// The history does not list messages. This route is here so that a handler
	// reading one page of them fails these tests the way it failed in
	// production -- older messages get no event type -- rather than by calling
	// a route the fake lacks.
	mux.HandleFunc("GET "+app+"/msg", func(w http.ResponseWriter, r *http.Request) {
		data, next := page(r, f.messages, func(m models.MessageOut) string { return m.Id })
		writeJSON(t, w, models.ListResponseMessageOut{Data: data, Done: next == nil, Iterator: next})
	})

	mux.HandleFunc("GET "+app+"/msg/{msgID}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("msgID")

		f.mu.Lock()
		f.fetches[id]++
		f.mu.Unlock()

		if status, ok := f.messageStatus[id]; ok {
			w.WriteHeader(status)
			return
		}
		if !slices.ContainsFunc(f.messages, func(m models.MessageOut) bool { return m.Id == id }) {
			http.NotFound(w, r)
			return
		}
		writeJSON(t, w, f.message(id))
	})

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("unexpected Svix request: %s %s", r.Method, r.URL.Path)
		http.NotFound(w, r)
	})

	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	serverURL, err := url.Parse(server.URL)
	require.NoError(t, err)

	client, err := svix.New("testsk", &svix.SvixOptions{
		ServerUrl:     serverURL,
		RetrySchedule: &[]time.Duration{},
	})
	require.NoError(t, err)

	return client
}

// page answers a list request the way Svix does: at most limit items
// (svixPageSize when the request sets none), starting after the item the
// iterator names, and the iterator for the next page if there is one.
func page[T any](r *http.Request, items []T, id func(T) string) ([]T, *string) {
	limit := svixPageSize
	if n, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil {
		limit = n
	}

	start := 0
	if iterator := r.URL.Query().Get("iterator"); iterator != "" {
		start = slices.IndexFunc(items, func(item T) bool { return id(item) == iterator }) + 1
	}

	end := min(start+limit, len(items))
	if end == len(items) {
		return items[start:end], nil
	}

	next := id(items[end-1])
	return items[start:end], &next
}

// withMessages returns the attempts carrying their message, as Svix Cloud
// inlines it for with_msg: all of it but the payload.
func (f *fakeSvix) withMessages(attempts []models.MessageAttemptOut) []models.MessageAttemptOut {
	inlined := make([]models.MessageAttemptOut, len(attempts))
	for i, attempt := range attempts {
		msg := f.message(attempt.MsgId)
		msg.Payload = nil
		attempt.Msg = &msg
		inlined[i] = attempt
	}
	return inlined
}

func (f *fakeSvix) message(id string) models.MessageOut {
	i := slices.IndexFunc(f.messages, func(m models.MessageOut) bool { return m.Id == id })
	return f.messages[i]
}

func (f *fakeSvix) messageFetches() map[string]int {
	f.mu.Lock()
	defer f.mu.Unlock()

	return maps.Clone(f.fetches)
}

func (f *fakeSvix) deliveredMessageIDs() []string {
	var ids []string
	for _, attempts := range f.attempts {
		for _, attempt := range attempts {
			ids = append(ids, attempt.MsgId)
		}
	}
	return ids
}

// delivery tells history entries apart: no endpoint has two attempts at the
// same instant.
type delivery struct {
	hookID string
	at     int64 // Unix nanoseconds
}

// eventTypeByDelivery is the event type of the message each attempt
// delivered.
func (f *fakeSvix) eventTypeByDelivery() map[delivery]string {
	want := make(map[delivery]string)
	for endpointID, attempts := range f.attempts {
		for _, attempt := range attempts {
			want[delivery{endpointID, attempt.Timestamp.UnixNano()}] = f.message(attempt.MsgId).EventType
		}
	}
	return want
}

func eventTypesOf(t *testing.T, history []schema.WebhookHistoryEntry) map[delivery]string {
	t.Helper()

	got := make(map[delivery]string, len(history))
	for _, entry := range history {
		key := delivery{entry.HookID, entry.Date.UnixNano()}
		if _, ok := got[key]; ok {
			t.Errorf("two history entries for the attempt at %v on %s", entry.Date, entry.HookID)
		}
		got[key] = entry.EventType
	}
	return got
}

func writeJSON(t *testing.T, w http.ResponseWriter, body any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(body); err != nil {
		t.Errorf("encode fake Svix response: %v", err)
	}
}
