package onboarding

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/clerk/clerk-sdk-go/v2"
	"github.com/gofiber/fiber/v3"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	testSessionID      = "6c0f8d3e-1111-4a5b-9c2d-000000000001"
	testCheckoutEmail  = "visitor@acme.test"
	testCheckoutZoneID = "zone-demo-id"
)

func strPtr(value string) *string { return &value }

// fakeCheckoutCore is KbK as a checkout sees it: sessions by id, instances by
// slug, and a log of what was written, in order.
type fakeCheckoutCore struct {
	log *callLog

	sessions  map[string]checkoutSession
	instances map[string]sdk.Instance
	zones     map[string]sdk.DeploymentZone
	err       error

	updated  map[string]sdk.InstanceInput
	canceled []string
	deleted  []string
	gone     []string
}

func newFakeCheckoutCore(log *callLog) *fakeCheckoutCore {
	return &fakeCheckoutCore{
		log: log, sessions: map[string]checkoutSession{}, instances: map[string]sdk.Instance{},
		zones: map[string]sdk.DeploymentZone{
			"demo": {Id: strPtr(testCheckoutZoneID), Slug: strPtr("demo")},
		},
		updated: map[string]sdk.InstanceInput{},
	}
}

func (f *fakeCheckoutCore) checkoutSession(_ context.Context, id string) (checkoutSession, error) {
	f.log.record("checkoutSession")
	if f.err != nil {
		return checkoutSession{}, f.err
	}
	session, ok := f.sessions[id]
	if !ok {
		return checkoutSession{}, errCoreNotFound
	}

	return session, nil
}

func (f *fakeCheckoutCore) completedCheckoutSessions(context.Context) ([]checkoutSession, error) {
	var out []checkoutSession
	for _, session := range f.sessions {
		if session.Status == checkoutStatusCompleted {
			out = append(out, session)
		}
	}

	return out, f.err
}

func (f *fakeCheckoutCore) instance(_ context.Context, slug string) (sdk.Instance, error) {
	inst, ok := f.instances[slug]
	if !ok {
		return sdk.Instance{}, errCoreNotFound
	}

	return inst, nil
}

func (f *fakeCheckoutCore) zone(_ context.Context, slug string) (sdk.DeploymentZone, error) {
	zone, ok := f.zones[slug]
	if !ok {
		return sdk.DeploymentZone{}, errors.New("no such zone")
	}

	return zone, nil
}

func (f *fakeCheckoutCore) updateInstance(_ context.Context, slug string, input sdk.InstanceInput) error {
	f.log.record("updateInstance")
	f.updated[slug] = input

	return nil
}

func (f *fakeCheckoutCore) cancelSubscription(_ context.Context, slug string) error {
	f.log.record("cancelSubscription")
	f.canceled = append(f.canceled, slug)

	return nil
}

func (f *fakeCheckoutCore) deleteInstance(_ context.Context, slug string) error {
	f.log.record("deleteInstance")
	f.deleted = append(f.deleted, slug)

	return nil
}

func (f *fakeCheckoutCore) deleteCustomer(_ context.Context, slug string) error {
	f.log.record("deleteCustomer")
	f.gone = append(f.gone, slug)

	return nil
}

// fakeCheckoutOrganizations answers the Clerk side: the organization of an
// instance, and whether its owner accepted.
type fakeCheckoutOrganizations struct {
	org      *clerk.Organization
	accepted bool
}

func (f *fakeCheckoutOrganizations) findOwnOrganization(context.Context, instance, sdk.DeploymentZone) (*clerk.Organization, error) {
	return f.org, nil
}

func (f *fakeCheckoutOrganizations) hasMembers(context.Context, string, sdk.DeploymentZone) (bool, error) {
	return f.accepted, nil
}

// completedSession is a session the checkout completed `ago`, with its
// customer and instance.
func completedSession(ago time.Duration, now time.Time) checkoutSession {
	completed := now.Add(-ago)

	return checkoutSession{
		SessionID: testSessionID, Status: checkoutStatusCompleted, Email: testCheckoutEmail,
		CustomerSlug: strPtr("visitor-acme-test"), InstanceSlug: strPtr("visitor-acme-test-prod"),
		CompletedAt: &completed,
	}
}

// checkoutInstance is the instance the checkout created: no zone, the e-mail as
// its name, metadata the checkout wrote.
func checkoutInstance() sdk.Instance {
	return sdk.Instance{
		Id: strPtr(testInstanceID), Slug: strPtr("visitor-acme-test-prod"), Name: testCheckoutEmail,
		CustomerId: "customer-id", LicenseId: "license-starter", Metadata: &map[string]any{"source": "checkout"},
	}
}

func newTestProvisioner(core *fakeCheckoutCore, orgs *fakeCheckoutOrganizations, now time.Time) *checkoutProvisioner {
	return &checkoutProvisioner{
		core: core, orgs: orgs, zoneSlug: "demo", cleanupAfter: 14 * 24 * time.Hour, now: func() time.Time { return now },
	}
}

func TestProvisionGivesTheCheckoutInstanceItsZoneAndAnInviteOnlyOwner(t *testing.T) {
	now := time.Now()
	core := newFakeCheckoutCore(&callLog{})
	core.sessions[testSessionID] = completedSession(time.Minute, now)
	core.instances["visitor-acme-test-prod"] = checkoutInstance()

	outcome, err := newTestProvisioner(core, &fakeCheckoutOrganizations{}, now).provision(t.Context(), testSessionID)

	require.NoError(t, err)
	assert.Equal(t, provisionDone, outcome)
	input, ok := core.updated["visitor-acme-test-prod"]
	require.True(t, ok, "the instance is written")
	require.NotNil(t, input.DeploymentZoneID)
	assert.Equal(t, testCheckoutZoneID, *input.DeploymentZoneID, "the zone of a new organization: KbK then emits instance.v1.deployed")
	assert.Equal(t, testCheckoutEmail, input.Metadata[ownerMetadataKey])
	assert.Equal(t, true, input.Metadata[ownerInviteOnlyMetadataKey], "nobody verified the address: invited, never added")
	assert.Equal(t, testSessionID, input.Metadata[checkoutSessionMetadataKey])
	assert.Equal(t, true, input.Metadata[planBillingMetadataKey], "a self-serve organization changes plan from Plan & usage")
	assert.Equal(t, "checkout", input.Metadata["source"], "the update replaces the instance: what it held is kept")
	assert.Equal(t, testCheckoutEmail, input.Name)
}

func TestProvisionLeavesAnInstanceThatHasAZoneAlone(t *testing.T) {
	now := time.Now()
	core := newFakeCheckoutCore(&callLog{})
	core.sessions[testSessionID] = completedSession(time.Minute, now)
	placed := checkoutInstance()
	placed.DeploymentZoneId = strPtr("zone-kaiten-id")
	core.instances["visitor-acme-test-prod"] = placed

	outcome, err := newTestProvisioner(core, &fakeCheckoutOrganizations{}, now).provision(t.Context(), testSessionID)

	require.NoError(t, err)
	assert.Equal(t, provisionAlready, outcome, "a redelivery, or an instance placed on purpose")
	assert.Empty(t, core.updated)
}

func TestProvisionAcknowledgesWhatIsGone(t *testing.T) {
	now := time.Now()
	for name, setup := range map[string]func(*fakeCheckoutCore){
		"an unknown session": func(*fakeCheckoutCore) {},
		"an instance removed since": func(core *fakeCheckoutCore) {
			core.sessions[testSessionID] = completedSession(time.Minute, now)
		},
	} {
		t.Run(name, func(t *testing.T) {
			core := newFakeCheckoutCore(&callLog{})
			setup(core)

			outcome, err := newTestProvisioner(core, &fakeCheckoutOrganizations{}, now).provision(t.Context(), testSessionID)

			require.NoError(t, err, "nothing a retry could provision: no 5xx")
			assert.Equal(t, provisionGone, outcome)
			assert.Empty(t, core.updated)
		})
	}
}

func TestProvisionFailsWhenKbKCannotBeRead(t *testing.T) {
	core := newFakeCheckoutCore(&callLog{})
	core.err = errors.New("kbk unreachable")

	_, err := newTestProvisioner(core, &fakeCheckoutOrganizations{}, time.Now()).provision(t.Context(), testSessionID)

	require.Error(t, err, "a 5xx, so Svix retries")
}

func TestSweepProvisionsACheckoutWhoseDeliveryWasLost(t *testing.T) {
	now := time.Now()
	core := newFakeCheckoutCore(&callLog{})
	core.sessions[testSessionID] = completedSession(3*24*time.Hour, now)
	core.instances["visitor-acme-test-prod"] = checkoutInstance()

	require.NoError(t, newTestProvisioner(core, &fakeCheckoutOrganizations{}, now).sweep(t.Context()))

	assert.Contains(t, core.updated, "visitor-acme-test-prod")
	assert.Empty(t, core.deleted)
}

// provisioned is the checkout's instance once provisioning gave it its zone.
func provisioned(sessionID string) sdk.Instance {
	inst := checkoutInstance()
	inst.DeploymentZoneId = strPtr(testCheckoutZoneID)
	inst.DeploymentZoneSlug = strPtr("demo")
	inst.Metadata = &map[string]any{checkoutSessionMetadataKey: sessionID, ownerMetadataKey: testCheckoutEmail}

	return inst
}

func TestSweepRemovesAnOrganizationNobodyAccepted(t *testing.T) {
	now := time.Now()
	log := &callLog{}
	core := newFakeCheckoutCore(log)
	core.sessions[testSessionID] = completedSession(15*24*time.Hour, now)
	core.instances["visitor-acme-test-prod"] = provisioned(testSessionID)
	orgs := &fakeCheckoutOrganizations{org: &clerk.Organization{ID: testClerkOrgID}}

	require.NoError(t, newTestProvisioner(core, orgs, now).sweep(t.Context()))

	assert.Equal(t, []string{"cancelSubscription", "deleteInstance", "deleteCustomer"}, log.calls,
		"the subscription first, DeleteInstance.BillingActive refuses a live one; the deleted instance's event removes the organization")
	assert.Equal(t, []string{"visitor-acme-test-prod"}, core.deleted)
	assert.Equal(t, []string{"visitor-acme-test"}, core.gone)
}

func TestSweepKeepsWhatItShould(t *testing.T) {
	now := time.Now()
	org := &clerk.Organization{ID: testClerkOrgID}
	for name, tc := range map[string]struct {
		ago      time.Duration
		inst     sdk.Instance
		orgs     *fakeCheckoutOrganizations
		consider string
	}{
		"an owner who accepted":           {15 * 24 * time.Hour, provisioned(testSessionID), &fakeCheckoutOrganizations{org: org, accepted: true}, "activated"},
		"an invitation still in its time": {13 * 24 * time.Hour, provisioned(testSessionID), &fakeCheckoutOrganizations{org: org}, "within the delay"},
		"an instance onboarding has not reached yet": {
			15 * 24 * time.Hour, provisioned(testSessionID), &fakeCheckoutOrganizations{}, "no organization to judge yet",
		},
		"an instance another session or a person placed": {
			15 * 24 * time.Hour, provisioned("another-session"), &fakeCheckoutOrganizations{org: org}, "not this sweep's",
		},
	} {
		t.Run(name, func(t *testing.T) {
			log := &callLog{}
			core := newFakeCheckoutCore(log)
			core.sessions[testSessionID] = completedSession(tc.ago, now)
			core.instances["visitor-acme-test-prod"] = tc.inst

			require.NoError(t, newTestProvisioner(core, tc.orgs, now).sweep(t.Context()))

			assert.Empty(t, core.deleted, tc.consider)
			assert.Empty(t, core.canceled, tc.consider)
		})
	}
}

func TestEnsureOwnerAccessInvitesACheckoutOwnerWhoHasAnAccount(t *testing.T) {
	users := &stubUserClient{byEmail: map[string][]string{testCheckoutEmail: {"user_42"}}}
	memberships := &stubMembershipClient{}
	invitations := &fakeInvitationClient{}

	require.NoError(t, ensureOwnerAccess(t.Context(), users, memberships, invitations, testClerkOrgID, testCheckoutEmail, true))

	assert.Empty(t, memberships.added, "anyone can type an address: an account holding it is not added")
	require.Len(t, invitations.invited, 1, "accepting proves it")
	assert.Equal(t, testCheckoutEmail, *invitations.invited[0].EmailAddress)
}

func TestACompletedCheckoutIsProvisionedThroughTheWebhook(t *testing.T) {
	now := time.Now()
	core := newFakeCheckoutCore(&callLog{})
	core.sessions[testSessionID] = completedSession(time.Minute, now)
	core.instances["visitor-acme-test-prod"] = checkoutInstance()

	for name, tc := range map[string]struct {
		checkout *checkoutProvisioner
		status   string
	}{
		"configured":                    {newTestProvisioner(core, &fakeCheckoutOrganizations{}, now), string(provisionDone)},
		"no zone for its organizations": {nil, "ignored"},
	} {
		t.Run(name, func(t *testing.T) {
			handler := &Handler{svixVerifier: &fakeSvixVerifier{}, checkout: tc.checkout}
			app := fiber.New()
			app.Post("/onboarding", handler.HandleWebhook)
			body, err := json.Marshal(map[string]any{
				"type": eventCheckoutSessionCompleted,
				"data": map[string]any{"sessionId": testSessionID, "instanceSlug": "visitor-acme-test-prod"},
			})
			require.NoError(t, err)

			resp, err := app.Test(httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/onboarding", bytes.NewReader(body)))
			require.NoError(t, err)
			defer func() { _ = resp.Body.Close() }()

			require.Equal(t, http.StatusOK, resp.StatusCode)
			var answer map[string]any
			require.NoError(t, json.NewDecoder(resp.Body).Decode(&answer))
			assert.Equal(t, tc.status, answer["status"])
		})
	}
}
