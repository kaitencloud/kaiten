{{- define "kaiten.managed.validate" -}}
{{- $c := .Values.cloud -}}
{{- $m := $c.managed -}}
{{- $api := .Values.api -}}
{{- if not (and (eq .Release.Name "kaiten") $c.enabled $c.unifiedSaaS.enabled) -}}
{{- fail "managed Cloud requires release kaiten with cloud.enabled and cloud.unifiedSaaS.enabled" -}}
{{- end -}}
{{- if $c.unifiedSaaS.credentialResources.namePrefix -}}
{{- fail "managed Cloud must not render the retained credential producers; remove credentialResources.namePrefix" -}}
{{- end -}}
{{- if not (and (eq $api.secret.existingSecret "kaiten-infra-core-runtime") (eq $api.secret.existingSecretKey "KAITEN_DATABASE_CONNECTION_STRING") (eq $c.runtimeDatabase.existingSecret "kaiten-infra-ee-runtime") (eq $c.runtimeDatabase.existingSecretKey "SAAS_API_DATABASE_CONNECTION_STRING")) -}}
{{- fail "managed Cloud requires the kaiten-infra Core and EE runtime bindings and their DSN keys" -}}
{{- end -}}
{{- if or .Values.dapr.extraScopes (and .Values.dapr.rabbitmqSecretName (ne .Values.dapr.rabbitmqSecretName "kaiten-infra-rabbitmq-default-user")) -}}
{{- fail "managed Cloud uses only the kaiten-api consumer and the broker binding from kaiten-infra" -}}
{{- end -}}
{{- include "kaiten.managed.validateStore" $m.storeRef -}}
{{- $settings := (include "kaiten.retainedSaaS.values" . | fromYaml).Values -}}
{{- if eq $c.unifiedSaaS.profile "fleet" -}}
{{- if not (and $m.fleet.organizationExternalId $m.fleet.svixKey.key $m.fleet.zoneToken.key) -}}
{{- fail "managed fleet requires its reporting organization, local Svix key and vendor zone binding" -}}
{{- end -}}
{{- if and $m.fleet.catalogue.enabled (or (not (regexMatch "^[0-9a-f]{64}$" $m.fleet.catalogue.keySHA256)) (not (has $m.fleet.catalogue.origin (list "https://api.svix.com" "https://api.us.svix.com" "https://api.eu.svix.com" "https://api.in.svix.com" "https://api.ca.svix.com" "https://api.au.svix.com")))) -}}
{{- fail "managed fleet catalogue requires an approved Svix origin and key fingerprint" -}}
{{- end -}}
{{- if or $m.vendor.issuerDatabase $m.vendor.clerkBootstrapKey $m.vendor.exports.platform $m.vendor.exports.zones -}}
{{- fail "managed fleet must not be configured with vendor credentials or exports" -}}
{{- end -}}
{{- if eq (trimSuffix "/" $settings.kaitenAPIURL) (trimSuffix "/" $settings.dogfooding.apiUrl) -}}
{{- fail "managed fleet must use the vendor authority, not its local Core API" -}}
{{- end -}}
{{- else if eq $c.unifiedSaaS.profile "vendor" -}}
{{- $v := $m.vendor -}}
{{- if not (and $v.issuerDatabase.key $v.clerkBootstrapKey.key $v.webhookSigning.key $v.clerkSigning.key $v.platformScopes $v.exports.platform.key $v.svix.region $v.svix.readerRole $v.svix.rootSecretId $v.svix.environment.name $v.svix.environment.type $v.svix.onboardingUrl) -}}
{{- fail "managed vendor requires the issuer, Clerk and Svix provider inputs, exact platform scopes and platform export" -}}
{{- end -}}
{{- include "kaiten.managed.validateStore" $v.exports.storeRef -}}
{{- range $map, $entries := dict "clerkApplicationKeys" ($settings.clerk.applications) "svixEnvironmentKeys" ($settings.svixEnvironments.environments) -}}
{{- /* Alphabetical key lists make the match independent of YAML ordering. */ -}}
{{- $inputs := get $v $map -}}
{{- $names := list -}}
{{- range $entry := $entries -}}
{{- $names = append $names $entry.name -}}
{{- end -}}
{{- if not (deepEqual ($names | sortAlpha) (keys $inputs | sortAlpha)) -}}
{{- fail (printf "managed vendor %s must match the runtime names exactly" $map) -}}
{{- end -}}
{{- range $name, $ref := $inputs -}}
{{- $_ := required (printf "managed vendor %s.%s.key is required" $map $name) $ref.key -}}
{{- end -}}
{{- end -}}
{{- $slugs := list -}}
{{- range $zone := $v.fleets -}}
{{- $slug := required "managed vendor fleet zone needs a slug" $zone.slug -}}
{{- if or (has $slug (list "kbk" "kbk-self")) (gt (len $slug) 58) (not (regexMatch "^[a-z0-9]([-a-z0-9]*[a-z0-9])?$" $slug)) -}}
{{- fail "managed vendor fleet zone must be a DNS label, not the reserved vendor reporter" -}}
{{- end -}}
{{- $slugs = append $slugs $slug -}}
{{- end -}}
{{- if or (ne (len (uniq $slugs)) (len $slugs)) (not (has $settings.onboarding.checkoutZoneSlug $slugs)) -}}
{{- fail "managed vendor requires distinct declared zones including the checkout zone" -}}
{{- end -}}
{{- if ne (len $v.exports.zones) (len $slugs) -}}
{{- fail "managed vendor requires exactly one provider export for each declared fleet zone" -}}
{{- end -}}
{{- $destinations := list $v.exports.platform.key -}}
{{- range $slug, $ref := $v.exports.zones -}}
{{- if not (has $slug $slugs) -}}
{{- fail (printf "managed vendor export names undeclared zone %s" $slug) -}}
{{- end -}}
{{- $destinations = append $destinations (required "managed vendor zone export requires key" $ref.key) -}}
{{- end -}}
{{- if ne (len $destinations) (len (uniq $destinations)) -}}
{{- fail "managed vendor export destinations must be distinct" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{- define "kaiten.managed.validateStore" -}}
{{- if not (and (has .kind (list "SecretStore" "ClusterSecretStore")) .name) -}}
{{- fail "managed Cloud requires a scoped SecretStore or ClusterSecretStore reference" -}}
{{- end -}}
{{- end -}}
