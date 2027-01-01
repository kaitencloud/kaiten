package onboarding

import (
	"net/http"
	"testing"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const ownerEmail, requesterEmail = "owner@acme.test", "colleague@acme.test"

func TestEnsureAccessOfADemoOrganizationSomebodyAskedFor(t *testing.T) {
	directory := map[string][]string{ownerEmail: {"user_owner"}, requesterEmail: {"user_colleague"}}
	for name, tc := range map[string]struct {
		owner, requester string
		inviteOnly       bool
		added, invited   []string
	}{
		"both":                             {ownerEmail, requesterEmail, false, []string{"user_colleague", "user_owner"}, nil},
		"an owner who is only invited":     {ownerEmail, requesterEmail, true, []string{"user_colleague"}, []string{ownerEmail}},
		"the owner, whose session said so": {ownerEmail, "Owner@acme.test", true, []string{"user_owner"}, nil},
		"no owner":                         {"", requesterEmail, false, []string{"user_colleague"}, nil},
		"no requester":                     {ownerEmail, "", false, []string{"user_owner"}, nil},
	} {
		t.Run(name, func(t *testing.T) {
			users := &stubUserClient{byEmail: map[string][]string{"Owner@acme.test": directory[ownerEmail]}}
			for email, ids := range directory {
				users.byEmail[email] = ids
			}
			memberships, invitations := &stubMembershipClient{}, &fakeInvitationClient{}

			require.NoError(t, ensureAccess(t.Context(), users, memberships, invitations, testClerkOrgID, tc.owner, tc.requester, tc.inviteOnly))

			var added, invited []string
			for _, membership := range memberships.added {
				added = append(added, *membership.UserID)
			}
			for _, invitation := range invitations.invited {
				invited = append(invited, *invitation.EmailAddress)
			}
			assert.Equal(t, tc.added, added)
			assert.Equal(t, tc.invited, invited)
		})
	}
}

// A redelivery runs the step again for both.
func TestEnsureAccessConvergesOnReplay(t *testing.T) {
	users := &stubUserClient{byEmail: map[string][]string{ownerEmail: {"user_owner"}, requesterEmail: {"user_colleague"}}}
	memberships := &stubMembershipClient{err: clerkAPIError(http.StatusUnprocessableEntity, "already_a_member_in_organization")}
	require.NoError(t, ensureAccess(t.Context(), users, memberships, &fakeInvitationClient{}, testClerkOrgID, ownerEmail, requesterEmail, false))
}

func TestEnsureAccessOfOneDoesNotWaitForTheOther(t *testing.T) {
	users := &stubUserClient{byEmail: map[string][]string{ownerEmail: {"user_owner"}, requesterEmail: {"user_1", "user_2"}}}
	memberships := &stubMembershipClient{}
	err := ensureAccess(t.Context(), users, memberships, &fakeInvitationClient{}, testClerkOrgID, ownerEmail, requesterEmail, false)
	require.ErrorContains(t, err, "refusing to guess")
	require.Len(t, memberships.added, 1)
	assert.Equal(t, "user_owner", *memberships.added[0].UserID)
}

func TestDemoMetadata(t *testing.T) {
	from := sdk.Instance{Id: new("instance-1"), Metadata: &map[string]any{
		"owner": ownerEmail, "ownerInviteOnly": true, "checkoutSession": "session", "planBilling": true, "betaAccess": []any{"x"},
	}}
	metadata := DemoMetadata(from, requesterEmail)
	assert.Equal(t, map[string]any{
		"demo": true, "owner": ownerEmail, "ownerInviteOnly": true, "demoRequestedBy": requesterEmail, "demoActivatedFrom": "instance-1",
	}, metadata, "the checkout sweep removes what carries a checkoutSession: it is not this organization's")

	demo := sdk.Instance{Metadata: &metadata}
	assert.True(t, IsDemo(demo))
	assert.True(t, IsActivatedDemo(demo))
	byHand := sdk.Instance{Metadata: &map[string]any{"demo": true}}
	assert.True(t, IsDemo(byHand))
	assert.False(t, IsActivatedDemo(byHand))
	assert.False(t, IsDemo(from))
	assert.False(t, IsDemo(sdk.Instance{}))
}

func TestDemoOrganizationName(t *testing.T) {
	assert.Equal(t, "Acme Demo", DemoOrganizationName("Acme"))
	assert.Equal(t, "Acme demo ", DemoOrganizationName("Acme demo "))
}
