package config_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/config"
)

const connectionString = "postgres://saas:saas@localhost:5432/saas?sslmode=disable"

// isolate makes a test independent of the machine it runs on: no inherited
// SAAS_API_*/LOG_*/SVIX/KAITEN variable, and no config.{yaml,yml,toml,json} in
// the working directory, either of which would otherwise decide the result.
func isolate(t *testing.T) {
	t.Helper()

	for _, name := range []string{
		config.FileEnvVar, config.DirEnvVar,
		"SAAS_API_LISTEN_PORT", "SAAS_API_DATABASE_CONNECTION_STRING",
		"KAITEN_API_URL", "KAITEN_PLATFORM_API_URL",
		"SAAS_API_DOGFOODING_TOKEN_FILE", "SAAS_API_ONBOARDING_KBK_TOKEN_FILE",
		"SAAS_API_CLERK_DELETE_TOKEN_FILE", "SAAS_API_CLERK_APPLICATION_KEY_DIR",
		"SAAS_API_CLERK_APPLICATION_BY_ZONE", "SVIX_API_KEY",
		"SAAS_API_ONBOARDING_SVIX_SIGNING_SECRET_PATH", "SAAS_API_PLAN_BILLING_ENABLED",
		"SAAS_API_BETA_FEATURES_ENABLED",
		"SAAS_API_WEBHOOKS_SVIX_SIGNING_SECRET_PATH",
		"SAAS_API_CLERK_WEBHOOK_SVIX_SIGNING_SECRET_PATH",
		"SAAS_API_ONBOARDING_CHECKOUT_ZONE_SLUG", "SAAS_API_ONBOARDING_CHECKOUT_CLEANUP_AFTER",
		"SAAS_API_ONBOARDING_CHECKOUT_SWEEP_INTERVAL",
		"LOG_LEVEL", "LOG_FORMAT",
	} {
		t.Setenv(name, "")
		require.NoError(t, os.Unsetenv(name))
	}

	// Discovery searches DirEnvVar, so pointing it at an empty directory is how
	// "no file" is stated without depending on the repository's own contents.
	t.Setenv(config.DirEnvVar, t.TempDir())
}

// minimum sets the four settings LoadConfig refuses to start without, so a test
// about anything else does not have to restate them.
func minimum(t *testing.T) {
	t.Helper()

	isolate(t)
	t.Setenv("SAAS_API_LISTEN_PORT", "8080")
	t.Setenv("SAAS_API_DATABASE_CONNECTION_STRING", connectionString)
	t.Setenv("KAITEN_API_URL", "http://envoy/api")
	t.Setenv("SAAS_API_DOGFOODING_TOKEN_FILE", "/var/run/secrets/dogfooding/token")
}

// unsetDogfoodingToken removes what minimum() sets, since the environment beats
// the file and demo defaults on -- so the minimum config legitimately carries
// this credential, and a test about its absence has to take it away.
func unsetDogfoodingToken(t *testing.T) {
	t.Helper()

	require.NoError(t, os.Unsetenv("SAAS_API_DOGFOODING_TOKEN_FILE")) //nolint:usetesting // t.Setenv cannot unset
}

// write puts body in a file of its own and names it, so the test states the
// format it means rather than relying on discovery order.
func write(t *testing.T, name, body string) {
	t.Helper()

	path := filepath.Join(t.TempDir(), name)
	require.NoError(t, os.WriteFile(path, []byte(body), 0o600))
	t.Setenv(config.FileEnvVar, path)
}

func TestLoadsEveryFormat(t *testing.T) {
	for name, body := range map[string]string{
		"config.yaml": `
server:
  listen_port: 9090
database:
  connection_string: ` + connectionString + `
kaiten:
  api_url: http://envoy/api
  dogfooding_token_file: /tokens/dogfooding
logging:
  level: debug
`,
		"config.toml": `
[server]
listen_port = 9090
[database]
connection_string = "` + connectionString + `"
[kaiten]
api_url = "http://envoy/api"
dogfooding_token_file = "/tokens/dogfooding"
[logging]
level = "debug"
`,
		"config.json": `{
  "server": {"listen_port": 9090},
  "database": {"connection_string": "` + connectionString + `"},
  "kaiten": {"api_url": "http://envoy/api", "dogfooding_token_file": "/tokens/dogfooding"},
  "logging": {"level": "debug"}
}`,
	} {
		t.Run(name, func(t *testing.T) {
			isolate(t)
			write(t, name, body)

			cfg, err := config.LoadConfig()
			require.NoError(t, err)

			assert.EqualValues(t, 9090, cfg.Server.ListenPort)
			assert.Equal(t, connectionString, cfg.Database.ConnectionString)
			assert.Equal(t, "http://envoy/api", cfg.Kaiten.APIURL)
			assert.Equal(t, "/tokens/dogfooding", cfg.Kaiten.DogfoodingTokenFile)
			assert.Equal(t, "debug", cfg.Logging.Level)
			// Untouched by the file, so still the default -- which is the half
			// of precedence a file test usually forgets to assert.
			assert.Equal(t, "json", cfg.Logging.Format)
		})
	}
}

// TestNoFileIsNotAnError is the assertion that keeps BindEnv where it is.
// viper's AutomaticEnv only feeds keys it already knows, so an environment-only
// deployment loaded through it comes back entirely zero-valued -- and every
// deployment that predates the config file is environment-only.
func TestNoFileIsNotAnError(t *testing.T) {
	minimum(t)
	t.Setenv("SVIX_API_KEY", "svix-key")

	cfg, err := config.LoadConfig()
	require.NoError(t, err)

	assert.EqualValues(t, 8080, cfg.Server.ListenPort)
	assert.Equal(t, connectionString, cfg.Database.ConnectionString)
	assert.Equal(t, "svix-key", cfg.Svix.APIKey)
}

func TestANamedFileMustExist(t *testing.T) {
	minimum(t)
	t.Setenv(config.FileEnvVar, filepath.Join(t.TempDir(), "not-here.yaml"))

	_, err := config.LoadConfig()
	require.Error(t, err)
	assert.Contains(t, err.Error(), config.FileEnvVar,
		"somebody named this file; the error has to say which setting named it")
}

func TestEnvironmentBeatsTheFile(t *testing.T) {
	minimum(t)
	write(t, "config.yaml", "logging:\n  level: debug\n  format: text\n")
	t.Setenv("LOG_LEVEL", "error")

	cfg, err := config.LoadConfig()
	require.NoError(t, err)

	assert.Equal(t, "error", cfg.Logging.Level, "the variable has to win")
	assert.Equal(t, "text", cfg.Logging.Format, "and win only where it was set")
}

func TestDefaultsFillWhatNobodySet(t *testing.T) {
	minimum(t)

	cfg, err := config.LoadConfig()
	require.NoError(t, err)

	assert.Equal(t, "warn", cfg.Logging.Level)
	assert.Equal(t, "json", cfg.Logging.Format)
	assert.Equal(t, "/var/run/secrets/kaiten/clerk-application-keys", cfg.Clerk.ApplicationKeyDir)
	assert.Equal(t, "/var/run/secrets/kaiten/svix-signing/signingSecret", cfg.Svix.OnboardingSigningSecretPath)
}

// TestRefusesAKeyNothingReads is why the load is UnmarshalExact. A file is the
// one channel where a typo looks like a setting: it renders, it mounts, it
// parses, and the real setting sits at its default in production while the
// values file says otherwise.
func TestRefusesAKeyNothingReads(t *testing.T) {
	minimum(t)
	write(t, "config.yaml", "kaiten:\n  api_urls: http://envoy/api\n")

	_, err := config.LoadConfig()
	require.Error(t, err)
	assert.Contains(t, err.Error(), "api_urls", "the error has to name the key that is not a setting")
}

// The loader no longer expands ${VAR} in a file: every credential this process
// reads is either an environment variable or a path to a mounted Secret file,
// never a value templated into config.yaml (see config.example.yaml), so there
// is nothing left to intercept a value for before viper parses it. A file value
// is just a string, ${...} included.
func TestFileValuesAreLiteral(t *testing.T) {
	minimum(t)
	// minimum() sets this variable, and the environment beats the file, so
	// without the unset the assertion would hold regardless of what the file
	// said.
	require.NoError(t, os.Unsetenv("SAAS_API_DATABASE_CONNECTION_STRING")) //nolint:usetesting // t.Setenv cannot unset
	write(t, "config.yaml", "database:\n  connection_string: ${A_SECRET_STORE_KEY}\n")

	cfg, err := config.LoadConfig()
	require.NoError(t, err)
	assert.Equal(t, "${A_SECRET_STORE_KEY}", cfg.Database.ConnectionString)
}

func TestRefusesAConfigurationThatCannotRun(t *testing.T) {
	t.Run("names every missing setting, in both vocabularies", func(t *testing.T) {
		isolate(t)

		_, err := config.LoadConfig()
		require.Error(t, err)
		for _, name := range []string{
			"server.listen_port", "SAAS_API_LISTEN_PORT",
			"database.connection_string", "SAAS_API_DATABASE_CONNECTION_STRING",
			"kaiten.api_url", "KAITEN_API_URL",
			"kaiten.dogfooding_token_file", "SAAS_API_DOGFOODING_TOKEN_FILE",
		} {
			assert.Contains(t, err.Error(), name)
		}
	})

	t.Run("whitespace is not a value", func(t *testing.T) {
		minimum(t)
		t.Setenv("KAITEN_API_URL", "   \n")

		_, err := config.LoadConfig()
		require.Error(t, err)
		assert.Contains(t, err.Error(), "kaiten.api_url",
			"a Secret mounted as a file ordinarily arrives with a trailing newline")
	})

	t.Run("out of range", func(t *testing.T) {
		minimum(t)
		t.Setenv("LOG_LEVEL", "verbose")

		_, err := config.LoadConfig()
		require.Error(t, err)
		assert.Contains(t, err.Error(), "debug, info, warn, error")
	})
}

// TestKeepsNoZoneToApplicationMapping guards the removal of
// clerk.application_by_zone rather than its behaviour.
//
// That setting described every fleet a second time -- once as a deployment zone
// in kaiten, once here -- and the binding now lives on the zone's own row (see
// onboarding.ClerkApplicationMetadataKey). Reintroducing it would put the two
// descriptions back in a position to disagree, and the disagreement is silent
// until a customer's onboarding lands in the wrong Clerk tenant.
//
// The loader refuses the key outright rather than ignoring it, which is the
// behaviour worth pinning: a chart or an operator still carrying the old
// mapping stops the process at startup, naming the key, instead of running with
// a setting that no longer does anything and a zone routing they think is
// configured here.
func TestKeepsNoZoneToApplicationMapping(t *testing.T) {
	t.Run("the key is refused, not ignored", func(t *testing.T) {
		minimum(t)
		write(t, "config.yaml", "clerk:\n  application_by_zone:\n    kaiten: kaiten\n")

		_, err := config.LoadConfig()

		require.Error(t, err)
		assert.Contains(t, err.Error(), "application_by_zone",
			"the error has to name the key, or nobody knows which line to delete")
	})

	t.Run("the key directory is the only clerk routing left", func(t *testing.T) {
		minimum(t)

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.Equal(t, "/var/run/secrets/kaiten/clerk-application-keys", cfg.Clerk.ApplicationKeyDir)
	})
}

// Onboarding defaults ON, and the direction is the whole point.
//
// Forgetting to disable it on a fleet fails that deployment at startup, loudly,
// because onboarding refuses to start half-configured. Forgetting to ENABLE it
// on the vendor's own deployment would silently stop onboarding customers, and
// nothing would say so until one did not arrive. A default of false would
// choose the silent failure.
func TestOnboardingIsEnabledUnlessTurnedOff(t *testing.T) {
	t.Run("unset means on", func(t *testing.T) {
		minimum(t)

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.True(t, cfg.Onboarding.Enabled,
			"defaulting this off would make a forgotten flag a silent outage rather than a startup failure")
	})

	t.Run("a fleet turns it off in the file", func(t *testing.T) {
		minimum(t)
		write(t, "config.yaml", "onboarding:\n  enabled: false\n")

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.False(t, cfg.Onboarding.Enabled)
	})

	t.Run("and from the environment", func(t *testing.T) {
		minimum(t)
		t.Setenv("SAAS_API_ONBOARDING_ENABLED", "false")

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.False(t, cfg.Onboarding.Enabled)
	})
}

// The demo module and its credential are one switch, because nothing else uses
// either: every reference to the flag checker outside its own package is inside
// internal/modules/demo. A deployment without the module has no use for the
// credential -- which is a statement about the MODULE, not about the fleet:
// where flags are read from is Kaiten.ControlPlaneAPIURL's business, tested below.
//
// The conditional is enforced in code rather than by a `required_if` tag, and
// this is the test that would catch it silently doing nothing --
// go-playground/validator resolves that tag's field reference inside the struct
// being validated, so a rule spanning two of Config's fields never fires.
func TestDogfoodingCredentialIsRequiredOnlyWhenDemoIsOn(t *testing.T) {
	t.Run("demo on without a credential is refused, and says what to do", func(t *testing.T) {
		minimum(t)
		unsetDogfoodingToken(t)
		write(t, "config.yaml", "demo:\n  enabled: true\n")

		_, err := config.LoadConfig()

		require.Error(t, err, "a required_if tag that never fires would let this through")
		assert.Contains(t, err.Error(), "dogfooding_token_file")
		assert.Contains(t, err.Error(), "demo.enabled=false",
			"the error has to name the way out, or the reader adds a credential they do not need")
	})

	t.Run("demo off needs no credential at all", func(t *testing.T) {
		minimum(t)
		unsetDogfoodingToken(t)
		write(t, "config.yaml", "demo:\n  enabled: false\n")

		cfg, err := config.LoadConfig()

		require.NoError(t, err, "requiring a credential no module reads would make a webhooks-only deployment undeployable")
		assert.False(t, cfg.Demo.Enabled)
		assert.Empty(t, cfg.Kaiten.DogfoodingTokenFile)
	})

	t.Run("demo defaults on, so an existing deployment is unchanged", func(t *testing.T) {
		minimum(t)

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.True(t, cfg.Demo.Enabled)
	})
}

// Serving webhooks is reading licences: every webhooks route checks the caller's
// on the control plane, with the same credential the demo module uses. A
// deployment that serves them without one could only refuse every request, so it
// does not start, and the error names the way out for one that serves none.
func TestDogfoodingCredentialIsRequiredWhileWebhooksAreServed(t *testing.T) {
	t.Run("webhooks without a credential are refused, and the error says what to do", func(t *testing.T) {
		minimum(t)
		unsetDogfoodingToken(t)
		t.Setenv("SVIX_API_KEY", "testsk_svix")
		write(t, "config.yaml", "demo:\n  enabled: false\n")

		_, err := config.LoadConfig()

		require.Error(t, err)
		assert.Contains(t, err.Error(), "dogfooding_token_file")
		assert.Contains(t, err.Error(), "svix.api_key")
	})

	t.Run("webhooks with a credential start", func(t *testing.T) {
		minimum(t)
		t.Setenv("SVIX_API_KEY", "testsk_svix")
		write(t, "config.yaml", "demo:\n  enabled: false\n")

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.Equal(t, "/var/run/secrets/dogfooding/token", cfg.Kaiten.DogfoodingTokenFile)
	})
}

// The beta settings read the flag and write the organization's instance on the
// control plane with the dogfooding credential, and are off unless turned on.
func TestDogfoodingCredentialIsRequiredWhileBetaFeaturesAreServed(t *testing.T) {
	t.Run("off by default", func(t *testing.T) {
		minimum(t)

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.False(t, cfg.BetaFeatures.Enabled)
	})

	t.Run("on without a credential is refused", func(t *testing.T) {
		minimum(t)
		unsetDogfoodingToken(t)
		write(t, "config.yaml", "demo:\n  enabled: false\nbeta_features:\n  enabled: true\n")

		_, err := config.LoadConfig()

		require.Error(t, err)
		assert.Contains(t, err.Error(), "dogfooding_token_file")
		assert.Contains(t, err.Error(), "beta_features.enabled")
	})

	t.Run("on with a credential starts", func(t *testing.T) {
		minimum(t)
		t.Setenv("SAAS_API_BETA_FEATURES_ENABLED", "true")

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.True(t, cfg.BetaFeatures.Enabled)
	})
}

// The two licences a demo organization is moved between: none by default, which
// moves nothing, and otherwise both, told apart.
func TestDemoLicences(t *testing.T) {
	const base, demo = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
	load := func(t *testing.T, yaml string) (*config.Config, error) {
		t.Helper()
		minimum(t)
		write(t, "config.yaml", yaml)
		return config.LoadConfig()
	}

	cfg, err := load(t, "demo:\n  enabled: true\n")
	require.NoError(t, err)
	assert.False(t, cfg.Demo.MovesLicenses())

	cfg, err = load(t, "demo:\n  base_license_id: "+base+"\n  license_id: "+demo+"\n")
	require.NoError(t, err)
	assert.True(t, cfg.Demo.MovesLicenses())

	for yaml, says := range map[string]string{
		"demo:\n  license_id: " + demo + "\n":                                  "SAAS_API_DEMO_BASE_LICENSE_ID",
		"demo:\n  base_license_id: " + base + "\n":                             "SAAS_API_DEMO_LICENSE_ID",
		"demo:\n  base_license_id: " + base + "\n  license_id: " + base + "\n": "names the same licence",
		"demo:\n  base_license_id: " + base + "\n  license_id: kaiten-demo\n":  "must be the id of a licence",
	} {
		_, err := load(t, yaml)
		require.ErrorContains(t, err, says)
	}
}

// Asking for a demo organization is off by default, and needs somewhere to put
// it: the base licence, and the demo one for its data.
func TestDemoActivation(t *testing.T) {
	const licences = "  base_license_id: 11111111-1111-4111-8111-111111111111\n  license_id: 22222222-2222-4222-8222-222222222222\n"
	for yaml, starts := range map[string]bool{
		"demo:\n  activation_enabled: true\n" + licences:                   true,
		"demo:\n  activation_enabled: true\n":                              false,
		"demo:\n  enabled: false\n  activation_enabled: true\n" + licences: false,
	} {
		minimum(t)
		write(t, "config.yaml", yaml)
		cfg, err := config.LoadConfig()
		if starts {
			require.NoError(t, err)
			assert.True(t, cfg.Demo.ActivationEnabled)
			continue
		}
		require.ErrorContains(t, err, "SAAS_API_DEMO_ACTIVATION_ENABLED")
	}

	minimum(t)
	write(t, "config.yaml", "demo:\n"+licences)
	cfg, err := config.LoadConfig()
	require.NoError(t, err)
	assert.False(t, cfg.Demo.ActivationEnabled)
}

// Which kaiten the flags come from is not the same question as which kaiten this
// deployment serves, and conflating them is a silent failure rather than a loud
// one: a lookup sent to the wrong installation finds nothing, and a not-found
// flag reads as its default.
//
// The flags are defined in the control plane's Dogfooding organization and the
// credential is scoped to that organization, so both belong to the control
// plane -- while APIURL is this deployment's own address. The two coincide on
// the vendor's deployment and nowhere else.
func TestFlagsComeFromTheControlPlaneRatherThanFromWhoeverIsAsking(t *testing.T) {
	t.Run("a deployment that names a control plane asks that one", func(t *testing.T) {
		kaiten := config.Kaiten{
			APIURL:           "https://fleet.example.invalid/api",
			DogfoodingAPIURL: "https://control-plane.example.invalid/api",
		}

		assert.Equal(t, "https://control-plane.example.invalid/api", kaiten.ControlPlaneAPIURL(),
			"a fleet must not evaluate flags against itself, where they are not defined")
	})

	t.Run("a deployment that names none asks itself", func(t *testing.T) {
		kaiten := config.Kaiten{APIURL: "https://control-plane.example.invalid/api"}

		assert.Equal(t, "https://control-plane.example.invalid/api", kaiten.ControlPlaneAPIURL(),
			"the vendor deployment IS the control plane, so the fallback has to keep working unconfigured")
	})
}

// An exporter with nowhere to send is the failure this guards, and it is a
// quiet one: the SDK builds happily, batches spans toward an endpoint that
// never resolves, and the process looks instrumented while the backend stays
// empty. Refusing at load is what turns it into something an operator sees.
func TestAnEnabledExporterMustHaveSomewhereToSend(t *testing.T) {
	t.Run("enabled without an endpoint is refused", func(t *testing.T) {
		minimum(t)
		write(t, "config.yaml", "otel:\n  enabled: true\n")

		_, err := config.LoadConfig()

		require.Error(t, err)
		assert.Contains(t, err.Error(), "otel.endpoint")
		assert.Contains(t, err.Error(), "metrics_endpoint",
			"the error also has to mention the setting whose absence is silent")
	})

	t.Run("enabled with an endpoint loads", func(t *testing.T) {
		minimum(t)
		write(t, "config.yaml", "otel:\n  enabled: true\n  endpoint: otlp.example:4318\n")

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.True(t, cfg.Otel.Enabled)
		assert.Equal(t, "otlp.example:4318", cfg.Otel.Endpoint)
	})

	t.Run("disabled needs nothing, which is what keeps it off by default", func(t *testing.T) {
		minimum(t)

		cfg, err := config.LoadConfig()

		require.NoError(t, err)
		assert.False(t, cfg.Otel.Enabled)
	})
}

// The metrics endpoint does not fall back to the traces endpoint, and this
// pins that rather than leaving it to a comment. Reusing one for the other
// posts metrics to a service that may serve /v1/traces only -- which is why
// the fallback was never added -- so the cost of the safety is that metrics
// are absent unless asked for by name.
func TestMetricsEndpointIsSeparateFromTheTracesEndpoint(t *testing.T) {
	minimum(t)
	write(t, "config.yaml", "otel:\n  enabled: true\n  endpoint: otlp.example:4318\n")

	cfg, err := config.LoadConfig()

	require.NoError(t, err)
	assert.Empty(t, cfg.Otel.MetricsEndpoint,
		"a fallback here would silently post metrics wherever traces go")
}

// The credential never belongs in the configuration file: the chart renders
// that file into a ConfigMap. The environment is the only channel for it.
func TestTheExporterCredentialArrivesFromTheEnvironment(t *testing.T) {
	minimum(t)
	t.Setenv("OTEL_EXPORTER_OTLP_AUTHORIZATION", "a-bare-token")
	write(t, "config.yaml", "otel:\n  enabled: true\n  endpoint: otlp.example:4318\n")

	cfg, err := config.LoadConfig()

	require.NoError(t, err)
	assert.Equal(t, "a-bare-token", cfg.Otel.Authorization,
		"sent verbatim: a collector with an empty bearertokenauth scheme wants the bare token")
}
