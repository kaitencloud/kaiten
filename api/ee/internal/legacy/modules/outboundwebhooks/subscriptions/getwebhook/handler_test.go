package getwebhook

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	fiberapi "github.com/kaitencloud/kaiten/api/pkg/fiberapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix/svixtest"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

// The principal check returns before Handle ever touches h.svixClient, so a
// Handler with a nil client is safe to exercise it directly -- no fake
// Svix server needed.
func TestHandle_RejectsMissingPrincipal(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	_, err := h.Handle(context.Background(), "webhook-1")

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsUnauthorized(err))
}

// svixServer answers the endpoint fetch with a valid endpoint and the secret
// fetch with secretStatus/secretBody. The client's retry schedule is emptied
// so a 5xx costs exactly one request.
func svixServer(t *testing.T, secretStatus int, secretBody string) *svix.Svix {
	t.Helper()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/secret") {
			w.WriteHeader(secretStatus)
			_, _ = w.Write([]byte(secretBody))
			return
		}

		_ = json.NewEncoder(w).Encode(models.EndpointOut{
			Id:          "ep-1",
			Url:         "https://example.com/webhook",
			FilterTypes: []string{"com.kaiten.customer.v1.created"},
			CreatedAt:   time.Unix(0, 0).UTC(),
			UpdatedAt:   time.Unix(0, 0).UTC(),
		})
	}))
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

func contextWithPrincipal() context.Context {
	return principal.ContextWithPrincipal(context.Background(), &principal.Principal{
		ExternalOrganizationID: "org_test",
		Scopes:                 []string{"read:webhooks"},
	})
}

func TestHandle_SecretFetchFailureIsAnError(t *testing.T) {
	t.Parallel()

	h := NewHandler(svixServer(t, http.StatusInternalServerError, `{"code":"500","detail":"svix is down"}`))

	webhook, err := h.Handle(contextWithPrincipal(), "ep-1")

	require.Error(t, err)
	assert.Nil(t, webhook)
	assert.True(t, kaitenerrors.Is(err, kaitenerrors.KindInternal))
}

func TestHandle_ReturnsTheSigningSecret(t *testing.T) {
	t.Parallel()

	h := NewHandler(svixServer(t, http.StatusOK, `{"key":"whsec_abc123"}`))

	webhook, err := h.Handle(contextWithPrincipal(), "ep-1")

	require.NoError(t, err)
	assert.Equal(t, "whsec_abc123", webhook.SigningSecret)
	assert.Equal(t, "1970-01-01T00:00:00Z", webhook.CreatedAt, "RFC 3339, not Go's time.String()")
	assert.Equal(t, "1970-01-01T00:00:00Z", webhook.UpdatedAt)
}

// The regression itself: a transient secret fetch failure used to surface as
// 200 with signingSecret omitted, which a caller cannot tell apart from an
// endpoint that has no secret. It must be a 500 with no webhook body.
func TestGetWebhook_SecretFetchFailureIsNot200WithAnEmptySecret(t *testing.T) {
	t.Parallel()

	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	app.Use(func(c fiber.Ctx) error {
		c.SetContext(principal.ContextWithPrincipal(c.Context(), &principal.Principal{
			ExternalOrganizationID: "org_test",
			Scopes:                 []string{"read:webhooks"},
		}))
		return c.Next()
	})
	RegisterEndpoint(app, NewHandler(svixServer(t, http.StatusInternalServerError, `{"code":"500","detail":"svix is down"}`)))

	resp, err := app.Test(httptest.NewRequest(http.MethodGet, "/webhooks/ep-1", nil))
	require.NoError(t, err)
	t.Cleanup(func() { _ = resp.Body.Close() })

	assert.Equal(t, http.StatusInternalServerError, resp.StatusCode)

	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	assert.NotContains(t, string(body), "signingSecret")
}

// The SDK puts the id into the Svix URL unescaped, so an id that is not one --
// a slash, a query, an encoded character -- is refused before any Svix call.
// It is checked before the caller is, as the body is on create and update.
func TestHandle_RejectsAnIDThatWouldAlterTheSvixURL(t *testing.T) {
	t.Parallel()

	for _, id := range []string{"", "..", "ep_1/secret", "ep_1?x=1", "ep_1%3Fx", "ep 1", "_ep"} {
		t.Run(id, func(t *testing.T) {
			t.Parallel()

			_, err := NewHandler(nil).Handle(context.Background(), id)

			require.Error(t, err)
			assert.True(t, kaitenerrors.IsValidation(err))
			assert.Equal(t, "GetWebhook.InvalidWebhookID", kaitenerrors.GetCode(err))
		})
	}
}

// Through the router: Fiber leaves a percent-encoded id encoded, so the
// pattern refuses it, and Svix is never asked. An endpoint uid still passes.
func TestGetWebhook_EncodedIDNeverReachesSvix(t *testing.T) {
	t.Parallel()

	fake := svixtest.New(t, externalid.DeriveOrganizationID("org_test").String())
	fake.AddEndpoint(models.EndpointOut{Id: "kaiten-onboarding", Url: "https://example.com/webhook"})

	app := fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	app.Use(func(c fiber.Ctx) error {
		c.SetContext(contextWithPrincipal())
		return c.Next()
	})
	RegisterEndpoint(app, NewHandler(fake.Client()))

	get := func(path string) int {
		resp, err := app.Test(httptest.NewRequest(http.MethodGet, path, nil))
		require.NoError(t, err)
		t.Cleanup(func() { _ = resp.Body.Close() })
		return resp.StatusCode
	}

	assert.Equal(t, http.StatusBadRequest, get("/webhooks/ep_1%3Fwith_content=true"))
	assert.Equal(t, http.StatusBadRequest, get("/webhooks/ep_1%2Fsecret"))
	assert.Empty(t, fake.Requests())

	assert.Equal(t, http.StatusOK, get("/webhooks/kaiten-onboarding"))
	assert.Equal(t, []string{"GET /endpoint/kaiten-onboarding", "GET /endpoint/kaiten-onboarding/secret"}, fake.RequestLines())
}
