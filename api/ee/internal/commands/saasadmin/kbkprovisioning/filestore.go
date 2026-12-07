package kbkprovisioning

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

// fileStore keeps issued credentials in a directory, one file per key, for a
// deployment that has no secret manager: local development, where the
// consumers of these credentials read them from a mounted directory anyway.
//
// The same contract as the Kubernetes store it stands in for -- a missing
// entry reads as "" rather than as an error, so EnsureToken's skip-if-working
// path behaves identically and a repeated local start does not rotate a
// credential that still works.
type fileStore struct {
	dir string
}

// NewFileStore returns a SecretStore backed by files under dir.
//
// The directory is created on the first Put rather than here, so constructing
// a store cannot fail and a run that mints nothing leaves no trace.
func NewFileStore(dir string) SecretStore {
	return &fileStore{dir: dir}
}

// Get satisfies SecretStore. The context goes unused because a local file
// read has nothing to cancel -- the Kubernetes-backed store is the one that
// needs it.
func (s *fileStore) Get(_ context.Context, key string) (string, error) {
	path := s.path(key)

	value, err := secretfile.Read(path)
	switch {
	case err == nil:
		return value, nil
	case errors.Is(err, fs.ErrNotExist):
		// Nothing stored yet. The first run has nothing to find, and the
		// store says so the same way a Kubernetes Secret with no such key
		// does.
		return "", nil
	default:
		return "", fmt.Errorf("read the credential at %s: %w", path, err)
	}
}

func (s *fileStore) Put(ctx context.Context, key, value string) error {
	path := s.path(key)

	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		return fmt.Errorf("create the credential directory %s: %w", s.dir, err)
	}

	// Written to a temporary file and renamed over the target, because the
	// reader on the other side of this file is a running process that
	// re-reads it on a timer: Core's reporter picks a replaced credential up
	// without a restart, and must never observe a half-written one.
	//
	// The temporary file is created in the target directory so the rename
	// stays within one filesystem, and carries the final mode from the start
	// so the value is never briefly world-readable.
	temporary, err := os.CreateTemp(s.dir, "."+key+".*")
	if err != nil {
		return fmt.Errorf("create a temporary file in %s: %w", s.dir, err)
	}
	temporaryPath := temporary.Name()
	defer func() {
		// A no-op once the rename has happened; the cleanup that matters is
		// on every path that returns early.
		_ = os.Remove(temporaryPath)
	}()

	if err := temporary.Chmod(0o600); err != nil {
		_ = temporary.Close()
		return fmt.Errorf("restrict the permissions of %s: %w", temporaryPath, err)
	}
	if _, err := temporary.WriteString(value); err != nil {
		_ = temporary.Close()
		return fmt.Errorf("write the credential to %s: %w", temporaryPath, err)
	}
	if err := temporary.Close(); err != nil {
		return fmt.Errorf("close %s: %w", temporaryPath, err)
	}
	if err := os.Rename(temporaryPath, path); err != nil {
		return fmt.Errorf("move the credential into place at %s: %w", path, err)
	}

	// The path, never the value: this log line ends up in `docker compose
	// logs`, which is not a place a credential belongs.
	slog.InfoContext(ctx, "credential stored", "path", path)

	return nil
}

func (s *fileStore) path(key string) string {
	return filepath.Join(s.dir, key)
}
