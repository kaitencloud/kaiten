package cloud

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/config"
	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/clerk"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/server"
)

func TestCloudClerkGatewayCheck(t *testing.T) {
	t.Setenv("KAITEN_EE_DEMO_STATUS_ENABLED", "false")
	keyFile := filepath.Join(t.TempDir(), "gateway-signing-key")
	t.Setenv(clerkGatewaySigningPathEnv, keyFile)

	core, err := server.New(t.Context(), server.Dependencies{}, config.Config{})
	require.NoError(t, err)
	t.Cleanup(core.Close)
	s, err := NewServer(t.Context(), server.Dependencies{}, config.Config{})
	require.NoError(t, err)
	t.Cleanup(s.Close)
	bare, suffixed := clerk.GatewayCheckPath, clerk.GatewayCheckPath+clerk.EventPath
	want := append(serveRoutes(core.PlatformRouter()), "POST "+bare, "POST "+suffixed)
	slices.Sort(want)
	require.Equal(t, want, serveRoutes(s.PlatformRouter()))
	require.Equal(t, serveRoutes(core.Router()), serveRoutes(s.Router()))

	const body = `{"type":"organization.deleted","data":{"id":"org_fixture"}}`
	key := []byte("synthetic-clerk-test-key-not-secret")
	rotated := []byte("synthetic-rotation-key-not-a-secret")
	save := func(key []byte) {
		t.Helper()
		require.NoError(t, os.WriteFile(keyFile, []byte("whsec_"+base64.StdEncoding.EncodeToString(key)+"\n"), 0o600))
	}
	check := func(app *fiber.App, path, body, signedBody string, key []byte, timestamp time.Time, repeated, noSig bool, want int) {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer fixture-not-used-for-verification")
		if !noSig {
			id := "msg_fixture"
			ts := strconv.FormatInt(timestamp.Unix(), 10)
			mac := hmac.New(sha256.New, key)
			_, _ = io.WriteString(mac, id+"."+ts+"."+signedBody)
			req.Header.Set("svix-id", id)
			req.Header.Set("svix-timestamp", ts)
			req.Header.Set("svix-signature", "v2,ignored v1,"+base64.StdEncoding.EncodeToString(mac.Sum(nil)))
			if repeated {
				req.Header.Add("svix-signature", req.Header.Get("svix-signature"))
			}
		}
		res, err := app.Test(req, fiber.TestConfig{})
		require.NoError(t, err)
		defer res.Body.Close()
		require.Equal(t, want, res.StatusCode, path)
		if want != http.StatusNotFound {
			require.Equal(t, "no-store", res.Header.Get("Cache-Control"))
			data, err := io.ReadAll(res.Body)
			require.NoError(t, err)
			require.Empty(t, data, "the check returns no credentials, payload, or claims")
		}
	}
	now := time.Now()
	private := s.PlatformRouter()
	check(private, suffixed, body, body, key, now, false, false, http.StatusServiceUnavailable)
	save(key)
	check(private, bare, body, body, key, now, false, false, http.StatusOK)
	check(private, suffixed, body, body, key, now, false, false, http.StatusOK)
	check(private, suffixed, body+" ", body, key, now, false, false, http.StatusUnauthorized)
	check(private, suffixed, body, body, key, now, false, true, http.StatusUnauthorized)
	check(private, suffixed, body, body, key, now, true, false, http.StatusUnauthorized)
	check(private, suffixed, body, body, key, now.Add(-10*time.Minute), false, false, http.StatusUnauthorized)
	oversized := strings.Repeat("x", (256<<10)+1)
	check(private, bare, oversized, oversized, key, now, false, false, http.StatusRequestEntityTooLarge)
	check(private, suffixed+"/", body, body, key, now, false, false, http.StatusNotFound)
	check(private, bare+"/webhooks/clerk/other", body, body, key, now, false, false, http.StatusNotFound)
	check(private, "/internal/ext-authz/svix/webhooks", body, body, key, now, false, false, http.StatusNotFound)
	check(private, clerk.EventPath, body, body, key, now, false, false, http.StatusNotFound)
	check(s.Router(), suffixed, body, body, key, now, false, false, http.StatusNotFound)
	check(s.Router(), clerk.EventPath, body, body, key, now, false, false, http.StatusNotFound)

	save(rotated)
	check(private, bare, body, body, key, now, false, false, http.StatusUnauthorized)
	check(private, bare, body, body, rotated, now, false, false, http.StatusOK)
}

func TestCloudMCPOAuthCheckIsPrivate(t *testing.T) {
	t.Setenv("MCP_GATEWAY_RESOURCE", "https://kaiten.example.test/mcp")
	t.Setenv("MCP_CLERK_ISSUER", "https://clerk.example.test")
	t.Setenv("MCP_CLERK_ORGANIZATION", "org_fixture")
	t.Setenv("MCP_CLERK_CLIENT_IDS", "public_fixture")
	t.Setenv("MCP_CLERK_EXCHANGE_CLIENT_ID", "exchange_fixture")
	t.Setenv("MCP_CLERK_EXCHANGE_CLIENT_SECRET", "fixture-not-a-secret")
	s, err := NewServer(t.Context(), server.Dependencies{}, config.Config{})
	require.NoError(t, err)
	t.Cleanup(s.Close)

	for router, status := range map[*fiber.App]int{s.Router(): http.StatusNotFound, s.PlatformRouter(): http.StatusUnauthorized} {
		res, err := router.Test(httptest.NewRequest(http.MethodPost, clerk.MCPOAuthCheckPath, nil))
		require.NoError(t, err)
		_ = res.Body.Close()
		require.Equal(t, status, res.StatusCode)
		if status == http.StatusUnauthorized {
			require.Contains(t, res.Header.Get("WWW-Authenticate"), "https://kaiten.example.test/.well-known/oauth-protected-resource/mcp")
		}
	}
}

func TestCloudClerkGatewayRejectsInvalidKeyPathWithoutDroppingCore(t *testing.T) {
	t.Setenv("KAITEN_EE_DEMO_STATUS_ENABLED", "false")
	t.Setenv(clerkGatewaySigningPathEnv, "relative/path")
	s, err := NewServer(t.Context(), server.Dependencies{}, config.Config{})
	require.NoError(t, err)
	t.Cleanup(s.Close)
	res, err := s.PlatformRouter().Test(httptest.NewRequest(http.MethodPost, clerk.GatewayCheckPath, nil), fiber.TestConfig{})
	require.NoError(t, err)
	_ = res.Body.Close()
	require.Equal(t, http.StatusServiceUnavailable, res.StatusCode)
	res, err = s.Router().Test(httptest.NewRequest(http.MethodGet, "/api/healthz", nil), fiber.TestConfig{})
	require.NoError(t, err)
	_ = res.Body.Close()
	require.Equal(t, http.StatusOK, res.StatusCode)
}
