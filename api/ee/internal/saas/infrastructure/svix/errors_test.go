package svix

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	apperrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svixsdk "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"
)

func TestIsNotFound(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		err  error
		want bool
	}{
		{name: "nil error", err: nil, want: false},
		{name: "404 status code in message", err: errors.New("http error: 404"), want: true},
		{name: "not found phrase", err: errors.New("endpoint Not Found"), want: true},
		{name: "unrelated error", err: errors.New("connection refused"), want: false},
		{name: "other status code", err: errors.New("http error: 409"), want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, IsNotFound(tt.err))
		})
	}
}

func TestMapError(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		err      error
		wantKind apperrors.Kind
		wantNil  bool
	}{
		{name: "nil error maps to nil", err: nil, wantNil: true},
		{name: "404 maps to not found", err: errors.New("404 resource missing"), wantKind: apperrors.KindNotFound},
		{name: "not found phrase maps to not found", err: errors.New("Endpoint not found"), wantKind: apperrors.KindNotFound},
		{name: "409 maps to conflict", err: errors.New("409 already exists"), wantKind: apperrors.KindConflict},
		{name: "conflict phrase maps to conflict", err: errors.New("a conflict occurred"), wantKind: apperrors.KindConflict},
		{name: "422 maps to unprocessable", err: errors.New("422 unprocessable"), wantKind: apperrors.KindUnprocessable},
		{name: "validation phrase maps to unprocessable", err: errors.New("validation failed"), wantKind: apperrors.KindUnprocessable},
		{name: "400 maps to validation", err: errors.New("400 malformed"), wantKind: apperrors.KindValidation},
		{name: "bad request phrase maps to validation", err: errors.New("bad request: missing field"), wantKind: apperrors.KindValidation},
		{name: "401 maps to unauthorized", err: errors.New("401 denied"), wantKind: apperrors.KindUnauthorized},
		{name: "unauthorized phrase maps to unauthorized", err: errors.New("unauthorized token"), wantKind: apperrors.KindUnauthorized},
		{name: "unrecognized error maps to internal", err: errors.New("connection reset by peer"), wantKind: apperrors.KindInternal},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := MapError(tt.err)

			if tt.wantNil {
				assert.NoError(t, got)
				return
			}

			var appErr *apperrors.Error
			ok := errors.As(got, &appErr)
			if !ok {
				t.Fatalf("MapError() = %v, want *apperrors.Error", got)
			}
			assert.Equal(t, tt.wantKind, appErr.Kind)
		})
	}
}

// TestMapError_PrecedenceWhenMultipleKeywordsMatch documents the switch's
// evaluation order: the first matching case wins even if a later case's
// keyword also appears in the message. A 404 whose message happens to also
// mention "validation" must still map to NotFound, not Validation --
// otherwise a caller's errors.As(err, &notFoundSentinel) check downstream
// would silently stop working depending on the exact wording of the
// upstream Svix error.
func TestMapError_PrecedenceWhenMultipleKeywordsMatch(t *testing.T) {
	t.Parallel()

	err := errors.New("404 not found: validation of endpoint failed")

	got := MapError(err)

	var appErr *apperrors.Error
	ok := errors.As(got, &appErr)
	if !ok {
		t.Fatalf("MapError() = %v, want *apperrors.Error", got)
	}
	assert.Equal(t, apperrors.KindNotFound, appErr.Kind)
}

// The SDK's error text is only the status line, so ResponseBody is the one place
// a 422's reason survives. Driven through a real SDK call, because the SDK
// builds its error type itself and does not export a way to construct one.
func TestResponseBody(t *testing.T) {
	t.Parallel()

	const reason = `{"code":"validation","detail":[{"loc":["body","filterTypes"],"msg":"Event type does not exist: com.kaiten.instance.v1.created","type":"value_error"}]}`
	createWith := func(t *testing.T, body string) error {
		t.Helper()
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnprocessableEntity)
			_, _ = w.Write([]byte(body))
		}))
		t.Cleanup(server.Close)
		serverURL, err := url.Parse(server.URL)
		require.NoError(t, err)

		client, err := svixsdk.New("testsk_x", &svixsdk.SvixOptions{ServerUrl: serverURL})
		require.NoError(t, err)
		_, err = client.Endpoint.Create(context.Background(), "app", models.EndpointIn{Url: "https://example.com"}, nil)
		require.Error(t, err)
		return err
	}

	t.Run("carries what Svix objected to", func(t *testing.T) {
		t.Parallel()
		err := createWith(t, reason)
		assert.NotContains(t, err.Error(), "filterTypes", "the SDK's own text is the status only, which is why this helper exists")
		assert.Equal(t, reason, ResponseBody(err))
	})

	t.Run("survives wrapping", func(t *testing.T) {
		t.Parallel()
		err := fmt.Errorf("create: %w", createWith(t, reason))
		assert.Equal(t, reason, ResponseBody(err))
	})

	t.Run("is bounded", func(t *testing.T) {
		t.Parallel()
		got := ResponseBody(createWith(t, strings.Repeat("x", 5000)))
		assert.Equal(t, maxResponseBody+len("…"), len(got))
	})

	t.Run("is empty for an error that is not Svix's", func(t *testing.T) {
		t.Parallel()
		assert.Empty(t, ResponseBody(errors.New("connection refused")))
	})
}

// Status reads the status off the SDK's error, so an application id that holds
// "404" -- it is a UUID, and in every request URL -- cannot pass a failure off
// as a missing resource, the way it does through the error text.
func TestStatus(t *testing.T) {
	t.Parallel()

	const appID = "app_404"
	getEndpoint := func(t *testing.T, serverURL *url.URL) error {
		t.Helper()
		client, err := svixsdk.New("testsk_x", &svixsdk.SvixOptions{ServerUrl: serverURL, RetrySchedule: &[]time.Duration{}})
		require.NoError(t, err)
		_, err = client.Endpoint.Get(context.Background(), appID, "ep_1")
		require.Error(t, err)
		return err
	}
	answering := func(t *testing.T, status int) *url.URL {
		t.Helper()
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(status)
		}))
		t.Cleanup(server.Close)
		serverURL, err := url.Parse(server.URL)
		require.NoError(t, err)
		return serverURL
	}

	t.Run("is the status Svix answered", func(t *testing.T) {
		t.Parallel()
		for _, status := range []int{http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity, http.StatusInternalServerError} {
			assert.Equal(t, status, Status(getEndpoint(t, answering(t, status))))
		}
	})

	t.Run("survives wrapping", func(t *testing.T) {
		t.Parallel()
		err := fmt.Errorf("get endpoint: %w", getEndpoint(t, answering(t, http.StatusNotFound)))
		assert.Equal(t, http.StatusNotFound, Status(err))
		assert.True(t, IsNotFoundStatus(err))
	})

	t.Run("is not read from a 500 whose request URL holds 404", func(t *testing.T) {
		t.Parallel()
		err := getEndpoint(t, answering(t, http.StatusInternalServerError))
		assert.Equal(t, http.StatusInternalServerError, Status(err))
		assert.False(t, IsNotFoundStatus(err))
	})

	t.Run("is 0 for a transport error, whatever its text holds", func(t *testing.T) {
		t.Parallel()
		server := httptest.NewServer(http.NotFoundHandler())
		closedURL, err := url.Parse(server.URL)
		require.NoError(t, err)
		server.Close()

		err = getEndpoint(t, closedURL)
		require.Contains(t, err.Error(), appID, "the transport error names the request URL")
		assert.True(t, IsNotFound(err), "the text-based check is fooled by the application id")
		assert.Zero(t, Status(err))
		assert.False(t, IsNotFoundStatus(err))
	})

	t.Run("is 0 for an error that is not Svix's", func(t *testing.T) {
		t.Parallel()
		assert.Zero(t, Status(errors.New("status code 404 Not Found")))
		assert.Zero(t, Status(nil))
	})
}

// IsRateLimited reads Svix's 429 off the SDK's error, like Status, and nothing
// else: not another status, not a transport error, not a text that says 429.
func TestIsRateLimited(t *testing.T) {
	t.Parallel()

	getEndpoint := func(t *testing.T, status int) error {
		t.Helper()
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(status)
		}))
		t.Cleanup(server.Close)
		serverURL, err := url.Parse(server.URL)
		require.NoError(t, err)

		client, err := svixsdk.New("testsk_x", &svixsdk.SvixOptions{ServerUrl: serverURL, RetrySchedule: &[]time.Duration{}})
		require.NoError(t, err)
		_, err = client.Endpoint.Get(context.Background(), "app_429", "ep_1")
		require.Error(t, err)
		return err
	}

	t.Run("is true for a 429, wrapped or not", func(t *testing.T) {
		t.Parallel()
		err := getEndpoint(t, http.StatusTooManyRequests)
		assert.True(t, IsRateLimited(err))
		assert.True(t, IsRateLimited(fmt.Errorf("get endpoint: %w", err)))
	})

	t.Run("is false for any other status", func(t *testing.T) {
		t.Parallel()
		for _, status := range []int{http.StatusConflict, http.StatusInternalServerError, http.StatusServiceUnavailable} {
			assert.False(t, IsRateLimited(getEndpoint(t, status)), status)
		}
	})

	t.Run("is false for an error that is not Svix's", func(t *testing.T) {
		t.Parallel()
		assert.False(t, IsRateLimited(errors.New("status code 429 Too Many Requests")))
		assert.False(t, IsRateLimited(nil))
	})
}
