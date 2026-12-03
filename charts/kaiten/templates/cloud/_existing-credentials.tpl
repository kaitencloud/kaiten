{{- define "kaiten.existingCredentials.validate" -}}
{{- $c := .Values.cloud.existingCredentials -}}
{{- if $c.enabled -}}
{{- if not (and (eq .Release.Name "kaiten") .Values.cloud.enabled .Values.cloud.unifiedSaaS.enabled (not .Values.cloud.managed.enabled)) -}}
{{- fail "cloud.existingCredentials requires the unified Cloud release kaiten without managed provisioning" -}}
{{- end -}}
{{- if not (and (eq .Values.api.secret.existingSecret "kaiten-infra-core-runtime") (eq .Values.api.secret.existingSecretKey "KAITEN_DATABASE_CONNECTION_STRING") (eq .Values.cloud.runtimeDatabase.existingSecret "kaiten-infra-ee-runtime") (eq .Values.cloud.runtimeDatabase.existingSecretKey "SAAS_API_DATABASE_CONNECTION_STRING")) -}}
{{- fail "existing Cloud credentials require the release-native infra runtime bindings" -}}
{{- end -}}
{{- include "kaiten.managed.validateStore" $c.storeRef -}}
{{- range $name, $keys := $c.secrets -}}
{{- if or (not (regexMatch "^[a-z0-9]([-a-z0-9]*[a-z0-9])?$" $name)) (gt (len $name) 63) (not $keys) -}}
{{- fail "existing credential Secrets require a DNS label name and provider refs" -}}
{{- end -}}
{{- $prefix := $.Values.cloud.unifiedSaaS.credentialResources.namePrefix -}}
{{- if and $prefix (hasPrefix (printf "%s-" $prefix) $name) -}}
{{- fail "existing credential pulls must not duplicate retained credential producers" -}}
{{- end -}}
{{- range $key, $ref := $keys -}}
{{- if or (not (regexMatch "^[A-Za-z0-9._-]+$" $key)) (not $ref.key) -}}
{{- fail "existing credential keys require a Kubernetes key and an ESO provider key" -}}
{{- end -}}
{{- if or (hasPrefix "kaiten-infra-" $name) (eq $name "kaiten-issued-tokens") (eq $name "kaiten-platform-credential") (eq $name "kaiten-svix") -}}
{{- fail "existing credentials must not replace infra bindings or durable product-issued outputs" -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{- if $c.platformExport.enabled -}}
{{- if not (and (eq .Values.cloud.unifiedSaaS.profile "vendor") $c.platformExport.sourceSecret.name $c.platformExport.sourceSecret.key $c.platformExport.remoteRef.key $c.platformExport.remoteRef.property) -}}
{{- fail "existing platform export requires the vendor profile, durable source Secret/key and provider key/property" -}}
{{- end -}}
{{- end -}}
{{- else if or $c.secrets $c.platformExport.enabled -}}
{{- fail "existing credential pulls and exports require cloud.existingCredentials.enabled" -}}
{{- end -}}
{{- end -}}
