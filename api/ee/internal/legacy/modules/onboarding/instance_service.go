package onboarding

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	sdk "github.com/kaitencloud/sdk-go"
)

// ErrForeignInstance is returned when one of the two slugs this rename
// addresses answers to an instance that is not the one being onboarded. It is
// a hard failure on purpose, the same way ErrForeignOrganization is: the
// metering slug is the name every metered write in a tenant is attributed to,
// so overwriting whoever already holds it would silently re-point another
// customer's usage, and nothing downstream could tell that it had happened.
var ErrForeignInstance = errors.New("a different kaiten instance already answers to this slug")

// instanceService renames a newly created KbK instance to the slug its Clerk
// organization derives to, over kaiten's Core API.
//
// # Why a rename exists at all
//
// Metering names an instance by the reporting organization's own internal
// UUID: kaiten's reporter meters against
// externalid.DeriveOrganizationID(clerk_org_id).String(), and the
// demo-sandbox check resolves the same value (see
// internal/infrastructure/flagcheck). So a tracked instance's slug has to BE
// that UUID — and it cannot be at creation time, because the Clerk
// organization the UUID derives from does not exist until this webhook
// creates it. The fleet therefore creates the instance under a placeholder
// slug, and this call renames it the moment the organization's id is known.
//
// That ordering used to be a deadlock stated as a convention: the docs said
// the slug was the derived UUID, the fleet had no way to produce one, and
// every onboarded instance was silently unmeterable.
//
// # The credential is re-read, not captured
//
// The token is named by a path and read on every call, the same contract
// svixVerifier has with its signing secret and flagcheck has with its own
// credential. This one is a child of the platform credential, so rotating the
// parent cascade-revokes it and kbk-bootstrap mints a replacement into the
// same file; a process holding the old string would present a revoked
// credential until it restarted, and every rename would 401.
type instanceService struct {
	core coreCredential
}

func newInstanceService(apiURL, tokenFile string) *instanceService {
	return &instanceService{core: newCoreCredential(apiURL, tokenFile)}
}

// instanceStillExists reports whether Core still holds an instance with inst's
// id, under any slug.
//
// # Why onboarding has to ask
//
// A deployed event is not a statement about the present. Svix retries a failed
// delivery on a schedule that runs for a day and more, with no ordering
// against the other events about the same instance, so a redelivery can arrive
// after the instance was deleted and after its deletion event was already
// handled. Onboarding used to find that out only at the rename, AFTER it had
// created a Clerk organization -- so the stale delivery provisioned a tenant for
// an instance that no longer existed, then answered 500 on every retry until
// Svix gave up. Nothing cleaned the organization up: offboarding had already run,
// and found nothing, before it existed. Observed on the prod KbK on 2026-09-11.
//
// # How it asks
//
// Core addresses instances by slug only, and the id is the one name that
// survives a rename, so there are two paths:
//
//  1. Get the payload's slug. Answering with THIS instance settles it, and it is
//     the common case -- every first delivery takes it.
//  2. Otherwise list the instances and look for the id. A 404 on the payload
//     slug means the instance was either renamed onto its derived slug by an
//     earlier delivery, or deleted; a slug answering with a DIFFERENT instance
//     means it was deleted and the slug taken since. Only the id tells those
//     apart, and the list is the only place Core exposes it.
//
// Deleted instances are excluded from the list (sdk-go's default), which is
// exactly the question: an instance that exists only as a tombstone is gone.
//
// A failed lookup is an error, never "gone". The caller removes what onboarding
// provisioned when this answers false, so reading a refused credential or an
// unreachable Core as absence would tear down a live customer's tenant.
func (s *instanceService) instanceStillExists(ctx context.Context, inst instance) (bool, error) {
	instanceID := strings.TrimSpace(inst.ID)
	if instanceID == "" {
		return false, errors.New("instance carries no id, so there is nothing to look it up by")
	}

	client, err := s.core.client()
	if err != nil {
		return false, err
	}

	if slug := strings.TrimSpace(inst.Slug); slug != "" {
		current, err := client.Instances.Get(ctx, slug)
		switch {
		case err == nil && derefString(current.Id) == instanceID:
			return true, nil
		case err != nil && !isCoreNotFound(err):
			return false, fmt.Errorf("look up instance by the slug %q the webhook named: %w", slug, err)
		}
		// A 404, or the slug now held by someone else: only the id can answer.
	}

	instances, err := client.Instances.List(ctx, nil)
	if err != nil {
		return false, fmt.Errorf("list instances to look for id %q: %w", instanceID, err)
	}

	for _, candidate := range instances {
		if derefString(candidate.Id) == instanceID {
			return true, nil
		}
	}

	return false, nil
}

// renameInstance moves inst onto slug — the derived metering slug — through
// kaiten's PUT /instances/{instanceSlug}, whose body now carries an optional
// slug read as a rename.
//
// # The caller owns convergence
//
// That endpoint is addressed BY the slug being changed and it is a full
// replace, so neither of the two things a rename needs comes for free. It is
// not idempotent (the second call addresses a slug that no longer exists, and
// answers 404), and it does not merge (every field the body publishes is
// written, so a field left out is a field cleared). Both are the caller's
// problem now, and both are solved by reading first:
//
//  1. Get the derived slug. Answering with THIS instance means an earlier
//     delivery already renamed it, so there is nothing to do — that is what
//     makes a Svix redelivery converge. Answering with a different instance is
//     ErrForeignInstance. A 404 is the only outcome that continues.
//  2. Get the slug the webhook payload named. That value is stable across
//     redeliveries (the payload is the same bytes every time), so it is the
//     one handle on an instance that has not been renamed yet. A 404 here
//     means the instance answers to neither slug and this module cannot find
//     it at all; a different id is again ErrForeignInstance.
//  3. Write the fetched instance back verbatim with only Slug changed, so the
//     full replace is a rename and nothing else.
//
// Anything else is an error, and the handler answers 5xx on it so that Svix
// retries: an instance that never reaches its derived slug is an instance
// whose every metered write fails closed, which is a worse outcome than a
// webhook delivered twice.
func (s *instanceService) renameInstance(ctx context.Context, inst instance, slug string) error {
	instanceID := strings.TrimSpace(inst.ID)
	if instanceID == "" {
		return errors.New("instance carries no id, so there is nothing to rename")
	}

	derivedSlug := strings.TrimSpace(slug)
	if derivedSlug == "" {
		return fmt.Errorf("refusing to rename instance %q to an empty slug", instanceID)
	}

	// The payload's slug is the only address a not-yet-renamed instance has:
	// the write is keyed by slug, and this module holds no other name kaiten
	// answers to. Checked here rather than after the lookups because a payload
	// without one is a payload every redelivery of it also lacks, so there is
	// no run of this sequence that could ever complete.
	sourceSlug := strings.TrimSpace(inst.Slug)
	if sourceSlug == "" {
		return fmt.Errorf("instance %q carries no slug in the webhook payload, so there is nothing to address the rename to", instanceID)
	}

	client, err := s.core.client()
	if err != nil {
		return err
	}

	converged, err := alreadyRenamed(ctx, client, instanceID, derivedSlug)
	if err != nil || converged {
		return err
	}

	current, err := client.Instances.Get(ctx, sourceSlug)
	switch {
	case err == nil:
	case isCoreNotFound(err):
		// Neither slug resolves. This used to be read as "something renamed it",
		// and that was only half the cases: a DELETED instance answers to neither
		// slug either, and treating it as renamed made a stale delivery fail on
		// every retry after creating a Clerk organization for it. The handler now
		// asks instanceStillExists before provisioning anything, so by the time a
		// run reaches here the instance was confirmed to exist -- what remains is
		// the genuine case: renamed onto a third slug, or deleted in the seconds
		// since that check. Propagated so Svix redelivers; the next run's
		// existence check sorts out the second, and the reconcile job in README's
		// open items is what would re-key the first by id.
		return fmt.Errorf("instance %q answers to neither its derived slug %q nor the slug %q the webhook named, so it cannot be renamed; it needs the onboarding reconcile: %w",
			instanceID, derivedSlug, sourceSlug, err)
	default:
		return fmt.Errorf("look up instance by the slug %q the webhook named: %w", sourceSlug, err)
	}

	if holder := derefString(current.Id); holder != instanceID {
		return fmt.Errorf("%w: slug %q answers to instance %q, not to %q, so the webhook's payload is stale",
			ErrForeignInstance, sourceSlug, holder, instanceID)
	}

	input := instanceInputFrom(current)
	input.Slug = &derivedSlug

	// The read-modify-write window between that Get and this Update is not
	// guarded, and nothing here can guard it: the endpoint is a full replace and
	// Core publishes no conditional write. What makes it safe is the age of the
	// subject rather than a lock — the instance is minutes old, its owner has not
	// even been invited yet (that is the step after this one), and onboarding is
	// its only writer by convention until then. A concurrent writer's changes
	// would be lost, because this body carries the values read before them; the
	// reconcile follow-up in README's open items is the backstop that would
	// notice.
	if err := client.Instances.Update(ctx, sourceSlug, input); err != nil {
		if isCoreConflict(err) {
			return fmt.Errorf("%w: renaming instance %q from %q to %q was refused as a slug collision: %w",
				ErrForeignInstance, instanceID, sourceSlug, derivedSlug, err)
		}

		return fmt.Errorf("rename instance %q from slug %q to %q: %w", instanceID, sourceSlug, derivedSlug, err)
	}

	slog.InfoContext(ctx, "instance renamed to its derived slug",
		"instanceId", instanceID, "instanceSlug", derivedSlug, "previousSlug", sourceSlug)

	return nil
}

// alreadyRenamed reports whether derivedSlug already names instanceID, which is
// what every redelivery after the first one sees.
//
// The identity check is the point: the derived slug resolving to some instance
// is not the same as it resolving to THIS one, and the difference between the
// two is the difference between a converged retry and adopting somebody else's
// tenant. A 404 is the one outcome that means "not yet, go and write it".
func alreadyRenamed(
	ctx context.Context,
	client *sdk.Client,
	instanceID string,
	derivedSlug string,
) (bool, error) {
	existing, err := client.Instances.Get(ctx, derivedSlug)
	switch {
	case isCoreNotFound(err):
		return false, nil
	case err != nil:
		// A refused credential or an unreachable Core is NOT "no such
		// instance". Reading it as one would send this run into a write keyed
		// on a slug whose current holder it never managed to see.
		return false, fmt.Errorf("look up instance by its derived slug %q: %w", derivedSlug, err)
	}

	if holder := derefString(existing.Id); holder != instanceID {
		return false, fmt.Errorf("%w: derived slug %q answers to instance %q, not to %q",
			ErrForeignInstance, derivedSlug, holder, instanceID)
	}

	slog.InfoContext(ctx, "instance already carries its derived slug, nothing to rename",
		"instanceId", instanceID, "instanceSlug", derivedSlug)

	return true, nil
}

// instanceInputFrom copies every field PUT /instances/{instanceSlug} replaces
// out of the instance the API just returned: name, description, customer id,
// license id, deployment zone id, metadata, both license dates, and
// the slug itself — which the one caller then overwrites, so that the copy
// stands alone as "the instance as it is" and the rename is the single
// deliberate difference from it.
//
// All of them, because the body is a full replace and additionalProperties is
// false on it — a field this input leaves at its zero value is a field the
// rename clears. metadata in particular carries "owner" (the email the next
// step invites) and "demo" (the sandbox marker the demo gate reads), so
// dropping it would cost the tenant its owner and its sandbox status to buy a
// slug change.
//
// The fields the body does not publish — status, lifecycle stage,
// integrations, the audit columns — are untouched by the write and so are
// deliberately absent here; PATCH is the only way to reach the first two (see
// kbkbootstrap.localfixture).
func instanceInputFrom(inst sdk.Instance) sdk.InstanceInput {
	metadata := map[string]any{}
	if inst.Metadata != nil {
		metadata = *inst.Metadata
	}

	return sdk.InstanceInput{
		Name:             inst.Name,
		Description:      inst.Description,
		CustomerID:       inst.CustomerId,
		LicenseID:        inst.LicenseId,
		DeploymentZoneID: inst.DeploymentZoneId,
		Metadata:         metadata,
		StartLicenseDate: inst.StartLicenseDate,
		EndLicenseDate:   inst.EndLicenseDate,
		Slug:             inst.Slug,
	}
}

// isCoreNotFound reports whether err is Core saying "no such instance", the one
// lookup outcome this sequence treats as a step rather than a failure.
//
// Named apart from clerk_service.go's isNotFound because the two speak to
// different APIs through different SDKs, and only this one carries a plain
// StatusCode: sdk-go's Core error model predates the spec's machine-readable
// code field, so sdk.Error.Code is empty on every Core response and the status
// is all there is to branch on (same reasoning as kbkbootstrap's own).
func isCoreNotFound(err error) bool {
	return coreStatusIs(err, http.StatusNotFound)
}

// isCoreConflict reports whether err is Core refusing the rename because
// another instance in the organization already holds the slug. Nothing this
// process can resolve on its own: the derived slug is a function of the Clerk
// organization id, so there is no second value to fall back to.
func isCoreConflict(err error) bool {
	return coreStatusIs(err, http.StatusConflict)
}

func coreStatusIs(err error, status int) bool {
	var apiErr *sdk.Error

	return errors.As(err, &apiErr) && apiErr.StatusCode == status
}

// derefString reads an optional string field off an API response. sdk-go models
// Instance.Id as a pointer even though Core always sends one, and an absent id
// must read as "not this instance" rather than panic.
func derefString(value *string) string {
	if value == nil {
		return ""
	}

	return *value
}
