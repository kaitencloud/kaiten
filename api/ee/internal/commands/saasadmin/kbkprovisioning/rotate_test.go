package kbkprovisioning_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/saasadmin/kbkprovisioning"
)

var rotationClock = func() time.Time {
	return time.Date(2026, time.August, 24, 9, 30, 0, 0, time.UTC)
}

type fakeRevoker struct {
	err error

	calls     int
	gotOrgID  string
	gotSlug   string
	gotSlugs  []string
	whenCalls *[]string
}

func (r *fakeRevoker) Revoke(_ context.Context, organizationID, tokenSlug string) error {
	r.calls++
	r.gotOrgID = organizationID
	r.gotSlug = tokenSlug
	r.gotSlugs = append(r.gotSlugs, tokenSlug)
	if r.whenCalls != nil {
		*r.whenCalls = append(*r.whenCalls, "revoke")
	}

	return r.err
}

// rotateParams assembles the happy-path rotation: a live previous credential
// whose slug was recorded, an accepting probe, and an instant sleep.
func rotateParams(store kbkprovisioning.SecretStore, minter kbkprovisioning.TokenMinter, revoker kbkprovisioning.TokenRevoker) kbkprovisioning.RotateParams {
	return kbkprovisioning.RotateParams{
		TokenParams:     paramsWithRevoker(store, minter, probeAnswering(true), revoker),
		Now:             rotationClock,
		Sleep:           func(context.Context, time.Duration) error { return nil },
		PropagationWait: time.Minute,
		SkipRevoke:      false,
		// No remote hop by default: the tests that want one set these three, and
		// the rest assert what happens when the pushed copy is not observed at all.
		RemoteReader:   nil,
		RemoteTimeout:  0,
		RemoteInterval: 0,
	}
}

func storeWithPrevious() *fakeStore {
	return newFakeStore(map[string]string{
		"zone-kaiten":                          "ksh_previous",
		kbkprovisioning.SlugKey("zone-kaiten"): "zone-kaiten",
	})
}

func TestRotateTokenMintsPublishesThenRevokes(t *testing.T) {
	store := storeWithPrevious()
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{}

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotateParams(store, minter, revoker),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)

	// The new credential is what the store hands out, and its slug is recorded
	// so the NEXT rotation can retire it.
	assert.Equal(t, "ksh_rotated", store.values["zone-kaiten"])
	assert.Equal(t, rotation.NewSlug, store.values[kbkprovisioning.SlugKey("zone-kaiten")])

	// Minted under a name of its own: MintTokenInput.Name must be unique among
	// an organization's active tokens, and both are active mid-rotation.
	assert.NotEqual(t, "zone-kaiten", minter.gotInput.Name)
	assert.Equal(t, "zone-kaiten-rotated-20260824t093000z", minter.gotInput.Name)
	assert.Equal(t, kbkprovisioning.ZoneTokenScopes, minter.gotInput.Scopes)
	assert.Nil(t, minter.gotInput.TTL, "an expiry nobody renews is a scheduled outage")

	assert.True(t, rotation.Revoked)
	assert.Empty(t, rotation.NotRevokedBecause)
	assert.Equal(t, "zone-kaiten", rotation.SupersededSlug)
	assert.Equal(t, 1, revoker.calls)
	assert.Equal(t, "zone-kaiten", revoker.gotSlug)
	assert.Equal(t, testOrganizationID, revoker.gotOrgID)
}

// The ordering assertion this command exists for. Revoking before the new
// credential is published and waited on would 503 every gated create in the
// installation until propagation caught up.
func TestRotateTokenRevokesOnlyAfterPublishingAndWaiting(t *testing.T) {
	var events []string

	store := storeWithPrevious()
	recorded := recordingStore{inner: store, events: &events}
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{whenCalls: &events}

	rotate := rotateParams(recorded, minter, revoker)
	rotate.Sleep = func(context.Context, time.Duration) error {
		events = append(events, "wait")

		return nil
	}

	_, err := kbkprovisioning.RotateToken(t.Context(), rotate, kbkprovisioning.ZoneToken("kaiten", false))
	require.NoError(t, err)

	require.Contains(t, events, "put zone-kaiten")
	require.Contains(t, events, "wait")
	require.Contains(t, events, "revoke")

	assert.Less(t, indexOf(events, "put zone-kaiten"), indexOf(events, "wait"), "publish before waiting")
	assert.Less(t, indexOf(events, "wait"), indexOf(events, "revoke"), "wait before revoking")
}

// A mint the Platform API accepts but the Core listener refuses must not
// overwrite a credential that works, which is why the probe comes before the
// write rather than after it.
func TestRotateTokenLeavesTheStoreAloneWhenTheNewTokenIsRefused(t *testing.T) {
	store := storeWithPrevious()
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{}

	rotate := rotateParams(store, minter, revoker)
	rotate.TokenParams = params(store, minter, probeAnswering(false))

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotate, kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, kbkprovisioning.ErrNewTokenRefused)
	assert.Equal(t, "ksh_previous", store.values["zone-kaiten"], "the working credential must survive a failed rotation")
	assert.Zero(t, store.puts)
	assert.Zero(t, revoker.calls)
	// Reported anyway: the mint happened, so the slug is what lets an operator
	// clean up the credential this rotation stranded.
	assert.NotEmpty(t, rotation.NewSlug)
}

func TestRotateTokenDoesNotRevokeWhatItCannotName(t *testing.T) {
	// A credential with no slug recorded, which the listing does not name
	// either. Revoke takes a slug and the database keeps only a hash -- so this
	// one is retirable from the console and nowhere else.
	store := newFakeStore(map[string]string{"zone-kaiten": "ksh_previous"})
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{}

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotateParams(store, minter, revoker),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.False(t, rotation.Revoked)
	assert.Contains(t, rotation.NotRevokedBecause, "console")
	assert.Zero(t, revoker.calls)
	assert.Equal(t, "ksh_rotated", store.values["zone-kaiten"], "the rotation still publishes")
}

// A credential the bootstrap minted before it recorded slugs: no slug in the
// store, but minted under the key's own name, so the listing names it and the
// rotation can retire it rather than leave it for the console.
func TestRotateTokenFindsAnUnrecordedPredecessorByName(t *testing.T) {
	store := newFakeStore(map[string]string{"zone-kaiten": "ksh_previous"})
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{}

	rotate := rotateParams(store, minter, revoker)
	rotate.Lister = &fakeLister{tokens: []kbkprovisioning.IssuedToken{
		held("zone-kaiten", "system-kaiten-e13997", kbkprovisioning.ZoneTokenScopes),
	}}

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotate, kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.Equal(t, "system-kaiten-e13997", rotation.SupersededSlug)
	assert.True(t, rotation.Revoked)
	assert.Equal(t, []string{"system-kaiten-e13997"}, revoker.gotSlugs)
	assert.Equal(t, rotation.NewSlug, store.values[kbkprovisioning.SlugKey("zone-kaiten")])
}

func TestRotateTokenOnAnEmptyStoreIsAMintNotARotation(t *testing.T) {
	store := newFakeStore(nil)
	minter := &fakeMinter{token: "ksh_first"}
	revoker := &fakeRevoker{}

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotateParams(store, minter, revoker),
		kbkprovisioning.ZoneToken("demo", false))

	require.NoError(t, err)
	assert.False(t, rotation.Revoked)
	assert.Contains(t, rotation.NotRevokedBecause, "first mint")
	assert.Zero(t, revoker.calls)
	assert.Equal(t, "ksh_first", store.values["zone-demo"])
}

// The two-step rotation a zone credential needs: publish now, retire once the
// fleet is known to have turned over.
func TestRotateTokenHonoursSkipRevoke(t *testing.T) {
	store := storeWithPrevious()
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{}

	rotate := rotateParams(store, minter, revoker)
	rotate.SkipRevoke = true

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotate, kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.False(t, rotation.Revoked)
	assert.Contains(t, rotation.NotRevokedBecause, "skip-revoke")
	assert.Equal(t, "zone-kaiten", rotation.SupersededSlug, "the slug to retire later must be reported")
	assert.Zero(t, revoker.calls)
}

// A store that accepts a write and does not hold it -- the wrong namespace, a
// client answering from cache -- must not lead to a revocation.
func TestRotateTokenRefusesToRevokeWhenTheStoreDidNotTakeTheWrite(t *testing.T) {
	store := newFakeStore(map[string]string{
		"zone-kaiten":                          "ksh_previous",
		kbkprovisioning.SlugKey("zone-kaiten"): "zone-kaiten",
	})
	store.swallowsWrites = true
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{}

	_, err := kbkprovisioning.RotateToken(t.Context(), rotateParams(store, minter, revoker),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, kbkprovisioning.ErrRotationUnverified)
	assert.Zero(t, revoker.calls)
}

func TestRotateTokenVerifiesTheRemoteCopyWhenItCan(t *testing.T) {
	store := storeWithPrevious()
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{}

	// Turns over on the third read, the way a PushSecret does: not instantly.
	reads := 0
	rotate := rotateParams(store, minter, revoker)
	rotate.RemoteReader = func(context.Context) (string, error) {
		reads++
		if reads < 3 {
			return "ksh_previous", nil
		}

		return "ksh_rotated", nil
	}
	rotate.RemoteTimeout = 5 * time.Second
	rotate.RemoteInterval = time.Millisecond

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotate, kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.True(t, rotation.RemoteVerified)
	assert.True(t, rotation.Revoked)
	assert.Equal(t, 3, reads)
}

// A remote copy that never turns over means the PushSecret is not working.
// Revoking on a timer in that state is the outage the ordering exists to avoid.
func TestRotateTokenDoesNotRevokeWhenTheRemoteCopyNeverTurnsOver(t *testing.T) {
	store := storeWithPrevious()
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{}

	rotate := rotateParams(store, minter, revoker)
	rotate.RemoteReader = func(context.Context) (string, error) { return "ksh_previous", nil }
	rotate.RemoteTimeout = 20 * time.Millisecond
	rotate.RemoteInterval = time.Millisecond

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotate, kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, kbkprovisioning.ErrRotationUnverified)
	assert.False(t, rotation.RemoteVerified)
	assert.False(t, rotation.Revoked)
	assert.Zero(t, revoker.calls)
	// Published all the same: the new credential is live and stored, and the
	// old one is deliberately still alive.
	assert.Equal(t, "ksh_rotated", store.values["zone-kaiten"])
}

func TestRotateTokenDoesNotRevokeWhenTheWaitIsInterrupted(t *testing.T) {
	store := storeWithPrevious()
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{}

	rotate := rotateParams(store, minter, revoker)
	rotate.Sleep = func(context.Context, time.Duration) error { return context.Canceled }

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotate, kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, context.Canceled)
	assert.False(t, rotation.Revoked)
	assert.Contains(t, rotation.NotRevokedBecause, "interrupted")
	assert.Zero(t, revoker.calls)
}

func TestRotateTokenReportsAFailedRevocation(t *testing.T) {
	store := storeWithPrevious()
	minter := &fakeMinter{token: "ksh_rotated"}
	revoker := &fakeRevoker{err: errors.New("boom")}

	rotation, err := kbkprovisioning.RotateToken(t.Context(), rotateParams(store, minter, revoker),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.Error(t, err)
	assert.False(t, rotation.Revoked)
	// The new credential is live regardless, so the failure is a leftover
	// credential rather than an outage.
	assert.Equal(t, "ksh_rotated", store.values["zone-kaiten"])
}

func TestRotateTokenRequiresAProbe(t *testing.T) {
	store := storeWithPrevious()
	rotate := rotateParams(store, &fakeMinter{token: "x"}, &fakeRevoker{})
	rotate.Probe = nil

	_, err := kbkprovisioning.RotateToken(t.Context(), rotate, kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorContains(t, err, "probe")
}

// recordingStore logs the writes, so a test can assert what happened before
// what rather than only what happened.
type recordingStore struct {
	inner  kbkprovisioning.SecretStore
	events *[]string
}

func (s recordingStore) Get(ctx context.Context, key string) (string, error) {
	return s.inner.Get(ctx, key)
}

func (s recordingStore) Put(ctx context.Context, key, value string) error {
	*s.events = append(*s.events, "put "+key)

	return s.inner.Put(ctx, key, value)
}

func indexOf(events []string, want string) int {
	for index, event := range events {
		if event == want {
			return index
		}
	}

	return -1
}
