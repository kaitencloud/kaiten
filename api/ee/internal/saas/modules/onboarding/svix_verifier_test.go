package onboarding

import (
	"encoding/base64"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svix "github.com/svix/svix-webhooks/go"
)

// testSecret is a valid base64 Svix signing secret shape ("whsec_" + base64),
// long enough for svix.NewWebhook to accept.
var testSecret = "whsec_" + base64.StdEncoding.EncodeToString([]byte("synthetic-test-signing-key"))

// signedRequest builds Svix-format headers for payload. wh.Sign() encodes
// timestamp.Unix() into the signed content, so the svix-timestamp header
// must carry that identical integer for Verify to recompute the same
// signature.
func signedRequest(t *testing.T, secret string, payload []byte) http.Header {
	t.Helper()

	wh, err := svix.NewWebhook(secret)
	require.NoError(t, err)

	msgID := uuid.NewString()
	timestamp := time.Now()

	signature, err := wh.Sign(msgID, timestamp, payload)
	require.NoError(t, err)

	headers := http.Header{}
	headers.Set("svix-id", msgID)
	headers.Set("svix-timestamp", fmt.Sprintf("%d", timestamp.Unix()))
	headers.Set("svix-signature", signature)
	return headers
}

func writeSecretFile(t *testing.T, contents string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "signingSecret")
	require.NoError(t, os.WriteFile(path, []byte(contents), 0o600))
	return path
}

func TestSvixVerifier_RejectsWhenSecretFileMissing(t *testing.T) {
	t.Parallel()

	v := newSvixVerifier(filepath.Join(t.TempDir(), "does-not-exist"))

	err := v.verify([]byte(`{}`), http.Header{})

	assert.Error(t, err, "a missing secret file must fail verification, never skip it")
}

func TestSvixVerifier_RejectsWhenSecretFileEmpty(t *testing.T) {
	t.Parallel()

	path := writeSecretFile(t, "")
	v := newSvixVerifier(path)

	err := v.verify([]byte(`{}`), http.Header{})

	assert.Error(t, err, "an empty secret file must fail verification, never skip it")
}

func TestSvixVerifier_AcceptsValidSignature(t *testing.T) {
	t.Parallel()

	path := writeSecretFile(t, testSecret)
	v := newSvixVerifier(path)

	payload := []byte(`{"type":"instance.created"}`)
	headers := signedRequest(t, testSecret, payload)

	err := v.verify(payload, headers)

	assert.NoError(t, err)
}

func TestSvixVerifier_RejectsInvalidSignature(t *testing.T) {
	t.Parallel()

	path := writeSecretFile(t, testSecret)
	v := newSvixVerifier(path)

	payload := []byte(`{"type":"instance.created"}`)
	headers := signedRequest(t, testSecret, payload)
	headers.Set("svix-signature", "v1,invalidsignature==")

	err := v.verify(payload, headers)

	assert.Error(t, err)
}

func TestRequireSigningSecret(t *testing.T) {
	t.Parallel()

	t.Run("missing file fails", func(t *testing.T) {
		t.Parallel()

		err := requireSigningSecret(filepath.Join(t.TempDir(), "missing"))
		assert.Error(t, err)
	})

	t.Run("empty file fails", func(t *testing.T) {
		t.Parallel()

		path := writeSecretFile(t, "")
		err := requireSigningSecret(path)
		assert.Error(t, err)
	})

	t.Run("populated file passes", func(t *testing.T) {
		t.Parallel()

		path := writeSecretFile(t, testSecret)
		assert.NoError(t, requireSigningSecret(path))
	})
}
