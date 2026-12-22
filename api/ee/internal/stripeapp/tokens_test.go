package stripeapp

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
)

// memLedger is a ledger in memory whose lock serializes like the advisory
// lock does.
type memLedger struct {
	mu      sync.Mutex
	locks   sync.Map // organization -> *sync.Mutex
	records map[uuid.UUID]record
	losses  map[uuid.UUID][]string // the reasons announced, once per loss
	fail    error
	// lockErr is answered by Locked, which then runs nothing: the lock not
	// obtained in time.
	lockErr error
}

func newLedger() *memLedger {
	return &memLedger{records: map[uuid.UUID]record{}, losses: map[uuid.UUID][]string{}}
}

func (l *memLedger) Record(_ context.Context, org uuid.UUID) (record, bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	rec, found := l.records[org]
	return rec, found, l.fail
}

func (l *memLedger) Locked(ctx context.Context, org uuid.UUID, fn func(context.Context) error) error {
	if l.lockErr != nil {
		return l.lockErr
	}
	lock, _ := l.locks.LoadOrStore(org, &sync.Mutex{})
	lock.(*sync.Mutex).Lock()
	defer lock.(*sync.Mutex).Unlock()
	return fn(ctx)
}

func (l *memLedger) MarkLost(ctx context.Context, org uuid.UUID, reason string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	rec := l.records[org]
	if rec.Lost {
		return nil
	}
	rec.Lost = true
	l.records[org] = rec
	l.losses[org] = append(l.losses[org], reason)
	return nil
}

func (l *memLedger) Delete(_ context.Context, org uuid.UUID) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.records, org)
	return nil
}

func (l *memLedger) DeleteLost(_ context.Context, org uuid.UUID) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.records[org].Lost {
		delete(l.records, org)
	}
	return nil
}

// memVault is a token vault in memory that can refuse its writes, reads and
// deletions. Like the real one, it fails a call whose context is done.
type memVault struct {
	mu         sync.Mutex
	sets       map[uuid.UUID]tokenSet
	writes     int
	failWrite  bool
	failRead   bool
	failDelete bool
	// blockWrite holds each write until its context is done.
	blockWrite bool
	// afterRead runs after each read that succeeded.
	afterRead func()
	// onChange runs as each write or deletion is asked.
	onChange func()
}

func (v *memVault) Read(ctx context.Context, org uuid.UUID) (tokenSet, bool, error) {
	if err := ctx.Err(); err != nil {
		return tokenSet{}, false, err
	}
	v.mu.Lock()
	if v.failRead {
		v.mu.Unlock()
		return tokenSet{}, false, errors.New("vault: connection refused")
	}
	set, found := v.sets[org]
	after := v.afterRead
	v.mu.Unlock()
	if after != nil {
		after()
	}
	return set, found, nil
}

func (v *memVault) Write(ctx context.Context, org uuid.UUID, set tokenSet) error {
	v.mu.Lock()
	v.writes++
	block, change := v.blockWrite, v.onChange
	v.mu.Unlock()
	if change != nil {
		change()
	}
	if block {
		<-ctx.Done()
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.failWrite {
		return errors.New("vault: connection refused")
	}
	v.sets[org] = set
	return nil
}

func (v *memVault) Delete(_ context.Context, org uuid.UUID) error {
	v.mu.Lock()
	change := v.onChange
	v.mu.Unlock()
	if change != nil {
		change()
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.failDelete {
		return errors.New("vault: connection refused")
	}
	delete(v.sets, org)
	return nil
}

// stored reports whether the organization has a token set.
func (v *memVault) stored(org uuid.UUID) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	_, found := v.sets[org]
	return found
}

// tokenServer is Stripe's POST /v1/oauth/token for one connection: it rotates
// the refresh token at each refresh, and refuses one it already replaced.
type tokenServer struct {
	mu        sync.Mutex
	valid     string // the one refresh token that works
	refreshes int
	keys      []string
	status    int // when set, every answer has this status
	issued    int
	// onRefresh runs once a refresh rotated the pair, before Stripe answers.
	onRefresh func()
}

func (s *tokenServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	key, _, _ := r.BasicAuth()
	s.keys = append(s.keys, key)
	if s.status != 0 {
		w.WriteHeader(s.status)
		_, _ = w.Write([]byte(`{"error":{"type":"invalid_request_error","message":"no"}}`))
		return
	}
	if r.URL.Path != "/v1/oauth/token" || r.PostFormValue("grant_type") != "refresh_token" {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	s.refreshes++
	if r.PostFormValue("refresh_token") != s.valid {
		w.Header().Set("Request-Id", "req_refused")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":"invalid_grant","error_description":"the refresh token rt_x was revoked"}`))
		return
	}
	s.issued++
	s.valid = fmt.Sprintf("rt_%d", s.issued)
	if s.onRefresh != nil {
		s.onRefresh()
	}
	_, _ = fmt.Fprintf(w, `{"access_token":"ek_test_%d","refresh_token":%q,"livemode":false,"stripe_user_id":"acct_1","token_type":"bearer"}`, s.issued, s.valid)
}

type fixture struct {
	tokens *Tokens
	ledger *memLedger
	vault  *memVault
	stripe *tokenServer
	org    uuid.UUID
	now    time.Time
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	dir := t.TempDir()
	for name, key := range map[string]string{"live": "rk_live_App", "test": "rk_test_App"} {
		require.NoError(t, os.WriteFile(filepath.Join(dir, name), []byte(key+"\n"), 0o600))
	}
	stripeServer := &tokenServer{valid: "rt_0"}
	server := httptest.NewServer(stripeServer)
	t.Cleanup(server.Close)
	f := &fixture{
		ledger: newLedger(), vault: &memVault{sets: map[uuid.UUID]tokenSet{}}, stripe: stripeServer,
		org: uuid.New(), now: time.Date(2027, 1, 4, 10, 0, 0, 0, time.UTC),
	}
	f.tokens = &Tokens{
		cfg: Config{
			Live: Mode{InstallURL: "https://marketplace.stripe.com/oauth/v2/authorize?client_id=ca_1", KeyFile: filepath.Join(dir, "live")},
			Test: Mode{InstallURL: "https://marketplace.stripe.com/oauth/v2/test/authorize?client_id=ca_1", KeyFile: filepath.Join(dir, "test")},
		},
		ledger: f.ledger, vault: f.vault, api: oauthAPI{base: server.URL, client: server.Client()},
		now: func() time.Time { return f.now }, sleep: func(time.Duration) {}, timeout: 5 * time.Second,
	}
	f.ledger.records[f.org] = record{Livemode: false}
	f.vault.sets[f.org] = tokenSet{AccessToken: "ek_test_0", RefreshToken: "rt_0", AccessTokenExpiresAt: f.now.Add(time.Hour)}
	return f
}

func (f *fixture) expire() {
	set := f.vault.sets[f.org]
	set.AccessTokenExpiresAt = f.now.Add(refreshMargin - time.Second)
	f.vault.sets[f.org] = set
}

func code(t *testing.T, err error) (provider.Class, string) {
	t.Helper()
	var providerErr *provider.Error
	require.ErrorAs(t, err, &providerErr)
	return providerErr.Class, providerErr.Code
}

func TestAFreshTokenIsUsedAsItIs(t *testing.T) {
	f := newFixture(t)

	token, err := f.tokens.AccessToken(t.Context(), f.org)

	require.NoError(t, err)
	require.Equal(t, "ek_test_0", token)
	require.Zero(t, f.stripe.refreshes)
}

func TestATokenAboutToExpireIsRefreshedAndSavedFirst(t *testing.T) {
	f := newFixture(t)
	f.expire()

	token, err := f.tokens.AccessToken(t.Context(), f.org)

	require.NoError(t, err)
	require.Equal(t, "ek_test_1", token)
	require.Equal(t, tokenSet{AccessToken: "ek_test_1", RefreshToken: "rt_1", AccessTokenExpiresAt: f.now.Add(time.Hour)}, f.vault.sets[f.org])
	require.Equal(t, []string{"rk_test_App"}, f.stripe.keys, "the key of the connection's mode")
}

func TestALiveConnectionRefreshesWithTheLiveKey(t *testing.T) {
	f := newFixture(t)
	f.ledger.records[f.org] = record{Livemode: true}
	f.expire()

	_, err := f.tokens.AccessToken(t.Context(), f.org)

	require.NoError(t, err)
	require.Equal(t, []string{"rk_live_App"}, f.stripe.keys)
}

// One token, shared: callers that all find it about to expire refresh it
// once, and all use the new one. A refresh each would kill the others'.
func TestConcurrentCallersRefreshOnce(t *testing.T) {
	f := newFixture(t)
	f.expire()

	var wg sync.WaitGroup
	got := make([]string, 20)
	errs := make([]error, 20)
	for i := range got {
		wg.Go(func() { got[i], errs[i] = f.tokens.AccessToken(t.Context(), f.org) })
	}
	wg.Wait()

	for i := range got {
		require.NoError(t, errs[i])
		require.Equal(t, "ek_test_1", got[i])
	}
	require.Equal(t, 1, f.stripe.refreshes)
	require.Empty(t, f.ledger.losses[f.org])
}

func TestRenew(t *testing.T) {
	t.Run("the rejected token is refreshed even before its expiry", func(t *testing.T) {
		f := newFixture(t)
		token, err := f.tokens.Renew(t.Context(), f.org, "ek_test_0")
		require.NoError(t, err)
		require.Equal(t, "ek_test_1", token)
		require.Equal(t, 1, f.stripe.refreshes)
	})

	t.Run("a token another caller already replaced is answered as it is", func(t *testing.T) {
		f := newFixture(t)
		_, err := f.tokens.Renew(t.Context(), f.org, "ek_test_0")
		require.NoError(t, err)

		token, err := f.tokens.Renew(t.Context(), f.org, "ek_test_0")

		require.NoError(t, err)
		require.Equal(t, "ek_test_1", token)
		require.Equal(t, 1, f.stripe.refreshes)
	})
}

func TestARefusedRefreshLosesTheConnectionOnce(t *testing.T) {
	f := newFixture(t)
	f.stripe.valid = "rt_elsewhere" // revoked, or the app uninstalled
	f.expire()

	_, err := f.tokens.AccessToken(t.Context(), f.org)

	class, c := code(t, err)
	require.Equal(t, provider.ClassNotConnected, class)
	require.Equal(t, provider.CodeConnectionLost, c)
	require.NotContains(t, err.Error(), "rt_", "a token Stripe echoes never leaves")
	require.Equal(t, []string{reasonRefreshRefused}, f.ledger.losses[f.org])

	_, err = f.tokens.AccessToken(t.Context(), f.org)
	_, c = code(t, err)
	require.Equal(t, provider.CodeConnectionLost, c)
	require.Equal(t, 1, f.stripe.refreshes, "a lost connection never reaches Stripe again")
	require.Len(t, f.ledger.losses[f.org], 1, "announced once")
}

// A refreshed pair that cannot be saved: the old refresh token is dead and
// the new one dies with this call. The token still serves this call.
func TestARefreshedPairThatCannotBeSavedLosesTheConnection(t *testing.T) {
	f := newFixture(t)
	f.expire()
	f.vault.failWrite = true

	token, err := f.tokens.AccessToken(t.Context(), f.org)

	require.NoError(t, err)
	require.Equal(t, "ek_test_1", token, "usable for this call")
	require.Equal(t, saveAttempts, f.vault.writes)
	require.Equal(t, []string{reasonTokenNotSaved}, f.ledger.losses[f.org])
}

// Once the refresh is sent, Stripe has rotated the pair whatever the caller
// does: a caller that leaves meanwhile, cancelled or past its deadline, does
// not take the new refresh token with it, and a loss found then is recorded
// on a context of its own.
func TestARefreshOutlivesItsCaller(t *testing.T) {
	saved := func(t *testing.T, f *fixture) {
		t.Helper()
		require.Equal(t, tokenSet{AccessToken: "ek_test_1", RefreshToken: "rt_1", AccessTokenExpiresAt: f.now.Add(time.Hour)}, f.vault.sets[f.org])
		require.Empty(t, f.ledger.losses[f.org])
		f.stripe.onRefresh = nil
		token, err := f.tokens.Renew(t.Context(), f.org, "ek_test_1")
		require.NoError(t, err, "the refresh token saved is the one Stripe issued")
		require.Equal(t, "ek_test_2", token)
	}

	t.Run("the caller cancelled while Stripe answers", func(t *testing.T) {
		f := newFixture(t)
		f.expire()
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		f.stripe.onRefresh = cancel

		_, _ = f.tokens.AccessToken(ctx, f.org)

		require.Equal(t, 1, f.stripe.refreshes)
		saved(t, f)
	})

	t.Run("the caller's deadline passed while Stripe answers", func(t *testing.T) {
		f := newFixture(t)
		f.expire()
		ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
		defer cancel()
		f.stripe.onRefresh = func() { time.Sleep(150 * time.Millisecond) }

		_, _ = f.tokens.AccessToken(ctx, f.org)

		require.ErrorIs(t, ctx.Err(), context.DeadlineExceeded)
		saved(t, f)
	})

	t.Run("a caller gone before the refresh is sent sends nothing", func(t *testing.T) {
		f := newFixture(t)
		before := f.vault.sets[f.org]
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		f.vault.afterRead = cancel // gone once the lock's read of Vault is done

		_, err := f.tokens.Renew(ctx, f.org, "ek_test_0")

		class, c := code(t, err)
		require.Equal(t, provider.ClassUnavailable, class)
		require.Equal(t, "refresh_unavailable", c)
		require.Zero(t, f.stripe.refreshes)
		require.Equal(t, before, f.vault.sets[f.org])
		require.Empty(t, f.ledger.losses[f.org])
	})

	t.Run("a save that used up its time still records the loss", func(t *testing.T) {
		f := newFixture(t)
		f.expire()
		f.tokens.timeout = 100 * time.Millisecond
		f.vault.blockWrite = true

		token, err := f.tokens.AccessToken(t.Context(), f.org)

		require.NoError(t, err)
		require.Equal(t, "ek_test_1", token, "usable for this call")
		require.Equal(t, []string{reasonTokenNotSaved}, f.ledger.losses[f.org])
	})
}

func TestFailuresThatDecideNothing(t *testing.T) {
	for name, tc := range map[string]struct {
		status int
		code   string
	}{
		"stripe down":            {http.StatusServiceUnavailable, "refresh_unavailable"},
		"rate limited":           {http.StatusTooManyRequests, "refresh_unavailable"},
		"the app's key refused":  {http.StatusUnauthorized, "app_key_refused"},
		"the app's key too weak": {http.StatusForbidden, "app_key_refused"},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			f.expire()
			f.stripe.status = tc.status
			before := f.vault.sets[f.org]

			_, err := f.tokens.AccessToken(t.Context(), f.org)

			class, c := code(t, err)
			require.Equal(t, provider.ClassUnavailable, class)
			require.Equal(t, tc.code, c)
			require.Empty(t, f.ledger.losses[f.org], "no verdict on the connection")
			require.Equal(t, before, f.vault.sets[f.org])
		})
	}

	t.Run("vault unreadable", func(t *testing.T) {
		f := newFixture(t)
		f.vault.failRead = true
		_, err := f.tokens.AccessToken(t.Context(), f.org)
		class, _ := code(t, err)
		require.Equal(t, provider.ClassUnavailable, class)
		require.Empty(t, f.ledger.losses[f.org])
	})

	t.Run("record unreadable", func(t *testing.T) {
		f := newFixture(t)
		f.ledger.fail = errors.New("database unavailable")
		_, err := f.tokens.AccessToken(t.Context(), f.org)
		class, _ := code(t, err)
		require.Equal(t, provider.ClassUnavailable, class)
	})
}

// A test key mounted as the live one: Stripe would answer every refresh of
// a live connection as a refused grant, and every one would be lost within
// the hour. The key is refused before Stripe is called, with no verdict.
func TestAKeyOfTheOtherModeDecidesNothing(t *testing.T) {
	f := newFixture(t)
	require.NoError(t, os.WriteFile(f.tokens.cfg.Live.KeyFile, []byte("rk_test_App\n"), 0o600))
	f.ledger.records[f.org] = record{Livemode: true}
	f.expire()
	before := f.vault.sets[f.org]

	_, err := f.tokens.AccessToken(t.Context(), f.org)

	class, c := code(t, err)
	require.Equal(t, provider.ClassUnavailable, class)
	require.Equal(t, "app_key_unavailable", c)
	require.Zero(t, f.stripe.refreshes)
	require.Empty(t, f.stripe.keys, "Stripe is not called")
	require.Empty(t, f.ledger.losses[f.org], "no verdict on the connection")
	require.Equal(t, before, f.vault.sets[f.org])
}

func TestAConnectionWithoutAUsableRecordOrTokens(t *testing.T) {
	t.Run("no record", func(t *testing.T) {
		f := newFixture(t)
		delete(f.ledger.records, f.org)
		_, err := f.tokens.AccessToken(t.Context(), f.org)
		_, c := code(t, err)
		require.Equal(t, provider.CodeConnectionLost, c)
		require.Zero(t, f.stripe.refreshes)
	})

	t.Run("a record without its tokens", func(t *testing.T) {
		f := newFixture(t)
		delete(f.vault.sets, f.org)
		_, err := f.tokens.AccessToken(t.Context(), f.org)
		_, c := code(t, err)
		require.Equal(t, provider.CodeConnectionLost, c)
		require.Equal(t, []string{reasonTokenNotSaved}, f.ledger.losses[f.org])
	})
}

func TestModesAreTheConfiguredOnes(t *testing.T) {
	f := newFixture(t)
	require.Equal(t, provider.OAuthModes{Live: true, Test: true}, f.tokens.Modes())
	f.tokens.cfg.Live = Mode{}
	require.Equal(t, provider.OAuthModes{Live: false, Test: true}, f.tokens.Modes())
}

// CR-003 §6: once a key replaces the connection, or its settings are deleted,
// neither its tokens nor its record are left, and nothing announces a loss.
func TestForgetDeletesTheTokensAndTheRecord(t *testing.T) {
	f := newFixture(t)

	require.NoError(t, f.tokens.Forget(t.Context(), f.org))

	require.False(t, f.vault.stored(f.org))
	require.NotContains(t, f.ledger.records, f.org)
	require.Empty(t, f.ledger.losses[f.org], "a connection replaced or deleted is not lost")
	_, err := f.tokens.AccessToken(t.Context(), f.org)
	_, c := code(t, err)
	require.Equal(t, provider.CodeConnectionLost, c)
	require.Zero(t, f.stripe.refreshes)

	require.NoError(t, f.tokens.Forget(t.Context(), f.org), "nothing left to forget is no error")
}

// Tokens a failed exchange left without a record are forgotten too.
func TestForgetDeletesTokensWithoutARecord(t *testing.T) {
	f := newFixture(t)
	delete(f.ledger.records, f.org)

	require.NoError(t, f.tokens.Forget(t.Context(), f.org))

	require.False(t, f.vault.stored(f.org))
}

// The record goes whatever Vault answers: a LOST record left under the key
// that replaced the connection would keep the organization's invoices out of
// the push batch. The failure is answered, and the next forget deletes the
// tokens, record or not.
func TestAForgetWhoseTokensStayStillDeletesTheRecord(t *testing.T) {
	for name, rec := range map[string]record{"active": {}, "lost": {Lost: true}} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			f.ledger.records[f.org] = rec
			f.vault.failDelete = true

			err := f.tokens.Forget(t.Context(), f.org)

			require.ErrorContains(t, err, "delete the OAuth tokens")
			require.NotContains(t, f.ledger.records, f.org, "the record goes all the same")
			require.True(t, f.vault.stored(f.org))
			_, err = f.tokens.AccessToken(t.Context(), f.org)
			_, c := code(t, err)
			require.Equal(t, provider.CodeConnectionLost, c, "the tokens left are not used")
			require.Zero(t, f.stripe.refreshes)

			f.vault.failDelete = false
			require.NoError(t, f.tokens.Forget(t.Context(), f.org))
			require.False(t, f.vault.stored(f.org))
		})
	}
}

// The lock not obtained in time: a LOST record goes all the same, which no
// refresh makes ACTIVE again; an ACTIVE one, which a refresh or an exchange
// holding the lock may be using, stays for the next forget, and so do the
// tokens. The lock's failure is answered.
func TestAForgetWithoutTheLock(t *testing.T) {
	for name, tc := range map[string]struct {
		rec  record
		kept bool
	}{
		"a lost record goes":     {rec: record{Lost: true}, kept: false},
		"an active record stays": {rec: record{}, kept: true},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			f.ledger.records[f.org] = tc.rec
			f.ledger.lockErr = errLockTimeout

			err := f.tokens.Forget(t.Context(), f.org)

			require.ErrorIs(t, err, errLockTimeout)
			_, found := f.ledger.records[f.org]
			require.Equal(t, tc.kept, found)
			require.True(t, f.vault.stored(f.org), "the tokens are deleted under the lock only")
		})
	}
}

// Forget waits for a refresh holding the lock, so the pair the refresh saves
// is not left behind.
func TestForgetWaitsForARefreshInProgress(t *testing.T) {
	f := newFixture(t)
	locked, release := make(chan struct{}), make(chan struct{})
	refreshed := make(chan error, 1)
	go func() {
		refreshed <- f.ledger.Locked(t.Context(), f.org, func(ctx context.Context) error {
			close(locked)
			<-release
			return f.vault.Write(ctx, f.org, tokenSet{AccessToken: "ek_test_1", RefreshToken: "rt_1", AccessTokenExpiresAt: f.now.Add(time.Hour)})
		})
	}()
	<-locked
	forgot := make(chan error, 1)
	go func() { forgot <- f.tokens.Forget(t.Context(), f.org) }()

	select {
	case <-forgot:
		t.Fatal("Forget ran while a refresh held the lock")
	case <-time.After(50 * time.Millisecond):
	}
	close(release)
	require.NoError(t, <-refreshed)
	require.NoError(t, <-forgot)
	require.False(t, f.vault.stored(f.org), "the refreshed pair is forgotten too")
}
