{{- define "saas-api.fullname" -}}
{{- if .UnifiedListener -}}
{{- printf "%s-ee-http" (.Release.Name | trunc 55 | trimSuffix "-") -}}
{{- else -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- end }}
{{- end }}

{{- define "saas-api.labels" -}}
app.kubernetes.io/name: saas-api
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
{{- end }}

{{- define "saas-api.selectorLabels" -}}
app.kubernetes.io/name: saas-api
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/* Absolute path of the mounted kaiten credential, shared between the volume
mount and SAAS_API_DOGFOODING_TOKEN_FILE so the two can't drift. The file name
stays `service-token` whatever the Secret's key is called: the volume projects
the key onto that name, so rotating which key the credential lives under does
not change what the process reads. */}}
{{- define "saas-api.dogfoodingTokenFile" -}}
{{- printf "%s/service-token" (trimSuffix "/" .Values.dogfooding.mountPath) }}
{{- end }}

{{/* Same contract for the onboarding endpoint's own credential — the one it
WRITES the instance rename with. A separate mount from the dogfooding one
because it is a separate capability (write:instances, no reads at all), and
projected onto the same fixed `service-token` file name for the same reason. */}}
{{- define "saas-api.onboardingTokenFile" -}}
{{- printf "%s/service-token" (trimSuffix "/" .Values.onboarding.mountPath) }}
{{- end }}

{{- define "saas-api.bootstrapFullname" -}}
{{- printf "%s-bootstrap" (include "saas-api.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "saas-api.bootstrapServiceAccountName" -}}
{{- default (include "saas-api.bootstrapFullname" .) .Values.bootstrap.serviceAccount.name }}
{{- end }}

{{/* Whether anything at all is mounted at svixSigning.mountPath. Both of these
are ext_authz verification secrets pulled from the store; the onboarding one is
written by the bootstrap Job and mounted from its own Secret. */}}
{{- define "saas-api.svixSigningEnabled" -}}
{{- if or .Values.svixSigning.webhooks.enabled .Values.svixSigning.clerkWebhook.enabled }}true{{- end }}
{{- end }}

{{/* Env keys the chart sets itself. Listing them in .Values.env is a mistake
worth failing on rather than silently dropping — a passthrough that quietly
loses a key is how you end up debugging the wrong process. */}}
{{- define "saas-api.validateEnv" -}}
{{/*
Keys the chart itself sets, either in the mounted configuration file or directly
in the Deployment. Setting one of these through `env` too would give the same
setting two sources in one values file, and for the ones that name a path it
would point the process at a file no volume mounts.

Note this is NOT a claim that environment variables lose to the file -- they
win, by design, and `env` remains the escape hatch for anything the chart does
not model. It is a claim about the keys the chart already models: for those,
there is a top-level value, and using it keeps the setting and the resource
that backs it in agreement.

SAAS_API_CONFIG_FILE and SAAS_API_CONFIG_DIR are on the list for that second
reason: the file they name is mounted from a ConfigMap this chart renders, so
redirecting the locator without moving the mount leaves the process reading
nothing.
*/}}
{{- $managed := list
  "SAAS_API_CONFIG_FILE"
  "SAAS_API_CONFIG_DIR"
  "SAAS_API_LISTEN_PORT"
  "KAITEN_API_URL"
  "KAITEN_PLATFORM_API_URL"
  "SAAS_API_DOGFOODING_TOKEN_FILE"
  "SAAS_API_ONBOARDING_KBK_TOKEN_FILE"
  "SAAS_API_CLERK_APPLICATION_KEY_DIR"
  "SAAS_API_CLERK_APPLICATION_BY_ZONE"
  "SAAS_API_CLERK_DELETE_TOKEN_FILE"
  "SAAS_API_ONBOARDING_SVIX_SIGNING_SECRET_PATH"
  "SAAS_API_WEBHOOKS_SVIX_SIGNING_SECRET_PATH"
  "SAAS_API_CLERK_WEBHOOK_SVIX_SIGNING_SECRET_PATH"
  "SVIX_API_KEY"
  "LOG_LEVEL"
  "LOG_FORMAT" }}
{{- range $key, $_ := (.Values.env | default dict) }}
{{- if has $key $managed }}
{{- fail (printf "env.%s is managed by the chart; set the corresponding top-level value instead" $key) }}
{{- end }}
{{- end }}
{{- end }}

{{/* Which Clerk application a customer's organization goes into is declared on
that customer's deployment zone in kaiten, not here -- see
onboarding.ClerkApplicationMetadataKey. What this chart still owns is the SET of
applications such a declaration may name: one key file per entry in
clerk.applications, mounted into clerk.keyDir.

So the render-time check is on the names themselves. Each has to be a name a
zone could actually resolve: unique, and the same plain lowercase shape
routing.go's applicationNamePattern enforces before it joins the value onto a
path. A name this chart mounts but no zone can name is a key that is simply
never reachable, and finding that out costs one failed customer onboarding at a
time. Finding it out here costs one render. */}}
{{- define "saas-api.validateClerkRouting" -}}
{{- $names := list }}
{{- range .Values.clerk.applications }}
{{- if not (regexMatch "^[a-z0-9][a-z0-9_-]*$" .name) }}
{{- fail (printf "clerk.applications name %q is not a plain lowercase name (^[a-z0-9][a-z0-9_-]*$); onboarding refuses to resolve it, so its key would never be reachable" .name) }}
{{- end }}
{{- if eq .name "kbk" }}
{{- fail "clerk.applications must not supply a key named \"kbk\": that is the vendor's own Clerk application, and onboarding refuses to create customer organizations in it" }}
{{- end }}
{{- if has .name $names }}
{{- fail (printf "clerk.applications declares %q twice; each application supplies exactly one key file, so the second entry would silently win" .name) }}
{{- end }}
{{- $names = append $names .name }}
{{- end }}
{{- end }}

{{/* The Svix environments a deployment zone may name, checked the same way and
for the same reasons as clerk.applications above: unique, and the plain
lowercase shape svix_routing.go's applicationNamePattern enforces before it
joins the value onto a path. An environment this chart mounts but no zone could
name is a key that is never reachable, and finding that out costs one failed
customer onboarding at a time.

No reserved name here, unlike "kbk" on the Clerk side. This deployment's own
Svix environment is reached through svix.apiKey and never through this
directory, so a name mounted here cannot collide with it. */}}
{{- define "saas-api.validateSvixEnvironments" -}}
{{- $names := list }}
{{- range .Values.svixEnvironments.environments }}
{{- if not (regexMatch "^[a-z0-9][a-z0-9_-]*$" .name) }}
{{- fail (printf "svixEnvironments.environments name %q is not a plain lowercase name (^[a-z0-9][a-z0-9_-]*$); onboarding refuses to resolve it, so its key would never be reachable" .name) }}
{{- end }}
{{- if has .name $names }}
{{- fail (printf "svixEnvironments.environments declares %q twice; each environment supplies exactly one key file, so the second entry would silently win" .name) }}
{{- end }}
{{- $names = append $names .name }}
{{- end }}
{{- end }}

{{/* ── ingress ───────────────────────────────────────────────────────────── */}}

{{/* How every HTTPRoute in this chart attaches to the shared Gateway. One
definition because all five say the same thing, and because a route that
attached to a different listener or a different hostname than its siblings would
be a 404 on one path and not the others -- the hardest shape of this to debug. */}}
{{- define "saas-api.routeAttachment" -}}
parentRefs:
  - name: {{ .Values.ingress.gatewayName }}
    namespace: {{ .Values.ingress.gatewayNamespace }}
    {{- with .Values.ingress.listenerName }}
    sectionName: {{ . }}
    {{- end }}
hostnames:
  - {{ .Values.ingress.host | quote }}
{{- end }}

{{/* The CORS stanza, identical on every SecurityPolicy that carries one.
Envoy's CORS filter answers OPTIONS preflight itself, before jwt_authn/ext_authz
run, so there is no separate unauthenticated preflight route anywhere here
(unlike Traefik, which needed one per protected router). */}}
{{- define "saas-api.corsPolicy" -}}
cors:
  allowOrigins:
    {{- toYaml .Values.ingress.middlewares.cors.allowOrigins | nindent 4 }}
  allowMethods: [GET, POST, PUT, PATCH, DELETE, OPTIONS]
  allowHeaders: [Content-Type, Authorization]
  exposeHeaders: [Content-Type, Authorization]
  allowCredentials: true
  maxAge: 100s
{{- end }}

{{/* KAITEN's api Service, as a backendRef list. The one name in this chart that
names an object another release renders, which is why ingress.kaitenApi.service
.name has no default and validateRequired refuses a blank one: a wrong name is a
500 on every request the generic /webhooks route proxies, discovered in
production and not at install. */}}
{{- define "saas-api.kaitenApiBackendRef" -}}
- name: {{ .Values.ingress.kaitenApi.service.name | quote }}
  port: {{ .Values.ingress.kaitenApi.service.port }}
{{- end }}

{{/* This service's own Service, as a backendRef list. Rendered by
templates/service.yaml from the same helper, in the same release -- the coupling
that made kaiten's copy of these routes require a `<kaiten-release>-saas-api`
HelmRelease name simply does not exist here. */}}
{{- define "saas-api.ownBackendRef" -}}
- name: {{ include "saas-api.fullname" . }}
  port: {{ .Values.service.port }}
{{- end }}

{{/* Does the generic /webhooks surface render? Derived from the signing secret
this chart mounts rather than declared again.

kaiten's copy had a separate saasApi.middlewares.webhooksSvix.enabled flag and a
comment telling you to keep it in step with the secret -- because that chart
could not see this one's values. It can be derived now, so the two cannot
disagree: an unconfigured secret means the route does not exist, not that it
exists unprotected. */}}
{{- define "saas-api.webhooksRouteEnabled" -}}
{{- if and .Values.ingress.enabled .Values.svixSigning.webhooks.enabled }}true{{- end }}
{{- end }}

{{/* Same, for Clerk's own /webhooks/clerk/* traffic and its own signing secret. */}}
{{- define "saas-api.clerkWebhooksRouteEnabled" -}}
{{- if and .Values.ingress.enabled .Values.svixSigning.clerkWebhook.enabled }}true{{- end }}
{{- end }}

{{/* Same, for POST /onboarding. Gated on onboarding.enabled because that is what
decides whether the endpoint exists at all: the module registers only when
SVIX_API_KEY is set, and refuses to start without the signing secret it verifies
against (internal/modules/onboarding/svix_verifier.go). */}}
{{- define "saas-api.onboardingRouteEnabled" -}}
{{- if and .Values.ingress.enabled .Values.onboarding.enabled }}true{{- end }}
{{- end }}

{{/* Where SVIX_API_KEY comes from, or nothing when this deployment has no Svix
environment of its own.

Two sources, one shape. The bootstrap Job writes the key into its own Secret, so
a deployment that runs it needs to say nothing; a deployment that does not run it
names a Secret an operator supplied. svixApiKey.existingSecret wins when both are
present, because an explicit value should never be silently outranked by a
default. */}}
{{- define "saas-api.svixApiKeySecret" -}}
{{- if .Values.svixApiKey.existingSecret }}
name: {{ .Values.svixApiKey.existingSecret }}
key: {{ .Values.svixApiKey.key }}
{{- else if .Values.bootstrap.enabled }}
name: {{ .Values.bootstrap.svix.secretName }}
key: {{ .Values.bootstrap.svix.apiKeyKey }}
{{- end }}
{{- end }}
