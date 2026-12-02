package flagcheck

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/pkg/dogfoodingctx"
)

var testOrgID = uuid.MustParse("11111111-1111-1111-1111-111111111111")

const dogfoodingToken = "dogfooding-test-token"

// tokenFileWith writes token into a directory of its own and returns the path,
// so a test that rotates it cannot disturb another test's file.
func tokenFileWith(t *testing.T, token string) string {
	t.Helper()

	path := filepath.Join(t.TempDir(), "dogfooding-token")
	writeToken(t, path, token)

	return path
}

// writeToken replaces the credential the way the writer does -- a temp file in
// the same directory, then a rename -- so a reader can never observe a
// half-written one. Tests that rotate go through the real mechanism rather
// than truncating in place, because in-place truncation is a torn read the
// production writer specifically avoids.
func writeToken(t *testing.T, path, token string) {
	t.Helper()

	temp := path + ".tmp"
	if err := os.WriteFile(temp, []byte(token), 0o600); err != nil {
		t.Fatalf("write token file: %v", err)
	}
	if err := os.Rename(temp, path); err != nil {
		t.Fatalf("rename token file: %v", err)
	}
}

// newTestChecker builds a Checker whose watcher goroutine is cancelled when
// the test ends.
func newTestChecker(t *testing.T, apiURL, tokenFile string) *Checker {
	t.Helper()

	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)

	checker, err := New(ctx, apiURL, tokenFile)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	return checker
}

// evaluationServer answers an OFREP evaluation the way kaiten does, but only
// for the credential it is currently told to accept: anything else gets the
// 401 a revoked token really gets, which is what gives a rotation test
// something to actually assert on.
type evaluationServer struct {
	*httptest.Server

	mu          sync.Mutex
	accepted    string
	value       bool
	calls       int
	remoteAddrs map[string]int
}

func newEvaluationServer(t *testing.T, accepted string, value bool) *evaluationServer {
	t.Helper()

	s := &evaluationServer{accepted: accepted, value: value, remoteAddrs: map[string]int{}}
	s.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		expected, value := s.accepted, s.value
		s.calls++
		s.remoteAddrs[r.RemoteAddr]++
		s.mu.Unlock()

		if r.Header.Get("Authorization") != "Bearer "+expected {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"errorCode":"GENERAL","errorDetails":"unauthorized"}`))

			return
		}

		w.WriteHeader(http.StatusOK)
		if value {
			_, _ = w.Write([]byte(`{"key":"demo-sandbox","value":true,"variant":"on","reason":"TARGETING_MATCH"}`))

			return
		}
		_, _ = w.Write([]byte(`{"key":"demo-sandbox","value":false,"variant":"off","reason":"DEFAULT"}`))
	}))
	t.Cleanup(s.Close)

	return s
}

func (s *evaluationServer) accept(token string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.accepted = token
}

func (s *evaluationServer) callCount() int {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.calls
}

func (s *evaluationServer) distinctConnections() int {
	s.mu.Lock()
	defer s.mu.Unlock()

	return len(s.remoteAddrs)
}

func TestIsDemoTrueOnMatchingEvaluation(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got, want := r.URL.Path, "/ofrep/v1/evaluate/flags/demo-sandbox"; got != want {
			t.Errorf("path = %q, want %q", got, want)
		}
		if got, want := r.Header.Get("Authorization"), "Bearer "+dogfoodingToken; got != want {
			t.Errorf("Authorization = %q, want %q", got, want)
		}

		var body struct {
			Context map[string]any `json:"context"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatalf("decode request body: %v", err)
		}
		// Deep equality against BuildContext, not a spot check: the whole
		// point of the shape is that it is identical to what kaiten's own
		// reporter sends, so an extra key is as much a divergence as a
		// missing one. It also pins the two keys that must NOT be here --
		// kaiten.instanceId, a derivable fact that must not travel as a claim
		// (see the package doc), and __kaiten_dogfooding_internal, which the
		// server deletes from every inbound context and would be a false
		// claim to internal-ness.
		if want := dogfoodingctx.BuildContext(testOrgID); !reflect.DeepEqual(body.Context, want) {
			t.Errorf("evaluation context = %#v, want %#v", body.Context, want)
		}

		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"key":"demo-sandbox","value":true,"variant":"on","reason":"TARGETING_MATCH"}`))
	}))
	defer server.Close()

	checker := newTestChecker(t, server.URL, tokenFileWith(t, dogfoodingToken))
	if !checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = false, want true")
	}
}

func TestIsDemoFalseOnFalseEvaluation(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"key":"demo-sandbox","value":false,"variant":"off","reason":"DEFAULT"}`))
	}))
	defer server.Close()

	checker := newTestChecker(t, server.URL, tokenFileWith(t, dogfoodingToken))
	if checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = true, want false")
	}
}

func TestIsDemoFailsClosedOnServerError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"errorDetails":"boom"}`))
	}))
	defer server.Close()

	checker := newTestChecker(t, server.URL, tokenFileWith(t, dogfoodingToken))
	if checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = true on 500 response, want false (fail closed)")
	}
}

func TestIsDemoFailsClosedOnUnreachableHost(t *testing.T) {
	checker := newTestChecker(t, "http://127.0.0.1:1", tokenFileWith(t, dogfoodingToken))
	if checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = true on unreachable host, want false (fail closed)")
	}
}

func TestIsDemoFailsClosedOnMalformedResponse(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`not json`))
	}))
	defer server.Close()

	checker := newTestChecker(t, server.URL, tokenFileWith(t, dogfoodingToken))
	if checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = true on malformed response, want false (fail closed)")
	}
}

func TestIsDemoFailsClosedOnNonBooleanValue(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"key":"demo-sandbox","value":"on","variant":"on","reason":"TARGETING_MATCH"}`))
	}))
	defer server.Close()

	checker := newTestChecker(t, server.URL, tokenFileWith(t, dogfoodingToken))
	if checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = true on non-boolean value, want false (fail closed)")
	}
}

// A path is the one part that cannot arrive late: a file can be written after
// startup, but a process configured with no path at all will never have a
// credential, and every demo check would answer false forever.
func TestNewRejectsAnEmptyTokenFilePath(t *testing.T) {
	for name, path := range map[string]string{"empty": "", "whitespace": "   "} {
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()

			if _, err := New(ctx, "http://kaiten.invalid", path); err == nil {
				t.Error("New() error = nil, want an error for a token file path of " + name)
			}
		})
	}
}

// The credential is written by a separate step that can legitimately run after
// this process starts, so a missing file at construction is a wait rather than
// a failure -- and until it lands, the check answers false rather than blocking
// a user-facing read on a file that may never appear.
func TestNewToleratesAMissingTokenFile(t *testing.T) {
	server := newEvaluationServer(t, dogfoodingToken, true)
	path := filepath.Join(t.TempDir(), "dogfooding-token")

	checker := newTestChecker(t, server.URL, path)

	if checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = true with no credential yet, want false (fail closed)")
	}
	if server.callCount() != 0 {
		t.Error("IsDemo() called kaiten with no credential to present")
	}

	writeToken(t, path, dogfoodingToken)
	checker.reload()

	if !checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = false after the credential landed, want true")
	}
}

// The failure this whole design exists for: the parent platform token is
// rotated, which cascade-revokes this one, the writer mints a replacement into
// the same file, and a process that captured the old string keeps presenting a
// credential the API now 401s.
func TestReloadAdoptsARotatedCredential(t *testing.T) {
	const replacement = "dogfooding-replacement-token"

	server := newEvaluationServer(t, dogfoodingToken, true)
	path := tokenFileWith(t, dogfoodingToken)

	checker := newTestChecker(t, server.URL, path)
	if !checker.IsDemo(context.Background(), testOrgID) {
		t.Fatal("IsDemo() = false before rotation, want true")
	}

	// Revoke and replace, in that order, which is the order a cascade does it.
	server.accept(replacement)
	if checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = true while presenting a revoked credential, want false (fail closed)")
	}

	writeToken(t, path, replacement)
	checker.reload()

	if !checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = false after the replacement was read, want true")
	}
}

// The reload has to swap the credential without swapping the connection pool.
// A fresh http.Client per rotation means a fresh Transport, so every
// evaluation afterwards pays a new TCP connect -- and a new TLS handshake in
// any real deployment -- for a value that changes once a quarter.
func TestReloadKeepsTheConnectionPoolAcrossRotations(t *testing.T) {
	const replacement = "dogfooding-replacement-token"

	server := newEvaluationServer(t, dogfoodingToken, true)
	path := tokenFileWith(t, dogfoodingToken)

	checker := newTestChecker(t, server.URL, path)
	if !checker.IsDemo(context.Background(), testOrgID) {
		t.Fatal("IsDemo() = false before rotation, want true")
	}

	server.accept(replacement)
	writeToken(t, path, replacement)
	checker.reload()

	if !checker.IsDemo(context.Background(), testOrgID) {
		t.Fatal("IsDemo() = false after rotation, want true")
	}

	if got := server.distinctConnections(); got != 1 {
		t.Errorf("server saw %d connections across a rotation, want 1: the http.Client was rebuilt with the provider", got)
	}
}

// An unchanged file is the common case -- it is read once a second and rotated
// almost never -- so it must not rebuild anything. Comparing the provider
// pointer is the only way to see the difference from outside.
func TestReloadIgnoresAnUnchangedCredential(t *testing.T) {
	server := newEvaluationServer(t, dogfoodingToken, true)
	path := tokenFileWith(t, dogfoodingToken)

	checker := newTestChecker(t, server.URL, path)
	before := checker.currentProvider()
	if before == nil {
		t.Fatal("currentProvider() = nil after New() read a present credential")
	}

	writeToken(t, path, dogfoodingToken)
	checker.reload()

	if checker.currentProvider() != before {
		t.Error("reload() rebuilt the provider for an unchanged credential")
	}
}

// An empty file must never replace a working credential. The production writer
// renames into place so it cannot produce one, but a k8s Secret being
// projected, a truncating editor, or a botched manual fix all can -- and
// adopting it would take a working stack down for as long as it lasted.
func TestReloadIgnoresAnEmptyTokenFile(t *testing.T) {
	server := newEvaluationServer(t, dogfoodingToken, true)
	path := tokenFileWith(t, dogfoodingToken)

	checker := newTestChecker(t, server.URL, path)
	if !checker.IsDemo(context.Background(), testOrgID) {
		t.Fatal("IsDemo() = false with a present credential, want true")
	}

	writeToken(t, path, "")
	checker.reload()

	if !checker.IsDemo(context.Background(), testOrgID) {
		t.Error("IsDemo() = false after the file was emptied; the working credential was discarded")
	}
}

// reload() being correct is worth nothing if nothing calls it. This is the one
// test that waits on the real ticker, because the wiring is what it checks.
func TestWatchAdoptsARotatedCredentialWithoutRestart(t *testing.T) {
	const replacement = "dogfooding-replacement-token"

	server := newEvaluationServer(t, dogfoodingToken, true)
	path := tokenFileWith(t, dogfoodingToken)

	checker := newTestChecker(t, server.URL, path)

	server.accept(replacement)
	writeToken(t, path, replacement)

	deadline := time.Now().Add(10 * tokenPollInterval)
	for {
		if checker.IsDemo(context.Background(), testOrgID) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the watcher never picked up the replacement credential")
		}
		time.Sleep(tokenPollInterval / 4)
	}
}

// Cancelling the context is the whole shutdown contract, so the watcher has to
// actually stop: a goroutine still reading a credential file after its owner
// is gone outlives every test that built one.
func TestWatchStopsWhenTheContextIsCancelled(t *testing.T) {
	const replacement = "dogfooding-replacement-token"

	server := newEvaluationServer(t, dogfoodingToken, true)
	path := tokenFileWith(t, dogfoodingToken)

	ctx, cancel := context.WithCancel(context.Background())
	checker, err := New(ctx, server.URL, path)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	cancel()

	// Give the goroutine time to observe the cancellation, then change the
	// file it would have reloaded from.
	time.Sleep(tokenPollInterval / 4)
	writeToken(t, path, replacement)
	time.Sleep(3 * tokenPollInterval)

	checker.mu.RLock()
	defer checker.mu.RUnlock()

	if checker.lastToken != dogfoodingToken {
		t.Error("the watcher reloaded after its context was cancelled")
	}
}

// Failing closed makes a missing credential invisible: every answer is false,
// which is also what a real non-demo organization gets. One warning is what
// tells an operator the difference.
func TestWarnsOnceWhenNoCredentialEverArrives(t *testing.T) {
	originalWarnAfter := unreadyWarnAfter
	unreadyWarnAfter = time.Nanosecond
	t.Cleanup(func() { unreadyWarnAfter = originalWarnAfter })

	var logs bytes.Buffer
	originalLogger := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelWarn})))
	t.Cleanup(func() { slog.SetDefault(originalLogger) })

	checker := newTestChecker(t, "http://kaiten.invalid", filepath.Join(t.TempDir(), "dogfooding-token"))

	for range 3 {
		checker.warnIfStillUnready()
	}

	if got := strings.Count(logs.String(), "no dogfooding credential available"); got != 1 {
		t.Errorf("warned %d times about a missing credential, want exactly 1", got)
	}
}

// The mirror of the above: a credential that is present must not produce an
// operator warning, however long the process runs.
func TestDoesNotWarnOnceACredentialHasLoaded(t *testing.T) {
	originalWarnAfter := unreadyWarnAfter
	unreadyWarnAfter = time.Nanosecond
	t.Cleanup(func() { unreadyWarnAfter = originalWarnAfter })

	var logs bytes.Buffer
	originalLogger := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelWarn})))
	t.Cleanup(func() { slog.SetDefault(originalLogger) })

	server := newEvaluationServer(t, dogfoodingToken, true)
	checker := newTestChecker(t, server.URL, tokenFileWith(t, dogfoodingToken))

	checker.warnIfStillUnready()

	if strings.Contains(logs.String(), "no dogfooding credential available") {
		t.Error("warned about a missing credential while holding one")
	}
}
