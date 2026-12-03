package subscriptions

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/fiberapi"
)

const (
	mutationURL  = "https://example.invalid/synthetic"
	mutationType = "com.kaiten.license.v1.created"
)

type mutationFixture struct {
	t                                                 *testing.T
	router                                            *fiber.App
	principal                                         principal.Principal
	app                                               MutationApplication
	stored                                            MutationStoredEndpoint
	attempt                                           MutationAttempt
	stamp                                             time.Time
	trace                                             []string
	allow, held                                       bool
	authorityReads, actorReads, endpointReads, writes int
	authorityChange                                   func(int, *delivery.Snapshot) error
	clock                                             func() time.Time
	onBegin                                           func()
	readChange                                        func(int, *MutationStoredEndpoint) error
	changeReceipt                                     func(*MutationReceipt) error
	beginError, finishError                           error
	last                                              MutationDisposition
	patch                                             MutationPatch
}

func newMutationFixture(t *testing.T, machine bool) *mutationFixture {
	const ext = "org_mutation_fixture"
	org := externalid.DeriveOrganizationID(ext)
	f := &mutationFixture{t: t, allow: true, stamp: time.Date(2026, 12, 1, 12, 1, 1, 123000000, time.UTC),
		principal: principal.Principal{Kind: principal.KindOrganization, UserID: uuid.New(), OrganizationID: org,
			Scopes: []string{"write:*"}, Token: "not-forwarded", Provisioning: principal.Provisioning{Subject: "user_fixture", ExternalOrganizationID: ext}},
		app: MutationApplication{Organization: org, Binding: delivery.Binding{ProviderApp: org.String(),
			VendorOrganization: uuid.New(), Deployment: uuid.New(), Instance: uuid.New(), Entitlement: uuid.New()}},
	}
	if machine {
		f.principal.OrganizationTokenID = uuid.New()
	}
	f.stored = MutationStoredEndpoint{Application: f.app, UID: "legacy.alias:1", Disabled: true,
		Endpoint: Endpoint{ID: "ep_owned", URL: "https://old.example.invalid", CreatedAt: f.stamp, UpdatedAt: f.stamp}}
	f.router = fiber.New(fiber.Config{ErrorHandler: fiberapi.SetErrorHandler()})
	tenant := f.router.Group("/api", func(c fiber.Ctx) error {
		if f.principal.Kind != "" {
			c.SetContext(principal.ContextWithPrincipal(c.Context(), &f.principal))
		}
		return c.Next()
	})
	RegisterMutations(tenant, Mutations{Users: f, Tokens: mutationTokenFixture{f}, Bindings: f, Authority: f, Provider: f, Journal: f,
		now: func() time.Time {
			if f.clock != nil {
				return f.clock()
			}
			return f.stamp
		}})
	return f
}

func (f *mutationFixture) step(ctx context.Context, step string) {
	f.t.Helper()
	_, exists := principal.FromContext(ctx)
	require.False(f.t, exists, "must not forward the actor context")
	deadline, ok := ctx.Deadline()
	require.True(f.t, ok)
	require.LessOrEqual(f.t, time.Until(deadline), providerDeadline)
	f.trace = append(f.trace, step)
}

func (f *mutationFixture) Resolve(ctx context.Context, org, user uuid.UUID) ([]string, error) {
	require.Equal(f.t, f.principal.OrganizationID, org)
	require.Equal(f.t, f.principal.UserID, user)
	require.Equal(f.t, uuid.Nil, f.principal.OrganizationTokenID)
	return f.grants(ctx)
}

type mutationTokenFixture struct{ f *mutationFixture }

func (m mutationTokenFixture) Resolve(ctx context.Context, token uuid.UUID, subject, org string) (uuid.UUID, uuid.UUID, []string, error) {
	f := m.f
	require.Equal(f.t, f.principal.OrganizationTokenID, token)
	require.Equal(f.t, f.principal.Provisioning.Subject, subject)
	require.Equal(f.t, f.principal.Provisioning.ExternalOrganizationID, org)
	if !f.allow {
		_, _ = f.grants(ctx)
		return uuid.Nil, uuid.Nil, nil, apierrors.Unauthorized("Auth.InvalidOrganizationToken", "Invalid organization credential")
	}
	scopes, err := f.grants(ctx)
	return f.principal.UserID, f.principal.OrganizationID, scopes, err
}

func (f *mutationFixture) grants(ctx context.Context) ([]string, error) {
	f.step(ctx, "actor")
	f.actorReads++
	if f.allow {
		return []string{"write:webhooks"}, nil
	}
	return []string{"read:webhooks"}, nil
}

func (f *mutationFixture) ResolveMutationApplication(ctx context.Context, org uuid.UUID) (MutationApplication, error) {
	f.step(ctx, "app")
	require.Equal(f.t, f.principal.OrganizationID, org)
	return f.app, nil
}

func (f *mutationFixture) Read(ctx context.Context, b delivery.Binding, effect delivery.Effect) (delivery.Snapshot, error) {
	f.step(ctx, "rights")
	f.authorityReads++
	require.Equal(f.t, f.app.Binding, b)
	require.Contains(f.t, []delivery.Effect{EndpointCreate, EndpointPatch, EndpointDelete}, effect)
	s := delivery.Snapshot{Binding: b, Effect: effect, AssignmentID: uuid.New(), Revision: 1, State: delivery.CommercialActive,
		StartsAt: f.stamp.Add(-time.Hour), EndsAt: f.stamp.Add(time.Hour), ObservedAt: f.stamp, Grant: new(int64(-1))}
	if f.authorityChange != nil {
		err := f.authorityChange(f.authorityReads, &s)
		return s, err
	}
	return s, nil
}

func (f *mutationFixture) ReadMutationEndpoint(ctx context.Context, app MutationApplication, id string) (MutationStoredEndpoint, error) {
	f.step(ctx, "get")
	f.endpointReads++
	require.Equal(f.t, f.app, app)
	require.Contains(f.t, []string{f.stored.ID, f.stored.UID}, id)
	ep := f.stored
	if f.readChange != nil {
		err := f.readChange(f.endpointReads, &ep)
		return ep, err
	}
	return ep, nil
}

func (f *mutationFixture) BeginMutation(ctx context.Context, intent MutationIntent) (uuid.UUID, error) {
	f.step(ctx, "begin")
	if f.held {
		return uuid.Nil, ErrMutationBlocked
	}
	require.Equal(f.t, f.app, intent.Application)
	require.Equal(f.t, f.principal.UserID, intent.Actor)
	require.Equal(f.t, f.principal.OrganizationTokenID, intent.Token)
	f.attempt = MutationAttempt{Intent: intent, ID: uuid.New()}
	f.held = true
	if f.onBegin != nil {
		f.onBegin()
	}
	return f.attempt.ID, f.beginError
}

func (f *mutationFixture) FinishMutation(ctx context.Context, attempt MutationAttempt, last MutationDisposition) error {
	f.step(ctx, "finish")
	require.NoError(f.t, ctx.Err())
	require.Equal(f.t, f.attempt, attempt)
	f.last = last
	if f.finishError != nil {
		return f.finishError
	}
	f.held = last.Outcome == MutationUnknown
	return nil
}

func (f *mutationFixture) CreateEndpoint(ctx context.Context, attempt MutationAttempt, create MutationCreate) (MutationReceipt, error) {
	require.Empty(f.t, attempt.Intent.Endpoint)
	return f.reply(ctx, attempt, EndpointCreate, http.StatusCreated, create.URL, create.FilterTypes)
}

func (f *mutationFixture) PatchEndpoint(ctx context.Context, attempt MutationAttempt, stored MutationStoredEndpoint, patch MutationPatch) (MutationReceipt, error) {
	require.Equal(f.t, f.stored, stored)
	require.Equal(f.t, f.stored.ID, attempt.Intent.Endpoint)
	f.patch = patch
	return f.reply(ctx, attempt, EndpointPatch, http.StatusOK, patch.URL, patch.FilterTypes)
}

func (f *mutationFixture) DeleteEndpoint(ctx context.Context, attempt MutationAttempt, stored MutationStoredEndpoint) (MutationReceipt, error) {
	require.Equal(f.t, f.stored, stored)
	require.Equal(f.t, f.stored.ID, attempt.Intent.Endpoint)
	return f.reply(ctx, attempt, EndpointDelete, http.StatusNoContent, "", nil)
}

func (f *mutationFixture) reply(ctx context.Context, attempt MutationAttempt, effect delivery.Effect, status int, url string, types []string) (MutationReceipt, error) {
	f.step(ctx, "write")
	f.writes++
	require.True(f.t, f.held, "intent committed before a provider effect")
	require.Equal(f.t, f.attempt, attempt)
	require.Equal(f.t, effect, attempt.Intent.Effect)
	r := MutationReceipt{Application: f.app, Attempt: f.attempt.ID, Status: status}
	if effect != EndpointDelete {
		r.Endpoint = Endpoint{ID: f.stored.ID, URL: url, EventTypes: types, CreatedAt: f.stamp, UpdatedAt: f.stamp}
	}
	if effect == EndpointPatch {
		r.Disabled = new(false)
	}
	if f.changeReceipt != nil {
		err := f.changeReceipt(&r)
		return r, err
	}
	return r, nil
}

func (f *mutationFixture) request(method, id, body string, status int, code string) string {
	f.t.Helper()
	path := "/api/webhooks"
	if id != "" {
		path += "/" + id
	}
	req := httptest.NewRequest(method, path+"?appId=ignored&organizationId=ignored", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	r, err := f.router.Test(req)
	require.NoError(f.t, err)
	defer r.Body.Close()
	wire, err := io.ReadAll(r.Body)
	require.NoError(f.t, err)
	require.Equal(f.t, status, r.StatusCode, string(wire))
	require.Equal(f.t, "no-store", r.Header.Get("Cache-Control"))
	if code != "" {
		require.Contains(f.t, string(wire), code)
	}
	require.NotContains(f.t, string(wire), "signingSecret")
	require.NotContains(f.t, string(wire), "synthetic-private-provider-details")
	return string(wire)
}

func mutationBody(url string) string {
	return fmt.Sprintf("{\"url\":%q,\"eventTypes\":[%q],\"appId\":\"other-app\",\"disabled\":true,\"signingSecret\":\"ignored\"}", url, mutationType)
}

func TestMutationOneEffectCompatibility(t *testing.T) {
	t.Run("create with current machine scope", func(t *testing.T) {
		f := newMutationFixture(t, true)
		wire := f.request(http.MethodPost, "", mutationBody(mutationURL), 201, "ep_owned")
		require.Contains(t, wire, mutationType)
		require.Contains(t, wire, "2026-12-01T12:01:01.123Z")
		require.Equal(t, []string{"actor", "app", "rights", "begin", "actor", "app", "rights", "write", "finish"}, f.trace)
		require.Equal(t, MutationDisposition{Outcome: MutationAccepted, Endpoint: f.stored.ID, ProviderStatus: 201}, f.last)
	})
	t.Run("provider's equivalent filter projection", func(t *testing.T) {
		f := newMutationFixture(t, false)
		const other = "com.kaiten.customer.v1.created"
		f.changeReceipt = func(r *MutationReceipt) error {
			require.Equal(t, []string{mutationType, other, other}, r.Endpoint.EventTypes)
			r.Endpoint.EventTypes = []string{other, mutationType}
			return nil
		}
		f.request(http.MethodPost, "", fmt.Sprintf(`{"url":%q,"eventTypes":[%q,%q,%q]}`, mutationURL, mutationType, other, other),
			201, `"eventTypes":["com.kaiten.customer.v1.created","com.kaiten.license.v1.created"]`)
	})
	for _, suffix := range []string{"", ",\"eventTypes\":null", ",\"eventTypes\":[]"} {
		t.Run("filterless alias"+suffix, func(t *testing.T) {
			f := newMutationFixture(t, false)
			f.request(http.MethodPut, f.stored.UID, fmt.Sprintf("{\"url\":%q%s}", mutationURL, suffix), 200, "ep_owned")
			require.Equal(t, MutationPatch{URL: mutationURL, Enable: true}, f.patch)
			require.Equal(t, []string{"actor", "app", "rights", "get", "begin", "actor", "app", "get", "rights", "write", "finish"}, f.trace)
		})
	}
	t.Run("replacement filter and enabled stays enabled", func(t *testing.T) {
		f := newMutationFixture(t, false)
		f.stored.Disabled = false
		f.request(http.MethodPut, f.stored.ID, mutationBody(mutationURL), 200, mutationType)
		require.Equal(t, MutationPatch{URL: mutationURL, FilterTypes: []string{mutationType}}, f.patch)
	})
	t.Run("tenant delete chat endpoint uses paid gate", func(t *testing.T) {
		f := newMutationFixture(t, false)
		f.stored.URL = "https://hooks.slack.com/services/synthetic"
		require.Empty(t, f.request(http.MethodDelete, f.stored.UID, "", 204, ""))
		require.Equal(t, 2, f.authorityReads)
		require.Equal(t, 1, f.writes)
	})
}

func TestMutationStopsBeforeProviderWrite(t *testing.T) {
	for _, test := range []struct {
		name, method, id, body string
		change                 func(*mutationFixture)
		status                 int
		code                   string
		reads, grants          int
		claimed                bool
	}{
		{name: "no principal", change: func(f *mutationFixture) { f.principal.Kind = "" }, status: 401, code: "Webhooks.MissingPrincipal"},
		{name: "platform cannot act as tenant", change: func(f *mutationFixture) { f.principal.Kind = principal.KindPlatform }, status: 403, code: "Auth.WrongCredentialKind"},
		{name: "JWT wildcard cannot supply current scope", change: func(f *mutationFixture) { f.allow = false }, status: 403, code: "RequireScope.MissingScope"},
		{name: "forged tenant principal relation", change: func(f *mutationFixture) { f.principal.OrganizationID = uuid.New() }, status: 401, code: "Webhooks.MissingPrincipal"},
		{name: "wrong app UID", change: func(f *mutationFixture) { f.app.ProviderApp = uuid.NewString() }, status: 503, code: "Webhooks.MutationUnavailable"},
		{name: "body", body: "{", status: 400, code: "CreateWebhook.InvalidBody", grants: 1},
		{name: "no URL", body: "{}", status: 400, code: "CreateWebhook.MissingURL", grants: 1},
		{name: "no types", body: fmt.Sprintf("{\"url\":%q}", mutationURL), status: 400, code: "CreateWebhook.MissingEventTypes", grants: 1},
		{name: "nonliteral delimiters", body: strings.ReplaceAll(mutationBody(mutationURL), mutationType, "comXkaitenXlicenseXv1Xcreated"), status: 400, code: "CreateWebhook.InvalidEventTypes", grants: 1},
		{name: "unsafe endpoint ID", method: http.MethodDelete, id: "not%25anid", status: 400, code: "DeleteWebhook.InvalidWebhookID", grants: 1},
		{name: "filtered cannot become filterless", method: http.MethodPut, id: "ep_owned", body: fmt.Sprintf("{\"url\":%q}", mutationURL), change: func(f *mutationFixture) { f.stored.EventTypes = []string{mutationType} }, status: 400, code: "UpdateWebhook.MissingEventTypes", reads: 1, grants: 1},
		{name: "missing before empty check", method: http.MethodPut, id: "ep_owned", body: fmt.Sprintf("{\"url\":%q}", mutationURL), change: func(f *mutationFixture) {
			f.readChange = func(int, *MutationStoredEndpoint) error { return ErrNotFound }
		}, status: 404, code: "Svix.NotFound", reads: 1, grants: 1},
		{name: "missing tenant delete not converged", method: http.MethodDelete, id: "ep_owned", change: func(f *mutationFixture) {
			f.readChange = func(int, *MutationStoredEndpoint) error { return MutationReadRefusal(404) }
		}, status: 404, code: "Svix.NotFound", reads: 1, grants: 1},
		{name: "404 text is not absence", method: http.MethodDelete, id: "ep_owned", change: func(f *mutationFixture) {
			f.readChange = func(int, *MutationStoredEndpoint) error { return errors.New("404 synthetic-private-provider-details") }
		}, status: 500, code: "Svix.CommunicationFailure", reads: 1, grants: 1},
		{name: "cross-app readback", method: http.MethodPut, id: "ep_owned", change: func(f *mutationFixture) { f.stored.Application.Organization = uuid.New() }, status: 500, code: "Svix.CommunicationFailure", reads: 1, grants: 1},
		{name: "chat create uses legacy substring", body: mutationBody(mutationURL + "?q=hooks.slack.com/services/key"), status: 503, code: "Webhooks.TransformationUnavailable", grants: 1},
		{name: "entering chat", method: http.MethodPut, id: "ep_owned", body: mutationBody("https://chat.googleapis.com/v1/spaces/synthetic"), status: 503, code: "Webhooks.TransformationUnavailable", reads: 1, grants: 1},
		{name: "leaving chat", method: http.MethodPut, id: "ep_owned", change: func(f *mutationFixture) { f.stored.URL = "https://hooks.slack.com/services/old" }, status: 503, code: "Webhooks.TransformationUnavailable", reads: 1, grants: 1},
		{name: "chat to chat", method: http.MethodPut, id: "ep_owned", body: mutationBody("https://chat.googleapis.com/v1/spaces/new"), change: func(f *mutationFixture) { f.stored.URL = "https://hooks.slack.com/services/old" }, status: 503, code: "Webhooks.TransformationUnavailable", reads: 1, grants: 1},
		{name: "delete denied before existence probe", method: http.MethodDelete, id: "ep_owned", change: func(f *mutationFixture) {
			f.authorityChange = func(_ int, s *delivery.Snapshot) error { s.State = delivery.Revoked; return nil }
		}, status: 403, code: "Webhooks.NotEntitled", grants: 1},
		{name: "permission revoked after claim", change: func(f *mutationFixture) { f.onBegin = func() { f.allow = false } }, status: 403, code: "RequireScope.MissingScope", grants: 1, claimed: true},
		{name: "mapping changed after claim", change: func(f *mutationFixture) { f.onBegin = func() { f.app.Instance = uuid.New() } }, status: 503, code: "Webhooks.MutationUnavailable", grants: 1, claimed: true},
		{name: "UID retargeted after claim", method: http.MethodPut, id: "legacy.alias:1", change: func(f *mutationFixture) { f.onBegin = func() { f.stored.ID = "ep_replacement" } }, status: 409, code: "Webhooks.EndpointChanged", reads: 2, grants: 1, claimed: true},
		{name: "rights read fails after committed intent", change: func(f *mutationFixture) {
			f.authorityChange = func(n int, _ *delivery.Snapshot) error {
				if n == 2 {
					return context.DeadlineExceeded
				}
				return nil
			}
		}, status: 503, code: "Webhooks.EntitlementVerificationUnavailable", grants: 2, claimed: true},
		{name: "expiry after committed intent", change: func(f *mutationFixture) {
			f.authorityChange = func(n int, s *delivery.Snapshot) error {
				if n == 2 {
					s.EndsAt = f.stamp.Add(time.Millisecond)
				}
				return nil
			}
		}, status: 403, code: "Webhooks.NotEntitled", grants: 2, claimed: true},
		{name: "stale second reply", change: func(f *mutationFixture) {
			f.authorityChange = func(n int, s *delivery.Snapshot) error {
				if n == 2 {
					s.ObservedAt = f.stamp.Add(-time.Second)
				}
				return nil
			}
		}, status: 503, code: "Webhooks.EntitlementVerificationUnavailable", grants: 2, claimed: true},
		{name: "authority replied to wrong effect", change: func(f *mutationFixture) {
			f.authorityChange = func(n int, s *delivery.Snapshot) error {
				if n == 2 {
					s.Effect = delivery.Send
				}
				return nil
			}
		}, status: 503, code: "Webhooks.EntitlementVerificationUnavailable", grants: 2, claimed: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			f := newMutationFixture(t, false)
			if test.change != nil {
				test.change(f)
			}
			method, body := test.method, test.body
			if method == "" {
				method = http.MethodPost
			}
			if body == "" {
				body = mutationBody(mutationURL)
			}
			f.request(method, test.id, body, test.status, test.code)
			require.Equal(t, test.grants, f.authorityReads)
			require.Equal(t, test.reads, f.endpointReads)
			require.Zero(t, f.writes)
			if test.claimed {
				require.Equal(t, MutationNotStarted, f.last.Outcome)
			} else {
				require.NotContains(t, f.trace, "begin")
			}
		})
	}
}

func TestMutationRechecksPermitAtStart(t *testing.T) {
	f := newMutationFixture(t, false)
	var afterFinalRead int
	f.clock = func() time.Time {
		if f.authorityReads == 2 {
			afterFinalRead++
			if afterFinalRead == 2 {
				return f.stamp.Add(time.Second)
			}
		}
		return f.stamp
	}
	f.request(http.MethodPost, "", mutationBody(mutationURL), 503, "Webhooks.EntitlementVerificationUnavailable")
	require.Equal(t, 2, f.authorityReads)
	require.Zero(t, f.writes)
	require.Equal(t, MutationNotStarted, f.last.Outcome)
}

func TestMutationRechecksMachineCredentialAfterClaim(t *testing.T) {
	f := newMutationFixture(t, true)
	f.onBegin = func() { f.allow = false }
	f.request(http.MethodDelete, f.stored.ID, "", 401, "Auth.InvalidOrganizationToken")
	require.Equal(t, 2, f.actorReads)
	require.Equal(t, 1, f.authorityReads)
	require.Zero(t, f.writes)
	require.Equal(t, MutationNotStarted, f.last.Outcome)
}

func TestPatchRequiresEvidenceOfReenable(t *testing.T) {
	for _, state := range []*bool{nil, new(true)} {
		f := newMutationFixture(t, false)
		f.stored.Disabled = true
		f.changeReceipt = func(r *MutationReceipt) error { r.Disabled = state; return nil }
		f.request(http.MethodPut, f.stored.ID, mutationBody(mutationURL), 503, "Webhooks.MutationUnconfirmed")
		require.True(t, f.patch.Enable)
		require.Equal(t, MutationUnknown, f.last.Outcome)
		require.Equal(t, 1, f.writes)
	}
}

func TestMutationRejectsUnboundedOrSecretBearingInvalidInput(t *testing.T) {
	f := newMutationFixture(t, false)
	wire := f.request(http.MethodPost, "", "{\"url\":\"https://receiver.invalid\",\"eventTypes\":[\"fixture-invalid-secret\"]}", 400, "CreateWebhook.InvalidEventTypes")
	require.NotContains(t, wire, "fixture-invalid-secret")
	f.request(http.MethodPost, "", mutationBody(strings.Repeat("a", maxMutationURL+1)), 400, "CreateWebhook.InvalidBody")
	f.request(http.MethodPost, "", strings.Repeat(" ", maxMutationBody+1), 400, "CreateWebhook.InvalidBody")
	require.Zero(t, f.writes)
	require.Zero(t, f.attempt.ID)
}

func TestMutationAmbiguousBeginDoesNotStartOrFinalizeAnEffect(t *testing.T) {
	f := newMutationFixture(t, false)
	f.beginError = errors.New("synthetic intent commit response lost")
	f.request(http.MethodPost, "", mutationBody(mutationURL), 503, "Webhooks.MutationUnconfirmed")
	require.Equal(t, []string{"actor", "app", "rights", "begin"}, f.trace)
	require.True(t, f.held)
	f.request(http.MethodPost, "", mutationBody(mutationURL), 503, "Webhooks.MutationUnconfirmed")
	require.Zero(t, f.writes)
	require.Empty(t, f.last)
}

func TestMutationReceiptAndDurableFinish(t *testing.T) {
	for _, test := range []struct {
		name       string
		receipt    func(*MutationReceipt) error
		status     int
		code       string
		outcome    MutationOutcome
		failFinish bool
	}{
		{name: "definite provider refusal", receipt: func(r *MutationReceipt) error { r.Status, r.DefiniteRefusal = 422, true; return nil }, status: 422, code: "Svix.ValidationError", outcome: MutationRefused},
		{name: "definite delete race", receipt: func(r *MutationReceipt) error { r.Status, r.DefiniteRefusal = 404, true; return nil }, status: 404, code: "Svix.NotFound", outcome: MutationRefused},
		{name: "attempt without receipt", receipt: func(r *MutationReceipt) error { *r = MutationReceipt{}; return nil }, status: 503, code: "Webhooks.MutationUnconfirmed", outcome: MutationUnknown},
		{name: "transport 404 text", receipt: func(_ *MutationReceipt) error { return errors.New("404 synthetic-private-provider-details") }, status: 503, code: "Webhooks.MutationUnconfirmed", outcome: MutationUnknown},
		{name: "other app response", receipt: func(r *MutationReceipt) error { r.Application.ProviderApp = "other"; return nil }, status: 503, code: "Webhooks.MutationUnconfirmed", outcome: MutationUnknown},
		{name: "404 without proof of no effect", receipt: func(r *MutationReceipt) error { r.Status = 404; return nil }, status: 503, code: "Webhooks.MutationUnconfirmed", outcome: MutationUnknown},
		{name: "provider 5xx", receipt: func(r *MutationReceipt) error { r.Status = 500; return nil }, status: 503, code: "Webhooks.MutationUnconfirmed", outcome: MutationUnknown},
		{name: "late finish cannot be considered success", status: 503, code: "Webhooks.MutationUnconfirmed", outcome: MutationAccepted, failFinish: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			f := newMutationFixture(t, false)
			f.changeReceipt = test.receipt
			if test.failFinish {
				f.finishError = errors.New("commit response lost")
			}
			f.request(http.MethodDelete, "ep_owned", "", test.status, test.code)
			require.Equal(t, test.outcome, f.last.Outcome)
			require.Equal(t, 1, f.writes)
			if test.outcome == MutationUnknown || test.failFinish {
				f.request(http.MethodPost, "", mutationBody(mutationURL), 503, "Webhooks.MutationUnconfirmed")
				require.Equal(t, 1, f.writes, "new request cannot bypass unresolved app mutation")
			}
		})
	}
}
