package svixtest

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"
	"github.com/svix/svix-webhooks/go/utils"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/svix"
)

const appID = "app_test"

// The fake is driven through the real SDK, so what it serves is what the code
// under test will decode.

func TestEndpoints(t *testing.T) {
	t.Parallel()
	ctx := context.Background()

	fake := New(t, appID)
	client := fake.Client()

	created, err := client.Endpoint.Create(ctx, appID, models.EndpointIn{
		Url:         "https://example.com/hook",
		FilterTypes: []string{"com.kaiten.instance.v1.created"},
		Uid:         new("kaiten-onboarding"),
		Description: new("onboarding"),
	}, nil)
	require.NoError(t, err)
	assert.Equal(t, "ep_1", created.Id)
	assert.Equal(t, Start.Add(time.Second), created.CreatedAt)

	got, err := client.Endpoint.Get(ctx, appID, "ep_1")
	require.NoError(t, err)
	assert.Equal(t, "https://example.com/hook", got.Url)

	list, err := client.Endpoint.List(ctx, appID, nil)
	require.NoError(t, err)
	assert.True(t, list.Done)
	assert.Len(t, list.Data, 1)

	secret, err := client.Endpoint.GetSecret(ctx, appID, "ep_1")
	require.NoError(t, err)
	assert.Equal(t, "whsec_ep_1", secret.Key)

	t.Run("a patch changes only what it names", func(t *testing.T) {
		patched, err := client.Endpoint.Patch(ctx, appID, "ep_1", models.EndpointPatch{
			Url:      new("https://example.com/other"),
			Disabled: new(false),
		})
		require.NoError(t, err)
		assert.Equal(t, "https://example.com/other", patched.Url)
		assert.Equal(t, []string{"com.kaiten.instance.v1.created"}, patched.FilterTypes)
		assert.Equal(t, "kaiten-onboarding", *patched.Uid)
		assert.Equal(t, "onboarding", patched.Description)
		assert.False(t, *patched.Disabled)
		assert.True(t, patched.UpdatedAt.After(patched.CreatedAt))
	})

	t.Run("an update replaces the endpoint", func(t *testing.T) {
		updated, err := client.Endpoint.Update(ctx, appID, "ep_1", models.EndpointUpdate{
			Url:         "https://example.com/third",
			FilterTypes: []string{"com.kaiten.license.v1.created"},
		})
		require.NoError(t, err)
		assert.Nil(t, updated.Uid)
		assert.Empty(t, updated.Description)
		assert.Nil(t, updated.Disabled)
	})

	t.Run("a transformation patch changes only what it names", func(t *testing.T) {
		require.NoError(t, client.Endpoint.PatchTransformation(ctx, appID, "ep_1", models.EndpointTransformationPatch{
			Code: utils.NewNullable("function handler(webhook) { return webhook }"), Enabled: new(true),
		}))
		require.NoError(t, client.Endpoint.PatchTransformation(ctx, appID, "ep_1", models.EndpointTransformationPatch{Enabled: new(false)}))
		assert.Equal(t, Transformation{Code: "function handler(webhook) { return webhook }", Enabled: false}, fake.TransformationOf("ep_1"))

		out, err := client.Endpoint.TransformationGet(ctx, appID, "ep_1")
		require.NoError(t, err)
		assert.False(t, *out.Enabled)
	})

	t.Run("a transformation seeded before the code runs is served", func(t *testing.T) {
		fake.SetTransformation("ep_1", Transformation{Code: "seeded", Enabled: true})

		out, err := client.Endpoint.TransformationGet(ctx, appID, "ep_1")
		require.NoError(t, err)
		assert.Equal(t, "seeded", *out.Code)
		assert.True(t, *out.Enabled)
	})

	t.Run("an unknown endpoint is a 404", func(t *testing.T) {
		_, err := client.Endpoint.Get(ctx, appID, "ep_unknown")
		assert.True(t, svixhelper.IsNotFoundStatus(err))
	})

	t.Run("a deleted endpoint is gone", func(t *testing.T) {
		require.NoError(t, client.Endpoint.Delete(ctx, appID, "ep_1"))
		_, ok := fake.Endpoint("ep_1")
		assert.False(t, ok)
	})
}

// Endpoints are listed the way Svix lists anything: PageSize at a time when no
// limit is sent, at most MaxPageSize, an iterator with every page that holds
// an item -- the last one too -- and done once nothing follows.
func TestEndpointsAreListedAPageAtATime(t *testing.T) {
	t.Parallel()
	ctx := context.Background()

	fake := New(t, appID)
	for i := range PageSize + 1 {
		fake.AddEndpoint(models.EndpointOut{Id: fmt.Sprintf("ep_%03d", i), Url: "https://example.com/hook"})
	}
	client := fake.Client()

	first, err := client.Endpoint.List(ctx, appID, nil)
	require.NoError(t, err)
	require.Len(t, first.Data, PageSize)
	assert.Equal(t, "ep_000", first.Data[0].Id)
	assert.False(t, first.Done)
	require.NotNil(t, first.Iterator)
	assert.Equal(t, "ep_049", *first.Iterator)

	last, err := client.Endpoint.List(ctx, appID, &svix.EndpointListOptions{Iterator: first.Iterator})
	require.NoError(t, err)
	require.Len(t, last.Data, 1)
	assert.Equal(t, "ep_050", last.Data[0].Id)
	assert.True(t, last.Done)
	require.NotNil(t, last.Iterator, "the last page names its last item too")
	assert.Equal(t, "ep_050", *last.Iterator)

	after, err := client.Endpoint.List(ctx, appID, &svix.EndpointListOptions{Iterator: last.Iterator})
	require.NoError(t, err)
	assert.Empty(t, after.Data)
	assert.True(t, after.Done)
	assert.Nil(t, after.Iterator, "a page with no item has no iterator")

	t.Run("a page that holds exactly the rest is the last one", func(t *testing.T) {
		all, err := client.Endpoint.List(ctx, appID, &svix.EndpointListOptions{Limit: new(uint64(PageSize + 1))})
		require.NoError(t, err)
		assert.Len(t, all.Data, PageSize+1)
		assert.True(t, all.Done)
	})

	t.Run("the largest limit is served, a larger one refused", func(t *testing.T) {
		all, err := client.Endpoint.List(ctx, appID, &svix.EndpointListOptions{Limit: new(uint64(MaxPageSize))})
		require.NoError(t, err)
		assert.Len(t, all.Data, PageSize+1)

		_, err = client.Endpoint.List(ctx, appID, &svix.EndpointListOptions{Limit: new(uint64(MaxPageSize + 1))})
		assert.Equal(t, http.StatusUnprocessableEntity, svixhelper.Status(err))
	})
}

// ForceAfter lets the first requests through, so a test can fail a later page
// of a listing.
func TestALaterRequestCanBeForced(t *testing.T) {
	t.Parallel()
	ctx := context.Background()

	fake := New(t, appID)
	fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Url: "https://example.com/hook"})
	fake.ForceAfter("GET /endpoint", 2, http.StatusBadGateway, "")
	client := fake.Client()

	for range 2 {
		list, err := client.Endpoint.List(ctx, appID, nil)
		require.NoError(t, err)
		assert.Len(t, list.Data, 1)
	}
	for range 2 {
		_, err := client.Endpoint.List(ctx, appID, nil)
		assert.Equal(t, http.StatusBadGateway, svixhelper.Status(err))
	}
	assert.Len(t, fake.Requests(), 4, "a forced request is recorded like any other")
}

func TestRequestsAreRecordedAndCanBeForced(t *testing.T) {
	t.Parallel()
	ctx := context.Background()

	fake := New(t, appID)
	fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Url: "https://example.com/hook"})
	client := fake.Client()

	fake.Force("PATCH /endpoint/ep_1", http.StatusUnprocessableEntity, "")
	_, err := client.Endpoint.Patch(ctx, appID, "ep_1", models.EndpointPatch{Url: new("not a url")})
	assert.Equal(t, http.StatusUnprocessableEntity, svixhelper.Status(err))

	fake.Unforce("PATCH /endpoint/ep_1")
	_, err = client.Endpoint.Patch(ctx, appID, "ep_1", models.EndpointPatch{Url: new("https://example.com/fixed")})
	require.NoError(t, err)

	assert.Equal(t, []string{"PATCH /endpoint/ep_1", "PATCH /endpoint/ep_1"}, fake.RequestLines())
	requests := fake.Requests()
	assert.JSONEq(t, `{"url":"https://example.com/fixed"}`, string(requests[1].Body))
}

func TestAWriteThatTakesEffectCanStillFail(t *testing.T) {
	t.Parallel()
	ctx := context.Background()

	fake := New(t, appID)
	fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Url: "https://example.com/hook"})
	client := fake.Client()

	fake.FailAfterServing("PATCH /endpoint/ep_1", http.StatusInternalServerError, "")
	_, err := client.Endpoint.Patch(ctx, appID, "ep_1", models.EndpointPatch{Url: new("https://example.com/applied")})

	assert.Equal(t, http.StatusInternalServerError, svixhelper.Status(err))
	stored, _ := fake.Endpoint("ep_1")
	assert.Equal(t, "https://example.com/applied", stored.Url)
}

func TestAnEndpointIsAddressedByItsIDOrItsUID(t *testing.T) {
	t.Parallel()
	ctx := context.Background()

	fake := New(t, appID)
	fake.AddEndpoint(models.EndpointOut{Id: "ep_1", Uid: new("kaiten-onboarding"), Url: "https://example.com/hook"})
	client := fake.Client()

	got, err := client.Endpoint.Get(ctx, appID, "kaiten-onboarding")
	require.NoError(t, err)
	assert.Equal(t, "ep_1", got.Id)

	require.NoError(t, client.Endpoint.PatchTransformation(ctx, appID, "kaiten-onboarding", models.EndpointTransformationPatch{Enabled: new(true)}))
	assert.True(t, fake.TransformationOf("ep_1").Enabled)

	assert.Equal(t, []string{"GET /endpoint/kaiten-onboarding", "PATCH /endpoint/kaiten-onboarding/transformation"}, fake.RequestLines())
}

// givenDeliveries is one endpoint that 120 messages were sent to, msg_000 the
// newest, with one attempt each, and a second endpoint that only msg_000 went
// to and was retried on.
func givenDeliveries(t *testing.T) *Server {
	t.Helper()

	fake := New(t, appID)
	fake.AddEndpoint(models.EndpointOut{Id: "ep_b", Url: "https://b.example.com"})
	fake.AddEndpoint(models.EndpointOut{Id: "ep_a", Url: "https://a.example.com"})

	newest := time.Date(2026, time.November, 26, 8, 0, 0, 0, time.UTC)
	// Added oldest first, to show the fake keeps Svix's order whatever the
	// order of the seed.
	for i := 119; i >= 0; i-- {
		id := fmt.Sprintf("msg_%03d", i)
		fake.AddMessage(models.MessageOut{
			Id:        id,
			EventType: "com.kaiten.instance.v1.created",
			EventId:   new("evt_" + id),
			Payload:   map[string]any{"index": i},
			Timestamp: newest.Add(-time.Duration(i) * time.Minute),
		})
	}
	for i := range 120 {
		id := fmt.Sprintf("msg_%03d", i)
		fake.AddDelivery("ep_b", Delivery{MsgID: id, Status: models.MESSAGESTATUS_SUCCESS})
		fake.AddAttempt(models.MessageAttemptOut{
			Id: "atmpt_b_" + id, EndpointId: "ep_b", MsgId: id, Status: models.MESSAGESTATUS_SUCCESS,
			Timestamp: newest.Add(-time.Duration(i)*time.Minute + time.Second),
		})
	}
	retryAt := newest.Add(time.Hour)
	fake.AddDelivery("ep_a", Delivery{MsgID: "msg_000", Status: models.MESSAGESTATUS_PENDING, NextAttempt: &retryAt})
	fake.AddAttempt(models.MessageAttemptOut{
		Id: "atmpt_a_1", EndpointId: "ep_a", MsgId: "msg_000", Status: models.MESSAGESTATUS_FAIL,
		Timestamp: newest.Add(time.Second),
	})
	fake.AddAttempt(models.MessageAttemptOut{
		Id: "atmpt_a_2", EndpointId: "ep_a", MsgId: "msg_000", Status: models.MESSAGESTATUS_FAIL,
		Timestamp: newest.Add(2 * time.Second), TriggerType: models.MESSAGEATTEMPTTRIGGERTYPE_MANUAL,
	})
	return fake
}

func TestMessagesAndAttempts(t *testing.T) {
	t.Parallel()
	ctx := context.Background()

	fake := givenDeliveries(t)
	client := fake.Client()

	t.Run("messages sent to an endpoint, newest first, a page at a time", func(t *testing.T) {
		first, err := client.MessageAttempt.ListAttemptedMessages(ctx, appID, "ep_b", &svix.MessageAttemptListAttemptedMessagesOptions{Limit: new(uint64(100))})
		require.NoError(t, err)
		require.Len(t, first.Data, 100)
		assert.Equal(t, "msg_000", first.Data[0].Id)
		assert.False(t, first.Done)
		assert.Equal(t, map[string]any{"index": float64(0)}, first.Data[0].Payload)

		rest, err := client.MessageAttempt.ListAttemptedMessages(ctx, appID, "ep_b", &svix.MessageAttemptListAttemptedMessagesOptions{
			Iterator: first.Iterator, WithContent: new(false),
		})
		require.NoError(t, err)
		require.Len(t, rest.Data, 20)
		assert.Equal(t, "msg_100", rest.Data[0].Id)
		assert.True(t, rest.Done)
		assert.Nil(t, rest.Data[0].Payload)
	})

	t.Run("a message's status is its status for the endpoint", func(t *testing.T) {
		page, err := client.MessageAttempt.ListAttemptedMessages(ctx, appID, "ep_a", nil)
		require.NoError(t, err)
		require.Len(t, page.Data, 1)
		assert.Equal(t, models.MESSAGESTATUS_PENDING, page.Data[0].Status)
		assert.NotNil(t, page.Data[0].NextAttempt)
	})

	t.Run("a message, with or without its payload", func(t *testing.T) {
		message, err := client.Message.Get(ctx, appID, "msg_007", &svix.MessageGetOptions{WithContent: new(true)})
		require.NoError(t, err)
		assert.Equal(t, "evt_msg_007", *message.EventId)
		assert.Equal(t, map[string]any{"index": float64(7)}, message.Payload)

		message, err = client.Message.Get(ctx, appID, "msg_007", &svix.MessageGetOptions{WithContent: new(false)})
		require.NoError(t, err)
		assert.Nil(t, message.Payload)

		_, err = client.Message.Get(ctx, appID, "msg_gone", nil)
		assert.True(t, svixhelper.IsNotFoundStatus(err))
	})

	t.Run("attempts on an endpoint, newest first, with their message", func(t *testing.T) {
		page, err := client.MessageAttempt.ListByEndpoint(ctx, appID, "ep_a", &svix.MessageAttemptListByEndpointOptions{WithMsg: new(true)})
		require.NoError(t, err)
		require.Len(t, page.Data, 2)
		assert.Equal(t, "atmpt_a_2", page.Data[0].Id)
		require.NotNil(t, page.Data[0].Msg)
		assert.Equal(t, "msg_000", page.Data[0].Msg.Id)
		assert.Nil(t, page.Data[0].Msg.Payload, "Svix never inlines the payload")
	})

	t.Run("a message's attempts, to one endpoint or all", func(t *testing.T) {
		all, err := client.MessageAttempt.ListByMsg(ctx, appID, "msg_000", nil)
		require.NoError(t, err)
		assert.Len(t, all.Data, 3)

		one, err := client.MessageAttempt.ListByMsg(ctx, appID, "msg_000", &svix.MessageAttemptListByMsgOptions{EndpointId: new("ep_a")})
		require.NoError(t, err)
		require.Len(t, one.Data, 2)
		assert.Equal(t, "atmpt_a_2", one.Data[0].Id)
	})

	t.Run("a query option the server ignores", func(t *testing.T) {
		fake := givenDeliveries(t)
		fake.IgnoreQuery("endpoint_id")

		all, err := fake.Client().MessageAttempt.ListByMsg(ctx, appID, "msg_000", &svix.MessageAttemptListByMsgOptions{EndpointId: new("ep_a")})
		require.NoError(t, err)
		assert.Len(t, all.Data, 3)
		assert.Equal(t, "ep_a", fake.Requests()[0].Query.Get("endpoint_id"), "still recorded as sent")
	})

	t.Run("a message's destinations, by ascending endpoint id, a page at a time", func(t *testing.T) {
		first, err := client.MessageAttempt.ListAttemptedDestinations(ctx, appID, "msg_000", &svix.MessageAttemptListAttemptedDestinationsOptions{Limit: new(uint64(1))})
		require.NoError(t, err)
		require.Len(t, first.Data, 1)
		assert.Equal(t, "ep_a", first.Data[0].Id)
		assert.False(t, first.Done)

		second, err := client.MessageAttempt.ListAttemptedDestinations(ctx, appID, "msg_000", &svix.MessageAttemptListAttemptedDestinationsOptions{Iterator: first.Iterator})
		require.NoError(t, err)
		require.Len(t, second.Data, 1)
		assert.Equal(t, "ep_b", second.Data[0].Id)
		assert.True(t, second.Done)
	})

	t.Run("a resend is accepted", func(t *testing.T) {
		_, err := client.MessageAttempt.Resend(ctx, appID, "msg_000", "ep_a", nil)
		require.NoError(t, err)
		assert.Contains(t, fake.RequestLines(), "POST /msg/msg_000/endpoint/ep_a/resend")

		_, err = client.MessageAttempt.Resend(ctx, appID, "msg_000", "ep_unknown", nil)
		assert.True(t, svixhelper.IsNotFoundStatus(err))
	})
}
