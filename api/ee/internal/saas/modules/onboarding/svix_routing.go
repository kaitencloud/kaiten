package onboarding

import (
	"errors"
	"fmt"
	"strings"

	sdk "github.com/kaitencloud/sdk-go"
)

// SvixEnvironmentMetadataKey is the deployment-zone metadata key naming the
// Svix environment that zone's fleet delivers its customers' webhooks from.
//
// # Why the zone, and not this process's own key
//
// saas-api holds one SVIX_API_KEY, and it is KbK's own: the environment KbK
// delivers ITS events into, where its own application lives and where
// /api/webhooks looks. Nothing about that changes here.
//
// But onboarding does not provision for KbK. It provisions for a CUSTOMER, on
// the fleet that customer runs on -- and that fleet has its own Svix
// environment, because a Svix environment is one of the tenancy primitives a
// fleet is built out of, beside its Clerk application. Creating the customer's
// application in KbK's environment put it somewhere KbK never reads (every
// KbK-side reader resolves an application from the CALLER's own organization,
// which is always the platform org) and somewhere the fleet cannot reach at all
// (a different environment, a different key). It was provisioned into a place
// where nothing could ever use it.
//
// So the same two-hop shape ClerkApplicationMetadataKey established: the zone
// names an environment, and the chart maps that name to a key.
//
// # What the zone can and cannot say
//
// A NAME, never a location. The chart declares svix.environments, External
// Secrets fans those into one directory with a file per name, and this key
// selects among them. The zone row therefore chooses between environments an
// operator provisioned and cannot name one that was not -- which matters
// because a deployment zone is a customer-facing resource, and a row that could
// name a secret path would be a way to read any secret the deployment can
// reach.
const SvixEnvironmentMetadataKey = "svix_environment"

var (
	// ErrZoneSvixUnmapped is returned when an instance's deployment zone
	// declares no usable Svix environment in its metadata.
	ErrZoneSvixUnmapped = errors.New("deployment zone declares no svix environment")

	// ErrSvixEnvironmentUnknown is returned when a zone names a Svix
	// environment that has no key mounted for it.
	ErrSvixEnvironmentUnknown = errors.New("no svix key is mounted for this environment")
)

// svixRouter resolves a deployment zone's Svix environment from its metadata,
// and reads that environment's API key.
//
// Deliberately the same shape as clerkRouter, down to the failure modes: the
// two answer the same question about the same row, and a reader who has
// understood one should not have to learn the other.
type svixRouter struct {
	keyDir string
}

func newSvixRouter(keyDir string) svixRouter {
	return svixRouter{keyDir: strings.TrimSpace(keyDir)}
}

// svixEnvironmentForZone names the Svix environment a zone's applications
// belong in.
func (r svixRouter) svixEnvironmentForZone(zone sdk.DeploymentZone) (string, error) {
	return svixEnvironmentFromZone(zone)
}

// readEnvironmentKey reads one environment's Svix API key. Read on every call
// rather than cached at startup, so a rotated key takes effect without a
// restart -- the same contract every other credential in this module has.
func (r svixRouter) readEnvironmentKey(environment string) (string, error) {
	key, err := readNamedKey(r.keyDir, environment)
	if err != nil {
		return "", fmt.Errorf("%w: svix environment %q: %w", ErrSvixEnvironmentUnknown, environment, err)
	}

	return key, nil
}

// svixEnvironmentFromZone reads the environment name off a zone's metadata,
// refusing every shape that is not one usable name.
//
// Each rejection names the zone and says what to set, for the same reason
// clerkApplicationFromZone's do: this is the error an operator meets when
// onboarding stops, and "deployment zone declares no svix environment" alone
// would not say which zone, nor what to write on it.
func svixEnvironmentFromZone(zone sdk.DeploymentZone) (string, error) {
	slug := derefString(zone.Slug)

	if zone.Metadata == nil || len(*zone.Metadata) == 0 {
		return "", fmt.Errorf("%w: zone %q carries no metadata at all; set %q on it to the Svix environment its fleet delivers from",
			ErrZoneSvixUnmapped, slug, SvixEnvironmentMetadataKey)
	}

	raw, present := (*zone.Metadata)[SvixEnvironmentMetadataKey]
	if !present {
		return "", fmt.Errorf("%w: zone %q carries metadata [%s] but no %q key; set it to the Svix environment its fleet delivers from",
			ErrZoneSvixUnmapped, slug, strings.Join(metadataKeys(*zone.Metadata), ", "), SvixEnvironmentMetadataKey)
	}

	environment, isString := raw.(string)
	if !isString {
		return "", fmt.Errorf("%w: zone %q metadata %q is %T, and must be a string naming a Svix environment",
			ErrZoneSvixUnmapped, slug, SvixEnvironmentMetadataKey, raw)
	}

	environment = strings.TrimSpace(environment)
	if environment == "" {
		return "", fmt.Errorf("%w: zone %q metadata %q is empty; set it to the Svix environment its fleet delivers from",
			ErrZoneSvixUnmapped, slug, SvixEnvironmentMetadataKey)
	}

	// Same guard, same reason as the Clerk application name: this value arrives
	// from a database row and is about to be joined onto a filesystem path, so
	// anything that is not a plain name could read a file outside the mounted
	// key directory.
	if !applicationNamePattern.MatchString(environment) {
		return "", fmt.Errorf("%w: zone %q names Svix environment %q, which is not a plain lowercase name matching %s",
			ErrZoneSvixUnmapped, slug, environment, applicationNamePattern)
	}

	return environment, nil
}
