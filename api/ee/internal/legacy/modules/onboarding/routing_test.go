package onboarding

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// stubZones stands in for kaiten's Core API. bySlug is what a zone lookup
// finds; forInstance is what the fallback finds when the payload named no zone.
type stubZones struct {
	bySlug map[string]sdk.DeploymentZone
	// bySlugErr, when set for a slug, is returned instead of a lookup result.
	bySlugErr map[string]error

	forInstance      sdk.DeploymentZone
	forInstanceFound bool
	forInstanceErr   error

	// calls records which path the router took, so a test can prove the
	// fallback was NOT reached rather than only that the answer was right.
	slugLookups     int
	instanceLookups int
}

func (s *stubZones) zoneBySlug(_ context.Context, slug string) (sdk.DeploymentZone, error) {
	s.slugLookups++

	if err, ok := s.bySlugErr[slug]; ok {
		return sdk.DeploymentZone{}, err
	}
	if zone, ok := s.bySlug[slug]; ok {
		return zone, nil
	}

	return sdk.DeploymentZone{}, &sdk.Error{StatusCode: http.StatusNotFound}
}

func (s *stubZones) zoneForInstance(_ context.Context, _ instance) (sdk.DeploymentZone, bool, error) {
	s.instanceLookups++

	return s.forInstance, s.forInstanceFound, s.forInstanceErr
}

func zone(slug string, metadata map[string]interface{}) sdk.DeploymentZone {
	built := sdk.DeploymentZone{Slug: &slug}
	if metadata != nil {
		built.Metadata = &metadata
	}

	return built
}

func TestClerkAppForZone(t *testing.T) {
	zones := &stubZones{bySlug: map[string]sdk.DeploymentZone{
		"kaiten":     zone("kaiten", map[string]interface{}{ClerkApplicationMetadataKey: "kaiten"}),
		"demo":       zone("demo", map[string]interface{}{ClerkApplicationMetadataKey: "demo"}),
		"padded":     zone("padded", map[string]interface{}{ClerkApplicationMetadataKey: "  kaiten  "}),
		"dogfooding": zone("dogfooding", map[string]interface{}{ClerkApplicationMetadataKey: KbKClerkApplication}),
		"blank":      zone("blank", map[string]interface{}{ClerkApplicationMetadataKey: "   "}),
		"wrongtype":  zone("wrongtype", map[string]interface{}{ClerkApplicationMetadataKey: 42}),
		"otherkeys":  zone("otherkeys", map[string]interface{}{"region": "eu-west-1"}),
		"nometadata": zone("nometadata", nil),
		"empty":      zone("empty", map[string]interface{}{}),
		"traversal":  zone("traversal", map[string]interface{}{ClerkApplicationMetadataKey: "../../../etc/passwd"}),
		"shouty":     zone("shouty", map[string]interface{}{ClerkApplicationMetadataKey: "Kaiten"}),
	}}
	router := newClerkRouter(t.TempDir())

	tests := []struct {
		name        string
		input       instance
		expected    string
		expectedErr error
	}{
		{
			name:     "the mature-customer fleet routes to the application its zone declares",
			input:    instance{ID: "inst-1", DeploymentZoneSlug: "kaiten"},
			expected: "kaiten",
		},
		{
			name:     "the evaluating-customer fleet routes to its own application",
			input:    instance{ID: "inst-2", DeploymentZoneSlug: "demo"},
			expected: "demo",
		},
		{
			name:     "surrounding whitespace is not part of the name",
			input:    instance{ID: "inst-3", DeploymentZoneSlug: "padded"},
			expected: "kaiten",
		},
		{
			name:        "a zone kaiten does not have is refused",
			input:       instance{ID: "inst-4", DeploymentZoneSlug: "staging"},
			expectedErr: ErrZoneNotFound,
		},
		{
			name:        "a zone carrying no metadata at all is refused",
			input:       instance{ID: "inst-5", DeploymentZoneSlug: "nometadata"},
			expectedErr: ErrZoneUnmapped,
		},
		{
			name:        "a zone carrying empty metadata is refused",
			input:       instance{ID: "inst-6", DeploymentZoneSlug: "empty"},
			expectedErr: ErrZoneUnmapped,
		},
		{
			name:        "a zone carrying other metadata but not this key is refused",
			input:       instance{ID: "inst-7", DeploymentZoneSlug: "otherkeys"},
			expectedErr: ErrZoneUnmapped,
		},
		{
			name:        "a declaration that is not a string is refused",
			input:       instance{ID: "inst-8", DeploymentZoneSlug: "wrongtype"},
			expectedErr: ErrZoneUnmapped,
		},
		{
			name:        "a blank declaration is refused",
			input:       instance{ID: "inst-9", DeploymentZoneSlug: "blank"},
			expectedErr: ErrZoneUnmapped,
		},
		{
			name:        "the vendor's own application is not an onboarding target",
			input:       instance{ID: "inst-10", DeploymentZoneSlug: "dogfooding"},
			expectedErr: ErrKbKNotOnboardable,
		},
		{
			name:        "a name that would escape the key directory is refused",
			input:       instance{ID: "inst-11", DeploymentZoneSlug: "traversal"},
			expectedErr: ErrZoneUnmapped,
		},
		{
			name:        "a name that is not the mounted file's shape is refused",
			input:       instance{ID: "inst-12", DeploymentZoneSlug: "shouty"},
			expectedErr: ErrZoneUnmapped,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			resolved, resolveErr := newZoneResolver(zones).zoneFor(t.Context(), test.input)
			var application string
			err := resolveErr
			if resolveErr == nil {
				application, err = router.clerkAppForZone(resolved)
			}

			if test.expectedErr != nil {
				require.ErrorIs(t, err, test.expectedErr)
				assert.Empty(t, application)

				return
			}

			require.NoError(t, err)
			assert.Equal(t, test.expected, application)
		})
	}
}

// A zone row is edited by an operator and then joined onto a filesystem path to
// find a key. Nothing but a plain name may reach that join, or the metadata
// becomes a way to read arbitrary files as this process.
func TestClerkAppForZoneRefusesNamesThatAreNotPlainNames(t *testing.T) {
	for _, name := range []string{
		"../kbk",
		"/etc/passwd",
		"kaiten/../kbk",
		".hidden",
		"-leading",
		"has space",
		"UPPER",
		"semi;colon",
	} {
		t.Run(name, func(t *testing.T) {
			zones := &stubZones{bySlug: map[string]sdk.DeploymentZone{
				"z": zone("z", map[string]interface{}{ClerkApplicationMetadataKey: name}),
			}}

			resolved, err := newZoneResolver(zones).zoneFor(t.Context(), instance{ID: "i", DeploymentZoneSlug: "z"})
			require.NoError(t, err)

			_, err = newClerkRouter(t.TempDir()).clerkAppForZone(resolved)

			require.ErrorIs(t, err, ErrZoneUnmapped)
		})
	}
}

// The zone, not the application, is what an operator gets wrong, so its name
// and the key to set both have to survive into the message -- "deployment zone
// declares no clerk application" alone would not say which zone stalled, nor
// what to write on it.
func TestClerkAppForZoneSaysWhichZoneAndWhatToSet(t *testing.T) {
	zones := &stubZones{bySlug: map[string]sdk.DeploymentZone{
		"staging": zone("staging", map[string]interface{}{"region": "eu-west-1"}),
	}}

	resolved, err := newZoneResolver(zones).zoneFor(t.Context(), instance{ID: "inst-1", DeploymentZoneSlug: "staging"})
	require.NoError(t, err)

	_, err = newClerkRouter(t.TempDir()).clerkAppForZone(resolved)

	require.Error(t, err)
	assert.Contains(t, err.Error(), "staging", "the zone that stalled")
	assert.Contains(t, err.Error(), ClerkApplicationMetadataKey, "the key to set on it")
	assert.Contains(t, err.Error(), "region", "the metadata it does carry, so a typo is visible")
}

// The payload is serialized when the instance is created and every Svix
// redelivery replays the same bytes. An instance created with no zone therefore
// carries none in the payload forever, and reading only the payload would make
// "attach the zone and redeliver" a dead end.
func TestZoneResolverFallsBackToCoreWhenThePayloadNamesNoZone(t *testing.T) {
	t.Run("a zone attached after creation is found and used", func(t *testing.T) {
		zones := &stubZones{
			forInstance:      zone("kaiten", map[string]interface{}{ClerkApplicationMetadataKey: "kaiten"}),
			forInstanceFound: true,
		}

		resolved, err := newZoneResolver(zones).zoneFor(t.Context(), instance{ID: "inst-1"})

		require.NoError(t, err)
		application, err := newClerkRouter(t.TempDir()).clerkAppForZone(resolved)
		require.NoError(t, err)
		assert.Equal(t, "kaiten", application)
		assert.Equal(t, 1, zones.instanceLookups)
	})

	t.Run("still no zone in core is refused, and says how to fix it", func(t *testing.T) {
		zones := &stubZones{forInstanceFound: false}

		_, err := newZoneResolver(zones).zoneFor(t.Context(), instance{ID: "inst-1"})

		require.ErrorIs(t, err, ErrInstanceHasNoZone)
		assert.Contains(t, err.Error(), "inst-1")
		assert.Contains(t, err.Error(), "deploymentZoneId")
	})

	t.Run("an unreachable core is not read as no zone", func(t *testing.T) {
		zones := &stubZones{forInstanceErr: assert.AnError}

		_, err := newZoneResolver(zones).zoneFor(t.Context(), instance{ID: "inst-1"})

		require.Error(t, err)
		require.NotErrorIs(t, err, ErrInstanceHasNoZone,
			"a Core that could not be reached must retry, not report the instance as zoneless")
	})
}

// The payload's zone is the one the instance was created in and costs no round
// trip, so it wins whenever it is present.
func TestZoneResolverPrefersThePayloadZone(t *testing.T) {
	zones := &stubZones{
		bySlug: map[string]sdk.DeploymentZone{
			"kaiten": zone("kaiten", map[string]interface{}{ClerkApplicationMetadataKey: "kaiten"}),
		},
		forInstance:      zone("demo", map[string]interface{}{ClerkApplicationMetadataKey: "demo"}),
		forInstanceFound: true,
	}

	resolved, err := newZoneResolver(zones).zoneFor(t.Context(), instance{ID: "inst-1", DeploymentZoneSlug: "kaiten"})

	require.NoError(t, err)
	application, err := newClerkRouter(t.TempDir()).clerkAppForZone(resolved)
	require.NoError(t, err)
	assert.Equal(t, "kaiten", application)
	assert.Equal(t, 1, zones.slugLookups)
	assert.Zero(t, zones.instanceLookups, "the fallback is for a payload with no zone, not a second opinion")
}

// A Core that answered "no such zone" is a different thing from a Core that did
// not answer. Reading the second as the first would send onboarding into the
// no-zone branch on a transient failure.
func TestZoneResolverSeparatesAMissingZoneFromAFailedLookup(t *testing.T) {
	zones := &stubZones{bySlugErr: map[string]error{"kaiten": assert.AnError}}

	_, err := newZoneResolver(zones).zoneFor(t.Context(), instance{ID: "inst-1", DeploymentZoneSlug: "kaiten"})

	require.Error(t, err)
	assert.NotErrorIs(t, err, ErrZoneNotFound)
	assert.NotErrorIs(t, err, ErrZoneUnmapped)
}

func TestReadClerkAppKey(t *testing.T) {
	keyDir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(keyDir, "kaiten"), []byte("  sk_test_kaiten\n"), 0o600))
	require.NoError(t, os.WriteFile(filepath.Join(keyDir, "demo"), []byte("   \n"), 0o600))

	router := newClerkRouter(keyDir)

	t.Run("a mounted key is read and trimmed", func(t *testing.T) {
		key, err := router.readClerkAppKey("kaiten")

		require.NoError(t, err)
		assert.Equal(t, "sk_test_kaiten", key)
	})

	t.Run("an unmounted key is an error naming what IS mounted", func(t *testing.T) {
		_, err := router.readClerkAppKey("missing")

		require.ErrorIs(t, err, ErrClerkApplicationUnknown)
		assert.Contains(t, err.Error(), "missing", "the application that was asked for")
		assert.Contains(t, err.Error(), "kaiten", "and the ones a zone could have named instead")
		assert.Contains(t, err.Error(), "demo")
	})

	t.Run("an empty key is an error rather than an anonymous clerk client", func(t *testing.T) {
		_, err := router.readClerkAppKey("demo")

		require.ErrorIs(t, err, ErrClerkApplicationUnknown)
		assert.Contains(t, err.Error(), "empty")
	})
}

// Kubernetes projects a Secret as a ..data symlink beside a timestamped
// directory. Listing those as if they were applications would tell an operator
// to name something that is not one.
func TestMountedApplicationsSkipsKubernetesProjectionEntries(t *testing.T) {
	keyDir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(keyDir, "kaiten"), []byte("sk"), 0o600))
	require.NoError(t, os.Mkdir(filepath.Join(keyDir, "..2026_08_30_10_00_00.123"), 0o700))
	require.NoError(t, os.WriteFile(filepath.Join(keyDir, "..data"), []byte("x"), 0o600))

	assert.Equal(t, "kaiten", mountedNames(keyDir))
}

func TestMountedApplicationsReportsAnEmptyOrUnreadableDirectory(t *testing.T) {
	assert.Equal(t, "none", mountedNames(t.TempDir()))
	assert.Equal(t, "unreadable", mountedNames(filepath.Join(t.TempDir(), "absent")))
}

// testZone is a deployment zone declaring both routing keys, for the tests that
// are about something other than routing.
func testZone() sdk.DeploymentZone {
	return zone("kaiten", map[string]interface{}{
		ClerkApplicationMetadataKey: "kaiten",
		SvixEnvironmentMetadataKey:  "kaiten",
	})
}
