// Package config loads the API's configuration: an optional file -- YAML, TOML
// or JSON -- with environment variables over the top.
//
// Everything a setting is, is one row of the settings table below: its dotted
// key, the variable that sets it, whether it has a default, and whether it is a
// credential. viper does the rest -- format detection, coercion, precedence --
// and go-playground/validator says what a usable value looks like, in a tag next
// to the field it constrains.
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
	"github.com/google/uuid"
	"github.com/joho/godotenv"
	"github.com/spf13/viper"

	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

// Config is everything the API server needs: CoreConfig, plus the settings that
// only mean something to a process serving requests.
type Config struct {
	// Squashed, not nested: the sections CoreConfig carries are top-level keys
	// in the file (`retention:`, `metered:`, `connectors:`), and the split
	// between core and server is a Go concern rather than a shape an operator
	// should have to know about.
	CoreConfig `mapstructure:",squash"`

	Server   Server
	Database Database
	Logging  Logging
	Otel     Otel
	// The tag is not redundant: mapstructure lowercases to "graphql" only by
	// accident of this name having no word boundary, and a rename would silently
	// move the key.
	GraphQL GraphQL `mapstructure:"graphql"`
}

// CoreConfig is the configuration the application itself reads: how long rows
// are kept, which organization is the platform's own, and where connector
// secrets live. It describes what the use cases do, never how a request reached
// them.
//
// It exists because a whole Config cannot be built by a process that does not
// serve HTTP: LoadConfig requires KAITEN_API_PORT. A driver that only wants the
// use cases supplies this instead.
//
// The split is by what a setting describes, not by which layer reads it today.
// Whole sections stay together -- the retention windows are one operator decision
// even though one sweep is started by the server and another by a module -- so a
// worker moving between layers does not drag fields across the boundary. Ports,
// OTel, log and GraphQL settings describe a server and stay on Config.
type CoreConfig struct {
	AIUsage   AIUsage `mapstructure:"ai_usage"`
	Retention Retention
	Metered   Metered
	// The tag is not redundant: without it mapstructure would look for the key
	// "platformflags".
	PlatformFlags PlatformFlags `mapstructure:"platform_flags"`
	Connectors    Connectors
	Usage         Usage
	// The tag is not redundant: without it mapstructure would look for the key
	// "usageledger".
	UsageLedger UsageLedger `mapstructure:"usage_ledger"`
	Billing     Billing
}

// Billing switches the commercial surface: prices, previews and, later,
// subscriptions and invoices. Usage reporting, the usage history and the
// effective entitlement reads are never behind it.
type Billing struct {
	// Enabled is the master switch. Off, every billing route answers 403
	// Billing.Disabled and no billing job runs. On a deployment that reports to
	// a licensing authority, the organization's licence must also grant the
	// billing entitlement.
	Enabled bool
	// InitialDelay is how long after start-up each billing job first runs.
	InitialDelay time.Duration `mapstructure:"initial_delay"`
	// CloseGrace is how long after a period's end its close waits. The usage
	// journal has no late reports, so none is needed by default.
	CloseGrace  time.Duration      `mapstructure:"close_grace" validate:"gte=0"`
	PeriodClose BillingPeriodClose `mapstructure:"period_close"`
	Lifecycle   BillingLifecycle   `mapstructure:"lifecycle"`
	Push        BillingPush        `mapstructure:"invoice_push"`
	Sync        BillingSync        `mapstructure:"provider_sync"`
	Provider    BillingProvider    `mapstructure:"provider"`
	// AutoCollectionGrace is how long an invoice the provider charges may stay
	// unpaid after its issue before it is overdue, unless its charge was
	// refused (§9.6 rule 1): room for the charge's retries and the provider's
	// own attempt, so that a successful charge never passes through PAST_DUE.
	AutoCollectionGrace time.Duration `mapstructure:"auto_collection_grace" validate:"gte=0"`
	// EntitlementCacheTTL is how long the billing gate trusts the licensing
	// authority's answer about an organization (§13.1): it is asked again
	// after, and while it cannot be reached the last answer stands for 24
	// times as long. 0 asks on every request and keeps nothing.
	EntitlementCacheTTL time.Duration `mapstructure:"entitlement_cache_ttl" validate:"gte=0"`
	Stripe              BillingStripe `mapstructure:"stripe"`
	// CheckoutLimits bound the anonymous checkout's starts and confirms (§14.3,
	// proposed numbers, §24 #83). 0 is the default.
	CheckoutLimits BillingCheckoutLimits `mapstructure:"checkout_limits"`
}

// BillingCheckoutLimits are the anonymous checkout's limits, per replica: per
// client address, and per publishable key. A start's dryRun counts.
type BillingCheckoutLimits struct {
	// StartsPerAddressPer10m and StartsPerAddressPerHour: 10 and 30.
	StartsPerAddressPer10m  int `mapstructure:"starts_per_address_per_10m" validate:"gte=0"`
	StartsPerAddressPerHour int `mapstructure:"starts_per_address_per_hour" validate:"gte=0"`
	// ConfirmsPerAddressPer10m: 30.
	ConfirmsPerAddressPer10m int `mapstructure:"confirms_per_address_per_10m" validate:"gte=0"`
	// PerKeyPerHour bounds the starts, and apart the confirms, of each key: 1000.
	PerKeyPerHour int `mapstructure:"per_key_per_hour" validate:"gte=0"`
}

// BillingStripe tunes the Stripe provider.
type BillingStripe struct {
	// SendAfterFinalize e-mails a SEND_INVOICE invoice right after Kaiten
	// finalizes it, for accounts where an API finalization does not e-mail it.
	// Off until the Stripe sandbox confirms which one Stripe does.
	SendAfterFinalize bool `mapstructure:"send_after_finalize"`
}

// BillingPush schedules the pass that pushes invoices to the payment
// providers that issue them.
type BillingPush struct {
	// Interval below 0 disables the pass: invoices then wait in the queue.
	Interval time.Duration
	// BatchSize bounds the invoices one pass pushes.
	BatchSize int `mapstructure:"batch_size" validate:"gte=1"`
	// MaxBackoff caps the wait before a failed push is tried again; the wait
	// doubles from one minute with each failure.
	MaxBackoff time.Duration `mapstructure:"max_backoff" validate:"gte=0"`
	// AlertAfterAttempts is the failed attempts after which a push failure is
	// announced, and counted by the health section.
	AlertAfterAttempts int `mapstructure:"alert_after_attempts" validate:"gte=1"`
}

// BillingSync schedules the pass that mirrors what payment providers report:
// payments, voids, finalizations done outside Kaiten.
type BillingSync struct {
	// Interval below 0 disables the pass; POST /billing/sync still runs one.
	Interval time.Duration
}

// BillingProvider bounds the calls to payment providers.
type BillingProvider struct {
	// Timeout bounds one call to a payment provider.
	Timeout time.Duration `mapstructure:"timeout" validate:"gte=0"`
}

// BillingLifecycle schedules the pass that moves subscriptions in and out of
// PAST_DUE as their invoices become overdue or are settled.
type BillingLifecycle struct {
	// Interval below 0 disables the pass; settling an invoice still clears
	// PAST_DUE at once.
	Interval time.Duration
	// CheckoutSessionRetention is how long a closed anonymous checkout session
	// is kept before step (h) deletes it (v3.2 ruling: 90 days).
	CheckoutSessionRetention time.Duration `mapstructure:"checkout_session_retention" validate:"gte=0"`
}

// BillingPeriodClose schedules the pass that closes the subscriptions whose
// period has ended into their invoices.
type BillingPeriodClose struct {
	// Interval below 0 disables the pass: periods then close only when
	// close-periods is called.
	Interval time.Duration
	// BatchSize bounds the subscriptions one pass, or one close-periods call,
	// closes.
	BatchSize int `mapstructure:"batch_size" validate:"gte=1"`
}

type AIUsage struct {
	ReservationTTL    time.Duration `mapstructure:"reservation_ttl" validate:"gt=0,ltefield=ReservationMaxTTL"`
	ReservationMaxTTL time.Duration `mapstructure:"reservation_max_ttl" validate:"gt=0"`
	// FlagCacheTTL is how long one answer of the platform ai-credits flag is
	// reused per organization, and so how long enabling or revoking it takes
	// to reach a replica. During a source outage the last answer is served for
	// ten times as long. Zero evaluates the flag on every operation.
	// At most one hour: the stale bound is ten times this.
	FlagCacheTTL time.Duration `mapstructure:"flag_cache_ttl" validate:"gte=0,lte=3600000000000"`
}

type Server struct {
	// Port is the PUBLIC listener: the Core API, and nothing else. Everything in
	// front of this service (Envoy, the Gateway API HTTPRoutes) routes /api here.
	Port uint `validate:"required"`

	// PlatformPort is the INTERNAL listener: /api/platform/** and its OpenAPI
	// document, served by a second Fiber app in this same process.
	//
	// A separate port rather than a prefix, because a prefix is a routing rule and
	// this is a trust boundary: the Platform API is reached by other internal
	// services and must not be addressable from the internet. Expose Port through
	// the gateway; leave this one on the pod network.
	//
	// Defaulted rather than required, unlike Port, so a deployment that does not
	// know the variable still gets its Platform API on the pod network. nefield
	// refuses a value equal to Port: two sockets in one process would race for it
	// and the loser would exit, and that is worth refusing at load with both
	// variables named rather than as an "address already in use".
	PlatformPort uint `mapstructure:"platform_port" validate:"required,nefield=Port"`
}

type Database struct {
	// ConnectionString is startup-fixed: read exactly once, at ConnectDB
	// (internal/serve), and required, so "absent now, arrives later" is not a
	// state this setting has -- the pool cannot be rebuilt from a changed value
	// anyway.
	//
	// secret: the chart refuses to render a values.yaml that names this key in
	// api.config at all. It arrives only from KAITEN_DATABASE_CONNECTION_STRING,
	// sourced by a secretKeyRef through envFrom -- the same BindEnv channel
	// every other setting uses, with no file-side mechanism involved.
	ConnectionString string `mapstructure:"connection_string" validate:"required"`
}

type Logging struct {
	Level  string `validate:"oneof=debug info warn error"`
	Format string `validate:"oneof=json text"`
}

// Otel configures OpenTelemetry. Off by default, and not silently:
// otelcommon.InitTracer logs the state it settled on at startup, so a deployment
// that forgot the variable does not look like one that set it.
type Otel struct {
	Enabled  bool
	Endpoint string
	// MetricsEndpoint is where metrics go, and has no default on purpose:
	// Endpoint is Jaeger in every environment we run, and Jaeger accepts
	// /v1/traces only -- pointing the metric reader at it meant every collection
	// cycle failed and was discarded. Set this to a collector that accepts OTLP
	// metrics, or leave it empty and get no metrics, which InitTracer says out
	// loud.
	MetricsEndpoint string `mapstructure:"metrics_endpoint"`
	ServiceName     string `mapstructure:"service_name"`
	Insecure        bool
	// TracesSamplingRatio is the head sampling probability for traces started
	// here; traces continued from an upstream decision are unaffected.
	TracesSamplingRatio float64 `mapstructure:"traces_sampling_ratio" validate:"gte=0,lte=1"`
	// Authorization is the collector's credential, and secret for the same reason
	// as the connection string: the exporter is built once at startup from
	// whatever this held, so there is nothing for a re-read to change.
	Authorization string
}

// GraphQL development affordances, both off unless a deployment opts in. The
// playground is an interactive console over the whole API and introspection is
// the schema dump that makes one usable, so neither may arrive by accident: a
// deployment that sets nothing gets neither. The local stack turns both on in
// compose.yml.
type GraphQL struct {
	PlaygroundEnabled    bool `mapstructure:"playground_enabled"`
	IntrospectionEnabled bool `mapstructure:"introspection_enabled"`
}

// Retention bounds the append-only outbox and inbox transport tables.
type Retention struct {
	Enabled bool
	// InitialDelay keeps cleanup off the startup critical path while ensuring
	// short-lived/restarting pods do not postpone it for a full cycle.
	InitialDelay time.Duration `mapstructure:"initial_delay"`
	// Interval defaults to twice daily. One replica wins an advisory lock per
	// pass; the others skip it.
	Interval time.Duration
	// BatchSize is how many rows one DELETE removes.
	BatchSize int32 `mapstructure:"batch_size" validate:"gt=0"`
	// OutboxEvents: outbox_events is a transport buffer that Debezium drains from
	// the WAL within seconds. 7 days is a replay/debug window, not a storage
	// guarantee.
	OutboxEvents time.Duration `mapstructure:"outbox_events"`
	// InboxEvents: inbox_events only has to remember a message id for as long as
	// the pipeline could still redeliver it. 7 days is far beyond any
	// RabbitMQ/Dapr redelivery window.
	InboxEvents time.Duration `mapstructure:"inbox_events"`
	// RetiredTokens bounds `token`, whose rows nothing else deletes: an SDK token
	// source mints one per refresh, so a single process at a 15-minute lifetime
	// leaves 120 rows a day behind on the table every request authenticates
	// against.
	//
	// 90 days rather than the transports' 7: a retired credential's row is the
	// audit evidence that it existed and when it stopped working, which outlives a
	// transport buffer's debugging window. Zero or less disables the sweep.
	RetiredTokens time.Duration `mapstructure:"retired_tokens"`
	// AuditTrailDays is how many days of audit trail an organization keeps when
	// no licensing authority says otherwise: every self-hosted deployment. 0, the
	// default, keeps every entry, so an installation loses nothing by upgrading.
	// Where a licence governs the organization, its audit-retention term wins
	// over this value (see internal/modules/audittrail/auditretention).
	AuditTrailDays int `mapstructure:"audit_trail_days" validate:"gte=0"`
}

// Metered is whether this deployment's usage is counted, and by whom. The
// platform organization and URL/token-file wiring also select the trusted feature
// flag source independently of Enabled; no field here enables an AI rollout.
//
// The two organization fields answer a different question from Enabled, which is
// why both can be set at once and neither implies the other:
//
//   - Enabled means "I report my usage to api_url". A single-tenant fleet sets
//     this and nothing else -- it meters nobody, so it has no platform
//     organization to name.
//   - OrganizationExternalID means "this organization is the platform, do not
//     meter it". A deployment holding other people's tenants sets this and
//     nothing else -- it counts them locally and reports to no one.
//
// A deployment doing both sets all of them, which is supported rather than
// contradictory. Empty OrganizationExternalID resolves to uuid.Nil, read as
// "exempt nobody"; see ResolvePlatformOrgID.
type Metered struct {
	// Enabled turns usage reporting on. Off reports nothing, but an explicitly
	// configured remote platform flag source can still read its credential.
	Enabled bool
	// OrganizationExternalID identifies the platform organization — the one that
	// sells Kaiten and against which every other organization is a customer.
	OrganizationExternalID string `mapstructure:"organization_external_id"`
	// OrganizationID overrides the derived UUID. Empty means "derive it", which
	// is what every deployment should do.
	OrganizationID string `mapstructure:"organization_id"`
	// APIURL names the remote Kaiten for reporting and platform flag evaluation.
	// A configured URL/token pair selects that source even when metering is off.
	// Required whenever reporting is on; metering must not use this deployment's own address
	// -- a Kaiten that meters itself meters its own tenants against its own
	// entitlements.
	APIURL string `mapstructure:"api_url" validate:"required_if=Enabled true"`
	// TokenFile is the path to a file containing the service token. The API
	// watches this file and hot-reloads the dogfooding reporter when the token
	// changes. Whatever provisions the reporting/flag credential writes it here.
	//
	// A path, not the token, which is why it is not a secret: it discloses
	// nothing, so it is an ordinary setting and belongs in the config file with
	// the rest of them.
	TokenFile string `mapstructure:"token_file" validate:"required_if=Enabled true"`
	// CheckSelfEntitlements reads the platform organization's entitlements from
	// its licence, where it is otherwise entitled to everything -- for the one
	// deployment whose platform organization is an instance of itself: the
	// installation that holds the licences, reporting to itself. Only reads: that
	// organization's usage is never reported, here or anywhere, because it is the
	// one creating the catalogue and instance it would be counted against, before
	// its reporting credential exists. Off everywhere else, where the platform
	// organization has no instance to read.
	CheckSelfEntitlements bool `mapstructure:"check_self_entitlements"`
}

// PlatformFlags names the organization whose feature-flag catalogue this
// deployment trusts for platform rollouts, such as ai-credits.
//
// It answers a different question from Metered's platform organization --
// "whose flags do I read" rather than "which organization do I not meter" --
// and a fleet needs the first without the second: it reads the vendor's
// rollout flags while metering every tenant it holds. Naming the vendor under
// metered to get the flags also exempts an organization from metering, which
// is why this section exists.
//
// Both fields empty falls back to Metered, so a deployment configured before
// this section reads its flags exactly where it did.
type PlatformFlags struct {
	// OrganizationExternalID identifies the catalogue's owner by its external
	// id; the UUID is derived from it the way Metered derives the platform
	// organization, so the same vendor resolves to the same organization.
	OrganizationExternalID string `mapstructure:"organization_external_id"`
	// OrganizationID overrides the derived UUID. Empty means "derive it".
	OrganizationID string `mapstructure:"organization_id"`
}

// Usage tunes the usage report path.
type Usage struct {
	// RolloverMaxClosures caps how many usage windows a single report may
	// close. A report against a periodic entitlement first closes every
	// window elapsed since the last report, one PERIOD_ROLLED_OVER event
	// each, while it holds the pair's lock: an HOUR entitlement idle for a
	// year closes 8,760. Above the cap the report fails with a 500 rather than
	// hold the lock for as long as the walk takes. The default, 100,000, is an
	// HOUR entitlement idle for 11 years.
	RolloverMaxClosures int `mapstructure:"rollover_max_closures" validate:"gt=0"`
	// IdempotencyWindow is how long a report's transactionId is remembered:
	// a retry with the same key inside it replays the original answer, one
	// after it is applied again. 35 days by default, because reports are dated
	// on receipt and a buffered report replayed late must still be recognized
	// across a whole monthly period plus margin. At least 24 hours.
	IdempotencyWindow time.Duration `mapstructure:"idempotency_window" validate:"gte=24h"`
	// MaxResources is the most resources one instance may hold a counter for, per
	// entitlement that counts per resource (limitScope RESOURCE). A report that
	// would open one more is refused with a 422; the counters already there keep
	// counting, and deleting one frees its place. Each report of such an
	// entitlement reads its resources under the pair's lock, so this also bounds
	// what a report costs. 10,000 by default.
	MaxResources int `mapstructure:"max_resources" validate:"gt=0"`
}

// UsageLedger keeps the usage journal: its monthly partitions, and how long its
// rows are kept.
type UsageLedger struct {
	Maintenance UsageLedgerMaintenance
	// ExternalPartitions leaves partition DDL to the migration and admin tools.
	ExternalPartitions bool `mapstructure:"external_partitions"`
	// RetentionMonths is how long an organization's usage history is kept when no
	// licensing authority says otherwise: every self-hosted deployment. 0 keeps it
	// forever.
	RetentionMonths int `mapstructure:"retention_months" validate:"gte=0"`
	// MaxRetentionMonths is the whole-month ceiling. Legacy maintenance drops
	// older partitions; external maintenance only purges rows with known finite
	// retention. The ceiling never goes below RetentionMonths, and 0 here or
	// there disables the ceiling.
	MaxRetentionMonths int `mapstructure:"max_retention_months" validate:"gte=0"`
	// PurgeBatchSize is how many rows one retention DELETE removes.
	PurgeBatchSize int32 `mapstructure:"purge_batch_size" validate:"gt=0"`
}

// UsageLedgerMaintenance schedules the daily pass that keeps partitions a year
// ahead and applies retention. It runs whether or not billing is enabled: every
// accepted usage report is journalled.
type UsageLedgerMaintenance struct {
	// Interval below 0 disables the pass; in legacy mode partitions are then
	// only ensured when a replica becomes ready.
	Interval time.Duration
}

// Connectors settings storage.
type Connectors struct {
	VaultBasePath string `mapstructure:"vault_base_path"`
}

// settings is every setting: its dotted key, the variable that sets it, its
// default, and whether it holds a credential. One row per setting, and the only
// place any of the four is written.
//
// The variables are stated rather than derived. OTEL_* are the OpenTelemetry
// spec's own names and KAITEN_API_PORT predates server.port, so no prefix rule
// generates this column -- and BindEnv is what makes a deployment with no file at
// all work, because viper only consults the environment for keys it knows.
var settings = []struct {
	key    string
	envVar string
	deflt  any
	// secret marks a setting whose value is a credential. Its only consumer is
	// the chart guard: api.config is rendered into a ConfigMap, so these keys
	// must never appear there at all -- not even as a reference. charts/kaiten's
	// kaiten.apiSecretKeys is this list, and chart_test.go compares the two.
	secret bool
}{
	{"server.port", "KAITEN_API_PORT", nil, false},
	{"server.platform_port", PlatformPortEnvVar, 3001, false},
	{"database.connection_string", "KAITEN_DATABASE_CONNECTION_STRING", nil, true},
	{"logging.level", "LOG_LEVEL", "warn", false},
	{"logging.format", "LOG_FORMAT", "json", false},
	{"otel.enabled", "OTEL_ENABLED", false, false},
	{"otel.endpoint", "OTEL_EXPORTER_OTLP_ENDPOINT", "localhost:4318", false},
	{"otel.metrics_endpoint", "OTEL_METRICS_ENDPOINT", nil, false},
	{"otel.service_name", "OTEL_SERVICE_NAME", "kaiten-api", false},
	{"otel.insecure", "OTEL_INSECURE", false, false},
	{"otel.traces_sampling_ratio", "OTEL_TRACES_SAMPLING_RATIO", 1.0, false},
	{"otel.authorization", "OTEL_EXPORTER_OTLP_AUTHORIZATION", nil, true},
	{"graphql.playground_enabled", "KAITEN_GRAPHQL_PLAYGROUND_ENABLED", false, false},
	{"graphql.introspection_enabled", "KAITEN_GRAPHQL_INTROSPECTION_ENABLED", false, false},
	{"ai_usage.reservation_ttl", "KAITEN_AI_RESERVATION_DEFAULT_TTL", "10m", false},
	{"ai_usage.reservation_max_ttl", "KAITEN_AI_RESERVATION_MAX_TTL", "1h", false},
	{"ai_usage.flag_cache_ttl", "KAITEN_AI_FLAG_CACHE_TTL", "30s", false},
	{"retention.enabled", "KAITEN_RETENTION_ENABLED", true, false},
	{"retention.initial_delay", "KAITEN_RETENTION_INITIAL_DELAY", "5m", false},
	{"retention.interval", "KAITEN_RETENTION_INTERVAL", "12h", false},
	{"retention.batch_size", "KAITEN_RETENTION_BATCH_SIZE", 1000, false},
	{"retention.outbox_events", "KAITEN_RETENTION_OUTBOX_EVENTS", "168h", false},
	{"retention.inbox_events", "KAITEN_RETENTION_INBOX_EVENTS", "168h", false},
	{"retention.retired_tokens", "KAITEN_RETENTION_RETIRED_TOKENS", "2160h", false},
	{"retention.audit_trail_days", "KAITEN_RETENTION_AUDIT_TRAIL_DAYS", 0, false},
	{"metered.enabled", "KAITEN_METERED_ENABLED", false, false},
	{"metered.organization_external_id", "KAITEN_METERED_ORGANIZATION_EXTERNAL_ID", nil, false},
	{"metered.organization_id", "KAITEN_METERED_ORGANIZATION_ID", nil, false},
	{"metered.api_url", "KAITEN_METERED_API_URL", nil, false},
	{"metered.token_file", "KAITEN_METERED_TOKEN_FILE", nil, false},
	{"metered.check_self_entitlements", "KAITEN_METERED_CHECK_SELF_ENTITLEMENTS", false, false},
	{"platform_flags.organization_external_id", "KAITEN_PLATFORM_FLAGS_ORGANIZATION_EXTERNAL_ID", nil, false},
	{"platform_flags.organization_id", "KAITEN_PLATFORM_FLAGS_ORGANIZATION_ID", nil, false},
	{"connectors.vault_base_path", "VAULT_CONNECTORS_BASE_PATH", "kaiten/connectors", false},
	{"usage.rollover_max_closures", "KAITEN_USAGE_ROLLOVER_MAX_CLOSURES", 100000, false},
	{"usage.idempotency_window", "KAITEN_USAGE_IDEMPOTENCY_WINDOW", "840h", false},
	{"usage.max_resources", "KAITEN_USAGE_MAX_RESOURCES", 10000, false},
	{"usage_ledger.external_partitions", "KAITEN_USAGE_LEDGER_EXTERNAL_PARTITIONS", false, false},
	{"usage_ledger.maintenance.interval", "KAITEN_USAGE_LEDGER_MAINTENANCE_INTERVAL", "24h", false},
	{"usage_ledger.retention_months", "KAITEN_USAGE_LEDGER_RETENTION_MONTHS", 18, false},
	{"usage_ledger.max_retention_months", "KAITEN_USAGE_LEDGER_MAX_RETENTION_MONTHS", 18, false},
	{"usage_ledger.purge_batch_size", "KAITEN_USAGE_LEDGER_PURGE_BATCH_SIZE", 5000, false},
	{"billing.enabled", "KAITEN_BILLING_ENABLED", false, false},
	{"billing.initial_delay", "KAITEN_BILLING_INITIAL_DELAY", "1m", false},
	{"billing.close_grace", "KAITEN_BILLING_CLOSE_GRACE", "0s", false},
	{"billing.period_close.interval", "KAITEN_BILLING_PERIOD_CLOSE_INTERVAL", "1m", false},
	{"billing.period_close.batch_size", "KAITEN_BILLING_CLOSE_BATCH_SIZE", 100, false},
	{"billing.lifecycle.interval", "KAITEN_BILLING_LIFECYCLE_INTERVAL", "15m", false},
	{"billing.lifecycle.checkout_session_retention", "KAITEN_BILLING_CHECKOUT_SESSION_RETENTION", "2160h", false},
	{"billing.checkout_limits.starts_per_address_per_10m", "KAITEN_BILLING_CHECKOUT_STARTS_PER_ADDRESS_PER_10M", 10, false},
	{"billing.checkout_limits.starts_per_address_per_hour", "KAITEN_BILLING_CHECKOUT_STARTS_PER_ADDRESS_PER_HOUR", 30, false},
	{"billing.checkout_limits.confirms_per_address_per_10m", "KAITEN_BILLING_CHECKOUT_CONFIRMS_PER_ADDRESS_PER_10M", 30, false},
	{"billing.checkout_limits.per_key_per_hour", "KAITEN_BILLING_CHECKOUT_PER_KEY_PER_HOUR", 1000, false},
	{"billing.invoice_push.interval", "KAITEN_BILLING_INVOICE_PUSH_INTERVAL", "1m", false},
	{"billing.invoice_push.batch_size", "KAITEN_BILLING_PUSH_BATCH_SIZE", 50, false},
	{"billing.invoice_push.max_backoff", "KAITEN_BILLING_PUSH_MAX_BACKOFF", "6h", false},
	{"billing.invoice_push.alert_after_attempts", "KAITEN_BILLING_PUSH_ALERT_AFTER_ATTEMPTS", 5, false},
	{"billing.provider_sync.interval", "KAITEN_BILLING_PROVIDER_SYNC_INTERVAL", "15m", false},
	{"billing.provider.timeout", "KAITEN_BILLING_PROVIDER_TIMEOUT", "30s", false},
	{"billing.auto_collection_grace", "KAITEN_BILLING_AUTO_COLLECTION_GRACE", "2h", false},
	{"billing.entitlement_cache_ttl", "KAITEN_BILLING_ENTITLEMENT_CACHE_TTL", "1m", false},
	{"billing.stripe.send_after_finalize", "KAITEN_BILLING_STRIPE_SEND_AFTER_FINALIZE", false, false},
}

const (
	// FileEnvVar names the configuration file outright; DirEnvVar names a
	// directory to look for config.{yaml,yml,toml,json} in.
	FileEnvVar = "KAITEN_CONFIG_FILE"
	DirEnvVar  = "KAITEN_CONFIG_DIR"

	// PlatformPortEnvVar is the variable Server.PlatformPort reads, named here
	// because the settings table and the chart both need to say it.
	PlatformPortEnvVar = "KAITEN_PLATFORM_API_PORT"
)

// decode is viper's own decode hook plus one: every string is trimmed on the way
// in.
//
// A trailing newline is the ordinary shape of a mounted Secret file, and a
// whitespace-only value is one somebody meant to set and did not. Trimmed before
// validation, so `required` refuses "   " and no consumer has to remember to.
//
// Passing a hook replaces viper's default, so its two are restated: without them
// a "12h" from a file stops becoming a Duration.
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

// LoadConfig assembles the configuration this process runs on: defaults, then an
// optional configuration file, then the environment over the top, and only then a
// check that what came out is enough to start.
//
// No file is needed: discovery finding nothing is silence rather than an error.
// What is refused is a configuration short of something the process cannot run
// without, reported as the missing settings rather than as an absent file.
//
// The caller owns the result; nothing here is global.
func LoadConfig() (*Config, error) {
	_ = godotenv.Load(".env")

	if err := refuseRenamed(); err != nil {
		return nil, err
	}

	v := viper.New()
	for _, s := range settings {
		if s.deflt != nil {
			v.SetDefault(s.key, s.deflt)
		}
		if err := v.BindEnv(s.key, s.envVar); err != nil {
			return nil, err
		}
	}

	path, err := readConfigFile(v)
	if err != nil {
		return nil, err
	}

	var cfg Config
	// Exact, not Unmarshal: a key no field claims is a setting that silently
	// never applies, which is the whole reason `retention: intervall:` must fail
	// rather than leave the interval at its default and say nothing.
	if err := v.UnmarshalExact(&cfg, viper.DecodeHook(decode)); err != nil {
		return nil, fmt.Errorf("read configuration file %s: %w", path, err)
	}

	if err := validator.New(validator.WithRequiredStructEnabled()).Struct(&cfg); err != nil {
		return nil, explain(err)
	}
	if err := checkIdempotencyWindow(cfg.CoreConfig); err != nil {
		return nil, err
	}

	return &cfg, nil
}

// minDaysPerMonth is the shortest a month gets, the safe reading of "N months"
// when comparing it with a duration.
const minDaysPerMonth = 28

// checkIdempotencyWindow refuses a transactionId horizon longer than the usage
// history is kept: a key is looked up in the journal, so a horizon past the
// retention would promise to recognize keys whose rows are already gone.
func checkIdempotencyWindow(cfg CoreConfig) error {
	shortest := 0
	for _, months := range []int{cfg.UsageLedger.RetentionMonths, cfg.UsageLedger.MaxRetentionMonths} {
		if months > 0 && (shortest == 0 || months < shortest) {
			shortest = months
		}
	}
	if shortest == 0 {
		return nil
	}
	if limit := time.Duration(shortest*minDaysPerMonth) * 24 * time.Hour; cfg.Usage.IdempotencyWindow > limit {
		return fmt.Errorf("incomplete configuration:\n  usage.idempotency_window / KAITEN_USAGE_IDEMPOTENCY_WINDOW: %s is longer than the usage history is kept (%d months, at most %s); shorten it or raise usage_ledger.retention_months / KAITEN_USAGE_LEDGER_RETENTION_MONTHS",
			cfg.Usage.IdempotencyWindow, shortest, limit)
	}
	return nil
}

// renamed is every variable that used to set something and no longer does,
// paired with the one that replaced it.
//
// It exists because viper only consults the environment for keys it was told
// about (BindEnv, not AutomaticEnv), so a renamed variable is not rejected -- it
// is invisible. A deployment that kept one would start, report nothing and look
// healthy, with the first symptom a metering gap noticed weeks later.
//
// Rows are deleted when nobody could still be carrying the old variable, which
// for a released one means a major version.
var renamed = []struct{ was, now string }{
	{"KAITEN_DOGFOODING_ENABLED", "KAITEN_METERED_ENABLED"},
	{"KAITEN_DOGFOODING_ORGANIZATION_EXTERNAL_ID", "KAITEN_METERED_ORGANIZATION_EXTERNAL_ID"},
	{"KAITEN_DOGFOODING_ORGANIZATION_ID", "KAITEN_METERED_ORGANIZATION_ID"},
	{"KAITEN_DOGFOODING_API_URL", "KAITEN_METERED_API_URL"},
	{"KAITEN_DOGFOODING_TOKEN_FILE", "KAITEN_METERED_TOKEN_FILE"},
}

// refuseRenamed fails on any variable from the renamed table, naming all of them
// at once and what to write instead.
//
// Presence is the test, not value: KAITEN_DOGFOODING_ENABLED=false is still an
// operator who believes they have turned reporting off through a variable that
// nothing reads, and the next person to set it to true would get silence.
func refuseRenamed() error {
	var found []string
	for _, r := range renamed {
		if _, ok := os.LookupEnv(r.was); ok {
			found = append(found, fmt.Sprintf("%s is now %s", r.was, r.now))
		}
	}
	if len(found) == 0 {
		return nil
	}
	return fmt.Errorf("configuration uses variables that no longer set anything:\n\t%s\n"+
		"the `dogfooding:` config block is now `metered:`; nothing reads the old names, "+
		"so leaving them set is metering that silently does not happen",
		strings.Join(found, "\n\t"))
}

// readConfigFile loads an optional configuration file into v and returns the
// path it read, or "" if none was found: whatever KAITEN_CONFIG_FILE names, else
// the first config.{yaml,yml,toml,json,...} viper finds in KAITEN_CONFIG_DIR,
// else none. A file nobody named is optional; a file somebody named must exist.
//
// Discovery and parsing are both viper's own -- SetConfigName/AddConfigPath/
// ReadInConfig -- because nothing here needs to see the bytes before viper does.
// Secret-bearing settings are refused in the file entirely (see the chart's
// kaiten.apiSecretKeys), so there is no ${VARIABLE} expansion to intercept.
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
// go-playground/validator reports Go field paths -- "Config.Server.PlatformPort"
// -- and an operator does not set Go fields. They set a key in a file or a
// variable in a Deployment, so that is what a refusal has to say. This is the one
// place the two vocabularies meet, and it reads the same table everything else
// does.
func explain(err error) error {
	var failures validator.ValidationErrors
	if !errors.As(err, &failures) {
		return err
	}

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

	sort.Strings(lines)
	return fmt.Errorf("incomplete configuration:\n  %s", strings.Join(lines, "\n  "))
}

func reason(f validator.FieldError) string {
	switch f.Tag() {
	case "required", "required_if":
		return "required"
	case "oneof":
		return fmt.Sprintf("must be one of: %s", strings.ReplaceAll(f.Param(), " ", ", "))
	case "nefield":
		return fmt.Sprintf("must differ from %s", f.Param())
	case "gt", "gte":
		return fmt.Sprintf("must be > %s", f.Param())
	case "lte":
		return fmt.Sprintf("must be <= %s", f.Param())
	default:
		return f.Tag()
	}
}

// fieldPaths joins Config's shape to the settings table: Go field path -> the key
// and the variable that set it. Embedded fields keep their name on the Go side,
// because that is what validator's namespace says, and contribute nothing to the
// key, because that is what mapstructure's squash means.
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

			keyPath := key
			if !f.Anonymous {
				name := f.Tag.Get("mapstructure")
				if name == "" {
					name = strings.ToLower(f.Name)
				}
				keyPath = strings.TrimPrefix(key+"."+name, ".")
			}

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

// ResolvePlatformOrgID returns the internal UUID of the platform organization,
// or uuid.Nil when this deployment has none.
// ResolvePlatformFlagSourceOrgID is the organization whose flag catalogue this
// deployment reads for platform rollouts: platform_flags when it names one,
// else Metered's platform organization, which is where every deployment
// configured before platform_flags existed names it.
//
// uuid.Nil means no trusted source. Platform flags then read as off, including
// for this deployment's own organization: a rollout is never opened by the
// absence of configuration.
func (c CoreConfig) ResolvePlatformFlagSourceOrgID() (uuid.UUID, error) {
	if pinned := strings.TrimSpace(c.PlatformFlags.OrganizationID); pinned != "" {
		parsed, err := uuid.Parse(pinned)
		if err != nil {
			return uuid.Nil, fmt.Errorf("KAITEN_PLATFORM_FLAGS_ORGANIZATION_ID %q is not a UUID: %w", pinned, err)
		}
		return parsed, nil
	}
	if external := strings.TrimSpace(c.PlatformFlags.OrganizationExternalID); external != "" {
		return externalid.DeriveOrganizationID(external), nil
	}
	return c.Metered.ResolvePlatformOrgID()
}

func (m Metered) ResolvePlatformOrgID() (uuid.UUID, error) {
	if pinned := strings.TrimSpace(m.OrganizationID); pinned != "" {
		parsed, err := uuid.Parse(pinned)
		if err != nil {
			return uuid.Nil, fmt.Errorf("KAITEN_METERED_ORGANIZATION_ID %q is not a UUID: %w", pinned, err)
		}
		return parsed, nil
	}

	external := strings.TrimSpace(m.OrganizationExternalID)
	if external == "" {
		return uuid.Nil, nil
	}

	return externalid.DeriveOrganizationID(external), nil
}
