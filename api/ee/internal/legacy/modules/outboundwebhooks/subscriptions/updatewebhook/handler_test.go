package updatewebhook

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	fiberapi "github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix/svixtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/chatformat"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

// These validation/auth checks all return before Handle ever touches
// h.svixClient, so a Handler with a nil client is safe to exercise them
// directly -- no fake Svix server needed. An empty eventTypes is not one of
// them: whether it is allowed depends on the stored endpoint's filter.

func TestHandle_RejectsMissingURL(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(context.Background(), "webhook-1", &Command{EventTypes: []string{"com.kaiten.customer.v1.created"}})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsValidation(err))
}

func TestHandle_RejectsMissingPrincipal(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(context.Background(), "webhook-1", &Command{
		URL:        "https://example.com/webhook",
		EventTypes: []string{"com.kaiten.customer.v1.created"},
	})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsUnauthorized(err))
}

// TestHandle_RejectsEventNames pins that a subscription names events by type.
// A name such as CUSTOMER_CREATION -- what the console sent before -- would
// reach Svix as a filter that matches nothing, so it is refused, and the
// message names it.
func TestHandle_RejectsEventNames(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(context.Background(), "webhook-1", &Command{
		URL:        "https://example.com/webhook",
		EventTypes: []string{"CUSTOMER_CREATION", "com.kaiten.customer.v1.created"},
	})

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsValidation(err))
	assert.Contains(t, err.Error(), "CUSTOMER_CREATION")
	assert.NotContains(t, err.Error(), "com.kaiten.customer.v1.created", "only the invalid entries are named")
}

const (
	genericURL    = "https://example.com/kaiten-webhook"
	otherURL      = "https://example.org/hooks/kaiten"
	slackURL      = "https://hooks.slack.com/services/test-team/test-bot/fixture"
	googleChatURL = "https://chat.googleapis.com/v1/spaces/AAAAAAAAAAA/messages?key=k&token=t"
)

var (
	testAppID  = externalid.DeriveOrganizationID("org_test").String()
	eventTypes = []string{"com.kaiten.license.v1.created", "com.kaiten.instance.v1.created"}
)

func contextWithPrincipal() context.Context {
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: "org_test",
		Scopes:                 []string{"write:webhooks"},
	})
}

// givenWebhook is a fake Svix holding ep_1 at url, with the chat transformation
// a create would have applied to it, and the settings an update has no opinion
// about: a uid, a description, metadata.
func givenWebhook(t *testing.T, url string, disabled *bool) *svixtest.Server {
	t.Helper()
	return givenWebhookFiltering(t, url, disabled, []string{"com.kaiten.customer.v1.created"})
}

// givenFilterlessWebhook is givenWebhook with no event filter: ep_1 receives
// every event.
func givenFilterlessWebhook(t *testing.T, url string) *svixtest.Server {
	t.Helper()
	return givenWebhookFiltering(t, url, nil, nil)
}

func givenWebhookFiltering(t *testing.T, url string, disabled *bool, filterTypes []string) *svixtest.Server {
	t.Helper()

	fake := svixtest.New(t, testAppID)
	fake.AddEndpoint(models.EndpointOut{
		Id:          "ep_1",
		Url:         url,
		FilterTypes: filterTypes,
		Uid:         new("kaiten-onboarding"),
		Description: "set in the Svix dashboard",
		Metadata:    map[string]string{"owner": "ops"},
		Disabled:    disabled,
		CreatedAt:   svixtest.Start,
		UpdatedAt:   svixtest.Start,
	})
	if _, code := chatformat.For(url); code != "" {
		fake.SetTransformation("ep_1", svixtest.Transformation{Code: code, Enabled: true})
	}
	return fake
}

func update(fake *svixtest.Server, url string) (*schema.Webhook, error) {
	return NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", &Command{URL: url, EventTypes: eventTypes})
}

const (
	get                 = "GET /endpoint/ep_1"
	patchEndpoint       = "PATCH /endpoint/ep_1"
	patchTransformation = "PATCH /endpoint/ep_1/transformation"
)

// Every move between a generic endpoint and a chat one, with the Svix calls it
// makes in order and the transformation it leaves.
func TestHandle_KeepsTheTransformationInStepWithTheURL(t *testing.T) {
	t.Parallel()

	_, slackCode := chatformat.For(slackURL)
	_, googleChatCode := chatformat.For(googleChatURL)

	tests := []struct {
		name               string
		from, to           string
		wantRequests       []string
		wantTransformation svixtest.Transformation
	}{
		{
			name:         "generic to generic touches no transformation",
			from:         genericURL,
			to:           otherURL,
			wantRequests: []string{get, patchEndpoint},
		},
		{
			name:               "generic to Slack applies Slack's after the URL changed",
			from:               genericURL,
			to:                 slackURL,
			wantRequests:       []string{get, patchEndpoint, patchTransformation},
			wantTransformation: svixtest.Transformation{Code: slackCode, Enabled: true},
		},
		{
			name:               "generic to Google Chat applies Google Chat's after the URL changed",
			from:               genericURL,
			to:                 googleChatURL,
			wantRequests:       []string{get, patchEndpoint, patchTransformation},
			wantTransformation: svixtest.Transformation{Code: googleChatCode, Enabled: true},
		},
		{
			name:               "Slack to generic disables the transformation before the URL changes",
			from:               slackURL,
			to:                 genericURL,
			wantRequests:       []string{get, patchTransformation, patchEndpoint},
			wantTransformation: svixtest.Transformation{Code: slackCode, Enabled: false},
		},
		{
			name:               "Google Chat to generic disables the transformation before the URL changes",
			from:               googleChatURL,
			to:                 genericURL,
			wantRequests:       []string{get, patchTransformation, patchEndpoint},
			wantTransformation: svixtest.Transformation{Code: googleChatCode, Enabled: false},
		},
		{
			name:               "Slack to Google Chat replaces the code after the URL changed",
			from:               slackURL,
			to:                 googleChatURL,
			wantRequests:       []string{get, patchEndpoint, patchTransformation},
			wantTransformation: svixtest.Transformation{Code: googleChatCode, Enabled: true},
		},
		{
			name:               "Slack to Slack applies it again",
			from:               slackURL,
			to:                 strings.Replace(slackURL, "B00000000", "B11111111", 1),
			wantRequests:       []string{get, patchEndpoint, patchTransformation},
			wantTransformation: svixtest.Transformation{Code: slackCode, Enabled: true},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			fake := givenWebhook(t, tt.from, nil)

			webhook, err := update(fake, tt.to)

			require.NoError(t, err)
			assert.Equal(t, tt.wantRequests, fake.RequestLines())
			assert.Equal(t, tt.wantTransformation, fake.TransformationOf("ep_1"))
			assert.Equal(t, tt.to, webhook.URL)
			assert.Equal(t, eventTypes, webhook.EventTypes)
		})
	}
}

// The update is a patch of the URL and the event types alone: what was set
// anywhere else stays, and the signing secret is neither sent nor returned.
func TestHandle_ChangesOnlyTheURLAndTheEventTypes(t *testing.T) {
	t.Parallel()

	fake := givenWebhook(t, genericURL, nil)

	webhook, err := update(fake, otherURL)

	require.NoError(t, err)
	requests := fake.Requests()
	require.Len(t, requests, 2)
	assert.Equal(t, patchEndpoint, requests[1].String())
	assert.JSONEq(t, `{"url":"`+otherURL+`","filterTypes":["com.kaiten.license.v1.created","com.kaiten.instance.v1.created"]}`, string(requests[1].Body))

	stored, ok := fake.Endpoint("ep_1")
	require.True(t, ok)
	assert.Equal(t, otherURL, stored.Url)
	assert.Equal(t, eventTypes, stored.FilterTypes)
	assert.Equal(t, "kaiten-onboarding", *stored.Uid)
	assert.Equal(t, "set in the Svix dashboard", stored.Description)
	assert.Equal(t, map[string]string{"owner": "ops"}, stored.Metadata)

	assert.Empty(t, webhook.SigningSecret)
	assert.NotContains(t, fake.RequestLines(), "GET /endpoint/ep_1/secret")

	assert.Equal(t, "2026-11-26T09:00:00Z", webhook.CreatedAt, "RFC 3339, not Go's time.String()")
	assert.Equal(t, schema.Timestamp(stored.UpdatedAt), webhook.UpdatedAt)
	assert.True(t, stored.UpdatedAt.After(svixtest.Start))
}

// An edit re-enables an endpoint Svix disabled after repeated failures, as the
// replacing PUT it used to be did; an enabled endpoint is not sent the flag.
func TestHandle_ReEnablesADisabledEndpoint(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		disabled *bool
		wantBody string
	}{
		{name: "disabled", disabled: new(true), wantBody: `{"url":"` + otherURL + `","filterTypes":["com.kaiten.license.v1.created","com.kaiten.instance.v1.created"],"disabled":false}`},
		{name: "enabled", disabled: new(false), wantBody: `{"url":"` + otherURL + `","filterTypes":["com.kaiten.license.v1.created","com.kaiten.instance.v1.created"]}`},
		{name: "never flagged", disabled: nil, wantBody: `{"url":"` + otherURL + `","filterTypes":["com.kaiten.license.v1.created","com.kaiten.instance.v1.created"]}`},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			fake := givenWebhook(t, genericURL, tt.disabled)

			_, err := update(fake, otherURL)

			require.NoError(t, err)
			requests := fake.Requests()
			require.Len(t, requests, 2)
			assert.JSONEq(t, tt.wantBody, string(requests[1].Body))

			stored, _ := fake.Endpoint("ep_1")
			if tt.disabled != nil {
				assert.False(t, *stored.Disabled)
			}
		})
	}
}

// An unknown webhook is a 404 before anything is written.
func TestHandle_UnknownWebhookIsNotFoundAndWritesNothing(t *testing.T) {
	t.Parallel()

	fake := givenWebhook(t, slackURL, nil)

	webhook, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_unknown", &Command{URL: genericURL, EventTypes: eventTypes})

	require.Error(t, err)
	assert.Nil(t, webhook)
	assert.True(t, kaitenerrors.IsNotFound(err))
	assert.Equal(t, "Svix.NotFound", kaitenerrors.GetCode(err))
	assert.Equal(t, []string{"GET /endpoint/ep_unknown"}, fake.RequestLines())
}

// Svix refusing the new URL of a chat endpoint -- the most ordinary failure of
// an edit -- must not leave the endpoint on its chat URL with its
// transformation off: the endpoint is read again, still holds its chat URL, so
// the transformation is applied again, and the caller gets Svix's refusal.
func TestHandle_RestoresTheTransformationWhenTheURLIsRefused(t *testing.T) {
	t.Parallel()

	_, slackCode := chatformat.For(slackURL)
	fake := givenWebhook(t, slackURL, nil)
	fake.Force(patchEndpoint, http.StatusUnprocessableEntity, `{"code":"validation","detail":"invalid url"}`)

	webhook, err := update(fake, "https://localhost/kaiten")

	require.Error(t, err)
	assert.Nil(t, webhook)
	assert.Equal(t, "Svix.ValidationError", kaitenerrors.GetCode(err))
	assert.Equal(t, []string{get, patchTransformation, patchEndpoint, get, patchTransformation}, fake.RequestLines())

	requests := fake.Requests()
	assert.JSONEq(t, `{"enabled":false}`, string(requests[1].Body))
	assert.Equal(t, svixtest.Transformation{Code: slackCode, Enabled: true}, fake.TransformationOf("ep_1"))
	stored, _ := fake.Endpoint("ep_1")
	assert.Equal(t, slackURL, stored.Url)
}

// A failed patch leaving chat is not always a refusal: Svix may have stored the
// new URL and still answered with an error, as a 5xx after the write or a
// timeout after the request was sent leave it. What the endpoint now holds
// decides the rollback, never the error alone: chat messages must not reach
// the customer's own URL.
func TestHandle_RestoresTheTransformationOnlyWhileTheEndpointIsStillOnChat(t *testing.T) {
	t.Parallel()

	_, slackCode := chatformat.For(slackURL)

	t.Run("the patch failed and took effect: the transformation stays off", func(t *testing.T) {
		t.Parallel()
		fake := givenWebhook(t, slackURL, nil)
		fake.FailAfterServing(patchEndpoint, http.StatusInternalServerError, "")

		webhook, err := update(fake, genericURL)

		require.Error(t, err)
		assert.Nil(t, webhook)
		assert.True(t, kaitenerrors.Is(err, kaitenerrors.KindInternal))
		assert.Equal(t, []string{get, patchTransformation, patchEndpoint, get}, fake.RequestLines())
		stored, _ := fake.Endpoint("ep_1")
		assert.Equal(t, genericURL, stored.Url)
		assert.Equal(t, svixtest.Transformation{Code: slackCode, Enabled: false}, fake.TransformationOf("ep_1"))
	})

	t.Run("the patch failed and did not take effect: the transformation goes back on", func(t *testing.T) {
		t.Parallel()
		fake := givenWebhook(t, slackURL, nil)
		fake.Force(patchEndpoint, http.StatusInternalServerError, "")

		_, err := update(fake, genericURL)

		require.Error(t, err)
		assert.True(t, kaitenerrors.Is(err, kaitenerrors.KindInternal))
		assert.Equal(t, []string{get, patchTransformation, patchEndpoint, get, patchTransformation}, fake.RequestLines())
		stored, _ := fake.Endpoint("ep_1")
		assert.Equal(t, slackURL, stored.Url)
		assert.Equal(t, svixtest.Transformation{Code: slackCode, Enabled: true}, fake.TransformationOf("ep_1"))
	})
}

// A refused URL on an endpoint that was not leaving chat has nothing to
// restore: no transformation call at all.
func TestHandle_RefusedURLWithNothingDisabledRestoresNothing(t *testing.T) {
	t.Parallel()

	_, slackCode := chatformat.For(slackURL)
	fake := givenWebhook(t, slackURL, nil)
	fake.Force(patchEndpoint, http.StatusUnprocessableEntity, "")

	_, err := update(fake, googleChatURL)

	require.Error(t, err)
	assert.Equal(t, "Svix.ValidationError", kaitenerrors.GetCode(err))
	assert.Equal(t, []string{get, patchEndpoint}, fake.RequestLines())
	assert.Equal(t, svixtest.Transformation{Code: slackCode, Enabled: true}, fake.TransformationOf("ep_1"))
}

// A failed transformation call fails the update, and the same request
// again converges: every step is derived from the stored URL.
func TestHandle_FailedTransformationCallFailsAndARetryConverges(t *testing.T) {
	t.Parallel()

	t.Run("applying it after the URL changed", func(t *testing.T) {
		t.Parallel()

		_, slackCode := chatformat.For(slackURL)
		fake := givenWebhook(t, genericURL, nil)
		fake.Force(patchTransformation, http.StatusInternalServerError, "")

		_, err := update(fake, slackURL)

		require.Error(t, err)
		assert.True(t, kaitenerrors.Is(err, kaitenerrors.KindInternal))
		assert.Equal(t, svixtest.Transformation{}, fake.TransformationOf("ep_1"))

		fake.Unforce(patchTransformation)
		webhook, err := update(fake, slackURL)

		require.NoError(t, err)
		assert.Equal(t, slackURL, webhook.URL)
		assert.Equal(t, svixtest.Transformation{Code: slackCode, Enabled: true}, fake.TransformationOf("ep_1"))
	})

	t.Run("disabling it before the URL changes", func(t *testing.T) {
		t.Parallel()

		_, slackCode := chatformat.For(slackURL)
		fake := givenWebhook(t, slackURL, nil)
		fake.Force(patchTransformation, http.StatusInternalServerError, "")

		_, err := update(fake, genericURL)

		require.Error(t, err)
		assert.True(t, kaitenerrors.Is(err, kaitenerrors.KindInternal))
		assert.Equal(t, []string{get, patchTransformation}, fake.RequestLines(), "the URL is not changed while the transformation is still on")
		stored, _ := fake.Endpoint("ep_1")
		assert.Equal(t, slackURL, stored.Url)

		fake.Unforce(patchTransformation)
		_, err = update(fake, genericURL)

		require.NoError(t, err)
		stored, _ = fake.Endpoint("ep_1")
		assert.Equal(t, genericURL, stored.Url)
		assert.Equal(t, svixtest.Transformation{Code: slackCode, Enabled: false}, fake.TransformationOf("ep_1"))
	})
}

// The SDK puts the id into the Svix URL unescaped, so an id that is not one is
// refused before any Svix call, and before the caller is checked.
func TestHandle_RejectsAnIDThatWouldAlterTheSvixURL(t *testing.T) {
	t.Parallel()

	for _, id := range []string{"", "..", "ep_1/transformation", "ep_1?x=1", "ep_1%3Fx", "ep 1"} {
		t.Run(id, func(t *testing.T) {
			t.Parallel()

			_, err := NewHandler(nil).Handle(context.Background(), id, &Command{URL: genericURL, EventTypes: eventTypes})

			require.Error(t, err)
			assert.True(t, kaitenerrors.IsValidation(err))
			assert.Equal(t, "UpdateWebhook.InvalidWebhookID", kaitenerrors.GetCode(err))
		})
	}
}

// serve routes PUT /webhooks/ep_1 to a handler on fake, as the console calls
// it, and answers with the status and the body.
func serve(t *testing.T, fake *svixtest.Server) func(body string) (int, string) {
	t.Helper()

	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	app.Use(func(c fiber.Ctx) error {
		c.SetContext(contextWithPrincipal())
		return c.Next()
	})
	RegisterEndpoint(app, NewHandler(fake.Client()))

	return func(body string) (int, string) {
		req := httptest.NewRequest(http.MethodPut, "/webhooks/ep_1", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		resp, err := app.Test(req)
		require.NoError(t, err)
		t.Cleanup(func() { _ = resp.Body.Close() })
		answer, err := io.ReadAll(resp.Body)
		require.NoError(t, err)
		return resp.StatusCode, string(answer)
	}
}

// A webhook without an event filter receives every event, and an edit that
// sends no eventTypes -- absent, null or [] -- keeps it so: the patch names
// the URL alone, Svix's filter stays empty, and the answer carries
// eventTypes null, as GET /webhooks/{id} and the list show such a webhook
// (both pass Svix's filterTypes through, and Svix omits an empty one).
func TestUpdateWebhook_KeepsAFilterlessWebhookReceivingEveryEvent(t *testing.T) {
	t.Parallel()

	for name, eventTypes := range map[string]string{"absent": ``, "null": `,"eventTypes":null`, "[]": `,"eventTypes":[]`} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			fake := givenFilterlessWebhook(t, genericURL)

			status, body := serve(t, fake)(`{"url":"` + otherURL + `"` + eventTypes + `}`)

			require.Equal(t, http.StatusOK, status, body)
			assert.JSONEq(t, `{
				"id": "ep_1",
				"url": "`+otherURL+`",
				"eventTypes": null,
				"createdAt": "2026-11-26T09:00:00Z",
				"updatedAt": "2026-11-26T09:00:01Z"
			}`, body)

			assert.Equal(t, []string{get, patchEndpoint}, fake.RequestLines())
			assert.JSONEq(t, `{"url":"`+otherURL+`"}`, string(fake.Requests()[1].Body), "no filterTypes, not even null")

			stored, _ := fake.Endpoint("ep_1")
			assert.Equal(t, otherURL, stored.Url)
			assert.Empty(t, stored.FilterTypes)
			assert.Equal(t, "kaiten-onboarding", *stored.Uid)

			secret, err := fake.Client().Endpoint.GetSecret(context.Background(), testAppID, "ep_1")
			require.NoError(t, err)
			assert.Equal(t, "whsec_ep_1", secret.Key, "the signing secret is kept")
		})
	}
}

// A webhook that has a filter is never made filterless by an edit: an empty
// eventTypes is refused once the endpoint is read, before anything is
// written -- no patch, and no transformation call even when the new URL
// leaves chat.
func TestHandle_RefusesAnEmptyEventTypesForAFilteredWebhook(t *testing.T) {
	t.Parallel()

	_, slackCode := chatformat.For(slackURL)

	for name, eventTypes := range map[string][]string{"nil": nil, "empty": {}} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			fake := givenWebhook(t, slackURL, nil)

			webhook, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", &Command{URL: genericURL, EventTypes: eventTypes})

			require.Error(t, err)
			assert.Nil(t, webhook)
			assert.True(t, kaitenerrors.IsValidation(err))
			assert.Equal(t, "UpdateWebhook.MissingEventTypes", kaitenerrors.GetCode(err))
			assert.Equal(t, http.StatusBadRequest, kaitenerrors.GetHTTPStatus(err))
			assert.Contains(t, err.Error(), "only a webhook without an event filter can keep receiving every event")

			assert.Equal(t, []string{get}, fake.RequestLines())
			stored, _ := fake.Endpoint("ep_1")
			assert.Equal(t, slackURL, stored.Url)
			assert.Equal(t, []string{"com.kaiten.customer.v1.created"}, stored.FilterTypes)
			assert.Equal(t, svixtest.Transformation{Code: slackCode, Enabled: true}, fake.TransformationOf("ep_1"))
		})
	}
}

// The same refusal through the router: a 400 problem carrying its code.
func TestUpdateWebhook_RefusesAnEmptyEventTypesForAFilteredWebhook(t *testing.T) {
	t.Parallel()

	fake := givenWebhook(t, genericURL, nil)

	status, body := serve(t, fake)(`{"url":"` + otherURL + `","eventTypes":[]}`)

	assert.Equal(t, http.StatusBadRequest, status)
	var problem map[string]any
	require.NoError(t, json.Unmarshal([]byte(body), &problem), body)
	assert.Equal(t, "UpdateWebhook.MissingEventTypes", problem["code"], body)
	assert.Equal(t, []string{get}, fake.RequestLines())
}

// A filterless webhook given event types gets them as its filter: the person
// unticked "every event" and chose some.
func TestHandle_GivesAFilterlessWebhookTheEventTypesItIsSent(t *testing.T) {
	t.Parallel()

	fake := givenFilterlessWebhook(t, genericURL)

	webhook, err := update(fake, otherURL)

	require.NoError(t, err)
	assert.Equal(t, eventTypes, webhook.EventTypes)
	requests := fake.Requests()
	require.Len(t, requests, 2)
	assert.JSONEq(t, `{"url":"`+otherURL+`","filterTypes":["com.kaiten.license.v1.created","com.kaiten.instance.v1.created"]}`, string(requests[1].Body))
	stored, _ := fake.Endpoint("ep_1")
	assert.Equal(t, eventTypes, stored.FilterTypes)
}

// An unknown webhook with an empty eventTypes is a 404, as with any other:
// the filter check needs the endpoint, so it comes after the read.
func TestHandle_UnknownWebhookWithoutEventTypesIsNotFound(t *testing.T) {
	t.Parallel()

	fake := givenFilterlessWebhook(t, genericURL)

	webhook, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_unknown", &Command{URL: otherURL})

	require.Error(t, err)
	assert.Nil(t, webhook)
	assert.True(t, kaitenerrors.IsNotFound(err))
	assert.Equal(t, []string{"GET /endpoint/ep_unknown"}, fake.RequestLines())
}

// A filterless webhook's chat transformation follows its URL as any other's
// does, in the same order, while its filter stays empty.
func TestHandle_KeepsAFilterlessWebhooksTransformationInStepWithTheURL(t *testing.T) {
	t.Parallel()

	_, slackCode := chatformat.For(slackURL)

	tests := []struct {
		name               string
		from, to           string
		wantRequests       []string
		wantTransformation svixtest.Transformation
	}{
		{
			name:               "entering chat applies the transformation after the URL changed",
			from:               genericURL,
			to:                 slackURL,
			wantRequests:       []string{get, patchEndpoint, patchTransformation},
			wantTransformation: svixtest.Transformation{Code: slackCode, Enabled: true},
		},
		{
			name:               "leaving chat disables it before the URL changes",
			from:               slackURL,
			to:                 genericURL,
			wantRequests:       []string{get, patchTransformation, patchEndpoint},
			wantTransformation: svixtest.Transformation{Code: slackCode, Enabled: false},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			fake := givenFilterlessWebhook(t, tt.from)

			webhook, err := NewHandler(fake.Client()).Handle(contextWithPrincipal(), "ep_1", &Command{URL: tt.to})

			require.NoError(t, err)
			assert.Equal(t, tt.wantRequests, fake.RequestLines())
			assert.Equal(t, tt.wantTransformation, fake.TransformationOf("ep_1"))
			assert.Equal(t, tt.to, webhook.URL)
			assert.Nil(t, webhook.EventTypes)
			stored, _ := fake.Endpoint("ep_1")
			assert.Empty(t, stored.FilterTypes)
		})
	}
}
