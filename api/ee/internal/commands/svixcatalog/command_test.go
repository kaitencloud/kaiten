package svixcatalog

import (
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestReadCatalogStablySortsAndPinsInput(t *testing.T) {
	data := []byte(`openapi: 3.1.0
webhooks:
  com.kaiten.instance.v1.updated:
    post: {operationId: update}
  com.kaiten.instance.v1.created:
    post: {operationId: create}
`)
	file := filepath.Join(t.TempDir(), "spec.yaml")
	require.NoError(t, os.WriteFile(file, data, 0600))
	p, err := readCatalog(file)
	require.NoError(t, err)
	require.Equal(t, fmt.Sprintf("%x", sha256.Sum256(data)), p.SHA256)
	require.Equal(t, []string{"com.kaiten.instance.v1.created", "com.kaiten.instance.v1.updated"}, p.Names)
}

func TestCatalogAcceptsJSONAndRefusesMissingOrAmbiguousTypes(t *testing.T) {
	const spec = "openapi: 3.1.0\nwebhooks:\n  com.kaiten.instance.v1.created:\n    post: {operationId: create}\n"
	p, err := decodeCatalog([]byte(`{"openapi":"3.1.0","webhooks":{"com.kaiten.instance.v1.created":{"post":{"operationId":"create"}}}}`))
	require.NoError(t, err)
	require.Equal(t, []string{"com.kaiten.instance.v1.created"}, p.Names)
	for _, tc := range []struct{ name, doc string }{
		{"proxy error", "<html>not a spec</html>"},
		{"empty", "openapi: 3.1.0\nwebhooks: {}"},
		{"duplicate", spec + "  com.kaiten.instance.v1.created:\n    post: {operationId: second}\n"},
		{"multiple documents", spec + "---\n" + spec},
		{"bad name", "openapi: 3.1.0\nwebhooks: {unexpected.key: {post: {operationId: unknown}}}"},
		{"nonliteral separator", "openapi: 3.1.0\nwebhooks: {com-kaiten-instance.v1.created: {post: {operationId: unknown}}}"},
		{"unresolved path", "openapi: 3.1.0\nwebhooks: {com.kaiten.instance.v1.created: {$ref: 'https://example.invalid/webhook'}}"},
		{"empty POST", "openapi: 3.1.0\nwebhooks: {com.kaiten.instance.v1.created: {post: {}}}"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := decodeCatalog([]byte(tc.doc))
			require.Error(t, err)
		})
	}
	_, err = readCatalog(t.TempDir())
	require.ErrorContains(t, err, "regular file")
}
