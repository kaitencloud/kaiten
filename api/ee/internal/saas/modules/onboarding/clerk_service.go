package onboarding

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"strings"

	"github.com/clerk/clerk-sdk-go/v2"
	clerkorganizations "github.com/clerk/clerk-sdk-go/v2/organization"
	clerkorganizationinvitation "github.com/clerk/clerk-sdk-go/v2/organizationinvitation"
	clerkorganizationmembership "github.com/clerk/clerk-sdk-go/v2/organizationmembership"
	clerkuser "github.com/clerk/clerk-sdk-go/v2/user"
	sdk "github.com/kaitencloud/sdk-go"
)

const (
	// InstanceStampKey is the private-metadata key naming the KbK instance an
	// organization was provisioned for.
	//
	// It is a proof of ownership, not an identifier anything resolves by. The
	// organization is looked up by its anchor slug (see EnsureOrganization),
	// and a slug is a claimable name: if the Clerk application allowed
	// self-serve organization creation, a stranger could take the anchor
	// before onboarding did. Private metadata is writable only with an
	// application's backend key, which nothing that serves a request holds
	// except this module, so an organization carrying this stamp with this
	// value is an organization this module created. That is what makes a Svix
	// redelivery safe to converge onto what it finds, and what stops it
	// adopting somebody else's tenant.
	InstanceStampKey = "kaiten_instance_id"

	// demoStampKey marks the organization of a customer's throwaway sandbox
	// beside their real one. Read by nothing in this repo -- the demo-sandbox
	// gate reads the INSTANCE's metadata, not the organization's -- and kept
	// because it is what makes a sandbox organization recognisable in the
	// Clerk dashboard.
	demoStampKey = "demo"

	// ownerMetadataKey is the instance-metadata key naming the email address
	// that comes out of onboarding holding org:admin on the new organization.
	ownerMetadataKey = "owner"

	// orgAdminRole is Clerk's built-in administrator role key. Both ways of
	// granting it -- a membership and an invitation -- grant exactly this.
	orgAdminRole = "org:admin"

	// slugConflictCode is Clerk's error code for "another resource already
	// answers to this identifier" -- here, the anchor slug.
	slugConflictCode = "form_identifier_exists"

	// notFoundCode accompanies Clerk's 404s. Checked alongside the status
	// code because only one of the two is guaranteed to survive the SDK's
	// error decoding.
	notFoundCode = "resource_not_found"
)

// ErrForeignOrganization is returned when the organization answering to an
// instance's anchor slug carries no ownership stamp, or one naming a different
// instance. It is a hard failure on purpose: adopting it would hand a
// stranger's tenant a customer's instance, and nothing downstream could tell
// that it had happened.
var ErrForeignOrganization = errors.New("clerk organization under this instance's anchor slug is not this module's own")

// orgClient is the subset of the Clerk organization client this package
// uses. List is here for EnsurePlatformOrganization's discovery scan, and
// UpdateMetadata rather than Update's metadata fields because those are
// deprecated and replace rather than merge -- stamping one key onto an
// organization must not drop whatever else its metadata carries.
type orgClient interface {
	Create(ctx context.Context, params *clerkorganizations.CreateParams) (*clerk.Organization, error)
	Get(ctx context.Context, idOrSlug string) (*clerk.Organization, error)
	List(ctx context.Context, params *clerkorganizations.ListParams) (*clerk.OrganizationList, error)
	Update(ctx context.Context, id string, params *clerkorganizations.UpdateParams) (*clerk.Organization, error)
	Delete(ctx context.Context, id string) (*clerk.DeletedResource, error)
	UpdateMetadata(ctx context.Context, id string, params *clerkorganizations.UpdateMetadataParams) (*clerk.Organization, error)
}

// invitationClient is a subset of the Clerk organization invitation client.
type invitationClient interface {
	Create(ctx context.Context, params *clerkorganizationinvitation.CreateParams) (*clerk.OrganizationInvitation, error)
}

// userClient is the subset of the Clerk user client used to turn the owner's
// email into the user id a membership needs. List with the exact EmailAddresses
// filter, never the substring EmailAddressQuery beside it: this decides who
// administers a tenant, and "an address containing the one I was given" is not
// the owner.
type userClient interface {
	List(ctx context.Context, params *clerkuser.ListParams) (*clerk.UserList, error)
}

// membershipClient is the subset of the Clerk organization membership client
// used to make an owner who already has an account an administrator outright.
type membershipClient interface {
	Create(ctx context.Context, params *clerkorganizationmembership.CreateParams) (*clerk.OrganizationMembership, error)
}

// clerkService handles Clerk organization management, creating each
// instance's organization in the Clerk application that fronts its fleet.
// Ported from kaiten's onboarding/internal/services.ZoneClerkService, which
// keyed on the zone directly -- zones and Clerk applications are not one to
// one, so the zone now selects an application (see clerkRouter) rather than
// naming a key file itself.
type clerkService struct {
	router clerkRouter
}

func newClerkService(keyDir string) *clerkService {
	return &clerkService{router: newClerkRouter(keyDir)}
}

// ensureOrganization returns the Clerk organization for inst, in the
// application its deployment zone maps to: created on the first delivery of
// INSTANCE_CREATED, converged on every redelivery of it.
//
// # The instance id is the anchor, not the identity
//
// Identity stays Clerk's own immutable organization id — every application's
// JWT template emits it as kaiten_external_org_id, and everything saas-api
// resolves about a caller derives from that one claim. The instance id plays a
// narrower part: it is the only name the caller already holds BEFORE the
// organization exists, so it is the only thing a redelivery can look the
// organization up by. It goes in the slug, the one field Clerk lets a caller
// both choose and Get by, and it is never read as an identity.
//
// The order is get-then-create rather than create-then-recover, because the
// first delivery is the exception and every other one is a lookup. A create
// that loses a race with a concurrent redelivery falls back to the same
// lookup, so both paths end at the same verification.
//
// # Nothing is adopted unverified
//
// An organization found under the anchor must carry InstanceStampKey ==
// inst.ID in its private metadata. A missing or different stamp fails the
// webhook naming both values; see ErrForeignOrganization.
//
// Private metadata carries {demo, kaiten_instance_id}. There is no public
// metadata — kaiten_org_id lost its last reader in #205.
func (s *clerkService) ensureOrganization(
	ctx context.Context, orgName string, inst instance, zone sdk.DeploymentZone,
) (*clerk.Organization, error) {
	instanceID := strings.TrimSpace(inst.ID)
	if instanceID == "" {
		return nil, errors.New("instance carries no id: the anchor slug and the ownership stamp are both that id, so there is nothing to key an organization on")
	}

	cfg, application, err := s.applicationConfig(zone)
	if err != nil {
		return nil, err
	}

	slog.InfoContext(ctx, "ensuring Clerk organization",
		"orgName", orgName, "instanceId", instanceID,
		"zoneSlug", inst.DeploymentZoneSlug, "clerkApplication", application)

	return ensureAnchoredOrganization(ctx, clerkorganizations.NewClient(cfg), orgName, instanceID, isSandbox(inst))
}

// ensureOwnerAdmin makes the instance's owner an administrator of its
// organization, if the instance names one. Absent or blank owner metadata is a
// no-op: an instance whose operator supplied no email is not a failure.
//
// # Member when possible, invitation when not
//
// An owner who already has an account in the fleet's Clerk application is
// added as an org:admin MEMBER, so the tenant has a working administrator the
// moment onboarding returns rather than whenever somebody reads their mail. An
// owner without one is sent an org:admin INVITATION, because a membership needs
// a user id and an address that has never signed up has none. Both end at
// org:admin; the difference is only whether anyone has to click a link first.
//
// That fallback is what keeps the key safe to set for somebody who has not
// signed up yet. It also means an owner WITH an account receives no invitation
// email -- the organization simply appears for them.
//
// # Called last, and failing loudly
//
// Last in the onboarding sequence (see Handler.HandleWebhook), and its failure
// fails the webhook. Admin access is a door: opened before the instance carries
// its metering slug, it lets the owner into a tenant whose every metered write
// fails closed. That argument is stronger for a membership than it ever was for
// an invitation, which still has to be accepted. A 5xx costs a Svix redelivery
// of a sequence that converges; a swallowed failure costs a customer with no
// access and nobody who knows.
//
// Already-a-member and already-invited read as success, which is what makes a
// redelivery converge rather than fail forever on the second attempt.
//
// A demo organization a customer asked for names a second address, the person
// who did (demoRequesterMetadataKey), who gets the same access: see ensureAccess.
func (s *clerkService) ensureOwnerAdmin(ctx context.Context, inst instance, orgID string, zone sdk.DeploymentZone) error {
	owner, requester := metadataEmail(inst, ownerMetadataKey), metadataEmail(inst, demoRequesterMetadataKey)
	if owner == "" && requester == "" {
		slog.InfoContext(ctx, "instance names no owner, nobody to make an administrator",
			"instanceId", inst.ID, "clerkOrgId", orgID)

		return nil
	}

	cfg, _, err := s.applicationConfig(zone)
	if err != nil {
		return err
	}

	return ensureAccess(ctx,
		clerkuser.NewClient(cfg),
		clerkorganizationmembership.NewClient(cfg),
		clerkorganizationinvitation.NewClient(cfg),
		orgID, owner, requester, ownerInviteOnly(inst))
}

func metadataEmail(inst instance, key string) string {
	email, _ := inst.Metadata[key].(string)

	return strings.TrimSpace(email)
}

// ensureAccess gives access to the two addresses an instance can name, either of
// which may be "". The person who asked for a demo organization was signed in
// with theirs, so they are never made to prove it by an invitation, even when
// they are an owner nobody had verified. One address that cannot be given access
// does not keep the other out; either fails the delivery, and a redelivery finds
// the one that worked already there.
func ensureAccess(
	ctx context.Context,
	users userClient,
	memberships membershipClient,
	invitations invitationClient,
	orgID, owner, requester string,
	ownerInviteOnly bool,
) error {
	var errs []error
	if requester != "" {
		errs = append(errs, ensureOwnerAdmin(ctx, users, memberships, invitations, orgID, requester))
	}
	if owner != "" && !strings.EqualFold(owner, requester) {
		errs = append(errs, ensureOwnerAccess(ctx, users, memberships, invitations, orgID, owner, ownerInviteOnly))
	}

	return errors.Join(errs...)
}

// ensureOwnerAccess gives the owner its way in. An owner nobody verified --
// the e-mail of an anonymous checkout -- is invited whether or not the address
// has an account, since accepting is what proves it (billing spec §18.2 rule
// 7, §20.7 rule 5); any other owner is made an administrator by
// ensureOwnerAdmin.
func ensureOwnerAccess(
	ctx context.Context,
	users userClient,
	memberships membershipClient,
	invitations invitationClient,
	orgID, email string,
	inviteOnly bool,
) error {
	if inviteOnly {
		slog.InfoContext(ctx, "inviting the owner of a checkout organization, whose address nothing has verified",
			"clerkOrgId", orgID, "owner", email)

		return inviteOwner(ctx, invitations, orgID, email)
	}

	return ensureOwnerAdmin(ctx, users, memberships, invitations, orgID, email)
}

// hasMembers tells whether anybody belongs to the organization. A checkout
// organization has none until its owner accepts the invitation, which is what
// activates it (§18.2 rule 7).
func (s *clerkService) hasMembers(ctx context.Context, orgID string, zone sdk.DeploymentZone) (bool, error) {
	cfg, _, err := s.applicationConfig(zone)
	if err != nil {
		return false, err
	}

	var params clerkorganizationmembership.ListParams
	params.OrganizationID = orgID
	params.Limit = clerk.Int64(1)
	list, err := clerkorganizationmembership.NewClient(cfg).List(ctx, &params)
	if err != nil {
		return false, fmt.Errorf("list the memberships of clerk organization %q: %w", orgID, err)
	}

	return list.TotalCount > 0, nil
}

// applicationConfig resolves the Clerk application fronting inst's fleet and
// builds a client config from that application's secret key. Resolved per
// call rather than captured once, because readClerkAppKey re-reads the key
// file every time on purpose (see its doc comment): a rotated key has to take
// effect without a restart, and a config built at startup would pin the old
// one for the life of the process.
func (s *clerkService) applicationConfig(zone sdk.DeploymentZone) (*clerk.ClientConfig, string, error) {
	application, err := s.router.clerkAppForZone(zone)
	if err != nil {
		return nil, "", err
	}

	secretKey, err := s.router.readClerkAppKey(application)
	if err != nil {
		return nil, "", err
	}

	cfg := &clerk.ClientConfig{}
	cfg.Key = clerk.String(secretKey)

	return cfg, application, nil
}

// ensureAnchoredOrganization is ensureOrganization's whole decision, over a
// client rather than an application key, so it is testable without Clerk.
func ensureAnchoredOrganization(
	ctx context.Context,
	client orgClient,
	orgName string,
	instanceID string,
	sandbox bool,
) (*clerk.Organization, error) {
	existing, err := client.Get(ctx, instanceID)
	switch {
	case err == nil:
		return convergeOrganization(ctx, client, existing, orgName, instanceID, sandbox)
	case !isNotFound(err):
		// A transport failure or a refused key is NOT "no such organization".
		// Reading it as one would send this run into a create whose only
		// possible outcome is a slug conflict against an organization it
		// cannot see.
		return nil, fmt.Errorf("look up clerk organization by anchor slug %q: %w", instanceID, err)
	}

	privateMeta, err := newInstancePrivateMetadata(instanceID, sandbox)
	if err != nil {
		return nil, err
	}

	org, createErr := client.Create(ctx, &clerkorganizations.CreateParams{
		APIParams:             clerk.APIParams{},
		Name:                  clerk.String(orgName),
		Slug:                  clerk.String(instanceID),
		CreatedBy:             nil,
		MaxAllowedMemberships: nil,
		RoleSetKey:            nil,
		PublicMetadata:        nil,
		PrivateMetadata:       &privateMeta,
	})
	switch {
	case createErr == nil:
		slog.InfoContext(ctx, "Clerk organization created",
			"clerkOrgId", org.ID, "clerkOrgSlug", org.Slug, "instanceId", instanceID)

		return org, nil
	case !isSlugConflict(createErr):
		return nil, fmt.Errorf("create clerk organization: %w", createErr)
	}

	// The anchor was free when this delivery looked and taken by the time it
	// wrote, which is a concurrent redelivery of the same INSTANCE_CREATED
	// getting there first. Both deliveries are the same call, so the winner's
	// organization is this one's answer too — once its stamp proves it is.
	slog.WarnContext(ctx, "anchor slug was taken between the lookup and the create, re-reading",
		"instanceId", instanceID, "error", createErr)

	raced, err := client.Get(ctx, instanceID)
	if err != nil {
		return nil, fmt.Errorf("re-read clerk organization under anchor slug %q after a slug conflict: %w: %w", instanceID, createErr, err)
	}

	return convergeOrganization(ctx, client, raced, orgName, instanceID, sandbox)
}

// convergeOrganization verifies that org really is instanceID's own, then
// brings its name and its sandbox marker up to date.
//
// Both writes are conditional on the value having actually changed. A
// redelivery is the common case, not the exception, and a write per
// redelivery for a value nobody changed is a call that can fail — and fail
// the webhook — for nothing.
func convergeOrganization(
	ctx context.Context,
	client orgClient,
	org *clerk.Organization,
	orgName string,
	instanceID string,
	sandbox bool,
) (*clerk.Organization, error) {
	if err := verifyInstanceStamp(org, instanceID); err != nil {
		return nil, err
	}

	converged := org

	if org.Name != orgName {
		// Not an exhaustive literal like every other params struct here:
		// UpdateParams' two metadata fields are deprecated, and naming them at
		// all -- even as the nil exhaustruct would ask for -- is an SA1019. A
		// zero value is also the truer shape for a PATCH, where the fields
		// left unset are exactly the ones this call leaves alone. Metadata is
		// written through UpdateMetadata below.
		var rename clerkorganizations.UpdateParams
		rename.Name = clerk.String(orgName)

		renamed, err := client.Update(ctx, org.ID, &rename)
		if err != nil {
			return nil, fmt.Errorf("rename clerk organization %q to %q: %w", org.ID, orgName, err)
		}
		converged = renamed
	}

	marked, err := readDemoStamp(org)
	if err != nil {
		return nil, err
	}
	if marked == sandbox {
		slog.InfoContext(ctx, "converged onto the instance's own Clerk organization",
			"clerkOrgId", converged.ID, "clerkOrgSlug", org.Slug, "instanceId", instanceID)

		return converged, nil
	}

	// Merged, not replaced: this organization carries at least the ownership
	// stamp, and may carry keys added by a later version of this module or by
	// hand. UpdateMetadata merges at the top level, which is why it is used
	// here rather than Update's deprecated metadata fields.
	demoOnly, err := json.Marshal(map[string]any{demoStampKey: sandbox})
	if err != nil {
		return nil, fmt.Errorf("marshal demo marker: %w", err)
	}
	rawDemoOnly := json.RawMessage(demoOnly)

	stamped, err := client.UpdateMetadata(ctx, org.ID, &clerkorganizations.UpdateMetadataParams{
		APIParams:       clerk.APIParams{},
		PublicMetadata:  nil,
		PrivateMetadata: &rawDemoOnly,
	})
	if err != nil {
		return nil, fmt.Errorf("update the demo marker on clerk organization %q: %w", org.ID, err)
	}

	slog.InfoContext(ctx, "converged onto the instance's own Clerk organization and updated its demo marker",
		"clerkOrgId", stamped.ID, "clerkOrgSlug", org.Slug, "instanceId", instanceID, "demo", sandbox)

	return stamped, nil
}

// verifyInstanceStamp is the never-adopt rule: an organization answering to
// the anchor slug is this instance's own only if its private metadata says so.
//
// Unreadable metadata fails the same way a wrong stamp does, unlike
// isPlatformOrganization's scan, which treats it as "unmarked" and moves on.
// The difference is what the two decisions do next: that scan goes on to
// create its own organization, while this one would hand an existing tenant a
// customer's instance.
func verifyInstanceStamp(org *clerk.Organization, instanceID string) error {
	metadata, err := decodePrivateMetadata(org)
	if err != nil {
		return fmt.Errorf("%w: organization %q (slug %q) carries unreadable private metadata: %w",
			ErrForeignOrganization, org.ID, org.Slug, err)
	}

	stamped, _ := metadata[InstanceStampKey].(string)
	if stamped == instanceID {
		return nil
	}

	return fmt.Errorf("%w: organization %q (slug %q) carries %s=%q, expected %q",
		ErrForeignOrganization, org.ID, org.Slug, InstanceStampKey, stamped, instanceID)
}

// readDemoStamp reports what the organization's private metadata currently
// says about the sandbox marker. Absent or non-boolean reads as false, the
// same direction isSandbox takes for the instance's own metadata.
func readDemoStamp(org *clerk.Organization) (bool, error) {
	metadata, err := decodePrivateMetadata(org)
	if err != nil {
		return false, fmt.Errorf("read the demo marker on clerk organization %q: %w", org.ID, err)
	}

	marked, _ := metadata[demoStampKey].(bool)

	return marked, nil
}

func decodePrivateMetadata(org *clerk.Organization) (map[string]any, error) {
	if len(org.PrivateMetadata) == 0 {
		return map[string]any{}, nil
	}

	var metadata map[string]any
	if err := json.Unmarshal(org.PrivateMetadata, &metadata); err != nil {
		return nil, err
	}

	return metadata, nil
}

func newInstancePrivateMetadata(instanceID string, sandbox bool) (json.RawMessage, error) {
	metadata, err := json.Marshal(map[string]any{
		demoStampKey:     sandbox,
		InstanceStampKey: instanceID,
	})
	if err != nil {
		return nil, fmt.Errorf("marshal private metadata: %w", err)
	}

	return json.RawMessage(metadata), nil
}

// ensureOwnerAdmin is clerkService.ensureOwnerAdmin's whole decision, over
// clients, so it is testable without Clerk.
//
//  1. Look the email up as a user of THIS application. Clerk scopes users per
//     application, so one person is a different user id in the app and demo
//     fleets; the clients here already carry the zone's own application key
//     (see applicationConfig).
//  2. Found: create the membership at org:admin.
//  3. Not found: invite, exactly as the owner key always did. A later
//     redelivery finds the user once they have signed up and adds them.
func ensureOwnerAdmin(
	ctx context.Context,
	users userClient,
	memberships membershipClient,
	invitations invitationClient,
	orgID, email string,
) error {
	userID, err := findUserIDByEmail(ctx, users, email)
	if err != nil {
		return err
	}

	if userID == "" {
		slog.InfoContext(ctx, "owner has no account in this Clerk application yet, inviting",
			"clerkOrgId", orgID, "owner", email)

		return inviteOwner(ctx, invitations, orgID, email)
	}

	_, err = memberships.Create(ctx, &clerkorganizationmembership.CreateParams{
		APIParams:      clerk.APIParams{},
		OrganizationID: orgID,
		UserID:         clerk.String(userID),
		Role:           clerk.String(orgAdminRole),
	})

	switch {
	case err == nil:
		slog.InfoContext(ctx, "owner added as organization admin",
			"clerkOrgId", orgID, "owner", email, "clerkUserId", userID)

		return nil
	case isAlreadyInvitedOrMember(err):
		// A redelivery, or an owner who accepted an invitation an earlier run
		// sent. The membership this call exists to guarantee is already there.
		//
		// The role is deliberately NOT re-asserted: an owner an administrator
		// has since demoted stays demoted. Onboarding makes sure a tenant starts
		// with an administrator; it does not keep overruling the people running
		// it on every redelivery.
		slog.InfoContext(ctx, "owner is already a member of the organization",
			"clerkOrgId", orgID, "owner", email, "clerkUserId", userID)

		return nil
	default:
		return fmt.Errorf("add owner %q (%s) to clerk organization %q as %s: %w",
			email, userID, orgID, orgAdminRole, err)
	}
}

// findUserIDByEmail resolves an email address to a Clerk user id within one
// application, or "" when nobody holds it.
//
// More than one hit is refused rather than resolved by taking the first. Clerk
// permits an address on one user per application, so two is a state this code
// does not understand, and choosing which one administers a customer's tenant
// is the wrong kind of guess.
func findUserIDByEmail(ctx context.Context, users userClient, email string) (string, error) {
	// A zero value with one field assigned, not a composite literal, for the
	// same reason ensureAnchoredOrganization's rename is: ListParams carries a
	// deprecated LastActiveAtSince, so the exhaustive literal exhaustruct_v5
	// asks for on a *Params struct would be an SA1019. Every field left unset
	// is a filter this lookup deliberately does not apply.
	var lookup clerkuser.ListParams
	lookup.EmailAddresses = []string{email}

	list, err := users.List(ctx, &lookup)
	if err != nil {
		// Not "no such user". Reading it as one would quietly downgrade every
		// owner to an invitation for as long as Clerk was unwell.
		return "", fmt.Errorf("look up clerk user by email %q: %w", email, err)
	}

	switch {
	case list == nil || len(list.Users) == 0:
		return "", nil
	case len(list.Users) > 1:
		return "", fmt.Errorf("email %q resolves to %d clerk users in this application; refusing to guess which one to make %s",
			email, len(list.Users), orgAdminRole)
	default:
		return list.Users[0].ID, nil
	}
}

// inviteOwner sends an org:admin invitation: ensureOwnerAdmin's fallback for an
// owner with no account yet. Over a client, so it is testable without Clerk.
func inviteOwner(ctx context.Context, client invitationClient, orgID, email string) error {
	_, err := client.Create(ctx, &clerkorganizationinvitation.CreateParams{
		APIParams:       clerk.APIParams{},
		OrganizationID:  orgID,
		EmailAddress:    clerk.String(email),
		Role:            clerk.String(orgAdminRole),
		RedirectURL:     nil,
		InviterUserID:   nil,
		PublicMetadata:  nil,
		PrivateMetadata: nil,
		ExpiresInDays:   nil,
	})
	switch {
	case err == nil:
		slog.InfoContext(ctx, "owner invited", "clerkOrgId", orgID, "owner", email)

		return nil
	case isAlreadyInvitedOrMember(err):
		// A redelivery, or an owner who has already accepted. Either way the
		// invitation this call exists to guarantee is already there, so
		// reporting success is what makes the retry converge.
		slog.InfoContext(ctx, "owner is already invited or already a member",
			"clerkOrgId", orgID, "owner", email)

		return nil
	default:
		return fmt.Errorf("invite owner %q to clerk organization %q: %w", email, orgID, err)
	}
}

func isAlreadyInvitedOrMember(err error) bool {
	return hasClerkErrorCode(err,
		"already_a_member_in_organization",
		"already_invited_to_organization",
		"duplicate_record")
}

func isSlugConflict(err error) bool {
	return hasClerkErrorCode(err, slugConflictCode)
}

// isNotFound reports whether err is Clerk saying "no such organization",
// which is the one create-worthy outcome of a lookup.
//
// Both the status and the code are checked because the SDK decodes an error
// body into a typed APIErrorResponse only when that body carries an errors
// array (see clerk.handleError) — the status is what survives everything else.
func isNotFound(err error) bool {
	var apiErr *clerk.APIErrorResponse
	if errors.As(err, &apiErr) && apiErr.HTTPStatusCode == http.StatusNotFound {
		return true
	}

	return hasClerkErrorCode(err, notFoundCode)
}

// hasClerkErrorCode reports whether err is a Clerk API error carrying any of
// codes. errors.As rather than a substring match on err.Error(): the codes are
// a wire contract, and a message is not — the old substring check on
// "form_identifier_exists" would have matched a customer's organization name
// just as happily as Clerk's own error code.
func hasClerkErrorCode(err error, codes ...string) bool {
	var apiErr *clerk.APIErrorResponse
	if !errors.As(err, &apiErr) {
		return false
	}

	for _, e := range apiErr.Errors {
		if slices.Contains(codes, e.Code) {
			return true
		}
	}

	return false
}

// isSandbox reports whether this instance is a customer's throwaway sandbox
// beside their real one, rather than the real one. It is a property of the
// instance, never of its deployment zone: a customer's sandbox and their
// real instance share a fleet, so nothing about the zone can tell them apart.
//
// Absent or non-boolean metadata reads as "not a sandbox" -- the direction
// that leaves the demo-sandbox gate closed.
func isSandbox(inst instance) bool {
	sandbox, _ := inst.Metadata[demoMetadataKey].(bool)
	return sandbox
}

// findOwnOrganization returns the Clerk organization this module created for
// inst, or nil when there is none left to act on.
//
// Separate from deleteOrganization because the caller needs the organization's
// ID before anything is deleted: the Svix application's uid is derived from it
// (externalid.DeriveOrganizationID), so deleting the organization first would
// destroy the only way to name the application that has to go with it.
//
// The ownership check is the same one ensureAnchoredOrganization makes, and it
// matters more here. Adopting a stranger's tenant is recoverable; deleting one
// is not. An organization answering to the anchor slug without this instance's
// stamp is refused rather than removed.
func (s *clerkService) findOwnOrganization(
	ctx context.Context, inst instance, zone sdk.DeploymentZone,
) (*clerk.Organization, error) {
	instanceID := strings.TrimSpace(inst.ID)
	if instanceID == "" {
		return nil, errors.New("instance carries no id, so there is no anchor to find its organization by")
	}

	cfg, application, err := s.applicationConfig(zone)
	if err != nil {
		return nil, err
	}

	org, err := clerkorganizations.NewClient(cfg).Get(ctx, instanceID)
	switch {
	case err == nil:
	case isNotFound(err):
		// Already gone, or never created. Either way there is nothing to
		// delete and a redelivery must not fail on it.
		slog.InfoContext(ctx, "no Clerk organization under this instance's anchor, nothing to delete",
			"instanceId", instanceID, "clerkApplication", application)

		return nil, nil
	default:
		// A refused key or an unreachable Clerk is NOT "no such organization".
		// Reading it as one would report a tenant deleted while it is still
		// live, and the deletion would never be retried.
		return nil, fmt.Errorf("look up clerk organization by anchor slug %q: %w", instanceID, err)
	}

	if err := verifyInstanceStamp(org, instanceID); err != nil {
		return nil, err
	}

	return org, nil
}

// deleteOrganization removes the Clerk organization, which is the step that
// cascades: Clerk emits organization.deleted, and this deployment's own
// incomingwebhooks/clerk module consumes it and deletes the matching kaiten
// organization on the fleet. So this module deletes two things and gets the
// third for free -- and, more to the point, the kaiten organization is deleted
// by the one path that already exists for it rather than by a second one that
// would have to be kept in step.
//
// A 404 is success. Every step of this webhook has to converge under Svix
// redelivery, and "already deleted" is the state this was asking for.
func (s *clerkService) deleteOrganization(
	ctx context.Context, orgID string, zone sdk.DeploymentZone,
) error {
	cfg, application, err := s.applicationConfig(zone)
	if err != nil {
		return err
	}

	if _, err := clerkorganizations.NewClient(cfg).Delete(ctx, orgID); err != nil {
		if isNotFound(err) {
			slog.InfoContext(ctx, "Clerk organization was already deleted",
				"clerkOrgId", orgID, "clerkApplication", application)

			return nil
		}

		return fmt.Errorf("delete clerk organization %q: %w", orgID, err)
	}

	slog.InfoContext(ctx, "Clerk organization deleted",
		"clerkOrgId", orgID, "clerkApplication", application)

	return nil
}
