// Package config loads saas-api's configuration: an optional file -- YAML, TOML
// or JSON -- with environment variables over the top.
//
// Everything a setting is, is one row of the settings table below: its dotted
// key, the variable that sets it, and its default if it has one. viper does the
// rest -- format detection, coercion, precedence -- and go-playground/validator
// says what a usable value looks like, in a tag next to the field it constrains.
package config

import (
	"errors"
	"fmt"
	"os"
	"reflect"
	"sort"
	"strings"
	"time"

	"github.com/go-playground/validator/v10"
	"github.com/go-viper/mapstructure/v2"
	"github.com/joho/godotenv"
	"github.com/spf13/viper"
)

// Config is everything this process needs to start.
//
// Required-ness is a tag on the field rather than a check written out below,
// because it is a property of the finished configuration and not of where a
// value came from: a file carrying the two kaiten URLs and a deployment carrying
// its own port and credentials is an ordinary split, and nothing here cares
// which half supplied what.
//
// Four settings are required, and only four: a port, a database, kaiten's API,
// and the credential every request path needs. The settings whose comments call
// them "required in practice" -- the KbK token file when SvixAPIKey is set, the
// Platform API URL when ClerkDeleteTokenFile is -- stay unmarked. The module that
// needs one refuses to register without it, and that check knows something this
// one does not: whether the module was asked for at all.
type Config struct {
	Server       Server
	Database     Database
	Kaiten       Kaiten
	Clerk        Clerk
	Svix         Svix
	Demo         Demo
	PlanBilling  PlanBilling  `mapstructure:"plan_billing"`
	BetaFeatures BetaFeatures `mapstructure:"beta_features"`
	Onboarding   Onboarding
	Otel         Otel
	Logging      Logging
}

// Otel is the OpenTelemetry export configuration: where traces and metrics go,
// and how this process authenticates to whatever receives them.
//
// saas-api emitted neither until now. It has always imported otelcommon -- but
// only NewLogger, which formats slog to stdout. otelcommon.InitTracer, which
// kaiten's own server and seeder both call, was never called here, so every
// exporter setting was a setting nothing read.
type Otel struct {
	Enabled bool

	// Endpoint receives traces, as host:port -- no scheme. Required when
	// Enabled: an exporter with nowhere to send is not a working default, it is
	// a batch queue that fills and drops.
	Endpoint string

	// MetricsEndpoint receives metrics, and is deliberately NOT defaulted to
	// Endpoint.
	//
	// The two have historically been different services: Endpoint has pointed at
	// Jaeger, which serves /v1/traces and nothing else, so reusing it for metrics
	// would post them somewhere that 404s. Where one collector serves both --
	// as the ClickStack collector does -- set both to the same value.
	//
	// Empty means metrics are not exported at all. That is quiet by design, and
	// worth knowing: a deployment that sets Endpoint alone gets traces and
	// silently no metrics.
	MetricsEndpoint string `mapstructure:"metrics_endpoint"`

	// ServiceName is what this process is called in the telemetry backend. It
	// wants to distinguish DEPLOYMENTS, not just binaries -- two installations
	// both reporting "saas-api" are indistinguishable in a shared backend.
	ServiceName string `mapstructure:"service_name"`

	// Insecure sends over plaintext HTTP instead of TLS. Correct when the hop is
	// inside a private network that terminates no TLS -- a PrivateLink endpoint
	// onto a plain-TCP NLB, say -- and wrong everywhere else.
	Insecure bool

	// Authorization is the credential the receiving collector demands, sent
	// verbatim as the Authorization header. Verbatim matters: a collector whose
	// bearertokenauth extension has an empty scheme wants the bare token, and a
	// "Bearer " prefix added here would be rejected.
	//
	// SECRET, so it comes from the environment rather than from the
	// configuration file: the chart renders that file into a ConfigMap.
	Authorization string

	// TracesSamplingRatio is the head sampling probability, clamped to [0,1].
	TracesSamplingRatio float64 `mapstructure:"traces_sampling_ratio"`
}

// Demo gates the demo-sandbox module and, with it, the flag checker.
//
// They go together because nothing else uses the checker: every reference to it
// outside its own package is inside internal/modules/demo. Off, this deployment
// registers no /api/demo, evaluates no flags, and needs no kaiten credential of
// its own.
type Demo struct {
	Enabled bool `mapstructure:"enabled"`

	// BaseLicenseID and LicenseID are the ids, on the control plane, of the two
	// licences a demo organization is moved between: the free plan, while it
	// holds no demo data, and the demo licence, sized for the dataset, while it
	// does. An id and not a slug, because an instance names its licence by id
	// and the dogfooding credential reads no licence to look one up by slug.
	//
	// Both or neither. With neither, no licence is ever moved, and seeding runs
	// under whatever licence the organization is on.
	BaseLicenseID string `mapstructure:"base_license_id" validate:"omitempty,uuid"`
	LicenseID     string `mapstructure:"license_id" validate:"omitempty,uuid"`

	// ActivationEnabled lets a customer ask for their demo organization from the
	// console: GET and POST /api/demo/activation. Off by default. It creates
	// instances on the control plane with the dogfooding credential, on
	// BaseLicenseID, so it needs both licences; and it counts on the control
	// plane's onboarding to know the metadata it writes (onboarding.DemoMetadata),
	// so the vendor deployment is upgraded before this is turned on.
	ActivationEnabled bool `mapstructure:"activation_enabled"`
}

// MovesLicenses reports whether demo organizations are moved between the two
// licences.
func (d Demo) MovesLicenses() bool { return d.BaseLicenseID != "" && d.LicenseID != "" }

// PlanBilling gates the console's Plan & usage page on this deployment (billing
// spec §17.2 #16, V31-47): POST /api/plan/session, which mints a KbK customer
// session (kst_) for the caller's own organization, behind the KbK flag
// plan-billing.
//
// Off by default. It reads the plan-billing flag and mints the session with the
// dogfooding credential, which must then hold write:customer_sessions: the KbK
// bootstrap adds it to the credential of every fleet declared with
// customerSessions: true in its chart's `fleets`.
type PlanBilling struct {
	Enabled bool `mapstructure:"enabled"`
}

// BetaFeatures gates the console's beta settings on this deployment: PUT
// /api/beta-features/{flagSlug}, which turns one of Kaiten's public or open
// betas on or off for the caller's own organization by moving the flag's slug
// between the betaOptIn and betaOptOut lists of its KbK instance.
//
// Off by default. It reads the flag and writes the instance with the
// dogfooding credential, which must then hold read:feature_flags and
// write:instances: a fleet's zone credential and this service's own KbK
// credential both do.
type BetaFeatures struct {
	Enabled bool `mapstructure:"enabled"`
}

// Onboarding gates the module that provisions a newly created instance's SaaS
// plumbing.
type Onboarding struct {
	// Enabled registers POST /onboarding and the module behind it.
	//
	// It exists because onboarding and outboundwebhooks are two different jobs
	// that happened to share one switch. Both used to register together on
	// Svix.APIKey alone, which is right for the deployment that SELLS Kaiten --
	// it both serves its own webhooks and onboards its customers -- and wrong
	// for a fleet, which serves webhooks for its own customers and onboards
	// nobody. A fleet had to fully configure an endpoint it must never receive:
	// a live POST /onboarding whose only trust boundary is a signing secret,
	// on a deployment where nothing should ever call it.
	//
	// Defaults to true, and the direction is deliberate. Forgetting to disable
	// it on a fleet fails that deployment at startup, loudly, because
	// onboarding refuses to start half-configured. Forgetting to ENABLE it on
	// the vendor's deployment would silently stop onboarding customers, and
	// nothing would say so until one did not arrive.
	Enabled bool `mapstructure:"enabled"`

	// CheckoutZoneSlug turns on provisioning from kaiten.sh's anonymous
	// checkout (billing spec §18.2 rule 7): the KbK deployment zone a new
	// self-serve organization's instance is given, which names the Clerk
	// application and the Svix environment its tenant is created in. Empty
	// leaves com.kaiten.checkout_session.v1.completed unhandled.
	//
	// A setting rather than a constant because which fleet hosts a self-serve
	// organization is the vendor's call, not this code's: demo is where a
	// customer evaluates, kaiten where one runs (kbkbootstrap.Zones).
	CheckoutZoneSlug string `mapstructure:"checkout_zone_slug"`

	// CheckoutCleanupAfter is how long an organization a checkout created
	// waits for its owner to accept the invitation before its subscription,
	// instance, customer and organization are removed: the e-mail of an
	// anonymous checkout is proven by nothing else (§20.7 rule 5).
	CheckoutCleanupAfter time.Duration `mapstructure:"checkout_cleanup_after" validate:"gte=0"`

	// CheckoutSweepInterval is how often the completed checkouts are
	// reconciled: a delivery Svix gave up on is provisioned, and an
	// organization never accepted past CheckoutCleanupAfter is removed.
	CheckoutSweepInterval time.Duration `mapstructure:"checkout_sweep_interval" validate:"gte=0"`
}

type Server struct {
	// ListenPort is the port this process listens on inside its own container --
	// distinct from SAAS_API_PORT (see kaiten's compose.yml), which is the
	// host-facing port Envoy exposes this service on. Envoy's static config
	// targets this container at a fixed internal address (http://saas-api:8080),
	// so this never needs to track the host port.
	ListenPort uint `mapstructure:"listen_port" validate:"required"`
}

type Database struct {
	ConnectionString string `mapstructure:"connection_string" validate:"required"`
}

type Kaiten struct {
	// APIURL is kaiten's own public API base URL. MUST be its Envoy-fronted
	// address (e.g. "http://envoy/api"), never kaiten's bare Service/pod
	// address -- see internal/infrastructure/kaitenclient.
	APIURL string `mapstructure:"api_url" validate:"required"`

	// PlatformAPIURL is kaiten's Platform API base URL -- its second listener,
	// which administers organizations, users, memberships and the
	// organization-scoped credentials themselves (e.g. "http://envoy/api/platform"
	// fronting :3001).
	//
	// A separate setting rather than a path appended to APIURL because the two
	// listeners are separate contracts with separate credential classes: the Core
	// listener refuses a platform credential outright, and the Platform listener
	// serves none of the Core paths.
	//
	// Required for Clerk deletions in the split rollback role only. Unified
	// callbacks use Core's Platform operations in process.
	PlatformAPIURL string `mapstructure:"platform_api_url"`

	// DogfoodingAPIURL is the kaiten whose Dogfooding organization DEFINES the
	// feature flags and holds the licences -- the control plane, which is the
	// vendor's own deployment (KbK). Empty means "the same kaiten as APIURL",
	// which is correct only on KbK itself, where the deployment and the control
	// plane are one.
	//
	// # Why this cannot just be APIURL
	//
	// A flag is looked up by (slug, callerOrgID) and demo-sandbox is defined
	// under KbK's Dogfooding org, so a lookup sent anywhere else cannot find it
	// -- see internal/infrastructure/flagcheck's doc comment. DogfoodingTokenFile
	// is a credential in that same organization, minted by KbK's bootstrap and
	// replicated per fleet, so it authenticates against KbK and nowhere else.
	//
	// The URL and the token therefore have to name the SAME kaiten, and that
	// kaiten is not necessarily this one. A fleet runs its own kaiten at its own
	// address while remaining controlled by KbK -- which is exactly what kaiten
	// itself does one layer down, where a fleet's reporter sets metered.api_url
	// to KbK's address and kaiten's chart refuses the self-pointing pair.
	//
	// Pointing this at the local kaiten does not error. The credential is refused
	// (401) or the flag is simply not found, and a not-found flag evaluates to its
	// default -- so the failure is a feature silently off, which is why the chart
	// refuses the configuration that would produce it rather than leaving it to be
	// noticed.
	DogfoodingAPIURL string `mapstructure:"dogfooding_api_url"`

	// DogfoodingTokenFile is the path to a file containing a Dogfooding-org-scoped
	// kaiten service token, used for the two questions only the control plane can
	// answer about the caller's organization: the demo-sandbox flag check
	// (read:feature_flags -- see internal/infrastructure/flagcheck's own doc comment
	// for why that one check needs a privileged credential while every other
	// saas-api call stays per-caller JWT pass-through) and the licence check in
	// front of the webhooks routes (read:instances -- see
	// internal/infrastructure/entitlementcheck). A fleet's zone token carries both:
	// write:instances implies read:instances in kaiten's own scope check.
	//
	// Required when Demo.Enabled or when Svix.APIKey is set, which is what serves
	// webhooks, and meaningless otherwise: the flag checker and the entitlement
	// checker are the only things that read it.
	//
	// Note what this is NOT saying. A fleet can hold this credential perfectly
	// well -- KbK's bootstrap mints one per fleet and replicates it, and the
	// fleet's own kaiten already uses it to report to KbK. What a fleet cannot do
	// is authenticate it against ITSELF, which is why DogfoodingAPIURL exists.
	//
	// The condition is enforced below rather than by a `required_if` tag.
	// go-playground/validator resolves that tag's field reference within the
	// struct being validated, so `required_if=Demo.Enabled true` on a field of
	// Kaiten names nothing, never fires, and silently drops the requirement --
	// which is worse than the unconditional `required` it replaced.
	DogfoodingTokenFile string `mapstructure:"dogfooding_token_file"`

	// OnboardingKbKTokenFile is the path to a file containing a KbK-org-scoped
	// kaiten service token (write:instances), used ONLY by the onboarding module
	// to rename a newly created instance to the slug its Clerk organization
	// derives to -- see internal/modules/onboarding's instanceService for why that
	// rename exists and why this is a path re-read per call rather than a captured
	// value.
	//
	// Required in practice whenever Svix.APIKey is set, which is what registers
	// the onboarding module: that module refuses to register without it rather
	// than accept an INSTANCE_CREATED it could only half-apply.
	OnboardingKbKTokenFile string `mapstructure:"onboarding_kbk_token_file"`

	// ClerkDeleteTokenFile contains a Platform credential scoped to
	// delete:organizations, delete:memberships and delete:users, used only for
	// Clerk deletion callbacks. Required for unified vendor; optional in split
	// mode, where leaving it unset disables the Clerk receipt route.
	ClerkDeleteTokenFile string `mapstructure:"clerk_delete_token_file"`
}

type Clerk struct {
	// ApplicationKeyDir is the directory containing one Clerk secret key file per
	// Clerk *application*, used by the onboarding module to create a new
	// instance's own Clerk organization in the application that fronts its fleet.
	// Each file is named after the application, not after a deployment zone: two
	// zones can share an application, and a zone never has a Clerk account of its
	// own.
	//
	// WHICH application an instance's organization goes into is not configured
	// here. It is declared on the instance's deployment zone, in that zone's
	// metadata under onboarding.ClerkApplicationMetadataKey -- the fleet's own row
	// in kaiten, provisioned alongside the Clerk application itself. This
	// directory is the set of applications such a declaration may name, which is
	// what keeps a database row able to CHOOSE a Clerk tenant and unable to invent
	// one.
	//
	// This replaced a static application_by_zone map that described every fleet a
	// second time, in a chart value nothing checked against the zones themselves.
	ApplicationKeyDir string `mapstructure:"application_key_dir"`
}

type Svix struct {
	// APIKey authenticates outboundwebhooks against Svix. Optional: unset, that
	// module does not register (see internal/infrastructure/http/server).
	APIKey string `mapstructure:"api_key"`

	// OnboardingSigningSecretPath is a volume-mounted K8s Secret file containing
	// the signing secret for the inbound INSTANCE_CREATED webhook the onboarding
	// module receives. Read fresh on every request (see
	// internal/modules/onboarding's svixVerifier), not cached, so a rotated secret
	// takes effect without a restart.
	//
	// Must already exist and be non-empty before this process starts if APIKey is
	// set (which registers the onboarding module) -- this secret is the module's
	// only trust boundary, so onboarding.NewUseCase refuses to start rather than
	// register a route that would otherwise have nothing valid to verify against.
	OnboardingSigningSecretPath string `mapstructure:"onboarding_signing_secret_path"`

	// EnvironmentKeyDir is the directory containing one Svix API key file per
	// Svix ENVIRONMENT, used by the onboarding module to create a new
	// instance's application in the environment its fleet delivers from.
	//
	// Distinct from APIKey above, and both are needed. APIKey is KbK's OWN
	// credential: the environment this deployment delivers its events into,
	// where its own application lives and where /api/webhooks looks. The
	// directory is the set of OTHER environments it may provision into on a
	// customer's behalf.
	//
	// WHICH one a given instance gets is not configured here. It is declared on
	// that instance's deployment zone, under
	// onboarding.SvixEnvironmentMetadataKey, alongside the Clerk application on
	// the same row -- a fleet's tenancy primitives named together, where they
	// are provisioned together. This directory is the set of environments such
	// a declaration may name, which keeps a database row able to CHOOSE and
	// unable to invent.
	EnvironmentKeyDir string `mapstructure:"environment_key_dir"`

	// WebhooksSigningSecretPath and ClerkWebhookSigningSecretPath back the
	// internal/platform/svixauth ext_authz endpoints Envoy's SecurityPolicy calls
	// before proxying /webhooks/* and /webhooks/clerk/* respectively. Two secrets
	// rather than one because Clerk signs with its own, and a single secret would
	// make either endpoint accept the other's deliveries. Both optional: unset,
	// that ext_authz route does not register.
	WebhooksSigningSecretPath     string `mapstructure:"webhooks_signing_secret_path"`
	ClerkWebhookSigningSecretPath string `mapstructure:"clerk_webhook_signing_secret_path"`
}

type Logging struct {
	Level  string `validate:"oneof=debug info warn error"`
	Format string `validate:"oneof=json text"`
}

// settings is the whole of what a setting is: the key it takes in a file, the
// variable that overrides it, and its default if it has one. Adding a setting is
// adding a field and a row.
//
// The variable names are not derived from the keys and cannot be. LOG_LEVEL and
// SVIX_API_KEY are conventions this process did not invent, and the SAAS_API_*
// ones predate the sections they now sit under. A prefix rule would have renamed
// every one of them.
var settings = []struct {
	key    string
	envVar string
	deflt  any
}{
	{"server.listen_port", "SAAS_API_LISTEN_PORT", nil},
	{"database.connection_string", "SAAS_API_DATABASE_CONNECTION_STRING", nil},
	{"kaiten.api_url", "KAITEN_API_URL", nil},
	{"kaiten.platform_api_url", "KAITEN_PLATFORM_API_URL", nil},
	{"kaiten.dogfooding_api_url", "KAITEN_DOGFOODING_API_URL", nil},
	{"kaiten.dogfooding_token_file", "SAAS_API_DOGFOODING_TOKEN_FILE", nil},
	{"kaiten.onboarding_kbk_token_file", "SAAS_API_ONBOARDING_KBK_TOKEN_FILE", nil},
	{"kaiten.clerk_delete_token_file", "SAAS_API_CLERK_DELETE_TOKEN_FILE", nil},
	{"clerk.application_key_dir", "SAAS_API_CLERK_APPLICATION_KEY_DIR", "/var/run/secrets/kaiten/clerk-application-keys"},
	{"svix.api_key", "SVIX_API_KEY", nil},
	{"svix.environment_key_dir", "SAAS_API_SVIX_ENVIRONMENT_KEY_DIR", "/var/run/secrets/kaiten/svix-environments"},
	{"svix.onboarding_signing_secret_path", "SAAS_API_ONBOARDING_SVIX_SIGNING_SECRET_PATH", "/var/run/secrets/kaiten/svix-signing/signingSecret"},
	{"svix.webhooks_signing_secret_path", "SAAS_API_WEBHOOKS_SVIX_SIGNING_SECRET_PATH", nil},
	{"svix.clerk_webhook_signing_secret_path", "SAAS_API_CLERK_WEBHOOK_SVIX_SIGNING_SECRET_PATH", nil},
	{"demo.enabled", "SAAS_API_DEMO_ENABLED", true},
	{"demo.base_license_id", "SAAS_API_DEMO_BASE_LICENSE_ID", nil},
	{"demo.license_id", "SAAS_API_DEMO_LICENSE_ID", nil},
	{"demo.activation_enabled", "SAAS_API_DEMO_ACTIVATION_ENABLED", false},
	{"plan_billing.enabled", "SAAS_API_PLAN_BILLING_ENABLED", false},
	{"beta_features.enabled", "SAAS_API_BETA_FEATURES_ENABLED", false},
	{"otel.enabled", "OTEL_ENABLED", false},
	{"otel.endpoint", "OTEL_EXPORTER_OTLP_ENDPOINT", nil},
	{"otel.metrics_endpoint", "OTEL_METRICS_ENDPOINT", nil},
	{"otel.service_name", "OTEL_SERVICE_NAME", "saas-api"},
	{"otel.insecure", "OTEL_INSECURE", false},
	{"otel.authorization", "OTEL_EXPORTER_OTLP_AUTHORIZATION", nil},
	{"otel.traces_sampling_ratio", "OTEL_TRACES_SAMPLING_RATIO", 1.0},
	{"onboarding.enabled", "SAAS_API_ONBOARDING_ENABLED", true},
	{"onboarding.checkout_zone_slug", "SAAS_API_ONBOARDING_CHECKOUT_ZONE_SLUG", ""},
	{"onboarding.checkout_cleanup_after", "SAAS_API_ONBOARDING_CHECKOUT_CLEANUP_AFTER", "336h"},
	{"onboarding.checkout_sweep_interval", "SAAS_API_ONBOARDING_CHECKOUT_SWEEP_INTERVAL", "1h"},
	{"logging.level", "LOG_LEVEL", "warn"},
	{"logging.format", "LOG_FORMAT", "json"},
}

const (
	// FileEnvVar names a configuration file explicitly. A file named here must
	// exist -- somebody asked for it by name, so a typo is a mistake to report,
	// not a file to shrug off.
	FileEnvVar = "SAAS_API_CONFIG_FILE"

	// DirEnvVar is the directory discovery searches. Defaults to the working
	// directory.
	DirEnvVar = "SAAS_API_CONFIG_DIR"
)

// LoadConfig assembles the configuration this process runs on: defaults, then an
// optional file, then the environment over the top, and only then a check that
// what came out is enough to start.
//
// No file is needed. Discovery finding nothing is silence, not an error, so a
// deployment that sets only variables is a supported shape rather than a
// half-configured one. What is refused is a configuration short of something the
// process cannot run without -- reported as the settings that are missing, in
// both the names an operator might have used, rather than as a file that was not
// there.
func LoadConfig() (*Config, error) {
	_ = godotenv.Load(".env")

	v := viper.New()
	for _, s := range settings {
		if s.deflt != nil {
			v.SetDefault(s.key, s.deflt)
		}
		// BindEnv and not AutomaticEnv: AutomaticEnv only feeds keys viper
		// already knows, so a setting that arrives ONLY from the environment
		// would be dropped, and a no-file deployment would come back entirely
		// zero-valued. Binding registers the key and states its variable in the
		// same line -- which is also the only way to say LOG_LEVEL rather than
		// SAAS_API_LOGGING_LEVEL.
		if err := v.BindEnv(s.key, s.envVar); err != nil {
			return nil, err
		}
	}

	path, err := readConfigFile(v)
	if err != nil {
		return nil, err
	}

	var cfg Config
	// Exact, so a key nothing reads is an error instead of silence. A file is
	// the one channel where a typo looks like a setting -- `dogfooding_token_fil`
	// renders, mounts, and leaves the real one at its default.
	if err := v.UnmarshalExact(&cfg, viper.DecodeHook(decode)); err != nil {
		return nil, fmt.Errorf("read configuration file %s: %w", path, err)
	}

	// Both kinds of problem are collected before any is reported, so an operator
	// fixing a configuration sees everything wrong with it at once rather than
	// one item per restart.
	err = validator.New(validator.WithRequiredStructEnabled()).Struct(&cfg)

	var failures validator.ValidationErrors
	if err != nil && !errors.As(err, &failures) {
		return nil, err
	}

	if problems := append(explain(failures), conditionallyRequired(&cfg)...); len(problems) > 0 {
		return nil, incomplete(problems)
	}

	return &cfg, nil
}

// ControlPlaneAPIURL is the kaiten that holds the Dogfooding organization -- its
// feature flags and its licences: the control plane when this deployment names
// one, and itself otherwise.
//
// A method rather than a default written into the struct, so the loaded Config
// still says what the operator actually set -- the fallback is a reading of the
// configuration, not a rewriting of it.
func (k Kaiten) ControlPlaneAPIURL() string {
	if k.DogfoodingAPIURL != "" {
		return k.DogfoodingAPIURL
	}

	return k.APIURL
}

// conditionallyRequired holds the rules a struct tag cannot express, because
// they read one field to decide whether another is required.
//
// Kept as code rather than tags on purpose: go-playground/validator resolves a
// `required_if` reference inside the struct being validated, so a rule spanning
// two of Config's fields names nothing and never fires -- silently, which is
// worse than no tag at all, because it reads like a guarantee.
func conditionallyRequired(cfg *Config) []string {
	var problems []string

	// The credential is the demo module's and the webhooks module's, not the
	// process's: the flag checker and the entitlement checker are its only
	// readers. Requiring it unconditionally made a deployment that serves neither
	// undeployable for no reason.
	if cfg.Demo.Enabled && cfg.Kaiten.DogfoodingTokenFile == "" {
		where := fieldPaths()["Kaiten.DogfoodingTokenFile"]
		problems = append(problems, fmt.Sprintf(
			"%s / %s: required while demo.enabled is true, because the demo module's flag checker "+
				"cannot start without a credential (set demo.enabled=false if this deployment serves no demo sandbox)",
			where.key, where.envVar))
	}

	// One licence without the other would move organizations one way only, and
	// the same one twice nowhere.
	if (cfg.Demo.BaseLicenseID == "") != (cfg.Demo.LicenseID == "") {
		missing := fieldPaths()["Demo.LicenseID"]
		if cfg.Demo.BaseLicenseID == "" {
			missing = fieldPaths()["Demo.BaseLicenseID"]
		}
		problems = append(problems, fmt.Sprintf(
			"%s / %s: required because demo.base_license_id and demo.license_id go together: a demo organization "+
				"is moved from one to the other and back (unset both to leave licences alone)",
			missing.key, missing.envVar))
	}
	if cfg.Demo.MovesLicenses() && strings.EqualFold(cfg.Demo.BaseLicenseID, cfg.Demo.LicenseID) {
		where := fieldPaths()["Demo.LicenseID"]
		problems = append(problems, fmt.Sprintf(
			"%s / %s: names the same licence as demo.base_license_id", where.key, where.envVar))
	}

	if cfg.Demo.ActivationEnabled && (!cfg.Demo.Enabled || !cfg.Demo.MovesLicenses()) {
		where := fieldPaths()["Demo.ActivationEnabled"]
		problems = append(problems, fmt.Sprintf(
			"%s / %s: needs demo.enabled, demo.base_license_id and demo.license_id: a demo organization is created "+
				"on the first of the two licences, and its data needs the second",
			where.key, where.envVar))
	}

	// The Plan & usage route reads the plan-billing flag and mints the session
	// on the control plane, both with this credential.
	if cfg.PlanBilling.Enabled && cfg.Kaiten.DogfoodingTokenFile == "" {
		where := fieldPaths()["Kaiten.DogfoodingTokenFile"]
		problems = append(problems, fmt.Sprintf(
			"%s / %s: required while plan_billing.enabled is true, because the Plan & usage route checks the "+
				"plan-billing flag and mints the customer session on the control plane with it",
			where.key, where.envVar))
	}

	// The beta-features route reads the flag's stage and writes the
	// organization's instance on the control plane, both with this credential.
	if cfg.BetaFeatures.Enabled && cfg.Kaiten.DogfoodingTokenFile == "" {
		where := fieldPaths()["Kaiten.DogfoodingTokenFile"]
		problems = append(problems, fmt.Sprintf(
			"%s / %s: required while beta_features.enabled is true, because the beta-features route reads "+
				"the flag and writes the organization's instance on the control plane with it",
			where.key, where.envVar))
	}

	// Webhooks are a capability the caller's licence carries, so serving them
	// means reading licences: without the credential every webhooks request could
	// only be refused.
	if cfg.Svix.APIKey != "" && cfg.Kaiten.DogfoodingTokenFile == "" {
		where := fieldPaths()["Kaiten.DogfoodingTokenFile"]
		problems = append(problems, fmt.Sprintf(
			"%s / %s: required while svix.api_key is set, because every webhooks route checks the caller's "+
				"licence on the control plane with it (leave svix.api_key unset if this deployment serves no webhooks)",
			where.key, where.envVar))
	}

	// An exporter with nowhere to send is not a working default. The SDK accepts
	// it and queues spans against an endpoint that never resolves, so the symptom
	// is a process that looks instrumented and a backend that stays empty.
	if cfg.Otel.Enabled && cfg.Otel.Endpoint == "" {
		where := fieldPaths()["Otel.Endpoint"]
		problems = append(problems, fmt.Sprintf(
			"%s / %s: required while otel.enabled is true, or traces are batched toward nowhere "+
				"(set otel.metrics_endpoint too, or metrics are silently not exported at all)",
			where.key, where.envVar))
	}

	return problems
}

// decode is the coercion layer. Passing a hook REPLACES viper's own, so the two
// it installs by default are restated here rather than lost.
//
// The trim is the substantive addition: a credential mounted from a Secret
// ordinarily arrives with a trailing newline, and " " is not a value for anything
// in this file. Trimming on the way in is one rule in one place instead of a
// TrimSpace at every point of use.
//
// A string-to-map hook stood here too, for the one shape the environment cannot
// express natively -- a file saying `application_by_zone: {kaiten: kaiten}`
// against a variable having to say "kaiten=kaiten,demo=demo". That setting moved
// onto the deployment zones themselves (see onboarding.ClerkApplicationMetadataKey),
// leaving no map in this config for the hook to fire on, so it went with it.
var decode = mapstructure.ComposeDecodeHookFunc(
	mapstructure.StringToTimeDurationHookFunc(),
	mapstructure.StringToSliceHookFunc(","),
	func(from, _ reflect.Type, data any) (any, error) {
		if from.Kind() != reflect.String {
			return data, nil
		}
		return strings.TrimSpace(data.(string)), nil
	},
)

// readConfigFile loads an optional configuration file into v and returns the
// path it read, or "" if none was found: whatever SAAS_API_CONFIG_FILE names,
// else the first config.{yaml,yml,toml,json,...} viper finds in
// SAAS_API_CONFIG_DIR, else none. A file nobody named is optional; a file
// somebody named must exist.
//
// Discovery and parsing are both viper's own -- SetConfigName/AddConfigPath/
// ReadInConfig. Nothing here needs to see the bytes before viper does: every
// credential this process reads is either an environment variable (the database
// DSN, SVIX_API_KEY) or a path to a mounted Secret file, never a value templated
// into the configuration file itself -- see config.example.yaml.
func readConfigFile(v *viper.Viper) (string, error) {
	if named := strings.TrimSpace(os.Getenv(FileEnvVar)); named != "" {
		v.SetConfigFile(named)
		if err := v.ReadInConfig(); err != nil {
			return "", fmt.Errorf("%s names %s: %w", FileEnvVar, named, err)
		}
		return named, nil
	}

	dir := strings.TrimSpace(os.Getenv(DirEnvVar))
	if dir == "" {
		dir = "."
	}
	v.SetConfigName("config")
	v.AddConfigPath(dir)
	if err := v.ReadInConfig(); err != nil {
		var notFound viper.ConfigFileNotFoundError
		if errors.As(err, &notFound) {
			return "", nil
		}
		return "", fmt.Errorf("read configuration file: %w", err)
	}
	return v.ConfigFileUsed(), nil
}

// explain rewrites a validation failure into the names an operator can act on.
//
// go-playground/validator reports Go field paths -- "Config.Kaiten.APIURL" --
// and an operator does not set Go fields. They set a key in a file or a variable
// in a Deployment, so that is what a refusal has to say. This is the one place
// the two vocabularies meet, and it reads the same table everything else does.
func explain(failures validator.ValidationErrors) []string {
	paths := fieldPaths()
	lines := make([]string, 0, len(failures))
	for _, f := range failures {
		name := strings.TrimPrefix(f.Namespace(), "Config.")
		where, known := paths[name]
		if !known {
			lines = append(lines, fmt.Sprintf("%s (%s)", name, f.Tag()))
			continue
		}
		lines = append(lines, fmt.Sprintf("%s / %s: %s", where.key, where.envVar, reason(f)))
	}

	return lines
}

// incomplete is the one refusal an operator sees, however many rules produced it.
func incomplete(problems []string) error {
	sort.Strings(problems)

	return fmt.Errorf("incomplete configuration:\n  %s\nset them in the environment or in a "+
		"configuration file (see config.example.yaml)", strings.Join(problems, "\n  "))
}

func reason(f validator.FieldError) string {
	switch f.Tag() {
	case "required", "required_if":
		return "required"
	case "oneof":
		return fmt.Sprintf("must be one of: %s", strings.ReplaceAll(f.Param(), " ", ", "))
	case "uuid":
		return "must be the id of a licence, a UUID in lower case"
	default:
		return f.Tag()
	}
}

// fieldPaths joins Config's shape to the settings table: Go field path -> the key
// and the variable that set it.
func fieldPaths() map[string]struct{ key, envVar string } {
	byKey := make(map[string]string, len(settings))
	for _, s := range settings {
		byKey[s.key] = s.envVar
	}

	out := make(map[string]struct{ key, envVar string }, len(settings))
	var walk func(t reflect.Type, field, key string)
	walk = func(t reflect.Type, field, key string) {
		for i := range t.NumField() {
			f := t.Field(i)
			fieldPath := strings.TrimPrefix(field+"."+f.Name, ".")

			name := f.Tag.Get("mapstructure")
			if name == "" {
				name = strings.ToLower(f.Name)
			}
			keyPath := strings.TrimPrefix(key+"."+name, ".")

			if f.Type.Kind() == reflect.Struct {
				walk(f.Type, fieldPath, keyPath)
				continue
			}
			out[fieldPath] = struct{ key, envVar string }{keyPath, byKey[keyPath]}
		}
	}
	walk(reflect.TypeOf(Config{}), "", "")
	return out
}
