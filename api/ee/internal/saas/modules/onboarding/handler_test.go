package onboarding

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/clerk/clerk-sdk-go/v2"
	clerkorganizationinvitation "github.com/clerk/clerk-sdk-go/v2/organizationinvitation"
	clerkorganizationmembership "github.com/clerk/clerk-sdk-go/v2/organizationmembership"
	clerkuser "github.com/clerk/clerk-sdk-go/v2/user"
	"github.com/gofiber/fiber/v3"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	svixmodels "github.com/svix/svix-webhooks/go/models"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

// callLog is shared by every fake below, so the assertions can be about the
// ORDER of the sequence and not only about its outcome. Order is the whole
// point of this handler: the invitation must land after the rename, because an
// invitation is a door onto a tenant whose metered writes fail closed until
// the rename has happened.
type callLog struct {
	calls []string
}

func (l *callLog) record(name string) {
	l.calls = append(l.calls, name)
}

// fakeClerkService is a test double for clerkServiceIface. It records the
// orgName it was called with so tests can assert on hasDemoSuffix's effect
// without re-deriving the expected name themselves.
type fakeClerkService struct {
	log *callLog

	gotOrgName string
	org        *clerk.Organization
	err        error

	gotInviteOrgID string
	inviteErr      error
	invites        int

	// the offboarding half
	found        *clerk.Organization
	findErr      error
	deletedOrgs  []string
	deleteOrgErr error
}

func (f *fakeClerkService) ensureOrganization(_ context.Context, orgName string, _ instance, _ sdk.DeploymentZone) (*clerk.Organization, error) {
	f.log.record("ensureOrganization")
	f.gotOrgName = orgName

	return f.org, f.err
}

func (f *fakeClerkService) ensureOwnerAdmin(_ context.Context, _ instance, orgID string, _ sdk.DeploymentZone) error {
	f.log.record("ensureOwnerAdmin")
	f.invites++
	f.gotInviteOrgID = orgID

	return f.inviteErr
}

type fakeInstanceService struct {
	log *callLog

	gotSlug string
	renames int
	err     error

	// gone makes instanceStillExists answer false; existsErr makes it fail.
	// Both zero is "the instance exists", which is every delivery except the
	// stale ones.
	gone      bool
	existsErr error
}

func (f *fakeInstanceService) instanceStillExists(_ context.Context, _ instance) (bool, error) {
	f.log.record("instanceStillExists")
	if f.existsErr != nil {
		return false, f.existsErr
	}

	return !f.gone, nil
}

func (f *fakeInstanceService) renameInstance(_ context.Context, _ instance, slug string) error {
	f.log.record("renameInstance")
	f.gotSlug = slug
	f.renames++

	return f.err
}

type fakeSvixService struct {
	log *callLog

	gotUID string
	app    *svixmodels.ApplicationOut
	err    error

	deletedApps  []string
	deleteAppErr error
}

func (f *fakeClerkService) findOwnOrganization(_ context.Context, _ instance, _ sdk.DeploymentZone) (*clerk.Organization, error) {
	if f.findErr != nil {
		return nil, f.findErr
	}

	return f.found, nil
}

func (f *fakeClerkService) deleteOrganization(_ context.Context, orgID string, _ sdk.DeploymentZone) error {
	f.log.record("clerk.delete")
	f.deletedOrgs = append(f.deletedOrgs, orgID)

	return f.deleteOrgErr
}

func (f *fakeSvixService) deleteApplication(_ context.Context, uid string, _ sdk.DeploymentZone) error {
	f.log.record("svix.delete")
	f.deletedApps = append(f.deletedApps, uid)

	return f.deleteAppErr
}

// fakeZoneResolver answers with a zone declaring both routing keys, which is
// the shape every delivery in these tests is about. The routers' own tests
// cover what happens when it does not.
type fakeZoneResolver struct {
	zone sdk.DeploymentZone
	err  error
}

func (f *fakeZoneResolver) zoneFor(context.Context, instance) (sdk.DeploymentZone, error) {
	if f.err != nil {
		return sdk.DeploymentZone{}, f.err
	}
	if f.zone.Slug != nil {
		return f.zone, nil
	}

	slug := "kaiten"
	metadata := map[string]interface{}{
		ClerkApplicationMetadataKey: "kaiten",
		SvixEnvironmentMetadataKey:  "kaiten",
	}

	return sdk.DeploymentZone{Slug: &slug, Metadata: &metadata}, nil
}

func (f *fakeSvixService) ensureApplication(_ context.Context, _ instance, uid string, _ sdk.DeploymentZone) (*svixmodels.ApplicationOut, error) {
	f.log.record("ensureApplication")
	f.gotUID = uid

	return f.app, f.err
}

// fakeSvixVerifier is a test double for svixVerifierIface. It records the
// headers it was called with so tests can assert svixHeaders() forwards the
// right request headers.
type fakeSvixVerifier struct {
	gotHeaders http.Header
	err        error
}

func (f *fakeSvixVerifier) verify(_ []byte, headers http.Header) error {
	f.gotHeaders = headers
	return f.err
}

// collaborators is one set of handler doubles sharing one call log.
type collaborators struct {
	log      *callLog
	clerk    *fakeClerkService
	instance *fakeInstanceService
	svix     *fakeSvixService
	verifier *fakeSvixVerifier
}

func newCollaborators() *collaborators {
	log := &callLog{}

	return &collaborators{
		log:      log,
		clerk:    &fakeClerkService{log: log, org: &clerk.Organization{ID: testClerkOrgID}},
		instance: &fakeInstanceService{log: log},
		svix:     &fakeSvixService{log: log, app: &svixmodels.ApplicationOut{Id: "app_1"}},
		verifier: &fakeSvixVerifier{},
	}
}

func (c *collaborators) handler() *Handler {
	return NewHandler(&fakeZoneResolver{}, c.clerk, c.instance, c.svix, c.verifier)
}

func newTestApp(h *Handler) *fiber.App {
	app := fiber.New()
	h.RegisterAPI(app)
	return app
}

func marshalPayload(t *testing.T, payload webhookPayload) []byte {
	t.Helper()
	body, err := json.Marshal(payload)
	require.NoError(t, err)
	return body
}

func postOnboarding(t *testing.T, app *fiber.App, body []byte) *http.Response {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/onboarding", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("svix-id", "msg_test")
	req.Header.Set("svix-timestamp", "1700000000")
	req.Header.Set("svix-signature", "v1,testsignature")

	resp, err := app.Test(req)
	require.NoError(t, err)
	return resp
}

// The type matters now: the handler dispatches on it, so a payload carrying
// the wrong one is ignored rather than onboarded. It used to be decorative --
// the handler treated every delivery as a creation -- which is exactly the
// assumption that made "instance.created" survive here long after the
// subscription moved to the CloudEvents name.
func instanceDeployed(inst instance) webhookPayload {
	return webhookPayload{Type: eventInstanceDeployed, Data: inst}
}

func instanceDeleted(inst instance) webhookPayload {
	return webhookPayload{Type: eventInstanceDeleted, Data: inst}
}

func TestHandleWebhook_RejectsInvalidSignature(t *testing.T) {
	deps := newCollaborators()
	deps.verifier.err = errors.New("signature mismatch")
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{ID: "inst-1", Name: "Acme"})))

	assert.Equal(t, http.StatusUnauthorized, resp.StatusCode, "a failed signature check must reject the request, never fall through to provisioning")
	assert.Empty(t, deps.log.calls, "nothing may be provisioned behind a failed signature check")

	// svixHeaders() must forward exactly the three Svix headers to the
	// verifier -- this is the endpoint's only trust boundary (see
	// svix_verifier.go's doc comment), so confirm the headers it actually
	// checks against match what the request carried.
	require.NotNil(t, deps.verifier.gotHeaders)
	assert.Equal(t, "msg_test", deps.verifier.gotHeaders.Get("svix-id"))
	assert.Equal(t, "1700000000", deps.verifier.gotHeaders.Get("svix-timestamp"))
	assert.Equal(t, "v1,testsignature", deps.verifier.gotHeaders.Get("svix-signature"))
}

func TestHandleWebhook_RejectsInvalidPayload(t *testing.T) {
	deps := newCollaborators()
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, []byte("not json"))

	assert.Equal(t, http.StatusBadRequest, resp.StatusCode)
	assert.Empty(t, deps.log.calls)
}

func TestHandleWebhook_ClerkFailureReturns500AndProvisionsNothingElse(t *testing.T) {
	deps := newCollaborators()
	deps.clerk.err = errors.New("clerk unavailable")
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{ID: "inst-1", Name: "Acme"})))

	assert.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	assert.Equal(t, []string{"instanceStillExists", "ensureOrganization"}, deps.log.calls)
}

// The rename is what makes the tenant meterable, so nothing downstream of it
// may happen without it -- least of all the invitation.
func TestHandleWebhook_RenameFailureReturns500AndSkipsSvixAndInvite(t *testing.T) {
	deps := newCollaborators()
	deps.instance.err = errors.New("kaiten refused the rename")
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{
		ID: "inst-1", Name: "Acme", Metadata: map[string]any{"owner": "owner@acme.test"},
	})))

	assert.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	assert.Equal(t, []string{"instanceStillExists", "ensureOrganization", "renameInstance"}, deps.log.calls)
	assert.Zero(t, deps.clerk.invites)
}

func TestHandleWebhook_SvixFailureReturns500AndSkipsInvite(t *testing.T) {
	deps := newCollaborators()
	deps.svix.err = errors.New("svix unavailable")
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{
		ID: "inst-1", Name: "Acme", Metadata: map[string]any{"owner": "owner@acme.test"},
	})))

	assert.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	assert.Equal(t, []string{"instanceStillExists", "ensureOrganization", "renameInstance", "ensureApplication"}, deps.log.calls)
	assert.Zero(t, deps.clerk.invites)
}

// A failed invitation is a 5xx now rather than a warning line, so that Svix's
// redelivery schedule retries it. Everything before it is convergent, so the
// retry costs nothing but the calls.
func TestHandleWebhook_InviteFailureReturns500(t *testing.T) {
	deps := newCollaborators()
	deps.clerk.inviteErr = errors.New("clerk rejected the invitation")
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{
		ID: "inst-1", Name: "Acme", Metadata: map[string]any{"owner": "owner@acme.test"},
	})))

	assert.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	assert.Equal(t, 1, deps.clerk.invites)
}

func TestHandleWebhook_SuccessRunsTheSequenceInOrderAndReturnsTheDerivedSlug(t *testing.T) {
	deps := newCollaborators()
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{ID: "inst-1", Name: "Acme"})))

	require.Equal(t, http.StatusOK, resp.StatusCode)

	// The identity chain, end to end: the Clerk organization id is the
	// identity, and kaiten's own UUID for it is the instance's slug.
	wantSlug := externalid.DeriveOrganizationID(testClerkOrgID).String()

	var got map[string]string
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&got))
	assert.Equal(t, "ok", got["status"])
	assert.Equal(t, testClerkOrgID, got["clerkOrgId"])
	assert.Equal(t, "app_1", got["svixAppId"])
	assert.Equal(t, wantSlug, got["instanceSlug"])

	assert.Equal(t, []string{"instanceStillExists", "ensureOrganization", "renameInstance", "ensureApplication", "ensureOwnerAdmin"}, deps.log.calls)
	assert.Equal(t, wantSlug, deps.instance.gotSlug)
	// The Svix application is keyed on the derived slug, not on whatever
	// placeholder slug the fleet created the instance under: outboundwebhooks
	// resolves an application by the caller's derived org id and nothing else.
	assert.Equal(t, wantSlug, deps.svix.gotUID)
	assert.Equal(t, testClerkOrgID, deps.clerk.gotInviteOrgID)
}

// The placeholder slug the payload carries is never used as an IDENTIFIER
// anywhere downstream -- it is the value this sequence exists to replace. The
// rename does address the write to it (see instance_service.go), which is an
// address and not a name anything is resolved by afterwards.
func TestHandleWebhook_IgnoresThePayloadSlug(t *testing.T) {
	deps := newCollaborators()
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{
		ID: "inst-1", Name: "Acme", Slug: "pending-acme-placeholder",
	})))

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.NotEqual(t, "pending-acme-placeholder", deps.instance.gotSlug)
	assert.NotEqual(t, "pending-acme-placeholder", deps.svix.gotUID)
}

// The sandbox suffix now follows the instance's own metadata.demo, not a
// property of its deployment zone: a customer's sandbox and their real
// instance share a zone, so no zone-level field could ever separate them.
func TestHandleWebhookNamesOrganizationsFromInstanceMetadata(t *testing.T) {
	tests := []struct {
		name     string
		instance instance
		expected string
	}{
		{
			name:     "sandbox without a demo suffix gets one appended",
			instance: instance{ID: "inst-1", Name: "Acme", Metadata: map[string]any{"demo": true}},
			expected: "Acme Demo",
		},
		{
			name:     "sandbox already suffixed is left alone",
			instance: instance{ID: "inst-1", Name: "Acme Demo", Metadata: map[string]any{"demo": true}},
			expected: "Acme Demo",
		},
		{
			name:     "metadata.demo false is not a sandbox",
			instance: instance{ID: "inst-1", Name: "Acme", Metadata: map[string]any{"demo": false}},
			expected: "Acme",
		},
		{
			name:     "absent metadata.demo is not a sandbox",
			instance: instance{ID: "inst-1", Name: "Acme"},
			expected: "Acme",
		},
		{
			name:     "non-boolean metadata.demo is not a sandbox",
			instance: instance{ID: "inst-1", Name: "Acme", Metadata: map[string]any{"demo": "true"}},
			expected: "Acme",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			deps := newCollaborators()
			app := newTestApp(deps.handler())

			resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(test.instance)))

			require.Equal(t, http.StatusOK, resp.StatusCode)
			assert.Equal(t, test.expected, deps.clerk.gotOrgName)
		})
	}
}

// statefulClerkService runs the module's real Clerk decisions
// (ensureAnchoredOrganization, ensureOwnerAdmin) over in-memory Clerk state, so
// that the redelivery test below exercises convergence rather than a fake's
// idea of it.
type statefulClerkService struct {
	organizations *fakeAnchorClient
	invitations   *convergingInvitationClient
	users         *fakeUserClient
	memberships   *convergingMembershipClient
}

// The stateful pair models a real Clerk/Svix that converges under redelivery.
// Offboarding removes from the same maps onboarding filled, so a delete
// followed by a redelivered create behaves the way the live pair would.
func (s *statefulClerkService) findOwnOrganization(_ context.Context, inst instance, _ sdk.DeploymentZone) (*clerk.Organization, error) {
	return s.organizations.find(inst.ID), nil
}

func (s *statefulClerkService) deleteOrganization(ctx context.Context, orgID string, _ sdk.DeploymentZone) error {
	_, err := s.organizations.Delete(ctx, orgID)

	return err
}

func (s *statefulClerkService) ensureOrganization(ctx context.Context, orgName string, inst instance, _ sdk.DeploymentZone) (*clerk.Organization, error) {
	return ensureAnchoredOrganization(ctx, s.organizations, orgName, inst.ID, isSandbox(inst))
}

func (s *statefulClerkService) ensureOwnerAdmin(ctx context.Context, inst instance, orgID string, _ sdk.DeploymentZone) error {
	email, _ := inst.Metadata[ownerMetadataKey].(string)
	if email == "" {
		return nil
	}

	return ensureOwnerAdmin(ctx, s.users, s.memberships, s.invitations, orgID, email)
}

// fakeUserClient is Clerk's user directory for one application: the addresses
// that already have an account. Anything else resolves to nobody, which is the
// invitation fallback.
type fakeUserClient struct {
	byEmail map[string]string // email -> user id
}

func (f *fakeUserClient) List(_ context.Context, params *clerkuser.ListParams) (*clerk.UserList, error) {
	users := make([]*clerk.User, 0, 1)
	for _, email := range params.EmailAddresses {
		if id, ok := f.byEmail[email]; ok {
			users = append(users, &clerk.User{ID: id})
		}
	}

	return &clerk.UserList{Users: users, TotalCount: int64(len(users))}, nil
}

// convergingMembershipClient answers the way Clerk does on a repeat: the second
// membership for the same pair is already_a_member_in_organization.
type convergingMembershipClient struct {
	added map[string]int
}

func (c *convergingMembershipClient) Create(
	_ context.Context, params *clerkorganizationmembership.CreateParams,
) (*clerk.OrganizationMembership, error) {
	if c.added == nil {
		c.added = map[string]int{}
	}

	key := params.OrganizationID + "|" + *params.UserID
	c.added[key]++
	if c.added[key] > 1 {
		return nil, clerkAPIError(http.StatusUnprocessableEntity, "already_a_member_in_organization")
	}

	return &clerk.OrganizationMembership{ID: "orgmem_1"}, nil
}

// convergingInvitationClient answers the way Clerk does on a repeat: the
// second invitation for the same pair is a duplicate_record, not a success.
type convergingInvitationClient struct {
	sent map[string]int
}

func (c *convergingInvitationClient) Create(_ context.Context, params *clerkorganizationinvitation.CreateParams) (*clerk.OrganizationInvitation, error) {
	if c.sent == nil {
		c.sent = map[string]int{}
	}

	key := params.OrganizationID + "|" + *params.EmailAddress
	c.sent[key]++
	if c.sent[key] > 1 {
		return nil, clerkAPIError(http.StatusUnprocessableEntity, "duplicate_record")
	}

	return &clerk.OrganizationInvitation{ID: "orginv_1"}, nil
}

// statefulInstanceService is kaiten's Core as the rename sees it: an instance
// answers to exactly one slug at a time, and the write that changes it is a
// full replace addressed by the slug it is replacing — not an upsert. So the
// service reads first, and a run that finds the instance already at the derived
// slug is all reads and no write, which is what the redelivery below asserts.
type statefulInstanceService struct {
	slugs   map[string]string
	lookups int
	writes  int

	// deleted holds the ids Core no longer has.
	deleted map[string]bool
}

func (s *statefulInstanceService) instanceStillExists(_ context.Context, inst instance) (bool, error) {
	return !s.deleted[inst.ID], nil
}

func (s *statefulInstanceService) delete(instanceID string) {
	if s.deleted == nil {
		s.deleted = map[string]bool{}
	}
	s.deleted[instanceID] = true
}

func (s *statefulInstanceService) renameInstance(_ context.Context, inst instance, slug string) error {
	if s.slugs == nil {
		s.slugs = map[string]string{}
	}

	current, known := s.slugs[inst.ID]
	if !known {
		// Before the first rename the instance still answers to the placeholder
		// slug the webhook payload names.
		current = inst.Slug
	}

	s.lookups++
	if current == slug {
		return nil
	}

	s.writes++
	s.slugs[inst.ID] = slug

	return nil
}

// statefulSvixService is Svix's get_if_exists: one application per uid, and a
// second call for the same uid returns the first one.
type statefulSvixService struct {
	applications map[string]*svixmodels.ApplicationOut
	creates      int
}

func (s *statefulSvixService) deleteApplication(_ context.Context, uid string, _ sdk.DeploymentZone) error {
	delete(s.applications, uid)

	return nil
}

func (s *statefulSvixService) ensureApplication(_ context.Context, _ instance, uid string, _ sdk.DeploymentZone) (*svixmodels.ApplicationOut, error) {
	if s.applications == nil {
		s.applications = map[string]*svixmodels.ApplicationOut{}
	}
	if existing, ok := s.applications[uid]; ok {
		return existing, nil
	}

	s.creates++
	app := &svixmodels.ApplicationOut{Id: "app_1", Uid: &uid}
	s.applications[uid] = app

	return app, nil
}

// The retry story, end to end. Svix redelivers on any non-2xx and on its own
// schedule after a timeout, so the same INSTANCE_CREATED arriving twice is the
// normal case rather than the pathological one: the second run must answer
// exactly what the first did and create nothing a second time.
func TestHandleWebhook_RedeliveryConvergesWithoutDuplicating(t *testing.T) {
	clerkSvc := &statefulClerkService{
		organizations: &fakeAnchorClient{},
		invitations:   &convergingInvitationClient{},
		users:         &fakeUserClient{},
		memberships:   &convergingMembershipClient{},
	}
	instanceSvc := &statefulInstanceService{}
	svixSvc := &statefulSvixService{}
	app := newTestApp(NewHandler(&fakeZoneResolver{}, clerkSvc, instanceSvc, svixSvc, &fakeSvixVerifier{}))

	body := marshalPayload(t, instanceDeployed(instance{
		ID:                 testInstanceID,
		Name:               "Acme",
		Slug:               "pending-acme-placeholder",
		DeploymentZoneSlug: "kaiten",
		Metadata:           map[string]any{"owner": "owner@acme.test"},
	}))

	first := decodeOnboardingResponse(t, postOnboarding(t, app, body))
	second := decodeOnboardingResponse(t, postOnboarding(t, app, body))

	assert.Equal(t, first, second, "a redelivery must be indistinguishable from the delivery it repeats")

	assert.Len(t, clerkSvc.organizations.created, 1, "one organization, whatever Svix does")
	assert.Empty(t, clerkSvc.organizations.updated, "nothing changed between the two deliveries, so nothing is rewritten")
	assert.Empty(t, clerkSvc.organizations.metadataUpdates)
	assert.Equal(t, 1, svixSvc.creates, "one Svix application, get-or-created")
	assert.Equal(t, 2, instanceSvc.lookups, "both deliveries look the instance up: that read is what makes the second one a no-op")
	assert.Equal(t, 1, instanceSvc.writes, "the second delivery finds the instance already at its derived slug, and a full-replace write repeated for nothing can only lose fields")
	assert.Equal(t, first["instanceSlug"], instanceSvc.slugs[testInstanceID])
	assert.Equal(t, map[string]int{first["clerkOrgId"] + "|owner@acme.test": 2}, clerkSvc.invitations.sent,
		"the invitation is attempted twice and the duplicate is swallowed, which is what makes the retry converge")
}

func decodeOnboardingResponse(t *testing.T, resp *http.Response) map[string]string {
	t.Helper()

	require.Equal(t, http.StatusOK, resp.StatusCode)

	var got map[string]string
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&got))

	return got
}

func TestHasDemoSuffix(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want bool
	}{
		{name: "no suffix", in: "Acme", want: false},
		{name: "exact suffix", in: "Acme Demo", want: true},
		{name: "case insensitive", in: "Acme demo", want: true},
		{name: "trailing whitespace tolerated", in: "Acme Demo  ", want: true},
		{name: "substring but not suffix", in: "Demolition Corp", want: false},
		{name: "empty string", in: "", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, hasDemoSuffix(tt.in))
		})
	}
}

// ── offboarding ─────────────────────────────────────────────────────────────

// The order is forced by the derivation: the Svix application's uid comes from
// the Clerk organization's id, so the organization must be read before anything
// is deleted and deleted after everything named from it.
func TestHandleWebhook_DeletedRemovesTheSvixApplicationBeforeTheClerkOrganization(t *testing.T) {
	log := &callLog{}
	clerkSvc := &fakeClerkService{log: log, found: &clerk.Organization{ID: testClerkOrgID}}
	svixSvc := &fakeSvixService{log: log}

	resp := postOnboarding(t, newTestApp(NewHandler(&fakeZoneResolver{}, clerkSvc,
		&fakeInstanceService{log: log}, svixSvc, &fakeSvixVerifier{})),
		marshalPayload(t, instanceDeleted(instance{ID: testInstanceID, Name: "Acme", DeploymentZoneSlug: "kaiten"})))

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Equal(t, []string{"svix.delete", "clerk.delete"}, log.calls,
		"deleting the organization first would destroy the id the app uid is derived from")

	// The uid is the derived organization id, the same value onboarding created
	// the application under -- not the instance id, and not the payload's slug.
	assert.Equal(t, []string{externalid.DeriveOrganizationID(testClerkOrgID).String()}, svixSvc.deletedApps)
	assert.Equal(t, []string{testClerkOrgID}, clerkSvc.deletedOrgs)
}

// Nothing to delete is a converged state, not a failure: Svix redelivers, and
// the second delivery of a deletion finds the work done. Answering 5xx would
// make it retry until the schedule ran out.
func TestHandleWebhook_DeletedIsIdempotentWhenNothingRemains(t *testing.T) {
	log := &callLog{}
	clerkSvc := &fakeClerkService{log: log, found: nil}
	svixSvc := &fakeSvixService{log: log}

	resp := postOnboarding(t, newTestApp(NewHandler(&fakeZoneResolver{}, clerkSvc,
		&fakeInstanceService{log: log}, svixSvc, &fakeSvixVerifier{})),
		marshalPayload(t, instanceDeleted(instance{ID: testInstanceID, DeploymentZoneSlug: "kaiten"})))

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Empty(t, svixSvc.deletedApps, "there was no application to name")
	assert.Empty(t, clerkSvc.deletedOrgs)
}

// A Clerk that could not be reached is not a Clerk that says "no such
// organization". Treating it as the latter would report a tenant deleted while
// it is still live, and nothing would ever retry.
func TestHandleWebhook_DeletedFailsWhenTheLookupFails(t *testing.T) {
	log := &callLog{}
	clerkSvc := &fakeClerkService{log: log, findErr: assert.AnError}
	svixSvc := &fakeSvixService{log: log}

	resp := postOnboarding(t, newTestApp(NewHandler(&fakeZoneResolver{}, clerkSvc,
		&fakeInstanceService{log: log}, svixSvc, &fakeSvixVerifier{})),
		marshalPayload(t, instanceDeleted(instance{ID: testInstanceID, DeploymentZoneSlug: "kaiten"})))

	require.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	assert.Empty(t, svixSvc.deletedApps)
	assert.Empty(t, clerkSvc.deletedOrgs)
}

// A failed Svix delete stops before the Clerk delete. Carrying on would remove
// the organization the uid is derived from and strand the application beyond
// any retry's reach -- the redelivery would find no organization and report
// nothing to do.
func TestHandleWebhook_DeletedDoesNotDeleteTheOrganizationWhenSvixFails(t *testing.T) {
	log := &callLog{}
	clerkSvc := &fakeClerkService{log: log, found: &clerk.Organization{ID: testClerkOrgID}}
	svixSvc := &fakeSvixService{log: log, deleteAppErr: assert.AnError}

	resp := postOnboarding(t, newTestApp(NewHandler(&fakeZoneResolver{}, clerkSvc,
		&fakeInstanceService{log: log}, svixSvc, &fakeSvixVerifier{})),
		marshalPayload(t, instanceDeleted(instance{ID: testInstanceID, DeploymentZoneSlug: "kaiten"})))

	require.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	assert.Empty(t, clerkSvc.deletedOrgs, "the organization is the only handle left on the application")
}

// The kaiten organization is deleted by the Clerk webhook this deletion
// triggers, not from here. Nothing in the offboarding path may call Core.
func TestHandleWebhook_DeletedNeverTouchesTheInstanceService(t *testing.T) {
	log := &callLog{}
	instanceSvc := &fakeInstanceService{log: log}

	postOnboarding(t, newTestApp(NewHandler(&fakeZoneResolver{},
		&fakeClerkService{log: log, found: &clerk.Organization{ID: testClerkOrgID}},
		instanceSvc, &fakeSvixService{log: log}, &fakeSvixVerifier{})),
		marshalPayload(t, instanceDeleted(instance{ID: testInstanceID, DeploymentZoneSlug: "kaiten"})))

	assert.NotContains(t, log.calls, "instance.rename",
		"offboarding writes nothing back to the instance it is removing")
}

// An event type the subscription should never deliver is accepted and ignored
// rather than refused: a 5xx would make Svix retry something no version of this
// handler will act on.
func TestHandleWebhook_IgnoresAnUnhandledEventType(t *testing.T) {
	log := &callLog{}
	clerkSvc := &fakeClerkService{log: log}
	svixSvc := &fakeSvixService{log: log}

	resp := postOnboarding(t, newTestApp(NewHandler(&fakeZoneResolver{}, clerkSvc,
		&fakeInstanceService{log: log}, svixSvc, &fakeSvixVerifier{})),
		marshalPayload(t, webhookPayload{Type: "com.kaiten.instance.v1.migrated", Data: instance{ID: testInstanceID}}))

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Empty(t, log.calls, "an unhandled type must not half-apply anything")
}

// The owner already has an account: the redelivery must converge onto ONE
// membership and send no invitation at all -- the owner key used to email an
// invitation unconditionally, and an owner who can simply be added should not
// get one.
func TestHandleWebhook_RedeliveryAddsAnOwnerWithAnAccountOnceAndInvitesNobody(t *testing.T) {
	clerkSvc := &statefulClerkService{
		organizations: &fakeAnchorClient{},
		invitations:   &convergingInvitationClient{},
		users:         &fakeUserClient{byEmail: map[string]string{"owner@acme.test": "user_42"}},
		memberships:   &convergingMembershipClient{},
	}
	app := newTestApp(NewHandler(&fakeZoneResolver{}, clerkSvc, &statefulInstanceService{}, &statefulSvixService{}, &fakeSvixVerifier{}))

	body := marshalPayload(t, instanceDeployed(instance{
		ID: testInstanceID, Name: "Acme", Slug: "pending-acme-placeholder", DeploymentZoneSlug: "kaiten",
		Metadata: map[string]any{"owner": "owner@acme.test"},
	}))

	first := decodeOnboardingResponse(t, postOnboarding(t, app, body))
	second := decodeOnboardingResponse(t, postOnboarding(t, app, body))

	assert.Equal(t, first, second)
	assert.Equal(t, map[string]int{first["clerkOrgId"] + "|user_42": 2}, clerkSvc.memberships.added,
		"attempted on both deliveries, created once: the duplicate is Clerk's already-a-member, read as success")
	assert.Empty(t, clerkSvc.invitations.sent, "an owner with an account is added, never invited")
}

// ── stale deployed events ───────────────────────────────────────────────────

// The incident, replayed over the stateful doubles. A deployed delivery for an
// instance whose onboarding already provisioned a Clerk organization and a Svix
// application arrives AFTER the instance was deleted -- and after its deletion
// event was handled, back when there was nothing yet to remove. Before the
// existence check this recreated nothing new but failed the rename on every
// retry and left the organization behind for good. Now the redelivery is where
// it gets cleaned up.
func TestHandleWebhook_StaleDeployedEventRemovesWhatAnEarlierAttemptProvisioned(t *testing.T) {
	clerkSvc := &statefulClerkService{
		organizations: &fakeAnchorClient{},
		invitations:   &convergingInvitationClient{},
		users:         &fakeUserClient{},
		memberships:   &convergingMembershipClient{},
	}
	instanceSvc := &statefulInstanceService{}
	svixSvc := &statefulSvixService{}
	app := newTestApp(NewHandler(&fakeZoneResolver{}, clerkSvc, instanceSvc, svixSvc, &fakeSvixVerifier{}))

	body := marshalPayload(t, instanceDeployed(instance{
		ID: testInstanceID, Name: "Acme", Slug: "pending-acme-placeholder", DeploymentZoneSlug: "kaiten",
	}))

	onboarded := decodeOnboardingResponse(t, postOnboarding(t, app, body))
	require.Len(t, clerkSvc.organizations.created, 1)
	require.Len(t, svixSvc.applications, 1)

	// Deleted in Core, with no deletion event reaching this endpoint before the
	// redelivery does. Svix promises no order between the two.
	instanceSvc.delete(testInstanceID)

	resp := postOnboarding(t, app, body)
	require.Equal(t, http.StatusOK, resp.StatusCode,
		"a delivery no retry can ever complete must be acknowledged, not left to fail for a day")

	var got map[string]string
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&got))
	assert.Equal(t, "stale", got["status"])
	assert.Equal(t, onboarded["clerkOrgId"], got["removedClerkOrgId"])

	assert.Nil(t, clerkSvc.organizations.find(testInstanceID), "the organization provisioned for a deleted instance must not survive it")
	assert.Empty(t, svixSvc.applications, "nor the Svix application named from it")
	assert.Equal(t, 1, instanceSvc.writes, "the stale delivery never reaches the rename")
}

// Nothing was provisioned yet -- the common stale case, where the first attempt
// failed before creating anything. The check must come BEFORE the Clerk
// organization is ensured, or this path is the one that creates it.
func TestHandleWebhook_StaleDeployedEventProvisionsNothing(t *testing.T) {
	deps := newCollaborators()
	deps.instance.gone = true
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{
		ID: "inst-1", Name: "Acme", Metadata: map[string]any{"owner": "owner@acme.test"},
	})))

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Equal(t, []string{"instanceStillExists"}, deps.log.calls,
		"no organization, no rename, no application, no invitation for an instance that does not exist")
	assert.Zero(t, deps.clerk.invites)
}

func TestHandleWebhook_StaleDeployedEventRemovesTheApplicationBeforeTheOrganization(t *testing.T) {
	deps := newCollaborators()
	deps.instance.gone = true
	deps.clerk.found = &clerk.Organization{ID: testClerkOrgID}
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{ID: testInstanceID, Name: "Acme"})))

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Equal(t, []string{"instanceStillExists", "svix.delete", "clerk.delete"}, deps.log.calls,
		"the same removal, in the same order, as a deletion event -- the app uid is derived from the organization id")
	assert.Equal(t, []string{externalid.DeriveOrganizationID(testClerkOrgID).String()}, deps.svix.deletedApps)
	assert.Equal(t, []string{testClerkOrgID}, deps.clerk.deletedOrgs)
}

// An unanswered question is not "gone". Removal follows from "gone", so reading
// a refused credential or an unreachable Core as absence would tear down a live
// tenant.
func TestHandleWebhook_ExistenceCheckFailureReturns500AndTouchesNothing(t *testing.T) {
	deps := newCollaborators()
	deps.instance.existsErr = errors.New("core unreachable")
	deps.clerk.found = &clerk.Organization{ID: testClerkOrgID}
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{ID: testInstanceID, Name: "Acme"})))

	assert.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	assert.Equal(t, []string{"instanceStillExists"}, deps.log.calls)
	assert.Empty(t, deps.clerk.deletedOrgs)
	assert.Empty(t, deps.svix.deletedApps)
}

// Cleanup that fails is retried like any other step: a 5xx, so Svix redelivers.
func TestHandleWebhook_StaleDeployedEventReturns500WhenCleanupFails(t *testing.T) {
	deps := newCollaborators()
	deps.instance.gone = true
	deps.clerk.found = &clerk.Organization{ID: testClerkOrgID}
	deps.clerk.deleteOrgErr = errors.New("clerk unavailable")
	app := newTestApp(deps.handler())

	resp := postOnboarding(t, app, marshalPayload(t, instanceDeployed(instance{ID: testInstanceID, Name: "Acme"})))

	assert.Equal(t, http.StatusInternalServerError, resp.StatusCode)
}
