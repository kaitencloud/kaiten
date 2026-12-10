package cloud

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/stretchr/testify/require"
)

func TestProviderJWTVerifierUsesOnlyFleetKeys(t *testing.T) {
	t.Parallel()
	fleet, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	other, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	keyEndpoint := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []map[string]string{{
			"kty": "RSA", "use": "sig", "kid": "fleet", "alg": "RS256",
			"n": base64.RawURLEncoding.EncodeToString(fleet.N.Bytes()),
			"e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(fleet.E)).Bytes()),
		}}})
	}))
	t.Cleanup(keyEndpoint.Close)
	verify, err := newProviderJWTVerifier(t.Context(), keyEndpoint.URL, keyEndpoint.Client())
	require.NoError(t, err)
	mk := func(method jwt.SigningMethod, key any, expires time.Time) string {
		signed := jwt.NewWithClaims(method, jwt.MapClaims{"sub": "synthetic", "exp": expires.Unix()})
		signed.Header["kid"] = "fleet"
		value, err := signed.SignedString(key)
		require.NoError(t, err)
		return value
	}
	nextHour := time.Now().Add(time.Hour)
	require.NoError(t, verify(t.Context(), mk(jwt.SigningMethodRS256, fleet, nextHour)))
	require.Error(t, verify(t.Context(), mk(jwt.SigningMethodRS256, other, nextHour)))
	require.Error(t, verify(t.Context(), mk(jwt.SigningMethodRS256, fleet, time.Now().Add(-time.Hour))))
	require.Error(t, verify(t.Context(), mk(jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, nextHour)))
	_, err = newProviderJWTVerifier(t.Context(), "http://fixture.invalid/jwks", nil)
	require.Error(t, err)
}
