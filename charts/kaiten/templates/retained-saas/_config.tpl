{{/* The configuration FILE this release ships, as one template.

Every non-secret setting saas-api reads lives here, in the dotted keys the
settings table in config/config.go declares -- not as a ConfigMap full of
environment variables. The process layers built-in default, then this file,
then the environment, so a variable still overrides anything below it: `env:`
in values.yaml stays an override channel and does not become the primary one.

A key nothing reads is now an error and not silence -- the load is
UnmarshalExact -- so renaming a key here without renaming it there is a pod
that refuses to start rather than a setting that quietly sits at its default.
config/chart_test.go runs this render through the real loader for that reason.

What is deliberately NOT here: a credential's value, or even its name. SAAS_API_-
DATABASE_CONNECTION_STRING and SVIX_API_KEY are read straight out of the
environment (a secretKeyRef via envFrom, same as every other setting BindEnv
registers), and every credential the process re-reads at runtime is named here
only by the PATH it is mounted at. A ConfigMap is world-readable to anything
with get on the namespace, so the rule is structural rather than a convention:
this template renders paths and never values -- and the loader does not expand
a ${VARIABLE} placeholder if one were written here, so there is no form of
"name it without holding it" this document can express. A credential is either
a path, or it is not in this file at all.

Rendered by configmap.yaml, and hashed by deployment.yaml into
checksum/config -- a mounted file changes under a running process without
restarting it, and this config is read once at startup, so the hash is what
makes an edit take effect. */}}
{{- define "saas-api.configFile" -}}
{{- $svixSigningDir := trimSuffix "/" .Values.svixSigning.mountPath }}
{{- $onboardingSecretPath := "" }}
{{- if .VendorSecrets }}
{{- $onboardingSecretPath = printf "%s/onboardingSigningSecret" $svixSigningDir }}
{{- else if and .Values.bootstrap.enabled .Values.bootstrap.svix.onboardingURL }}
{{- $onboardingSecretPath = printf "%s/%s" $svixSigningDir .Values.bootstrap.svix.onboardingSecretKey }}
{{- end }}
server:
  listen_port: {{ .Values.service.port }}
demo:
  enabled: {{ .Values.demo.enabled }}
{{- with .Values.demo.baseLicenseId }}
  base_license_id: {{ . | quote }}
{{- end }}
{{- with .Values.demo.licenseId }}
  license_id: {{ . | quote }}
{{- end }}
{{- if .Values.demo.activationEnabled }}
  activation_enabled: true
{{- end }}
plan_billing:
  enabled: {{ .Values.planBilling.enabled }}
beta_features:
  enabled: {{ .Values.betaFeatures.enabled }}
onboarding:
  enabled: {{ .Values.onboarding.enabled }}
{{- with .Values.onboarding.checkoutZoneSlug }}
  checkout_zone_slug: {{ . | quote }}
  checkout_cleanup_after: {{ $.Values.onboarding.checkoutCleanupAfter | quote }}
  checkout_sweep_interval: {{ $.Values.onboarding.checkoutSweepInterval | quote }}
{{- end }}
otel:
  enabled: {{ .Values.otel.enabled }}
{{- if .Values.otel.enabled }}
  endpoint: {{ .Values.otel.endpoint | quote }}
{{- if .Values.otel.metricsEndpoint }}
  metrics_endpoint: {{ .Values.otel.metricsEndpoint | quote }}
{{- end }}
  insecure: {{ .Values.otel.insecure }}
  service_name: {{ .Values.otel.serviceName | quote }}
  traces_sampling_ratio: {{ .Values.otel.tracesSamplingRatio }}
{{- end }}
{{- /* otel.authorization is deliberately absent: it is a credential, and this
       renders into a ConfigMap. It arrives as an environment variable instead,
       from the Secret named in otel.authorization.existingSecret. */}}
kaiten:
  api_url: {{ .Values.kaitenAPIURL | quote }}
{{- if .Values.kaitenPlatformAPIURL }}
  platform_api_url: {{ .Values.kaitenPlatformAPIURL | quote }}
{{- end }}
{{- if .Values.dogfooding.enabled }}
{{- if .Values.dogfooding.apiUrl }}
  dogfooding_api_url: {{ .Values.dogfooding.apiUrl | quote }}
{{- end }}
  dogfooding_token_file: {{ include "saas-api.dogfoodingTokenFile" . | quote }}
{{- end }}
{{- if .Values.onboarding.enabled }}
  onboarding_kbk_token_file: {{ include "saas-api.onboardingTokenFile" . | quote }}
{{- end }}
{{- if .Values.clerk.deleteToken.enabled }}
  clerk_delete_token_file: {{ printf "%s/token" (trimSuffix "/" .Values.clerk.deleteToken.mountPath) | quote }}
{{- end }}
{{- if gt (len .Values.clerk.applications) 0 }}
clerk:
  {{- /* The directory, and nothing else. Which application an instance's
  organization is created in is read from that instance's deployment zone in
  kaiten (metadata key `clerk_application`), so the only Clerk routing this
  file still carries is where the candidate keys are mounted. The zone-to-
  application map that used to live here described every fleet a second time,
  in a value nothing checked against the zones themselves. */}}
  application_key_dir: {{ .Values.clerk.keyDir | quote }}
{{- end }}
{{- if or $onboardingSecretPath .Values.svixSigning.webhooks.enabled .Values.svixSigning.clerkWebhook.enabled (gt (len .Values.svixEnvironments.environments) 0) }}
svix:
{{- if gt (len .Values.svixEnvironments.environments) 0 }}
  {{- /* Where the per-fleet Svix keys are mounted. WHICH one an instance gets
  is read from its deployment zone in kaiten (metadata key `svix_environment`),
  the same two-hop shape the Clerk application uses: the zone names, this
  directory supplies. Distinct from api_key below, which is this deployment's
  own environment and is set from the environment rather than here. */}}
  environment_key_dir: {{ .Values.svixEnvironments.keyDir | quote }}
{{- end }}
{{- if $onboardingSecretPath }}
  onboarding_signing_secret_path: {{ $onboardingSecretPath | quote }}
{{- end }}
{{- if .Values.svixSigning.webhooks.enabled }}
  webhooks_signing_secret_path: {{ printf "%s/webhooksSigningSecret" $svixSigningDir | quote }}
{{- end }}
{{- if .Values.svixSigning.clerkWebhook.enabled }}
  clerk_webhook_signing_secret_path: {{ printf "%s/clerkWebhookSigningSecret" $svixSigningDir | quote }}
{{- end }}
{{- end }}
logging:
  level: {{ .Values.logLevel | quote }}
  format: {{ .Values.logFormat | quote }}
{{- end }}

{{/* Where the file above is mounted. Not a value: which directory a process
reads its own config from is an implementation detail of this chart and the
image it deploys, and an operator who changes it gains nothing and can only
break the pairing with SAAS_API_CONFIG_FILE. */}}
{{- define "saas-api.configDir" -}}
/etc/saas-api
{{- end }}

{{- define "saas-api.configFilePath" -}}
{{- printf "%s/config.yaml" (include "saas-api.configDir" .) }}
{{- end }}

{{/* The Secret carrying SAAS_API_DATABASE_CONNECTION_STRING.

Two producers, one name: the ExternalSecret in this chart when
externalSecrets.enabled, or a Secret the operator created and named in
existingSecret. There is no third case -- validateRequired refuses a render
with neither, because the process exits non-zero without that key and a
Deployment that cannot start is worse than a render that will not finish. */}}
{{- define "saas-api.databaseSecretName" -}}
{{- if .Values.externalSecrets.enabled }}
{{- printf "%s-secrets" (include "saas-api.fullname" .) }}
{{- else }}
{{- .Values.existingSecret }}
{{- end }}
{{- end }}
