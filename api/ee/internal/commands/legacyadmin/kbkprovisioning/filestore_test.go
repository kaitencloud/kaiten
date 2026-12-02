package kbkprovisioning

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestFileStoreGetReportsAMissingEntryAsEmpty pins the half of the contract
// EnsureToken depends on: a first run finds nothing, and finding nothing is not a
// failure. Returning an error here would make every fresh stack fail to bootstrap.
func TestFileStoreGetReportsAMissingEntryAsEmpty(t *testing.T) {
	t.Parallel()

	store := NewFileStore(filepath.Join(t.TempDir(), "does-not-exist-yet"))

	value, err := store.Get(context.Background(), "dogfooding-token")

	require.NoError(t, err)
	assert.Empty(t, value)
}

func TestFileStoreRoundTripsAStoredCredential(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	store := NewFileStore(dir)

	require.NoError(t, store.Put(context.Background(), "dogfooding-token", "ksh_secret"))

	value, err := store.Get(context.Background(), "dogfooding-token")
	require.NoError(t, err)
	assert.Equal(t, "ksh_secret", value)
}

// TestFileStorePutCreatesTheDirectory covers the stack whose credential directory is
// a fresh volume: nothing has written to it yet, and the store is the first thing
// that does.
func TestFileStorePutCreatesTheDirectory(t *testing.T) {
	t.Parallel()

	dir := filepath.Join(t.TempDir(), "dogfood")
	store := NewFileStore(dir)

	require.NoError(t, store.Put(context.Background(), "dogfooding-token", "ksh_secret"))

	assert.FileExists(t, filepath.Join(dir, "dogfooding-token"))
}

// TestFileStorePutRestrictsPermissions: this file is a live credential, and the
// directory it lands in is one a developer has mounted into several containers.
func TestFileStorePutRestrictsPermissions(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	store := NewFileStore(dir)

	require.NoError(t, store.Put(context.Background(), "dogfooding-token", "ksh_secret"))

	info, err := os.Stat(filepath.Join(dir, "dogfooding-token"))
	require.NoError(t, err)
	assert.Equal(t, os.FileMode(0o600), info.Mode().Perm())
}

// TestFileStorePutLeavesNothingBehind is what makes the write atomic worth having:
// the reader on the other side re-reads this directory on a timer, so a temporary
// file left next to the real one is a file it may try to read.
func TestFileStorePutLeavesNothingBehind(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	store := NewFileStore(dir)

	require.NoError(t, store.Put(context.Background(), "dogfooding-token", "first"))
	require.NoError(t, store.Put(context.Background(), "dogfooding-token", "second"))

	entries, err := os.ReadDir(dir)
	require.NoError(t, err)
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	assert.Equal(t, []string{"dogfooding-token"}, names)

	value, err := store.Get(context.Background(), "dogfooding-token")
	require.NoError(t, err)
	assert.Equal(t, "second", value, "a replacement supersedes rather than appends")
}

// TestFileStoreGetTrimsSurroundingWhitespace: these files are read and sometimes
// written by hand, and a trailing newline in a bearer token is a 401 that looks like
// a revoked credential.
func TestFileStoreGetTrimsSurroundingWhitespace(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(dir, "dogfooding-token"), []byte("  ksh_secret\n"), 0o600))

	value, err := NewFileStore(dir).Get(context.Background(), "dogfooding-token")

	require.NoError(t, err)
	assert.Equal(t, "ksh_secret", value)
}

// TestFileStoreGetSurfacesARealFailure keeps "missing" from swallowing everything
// else: a credential that exists but cannot be read must not look like a first run,
// or EnsureToken would mint a duplicate and overwrite the one in use.
func TestFileStoreGetSurfacesARealFailure(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	// A directory where the credential file should be: it exists, so this is not
	// the missing-entry path, and it cannot be read as a file.
	require.NoError(t, os.Mkdir(filepath.Join(dir, "dogfooding-token"), 0o755))

	value, err := NewFileStore(dir).Get(context.Background(), "dogfooding-token")

	require.Error(t, err)
	assert.Empty(t, value)
}
