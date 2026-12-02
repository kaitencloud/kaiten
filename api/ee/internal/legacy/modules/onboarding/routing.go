package onboarding

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
	sdk "github.com/kaitencloud/sdk-go"
)

// ClerkApplicationMetadataKey is the deployment-zone metadata key naming the
// Clerk application that fronts that zone's fleet.
//
// # Why the zone row, and not this process's configuration
//
// This used to be a static map in saas-api's own config
// (clerk.application_by_zone), which described every fleet twice: once as a
// deployment zone in kaiten's database, and once in a chart value that had to
// agree with it. Nothing enforced the agreement. A zone with no entry failed
// onboarding, an entry naming a zone that had been renamed failed the same way,
// and neither said so until a customer's INSTANCE_CREATED landed -- at which
// point the only signal was a 500 and four Svix retries.
//
// Deployment zones are provisioned as infrastructure, alongside the Clerk
// applications, Svix environments and whatever other tenancy primitives a fleet
// needs. The fleet's own row is therefore where the binding belongs, and moving
// it there leaves exactly one place to state it.
//
// # What deliberately did NOT move
//
// The secret. This key names an application; that application's Clerk backend
// key is still a file mounted from a Secret (clerk.applications in the chart),
// and the name only ever SELECTS among the keys an operator already mounted. A
// zone naming an application with no key fails closed and reports which
// applications do exist. So a database row can choose between provisioned Clerk
// tenants; it cannot invent one, and it cannot carry a credential.
const ClerkApplicationMetadataKey = "clerk_application"

// KbKClerkApplication is the Clerk application holding the vendor's own
// "Kaiten" organization. It is never an onboarding target: instances
// onboarded into it would be customers of the dogfooding deployment, which
// is a category error -- customers belong to the applications fronting the
// fleets they run on.
const KbKClerkApplication = "kbk"

// applicationNamePattern is the shape a Clerk application name must have.
//
// Load-bearing, not cosmetic. The name now arrives from a database row rather
// than from a GitOps-reviewed file, and it is about to be joined onto a
// filesystem path to find a key. A value containing a separator or a parent
// reference would read a file outside the mounted key directory, so the shape
// is checked before any path is built from it. See clerkApplicationFromZone.
var applicationNamePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]*$`)

var (
	// ErrInstanceHasNoZone is returned when an instance names no deployment
	// zone at all -- neither in the webhook payload nor in Core. Onboarding
	// cannot choose a Clerk application without one, and refuses to guess.
	ErrInstanceHasNoZone = errors.New("instance has no deployment zone")

	// ErrZoneNotFound is returned when an instance names a deployment zone
	// that kaiten does not have.
	ErrZoneNotFound = errors.New("deployment zone does not exist in kaiten")

	// ErrZoneUnmapped is returned when an instance's deployment zone declares
	// no usable Clerk application in its metadata.
	ErrZoneUnmapped = errors.New("deployment zone declares no clerk application")

	// ErrKbKNotOnboardable is returned when a zone names the vendor's own
	// Clerk application.
	ErrKbKNotOnboardable = errors.New("the kbk clerk application does not accept onboarded organizations")

	// ErrClerkApplicationUnknown is returned when a zone names a Clerk
	// application that has no key mounted for it.
	ErrClerkApplicationUnknown = errors.New("no clerk key is mounted for this application")
)

// zoneReader is the slice of kaiten's Core API this router reads. An interface
// so the resolution rules below can be tested without a Core to talk to.
type zoneReader interface {
	// zoneBySlug returns the deployment zone answering to slug.
	zoneBySlug(ctx context.Context, slug string) (sdk.DeploymentZone, error)

	// zoneForInstance returns the zone inst carries in Core right now, and
	// whether it carries one at all. A false with no error means the instance
	// exists and has no zone -- a fact, not a failure, and the caller turns it
	// into ErrInstanceHasNoZone with the context to act on.
	zoneForInstance(ctx context.Context, inst instance) (sdk.DeploymentZone, bool, error)
}

// clerkRouter resolves a deployment zone's Clerk application from its metadata,
// and reads that application's secret key.
//
// It does NOT resolve the zone itself. The zone is found once per delivery by
// zoneResolver and handed to everything that needs it -- this router and
// svixRouter both -- because the alternative is one Core round trip per
// consumer, and this router alone used to make two (ensureOrganization and
// inviteOwner each resolved it again).
type clerkRouter struct {
	keyDir string
}

func newClerkRouter(keyDir string) clerkRouter {
	return clerkRouter{keyDir: strings.TrimSpace(keyDir)}
}

// clerkAppForZone names the Clerk application an instance's organization
// belongs in. A customer's fleet is a commercial stage, not a technical one --
// demo.kaiten.sh and app.kaiten.sh run the same code and differ only in which
// Clerk tenant their customers sign in to -- so the answer is declared on the
// zone rather than derived from anything about the instance.
func (r clerkRouter) clerkAppForZone(zone sdk.DeploymentZone) (string, error) {
	return clerkApplicationFromZone(zone)
}

// zoneResolver finds the deployment zone an instance belongs to. One per
// delivery, shared by every consumer that routes on it.
type zoneResolver struct {
	zones zoneReader
}

func newZoneResolver(zones zoneReader) zoneResolver {
	return zoneResolver{zones: zones}
}

// zoneFor finds the deployment zone an instance belongs to, preferring the
// webhook payload and falling back to Core.
//
// # Why there is a fallback at all
//
// The payload is serialized when the instance is created and Svix replays the
// same bytes on every retry. So an instance created without a zone carries an
// empty one in the payload forever, and no redelivery could ever succeed no
// matter what an operator fixed in between -- the retry would re-read the same
// blank field and fail identically. Asking Core for the instance's CURRENT zone
// is what turns "attach the zone and redeliver" into a working recovery instead
// of a dead end.
//
// The payload still wins when it names one, because that is the zone the
// instance was created in and it costs no round trip to read.
func (r zoneResolver) zoneFor(ctx context.Context, inst instance) (sdk.DeploymentZone, error) {
	var zero sdk.DeploymentZone

	if slug := strings.TrimSpace(inst.DeploymentZoneSlug); slug != "" {
		zone, err := r.zones.zoneBySlug(ctx, slug)
		switch {
		case err == nil:
			return zone, nil
		case isCoreNotFound(err):
			return zero, fmt.Errorf("%w: instance %q names deployment zone %q, which kaiten does not have; it was renamed or deleted after the instance was created",
				ErrZoneNotFound, inst.ID, slug)
		default:
			return zero, fmt.Errorf("look up deployment zone %q named by instance %q: %w", slug, inst.ID, err)
		}
	}

	zone, found, err := r.zones.zoneForInstance(ctx, inst)
	if err != nil {
		return zero, fmt.Errorf("instance %q names no deployment zone in the webhook payload, and reading its current one from kaiten failed: %w", inst.ID, err)
	}
	if !found {
		return zero, fmt.Errorf("%w: instance %q has none in the webhook payload and none in kaiten; attach one (deploymentZoneId) to the instance and redeliver this event",
			ErrInstanceHasNoZone, inst.ID)
	}

	return zone, nil
}

// clerkApplicationFromZone reads the application name off a zone's metadata,
// refusing every shape that is not one usable name.
//
// Each rejection names the zone and says what to set, because this is the error
// an operator sees when onboarding stops: the alternative is a 500 whose only
// clue is which of five branches it came from.
func clerkApplicationFromZone(zone sdk.DeploymentZone) (string, error) {
	slug := derefString(zone.Slug)

	if zone.Metadata == nil || len(*zone.Metadata) == 0 {
		return "", fmt.Errorf("%w: zone %q carries no metadata at all; set %q on it to the Clerk application fronting its fleet",
			ErrZoneUnmapped, slug, ClerkApplicationMetadataKey)
	}

	raw, present := (*zone.Metadata)[ClerkApplicationMetadataKey]
	if !present {
		return "", fmt.Errorf("%w: zone %q carries metadata [%s] but no %q key; set it to the Clerk application fronting its fleet",
			ErrZoneUnmapped, slug, strings.Join(metadataKeys(*zone.Metadata), ", "), ClerkApplicationMetadataKey)
	}

	application, isString := raw.(string)
	if !isString {
		return "", fmt.Errorf("%w: zone %q metadata %q is %T, and must be a string naming a Clerk application",
			ErrZoneUnmapped, slug, ClerkApplicationMetadataKey, raw)
	}

	application = strings.TrimSpace(application)
	if application == "" {
		return "", fmt.Errorf("%w: zone %q metadata %q is empty; set it to the Clerk application fronting its fleet",
			ErrZoneUnmapped, slug, ClerkApplicationMetadataKey)
	}

	if !applicationNamePattern.MatchString(application) {
		return "", fmt.Errorf("%w: zone %q names Clerk application %q, which is not a plain lowercase name matching %s",
			ErrZoneUnmapped, slug, application, applicationNamePattern)
	}

	if application == KbKClerkApplication {
		return "", fmt.Errorf("zone %q names %q: %w", slug, application, ErrKbKNotOnboardable)
	}

	return application, nil
}

// readClerkAppKey reads one application's Clerk secret key. Read on every
// call rather than cached at startup, so a rotated key takes effect without
// a restart -- the same contract svixVerifier has with its signing secret.
//
// A miss reports the applications that DO have a key mounted. The name comes
// from a zone row now, so "no key for this application" is a plausible typo
// rather than an impossible state, and the fix is to pick one of the names this
// error lists.
func (r clerkRouter) readClerkAppKey(application string) (string, error) {
	key, err := readNamedKey(r.keyDir, application)
	if err != nil {
		return "", fmt.Errorf("%w: clerk application %q: %w", ErrClerkApplicationUnknown, application, err)
	}

	return key, nil
}

// readNamedKey reads the credential a mounted directory holds under name, and
// says what IS mounted when it cannot.
//
// Shared by both routers, because both do the same thing with the same failure:
// a name that came from a zone row, a directory that came from GitOps, and an
// error whose whole job is to tell an operator which names the directory
// actually offers.
func readNamedKey(keyDir, name string) (string, error) {
	keyPath := filepath.Join(keyDir, name)

	key, err := secretfile.Read(keyPath)
	if err != nil {
		return "", fmt.Errorf("read %s (mounted: %s): %w", keyPath, mountedNames(keyDir), err)
	}
	if key == "" {
		return "", fmt.Errorf("%s is empty (mounted: %s)", keyPath, mountedNames(keyDir))
	}

	return key, nil
}

// mountedNames lists the names a key directory holds, for error messages only.
//
// Best effort by design: an unreadable directory yields a note saying so rather
// than an error, because this runs while reporting somebody else's failure and
// replacing that failure with this one would lose the thing worth reading.
func mountedNames(keyDir string) string {
	entries, err := os.ReadDir(keyDir)
	if err != nil {
		return "unreadable"
	}

	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		// Kubernetes projects a Secret as a ..data symlink beside a timestamped
		// directory, and the real keys as symlinks into it. Neither of the
		// dot-prefixed entries is an application anyone could name.
		if strings.HasPrefix(entry.Name(), "..") {
			continue
		}

		names = append(names, entry.Name())
	}

	if len(names) == 0 {
		return "none"
	}

	slices.Sort(names)

	return strings.Join(names, ", ")
}

// metadataKeys lists a metadata map's keys in a stable order, so the error that
// prints them reads the same way twice.
func metadataKeys(metadata map[string]interface{}) []string {
	keys := make([]string, 0, len(metadata))
	for key := range metadata {
		keys = append(keys, key)
	}

	slices.Sort(keys)

	return keys
}

// coreZoneReader reads deployment zones from kaiten's Core API.
type coreZoneReader struct {
	core coreCredential
}

func newCoreZoneReader(apiURL, tokenFile string) coreZoneReader {
	return coreZoneReader{core: newCoreCredential(apiURL, tokenFile)}
}

func (z coreZoneReader) zoneBySlug(ctx context.Context, slug string) (sdk.DeploymentZone, error) {
	client, err := z.core.client()
	if err != nil {
		var zero sdk.DeploymentZone

		return zero, err
	}

	return client.DeploymentZones.Get(ctx, slug)
}

// zoneForInstance re-reads the instance from Core and returns the zone it
// currently names. Addressed by the payload's slug, which is the only handle
// this module holds on an instance that has not been renamed yet.
func (z coreZoneReader) zoneForInstance(ctx context.Context, inst instance) (sdk.DeploymentZone, bool, error) {
	var zero sdk.DeploymentZone

	instanceSlug := strings.TrimSpace(inst.Slug)
	if instanceSlug == "" {
		return zero, false, fmt.Errorf("instance %q carries no slug in the webhook payload, so there is nothing to look it up by", inst.ID)
	}

	client, err := z.core.client()
	if err != nil {
		return zero, false, err
	}

	current, err := client.Instances.Get(ctx, instanceSlug)
	if err != nil {
		return zero, false, fmt.Errorf("look up instance by the slug %q the webhook named: %w", instanceSlug, err)
	}

	zoneSlug := strings.TrimSpace(derefString(current.DeploymentZoneSlug))
	if zoneSlug == "" {
		return zero, false, nil
	}

	zone, err := client.DeploymentZones.Get(ctx, zoneSlug)
	if err != nil {
		if isCoreNotFound(err) {
			return zero, false, fmt.Errorf("%w: instance %q currently names deployment zone %q", ErrZoneNotFound, inst.ID, zoneSlug)
		}

		return zero, false, fmt.Errorf("look up deployment zone %q currently named by instance %q: %w", zoneSlug, inst.ID, err)
	}

	return zone, true, nil
}
