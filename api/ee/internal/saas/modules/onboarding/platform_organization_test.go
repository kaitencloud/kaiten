package onboarding

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"

	"github.com/clerk/clerk-sdk-go/v2"
	clerkorganizations "github.com/clerk/clerk-sdk-go/v2/organization"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeOrgClient is the first fake of orgClient. It serves List from a fixed
// slice, honouring Limit and Offset the way Clerk does, and records every
// write so a test can assert that adoption wrote nothing.
type fakeOrgClient struct {
	organizations []*clerk.Organization
	listErr       error
	getErr        error

	listOffsets     []int64
	created         []*clerkorganizations.CreateParams
	gotGetIDOrSlug  string
	metadataUpdates map[string]*clerkorganizations.UpdateMetadataParams
}

// Delete satisfies orgClient; these tests never exercise removal.
func (c *fakeOrgClient) Delete(_ context.Context, _ string) (*clerk.DeletedResource, error) {
	return &clerk.DeletedResource{}, nil
}

func (c *fakeOrgClient) List(_ context.Context, params *clerkorganizations.ListParams) (*clerk.OrganizationList, error) {
	if c.listErr != nil {
		return nil, c.listErr
	}

	limit, offset := int64(len(c.organizations)), int64(0)
	if params.Limit != nil {
		limit = *params.Limit
	}
	if params.Offset != nil {
		offset = *params.Offset
	}
	c.listOffsets = append(c.listOffsets, offset)

	total := int64(len(c.organizations))
	if offset >= total {
		return &clerk.OrganizationList{Organizations: nil, TotalCount: total}, nil
	}

	end := min(offset+limit, total)

	return &clerk.OrganizationList{Organizations: c.organizations[offset:end], TotalCount: total}, nil
}

func (c *fakeOrgClient) Create(_ context.Context, params *clerkorganizations.CreateParams) (*clerk.Organization, error) {
	c.created = append(c.created, params)

	org := &clerk.Organization{ID: fmt.Sprintf("org_created_%d", len(c.created))}
	if params.Name != nil {
		org.Name = *params.Name
	}
	if params.PublicMetadata != nil {
		org.PublicMetadata = *params.PublicMetadata
	}

	return org, nil
}

func (c *fakeOrgClient) Get(_ context.Context, idOrSlug string) (*clerk.Organization, error) {
	if c.getErr != nil {
		return nil, c.getErr
	}
	c.gotGetIDOrSlug = idOrSlug

	for _, org := range c.organizations {
		if org.ID == idOrSlug || org.Slug == idOrSlug {
			return org, nil
		}
	}

	return nil, fmt.Errorf("no clerk organization %q", idOrSlug)
}

func (c *fakeOrgClient) Update(_ context.Context, id string, _ *clerkorganizations.UpdateParams) (*clerk.Organization, error) {
	return nil, fmt.Errorf("unexpected Update of %q", id)
}

func (c *fakeOrgClient) UpdateMetadata(_ context.Context, id string, params *clerkorganizations.UpdateMetadataParams) (*clerk.Organization, error) {
	if c.metadataUpdates == nil {
		c.metadataUpdates = map[string]*clerkorganizations.UpdateMetadataParams{}
	}
	c.metadataUpdates[id] = params

	updated := &clerk.Organization{ID: id}
	if params.PublicMetadata != nil {
		updated.PublicMetadata = *params.PublicMetadata
	}

	return updated, nil
}

func markedOrganization(t *testing.T, id string) *clerk.Organization {
	t.Helper()

	return organizationWithMetadata(t, id, map[string]any{PlatformOrganizationMarker: true})
}

func organizationWithMetadata(t *testing.T, id string, metadata map[string]any) *clerk.Organization {
	t.Helper()

	raw, err := json.Marshal(metadata)
	require.NoError(t, err)

	return &clerk.Organization{ID: id, PublicMetadata: raw}
}

// A genuinely empty application is the only case where creating is not a guess.
func TestEnsurePlatformOrganizationCreatesInAnEmptyApplication(t *testing.T) {
	client := &fakeOrgClient{}

	org, err := ensurePlatformOrganization(t.Context(), client, "")

	require.NoError(t, err)
	require.Len(t, client.created, 1)
	assert.Equal(t, PlatformOrganizationName, *client.created[0].Name)
	assert.JSONEq(t, `{"kaiten_platform_org":true}`, string(*client.created[0].PublicMetadata))
	assert.Equal(t, PlatformOrganizationName, org.Name)
	assert.Empty(t, client.metadataUpdates)
}

// The case this guard exists for, and the one that used to create silently.
// An application holding organizations with no marker and no hint is either a
// deployment whose platform organization predates the marker or a tenant
// application this bootstrap should not touch. Creating answers neither, and
// the damage is invisible: the run succeeds, every later run adopts the
// invented organization, and the real one has no configuration at all.
func TestEnsurePlatformOrganizationRefusesToInventOneAlongsideExisting(t *testing.T) {
	client := &fakeOrgClient{organizations: []*clerk.Organization{{ID: "org_customer"}}}

	org, err := ensurePlatformOrganization(t.Context(), client, "")

	require.ErrorIs(t, err, ErrUnmarkedExistingOrganizations)
	assert.Nil(t, org)
	assert.Empty(t, client.created, "must not create an organization it was not asked for")
	assert.Empty(t, client.metadataUpdates)
}

func TestEnsurePlatformOrganizationAdoptsTheHintAndStampsIt(t *testing.T) {
	client := &fakeOrgClient{organizations: []*clerk.Organization{{ID: "org_existing", Name: "Kaiten"}}}

	org, err := ensurePlatformOrganization(t.Context(), client, "org_existing")

	require.NoError(t, err)
	assert.Equal(t, "org_existing", org.ID)
	assert.Equal(t, "org_existing", client.gotGetIDOrSlug)
	assert.Empty(t, client.created)

	stamp := client.metadataUpdates["org_existing"]
	require.NotNil(t, stamp)
	assert.JSONEq(t, `{"kaiten_platform_org":true}`, string(*stamp.PublicMetadata))
	// Merged rather than replaced, and private metadata untouched: the hinted
	// organization is a live tenant carrying metadata this package does not own.
	assert.Nil(t, stamp.PrivateMetadata)
}

func TestEnsurePlatformOrganizationAdoptsTheMarkedOneWithoutWriting(t *testing.T) {
	client := &fakeOrgClient{organizations: []*clerk.Organization{
		{ID: "org_customer"},
		markedOrganization(t, "org_platform"),
	}}

	// The hint is ignored once something is marked, which is what makes it
	// safe to leave set in the deployment forever.
	org, err := ensurePlatformOrganization(t.Context(), client, "org_customer")

	require.NoError(t, err)
	assert.Equal(t, "org_platform", org.ID)
	assert.Empty(t, client.created)
	assert.Empty(t, client.metadataUpdates)
	assert.Empty(t, client.gotGetIDOrSlug)
}

func TestEnsurePlatformOrganizationRefusesTwoMarkedOrganizations(t *testing.T) {
	client := &fakeOrgClient{organizations: []*clerk.Organization{
		markedOrganization(t, "org_first"),
		markedOrganization(t, "org_second"),
	}}

	_, err := ensurePlatformOrganization(t.Context(), client, "")

	require.ErrorIs(t, err, ErrAmbiguousPlatformOrganization)
	// Both ids, because the operator has to unmark one and cannot be told which.
	assert.Contains(t, err.Error(), "org_first")
	assert.Contains(t, err.Error(), "org_second")
	assert.Empty(t, client.created)
}

func TestEnsurePlatformOrganizationScansPastTheFirstPage(t *testing.T) {
	organizations := make([]*clerk.Organization, 0, platformOrganizationPageSize*2+10)
	for i := range cap(organizations) {
		organizations = append(organizations, &clerk.Organization{ID: fmt.Sprintf("org_%d", i)})
	}
	// Past the first page, so a scan that stops at one Limit misses it and
	// creates a second platform organization instead of adopting this one.
	organizations[platformOrganizationPageSize+5] = markedOrganization(t, "org_platform")

	client := &fakeOrgClient{organizations: organizations}

	org, err := ensurePlatformOrganization(t.Context(), client, "")

	require.NoError(t, err)
	assert.Equal(t, "org_platform", org.ID)
	assert.Equal(t, []int64{0, 100, 200}, client.listOffsets)
	assert.Empty(t, client.created)
}

func TestEnsurePlatformOrganizationSkipsUnreadableMetadata(t *testing.T) {
	client := &fakeOrgClient{organizations: []*clerk.Organization{
		{ID: "org_broken", PublicMetadata: json.RawMessage(`not json`)},
		organizationWithMetadata(t, "org_not_a_bool", map[string]any{PlatformOrganizationMarker: "true"}),
		markedOrganization(t, "org_platform"),
	}}

	org, err := ensurePlatformOrganization(t.Context(), client, "")

	require.NoError(t, err)
	assert.Equal(t, "org_platform", org.ID)
}

func TestEnsurePlatformOrganizationPropagatesAListFailure(t *testing.T) {
	listErr := errors.New("clerk is down")
	client := &fakeOrgClient{listErr: listErr}

	_, err := ensurePlatformOrganization(t.Context(), client, "")

	require.ErrorIs(t, err, listErr)
	assert.Empty(t, client.created)
}

func TestEnsurePlatformOrganizationRejectsAnEmptySecretKey(t *testing.T) {
	_, err := EnsurePlatformOrganization(t.Context(), "   ", "")

	require.Error(t, err)
	assert.Contains(t, err.Error(), "empty")
}
