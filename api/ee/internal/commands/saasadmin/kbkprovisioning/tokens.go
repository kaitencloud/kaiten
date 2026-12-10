// Package kbkprovisioning holds the parts of the Kaiten-by-Kaiten
// bootstrap that have to be idempotent against state this command does not
// own: the credentials the deployment issues for its own consumers, and the
// ConfigMap that publishes the vendor's own organization identity to the
// KbK API.
//
// Everything here is behind a small interface so it can be tested without a
// cluster or a live Kaiten. The orchestration -- what runs in what order --
// stays in the command itself.
package kbkprovisioning

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"

	sdk "github.com/kaitencloud/sdk-go"
)

// ErrNoPlaintext is returned when the API accepts a mint but hands back no
// token to store. It cannot happen against a healthy Kaiten; it is checked
// because the alternative is writing an empty credential into the store.
var ErrNoPlaintext = errors.New("minted token carries no plaintext")

// Scopes for the three kinds of credential this deployment issues. All are
// deliberately narrower than the platform credential that mints them: a
// leaked consumer credential must not be able to administer anything.
var (
	// ZoneTokenScopes is what a standalone fleet's reporter actually
	// needs: report usage against its instances, and read the flags it
	// evaluates.
	ZoneTokenScopes = []string{"write:instances", "read:feature_flags"}

	// CustomerSessionsScope is added to a zone's credential when that
	// installation's console serves Plan & usage: saas-api mints a KbK customer
	// session (kst_) for the caller's organization with it. See
	// kbkbootstrap.Zone.CustomerSessions for which zones.
	CustomerSessionsScope = "write:customer_sessions"

	// ReaderTokenScopes is for a consumer that only evaluates flags and
	// meters nothing. None on this deployment today: saas-api's own credential,
	// which was one, reads licences as well -- see SaaSAPITokenScopes.
	ReaderTokenScopes = []string{"read:feature_flags"}

	// SaaSAPITokenScopes is saas-api's own credential: the demo-sandbox flag its
	// demo module evaluates, and the webhook events it counts against each
	// organization's licence -- a usage report on the organization's instance,
	// which takes write:instances, as the zone credentials' reports do. It writes
	// usage and nothing else: renaming an instance and reading a zone stay the
	// onboarding writer's, below.
	//
	// It counts against every organization's licence in the deployment, which is
	// the job it exists for. It is never handed to a fleet: a fleet's saas-api
	// reports with the fleet's own zone credential.
	SaaSAPITokenScopes = []string{"read:feature_flags", "write:instances"}

	// WriterTokenScopes is for saas-api's onboarding endpoint, the one
	// consumer that writes instances. It does two things with this credential:
	//
	//   1. renames a newly onboarded instance to the slug its Clerk
	//      organization derives to. That rename reads two instances before it
	//      writes one, which write:instances already covers -- write:X implies
	//      read:X in kaiten's own check.
	//
	//   2. reads the instance's deployment zone, to find the Clerk application
	//      that zone's metadata names (onboarding.ClerkApplicationMetadataKey).
	//      That is a different resource, and write:instances does not reach it:
	//      the implication is per module, not global.
	//
	// read:deployment_zones, never write. Onboarding chooses among zones; it
	// never edits one, and a credential that could would be able to repoint a
	// whole fleet's customers at another Clerk tenant by editing one metadata
	// key.
	//
	// Deliberately still not the union with ReaderTokenScopes, even though that
	// would have let one probe serve every credential: a credential that
	// reads flags is a credential that can be made to answer questions about
	// every organization in the deployment, and onboarding has no business
	// asking any.
	WriterTokenScopes = []string{"write:instances", "read:deployment_zones"}

	// CheckoutWriterTokenScopes are what the onboarding writer also needs where
	// saas-api provisions organizations from kaiten.sh's anonymous checkout
	// (onboarding/checkout.go, billing spec §18.2 rule 7):
	//
	//   - write:billing reads the checkout sessions (read:billing, implied) and
	//     cancels the subscription of an organization nobody accepted;
	//   - write:customers deletes that organization's KbK customer.
	//
	// Only there: a deployment that sells no checkout has no use for either, and
	// a KbK that predates billing would refuse to mint them.
	CheckoutWriterTokenScopes = []string{"write:billing", "write:customers"}
)

// ProbeCall names an authenticated read made WITH a credential, to prove that
// credential works.
//
// One caller: RotateToken, which mints a replacement and probes it before
// overwriting the working credential in the store -- a mint the API accepts but
// the Core listener refuses must not replace something that serves.
//
// It belongs to the spec rather than being one fixed call, because a credential
// can only be probed with something its own scopes cover: the reader and the
// zones hold read:feature_flags, the onboarding writer holds neither.
//
// EnsureToken does NOT use this to decide whether to replace a credential, and
// deliberately no longer can. A probe answers "does this authenticate", which is
// a proxy for that question and a lossy one -- a credential can authenticate
// perfectly and still lack a scope its consumer has since started needing. It
// did, and every onboarding failed on a 403 the bootstrap reported as healthy.
// EnsureToken compares scopes instead; see its doc comment.
type ProbeCall string

const (
	// ProbeFeatureFlags lists feature flags, which read:feature_flags covers.
	ProbeFeatureFlags ProbeCall = "list-feature-flags"

	// ProbeInstances lists instances, which read:instances covers -- and
	// write:instances implies read:instances in kaiten's own scope check
	// (api/pkg/scope.HasScope), so this is the cheapest read a write-only
	// credential can be asked to make.
	//
	// saas-api's own credential's probe, because read:instances is the scope it
	// most recently gained (see ProbeDeploymentZones for why the newest scope is
	// the one to ask about). The onboarding writer, which used it first, moved
	// to ProbeDeploymentZones for that same reason.
	ProbeInstances ProbeCall = "list-instances"

	// ProbeDeploymentZones lists deployment zones, which read:deployment_zones
	// covers.
	//
	// This is the onboarding writer's probe rather than ProbeInstances, and
	// the choice is load-bearing rather than cosmetic. read:deployment_zones
	// is the scope that credential most recently gained, so it is the one an
	// already-minted credential is most likely to be missing -- and a probe
	// that asks the older question would pass on a credential that cannot do
	// the newer job. Asking this one makes an under-scoped credential fail the
	// probe, which is what supersedes and re-mints it.
	ProbeDeploymentZones ProbeCall = "list-deployment-zones"
)

// IssuedToken is one credential the platform identity currently holds in the
// target organization, as kaiten reports it. Enough to decide what to do with it
// and to address it for revocation; deliberately not enough to use it -- the
// listing carries no value, and could not, since the plaintext exists once, at
// mint.
type IssuedToken struct {
	Name   string
	Slug   string
	Scopes []string
}

// TokenLister names the credentials the platform identity holds in one
// organization.
//
// Revocation is addressed by SLUG, and a slug is server-generated with a random
// suffix; the name is the only thing this side chose. Without a way back from
// one to the other, a credential this bootstrap minted could not be retired by
// this bootstrap -- which is what made replacing one impossible, because minting
// beside a live predecessor of the same name is refused.
type TokenLister interface {
	List(ctx context.Context, organizationID string) ([]IssuedToken, error)
}

// SecretStore is the durable ledger for a zone's credential. The database
// holds only hashes, so a minted token's plaintext exists exactly once: if
// the store does not have it, nobody does, and the zone needs a new one.
type SecretStore interface {
	// Get returns the stored value, or "" when the store holds nothing
	// under key. A missing store is not an error -- the first run has
	// nothing to find.
	Get(ctx context.Context, key string) (string, error)
	Put(ctx context.Context, key, value string) error
}

// TokenMinter is the minting half of sdk-go's PlatformTokens namespace.
type TokenMinter interface {
	Mint(ctx context.Context, organizationID string, input sdk.MintTokenInput) (sdk.MintedToken, error)
}

// TokenProbe answers whether a stored credential still authenticates, using
// the call its spec names.
//
// The two return values are not redundant: false means the API refused the
// token and it must be superseded, while an error means the API could not
// be asked at all. Collapsing them would mint a duplicate credential every
// time Kaiten was briefly unreachable.
type TokenProbe func(ctx context.Context, token string, call ProbeCall) (bool, error)

// TokenParams is what EnsureToken needs to service any credential.
type TokenParams struct {
	OrganizationID string
	Store          SecretStore
	Minter         TokenMinter
	Lister         TokenLister

	// Revoker retires a superseded credential.
	//
	// Required by EnsureToken, which cannot replace a credential without first
	// retiring the one holding its name. Optional for RotateToken, where nil
	// means never revoke -- a supported way to run a rotation: rotate now,
	// retire the predecessor once the fleet is known to have turned over.
	Revoker TokenRevoker

	// Probe proves a freshly minted credential works. Used by RotateToken only;
	// see ProbeCall.
	Probe TokenProbe
}

// TokenSpec names one credential this deployment issues, says how much it may
// do, and says how to tell whether the stored one is still alive. Key is both
// the store key and the token's name, so a stored credential and the row
// behind it are findable from each other.
type TokenSpec struct {
	Key    string
	Scopes []string
	Probe  ProbeCall
}

// ZoneToken is the reporting credential for one deployment zone. One key
// per zone in one store, so adding a fleet adds a key rather than a
// resource.
//
// customerSessions widens it with CustomerSessionsScope, for an installation
// whose saas-api mints Plan & usage sessions with it. Widening an existing
// credential is self-applying: EnsureToken sees the scopes differ and replaces
// it.
func ZoneToken(zoneSlug string, customerSessions bool) TokenSpec {
	scopes := ZoneTokenScopes
	if customerSessions {
		scopes = append(slices.Clone(ZoneTokenScopes), CustomerSessionsScope)
	}

	return TokenSpec{Key: "zone-" + zoneSlug, Scopes: scopes, Probe: ProbeFeatureFlags}
}

// ReaderToken is the credential for a named consumer that only reads.
func ReaderToken(name string) TokenSpec {
	return TokenSpec{Key: name, Scopes: ReaderTokenScopes, Probe: ProbeFeatureFlags}
}

// SaaSAPIToken is saas-api's own credential: it evaluates the demo-sandbox flag,
// and counts each webhook event it publishes against the organization's licence.
//
// Probed by listing instances rather than flags. Flags it has read since the
// beginning, so probing with them would pass on a credential minted before it
// reached instances at all. A credential holding read:instances still passes the
// probe without the write:instances it now needs -- no read can tell the two
// apart -- which is why EnsureToken compares scopes rather than probing: an
// installation upgrading from the read-only credential re-mints it on the next
// bootstrap. See ProbeCall.
func SaaSAPIToken(name string) TokenSpec {
	return TokenSpec{Key: name, Scopes: SaaSAPITokenScopes, Probe: ProbeInstances}
}

// WriterToken is the credential for saas-api's onboarding endpoint: it renames
// each newly onboarded instance to its derived slug, and reads that instance's
// deployment zone to find the Clerk application the zone names.
//
// Probed by listing deployment zones rather than instances or flags. Flags it
// cannot read at all; instances it can, but that is the capability it has held
// since the beginning, so probing with it would pass on a credential minted
// before read:deployment_zones was required and leave onboarding failing at
// request time. See ProbeCall.
//
// checkout adds CheckoutWriterTokenScopes, for a deployment that provisions
// organizations from kaiten.sh's anonymous checkout.
func WriterToken(name string, checkout bool) TokenSpec {
	scopes := append([]string(nil), WriterTokenScopes...)
	if checkout {
		scopes = append(scopes, CheckoutWriterTokenScopes...)
	}

	return TokenSpec{Key: name, Scopes: scopes, Probe: ProbeDeploymentZones}
}

// EnsureToken gives the consumer a working credential, and reports whether it
// minted one.
//
// # Two inputs, one decision
//
// What the store holds, and what kaiten reports for the credential it holds --
// present or not, and with which scopes:
//
//	stored + listed + scopes match   nothing to do
//	stored + listed + scopes differ  retire it, mint the successor
//	stored + not listed              already retired: mint, the name is free
//	no stored + listed               the plaintext is lost: retire it, mint
//	no stored + not listed           first run: mint
//
// # Which listed credential is the stored one
//
// The one whose slug the store recorded under SlugKey, when it is still
// active; otherwise the one named after the key. The slug comes first because
// RotateToken mints the replacement under a name of its own
// (<key>-rotated-<time>) and retires the original: looked up by name alone, a
// rotated credential reads as "stored + not listed", and the next bootstrap
// re-minted the key and left the rotated credential alive beside it (npd,
// 2026-12-09). The name stays the fallback for credentials minted before slugs
// were recorded, and for a slug whose credential has since been retired.
//
// Every path records the slug of the credential the store ends up holding, so
// the next RotateToken can name its predecessor.
//
// Skip-if-healthy rather than mint-every-run, because these credentials do not
// expire: a run that minted unconditionally would leave one live credential per
// install behind it, and rotating the platform credential would then cascade an
// unknown number of them away at once.
//
// # Why scopes, and not a probe
//
// This used to make an authenticated call WITH the stored credential and read a
// refusal as "replace it". That answers "does this authenticate", which is not
// the question being asked: a credential can authenticate perfectly and still
// lack a scope its consumer has since started needing. It did -- onboarding
// began reading deployment zones, the credential kept passing its probe, and
// every onboarding failed on a 403 this function reported as healthy.
//
// Patching it meant choosing a probe that exercised the newest scope, so an
// under-scoped credential would be refused: a rule nobody would infer, and one
// more thing to remember on every future scope change. Comparing what kaiten
// reports against what the spec asks for needs no such rule -- widening a spec
// is self-applying, and so is narrowing one.
//
// # Why the revoke comes first
//
// The name is unique among the platform identity's live credentials, so minting
// a successor beside a live predecessor is refused with a 409 no retry can
// clear -- and since the bootstrap is a pre-install hook, that failure fails the
// whole release. Retiring first is what makes replacement possible at all.
//
// It costs a window with no working credential, between the revoke and the store
// write. Accepted deliberately here, and NOT the right trade for a planned
// rotation of a working credential -- which is why RotateToken exists and does
// the opposite: mint, verify, publish, wait, then revoke. This path is repair,
// and what it repairs is a credential that is already not serving.
func EnsureToken(ctx context.Context, params TokenParams, spec TokenSpec) (bool, error) {
	stored, err := params.Store.Get(ctx, spec.Key)
	if err != nil {
		return false, fmt.Errorf("read stored token %q: %w", spec.Key, err)
	}
	storedSlug, err := params.Store.Get(ctx, SlugKey(spec.Key))
	if err != nil {
		return false, fmt.Errorf("read stored token slug for %q: %w", spec.Key, err)
	}

	issued, err := params.Lister.List(ctx, params.OrganizationID)
	if err != nil {
		// Never read as "the platform identity holds nothing here". Doing so
		// would mint a duplicate every time kaiten was briefly unreachable, and
		// these credentials do not expire.
		return false, fmt.Errorf("list issued tokens while servicing %q: %w", spec.Key, err)
	}

	existing := findStoredToken(issued, spec.Key, storedSlug)

	if stored != "" && existing != nil && sameScopes(existing.Scopes, spec.Scopes) {
		// Healthy. Record its slug when the store does not hold it yet -- a
		// credential minted before slugs were recorded -- or holds a stale one,
		// so the next rotation can retire it.
		if storedSlug != existing.Slug {
			if err := params.Store.Put(ctx, SlugKey(spec.Key), existing.Slug); err != nil {
				return false, fmt.Errorf("record the slug of token %q: %w", spec.Key, err)
			}
		}
		slog.InfoContext(ctx, "token is present and correctly scoped, leaving it alone", "token", spec.Key)

		return false, nil
	}

	for _, superseded := range retiredBeforeMint(issued, spec.Key, existing) {
		reason := replacementReason(stored, &superseded, spec)
		if existing != nil && superseded.Slug != existing.Slug {
			reason = "it still holds the name its successor needs: a rotation's predecessor left alive"
		}
		// Both scope sets in the line, because this is what explains a
		// credential changing underneath a running consumer.
		slog.WarnContext(ctx, "retiring a credential before minting its successor",
			"token", spec.Key, "name", superseded.Name, "slug", superseded.Slug,
			"reason", reason, "held", superseded.Scopes, "wanted", spec.Scopes)

		if err := params.Revoker.Revoke(ctx, params.OrganizationID, superseded.Slug); err != nil {
			return false, fmt.Errorf("revoke superseded token %q (slug %q): %w", spec.Key, superseded.Slug, err)
		}
	}

	minted, err := params.Minter.Mint(ctx, params.OrganizationID, sdk.MintTokenInput{
		Name:   spec.Key,
		Scopes: spec.Scopes,
		// No TTL: a consumer runs for as long as it runs, and an expiry
		// nobody renews is a scheduled outage on every gated create.
		TTL: nil,
	})
	if err != nil {
		return false, fmt.Errorf("mint token %q: %w", spec.Key, err)
	}
	if minted.Token == nil || *minted.Token == "" {
		return false, fmt.Errorf("mint token %q: %w", spec.Key, ErrNoPlaintext)
	}

	// Stored before anything else can fail: a token whose plaintext is lost
	// is an active credential nobody can use and nobody can find.
	if err := params.Store.Put(ctx, spec.Key, *minted.Token); err != nil {
		return false, fmt.Errorf("store minted token %q: %w", spec.Key, err)
	}
	// Then its slug, or nothing when the API reported none: a slug left over
	// from the credential just retired must not survive beside its successor.
	mintedSlug := ""
	if minted.Slug != nil {
		mintedSlug = *minted.Slug
	}
	if err := params.Store.Put(ctx, SlugKey(spec.Key), mintedSlug); err != nil {
		return false, fmt.Errorf("store minted token slug for %q: %w", spec.Key, err)
	}
	slog.InfoContext(ctx, "token minted and stored", "token", spec.Key, "slug", mintedSlug, "scopes", spec.Scopes)

	return true, nil
}

// findStoredToken picks, out of a listing, the active credential the store
// holds for key: the one with the recorded slug when it is still active, else
// the one named key. Nil when the platform identity holds neither.
func findStoredToken(issued []IssuedToken, key, storedSlug string) *IssuedToken {
	if storedSlug != "" {
		if token := findIssuedTokenBySlug(issued, storedSlug); token != nil {
			return token
		}
	}

	return findIssuedToken(issued, key)
}

// retiredBeforeMint lists what must be revoked before a credential named key
// can be minted: the credential the store holds, and whatever still answers to
// the name. They differ after a rotation whose predecessor was left alive
// (--skip-revoke): both are then replaced, because the name has to be free and
// the stored one is the one being repaired.
func retiredBeforeMint(issued []IssuedToken, key string, existing *IssuedToken) []IssuedToken {
	var retired []IssuedToken
	if existing != nil {
		retired = append(retired, *existing)
	}
	if named := findIssuedToken(issued, key); named != nil && (existing == nil || named.Slug != existing.Slug) {
		retired = append(retired, *named)
	}

	return retired
}

// findIssuedToken picks the credential answering to name out of a listing, or
// nil when the platform identity holds none.
//
// The listing is of ACTIVE credentials, so "not found" means retired or never
// minted -- either way the name is free and a mint will be accepted. At most one
// can match, by the same uniqueness constraint that makes minting beside a live
// predecessor a 409.
func findIssuedToken(issued []IssuedToken, name string) *IssuedToken {
	for i := range issued {
		if issued[i].Name == name {
			return &issued[i]
		}
	}

	return nil
}

// findIssuedTokenBySlug picks the active credential with this slug, or nil.
func findIssuedTokenBySlug(issued []IssuedToken, slug string) *IssuedToken {
	for i := range issued {
		if issued[i].Slug == slug {
			return &issued[i]
		}
	}

	return nil
}

// sameScopes reports whether a credential already grants exactly what its spec
// asks for, order-insensitively -- nothing promises the order scopes come back
// in, and a reordering is not a reason to retire a working credential.
//
// Exact, not "covers": a credential holding MORE than its spec asks for is
// replaced too. Specs narrow as well as widen, and leaving a credential with an
// authority its consumer no longer needs is the kind of quiet over-permission
// nobody goes looking for.
func sameScopes(held, wanted []string) bool {
	if len(held) != len(wanted) {
		return false
	}

	remaining := make(map[string]int, len(held))
	for _, scope := range held {
		remaining[scope]++
	}

	for _, scope := range wanted {
		if remaining[scope] == 0 {
			return false
		}
		remaining[scope]--
	}

	return true
}

// replacementReason says why a credential is being retired, for the line that
// reports it. The two causes call for different remedies if they recur, so
// collapsing them into one message would hide which one happened.
func replacementReason(stored string, existing *IssuedToken, spec TokenSpec) string {
	if stored == "" {
		return "its plaintext is missing from the store, so nothing can use it"
	}
	if !sameScopes(existing.Scopes, spec.Scopes) {
		return "its scopes no longer match what this consumer needs"
	}

	return "unspecified"
}
