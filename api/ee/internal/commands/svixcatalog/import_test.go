package svixcatalog

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

type catalogTransport func(*http.Request) (*http.Response, error)

func (f catalogTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestImportCommand(t *testing.T) {
	const data = "openapi: 3.1.0\nwebhooks: {com.kaiten.instance.v1.created: {post: {operationId: create}}}\n"
	const token = "entirely-synthetic-fixture-key"
	path := filepath.Join(t.TempDir(), "openapi.yaml.gz")
	key := filepath.Join(t.TempDir(), "key")
	var encoded bytes.Buffer
	gz := gzip.NewWriter(&encoded)
	_, err := io.WriteString(gz, data)
	require.NoError(t, err)
	require.NoError(t, gz.Close())
	require.NoError(t, os.WriteFile(path, encoded.Bytes(), 0600))
	require.NoError(t, os.WriteFile(key, []byte(token+"\n"), 0600))
	pin := fmt.Sprintf("%x", sha256.Sum256([]byte(data)))
	keyPin := fmt.Sprintf("%x", sha256.Sum256([]byte(token)))
	args := []string{"--apply", "--spec", path, "--spec-sha256", pin, "--key-file", key, "--key-sha256", keyPin, "--origin", "https://api.eu.svix.com"}

	for _, tc := range []struct {
		name, body, want string
		change           []string
		status, calls    int
	}{
		{name: "accepted", body: "{\"data\":{\"modified\":[\"com.kaiten.instance.v1.created\"]}}", status: 200, calls: 1},
		{name: "no changes", body: "{\"data\":{\"modified\":[]}}", status: 200, calls: 1},
		{name: "misbound response", body: "{\"data\":{\"modified\":[\"unknown\"]}}", status: 200, calls: 1, want: "outcome unknown"},
		{name: "oversize response", body: strings.Repeat(" ", maxReply+1), status: 200, calls: 1, want: "outcome unknown"},
		{name: "transport uncertainty", calls: 1, want: "outcome unknown"},
		{name: "moved", status: 308, calls: 1, want: "HTTP 308"},
		{name: "not approved", change: []string{"--apply=false"}, want: "--apply is required"},
		{name: "other origin", change: []string{"--origin", "https://api.eu.svix.com.example.invalid"}, want: "allowed Svix HTTPS"},
		{name: "spec drift", change: []string{"--spec-sha256", strings.Repeat("1", 64)}, want: "release contract does not match"},
		{name: "key drift", change: []string{"--key-sha256", strings.Repeat("1", 64)}, want: "environment credential does not match"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			cmd := newImportCommand(&http.Client{Transport: catalogTransport(func(req *http.Request) (*http.Response, error) {
				calls++
				require.Equal(t, "https://api.eu.svix.com"+importPath, req.URL.String())
				require.Equal(t, http.MethodPost, req.Method)
				require.Equal(t, "Bearer "+token, req.Header.Get("Authorization"))
				var body map[string]any
				require.NoError(t, json.NewDecoder(req.Body).Decode(&body))
				require.Equal(t, map[string]any{"specRaw": data, "replaceAll": false}, body)
				if tc.status == 0 {
					return nil, errors.New(token + " should not leak")
				}
				return &http.Response{StatusCode: tc.status, Body: io.NopCloser(strings.NewReader(tc.body))}, nil
			})})
			cmd.SilenceErrors, cmd.SilenceUsage = true, true
			var out bytes.Buffer
			cmd.SetOut(&out)
			cmd.SetArgs(append(append([]string(nil), args...), tc.change...))
			err := cmd.ExecuteContext(t.Context())
			require.Equal(t, tc.calls, calls)
			if tc.want != "" {
				require.ErrorContains(t, err, tc.want)
				require.NotContains(t, err.Error(), token)
				require.Empty(t, out.String())
				return
			}
			require.NoError(t, err)
			require.Contains(t, out.String(), "no replace-all")
			require.NotContains(t, out.String(), token)
		})
	}
}
