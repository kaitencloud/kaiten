package kbkprovisioning_test

import (
	"context"
	"errors"
	"testing"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/saasadmin/kbkprovisioning"
)

const testOrganizationID = "6f1a1a3e-0e7f-4a2f-9f4a-2a1b3c4d5e6f"

// fakeStore is the durable ledger, in memory, with a failure injectable on
// either side of it.
type fakeStore struct {
	values map[string]string
	getErr error
	putErr error

	// swallowsWrites accepts a Put and does not hold it -- what a write to the
	// wrong namespace, or a client answering from cache, looks like from here.
	swallowsWrites bool

	puts int
}

func newFakeStore(values map[string]string) *fakeStore {
	if values == nil {
		values = map[string]string{}
	}

	return &fakeStore{values: values}
}

func (s *fakeStore) Get(_ context.Context, key string) (string, error) {
	if s.getErr != nil {
		return "", s.getErr
	}

	return s.values[key], nil
}

func (s *fakeStore) Put(_ context.Context, key, value string) error {
	if s.putErr != nil {
		return s.putErr
	}

	s.puts++
	if s.swallowsWrites {
		return nil
	}
	s.values[key] = value

	return nil
}

// fakeMinter records what it was asked for, so a test can assert the shape
// of the credential and not just that one was issued.
type fakeMinter struct {
	token string
	err   error

	calls          int
	gotOrgID       string
	gotInput       sdk.MintTokenInput
	omitsPlaintext bool
}

func (m *fakeMinter) Mint(_ context.Context, organizationID string, input sdk.MintTokenInput) (sdk.MintedToken, error) {
	m.calls++
	m.gotOrgID = organizationID
	m.gotInput = input

	if m.err != nil {
		return sdk.MintedToken{}, m.err
	}

	minted := sdk.MintedToken{Name: input.Name}
	if !m.omitsPlaintext {
		token, slug := m.token, input.Name
		minted.Token, minted.Slug = &token, &slug
	}

	return minted, nil
}

func params(store kbkprovisioning.SecretStore, minter kbkprovisioning.TokenMinter, probe kbkprovisioning.TokenProbe) kbkprovisioning.TokenParams {
	return paramsWithRevoker(store, minter, probe, &fakeRevoker{})
}

func paramsWithRevoker(
	store kbkprovisioning.SecretStore,
	minter kbkprovisioning.TokenMinter,
	probe kbkprovisioning.TokenProbe,
	revoker kbkprovisioning.TokenRevoker,
) kbkprovisioning.TokenParams {
	return kbkprovisioning.TokenParams{
		OrganizationID: testOrganizationID,
		Store:          store,
		Minter:         minter,
		Lister:         &fakeLister{},
		Revoker:        revoker,
		Probe:          probe,
	}
}

// fakeLister reports what the platform identity holds in the organization.
// Empty by default, which is the first-run case: nothing held, so nothing to
// retire and the name is free.
type fakeLister struct {
	tokens []kbkprovisioning.IssuedToken
	err    error
	calls  int
}

func (l *fakeLister) List(context.Context, string) ([]kbkprovisioning.IssuedToken, error) {
	l.calls++

	return l.tokens, l.err
}

// listing builds params whose lister reports exactly these credentials.
func listing(
	store kbkprovisioning.SecretStore,
	minter kbkprovisioning.TokenMinter,
	revoker kbkprovisioning.TokenRevoker,
	held ...kbkprovisioning.IssuedToken,
) kbkprovisioning.TokenParams {
	p := paramsWithRevoker(store, minter, probeAnswering(true), revoker)
	p.Lister = &fakeLister{tokens: held}

	return p
}

func probeAnswering(works bool) kbkprovisioning.TokenProbe {
	return func(context.Context, string, kbkprovisioning.ProbeCall) (bool, error) { return works, nil }
}

// held builds the listing entry for a credential kaiten reports as active.
func held(name, slug string, scopes []string) kbkprovisioning.IssuedToken {
	return kbkprovisioning.IssuedToken{Name: name, Slug: slug, Scopes: scopes}
}

func TestEnsureTokenLeavesAPresentCorrectlyScopedTokenAlone(t *testing.T) {
	store := newFakeStore(map[string]string{"zone-kaiten": "ksh_existing"})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker, held("zone-kaiten", "system-kaiten-aaa", kbkprovisioning.ZoneTokenScopes)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.False(t, minted)
	assert.Zero(t, minter.calls, "a healthy token must never be superseded")
	assert.Zero(t, revoker.calls, "and must never be revoked")
	assert.Equal(t, "ksh_existing", store.values["zone-kaiten"])
}

// The failure this whole redesign exists for. A credential that authenticates
// perfectly but no longer grants what its consumer needs used to be reported as
// healthy; onboarding then failed at request time on the missing scope.
func TestEnsureTokenReplacesATokenWhoseScopesNoLongerMatch(t *testing.T) {
	store := newFakeStore(map[string]string{"saas-api-onboarding": "ksh_under_scoped"})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker,
			held("saas-api-onboarding", "system-kaiten-2c8293", []string{"write:instances"})),
		kbkprovisioning.WriterToken("saas-api-onboarding", false))

	require.NoError(t, err)
	assert.True(t, minted)
	assert.Equal(t, "system-kaiten-2c8293", revoker.gotSlug,
		"the predecessor must be retired by the slug the listing reported")
	assert.Equal(t, kbkprovisioning.WriterTokenScopes, minter.gotInput.Scopes)
	assert.Equal(t, "ksh_new", store.values["saas-api-onboarding"])
}

// A credential holding MORE than its spec asks for is replaced too: specs
// narrow as well as widen, and leaving an authority nobody needs is exactly the
// quiet over-permission this comparison is meant to end.
func TestEnsureTokenReplacesATokenHoldingMoreThanItsSpec(t *testing.T) {
	store := newFakeStore(map[string]string{"saas-api": "ksh_over_scoped"})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker,
			held("saas-api", "system-kaiten-bbb", []string{"read:feature_flags", "write:instances"})),
		kbkprovisioning.ReaderToken("saas-api"))

	require.NoError(t, err)
	assert.True(t, minted)
	assert.Equal(t, 1, revoker.calls)
	assert.Equal(t, kbkprovisioning.ReaderTokenScopes, minter.gotInput.Scopes)
}

// Scope order is not a change. Nothing promises the order kaiten returns them
// in, and rewriting a working credential over a reordering would retire one on
// every run.
func TestEnsureTokenIgnoresScopeOrder(t *testing.T) {
	store := newFakeStore(map[string]string{"zone-kaiten": "ksh_existing"})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	reversed := []string{kbkprovisioning.ZoneTokenScopes[1], kbkprovisioning.ZoneTokenScopes[0]}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker, held("zone-kaiten", "system-kaiten-ccc", reversed)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.False(t, minted)
	assert.Zero(t, revoker.calls)
}

func TestEnsureTokenMintsWhenTheStoreIsEmpty(t *testing.T) {
	store := newFakeStore(nil)
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(), listing(store, minter, revoker),
		kbkprovisioning.ZoneToken("demo", false))

	require.NoError(t, err)
	assert.True(t, minted)
	assert.Zero(t, revoker.calls, "nothing was held, so there was nothing to retire")
	assert.Equal(t, "ksh_new", store.values["zone-demo"])
	assert.Equal(t, testOrganizationID, minter.gotOrgID)
	assert.Equal(t, "zone-demo", minter.gotInput.Name)
	assert.Equal(t, kbkprovisioning.ZoneTokenScopes, minter.gotInput.Scopes)
	assert.Nil(t, minter.gotInput.TTL, "a fleet reports for as long as it runs")
}

// A healthy credential minted before slugs were recorded gets its slug
// recorded, so the next rotation can retire it.
func TestEnsureTokenRecordsTheSlugOfAHealthyCredential(t *testing.T) {
	store := newFakeStore(map[string]string{"zone-kaiten": "ksh_existing"})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker, held("zone-kaiten", "system-kaiten-aaa", kbkprovisioning.ZoneTokenScopes)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.False(t, minted)
	assert.Zero(t, minter.calls)
	assert.Zero(t, revoker.calls)
	assert.Equal(t, "ksh_existing", store.values["zone-kaiten"])
	assert.Equal(t, "system-kaiten-aaa", store.values[kbkprovisioning.SlugKey("zone-kaiten")])
}

// What the npd rehearsal of 2026-12-09 hit. RotateToken mints the replacement
// under a name of its own and retires the original; looked up by name alone,
// the rotated credential read as "stored + not listed", and the bootstrap
// re-minted the key and left the rotated credential alive beside it. Looked up
// by the recorded slug, it is the healthy credential it is.
func TestEnsureTokenKeepsARotatedCredential(t *testing.T) {
	store := newFakeStore(map[string]string{
		"zone-kaiten":                          "ksh_rotated",
		kbkprovisioning.SlugKey("zone-kaiten"): "system-kaiten-88a9af",
	})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker,
			held("zone-kaiten-rotated-20261209t061730z", "system-kaiten-88a9af", kbkprovisioning.ZoneTokenScopes)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.False(t, minted)
	assert.Zero(t, minter.calls, "a rotated credential is the stored one, not a lost one")
	assert.Zero(t, revoker.calls)
	assert.Equal(t, "ksh_rotated", store.values["zone-kaiten"])
}

// Mid-rotation: the replacement is stored and its predecessor, still named
// after the key, was left alive with --skip-revoke for revoke-token to retire.
// Nothing for the bootstrap to do.
func TestEnsureTokenLeavesARotationsLivePredecessorToRevokeToken(t *testing.T) {
	store := newFakeStore(map[string]string{
		"zone-kaiten":                          "ksh_rotated",
		kbkprovisioning.SlugKey("zone-kaiten"): "system-kaiten-88a9af",
	})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker,
			held("zone-kaiten", "system-kaiten-e13997", kbkprovisioning.ZoneTokenScopes),
			held("zone-kaiten-rotated-20261209t061730z", "system-kaiten-88a9af", kbkprovisioning.ZoneTokenScopes)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.False(t, minted)
	assert.Zero(t, minter.calls)
	assert.Zero(t, revoker.calls)
}

// Replacing a rotated credential has to free the key's name too, when a
// rotation's predecessor still holds it: minting beside it is a 409.
func TestEnsureTokenReplacingARotatedCredentialAlsoFreesTheName(t *testing.T) {
	store := newFakeStore(map[string]string{
		"zone-kaiten":                          "ksh_rotated",
		kbkprovisioning.SlugKey("zone-kaiten"): "system-kaiten-88a9af",
	})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker,
			held("zone-kaiten", "system-kaiten-e13997", kbkprovisioning.ZoneTokenScopes),
			held("zone-kaiten-rotated-20261209t061730z", "system-kaiten-88a9af", []string{"read:feature_flags"})),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.True(t, minted)
	assert.Equal(t, []string{"system-kaiten-88a9af", "system-kaiten-e13997"}, revoker.gotSlugs,
		"the stored credential first, then whatever still holds the name")
	assert.Equal(t, "zone-kaiten", minter.gotInput.Name)
	assert.Equal(t, "ksh_new", store.values["zone-kaiten"])
	assert.Equal(t, "zone-kaiten", store.values[kbkprovisioning.SlugKey("zone-kaiten")])
}

// A recorded slug whose credential has since been retired falls back to the
// name, and the record is corrected.
func TestEnsureTokenCorrectsAStaleSlug(t *testing.T) {
	store := newFakeStore(map[string]string{
		"zone-kaiten":                          "ksh_existing",
		kbkprovisioning.SlugKey("zone-kaiten"): "system-kaiten-gone",
	})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker, held("zone-kaiten", "system-kaiten-2c5497", kbkprovisioning.ZoneTokenScopes)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.False(t, minted)
	assert.Zero(t, minter.calls)
	assert.Equal(t, "system-kaiten-2c5497", store.values[kbkprovisioning.SlugKey("zone-kaiten")])
}

func TestEnsureTokenRecordsTheSlugOfWhatItMints(t *testing.T) {
	store := newFakeStore(map[string]string{kbkprovisioning.SlugKey("zone-demo"): "system-kaiten-retired"})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(), listing(store, minter, revoker),
		kbkprovisioning.ZoneToken("demo", false))

	require.NoError(t, err)
	assert.True(t, minted)
	// The fake minter reports the name as the slug.
	assert.Equal(t, "zone-demo", store.values[kbkprovisioning.SlugKey("zone-demo")])
}

// A credential kaiten no longer lists has been retired out of band -- most
// often by the platform credential's own revocation cascade. Its name is free,
// so this mints without revoking anything.
func TestEnsureTokenMintsWhenTheCredentialWasRevokedElsewhere(t *testing.T) {
	store := newFakeStore(map[string]string{"zone-kaiten": "ksh_revoked"})
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(), listing(store, minter, revoker),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.True(t, minted)
	assert.Zero(t, revoker.calls, "revoking an already-retired credential would 404")
	assert.Equal(t, "ksh_new", store.values["zone-kaiten"])
}

// The plaintext exists once, at mint. If the store lost it, the live credential
// is unusable by anyone -- so it is retired and replaced rather than left to
// hold its name forever.
func TestEnsureTokenReplacesALiveCredentialWhosePlaintextIsLost(t *testing.T) {
	store := newFakeStore(nil)
	minter := &fakeMinter{token: "ksh_new"}
	revoker := &fakeRevoker{}

	minted, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker, held("zone-kaiten", "system-kaiten-ddd", kbkprovisioning.ZoneTokenScopes)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.NoError(t, err)
	assert.True(t, minted)
	assert.Equal(t, "system-kaiten-ddd", revoker.gotSlug,
		"the unusable credential holds the name, so it has to be retired first")
	assert.Equal(t, "ksh_new", store.values["zone-kaiten"])
}

// An unreachable Kaiten must not read as "holds nothing": minting on it would
// issue a duplicate on every blip, and each one is non-expiring.
func TestEnsureTokenTreatsAnUnansweredListingAsFatal(t *testing.T) {
	store := newFakeStore(map[string]string{"zone-kaiten": "ksh_existing"})
	minter := &fakeMinter{token: "ksh_new"}
	listErr := errors.New("connection refused")

	p := params(store, minter, probeAnswering(true))
	p.Lister = &fakeLister{err: listErr}

	_, err := kbkprovisioning.EnsureToken(t.Context(), p, kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, listErr)
	assert.Zero(t, minter.calls)
	assert.Equal(t, "ksh_existing", store.values["zone-kaiten"])
}

// A failed revoke stops the run before the mint. Minting anyway would be
// refused for the name conflict the revoke was there to clear, and reporting
// the 409 instead of the real cause would send the reader to the wrong place.
func TestEnsureTokenDoesNotMintWhenTheRevokeFails(t *testing.T) {
	store := newFakeStore(map[string]string{"zone-kaiten": "ksh_existing"})
	minter := &fakeMinter{token: "ksh_new"}
	revokeErr := errors.New("revoke refused")
	revoker := &fakeRevoker{err: revokeErr}

	_, err := kbkprovisioning.EnsureToken(t.Context(),
		listing(store, minter, revoker, held("zone-kaiten", "system-kaiten-eee", []string{"read:feature_flags"})),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, revokeErr)
	assert.Zero(t, minter.calls)
	assert.Equal(t, "ksh_existing", store.values["zone-kaiten"])
}

func TestEnsureTokenRejectsAMintWithoutPlaintext(t *testing.T) {
	store := newFakeStore(nil)
	minter := &fakeMinter{omitsPlaintext: true}

	_, err := kbkprovisioning.EnsureToken(t.Context(), params(store, minter, probeAnswering(true)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, kbkprovisioning.ErrNoPlaintext)
	assert.Zero(t, store.puts, "an empty credential must never reach the store")
}

func TestEnsureTokenPropagatesAMintFailure(t *testing.T) {
	store := newFakeStore(nil)
	mintErr := errors.New("over the token limit")
	minter := &fakeMinter{err: mintErr}

	_, err := kbkprovisioning.EnsureToken(t.Context(), params(store, minter, probeAnswering(true)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, mintErr)
	assert.Zero(t, store.puts)
}

// A mint that cannot be stored is an active credential nobody can use, so
// the run has to fail loudly rather than report the zone provisioned.
func TestEnsureTokenFailsWhenTheMintCannotBeStored(t *testing.T) {
	store := newFakeStore(nil)
	store.putErr = errors.New("secret is immutable")
	minter := &fakeMinter{token: "ksh_new"}

	_, err := kbkprovisioning.EnsureToken(t.Context(), params(store, minter, probeAnswering(true)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, store.putErr)
}

func TestEnsureTokenPropagatesAStoreFailure(t *testing.T) {
	store := newFakeStore(nil)
	store.getErr = errors.New("forbidden")
	minter := &fakeMinter{token: "ksh_new"}

	_, err := kbkprovisioning.EnsureToken(t.Context(), params(store, minter, probeAnswering(true)),
		kbkprovisioning.ZoneToken("kaiten", false))

	require.ErrorIs(t, err, store.getErr)
	assert.Zero(t, minter.calls, "an unreadable store says nothing about whether a credential exists")
}

// The reader credential shares the whole mechanism with the zones' and
// differs only in what it may do, which is the point of the spec.
func TestEnsureTokenMintsAReaderWithReaderScopes(t *testing.T) {
	store := newFakeStore(nil)
	minter := &fakeMinter{token: "ksh_reader"}

	minted, err := kbkprovisioning.EnsureToken(t.Context(), params(store, minter, probeAnswering(true)),
		kbkprovisioning.ReaderToken("saas-api"))

	require.NoError(t, err)
	assert.True(t, minted)
	assert.Equal(t, "ksh_reader", store.values["saas-api"])
	assert.Equal(t, "saas-api", minter.gotInput.Name)
	assert.Equal(t, kbkprovisioning.ReaderTokenScopes, minter.gotInput.Scopes)
	assert.NotContains(t, minter.gotInput.Scopes, "write:instances", "a reader must never be able to meter")
}

// The onboarding writer shares the mechanism too, and differs from the reader
// in the opposite direction: it writes instances, reads the deployment zone
// that names its Clerk application, and evaluates nothing.
func TestEnsureTokenMintsAWriterWithWriterScopes(t *testing.T) {
	store := newFakeStore(nil)
	minter := &fakeMinter{token: "ksh_writer"}

	minted, err := kbkprovisioning.EnsureToken(t.Context(), params(store, minter, probeAnswering(true)),
		kbkprovisioning.WriterToken("saas-api-onboarding", false))

	require.NoError(t, err)
	assert.True(t, minted)
	assert.Equal(t, "ksh_writer", store.values["saas-api-onboarding"])
	assert.Equal(t, "saas-api-onboarding", minter.gotInput.Name)
	assert.Equal(t, []string{"write:instances", "read:deployment_zones"}, minter.gotInput.Scopes)
	assert.NotContains(t, minter.gotInput.Scopes, "read:feature_flags",
		"onboarding has no business asking questions about other organizations")
	assert.NotContains(t, minter.gotInput.Scopes, "write:deployment_zones",
		"onboarding chooses among zones and must never be able to repoint one")
}

func TestZoneTokenNamesTheZone(t *testing.T) {
	spec := kbkprovisioning.ZoneToken("kaiten", false)

	assert.Equal(t, "zone-kaiten", spec.Key)
	assert.Equal(t, kbkprovisioning.ZoneTokenScopes, spec.Scopes)
	assert.Equal(t, kbkprovisioning.ProbeFeatureFlags, spec.Probe)
}

func TestAZoneServingPlanAndUsageAlsoMintsCustomerSessions(t *testing.T) {
	t.Parallel()

	reporter := kbkprovisioning.ZoneToken("demo", false)
	console := kbkprovisioning.ZoneToken("kaiten", true)

	assert.Equal(t, kbkprovisioning.ZoneTokenScopes, reporter.Scopes)
	assert.Equal(t, []string{"write:instances", "read:feature_flags", "write:customer_sessions"}, console.Scopes)
	assert.Equal(t, []string{"write:instances", "read:feature_flags"}, kbkprovisioning.ZoneTokenScopes,
		"widening one zone's credential must not widen the shared set")
	assert.Equal(t, kbkprovisioning.ProbeFeatureFlags, console.Probe)
}

func TestWriterTokenNamesTheConsumer(t *testing.T) {
	spec := kbkprovisioning.WriterToken("saas-api-onboarding", false)

	assert.Equal(t, "saas-api-onboarding", spec.Key)
	assert.Equal(t, kbkprovisioning.WriterTokenScopes, spec.Scopes)
	assert.Equal(t, kbkprovisioning.ProbeDeploymentZones, spec.Probe)
}

// The onboarding credential reads the deployment zone naming its Clerk
// application, so read:deployment_zones is not optional -- without it every
// onboarding fails at the zone lookup with a 403, which is how it was found.
//
// read, never write: onboarding chooses among zones and never edits one, and a
// credential that could edit one could repoint a whole fleet's customers at
// another Clerk tenant by changing a single metadata key.
func TestWriterTokenReadsDeploymentZonesAndCannotWriteThem(t *testing.T) {
	assert.Contains(t, kbkprovisioning.WriterTokenScopes, "read:deployment_zones")
	assert.Contains(t, kbkprovisioning.WriterTokenScopes, "write:instances")
	assert.NotContains(t, kbkprovisioning.WriterTokenScopes, "write:deployment_zones")

	// Flags stay out: a credential that reads them can be made to answer
	// questions about every organization in the deployment.
	assert.NotContains(t, kbkprovisioning.WriterTokenScopes, "read:feature_flags")
	assert.NotContains(t, kbkprovisioning.WriterTokenScopes, "write:billing", "a deployment that sells no checkout")
}

// Where saas-api provisions organizations from kaiten.sh's checkout, the writer
// reads the sessions and removes what an owner never accepted.
func TestTheCheckoutWriterAlsoReadsSessionsAndRemovesWhatWasNotAccepted(t *testing.T) {
	spec := kbkprovisioning.WriterToken("saas-api-onboarding", true)

	assert.Subset(t, spec.Scopes, kbkprovisioning.WriterTokenScopes)
	assert.Contains(t, spec.Scopes, "write:billing")
	assert.Contains(t, spec.Scopes, "write:customers")
	assert.NotContains(t, spec.Scopes, "write:deployment_zones")
	assert.Len(t, kbkprovisioning.WriterTokenScopes, 2, "the shared list is not extended in place")
}
