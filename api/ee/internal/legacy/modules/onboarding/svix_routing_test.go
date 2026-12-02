package onboarding

import (
	"os"
	"path/filepath"
	"testing"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSvixEnvironmentForZone(t *testing.T) {
	router := newSvixRouter(t.TempDir())

	tests := []struct {
		name        string
		zone        sdk.DeploymentZone
		expected    string
		expectedErr error
	}{
		{
			name:     "a zone routes to the environment its metadata declares",
			zone:     zone("kaiten", map[string]interface{}{SvixEnvironmentMetadataKey: "kaiten"}),
			expected: "kaiten",
		},
		{
			name:     "surrounding whitespace is not part of the name",
			zone:     zone("kaiten", map[string]interface{}{SvixEnvironmentMetadataKey: "  kaiten  "}),
			expected: "kaiten",
		},
		{
			// The Clerk half being present is not the Svix half being present.
			// A zone half-declared is the likeliest mistake here, since the two
			// keys are set together on the same row.
			name:        "declaring only the Clerk application is refused",
			zone:        zone("kaiten", map[string]interface{}{ClerkApplicationMetadataKey: "kaiten"}),
			expectedErr: ErrZoneSvixUnmapped,
		},
		{
			name:        "a zone carrying no metadata at all is refused",
			zone:        zone("bare", nil),
			expectedErr: ErrZoneSvixUnmapped,
		},
		{
			name:        "a zone carrying empty metadata is refused",
			zone:        zone("empty", map[string]interface{}{}),
			expectedErr: ErrZoneSvixUnmapped,
		},
		{
			name:        "a declaration that is not a string is refused",
			zone:        zone("wrongtype", map[string]interface{}{SvixEnvironmentMetadataKey: 42}),
			expectedErr: ErrZoneSvixUnmapped,
		},
		{
			name:        "a blank declaration is refused",
			zone:        zone("blank", map[string]interface{}{SvixEnvironmentMetadataKey: "   "}),
			expectedErr: ErrZoneSvixUnmapped,
		},
		{
			name:        "a name that would escape the key directory is refused",
			zone:        zone("traversal", map[string]interface{}{SvixEnvironmentMetadataKey: "../../../etc/passwd"}),
			expectedErr: ErrZoneSvixUnmapped,
		},
		{
			name:        "a name that is not the mounted file's shape is refused",
			zone:        zone("shouty", map[string]interface{}{SvixEnvironmentMetadataKey: "Kaiten"}),
			expectedErr: ErrZoneSvixUnmapped,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			environment, err := router.svixEnvironmentForZone(test.zone)

			if test.expectedErr != nil {
				require.ErrorIs(t, err, test.expectedErr)
				assert.Empty(t, environment)

				return
			}

			require.NoError(t, err)
			assert.Equal(t, test.expected, environment)
		})
	}
}

// Same guard as the Clerk application name, and for the same reason: the value
// comes from a row an operator edits and is joined onto a filesystem path.
func TestSvixEnvironmentRefusesNamesThatAreNotPlainNames(t *testing.T) {
	for _, name := range []string{"../kbk", "/etc/passwd", "kaiten/../kbk", ".hidden", "-leading", "has space", "UPPER"} {
		t.Run(name, func(t *testing.T) {
			_, err := newSvixRouter(t.TempDir()).
				svixEnvironmentForZone(zone("z", map[string]interface{}{SvixEnvironmentMetadataKey: name}))

			require.ErrorIs(t, err, ErrZoneSvixUnmapped)
		})
	}
}

// The zone that stalled and the key to set on it both have to survive into the
// message: this is the error an operator meets when onboarding stops.
func TestSvixEnvironmentSaysWhichZoneAndWhatToSet(t *testing.T) {
	_, err := newSvixRouter(t.TempDir()).
		svixEnvironmentForZone(zone("staging", map[string]interface{}{"region": "eu-west-1"}))

	require.Error(t, err)
	assert.Contains(t, err.Error(), "staging", "the zone that stalled")
	assert.Contains(t, err.Error(), SvixEnvironmentMetadataKey, "the key to set on it")
	assert.Contains(t, err.Error(), "region", "the metadata it does carry, so a typo is visible")
}

func TestReadEnvironmentKey(t *testing.T) {
	keyDir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(keyDir, "kaiten"), []byte("  testsk_kaiten\n"), 0o600))
	require.NoError(t, os.WriteFile(filepath.Join(keyDir, "demo"), []byte("   \n"), 0o600))

	router := newSvixRouter(keyDir)

	t.Run("a mounted key is read and trimmed", func(t *testing.T) {
		key, err := router.readEnvironmentKey("kaiten")

		require.NoError(t, err)
		assert.Equal(t, "testsk_kaiten", key)
	})

	t.Run("an unmounted environment is an error naming what IS mounted", func(t *testing.T) {
		_, err := router.readEnvironmentKey("missing")

		require.ErrorIs(t, err, ErrSvixEnvironmentUnknown)
		assert.Contains(t, err.Error(), "missing", "the environment that was asked for")
		assert.Contains(t, err.Error(), "kaiten", "and the ones a zone could have named instead")
		assert.Contains(t, err.Error(), "demo")
	})

	t.Run("an empty key is an error rather than an anonymous svix client", func(t *testing.T) {
		_, err := router.readEnvironmentKey("demo")

		require.ErrorIs(t, err, ErrSvixEnvironmentUnknown)
		assert.Contains(t, err.Error(), "empty")
	})
}

// The two routers read the same row and must not disagree about which names are
// acceptable: a zone valid for one and refused by the other would onboard half
// a customer.
func TestBothRoutersAgreeOnWhatIsAValidName(t *testing.T) {
	for _, name := range []string{"kaiten", "demo", "partner-eu", "fleet_2"} {
		clerkName, clerkErr := clerkApplicationFromZone(
			zone("z", map[string]interface{}{ClerkApplicationMetadataKey: name}))
		svixName, svixErr := svixEnvironmentFromZone(
			zone("z", map[string]interface{}{SvixEnvironmentMetadataKey: name}))

		require.NoError(t, clerkErr, name)
		require.NoError(t, svixErr, name)
		assert.Equal(t, clerkName, svixName)
	}

	for _, name := range []string{"../escape", "UPPER", "", "  "} {
		_, clerkErr := clerkApplicationFromZone(
			zone("z", map[string]interface{}{ClerkApplicationMetadataKey: name}))
		_, svixErr := svixEnvironmentFromZone(
			zone("z", map[string]interface{}{SvixEnvironmentMetadataKey: name}))

		require.Error(t, clerkErr, name)
		require.Error(t, svixErr, name)
	}
}

// kbk is refused as a CLERK application because onboarding must never create a
// customer organization in the vendor's own tenant. There is no equivalent
// reserved Svix environment: KbK's environment is reached through
// SVIX_API_KEY, never through this directory, so naming one here cannot
// collide with it.
func TestSvixEnvironmentHasNoReservedName(t *testing.T) {
	environment, err := newSvixRouter(t.TempDir()).
		svixEnvironmentForZone(zone("z", map[string]interface{}{SvixEnvironmentMetadataKey: KbKClerkApplication}))

	require.NoError(t, err)
	assert.Equal(t, KbKClerkApplication, environment)
}
