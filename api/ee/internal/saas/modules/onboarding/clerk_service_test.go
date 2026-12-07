package onboarding

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"testing"

	"github.com/clerk/clerk-sdk-go/v2"
	clerkorganizations "github.com/clerk/clerk-sdk-go/v2/organization"
	clerkorganizationinvitation "github.com/clerk/clerk-sdk-go/v2/organizationinvitation"
	clerkorganizationmembership "github.com/clerk/clerk-sdk-go/v2/organizationmembership"
	clerkuser "github.com/clerk/clerk-sdk-go/v2/user"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	testInstanceID = "1f0c9a1e-8b3a-4c2f-9d21-6a5b4c3d2e1f"
	testClerkOrgID = "org_2abcXYZ"
)

// clerkAPIError builds the error the Clerk SDK actually hands a caller: a
// typed *clerk.APIErrorResponse carrying a status and an errors array. The
// fakes below return these rather than fmt.Errorf strings, because every
// classification this package makes (not-found, slug conflict,
// already-invited) reads the typed value and would silently answer "no" to a
// plain error that merely mentions the same words.
func clerkAPIError(status int, codes ...string) *clerk.APIErrorResponse {
	apiErr := &clerk.APIErrorResponse{HTTPStatusCode: status, TraceID: "trace_test"}
	for _, code := range codes {
		apiErr.Errors = append(apiErr.Errors, clerk.Error{Code: code, Message: code, LongMessage: code})
	}

	return apiErr
}

func privateMetadata(t *testing.T, values map[string]any) json.RawMessage {
	t.Helper()

	raw, err := json.Marshal(values)
	require.NoError(t, err)

	return raw
}

// stampedOrganization is an organization this module would have created: the
// anchor slug in Slug, and the ownership stamp in private metadata.
func stampedOrganization(t *testing.T, id, instanceID, name string, sandbox bool) *clerk.Organization {
	t.Helper()

	return &clerk.Organization{
		ID:   id,
		Name: name,
		Slug: instanceID,
		PrivateMetadata: privateMetadata(t, map[string]any{
			InstanceStampKey: instanceID,
			demoStampKey:     sandbox,
		}),
	}
}

// fakeAnchorClient is a stateful orgClient: organizations keyed by id and by
// slug, Create and the two writes applied to that state. Stateful rather than
// canned, because every behaviour under test here is about what a SECOND
// delivery of the same webhook sees.
type fakeAnchorClient struct {
	organizations []*clerk.Organization

	// createErr, when set, is what Create answers instead of creating.
	createErr error
	// appearsOnCreateError is inserted into the state when createErr fires,
	// which is what a lost race looks like from here: the anchor was free at
	// the lookup and occupied by the time the create landed.
	appearsOnCreateError *clerk.Organization

	updateErr         error
	updateMetadataErr error

	// deleted records the ids Delete was asked for.
	deleted []string

	gets            int
	created         []*clerkorganizations.CreateParams
	updated         map[string]*clerkorganizations.UpdateParams
	metadataUpdates map[string]*clerkorganizations.UpdateMetadataParams
}

// Delete removes the organization as well as recording the call, so a fake
// standing in for Clerk across a whole webhook sequence converges the way the
// real one does: a delete followed by a redelivered create finds the anchor
// free again, rather than a ghost that was reported deleted and still answers.
func (c *fakeAnchorClient) Delete(_ context.Context, id string) (*clerk.DeletedResource, error) {
	c.deleted = append(c.deleted, id)

	kept := c.organizations[:0]
	for _, org := range c.organizations {
		if org.ID != id {
			kept = append(kept, org)
		}
	}
	c.organizations = kept

	return &clerk.DeletedResource{}, nil
}

func (c *fakeAnchorClient) find(idOrSlug string) *clerk.Organization {
	for _, org := range c.organizations {
		if org.ID == idOrSlug || org.Slug == idOrSlug {
			return org
		}
	}

	return nil
}

func (c *fakeAnchorClient) Get(_ context.Context, idOrSlug string) (*clerk.Organization, error) {
	c.gets++

	if org := c.find(idOrSlug); org != nil {
		return org, nil
	}

	return nil, clerkAPIError(http.StatusNotFound, notFoundCode)
}

func (c *fakeAnchorClient) Create(_ context.Context, params *clerkorganizations.CreateParams) (*clerk.Organization, error) {
	c.created = append(c.created, params)

	if c.createErr != nil {
		if c.appearsOnCreateError != nil {
			c.organizations = append(c.organizations, c.appearsOnCreateError)
			c.appearsOnCreateError = nil
		}

		return nil, c.createErr
	}

	org := &clerk.Organization{ID: fmt.Sprintf("org_created_%d", len(c.created))}
	if params.Name != nil {
		org.Name = *params.Name
	}
	if params.Slug != nil {
		org.Slug = *params.Slug
	}
	if params.PrivateMetadata != nil {
		org.PrivateMetadata = *params.PrivateMetadata
	}
	c.organizations = append(c.organizations, org)

	return org, nil
}

func (c *fakeAnchorClient) Update(_ context.Context, id string, params *clerkorganizations.UpdateParams) (*clerk.Organization, error) {
	if c.updateErr != nil {
		return nil, c.updateErr
	}
	if c.updated == nil {
		c.updated = map[string]*clerkorganizations.UpdateParams{}
	}
	c.updated[id] = params

	org := c.find(id)
	if org == nil {
		return nil, clerkAPIError(http.StatusNotFound, notFoundCode)
	}
	if params.Name != nil {
		org.Name = *params.Name
	}

	return org, nil
}

func (c *fakeAnchorClient) UpdateMetadata(_ context.Context, id string, params *clerkorganizations.UpdateMetadataParams) (*clerk.Organization, error) {
	if c.updateMetadataErr != nil {
		return nil, c.updateMetadataErr
	}
	if c.metadataUpdates == nil {
		c.metadataUpdates = map[string]*clerkorganizations.UpdateMetadataParams{}
	}
	c.metadataUpdates[id] = params

	org := c.find(id)
	if org == nil {
		return nil, clerkAPIError(http.StatusNotFound, notFoundCode)
	}
	if params.PrivateMetadata == nil {
		return org, nil
	}

	// Merged at the top level, which is what Clerk's own updateMetadata does
	// and the whole reason this package uses it instead of Update's
	// deprecated metadata fields.
	merged := map[string]any{}
	if len(org.PrivateMetadata) > 0 {
		if err := json.Unmarshal(org.PrivateMetadata, &merged); err != nil {
			return nil, err
		}
	}

	var incoming map[string]any
	if err := json.Unmarshal(*params.PrivateMetadata, &incoming); err != nil {
		return nil, err
	}
	for key, value := range incoming {
		merged[key] = value
	}

	raw, err := json.Marshal(merged)
	if err != nil {
		return nil, err
	}
	org.PrivateMetadata = raw

	return org, nil
}

func (c *fakeAnchorClient) List(_ context.Context, _ *clerkorganizations.ListParams) (*clerk.OrganizationList, error) {
	return nil, errors.New("unexpected List: the anchor is a lookup, never a scan")
}

func TestEnsureAnchoredOrganizationCreatesUnderTheAnchorSlug(t *testing.T) {
	client := &fakeAnchorClient{}

	org, err := ensureAnchoredOrganization(t.Context(), client, "Acme", testInstanceID, false)

	require.NoError(t, err)
	require.Len(t, client.created, 1)

	created := client.created[0]
	assert.Equal(t, "Acme", *created.Name)
	// The anchor: the instance id is the slug, because it is the only name the
	// caller holds before the organization exists.
	require.NotNil(t, created.Slug)
	assert.Equal(t, testInstanceID, *created.Slug)
	// Identity stays the Clerk org id, so nothing is published publicly.
	assert.Nil(t, created.PublicMetadata)
	require.NotNil(t, created.PrivateMetadata)
	assert.JSONEq(t,
		fmt.Sprintf(`{"demo":false,%q:%q}`, InstanceStampKey, testInstanceID),
		string(*created.PrivateMetadata))
	assert.Equal(t, testInstanceID, org.Slug)
}

func TestEnsureAnchoredOrganizationStampsASandbox(t *testing.T) {
	client := &fakeAnchorClient{}

	_, err := ensureAnchoredOrganization(t.Context(), client, "Acme Demo", testInstanceID, true)

	require.NoError(t, err)
	require.Len(t, client.created, 1)
	assert.JSONEq(t,
		fmt.Sprintf(`{"demo":true,%q:%q}`, InstanceStampKey, testInstanceID),
		string(*client.created[0].PrivateMetadata))
}

// The redelivery case, which is the common one: the organization is already
// there and everything already agrees, so nothing is written at all.
func TestEnsureAnchoredOrganizationConvergesWithoutWritingWhenNothingChanged(t *testing.T) {
	existing := stampedOrganization(t, testClerkOrgID, testInstanceID, "Acme", false)
	client := &fakeAnchorClient{organizations: []*clerk.Organization{existing}}

	org, err := ensureAnchoredOrganization(t.Context(), client, "Acme", testInstanceID, false)

	require.NoError(t, err)
	assert.Equal(t, testClerkOrgID, org.ID)
	assert.Empty(t, client.created, "an existing organization must never be created a second time")
	assert.Empty(t, client.updated)
	assert.Empty(t, client.metadataUpdates)
}

func TestEnsureAnchoredOrganizationRenamesAndRemarksAnExistingOrganization(t *testing.T) {
	existing := stampedOrganization(t, testClerkOrgID, testInstanceID, "Acme", false)
	client := &fakeAnchorClient{organizations: []*clerk.Organization{existing}}

	org, err := ensureAnchoredOrganization(t.Context(), client, "Acme Demo", testInstanceID, true)

	require.NoError(t, err)
	assert.Equal(t, testClerkOrgID, org.ID)
	assert.Empty(t, client.created)

	renamed := client.updated[testClerkOrgID]
	require.NotNil(t, renamed)
	assert.Equal(t, "Acme Demo", *renamed.Name)
	// The anchor is never rewritten: it is what the next delivery looks up by.
	assert.Nil(t, renamed.Slug)

	stamp := client.metadataUpdates[testClerkOrgID]
	require.NotNil(t, stamp)
	assert.Nil(t, stamp.PublicMetadata)
	// Only the demo key is sent, and Clerk merges it, so the ownership stamp
	// survives the write rather than being replaced by it.
	assert.JSONEq(t, `{"demo":true}`, string(*stamp.PrivateMetadata))
	assert.JSONEq(t,
		fmt.Sprintf(`{"demo":true,%q:%q}`, InstanceStampKey, testInstanceID),
		string(existing.PrivateMetadata))
}

// The whole point of the stamp: an organization that happens to answer to the
// anchor slug but was not created here is a stranger's, and adopting it would
// hand them a customer's instance.
func TestEnsureAnchoredOrganizationRefusesAnUnstampedOrganization(t *testing.T) {
	squatter := &clerk.Organization{ID: "org_squatter", Name: "Squatter", Slug: testInstanceID}
	client := &fakeAnchorClient{organizations: []*clerk.Organization{squatter}}

	_, err := ensureAnchoredOrganization(t.Context(), client, "Acme", testInstanceID, false)

	require.ErrorIs(t, err, ErrForeignOrganization)
	assert.Contains(t, err.Error(), "org_squatter")
	assert.Contains(t, err.Error(), testInstanceID)
	assert.Empty(t, client.created, "no adoption, and no second organization either")
	assert.Empty(t, client.updated)
	assert.Empty(t, client.metadataUpdates)
}

func TestEnsureAnchoredOrganizationRefusesAMismatchedStamp(t *testing.T) {
	otherInstance := "9e2b7c31-0000-4000-8000-0123456789ab"
	neighbour := stampedOrganization(t, "org_neighbour", testInstanceID, "Neighbour", false)
	neighbour.PrivateMetadata = privateMetadata(t, map[string]any{InstanceStampKey: otherInstance})
	client := &fakeAnchorClient{organizations: []*clerk.Organization{neighbour}}

	_, err := ensureAnchoredOrganization(t.Context(), client, "Acme", testInstanceID, false)

	require.ErrorIs(t, err, ErrForeignOrganization)
	// Both values, because an operator resolving this has to see which
	// instance the organization believes it belongs to.
	assert.Contains(t, err.Error(), otherInstance)
	assert.Contains(t, err.Error(), testInstanceID)
	assert.Empty(t, client.updated)
	assert.Empty(t, client.metadataUpdates)
}

func TestEnsureAnchoredOrganizationRefusesUnreadablePrivateMetadata(t *testing.T) {
	broken := &clerk.Organization{ID: "org_broken", Slug: testInstanceID, PrivateMetadata: json.RawMessage(`not json`)}
	client := &fakeAnchorClient{organizations: []*clerk.Organization{broken}}

	_, err := ensureAnchoredOrganization(t.Context(), client, "Acme", testInstanceID, false)

	require.ErrorIs(t, err, ErrForeignOrganization)
	assert.Empty(t, client.created)
}

// A refused key or an unreachable Clerk is not "no such organization". Reading
// it as one sends the run into a create whose only possible outcome is a
// conflict against an organization it cannot see.
func TestEnsureAnchoredOrganizationDoesNotCreateOnALookupFailure(t *testing.T) {
	client := &lookupFailingClient{err: clerkAPIError(http.StatusUnauthorized, "authentication_invalid")}

	_, err := ensureAnchoredOrganization(t.Context(), client, "Acme", testInstanceID, false)

	require.Error(t, err)
	assert.Contains(t, err.Error(), "look up clerk organization by anchor slug")
	assert.Zero(t, client.creates)
}

// The race: two redeliveries of the same INSTANCE_CREATED, both finding
// nothing, one of them creating. The loser re-reads and verifies rather than
// failing, because the winner's organization is its answer too.
func TestEnsureAnchoredOrganizationRecoversFromASlugConflict(t *testing.T) {
	winner := stampedOrganization(t, testClerkOrgID, testInstanceID, "Acme", false)
	client := &fakeAnchorClient{
		createErr:            clerkAPIError(http.StatusUnprocessableEntity, slugConflictCode),
		appearsOnCreateError: winner,
	}

	org, err := ensureAnchoredOrganization(t.Context(), client, "Acme", testInstanceID, false)

	require.NoError(t, err)
	assert.Equal(t, testClerkOrgID, org.ID)
	assert.Equal(t, 2, client.gets, "one lookup before the create, one after the conflict")
	assert.Len(t, client.created, 1)
}

// A conflict that hands back somebody else's organization is still somebody
// else's organization: the recovery path verifies the stamp on exactly the
// same terms as the ordinary lookup.
func TestEnsureAnchoredOrganizationRefusesAForeignOrganizationAfterAConflict(t *testing.T) {
	squatter := &clerk.Organization{ID: "org_squatter", Slug: testInstanceID}
	client := &fakeAnchorClient{
		createErr:            clerkAPIError(http.StatusUnprocessableEntity, slugConflictCode),
		appearsOnCreateError: squatter,
	}

	_, err := ensureAnchoredOrganization(t.Context(), client, "Acme", testInstanceID, false)

	require.ErrorIs(t, err, ErrForeignOrganization)
}

// Conflict detection reads Clerk's error CODE through errors.As. It used to be
// a strings.Contains on the error text, which matched anything that happened
// to contain those bytes -- a customer's own organization name included -- and
// would have sent an unrelated failure down the recovery path.
func TestEnsureAnchoredOrganizationTreatsAnUntypedErrorAsAPlainFailure(t *testing.T) {
	client := &fakeAnchorClient{
		createErr:            errors.New(`upstream said something about form_identifier_exists`),
		appearsOnCreateError: stampedOrganization(t, testClerkOrgID, testInstanceID, "Acme", false),
	}

	_, err := ensureAnchoredOrganization(t.Context(), client, "Acme", testInstanceID, false)

	require.Error(t, err)
	assert.NotErrorIs(t, err, ErrForeignOrganization)
	assert.Contains(t, err.Error(), "create clerk organization")
	assert.Equal(t, 1, client.gets, "an untyped create failure must not send the run into the recovery re-read")
}

func TestIsSlugConflictReadsTheTypedCode(t *testing.T) {
	assert.True(t, isSlugConflict(clerkAPIError(http.StatusUnprocessableEntity, slugConflictCode)))
	assert.True(t, isSlugConflict(fmt.Errorf("wrapped: %w", clerkAPIError(http.StatusUnprocessableEntity, slugConflictCode))))
	assert.False(t, isSlugConflict(clerkAPIError(http.StatusUnprocessableEntity, "form_param_nil")))
	assert.False(t, isSlugConflict(errors.New("form_identifier_exists")))
	assert.False(t, isSlugConflict(nil))
}

func TestIsNotFoundReadsTheStatusOrTheCode(t *testing.T) {
	assert.True(t, isNotFound(clerkAPIError(http.StatusNotFound, notFoundCode)))
	// A 404 whose body carried no code still has to read as not-found: the
	// status is what survives every decoding path.
	assert.True(t, isNotFound(clerkAPIError(http.StatusNotFound)))
	// And a code without the status, for the same reason in reverse.
	assert.True(t, isNotFound(clerkAPIError(http.StatusUnprocessableEntity, notFoundCode)))
	assert.False(t, isNotFound(clerkAPIError(http.StatusForbidden, "authorization_invalid")))
	assert.False(t, isNotFound(errors.New("not found")))
}

// An instance with no id has no anchor and no stamp, so there is nothing to
// key an organization on -- and the check happens before any external call,
// so a malformed payload never reaches Clerk.
func TestEnsureOrganizationRefusesAnInstanceWithoutAnID(t *testing.T) {
	service := &clerkService{}

	for _, id := range []string{"", "   "} {
		_, err := service.ensureOrganization(t.Context(), "Acme", instance{ID: id, DeploymentZoneSlug: "kaiten"}, testZone())

		require.Error(t, err)
		assert.Contains(t, err.Error(), "no id")
	}
}

// lookupFailingClient answers every Get with the same failure and records
// whether anything went on to write.
type lookupFailingClient struct {
	err     error
	creates int
}

// Delete satisfies orgClient; these tests never exercise removal.
func (c *lookupFailingClient) Delete(_ context.Context, _ string) (*clerk.DeletedResource, error) {
	return &clerk.DeletedResource{}, nil
}

func (c *lookupFailingClient) Get(context.Context, string) (*clerk.Organization, error) {
	return nil, c.err
}

func (c *lookupFailingClient) Create(context.Context, *clerkorganizations.CreateParams) (*clerk.Organization, error) {
	c.creates++

	return nil, errors.New("unexpected Create after a failed lookup")
}

func (c *lookupFailingClient) Update(context.Context, string, *clerkorganizations.UpdateParams) (*clerk.Organization, error) {
	return nil, errors.New("unexpected Update")
}

func (c *lookupFailingClient) UpdateMetadata(context.Context, string, *clerkorganizations.UpdateMetadataParams) (*clerk.Organization, error) {
	return nil, errors.New("unexpected UpdateMetadata")
}

func (c *lookupFailingClient) List(context.Context, *clerkorganizations.ListParams) (*clerk.OrganizationList, error) {
	return nil, errors.New("unexpected List")
}

// fakeInvitationClient records every invitation and can answer with any Clerk
// error a test needs.
type fakeInvitationClient struct {
	err error

	invited []*clerkorganizationinvitation.CreateParams
}

func (c *fakeInvitationClient) Create(_ context.Context, params *clerkorganizationinvitation.CreateParams) (*clerk.OrganizationInvitation, error) {
	c.invited = append(c.invited, params)
	if c.err != nil {
		return nil, c.err
	}

	return &clerk.OrganizationInvitation{ID: "orginv_1"}, nil
}

func TestInviteOwnerInvitesAsAdmin(t *testing.T) {
	client := &fakeInvitationClient{}

	require.NoError(t, inviteOwner(t.Context(), client, testClerkOrgID, "owner@acme.test"))
	require.Len(t, client.invited, 1)
	assert.Equal(t, testClerkOrgID, client.invited[0].OrganizationID)
	assert.Equal(t, "owner@acme.test", *client.invited[0].EmailAddress)
	assert.Equal(t, "org:admin", *client.invited[0].Role)
}

// The duplicate cases stay swallowed. They are what a redelivery of a
// successful onboarding looks like, so failing them would turn a converged
// sequence into a webhook that can never succeed twice.
func TestInviteOwnerSwallowsTheDuplicateCases(t *testing.T) {
	for _, code := range []string{
		"already_a_member_in_organization",
		"already_invited_to_organization",
		"duplicate_record",
	} {
		t.Run(code, func(t *testing.T) {
			client := &fakeInvitationClient{err: clerkAPIError(http.StatusUnprocessableEntity, code)}

			assert.NoError(t, inviteOwner(t.Context(), client, testClerkOrgID, "owner@acme.test"))
		})
	}
}

// Everything else now FAILS the webhook. It used to be logged and dropped,
// which was survivable while the invitation was the last thing a successful
// run did and is not now: an owner who never receives an invitation is a
// customer who cannot reach the tenant that was provisioned for them.
func TestInviteOwnerFailsOnAnythingElse(t *testing.T) {
	client := &fakeInvitationClient{err: clerkAPIError(http.StatusInternalServerError, "internal_error")}

	err := inviteOwner(t.Context(), client, testClerkOrgID, "owner@acme.test")

	require.Error(t, err)
	assert.Contains(t, err.Error(), "invite owner")
}

// No owner in the payload is not a failure, and the check happens before the
// application key is even resolved -- so an instance with no owner never
// touches Clerk.
func TestEnsureOwnerAdminSkipsAnInstanceWithNoOwner(t *testing.T) {
	service := &clerkService{}

	for _, metadata := range []map[string]any{nil, {"owner": ""}, {"owner": "   "}, {"owner": 42}} {
		require.NoError(t, service.ensureOwnerAdmin(t.Context(), instance{ID: testInstanceID, Metadata: metadata}, testClerkOrgID, testZone()))
	}
}

// ---------------------------------------------------------------------------
// owner: an administrator who is a MEMBER when they have an account
// ---------------------------------------------------------------------------

// stubUserClient is Clerk's per-application user directory. byEmail holds the
// addresses that already have an account; anything else resolves to nobody,
// which is the invitation-fallback path.
type stubUserClient struct {
	byEmail map[string][]string // email -> user ids (a slice, so the ambiguous case is expressible)
	err     error

	gotParams []*clerkuser.ListParams
}

func (c *stubUserClient) List(_ context.Context, params *clerkuser.ListParams) (*clerk.UserList, error) {
	c.gotParams = append(c.gotParams, params)
	if c.err != nil {
		return nil, c.err
	}

	users := make([]*clerk.User, 0, 1)
	for _, email := range params.EmailAddresses {
		for _, id := range c.byEmail[email] {
			users = append(users, &clerk.User{ID: id})
		}
	}

	return &clerk.UserList{Users: users, TotalCount: int64(len(users))}, nil
}

// stubMembershipClient records every membership and can answer with any Clerk
// error a test needs.
type stubMembershipClient struct {
	err error

	added []*clerkorganizationmembership.CreateParams
}

func (c *stubMembershipClient) Create(
	_ context.Context, params *clerkorganizationmembership.CreateParams,
) (*clerk.OrganizationMembership, error) {
	c.added = append(c.added, params)
	if c.err != nil {
		return nil, c.err
	}

	return &clerk.OrganizationMembership{ID: "orgmem_1"}, nil
}

func TestEnsureOwnerAdminPromotesAnExistingUserToAdmin(t *testing.T) {
	users := &stubUserClient{byEmail: map[string][]string{"owner@acme.test": {"user_42"}}}
	memberships := &stubMembershipClient{}
	invitations := &fakeInvitationClient{}

	require.NoError(t, ensureOwnerAdmin(t.Context(), users, memberships, invitations, testClerkOrgID, "owner@acme.test"))

	// A membership, addressed by user id, at org:admin.
	require.Len(t, memberships.added, 1)
	assert.Equal(t, testClerkOrgID, memberships.added[0].OrganizationID)
	assert.Equal(t, "user_42", *memberships.added[0].UserID)
	assert.Equal(t, "org:admin", *memberships.added[0].Role)

	// And emphatically NOT an invitation: the whole point of this key is that
	// the admin does not have to accept anything.
	assert.Empty(t, invitations.invited, "an owner who already has an account must be made a member outright, never invited")
}

// The lookup has to be Clerk's exact-match filter. EmailAddressQuery is a
// substring search sitting right next to it in the same params struct, and
// picking it would mean "owner@acme.test" could resolve to
// "not-owner@acme.test.attacker.example" -- while deciding who administers a
// customer's tenant.
func TestEnsureOwnerAdminResolvesTheUserByExactEmailNotBySubstring(t *testing.T) {
	users := &stubUserClient{byEmail: map[string][]string{"owner@acme.test": {"user_42"}}}

	require.NoError(t, ensureOwnerAdmin(t.Context(), users, &stubMembershipClient{}, &fakeInvitationClient{},
		testClerkOrgID, "owner@acme.test"))

	require.Len(t, users.gotParams, 1)
	assert.Equal(t, []string{"owner@acme.test"}, users.gotParams[0].EmailAddresses)
	assert.Nil(t, users.gotParams[0].EmailAddressQuery, "the fuzzy query must not be used to decide who administers a tenant")
}

// An owner with no account yet is the case the owner key always handled, so
// "no such user" is a fallback rather than a failure: the same org:admin
// invitation onboarding has always sent.
func TestEnsureOwnerAdminInvitesWhenTheUserDoesNotExistYet(t *testing.T) {
	users := &stubUserClient{}
	memberships := &stubMembershipClient{}
	invitations := &fakeInvitationClient{}

	require.NoError(t, ensureOwnerAdmin(t.Context(), users, memberships, invitations, testClerkOrgID, "newcomer@acme.test"))

	assert.Empty(t, memberships.added, "there is no user id to make a member of anything")
	require.Len(t, invitations.invited, 1)
	assert.Equal(t, "newcomer@acme.test", *invitations.invited[0].EmailAddress)
	assert.Equal(t, "org:admin", *invitations.invited[0].Role)
}

// Redelivery convergence: Svix retries the whole sequence, so the second run
// must not turn "already an admin" into a 5xx that retries forever.
func TestEnsureOwnerAdminTreatsAnExistingMembershipAsSuccess(t *testing.T) {
	for _, code := range []string{
		"already_a_member_in_organization",
		"already_invited_to_organization",
		"duplicate_record",
	} {
		t.Run(code, func(t *testing.T) {
			users := &stubUserClient{byEmail: map[string][]string{"owner@acme.test": {"user_42"}}}
			memberships := &stubMembershipClient{err: clerkAPIError(http.StatusUnprocessableEntity, code)}

			assert.NoError(t, ensureOwnerAdmin(t.Context(), users, memberships, &fakeInvitationClient{},
				testClerkOrgID, "owner@acme.test"))
		})
	}
}

func TestEnsureOwnerAdminFailsOnAnyOtherMembershipError(t *testing.T) {
	users := &stubUserClient{byEmail: map[string][]string{"owner@acme.test": {"user_42"}}}
	memberships := &stubMembershipClient{err: clerkAPIError(http.StatusInternalServerError, "internal_error")}

	err := ensureOwnerAdmin(t.Context(), users, memberships, &fakeInvitationClient{}, testClerkOrgID, "owner@acme.test")

	require.Error(t, err)
	assert.Contains(t, err.Error(), "add owner")
}

// A failed lookup is not "no such user". Treating it as one would silently
// downgrade every grant to an invitation for as long as Clerk was unwell,
// which is exactly the kind of quiet degradation that is discovered months
// later by somebody who cannot log in.
func TestEnsureOwnerAdminFailsWhenTheLookupItselfFails(t *testing.T) {
	users := &stubUserClient{err: clerkAPIError(http.StatusInternalServerError, "internal_error")}
	invitations := &fakeInvitationClient{}

	err := ensureOwnerAdmin(t.Context(), users, &stubMembershipClient{}, invitations, testClerkOrgID, "owner@acme.test")

	require.Error(t, err)
	assert.Contains(t, err.Error(), "look up clerk user")
	assert.Empty(t, invitations.invited, "a lookup failure must not be mistaken for an absent user and quietly downgraded to an invitation")
}

// Clerk permits an address on one user per application, so two is a state
// this code does not model. Promoting an arbitrary one of them to administer
// a customer's tenant is the wrong kind of guess.
func TestEnsureOwnerAdminRefusesAnAmbiguousEmail(t *testing.T) {
	users := &stubUserClient{byEmail: map[string][]string{"owner@acme.test": {"user_42", "user_43"}}}
	memberships := &stubMembershipClient{}

	err := ensureOwnerAdmin(t.Context(), users, memberships, &fakeInvitationClient{}, testClerkOrgID, "owner@acme.test")

	require.Error(t, err)
	assert.Contains(t, err.Error(), "refusing to guess")
	assert.Empty(t, memberships.added)
}
