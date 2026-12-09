package kbkprovisioning

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	sdk "github.com/kaitencloud/sdk-go"
)

// RotateToken exists because EnsureToken cannot rotate.
//
// EnsureToken probes the stored credential and returns when it still works, by
// design: these credentials do not expire, so minting unconditionally would
// leave one live credential per install behind every run. That makes it a
// repair mechanism -- it can only replace a credential that is ALREADY broken.
// Nothing in this repository could replace a working one, which is what a
// planned rotation is.
//
// The order below is the whole point, and it is the opposite of the obvious
// one. Revoke-then-mint would take the fleet's live credential away and leave
// every gated create in that installation answering 503 until the replacement
// propagated -- minutes at best, and an hour if the credential travels through
// a PushSecret. So: mint, prove the new one works, publish it, confirm it
// landed, wait for the fleet to pick it up, and only then revoke the old one.
//
// EnsureToken is untouched. This is a separate path for a separate job.

// slugKeySuffix names the store key that records which token row the stored
// plaintext belongs to.
//
// It is recorded because a rotation must be able to retire the credential it
// superseded, and it records it rather than looking it up so that the slug it
// revokes is the one it actually replaced -- a lookup by name would answer with
// whatever holds the name now, which after a concurrent run is not the same
// credential.
//
// EnsureToken resolves a slug the other way, through TokenLister, because it is
// servicing a credential it may not have minted itself and so has no recorded
// slug to trust.
const slugKeySuffix = ".slug"

// SlugKey returns the store key holding the slug of the token currently stored
// under key.
func SlugKey(key string) string {
	return key + slugKeySuffix
}

// ErrRotationUnverified is returned when a rotation could not confirm the new
// credential reached where it had to reach. The new credential is live and
// stored when this happens; the old one is deliberately left alive.
var ErrRotationUnverified = errors.New("rotation could not be verified")

// ErrNewTokenRefused is returned when the freshly minted credential does not
// authenticate. Checked before the store is written, so the working credential
// that was there stays there.
var ErrNewTokenRefused = errors.New("freshly minted token was refused")

// TokenRevoker is the revoking half of sdk-go's PlatformTokens namespace.
type TokenRevoker interface {
	Revoke(ctx context.Context, organizationID, tokenSlug string) error
}

// RemoteReader reads back the value a credential has propagated to, one hop
// outside this cluster -- for a zone credential, the Secrets Manager secret its
// PushSecret writes and the fleet's own ExternalSecret reads.
//
// This is the only step in a rotation that OBSERVES propagation rather than
// waiting for it, and it is optional because it needs cross-account read access
// the rotating pod may not have.
type RemoteReader func(ctx context.Context) (string, error)

// RotateParams is what RotateToken needs on top of TokenParams.
type RotateParams struct {
	TokenParams

	// Now names the rotation. Injected so the generated token name is
	// deterministic under test.
	Now func() time.Time

	// Sleep is the propagation wait. Injected for the same reason, and it must
	// honour ctx so a cancelled rotation stops waiting.
	Sleep func(ctx context.Context, d time.Duration) error

	// RemoteReader, when set, is polled until it returns the new credential.
	// A rotation that cannot confirm this does not revoke.
	RemoteReader   RemoteReader
	RemoteTimeout  time.Duration
	RemoteInterval time.Duration

	// PropagationWait is how long to wait after publishing before revoking.
	//
	// It is a WAIT, not a check. Nothing in the Platform API reports when a
	// credential was last used -- MintedToken carries CreatedAt, ExpiresAt and
	// RevokedAt and no lastUsedAt -- so "the fleet is using the new one" is not
	// observable from here. What is observable is the store read-back and, when
	// RemoteReader is set, the remote copy. Past that point this is an estimate
	// of the consumer's own refresh, and the consumer's refresh is what decides
	// whether it is long enough:
	//
	//   - a consumer in THIS cluster reads its key off a mounted Secret, so the
	//     bound is the kubelet's sync period plus the reporter's 1 Hz file
	//     poll. A minute or two is generous.
	//   - a consumer in ANOTHER cluster reads a copy: this Secret is pushed to
	//     the store by a PushSecret (refreshInterval 1h in the chart) and read
	//     from it by that fleet's own ExternalSecret on its own interval. Hours,
	//     not minutes, and RemoteReader only closes the first of those two hops.
	//
	// Which is why a zone credential should be rotated in two steps -- SkipRevoke
	// now, revoke once the fleet is known to have turned over -- rather than by
	// naming a wait long enough to be safe and hoping.
	PropagationWait time.Duration

	// SkipRevoke leaves the superseded credential alive and reports its slug,
	// so revoking it can be a separate, later decision.
	SkipRevoke bool
}

// Rotation reports what a rotation did, including what it declined to do.
type Rotation struct {
	// NewName and NewSlug identify the credential now in the store. NewSlug is
	// what a later revocation of THIS credential will need.
	NewName string
	NewSlug string

	// SupersededSlug is the credential this rotation replaced, empty when the
	// store held none or when its slug was never recorded.
	SupersededSlug string

	// Revoked says whether the superseded credential was retired. When false,
	// NotRevokedBecause says why, and the credential is still live.
	Revoked           bool
	NotRevokedBecause string

	// RemoteVerified is true only when RemoteReader was set and returned the
	// new credential. False means propagation past this cluster was not
	// observed, whether because it was not checked or because it was not
	// reached.
	RemoteVerified bool
}

// RotateToken replaces a working credential with a new one.
//
// Returns the rotation even alongside an error, so a caller can report the slug
// of a credential that was minted but could not be verified rather than
// stranding it.
func RotateToken(ctx context.Context, params RotateParams, spec TokenSpec) (Rotation, error) {
	if err := params.validate(); err != nil {
		return Rotation{}, err
	}

	previous, err := params.Store.Get(ctx, spec.Key)
	if err != nil {
		return Rotation{}, fmt.Errorf("read stored token %q: %w", spec.Key, err)
	}
	previousSlug, err := params.Store.Get(ctx, SlugKey(spec.Key))
	if err != nil {
		return Rotation{}, fmt.Errorf("read stored token slug for %q: %w", spec.Key, err)
	}
	if previous != "" && previousSlug == "" && params.Lister != nil {
		// No slug recorded: a credential the bootstrap minted before it
		// recorded slugs. It was minted under the key's own name, so the
		// listing names it -- without this, the first rotation of every such
		// credential could only be finished from the console.
		issued, err := params.Lister.List(ctx, params.OrganizationID)
		if err != nil {
			return Rotation{}, fmt.Errorf("list issued tokens to find the predecessor of %q: %w", spec.Key, err)
		}
		if named := findIssuedToken(issued, spec.Key); named != nil {
			previousSlug = named.Slug
		}
	}

	// A rotation mints under a fresh name: MintTokenInput.Name must be unique
	// among an organization's ACTIVE tokens, and for the length of a rotation
	// both credentials are active.
	name := rotationName(spec.Key, params.Now())

	minted, err := params.Minter.Mint(ctx, params.OrganizationID, sdk.MintTokenInput{
		Name:   name,
		Scopes: spec.Scopes,
		// No TTL, as everywhere else: an expiry nobody renews is a scheduled
		// outage on every gated create.
		TTL: nil,
	})
	if err != nil {
		return Rotation{}, fmt.Errorf("mint replacement token %q: %w", name, err)
	}
	if minted.Token == nil || *minted.Token == "" {
		return Rotation{}, fmt.Errorf("mint replacement token %q: %w", name, ErrNoPlaintext)
	}

	rotation := Rotation{NewName: name, SupersededSlug: previousSlug}
	if minted.Slug != nil {
		rotation.NewSlug = *minted.Slug
	}

	// Before the store is written, on purpose. A mint the API accepts but the
	// Core listener refuses -- wrong scopes, a service account already
	// disabled -- must not overwrite a credential that works.
	works, err := params.Probe(ctx, *minted.Token, spec.Probe)
	if err != nil {
		return rotation, fmt.Errorf("probe replacement token %q: %w", name, err)
	}
	if !works {
		return rotation, fmt.Errorf("%w: %q, scopes %v", ErrNewTokenRefused, name, spec.Scopes)
	}

	// Plaintext first, slug second: the plaintext is what consumers read, and a
	// slug written against a credential nobody can use would be worse than a
	// credential with no slug recorded.
	if err := params.Store.Put(ctx, spec.Key, *minted.Token); err != nil {
		return rotation, fmt.Errorf("store replacement token %q: %w", spec.Key, err)
	}
	if err := params.Store.Put(ctx, SlugKey(spec.Key), rotation.NewSlug); err != nil {
		return rotation, fmt.Errorf("store replacement token slug for %q: %w", spec.Key, err)
	}

	// Read-back, which is a real check and not a formality: it is what catches
	// a write that went to the wrong namespace, or a client answering from a
	// cache.
	if err := verifyStored(ctx, params.Store, spec.Key, *minted.Token, rotation.NewSlug); err != nil {
		return rotation, err
	}

	if params.RemoteReader != nil {
		if err := params.waitForRemote(ctx, *minted.Token); err != nil {
			return rotation, err
		}
		rotation.RemoteVerified = true
	}

	slog.InfoContext(ctx, "replacement credential published",
		"token", spec.Key, "name", name, "slug", rotation.NewSlug, "remoteVerified", rotation.RemoteVerified)

	if reason := params.revocationRefusal(previous, previousSlug); reason != "" {
		rotation.NotRevokedBecause = reason
		slog.WarnContext(ctx, "superseded credential left alive",
			"token", spec.Key, "supersededSlug", previousSlug, "reason", reason)

		return rotation, nil
	}

	// The wait, and then the revoke. Never the other way round.
	if params.PropagationWait > 0 {
		slog.InfoContext(ctx, "waiting for consumers to pick up the new credential",
			"token", spec.Key, "wait", params.PropagationWait)
		if err := params.Sleep(ctx, params.PropagationWait); err != nil {
			rotation.NotRevokedBecause = "the propagation wait was interrupted"

			return rotation, fmt.Errorf("wait for propagation of %q: %w", spec.Key, err)
		}
	}

	if err := params.Revoker.Revoke(ctx, params.OrganizationID, previousSlug); err != nil {
		rotation.NotRevokedBecause = "revoking it failed"

		return rotation, fmt.Errorf("revoke superseded token %q: %w", previousSlug, err)
	}
	rotation.Revoked = true

	slog.InfoContext(ctx, "superseded credential revoked", "token", spec.Key, "slug", previousSlug)

	return rotation, nil
}

// revocationRefusal returns why the superseded credential must be left alone,
// or "" when it may be revoked.
func (p RotateParams) revocationRefusal(previous, previousSlug string) string {
	switch {
	case p.SkipRevoke:
		return "--skip-revoke was requested"
	case p.Revoker == nil:
		return "no revoker was configured"
	case previous == "":
		return "there was no previous credential: this was a first mint, not a rotation"
	case previousSlug == "":
		return "the superseded credential's slug was never recorded, so the API cannot revoke it -- retire it from the console"
	default:
		return ""
	}
}

// waitForRemote polls the remote copy until it holds the new credential.
//
// Bounded and loud. A remote copy that never turns over means the PushSecret is
// not working, and revoking on the strength of a timer in that state is exactly
// the outage this whole ordering exists to avoid.
func (p RotateParams) waitForRemote(ctx context.Context, want string) error {
	ctx, cancel := context.WithTimeout(ctx, p.RemoteTimeout)
	defer cancel()

	ticker := time.NewTicker(p.RemoteInterval)
	defer ticker.Stop()

	attempts := 0
	var lastErr error
	for {
		attempts++

		got, err := p.RemoteReader(ctx)
		switch {
		case err != nil:
			lastErr = err
		case got == want:
			return nil
		default:
			lastErr = errors.New("the remote copy still holds the previous credential")
		}

		select {
		case <-ctx.Done():
			return fmt.Errorf("%w: the remote copy did not hold the new credential within %s (%d attempts, last: %v)",
				ErrRotationUnverified, p.RemoteTimeout, attempts, lastErr)
		case <-ticker.C:
		}
	}
}

func (p RotateParams) validate() error {
	switch {
	case p.Store == nil:
		return errors.New("rotation needs a store")
	case p.Minter == nil:
		return errors.New("rotation needs a minter")
	case p.Probe == nil:
		return errors.New("rotation needs a probe: a rotation that cannot check the new credential is a rotation that breaks the fleet")
	case p.Now == nil:
		return errors.New("rotation needs a clock")
	case p.Sleep == nil && p.PropagationWait > 0:
		return errors.New("rotation needs a sleep function to honour the propagation wait")
	case p.RemoteReader != nil && (p.RemoteTimeout <= 0 || p.RemoteInterval <= 0):
		return errors.New("remote verification needs a positive timeout and interval")
	default:
		return nil
	}
}

func verifyStored(ctx context.Context, store SecretStore, key, wantToken, wantSlug string) error {
	storedToken, err := store.Get(ctx, key)
	if err != nil {
		return fmt.Errorf("read back stored token %q: %w", key, err)
	}
	if storedToken != wantToken {
		return fmt.Errorf("%w: the store does not hold the credential just written to %q", ErrRotationUnverified, key)
	}

	storedSlug, err := store.Get(ctx, SlugKey(key))
	if err != nil {
		return fmt.Errorf("read back stored token slug for %q: %w", key, err)
	}
	if storedSlug != wantSlug {
		return fmt.Errorf("%w: the store does not hold the slug just written for %q", ErrRotationUnverified, key)
	}

	return nil
}

// rotationName is the new credential's name: the consumer's key plus the
// rotation's timestamp, which keeps it unique among active tokens and makes the
// token list in the console readable.
func rotationName(key string, at time.Time) string {
	return fmt.Sprintf("%s-rotated-%s", key, at.UTC().Format("20060102t150405z"))
}
