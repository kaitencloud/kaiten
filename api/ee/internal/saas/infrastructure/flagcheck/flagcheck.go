// Package flagcheck evaluates kaiten's "demo-sandbox" feature flag — the
// exact same OFREP mechanism kaiten's own dogfooding reporter uses to check
// "is-kaiten" and other platform-scoped flags for an arbitrary target org.
//
// demo-sandbox is defined under kaiten's Dogfooding org, not the target
// org's own scope — kaiten's flag lookup is strictly (slug, callerOrgID)
// -scoped, so evaluating it as the target org's own caller can never find
// it. This mirrors kaiten's own dogfooding reporter exactly: authenticate
// the check with a Dogfooding-scoped service token (read:feature_flags
// only), and pass the target as DATA in the evaluation context, not as the
// calling identity. Everything else in saas-api (the actual seeding writes)
// stays pure per-caller JWT pass-through — only this platform-level "is
// this org allowed" check needs a privileged credential, the same split
// kaiten's own is-kaiten check already has.
//
// # The target is named by the organization's own id
//
// The flag's rule reads __kaiten.instance.metadata.demo, so the evaluation
// has to name an instance kaiten can resolve — and the calling
// organization's own internal UUID is that name. A KbK instance and the
// organization it fronts are one to one, and the instance is slugged with
// that organization's UUID: it is the value kaiten's own reporter meters by
// (Instances.ReportUsage(orgID.String(), …) in kaiten's
// internal/infrastructure/dogfooding.Reporter) and the one kaiten's OFREP
// enrichment resolves kaiten.instanceSlug through. So this check rides the
// convention every metered write already depends on rather than a second one
// of its own, and dogfoodingctx.BuildContext is the entire evaluation
// context — byte for byte what kaiten's reporter sends.
//
// Deliberately not a claim. The obvious alternative is to have onboarding
// write the KbK instance id into the Clerk organization's private metadata and
// every application's JWT template emit it, arriving here as
// kaiten.instanceId. It would name the row the organization id already names,
// and a claim is the worst place to keep a derivable fact: it has to be
// configured once per Clerk application, it is absent from every session
// minted before that template changed, and nothing downstream can repair a
// session that lacks it. flagcheck_test.go pins its absence for that reason.
//
// # The credential is re-read, not captured
//
// The dogfooding token is named by path and re-read on a ticker, exactly the
// way kaiten's own reporter reads the same file
// (internal/infrastructure/dogfooding.Reporter). Reading it once at startup
// and baking the string into the provider is a silent half-outage: the
// credential is a child of the platform token, so rotating the parent
// cascade-revokes it, kbk-bootstrap mints a replacement into the same file,
// and a process holding the old string keeps presenting a revoked credential.
// Every evaluation then 401s, IsDemo fails closed, and a real demo
// organization loses its demo status with nothing logged anywhere — the
// failure is indistinguishable from the flag simply being off.
//
// Uses the real OpenFeature Go SDK + its OFREP provider
// (github.com/open-feature/go-sdk-contrib/providers/ofrep).
// Provider.BooleanEvaluation is a public method callable directly, so no
// global openfeature.Client/named-provider registry is needed either.
package flagcheck

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/pkg/dogfoodingctx"
	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
	"github.com/open-feature/go-sdk-contrib/providers/ofrep"
	"github.com/open-feature/go-sdk/openfeature"
)

// DemoSandboxFlagKey is kaiten's "demo-sandbox" flag slug -- defined and
// seeded on kaiten's own side (kbkbootstrap's flag configuration), never here.
const DemoSandboxFlagKey = "demo-sandbox"

// PlanBillingFlagKey is kaiten's "plan-billing" flag slug, defined in the same
// organization: it opens the console's Plan & usage page, and the session route
// behind it, to an organization (billing spec §17.2 #16, V31-47).
const PlanBillingFlagKey = "plan-billing"

const evaluationTimeout = 5 * time.Second

// tokenPollInterval is how often the credential file is re-read. One second,
// the same rate kaiten's reporter polls the same file at, and unexported for
// the same reason it is there: the interval is this type's own business.
//
// It does bound one thing outside this package. kbk-bootstrap-local waits a
// multiple of it after minting a replacement, so that its exit means the stack
// is reporting with the new credential rather than that the new credential is
// on disk. That wait states the value rather than importing it, so raising
// this leaves it too short -- see tokenRefreshGrace in cmd/admin-tools.
const tokenPollInterval = time.Second

// unreadyWarnAfter is how long a Checker tolerates having no credential
// before logging once that the check is answering false for everyone.
//
// Without this the "no credential" state is invisible: IsDemo fails closed by
// design, so a missing token file and a genuinely non-demo organization
// produce byte-identical responses. A var, not a const, so tests can shrink
// it instead of waiting out the real interval.
var unreadyWarnAfter = 2 * time.Minute

// LocalEvaluator calls the same scoped flag engine without an OFREP network hop.
type LocalEvaluator func(context.Context, string, string, map[string]any) bool

type Checker struct {
	local     LocalEvaluator
	apiURL    string
	tokenFile string
	startedAt time.Time

	// One client for the lifetime of the process, shared by every provider
	// built below. Rebuilding the provider on rotation must not also throw
	// away the connection pool -- a fresh http.Client means a fresh
	// Transport, so every evaluation would pay a new TCP connect and, in a
	// real deployment, a new TLS handshake.
	httpClient *http.Client

	unreadyWarned sync.Once

	mu        sync.RWMutex
	provider  *ofrep.Provider
	lastToken string
}

// New builds a Checker that authenticates with the Dogfooding-org-scoped
// credential stored at tokenFile -- the same kind of token kaiten's own
// reporter uses, and in local development the very same file.
//
// The credential is taken as a path rather than a value so that rotating it
// needs no restart; see the package doc. The first read happens here, before
// returning, so a stack whose token is already in place is ready to answer on
// the first request rather than up to one poll interval later.
//
// A missing file is not an error, deliberately: the writer can legitimately
// lag this process (kbk-bootstrap runs as its own step), and the watcher
// started here picks the credential up whenever it lands. What is an error is
// having no path at all, because then nothing ever will.
func New(ctx context.Context, apiURL, tokenFile string) (*Checker, error) {
	return newChecker(ctx, apiURL, tokenFile, nil)
}

func NewLocal(ctx context.Context, tokenFile string, evaluate LocalEvaluator) (*Checker, error) {
	return newChecker(ctx, "", tokenFile, evaluate)
}

func newChecker(ctx context.Context, apiURL, tokenFile string, local LocalEvaluator) (*Checker, error) {
	tokenFile = strings.TrimSpace(tokenFile)
	if tokenFile == "" {
		return nil, errors.New("dogfooding token file is required")
	}

	c := &Checker{
		local:      local,
		apiURL:     strings.TrimSuffix(apiURL, "/"),
		tokenFile:  tokenFile,
		startedAt:  time.Now(),
		httpClient: &http.Client{Timeout: evaluationTimeout},
	}

	c.reload()
	go c.watch(ctx)

	return c, nil
}

// watch re-reads the credential until ctx is cancelled, which is the
// Checker's whole shutdown contract: it owns no queue and no connection it
// has to drain, so the goroutine returning is all there is to stop.
func (c *Checker) watch(ctx context.Context) {
	ticker := time.NewTicker(tokenPollInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			c.reload()
			c.warnIfStillUnready()
		}
	}
}

// warnIfStillUnready logs once, at Warn level, if no credential has become
// available within unreadyWarnAfter of construction. A no-op once one has
// ever loaded or once already logged -- a one-time operator signal, not a
// repeating alarm.
func (c *Checker) warnIfStillUnready() {
	if c.currentToken() != "" {
		return
	}
	if time.Since(c.startedAt) < unreadyWarnAfter {
		return
	}

	c.unreadyWarned.Do(func() {
		slog.Warn(
			"flagcheck: no dogfooding credential available after prolonged wait; every demo-sandbox check is answering false",
			"file", c.tokenFile,
			"waited", time.Since(c.startedAt).Round(time.Second),
		)
	})
}

func (c *Checker) reload() {
	token, err := secretfile.Read(c.tokenFile)
	if err != nil {
		// Not-yet-written is the expected state on a cold start and says
		// nothing an operator can act on; warnIfStillUnready is what
		// escalates it if it persists.
		if !errors.Is(err, fs.ErrNotExist) {
			slog.Warn("flagcheck: read dogfooding token file", "file", c.tokenFile, "error", err)
		}

		return
	}
	if token == "" {
		return
	}

	c.mu.RLock()
	isUnchanged := token == c.lastToken
	c.mu.RUnlock()
	if isUnchanged {
		return
	}

	// Only the provider is rebuilt; httpClient is not, so the pool survives.
	var provider *ofrep.Provider
	if c.local == nil {
		provider = ofrep.NewProvider(c.apiURL, ofrep.WithClient(c.httpClient), ofrep.WithBearerToken(token))
	}

	c.mu.Lock()
	c.provider = provider
	c.lastToken = token
	c.mu.Unlock()

	slog.Info("flagcheck: dogfooding credential loaded", "file", c.tokenFile)
}

func (c *Checker) currentProvider() *ofrep.Provider {
	c.mu.RLock()
	defer c.mu.RUnlock()

	return c.provider
}

func (c *Checker) currentToken() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.lastToken
}

// IsDemo evaluates the demo-sandbox flag for the caller's organization.
//
// internalOrgID is kaiten's own internal UUID for the calling org (computed
// via externalid.DeriveOrganizationID, github.com/kaitencloud/kaiten/api/pkg/externalid,
// from the external org id off the caller's JWT). It is the whole input: it
// carries the targeting key, keeps the evaluation attributable, and names the
// instance the flag's rule resolves — see the package doc.
//
// Fails closed twice over. No credential yet returns false rather than
// blocking a user-facing read on a file that may never arrive. And on any
// resolution error the OFREP provider is spec-guaranteed to return the passed
// default (false, here) — transport failure, non-200 response, or an
// unexpected value type — never a permissive fallback. Kaiten being
// unreachable and a real org's flag being off must produce the identical
// outcome.
func (c *Checker) IsDemo(ctx context.Context, internalOrgID uuid.UUID) bool {
	return c.isOn(ctx, internalOrgID, DemoSandboxFlagKey)
}

// IsPlanBilling evaluates the plan-billing flag for the caller's organization,
// failing closed exactly as IsDemo does.
func (c *Checker) IsPlanBilling(ctx context.Context, internalOrgID uuid.UUID) bool {
	return c.isOn(ctx, internalOrgID, PlanBillingFlagKey)
}

// isOn evaluates one boolean flag for internalOrgID; see IsDemo.
func (c *Checker) isOn(ctx context.Context, internalOrgID uuid.UUID, flagKey string) bool {

	evalCtx, cancel := context.WithTimeout(ctx, evaluationTimeout)
	defer cancel()

	// BuildContext rather than a local variant of it: the shape kaiten's
	// reporter sends is the shape kaiten's enrichment resolves, and a second
	// copy here is a second thing to keep in step. Nothing marks the call
	// internal, either — InternalEvaluationContextKey travelled in the request
	// body, so ofrep.ResetKaitenFacts deletes it from every inbound context
	// and reads internal-ness off the caller instead. The Dogfooding-scoped
	// credential is the only claim to it the server accepts.
	flatCtx := openfeature.FlattenedContext(dogfoodingctx.BuildContext(internalOrgID))

	if c.local != nil {
		token := c.currentToken()
		return token != "" && c.local(evalCtx, token, flagKey, flatCtx)
	}
	provider := c.currentProvider()
	if provider == nil {
		return false
	}
	detail := provider.BooleanEvaluation(evalCtx, flagKey, false, flatCtx)

	return detail.Value
}
